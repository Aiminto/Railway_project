import {
  BookingRecord,
  BookingRepository,
  CreateBookingInput,
  CreateBookingResult,
  ExpiredBooking,
  HoldCache,
  IdempotencyStore,
  ListBookingsOptions,
  ScheduleReader,
  ScheduleRun,
  SeatCatalog,
  StoredIdempotency,
} from '../../src/modules/booking/domain/ports';
import type {
  SeatCandidate,
  SeatRef,
  TravelClass,
} from '../../src/modules/booking/domain/seat-claim';
import {
  DuplicatePnrError,
  IdempotencyConflictError,
} from '../../src/modules/booking/domain/errors';

/**
 * In-memory fakes for the booking ports.
 *
 * They are intentionally *stupid*: no database, no Redis, no timers. What
 * they do model faithfully is the one behaviour the use case depends on —
 * unique constraints — because that is where every interesting branch lives.
 */

let seq = 0;
const nextId = (): string => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

export class FakeBookingRepository implements BookingRepository {
  readonly rows = new Map<string, BookingRecord>();
  readonly byIdem = new Map<string, string>(); // idempotencyKey → pnr
  readonly events: { eventId: string; eventType: string }[] = [];

  /** Set to make the next `createWithClaims` throw this. */
  failNextWith?: Error;
  /** Simulate `uq_bookings_pnr` firing on the first attempt only. */
  pnrCollisions = 0;

  async createWithClaims(input: CreateBookingInput): Promise<CreateBookingResult> {
    if (this.failNextWith) {
      const err = this.failNextWith;
      this.failNextWith = undefined;
      throw err;
    }
    if (this.byIdem.has(input.idempotencyKey)) throw new IdempotencyConflictError();
    if (this.pnrCollisions > 0) {
      this.pnrCollisions -= 1;
      throw new DuplicatePnrError();
    }
    if ([...this.rows.values()].some((r) => r.pnr === input.pnr)) throw new DuplicatePnrError();

    const id = nextId();
    const now = new Date('2026-12-24T10:00:00.000Z');
    const expiresAt = new Date(now.getTime() + input.holdSeconds * 1000);

    const record: BookingRecord = {
      id,
      pnr: input.pnr,
      userId: input.userId,
      status: 'PENDING',
      scheduleId: input.scheduleId,
      journeyDate: input.journeyDate,
      totalAmount: input.totalAmount,
      currency: input.currency,
      fareBreakdown: input.fareBreakdown,
      expiresAt,
      confirmedAt: null,
      cancelledAt: null,
      createdAt: now,
      updatedAt: now,
      passengers: input.passengers,
      seatClaims: input.claims.map((c) => ({
        carriage: c.carriage,
        seatNo: c.seatNo,
        travelClass: c.travelClass,
        status: 'ACTIVE' as const,
      })),
    };

    this.rows.set(id, record);
    this.byIdem.set(input.idempotencyKey, input.pnr);

    const event = input.createEvent({ id, pnr: input.pnr, expiresAt });
    this.events.push({ eventId: event.eventId, eventType: event.eventType });

    return { id, pnr: input.pnr, expiresAt, createdAt: now, updatedAt: now };
  }

  async findByPnr(pnr: string, ownerUserId?: string): Promise<BookingRecord | null> {
    for (const r of this.rows.values()) {
      if (r.pnr !== pnr) continue;
      if (ownerUserId !== undefined && r.userId !== ownerUserId) continue; // INV-G04
      return r;
    }
    return null;
  }

  async findByIdempotencyKey(key: string): Promise<BookingRecord | null> {
    const pnr = this.byIdem.get(key);
    return pnr ? this.findByPnr(pnr) ?? null : null;
  }

  async listByUser(
    userId: string,
    options: ListBookingsOptions,
  ): Promise<{ rows: BookingRecord[]; total: number }> {
    const all = [...this.rows.values()]
      .filter((r) => r.userId === userId && (options.status === undefined || r.status === options.status))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const start = (options.page - 1) * options.limit;
    return { rows: all.slice(start, start + options.limit), total: all.length };
  }

  async findExpiredPendingIds(): Promise<string[]> {
    return [];
  }

