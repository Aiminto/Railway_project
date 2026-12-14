import { Inject, Injectable } from '@nestjs/common';
import { REDIS } from '../../../../shared/redis/redis.module.ts';
import { RedisService } from '../../../../shared/redis/redis.service.ts';
import { holdKey } from '../../../../shared/redis/key-schema.ts';
import { HoldCache } from '../../domain/ports.ts';
import type { SeatRef } from '../../domain/seat-claim.ts';

/**
 * Soft holds (ADR-003): a Redis key per seat purely so a second browser
 * tab shows "held" instead of failing at checkout. **Advisory only** —
 * losing every hold changes no outcome, because the database does not read
 * this cache (INV-S06).
 */
@Injectable()
export class RedisHoldCache implements HoldCache {
  constructor(@Inject(REDIS) private readonly redis: RedisService) {}

  async set(
    scheduleId: string,
    journeyDate: string,
    seats: SeatRef[],
    ttlSeconds: number,
  ): Promise<void> {
    await Promise.all(
      seats.map((s) => this.redis.setEx(holdKey(scheduleId, journeyDate, s.carriage, s.seatNo), ttlSeconds, '1')),
    );
  }

  async release(scheduleId: string, journeyDate: string, seats: SeatRef[]): Promise<void> {
    await this.redis.del(
      ...seats.map((s) => holdKey(scheduleId, journeyDate, s.carriage, s.seatNo)),
    );
  }
}
