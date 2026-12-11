/**
 * Shared error kernel.
 *
 * AppError carries the machine-readable `code` from api/openapi.yaml
 * (`ErrorCode` enum) plus the HTTP status. The global exception filter
 * renders AppError as the standard envelope:
 *
 *   { "error": { "code", "message", "details?" } }
 *
 * Domain/application layers throw AppError subclasses; they never build
 * HTTP responses themselves.
 */

export type ErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'BOOKING_NOT_FOUND'
  | 'TRAIN_NOT_FOUND'
  | 'STATION_NOT_FOUND'
  | 'SEAT_UNAVAILABLE'
  | 'CLASS_SOLD_OUT'
  | 'ILLEGAL_TRANSITION'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'FARE_RULE_VIOLATION'
  | 'RATE_LIMITED'
  | 'GATEWAY_ERROR'
  | 'INTERNAL_ERROR';

export interface ErrorDetail {
  /** Dot/bracket path into the request body, e.g. `seats[0].seatNo` */
  field: string;
  issue: string;
}

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly status: number;
  public readonly details?: ErrorDetail[];

  constructor(code: ErrorCode, status: number, message: string, details?: ErrorDetail[]) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.status = status;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: ErrorDetail[]) {
    super('VALIDATION_FAILED', 400, message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Access token has expired.') {
    super('UNAUTHENTICATED', 401, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'This action is not permitted.') {
    super('FORBIDDEN', 403, message);
  }
}

export class NotFoundError extends AppError {
  constructor(code: ErrorCode = 'BOOKING_NOT_FOUND', message = 'No booking matches that reference.') {
    super(code, 404, message);
  }
}

export class ConflictError extends AppError {
  constructor(code: ErrorCode, message: string, details?: ErrorDetail[]) {
    super(code, 409, message, details);
  }
}

export class UnprocessableError extends AppError {
  constructor(code: ErrorCode, message: string, details?: ErrorDetail[]) {
    super(code, 422, message, details);
  }
}

/** 429 — carries Retry-After seconds for the exception filter to emit. */
export class RateLimitedError extends AppError {
  public readonly retryAfterSec: number;

  constructor(message: string, retryAfterSec: number) {
    super('RATE_LIMITED', 429, message);
    this.retryAfterSec = retryAfterSec;
  }
}
