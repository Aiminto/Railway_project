# Domain Model — Railway Ticket Booking System (Express + MongoDB)

| Field | Value |
|---|---|
| **Status** | Draft v1.0 · 2026-12-11 |
| **Stack** | Express + TypeScript · MongoDB Native Driver · Better Auth (see `PROJECT_CONTEXT.md`) |
| **Scope** | MVP: Authentication · Search · Booking · Payment · Email Confirmation |
| **Supersedes** | `docs/domain-model.md` (Postgres/Prisma stack) — divergence in §8. Do not mix the two. |
| **Rule** | Prefer simplicity: one database, one API service, embedded documents over joins, database-enforced invariants over application checks. |

---

## 1. Model at a glance

| Collection | Owns | Key invariant |
|---|---|---|
| `users`, `sessions`, `accounts`, `verifications` | **Better Auth** — do not hand-roll | `role` added to `user` |
| `stations` | Station directory | unique `code` |
| `trains` | Train definitions | unique `trainNo` |
| `schedules` | **One run on one date** + embedded seat map (≤ 100 seats) | seat count ≤ 100 |
| `bookings` | Booking aggregate: passengers, seats, money, state | unique `pnr`, unique `idempotencyKey` |
| `seat_claims` | Seat occupancy per run | **partial unique index on ACTIVE claims** |
| `payments` | Money movement | unique `idempotencyKey`, unique `providerEventId` |
| `outbox_messages` | Domain events → email dispatch | written in the same transaction as the state change |
| `audit_logs` | Who changed what | append-only |

**Design choices (MVP-first):**
- **Seat map is embedded** in `schedules` — a seat map read is a single document fetch, no `$lookup`, no separate collection to keep in sync.
- **No fare rules, no classes, no fare types** — one `fareMinor` per schedule; price = `fareMinor × seats`.
- **No cancellation/refund collections** — excluded from MVP (`PROJECT_CONTEXT.md` §5).

---

## 2. Aggregates and entities

### 2.1 `user` (Better Auth + `role`)

```ts
{ _id, name, email, emailVerified: boolean, image?,
  role: "passenger" | "operator" | "admin",   // added field
  mfaEnabled: boolean,                        // required for operator/admin
  createdAt, updatedAt }
```
`session`, `account`, `verification` are Better Auth's own documents — treat as framework-owned, never queried directly by business code.

### 2.2 `station`

```ts
{ _id, code: "NDLS", name: "New Delhi", city }
```

### 2.3 `train`

```ts
{ _id, trainNo: "12951", name: "Mumbai Rajdhani",
  createdBy, createdAt, updatedAt }
```

### 2.4 `schedule` — the run aggregate (seats embedded)

```ts
{ _id, trainId, journeyDate: ISODate,        // one document per run-date
  originCode, destinationCode,
  departAt, arriveAt,
  fareMinor: 150000, currency: "INR",         // integer minor units, never floats
  seats: [                                    // ≤ 100 — hard cap
    { seatId: "A-01", carriage: "A", seatNo: "01",
      features: ["window"] }                  // no class dimension
  ],
  version: number,                            // optimistic concurrency for admin edits
  status: "active" | "cancelled",
  createdBy, createdAt, updatedAt }
```

> Runs are created by an Operator (or seeded). A recurring-timetable template is **post-MVP**.

### 2.5 `booking` — the booking aggregate

```ts
{ _id, pnr: "K7Q2M9X4",                      // unique, human-readable
  userId, scheduleId, journeyDate,
  passengers: [ { fullName, age? } ],         // per traveller, not per booking
  seats: [ { seatId, carriage, seatNo } ],
  status: "PENDING" | "CONFIRMED" | "COMPLETED" | "EXPIRED",   // no CANCELLED
  fareMinor, amountMinor, currency,           // amount = fare × seats, frozen at CONFIRMED
  idempotencyKey,                             // unique
  expiresAt,                                  // hold window (10 min), set once, never extended
  createdAt, updatedAt }
```

### 2.6 `seat_claim` — occupancy (the guarantee lives here)

