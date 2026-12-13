import {
  ApiError,
  type Booking,
  type BookingCreate,
  type BookingCreated,
  type BookingsQuery,
  type Payment,
  type PaymentIntent,
  type RailApi,
  type ScheduleDetail,
  type ScheduleSummary,
  type SearchParams,
  type SeatState,
  type Station,
} from "./types";

/**
 * Fixture-backed adapter: the whole booking flow works with no backend, while
 * respecting the contract's invariants so the UI never learns wrong habits —
 *
 *  - conflict on an active seat claim → 409 SEAT_UNAVAILABLE, never queued
 *  - Idempotency-Key replay returns the original booking; different payload → 409
 *  - holds lapse on their own: expired claims read as AVAILABLE, PENDING reads as EXPIRED
 *  - money is integer minor units, multiplied server-side only
 *  - a booking becomes CONFIRMED only via settlePayment (the webhook stand-in)
 */

const HOLD_MS = 10 * 60 * 1000;
/** Provisional — mirrors the search cap of 6 passengers. See Q6 (MAX_SEATS_PER_BOOKING). */
const MAX_SEATS = 6;
const CURRENCY = "INR";

const STATIONS: Station[] = [
  { code: "NDLS", name: "New Delhi", city: "Delhi" },
  { code: "BCT", name: "Mumbai Central", city: "Mumbai" },
  { code: "MAS", name: "Chennai Central", city: "Chennai" },
  { code: "SBC", name: "KSR Bengaluru", city: "Bengaluru" },
  { code: "HWH", name: "Howrah Jn", city: "Kolkata" },
  { code: "PUNE", name: "Pune Jn", city: "Pune" },
  { code: "ADI", name: "Ahmedabad Jn", city: "Ahmedabad" },
  { code: "LKO", name: "Lucknow Charbagh", city: "Lucknow" },
  { code: "CNB", name: "Kanpur Central", city: "Kanpur" },
  { code: "BPL", name: "Rani Kamlapati", city: "Bhopal" },
  { code: "JP", name: "Jaipur Jn", city: "Jaipur" },
  { code: "PNBE", name: "Patna Jn", city: "Patna" },
  { code: "SC", name: "Secunderabad Jn", city: "Hyderabad" },
  { code: "ERS", name: "Ernakulam Jn", city: "Kochi" },
  { code: "TVC", name: "Trivandrum Central", city: "Thiruvananthapuram" },
  { code: "BBS", name: "Bhubaneswar", city: "Bhubaneswar" },
  { code: "JAT", name: "Jammu Tawi", city: "Jammu" },
  { code: "VSKP", name: "Visakhapatnam", city: "Visakhapatnam" },
];

const TRAINS = [
  { trainNo: "12951", trainName: "Mumbai Rajdhani" },
  { trainNo: "12302", trainName: "Howrah Rajdhani" },
  { trainNo: "12002", trainName: "Bhopal Shatabdi" },
  { trainNo: "12621", trainName: "Tamil Nadu Express" },
  { trainNo: "12259", trainName: "Sealdah Duronto" },
  { trainNo: "12956", trainName: "Jaipur Superfast" },
  { trainNo: "12434", trainName: "Rajdhani Express" },
];

interface MockBooking extends Booking {
  idempotencyKey: string;
  fingerprint: string;
}

/** Active seat claims: seat → expiry (+ owner, so an expired booking releases only its own). */
const claims = new Map<string, { expiresAt: number; pnr?: string }>();
const seededClaims = new Set<string>();
const bookings = new Map<string, MockBooking>();
const payments = new Map<string, Payment[]>();
const idempotency = new Map<string, { fingerprint: string; pnr: string }>();

const wait = (ms = 320) => new Promise((r) => setTimeout(r, ms));

function seedOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function rng(seed: number): () => number {
  let s = seed || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const claimKey = (scheduleId: string, seatId: string) => `${scheduleId}::${seatId}`;

/** Deterministic seat inventory: 2 carriages × 8 rows × 4 seats (2+2 with an aisle). */
function baseInventory(scheduleId: string): { seatId: string; carriage: string; seatNo: string; sold: boolean; held: boolean; unsellable: boolean }[] {
  const rand = rng(seedOf(scheduleId));
  const seats = [];
  for (const carriage of ["A", "B"]) {
    for (let i = 1; i <= 32; i++) {
      const seatNo = String(i).padStart(2, "0");
      const r = rand();
      seats.push({
        seatId: `${carriage}-${seatNo}`,
        carriage,
        seatNo,
        sold: r < 0.18,
        held: r >= 0.18 && r < 0.26,
        unsellable: r >= 0.97,
      });
    }
  }
  return seats;
}

/** Live seat states: seed claims lazily, expire them on read. */
function seatStates(scheduleId: string): SeatState[] {
  const now = Date.now();
  return baseInventory(scheduleId).map(({ seatId, carriage, seatNo, sold, held, unsellable }) => {
    if (sold) return { seatId, carriage, seatNo, state: "SOLD" as const };
    if (unsellable) return { seatId, carriage, seatNo, state: "UNSELLABLE" as const };
    const key = claimKey(scheduleId, seatId);
    if (held && !seededClaims.has(key)) {
      // A fixture hold: expires within the normal hold window, so it frees up on its own.
      seededClaims.add(key);
      claims.set(key, { expiresAt: now + 90_000 + Math.floor(rng(seedOf(key))() * (HOLD_MS - 90_000)) });
    }
    const claim = claims.get(key);
    if (claim && claim.expiresAt > now) return { seatId, carriage, seatNo, state: "HELD" as const };
    if (claim) claims.delete(key);
    return { seatId, carriage, seatNo, state: "AVAILABLE" as const };
  });
}

function expireIfDue(booking: MockBooking): MockBooking {
  if (booking.status === "PENDING" && booking.expiresAt && Date.parse(booking.expiresAt) <= Date.now()) {
    booking.status = "EXPIRED";
    booking.expiresAt = null;
    for (const seat of booking.seats) {
      const key = claimKey(booking.scheduleId, seat.seatId);
      const claim = claims.get(key);
      if (claim?.pnr === booking.pnr) claims.delete(key);
    }
  }
  return booking;
}

function parseScheduleId(scheduleId: string): { origin: string; destination: string; date: string; index: number } | null {
  const parts = scheduleId.split("~");
  if (parts.length !== 4) return null;
  const [origin, destination, date, index] = parts;
  if (!origin || !destination || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) return null;
  const i = Number(index);
  if (!Number.isInteger(i)) return null;
  return { origin, destination, date, index: i };
}

function buildSummary(scheduleId: string, date: string): ScheduleSummary | null {
  const parsed = parseScheduleId(scheduleId);
  if (!parsed) return null;
  const train = TRAINS[parsed.index % TRAINS.length];
  const rand = rng(seedOf(scheduleId + "meta"));
  const departHour = 5 + parsed.index * 4;
  const durationMin = 185 + Math.floor(rand() * 260);
  const fareMinor = (950 + Math.floor(rand() * 1600)) * 100;
  const departAt = `${date}T${String(departHour).padStart(2, "0")}:${rand() < 0.5 ? "00" : "30"}:00`;
  const arrive = new Date(departAt);
  arrive.setMinutes(arrive.getMinutes() + durationMin);
  const arriveAt = `${arrive.getFullYear()}-${String(arrive.getMonth() + 1).padStart(2, "0")}-${String(arrive.getDate()).padStart(2, "0")}T${String(arrive.getHours()).padStart(2, "0")}:${String(arrive.getMinutes()).padStart(2, "0")}:00`;
  const seats = seatStates(scheduleId);
  return {
    scheduleId,
    trainNo: train.trainNo,
    trainName: train.trainName,
    departAt,
    arriveAt,
    durationMin,
    seatsAvailable: seats.filter((s) => s.state === "AVAILABLE").length,
    fareMinor,
    currency: CURRENCY,
  };
}

function toPublicBooking(b: MockBooking): Booking {
  const { idempotencyKey: _k, fingerprint: _f, ...rest } = b;
  return rest;
}

function newPnr(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

export class MockApi implements RailApi {
  async suggestStations(q: string): Promise<Station[]> {
    await wait(120);
    const needle = q.trim().toLowerCase();
    return STATIONS.filter(
      (s) =>
        s.code.toLowerCase().includes(needle) ||
        s.name.toLowerCase().includes(needle) ||
        s.city.toLowerCase().includes(needle),
    )
      .sort((a, b) => Number(b.code.toLowerCase() === needle) - Number(a.code.toLowerCase() === needle))
      .slice(0, 8);
  }

  async searchSchedules({ origin, destination, date, passengers, sort }: SearchParams): Promise<{ results: ScheduleSummary[] }> {
    await wait();
    if (!origin || !destination || !date) {
      throw new ApiError("VALIDATION_FAILED", "origin, destination and date are required.", 400);
    }
    const rand = rng(seedOf(`${origin}${destination}${date}`));
    const count = 3 + Math.floor(rand() * 3);
    const results: ScheduleSummary[] = [];
    for (let i = 0; i < count; i++) {
      const summary = buildSummary(`${origin}~${destination}~${date}~${i}`, date);
      if (summary) results.push(summary);
    }
    results.sort((a, b) =>
      sort === "duration"
        ? a.durationMin - b.durationMin
        : sort === "fare"
          ? a.fareMinor - b.fareMinor
          : a.departAt.localeCompare(b.departAt),
    );
    // passengers only gates the UI here; availability is per seat, not per search
    void passengers;
    return { results };
  }

  async getSchedule(scheduleId: string): Promise<ScheduleDetail> {
    await wait(200);
    const parsed = parseScheduleId(scheduleId);
    const summary = buildSummary(scheduleId, parsed?.date ?? "");
    if (!parsed || !summary) throw new ApiError("NOT_FOUND", "That run no longer exists.", 404);
    return {
      ...summary,
      originCode: parsed.origin,
      destinationCode: parsed.destination,
      journeyDate: parsed.date,
      seats: seatStates(scheduleId),
    };
  }

  async createBooking(payload: BookingCreate, idempotencyKey: string): Promise<BookingCreated> {
    await wait(450);
    const fingerprint = JSON.stringify(payload);
    const replay = idempotency.get(idempotencyKey);
    if (replay) {
      if (replay.fingerprint !== fingerprint) {
        throw new ApiError("IDEMPOTENCY_KEY_REUSED", "This Idempotency-Key was already used with a different booking.", 409);
      }
      const original = bookings.get(replay.pnr);
      if (original) {
        return { pnr: original.pnr, status: "PENDING", expiresAt: original.expiresAt ?? new Date().toISOString(), amountMinor: original.amountMinor, currency: original.currency };
      }
    }

    const schedule = await this.getSchedule(payload.scheduleId);
    if (!payload.passengers?.length) throw new ApiError("VALIDATION_FAILED", "At least one passenger is required.", 400);
    for (const p of payload.passengers) {
      if (!p.fullName || p.fullName.trim().length < 2) throw new ApiError("VALIDATION_FAILED", "Each passenger needs a full name.", 400);
    }

    let seatIds: string[];
    if (payload.autoAssign) {
      seatIds = schedule.seats.filter((s) => s.state === "AVAILABLE").slice(0, payload.passengers.length).map((s) => s.seatId);
      if (seatIds.length < payload.passengers.length) throw new ApiError("SEAT_UNAVAILABLE", "Not enough seats left on this run.", 409);
    } else {
      seatIds = (payload.seats ?? []).map((s) => s.seatId);
      if (seatIds.length !== payload.passengers.length) {
        throw new ApiError("VALIDATION_FAILED", "Pick exactly one seat per passenger.", 400);
      }
    }
    if (seatIds.length > MAX_SEATS) throw new ApiError("MAX_SEATS_EXCEEDED", `At most ${MAX_SEATS} seats per booking.`, 422);

    const taken = schedule.seats.filter((s) => seatIds.includes(s.seatId) && s.state !== "AVAILABLE");
    if (taken.length) {
      throw new ApiError("SEAT_UNAVAILABLE", `${taken.map((s) => s.seatId).join(", ")} just went — pick another seat.`, 409);
    }

    // One transaction, one truth (mocked atomically — nothing above mutates state yet).
    const pnr = newPnr();
    const expiresAt = new Date(Date.now() + HOLD_MS).toISOString();
    const seatDefs = schedule.seats.filter((s) => seatIds.includes(s.seatId));
    for (const seat of seatDefs) claims.set(claimKey(schedule.scheduleId, seat.seatId), { expiresAt: Date.parse(expiresAt), pnr });
    const booking: MockBooking = {
      pnr,
      status: "PENDING",
      scheduleId: schedule.scheduleId,
      journeyDate: schedule.journeyDate,
      passengers: payload.passengers,
      seats: seatDefs.map((s) => ({ seatId: s.seatId, carriage: s.carriage, seatNo: s.seatNo })),
      amountMinor: schedule.fareMinor * payload.passengers.length,
      currency: schedule.currency,
      expiresAt,
      createdAt: new Date().toISOString(),
      idempotencyKey,
      fingerprint,
    };
    bookings.set(pnr, booking);
    idempotency.set(idempotencyKey, { fingerprint, pnr });
    return { pnr, status: "PENDING", expiresAt, amountMinor: booking.amountMinor, currency: booking.currency };
  }

  async getBooking(pnr: string): Promise<Booking> {
    await wait(150);
    const booking = bookings.get(pnr);
    if (!booking) throw new ApiError("NOT_FOUND", "No booking with that PNR.", 404);
    return toPublicBooking(expireIfDue(booking));
  }

  /**
   * Cursor is a decimal offset, so any page is reachable from the URL alone and
   * prev/next both survive a hard reload. `createdAt` desc = a ledger, newest
   * booking first. The contract does not pin either of these down — flag, don't inherit.
   */
  async listBookings({ limit, cursor }: BookingsQuery): Promise<Booking[]> {
    await wait(150);
    const offset = cursor === undefined || cursor === "" ? 0 : Number(cursor);
    if (!Number.isInteger(offset) || offset < 0) {
      throw new ApiError("VALIDATION_FAILED", "Invalid cursor.", 400);
    }
    const ordered = [...bookings.values()]
      .map((b) => expireIfDue(b))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.pnr.localeCompare(a.pnr));
    return ordered.slice(offset, offset + limit).map(toPublicBooking);
  }

  async requestPayment(pnr: string): Promise<PaymentIntent> {
    await wait(300);
    const booking = bookings.get(pnr);
    if (!booking) throw new ApiError("NOT_FOUND", "No booking with that PNR.", 404);
    expireIfDue(booking);
    if (booking.status === "EXPIRED") throw new ApiError("HOLD_EXPIRED", "The hold lapsed before payment.", 409);

    const list = payments.get(pnr) ?? [];
    if (!list.some((p) => p.status === "PENDING")) {
      list.unshift({
        bookingId: pnr,
        provider: "stripe",
        status: "PENDING",
        amountMinor: booking.amountMinor,
        currency: booking.currency,
        createdAt: new Date().toISOString(),
      });
      payments.set(pnr, list);
    }
    return {
      pnr,
      status: "PENDING",
      amountMinor: booking.amountMinor,
      currency: booking.currency,
      redirectUrl: `${window.location.origin}/provider-pay/${pnr}`,
    };
  }

  async getPayments(pnr: string): Promise<Payment[]> {
    await wait(120);
    if (!bookings.has(pnr)) throw new ApiError("NOT_FOUND", "No booking with that PNR.", 404);
    return [...(payments.get(pnr) ?? [])];
  }

  /** Webhook stand-in: the only path to CONFIRMED, mirroring the signed provider callback. */
  async settlePayment(pnr: string): Promise<void> {
    await wait(500);
    const booking = bookings.get(pnr);
    if (!booking) throw new ApiError("NOT_FOUND", "No booking with that PNR.", 404);
    expireIfDue(booking);
    if (booking.status === "EXPIRED") throw new ApiError("HOLD_EXPIRED", "The hold had already lapsed — payment rejected.", 409);
    const list = payments.get(pnr) ?? [];
    for (const p of list) if (p.status === "PENDING") p.status = "SUCCEEDED";
    payments.set(pnr, list);
    booking.status = "CONFIRMED";
    booking.expiresAt = null;
  }
}
