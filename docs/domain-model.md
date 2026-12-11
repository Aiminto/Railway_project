# Domain Model — Railway Ticket Booking System

| Field | Value |
|---|---|
| **Sources** | `prd.md` §4–5, `user-stories.md`, `../docs/ADRs.md`, `../PRD.md` |
| **Focus** | **Seat allocation consistency** (§7) |
| **Date** | 2026-12-10 |

**Legend:** `BR-xx` business rule · `INV-xx` system invariant · `US-xx` user story · `FR-xx` functional requirement · `ADR-xxx` decision record

> **Seat claim convention:** claims are **soft-released** (`ACTIVE → RELEASED`), never physically deleted. Rows are retained for audit; the partial unique index only covers `ACTIVE`. This is authoritative — see §7.2.

---

## 1. Entities

Entities have identity and mutable lifecycle. All live inside an aggregate (§3).

### 1.1 `Booking` *(aggregate root)*
| Attribute | Type | Notes |
|---|---|---|
| `id` | UUID | Internal identity |
| `pnr` | `Pnr` (VO) | Public reference, **unique** (FR-05) |
| `user_id` | UUID | Owner (may be null for guest bookings in later phases) |
| `schedule_id` | UUID | The run being booked |
| `journey_date` | `JourneyDate` (VO) | Local station date |
| `status` | `BookingStatus` (VO) | State machine, §7.4 |
| `total_amount` / `currency` | `Money` (VO) | Immutable once `CONFIRMED` |
| `expires_at` | timestamp | `created_at + 10 min` (FR-06) |
| `version` | int | Optimistic guard (ADR-004) |
| `created_at` / `updated_at` | timestamp | Audit |

### 1.2 `SeatClaim` *(inside `Booking`)*
| Attribute | Type | Notes |
|---|---|---|
| `id` | UUID | |
| `booking_id` | UUID | Parent, required |
| `schedule_id` + `journey_date` | — | Part of the uniqueness key |
| `carriage` + `seat_no` | `SeatRef` (VO) | Resolved against `seat_map` |
| `travel_class` | `TravelClass` (VO) | Denormalized for fast availability counts |
| `status` | `SeatStatus` (VO) | `ACTIVE` \| `RELEASED` — **never deleted** |
| `created_at` / `released_at` | timestamp | `released_at` NULL ⇒ still active |

### 1.3 `BookingPassenger`
`booking_id`, `name`, `date_of_birth`, `id_doc_ref`, `fare_type`, `fare_amount` — one row per traveller (FR-05).

### 1.4 `Inventory`
`(schedule_id, travel_class)` composite key · `capacity` · `version`. `CHECK (capacity ≥ 0)`.

### 1.5 `SeatMap`
`(schedule_id, carriage, seat_no)` **unique** · `travel_class` · `features` (accessible, quiet, power). Defines *what can be claimed*.

### 1.6 `Schedule`
`train_id`, `origin`, `destination`, `departure_at`, `arrival_at`, `day_mask`. Read-only to Booking — wrapped by the `schedule` module (anti-corruption layer).

### 1.7 `Payment`
`(pnr, attempt)` · `amount` · `status: PaymentStatus` · `gateway_ref` · `idempotency_key` **unique** (FR-14).

### 1.8 `Refund`
`payment_id` · `amount` · `status` · `idempotency_key` **unique**.

### 1.9 `FareRule`
`name`, `type: FareType`, `conditions (jsonb)`, `adjustment`, `priority`, `valid_from`, `valid_to`. Evaluated by a pure function — no side effects.

### 1.10 `User` · `RefreshSession` · `NotificationPreference`
Identity context. `User.email` unique; `RefreshSession.token_hash` unique with `expires_at`.

### 1.11 `OutboxMessage`
`event_id` **unique** · `event_type` · `payload` · `processed_at`. Written in the *same transaction* as the domain change (ADR-005).

### 1.12 `AuditLog`
`actor_id`, `action`, `target`, `before`, `after`, `at`. Append-only (FR-36).

---

## 2. Value Objects

Immutable, compared by value. No identity.

