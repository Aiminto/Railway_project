# Database Design — Railway Ticket Booking System

| Field | Value |
|---|---|
| **Sources** | `domain-model.md`, `architecture.md` |
| **Engine** | PostgreSQL 16 |
| **Focus** | **Preventing double booking** (§8) |
| **Date** | 2026-12-10 |

**Legend:** `INV-*` invariant · `BR-*` business rule · `§n` = section of `domain-model.md`

---

## 1. Design principles

1. **The database is the guarantee.** Double-booking prevention is a partial unique index, not application logic, not a lock, not a cache (ADR-003).
2. **The hot path takes no row locks.** Booking = inserts only. Counters and capacity changes live on cold paths (ADR-004).
3. **Redis is never in the schema.** No table mirrors a cache; every cached value is derivable (ADR-002).
4. **Soft release, never delete.** `seat_claims` rows transition `ACTIVE → RELEASED` and are retained for audit (§7.2).
5. **Money is integer minor units.** `bigint` + ISO currency. No `numeric` drift, no floats (`INV-M01`).
6. **Idempotency is a constraint, not a comment.** Every money and seat mutation has a unique key (`INV-M03`, `INV-G05`).

---

## 2. Relationships

FK topology only — full ERD with attributes is in `domain-model.md` §4.

```mermaid
erDiagram
    users ||--o{ refresh_sessions : "owns"
    users ||--o{ notification_prefs : "configures"
    users ||--o{ bookings : "places"
    users ||--o{ audit_logs : "performs"

    schedules ||--o{ seat_maps : "defines"
    schedules ||--o{ inventory : "caps"
    schedules ||--o{ bookings : "covers"

    bookings ||--|{ seat_claims : "owns"
    bookings ||--o{ booking_passengers : "carries"
    bookings ||--o{ payments : "attempts"
    bookings ||--o| outbox_messages : "emits"

    payments ||--o{ refunds : "settles"

    seat_maps ||--o{ seat_claims : "must contain (FK + sellable trigger)"
```

| Edge | Declarative? | Notes |
|---|---|---|
| `seat_claims → bookings` | FK `ON DELETE RESTRICT` | Claims can never orphan; a booking row is only removed by retention purge |
| `seat_claims → seat_maps` | FK `ON DELETE RESTRICT` | **Composite FK** `(schedule_id, carriage, seat_no)` — a claim must reference a real seat |
| `seat_claims → seat_maps` | **Trigger** | Additionally requires `sellable = true` — FK can't express a predicate |
| `payments → bookings` | FK `ON DELETE RESTRICT` | Money never orphans |
| `refunds → payments` | FK | Ceiling enforced by trigger (`INV-M02`) |
| `bookings → users` | FK `ON DELETE SET NULL` | Bookings survive account deletion (retention rule) |
| `outbox_messages` | **No FK** | `aggregate_id` is a plain uuid — the outbox must survive any purge |

> **PostgreSQL note:** FKs both *from* and *to* partitioned tables are supported since PG11/PG12. We are on PG16, so partitioning `seat_claims` does not require dropping its FKs.

---

## 3. DDL

### 3.1 Extensions & enums

```sql
CREATE EXTENSION IF NOT EXISTS citext;   -- case-insensitive email

CREATE TYPE booking_status AS ENUM ('PENDING','CONFIRMED','CANCELLED','COMPLETED','EXPIRED');
CREATE TYPE payment_status AS ENUM ('INITIATED','AUTHORIZED','CAPTURED','FAILED','REFUNDED');
CREATE TYPE seat_status    AS ENUM ('ACTIVE','RELEASED');
CREATE TYPE travel_class   AS ENUM ('STANDARD','FIRST_CLASS','SLEEPER','BUSINESS','ACCESSIBLE');
CREATE TYPE fare_type      AS ENUM ('SINGLE','RETURN','SEASON','GROUP','CHILD','SENIOR','STUDENT');
CREATE TYPE user_role      AS ENUM ('PASSENGER','OPERATOR','ADMIN');

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$ LANGUAGE plpgsql;
```

### 3.2 Identity

