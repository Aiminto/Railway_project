import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { BOOKING_STATUSES, BookingStatus } from '../../domain/booking-status.ts';

/** `GET /bookings` query string (api/openapi.yaml Page/Limit/BookingStatus). */
export class ListBookingsQueryDto {
  @IsOptional()
  @IsIn(BOOKING_STATUSES as readonly string[])
  status?: BookingStatus;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}