  async expirePending(): Promise<ExpiredBooking | null> {
    return null;
  }
}

export class FakeSeatCatalog implements SeatCatalog {
  private readonly seats = new Map<string, { travelClass: TravelClass; sellable: boolean; features: string[] }>();
  private readonly claimed = new Set<string>();

  add(seat: SeatRef, opts?: { sellable?: boolean; features?: string[] }): void {
    this.seats.set(key(seat), {
      travelClass: seat.travelClass,
      sellable: opts?.sellable ?? true,
      features: opts?.features ?? [],
    });
  }

  /** Mark a seat as already held by someone else. */
  occupy(seat: SeatRef): void {
    this.claimed.add(key(seat));
  }

  /** Make `findFreeSeats` return nothing (class exhausted). */
  exhaust(): void {
    for (const k of this.seats.keys()) this.claimed.add(k);
  }

  async seatExists(
    scheduleId: string,
    carriage: string,
    seatNo: string,
  ): Promise<{ travelClass: TravelClass; sellable: boolean } | null> {
    void scheduleId;
    const found = this.seats.get(`${carriage}:${seatNo}`);
    return found ? { travelClass: found.travelClass, sellable: found.sellable } : null;
  }

  async findFreeSeats(scheduleId: string, journeyDate: string, limit: number): Promise<SeatCandidate[]> {
    void scheduleId;
    void journeyDate;
    return [...this.seats.entries()]
      .filter(([k, v]) => v.sellable && !this.claimed.has(k))
      .slice(0, limit)
      .map(([k, v]) => {
        const [carriage, seatNo] = k.split(':');
        return { carriage, seatNo, travelClass: v.travelClass, features: v.features };
      });
  }

  async countFreeInClass(scheduleId: string, journeyDate: string, travelClass: TravelClass): Promise<number> {
    const free = await this.findFreeSeats(scheduleId, journeyDate, 1000);
    return free.filter((s) => s.travelClass === travelClass).length;
  }
}

export class FakeScheduleReader implements ScheduleReader {
  readonly runs = new Map<string, ScheduleRun>([
    ['sched-1', { id: 'sched-1', journeyDate: '2026-12-24', bookable: true }],
  ]);

  async findRun(scheduleId: string): Promise<ScheduleRun | null> {
    return this.runs.get(scheduleId) ?? null;
  }
}

export class FakeIdempotencyStore implements IdempotencyStore {
  readonly map = new Map<string, StoredIdempotency>();
  /** When true, every read misses (simulates a Redis outage / flush). */
  offline = false;

  async get(key: string): Promise<StoredIdempotency | null> {
    return this.offline ? null : this.map.get(key) ?? null;
  }

  async put(key: string, value: StoredIdempotency): Promise<void> {
    if (!this.offline) this.map.set(key, value);
  }
}

export class FakeHoldCache implements HoldCache {
  readonly held: string[] = [];
  readonly released: string[] = [];

  async set(scheduleId: string, journeyDate: string, seats: SeatRef[]): Promise<void> {
    this.held.push(...seats.map((s) => `${scheduleId}/${journeyDate}/${key(s)}`));
  }

  async release(scheduleId: string, journeyDate: string, seats: SeatRef[]): Promise<void> {
    this.released.push(...seats.map((s) => `${scheduleId}/${journeyDate}/${key(s)}`));
  }
}

function key(seat: SeatRef): string {
  return `${seat.carriage}:${seat.seatNo}`;
}

export const FARE_CONFIG = {
  baseFares: {
    STANDARD: 4550,
    FIRST_CLASS: 8900,
    SLEEPER: 12000,
    BUSINESS: 15500,
    ACCESSIBLE: 4550,
  } as Record<TravelClass, number>,
  taxBps: 1000,
  bookingFeeMinor: 750,
  currency: 'USD',
};

export interface Harness {
  bookSeat: import('../../src/modules/booking/application/book-seat').BookSeat;
  bookings: FakeBookingRepository;
  seats: FakeSeatCatalog;
  schedule: FakeScheduleReader;
  idempotency: FakeIdempotencyStore;
  holds: FakeHoldCache;
}

export { type SeatCandidate, type SeatRef, type TravelClass };
