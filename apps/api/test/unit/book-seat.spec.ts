import { BookSeat } from '../../src/modules/booking/application/book-seat';
import type { CreateBookingCommand } from '../../src/modules/booking/application/dto/create-booking.command';
import {
  ClassSoldOutError,
  IdempotencyKeyReusedError,
  PromoInvalidError,
  ScheduleNotFoundError,
  SeatClaimConflictError,
  SeatNotFoundError,
  SeatUnavailableError,
} from '../../src/modules/booking/domain/errors';
import { PNR_PATTERN } from '../../src/modules/booking/domain/pnr';
import { ValidationError } from '../../src/shared/kernel/errors';
import { FARE_CONFIG, FakeBookingRepository, FakeHoldCache, FakeIdempotencyStore, FakeScheduleReader, FakeSeatCatalog } from './fakes';

function makeHarness() {
  const bookings = new FakeBookingRepository();
  const seats = new FakeSeatCatalog();
  const schedule = new FakeScheduleReader();
  const idempotency = new FakeIdempotencyStore();
  const holds = new FakeHoldCache();

  // A tiny, deterministic train: 3 standard + 1 accessible seat.
  seats.add({ carriage: 'A', seatNo: '1', travelClass: 'STANDARD' }, { features: ['window'] });
  seats.add({ carriage: 'A', seatNo: '2', travelClass: 'STANDARD' }, { features: ['aisle'] });
  seats.add({ carriage: 'A', seatNo: '3', travelClass: 'STANDARD' }, { features: ['aisle'] });
  seats.add({ carriage: 'W', seatNo: '1', travelClass: 'ACCESSIBLE' }, { features: ['accessible'] });

  const bookSeat = new BookSeat({
    bookings,
    seats,
    schedule,
    idempotency,
    holds,
    fare: FARE_CONFIG,
    holdSeconds: 600,
  });

  return { bookSeat, bookings, seats, schedule, idempotency, holds };
}

function command(overrides: Partial<CreateBookingCommand> = {}): CreateBookingCommand {
  return {
    userId: 'user-1',
    idempotencyKey: 'test-key-000001',
    scheduleId: 'sched-1',
    journeyDate: '2026-12-24',
    passengers: [{ fullName: 'Ada Lovelace', fareType: 'SINGLE' }],
    ...overrides,
  };
}

describe('BookSeat — happy path', () => {
  it('creates a PENDING booking that claims its seats', async () => {
    const h = makeHarness();

    const { booking, replayed } = await h.bookSeat.execute(command());

    expect(replayed).toBe(false);
    expect(booking.status).toBe('PENDING');
    expect(booking.pnr).toMatch(PNR_PATTERN);
    expect(booking.seatClaims).toHaveLength(1);
    expect(booking.seatClaims[0]).toMatchObject({ carriage: 'A', seatNo: '1', status: 'ACTIVE' });
    expect(booking.expiresAt.getTime()).toBe(booking.createdAt.getTime() + 600_000);
  });

  it('writes exactly one BookingCreated outbox event (INV-G01)', async () => {
    const h = makeHarness();

    await h.bookSeat.execute(command());

    expect(h.bookings.events).toEqual([
      expect.objectContaining({ eventType: 'BookingCreated', eventId: expect.stringContaining('evt.booking-created.') }),
    ]);
  });

  it('auto-assigns one seat per passenger when seats are omitted (BR-02)', async () => {
    const h = makeHarness();

    const { booking } = await h.bookSeat.execute(
      command({ passengers: [{ fullName: 'Ada', fareType: 'SINGLE' }, { fullName: 'Grace', fareType: 'CHILD' }] }),
    );

    expect(booking.seatClaims.map((s) => `${s.carriage}${s.seatNo}`)).toEqual(['A1', 'A2']);
  });

  it('honours explicit seats and fills only the gaps', async () => {
    const h = makeHarness();

    const { booking } = await h.bookSeat.execute(
      command({
        passengers: [{ fullName: 'Ada', fareType: 'SINGLE' }, { fullName: 'Grace', fareType: 'SINGLE' }],
        seats: [{ carriage: 'A', seatNo: '3' }],
      }),
    );

    // passenger 0 keeps its explicit seat; passenger 1 is auto-assigned.
    expect(booking.seatClaims[0]).toMatchObject({ carriage: 'A', seatNo: '3' });
    expect(booking.seatClaims[1]).toMatchObject({ carriage: 'A', seatNo: '1' });
  });

  it('never auto-assigns an ACCESSIBLE-class seat unless requested (BR-04)', async () => {
    const h = makeHarness();

    const { booking } = await h.bookSeat.execute(
      command({ passengers: [{ fullName: 'Ada', fareType: 'SINGLE' }, { fullName: 'Grace', fareType: 'SINGLE' }, { fullName: 'Alan', fareType: 'SINGLE' }] }),
    );

    const classes = booking.seatClaims.map((s) => s.travelClass);
    expect(classes).not.toContain('ACCESSIBLE');
  });

  it('releases the soft hold AFTER the transaction commits (INV-G02)', async () => {
    const h = makeHarness();

    await h.bookSeat.execute(command());

    expect(h.holds.held).toHaveLength(1);
    expect(h.holds.held[0]).toContain('sched-1/2026-12-24/A:1');
  });
});