| VO | Representation | Invariants |
|---|---|---|
| `Pnr` | 6–8 uppercase alphanumeric | Globally unique; contains a check digit; not reassignable |
| `Money` | `{ amount: bigint (minor units), currency }` | Integer only — **never float**; arithmetic only within the same currency; never negative except in explicit credit contexts |
| `JourneyDate` | ISO date + station timezone | A *local wall-clock* date, not a UTC timestamp; must match the schedule's operating day |
| `SeatRef` | `{ carriage, seat_no }` | Must exist in the `seat_map` for that schedule before a claim can be created |
| `IdempotencyKey` | derived string | Scoped to one operation + one caller; same key ⇒ same outcome (FR-14) |
| `BookingStatus` | enum | Transitions restricted to §7.4 |
| `SeatStatus` | enum `ACTIVE \| RELEASED` | Terminal — **no transition back to `ACTIVE`** |
| `TravelClass` | enum | `STANDARD \| FIRST_CLASS \| SLEEPER \| BUSINESS \| ACCESSIBLE` |
| `FareType` | enum | `SINGLE \| RETURN \| SEASON \| GROUP \| CHILD \| SENIOR \| STUDENT` |
| `Capacity` | non-negative int | `≥ 0`; cannot be set below active claims (US-29) |
| `QrTicketPayload` | signed, expiring | Signature verifiable offline; tampering ⇒ invalid (US-13) |

---

## 3. Aggregates

One aggregate = one transaction boundary = one consistency scope. **Never write across aggregates in one transaction except through the documented coordination in §7.**

| Aggregate root | Members | Owns the invariant | Why it is its own aggregate |
|---|---|---|---|
| **`Booking`** | `SeatClaim[]`, `BookingPassenger[]` | Seat claims belong to exactly one booking; a terminal booking holds zero `ACTIVE` claims | The booking is the only thing that can claim a seat |
| **`Inventory`** | — | `available ≥ 0`; `capacity` never below active claims | Capacity is written by *many* bookings — putting it here would create a multi-booking lock |
| **`Payment`** | `Refund[]` | Money is immutable after authorization | Lifecycle driven by an external party (webhooks), not the booking thread |
| **`FareRule`** | — | Rules only affect future bookings | Retired rules keep history (US-30) |
| **`User`** | `RefreshSession[]`, `NotificationPreference[]` | Credential and preference integrity | Independent lifecycle from any booking |

### 3.1 Cross-aggregate coordination
| Pair | Mechanism | Never |
|---|---|---|
| `Booking` ↔ `Inventory` | **No coordination on the booking path.** `inventory` is written only by operator adjustments (`FOR UPDATE` + version); capacity is never decremented during booking (`database-design.md` §8.2) | Shared row lock, distributed lock, hot-path counter |
| `Booking` → `Payment` | Authorize **after** commit; confirm via verified webhook (ADR-008) | Network I/O inside a DB transaction |
| `Booking` → outbox | Same transaction (ADR-005) | Fire-and-forget after commit |
| Reschedule: old claim → new claim | Single transaction: release old **and** create new, or neither (US-19) | Two separate transactions |

---

## 4. Relationships

### 4.1 Mermaid ERD

```mermaid
erDiagram
    USER ||--o{ BOOKING : places
    USER ||--o{ REFRESH_SESSION : owns
    USER ||--o{ NOTIFICATION_PREF : configures
    USER ||--o{ AUDIT_LOG : performs

    SCHEDULE ||--o{ BOOKING : covers
    SCHEDULE ||--o{ SEAT_MAP : defines
    SCHEDULE ||--o{ INVENTORY : caps

    SEAT_MAP ||--o{ SEAT_CLAIM : reserves
    BOOKING ||--|{ SEAT_CLAIM : owns
    BOOKING ||--o{ BOOKING_PASSENGER : carries
    BOOKING ||--o{ PAYMENT : attempts
    BOOKING ||--o| OUTBOX_MESSAGE : emits

    PAYMENT ||--o{ REFUND : settles
    FARE_RULE ||--o{ BOOKING : prices

    USER {
        uuid id PK
        string email UK
        string phone UK
        string role
    }
    SCHEDULE {
        uuid id PK
        uuid train_id
        string origin
        string destination
        datetime departure_at
        string day_mask
    }
    SEAT_MAP {
        uuid schedule_id PK_FK
        string carriage PK
        string seat_no PK
        string travel_class
        json features
    }
    INVENTORY {
        uuid schedule_id PK_FK
        string travel_class PK
        int capacity
        int version
    }
    BOOKING {
        uuid id PK
        string pnr UK
        uuid user_id FK
        uuid schedule_id FK
        date journey_date
        string status
        bigint total_amount
        string currency
        datetime expires_at
        int version
    }
    SEAT_CLAIM {
        uuid id PK
        uuid booking_id FK
        uuid schedule_id
        date journey_date
        string carriage
        string seat_no
        string travel_class
        string status
        datetime released_at
    }
    BOOKING_PASSENGER {
        uuid id PK
        uuid booking_id FK
        string name
        date date_of_birth
        string fare_type
        bigint fare_amount
    }
    PAYMENT {
        uuid id PK
        string pnr FK
        int attempt
        bigint amount
        string status
        string idempotency_key UK
    }
    REFUND {
        uuid id PK
        uuid payment_id FK
        bigint amount
        string status
        string idempotency_key UK
    }
    FARE_RULE {
        uuid id PK
        string name
        string type
        json conditions
        int priority
        date valid_from
        date valid_to
    }
    OUTBOX_MESSAGE {
        uuid id PK
        string event_id UK
        string event_type
        json payload
        datetime processed_at
    }
    AUDIT_LOG {
        uuid id PK
        uuid actor_id FK
        string action
        string target
        json before
        json after
        datetime at
    }
```

