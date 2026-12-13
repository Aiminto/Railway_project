# MVP Scope & Delta

| Field | Detail |
|---|---|
| **Status** | Proposed — awaiting approval before any rewrite |
| **Date** | 2026-12-11 |
| **Defines** | MVP scope, and the delta from the current 16-document set + `apps/api` |
| **Supersedes** | ADR-001, ADR-010 (see §4.2 — must be formally superseded in `ADRs.md`, not silently contradicted) |
| **Complexity target** | **Simple to medium** |

> **This document is a plan, not a rewrite.** Nothing else has been modified. Per `docs/README.md`, an accepted ADR may only be changed by a superseding ADR — §4.2 lists exactly which ones that applies to.

---

## 1. MVP definition

### In scope

| # | Capability | Notes |
|---|---|---|
| M1 | **Search** | Trains by origin/destination/date |
| M2 | **Book** | Select seats, pay, receive a PNR |
| M3 | **Accounts** | Register, login, view own bookings |
| M4 | **Payments** | Single provider, charge and confirm |
| M5 | **Email** | Booking confirmation with ticket |
| M6 | **Three roles** | `PASSENGER`, `OPERATOR`, `ADMIN` |

### Explicitly out of scope

Cancellation · Refunds · Waitlist · Reschedule · Fare rules & promo codes · Seat classes · Multiple fare types · Reports/dashboard · Partitioning

### Constraints

| Constraint | Value | Consequence |
|---|---|---|
| Seats per train | **≤ 100** (hard) | Removes partitioning, removes the >50M-row gate, caps every scan |
| Seat classes | **None** | One seat is one seat; price does not vary by carriage or class |
| Tickets per person | **No limit** | Removes the 1–9 passenger cap; the only bound is the 100 seats on the train |
| Roles | 3 | Matches the existing `user_role` enum — no schema change |
| Deployment | **Vercel** | Full Next.js; no long-lived server process |

---

## 2. Scope decisions

| Decision | Rationale | Cost of the cut |
|---|---|---|
| Drop `travel_class` | The single largest source of schema and code complexity — it keys `inventory`, `fare_rules`, `seat_maps`, `seat_claims`, and four use cases | Price can never vary by class; `CLASS_SOLD_OUT` no longer exists |
| Drop fare types (7) | No child/senior/student/group pricing in MVP | Flat fare only; `calculateFare` collapses to a constant |
| Drop cancellation + refunds | Removes an entire state-machine branch and the refund ceiling race | **Eliminates Blocker PRR-04 outright** (see §7) |
| Drop waitlist + reschedule | Neither is needed to prove the core loop | — |
| Cap trains at 100 seats | Bounds every query; makes availability trivially computable | `PRE-03` (partitioning) can never fire |
| No per-person ticket limit | Simplifies validation; the train is the real bound | Must still bound a single booking's transaction size (§8) |
| Next.js on Vercel | One platform, one deploy, no container to build or operate | Discards the NestJS codebase; ADR-001/ADR-010 superseded |
| Email via outbox | The outbox already exists and is written in-transaction | **Converts Blocker PRR-01 from a gap into the email mechanism** |

---

## 3. CUT / KEEP inventory

### 3.1 Features & roles

| Item | Action |
|---|---|
| Search · Book · Accounts · Payments | **KEEP** |
| Email confirmation | **NEW** |
| Cancellation · Refunds · Waitlist · Reschedule | **CUT** |
| Fare rules, promo codes, adjustments | **CUT** |
| `PASSENGER` · `OPERATOR` · `ADMIN` | **KEEP** — no enum change |
| Reports / admin dashboard | **CUT** |

### 3.2 Data model

