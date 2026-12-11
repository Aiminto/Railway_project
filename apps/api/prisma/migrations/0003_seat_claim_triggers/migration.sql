-- 0003_seat_claim_triggers — predicate constraints PostgreSQL cannot express.
--
-- The FK added in 0001 proves a claim points at a *real* seat; neither a
-- CHECK nor a FK can prove the seat is *sellable*, so two row triggers do
-- it (database-design §3.4).

-- A claim must point at a real, sellable seat.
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

-- A claimed seat cannot be retired while it is held (BR-16 counterpart).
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
