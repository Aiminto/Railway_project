# Architecture — Railway Ticket Booking System

| Field | Value |
|---|---|
| **Sources** | `domain-model.md`, `ADRs.md`, `prd.md`, `user-stories.md` |
| **Scope** | Diagrams: context, container, component, request, booking, payment |
| **Companion** | `architecture-overview.md` — narrative layering, monorepo layout, deployment |
| **Date** | 2026-12-10 |

**Operating principle:** *one deployable until it hurts.* Start as a modular monolith (ADR-001), scale by adding replicas and caching reads, split a module out only when a measured bottleneck demands it. Every diagram below reflects that — no service mesh, no message-broker dependency on the correctness path, no premature distributed transaction.

---

## 1. Context Diagram

System boundary, actors, and external systems.

```mermaid
flowchart LR
    subgraph Actors["Actors"]
        P["Passenger<br/>web · mobile"]
        O["Station Operator<br/>admin console"]
        A["Administrator<br/>admin console"]
        S["Support Agent<br/>admin console"]
    end

    subgraph External["External systems"]
        PAY["Payment Gateway<br/>authorize · capture · refund"]
        NTF["Notification Providers<br/>email · SMS · push"]
        TT["Timetable Service<br/>upstream, read-only"]
    end

    SYS[["Railway Ticket<br/>Booking System"]]

    P -->|"search · book · pay · cancel"| SYS
    O -->|"inventory · overrides · refunds"| SYS
    A -->|"pricing · users · reporting"| SYS
    S -->|"lookup · refund initiation"| SYS

    SYS -->|"signed API calls"| PAY
    SYS -->|"queued, at-least-once"| NTF
    SYS -->|"reads schedules + seat maps"| TT
```

| Exchange | Contract |
|---|---|
| Actor → System | `api-contract.md`, JWT + RBAC, OpenAPI-generated client |
| System → Payment | Port/adapter; only a **verified webhook** confirms money (ADR-008, BR-19) |
| System → Timetable | Anti-corruption layer inside the `schedule` module; no upstream DTO leaks |
| System → Notifications | Consumed from outbox, never inline on the booking path (ADR-005) |

---

## 2. Container Diagram

Four containers: one web app, one API image (three commands), and the data tier.

```mermaid
flowchart TB
    subgraph Client["Client"]
        WEB["<b>Next.js Web App</b><br/>apps/web · App Router · SSR"]
    end

    subgraph API["<b>NestJS API</b> — apps/api · single image, 3 commands"]
        CTRL["HTTP layer<br/>controllers · guards · validation · rate limit"]
        APP["Application layer<br/>use cases · transaction boundary"]
        MOD["Domain modules<br/>booking · inventory · payment · search<br/>ticketing · notification · identity · admin"]
        ADPT["Infrastructure adapters<br/>Prisma · Redis · gateway · outbox"]
    end

    subgraph Workers["Worker commands (same image)"]
        RELAY["<b>outbox-relay</b><br/>poll → publish · N replicas"]
        SCHED["<b>scheduler</b><br/>expiry · reconciliation · single instance via advisory lock"]
    end

    subgraph Data["Data tier"]
        PG[("PostgreSQL<br/><b>source of truth</b>")]
        REDIS[("Redis<br/>cache · holds · rate limits<br/><b>disposable</b>")]
    end

    subgraph Ext["External"]
        PAYG["Payment Gateway"]
        PROV["Email / SMS / push"]
        TTS["Timetable Service"]
    end

    WEB -->|"HTTPS · generated TS client"| CTRL
    CTRL --> APP --> MOD --> ADPT

    ADPT --> PG
    ADPT --> REDIS
    ADPT --> PAYG

    RELAY -->|"poll"| PG
    RELAY --> MOD
    RELAY --> PROV

    SCHED --> PG
    MOD -.->|"read-only"| TTS
```

**Why it scales for a startup**

