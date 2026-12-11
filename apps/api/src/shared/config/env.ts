import { z } from 'zod';

/**
 * Environment schema — Zod, fail fast (project-structure.md shared/config).
 *
 * Loaded once and cached; `main.ts` / `scheduler.ts` load dotenv *before*
 * importing anything that calls `loadEnv()`.
 */

const FARE_BASE_FARES_DEFAULT = {
  STANDARD: 4550,
  FIRST_CLASS: 8900,
  SLEEPER: 12000,
  BUSINESS: 15500,
  ACCESSIBLE: 4550,
};

const TRAVEL_CLASSES = ['STANDARD', 'FIRST_CLASS', 'SLEEPER', 'BUSINESS', 'ACCESSIBLE'] as const;
type TravelClassKey = (typeof TRAVEL_CLASSES)[number];

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  REDIS_URL: z.string().optional(),
  BOOKING_HOLD_SECONDS: z.coerce.number().int().min(60).max(3600).default(600),
  BOOKING_EXPIRY_BATCH: z.coerce.number().int().min(1).max(1000).default(500),
  RATE_LIMIT_BOOKINGS_PER_MIN: z.coerce.number().int().min(1).default(30),
  FARE_BASE_FARES: z.string().optional(),
  FARE_TAX_BPS: z.coerce.number().int().min(0).max(10_000).default(1000),
  FARE_BOOKING_FEE_MINOR: z.coerce.number().int().min(0).default(750),
  FARE_CURRENCY: z
    .string()
    .regex(/^[A-Z]{3}$/, 'FARE_CURRENCY must be an ISO-4217 code')
    .default('USD'),
});

export type RawEnv = z.infer<typeof schema>;

export interface AppConfig {
  nodeEnv: RawEnv['NODE_ENV'];
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  redisUrl?: string;
  holdSeconds: number;
  expiryBatch: number;
  bookingsPerMinute: number;
  fare: {
    baseFares: Record<TravelClassKey, number>;
    taxBps: number;
    bookingFeeMinor: number;
    currency: string;
  };
}

function parseBaseFares(raw: string | undefined): Record<TravelClassKey, number> {
  if (!raw) return { ...FARE_BASE_FARES_DEFAULT };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('FARE_BASE_FARES must be a JSON object of travel class → minor units');
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('FARE_BASE_FARES must be a JSON object');
  }
  const merged: Record<string, number> = { ...FARE_BASE_FARES_DEFAULT };
  for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
    if (!TRAVEL_CLASSES.includes(k as TravelClassKey)) {
      throw new Error(`FARE_BASE_FARES: unknown travel class "${k}"`);
    }
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) {
      throw new Error(`FARE_BASE_FARES: "${k}" must be a non-negative integer (minor units)`);
    }
    merged[k] = v;
  }
  return merged as Record<TravelClassKey, number>;
}

function build(raw: NodeJS.ProcessEnv): AppConfig {
  const env = schema.parse(raw);
  return {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    databaseUrl: env.DATABASE_URL,
    jwtSecret: env.JWT_SECRET,
    redisUrl: env.REDIS_URL,
    holdSeconds: env.BOOKING_HOLD_SECONDS,
    expiryBatch: env.BOOKING_EXPIRY_BATCH,
    bookingsPerMinute: env.RATE_LIMIT_BOOKINGS_PER_MIN,
    fare: {
      baseFares: parseBaseFares(env.FARE_BASE_FARES),
      taxBps: env.FARE_TAX_BPS,
      bookingFeeMinor: env.FARE_BOOKING_FEE_MINOR,
      currency: env.FARE_CURRENCY,
    },
  };
}

let cached: AppConfig | undefined;

/** Parse (once) or return the cached config. Throws on invalid/missing env. */
export function loadEnv(raw: NodeJS.ProcessEnv = process.env): AppConfig {
  if (!cached) cached = build(raw);
  return cached;
}

/** Test hook — drop the cache so a spec can reload with its own values. */
export function resetEnv(): void {
  cached = undefined;
}
