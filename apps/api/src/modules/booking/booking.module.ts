import { Logger, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { loadEnv } from '../../shared/config/env.ts';
import { JWT_SECRET, JwtAuthGuard } from '../../shared/http/jwt-auth.guard.ts';
import { RATE_LIMITER, RateLimitGuard, RateLimiter } from '../../shared/http/rate-limit.guard.ts';
import { RedisModule, REDIS } from '../../shared/redis/redis.module.ts';
import { RedisService } from '../../shared/redis/redis.service.ts';
import { RedisRateLimiter } from '../../shared/redis/rate-limiter.redis.ts';
import { PrismaModule } from '../../shared/prisma/prisma.module.ts';
import { BookSeat } from './application/book-seat.ts';
import { GetBooking } from './application/get-booking.ts';
import { ListBookings } from './application/list-bookings.ts';
import { ExpireBookings } from './application/expire-bookings.ts';
import { PrismaBookingRepository } from './infrastructure/prisma/booking.repository.prisma.ts';
import { PrismaSeatCatalog } from './infrastructure/prisma/seat-catalog.prisma.ts';
import { PrismaScheduleReader } from './infrastructure/prisma/schedule.reader.prisma.ts';
import { RedisHoldCache } from './infrastructure/redis/hold-cache.redis.ts';
import { RedisIdempotencyStore } from './infrastructure/redis/idempotency.redis.ts';
import {
  BOOKING_REPOSITORY,
  HOLD_CACHE,
  IDEMPOTENCY_STORE,
  SCHEDULE_READER,
  SEAT_CATALOG,
} from './domain/ports.ts';
import { BookingController } from './interface/booking.controller.ts';

/** Interval between expiry sweeps (concurrency §7.2 keeps batches small). */
const SWEEP_INTERVAL_MS = 15_000;

/**
 * Booking — seat claim module.
 *
 * Composition root for the four-layer layout in docs/project-structure.md:
 * domain (pure) ← application (use cases) ← infrastructure (adapters) ←
 * interface (HTTP). The application layer is wired through **factory
 * providers**, so it never imports Nest or Prisma — only its ports.
 */
@Module({
  imports: [PrismaModule, RedisModule],
  controllers: [BookingController],
  providers: [
    // ── application (framework-free: constructed from ports) ──────────────
    {
      provide: BookSeat,
      useFactory: (
        bookings: BookSeatDeps['bookings'],
        seats: BookSeatDeps['seats'],
        schedule: BookSeatDeps['schedule'],
        idempotency: BookSeatDeps['idempotency'],
        holds: BookSeatDeps['holds'],
      ) => {
        const cfg = loadEnv();
        return new BookSeat({
          bookings,
          seats,
          schedule,
          idempotency,
          holds,
          fare: cfg.fare,
          holdSeconds: cfg.holdSeconds,
        });
      },
      inject: [BOOKING_REPOSITORY, SEAT_CATALOG, SCHEDULE_READER, IDEMPOTENCY_STORE, HOLD_CACHE],
    },
    {
      provide: GetBooking,
      useFactory: (bookings: BookSeatDeps['bookings']) => new GetBooking(bookings),
      inject: [BOOKING_REPOSITORY],
    },
    {
      provide: ListBookings,
      useFactory: (bookings: BookSeatDeps['bookings']) => new ListBookings(bookings),
      inject: [BOOKING_REPOSITORY],
    },
    {
      provide: ExpireBookings,
      useFactory: (bookings: BookSeatDeps['bookings']) =>
        new ExpireBookings(bookings, loadEnv().expiryBatch),
      inject: [BOOKING_REPOSITORY],
    },

    // ── infrastructure → ports ───────────────────────────────────────────
    { provide: BOOKING_REPOSITORY, useClass: PrismaBookingRepository },
    { provide: SEAT_CATALOG, useClass: PrismaSeatCatalog },
    { provide: SCHEDULE_READER, useClass: PrismaScheduleReader },
    { provide: IDEMPOTENCY_STORE, useClass: RedisIdempotencyStore },
    { provide: HOLD_CACHE, useClass: RedisHoldCache },

    // ── transport concerns ───────────────────────────────────────────────
    { provide: JWT_SECRET, useFactory: () => loadEnv().jwtSecret },
    {
      provide: RATE_LIMITER,
      useFactory: (redis: RedisService): RateLimiter => new RedisRateLimiter(redis),
      inject: [REDIS],
    },
    JwtAuthGuard,
    RateLimitGuard,
  ],
  // Exported so the scheduler entrypoint can drive the sweep (single image, ADR-001).
  exports: [BookSeat, GetBooking, ListBookings, ExpireBookings],
})
export class BookingModule implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BookingModule.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly expireBookings: ExpireBookings) {}

  onModuleInit(): void {
    // ADR-004: the scheduler lives inside the API image — extra runners are
    // harmless because expiry is a conditional UPDATE (RC-03).
    this.timer = setInterval(() => void this.sweep(), SWEEP_INTERVAL_MS);
    this.timer.unref?.();
  }

  private async sweep(): Promise<void> {
    try {
      await this.expireBookings.execute();
    } catch (err) {
      this.logger.error('expiry sweep failed', err instanceof Error ? err.stack : String(err));
    }
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}

type BookSeatDeps = ConstructorParameters<typeof BookSeat>[0];

/** Re-exported so tests can build the module without reaching into adapters. */
export type { RateLimiter };
