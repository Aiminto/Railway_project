# Data & Concurrency Design

This is the **correctness-critical** document. Governing decisions: `ADRs.md` (esp. ADR-002, 003, 004, 005, 011, 012).

---

## 1. Schema (conceptual)

### 1.1 Booking context

| Table | Columns (key) | Constraints / indexes |
|---|---|---|
| `booking` | `id`, `pnr`, `user_id`, `schedule_id`, `journey_date`, `status`, `total_amount`, `currency`, `expires_at`, `version`, `created_at`, `updated_at` | **UNIQUE(pnr)**; INDEX(status, expires_at) for the expiry scanner |
| `seat_claim` | `id`, `booking_id`, `schedule_id`, `journey_date`, `carriage`, `seat_no`, `travel_class`, `status`, `created_at` | **PARTIAL UNIQUE(schedule_id, journey_date, seat_no) WHERE status='ACTIVE'** ← *the no-double-booking guarantee*; INDEX(booking_id) |
| `booking_passenger` | `id`, `booking_id`, `name`, `dob`, `id_doc_ref`, `fare_type`, `fare_amount` | INDEX(booking_id) |
| `outbox_message` | `id`, `event_id`, `event_type`, `payload`, `created_at`, `processed_at` | INDEX(processed_at) WHERE processed_at IS NULL |

### 1.2 Inventory / schedule context

| Table | Columns (key) | Constraints / indexes |
|---|---|---|
| `schedule` | `id`, `train_id`, `origin`, `destination`, `departure_at`, `arrival_at`, `day_mask` | INDEX(origin, destination, departure_at) |
| `seat_map` | `id`, `schedule_id`, `carriage`, `seat_no`, `travel_class`, `features` | **UNIQUE(schedule_id, carriage, seat_no)** |
| `inventory` | `schedule_id`, `travel_class`, `capacity`, `version` | **PK(schedule_id, travel_class)**; CHECK(capacity ≥ 0) |

### 1.3 Payment, identity, pricing

| Table | Columns (key) | Constraints / indexes |
|---|---|---|
| `payment` | `id`, `pnr`, `attempt`, `amount`, `currency`, `status`, `gateway_ref`, `idempotency_key`, `created_at` | **UNIQUE(idempotency_key)**; INDEX(pnr) |
| `refund` | `id`, `payment_id`, `amount`, `status`, `gateway_ref`, `idempotency_key` | **UNIQUE(idempotency_key)** |
| `fare_rule` | `id`, `name`, `type`, `conditions(jsonb)`, `adjustment`, `priority`, `valid_from`, `valid_to` | INDEX(valid_from, valid_to) |
| `user` / `refresh_session` | — | `UNIQUE(email)`; `UNIQUE(token_hash)`, INDEX(expires_at) |

**Rules**
- All money stored as **integer minor units** + ISO currency (never `float`).
- `journey_date` is a **date in the station's timezone**, not a UTC timestamp.
- Every mutable row carries `version` for optimistic checks (ADR-004).

---

## 2. The no-double-booking guarantee (ADR-003)

Three independent layers. **Layer 1 is the only one that matters for correctness.**

| Layer | Mechanism | Purpose | Failure impact |
|---|---|---|---|
| **1. Database** | Partial unique index on `seat_claim` for `status='ACTIVE'` | **Guarantees** one active claim per seat per run | Duplicate insert → `409`, no corruption |
| **2. Transaction** | Seat claim + inventory update + booking row commit **atomically** | No torn state; all-or-nothing | Rollback leaves nothing behind |
| **3. Redis soft hold** | `hold:{scheduleId}:{date}:{seatNo}` TTL 600s | UX only — avoids paying for a seat already in checkout | Lost hold → one wasted payment attempt, **never** a double booking |

### 2.1 Booking commit sequence

```
BEGIN;
  INSERT INTO booking (...) VALUES (... 'PENDING', expires_at = now()+600s);
  INSERT INTO seat_claim (...) VALUES (... 'ACTIVE');
      └─ unique index violation ⇒ ROLLBACK ⇒ HTTP 409 SEAT_UNAVAILABLE
         (whole class exhausted ⇒ pre-classified as HTTP 409 CLASS_SOLD_OUT)
  -- no inventory write: capacity is a cold-path value (database-design.md §8.2)
  INSERT INTO outbox_message (... BookingCreated ...);
COMMIT;
```

**Why this is sufficient:** Layer 1 cannot be bypassed by any code path — there is no way to create a second active claim, regardless of Redis state, instance count, or retry storm. No distributed lock, no lock renewal, no lease expiry to reason about.

### 2.2 Throughput property (ADR-004)
Contention is **per-seat**, not per-train. Bookings for different seats never serialize. Only two passengers targeting the *same* seat contend, and one loses with a clean `409`.

---

## 3. Transaction boundaries

