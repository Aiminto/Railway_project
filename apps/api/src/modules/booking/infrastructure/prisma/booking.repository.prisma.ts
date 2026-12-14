import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../../shared/prisma/prisma.service.ts';
import { withTransaction, Tx } from '../../../../shared/prisma/transaction.ts';
import {
  DuplicatePnrError,
  IdempotencyConflictError,
  SeatClaimConflictError,
  SeatRetiredError,
} from '../../domain/errors.ts';
import {
  BookingRecord,
  BookingRepository,
  CreateBookingInput,
  CreateBookingResult,
  ExpiredBooking,
  ListBookingsOptions,
} from '../../domain/ports.ts';
import type { FareBreakdown } from '../../domain/fare.ts';

/**
 * The transactional core of the booking feature (ADR-009: raw SQL is
 * localized to repositories; the rest of the app uses Prisma's typed API).
 *
 * `createWithClaims` is the canonical booking transaction from
 * database-design §7.3 — bookings → booking_passengers → seat_claims →
 * outbox, in the global lock order (§7.1), inserts only, no network I/O
 * (INV-G02). Uniqueness errors are translated into typed domain signals;
 * the use case decides what the client sees, never a raw SQLSTATE.
 */
@Injectable()
export class PrismaBookingRepository implements BookingRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createWithClaims(input: CreateBookingInput): Promise<CreateBookingResult> {
    try {
      return await withTransaction(this.prisma, (tx) => this.insertAll(tx, input));
    } catch (err) {
      throw classifyUniqueViolation(err);
    }
  }

  private async insertAll(tx: Tx, input: CreateBookingInput): Promise<CreateBookingResult> {
    // ── 1. booking row — an idempotency replay fails HERE, before any seat
    //       is touched (database-design §7.3 step 1). ─────────────────────
    const [booking] = await tx.$queryRaw<
      { id: string; pnr: string; expires_at: Date; created_at: Date; updated_at: Date }[]
    >`
      INSERT INTO bookings (
        pnr, user_id, schedule_id, journey_date, status,
        total_amount, currency, idempotency_key, expires_at, fare_breakdown
      ) VALUES (
        ${input.pnr},
        ${input.userId}::uuid,
        ${input.scheduleId}::uuid,
        ${input.journeyDate}::date,
        'PENDING',
        ${input.totalAmount}::bigint,
        ${input.currency},
        ${input.idempotencyKey},
        now() + make_interval(secs => ${input.holdSeconds}),   -- RC-12: DB clock
        ${JSON.stringify(input.fareBreakdown)}::jsonb
      )
      RETURNING id, pnr, expires_at, created_at, updated_at
    `;
    if (!booking) throw new Error('booking insert returned no row');

    // ── 2. passengers ────────────────────────────────────────────────────
    const passengerValues = Prisma.join(
      input.passengers.map(
        (p) =>
          Prisma.sql`(${booking.id}::uuid, ${p.seq}::smallint, ${p.fullName}, ${p.dateOfBirth ?? null}::date, ${
            p.idDocumentRef ?? null
          }, ${p.fareType}::fare_type, ${p.fareAmount}::bigint)`,
      ),
      ',\n        ',
    );
    await tx.$executeRaw`
      INSERT INTO booking_passengers
        (booking_id, seq, full_name, date_of_birth, id_doc_ref, fare_type, fare_amount)
      VALUES ${passengerValues}
    `;

    // ── 3. the claims: uq_active_seat_claim is the arbiter ───────────────
    const claimValues = Prisma.join(
      input.claims.map(
        (c) =>
          Prisma.sql`(${booking.id}::uuid, ${input.scheduleId}::uuid, ${input.journeyDate}::date, ${
            c.carriage
          }, ${c.seatNo}, ${c.travelClass}::travel_class, 'ACTIVE')`,
      ),
      ',\n        ',
    );
    await tx.$executeRaw`
      INSERT INTO seat_claims
        (booking_id, schedule_id, journey_date, carriage, seat_no, travel_class, status)
      VALUES ${claimValues}
    `;

    // ── 4. outbox event, SAME transaction (INV-G01) ──────────────────────
    const event = input.createEvent({
      id: booking.id,
      pnr: booking.pnr,
      expiresAt: booking.expires_at,
    });
    await tx.$executeRaw`
      INSERT INTO outbox_messages (event_id, event_type, aggregate_id, payload)
      VALUES (${event.eventId}, ${event.eventType}, ${event.aggregateId}::uuid, ${JSON.stringify(
        event.payload,
      )}::jsonb)
    `;

    return {
      id: booking.id,
      pnr: booking.pnr,
      expiresAt: booking.expires_at,
      createdAt: booking.created_at,
      updatedAt: booking.updated_at,
    };
  }

  async findByPnr(pnr: string, ownerUserId?: string): Promise<BookingRecord | null> {
    // INV-G04 / BR-31: the ownership predicate lives in the WHERE clause, so
    // another user's PNR is indistinguishable from a missing one (404, not 403).
    const rows = await this.prisma.$queryRaw<RawBooking[]>`
      SELECT b.id, b.pnr, b.user_id, b.status, b.schedule_id,
             to_char(b.journey_date, 'YYYY-MM-DD') AS journey_date,
             b.total_amount, b.currency, b.fare_breakdown, b.expires_at,
             b.confirmed_at, b.cancelled_at, b.created_at, b.updated_at
        FROM bookings b
       WHERE b.pnr = ${pnr}
         ${ownerUserId === undefined ? Prisma.empty : Prisma.sql`AND b.user_id = ${ownerUserId}::uuid`}
    `;
    return rows[0] ? this.hydrate(rows[0]) : null;
  }

  async findByIdempotencyKey(key: string): Promise<BookingRecord | null> {
    const rows = await this.prisma.$queryRaw<RawBooking[]>`
      SELECT b.id, b.pnr, b.user_id, b.status, b.schedule_id,
             to_char(b.journey_date, 'YYYY-MM-DD') AS journey_date,
             b.total_amount, b.currency, b.fare_breakdown, b.expires_at,
             b.confirmed_at, b.cancelled_at, b.created_at, b.updated_at
        FROM bookings b
       WHERE b.idempotency_key = ${key}
    `;
    return rows[0] ? this.hydrate(rows[0]) : null;
  }

  async listByUser(
    userId: string,
    options: ListBookingsOptions,
  ): Promise<{ rows: BookingRecord[]; total: number }> {
    const offset = (options.page - 1) * options.limit;
    const statusFilter =
      options.status === undefined ? Prisma.empty : Prisma.sql`AND b.status = ${options.status}::booking_status`;

    const [rows, countRows] = await Promise.all([
      this.prisma.$queryRaw<RawBooking[]>`
        SELECT b.id, b.pnr, b.user_id, b.status, b.schedule_id,
               to_char(b.journey_date, 'YYYY-MM-DD') AS journey_date,
               b.total_amount, b.currency, b.fare_breakdown, b.expires_at,
               b.confirmed_at, b.cancelled_at, b.created_at, b.updated_at
          FROM bookings b
         WHERE b.user_id = ${userId}::uuid ${statusFilter}
         ORDER BY b.created_at DESC, b.id DESC
         LIMIT ${options.limit} OFFSET ${offset}
      `,
      this.prisma.$queryRaw<{ total: bigint }[]>`
        SELECT count(*)::bigint AS total
          FROM bookings b
         WHERE b.user_id = ${userId}::uuid ${statusFilter}
      `,
    ]);

    const total = Number(countRows[0]?.total ?? 0n);
    return { rows: await this.hydrateMany(rows), total };
  }

  async findExpiredPendingIds(limit: number): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT b.id
        FROM bookings b
       WHERE b.status = 'PENDING'
         AND b.expires_at <= now()
       ORDER BY b.expires_at
       LIMIT ${limit}
    `;
    return rows.map((r) => r.id);
  }

  async expirePending(bookingId: string): Promise<ExpiredBooking | null> {
    // RC-03: the conditional UPDATE makes concurrent schedulers harmless —
    // exactly one instance wins, the rest see 0 rows and no-op.
    return withTransaction(this.prisma, async (tx) => {
      const updated = await tx.$executeRaw`
        UPDATE bookings
           SET status = 'EXPIRED', cancelled_at = now()
         WHERE id = ${bookingId}::uuid
           AND status = 'PENDING'
           AND expires_at <= now()
      `;
      if (updated === 0) return null;

      const released = await tx.$queryRaw<{ carriage: string; seat_no: string; travel_class: string }[]>`
        UPDATE seat_claims
           SET status = 'RELEASED', released_at = now()
         WHERE booking_id = ${bookingId}::uuid
           AND status = 'ACTIVE'
        RETURNING carriage, seat_no, travel_class
      `;

      const meta = await tx.$queryRaw<{ pnr: string; schedule_id: string; journey_date: string }[]>`
        SELECT pnr, schedule_id::text, to_char(journey_date, 'YYYY-MM-DD') AS journey_date
          FROM bookings WHERE id = ${bookingId}::uuid
      `;
      if (meta.length === 0) return null;

      await tx.$executeRaw`
        INSERT INTO outbox_messages (event_id, event_type, aggregate_id, payload)
        VALUES (${'evt.booking-expired.' + meta[0].pnr}, 'BookingExpired', ${bookingId}::uuid,
                ${JSON.stringify({ pnr: meta[0].pnr })}::jsonb)
        ON CONFLICT (event_id) DO NOTHING
      `;

      return {
        pnr: meta[0].pnr,
        scheduleId: meta[0].schedule_id,
        journeyDate: meta[0].journey_date,
        releasedSeats: released.map((r) => ({
          carriage: r.carriage,
          seatNo: r.seat_no,
          travelClass: r.travel_class as ExpiredBooking['releasedSeats'][number]['travelClass'],
        })),
      };
    });
  }

  // ── row → record ─────────────────────────────────────────────────────────

  private async hydrate(row: RawBooking): Promise<BookingRecord> {
    const [passengers, claims] = await Promise.all([
      this.prisma.$queryRaw<RawPassenger[]>`
        SELECT seq, full_name, to_char(date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
               fare_type, fare_amount, id_doc_ref
          FROM booking_passengers WHERE booking_id = ${row.id}::uuid ORDER BY seq
      `,
      this.prisma.$queryRaw<RawClaim[]>`
        SELECT carriage, seat_no, travel_class, status
          FROM seat_claims WHERE booking_id = ${row.id}::uuid
         ORDER BY carriage, seat_no
      `,
    ]);
    return mapRecord(row, passengers, claims);
  }

  private async hydrateMany(rows: RawBooking[]): Promise<BookingRecord[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const [passengers, claims] = await Promise.all([
      this.prisma.$queryRaw<(RawPassenger & { booking_id: string })[]>`
        SELECT booking_id, seq, full_name, to_char(date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
               fare_type, fare_amount, id_doc_ref
          FROM booking_passengers WHERE booking_id = ANY(${ids}::uuid[])
      `,
      this.prisma.$queryRaw<(RawClaim & { booking_id: string })[]>`
        SELECT booking_id, carriage, seat_no, travel_class, status
          FROM seat_claims WHERE booking_id = ANY(${ids}::uuid[])
      `,
    ]);
    return rows.map((row) =>
      mapRecord(
        row,
        passengers.filter((p) => p.booking_id === row.id),
        claims.filter((c) => c.booking_id === row.id),
      ),
    );
  }
}

// ── row shapes ──────────────────────────────────────────────────────────────

interface RawBooking {
  id: string;
  pnr: string;
  user_id: string | null;
  status: BookingRecord['status'];
  schedule_id: string;
  journey_date: string;
  total_amount: bigint | number;
  currency: string;
  fare_breakdown: FareBreakdown | string | null;
  expires_at: Date;
  confirmed_at: Date | null;
  cancelled_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface RawPassenger {
  seq: number;
  full_name: string;
  date_of_birth: string | null;
  fare_type: string;
  fare_amount: bigint | number;
  id_doc_ref: string | null;
}

interface RawClaim {
  carriage: string;
  seat_no: string;
  travel_class: string;
  status: 'ACTIVE' | 'RELEASED';
}

function mapRecord(row: RawBooking, passengers: RawPassenger[], claims: RawClaim[]): BookingRecord {
  return {
    id: row.id,
    pnr: row.pnr,
    userId: row.user_id,
    status: row.status,
    scheduleId: row.schedule_id,
    journeyDate: row.journey_date,
    totalAmount: Number(row.total_amount),
    currency: row.currency,
    fareBreakdown: normalizeBreakdown(row.fare_breakdown, Number(row.total_amount), row.currency),
    expiresAt: row.expires_at,
    confirmedAt: row.confirmed_at,
    cancelledAt: row.cancelled_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    passengers: passengers.map((p) => ({
      seq: p.seq,
      fullName: p.full_name,
      dateOfBirth: p.date_of_birth,
      fareType: p.fare_type as BookingRecord['passengers'][number]['fareType'],
      fareAmount: Number(p.fare_amount),
      idDocumentRef: p.id_doc_ref,
    })),
    seatClaims: claims.map((c) => ({
      carriage: c.carriage,
      seatNo: c.seat_no,
      travelClass: c.travel_class as BookingRecord['seatClaims'][number]['travelClass'],
      status: c.status,
    })),
  };
}

/**
 * `fare_breakdown` is a jsonb snapshot (BR-05). Parse defensively: a row
 * written before pricing landed (`'{}'`) must still render a complete
 * `FareBreakdown` rather than `undefined` fields in the API response.
 */
function normalizeBreakdown(
  raw: FareBreakdown | string | null | undefined,
  total: number,
  currency: string,
): FareBreakdown {
  let parsed: Partial<FareBreakdown> | undefined;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw) as Partial<FareBreakdown>;
    } catch {
      parsed = undefined;
    }
  } else if (raw && typeof raw === 'object') {
    parsed = raw;
  }

  const minor = (v: unknown, fallback: number): number =>
    typeof v === 'number' && Number.isSafeInteger(v) ? v : fallback;

  return {
    baseFare: minor(parsed?.baseFare, total),
    adjustments: Array.isArray(parsed?.adjustments) ? parsed.adjustments : [],
    taxes: minor(parsed?.taxes, 0),
    fees: minor(parsed?.fees, 0),
    total: minor(parsed?.total, total),
    currency: typeof parsed?.currency === 'string' ? parsed.currency : currency,
    perPassenger: typeof parsed?.perPassenger === 'number' ? parsed.perPassenger : null,
  };
}

/**
 * SQLSTATE → typed domain signal (concurrency.md §6.2, database-design §8.4).
 *
 * Prisma reports unique violations as `P2002` with the violated index in
 * `meta.target`. Everything else (FK `23503`, the sellable trigger's
 * `23514`) arrives with the SQLSTATE buried in `meta` or the message, so
 * the search is deliberately defensive — a miss simply falls through to the
 * exception filter as a 500 rather than a wrong 4xx.
 */
function classifyUniqueViolation(err: unknown): unknown {
  if (!err || typeof err !== 'object') return err;
  const e = err as { code?: string; meta?: Record<string, unknown>; message?: string };

  if (e.code === 'P2002') {
    const target = String(e.meta?.target ?? '');
    if (target.includes('idempotency_key')) return new IdempotencyConflictError();
    if (target.includes('uq_active_seat_claim') || target.includes('schedule_id')) return new SeatClaimConflictError();
    if (target.includes('pnr')) return new DuplicatePnrError();
    return err;
  }

  const sqlState = findSqlState(e);
  const message = e.message ?? String(e.meta?.message ?? '');
  if (sqlState === '23503' || (sqlState === '23514' && message.includes('sellable'))) {
    return new SeatRetiredError();
  }
  return err;
}

/** Best-effort SQLSTATE lookup across the shapes Prisma uses for raw errors. */
function findSqlState(e: { meta?: Record<string, unknown>; message?: string }): string | undefined {
  const candidates: unknown[] = [e.meta?.code, e.meta?.databaseError, e.meta?.message, e.message];
  for (const c of candidates) {
    if (typeof c === 'string') {
      const m = /\b(23503|23505|23514|23502|23505)\b/.exec(c);
      if (m) return m[1];
    }
  }
  return undefined;
}