| Choice | Payoff at 10⁶ bookings |
|---|---|
| One API image, 3 commands | One CI pipeline, one deploy, no orchestration overhead until it's needed |
| `api` replicas are stateless | Horizontal scale = change a number; no sticky sessions (ADR-006) |
| Redis is disposable | Losing it degrades speed, never correctness — no cache-coherence engineering (ADR-002) |
| Outbox in the same Postgres | No broker on the correctness path; a broker is an *optimization*, not a dependency |
| `scheduler` uses an advisory lock | Safe to run everywhere, executes exactly once — no leader-election infrastructure |

**Split triggers** (when a module leaves the monolith): sustained >30% of API CPU in `search`, or a scaling/latency profile that diverges from the rest. Search and Notification split first — both already communicate only through ports and events.

---

## 3. Component Diagram

Inside the API container. Dependencies point inward only.

```mermaid
flowchart TB
    subgraph Delivery["Delivery — interface/"]
        CTRL["Controllers"]
        GUARD["Guards<br/>JWT · roles · MFA"]
        VALID["DTO validation<br/>class-validator"]
        PRES["Presenters<br/>→ OpenAPI DTOs"]
    end

    subgraph Application["Application — application/"]
        UC["Use cases<br/>bookSeat · cancelBooking<br/>expireBookings · confirmPayment"]
        TX["Transaction boundary<br/>one local tx per use case"]
        OUTH["Outbox writer<br/>same tx as the change"]
    end

    subgraph Domain["Domain — domain/  ·  no framework, no I/O"]
        AGG["Aggregates<br/>Booking · Inventory · Payment"]
        VO["Value Objects<br/>Pnr · Money · SeatRef · JourneyDate"]
        ST["State machine<br/>BR-10 → BR-18"]
        EVENTS["Domain events<br/>BookingCreated · Confirmed · Cancelled"]
        PORTS["Ports<br/>BookingRepository · PaymentGateway<br/>SeatCapacityReader · Clock"]
    end

    subgraph Infra["Infrastructure — infrastructure/"]
        PRISMA["Prisma repositories"]
        CACHE["Redis<br/>availability · soft holds"]
        GW["Gateway adapters<br/>provider-specific"]
        RELAY2["Outbox relay"]
        SCHED2["Expiry / reconciliation jobs"]
    end

    CTRL --> GUARD --> VALID --> UC
    UC --> TX --> AGG
    UC --> OUTH
    AGG --> VO
    AGG --> ST
    AGG --> EVENTS
    AGG --> PORTS

    PRISMA -. "implements" .-> PORTS
    GW -. "implements" .-> PORTS
    CACHE -. "advisory only" .-> AGG
    EVENTS --> RELAY2
    TX --> SCHED2
    UC --> PRES
```

| Rule | Enforcement |
|---|---|
| Domain imports nothing from NestJS, Prisma, or Redis | ESLint `import/no-restricted-paths` |
| Infrastructure implements domain ports | DIP — swap Prisma or the gateway without touching `BR-*` |
| One use case = one transaction boundary | `INV-G01`, `INV-G02` |
| Cache is advisory to the domain | `INV-S06` — domain logic identical with Redis absent |

**Module ↔ aggregate mapping**

| Module | Aggregate(s) | Notable invariants |
|---|---|---|
| `booking` | `Booking` + `SeatClaim` | INV-S01…S03, INV-B01…B06 |
| `inventory` | `Inventory` | INV-S04, BR-16 |
| `payment` | `Payment` + `Refund` | INV-M01…M04 |
| `search` | *(read-only)* | BR-17 |
| `ticketing` | `QrTicketPayload` | BR-29 |
| `notification` | *(consumer, idempotent)* | BR-30 |
| `identity` | `User` + `RefreshSession` | INV-G04 |

---

## 4. Request Flow — search (read path)

Optimistically cached; never on a transactional path.

