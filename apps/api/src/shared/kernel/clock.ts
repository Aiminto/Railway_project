/**
 * Clock port (RC-12: expiry and "today" comparisons are driven by the
 * *database* clock, never an application clock).
 *
 * In production the booking flow reads `now()` / `current_date` from
 * PostgreSQL inside its own queries (see infrastructure/schedule.reader.prisma.ts
 * and the `now() + make_interval(...)` used for `expires_at`). This port
 * exists for code paths that need a timestamp outside a SQL statement
 * (scheduler logging, metric timestamps) and for tests.
 */
export interface Clock {
  now(): Date;
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

/** Deterministic clock for tests. */
export class FixedClock implements Clock {
  constructor(private readonly instant: Date) {}

  now(): Date {
    return new Date(this.instant.getTime());
  }
}
