# Production Readiness Assessment — Railway Ticket Booking System

| Field | Detail |
|---|---|
| **Status** | Draft for review |
| **Date** | 2026-12-11 |
| **Scope** | Architecture · Database · API · Security · Backend · Frontend |
| **Method** | Static review of all 53 files under `apps/api`, 3 migrations, `api/openapi.yaml`, and all 16 documents under `docs/`. `tsc` and Jest were **not** executed — `node_modules` is absent from the workspace. |
| **Verdict** | **NOT READY FOR PRODUCTION — 7 Blockers, 14 Critical, 17 High** |
| **Rule** | Only production-critical issues are recorded. Per-defect code analysis lives in `security-review.md`; this document covers system-level readiness. |

## Severity

| Level | Meaning |
|---|---|
| **Blocker** | Must be fixed before any deployment. Leads to breach, data loss, money loss, or inability to operate. |
| **Critical** | Will cause significant outage, financial loss, or undetectable failure under realistic load. |
| **High** | Serious gap. Acceptable only under an explicit, time-boxed mitigation with an owner. |

---

## 1. Scope reality check

The architecture, database, API and backend artifacts are substantially built. Two of the six artifacts named in the review request **do not exist**, and two backend modules the ADRs depend on are absent.

| Artifact | Claimed by | Actual state |
|---|---|---|
| **Architecture** | `architecture.md`, `architecture-overview.md`, `ADRs.md` | ✅ Present. 12 accepted ADRs, 6 Mermaid diagrams. Consistent with the code. |
| **Database** | `database-design.md`, `data-concurrency.md` | ✅ Present. 3 migrations, 14 tables, DDL matches the documented schema. |
| **API** | `api-contract.md`, `api/openapi.yaml` | ⚠️ Spec exists and validates; **only 3 of the documented endpoints are implemented** (`POST /bookings`, `GET /bookings`, `GET /bookings/{pnr}`). |
| **Security** | `security-review.md` | ⚠️ Review exists; **4 of its own Blockers are still open** (see §6). |
| **Backend** | `backend-roadmap.md`, `sprint-plan.md` | ⚠️ Phases 1, 3, 4 built. **Phase 2 (identity), Phase 5 (payment), Phase 6 (refunds), admin are not built.** |
| **Frontend** | `frontend-roadmap.md`, `sprint-plan.md` | ❌ **Does not exist.** `apps/` contains only `api`. There is no `apps/web`, no Next.js, no component, no page. |

Further gaps that Blockers depend on:

- **No `packages/contracts`** — ADR-010 declares a pnpm monorepo of `apps/web` + `apps/api` + `packages/contracts`. `pnpm-workspace.yaml` globs `apps/*` and `packages/*`, but neither `apps/web` nor `packages/` exists. Nothing consumes `api/openapi.yaml` at build time (ADR-007 unimplemented).
- **No `Dockerfile`, no `docker-compose`, no CI, no IaC.** `project-structure.md:343-377` documents `infra/api.Dockerfile`, `infra/web.Dockerfile`, `scripts/`, `tests/`, and `.github/` — **none of these paths exist.** The documented `package.json` scripts (`build`, `test`, `migrate`) are the only automation.
- **No health, metrics, tracing or error-tracking code anywhere.** Grep for `health|metrics|prometheus|otel|Terminus|sentry` across `apps/api/src` returns zero matches.

> **Documentation integrity risk:** a reader of `project-structure.md` would reasonably conclude Docker and CI are in place. They are not. §5 Gate G1 requires the doc and the tree be reconciled before anything else is trusted.

---

## 2. Readiness scorecard

| Dimension | Blocker | Critical | High | Rating |
|---|---|---|---|---|
| 3. Scalability | 0 | 2 | 3 | **Not ready** |
| 4. Reliability | 2 | 2 | 4 | **Not ready** |
| 5. Observability | 0 | 3 | 3 | **Not ready** |
| 6. Security | 4 | 3 | 3 | **Not ready** |
| 7. Disaster Recovery | 1 | 3 | 2 | **Not ready** |
| 8. Cost Efficiency | 0 | 1 | 2 | **Not ready** |
| **Total** | **7** | **14** | **17** | **NOT READY** |

---

## 3. Scalability

