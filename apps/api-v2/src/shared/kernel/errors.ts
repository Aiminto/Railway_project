export type ErrorDetail = { field: string; issue: string };

export type ErrorCode =
  | "VALIDATION_FAILED"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "SEAT_UNAVAILABLE"
  | "IDEMPOTENCY_KEY_REUSED"
  | "INTERNAL";

/**
 * The only error type routes and services should throw.
 * The error handler maps it to the wire envelope — never leak internals.
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: ErrorDetail[];

  constructor(status: number, code: ErrorCode, message: string, details?: ErrorDetail[]) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, details?: ErrorDetail[]): AppError =>
  new AppError(400, "VALIDATION_FAILED", message, details);

export const unauthorized = (message = "Authentication required"): AppError =>
  new AppError(401, "UNAUTHENTICATED", message);

export const forbidden = (message = "Insufficient role"): AppError =>
  new AppError(403, "FORBIDDEN", message);

export const notFound = (message = "Not found"): AppError =>
  new AppError(404, "NOT_FOUND", message);

export const conflict = (code: ErrorCode, message: string): AppError =>
  new AppError(409, code, message);