### 4.2 Relationship notes
| Relationship | Cardinality | Notes |
|---|---|---|
| `Booking → SeatClaim` | 1 : N (required) | A `CONFIRMED` booking has ≥ 1 `ACTIVE` claim |
| `SeatClaim → SeatMap` | N : 1 *(logical)* | The claim's `(schedule_id, carriage, seat_no)` **must** resolve to a seat-map row; enforced at claim creation, not by FK (seat maps are regenerated per run) |
| `Inventory` | per `(schedule, class)` | Not per seat — capacity is a class-level ceiling |
| `Booking → Payment` | 1 : N | Retry attempts; only one can be `CAPTURED` |
| `Payment → Refund` | 1 : N | Multiple partial refunds possible |
| `FareRule → Booking` | N : 1 *(snapshot)* | The fare is **copied** onto the booking at confirmation; later rule edits never touch it (US-30) |
| `OutboxMessage` | 1 : 1 with a state change | Emitted in the same transaction (ADR-005) |

---

## 5. Business Rules

### 5.1 Booking & pricing
| Rule | Statement | Traces |
|---|---|---|
| **BR-01** | A booking may contain 1–9 passengers (configurable); more is rejected before seat selection | FR-09, US-04 |
| **BR-02** | A booking must claim at least one seat and at most one seat per passenger | FR-05, US-05 |
| **BR-03** | A seat may only be claimed if it exists in the `seat_map` for that schedule | US-05, US-07 |
| **BR-04** | `ACCESSIBLE` class seats may only be claimed when the passenger profile satisfies the eligibility rule | FR-08, US-02 |
| **BR-05** | The quoted fare is frozen at confirmation; subsequent `FareRule` changes never reprice a `CONFIRMED` booking | FR-04, US-03, US-30 |
| **BR-06** | The amount charged equals the amount shown before payment — no fee may appear after submission | US-03 |
| **BR-07** | Promo codes are single-use per account, time-boxed, and rejected with a specific reason when invalid | FR-10, US-08 |
| **BR-08** | Maximum 9 seats per transaction; auto-assignment never yields an occupied or nonexistent seat | FR-09, US-05 |

### 5.2 Seat allocation & concurrency *(the core)*
| Rule | Statement | Traces |
|---|---|---|
| **BR-09** | **A seat may have at most one `ACTIVE` claim per `(schedule_id, journey_date)`.** Enforced by partial unique index — not application logic | FR-08, US-07, ADR-003 |
| **BR-10** | Seat claims are created and released only inside a transaction that also updates `Booking.status` — never in isolation | US-07, US-16, US-20 |
| **BR-11** | A seat claim may transition `ACTIVE → RELEASED` exactly once; a released claim is never reactivated | §7.2 |
| **BR-12** | A booking in a terminal state (`CANCELLED`, `EXPIRED`, `COMPLETED`) owns **zero** `ACTIVE` claims | INV-S03 |
| **BR-13** | A `PENDING` booking holds its claims until `expires_at`; the expiry job releases them atomically with the status change | FR-23, US-20 |
| **BR-14** | Rescheduling releases the original claim and creates the new one **in the same transaction** — never both, never neither | FR-22, US-19 |
| **BR-15** | If a payment webhook arrives for a booking already `EXPIRED` or `CANCELLED`, the confirmation is rejected and the captured money is automatically refunded | ADR-008, §7.5 |
| **BR-16** | `Inventory.capacity` may never be set below the count of `ACTIVE` claims for that class | US-29 |
| **BR-17** | Seat availability shown to the user is a *hint*; the claim transaction re-verifies against the database | ADR-011, US-02 |
| **BR-18** | Contention on a seat resolves to exactly one winner; losers receive `409 SEAT_UNAVAILABLE` and must re-search — never queued, never partially applied | US-07 |