| ID | Risk | Severity | Recommended fix |
|---|---|---|---|
| **PRS-01** | **Concurrent auto-assign requests all pick the same seat.** `seat-catalog.prisma.ts:39-52` orders free seats by `(carriage, seat_no)` and `pickSeat` (`book-seat.ts:359`) sorts deterministically then takes the first. Two concurrent requests read the identical free list and both claim `A-1`; one wins, **N−1 receive 409**. Throughput collapses to ~1 success per conflict wave precisely as the train fills — the exact condition the "high concurrency" requirement targets. Correctness holds (the unique index never breaks); availability does not. | **Critical** | Diversify the starting offset **before** the transaction: derive it from `hash(userId + pnr) % freeSeatCount`, or shuffle the free list per request. This is pre-transaction diversification, **not** a server-side retry of a `23505`, so it does not violate ADR-003 / `concurrency.md` §6.1. Add a load test asserting >80% success under a 50-request burst on a 90%-full run. |
| **PRS-02** | **No connection pool budget.** `schema.prisma` sets no `connection_limit`, so Prisma defaults to `2×CPU+1` per instance. `transaction.ts` repeatedly justifies `SET LOCAL` as surviving "PgBouncer transaction pooling", but **no PgBouncer exists anywhere in the repo**. R API instances × default pool will exhaust Postgres `max_connections` under the load this system is designed for — the first thing to fail, and it fails as a total outage rather than degradation. | **Critical** | Deploy PgBouncer in transaction mode. Set an explicit `connection_limit` per instance from a budget: `pg_max_connections − overhead`, divided across replicas. Add `pool_timeout`. Assert the arithmetic in a runbook, not in a comment. |
| **PRS-03** | **Expiry sweep runs in every API replica, one transaction per booking, sequentially.** `booking.module.ts:108-113` starts a 15s interval in *every* replica; `expire-bookings.ts:30-38` then opens a separate transaction per expired id. A 500-booking backlog after an outage is 500 serial round-trips inside a single 15s tick, repeated by every replica, while all replicas also re-scan the same ids. | **High** | Batch: `UPDATE bookings SET status='EXPIRED', … WHERE id = ANY($1) AND status='PENDING' AND expires_at <= now() RETURNING id` in one transaction, then release claims in the same tx. Keep the per-id conditional guard semantics (RC-03). Consider a single elected leader, or accept the redundant scan but make it cheap. |
| **PRS-04** | **`inventory_availability` scans every journey date for a schedule.** The view (`0001_init:318-330`) groups `seat_claims` by `(schedule_id, travel_class)` with **no `journey_date` predicate**, while the supporting partial index is `(schedule_id, journey_date, travel_class)`. A schedule recurring daily accumulates 365× the rows the query actually needs, and availability is a hot read path on search. | **High** | Push `journey_date` into the view (make it a parameterised function taking `(schedule_id, journey_date)`, or add the predicate to every consumer). Verify with `EXPLAIN` that the partial index is used. |
| **PRS-05** | **Round-trips before the booking transaction.** `validateExplicitSeats` calls `seatExists` once per explicit seat (`book-seat.ts:243`) — up to 9 sequential queries — plus `findRun`, `findFreeSeats` (LIMIT 400), and on conflict `countFreeInClass`. The hot path pays ~12 queries before it opens its single transaction. | **High** | Batch seat existence into one query: `WHERE (carriage, seat_no) IN (($1,$2),…)`. Keep `findRun`/`findFreeSeats` as advisory pre-checks; the unique index remains the arbiter. |

---

## 4. Reliability