```mermaid
sequenceDiagram
    actor U as Passenger
    participant W as Next.js (SSR)
    participant S as Search Module
    participant R as Redis
    participant D as PostgreSQL

    U->>W: GET /search?from&to&date&passengers
    W->>S: POST /api/v1/search
    S->>R: GET avail:{schedule}:{date}:{class}<br/>GET search:{sha}

    alt cache hit (≤15s old)
        R-->>S: availability hint
    else cache miss
        S->>D: schedules + COUNT(active seat_claims)
        D-->>S: rows
        S->>R: SETEX (avail 15s · search 60s)
    end

    S-->>W: results + availability hint
    W-->>U: rendered page (SSR) · TTFB ≤ 500ms

    Note over S,D: Staleness is allowed (BR-17).<br/>The booking transaction re-verifies<br/>against the database — a hint can be<br/>wrong, a sold seat never is.
```

| Property | Value |
|---|---|
| Locks taken | **None** |
| Consistency | Eventual (15 s) — acceptable because §5 re-verifies |
| Degradation | Redis down → read-through to Postgres; slower, correct |
| Scale lever | Replicas + cache hit rate; add read replica if `COUNT(*)` dominates |

---

## 5. Booking Flow — the correctness-critical path

```mermaid
sequenceDiagram
    actor P as Passenger
    participant W as Next.js
    participant B as Booking Module
    participant R as Redis
    participant DB as PostgreSQL
    participant G as Payment Gateway

    P->>W: select seat → Continue
    W->>B: POST /api/v1/bookings<br/>Idempotency-Key

    rect rgb(235, 245, 255)
    Note over B,DB: ONE TRANSACTION — atomic or nothing
    B->>DB: INSERT booking (PENDING, expires_at = +600s)
    B->>DB: INSERT seat_claim (ACTIVE)
    Note over DB: no inventory write — capacity is a cold-path value
    B->>DB: INSERT outbox (BookingCreated)
    end

    alt seat already claimed
        DB-->>B: unique violation
        B-->>W: 409 SEAT_UNAVAILABLE
        W-->>P: "seat taken" + refreshed map
    else class sold out
        DB-->>B: 0 rows affected
        B-->>W: 409 CLASS_SOLD_OUT
    else committed
        B->>R: SET hold:{seat} EX 600 (after commit)
        B-->>W: 201 { pnr, expiresAt }
        W-->>P: countdown 10:00
        B->>G: authorize(idempotencyKey = pnr:attempt)
        G-->>B: accepted
        B-->>W: 202 PENDING
    end
```

**Expiry path (runs at `expires_at`, no passenger involvement)**

```mermaid
sequenceDiagram
    participant SC as scheduler
    participant DB as PostgreSQL
    participant R as Redis

    Note over SC: every 60s · advisory lock → exactly once
    SC->>DB: SELECT bookings WHERE status='PENDING'<br/>AND expires_at <= now() SKIP LOCKED
    loop per booking
        SC->>DB: tx: booking → EXPIRED<br/>seat_claim ACTIVE → RELEASED<br/>outbox (BookingExpired)
        SC->>R: DEL hold:{seat}
    end
    Note over DB: CLAIMS RELEASED, NOT DELETED<br/>rows kept for audit (§7.2 domain-model)
```

**Why this cannot double-book** (`domain-model.md` §7.1):

| Layer | Role | If it fails |
|---|---|---|
| Partial unique index `WHERE status='ACTIVE'` | **The guarantee** | It can't — insert rejected |
| Single transaction | No torn state | Full rollback |
| Redis soft hold | Checkout UX only | Wasted attempt, never a double booking |

Ordering rule `INV-G02`: the Redis hold and the gateway call both happen **after** commit. A crash in between leaves a `PENDING` booking the scheduler releases — self-healing.

---

## 6. Payment Flow — webhook-driven confirmation