```sql
CREATE TABLE users (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email             citext,
    phone             text,
    password_hash     text,
    full_name         text NOT NULL,
    role              user_role NOT NULL DEFAULT 'PASSENGER',
    mfa_secret        text,
    mfa_enabled       boolean NOT NULL DEFAULT false,
    email_verified_at timestamptz,
    phone_verified_at timestamptz,
    deleted_at        timestamptz,
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT users_contact_chk CHECK (email IS NOT NULL OR phone IS NOT NULL),
    CONSTRAINT users_role_mfa_chk CHECK (role = 'PASSENGER' OR mfa_enabled)
);

-- Soft delete: exactly one LIVE identity per email/phone (US-26, BR-31)
CREATE UNIQUE INDEX uq_users_email_live ON users (email)
    WHERE email IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX uq_users_phone_live ON users (phone)
    WHERE phone IS NOT NULL AND deleted_at IS NULL;
CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE refresh_sessions (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  text NOT NULL,
    issued_at   timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL,
    revoked_at  timestamptz,
    replaced_by uuid REFERENCES refresh_sessions(id),
    user_agent  text,
    ip          inet,
    CONSTRAINT refresh_sessions_ttl_chk CHECK (expires_at > issued_at)
);
CREATE UNIQUE INDEX uq_refresh_sessions_token ON refresh_sessions (token_hash);
CREATE INDEX ix_refresh_sessions_live ON refresh_sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX ix_refresh_sessions_expiry ON refresh_sessions (expires_at);

CREATE TABLE notification_prefs (
    user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel    text NOT NULL CHECK (channel IN ('EMAIL','SMS','PUSH')),
    enabled    boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, channel)
);
```

### 3.3 Schedule & inventory

```sql
CREATE TABLE schedules (
    id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    train_code          text NOT NULL,
    origin_station      text NOT NULL,
    destination_station text NOT NULL,
    journey_date        date NOT NULL,          -- JourneyDate VO: local station date
    departure_at        timestamptz NOT NULL,
    arrival_at          timestamptz NOT NULL,
    station_timezone    text NOT NULL DEFAULT 'UTC',
    day_mask            smallint NOT NULL DEFAULT 127,
    created_at          timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT schedules_order_chk    CHECK (arrival_at > departure_at),
    CONSTRAINT schedules_daymask_chk  CHECK (day_mask BETWEEN 1 AND 127)
);
CREATE INDEX ix_schedules_search    ON schedules (origin_station, destination_station, journey_date);
CREATE INDEX ix_schedules_departure ON schedules (journey_date, departure_at);

-- The physical truth of "how many seats exist"
CREATE TABLE seat_maps (
    schedule_id  uuid NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    carriage     text NOT NULL,
    seat_no      text NOT NULL,
    travel_class travel_class NOT NULL,
    sellable     boolean NOT NULL DEFAULT true,   -- operator can retire a seat without deleting it
    features     jsonb NOT NULL DEFAULT '{}'::jsonb,
    PRIMARY KEY (schedule_id, carriage, seat_no)
);
CREATE INDEX ix_seat_maps_class ON seat_maps (schedule_id, travel_class) WHERE sellable;

-- Denormalised read model. NEVER written on the booking hot path.
CREATE TABLE inventory (
    schedule_id  uuid NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    travel_class travel_class NOT NULL,
    capacity     integer NOT NULL DEFAULT 0,
    version      integer NOT NULL DEFAULT 0,      -- cold-path optimistic guard (ADR-004)
    updated_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (schedule_id, travel_class),
    CONSTRAINT inventory_capacity_nonneg CHECK (capacity >= 0)
);
CREATE TRIGGER trg_inventory_updated_at BEFORE UPDATE ON inventory
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- INV-S04: available can never go negative. CHECK cannot reference other
-- tables in PostgreSQL, so this is a trigger on the COLD path only.
CREATE OR REPLACE FUNCTION enforce_capacity_ge_active() RETURNS trigger AS $$
DECLARE v_active integer;
BEGIN
    SELECT count(*) INTO v_active
      FROM seat_claims
     WHERE schedule_id  = NEW.schedule_id
       AND travel_class = NEW.travel_class
       AND status = 'ACTIVE';
    IF NEW.capacity < v_active THEN
        RAISE EXCEPTION 'capacity (%) below active claims (%) for schedule % class %',
            NEW.capacity, v_active, NEW.schedule_id, NEW.travel_class
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_inventory_capacity
    BEFORE INSERT OR UPDATE OF capacity ON inventory
    FOR EACH ROW EXECUTE FUNCTION enforce_capacity_ge_active();
```

### 3.4 Booking — the correctness-critical tables

