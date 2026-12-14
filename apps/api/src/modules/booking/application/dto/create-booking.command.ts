import type { FareType, SeatPreference } from '../../domain/seat-claim.ts';

/** Application-layer command: HTTP DTO → command (interface never leaks inward). */
export interface PassengerCommand {
  fullName: string;
  dateOfBirth?: string;
  fareType: FareType;
  idDocumentRef?: string;
  savedPassengerId?: string;
}

export interface SeatSelectionCommand {
  carriage?: string;
  seatNo?: string;
  preference?: SeatPreference;
}

export interface CreateBookingCommand {
  userId: string;
  idempotencyKey: string;
  scheduleId: string;
  /** Local station date, YYYY-MM-DD (JourneyDate VO). */
  journeyDate: string;
  passengers: PassengerCommand[];
  /** seats[i] corresponds to passengers[i]; omitted entries auto-assign (BR-02). */
  seats?: SeatSelectionCommand[];
  promoCode?: string;
}
