import { Booking } from '../../src/modules/booking/domain/booking';
import { isTerminal, nextStatus } from '../../src/modules/booking/domain/booking-status';
import { allocateEvenly, allocateProportional } from '../../src/modules/booking/domain/money';
import { calculateFare, FareConfig } from '../../src/modules/booking/domain/fare';
import { generatePnr, isPnr, PNR_PATTERN } from '../../src/modules/booking/domain/pnr';
import { matchesPreference, SeatCandidate } from '../../src/modules/booking/domain/seat-claim';
import { ValidationError } from '../../src/shared/kernel/errors';

const CONFIG: FareConfig = {
  baseFares: { STANDARD: 4550, FIRST_CLASS: 8900, SLEEPER: 12000, BUSINESS: 15500, ACCESSIBLE: 4550 },
  taxBps: 1000,
  bookingFeeMinor: 750,
  currency: 'USD',
};

const pax = (n: number, travelClass: 'STANDARD' | 'FIRST_CLASS' = 'STANDARD') =>
  Array.from({ length: n }, () => ({ fareType: 'SINGLE' as const, travelClass }));

describe('PNR', () => {
  it('matches the contract pattern ^[A-Z0-9]{6,8}$', () => {
    for (let i = 0; i < 200; i += 1) expect(generatePnr()).toMatch(PNR_PATTERN);
  });

  it('excludes ambiguous glyphs 0/O/1/I so it can be read aloud', () => {
    const all = Array.from({ length: 500 }, () => generatePnr()).join('');
    expect(all).not.toMatch(/[01OI]/);
  });

  it('validates values', () => {
    expect(isPnr('K7QM4X2')).toBe(true);
    expect(isPnr('lowercase')).toBe(false);
    expect(isPnr('TOOLONGPNR')).toBe(false);
  });
});

describe('Booking state machine (domain §7.4)', () => {
  it('allows only the documented transitions', () => {
    expect(nextStatus('PENDING', 'GATEWAY')).toBe('CONFIRMED');
    expect(nextStatus('PENDING', 'SCHEDULER')).toBe('EXPIRED');
    expect(nextStatus('PENDING', 'PASSENGER')).toBe('CANCELLED');
    expect(nextStatus('CONFIRMED', 'SCHEDULER')).toBe('COMPLETED');
    expect(nextStatus('CONFIRMED', 'PASSENGER')).toBe('CANCELLED');
  });

  it('refuses impossible transitions instead of throwing', () => {
    expect(nextStatus('CANCELLED', 'GATEWAY')).toBeNull();
    expect(nextStatus('EXPIRED', 'PASSENGER')).toBeNull();
    expect(nextStatus('COMPLETED', 'OPERATOR')).toBeNull();
  });

  it('treats terminal states as terminal', () => {
    expect(isTerminal('CANCELLED')).toBe(true);
    expect(isTerminal('COMPLETED')).toBe(true);
    expect(isTerminal('EXPIRED')).toBe(true);
    expect(isTerminal('PENDING')).toBe(false);
    expect(isTerminal('CONFIRMED')).toBe(false);
  });
});

describe('Booking aggregate invariants (BR-01/02/08)', () => {
  const base = {
    pnr: 'K7QM4X2',
    userId: 'u1',
    scheduleId: 's1',
    journeyDate: '2026-12-24',
    status: 'PENDING' as const,
    totalAmount: 1000,
    currency: 'USD',
    fareBreakdown: { baseFare: 1000, adjustments: [], taxes: 0, fees: 0, total: 1000, currency: 'USD', perPassenger: 1000 },
    expiresAt: null,
    passengers: [{ seq: 1, fullName: 'Ada', dateOfBirth: null, fareType: 'SINGLE', fareAmount: 1000 }],
    claims: [{ carriage: 'A', seatNo: '1', travelClass: 'STANDARD' as const }],
  };

  it('accepts a well-formed booking', () => {
    expect(() => Booking.create({ ...base })).not.toThrow();
  });

  it('rejects more than 9 passengers', () => {
    const passengers = Array.from({ length: 10 }, (_, i) => ({
      seq: i + 1, fullName: `P${i}`, dateOfBirth: null, fareType: 'SINGLE' as const, fareAmount: 1,
    }));
    expect(() => Booking.create({ ...base, passengers })).toThrow(ValidationError);
  });

  it('rejects a booking with no seat', () => {
    expect(() => Booking.create({ ...base, claims: [] })).toThrow(ValidationError);
  });

  it('rejects more seats than travellers', () => {
    const claims = [
      { carriage: 'A', seatNo: '1', travelClass: 'STANDARD' as const },
      { carriage: 'A', seatNo: '2', travelClass: 'STANDARD' as const },
    ];
    expect(() => Booking.create({ ...base, claims })).toThrow(ValidationError);
  });

  it('rejects a negative or non-integer total', () => {
    expect(() => Booking.create({ ...base, totalAmount: -1 })).toThrow(ValidationError);
    expect(() => Booking.create({ ...base, totalAmount: 10.5 })).toThrow(ValidationError);
  });
});