| Object | Action | Change |
|---|---|---|
| `users`, `refresh_sessions` | **KEEP** | — |
| `schedules` | **KEEP** | — |
| `seat_maps` | **KEEP** | drop `travel_class`; keep `features` only if still needed |
| `seat_claims` | **KEEP** | drop `travel_class` — **index untouched, see §3.4** |
| `bookings` | **KEEP** | drop `CANCELLED` status |
| `booking_passengers` | **KEEP** | drop `fare_type` |
| `payments` | **KEEP** | simplify to one provider |
| `outbox_messages` | **KEEP** | becomes the email dispatch queue |
| `audit_logs` | **KEEP** | required for `OPERATOR`/`ADMIN` actions |
| `inventory` | **SIMPLIFY** | rekey to `(schedule_id)`; drop the class dimension — or drop the table entirely, since ≤100 seats makes availability a direct count |
| `fare_rules` | **CUT** | |
| `refunds` | **CUT** | |
| `notification_prefs` | **CUT** | MVP sends transactional mail only |
| `travel_class`, `fare_type` enums | **CUT** | |
| `booking_status` | **SIMPLIFY** | `PENDING → CONFIRMED → COMPLETED`, plus `EXPIRED` |

### 3.3 Code

| Item | Action |
|---|---|
| `TRAVEL_CLASSES`, `matchesPreference`, ACCESSIBLE-seat logic (BR-04) | **CUT** |
| `FARE_TYPES`, `calculateFare` adjustments/taxes/fees/promos | **CUT** → flat fare |
| `allocateProportional`, `allocateEvenly` | **CUT** (flat fare needs neither) |
| `countFreeInClass`, `CLASS_SOLD_OUT`, `classifySeatConflict` | **CUT** → single `SEAT_UNAVAILABLE` |
| `pickSeat` class-priority sort | **SIMPLIFY** → carriage, then seat number |
| 1–9 passenger cap in `validateCommand` | **CUT** (bounded instead by the 100-seat train) |
| In-process `setInterval` expiry sweep | **CUT** → Vercel Cron + lazy read-time expiry (§4.3) |
| In-memory `MemoryRateLimiter` | **CUT** → does not work across serverless invocations |
| NestJS modules, controllers, guards, DI | **CUT** → Next.js route handlers + middleware |

### 3.4 Guarantees that MUST survive — do not lose these

These are the expensive, hard-won parts of the current design. Simplification must not touch them.

| ID | Guarantee | Why it survives |
|---|---|---|
| **INV-S01 / BR-09** | One `ACTIVE` claim per physical seat per run | `uq_active_seat_claim` is `(schedule_id, journey_date, carriage, seat_no) WHERE status='ACTIVE'` — **`travel_class` is not in the index.** Dropping the column does not touch the guarantee. This is the single most important fact in this document. |
| **ADR-003** | Claims are soft-released (`ACTIVE → RELEASED`), never deleted | Independent of class |
| **ADR-004 / §6.1** | `23505` → `409`, **never retried server-side** | Independent of class |
| **INV-G01 / ADR-005** | Outbox row written in the same transaction | Now *required* — it is the email trigger |
| **INV-G04 / BR-31** | Ownership in the `WHERE` clause → 404, never 403 | Independent of scope |
| **INV-G05** | Idempotency-Key authoritative at `uq_bookings_idem` | Independent of scope |
| **INV-M01** | Money as integer minor units, no floats | Flat fare makes this *easier*, not harder |
| **RC-12** | Expiry and "today" computed on the **database** clock | Critical on Vercel, where function clocks and DB clocks drift |
| **ADR-006** | Short-lived JWT + rotating refresh cookie | Works unchanged via Next.js `cookies()` |
| **ADR-007** | OpenAPI-first, spec is the contract | `api/openapi.yaml` survives; endpoints get trimmed |
| **ADR-002** | Postgres is the truth; the cache is disposable | Becomes stronger — serverless has no reliable local cache |

---

## 4. Architecture pivot

### 4.1 Target deployment

```mermaid
flowchart LR
    U[Browser] --> V[Vercel<br/>Next.js App Router]
    V --> PG[(Postgres<br/>Neon / Supabase<br/>pooled endpoint)]
    V --> K[Vercel KV /<br/>Upstash Redis]
    V --> S[Stripe]
    V --> E[Resend<br/>email]
    C[Vercel Cron] --> V
    S -->|webhook| V
    V -->|outbox → send| E
```