```sql
CREATE TABLE bookings (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    pnr             text NOT NULL,
    user_id         uuid REFERENCES users(id) ON DELETE SET NULL,
    schedule_id     uuid NOT NULL REFERENCES schedules(id),
    journey_date    date NOT NULL,
    status          booking_status NOT NULL DEFAULT 'PENDING',
    total_amount    bigint NOT NULL DEFAULT 0,
    currency        text NOT NULL DEFAULT 'USD',
    idempotency_key text,
    expires_at      timestamptz NOT NULL,
    version         integer NOT NULL DEFAULT 0,
    confirmed_at    timestamptz,
    cancelled_at    timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_bookings_pnr       UNIQUE (pnr),
    CONSTRAINT bookings_amount_chk   CHECK (total_amount >= 0),
    CONSTRAINT bookings_currency_chk CHECK (currency ~ '^[A-Z]{3}$')
);
CREATE UNIQUE INDEX uq_bookings_idem ON bookings (idempotency_key)
    WHERE idempotency_key IS NOT NULL;
CREATE INDEX ix_bookings_user    ON bookings (user_id, created_at DESC);
CREATE INDEX ix_bookings_expiry  ON bookings (status, expires_at) WHERE status = 'PENDING';
CREATE INDEX ix_bookings_run     ON bookings (schedule_id, journey_date);
CREATE TRIGGER trg_bookings_updated_at BEFORE UPDATE ON bookings
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE booking_passengers (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id    uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    seq           smallint NOT NULL,
    full_name     text NOT NULL,
    date_of_birth date,
    id_doc_ref    text,
    fare_type     fare_type NOT NULL DEFAULT 'SINGLE',
    fare_amount   bigint NOT NULL DEFAULT 0,
    CONSTRAINT uq_booking_passenger_seq UNIQUE (booking_id, seq),
    CONSTRAINT passenger_amount_chk CHECK (fare_amount >= 0)
);

-- ══════════════════════════════════════════════════════════════
--  THE GUARANTEE (BR-09, INV-S01, ADR-003)
--  One ACTIVE claim per physical seat per run. Full stop.
-- ══════════════════════════════════════════════════════════════
CREATE TABLE seat_claims (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id   uuid NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
    schedule_id  uuid NOT NULL,
    journey_date date NOT NULL,
    carriage     text NOT NULL,
    seat_no      text NOT NULL,
    travel_class travel_class NOT NULL,
    status       seat_status NOT NULL DEFAULT 'ACTIVE',   -- never any other value
    created_at   timestamptz NOT NULL DEFAULT now(),
    released_at  timestamptz,
    CONSTRAINT seat_claims_release_chk
        CHECK ((status = 'RELEASED') = (released_at IS NOT NULL))
);

CREATE UNIQUE INDEX uq_active_seat_claim
    ON seat_claims (schedule_id, journey_date, carriage, seat_no)
    WHERE status = 'ACTIVE';                    -- ← INV-S01

-- A claim must point at a real, sellable seat (FK does "real", trigger does "sellable")
ALTER TABLE seat_claims ADD CONSTRAINT fk_seat_claims_seat_map
    FOREIGN KEY (schedule_id, carriage, seat_no)
    REFERENCES seat_maps (schedule_id, carriage, seat_no)
    ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION assert_seat_sellable() RETURNS trigger AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM seat_maps sm
         WHERE sm.schedule_id = NEW.schedule_id
           AND sm.carriage    = NEW.carriage
           AND sm.seat_no     = NEW.seat_no
           AND sm.sellable
    ) THEN
        RAISE EXCEPTION 'seat %/% on schedule % does not exist or is not sellable',
            NEW.carriage, NEW.seat_no, NEW.schedule_id
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_seat_claim_sellable
    BEFORE INSERT ON seat_claims
    FOR EACH ROW EXECUTE FUNCTION assert_seat_sellable();

-- A claimed seat cannot be retired while it is held (BR-16 counterpart)
CREATE OR REPLACE FUNCTION guard_seat_not_unsold_while_claimed() RETURNS trigger AS $$
BEGIN
    IF OLD.sellable AND NOT NEW.sellable AND EXISTS (
        SELECT 1 FROM seat_claims
         WHERE schedule_id = OLD.schedule_id
           AND carriage    = OLD.carriage
           AND seat_no     = OLD.seat_no
           AND status = 'ACTIVE'
    ) THEN
        RAISE EXCEPTION 'cannot unsell seat %/% on schedule %: active claim exists',
            OLD.carriage, OLD.seat_no, OLD.schedule_id
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_seat_map_sellable_guard
    BEFORE UPDATE OF sellable ON seat_maps
    FOR EACH ROW EXECUTE FUNCTION guard_seat_not_unsold_while_claimed();

-- Aggregate navigation + FK backstop
CREATE INDEX ix_seat_claims_booking ON seat_claims (booking_id);
-- FK validation for seat_maps DELETE/RESTRICT
CREATE INDEX ix_seat_claims_seat_map ON seat_claims (schedule_id, carriage, seat_no);
-- BR-17 availability count — small, ACTIVE rows only
CREATE INDEX ix_seat_claims_active_class
    ON seat_claims (schedule_id, journey_date, travel_class)
    WHERE status = 'ACTIVE';
```

### 3.5 Payment

