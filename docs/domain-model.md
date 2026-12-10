# Domain Model

DDD artifacts for the Railway Ticket Booking System. Invariants here are authoritative — code, API, and schema must all obey them. Governing decisions: `ADRs.md`.

---

## 1. Bounded contexts

```mermaid
flowchart LR
    subgraph Core["Core domain"]
        BK["Booking<br/>(seat claim, state machine, refund eligibility)"]
        SV["Schedule & Inventory<br/>(trains, seat maps, capacity)"]
    end
    subgraph Supporting["Supporting"]
        PY["Payment"]
        TK["Ticketing"]
        NT["Notification"]
        US["Identity"]
    end
    subgraph Generic["Generic"]
        SR["Search / Discovery"]
        RP["Reporting"]
    end
    SV --> BK --> PY
    BK --> TK
    BK --> NT
    BK --> US
    SR --> SV
    BK --> RP
```

| Context | Responsibility | Owes others |
|---|---|---|
| **Schedule & Inventory** | Trains, routes, seat maps, capacity, availability projection | Read-only feed to Search |
| **Booking** *(core)* | Holds seats, drives the state machine, computes refund eligibility | Emits events |
| **Payment** | Authorize / capture / refund via gateway port | Never decides booking status alone |
| **Ticketing** | E-ticket generation, QR signing, validation | Consumes `BookingConfirmed` |
| **Notification** | Email / SMS / push delivery | Pure consumer, idempotent |
| **Identity** | Accounts, roles, MFA, refresh-token store | — |
| **Search** | Query parsing, ranking, availability projection | Read-only over Inventory |
| **Reporting** | Dashboards, exports, reconciliation | Read-only projections |

**Context mapping:** Booking *uses* Schedule via a narrow port (`SeatCapacityReader`), never its tables. Search is downstream of Inventory and may be stale by design (ADR-011).

---

## 2. Aggregates

One aggregate = one transaction boundary = one consistency scope.

### 2.1 `Booking` — aggregate root
- **Identity:** `bookingId` (internal), `pnr` (public, unique — `PRD.md` FR-BOOK-05)
- **Owns:** `SeatClaim` entities (children), `Money totalFare`, `BookingStatus`
- **Invariants (enforced in the aggregate, never only in SQL):**
  - A booking can only transition through the legal state machine (ADR-012).
  - A `CANCELLED` or `EXPIRED` booking owns **zero** live seat claims.
  - Fare is immutable once `CONFIRMED`; refunds are recorded, never edited in place.
- **Concurrency:** one write per aggregate per transaction; no cross-aggregate writes.

### 2.2 `SeatClaim` — entity inside `Booking`
- **Identity:** `(scheduleId, journeyDate, seatNo)` — globally unique while active.
- **Invariants:** at most one *active* claim per seat per run; a claim belongs to exactly one booking.
- **Why not its own aggregate:** a seat has no independent lifecycle — it exists because a booking exists.

### 2.3 `Inventory` — separate aggregate
- **Identity:** `(scheduleId, travelClass)`
- **Invariants:** `available = capacity - activeClaims`; never negative.
- **Why separate:** capacity is updated by many bookings; putting it inside `Booking` would create a multi-booking lock. Coordinated with `Booking` via **conditional update + retry** (ADR-004), not a shared lock.

### 2.4 `Payment` — separate aggregate
- **Identity:** `(pnr, attempt)`
- **Invariants:** money amounts are immutable after authorization; every state change is keyed by gateway idempotency key (ADR-008).
- **Why separate:** payment lifecycle is driven by an external party (webhooks), not by the booking thread.

---

## 3. Entities, value objects, enums

### Value objects (immutable, compared by value)
| VO | Representation | Rules |
|---|---|---|
| `Pnr` | 6–8 alphanumeric | Uppercase, check-digit, globally unique |
| `Money` | `{ amount: bigint minor units, currency }` | Never float; arithmetic only within same currency |
| `JourneyDate` | ISO date + station timezone | Not a UTC timestamp — a departure is a local wall time |
| `SeatRef` | `{ scheduleId, carriage, seatNo }` | Validated against the seat map before claiming |
| `IdempotencyKey` | derived string | Scoped to one operation, one caller |