One platform, one repository, no container to build or operate.

### 4.2 ADR impact — must be recorded in `ADRs.md`

| ADR | Status | Change |
|---|---|---|
| **ADR-001** modular monolith | **SUPERSEDE** | Next.js on Vercel replaces "one image, three commands" |
| **ADR-010** pnpm monorepo | **SUPERSEDE** | Single Next.js app replaces `apps/web` + `apps/api` + `packages/contracts` |
| **ADR-002** Postgres truth / Redis disposable | **AMEND** | Redis → Vercel KV or Upstash (HTTP-based); may be dropped entirely |
| **ADR-009** Prisma | **AMEND** | Survives, but needs a pooled/accelerated endpoint for serverless |
| **ADR-011** read-through availability cache | **AMEND** | With ≤100 seats, a cache is optional — possibly delete |
| **ADR-012** booking state machine | **AMEND** | Drop `CANCELLED`; four states instead of five |
| **ADR-003** partial unique index | **SURVIVES** | Unchanged |
| **ADR-004** optimistic / insert-based contention | **SURVIVES** | Unchanged |
| **ADR-005** local tx + outbox | **SURVIVES** | Now carries email delivery |
| **ADR-006** JWT + rotating refresh | **SURVIVES** | Unchanged |
| **ADR-007** OpenAPI-first | **SURVIVES** | Trim endpoints, keep the discipline |
| **ADR-008** payment port + webhook | **SURVIVES** | Simplifies to one provider (Stripe) |

### 4.3 Serverless-specific changes

| Concern | Current design | MVP design |
|---|---|---|
| **Expiry sweep** | `setInterval` every 15s inside the API process | **Lazy expiry on read** (`expires_at <= now()` treated as free at query time) **+ Vercel Cron as a backstop** to flip rows. Lazy is the primary mechanism because it needs no scheduler at all. |
| **Database connections** | Prisma pool, assumed PgBouncer | **Must** use a pooled connection string (Neon/Supabase pooler or PgBouncer). Un-pooled serverless connections exhaust `max_connections` within minutes — this is the #1 failure mode of this architecture. |
| **Rate limiting** | In-memory or self-hosted Redis | In-memory **does not work** (fresh isolate per invocation). Use Upstash/Vercel KV sliding window, or Vercel WAF. |
| **Idempotency fast path** | In-process → Redis | Redis probe is optional; `uq_bookings_idem` remains authoritative (ADR-002 already says this). |
| **Health probes** | `/healthz`, `/readyz` | Not applicable — no orchestrator. Use a synthetic external check instead. |
| **Stripe webhook** | — | Route handler; must read the **raw body** (`await req.text()`) before signature verification. |

### 4.4 Email

Transactional confirmation sent **after** the booking transaction commits, driven by the outbox:

1. Booking tx writes `outbox_messages` (already happens, same tx — INV-G01).
2. Vercel Cron reads `WHERE processed_at IS NULL ORDER BY occurred_at FOR UPDATE SKIP LOCKED LIMIT n`.
3. Send via Resend, set `processed_at`, record `attempts` / `last_error` on failure.
4. Alert if the oldest unprocessed row exceeds a threshold.

This is **PRR-01 solved by the MVP's own requirement** rather than as a separate remediation.

---

## 5. Per-artifact delta