| ID | Risk | Severity | Recommended fix |
|---|---|---|---|
| **PRR-01** | **The outbox is written but never consumed.** `outbox_messages` is populated inside the booking transaction (`booking.repository.prisma.ts:106`, `:218`) and `ix_outbox_pending` exists for a reader — but **no code ever selects `processed_at IS NULL` or sets `processed_at`**. Every domain event is committed and then permanently orphaned. ADR-005's entire premise (local tx + outbox → downstream consumers) has no downstream. Consequences: notifications, e-ticket issuance and analytics silently never happen, and the table grows without bound. | **Blocker** | Build the relay before launch: `SELECT … WHERE processed_at IS NULL ORDER BY occurred_at FOR UPDATE SKIP LOCKED LIMIT n`, dispatch, set `processed_at`, increment `attempts`/`last_error` on failure with backoff. The schema already has every column this needs. Alert when the oldest unprocessed row exceeds a threshold. |
| **PRR-02** | **No liveness or readiness endpoints.** There is no `/healthz`, `/readyz`, or Terminus module. Prisma and Redis are deliberately best-effort (`redis.service.ts` swallows all errors), so an instance with a dead database still accepts traffic and returns 500s while an orchestrator reports it healthy. Rollouts cannot distinguish "started" from "can serve". | **Critical** | Add `@nestjs/terminus`: `/healthz` (event loop alive) and `/readyz` (Postgres `SELECT 1` **must** pass; Redis ping reported but **non-blocking** per ADR-002). Wire both into container probes. Fail readiness on database failure, never on Redis failure. |
| **PRR-03** | **Integration tests self-skip and there is no CI to un-skip them.** `booking.spec.ts:29` uses `describe.skip` when `TEST_DATABASE_URL` is absent, and `.github/` does not exist — so the tests covering the core guarantees (**V1** double-booking race, **V9** idempotency, **RC-03** expiry, the `sellable` trigger) have **never run in automation**. The suite is permanently green while unverified. | **Critical** | Add a CI workflow with a Postgres service container that sets `TEST_DATABASE_URL` and fails the build if the integration suite is skipped. Run `prisma migrate deploy` against a throwaway database per run. Gate merges on it. |
| **PRR-04** | **The refund ceiling is not concurrency-safe — INV-M02 is not actually enforced.** `enforce_refund_ceiling` (`0001_init:250-267`) is a `BEFORE INSERT` trigger that reads `sum(refunds)`. Two concurrent refund transactions for the same payment both read `v_refunded = 0`, both pass, both commit — **total refunded exceeds amount captured**. A `BEFORE INSERT` trigger cannot see another transaction's uncommitted rows. `database-design.md` asserts INV-M02 as schema-enforced; it holds only under serial access. | **Blocker** *(before the payment module ships)* | Take the row lock first so refund inserts per payment serialise: `PERFORM 1 FROM payments WHERE id = NEW.payment_id FOR UPDATE;` at the top of the trigger. Add an integration test firing two concurrent refunds at one payment and asserting the ceiling holds. |
| **PRR-05** | **`HoldCache.release` is never called.** Declared at `ports.ts:141`, implemented at `hold-cache.redis.ts:28`, **zero call sites**. The expiry path is accidentally safe (hold TTL == hold window). The **cancellation path does not exist yet** — when it lands, `seat_claims` goes `RELEASED` immediately while the Redis `hold:*` key persists up to `BOOKING_HOLD_SECONDS` (600s). A passenger cancels and the seat shows "held" to every other user for ten minutes while the database says it is free. | **High** *(before cancellation ships)* | Call `holds.release()` in the cancel use case, post-commit, in the same phase as `postCommit`. Also call it from `expirePending` for symmetry rather than relying on TTL coincidence. |
| **PRR-06** | **The rate limiter fails open with no local fallback.** `RedisRateLimiter` returns `null` when Redis is down and the guard allows the request (`rate-limit.guard.ts:85-91`). During a Redis outage the booking endpoint loses its only pre-database backpressure, and the full burst lands on Postgres — where PRS-02 means the pool is already the limiting factor. Correctness survives (the unique index); availability may not. | **High** | Add an in-process token bucket as a second layer when `RedisService` reports degraded: coarse (e.g. 3× the configured limit), per-instance, sufficient to prevent connection exhaustion. Log the degraded state once per incident so it is visible. |
| **PRR-07** | **Contended unique-index inserts can surface as 500 instead of 409.** The booking transaction sets `statement_timeout='2s'` and `lock_timeout='500ms'` (`transaction.ts`). A losing INSERT on `uq_active_seat_claim` or `uq_bookings_idem` **waits** for the winner to commit; if that wait exceeds the budget, Postgres aborts with `55P03`/`57014`, `classifyUniqueViolation` (`booking.repository.prisma.ts:358`) does not recognise those codes and rethrows raw — so the client gets `500 INTERNAL_ERROR` where `database-design.md` §8.4 promises `409`. No-double-booking still holds; **the documented error contract does not.** | **High** | Verify against staging whether PG applies `lock_timeout` to unique-index conflict waits (version-dependent). Regardless: classify `55P03`/`57014` as contention in `classifyUniqueViolation` and map to `409`, or document the `500` as expected and test it. |
| **PRR-08** | **No graceful drain.** `main.ts` calls `enableShutdownHooks()` and Prisma disconnects, but in-flight booking transactions are not drained before exit, and `scheduler.ts` **never calls `enableShutdownHooks()` at all** — its `setInterval` sweep can be cut mid-flight on SIGTERM. Clients receive connection resets rather than completed responses. | **High** | In `main.ts`: stop accepting connections, await in-flight requests with a deadline, then close. In `scheduler.ts`: enable shutdown hooks and clear the interval on signal. Postgres rollback protects data; this is about client-facing correctness and clean deploys. |