describe('BookSeat — fare', () => {
  it('computes base + tax + fee server-side, all integer minor units (INV-M01)', async () => {
    const h = makeHarness();

    const { booking } = await h.bookSeat.execute(command());
    const f = booking.fareBreakdown;

    expect(f.baseFare).toBe(4550);
    expect(f.taxes).toBe(Math.round((4550 * 1000) / 10_000)); // 455
    expect(f.fees).toBe(750);
    expect(f.total).toBe(4550 + 455 + 750);
    expect(f.currency).toBe('USD');
    expect(Number.isSafeInteger(f.total)).toBe(true);
  });

  it('splits the total so Σ per-passenger amounts equal the total', async () => {
    const h = makeHarness();

    const { booking } = await h.bookSeat.execute(
      command({
        passengers: [
          { fullName: 'Ada', fareType: 'SINGLE' },
          { fullName: 'Grace', fareType: 'CHILD' },
          { fullName: 'Alan', fareType: 'SENIOR' },
        ],
      }),
    );

    const sum = booking.passengers.reduce((n, p) => n + p.fareAmount, 0);
    expect(sum).toBe(booking.totalAmount);
    expect(booking.passengers.every((p) => Number.isSafeInteger(p.fareAmount) && p.fareAmount >= 0)).toBe(true);
  });

  it('rejects an unknown promo code with 422 FARE_RULE_VIOLATION (BR-07)', async () => {
    const h = makeHarness();

    await expect(h.bookSeat.execute(command({ promoCode: 'SAVE10' }))).rejects.toBeInstanceOf(PromoInvalidError);
    await expect(h.bookSeat.execute(command({ promoCode: 'SAVE10' }))).rejects.toMatchObject({
      code: 'FARE_RULE_VIOLATION',
      status: 422,
    });
  });
});

describe('BookSeat — validation', () => {
  it('rejects 0 passengers and more than 9 (BR-01)', async () => {
    const h = makeHarness();
    await expect(h.bookSeat.execute(command({ passengers: [] }))).rejects.toBeInstanceOf(ValidationError);

    const nine = Array.from({ length: 10 }, (_, i) => ({ fullName: `P${i}`, fareType: 'SINGLE' as const }));
    await expect(h.bookSeat.execute(command({ passengers: nine }))).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects more seats than passengers (BR-08)', async () => {
    const h = makeHarness();
    const seats = [
      { carriage: 'A', seatNo: '1' },
      { carriage: 'A', seatNo: '2' },
    ];

    await expect(h.bookSeat.execute(command({ seats }))).rejects.toMatchObject({ status: 400 });
  });

  it('rejects the same explicit seat twice', async () => {
    const h = makeHarness();
    const seats = [
      { carriage: 'A', seatNo: '1' },
      { carriage: 'A', seatNo: '1' },
    ];

    await expect(h.bookSeat.execute(command({ seats, passengers: [ { fullName: 'Ada', fareType: 'SINGLE' }, { fullName: 'Grace', fareType: 'SINGLE' } ] }))).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  it('rejects a seat that does not exist on the run with 400', async () => {
    const h = makeHarness();

    await expect(
      h.bookSeat.execute(command({ seats: [{ carriage: 'Z', seatNo: '99' }] })),
    ).rejects.toBeInstanceOf(SeatNotFoundError);
  });

  it('rejects a retired (non-sellable) seat with 409 SEAT_UNAVAILABLE', async () => {
    const h = makeHarness();
    h.seats.add({ carriage: 'B', seatNo: '9', travelClass: 'STANDARD' }, { sellable: false });

    await expect(
      h.bookSeat.execute(command({ seats: [{ carriage: 'B', seatNo: '9' }] })),
    ).rejects.toMatchObject({ code: 'SEAT_UNAVAILABLE', status: 409 });
  });

  it('rejects an unknown schedule with 404 TRAIN_NOT_FOUND', async () => {
    const h = makeHarness();

    await expect(h.bookSeat.execute(command({ scheduleId: 'nope' }))).rejects.toBeInstanceOf(ScheduleNotFoundError);
    await expect(h.bookSeat.execute(command({ scheduleId: 'nope' }))).rejects.toMatchObject({
      code: 'TRAIN_NOT_FOUND',
      status: 404,
    });
  });

  it('rejects a journeyDate that is not the schedule operating day', async () => {
    const h = makeHarness();

    await expect(h.bookSeat.execute(command({ journeyDate: '2026-12-25' }))).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      status: 400,
    });
  });

  it('rejects a past journeyDate using the DATABASE clock (RC-12)', async () => {
    const h = makeHarness();
    h.schedule.runs.set('sched-1', { id: 'sched-1', journeyDate: '2026-12-24', bookable: false });

    await expect(h.bookSeat.execute(command())).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });
});

