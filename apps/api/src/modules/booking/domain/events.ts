/**
 * Domain events → outbox rows (ADR-005, INV-G01: one event row per state
 * change, written in the same transaction).
 *
 * `eventId` is deterministic so at-least-once delivery dedupes on
 * `uq_outbox_event` (BR-30): replaying the same transition can never
 * produce a second row.
 */
export interface OutboxEvent {
  eventId: string;
  eventType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
}

export interface BookingCreatedInput {
  bookingId: string;
  pnr: string;
  scheduleId: string;
  journeyDate: string;
  expiresAt: Date;
}

export function bookingCreatedEvent(input: BookingCreatedInput): OutboxEvent {
  return {
    eventId: `evt.booking-created.${input.pnr}`,
    eventType: 'BookingCreated',
    aggregateId: input.bookingId,
    payload: {
      pnr: input.pnr,
      scheduleId: input.scheduleId,
      journeyDate: input.journeyDate,
      expiresAt: input.expiresAt.toISOString(),
    },
  };
}

export function bookingExpiredEvent(bookingId: string, pnr: string): OutboxEvent {
  return {
    eventId: `evt.booking-expired.${pnr}`,
    eventType: 'BookingExpired',
    aggregateId: bookingId,
    payload: { pnr },
  };
}