| Artifact | Action | What changes |
|---|---|---|
| `PRD.md`, `docs/prd.md` | **TRIM** | Cut cancellation/refund/waitlist FRs; add email FRs; restate seat/role constraints |
| `docs/user-stories.md` | **TRIM** | Drop stories for cut features; add email + operator/admin stories |
| `docs/ADRs.md` | **AMEND** | Supersede ADR-001, ADR-010; amend ADR-002/009/011/012 (§4.2) |
| `docs/architecture.md` | **REWRITE** | Container + component diagrams change entirely; request/booking diagrams simplify |
| `docs/architecture-overview.md` | **REWRITE** | Layering and deployment sections are obsolete |
| `docs/domain-model.md` | **TRIM** | Drop BR-04, fare types, refund invariants (INV-M02, BR-24…27); simplify §7 state machine |
| `docs/database-design.md` | **REWRITE** | New DDL without `travel_class`/`fare_type`/`refunds`/`fare_rules`; §8 proof simplifies but **stays** |
| `docs/data-concurrency.md` | **TRIM** | Class-dimension races and refund flows removed |
| `docs/concurrency.md` | **TRIM** | Drop `CLASS_SOLD_OUT`, refund concurrency, class-level tuning; **keep §6 retry rules and the reservation-timeout design** |
| `docs/api-contract.md`, `api/openapi.yaml` | **TRIM** | Remove cancel/refund/reschedule paths; add email-facing confirmation state |
| `docs/project-structure.md` | **REWRITE** | Currently documents `infra/`, `.github/`, `scripts/` that do not exist; becomes a real Next.js tree |
| `docs/backend-roadmap.md` | **RETIRE** | Replaced by the frontend-centric build order |
| `docs/frontend-roadmap.md` | **PROMOTE** | Becomes the primary roadmap; F0–F6 re-scoped to MVP |
| `docs/sprint-plan.md` | **REWRITE** | 100 tasks / 537 SP mostly invalid; re-estimate against MVP |
| `docs/security-review.md` | **TRIM + EXTEND** | Drop refund/PPI items; **add** serverless-specific items (pooled connections, middleware auth, webhook signature) |
| `docs/production-readiness.md` | **REWRITE** | See §7 |

---

## 6. Code delta

| Area | Action |
|---|---|
| `apps/api` (53 files) | **RETIRE at cutover.** Useful as a reference for the domain logic, the SQL, and the tests — the integration suite (`V1` race, `V9` idempotency, `RC-03` expiry) should be **ported, not discarded**. |
| `apps/web` (new) | Next.js App Router: route handlers for the API, middleware for auth/role gating, server components for search and booking |
| Migrations | Port `0001`–`0003` with `travel_class`/`fare_type`/`refunds`/`fare_rules` removed. **`0002_uq_active_seat_claim` carries over byte-for-byte.** |
| Tests | Port `test/unit/*` and `test/integration/booking.spec.ts`; the integration suite is the regression net for the simplification |

---

## 7. Impact on production readiness

Re-evaluating `production-readiness.md` against this scope:

### Blockers eliminated by the cut

| ID | Risk | Why it dies |
|---|---|---|
| **PRR-04** | Refund ceiling race (INV-M02 unenforced) | **No refunds.** The trigger and the `refunds` table are both removed. |
| **PRD-03** | No IaC — environment not reproducible | Vercel *is* the platform configuration; `vercel.json` + dashboard settings replace it. |
| **PRD-04** | No failover | Managed Postgres (Neon/Supabase) provides it. |
| **PRE-01** | No resource envelope / autoscaling | Vercel autoscales by default. |

### Blockers that survive — all still launch-blocking

| ID | Risk | MVP form |
|---|---|---|
| **PRR-01** | Outbox never consumed | **Converted**: becomes the email pipeline (§4.4). Still must be built. |
| **SEC-01** | `.env.example` JWT secret passes validation | Unchanged |
| **SEC-02** | Auth fails open for unknown roles | Becomes a Next.js **middleware** concern — must default to deny |
| **SEC-03** | Auth is opt-in per route | Worse on Vercel: every route handler is public unless middleware protects it. Default must invert. |
| **SEC-04** | No auth module | Unchanged — accounts are in MVP |
| **PRD-01** | No backups / no tested restore | Unchanged — verify the managed provider's backup tier and **test a restore** |

**Net: 7 Blockers → 6.** The architecture pivot removes three, but **SEC-02/SEC-03 become more dangerous**, not less: on Vercel there is no framework-level guard ordering to lean on.

### New risks introduced by the pivot