```sql
CREATE TABLE payments (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id      uuid NOT NULL REFERENCES bookings(id),
    pnr             text NOT NULL,
    attempt         smallint NOT NULL DEFAULT 1,
    amount          bigint NOT NULL,
    currency        text NOT NULL,
    status          payment_status NOT NULL DEFAULT 'INITIATED',
    method          text,
    gateway         text NOT NULL,
    gateway_ref     text,
    idempotency_key text NOT NULL,
    authorized_at   timestamptz,
    captured_at     timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_payments_idem     UNIQUE (idempotency_key),
    CONSTRAINT uq_payments_attempt  UNIQUE (booking_id, attempt),
    CONSTRAINT payments_amount_chk  CHECK (amount > 0),
    CONSTRAINT payments_currency_chk CHECK (currency ~ '^[A-Z]{3}$')
);
CREATE INDEX ix_payments_booking ON payments (booking_id);
CREATE INDEX ix_payments_open    ON payments (created_at)
    WHERE status IN ('INITIATED','AUTHORIZED');
CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON payments
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE refunds (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id      uuid NOT NULL REFERENCES payments(id),
    amount          bigint NOT NULL,
    currency        text NOT NULL,
    status          payment_status NOT NULL DEFAULT 'INITIATED',
    reason          text,
    idempotency_key text NOT NULL,
    gateway_ref     text,
    initiated_by    uuid REFERENCES users(id),
    created_at      timestamptz NOT NULL DEFAULT now(),
    settled_at      timestamptz,
    CONSTRAINT uq_refunds_idem    UNIQUE (idempotency_key),
    CONSTRAINT refunds_amount_chk CHECK (amount > 0)
);
CREATE INDEX ix_refunds_payment ON refunds (payment_id);

-- INV-M02: Σ refunds ≤ captured amount
CREATE OR REPLACE FUNCTION enforce_refund_ceiling() RETURNS trigger AS $$
DECLARE v_already bigint; v_captured bigint;
BEGIN
    SELECT COALESCE(sum(amount), 0) INTO v_already
      FROM refunds WHERE payment_id = NEW.payment_id AND status <> 'FAILED';
    SELECT amount INTO v_captured FROM payments WHERE id = NEW.payment_id;
    IF v_already + NEW.amount > v_captured THEN
        RAISE EXCEPTION 'refund would exceed captured amount (% > %)',
            v_already + NEW.amount, v_captured
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_refund_ceiling BEFORE INSERT ON refunds
    FOR EACH ROW EXECUTE FUNCTION enforce_refund_ceiling();
```

### 3.6 Pricing, events, audit

```sql
CREATE TABLE fare_rules (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name            text NOT NULL,
    type            fare_type NOT NULL,
    conditions      jsonb NOT NULL DEFAULT '{}'::jsonb,
    adjustment_type text NOT NULL CHECK (adjustment_type IN ('PERCENT','ABSOLUTE')),
    adjustment      integer NOT NULL,
    priority        integer NOT NULL DEFAULT 100,
    active          boolean NOT NULL DEFAULT true,
    valid_from      date NOT NULL,
    valid_to        date NOT NULL,
    CONSTRAINT fare_rules_window_chk CHECK (valid_to >= valid_from)
);
CREATE INDEX ix_fare_rules_lookup ON fare_rules (type, valid_from, valid_to) WHERE active;

-- ADR-005: written in the SAME transaction as the domain change
CREATE TABLE outbox_messages (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id     text NOT NULL,
    event_type   text NOT NULL,
    aggregate_id uuid NOT NULL,          -- deliberately no FK (BR-30, INV-G01)
    payload      jsonb NOT NULL,
    occurred_at  timestamptz NOT NULL DEFAULT now(),
    processed_at timestamptz,
    attempts     integer NOT NULL DEFAULT 0,
    last_error   text,
    CONSTRAINT uq_outbox_event UNIQUE (event_id)
);
CREATE INDEX ix_outbox_pending ON outbox_messages (occurred_at) WHERE processed_at IS NULL;

-- INV-G03: append-only, enforced by privileges (§5)
CREATE TABLE audit_logs (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_id    uuid REFERENCES users(id),
    actor_role  user_role,
    action      text NOT NULL,
    target_type text NOT NULL,
    target_id   text NOT NULL,
    before      jsonb,
    after       jsonb,
    ip          inet,
    occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_audit_target ON audit_logs (target_type, target_id, occurred_at DESC);
CREATE INDEX ix_audit_actor  ON audit_logs (actor_id, occurred_at DESC);
```

### 3.7 Availability view (implements INV-S04 as SQL)

```sql
CREATE VIEW inventory_availability AS
SELECT i.schedule_id,
       i.travel_class,
       i.capacity,
       COALESCE(a.active_claims, 0)                AS active_claims,
       i.capacity - COALESCE(a.active_claims, 0)   AS available
  FROM inventory i
  LEFT JOIN (
        SELECT schedule_id, travel_class, count(*) AS active_claims
          FROM seat_claims
         WHERE status = 'ACTIVE'
         GROUP BY schedule_id, travel_class
  ) a USING (schedule_id, travel_class);
```

