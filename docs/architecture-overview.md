# Architecture Overview

Governing decisions: `ADRs.md`. This doc describes *how the pieces fit*; ADRs explain *why*.

---

## 1. Container view

```mermaid
flowchart TB
    subgraph Client["Client tier"]
        WEB["Next.js (apps/web)<br/>App Router · SSR · Server Actions"]
    end

    subgraph API["API tier — single NestJS app (apps/api)"]
        GW["HTTP layer<br/>Controllers · Guards · Validation"]
        APP["Application layer<br/>Use cases · DTO mapping"]
        MOD["Domain modules<br/>booking · inventory · payment · search · notification · user · admin"]
        INFRA["Infrastructure<br/>Prisma repos · Redis · outbox relay · payment adapters"]
    end

    subgraph Data["Data tier"]
        PG[(PostgreSQL<br/>source of truth)]
        REDIS[(Redis<br/>cache · holds · rate limits)]
        OUTBOX[("outbox table<br/>inside PG")]
    end

    subgraph Ext["External"]
        PAY["Payment gateway"]
        MSG["Email / SMS / push"]
        SCHED["Timetable service<br/>upstream, read-only"]
    end

    WEB -->|"HTTPS · generated TS client"| GW
    GW --> APP --> MOD --> INFRA
    INFRA --> PG
    INFRA --> REDIS
    INFRA --> OUTBOX
    INFRA --> PAY
    INFRA --> MSG
    MOD -.->|"read-only"| SCHED
    OUTBOX -->|"poller"| MOD
```

**Boundary rule:** modules never read each other's tables directly. Cross-module calls go through the target module's public application service (in-process, typed interface).

---

## 2. Request flows

### 2.1 Search → availability (read path)

```
Web → Search module
  1. Redis GET availability:{scheduleId}:{date}:{class}   (ADR-011, TTL 15s)
  2. miss → read-through to Postgres (inventory + active seat-claim count)
  3. return projected availability DTO
```
No locks. Staleness is acceptable and is re-verified at booking time.

### 2.2 Book (write path — the correctness-critical one)

```
Web → Booking module
  1. Redis SOFT-HOLD seat (TTL 600s)      ← UX only, NOT correctness (ADR-003)
  2. BEGIN TRANSACTION (Postgres)
       - INSERT booking (status=PENDING, pnr)
       - INSERT seat_claim  → unique index rejects a duplicate (ADR-003)
       - no inventory write: capacity is a cold-path value (ADR-004)
       - INSERT outbox row (BookingCreated)
     COMMIT
  3. call PaymentGateway.authorize(idempotencyKey = pnr:attempt)
  4. webhook → verified → UPDATE booking → CONFIRMED (separate tx)
  5. outbox relay → notification + search-cache invalidation
```
Failure at step 3/4 → booking stays `PENDING`; expiry scheduler (ADR-012) releases the seat claim after 600s.

Full failure matrix: `data-concurrency.md` §5.

### 2.3 Cancel → refund

```
Cancel use case (single Postgres transaction)
  - verify booking ∈ cancellable state
  - UPDATE seat_claim → status='RELEASED'  (frees the seat; row kept for audit)
  - UPDATE booking → CANCELLED
  - recompute refund from FareRule (PRD FR-REFUND-02)
  - INSERT outbox (BookingCancelled → notification)
Then, async: PaymentGateway.refund(idempotencyKey = pnr:cancel:seq)
  - webhook → RefundProcessed → outbox → notification
```

---

## 3. Clean Architecture layering (per module)

```
src/
  modules/
    booking/
      domain/            ← Enterprise rules. No framework, no I/O.
        booking.ts            aggregate root + state machine (ADR-012)
        seat-claim.ts         entity
        booking-status.ts     value object / enum
        events.ts             domain events
        ports.ts              BookingRepository, PaymentGateway, Clock
      application/       ← Use cases. Orchestrates a transaction.
        book-seat.ts
        cancel-booking.ts
        expire-bookings.ts    scheduler handler
        dto/                  command & query objects
      infrastructure/    ← Adapters. Implements ports.
        booking-repository.prisma.ts
        payment/stripe.adapter.ts
        outbox-relay.ts
      interface/         ← Delivery mechanism.
        booking.controller.ts
        booking.http-dto.ts   ← feeds OpenAPI (ADR-007)
        booking.presenter.ts

    inventory/ search/ payment/ notification/ user/ admin/ schedule/ reporting/
  shared/
    kernel/              Result<T>, DomainEvent, DomainEventPublisher, Clock
    prisma/  redis/  config/  observability/
```

