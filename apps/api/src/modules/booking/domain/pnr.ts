import { randomBytes } from 'node:crypto';

/**
 * PNR value object.
 *
 * Contract (api/openapi.yaml `Pnr`): 6–8 uppercase alphanumerics,
 * globally unique (`uq_bookings_pnr`). Ambiguous glyphs (0/O, 1/I) are
 * excluded so a PNR read aloud or OCR'd cannot be mistyped; the resulting
 * string still matches the contract pattern.
 *
 * Collision handling is retry-once (concurrency.md §6.2: PNR collision →
 * regenerate once, never a sequence lock).
 */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 31 symbols, no 0/O/1/I
export const PNR_LENGTH = 8;
export const PNR_PATTERN = /^[A-Z0-9]{6,8}$/;

export function generatePnr(): string {
  const bytes = randomBytes(PNR_LENGTH);
  let out = '';
  for (let i = 0; i < PNR_LENGTH; i += 1) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

export function isPnr(value: string): boolean {
  return PNR_PATTERN.test(value);
}
