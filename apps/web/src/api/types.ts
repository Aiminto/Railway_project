/**
 * Shapes transcribed from `api/openapi.v2.yaml` (the contract is authored first —
 * PROJECT_CONTEXT §7). Keep this file in sync with the contract; if they disagree,
 * the contract wins and this must be fixed, not the other way round.
 */

export interface Station {
  code: string;
  name: string;
  city: string;
}

export type SeatStateValue = "AVAILABLE" | "HELD" | "SOLD" | "UNSELLABLE";

export interface SeatState {
  seatId: string;
  carriage: string;
  seatNo: string;
  state: SeatStateValue;
}

export interface ScheduleSummary {
  scheduleId: string;
  trainNo: string;
  trainName: string;
  departAt: string;
  arriveAt: string;
  durationMin: number;
  seatsAvailable: number;
  fareMinor: number;
  currency: string;
}

export interface ScheduleDetail extends ScheduleSummary {
  originCode: string;
  destinationCode: string;
  journeyDate: string;
  seats: SeatState[];
}

export interface PassengerInput {
  fullName: string;
  age?: number;
}

export interface BookingCreate {
  scheduleId: string;
  passengers: PassengerInput[];
  seats?: { seatId: string }[];
  autoAssign?: boolean;
}

export interface BookingCreated {
  pnr: string;
  status: "PENDING";
  expiresAt: string;
  amountMinor: number;
  currency: string;
}

export type BookingStatus = "PENDING" | "CONFIRMED" | "COMPLETED" | "EXPIRED";

export interface Booking {
  pnr: string;
  status: BookingStatus;
  scheduleId: string;
  journeyDate: string;
  passengers: PassengerInput[];
  seats: { seatId: string; carriage: string; seatNo: string }[];
  amountMinor: number;
  currency: string;
  expiresAt: string | null;
  createdAt: string;
}

export interface PaymentIntent {
  pnr: string;
  status: "PENDING";
  amountMinor: number;
  currency: string;
  redirectUrl: string;
}

export interface Payment {
  bookingId: string;
  provider: string;
  status: "PENDING" | "SUCCEEDED" | "FAILED";
  amountMinor: number;
  currency: string;
  failureReason?: string | null;
  createdAt: string;
}

export interface SearchParams {
  origin: string;
  destination: string;
  date: string;
  passengers: number;
  sort: "departAt" | "duration" | "fare";
}

export type ApiErrorCode =
  | "VALIDATION_FAILED"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "SEAT_UNAVAILABLE"
  | "IDEMPOTENCY_KEY_REUSED"
  | "HOLD_EXPIRED"
  | "VERSION_CONFLICT"
  | "SEAT_CLAIMED"
  | "MAX_SEATS_EXCEEDED"
  | "RATE_LIMITED"
  | "NETWORK";

/** The only error type the UI catches. `code` mirrors the contract enum. */
export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface BookingsQuery {
  /** Page size. Callers may ask for one extra row to detect whether a further page exists. */
  limit: number;
  /**
   * Page token. `openapi.v2.yaml` declares `cursor: { type: string }` without saying
   * what it encodes, so the UI issues it and reads it back unchanged from the URL —
   * see `BookingsPage`. Do not start parsing it here.
   */
  cursor?: string;
}

export interface RailApi {
  suggestStations(q: string): Promise<Station[]>;
  searchSchedules(params: SearchParams): Promise<{ results: ScheduleSummary[] }>;
  getSchedule(scheduleId: string): Promise<ScheduleDetail>;
  /** Atomic create. Same Idempotency-Key + payload replays; different payload → 409. */
  createBooking(payload: BookingCreate, idempotencyKey: string): Promise<BookingCreated>;
  getBooking(pnr: string): Promise<Booking>;
  /** Own booking history, newest booking first. Foreign rows are never returned. */
  listBookings(query: BookingsQuery): Promise<Booking[]>;
  requestPayment(pnr: string): Promise<PaymentIntent>;
  getPayments(pnr: string): Promise<Payment[]>;
  /**
   * Stands in for the provider→server signed webhook, which is the only path that
   * confirms a booking. Browser-side only exists in the mock adapter; the http
   * adapter throws, because real webhooks never come from a browser.
   */
  settlePayment(pnr: string): Promise<void>;
}
