import { allocateEvenly, allocateProportional, assertMinorUnits } from './money.ts';
import type { FareType } from './seat-claim.ts';
import type { TravelClass } from './seat-claim.ts';

/** Matches api/openapi.yaml `FareBreakdown` (all-inclusive, BR-06/INV-M04). */
export interface FareAdjustment {
  code: string;
  label: string;
  /** Signed minor units; negative = discount. */
  amount: number;
  fareType: FareType;
}

export interface FareBreakdown {
  baseFare: number;
  adjustments: FareAdjustment[];
  taxes: number;
  fees: number;
  total: number;
  currency: string;
  perPassenger: number | null;
}

export interface FareConfig {
  baseFares: Record<TravelClass, number>;
  taxBps: number;
  bookingFeeMinor: number;
  currency: string;
}

export interface FarePassenger {
  fareType: FareType;
  travelClass: TravelClass;
}

export type FareResult =
  | { ok: true; breakdown: FareBreakdown; perPassenger: number[] }
  | { ok: false; reason: 'PROMO_INVALID'; promoCode: string };

/**
 * Pure fare function (domain-model §1.9: "evaluated by a pure function —
 * no side effects").
 *
 *   total = base + adjustments + taxes(bps) + booking fee   (FR-PRICE-01)
 *
 * The per-passenger amounts are allocated with largest-remainder so that
 * Σ fare_amount === total_amount — a property asserted by the tests.
 *
 * Pricing/dynamic rules (PRD "Phase 2") plug in as `adjustments`; the
 * structure already carries them. Promo codes have no store yet, so any
 * supplied code is rejected with a specific reason (BR-07) rather than
 * silently ignored.
 */
export function calculateFare(
  passengers: FarePassenger[],
  config: FareConfig,
  promoCode?: string,
): FareResult {
  if (promoCode !== undefined && promoCode !== '') {
    return { ok: false, reason: 'PROMO_INVALID', promoCode };
  }

  const bases = passengers.map((p) => assertMinorUnits(config.baseFares[p.travelClass], `baseFare[${p.travelClass}]`));
  const baseFare = bases.reduce((a, b) => a + b, 0);

  const adjustments: FareAdjustment[] = []; // pricing feature adds rule evaluation here
  const adjustmentTotal = adjustments.reduce((sum, a) => sum + a.amount, 0);

  const taxable = baseFare + adjustmentTotal;
  const taxes = Math.round((taxable * config.taxBps) / 10_000);
  const fees = assertMinorUnits(config.bookingFeeMinor, 'bookingFeeMinor');

  // INV-M01: non-negative integers; clamp guards against future negative rules (P8).
  const total = Math.max(0, taxable + taxes + fees);

  const taxAlloc = allocateProportional(taxes, bases);
  const feeAlloc = allocateEvenly(fees, passengers.length);
  const adjAlloc = allocateProportional(adjustmentTotal, bases);

  const perPassenger = bases.map((b, i) => Math.max(0, b + adjAlloc[i] + taxAlloc[i] + feeAlloc[i]));

  const breakdown: FareBreakdown = {
    baseFare,
    adjustments,
    taxes,
    fees,
    total,
    currency: config.currency,
    perPassenger: perPassenger.every((v) => v === perPassenger[0]) ? perPassenger[0] : null,
  };

  return { ok: true, breakdown, perPassenger };
}
