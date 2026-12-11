# Seat Reservation Concurrency Strategy

| Field | Value |
|---|---|
| **Sources** | `domain-model.md`, `database-design.md` |
| **Scope** | Seat reservation under concurrent load |
| **Optimised for** | Peak booking windows — holiday surges, flash sales, 10k concurrent users |
| **Date** | 2026-12-11 |

**Legend:** `RC-xx` race condition · `INV-*` invariant · `BR-*` business rule · `ADR-*` decision record

---

## 1. Goals & non-goals

### Goals
| # | Goal | Measure |
|---|---|---|
| G1 | **Zero double bookings** | `INV-S01` — enforced by the database, not by coordination |
| G2 | Throughput scales with *distinct seats*, not with traffic | No global or per-train lock |
| G3 | Losers fail fast and cheaply | `409` in < 100 ms, no wasted connection time |
| G4 | Peak load degrades gracefully | Load shedding before DB saturation |
| G5 | Every write is safely retryable | `INV-G05` |

### Non-goals
- Waiting queues that serialise passengers onto a hot seat — we *reject* instead (`BR-18`).
- Distributed locks, lease renewal, or Redlock — correctness never depends on them (ADR-003).
- `SERIALIZABLE` isolation — the unique index gives a stronger, cheaper guarantee (ADR-004).

---

## 2. Contention model

Understanding *what actually contends* drives every choice below.

### 2.1 Three contention types

| Type | Contenders | Resolved by | Cost |
|---|---|---|---|
| **Hot seat** — many users target the same seat | N passengers, 1 seat | `uq_active_seat_claim` unique index | 1 winner, N−1 immediate `409` |
| **Hot class** — many users on the same train/class | N passengers, M seats | *nothing to resolve* — inserts touch different index entries | ~zero coordination |
| **Hot booking** — concurrent state change on one booking | webhook vs cancel vs expiry | Row lock on `bookings` | Serialised, but rare and short |

### 2.2 The key property

> **Write contention is proportional to the number of *contended seats*, not to traffic volume.**

Because the booking hot path performs **only inserts** and never reads-then-writes a shared row (`database-design.md` §8.2), two passengers booking *different* seats on the *same train* have no conflicting operation at all. They contend only at the B-tree page level, which PostgreSQL handles internally.

This is why removing the `UPDATE inventory` counter mattered: with a counter, every booking for a class would serialise on one row, capping throughput at lock latency regardless of how many seats remain.

### 2.3 What never contends

| Resource | Why |
|---|---|
| `inventory` row | Never written on the booking path (ADR-004) |
| Redis | Not on the correctness path at all (ADR-002) |
| `schedules` / `seat_maps` | Read-only during booking |
| Application instances | Stateless; no sticky sessions (ADR-006) |
| PNR generation | `uq_bookings_pnr` retry-on-collision, not a sequence lock |

---

## 3. Race conditions

### 3.1 Enumerated races

