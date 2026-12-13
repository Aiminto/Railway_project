import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from "express";
import { ZodError } from "zod";
import { AppError, badRequest, type ErrorCode, type ErrorDetail } from "../kernel/errors";
import { sendError } from "./envelope";

/**
 * Terminal error mapper. Guarantees:
 *  - AppError → its own status/code
 *  - ZodError → 400 VALIDATION_FAILED with field details
 *  - MongoDB duplicate key (11000) → 409 with a domain code, never a retry
 *  - malformed JSON → 400
 *  - anything else → opaque 500; stack and driver internals never cross the wire
 */
export function errorHandler(): ErrorRequestHandler {
  return (error: unknown, req: Request, res: Response, _next: unknown): void => {
    if (res.headersSent) return;

    if (error instanceof AppError) {
      sendError(res, error.status, error.code, error.message, error.details);
      return;
    }

    if (error instanceof ZodError) {
      const details: ErrorDetail[] = error.issues.map((issue) => ({
        field: issue.path.join(".") || "(root)",
        issue: issue.message,
      }));
      sendError(res, 400, "VALIDATION_FAILED", "Validation failed", details);
      return;
    }

    const duplicate = asDuplicateKey(error);
    if (duplicate) {
      const code = mapDuplicateKey(duplicate);
      sendError(res, 409, code, duplicateMessage(code));
      return;
    }

    if (error instanceof SyntaxError && "body" in error) {
      sendError(res, 400, "VALIDATION_FAILED", "Malformed JSON body");
      return;
    }

    // Unknown failure: log server-side, disclose nothing.
    console.error(`[${req.id ?? "-"}] unhandled error`, error);
    sendError(res, 500, "INTERNAL", "Internal server error");
  };
}

/** 404 for unmatched routes (registered after all routers). */
export function notFoundHandler(): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    next(new AppError(404, "NOT_FOUND", `Route ${req.method} ${req.path} not found`));
  };
}

type DuplicateKey = { collection: string; fields: string[] };

/** Duck-typed so tests can construct one without a live MongoDB. */
function asDuplicateKey(error: unknown): DuplicateKey | null {
  if (typeof error !== "object" || error === null) return null;
  const candidate = error as { code?: unknown; message?: unknown; keyPattern?: unknown };
  if (candidate.code !== 11000) return null;

  const message = typeof candidate.message === "string" ? candidate.message : "";
  const collection = message.split(".")[0]?.replace(/^.*index\s+/, "") ?? "";
  const fields =
    candidate.keyPattern && typeof candidate.keyPattern === "object"
      ? Object.keys(candidate.keyPattern)
      : [];
  return { collection, fields };
}

/** Map the index that fired to the contract's error code. */
function mapDuplicateKey(duplicate: DuplicateKey): ErrorCode {
  const { collection, fields } = duplicate;
  if (collection.includes("seat_claims") || fields.includes("seatNo")) return "SEAT_UNAVAILABLE";
  if (fields.includes("idempotencyKey")) return "IDEMPOTENCY_KEY_REUSED";
  return "CONFLICT";
}

function duplicateMessage(code: ErrorCode): string {
  switch (code) {
    case "SEAT_UNAVAILABLE":
      return "One or more selected seats are no longer available";
    case "IDEMPOTENCY_KEY_REUSED":
      return "Idempotency-Key was already used with a different payload";
    default:
      return "Duplicate value violates a unique constraint";
  }
}
