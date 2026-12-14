import { CanActivate, ExecutionContext, Inject, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { RateLimitedError } from '../kernel/errors.ts';

export const RATE_LIMIT_META = 'rateLimitOptions';

/** DI token for the limiter implementation (Redis in prod, memory in tests). */
export const RATE_LIMITER = Symbol('RATE_LIMITER');

export interface RateLimitOptions {
  /** Requests permitted per window. */
  limit: number;
  windowSeconds: number;
  /** Bucket identity: per authenticated user, or per IP. */
  scope: 'user' | 'ip';
  /**
   * Optional environment variable that overrides `limit` at runtime, so a
   * deployment can tune the ceiling without a rebuild (e.g. `RATE_LIMIT_BOOKINGS_PER_MIN`).
   * Ignored when unset or not a positive integer.
   */
  limitEnv?: string;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Unix seconds when the current window resets. */
  resetAtUnix: number;
  retryAfterSec: number;
}

/** Port — implemented in-memory (single process/tests) and by Redis. */
export interface RateLimiter {
  consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult>;
}

/** Decorator: `@RateLimit({ limit: 30, windowSeconds: 60, scope: 'user' })`. */
export const RateLimit = (options: RateLimitOptions) => SetMetadata(RATE_LIMIT_META, options);

const DEFAULTS: RateLimitOptions = { limit: 30, windowSeconds: 60, scope: 'user' };

/** `limitEnv` wins when it holds a positive integer; otherwise `limit`. */
export function resolveLimit(opts: RateLimitOptions): number {
  if (!opts.limitEnv) return opts.limit;
  const raw = process.env[opts.limitEnv];
  if (!raw) return opts.limit;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : opts.limit;
}

/**
 * Token-bucket-by-fixed-window guard. Rejects *before* a database
 * connection is taken (concurrency.md §6.5 backpressure) and always emits
 * X-RateLimit-* headers (api-contract §1).
 *
 * When the limiter store is unavailable the request is allowed — Redis
 * loss degrades protection, never availability (ADR-002).
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    @Inject(RATE_LIMITER) private readonly limiter: RateLimiter,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request & { user?: { sub: string } }>();
    const res = http.getResponse<Response>();

    const opts =
      this.reflector.get<RateLimitOptions>(RATE_LIMIT_META, context.getHandler()) ?? DEFAULTS;

    const limit = resolveLimit(opts);

    const identity = opts.scope === 'user' && req.user?.sub ? `u:${req.user.sub}` : `ip:${req.ip ?? 'unknown'}`;
    const windowStart = Math.floor(Date.now() / 1000 / opts.windowSeconds) * opts.windowSeconds;
    const result = await this.limiter.consume(`rl:${opts.scope}:${identity}:${windowStart}`, limit, opts.windowSeconds);

    res.setHeader('X-RateLimit-Limit', String(limit));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, result.remaining)));
    res.setHeader('X-RateLimit-Reset', String(result.resetAtUnix));

    if (!result.allowed) {
      throw new RateLimitedError(
        `Too many requests. Retry after ${result.retryAfterSec} seconds.`,
        result.retryAfterSec,
      );
    }
    return true;
  }
}

/** In-memory fixed window — correct for one process; tests and dev only. */
export class MemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, number>();

  async consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const now = Math.floor(Date.now() / 1000);
    const resetAtUnix = Math.floor(now / windowSeconds) * windowSeconds + windowSeconds;

    // opportunistic cleanup so the map cannot grow unbounded
    if (this.buckets.size > 10_000) {
      for (const [k, v] of this.buckets) {
        if (v <= now) this.buckets.delete(k);
      }
    }

    const count = (this.buckets.get(key) ?? 0) + 1;
    this.buckets.set(key, count);
    if (count > limit) {
      return { allowed: false, remaining: 0, resetAtUnix, retryAfterSec: Math.max(1, resetAtUnix - now) };
    }
    return { allowed: true, remaining: limit - count, resetAtUnix, retryAfterSec: 0 };
  }
}
