import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard, CurrentUser, AuthUser } from '../../../shared/http/jwt-auth.guard.ts';
import { RateLimit, RateLimitGuard } from '../../../shared/http/rate-limit.guard.ts';
import { BookSeat } from '../application/book-seat.ts';
import { GetBooking } from '../application/get-booking.ts';
import { ListBookings } from '../application/list-bookings.ts';
import { CreateBookingDto, requireIdempotencyKey } from './dto/create-booking.dto.ts';
import { ListBookingsQueryDto } from './dto/list-bookings.query.ts';
import { toBookingApi } from './presenters/booking.presenter.ts';

/**
 * HTTP edge for the Booking feature (api/openapi.yaml `/bookings`).
 *
 * Responsibilities are deliberately thin: validate, delegate, shape the
 * response. Business outcomes — 409s, ownership, fares — come from the
 * application layer; the global exception filter renders failures.
 */
@ApiTags('Booking')
@Controller('bookings')
@UseGuards(JwtAuthGuard, RateLimitGuard)
export class BookingController {
  constructor(
    private readonly bookSeat: BookSeat,
    private readonly getBooking: GetBooking,
    private readonly listBookings: ListBookings,
  ) {}

  @Post()
  @HttpCode(201)
  @ApiOperation({ summary: 'Create a booking and claim its seats' })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: '8–128 chars; a replay returns the original response' })
  @RateLimit({ limit: 30, windowSeconds: 60, scope: 'user', limitEnv: 'RATE_LIMIT_BOOKINGS_PER_MIN' })
  async create(
    @CurrentUser() user: AuthUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body() dto: CreateBookingDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const key = requireIdempotencyKey(idempotencyKey);

    const { booking } = await this.bookSeat.execute({
      userId: user.sub,
      idempotencyKey: key,
      scheduleId: dto.scheduleId,
      journeyDate: dto.journeyDate,
      passengers: dto.passengers.map((p) => ({
        fullName: p.fullName,
        dateOfBirth: p.dateOfBirth,
        fareType: p.fareType,
        idDocumentRef: p.idDocumentRef,
        savedPassengerId: p.savedPassengerId,
      })),
      seats: dto.seats?.map((s) => ({
        carriage: s.carriage,
        seatNo: s.seatNo,
        preference: s.preference,
      })),
      promoCode: dto.promoCode,
    });

    // A replay returns the *original* response — same status, same PNR,
    // same Location (RC-09). The `replayed` flag is for logging only.
    res.setHeader('Location', `/bookings/${booking.pnr}`);
    return { data: toBookingApi(booking) };
  }

  @Get()
  @ApiOperation({ summary: 'List my bookings, newest first' })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  async list(@CurrentUser() user: AuthUser, @Query() query: ListBookingsQueryDto, @Res({ passthrough: true }) res: Response) {
    const result = await this.listBookings.execute({
      userId: user.sub,
      status: query.status,
      page: query.page,
      limit: query.limit,
    });

    res.setHeader('X-Total-Count', String(result.total));
    return {
      data: result.rows.map(toBookingApi),
      meta: { page: result.page, limit: result.limit, total: result.total },
    };
  }

  @Get(':pnr')
  @ApiOperation({ summary: 'Get a booking by PNR' })
  async getOne(@CurrentUser() user: AuthUser, @Param('pnr') pnr: string) {
    // Operators read any booking; passengers only their own. Both paths go
    // through the same query — a non-owner gets 404, never 403 (BR-31, Z1).
    const ownerFilter = user.role === 'PASSENGER' ? user.sub : undefined;
    const record = await this.getBooking.execute({ pnr: pnr.toUpperCase(), userId: ownerFilter });
    return { data: toBookingApi(record) };
  }
}