| # | Race | Window | Resolution | Detection |
|---|---|---|---|---|
| **RC-01** | Two passengers claim the same seat simultaneously | Between `INSERT seat_claims` and `COMMIT` | Unique index admits exactly one; loser's insert blocks on the index tuple until the winner commits, then raises `23505` | `409 SEAT_UNAVAILABLE` |
| **RC-02** | Payment webhook arrives *after* expiry released the seat | `expires_at` ± gateway latency | Webhook re-reads `bookings.status` **inside its transaction**; sees `EXPIRED` → rejects confirmation, auto-refunds the capture (BR-15) | `409 ILLEGAL_TRANSITION` + `RefundDue` event |
| **RC-03** | Expiry scheduler runs twice concurrently | Two scheduler instances | `FOR UPDATE SKIP LOCKED` + `WHERE status='PENDING'`; second run finds no row | Zero duplicate processing |
| **RC-04** | Passenger cancels while their hold expires | `expires_at` boundary | Both paths start at `bookings` with `FOR UPDATE`; one commits, the other sees the new status and raises `ILLEGAL_TRANSITION` | Domain state machine (INV-B01) |
| **RC-05** | Reschedule vs. cancel on the same booking | Concurrent requests | Same row lock; `bookings.version` optimistic check | `ILLEGAL_TRANSITION` |
| **RC-06** | Availability cache shows a seat free after it was sold | ≤ 15 s cache TTL (ADR-011) | Display is a hint (BR-17); the insert re-verifies against Layer 1 | `409`, user re-searches |
| **RC-07** | Gateway captured but webhook never delivered | Network/partition | Reconciliation polls gateway by `idempotency_key`; confirms or refunds | Booking never stranded past TTL |
| **RC-08** | Duplicate webhook delivery | At-least-once transport | `uq_outbox_event` on `event_id`; consumer applies once | Second delivery is a no-op |
| **RC-09** | Client retries `POST /bookings` after a timeout | Client network | `uq_bookings_idem` on `idempotency_key` → replay stored response | Same PNR returned, no second booking |
| **RC-10** | Client retries but the *original* never committed | Server crash pre-commit | No row exists; the retry is a genuine first attempt | Correct new booking |
| **RC-11** | Two schedulers + a webhook on the same booking | Triple concurrency | All three start at `bookings` with `FOR UPDATE` → strict serialisation; last-committed state wins | Exactly one transition |
| **RC-12** | App instance clock skew shifts `expires_at` | Multi-host deployment | `expires_at` is computed by **PostgreSQL `now()`**, never by an application clock | Expiry is globally consistent |
| **RC-13** | Outbox relay processes the same event twice | Relay restart | `processed_at IS NULL` predicate + `SKIP LOCKED` + `event_id` unique | `INV-G01` |
| **RC-14** | Seat released and re-claimed while the old booking is still `PENDING` | — | **Cannot occur**: a claim only leaves `ACTIVE` when its booking becomes `EXPIRED`/`CANCELLED`/`COMPLETED` (INV-S03) | Invariant test |

### 3.2 The two races that matter at scale

**RC-01 is the throughput-defining race.** When N passengers target one seat, N−1 transactions block on the same index tuple. The block lasts exactly as long as the winner's remaining transaction time. Therefore:

> **Transaction duration *is* the contention budget.** If the winning booking transaction takes 200 ms, every loser waits up to 200 ms before receiving its `409`. Keeping the transaction under 50 ms (§5.2) keeps the worst-case rejection under 50 ms too.

**RC-02 is the correctness-defining race.** A seat that has already been released must never be resurrected by a late webhook. The guard is not a check-then-act: the webhook's `UPDATE bookings SET status='CONFIRMED' WHERE id=? AND status='PENDING'` either affects one row or zero. Zero rows → refund path. There is no window in between.

---

## 4. Locking strategy

### 4.1 Layered approach

| Layer | Mechanism | Used for | Contention |
|---|---|---|---|
| **L0 — none** | Plain `INSERT` | Booking hot path (bookings, seat_claims, outbox) | Resolved by the unique index, not by a lock |
| **L1 — index tuple** | Unique index arbitration | Seat claim conflicts | Auto: wait for winner's commit, then `23505` |
| **L2 — row lock** | `SELECT … FOR UPDATE` | Booking state transitions (confirm / cancel / expire / reschedule) | Per-booking; one writer at a time |
| **L2b — skip** | `FOR UPDATE SKIP LOCKED` | Expiry scanner, outbox relay | Never waits; takes the next row |
| **L3 — advisory (transaction)** | `pg_advisory_xact_lock` | Scheduler single-flight | One holder; auto-released at commit |

### 4.2 Explicitly avoided

