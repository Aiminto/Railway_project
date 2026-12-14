import { Module } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { PrismaModule } from './shared/prisma/prisma.module.ts';
import { RedisModule } from './shared/redis/redis.module.ts';
import { CorrelationInterceptor } from './shared/http/correlation.interceptor.ts';
import { ErrorFilter } from './shared/http/error-filter.ts';
import { BookingModule } from './modules/booking/booking.module.ts';

/**
 * Root module. Feature modules are added here as they land (backend
 * roadmap Phase 2 → identity, Phase 5 → payment); everything else is a
 * shared, global provider.
 */
@Module({
  imports: [PrismaModule, RedisModule, BookingModule],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: CorrelationInterceptor },
    { provide: APP_FILTER, useClass: ErrorFilter },
  ],
})
export class AppModule {}
