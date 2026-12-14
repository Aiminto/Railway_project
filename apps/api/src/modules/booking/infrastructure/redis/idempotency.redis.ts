import { Inject, Injectable } from '@nestjs/common';
import { REDIS } from '../../../../shared/redis/redis.module.ts';
import { RedisService } from '../../../../shared/redis/redis.service.ts';
import { idemKey, TTL } from '../../../../shared/redis/key-schema.ts';
import { IdempotencyStore, StoredIdempotency } from '../../domain/ports.ts';

/**
 * Fast-path idempotency probe (concurrency.md §6.4).
 *
 * Redis only *short-circuits* a replay; `uq_bookings_idem` is the
 * authority. Every failure here is swallowed — a Redis outage costs one
 * extra database round-trip, never a wrong answer (ADR-002 / INV-S06).
 */
@Injectable()
export class RedisIdempotencyStore implements IdempotencyStore {
  constructor(@Inject(REDIS) private readonly redis: RedisService) {}

  async get(key: string): Promise<StoredIdempotency | null> {
    const raw = await this.redis.get(idemKey(key));
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as StoredIdempotency;
      return typeof parsed.userId === 'string' && typeof parsed.pnr === 'string' ? parsed : null;
    } catch {
      return null;
    }
  }

  async put(key: string, value: StoredIdempotency, ttlSeconds: number): Promise<void> {
    await this.redis.setEx(idemKey(key), ttlSeconds || TTL.IDEM_SECONDS, JSON.stringify(value));
  }
}