**Dependency rule:** arrows point inward only. `domain` imports nothing from NestJS, Prisma, or Redis. `application` imports `domain`. `infrastructure` and `interface` import inward. Enforced by an ESLint `import/no-restricted-paths` rule.

**SOLID mapping**

| Principle | Where it shows up |
|---|---|
| **S**ingle responsibility | One module = one reason to change; one use case = one file |
| **O**pen/closed | `PaymentGateway` port — new provider = new adapter (ADR-008) |
| **L**iskov | Any `BookingRepository` impl is substitutable (Prisma, in-memory for tests) |
| **I**nterface segregation | Narrow ports: `SeatClaimWriter` ≠ `BookingReader` |
| **D**ependency inversion | Domain defines ports; infrastructure implements them |

**DDD mapping**

| Concept | Application here |
|---|---|
| Bounded context | See `domain-model.md` §1 |
| Aggregate | `Booking` (root, owns seat claims) — one transaction per aggregate |
| Value object | `Pnr`, `Money`, `JourneyDate`, `BookingStatus` (immutable) |
| Domain event | `BookingCreated`, `BookingConfirmed`, `BookingCancelled`, `RefundProcessed` |
| Ubiquitous language | `domain-model.md` §6 |
| Anti-corruption | `schedule` module wraps the upstream timetable API; no raw upstream DTO leaks |

---

## 4. Monorepo layout

> The **authoritative** tree is [`project-structure.md`](./project-structure.md) — this is the summary view.

```
module-56-Rail/
  apps/
    web/          Next.js 15 · App Router · Tailwind
    api/          NestJS 11 · Prisma
  packages/
    contracts/    generated TS client + shared enums   (ADR-010)
  docs/           see project-structure.md
  api/
    openapi.yaml  baseline contract (ADR-007)
  db/             authoritative DDL (database-design.md)
  infra/          docker · postgres · redis · monitoring
  tests/          e2e (Playwright) · load (k6)
  scripts/        openapi pipeline · spec drift check
  PRD.md
  docker-compose.yml
  pnpm-workspace.yaml
```

---

## 5. Deployment (Docker)

| Service | Image | Notes |
|---|---|---|
| `web` | node (multi-stage) | Next.js standalone output |
| `api` | node (multi-stage) | NestJS; runs migrations on boot |
| `postgres` | postgres:16-alpine | Volume + nightly `pg_dump` |
| `redis` | redis:7-alpine | `--appendonly no`, `maxmemory-policy allkeys-lru` |
| `outbox-relay` | same api image | separate command; horizontal +1 replicas |
| `scheduler` | same api image | expiry + reconciliation jobs; single-instance via PG advisory lock |

Local dev: `docker compose up` for data tier only; `web` and `api` run on the host for hot reload.

**Scaling:** `api` and `web` scale horizontally behind a load balancer. No sticky sessions (ADR-006 refresh tokens are server-side). Correctness does not depend on which instance handles a request (ADR-003/004).

---

## 6. Cross-cutting concerns

| Concern | Approach |
|---|---|
| Config | Typed env schema (Zod) at boot; fail fast on missing vars |
| Logging | Structured JSON + `correlationId` propagated from a request-scoped context |
| Tracing | OpenTelemetry → Tempo/Jaeger (optional locally) |
| Health | `/health/live` (process) and `/health/ready` (DB + Redis ping) |
| Rate limiting | Redis token bucket, per-IP and per-user; stricter on `/search` and `/auth` |
| Validation | Class-validator DTOs at the HTTP boundary; domain objects never trust input |
| Feature flags | Env-driven flags for progressive rollout |
| Migrations | Prisma Migrate; reviewed as code; partial-index DDL lives here (ADR-009) |