| Avoided | Why | What we do instead |
|---|---|---|
| `SELECT FOR UPDATE` on `inventory` | Serialises every booking for a class | No counter on the hot path (ADR-004) |
| `FOR SHARE` on inventory | Shared locks don't serialise readers/writers usefully — two txs both pass a `count(*)` check and both insert | Unique index |
| Table- or page-level locks | Would serialise an entire route | Per-seat index entries only |
| Redis / distributed locks | Split-brain risk; correctness would depend on cache state | DB constraint (ADR-003) |
| `SERIALIZABLE` isolation | Forces `40001` retry loops on the hot path | `READ COMMITTED` + unique index (ADR-004) |
| Session-level `pg_advisory_lock` | **Unsafe under PgBouncer transaction pooling** — the session can be handed to a different client | `pg_advisory_xact_lock`, or a dedicated non-pooled connection |

### 4.3 Lock ordering

Global order (from `database-design.md` §7.1) — every use case acquires in this order or skips a table:

```
bookings → payments → refunds → seat_claims → outbox_messages
```

Deadlock analysis:

| Scenario | Outcome |
|---|---|
| Two bookings, same seat | **No locks taken** — index arbitration, no deadlock possible |
| Booking vs. cancel, same booking | Both lock `bookings` first; one waits |
| Scheduler vs. booking | `SKIP LOCKED` never waits on a held row |
| Booking vs. operator capacity edit | Operator locks `inventory`, which booking never touches |
| Webhook vs. cancel | Both start at `bookings` |
| Relay vs. any writer | `SKIP LOCKED` + `processed_at IS NULL` |

**Result:** deadlock is structurally impossible, not merely unlikely. Expect `pg_stat_database.deadlocks = 0` under load; a non-zero value is a bug, not noise.

### 4.4 Timeouts

| Setting | Value | Scope | Purpose |
|---|---|---|---|
| `statement_timeout` | `5s` | role default | Ceiling for all statements |
| `lock_timeout` | `2s` | role default | Fail a stalled lock wait as a typed error |
| **`SET LOCAL statement_timeout='2s'`** | `2s` | booking tx only | Fit inside the 3 s client budget (NFR-02) |
| **`SET LOCAL lock_timeout='500ms'`** | `500 ms` | booking tx only | Fail fast under RC-01 contention |
| `idle_in_transaction_session_timeout` | `5s` | role default | No abandoned open transactions |
| Client HTTP timeout | `3s` | API | Bounds the whole call including retries |

> Timeouts are a **liveness** mechanism, never a **correctness** one. Aborting on `lock_timeout` rolls back cleanly; `INV-S01` holds regardless.

---

## 5. Transaction design

### 5.1 Three-phase rule

Every booking request is split so that no transaction ever does slow work.

```
┌─ PHASE 1 · PRE-COMMIT (outside any transaction) ──────────────┐
│  • authenticate, rate-limit, validate DTO                      │
│  • Redis idempotency probe  → replay response if known hit     │
│  • fare calculation (pure function)                            │
│  • seat existence check (cheap indexed read, advisory)         │
└────────────────────────────────────────────────────────────────┘
┌─ PHASE 2 · TRANSACTION (target < 50 ms p99) ──────────────────┐
│  bookings → seat_claims → outbox    (§5.3)                     │
│  no network I/O, no Redis writes, no fare rules (INV-G02)      │
└────────────────────────────────────────────────────────────────┘
┌─ PHASE 3 · POST-COMMIT (fire-and-forget) ─────────────────────┐
│  • Redis soft hold  SET hold:{seat} EX 600                     │
│  • gateway authorize(idempotency_key)                          │
│  • response to client with PNR + countdown                     │
└────────────────────────────────────────────────────────────────┘
```

**Phase 1 failures cost nothing.** A validation or fare error never opens a transaction, never takes a connection from the pool for long, and never blocks a seat.

### 5.2 Duration budget

