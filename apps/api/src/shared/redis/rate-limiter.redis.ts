import { Logger } from '@nestjs/common';
import { RateLimitResult, RateLimiter } from '../http/rate-limit.guard.ts';
import { RedisService } from './redis.service.ts';

/**
 * Redis-backed fixed-window limiter (concurrency.md §6.5: rate limit per IP
 * and per user, rejects before a connection is taken).
 *
 * Degrades to "allow" when Redis is unavailable — a lost bucket must never
 * take the API down (ADR-002).
 */
export class RedisRateLimiter implements RateLimiter {
  private readonly logger = new Logger(RedisRateLimiter.name);

  constructor(private readonly redis: RedisService) {}

  async consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const now = Math.floor(Date.now() / 1000);
    const resetAtUnix = Math.floor(now / windowSeconds) * windowSeconds + windowSeconds;

    const count = await this.redis.incrWithExpiry(key, windowSeconds);
    if (count === null) {
      // Degraded: no bucket data → fail open, log once per incident.
      this.logger.warn('Rate limiter degraded (Redis unavailable) — allowing request.');
      return { allowed: true, remaining: limit, resetAtUnix, retryAfterSec: 0 };
    }
    if (count > limit) {
      const ttl = (await this.redis.ttl(key)) ?? windowSeconds;
      return { allowed: false, remaining: 0, resetAtUnix, retryAfterSec: Math.max(1, ttl) };
    }
    return { allowed: true, remaining: limit - count, resetAtUnix, retryAfterSec: 0 };
  }
}
