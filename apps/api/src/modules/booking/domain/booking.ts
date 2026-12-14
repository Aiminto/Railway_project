import { BookingStatus } from './booking-status.ts';
import type { FareBreakdown } from './fare.ts';
import { ValidationError } from '../../../shared/kernel/errors.ts';
import type { SeatRef } from './seat-claim.ts';

export interface BookingPassengerRow {
  seq: number;
  fullName: string;
  dateOfBirth: string | null;
  fareType: string;
  fareAmount: number;
  idDocumentRef?: string | null;
}

export interface BookingProps {
  pnr: string;
  userId: string;
  scheduleId: string;
  journeyDate: string;
  status: BookingStatus;
  totalAmount: number;
  currency: string;
  fareBreakdown: FareBreakdown;
  expiresAt: Date | null;
  passengers: BookingPassengerRow[];
  claims: SeatRef[];
}

/**
 * Booking aggregate root (project-structure: "aggregate root + state
 * machine"). The database guarantees the invariants that cannot be broken
 * anyway (INV-S01); the aggregate guards the ones that are "illegal but
 * physically possible" (database-design §5.3) *before* a transaction opens.
 *
 * BR-01: 1–9 passengers.  BR-02/BR-08: at least one seat, at most one per
 * passenger, never more seats than travellers.
 */
export class Booking {
  private constructor(public readonly props: BookingProps) {}

  static create(props: BookingProps): Booking {
    const { passengers, claims } = props;

    if (passengers.length < 1 || passengers.length > 9) {
      throw new ValidationError('A booking must contain between 1 and 9 passengers.', [
        { field: 'passengers', issue: `expected 1–9 entries, got ${passengers.length}` },
      ]);
    }
    if (claims.length < 1) {
      throw new ValidationError('A booking must claim at least one seat.', [
        { field: 'seats', issue: 'at least one seat is required' },
      ]);
    }
    if (claims.length > passengers.length) {
      throw new ValidationError('A booking may claim at most one seat per passenger.', [
        { field: 'seats', issue: `${claims.length} seats for ${passengers.length} passengers` },
      ]);
    }
    if (!Number.isSafeInteger(props.totalAmount) || props.totalAmount < 0) {
      throw new ValidationError('Booking total must be a non-negative integer amount.');
    }

    return new Booking(props);
  }

  get claims(): readonly SeatRef[] {
    return this.props.claims;
  }

  get status(): BookingStatus {
    return this.props.status;
  }
}