| Metric | Target | Rationale |
|---|---|---|
| Booking tx p50 | < 10 ms | 3 inserts + 1 partial-index insert |
| Booking tx p99 | **< 50 ms** | Directly bounds RC-01 loser wait time |
| Phase 1 | < 30 ms | Reads + pure computation |
| Phase 3 | not on critical path | Errors here are logged and reconciled, never returned as booking failure |
| Whole request p95 | < 900 ms | `PRD.md` NFR-04 |

If p99 exceeds 50 ms, investigate in this order: connection acquisition → index contention (`buffer_contention` on `uq_active_seat_claim`) → autovacuum lag → disk latency.

### 5.3 Canonical booking transaction

Order is forced by the `seat_claims.booking_id` FK and matches the global lock order:

```sql
BEGIN;
  SET LOCAL statement_timeout = '2s';
  SET LOCAL lock_timeout      = '500ms';

  -- 1. idempotency conflict fails fast, before any seat is touched
  INSERT INTO bookings (id, pnr, user_id, schedule_id, journey_date,
                        status, total_amount, currency, idempotency_key, expires_at)
  VALUES ($1,$2,$3,$4,$5,'PENDING',$6,$7,$8, now() + interval '10 minutes');
      └─ 23505 on uq_bookings_idem ─► ROLLBACK ─► replay original response

  -- 2. THE ARBITER
  INSERT INTO seat_claims (booking_id, schedule_id, journey_date,
                           carriage, seat_no, travel_class, status)
  VALUES ($1,$4,$5,$9,$10,$11,'ACTIVE');
      └─ 23505 on uq_active_seat_claim ─► ROLLBACK ─► 409 SEAT_UNAVAILABLE

  -- 3. same transaction → INV-G01
  INSERT INTO outbox_messages (event_id, event_type, aggregate_id, payload)
  VALUES ($12,'BookingCreated',$1,$13);
COMMIT;
```

**Notes**
- `now()` is the **database clock** (RC-12).
- Exactly three statements; no `SELECT` round-trips. Session state via `SET LOCAL`, which survives PgBouncer transaction pooling (a bare `SET` would not).
- Rollback on conflict is cheap: two row inserts and a partial-index entry, discarded.

### 5.4 State-transition transactions

| Transaction | Lock | Predicate that makes it idempotent |
|---|---|---|
| Confirm (webhook) | `FOR UPDATE` on booking | `UPDATE bookings SET status='CONFIRMED' WHERE id=? AND status='PENDING'` → 0 rows = already handled |
| Cancel | `FOR UPDATE` on booking | `WHERE status IN ('PENDING','CONFIRMED')` |
| Expire | `FOR UPDATE SKIP LOCKED` | `WHERE status='PENDING' AND expires_at <= now()` |
| Release claim | — (update in same tx) | `SET status='RELEASED', released_at=now() WHERE booking_id=? AND status='ACTIVE'` |

Every transition writes its outbox row in the same transaction (`INV-G01`).

---

## 6. Retry strategy

### 6.1 Classification — the single most important rule

> **A seat conflict is a business outcome, not a transient failure. It must never be retried server-side.**

Retrying `23505` on `uq_active_seat_claim` converts a cheap `409` into repeated database contention — the retry will almost certainly lose again, because the seat is gone. Under flash-sale load this turns a N-way conflict into a connection-pool exhaustion event.

### 6.2 Error taxonomy