describe('BookSeat — idempotency (RC-09, INV-G05)', () => {
  it('replays the original booking for the same key + same payload', async () => {
    const h = makeHarness();

    const first = await h.bookSeat.execute(command());
    const second = await h.bookSeat.execute(command());

    expect(second.replayed).toBe(true);
    expect(second.booking.pnr).toBe(first.booking.pnr);
    expect(h.bookings.rows.size).toBe(1);
  });

  it('replays even when the Redis probe was lost (DB index is authoritative)', async () => {
    const h = makeHarness();

    const first = await h.bookSeat.execute(command());
    h.idempotency.map.clear(); // simulate a flush mid-checkout

    const second = await h.bookSeat.execute(command());

    expect(second.replayed).toBe(true);
    expect(second.booking.pnr).toBe(first.booking.pnr);
    expect(h.bookings.rows.size).toBe(1);
  });

  it('rejects the same key with a DIFFERENT payload (409 IDEMPOTENCY_KEY_REUSED)', async () => {
    const h = makeHarness();

    await h.bookSeat.execute(command());

    await expect(
      h.bookSeat.execute(command({ passengers: [{ fullName: 'Someone Else', fareType: 'SINGLE' }] })),
    ).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
    await expect(
      h.bookSeat.execute(command({ passengers: [{ fullName: 'Someone Else', fareType: 'SINGLE' }] })),
    ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED', status: 409 });
  });

  it('rejects the same key used by a DIFFERENT user', async () => {
    const h = makeHarness();

    await h.bookSeat.execute(command());

    await expect(h.bookSeat.execute(command({ userId: 'user-2' }))).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
  });

  it('survives a lost Redis probe on the write path without failing the booking', async () => {
    const h = makeHarness();
    h.idempotency.offline = true;

    const { booking } = await h.bookSeat.execute(command());

    expect(booking.pnr).toMatch(PNR_PATTERN);
  });
});

describe('BookSeat — contention (concurrency §6.1)', () => {
  it('maps a lost seat race to 409 SEAT_UNAVAILABLE and never retries', async () => {
    const h = makeHarness();
    h.bookings.failNextWith = new SeatClaimConflictError();

    const spy = jest.spyOn(h.bookings, 'createWithClaims');

    await expect(h.bookSeat.execute(command())).rejects.toBeInstanceOf(SeatUnavailableError);
    expect(spy).toHaveBeenCalledTimes(1); // §6.1: never retry a 23505 server-side
  });

  it('maps a fully-exhausted class to 409 CLASS_SOLD_OUT (pre-classified §8.4)', async () => {
    const h = makeHarness();
    h.seats.exhaust();
    h.bookings.failNextWith = new SeatClaimConflictError();

    await expect(h.bookSeat.execute(command())).rejects.toBeInstanceOf(ClassSoldOutError);
  });

  it('retries ONCE on a PNR collision, then gives up (concurrency §6.2)', async () => {
    const h = makeHarness();
    h.bookings.pnrCollisions = 1;

    const { booking } = await h.bookSeat.execute(command());
    expect(booking.pnr).toMatch(PNR_PATTERN);

    h.bookings.pnrCollisions = 99;
    await expect(h.bookSeat.execute(command({ idempotencyKey: 'test-key-000002' }))).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
    });
  });
});

describe('BookSeat — Redis degradation (INV-S06)', () => {
  it('produces the same booking whether the hold cache is up or down', async () => {
    const up = makeHarness();
    const down = makeHarness();
    jest.spyOn(down.holds, 'set').mockRejectedValue(new Error('redis down'));

    const a = await up.bookSeat.execute(command());
    const b = await down.bookSeat.execute(command({ idempotencyKey: 'test-key-000002' }));

    expect(b.booking.totalAmount).toBe(a.booking.totalAmount);
    expect(b.booking.seatClaims).toEqual(a.booking.seatClaims);
    expect(b.booking.status).toBe(a.booking.status);
  });
});
