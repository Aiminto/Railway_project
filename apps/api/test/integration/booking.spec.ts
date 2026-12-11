import 'reflect-metadata';

/**
 * Integration tests for the booking transaction (project-structure.md
 * `test/integration/booking.spec.ts`).
 *
 * These exercise the REAL SQL — the partial unique index, the sellable
 * trigger and the canonical transaction — so they need a PostgreSQL.
 * They self-skip when `TEST_DATABASE_URL` is absent, which keeps
 * `npm test` green in a bare checkout while `CI` runs them for real:
 *
 *     TEST_DATABASE_URL=postgresql://rail:rail@localhost:5432/rail_test \
 *       npx jest --testPathPattern=test/integration
 */

import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { BookSeat } from '../../src/modules/booking/application/book-seat';
import { PrismaBookingRepository } from '../../src/modules/booking/infrastructure/prisma/booking.repository.prisma';
import { PrismaSeatCatalog } from '../../src/modules/booking/infrastructure/prisma/seat-catalog.prisma';
import { PrismaScheduleReader } from '../../src/modules/booking/infrastructure/prisma/schedule.reader.prisma';
import { PrismaService } from '../../src/shared/prisma/prisma.service';
import { FARE_CONFIG } from '../unit/fakes';

/** `npx` is a .cmd on Windows; execFileSync cannot spawn it without a shell. */
const NPX = process.platform === 'win32' ? 'npx.cmd' : 'npx';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeIfDb = DATABASE_URL ? describe : describe.skip;

if (!DATABASE_URL) {
  // eslint-disable-next-line no-console
  console.warn('[integration] TEST_DATABASE_URL not set — booking integration tests skipped.');
}

const SCHEDULE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const JOURNEY_DATE = '2026-12-24';

