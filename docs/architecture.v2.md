# Architecture — Railway Ticket Booking System (React + Express + MongoDB)

| Field | Value |
|---|---|
| **Status** | Draft v1.0 · 2026-12-11 |
| **Stack** | React SPA (Vercel) · Express API + worker (Railway) · MongoDB (Native Driver) · Better Auth |
| **Style** | **Modular monolith — two deployables, zero microservices.** One API service; background work is a worker process in the same codebase. |
| **Supersedes** | `docs/architecture.md` / `docs/architecture-overview.md` (Next.js/Postgres) — divergence in §9 |
| **Rules applied** | Prefer simplicity · MVP first · no overengineering · no microservices unless justified (they are not) |

---

## 1. Scope and constraints

- **MVP features:** Authentication · Train Search · Booking · Payment · Email Confirmation (+ operator schedule/inventory management).
- **Excluded:** refund, cancellation, waitlist, seat classes.
- **Hard bounds:** ≤ 100 seats per run · flat fare · 3 roles · booking states `PENDING → CONFIRMED → COMPLETED` + `EXPIRED`.
- **The one guarantee that must never regress:** *a seat is never sold twice* — database-enforced (`domain-model.v2.md` INV-1).

---

## 2. System context

```mermaid
flowchart LR
    P[Passenger<br/>browser] --> W[Vercel<br/>React SPA]
    O[Operator / Admin<br/>browser] --> W
    W -->|HTTPS: session cookie + JSON| A[Railway<br/>Express API]
    A --> M[(MongoDB<br/>Atlas / Railway)]
    A -->|charge| PAY[Payment provider<br/>Stripe — adapter]
    PAY -->|webhook, signed| A
    A -->|outbox rows| WK[Railway worker<br/>cron]
    WK -->|send| MAIL[Email provider]
    WK --> M
    A -->|OTP / session| BA[Better Auth<br/>runs in-process]
```

**Trust boundaries:** everything outside the API is untrusted. Two inbound channels are special: the **payment webhook** (signature-verified, raw body) and **Better Auth** endpoints (framework-owned).

---

## 3. Containers and deployment

| Container | Platform | Why |
|---|---|---|
| React SPA | **Vercel** | Static + edge CDN; instant rollbacks |
| Express API | **Railway** | Long-lived HTTP service, native Mongo driver connections, easy private networking |
| Worker (email dispatch, expiry sweep) | **Railway** (separate process, same image) | Runs on a schedule; shares the API's code and DB access |
| MongoDB | **Atlas** (or Railway-managed) | **Must be a replica set** — transactions require it |

```
apps/web/   React + Vite + Tailwind + Shadcn        → Vercel
apps/api/   Express + TypeScript                    → Railway
  src/
    routes/    thin — validate, call service, shape response
    services/  business logic + transactions
    repos/     Mongo Native Driver — the only layer that touches the driver
    ports/     PaymentProvider / EmailSender interfaces + adapters
    middleware/ auth (Better Auth), rbac, rate-limit, correlation-id, errors
packages/shared/  types + Zod schemas shared by web and api
api/openapi.v2.yaml   contract — drift fails CI
```

**Why not microservices:** one domain, one team (solo), one transaction spans booking + claims + outbox. Splitting services would replace a local transaction with a distributed saga — the exact failure mode the MVP exists to avoid.

---

## 4. Request pipeline (Express)

```
request → correlation-id → rate-limit → better-auth session → rbac (default-deny)
        → zod validation → route → service (transaction) → repo (driver)
        → envelope { data } | { error { code, message, details[] } }
```

- **Auth:** Better Auth issues an HTTP-only session cookie; API reads the session server-side. SPA and API are on different origins → cookie `SameSite=None; Secure`, explicit CORS allowlist of the Vercel domain only.
- **RBAC:** default-deny middleware; route table declares required role (`passenger | operator | admin`). Unknown role ⇒ deny.
- **Ownership:** predicates live **inside** the query (`{ userId }`) → miss yields `404`, never `403`.
- **Errors:** single error mapper; `E11000` on the claim index → `409 SEAT_UNAVAILABLE`; no SQL/driver internals leak.