| Error | SQLSTATE | HTTP | Server retry? | Action |
|---|---|---|---|---|
| Seat already claimed | `23505` `uq_active_seat_claim` | `409 SEAT_UNAVAILABLE` | **Never** | Client re-searches |
| Class exhausted | `23505` + pre-check | `409 CLASS_SOLD_OUT` | **Never** | Client re-searches |
| Idempotency replay | `23505` `uq_bookings_idem` | replay original body | **Never** | Same response as first attempt |
| PNR collision | `23505` `uq_bookings_pnr` | `201` after regen | **Once** (new PNR) | Astronomically rare |
| Deadlock detected | `40P01` | `503` | **Yes**, bounded | Backoff + jitter |
| Serialization failure | `40001` | `503` | **Yes**, bounded | Backoff + jitter (should not occur — we run `READ COMMITTED`) |
| Lock timeout | `55P03` | `503` + `Retry-After` | **Yes**, bounded | Backoff + jitter |
| Statement timeout | `57014` | `503` + `Retry-After` | **Yes**, bounded | Backoff + jitter |
| Connection failure / admin shutdown | `57P01`/`08xxx` | `503` | **Yes**, bounded — *only if an idempotency key was presented* | Otherwise surface `503` |
| Check/FK violation | `23514`/`23503` | `400`/`409` | **Never** | Programming error |
| Gateway timeout | — | `502` | **Yes**, same idempotency key | Gateway-side idempotency |

### 6.3 Policy

| Parameter | Value |
|---|---|
| Max attempts | **3** (ADR-004: bounded, then typed error) |
| Backoff | Exponential with **full jitter**: `sleep = random(0, min(1000, 50 × 2^n)) ms` |
| Sleep budget across attempts | ≤ 400 ms total |
| Retry only when | an `Idempotency-Key` is present (`INV-G05`) — otherwise a retry could duplicate work |
| Retry only on | `40P01`, `40001`, `55P03`, `57014`, `57P01`, `08xxx`, gateway timeout |
| Never retry | `23505` (any), `23514`, `23503`, `401`, `403`, `404`, `422` |
| Circuit breaker | Open after 50 consecutive `5xx` from the gateway → fail fast with `502` instead of holding connections |

**Full jitter** (not equal jitter) is deliberate: under a flash sale, fixed or capped delays synchronise retries into a thundering herd. Randomised spacing spreads the load.

### 6.4 Idempotency ladder

| Layer | Key | Durability | Serves |
|---|---|---|---|
| Fast path | Redis `idem:{key}` (24 h) | Disposable | Sub-millisecond replay detection |
| **Authoritative** | `uq_bookings_idem` partial unique | **PostgreSQL** | Guarantees one booking even if Redis is lost (RC-09/RC-10) |
| Money | `uq_payments_idem`, `uq_refunds_idem` | PostgreSQL | `INV-M03` |
| Events | `uq_outbox_event` | PostgreSQL | `INV-G01`, RC-08/RC-13 |

Redis only short-circuits the check; the database is the arbiter if they disagree (ADR-002).

### 6.5 Backpressure before retry

Retries are the last line of defence, not the first. In order:

1. **Rate limit** per IP and per user (Redis token bucket) — rejects before a connection is taken.
2. **Pool admission control** — if every connection is busy, return `503` + `Retry-After: 1` immediately rather than queueing past the client timeout.
3. **Shed non-critical work first**: widen search cache TTL → pause reporting exports → batch outbox relay. Never shed booking writes.
4. Only then: bounded retry with jitter.

A `503` that arrives in 5 ms is a better outcome than a `3 s` timeout that already consumed a connection.

---

## 7. Reservation timeout

### 7.1 Two layers, one authority

| Layer | TTL | Authority | Purpose |
|---|---|---|---|
| Redis soft hold `hold:{schedule}:{date}:{seat}` | 600 s | **Advisory** | Stops a second user entering checkout for a held seat (UX) |
| `bookings.expires_at` | 600 s (DB clock) | **Authoritative** | Determines when the seat is actually released |

If the two drift, **the database wins.** Losing Redis costs one wasted checkout attempt; losing the DB column would cost correctness — so only the DB one is load-bearing (ADR-002/003).