describeIfDb('booking integration (real PostgreSQL)', () => {
  let prisma: PrismaService;
  let bookSeat: BookSeat;
  let seatCatalog: PrismaSeatCatalog;

  beforeAll(async () => {
    process.env.DATABASE_URL = DATABASE_URL;
    prisma = new PrismaService();

    // Fresh schema every run: apply the handwritten migrations in order.
    execFileSync(NPX, ['prisma', 'migrate', 'deploy'], {
      cwd: resolve(__dirname, '../..'),
      env: { ...process.env, DATABASE_URL },
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });

    await seed(prisma);

    seatCatalog = new PrismaSeatCatalog(prisma);
    const bookings = new PrismaBookingRepository(prisma);
    const schedule = new PrismaScheduleReader(prisma);

    bookSeat = new BookSeat({
      bookings,
      seats: seatCatalog,
      schedule,
      // Offline store: the DB unique index must carry idempotency on its own.
      idempotency: new OfflineIdempotencyStore(),
      holds: { set: async () => undefined, release: async () => undefined },
      fare: FARE_CONFIG,
      holdSeconds: 600,
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('applies the schema: uq_active_seat_claim and the sellable trigger exist', async () => {
    const indexes = await prisma.$queryRaw<{ indexname: string }[]>`
      SELECT indexname FROM pg_indexes WHERE tablename = 'seat_claims'
    `;
    expect(indexes.map((i) => i.indexname)).toContain('uq_active_seat_claim');

    const triggers = await prisma.$queryRaw<{ tgname: string }[]>`
      SELECT tgname FROM pg_trigger WHERE tgname = 'trg_seat_claim_sellable'
    `;
    expect(triggers).toHaveLength(1);
  });

  it('books a seat and writes the outbox event in the SAME transaction', async () => {
    const { booking } = await bookSeat.execute(baseCommand('itest-key-0001'));

    expect(booking.pnr).toMatch(/^[A-Z0-9]{6,8}$/);

    const claims = await prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(*)::bigint AS n FROM seat_claims WHERE booking_id = ${booking.id}::uuid
    `;
    expect(Number(claims[0].n)).toBe(1);

    const events = await prisma.$queryRaw<{ event_type: string }[]>`
      SELECT event_type FROM outbox_messages WHERE aggregate_id = ${booking.id}::uuid
    `;
    expect(events.map((e) => e.event_type)).toContain('BookingCreated');
  });

  it('V1: two bookings racing for one seat → exactly one winner (§8.4)', async () => {
    const results = await Promise.allSettled([
      bookSeat.execute(baseCommand('itest-race-0001', { carriage: 'C', seatNo: '1' })),
      bookSeat.execute(baseCommand('itest-race-0002', { carriage: 'C', seatNo: '1' })),
    ]);

    const wins = results.filter((r) => r.status === 'fulfilled');
    const losses = results.filter((r) => r.status === 'rejected');

    expect(wins).toHaveLength(1);
    expect(losses).toHaveLength(1);
    expect((losses[0] as PromiseRejectedResult).reason).toMatchObject({ status: 409 });

    const active = await prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(*)::bigint AS n FROM seat_claims
       WHERE schedule_id = ${SCHEDULE_ID}::uuid
         AND journey_date = ${JOURNEY_DATE}::date
         AND carriage = 'C' AND seat_no = '1' AND status = 'ACTIVE'
    `;
    expect(Number(active[0].n)).toBe(1); // INV-S01
  });

  it('V9: replaying the same Idempotency-Key creates ONE booking', async () => {
    const first = await bookSeat.execute(baseCommand('itest-idem-0001', { carriage: 'D', seatNo: '1' }));
    const second = await bookSeat.execute(baseCommand('itest-idem-0001', { carriage: 'D', seatNo: '1' }));

    expect(second.replayed).toBe(true);
    expect(second.booking.pnr).toBe(first.booking.pnr);

    const rows = await prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(*)::bigint AS n FROM bookings WHERE idempotency_key = 'itest-idem-0001'
    `;
    expect(Number(rows[0].n)).toBe(1);
  });

  it('rejects a retired seat with 409 rather than claiming it', async () => {
    await prisma.$executeRaw`
      UPDATE seat_maps SET sellable = false
       WHERE schedule_id = ${SCHEDULE_ID}::uuid AND carriage = 'E' AND seat_no = '1'
    `;

    await expect(
      bookSeat.execute(baseCommand('itest-retired-001', { carriage: 'E', seatNo: '1' })),
    ).rejects.toMatchObject({ code: 'SEAT_UNAVAILABLE', status: 409 });

    const active = await prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(*)::bigint AS n FROM seat_claims
       WHERE schedule_id = ${SCHEDULE_ID}::uuid AND carriage = 'E' AND seat_no = '1' AND status = 'ACTIVE'
    `;
    expect(Number(active[0].n)).toBe(0);
  });

  it('releases the claim when the scheduler expires a PENDING booking (RC-03)', async () => {
    const { booking } = await bookSeat.execute(baseCommand('itest-expire-001', { carriage: 'F', seatNo: '1' }));

    // Force the hold into the past using the database clock.
    await prisma.$executeRaw`
      UPDATE bookings SET expires_at = now() - interval '1 second' WHERE id = ${booking.id}::uuid
    `;

    const ids = await prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM bookings WHERE status = 'PENDING' AND expires_at <= now() LIMIT 10
    `;
    expect(ids.map((i) => i.id)).toContain(booking.id);

    const expired = await new PrismaBookingRepository(prisma).expirePending(booking.id);
    expect(expired?.pnr).toBe(booking.pnr);
    expect(expired?.releasedSeats).toHaveLength(1);

    const claim = await prisma.$queryRaw<{ status: string }[]>`
      SELECT status FROM seat_claims WHERE booking_id = ${booking.id}::uuid
    `;
    expect(claim[0].status).toBe('RELEASED');

    // Second sweep is a no-op — the conditional UPDATE is the guard (RC-03).
    const again = await new PrismaBookingRepository(prisma).expirePending(booking.id);
    expect(again).toBeNull();
  });
});

// ── helpers ─────────────────────────────────────────────────────────────────

function baseCommand(idempotencyKey: string, seat?: { carriage: string; seatNo: string }) {
  return {
    userId: '11111111-1111-4111-8111-111111111111',
    idempotencyKey,
    scheduleId: SCHEDULE_ID,
    journeyDate: JOURNEY_DATE,
    passengers: [{ fullName: 'Integration Tester', fareType: 'SINGLE' as const }],
    seats: seat ? [{ carriage: seat.carriage, seatNo: seat.seatNo }] : undefined,
  };
}

/** No Redis in the integration environment — the DB must be sufficient. */
class OfflineIdempotencyStore {
  async get(): Promise<null> {
    return null;
  }
  async put(): Promise<void> {
    /* no-op */
  }
}

async function seed(prisma: PrismaService): Promise<void> {
  await prisma.$executeRaw`DELETE FROM seat_claims`;
  await prisma.$executeRaw`DELETE FROM outbox_messages`;
  await prisma.$executeRaw`DELETE FROM booking_passengers`;
  await prisma.$executeRaw`DELETE FROM bookings`;
  await prisma.$executeRaw`DELETE FROM seat_maps`;
  await prisma.$executeRaw`DELETE FROM schedules`;

  await prisma.$executeRaw`
    INSERT INTO schedules (id, train_code, origin_station, destination_station,
                           journey_date, departure_at, arrival_at)
    VALUES (${SCHEDULE_ID}::uuid, 'IC-101', 'CENTRAL', 'NORTH',
            ${JOURNEY_DATE}::date,
            ${JOURNEY_DATE}::date + interval '09:00',
            ${JOURNEY_DATE}::date + interval '12:30')
  `;

  const seats: [string, string, string][] = [
    ['A', '1', 'STANDARD'],
    ['A', '2', 'STANDARD'],
    ['C', '1', 'STANDARD'],
    ['D', '1', 'STANDARD'],
    ['E', '1', 'STANDARD'],
    ['F', '1', 'STANDARD'],
    ['W', '1', 'ACCESSIBLE'],
  ];
  for (const [carriage, seatNo, cls] of seats) {
    await prisma.$executeRaw`
      INSERT INTO seat_maps (schedule_id, carriage, seat_no, travel_class, features)
      VALUES (${SCHEDULE_ID}::uuid, ${carriage}, ${seatNo}, ${cls}::travel_class, '["window"]'::jsonb)
    `;
  }

  await prisma.$executeRaw`
    INSERT INTO users (id, email, full_name)
    VALUES ('11111111-1111-4111-8111-111111111111'::uuid, 'itest@example.com', 'Integration Tester')
    ON CONFLICT (id) DO NOTHING
  `;
}