---

## 4. Indexes

| # | Index | Table | Serves | Cost |
|---|---|---|---|---|
| **1** | `uq_active_seat_claim` **UNIQUE** `(schedule_id, journey_date, carriage, seat_no) WHERE status='ACTIVE'` | seat_claims | **INV-S01 — the guarantee**; also answers "is this seat taken" | Small — ACTIVE rows only |
| 2 | `ix_seat_claims_active_class` `(schedule_id, journey_date, travel_class) WHERE status='ACTIVE'` | seat_claims | BR-17 availability counts | Small |
| 3 | `ix_seat_claims_seat_map` `(schedule_id, carriage, seat_no)` | seat_claims | FK validation on parent delete | **Grows with retention** — see §6 |
| 4 | `ix_seat_claims_booking` `(booking_id)` | seat_claims | Aggregate load + FK | Grows with retention |
| 5 | `uq_bookings_idem` UNIQUE `(idempotency_key) WHERE NOT NULL` | bookings | FR-14 booking idempotency | Tiny |
| 6 | `uq_bookings_pnr` UNIQUE `(pnr)` | bookings | Lookup by PNR | Tiny |
| 7 | `ix_bookings_expiry` `(status, expires_at) WHERE status='PENDING'` | bookings | Expiry scheduler (`SKIP LOCKED`) | Tiny — PENDING is transient |
| 8 | `ix_bookings_user` `(user_id, created_at DESC)` | bookings | Booking history (US-25) | — |
| 9 | `ix_schedules_search` | schedules | Search | — |
| 10 | `uq_payments_idem` UNIQUE | payments | FR-14 / `INV-M03` | Tiny |
| 11 | `ix_outbox_pending` `WHERE processed_at IS NULL` | outbox_messages | Relay poll | **Tiny** — processed rows excluded |
| 12 | `ix_refresh_sessions_live` `WHERE revoked_at IS NULL` | refresh_sessions | Auth | Tiny |

**Hot-path cost:** a booking insert touches indexes 1, 2, 4, 5, 6. All are narrow, and #1/#2 cover only `ACTIVE` rows — so the index stays small even as history grows. **No index is contended**, because two bookings for *different* seats never touch the same index entry.

**Deliberately absent:** no index on `bookings.status` alone (low cardinality), no index on `audit_logs.after/before` (JSON, queried by target instead), no GIN until a real JSON query appears.

---

## 5. Constraints

### 5.1 Database-enforced (cannot be bypassed)

| Rule | Mechanism | Statement |
|---|---|---|
| **INV-S01** | `uq_active_seat_claim` partial UNIQUE | One `ACTIVE` claim per seat per run |
| **INV-S02** | `seat_claims_release_chk` CHECK | `status='RELEASED' ⟺ released_at IS NOT NULL`; no third state |
| Seat exists & sellable | `fk_seat_claims_seat_map` + `trg_seat_claim_sellable` | A claim must name a real, sellable seat |
| **BR-16** | `trg_seat_map_sellable_guard` | A claimed seat cannot be retired |
| **INV-S04** | `trg_inventory_capacity` | `capacity ≥ active claims` — available never negative |
| **INV-M01** | `CHECK (amount >= 0)` + `bigint` | Money is non-negative integer minor units |
| **INV-M02** | `trg_refund_ceiling` | `Σ refunds ≤ captured` |
| **INV-M03** | `uq_payments_idem`, `uq_refunds_idem` UNIQUE | Same key ⇒ never two charges/refunds |
| **INV-B02** | `uq_bookings_pnr` UNIQUE | PNR unique and never reused |
| FR-14 | `uq_bookings_idem` UNIQUE | Same `Idempotency-Key` ⇒ same booking |
| **INV-B04** | `bookings_amount_chk` | Amounts non-negative (immutability enforced in domain, §5.3) |
| Currency shape | `CHECK (currency ~ '^[A-Z]{3}$')` | ISO-4217 form |
| **INV-G01** | No mechanism needed | Atomicity is `BEGIN/COMMIT` |
| **INV-G03** | `REVOKE UPDATE, DELETE ON audit_logs` | See §5.2 |

### 5.2 Privilege-based

```sql
-- INV-G03: the application role cannot modify or delete audit history
REVOKE UPDATE, DELETE ON audit_logs FROM app_role;
-- Seat claims are never physically deleted by the application (§7.2)
REVOKE DELETE ON seat_claims FROM app_role;
```

Retention purges run as a separate `retention_role` on a schedule, outside the app.

### 5.3 Application-enforced (domain layer)