describe('Money allocation', () => {
  it('allocateProportional always sums exactly to the total', () => {
    for (const total of [0, 1, 7, 100, 4550, 999_999]) {
      for (const weights of [[1, 1, 1], [10, 3, 7], [5], [0, 0, 5]]) {
        const parts = allocateProportional(total, weights);
        expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
        expect(parts.every((p) => Number.isInteger(p) && p >= 0)).toBe(true);
      }
    }
  });

  it('allocateEvenly spreads the remainder one unit at a time', () => {
    expect(allocateEvenly(10, 3)).toEqual([4, 3, 3]);
    expect(allocateEvenly(7, 7)).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(allocateEvenly(5, 0)).toEqual([]);
  });
});

describe('Fare (pure function, domain §1.9)', () => {
  it('is deterministic and side-effect free', () => {
    const a = calculateFare(pax(2), CONFIG);
    const b = calculateFare(pax(2), CONFIG);
    expect(a).toEqual(b);
  });

  it('splits uneven bases without losing a unit', () => {
    const result = calculateFare(
      [
        { fareType: 'SINGLE', travelClass: 'STANDARD' },
        { fareType: 'SINGLE', travelClass: 'FIRST_CLASS' },
      ],
      CONFIG,
    );
    if (!result.ok) throw new Error('expected a fare');

    expect(result.breakdown.baseFare).toBe(4550 + 8900);
    expect(result.perPassenger.reduce((a, b) => a + b, 0)).toBe(result.breakdown.total);
    expect(result.perPassenger[1]).toBeGreaterThan(result.perPassenger[0]);
  });

  it('flags an invalid promo instead of silently ignoring it (BR-07)', () => {
    const result = calculateFare(pax(1), CONFIG, 'EXPIRED10');
    expect(result).toEqual({ ok: false, reason: 'PROMO_INVALID', promoCode: 'EXPIRED10' });
  });

  it('never produces a negative or fractional amount (INV-M01)', () => {
    const result = calculateFare(pax(9), { ...CONFIG, taxBps: 9_999 });
    if (!result.ok) throw new Error('expected a fare');
    expect(result.perPassenger.every((v) => Number.isSafeInteger(v) && v >= 0)).toBe(true);
    expect(Number.isSafeInteger(result.breakdown.total)).toBe(true);
  });
});

describe('Seat preference matching (BR-02)', () => {
  const seat = (features: string[], travelClass: SeatCandidate['travelClass'] = 'STANDARD'): SeatCandidate => ({
    carriage: 'A',
    seatNo: '1',
    travelClass,
    features,
  });

  it('matches on features and falls back gracefully', () => {
    expect(matchesPreference(seat(['window']), 'WINDOW')).toBe(true);
    expect(matchesPreference(seat(['aisle']), 'WINDOW')).toBe(false);
    expect(matchesPreference(seat(['quiet']), 'QUIET')).toBe(true);
    expect(matchesPreference(seat([]), 'ANY')).toBe(true);
  });

  it('accepts ACCESSIBLE-class seats for the ACCESSIBLE preference only', () => {
    expect(matchesPreference(seat([], 'ACCESSIBLE'), 'ACCESSIBLE')).toBe(true);
    expect(matchesPreference(seat(['accessible']), 'ACCESSIBLE')).toBe(true);
  });
});