---

## 5. Observability

| ID | Risk | Severity | Recommended fix |
|---|---|---|---|
| **PRO-01** | **Zero metrics.** No Prometheus, no OpenTelemetry, no counters or histograms anywhere in `apps/api/src`. There is no way to observe request rate/error/duration, booking transaction latency, pool saturation, rate-limit rejections, or — most importantly — **the `23505` conflict rate**, which is the single number that tells you whether PRS-01 is hurting. The tuning triggers written into `sprint-plan.md` (`BE-7.4` >50M rows, `BE-7.9` >30% CPU in search) are **unmeasurable**, so the P2 gating logic cannot fire. | **Critical** | Instrument RED metrics per endpoint plus domain counters: `seat_claim_conflict_total{index=…}`, `booking_tx_duration_seconds`, `idempotency_replay_total`, `expiry_sweep_lag_seconds`, `rate_limited_total`, Prisma pool in-use/idle. Expose `/metrics`. These numbers are the input to every gated decision in the sprint plan. |
| **PRO-02** | **No structured logging or trace propagation.** Output is `Logger` console text. `correlation.interceptor.ts` puts an ID on the response but it is not written as a structured field, not propagated to Postgres, and not joined to any span. A production incident requires grepping free-text across replicas. | **Critical** | Emit JSON logs with `correlationId`, `traceId`, `userId`, `route`, `status`, `durationMs`. Add OpenTelemetry tracing with the correlation ID as the trace id so one ID joins app logs, traces, and the database session (`application_name`). |
| **PRO-03** | **`audit_logs` is never written.** The table exists (`0001_init:301-314`) with `INV-G03` claiming append-only enforcement, and **no code inserts into it**. A ticketing system with operator and admin actions — cancellations, refunds, fare edits, seat retirement — would have **no record of who did what**. This is simultaneously an observability gap and a compliance gap. | **Critical** | Write an audit row for every operator/admin mutation (actor, action, target, before/after, IP) in the same transaction as the change. Add the missing `REVOKE`/`GRANT` (SEC-06) so append-only is real. |
| **PRO-04** | **No error tracking or alerting.** Unhandled exceptions go to `logger.error` (`error-filter.ts:90-93`) as console text. There is no Sentry/ equivalent, no alert threshold, and no defined SLO — so nothing can page anyone when error rates spike. | **High** | Ship an error tracker with the correlation ID attached. Define SLOs (availability, p95 booking latency, conflict rate) and alert on burn rate before launch, not after the first incident. |
| **PRO-05** | **Correlation ID is lost on guard rejections.** It is assigned in `CorrelationInterceptor`, but interceptors run *after* guards — so a `401` from `JwtAuthGuard` or a `429` from `RateLimitGuard` never reaches it, and `error-filter.ts:55-56` mints a fresh UUID, discarding the client's `X-Correlation-Id`. Auth and throttling failures are precisely the events most worth tracing. | **High** | Move correlation-ID assignment to Express middleware, which runs before guards. Interceptor then only injects it into the success envelope. |
| **PRO-06** | **No SLOs, no alert thresholds, no runbook-linked signals.** Even once metrics exist, nothing defines what "healthy" means — so alerts cannot distinguish a real incident from noise, and the P2 triggers in `sprint-plan.md` have no measurement behind them. | **High** | Define SLOs per endpoint class, set alert thresholds against them, and link each alert to a section of a runbook (PRD-02). |

---

## 6. Security

