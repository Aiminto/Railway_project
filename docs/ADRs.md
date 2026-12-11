# Architecture Decision Records (ADRs)

Source of truth for architectural decisions. Each ADR is immutable once **Accepted**; changes require a superseding ADR.

**Legend:** Status = Proposed | Accepted | Superseded

---

## ADR-001 — Modular monolith, not microservices

- **Status:** Accepted
- **Context:** `PRD.md` §7.1 lists 10 logical services. Team size and "prefer simplicity over overengineering" argue against 10 network hops, 10 deployment pipelines, and distributed transactions on day one.
- **Decision:** Ship **one NestJS application** organized into **modules that mirror the PRD's service boundaries exactly**. Each module owns its own tables and exposes only public application services. No cross-module table reads.
- **Consequences:**
  - ✅ Single deployable, single DB transaction spans booking + inventory + payment state atomically.
  - ✅ PRD logical architecture preserved as module boundaries — no contradiction.
  - ⚠️ Extraction to a real service later requires carving out a module along its existing boundary (Search and Notification are the first candidates).
- **Supersedes:** Nothing. Refines `PRD.md` §7.1 from *deployment* view to *logical* view.

## ADR-002 — PostgreSQL is the source of truth; Redis is disposable

- **Status:** Accepted
- **Context:** Two candidate sources of truth for seat state (DB vs. Redis) would create split-brain risk.
- **Decision:** All booking, inventory, and payment state lives in **PostgreSQL**. Redis holds only data that is **safe to lose or recompute**: availability cache, checkout soft-holds, rate limits, idempotency keys. Losing Redis degrades performance, never correctness.
- **Consequences:**
  - ✅ No cache-coherence bugs on the correctness path.
  - ✅ Redis flush = cold start, not data loss.
  - ⚠️ Availability reads are slower during Redis warm-up (mitigated by read-through + background refresh).

## ADR-003 — No double booking = database unique constraint, not a distributed lock

- **Status:** Accepted
- **Context:** `PRD.md` §7.2 suggests optimistic locking + saga. A Redis lock alone cannot guarantee correctness if Redis and PostgreSQL disagree.
- **Decision:** The **PostgreSQL partial unique index on active seat claims** is the single, final arbiter of no-double-booking. Redis soft-holds exist purely for checkout UX (to avoid wasting a payment attempt on a seat that is already held). Correctness never depends on Redis.
- **Consequences:**
  - ✅ Impossible to double-book even if Redis is down, partitioned, or flushed — the DB rejects the insert.
  - ✅ No lock renewal, no lease expiry, no Redlock algorithm to reason about.
  - ⚠️ Under extreme contention on one seat, losers receive `409 SEAT_UNAVAILABLE` and must re-search (correct and expected).
- **Refines:** `PRD.md` §7.2 "optimistic locking + saga" → same guarantee, simpler mechanism (see ADR-005).

## ADR-004 — Optimistic concurrency for capacity; no row-level locks on the hot path

- **Status:** Accepted
- **Context:** `SELECT ... FOR UPDATE` on inventory rows serializes every booking for a train and caps throughput.
- **Decision:** Seat claims are **inserts**, not updates — contention resolves at insert time via the unique index. Counters are **never written on the booking hot path**; where a counter must be updated (only cold paths, e.g. operator capacity edits), use a **version column with conditional update**, retrying bounded times.
- **Consequences:**
  - ✅ Contention is per-seat, not per-train — bookings for different seats never block each other.
  - ✅ Scales with number of seats, not with a global lock.
  - ⚠️ Retry loop must be bounded (max 3) and then surface a typed conflict error.

## ADR-005 — Local transaction + outbox instead of distributed saga

- **Status:** Accepted
- **Context:** `PRD.md` §7.2 mentions a saga. Inside a modular monolith with one database (ADR-001), a distributed saga is unnecessary machinery.
- **Decision:** Booking commit, seat claim, and payment-state transition happen in **one local ACDB transaction**. Asynchronous side effects (notifications, reporting, search-cache invalidation) are written to an **outbox table in the same transaction** and relayed to the message broker by a poller.
- **Consequences:**
  - ✅ Atomicity for the correctness-critical writes; no two-phase commit.
  - ✅ Notifications can never be lost — either the booking committed with its outbox rows or nothing happened.
  - ⚠️ At-least-once delivery → consumers must be idempotent.

## ADR-006 — JWT access token (10 min) + rotating refresh token in httpOnly cookie

- **Status:** Accepted
- **Context:** PRD requires JWT auth. Stateless access tokens alone force long-lived tokens or frequent logouts.
- **Decision:** Short-lived **JWT access token** (10 min, in memory / non-httpOnly) + **opaque rotating refresh token** stored in an `httpOnly; Secure; SameSite=Strict` cookie, persisted server-side for revocation. Admin accounts additionally require TOTP MFA.
- **Consequences:**
  - ✅ Immediate revocation possible (refresh-token row invalidated) without a token denylist.
  - ✅ XSS cannot steal the refresh token.
  - ⚠️ Web (Next.js) must use a cookie-aware fetch; mobile clients use a secure storage adapter.