| Rule | Why not in the DB |
|---|---|
| **INV-B01** state-machine transitions | Transition legality depends on *cause* (passenger vs operator vs scheduler), not just current value |
| **INV-B03** `CONFIRMED ⇒ verified webhook` | Requires signature verification against an external key |
| **INV-B04** amount immutable after `CONFIRMED` | Needs the prior state and business context |
| **INV-B05** `expires_at` never extended after payment | Cross-aggregate rule |
| **INV-G04** ownership check (`BR-31`) | Authorisation, not data integrity |
| **INV-G05** idempotent retry semantics | Response replay, not row state |

> **Boundary rule:** anything in §5.1 is *impossible*; anything in §5.3 is *illegal but physically possible*. §5.1 is what makes double booking unrepresentable rather than merely discouraged.

---

## 6. Partitioning strategy

### 6.1 When

| Signal | Action |
|---|---|
| `seat_claims` < 20M rows | **No partitioning.** Plain tables + indexes (default) |
| `seat_claims` > 50M rows, or index #3/4 dominate maintenance | Partition `seat_claims` by `journey_date` |
| `audit_logs` > 100M rows | Partition by `occurred_at` monthly |
| `outbox_messages` grows | Never partition — purge processed rows older than 7 days |

### 6.2 Rules that make partitioning safe here

1. **The unique index already contains the partition key.** `uq_active_seat_claim` is on `(schedule_id, journey_date, carriage, seat_no)` and the partition key is `journey_date` — so PostgreSQL's requirement that *a unique index on a partitioned table include all partition key columns* is satisfied.
2. **Duplicates cannot cross partitions.** Two claims with the same `(schedule_id, journey_date, carriage, seat_no)` have identical `journey_date`, so they always route to the same partition. Uniqueness within a partition *is* global uniqueness for this key.
3. **`journey_date` is the natural prune key.** Every availability query filters on it.

### 6.3 Target DDL (Phase B)

```sql
-- Parent: PK must include the partition key
CREATE TABLE seat_claims (
    id           uuid NOT NULL,
    booking_id   uuid NOT NULL REFERENCES bookings(id),
    schedule_id  uuid NOT NULL,
    journey_date date NOT NULL,
    carriage     text NOT NULL,
    seat_no      text NOT NULL,
    travel_class travel_class NOT NULL,
    status       seat_status NOT NULL DEFAULT 'ACTIVE',
    created_at   timestamptz NOT NULL DEFAULT now(),
    released_at  timestamptz,
    PRIMARY KEY (id, journey_date),
    CONSTRAINT seat_claims_release_chk
        CHECK ((status = 'RELEASED') = (released_at IS NOT NULL))
) PARTITION BY RANGE (journey_date);

-- Same guarantee, now enforced per partition (key includes journey_date ✓)
CREATE UNIQUE INDEX uq_active_seat_claim ON seat_claims
    (schedule_id, journey_date, carriage, seat_no)
    WHERE status = 'ACTIVE';

CREATE INDEX ix_seat_claims_active_class ON seat_claims
    (schedule_id, journey_date, travel_class) WHERE status = 'ACTIVE';

CREATE TABLE seat_claims_2026_12 PARTITION OF seat_claims
    FOR VALUES FROM ('2026-12-01') TO ('2027-01-01');
CREATE TABLE seat_claims_2027_01 PARTITION OF seat_claims
    FOR VALUES FROM ('2027-01-01') TO ('2027-02-01');
-- ... create 3 months ahead via cron; never let a partition be missing
--     (a missing partition turns a booking insert into an error, not a silent success)
```

| Item | Status |
|---|---|
| FK `seat_claims → bookings` (from partitioned) | ✅ supported since PG11 |
| FK `seat_claims → seat_maps` (from partitioned) | ✅ supported since PG11 |
| Unique index includes partition key | ✅ by construction |
| **Partial unique index on a partitioned table** | ⚠️ **verify on PG16 in staging before migrating** — the documented restriction is on partition-key coverage, but confirm the predicate propagates to every partition |
| Fallback if partial is unsupported | Create a thin unpartitioned `active_seat_holds(schedule_id, journey_date, carriage, seat_no, booking_id)` with a plain UNIQUE PK; insert/release in the same transaction as the claim. Same guarantee, one extra table |

### 6.4 Retention & lifecycle

```sql
-- Monthly: create next partitions, then
-- audit/seat history retained 13 months (matches FR-36 + data-residency rules)
DROP TABLE seat_claims_2025_11;   -- detached first, then dropped
```

- `RELEASED` rows are retained for 13 months for dispute/audit, then the whole partition goes — no per-row `DELETE`, no bloat (§7.2).
- `bookings` follows the same key later if it grows; if so, its PK becomes `(id, journey_date)` and `seat_claims`' FK must be updated to match.
- Partition creation is a scheduled job **with a safety margin of ≥ 3 months**. A missing partition is a loud error, never a silent data loss.