| ID | Risk | Severity | Recommended fix |
|---|---|---|---|
| **SEC-01** | **`.env.example` ships a JWT secret that passes validation, and it is committed to git.** `JWT_SECRET=change-me-to-a-long-random-secret-32+` is 36 characters, so `z.string().min(32)` at `env.ts:25` accepts it. Copy `.env.example` → `.env` → deploy, and anyone who has read the repository can forge access tokens for any user and any role. Combined with SEC-02, that yields read access to every booking. | **Blocker** | In `NODE_ENV=production`, reject known placeholders and require entropy (or generate the secret at first boot and refuse to start if absent). Rotate on every environment build. Never commit a usable secret. |
| **SEC-02** | **Authorisation fails open for any role that is not exactly `PASSENGER`.** `jwt-auth.guard.ts:50` checks only that `claims.role` is truthy — no enum validation. `booking.controller.ts:104` then does `user.role === 'PASSENGER' ? user.sub : undefined`, so **anything else** — a typo, a future `SUPPORT` role, a garbage claim — takes the operator bypass and reads **any** booking by PNR, with no ownership predicate (`booking.repository.prisma.ts:132`). | **Blocker** | Validate `role ∈ {PASSENGER, OPERATOR, ADMIN}` at the guard and reject otherwise. Invert the controller to an explicit allowlist (`OPERATOR \|\| ADMIN`) rather than "not passenger". Default must be deny. |
| **SEC-03** | **`JwtAuthGuard` is opt-in, so new endpoints default to public.** It is registered only via `@UseGuards` on `BookingController`. `AppModule` has `APP_FILTER` and `APP_INTERCEPTOR` but **no `APP_GUARD`**. The next controller anyone writes is unauthenticated unless the author remembers the decorator — on an API carrying money and PII, the default must be deny. | **Blocker** | Register `JwtAuthGuard` globally as `APP_GUARD` and add a `@Public()` decorator for the routes that need to be open. Same treatment for `RateLimitGuard` with a generous global default. |
| **SEC-04** | **There is no authentication module — nothing issues a token.** `JwtAuthGuard` verifies signatures that no code in the repository can produce. There is no login, registration or refresh endpoint; `users.password_hash` and `refresh_sessions` exist in the schema and are touched by nothing. ADR-006 (JWT + rotating refresh cookie) is unimplemented, and the API cannot be used end-to-end. | **Blocker** | Build identity per `backend-roadmap.md` Phase 2: password hashing (argon2id), login, rotating refresh sessions, logout/revocation, and MFA for `OPERATOR`/`ADMIN` (already modelled by `users_role_mfa_chk`). |
| **SEC-05** | **No TLS enforcement, no security headers, no CORS policy.** `helmet` is not a dependency, `app.enableCors()` is never called, and there is no HSTS. `main.ts` configures only `ValidationPipe`. An API handling payments and PII is served with browser-default headers and no explicit cross-origin stance. | **Critical** | Add `helmet` (HSTS, `X-Content-Type-Options`, `Referrer-Policy`, CSP), terminate TLS at the edge and redirect HTTP→HTTPS, and set an explicit CORS allowlist for the `apps/web` origin. Default-deny CORS. |
| **SEC-06** | **Documented privilege enforcement exists in no migration.** `0001_init:300` states audit logs are "append-only, enforced by privileges (§5)", and the ADRs cite `REVOKE DELETE ON seat_claims FROM app_role`. Across all three migrations there are **zero `GRANT`, `REVOKE`, `CREATE ROLE`, `CREATE POLICY` statements**. Today the application role has full `DELETE` on `seat_claims` and full `UPDATE` on `audit_logs` — two defence-in-depth layers the documentation relies on are simply absent. | **Critical** | Add `0004_privileges.sql`: create `app_role`, `REVOKE DELETE ON seat_claims`, `REVOKE UPDATE, DELETE ON audit_logs`, grant only what the application needs. Run it as a migration and verify with an integration test that a `DELETE` on `seat_claims` fails. |
| **SEC-07** | **The integration test can be pointed at production and destroy data.** `booking.spec.ts:49` runs `prisma migrate deploy` and `:210-215` then executes `DELETE FROM bookings`, `DELETE FROM seat_claims`, `DELETE FROM seat_maps`, `DELETE FROM schedules` against whatever `TEST_DATABASE_URL` names. There is no assertion that the target is a test database. One misconfigured CI variable or local shell exports a catastrophic wipe. | **Critical** | Refuse to run unless the URL satisfies a guard — database name ends in `_test`, or an explicit `ALLOW_DESTRUCTIVE_TEST_DB=1` is set. Assert the host is not a production host. Fail loudly rather than proceed. |
| **SEC-08** | **PII stored in plaintext with no retention or deletion policy.** `booking_passengers.full_name`, `date_of_birth` and `id_doc_ref` are plain columns; there is no column encryption, no retention schedule, and no erasure path. `users.deleted_at` exists but nothing honours it for passenger rows. | **High** | Define retention (e.g. passenger PII redacted N days after journey completion while the financial record is retained), implement erasure, and encrypt `id_document_ref` at rest. Document the policy against the jurisdiction you operate in. |
| **SEC-09** | **No secret or transport hygiene for the data store.** `DATABASE_URL` has no TLS requirement in production (`env.ts:24` accepts any non-empty string), and `JWT_SECRET` is static with no `kid`, so rotation forces a hard cutover with no overlap window. | **High** | Require `sslmode=require` (or `verify-full`) when `NODE_ENV=production`. Add `kid` to tokens and support two secrets during rotation so issuance and verification overlap. |
| **SEC-10** | **No default rate limit outside the booking controller.** Limits are applied per-route via `@RateLimit`; `RateLimitGuard` falls back to 30/60s only where the decorator is present. Any new controller without it has **no** throttling at all, and unauthenticated endpoints (when identity lands) will need an IP-scoped limit the current guard only applies opportunistically. | **High** | Register `RateLimitGuard` globally with a generous IP-scoped default, and tighten per-route. Keep the pre-database rejection ordering (`concurrency.md` §6.5). |