```
t=0          select seat ──► Redis hold EX 600 ──► POST /bookings
                              │                       │
                              │                       └─► booking PENDING, expires_at = now()+600s
                              │                           seat_claim ACTIVE
t=0..600     user enters payment (visible countdown)
                              │
t=600        ┌────────────────┴─────────────────┐
             │  expiry scheduler (every 60 s)    │
             │  PENDING + expires_at <= now()    │
             │  ├─ booking → EXPIRED            │
             │  ├─ seat_claim → RELEASED        │◄── seat returns to inventory
             │  └─ outbox BookingExpired        │
             └──────────────────────────────────┘
                              │
t>600        late webhook arrives ──► RC-02 guard: status != PENDING
                                        └─► reject + auto-refund (BR-15)
```

### 7.2 Configuration

| Parameter | Value | Source |
|---|---|---|
| Hold duration | **600 s (10 min)** | `PRD.md` FR-06, ADR-012 |
| Extension after payment submitted | **Forbidden** | `INV-B05` |
| Clock source | PostgreSQL `now()` | RC-12 |
| Scheduler interval | 60 s | — |
| Batch size per cycle | 500 bookings | Bounds transaction length |
| Scan | `FOR UPDATE SKIP LOCKED` | RC-03 |
| Redis hold TTL | 600 s, aligned to `expires_at` | Advisory only |

### 7.3 Expiry scheduler

```sql
-- single-flight: transaction-scoped, PgBouncer-safe (§4.2)
SELECT pg_advisory_xact_lock(hashtext('booking-expiry'));

FOR b IN SELECT id FROM bookings
          WHERE status = 'PENDING' AND expires_at <= now()
          ORDER BY expires_at
          LIMIT 500
          FOR UPDATE SKIP LOCKED
LOOP
    BEGIN;                       -- one transaction per booking
      UPDATE bookings SET status='EXPIRED', version = version + 1
       WHERE id = b.id AND status = 'PENDING';        -- 0 rows → already handled
      UPDATE seat_claims SET status='RELEASED', released_at = now()
       WHERE booking_id = b.id AND status = 'ACTIVE';
      INSERT INTO outbox_messages (...) VALUES (..., 'BookingExpired', ...);
    COMMIT;
    -- after commit: DEL hold:{seat}  (best-effort, advisory)
END LOOP;
```

**Properties**
- **Idempotent**: the `AND status='PENDING'` predicate makes a second run a no-op (RC-03).
- **Bounded**: `LIMIT 500` keeps each cycle short; a large backlog drains over several cycles rather than in one long transaction.
- **Self-healing**: a crash mid-loop leaves the remaining bookings for the next cycle.
- **Non-blocking**: `SKIP LOCKED` means it never waits on an in-flight webhook or cancel.

### 7.4 Optional: defer expiry for in-flight payments

Under slow gateways, a strict 600 s expiry can release a seat that is about to be captured — correct (BR-15 refunds it), but wasteful churn at peak.

| Policy | Behaviour |
|---|---|
| **Default** | Expire at 600 s, no exceptions. Simplest; refund path handles late captures. |
| **Deferred** | If a `payments` row for the booking is `INITIATED`/`AUTHORIZED` and younger than 120 s, defer expiry by 60 s, maximum 2 deferrals (hard cap 720 s), then expire regardless. |

Recommendation: **ship the default first.** Add deferral only if metrics show > 1% of expiries are followed by a late capture (§9). Never let deferral become unbounded — a seat must always be recoverable.

### 7.5 Timeout interaction matrix

| At `expires_at`, simultaneously… | Winner | Outcome |
|---|---|---|
| Expiry job vs. payment webhook | Row lock serialises; first commit wins | Expire → late capture refunded (RC-02) · or Confirm → booking stands, no expiry |
| Expiry job vs. passenger cancel | Same | Either path ends in a terminal state; the loser gets `ILLEGAL_TRANSITION` |
| Expiry job vs. another expiry job | `SKIP LOCKED` | One processes, the other skips |
| Expiry job vs. new booking for the freed seat | Release commits first, then insert succeeds | Seat correctly reused |
| Redis hold expires vs. DB expiry | Independent | DB is authoritative; Redis only affects checkout UX |

