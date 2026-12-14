import { createHash } from 'node:crypto';
import { Booking } from '../domain/booking.ts';
import {
  ClassSoldOutError,
  DuplicatePnrError,
  IdempotencyConflictError,
  IdempotencyKeyReusedError,
  PromoInvalidError,
  ScheduleNotFoundError,
  SeatClaimConflictError,
  SeatNotFoundError,
  SeatRetiredError,
  SeatUnavailableError,
} from '../domain/errors.ts';
import { bookingCreatedEvent } from '../domain/events.ts';
import { calculateFare, FareConfig } from '../domain/fare.ts';
import { ValidationError } from '../../../shared/kernel/errors.ts';
import { AppError } from '../../../shared/kernel/errors.ts';
import {
  BookingRecord,
  BookingRepository,
  HoldCache,
  IdempotencyStore,
  ScheduleReader,
  SeatCatalog,
} from '../domain/ports.ts';
import { generatePnr } from '../domain/pnr.ts';
import {
  SeatCandidate,
  SeatPreference,
  SeatRef,
  TRAVEL_CLASSES,
  matchesPreference,
  sameSeat,
} from '../domain/seat-claim.ts';
import type { CreateBookingCommand } from './dto/create-booking.command.ts';

export interface BookSeatDeps {
  bookings: BookingRepository;
  seats: SeatCatalog;
  schedule: ScheduleReader;
  idempotency: IdempotencyStore;
  holds: HoldCache;
  fare: FareConfig;
  holdSeconds: number;
}

export interface BookSeatResult {
  booking: BookingRecord;
  replayed: boolean;
}

const MAX_PNR_ATTEMPTS = 2; // collision → regenerate once (concurrency §6.2)
const AUTO_ASSIGN_SCAN_LIMIT = 400;
const IDEM_TTL_SECONDS = 24 * 60 * 60; // concurrency §6.4

/**
 * book-seat — one use case, one transaction (project-structure:
 * "one file = one use case = one tx").
 *
 * Order mirrors concurrency.md §5.1 three-phase rule:
 *   Phase 1 (no tx): idempotency probe · schedule read · seat validation ·
 *                    auto-assign · fare (pure) · aggregate invariants
 *   Phase 2 (ONE tx): bookings → booking_passengers → seat_claims → outbox
 *   Phase 3 (post-commit, INV-G02): Redis hold · idempotency probe write
 *
 * The partial unique index `uq_active_seat_claim` is the arbiter; a lost
 * race surfaces as 409 and is **never retried server-side** (§6.1).
 */
export class BookSeat {
  constructor(private readonly deps: BookSeatDeps) {}

