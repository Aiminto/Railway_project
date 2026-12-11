import { Logger } from '@nestjs/common';
import Redis from 'ioredis';

/**
 * Thin Redis wrapper with graceful degradation.
 *
 * ADR-002: Redis holds only data that is safe to lose (cache, holds,
 * idempotency probes, rate limits). Every operation here swallows
 * connection errors and returns a neutral value — callers treat a Redis
 * outage as "no cached value", never as a failure (INV-S06).
 */
export class RedisService {
  private readonly logger = new Logger(RedisService.name);
  private client?: Redis;
  private degraded = false;

  constructor(private readonly url?: string) {}

  /** Best-effort connect; never throws. */
  async connect(): Promise<void> {
    if (!this.url) {
      this.degraded = true;
      return;
    }
    try {
      this.client = new Redis(this.url, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        retryStrategy: (times) => Math.min(times * 200, 5_000),
      });
      this.client.on('error', (err) => this.markDegraded(err));
      await this.client.connect();
    } catch (err) {
      this.markDegraded(err);
    }
  }

  get isAvailable(): boolean {
    return this.client !== undefined && !this.degraded;
  }

  private markDegraded(err: unknown): void {
    if (!this.degraded) {
      this.degraded = true;
      this.logger.warn(`Redis unavailable — degrading to no-cache: ${String(err)}`);
    }
    if (this.client) {
      try {
        this.client.disconnect();
      } catch {
        /* already closed */
      }
      this.client = undefined;
    }
  }

  async get(key: string): Promise<string | null> {
    if (!this.isAvailable) return null;
    try {
      return await this.client!.get(key);
    } catch (err) {
      this.markDegraded(err);
      return null;
    }
  }

  async setEx(key: string, seconds: number, value: string): Promise<void> {
    if (!this.isAvailable) return;
    try {
      await this.client!.set(key, value, 'EX', seconds);
    } catch (err) {
      this.markDegraded(err);
    }
  }

  async del(...keys: string[]): Promise<void> {
    if (!this.isAvailable || keys.length === 0) return;
    try {
      await this.client!.del(...keys);
    } catch (err) {
      this.markDegraded(err);
    }
  }

  /** Atomic increment with expiry set on first hit. Returns new count or null when degraded. */
  async incrWithExpiry(key: string, seconds: number): Promise<number | null> {
    if (!this.isAvailable) return null;
    try {
      const n = await this.client!.incr(key);
      if (n === 1) await this.client!.expire(key, seconds);
      return n;
    } catch (err) {
      this.markDegraded(err);
      return null;
    }
  }

  /** Seconds-to-live of a key (rounded up), or null when unavailable. */
  async ttl(key: string): Promise<number | null> {
    if (!this.isAvailable) return null;
    try {
      const t = await this.client!.ttl(key);
      return t < 0 ? null : t;
    } catch (err) {
      this.markDegraded(err);
      return null;
    }
  }

  async disconnect(): Promise<void> {
    if (this.client) {
      try {
        await this.client.quit();
      } catch {
        this.client.disconnect();
      }
      this.client = undefined;
    }
  }
}