### 5.3 Payment
| Rule | Statement | Traces |
|---|---|---|
| **BR-19** | A booking becomes `CONFIRMED` only on a signature-verified webhook — never on a client-reported result | FR-12, US-10, ADR-008 |
| **BR-20** | Every money-moving operation carries a derived idempotency key; the same key must never produce a second charge or second refund | FR-14, US-11, US-31 |
| **BR-21** | Money amounts are immutable after authorization; corrections are recorded as new `Refund` rows | INV-M01 |
| **BR-22** | A payment failure never destroys the booking — it remains `PENDING` inside the hold window so the passenger can retry | FR-13, US-11 |
| **BR-23** | No database transaction may remain open while awaiting a gateway response | §3.1 |

### 5.4 Cancellation & refund
| Rule | Statement | Traces |
|---|---|---|
| **BR-24** | Cancellation is permitted only before the route's cutoff time; after cutoff it is blocked with the reason displayed | FR-19, US-16 |
| **BR-25** | The refund preview shown to the passenger is exactly the amount later refunded | FR-20, US-17 |
| **BR-26** | Refunds go to the original payment method only, within 5–7 business days, and are tracked to settlement | FR-21, US-18 |
| **BR-27** | Operator-initiated service cancellation triggers a full refund with no passenger action | FR-24, US-21 |
| **BR-28** | A refund may never exceed the captured amount of its payment | INV-M02 |

### 5.5 Ticketing, notification, access
| Rule | Statement | Traces |
|---|---|---|
| **BR-29** | A ticket QR is signed and expires; a `CANCELLED` or `EXPIRED` booking's ticket fails validation | FR-16, US-13 |
| **BR-30** | Each domain event produces exactly one outbox row; consumers dedupe on `event_id` (at-least-once) | ADR-005, US-22 |
| **BR-31** | A passenger may read and act only on their own bookings | US-25, US-28 |
| **BR-32** | Refunds above the configured threshold require a second approver | US-31 |
| **BR-33** | Operator and admin accounts require MFA; all admin actions are written to the append-only audit log | FR-36, US-33, NFR-16 |

---

## 6. System Invariants

Must hold after **every** committed transaction. Violation = data corruption, regardless of user-visible symptoms.

### 6.1 Seat allocation (`INV-S*`) — see §7
| ID | Invariant |
|---|---|
| **INV-S01** | At most **one** `ACTIVE` `SeatClaim` exists per `(schedule_id, journey_date, carriage, seat_no)`. *Database-enforced.* |
| **INV-S02** | No `SeatClaim` ever has status other than `ACTIVE` or `RELEASED`, and no claim transitions out of `RELEASED`. |
| **INV-S03** | Every booking whose status ∈ {`CANCELLED`, `EXPIRED`, `COMPLETED`} owns **zero** `ACTIVE` claims. |
| **INV-S04** | `Inventory.available = capacity − COUNT(ACTIVE claims)` is **never negative**. |
| **INV-S05** | Every `ACTIVE` claim belongs to a booking in {`PENDING`, `CONFIRMED`} — no orphan claims, ever. |
| **INV-S06** | Seat state is identical whether or not Redis is reachable, flushed, or partitioned. |

### 6.2 Booking state (`INV-B*`)
| ID | Invariant |
|---|---|
| **INV-B01** | `Booking.status` changes only along the transitions in §7.4 — no skipping, no reversal. |
| **INV-B02** | Exactly one `PENDING` booking exists per `pnr`; `pnr` is never reused or reassigned. |
| **INV-B03** | `CONFIRMED` ⇒ payment status ∈ {`AUTHORIZED`, `CAPTURED`} — never a client claim. |
| **INV-B04** | `Booking.total_amount` never changes after `CONFIRMED`. |
| **INV-B05** | `expires_at` is set at creation and never extended once payment has been submitted. |
| **INV-B06** | Every status transition emits exactly one `OutboxMessage`. |

