import { BookingNotFoundError } from '../domain/errors.ts';
import { BookingRecord, BookingRepository } from '../domain/ports.ts';

export interface GetBookingInput {
  pnr: string;
  /**
   * Ownership scope. `undefined` disables the filter and is reserved for
   * privileged callers (operators — BR-31); the HTTP edge only ever passes
   * `undefined` for OPERATOR/ADMIN roles.
   */
  userId?: string;
}

/**
 * get-booking (GET /bookings/{pnr}).
 *
 * Ownership is enforced *in the query* (INV-G04 / BR-31): another user's
 * PNR behaves exactly like a non-existent one — both are 404 BOOKING_NOT_FOUND,
 * never 403 (security-review Z1: no existence oracle).
 */
export class GetBooking {
  constructor(private readonly bookings: BookingRepository) {}

  async execute(input: GetBookingInput): Promise<BookingRecord> {
    const record = await this.bookings.findByPnr(input.pnr, input.userId);
    if (!record) throw new BookingNotFoundError();
    return record;
  }
}