---

## 7. Transaction boundaries

### 7.1 Rules

1. **One local transaction per use case.** No two-phase commit, no distributed transaction (ADR-005).
2. **No network I/O inside a transaction** (`INV-G02`). Gateway calls and HTTP happen after `COMMIT`.
3. **Global lock order:** `bookings → payments → refunds → seat_claims → outbox_messages`. Every use case acquires in this order or skips a table entirely. This makes deadlock structurally impossible rather than merely unlikely.
4. **Isolation: `READ COMMITTED`** (PostgreSQL default). Correctness comes from the unique index, not from a stronger isolation level — no `SERIALIZABLE` retry loops on the hot path.
5. **Timeouts set explicitly:** `statement_timeout = 5s`, `lock_timeout = 2s` on the app role, so a stall surfaces as a typed error instead of a pile-up.

### 7.2 Per use case

| Use case | Tables touched (lock order) | Locks taken | Idempotency key | On conflict |
|---|---|---|---|---|
| **Book** (§3.4) | `bookings` → `seat_claims` → `outbox` | **none** (inserts only) | `uq_bookings_idem` | ROLLBACK → `409 SEAT_UNAVAILABLE` / `CLASS_SOLD_OUT` |
| **Confirm** (webhook) | `bookings` → `payments` → `outbox` | `FOR UPDATE` on the booking row | `uq_outbox_event` | 200, no state change |
| **Cancel** | `bookings` → `seat_claims` → `outbox` | `FOR UPDATE` on booking | natural (state guard) | `ILLEGAL_TRANSITION` |
| **Expire** (scheduler) | `bookings` → `seat_claims` → `outbox` | `FOR UPDATE SKIP LOCKED` | natural (state guard) | no-op |
| **Refund** | `refunds` → `payments` → `outbox` | none | `uq_refunds_idem` | replay stored response |
| **Reschedule** | `bookings` → `seat_claims` → `outbox` | `FOR UPDATE` on booking | `uq_bookings_idem` | `ILLEGAL_TRANSITION` |
| **Adjust inventory** (cold) | `inventory` → `seat_maps` | `FOR UPDATE` on inventory row | — | `409` if `capacity < active` |
| **Outbox relay** | `outbox` | `FOR UPDATE SKIP LOCKED` | `uq_outbox_event` | retry with backoff |

### 7.3 Canonical booking transaction

```sql
BEGIN;
  -- 1. booking row: an idempotency replay fails here, before any seat is touched
  INSERT INTO bookings (id, pnr, user_id, schedule_id, journey_date,
                        status, total_amount, currency, idempotency_key, expires_at)
  VALUES ($1, $2, $3, $4, $5, 'PENDING', $6, $7, $8, now() + interval '10 minutes');
      -- unique_violation on idempotency_key ──► ROLLBACK ──► replay original response

  -- 2. claim the seat: the unique index is the arbiter
  INSERT INTO seat_claims (booking_id, schedule_id, journey_date,
                           carriage, seat_no, travel_class, status)
  VALUES ($1, $4, $5, $9, $10, $11, 'ACTIVE');
      -- unique_violation (23505) ──► ROLLBACK ──► 409 SEAT_UNAVAILABLE

  -- 3. event, same transaction (INV-G01)
  INSERT INTO outbox_messages (event_id, event_type, aggregate_id, payload)
  VALUES ($12, 'BookingCreated', $1, $13);
COMMIT;

-- AFTER COMMIT (never inside):
--   Redis  SET hold:{seat} EX 600        ← advisory only
--   Gateway authorize(idempotency_key)   ← INV-G02
```

Note the ordering: **`bookings` → `seat_claims` → `outbox`** — the global lock order from §7.1, and forced by the `seat_claims.booking_id` FK. Inserting `bookings` first means an idempotency replay fails before any seat is touched; the seat insert is still the arbiter for genuine contention. There is no `UPDATE inventory` here — capacity is a cold-path value (§8.2).

### 7.4 Deadlock analysis

| Risk | Why it cannot happen |
|---|---|
| Two bookings, same seat | No locks taken — the unique index resolves it without blocking |
| Booking vs. cancel on same booking | Both lock `bookings` first; one waits, the other proceeds |
| Booking vs. expiry scheduler | Scheduler uses `SKIP LOCKED` — it never waits on a row a booking holds |
| Booking vs. operator capacity edit | Operator locks `inventory`, which the booking path never touches |
| Confirm (webhook) vs. cancel | Both start at `bookings` in the global order |
| Outbox relay vs. any writer | `SKIP LOCKED` + `processed_at IS NULL` predicate |