### 6.3 Money (`INV-M*`)
| ID | Invariant |
|---|---|
| **INV-M01** | Monetary values are integer minor units; no floating-point arithmetic touches money. |
| **INV-M02** | `Σ(refunds) ≤ captured_amount` for any payment. |
| **INV-M03** | The same `idempotency_key` never produces two charges or two refunds. |
| **INV-M04** | Amount charged = amount displayed at confirmation (BR-06). |

### 6.4 General (`INV-G*`)
| ID | Invariant |
|---|---|
| **INV-G01** | Every state change and its outbox row commit atomically — no event for a rolled-back change, no change without its event. |
| **INV-G02** | No database transaction performs network I/O. |
| **INV-G03** | Audit log rows are append-only; no update or delete path exists. |
| **INV-G04** | A passenger can only read bookings they own (BR-31). |
| **INV-G05** | Every write operation is idempotent under retry. |

---

## 7. Seat Allocation Consistency (deep dive)

The system's defining guarantee: **a seat is never sold twice.** This section specifies *why that is true*.

### 7.1 Authority hierarchy

| Layer | Mechanism | Role | Can it be wrong? |
|---|---|---|---|
| **1 · Database** | `UNIQUE(schedule_id, journey_date, carriage, seat_no) WHERE status = 'ACTIVE'` | **The guarantee.** Final arbiter | No — an insert either succeeds or is rejected |
| **2 · Transaction** | Booking + claims + inventory + outbox commit atomically | All-or-nothing; prevents torn state | No — rollback leaves nothing |
| **3 · Redis soft hold** | `hold:{scheduleId}:{date}:{seatNo}` TTL 600 s | **UX only** — avoids paying for an already-held seat | Yes, and that's acceptable |

**Design rule (ADR-002, ADR-003):** correctness must not depend on Layer 3. If Redis is flushed mid-checkout, the worst outcome is a wasted payment attempt and a `409` — never a double booking. Layers 1 and 2 are sufficient on their own.

### 7.2 Claim lifecycle: soft release, not delete

```
            created inside booking tx
                     │
                     ▼
              ┌────────────┐
              │   ACTIVE   │  ← covered by the partial unique index
              └─────┬──────┘
        ┌───────────┼───────────┬──────────────┐
        │ confirm   │ expire    │ cancel       │ operator cancel
        ▼           ▼           ▼              ▼
   stays ACTIVE   RELEASED    RELEASED       RELEASED
                  (hold TTL)  (passenger)    (disruption)
```

- The **only** transition is `ACTIVE → RELEASED` (BR-11); there is no path back.
- Rows are **retained**, giving an audit trail of every seat ever held (supports FR-36, dispute resolution, and post-incident analysis).
- The partial index ignores `RELEASED` rows, so the uniqueness guarantee is unaffected while history is preserved.
- Physical `DELETE` is reserved for data-retention purges, not for the booking lifecycle.

### 7.3 The commit sequence

```
BEGIN;
  INSERT booking            (status = PENDING, expires_at = now + 600s)
  INSERT seat_claim ×N      (status = ACTIVE)
      └─ unique violation ⇒ ROLLBACK ⇒ 409 SEAT_UNAVAILABLE
         (class exhausted ⇒ pre-classified as 409 CLASS_SOLD_OUT)
  -- no inventory write: capacity is cold-path only (database-design.md §8.2)
  INSERT outbox_message     (BookingCreated)
COMMIT;
  → Redis soft hold set (600s) — after commit, best-effort
  → gateway authorize(idempotency_key = pnr:attempt) — after commit
```

**Ordering rule:** Redis hold and gateway call happen *after* commit (INV-G02). A crash between commit and authorize leaves a `PENDING` booking that the expiry job releases at `expires_at` — self-healing, no manual intervention.

### 7.4 Booking state machine

| From | To | Trigger | Seat claim action |
|---|---|---|---|
| — | `PENDING` | Book commits | create `ACTIVE` ×N |
| `PENDING` | `CONFIRMED` | verified webhook | keep |
| `PENDING` | `EXPIRED` | scheduler, past `expires_at` | → `RELEASED` |
| `CONFIRMED` | `CANCELLED` | passenger or operator | → `RELEASED` |
| `CANCELLED` | `COMPLETED` | refund settled | — |
| `CONFIRMED` | `COMPLETED` | journey ended (scheduled) | kept for audit |