| ID | Risk | Severity |
|---|---|---|
| **MVP-01** | Un-pooled Postgres connections from serverless functions exhaust `max_connections` | **Blocker** |
| **MVP-02** | Vercel Cron minimum interval may exceed the booking hold window — verify against your plan before designing expiry | **Critical** |
| **MVP-03** | Function/DB region mismatch adds latency to every booking transaction | **High** |
| **MVP-04** | In-memory state (rate limit, idempotency, caching) silently resets per invocation | **High** |
| **MVP-05** | `apps/api` deletion before the integration suite is ported loses the only proof of the no-double-booking guarantee | **Blocker** *(process)* |

---

## 8. Open decisions

| # | Question | Why it matters |
|---|---|---|
| Q1 | ✅ **RESOLVED 2026-12-12 — operator tooling is required; scope is *not* incomplete.** `OPERATOR`/`ADMIN` create trains, schedules and seat maps (FR-37, US-H1, P0, S8, launch-blocking). Seeding in S3 is a **development fixture only**, not the data strategy — it exists because EP3 cannot be built against an empty database, and it was never an alternative to tooling. The original concern ("tooling missing from M1–M6") is discharged: US-H1 sits in M6 on the critical path. See `prd.md` §8 for the full rationale. |
| Q2 | **Train cancelled by the operator** — with no `CANCELLED` status, what happens to confirmed bookings when a service is cancelled? | ✅ **RESOLVED 2026-12-12 at default: out of MVP.** No `CANCELLED` state ships. Reopening needs a cancellation scope re-baseline. |
| Q3 | **Payment provider** — Stripe assumed. | ✅ **RESOLVED 2026-12-12 at default: Stripe.** Drives ADR-008's adapter and the webhook route — ship port + mock, only the real adapter waits. |
| Q4 | **Email provider** — Resend assumed (serverless-native, generous free tier). | ✅ **RESOLVED 2026-12-12 at default: Resend.** Drives §4.4; already behind provider config. |
| Q5 | **Postgres provider** — Neon or Supabase assumed; both offer a pooled endpoint. | ⚠️ **CANNOT BE DEFAULTED — blocked on stack divergence (A).** `PROJECT_CONTEXT.md` names **MongoDB** as the stack of record, superseding the Postgres question; this row still carries the Postgres framing. Interim: if Postgres is reaffirmed, the provider must offer a pooler (MVP-01). |
| Q6 | **Single-booking passenger bound.** "No limit per person" is a per-user quota, but a single transaction still needs a ceiling. Bounded by the 100 seats on the train, with an explicit `MAX_SEATS_PER_BOOKING` guard. | ✅ **RESOLVED 2026-12-12 at default: `MAX_SEATS_PER_BOOKING = 9`**, additionally capped by the ≤100 seats on the train. Unbounded `INSERT ... VALUES` lists are a DoS vector — the guard ships regardless; the value is runtime configuration. |
| Q7 | **Where the app lives**: `apps/web` (keeps `pnpm-workspace.yaml` valid, avoids colliding with `apps/api` during migration) vs. repo root (simplest end state). | ✅ **RESOLVED 2026-12-12 at default: `apps/web`** (the stated recommendation), flattening after cutover. Affects §6. |

---

## 9. Traceability

| This document | Depends on |
|---|---|
| §3.4 guarantees | `ADRs.md` ADR-003/004/005/006/007/008 · `database-design.md` §8 |
| §4.2 ADR table | `ADRs.md` · `docs/README.md` ("never contradict an ADR without superseding it") |
| §4.3 serverless | `concurrency.md` §8.1 (pooling) · RC-12 (DB clock) |
| §4.4 email | `ADRs.md` ADR-005 · INV-G01 |
| §5 artifact delta | `docs/README.md` index (16 documents) |
| §7 readiness | `production-readiness.md` §4, §6, §7 |
| §8 open decisions | `prd.md` FRs · `user-stories.md` epics |

> **Note on `PROJECT_CONTEXT.md`:** still absent. This document is sourced from `PRD.md` and `docs/`. If it appears, reconcile against it and flag divergence rather than rewriting.