```ts
{ _id, scheduleId, journeyDate, carriage, seatNo,
  bookingId, status: "ACTIVE" | "RELEASED",
  expiresAt, createdAt }
```

### 2.7 `payment`

```ts
{ _id, bookingId, provider: "stripe",
  providerEventId?,                           // unique when present (webhook dedupe)
  idempotencyKey,                             // unique — derived: `${pnr}:${attempt}`
  amountMinor, currency,
  status: "PENDING" | "SUCCEEDED" | "FAILED",
  failureReason?, createdAt, updatedAt }
```

### 2.8 `outbox_message`

```ts
{ _id, type: "BOOKING_CONFIRMED",
  aggregateId: pnr, payload,
  occurredAt, processedAt: null | ISODate,    // null = pending
  attempts: number, lastError?: string }
```

### 2.9 `audit_log`

```ts
{ _id, actorId, actorRole, action: "schedule.create" | "inventory.update" | ...,
  target, before?, after?, at }
```
Written by the repository as **insert-only** — no update or delete path exists in code (application-enforced; see §8).

---

## 3. Invariants

| # | Invariant | Enforced by |
|---|---|---|
| **INV-1** | **One ACTIVE claim per seat per run** | **Partial unique index** `uq_active_seat_claim` — `partialFilterExpression: { status: "ACTIVE" }`. Duplicate key (`E11000`) → `409 SEAT_UNAVAILABLE`, **never retried server-side** |
| **INV-2** | Booking + claims + outbox commit **atomically** | MongoDB **multi-document transaction** — requires a **replica set** (Atlas free tier qualifies) |
| **INV-3** | Expired holds free their seats without a scheduler | **Lazy expiry at read** (an `ACTIVE` claim with `expiresAt <= now()` is treated as free; inside the booking transaction it is first flipped `RELEASED`, then the new claim inserted — the partial index no longer blocks) + worker sweep as backstop |
| **INV-4** | Retries are always safe | Unique `bookings.idempotencyKey`, unique `payments.idempotencyKey`, unique `payments.providerEventId` |
| **INV-5** | Money is exact | Integer minor units everywhere; no floating-point arithmetic touches an amount |
| **INV-6** | A passenger reads only their own bookings | Ownership predicate inside the query → **404, never 403** |
| **INV-7** | No state change without its event | Outbox row inserted in the same transaction (INV-2); worker delivers at-least-once, consumers dedupe on `_id` |
| **INV-8** | Audit history is immutable | Insert-only repository; no update/delete route or code path |
| **INV-9** | Unknown role ⇒ denied | RBAC middleware defaults to **deny** |

---

## 4. State machines

```mermaid
stateDiagram-v2
    [*] --> PENDING: booking created (tx: booking+claims+outbox)
    PENDING --> CONFIRMED: verified payment webhook (tx)
    PENDING --> EXPIRED: hold lapses (lazy read or worker)
    CONFIRMED --> COMPLETED: journey date passed (worker)
    note right of PENDING : holds ACTIVE claims\nexpiresAt never extended
    note right of EXPIRED : claims RELEASED\nzero ACTIVE claims
```

```mermaid
stateDiagram-v2
    [*] --> ACTIVE: insert (unique index guards it)
    ACTIVE --> RELEASED: expiry or booking failure
    RELEASED --> [*]: terminal — never reactivated
```

```mermaid
stateDiagram-v2
    [*] --> PENDING: pay requested (client report ignored)
    PENDING --> SUCCEEDED: webhook verified
    PENDING --> FAILED: provider declined
    SUCCEEDED --> [*]
    FAILED --> [*]: same idempotency key may be retried
```

---

## 5. ERD

