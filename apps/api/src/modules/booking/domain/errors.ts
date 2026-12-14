import { ConflictError, NotFoundError, UnprocessableError, ValidationError } from '../../../shared/kernel/errors.ts';
import type { ErrorDetail } from '../../../shared/kernel/errors.ts';

/** Booking-specific errors. All map onto api/openapi.yaml ErrorCodes. */

export class ScheduleNotFoundError extends NotFoundError {
  constructor() {
    super('TRAIN_NOT_FOUND', 'No schedule matches that reference.');
  }
}

export class BookingNotFoundError extends NotFoundError {
  constructor() {
    super('BOOKING_NOT_FOUND', 'No booking matches that reference.');
  }
}

/** Seat does not exist in seat_maps for this run → 400 (database-design §8.4). */
export class SeatNotFoundError extends ValidationError {
  constructor(field: string) {
    super('That seat does not exist on this train.', [{ field, issue: 'unknown seat' }]);
  }
}

/** Seat exists but is not sellable, or was claimed concurrently → 409. */
export class SeatUnavailableError extends ConflictError {
  constructor(seatLabel: string, details?: ErrorDetail[]) {
    super('SEAT_UNAVAILABLE', `Seat ${seatLabel} is no longer available.`, details);
  }
}

/** No sellable seat remains in the requested class → 409. */
export class ClassSoldOutError extends ConflictError {
  constructor(travelClass?: string) {
    super(
      'CLASS_SOLD_OUT',
      travelClass ? `No seats remain in ${travelClass}.` : 'No seats remain in this class.',
    );
  }
}

/** Same Idempotency-Key, different payload or different owner → 409. */
export class IdempotencyKeyReusedError extends ConflictError {
  constructor() {
    super('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different request.');
  }
}

export class IllegalTransitionError extends ConflictError {
  constructor(message = 'The booking is not in a state that allows this operation.') {
    super('ILLEGAL_TRANSITION', message);
  }
}

/** Promo supplied but no matching promotion exists (BR-07) → 422. */
export class PromoInvalidError extends UnprocessableError {
  constructor(promoCode: string) {
    super('FARE_RULE_VIOLATION', `Promo code "${promoCode}" is not valid for this journey.`, [
      { field: 'promoCode', issue: 'not recognised or expired' },
    ]);
  }
}

// ── Internal signals raised by the repository after a unique violation ──────
// Never returned to a client directly: the use case classifies them.

/** `uq_bookings_pnr` — astronomically rare; retry once with a fresh PNR. */
export class DuplicatePnrError extends Error {
  constructor() {
    super('uq_bookings_pnr violated');
    this.name = 'DuplicatePnrError';
  }
}

/** `uq_bookings_idem` — replay or reject, never a second booking (RC-09). */
export class IdempotencyConflictError extends Error {
  constructor() {
    super('uq_bookings_idem violated');
    this.name = 'IdempotencyConflictError';
  }
}

/** `uq_active_seat_claim` — a business outcome, never retried (§6.1). */
export class SeatClaimConflictError extends Error {
  constructor() {
    super('uq_active_seat_claim violated');
    this.name = 'SeatClaimConflictError';
  }
}

/** `trg_seat_claim_sellable` / FK `23503` — seat retired between check and insert. */
export class SeatRetiredError extends Error {
  constructor() {
    super('seat not sellable at claim time');
    this.name = 'SeatRetiredError';
  }
}
