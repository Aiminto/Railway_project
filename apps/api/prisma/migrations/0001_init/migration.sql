-- 0001_init — extensions, enums, helpers and every base table.
-- Source: docs/database-design.md §3 (authoritative DDL).
-- Deliberately EXCLUDES uq_active_seat_claim (0002) and the seat_claims
-- triggers (0003) so each migration applies cleanly on a live database.

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid() on PG16 is built in; kept for clarity

-- ── §3.1 Enums & helpers ───────────────────────────────────────────────────

CREATE TYPE booking_status AS ENUM ('PENDING','CONFIRMED','CANCELLED','COMPLETED','EXPIRED');
CREATE TYPE payment_status AS ENUM ('INITIATED','AUTHORIZED','CAPTURED','FAILED','REFUNDED');
CREATE TYPE seat_status    AS ENUM ('ACTIVE','RELEASED');
CREATE TYPE travel_class   AS ENUM ('STANDARD','FIRST_CLASS','SLEEPER','BUSINESS','ACCESSIBLE');
CREATE TYPE fare_type      AS ENUM ('SINGLE','RETURN','SEASON','GROUP','CHILD','SENIOR','STUDENT');
CREATE TYPE user_role      AS ENUM ('PASSENGER','OPERATOR','ADMIN');

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

-- ── §3.2 Identity ──────────────────────────────────────────────────────────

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
    ip          inet,
    user_agent  text
);
CREATE UNIQUE INDEX uq_refresh_sessions_token ON refresh_sessions (token_hash);
CREATE INDEX ix_refresh_sessions_live ON refresh_sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX ix_refresh_sessions_expiry ON refresh_sessions (expires_at);

CREATE TABLE notification_prefs (
    user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    email      boolean NOT NULL DEFAULT true,
    sms        boolean NOT NULL DEFAULT true,
    push       boolean NOT NULL DEFAULT true,
    marketing  boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- ── §3.3 Schedule & inventory ──────────────────────────────────────────────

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

-- ── §3.4 Booking — the correctness-critical tables ─────────────────────────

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
    -- BR-05 / US-30: the fare is *copied* onto the booking as a snapshot;
    -- later FareRule edits never reprice it. This column is the storage for
    -- the `totalFare` object in api/openapi.yaml (see docs/domain-model.md §2.5
    -- "FareRule → Booking, snapshot"). Without it the breakdown could only be
    -- approximated from booking_passengers, which loses adjustments/taxes/fees.
    fare_breakdown   jsonb NOT NULL DEFAULT '{}'::jsonb,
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
--  (the partial unique index itself lands in 0002_uq_active_seat_claim)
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

-- A claim must point at a real seat (FK does "real"; 0003 does "sellable")
ALTER TABLE seat_claims ADD CONSTRAINT fk_seat_claims_seat_map
    FOREIGN KEY (schedule_id, carriage, seat_no)
    REFERENCES seat_maps (schedule_id, carriage, seat_no)
    ON DELETE RESTRICT;

-- Aggregate navigation + FK backstop
CREATE INDEX ix_seat_claims_booking ON seat_claims (booking_id);
-- FK validation for seat_maps DELETE/RESTRICT
CREATE INDEX ix_seat_claims_seat_map ON seat_claims (schedule_id, carriage, seat_no);

-- ── §3.5 Payment ───────────────────────────────────────────────────────────

CREATE TABLE payments (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id    uuid NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
    provider      text NOT NULL,
    provider_ref  text,
    amount        bigint NOT NULL,
    currency      text NOT NULL DEFAULT 'USD',
    status        payment_status NOT NULL DEFAULT 'INITIATED',
    failure_code  text,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT payments_amount_chk CHECK (amount > 0)
);
CREATE INDEX ix_payments_booking ON payments (booking_id);
CREATE INDEX ix_payments_open    ON payments (created_at) WHERE status IN ('INITIATED','AUTHORIZED');
CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON payments
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE refunds (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id  uuid NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
    amount      bigint NOT NULL,
    reason      text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT refunds_amount_chk CHECK (amount > 0)
);
CREATE INDEX ix_refunds_payment ON refunds (payment_id);

-- INV-M02: refunds can never exceed what was captured.
CREATE OR REPLACE FUNCTION enforce_refund_ceiling() RETURNS trigger AS $$
DECLARE v_captured bigint; v_refunded bigint;
BEGIN
    SELECT COALESCE(sum(amount), 0) INTO v_refunded FROM refunds WHERE payment_id = NEW.payment_id;
    SELECT COALESCE(amount, 0) INTO v_captured FROM payments
     WHERE id = NEW.payment_id AND status IN ('CAPTURED','REFUNDED');
    IF v_refunded + NEW.amount > v_captured THEN
        RAISE EXCEPTION 'refund ceiling exceeded for payment %: % + % > %',
            NEW.payment_id, v_refunded, NEW.amount, v_captured
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_refund_ceiling BEFORE INSERT ON refunds
    FOR EACH ROW EXECUTE FUNCTION enforce_refund_ceiling();

-- ── §3.6 Pricing, events, audit ────────────────────────────────────────────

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
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_id     uuid REFERENCES users(id),
    actor_role   user_role,
    action       text NOT NULL,
    target_type  text NOT NULL,
    target_id    text NOT NULL,
    before       jsonb,
    after        jsonb,
    ip           inet,
    occurred_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_audit_target ON audit_logs (target_type, target_id, occurred_at DESC);
CREATE INDEX ix_audit_actor  ON audit_logs (actor_id, occurred_at DESC);

-- ── §3.7 Availability view (INV-S04 as SQL) ────────────────────────────────

CREATE VIEW inventory_availability AS
SELECT s.schedule_id,
       s.travel_class,
       s.capacity,
       COALESCE(a.active_claims, 0) AS active_claims,
       s.capacity - COALESCE(a.active_claims, 0) AS available
FROM inventory s
LEFT JOIN (
    SELECT schedule_id, travel_class, count(*) AS active_claims
      FROM seat_claims
     WHERE status = 'ACTIVE'
     GROUP BY schedule_id, travel_class
) a ON a.schedule_id = s.schedule_id AND a.travel_class = s.travel_class;
