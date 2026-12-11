/**
 * Redis key schema (project-structure.md shared/redis/key-schema.ts).
 *
 * Every key carries a TTL — Redis is disposable (ADR-002): losing it
 * degrades speed, never correctness (INV-S06).
 */

/** Soft hold — advisory checkout UX only (ADR-003). */
export function holdKey(scheduleId: string, journeyDate: string, carriage: string, seatNo: string): string {
  return `hold:${scheduleId}:${journeyDate}:${carriage}:${seatNo}`;
}

/** Fast-path idempotency probe (authoritative copy is uq_bookings_idem). */
export function idemKey(idempotencyKey: string): string {
  return `idem:${idempotencyKey}`;
}

/** Fixed-window rate limit bucket. */
export function rateLimitKey(scope: string, identity: string, windowStartUnix: number): string {
  return `rl:${scope}:${identity}:${windowStartUnix}`;
}

export const TTL = {
  /** Idempotency fast path — 24 h (concurrency.md §6.4) */
  IDEM_SECONDS: 24 * 60 * 60,
} as const;