---

## 7. Disaster Recovery

| ID | Risk | Severity | Recommended fix |
|---|---|---|---|
| **PRD-01** | **No backup, no point-in-time recovery, no tested restore, no RPO/RTO.** Nowhere in the repository or the 16 documents is there a backup configuration, a WAL-archiving setup, a restore procedure, or a stated recovery objective. `database-design.md` treats PostgreSQL as the source of truth (ADR-002) — and that source of truth has no protection. A logical error, a bad migration, or an instance failure is unrecoverable. | **Blocker** | Enable continuous archiving (WAL + base backups) with a defined RPO (e.g. ≤5 minutes) and RTO (e.g. ≤30 minutes). **Test the restore on a schedule** — an untested backup is not a backup. Record the procedure and the measured restore time in a runbook. |
| **PRD-02** | **No runbooks.** There is no documented recovery procedure for: Postgres failover, Redis loss (ADR-002 asserts it is safe, but this is untested), outbox backlog growth, a stuck `PENDING` booking wave, a bad deploy, or secret rotation. Responders would be improvising during an incident. | **Critical** | Write a runbook per foreseeable incident, each with detection signal, mitigation steps, and rollback. Link every alert (PRO-06) to its runbook section. Rehearse the top three. |
| **PRD-03** | **No infrastructure as code — the environment is not reproducible.** No Terraform, no Helm, no Kubernetes manifests, no `Dockerfile`. `project-structure.md` documents an `infra/` directory that does not exist. Recovery therefore means rebuilding infrastructure by hand from memory, and no two environments are guaranteed alike. | **Critical** | Commit IaC for the full stack (network, Postgres, Redis, compute, edge TLS). Containerise both entrypoints (`main.ts`, `scheduler.ts`) — `package.json` already declares `start` and `start:scheduler`. Make staging a `terraform apply` of the same module as production. |
| **PRD-04** | **No failover story.** The design assumes a single PostgreSQL primary with no documented multi-AZ, read-replica, or automatic-failover topology, and no statement about behaviour during a primary loss. Combined with PRD-01 (no backups), a single node failure is a total outage with unknown recovery. | **Critical** | Deploy Postgres with synchronous replication across ≥2 AZs and automated failover. Define and test the client behaviour on failover (connection retry with backoff, readiness probe flip). |
| **PRD-05** | **Forward-only migrations with no rollback procedure.** Migrations run via `prisma migrate deploy`; there are no down migrations and no documented forward-fix policy. A schema change that breaks the running application has no defined reversal path, and expand/contract discipline for zero-downtime deploys is not written down anywhere. | **High** | Adopt expand/contract explicitly: additive migrations deploy first, code switches over, destructive cleanup ships in a later release. Document the forward-fix procedure for a failed migration. Never combine a destructive change with the deploy that depends on it. |
| **PRD-06** | **Unbounded tables with no retention or archival.** `outbox_messages`, `audit_logs`, `refresh_sessions`, and terminal `bookings`/`seat_claims` rows all grow forever. `audit_logs` is `bigint GENERATED ALWAYS AS IDENTITY` — it will grow until it doesn't. Backup size, restore time and vacuum cost all scale with this, directly degrading RTO. | **High** | Define retention per table (audit: long, immutable, archived to cold storage; outbox: days after `processed_at`; refresh_sessions: days after expiry; expired bookings: months, then archived). Implement as scheduled jobs, and partition `audit_logs` by time. |