---

## 5. Core flows

### 5.1 Booking (the critical path)

```mermaid
sequenceDiagram
    participant C as Client
    participant API as Express
    participant DB as MongoDB (tx)
    C->>API: POST /bookings + Idempotency-Key
    API->>API: auth, rbac, validate, capacity ≤ 100
    API->>DB: startTransaction
    DB->>DB: release expired ACTIVE claims for these seats (lazy expiry, INV-3)
    DB->>DB: insert booking PENDING + ACTIVE claims + outbox row
    DB-->>API: commit (or E11000 on claim index)
    API-->>C: 201 { pnr, expiresAt }  |  409 SEAT_UNAVAILABLE
    Note over API: no network I/O inside the transaction
```

- **Conflict path:** `E11000` → rollback → `409`, never retried server-side, never queued.
- **Idempotent replay:** same `Idempotency-Key` + payload → original PNR; same key, different payload → `409 IDEMPOTENCY_KEY_REUSED`.
- **Hold:** `expiresAt` = now + 10 min, set once, never extended.

### 5.2 Payment

```mermaid
sequenceDiagram
    participant C as Client
    participant API as Express
    participant P as Payment provider
    API->>C: POST /bookings/:pnr/pay → 202 + redirect/hosted fields
    C->>P: pays on provider UI (card data never touches us)
    P->>API: POST /payments/webhook (signed)
    API->>API: read raw body → verify signature (constant time)
    API->>API: dedupe on providerEventId (unique index)
    API->>DB: tx: booking PENDING→CONFIRMED + payment SUCCEEDED + outbox
    API-->>P: 200
    Note over API: client-reported success changes nothing (INV: BR-19)
```

Edge cases, all cheap by construction: **duplicate webhook** → `E11000` on `providerEventId` → `200` no-op · **webhook for an expired booking** → rejected, money returned · **decline** → payment `FAILED`, booking stays `PENDING`, retry reuses the same idempotency key · **no DB transaction is ever open while waiting on the provider.**

### 5.3 Email confirmation

```
booking tx commits (outbox row written atomically)
  → worker cron (Railway): findOneAndUpdate { processedAt: null } ordered by occurredAt
  → render + send → set processedAt / attempts / lastError on failure
  → backlog alert if the oldest pending row exceeds the threshold
```
At-least-once delivery, dedupe by `_id`. **Email is a consequence of the commit, never a trigger** — a rolled-back booking can never send mail (`INV-7`).

### 5.4 Auth

Better Auth handles register/login (email + OTP), sessions, and MFA for `operator`/`admin`. Business code only reads `session.user.role`. Role changes (admin action) write an audit row.

---

## 6. Data ownership rules

1. One database, one writer service — **no other service may write these collections**.
2. Business code talks to `repos/`, never to the driver directly outside that layer.
3. Framework-owned collections (`sessions`, `accounts`, `verifications`) are read-only for business code.
4. Every invariant in `domain-model.v2.md` §3 has exactly one owner: **the database for uniqueness/atomicity, the service layer for rules the index cannot express.**

---

## 7. Scalability review

**Positioning:** the MVP target is a regional rail operator — thousands of bookings/day, peak bursts at timetable release. The design is deliberately boring: stateless API, indexed reads, bounded documents.