---

## 8. High-traffic tuning

### 8.1 Connection management

| Concern | Action |
|---|---|
| Pooler | **PgBouncer in transaction mode** in front of PostgreSQL |
| `SET` statements | Use **`SET LOCAL`** inside transactions — a bare `SET` is lost when the pooler reassigns the session |
| Session state | Role-level defaults via `ALTER ROLE … SET statement_timeout/lock_timeout` — these persist correctly |
| Prepared statements | Prefer unnamed/simple protocol through the pooler; named prepared statements need `max_prepared_statements` configured or they break in transaction mode |
| Advisory locks | **`pg_advisory_xact_lock` only** — session-level locks leak across pooled clients (§4.2) |
| Pool sizing | `default_pool_size ≈ cores × 2`; size the app pool to the *smaller* of PgBouncer and PostgreSQL `max_connections` |
| Overflow | Allow a short burst (`max_db_connections`), but treat sustained `pool_waiting > 0` as an alert — it means demand exceeds service rate |

### 8.2 Index & vacuum health

`uq_active_seat_claim` is a **partial index under constant churn**: entries are inserted on claim and *removed* on release. Left unattended this bloats and slows every booking insert.

| Knob | Recommendation | Why |
|---|---|---|
| `autovacuum_vacuum_scale_factor` on `seat_claims` | `0.001` (absolute `autovacuum_vacuum_threshold = 500`) | Default 10% is far too coarse for a high-churn table |
| `autovacuum_vacuum_insert_scale_factor` | `0.01` | Keeps the insert path from bloating |
| `fillfactor` on `seat_claims` | Measure first — release updates move rows out of the partial index, so HOT behaviour should be verified with `pg_stat_user_tables.n_tup_hot_upd` rather than assumed | Avoid tuning on theory |
| Alert | `pg_stat_user_tables.n_dead_tup > 100k` on `seat_claims` | Autovacuum falling behind = insert latency climbing |

### 8.3 Scale-out order

Pull these levers in sequence; stop when the metric recovers.

| # | Lever | Trigger | Cost |
|---|---|---|---|
| 1 | Widen search/availability cache TTL | Read QPS climbing | Staler display (bounded by BR-17) |
| 2 | More API replicas | CPU > 60% | Linear; stateless (ADR-006) |
| 3 | More PgBouncer/PG connections | `pool_waiting > 0` | Watch PG CPU |
| 4 | Read replica for search & reporting | `COUNT(*)` availability queries > 60% of DB load | Replication lag (accept — booking re-verifies) |
| 5 | Denormalised `available` counter on `inventory` | Availability count still dominant | **Cold-path or commit-time only** — never reintroduce a read-modify-write on the hot path (§2.2) |
| 6 | Partition `seat_claims` | > 50 M rows | `database-design.md` §6 |

> **Never** "fix" write contention by adding a lock. If write throughput stalls, the answer is shorter transactions, fewer hot-path writes, or more partitions — not mutual exclusion.

### 8.4 Hot-seat behaviour

A few seats (quiet coach, near the door, first coach on high-speed routes) attract disproportionate demand. Expected and acceptable:

- N−1 losers receive `409` in < 50 ms and immediately see a refreshed seat map.
- **No queueing.** `BR-18` — we reject rather than wait, because a queue holds a connection and a seat hostage.
- Telemetry on `409` rate **per seat** identifies genuinely contended seats (§9); this feeds `PRD.md` pricing/demand work, not concurrency work.

---

## 9. Observability

### 9.1 Metrics

