import type { Response } from 'express';
import { BookingController } from '../../src/modules/booking/interface/booking.controller';
import type { BookSeat } from '../../src/modules/booking/application/book-seat';
import type { GetBooking } from '../../src/modules/booking/application/get-booking';
import type { ListBookings } from '../../src/modules/booking/application/list-bookings';
import { BookingNotFoundError } from '../../src/modules/booking/domain/errors';
import { ValidationError } from '../../src/shared/kernel/errors';
import type { BookingRecord } from '../../src/modules/booking/domain/ports';
import { toBookingApi, ticketStatusFor } from '../../src/modules/booking/interface/presenters/booking.presenter';

const RECORD: BookingRecord = {
  id: '00000000-0000-4000-8000-000000000001',
  pnr: 'K7QM4X2',
  userId: 'user-1',
  status: 'PENDING',
  scheduleId: '00000000-0000-4000-8000-000000000002',
  journeyDate: '2026-12-24',
  totalAmount: 5755,
  currency: 'USD',
  fareBreakdown: { baseFare: 4550, adjustments: [], taxes: 455, fees: 750, total: 5755, currency: 'USD', perPassenger: 5755 },
  expiresAt: new Date('2026-12-24T10:10:00.000Z'),
  confirmedAt: null,
  cancelledAt: null,
  createdAt: new Date('2026-12-24T10:00:00.000Z'),
  updatedAt: new Date('2026-12-24T10:00:00.000Z'),
  passengers: [
    { seq: 1, fullName: 'Ada Lovelace', dateOfBirth: '1815-12-10', fareType: 'SINGLE', fareAmount: 5755, idDocumentRef: null },
  ],
  seatClaims: [{ carriage: 'A', seatNo: '1', travelClass: 'STANDARD', status: 'ACTIVE' }],
};

function fakeResponse() {
  const headers: Record<string, string> = {};
  let statusCode: number | undefined;
  const res = {
    setHeader: (k: string, v: string) => {
      headers[k] = v;
      return undefined;
    },
    status: (c: number) => {
      statusCode = c;
      return undefined;
    },
  } as unknown as Response;
  return { res, headers, get statusCode() { return statusCode; } };
}

function makeController(overrides: Partial<{ bookSeat: BookSeat; getBooking: GetBooking; listBookings: ListBookings }> = {}) {
  const bookSeat = overrides.bookSeat ?? ({ execute: jest.fn().mockResolvedValue({ booking: RECORD, replayed: false }) } as unknown as BookSeat);
  const getBooking = overrides.getBooking ?? ({ execute: jest.fn().mockResolvedValue(RECORD) } as unknown as GetBooking);
  const listBookings = overrides.listBookings ?? ({
    execute: jest.fn().mockResolvedValue({ rows: [RECORD], total: 1, page: 1, limit: 20 }),
  } as unknown as ListBookings);

  return { controller: new BookingController(bookSeat, getBooking, listBookings), bookSeat, getBooking, listBookings };
}

const PASSENGER = { sub: 'user-1', role: 'PASSENGER' as const };
const OPERATOR = { sub: 'op-1', role: 'OPERATOR' as const };

const BODY = {
  scheduleId: '00000000-0000-4000-8000-000000000002',
  journeyDate: '2026-12-24',
  passengers: [{ fullName: 'Ada Lovelace', fareType: 'SINGLE' }],
};

