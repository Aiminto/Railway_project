export const TRAVEL_CLASSES = ['STANDARD', 'FIRST_CLASS', 'SLEEPER', 'BUSINESS', 'ACCESSIBLE'] as const;
export type TravelClass = (typeof TRAVEL_CLASSES)[number];

export const FARE_TYPES = ['SINGLE', 'RETURN', 'SEASON', 'GROUP', 'CHILD', 'SENIOR', 'STUDENT'] as const;
export type FareType = (typeof FARE_TYPES)[number];

export const SEAT_PREFERENCES = ['WINDOW', 'AISLE', 'QUIET', 'ACCESSIBLE', 'ANY'] as const;
export type SeatPreference = (typeof SEAT_PREFERENCES)[number];

export interface SeatRef {
  carriage: string;
  seatNo: string;
  travelClass: TravelClass;
}

/** A free seat returned by the seat catalogue (features from seat_maps). */
export interface SeatCandidate extends SeatRef {
  features: string[];
}

export type ClaimStatus = 'ACTIVE' | 'RELEASED';

/** Value object: one seat claim owned by a booking (domain-model §2). */
export class SeatClaim {
  private constructor(
    public readonly ref: SeatRef,
    public readonly status: ClaimStatus,
    public readonly releasedAt: Date | null,
  ) {}

  static active(ref: SeatRef): SeatClaim {
    return new SeatClaim(ref, 'ACTIVE', null);
  }

  static released(ref: SeatRef, at: Date): SeatClaim {
    return new SeatClaim(ref, 'RELEASED', at);
  }

  get key(): string {
    return seatKey(this.ref);
  }
}

export function seatKey(ref: SeatRef): string {
  return `${ref.carriage}:${ref.seatNo}`;
}

export function sameSeat(a: SeatRef, b: SeatRef): boolean {
  return a.carriage === b.carriage && a.seatNo === b.seatNo;
}

/** Best-effort preference match over `seat_maps.features` (BR-02 auto-assign). */
export function matchesPreference(seat: SeatCandidate, preference: SeatPreference): boolean {
  switch (preference) {
    case 'ANY':
      return true;
    case 'WINDOW':
      return seat.features.includes('window');
    case 'AISLE':
      return seat.features.includes('aisle');
    case 'QUIET':
      return seat.features.includes('quiet');
    case 'ACCESSIBLE':
      return seat.travelClass === 'ACCESSIBLE' || seat.features.includes('accessible');
  }
}