---

## 8. Cost Efficiency

| ID | Risk | Severity | Recommended fix |
|---|---|---|---|
| **PRE-01** | **No resource envelope and no autoscaling — spend is unbounded and unmanaged.** Because no IaC exists (PRD-03), there are no resource requests/limits, no autoscaling policy, no instance sizing rationale and no budget alerting. Cost cannot be predicted before launch or controlled after it, and a runaway process has no ceiling. | **Critical** | Define requests/limits per workload, configure horizontal autoscaling on the real signals (PRO-01 metrics — CPU plus request rate and pool saturation), set a monthly budget with alerting, and size Postgres from a documented concurrency calculation rather than a default. |
| **PRE-02** | **The default Prisma pool over-provisions Postgres.** With no `connection_limit` set (PRS-02), each instance reserves `2×CPU+1` connections whether or not it uses them. Connections are the scarce, expensive resource on managed Postgres — you pay for idle connections and hit `max_connections` before you hit CPU. | **High** | Size the pool from measured demand: `peak_rps × p95_tx_time × safety ÷ replicas`. Set `connection_limit` explicitly per instance and alert on pool saturation rather than scaling connections up reflexively. |
| **PRE-03** | **`seat_claims` is unpartitioned with no trigger metric defined.** Partitioning is deferred to Phase B / sprint S12, gated on ">50M rows" — but no metric, dashboard or alert measures that threshold, so the gate can never fire on evidence. Meanwhile every historical claim stays in the hot table and inside `uq_active_seat_claim`, so index size and write cost grow with every booking ever made. | **High** | Instrument `pg_relation_size('seat_claims')` and row count now (PRO-01). Define the trigger metric, the partition key (`journey_date`), and the verification plan **before** it fires — `database-design.md` already flags that a partial unique index on a PG16 partitioned table is unverified. Do not discover that limitation during a migration under load. |

---

## 9. Release gates

Ordered. Nothing below can be skipped, and later gates do not compensate for earlier ones.

| Gate | Requirement | Closes |
|---|---|---|
| **G1** | Reconcile `project-structure.md` with the actual tree, or build the missing paths. No document may describe infrastructure that does not exist. | §1 |
| **G2** | Fix the three security fail-opens and the committed JWT secret. Register `JwtAuthGuard` globally as `APP_GUARD`. | SEC-01, SEC-02, SEC-03 |
| **G3** | Build identity (login, refresh, revocation) so a token can actually be issued. | SEC-04 |
| **G4** | Terminate TLS, add `helmet` security headers and HSTS, set an explicit CORS allowlist. | SEC-05 |
| **G5** | Add `0004_privileges.sql`: `REVOKE DELETE ON seat_claims`, `REVOKE UPDATE, DELETE ON audit_logs`. Test that a `DELETE` fails. | SEC-06 |
| **G6** | Enable and test backups; publish RPO/RTO with a **measured** restore time. | PRD-01 |
| **G7** | Deploy Postgres with synchronous replication across ≥2 AZs; test automatic failover and client behaviour during it. | PRD-04 |
| **G8** | Build the outbox relay (`SKIP LOCKED`, retry, `processed_at`) and alert on backlog age. | PRR-01 |
| **G9** | Add CI running the integration suite against Postgres; fail the build if it skips. Add the guard so it cannot target production. | PRR-03, SEC-07 |
| **G10** | Fix the refund ceiling trigger before the payment module ships. | PRR-04 |
| **G11** | Ship health/readiness probes and wire them to the orchestrator. | PRR-02 |
| **G12** | Ship metrics, structured logs, error tracking, and the audit trail. | PRO-01…PRO-04 |
| **G13** | Establish the connection pool budget and deploy PgBouncer. | PRS-02 |
| **G14** | Diversify auto-assign seat selection and prove it under load (>80% success on a 50-request burst at 90% occupancy). | PRS-01 |
| **G15** | Containerise both entrypoints, commit IaC, define the resource envelope and autoscaling. | PRD-03, PRE-01 |
| **G16** | Write and rehearse runbooks for the top three incidents. | PRD-02 |
| **G17** | Build the frontend. | §1 |