  async execute(cmd: CreateBookingCommand): Promise<BookSeatResult> {
    const { bookings, seats, schedule, idempotency } = this.deps;

    this.validateCommand(cmd);
    const requestHash = hashRequest(cmd);

    // ── Phase 1a · idempotency fast path (Redis, disposable) ──────────────
    const stored = await idempotency.get(cmd.idempotencyKey);
    if (stored) {
      if (stored.userId !== cmd.userId || stored.requestHash !== requestHash) {
        throw new IdempotencyKeyReusedError();
      }
      const existing = await bookings.findByPnr(stored.pnr, cmd.userId);
      if (existing) return { booking: existing, replayed: true };
      // Stale probe (row purged / Redis outlived the row): fall through —
      // the DB unique index is authoritative (ADR-002).
    }

    // ── Phase 1b · the run being booked ──────────────────────────────────
    const run = await schedule.findRun(cmd.scheduleId);
    if (!run) throw new ScheduleNotFoundError();
    if (cmd.journeyDate !== run.journeyDate) {
      throw new ValidationError('journeyDate must match the schedule operating day.', [
        { field: 'journeyDate', issue: `must be ${run.journeyDate}` },
      ]);
    }
    if (!run.bookable) {
      throw new ValidationError('journeyDate must be today or later.', [
        { field: 'journeyDate', issue: 'date is in the past' },
      ]);
    }

    // ── Phase 1c · explicit seats exist & sellable (BR-03) ───────────────
    const explicit = await this.validateExplicitSeats(cmd, seats);

    // ── Phase 1d · resolve every passenger to exactly one seat ───────────
    const resolved = await this.resolveSeats(cmd, seats, explicit);

    // ── Phase 1e · fare — server-side only (P3); the client never sends money
    const farePassengers = cmd.passengers.map((p, i) => ({
      fareType: p.fareType,
      travelClass: resolved[i].travelClass,
    }));
    const fare = calculateFare(farePassengers, this.deps.fare, cmd.promoCode);
    if (!fare.ok) throw new PromoInvalidError(fare.promoCode);

    const passengerRows = cmd.passengers.map((p, i) => ({
      seq: i + 1,
      fullName: p.fullName,
      dateOfBirth: p.dateOfBirth ?? null,
      fareType: p.fareType,
      fareAmount: fare.perPassenger[i],
      idDocumentRef: p.idDocumentRef ?? null,
    }));

    // Aggregate invariants (BR-01/BR-02/BR-08) before any transaction opens.
    Booking.create({
      pnr: generatePnr(),
      userId: cmd.userId,
      scheduleId: cmd.scheduleId,
      journeyDate: cmd.journeyDate,
      status: 'PENDING',
      totalAmount: fare.breakdown.total,
      currency: fare.breakdown.currency,
      fareBreakdown: fare.breakdown,
      expiresAt: null,
      passengers: passengerRows,
      claims: resolved,
    });

    // ── Phase 2 · THE transaction ─────────────────────────────────────────
    for (let attempt = 1; attempt <= MAX_PNR_ATTEMPTS; attempt += 1) {
      const pnr = generatePnr();
      try {
        const created = await bookings.createWithClaims({
          pnr,
          userId: cmd.userId,
          scheduleId: cmd.scheduleId,
          journeyDate: cmd.journeyDate,
          holdSeconds: this.deps.holdSeconds,
          idempotencyKey: cmd.idempotencyKey,
          totalAmount: fare.breakdown.total,
          currency: fare.breakdown.currency,
          fareBreakdown: fare.breakdown,
          passengers: passengerRows,
          claims: resolved,
          // The repository supplies the real id / expiresAt (DB clock, RC-12)
          // when it writes the row, then builds this event in the same tx.
          createEvent: (ctx) =>
            bookingCreatedEvent({
              bookingId: ctx.id,
              pnr: ctx.pnr,
              scheduleId: cmd.scheduleId,
              journeyDate: cmd.journeyDate,
              expiresAt: ctx.expiresAt,
            }),
        });

        // ── Phase 3 · post-commit, fire-and-forget (INV-G02) ─────────────
        const record: BookingRecord = {
          id: created.id,
          pnr: created.pnr,
          userId: cmd.userId,
          status: 'PENDING',
          scheduleId: cmd.scheduleId,
          journeyDate: cmd.journeyDate,
          totalAmount: fare.breakdown.total,
          currency: fare.breakdown.currency,
          fareBreakdown: fare.breakdown,
          expiresAt: created.expiresAt,
          confirmedAt: null,
          cancelledAt: null,
          createdAt: created.createdAt,
          updatedAt: created.updatedAt,
          passengers: passengerRows,
          seatClaims: resolved.map((r) => ({
            carriage: r.carriage,
            seatNo: r.seatNo,
            travelClass: r.travelClass,
            status: 'ACTIVE' as const,
          })),
        };

        await this.postCommit(cmd, record, resolved);
        return { booking: record, replayed: false };
      } catch (err) {
        if (err instanceof DuplicatePnrError) {
          if (attempt < MAX_PNR_ATTEMPTS) continue; // documented single retry
          throw new AppError('INTERNAL_ERROR', 500, 'Could not allocate a booking reference.');
        }
        if (err instanceof IdempotencyConflictError) return this.replayOrFail(cmd, requestHash);
        if (err instanceof SeatClaimConflictError) {
          throw await this.classifySeatConflict(cmd, resolved, seats);
        }
        if (err instanceof SeatRetiredError) {
          // Retired between the Phase-1 pre-check and the insert (§8.4).
          throw new SeatUnavailableError('was retired while your request was in flight');
        }
        throw err;
      }
    }
    /* istanbul ignore next — loop always returns or throws */
    throw new AppError('INTERNAL_ERROR', 500, 'Could not allocate a booking reference.');
  }