| Metric | Type | Healthy | Alert |
|---|---|---|---|
| `booking_tx_duration_seconds` p50/p99 | histogram | p99 < 50 ms | p99 > 100 ms |
| `seat_conflict_total{reason}` | counter | rising with traffic, stable rate | sudden spike (attack or stale-cache bug) |
| `booking_conflict_rate` (409 / attempts) | gauge | < 5% normal, < 40% flash sale | > 60% sustained |
| `pool_waiting` | gauge | 0 | > 0 for 30 s |
| `deadlocks_total` | counter | **0** | **any** increment = bug |
| `lock_wait_seconds` p99 | histogram | < 100 ms | > 500 ms |
| `expired_bookings_total` | counter | tracks TTL volume | > 20% of bookings |
| `late_capture_total` | counter | ~0 | > 1% of expiries → consider §7.4 deferral |
| `outbox_backlog` | gauge | < 1000 | > 10 000 |
| `seat_claims.n_dead_tup` | gauge | < 10k | > 100k |
| `reconciliation_discrepancies_total` | counter | 0 | any |

### 9.2 The four signals that matter

1. **`deadlocks_total > 0`** — lock order violated. A bug, never a tuning issue.
2. **`pool_waiting > 0` sustained** — demand exceeds service rate. Shed load *before* timeouts start.
3. **`booking_tx p99 > 100 ms`** — directly degrades RC-01 rejection latency for every loser.
4. **`409` rate > 60%** — either a flash sale (expected) or the availability cache is serving badly stale data (investigate invalidation).

---

## 10. Verification

| # | Property | Test type |
|---|---|---|
| V1 | 200 concurrent claims of one seat → exactly 1 success, 199 × `23505`, zero partial rows | Concurrency |
| V2 | 10 000 concurrent bookings across 5 000 distinct seats → zero double bookings, `deadlocks_total = 0` | Load |
| V3 | `INV-S01` holds after any random interleaving of book/cancel/expire/reschedule | Property-based |
| V4 | `INV-S04` (`available ≥ 0`) never violated | Property-based |
| V5 | Identical results with Redis up / flushed / down | Integration matrix (`INV-S06`) |
| V6 | Late webhook after expiry → refund, never confirm (RC-02 / BR-15) | Integration, mocked gateway |
| V7 | Two schedulers running simultaneously → each booking expired exactly once (RC-03) | Integration |
| V8 | Triple concurrency: webhook + cancel + expiry on one booking → exactly one transition (RC-11) | Concurrency |
| V9 | Client retry with same `Idempotency-Key` → one booking, same PNR (RC-09) | Integration |
| V10 | Clock skew of ±5 min across API instances → expiry still driven by DB clock (RC-12) | Integration |
| V11 | Reschedule never yields 0 or 2 active claims (BR-14) | Property-based |
| V12 | Retry storm on a gateway outage → no connection pool exhaustion, `503` returned fast | Chaos |
| V13 | PgBouncer in transaction mode: full booking flow + scheduler correct end-to-end | Integration — **must run against the real pooler, not direct PG** |
| V14 | `uq_active_seat_claim` size and bloat stay bounded after 1M claim/release cycles | Soak |

> **V13 is not optional.** Transaction pooling changes `SET`, prepared-statement, and advisory-lock semantics. A suite that runs against a direct connection will pass and production will still break.

---

## Traceability

| Section | Domain model | Database design | ADRs |
|---|---|---|---|
| §2 Contention | §7.1, §7.2 | §8.2 | **002, 003, 004** |
| §3 Races | §7.5 (R1–R9) | §8.4 | 005, 008, 011, 012 |
| §4 Locking | §3.1, §6 | §7.1, §7.2 | 003, 004 |
| §5 Transactions | §7.3, `INV-G01/G02` | §7.3 | 005, 008 |
| §6 Retry | `INV-G05`, BR-18, BR-22 | §5.1, §6 | 004, 008 |
| §7 Timeout | §7.4, `INV-B05`, BR-13 | §7.2 | **011, 012** |
| §8 Tuning | — | §4, §6 | 001, 006, 011 |
| §10 Verification | §7.7 | §8.5 | 002, 003 |
