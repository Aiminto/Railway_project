/**
 * Money — integer minor units only (INV-M01). No floats, no rounding of
 * user-visible amounts other than explicit largest-remainder allocation.
 */

export type Minor = number;

export function isMinorUnits(value: unknown): value is Minor {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function assertMinorUnits(value: number, label: string): Minor {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer minor-unit amount, got ${value}`);
  }
  return value;
}

/** `total` split into `parts` non-negative integers that sum exactly to `total`. */
export function allocateEvenly(total: number, parts: number): number[] {
  if (parts <= 0) return [];
  const base = Math.floor(total / parts);
  const remainder = total - base * parts;
  return Array.from({ length: parts }, (_, i) => base + (i < remainder ? 1 : 0));
}

/**
 * `total` split proportionally to `weights` (largest-remainder method) —
 * the allocations always sum exactly to `total`.
 */
export function allocateProportional(total: number, weights: number[]): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const weightSum = weights.reduce((a, b) => a + b, 0);
  if (weightSum <= 0) return allocateEvenly(total, n);

  const exact = weights.map((w) => (total * w) / weightSum);
  const floors = exact.map(Math.floor);
  let remaining = total - floors.reduce((a, b) => a + b, 0);

  const byFraction = exact
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);

  const out = [...floors];
  for (let k = 0; k < byFraction.length && remaining > 0; k += 1) {
    out[byFraction[k].i] += 1;
    remaining -= 1;
  }
  return out;
}
