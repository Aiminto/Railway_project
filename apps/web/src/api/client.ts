import { ApiError, type ApiErrorCode, type BookingsQuery, type RailApi, type Booking, type BookingCreate, type BookingCreated, type Payment, type PaymentIntent, type ScheduleDetail, type ScheduleSummary, type SearchParams, type Station } from "./types";
import { MockApi } from "./mock";

export type ApiMode = "mock" | "http";

const mode: ApiMode = (import.meta.env.VITE_API_MODE as ApiMode | undefined) === "http" ? "http" : "mock";
const baseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:4000/api";

/**
 * Thin client over the `{ data }` / `{ error }` envelope of openapi.v2.yaml.
 * Every non-2xx becomes an ApiError carrying the contract's error code.
 */
class HttpApi implements RailApi {
  private async call<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, { credentials: "include", ...init });
    } catch {
      throw new ApiError("NETWORK", "Can't reach the booking service.", 0);
    }
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const err = (body as { error?: { code?: ApiErrorCode; message?: string } } | null)?.error;
      throw new ApiError(err?.code ?? "VALIDATION_FAILED", err?.message ?? `Request failed (${res.status}).`, res.status);
    }
    return (body as { data: T }).data;
  }

  private get<T>(path: string) {
    return this.call<T>(path);
  }

  private post<T>(path: string, body: unknown, headers?: Record<string, string>) {
    return this.call<T>(path, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  }

  suggestStations(q: string) {
    return this.get<Station[]>(`/stations/suggest?q=${encodeURIComponent(q)}`);
  }

  searchSchedules(p: SearchParams) {
    const qs = new URLSearchParams({
      origin: p.origin,
      destination: p.destination,
      date: p.date,
      passengers: String(p.passengers),
      sort: p.sort,
    });
    return this.get<{ results: ScheduleSummary[] }>(`/schedules/search?${qs}`);
  }

  getSchedule(scheduleId: string) {
    return this.get<ScheduleDetail>(`/schedules/${encodeURIComponent(scheduleId)}`);
  }

  createBooking(payload: BookingCreate, idempotencyKey: string) {
    return this.post<BookingCreated>("/bookings", payload, { "Idempotency-Key": idempotencyKey });
  }

  getBooking(pnr: string) {
    return this.get<Booking>(`/bookings/${encodeURIComponent(pnr)}`);
  }

  listBookings({ limit, cursor }: BookingsQuery) {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (cursor) qs.set("cursor", cursor);
    return this.get<Booking[]>(`/bookings?${qs}`);
  }

  requestPayment(pnr: string) {
    return this.post<PaymentIntent>(`/bookings/${encodeURIComponent(pnr)}/pay`, { provider: "stripe" });
  }

  getPayments(pnr: string) {
    return this.get<Payment[]>(`/payments/${encodeURIComponent(pnr)}`);
  }

  async settlePayment(): Promise<void> {
    // Webhooks are provider→server and signed; a browser can never confirm a booking.
    throw new ApiError("FORBIDDEN", "Payment confirmation happens on the server.", 403);
  }
}

export const api: RailApi = mode === "http" ? new HttpApi() : new MockApi();
export const apiMode = mode;