```mermaid
erDiagram
    station ||--o{ schedule : "origin / destination"
    train ||--o{ schedule : "runs"
    schedule ||--o{ seat_claim : "claims seats"
    schedule ||--o{ booking : "booked on"
    user ||--o{ booking : "owns"
    booking ||--o{ seat_claim : "holds"
    booking ||--|| payment : "paid by"
    booking ||--o{ outbox_message : "emits events"
    user ||--o{ audit_log : "acts on"

    station { string code PK }
    train { string trainNo PK }
    schedule {
        date journeyDate
        string originCode
        string destinationCode
        int fareMinor
        int version
        array seats "embedded, max 100"
    }
    user { string role "passenger|operator|admin" bool mfaEnabled }
    booking {
        string pnr PK
        string idempotencyKey UK
        string status "PENDING|CONFIRMED|COMPLETED|EXPIRED"
        int amountMinor
        date expiresAt
    }
    seat_claim {
        string scheduleId
        date journeyDate
        string carriage
        string seatNo
        string status "ACTIVE|RELEASED"
        date expiresAt
    }
    payment {
        string idempotencyKey UK
        string providerEventId UK
        string status "PENDING|SUCCEEDED|FAILED"
        int amountMinor
    }
    outbox_message { date processedAt string attempts }
    audit_log { string action date at }
```

---

## 6. Indexes (create in migration 0001)

| Collection | Index | Purpose |
|---|---|---|
| `stations` | `{ code: 1 }` unique | lookup + typeahead base |
| `trains` | `{ trainNo: 1 }` unique | operator dedupe |
| `schedules` | `{ originCode: 1, destinationCode: 1, journeyDate: 1 }` | **search** |
| `schedules` | `{ trainId: 1, journeyDate: 1 }` | operator views |
| `bookings` | `{ pnr: 1 }` unique | retrieval |
| `bookings` | `{ idempotencyKey: 1 }` unique | INV-4 |
| `bookings` | `{ userId: 1, createdAt: -1 }` | booking history |
| `seat_claims` | `{ scheduleId: 1, journeyDate: 1, carriage: 1, seatNo: 1 }` **unique, partial `{ status: "ACTIVE" }`** | **INV-1 — the no-double-booking guarantee** |
| `seat_claims` | `{ bookingId: 1 }` | release-on-expiry sweep |
| `payments` | `{ idempotencyKey: 1 }` unique | INV-4 |
| `payments` | `{ providerEventId: 1 }` unique, sparse | webhook dedupe |
| `payments` | `{ bookingId: 1 }` | status lookup |
| `outbox_messages` | `{ processedAt: 1, occurredAt: 1 }`, partial `{ processedAt: null }` | worker polling |
| `audit_logs` | `{ actorId: 1, at: -1 }`, `{ action: 1, at: -1 }` | filtering |

---

## 7. Domain events (outbox)

| Event | Emitted in transaction with | Consumer → effect |
|---|---|---|
| `BOOKING_CONFIRMED` | `PENDING → CONFIRMED` | Worker → confirmation email with ticket |
| `BOOKING_EXPIRED` | `PENDING → EXPIRED` (+ claims released) | None in MVP (seat release is the effect) |

Exactly one outbox row per state change (INV-7); the email is a *consequence* of the commit, never a trigger for it.

---

## 8. Divergence from `docs/domain-model.md` ⚠️

| Existing doc (Postgres/Prisma) | This model (MongoDB) |
|---|---|
| Partial unique index with `WHERE status='ACTIVE'` in DDL | **Partial unique index** via `partialFilterExpression` — equivalent guarantee, different syntax |
| `travel_class`, `fare_type`, `fare_rules`, `refunds` tables (already cut by `mvp-scope.md`) | Never existed here |
| Multi-row SQL transaction | **MongoDB transaction — requires a replica set** (Atlas free tier is one; standalone `mongod` is not) |
| `inventory` table with `capacity ≥ active claims` (BR-16) | No inventory table — capacity **is** the embedded `seats` array; admin edits are version-guarded (`version`) |
| Application audit immutability via DB role privileges | Insert-only code path — **weaker**: no database-level guarantee. Accept for MVP, revisit at hardening |
| BR-16/BR-24…27 (refund rules) | Out of scope — no refund domain exists |

**Action for reconciliation:** `docs/database-design.md`, `docs/data-concurrency.md`, `docs/concurrency.md`, and `docs/domain-model.md` still describe the Postgres/Prisma stack. They remain valid *design reasoning* but their DDL and code samples do not apply.