describe('POST /bookings', () => {
  it('returns 201 with a Location header pointing at the PNR', async () => {
    const { controller } = makeController();
    const { res, headers } = fakeResponse();

    const out = await controller.create(PASSENGER, 'key-00000001', BODY as never, res);

    expect(headers.Location).toBe('/bookings/K7QM4X2');
    expect(out).toEqual({ data: expect.objectContaining({ pnr: 'K7QM4X2', status: 'PENDING' }) });
  });

  it('requires an Idempotency-Key of 8–128 characters (FR-14)', async () => {
    const { controller } = makeController();
    const { res } = fakeResponse();

    await expect(controller.create(PASSENGER, undefined, BODY as never, res)).rejects.toBeInstanceOf(ValidationError);
    await expect(controller.create(PASSENGER, 'short', BODY as never, res)).rejects.toBeInstanceOf(ValidationError);
    await expect(controller.create(PASSENGER, 'x'.repeat(129), BODY as never, res)).rejects.toBeInstanceOf(ValidationError);
  });

  it('passes the authenticated principal, never a client-supplied user id', async () => {
    const { controller, bookSeat } = makeController();
    const { res } = fakeResponse();

    await controller.create(PASSENGER, 'key-00000001', BODY as never, res);

    expect(bookSeat.execute).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1' }));
  });

  it('returns the ORIGINAL response on a replay (RC-09)', async () => {
    const { controller } = makeController({
      bookSeat: { execute: jest.fn().mockResolvedValue({ booking: RECORD, replayed: true }) } as unknown as BookSeat,
    });
    const { res, headers } = fakeResponse();

    const out = await controller.create(PASSENGER, 'key-00000001', BODY as never, res);

    expect(headers.Location).toBe('/bookings/K7QM4X2');
    expect(out).toEqual({ data: expect.objectContaining({ pnr: 'K7QM4X2' }) });
  });
});

describe('GET /bookings', () => {
  it('sets X-Total-Count and the pagination meta', async () => {
    const { controller } = makeController();
    const { res, headers } = fakeResponse();

    const out = await controller.list(PASSENGER, { page: 1, limit: 20 } as never, res);

    expect(headers['X-Total-Count']).toBe('1');
    expect(out.meta).toEqual({ page: 1, limit: 20, total: 1 });
    expect(Array.isArray(out.data)).toBe(true);
  });

  it('scopes the query to the caller — never another user\'s rows', async () => {
    const { controller, listBookings } = makeController();
    const { res } = fakeResponse();

    await controller.list(PASSENGER, { page: 1, limit: 20 } as never, res);

    expect(listBookings.execute).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1' }));
  });
});

describe('GET /bookings/:pnr — Z1, no existence oracle', () => {
  it('passes the owner id for a passenger (404, not 403, for non-owners)', async () => {
    const { controller, getBooking } = makeController();

    await controller.getOne(PASSENGER, 'k7qm4x2');

    expect(getBooking.execute).toHaveBeenCalledWith({ pnr: 'K7QM4X2', userId: 'user-1' });
  });

  it('lets an operator read any booking (BR-31)', async () => {
    const { controller, getBooking } = makeController();

    await controller.getOne(OPERATOR, 'K7QM4X2');

    expect(getBooking.execute).toHaveBeenCalledWith({ pnr: 'K7QM4X2', userId: undefined });
  });

  it('propagates 404 BOOKING_NOT_FOUND', async () => {
    const { controller } = makeController({
      getBooking: { execute: jest.fn().mockRejectedValue(new BookingNotFoundError()) } as unknown as GetBooking,
    });

    await expect(controller.getOne(PASSENGER, 'NOPE999')).rejects.toMatchObject({
      code: 'BOOKING_NOT_FOUND',
      status: 404,
    });
  });
});

describe('Booking presenter', () => {
  it('emits every required field of the Booking schema', () => {
    const api = toBookingApi(RECORD);

    for (const field of ['id', 'pnr', 'status', 'scheduleId', 'journeyDate', 'passengers', 'seatClaims', 'totalFare', 'expiresAt', 'createdAt', 'updatedAt']) {
      expect(api).toHaveProperty(field);
    }
    expect(api.totalFare).toBe(RECORD.fareBreakdown);
    expect(api.expiresAt).toBe('2026-12-24T10:10:00.000Z');
    expect(api.confirmedAt).toBeNull();
  });

  it('derives ticketStatus from the booking state', () => {
    expect(ticketStatusFor('PENDING')).toBe('VALID');
    expect(ticketStatusFor('CONFIRMED')).toBe('VALID');
    expect(ticketStatusFor('COMPLETED')).toBe('USED');
    expect(ticketStatusFor('CANCELLED')).toBe('CANCELLED');
    expect(ticketStatusFor('EXPIRED')).toBe('EXPIRED');
  });
});