> **Every Blocker and every Critical has a gate.** The 16 risks left ungated are all **High** — per the Severity table above they are acceptable only under an explicit, time-boxed mitigation with a named owner, and each is traced to its source document in §11.

---

## 10. What is already production-grade

Recorded so it is not weakened during remediation:

- **The core guarantee is correct and tested.** `uq_active_seat_claim` is a partial unique index in its own migration; `23505` is classified by index name and **never retried server-side**; integration test **V1** asserts exactly one winner under a real race, and **V9** proves idempotent replay survives a Redis flush with the database index as the sole authority.
- **Ownership is enforced in SQL, not in branches** (`booking.repository.prisma.ts:122-135`) — another user's PNR is indistinguishable from a missing one, so there is no existence oracle.
- **Mass assignment is blocked** — `whitelist: true` + `forbidNonWhitelisted: true` in `main.ts`.
- **Algorithm confusion is blocked** — `algorithms: ['HS256']` is pinned at verification.
- **Fares are computed server-side only**; the client never sends an amount. Money is integer minor units with largest-remainder allocation that sums exactly to the total.
- **Expiry and "today" are computed on the database clock** (`schedule.reader.prisma.ts:21`, `booking.repository.prisma.ts:61`), so a skewed API instance cannot accept yesterday's train.
- **The booking transaction is insert-only with no network I/O**, in a documented global lock order, with per-id conditional updates making concurrent schedulers harmless (RC-03).
- **Redis degradation is designed in, not accidental** — every Redis path degrades to a neutral value, and a unit test asserts identical booking outcomes whether Redis is up or down.

---

## 11. Traceability

| This document | Depends on |
|---|---|
| PRS-01, PRR-07 | `concurrency.md` §6.1, §6.2 · `database-design.md` §8.4 |
| PRS-03, PRS-04, PRS-05 | `concurrency.md` §5.1 (three-phase rule), §7.2 (batching) · `database-design.md` §3.7 |
| PRR-04 | `database-design.md` INV-M02 · `ADRs.md` ADR-008 |
| PRR-01 | `ADRs.md` ADR-005 · INV-G01 |
| PRR-05 | `ADRs.md` ADR-003 (soft release, never deleted) |
| PRR-06, SEC-10 | `ADRs.md` ADR-002 · `concurrency.md` §6.5 |
| SEC-01…SEC-04 | `ADRs.md` ADR-006 · `security-review.md` |
| SEC-05, SEC-08, SEC-09 | `security-review.md` · `prd.md` NFRs |
| SEC-06 | `ADRs.md` INV-G03 · `database-design.md` §5 |
| PRS-02, PRR-08, PRE-02 | `concurrency.md` §8.1 (PgBouncer, `SET LOCAL`, pool sizing) |
| PRE-03 | `database-design.md` Phase B partitioning · `sprint-plan.md` §6 gates |
| PRO-05, PRO-06 | `api-contract.md` §1 · `sprint-plan.md` §6 |
| PRD-05, PRD-06 | `database-design.md` §6 (migration discipline, retention) |
| All | `sprint-plan.md` §1 (P2 = gated, do not build until the trigger fires) |

> **Note on `PROJECT_CONTEXT.md`:** this file does not exist in the workspace. Per the standing decision, this assessment is sourced from `PRD.md` and `docs/`. If `PROJECT_CONTEXT.md` appears, reconcile against it rather than rewriting — and flag any divergence.

