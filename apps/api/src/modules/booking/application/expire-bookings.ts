import { Logger } from '@nestjs/common';
import { ExpiredBooking, BookingRepository } from '../domain/ports.ts';

export interface ExpireBookingsResult {
  scanned: number;
  expired: ExpiredBooking[];
}

/**
 * expire-bookings — the scheduler sweep (ADR-004: in-process cron inside
 * the API image, §7.1 "single writer per aggregate": each booking is
 * expired by exactly one worker because the UPDATE is conditional on
 * `status = 'PENDING'`, so concurrent schedulers are harmless (RC-03).
 *
 * Runs in small batches (BOOKING_EXPIRY_BATCH, concurrency §7.2) and never
 * holds more than one booking transaction at a time.
 */
export class ExpireBookings {
  private readonly logger = new Logger(ExpireBookings.name);

  constructor(
    private readonly bookings: BookingRepository,
    private readonly batchSize: number,
  ) {}

  async execute(): Promise<ExpireBookingsResult> {
    const ids = await this.bookings.findExpiredPendingIds(this.batchSize);
    const expired: ExpiredBooking[] = [];

    for (const id of ids) {
      try {
        const result = await this.bookings.expirePending(id);
        if (result) expired.push(result);
      } catch (err) {
        // One bad row must not stop the sweep; it will be picked up next tick.
        this.logger.error(`Failed to expire booking ${id}`, err instanceof Error ? err.stack : String(err));
      }
    }

    if (expired.length > 0) {
      this.logger.log(`Expired ${expired.length} booking(s); released ${expired.reduce((n, e) => n + e.releasedSeats.length, 0)} seat(s).`);
    }
    return { scanned: ids.length, expired };
  }
}
