import type { BookingPassengerRow } from './booking.ts';
import type { BookingStatus } from './booking-status.ts';
import type { FareBreakdown } from './fare.ts';
import type { OutboxEvent } from './events.ts';
import type { SeatCandidate, SeatRef, TravelClass } from './seat-claim.ts';

/** Persisted booking as the application layer sees it (mapped from rows). */
export interface BookingRecord {
  id: string;
  pnr: string;
  userId: string | null;
  status: BookingStatus;
  scheduleId: string;
  journeyDate: string; // YYYY-MM-DD, local station date
  totalAmount: number;
  currency: string;
  fareBreakdown: FareBreakdown;
  expiresAt: Date;
  confirmedAt: Date | null;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  passengers: BookingPassengerRow[];
  seatClaims: { carriage: string; seatNo: string; travelClass: TravelClass; status: 'ACTIVE' | 'RELEASED' }[];
}

export interface CreateBookingInput {
  pnr: string;
  userId: string;
  scheduleId: string;
  journeyDate: string;
  holdSeconds: number;
  idempotencyKey: string;
  totalAmount: number;
  currency: string;
  fareBreakdown: FareBreakdown;
  passengers: BookingPassengerRow[];
  claims: SeatRef[];
  /**
   * BookingCreated — inserted in the SAME transaction (INV-G01).
   * A factory, because the aggregate id and the DB-clock `expires_at` only
   * exist once the row is written (RC-12: expiry from `now()`).
   */
  createEvent: (created: { id: string; pnr: string; expiresAt: Date }) => OutboxEvent;
}

export interface CreateBookingResult {
  id: string;
  pnr: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListBookingsOptions {
  status?: BookingStatus;
  page: number;
  limit: number;
}

export interface ScheduleRun {
  id: string;
  journeyDate: string;
  /** True when journey_date >= current_date on the DB clock (RC-12). */
  bookable: boolean;
}

/**
 * BookingRepository port (domain/ports.ts).
 *
 * `createWithClaims` is THE transaction: bookings → booking_passengers →
 * seat_claims → outbox, in the global lock order (database-design §7.1),
 * inserts only, no network I/O (INV-G02). It throws DuplicatePnrError /
 * IdempotencyConflictError / SeatClaimConflictError on unique violations —
 * classified by the use case, never surfaced raw.
 */
export interface BookingRepository {
  createWithClaims(input: CreateBookingInput): Promise<CreateBookingResult>;

  /** ownerUserId enforces INV-G04/BR-31 at the query, not in a branch. */
  findByPnr(pnr: string, ownerUserId?: string): Promise<BookingRecord | null>;

  findByIdempotencyKey(key: string): Promise<BookingRecord | null>;

  listByUser(userId: string, options: ListBookingsOptions): Promise<{ rows: BookingRecord[]; total: number }>;

  /** Ids of PENDING bookings past expires_at (scheduler scan). */
  findExpiredPendingIds(limit: number): Promise<string[]>;

  /**
   * Expire one booking in its own transaction:
   * `UPDATE … WHERE status='PENDING'` → 0 rows means another instance won
   * (RC-03) and the call is a no-op. Releases its ACTIVE claims and writes
   * BookingExpired to the outbox in the same transaction (INV-G01).
   */
  expirePending(bookingId: string): Promise<ExpiredBooking | null>;
}

export interface ExpiredBooking {
  pnr: string;
  scheduleId: string;
  journeyDate: string;
  releasedSeats: SeatRef[];
}

/** Reads of the run being booked — schedule module ACL once it exists. */
export interface ScheduleReader {
  findRun(scheduleId: string): Promise<ScheduleRun | null>;
}

/**
 * Seat catalogue: what can be claimed for a run (domain-model §1.4).
 * Reads seat_maps + ACTIVE claims; the unique index remains the arbiter —
 * these reads are advisory pre-checks (concurrency §5.1 Phase 1).
 */
export interface SeatCatalog {
  seatExists(scheduleId: string, carriage: string, seatNo: string): Promise<{ travelClass: TravelClass; sellable: boolean } | null>;

  /** Free (sellable, unclaimed) seats, deterministic order. */
  findFreeSeats(scheduleId: string, journeyDate: string, limit: number): Promise<SeatCandidate[]>;

  /** Free sellable seats in one class — used to classify 23505 (§8.4). */
  countFreeInClass(scheduleId: string, journeyDate: string, travelClass: TravelClass): Promise<number>;
}

/** Fast-path idempotency probe; the DB unique index is authoritative. */
export interface StoredIdempotency {
  userId: string;
  pnr: string;
  requestHash: string;
}

export interface IdempotencyStore {
  get(key: string): Promise<StoredIdempotency | null>;
  put(key: string, value: StoredIdempotency, ttlSeconds: number): Promise<void>;
}

/** Redis soft holds — advisory checkout UX only (ADR-003). */
export interface HoldCache {
  set(scheduleId: string, journeyDate: string, seats: SeatRef[], ttlSeconds: number): Promise<void>;
  release(scheduleId: string, journeyDate: string, seats: SeatRef[]): Promise<void>;
}

// DI tokens — infrastructure implements these ports (DIP, ADR-001).
export const BOOKING_REPOSITORY = Symbol('BOOKING_REPOSITORY');
export const SEAT_CATALOG = Symbol('SEAT_CATALOG');
export const SCHEDULE_READER = Symbol('SCHEDULE_READER');
export const IDEMPOTENCY_STORE = Symbol('IDEMPOTENCY_STORE');
export const HOLD_CACHE = Symbol('HOLD_CACHE');