```mermaid
sequenceDiagram
    actor P as Passenger
    participant W as Next.js
    participant B as Booking Module
    participant G as Payment Gateway
    participant DB as PostgreSQL
    participant O as Outbox Relay
    participant N as Notification

    P->>W: confirm payment
    W->>B: POST /bookings/{pnr}/pay<br/>Idempotency-Key = pnr:attempt
    B->>G: capture(idempotencyKey)
    G-->>B: accepted
    B-->>W: 202 { status: PENDING }
    Note over B: booking is NOT confirmed here (BR-19)

    G->>B: webhook · signed · event_id
    B->>B: verify signature

    alt valid signature + booking PENDING
        B->>DB: tx: payment=CAPTURED<br/>booking=CONFIRMED<br/>outbox (BookingConfirmed)
        B-->>G: 200
    else duplicate event_id
        B-->>G: 200 (already applied)
    else signature invalid
        B-->>G: 401 · no state change
    else booking already EXPIRED/CANCELLED
        B->>DB: tx: outbox (RefundDue)
        Note right of B: BR-15 — auto-refund the capture
        B-->>G: 200
    end

    O->>DB: poll unprocessed outbox
    O->>N: BookingConfirmed
    N-->>P: e-ticket by email + SMS (≤30s)

    rect rgb(255, 240, 240)
    Note over B,G: RECONCILIATION — webhook never arrived
    loop every 60s
        B->>DB: PENDING past TTL or past authorize
        B->>G: query by idempotency key
        alt captured, unconfirmed
            G-->>B: captured
            B->>DB: CONFIRMED + outbox
        else not captured
            B->>DB: EXPIRED + release claims + outbox
        end
    end
    end
```

**Refund sub-flow** (triggered by `BR-24`…`BR-27`)

| Step | Action | Failure handling |
|---|---|---|
| 1 | Passenger/agent cancels → tx: claims `RELEASED`, booking `CANCELLED`, refund preview computed | Seats freed **before** money moves |
| 2 | `PaymentGateway.refund(idempotencyKey = pnr:cancel:seq)` | Retry with same key — never double-refund (`INV-M03`) |
| 3 | Gateway webhook → `RefundProcessed` → outbox | Reconciliation polls if webhook lost |
| 4 | Notification: "refund issued" then "refund settled" | Settlement 5–7 business days (`BR-26`) |

**Money invariants enforced here:** `INV-M02` (`Σ refunds ≤ captured`), `INV-M03` (idempotency), `INV-M04` (charged = displayed), `INV-B03` (`CONFIRMED` ⇒ verified gateway state only).

---

## 7. Scaling posture

From launch to millions of bookings, in the order the levers should be pulled.

| Stage | Trigger | Changes | What we deliberately do **not** do yet |
|---|---|---|---|
| **1 · Launch**<br/>≤ 10³ TPS | default | 1 API replica · PgBouncer · Redis cache · single Postgres | No microservices, no broker, no read replicas |
| **2 · Growth**<br/>search latency climbs | p95 `/search` > 500 ms | Add API replicas · Postgres **read replica** for search/reporting · tune `avail:*` TTL | Still one writer, still one transaction |
| **3 · Read pressure**<br/>`COUNT(*)` dominates | availability queries > 60% of DB load | Denormalized `available` counter on `inventory`, maintained in the booking transaction (already version-guarded, `INV-S04`) | No CQRS/event sourcing |
| **4 · Split**<br/>one module dominates CPU | sustained > 30% API CPU in `search` | Extract `search` (then `notification`) as a service along its existing port boundary | Booking stays monolithic — it is the hard part and it benefits most from local transactions |

**Cost of this plan:** one database, one deploy, one transaction to reason about — until measurements say otherwise. The correctness guarantee (§5) never changes across stages: it is a database constraint, so it survives every refactor and every split.

---

## Traceability

| Diagram | Domain model | User stories | ADRs |
|---|---|---|---|
| §1 Context | BR-31, BR-33 | US-24, 28, 31, 33 | 006, 008 |
| §2 Container | §3 aggregates | — | 001, 002, 005, 010 |
| §3 Component | §1, §3 | — | 001, 007, 009 |
| §4 Request | BR-17, INV-S06 | US-01, 02 | 011 |
| §5 Booking | §7 all | US-04–07, 19, 20 | **002, 003, 004, 012** |
| §6 Payment | BR-19–23, INV-M* | US-09–12, 16–18 | 005, 008 |
