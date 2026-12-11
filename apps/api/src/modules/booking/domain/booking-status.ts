/**
 * Booking state machine (domain-model.md §7.4, ADR-012).
 * Transitions depend on *cause* (passenger / operator / scheduler), so the
 * legality table lives in the domain, not the database (database-design §5.3).
 */
export const BOOKING_STATUSES = ['PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED', 'EXPIRED'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const BOOKING_CAUSES = ['PASSENGER', 'SCHEDULER', 'GATEWAY', 'OPERATOR'] as const;
export type TransitionCause = (typeof BOOKING_CAUSES)[number];

const TRANSITIONS: Record<BookingStatus, Partial<Record<TransitionCause, BookingStatus>>> = {
  PENDING: { SCHEDULER: 'EXPIRED', PASSENGER: 'CANCELLED', GATEWAY: 'CONFIRMED', OPERATOR: 'CANCELLED' },
  CONFIRMED: { PASSENGER: 'CANCELLED', OPERATOR: 'CANCELLED', SCHEDULER: 'COMPLETED' },
  CANCELLED: {},
  COMPLETED: {},
  EXPIRED: {},
};

export function nextStatus(from: BookingStatus, cause: TransitionCause): BookingStatus | null {
  return TRANSITIONS[from][cause] ?? null;
}

export function isTerminal(status: BookingStatus): boolean {
  return nextStatus(status, 'PASSENGER') === null && nextStatus(status, 'SCHEDULER') === null;
}