  // ── Phase 1 helpers ─────────────────────────────────────────────────────

  private validateCommand(cmd: CreateBookingCommand): void {
    if (cmd.passengers.length < 1 || cmd.passengers.length > 9) {
      throw new ValidationError('A booking must contain between 1 and 9 passengers.', [
        { field: 'passengers', issue: `expected 1–9 entries, got ${cmd.passengers.length}` },
      ]);
    }
    if (cmd.seats && cmd.seats.length > cmd.passengers.length) {
      throw new ValidationError('A booking may claim at most one seat per passenger.', [
        { field: 'seats', issue: `${cmd.seats.length} seats for ${cmd.passengers.length} passengers` },
      ]);
    }
  }

  private async validateExplicitSeats(
    cmd: CreateBookingCommand,
    catalog: SeatCatalog,
  ): Promise<{ index: number; ref: SeatRef }[]> {
    const explicit: { index: number; ref: SeatRef }[] = [];
    const seen: SeatRef[] = [];

    for (const [i, sel] of (cmd.seats ?? []).entries()) {
      if (!sel.carriage || !sel.seatNo) continue; // preference-only or absent → auto-assign
      const field = `seats[${i}]`;
      const seat = await catalog.seatExists(cmd.scheduleId, sel.carriage, sel.seatNo);
      if (!seat) throw new SeatNotFoundError(field);
      if (!seat.sellable) {
        throw new SeatUnavailableError(`${sel.carriage}-${sel.seatNo}`, [
          { field, issue: 'seat is not sellable' },
        ]);
      }
      const ref: SeatRef = { carriage: sel.carriage, seatNo: sel.seatNo, travelClass: seat.travelClass };
      if (seen.some((s) => sameSeat(s, ref))) {
        throw new ValidationError('The same seat cannot be selected twice.', [
          { field, issue: `duplicate seat ${ref.carriage}-${ref.seatNo}` },
        ]);
      }
      seen.push(ref);
      explicit.push({ index: i, ref });
    }
    return explicit;
  }

  /**
   * BR-02/BR-08: every passenger ends up with exactly one seat; explicit
   * selections win, the rest are auto-assigned from the free-seat list.
   * ACCESSIBLE-class seats are reserved unless explicitly requested (the
   * eligibility attribute does not exist in the schema yet — BR-04 TODO).
   */
  private async resolveSeats(
    cmd: CreateBookingCommand,
    catalog: SeatCatalog,
    explicit: { index: number; ref: SeatRef }[],
  ): Promise<SeatRef[]> {
    const resolved: (SeatRef | undefined)[] = new Array(cmd.passengers.length);
    for (const e of explicit) resolved[e.index] = e.ref;

    const pending: number[] = [];
    for (let i = 0; i < resolved.length; i += 1) if (resolved[i] === undefined) pending.push(i);
    if (pending.length === 0) return resolved as SeatRef[];

    const candidates = await catalog.findFreeSeats(cmd.scheduleId, cmd.journeyDate, AUTO_ASSIGN_SCAN_LIMIT);
    const taken = explicit.map((e) => e.ref);
    const pool = candidates.filter((c) => !taken.some((t) => sameSeat(t, c)));

    for (const passengerIndex of pending) {
      const preference: SeatPreference = cmd.seats?.[passengerIndex]?.preference ?? 'ANY';
      const chosen = pickSeat(pool, preference, taken);
      if (!chosen) throw new ClassSoldOutError(); // class or train exhausted
      resolved[passengerIndex] = {
        carriage: chosen.carriage,
        seatNo: chosen.seatNo,
        travelClass: chosen.travelClass,
      };
      taken.push(resolved[passengerIndex]!);
      pool.splice(pool.indexOf(chosen), 1);
    }
    return resolved as SeatRef[];
  }