### Entities
| Entity | Aggregate | Notes |
|---|---|---|
| `SeatClaim` | Booking | Carries `status: ACTIVE \| RELEASED` |
| `FareRule` | Pricing (standalone) | Declarative conditions, evaluated by a pure function |
| `RefreshSession` | Identity | Rotating, revocable |
| `OutboxMessage` | — (infrastructure) | Written in the same tx as the domain change |

### Enums (shared via `packages/contracts`)
```
BookingStatus : PENDING | CONFIRMED | CANCELLED | COMPLETED | EXPIRED
PaymentStatus : INITIATED | AUTHORIZED | CAPTURED | FAILED | REFUNDED
TicketStatus  : VALID | USED | EXPIRED | CANCELLED
TravelClass   : STANDARD | FIRST_CLASS | SLEEPER | BUSINESS | ACCESSIBLE
FareType      : SINGLE | RETURN | SEASON | GROUP | CHILD | SENIOR | STUDENT
SeatStatus    : ACTIVE | RELEASED
```

---

## 4. Booking state machine (ADR-012)

```
                 ┌──────────────────┐
      create     │     PENDING      │  payment authorized (webhook)
   ─────────────►│  10-min TTL      │ ─────────────────────────────┐
                 └───────┬──────────┘                             │
                         │                                        ▼
        expiry scheduler │ timeout                        ┌──────────────┐
        (reverts claims) │                                │  CONFIRMED   │
                         ▼                                └──────┬───────┘
                 ┌──────────────┐                                │
                 │   EXPIRED    │              cancel ───────────┤
                 └──────────────┘                                ▼
                                                        ┌──────────────┐
                 operator cancels (disruption)          │  CANCELLED   │
                 ─────────────────────────────────────►└──────┬───────┘
                         ┌──────────────┐                     │
                         │  REFUNDED    │◄── refund settled ───┘
                         └──────────────┘        (payment ctx)
```

| From | To | Trigger | Seat claim |
|---|---|---|---|
| — | `PENDING` | Book use case commits | created `ACTIVE` |
| `PENDING` | `CONFIRMED` | verified payment webhook | kept |
| `PENDING` | `EXPIRED` | scheduler, >600s | **deleted** |
| `CONFIRMED` | `CANCELLED` | passenger or operator cancel | **deleted** |
| `CANCELLED` | `COMPLETED` | refund settled | — |
| `CONFIRMED` | `COMPLETED` | journey end (scheduled) | kept for audit |

**Illegal transitions throw a domain error — no silent no-ops.**

---

## 5. Domain events

| Event | Emitted by | Consumers | Delivery |
|---|---|---|---|
| `BookingCreated` | Booking | Notification (pending notice), Search invalidation | outbox → broker, at-least-once |
| `BookingConfirmed` | Booking | Ticketing (issue QR), Notification, Reporting | outbox |
| `BookingExpired` | Booking | Search invalidation, Reporting | outbox |
| `BookingCancelled` | Booking | Notification, Search invalidation, Payment (start refund) | outbox |
| `RefundProcessed` | Payment | Notification, Reporting | outbox |
| `PaymentFailed` | Payment | Notification, Booking (→ terminal failure path) | outbox |

**All consumers are idempotent** — keyed on `eventId` (ADR-005). Notification dedupes on `(eventId, channel)`.

---

## 6. Ubiquitous language

| Term | Means | Does **not** mean |
|---|---|---|
| **Seat claim** | The reservation of a specific seat by a booking | The physical seat itself |
| **Soft hold** | Redis advisory marker during checkout | A guarantee (see ADR-003) |
| **Hold** | The 10-minute window a `PENDING` booking owns its seat | An indefinite reservation |
| **Availability** | `capacity − activeClaims` for a class | Seats actually sellable right now |
| **Run** | One train on one date on one route | The train type |
| **Fare** | What the passenger pays (base + adjustments + tax) | The base fare |
| **Refund** | Money returned after cancellation | A voucher or credit |
| **PNR** | Public booking reference | The passenger's identity |

---

## 7. Invariants checklist (must hold at all times)

1. Two active bookings never claim the same seat on the same run. *(DB-enforced, ADR-003)*
2. `Inventory.available ≥ 0` after every committed transaction.
3. `Booking.status` moves only along §4's arrows.
4. A booking with zero live seat claims is never `CONFIRMED`.
5. Every money change on a booking has a matching, idempotent payment operation.
6. No booking is confirmed on the basis of a client-reported payment result — only a verified webhook (ADR-008).
7. Every state transition produces exactly one outbox row.