Any other transition throws `ILLEGAL_TRANSITION` — never a silent no-op.

### 7.5 Race conditions and how they resolve

| # | Race | Resolution |
|---|---|---|
| **R1** | Two passengers select the same seat simultaneously | Both insert; the unique index admits exactly one. Loser rolls back fully and gets `409` (BR-18) |
| **R2** | Webhook arrives *after* the expiry job released the claim | Webhook handler re-reads booking status **inside its transaction**; sees `EXPIRED`/`CANCELLED` → rejects confirmation and auto-refunds the capture (BR-15). The seat is already free for someone else |
| **R3** | Expiry job runs twice concurrently | `SKIP LOCKED` scan + status guard; the second run finds no `PENDING` row and does nothing (INV-B01, INV-G05) |
| **R4** | Passenger cancels while their hold is expiring | Both paths converge on the same transition; the state machine admits only one (BR-10) |
| **R5** | Reschedule vs. concurrent cancel of the same booking | `Booking.version` optimistic check; one wins, the other gets `ILLEGAL_TRANSITION` |
| **R6** | Availability cache shows a seat free after it was sold | Display is a hint (BR-17); the claim insert fails at Layer 1. User re-searches — never sold a phantom seat |
| **R7** | Payment succeeds, webhook never delivered | Reconciliation job polls the gateway by `idempotency_key`, confirms or refunds; booking never stranded `PENDING` past TTL |
| **R8** | Duplicate webhook delivery | `event_id` unique on outbox; consumer applies the transition once (BR-30) |
| **R9** | Two seats claimed, inventory counter not decremented | Impossible — both writes are in the same transaction (§7.3) |

### 7.6 Failure-mode summary

| Failure | Seat state afterward | Money state | Recovery |
|---|---|---|---|
| Crash before commit | unchanged | none | orphan Redis hold expires in 600 s |
| Unique-index violation | unchanged | none | `409`, user re-searches |
| `23505` on `uq_active_seat_claim` | unchanged | none | **do not retry** — return `409`, user re-searches (`concurrency.md` §6) |
| Crash after commit, before authorize | claims `ACTIVE`, booking `PENDING` | none | expiry job releases at `expires_at` |
| Gateway captured, webhook lost | claims `ACTIVE`, booking `PENDING` | captured | reconciliation confirms or refunds |
| Redis flushed mid-checkout | unchanged (DB authoritative) | possible wasted attempt | Layer 1 still guarantees correctness (INV-S06) |
| Cancel succeeded, refund failed | claims `RELEASED` | refund `INITIATED` | retry + reconciliation; seat already correctly freed |

**Invariant across every row above:** no state exists in which two `ACTIVE` claims reference the same seat.

### 7.7 Verification strategy

| Property | Test type |
|---|---|
| INV-S01 under N concurrent claims of one seat ⇒ exactly 1 success | Concurrency / load test |
| INV-S04 never negative after random interleavings of book/cancel/expire | Property-based test |
| INV-S03 holds after any sequence of transitions | Property-based test |
| INV-S06 identical results with Redis up / flushed / down | Integration test matrix |
| R2 (late webhook) refunds rather than confirms | Integration test with mocked gateway |
| R3 (double expiry run) processes each booking once | Integration test, two schedulers |
| BR-14 reschedule never leaves zero or two active claims | Property-based test |
| INV-M02 `Σ refunds ≤ captured` under retry storms | Property-based test |

These are the tests that must exist before the booking module is considered correct — they encode the invariants directly rather than asserting incidental behaviour.

---

## Traceability

| Section | PRD | User stories | ADRs |
|---|---|---|---|
| §1–2 Entities/VOs | FR-05, 07, 15, 16, 36 | US-04, 13, 26 | 009 |
| §3 Aggregates | — | — | 001, 004, 005 |
| §5.2 Seat rules | FR-08, 22, 23 | US-07, 19, 20, 29 | 002, 003, 011 |
| §5.3 Payment | FR-11–15 | US-09–12 | 008 |
| §5.4 Refunds | FR-19–24 | US-16–21 | 005, 012 |
| §7 Seat consistency | FR-06, 08, 23 | US-06, 07, 11, 19, 20 | **002, 003, 004, 011, 012** |