---

## 8. Preventing double booking

### 8.1 The guarantee

```sql
CREATE UNIQUE INDEX uq_active_seat_claim
    ON seat_claims (schedule_id, journey_date, carriage, seat_no)
    WHERE status = 'ACTIVE';
```

That is the entire mechanism. Everything else in this document exists to *support* it or to make it *usable*.

### 8.2 Why there is no counter on the hot path

It is tempting to keep `inventory.available` as a decremented integer. **Do not.** Any check of the form

```sql
SELECT available FROM inventory WHERE ... ;        -- read
UPDATE inventory SET available = available - 1 ... -- write
```

is a read-modify-write that requires `FOR UPDATE` on the inventory row — which **serialises every booking for that class on one row**, capping throughput at the lock's latency and creating a deadlock surface. Worse, a lock-free `count(*)` guard races: two transactions can both read `59 of 60`, both pass, both insert → 61.

The per-seat unique index has neither problem: contention is resolved *at the index*, per seat, with no waiting and no coordinator.

### 8.3 The invariant chain

Each step is enforced by something in §5.1, so the conclusion holds without any application cooperation:

| # | Statement | Enforced by |
|---|---|---|
| 1 | Every `ACTIVE` claim names a distinct physical seat | `uq_active_seat_claim` (unique index) |
| 2 | Every claimed seat exists and was sellable at claim time | `fk_seat_claims_seat_map` + `trg_seat_claim_sellable` |
| 3 | A seat with an `ACTIVE` claim cannot be made unsellable | `trg_seat_map_sellable_guard` |
| 4 | ∴ active claims per class ≤ sellable seats | from 1, 2, 3 |
| 5 | `inventory.capacity` is only written on the cold path, and never below active count | `trg_inventory_capacity` |
| 6 | ∴ `capacity − active ≥ 0` | from 4, 5 |

**∴ `INV-S04` holds, `INV-S01` holds, and no lock was taken on the booking path.**

This is also why the guarantee survives a Redis outage, a cache flush, a retry storm, or an application bug: steps 1–5 are all database objects. An application that *tries* to double-book gets a `23505` unique violation, not a corrupted seat.

### 8.4 Failure → outcome

| Attempt | Database result | HTTP | Rows left behind |
|---|---|---|---|
| Two passengers, same seat, same instant | One `INSERT` succeeds; the other raises `23505` | `409 SEAT_UNAVAILABLE` | exactly one `ACTIVE` claim |
| Retried booking with same `Idempotency-Key` | `23505` on `uq_bookings_idem` | replay of original `201` | one booking |
| Booking a non-existent seat | `23503` FK / trigger `check_violation` | `400` | none — rolled back |
| Booking a retired seat | trigger `check_violation` | `409` | none — rolled back |
| Class genuinely full | `23505` on the seat the client picked | `409 CLASS_SOLD_OUT` (pre-classified) | none — rolled back |
| Payment webhook after expiry released the seat | `UPDATE bookings ... WHERE status='PENDING'` affects 0 rows | webhook rejected → auto-refund (BR-15) | claim already `RELEASED` for the next passenger |
| Redis flushed mid-checkout | unaffected — Redis is not in this path | — | DB guarantee intact (`INV-S06`) |

### 8.5 Verification

| Property | Test |
|---|---|
| 200 concurrent claims of one seat ⇒ exactly 1 success, 199 × `23505` | Concurrency test |
| `available` never negative across random book/cancel/expire interleavings | Property-based |
| No two `ACTIVE` claims share a seat after any operation sequence | Property-based (`INV-S01`) |
| Identical results with Redis up / flushed / down | Integration matrix (`INV-S06`) |
| Late webhook refunds rather than confirms | Integration with mocked gateway (BR-15) |
| Two schedulers ⇒ each booking expired exactly once | Integration (`SKIP LOCKED`) |
| Reschedule never yields 0 or 2 active claims for a passenger | Property-based (BR-14) |
| `Σ refunds ≤ captured` under retry storms | Property-based (`INV-M02`) |
| Deadlock detector reports zero deadlocks under mixed load | Load test |

---

## Traceability

| Section | Domain model | Architecture | ADRs |
|---|---|---|---|
| §3.4 seat_claims | §1.2, §2, §7.2 | §5 booking flow | **002, 003, 004** |
| §4 Indexes | §7.1 layer 1 | — | 003, 011 |
| §5 Constraints | §6 all | — | 003, 005, 008 |
| §6 Partitioning | §7.2 retention | §7 scaling stage 4 | 001 |
| §7 Transactions | §3.1, §7.3 | §6 payment flow | **005, 008, 012** |
| §8 Proof | §7.1, §7.5 | §5, §7 | **002, 003, 004, 011** |