| Area | Current posture | Review |
|---|---|---|
| **Search** | One indexed query `{origin, destination, journeyDate}`; ≤ 100-seat runs make availability a direct count | ✅ p95 ≤ 500 ms is an index + round-trip problem, nothing else. Add `{originCode, destinationCode, journeyDate}` and avoid `$lookup` |
| **Seat map** | Single-document read by `_id` | ✅ O(1); embedded seats mean no join to render the map |
| **Booking writes** | Short transaction + unique index; conflicts resolved in the index | ✅ Contention is per-seat, not global — no table/row lock escalation, no deadlock class |
| **Horizontal API scale** | API is **stateless** (sessions in Mongo) → Railway scales instances freely | ✅ Sticky sessions never needed |
| **Connection pooling** | Driver pool is **per instance**: set `maxPoolSize: 10–20`, sized so `instances × pool < Atlas connection limit` | ⚠️ **The classic failure** — unbounded pools × N instances exhaust `max_connections`. Set explicitly; alert on pool wait time |
| **Transactions** | Require replica set; transactions are short (3 inserts) and contain **no network I/O** | ✅ Keep them short forever. A provider call inside a transaction is a ban-list item |
| **Webhook burst** | Signature check is CPU-cheap; dedupe is an index hit | ✅ Safe under provider retry storms; `409`/duplicate → `200` keeps the provider from backing off |
| **Outbox worker** | Atomic `findOneAndUpdate` claim → safe with multiple worker replicas | ✅ No leader election needed |
| **Rate limiting** | In-memory per instance is unreliable across instances → use **Better Auth's DB-backed limiter** for auth routes; app-level best-effort elsewhere | ⚠️ Known MVP limitation, documented; upgrade to a shared store only if abuse appears |
| **Sessions** | Stored in Mongo; short-lived with refresh | ✅ Revocation is a document update — no cache coherence problem |
| **Reads at peak** | Search spikes happen at schedule release, not evenly | Optional later: 15–60 s in-process cache of search results — **only if p95 is breached**, and correctness must not depend on it |

**Explicit non-goals (do not build until a measured trigger):**

| Not now | Trigger to revisit |
|---|---|
| Redis / shared cache | p95 search > 500 ms after index tuning |
| Sharding | > 100M documents in `bookings`/`seat_claims`, or primary write saturation |
| Read replica | Search reads measurably starve booking writes |
| Service split | A second team + a boundary that survives independent deploys (none exists today) |
| Event bus / Kafka | A second consumer domain appears; outbox + cron is enough for email |
| CQRS / event sourcing | Never for this domain — current model is already the source of truth |

**Degradation posture:** search and seat maps stay available if the payment or email provider is down (both sit behind ports); the booking path never depends on either.

---

## 8. Decision log (ADR-lite)

| # | Decision | Rationale | Revisit when |
|---|---|---|---|
| D1 | **Modular monolith, two deployables** (SPA + API + worker) | Solo dev; one transaction spans the booking domain | A second team appears |
| D2 | **Embedded seat map** in `schedules` | Single-document reads; no sync problem; ≤ 100 seats | Seats exceed ~500 or get sold individually as inventory items |
| D3 | **MongoDB transactions + partial unique index** for the guarantee | Index arbitrates concurrency; transaction makes booking atomic | Never — this is the product's core promise |
| D4 | **Outbox + cron worker** for email | No queue infra; atomic with the state change | A second async consumer appears |
| D5 | **Provider ports** for payment/email | Q3/Q4 open; swapping costs one adapter file | Provider decided (then: implement, don't remove the port) |
| D6 | **Better Auth** for identity | Removes OTP/session/MFA code we'd otherwise own | Role model outgrows its `role` field |
| D7 | **No cache in the MVP** | ≤ 100 seats makes reads trivially cheap; a cache is a correctness risk for zero gain | Measured p95 breach (D-trigger above) |

---

## 9. Divergence from existing docs ⚠️

| Existing docs (Next.js / Postgres / Prisma) | This document |
|---|---|
| Next.js route handlers, all on Vercel | **Separate Express service on Railway** + SPA on Vercel — CORS and cookie settings are now real concerns |
| Prisma + SQL DDL, `PgBouncer` pooling | Mongo Native Driver, per-instance pool sizing |
| In-process `setInterval` expiry / Vercel Cron | **Railway worker process** — no serverless cron-granularity risk (`MVP-02` disappears) |
| `inventory` table + Redis availability cache | Embedded seats; no cache (D7) — `MVP-01`, `MVP-04` largely dissolve with the serverless pivot |
| `docs/architecture.md` Mermaid diagrams (container/component/request/booking/payment) | Replaced by §§2–5 here |

**Still valid from the old set:** the *reasoning* in `docs/concurrency.md` (races, retry rules), `docs/data-concurrency.md` (failure matrix), and ADR-003/004/005/008 (unique index, no server-side retry, outbox, provider port) — they are mechanism-agnostic and carry over.