| Operation | Scope | Notes |
|---|---|---|
| Book | 1 local tx: booking + seat claims + inventory + outbox | One aggregate write |
| Cancel | 1 local tx: release seat claims (`ACTIVE→RELEASED`) + status + refund calc + outbox | Frees seats before money moves |
| Expire (scheduler) | 1 tx **per booking** | `SKIP LOCKED` scan, idempotent |
| Confirm (webhook) | 1 tx: payment status + booking status + outbox | Idempotent on `event_id` |
| Refund settle | 1 tx: refund row + booking status + outbox | Separate from cancel (async money) |

**Rule:** never hold a database transaction open while calling a payment gateway or any network I/O. Authorize *after* commit; reconcile *after* timeout.

---

## 4. Redis keyspace (ADR-002, ADR-011)

| Key | Type | TTL | Purpose |
|---|---|---|---|
| `hold:{scheduleId}:{date}:{seatNo}` | STRING → `pnr` | 600s | Checkout soft hold (advisory) |
| `avail:{scheduleId}:{date}:{class}` | STRING (int) | 15s | Availability hint |
| `search:{sha}` | JSON | 60s | Search result cache |
| `idem:{key}` | STRING → response | 24h | Idempotency responses |
| `rl:{scope}:{id}` | counter | window | Rate limiting |
| `lock:scheduler` | SET NX EX 55 | 55s | Single-instance scheduler election |

**All keys are expendable.** Nothing in §2 depends on any of them.

---

## 5. Failure & compensation matrix

| Failure point | State left behind | Recovery |
|---|---|---|
| Crash after Redis hold, before commit | orphan hold | TTL 600s auto-releases |
| Unique index violation | nothing (rolled back) | return 409; client re-searches |
| `23505` on the seat unique index | nothing (rolled back) | return 409; client re-searches — **never retried server-side** |
| Crash after commit, before gateway call | `PENDING` booking holding a seat | expiry scheduler releases at `expires_at` |
| Gateway succeeds, webhook lost | `PENDING` despite capture | reconciliation job polls gateway by `idempotency_key` → confirms or refunds |
| Webhook arrives twice | duplicate event | `UNIQUE(event_id)` on outbox / consumer dedupe |
| Client reports "paid" without webhook | `PENDING` | **ignored** — never trust the client (ADR-008) |
| Redis flushed mid-checkout | lost hold | seat still protected by DB; another user may win → 409 on our side |
| Notification provider down | outbox rows unprocessed | relay retries with backoff; booking unaffected |
| Cancel succeeds, refund fails | `CANCELLED`, refund `INITIATED` | retry loop + reconciliation; seat already correctly freed |

---

## 6. Idempotency strategy

| Operation | Key | Where enforced |
|---|---|---|
| Create booking | `Idempotency-Key` header (client-generated) | Redis `idem:{key}` + replay of stored response |
| Payment authorize | `pnr:attempt` | `payment.idempotency_key` UNIQUE |
| Refund | `pnr:cancel:{seq}` | `refund.idempotency_key` UNIQUE |
| Webhook | gateway event id | outbox `event_id` UNIQUE |
| Cancel / expire | natural idempotence — re-running is a no-op on a terminal state | state machine rejects illegal transitions (ADR-012) |

---

## 7. Availability computation

```
available(schedule, date, class)
  = inventory.capacity
  − COUNT(seat_claim WHERE schedule_id, journey_date, class AND status='ACTIVE')
```

**Read path:** Redis → miss → SQL count → write-back with 15s TTL (ADR-011).
**Invalidation:** every commit that changes seat claims deletes the affected `avail:*` key in the same flow.

**Staleness contract:** a cached value may be up to 15 s old. It is a *display hint*. The booking transaction always re-verifies against Layer 1/2 — so the user is never sold a seat that does not exist; they may occasionally see one disappear at checkout (correct behaviour, clean `409`).

---

## 8. High-concurrency posture (`PRD.md` NFR-PERF-03: 10k concurrent, 2k TPS)

| Lever | Implementation |
|---|---|
| Read scaling | Redis availability cache + PG read replicas for search/reporting |
| Write scaling | per-seat insert contention instead of per-train lock (§2.2) |
| Connection pooling | PgBouncer (transaction pooling) in front of PG |
| Horizontal scale | stateless `api` replicas (ADR-006); no sticky sessions |
| Hot-seat mitigation | Redis soft hold filters most duplicate checkout attempts before they reach PG |
| Backpressure | Redis token-bucket rate limit; queue-based outbox relay |
| Observability | measure p95 on `/search` and `/bookings`; alert on 409-rate spike (may indicate an attack or a stale-cache bug) |

---

## 9. Indexes to verify under load

| Query | Index |
|---|---|
| Availability count | partial index on `seat_claim(schedule_id, journey_date, travel_class) WHERE status='ACTIVE'` |
| Expiry scan | `booking(status, expires_at) WHERE status='PENDING'` |
| Outbox relay | `outbox_message(processed_at) WHERE processed_at IS NULL` |
| Booking history | `booking(user_id, created_at DESC)` |
| Seat uniqueness | the partial unique index from §1.1 — **never drop or weaken** |
