-- 0002_uq_active_seat_claim — THE guarantee (BR-09, INV-S01, ADR-003).
--
-- One ACTIVE claim per physical seat per run. This partial unique index is
-- the single arbiter of seat ownership: every seat claim race in the system
-- resolves to SQLSTATE 23505 on this index (database-design §8.1).
--
-- Split from 0001 so the index can be built with CONCURRENTLY on a live
-- database (uncomment the first line and run it outside a transaction):
--     CREATE UNIQUE INDEX CONCURRENTLY uq_active_seat_claim ...

CREATE UNIQUE INDEX uq_active_seat_claim
    ON seat_claims (schedule_id, journey_date, carriage, seat_no)
    WHERE status = 'ACTIVE';                    -- ← INV-S01

-- BR-17 availability count — small, ACTIVE rows only
CREATE INDEX ix_seat_claims_active_class
    ON seat_claims (schedule_id, journey_date, travel_class)
    WHERE status = 'ACTIVE';