## ADR-007 — OpenAPI-first: NestJS DTOs generate the spec; Next.js consumes a generated client

- **Status:** Accepted
- **Context:** Two hand-maintained API definitions will drift.
- **Decision:** The NestJS application is the **single source of the OpenAPI document**, generated from DTO/validation decorators at build time. `openapi.yaml` is a build artifact. The Next.js app consumes a **generated TypeScript client**, never hand-written fetch wrappers.
- **Consequences:**
  - ✅ Contract drift between frontend and backend becomes a compile error.
  - ⏳ `openapi.yaml` pending until DTOs exist (see `docs/README.md`).

## ADR-008 — Payment behind a port/adapter; confirmation is webhook-driven

- **Status:** Accepted
- **Context:** Gateway choice is still open (`PRD.md` OQ-1) and will be swapped at least once.
- **Decision:** Define a `PaymentGateway` **port** in the domain; adapters implement it per provider. Checkout returns `PENDING`; the booking becomes `CONFIRMED` only on a **signature-verified, idempotent webhook**. Every gateway call carries an `Idempotency-Key` derived from the booking PNR + attempt.
- **Consequences:**
  - ✅ Gateway vendor swap = new adapter, zero domain changes.
  - ✅ Client-side "payment succeeded" is never trusted for confirmation.
  - ⚠️ Requires a reconciliation job for bookings stuck in `PENDING` past TTL.

## ADR-009 — Prisma as ORM

- **Status:** Accepted
- **Context:** TypeORM is the NestJS default but has historically lagged on type safety and migration ergonomics.
- **Decision:** **Prisma** for data access. Partial unique indexes (ADR-003) are expressed in migration DDL where Prisma schema cannot model them natively.
- **Consequences:**
  - ✅ Generated types, safe migrations, no decorator/CLI split.
  - ⚠️ Raw SQL required for the partial index and for `ON CONFLICT` upserts (acceptable, localized to one migration + one repository).

## ADR-010 — pnpm monorepo with three packages

- **Status:** Accepted
- **Context:** Frontend and backend share types, enums, and the generated API client.
- **Decision:** `pnpm` workspaces: `apps/web` (Next.js), `apps/api` (NestJS), `packages/contracts` (generated OpenAPI client + shared enums). Shared *business logic* never lives in `packages/` — only types and transport concerns.
- **Consequences:**
  - ✅ One place for the API contract (ADR-007).
  - ⚠️ Enforce via lint rule: `packages/` may not import from `apps/`.

## ADR-011 — Availability is read-through cache with commit-time invalidation

- **Status:** Accepted
- **Context:** Search QPS dwarfs booking QPS (`PRD.md` NFR-PERF-03). Reading `COUNT(*)` per search is wasteful.
- **Decision:** Availability served from Redis with a **short TTL (15 s)** and **invalidated on every seat-claim commit**. During warm-up or miss, fall through to PostgreSQL read-through. The cached number is a *hint*; the booking transaction re-verifies against the DB.
- **Consequences:**
  - ✅ Stale reads may show a seat as free; the insert then fails with `409` — user is never sold a seat that doesn't exist.
  - ✅ Cache can be disabled entirely with no correctness impact.

## ADR-012 — Booking is an explicit state machine with a 10-minute expiry

- **Status:** Accepted
- **Context:** `PRD.md` FR-BOOK-01 requires a 10-minute hold. Implicit status flags drift.
- **Decision:** Booking status transitions are enumerated and enforced in the domain; a **scheduler releases `PENDING` bookings past TTL** by releasing seat claims (`ACTIVE → RELEASED`) in a transaction. All transitions emit a domain event.
- **Consequences:**
  - ✅ Every state change is auditable and drives notifications.
  - ⚠️ Scheduler must be idempotent (use `FOR UPDATE SKIP LOCKED` semantics on expiry scans).

---

## Decision summary table

| ADR | Decision | Key trade-off accepted |
|---|---|---|
| 001 | Modular monolith | Simpler ops; slower independent scaling |
| 002 | Postgres = truth, Redis = disposable | Slightly slower cold reads |
| 003 | Unique index for no-double-booking | Losers get 409 instead of queueing |
| 004 | Optimistic, insert-based contention | Bounded retries needed |
| 005 | Local tx + outbox | At-least-once → idempotent consumers |
| 006 | JWT + rotating refresh cookie | Cookie handling complexity on web |
| 007 | OpenAPI-first | Build step required before FE work |
| 008 | Payment port/adapter + webhook | Reconciliation job required |
| 009 | Prisma | Raw SQL for partial index |
| 010 | pnpm monorepo | Workspace lint discipline |
| 011 | Read-through availability cache | Occasional stale hint + 409 |
| 012 | Explicit booking state machine | Idempotent expiry scheduler |
