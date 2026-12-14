import { ValidationError } from '../../../shared/kernel/errors.ts';
import type { BookingStatus } from '../domain/booking-status.ts';
import { BookingRecord, BookingRepository } from '../domain/ports.ts';

export interface ListBookingsInput {
  userId: string;
  status?: BookingStatus;
  page: number;
  limit: number;
}

export interface ListBookingsOutput {
  rows: BookingRecord[];
  total: number;
  page: number;
  limit: number;
}

const MAX_LIMIT = 100;

/**
 * list-bookings (GET /bookings) — the caller's own bookings only.
 * The `userId` filter is part of the query, not a post-filter, so paging
 * can never leak another user's rows.
 */
export class ListBookings {
  constructor(private readonly bookings: BookingRepository) {}

  async execute(input: ListBookingsInput): Promise<ListBookingsOutput> {
    if (!Number.isInteger(input.page) || input.page < 1) {
      throw new ValidationError('page must be a positive integer.', [
        { field: 'page', issue: 'must be >= 1' },
      ]);
    }
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > MAX_LIMIT) {
      throw new ValidationError(`limit must be between 1 and ${MAX_LIMIT}.`, [
        { field: 'limit', issue: `must be 1–${MAX_LIMIT}` },
      ]);
    }

    const { rows, total } = await this.bookings.listByUser(input.userId, {
      status: input.status,
      page: input.page,
      limit: input.limit,
    });

    return { rows, total, page: input.page, limit: input.limit };
  }
}
