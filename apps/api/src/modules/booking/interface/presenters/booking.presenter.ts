import type { BookingStatus } from '../../domain/booking-status.ts';
import type { BookingRecord } from '../../domain/ports.ts';

/** `TicketStatus` (api/openapi.yaml) derived from the booking state. */
export type TicketStatus = 'VALID' | 'USED' | 'EXPIRED' | 'CANCELLED';

export function ticketStatusFor(status: BookingStatus): TicketStatus {
  switch (status) {
    case 'COMPLETED':
      return 'USED';
    case 'CANCELLED':
      return 'CANCELLED';
    case 'EXPIRED':
      return 'EXPIRED';
    case 'PENDING':
    case 'CONFIRMED':
      return 'VALID';
  }
}

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

/**
 * Booking record → the `Booking` schema of api/openapi.yaml.
 *
 * Pure and total: no I/O, no defaults that could mask a mapping bug — a
 * missing `fareBreakdown` would surface as `undefined`, not as zero.
 */
export function toBookingApi(record: BookingRecord): Record<string, unknown> {
  return {
    id: record.id,
    pnr: record.pnr,
    status: record.status,
    scheduleId: record.scheduleId,
    journeyDate: record.journeyDate,
    passengers: record.passengers.map((p) => ({
      seq: p.seq,
      fullName: p.fullName,
      dateOfBirth: p.dateOfBirth,
      fareType: p.fareType,
      fareAmount: p.fareAmount,
      ticketStatus: ticketStatusFor(record.status),
    })),
    seatClaims: record.seatClaims.map((c) => ({
      carriage: c.carriage,
      seatNo: c.seatNo,
      travelClass: c.travelClass,
      status: c.status,
    })),
    totalFare: record.fareBreakdown,
    expiresAt: iso(record.expiresAt),
    confirmedAt: iso(record.confirmedAt),
    cancelledAt: iso(record.cancelledAt),
    createdAt: iso(record.createdAt),
    updatedAt: iso(record.updatedAt),
  };
}