  // ── Phase 2 failure classification ──────────────────────────────────────

  private async replayOrFail(
    cmd: CreateBookingCommand,
    requestHash: string,
  ): Promise<BookSeatResult> {
    const existing = await this.deps.bookings.findByIdempotencyKey(cmd.idempotencyKey);
    if (existing && existing.userId === cmd.userId) {
      await this.deps.idempotency
        .put(cmd.idempotencyKey, { userId: cmd.userId, pnr: existing.pnr, requestHash }, IDEM_TTL_SECONDS)
        .catch(() => undefined);
      return { booking: existing, replayed: true };
    }
    throw new IdempotencyKeyReusedError();
  }

  private async classifySeatConflict(
    cmd: CreateBookingCommand,
    claimed: SeatRef[],
    catalog: SeatCatalog,
  ): Promise<Error> {
    // "Pre-classified" (database-design §8.4): if every class we touched is
    // now full, the caller sees CLASS_SOLD_OUT; otherwise the specific seat
    // was taken. No server-side retry either way (concurrency §6.1).
    const classes = [...new Set(claimed.map((c) => c.travelClass))];
    const freeCounts = await Promise.all(
      classes.map((tc) => catalog.countFreeInClass(cmd.scheduleId, cmd.journeyDate, tc)),
    );
    if (freeCounts.every((n) => n === 0)) return new ClassSoldOutError();
    return new SeatUnavailableError('was claimed by another booking');
  }

  // ── Phase 3 ─────────────────────────────────────────────────────────────

  private async postCommit(
    cmd: CreateBookingCommand,
    record: BookingRecord,
    claims: SeatRef[],
  ): Promise<void> {
    try {
      await this.deps.holds.set(cmd.scheduleId, cmd.journeyDate, claims, this.deps.holdSeconds);
    } catch {
      /* advisory only — a lost hold costs one wasted checkout (ADR-003) */
    }
    try {
      await this.deps.idempotency.put(
        cmd.idempotencyKey,
        { userId: cmd.userId, pnr: record.pnr, requestHash: hashRequest(cmd) },
        IDEM_TTL_SECONDS,
      );
    } catch {
      /* fast path only — DB unique index remains authoritative */
    }
  }
}

/**
 * Deterministic best-effort pick: preference match first, then class
 * priority, never an ACCESSIBLE-class seat unless asked for (BR-04).
 */
function pickSeat(
  pool: SeatCandidate[],
  preference: SeatPreference,
  alreadyTaken: SeatRef[],
): SeatCandidate | undefined {
  const classPriority = (tc: SeatCandidate['travelClass']): number =>
    tc === 'ACCESSIBLE' && preference !== 'ACCESSIBLE'
      ? TRAVEL_CLASSES.length // reserved — sort last
      : TRAVEL_CLASSES.indexOf(tc);

  const ordered = pool
    .filter((c) => !alreadyTaken.some((t) => sameSeat(t, c)))
    .filter((c) => c.travelClass !== 'ACCESSIBLE' || preference === 'ACCESSIBLE')
    .sort(
      (a, b) =>
        classPriority(a.travelClass) - classPriority(b.travelClass) ||
        a.carriage.localeCompare(b.carriage) ||
        a.seatNo.localeCompare(b.seatNo),
    );

  return ordered.find((c) => matchesPreference(c, preference)) ?? ordered[0];
}

/** Stable hash of the request payload for IDEMPOTENCY_KEY_REUSED detection (P11). */
export function hashRequest(cmd: CreateBookingCommand): string {
  const canonical = JSON.stringify({
    scheduleId: cmd.scheduleId,
    journeyDate: cmd.journeyDate,
    passengers: cmd.passengers.map((p) => [
      p.fullName,
      p.dateOfBirth ?? null,
      p.fareType,
      p.idDocumentRef ?? null,
    ]),
    seats: (cmd.seats ?? []).map((s) => [s.carriage ?? null, s.seatNo ?? null, s.preference ?? null]),
    promoCode: cmd.promoCode ?? null,
  });
  return createHash('sha256').update(canonical).digest('hex');
}
