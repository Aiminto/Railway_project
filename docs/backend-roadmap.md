# Backend Roadmap — Railway Ticket Booking System

| Field | Value |
|---|---|
| **Sources** | `architecture.md`, `api-contract.md` (stand-in for `api/openapi.yaml` — ⏳ build artifact per ADR-007) |
| **Scope** | Build order for `apps/api`: 7 phases, deliverables, dependencies, exit criteria |
| **Companion** | `security-review.md` — mitigations are folded into the phase that owns them |
| **Date** | 2026-12-11 |

**Legend:** `ADR-*` decision record · `BR-*` business rule · `INV-*` invariant · `P0/P1/P2` security priority (from `security-review.md`)

**Operating principle** (from `architecture.md`): *one deployable until it hurts.* Every phase ships into the same NestJS modular monolith (ADR-001) behind the same CI pipeline — no phase introduces a service, a broker, or a second database.

---

## Dependency overview

```mermaid
flowchart LR
    P1["<b>1 · Foundation</b><br/>schema · envelopes · OpenAPI pipeline"]
    P2["<b>2 · Authentication</b><br/>JWT · RBAC · MFA"]
    P3["<b>3 · Search</b><br/>schedules · cache · availability"]
    P4["<b>4 · Booking</b><br/>seat claims · expiry · idempotency"]
    P5["<b>5 · Payment</b><br/>gateway port · webhook · confirm"]
    P6["<b>6 · Refunds</b><br/>cancel · refund · reschedule"]
    P7["<b>7 · Optimization</b><br/>replica · counters · partitioning"]

    P1 --> P2
    P1 --> P3
    P2 --> P4
    P3 --> P4
    P4 --> P5
    P5 --> P6
    P4 -.->|"cancel frees seats<br/>(money moves in 6)"| P6
    P6 --> P7
    P2 -.-> P7
    P3 -.-> P7
```

| Rule | Detail |
|---|---|
| **Critical path** | 1 → 2 → 4 → 5 → 6 → 7 |
| **Parallel lane** | Phase 3 (Search) depends only on Phase 1 — it can run concurrently with Phase 2 |
| **Soft edges** (dotted) | Cancel's seat-release half lands in Phase 4; its money half waits for Phase 6 |
| **External gates** | OTP/SMS provider → P2 · Timetable upstream → P3 · Gateway choice (`PRD.md` OQ-1) → P5 · Rate-limit numbers (load test) → tuned in P7 |

---

## Phase 1 — Foundation

**Goal:** an API skeleton where every later phase is *configuration and handlers*, not plumbing.

| # | Deliverable | Notes |
|---|---|---|
| 1.1 | Monorepo + CI | `pnpm` workspaces `apps/api`, `apps/web`, `packages/contracts` (ADR-010); lint gate: `import/no-restricted-paths` (domain imports nothing from NestJS/Prisma/Redis) |
| 1.2 | Module skeleton | `booking · inventory · payment · search · ticketing · notification · identity · admin` with port/adapter boundaries (ADR-001, `architecture.md` §3) |
| 1.3 | Full schema migration | All DDL from `database-design.md` §3: enums, `users`, `refresh_sessions`, `schedules`, `seat_maps`, `inventory`, `bookings`, `booking_passengers`, `seat_claims`, `payments`, `refunds`, `fare_rules`, `outbox_messages`, `audit_logs` — including the guarantees: `uq_active_seat_claim`, `fk_seat_claims_seat_map`, sellable/capacity/refund triggers |
| 1.4 | DB roles & session defaults | `app_role` with `REVOKE UPDATE,DELETE ON audit_logs`, `REVOKE DELETE ON seat_claims`; `statement_timeout = 5s`, `lock_timeout = 2s`, `idle_in_transaction_session_timeout = 5s` (§5.2, §7.1) |
| 1.5 | HTTP conventions | Success/error envelopes, `X-Correlation-Id`, `X-RateLimit-*` headers, `?page=&limit=` pagination with a **capped `limit`** (≤100), class-validator DTO pipeline → `400 VALIDATION_FAILED` (`api-contract.md` §1–2) |
| 1.6 | Error mapper | SQLSTATE → contract codes (`23505`→`409`, `40P01`→`503`+Retry-After, …) per `concurrency.md` §6.2; no stack traces or SQLSTATE in responses |
| 1.7 | OpenAPI pipeline (ADR-007) | DTO decorators → build → **`api/openapi.yaml`** artifact → regenerate `packages/contracts` client → spec diff reviewed in PR. *This unblocks the file this roadmap was requested against* |
| 1.8 | Observability baseline | Structured logs with redaction (tokens, PNR, PII), Prometheus `/metrics` on an **internal listener only** (Z7), `/health/live`, `/health/ready` |
| 1.9 | Security baseline | Secrets from a secret manager (no env-literals), header baseline (CSP, HSTS, `Referrer-Policy`), CORS allowlist, production config asserts (A05) |
| 1.10 | Outbox relay command | `outbox-relay`: poll `ix_outbox_pending` + `FOR UPDATE SKIP LOCKED`, retry with backoff — runs from day one so every later phase can emit events without new plumbing (ADR-005) |

**Depends on:** nothing (greenfield).
**Blocks:** everything.
**Exit criteria:** migration applies clean on PG16; generated client compiles; `INV-S01` exists as a DB object; CI enforces layering; health/metrics reachable only where intended.

---

## Phase 2 — Authentication

**Goal:** every subsequent endpoint is guarded by a tested, revocable identity layer.

| # | Deliverable | Endpoints |
|---|---|---|
| 2.1 | Registration + OTP | `POST /auth/register` — OTP verify, `email_verified_at`/`phone_verified_at` set; one-live-identity partial indexes already guarantee uniqueness |
| 2.2 | Login + tokens (ADR-006) | `POST /auth/login` — argon2id verify, 10-min JWT (in-memory on web), rotating opaque refresh token in `__Host-` cookie (`Secure; HttpOnly; SameSite=Strict`) |
| 2.3 | Refresh rotation + reuse detection | `POST /auth/refresh` — `replaced_by` chain; presenting a replaced token revokes the whole session family (A2, P0) |
| 2.4 | Logout + revocation | `POST /auth/logout`; revoke all sessions on password change/reset/delete (A6) |
| 2.5 | Guard chain | `JwtAuthGuard → RolesGuard → ResourceOwnershipGuard`; deny-by-default, CI fails on unguarded controllers (Z6) |
| 2.6 | RBAC role matrix | `PASSENGER / OPERATOR / ADMIN` exactly as `api-contract.md` §4; `users_role_mfa_chk` backs it in the DB |
| 2.7 | MFA + step-up | TOTP for `OPERATOR`/`ADMIN` (BR-33); step-up re-assertion for refunds, role changes, fare/inventory edits, exports (A10) |
| 2.8 | Profile + saved passengers | `GET/PATCH /users/me`, `GET/POST/DELETE /users/me/saved-passengers` — update DTO allowlists fields; no `role`/`mfa_enabled`/`email_verified_at` (Z3) |
| 2.9 | Auth hardening | Per-IP **and** per-account token buckets, OTP attempt caps, uniform responses (no enumeration), generic errors (A4, A5, A12 — **ship default numbers**, do not wait for load test) |
| 2.10 | Audit writer | `audit_logs` INSERT path with redacted `before`/`after` (Z8); `GET /admin/audit-log` behind MFA + `ADMIN`/`OPERATOR` |

**Depends on:** Phase 1 (users/refresh_sessions tables, DTO pipeline, error mapper, envelope conventions).
**Blocks:** Phase 4 (booking is authenticated), Phase 6 (refunds), all `/admin/*`.
**External gates:** OTP delivery provider (email/SMS) — mockable behind the notification port.
**Exit criteria:** rotation-reuse test revokes a family; cross-role requests return `403`; security-event stream (failed logins, lockouts) emitting; session invalidated on password change.

---

## Phase 3 — Search

**Goal:** the read path — public, cacheable, never on a transactional path (ADR-011, `architecture.md` §4).
*Parallel with Phase 2 — both depend only on Phase 1.*

| # | Deliverable | Endpoints |
|---|---|---|
| 3.1 | Schedule module + timetable ACL | Anti-corruption layer: upstream DTOs never leak; `schedules`, `seat_maps`, `inventory` populated |
| 3.2 | Admin data endpoints | `POST/PATCH /admin/trains`, `PUT /admin/inventory/{scheduleId}` — version-guarded cold path (`INV-S04` trigger live), MFA + audit (BR-33) |
| 3.3 | Search | `POST /search` — ranked results, DTO bounds (date ≤60 days, flex ≤±3, station vocabulary) (B9) |
| 3.4 | Availability | `GET /trains/{scheduleId}/availability` (15 s hint), `GET /trains/{scheduleId}` seat map, `GET /routes/suggest` |
| 3.5 | Read-through cache | `avail:{schedule}:{date}:{class}` 15 s · `search:{sha}` 60 s, hashed keys, read-through on miss, Redis-down → Postgres (`architecture.md` §4) |
| 3.6 | Availability query | `COUNT(active seat_claims)` via `inventory_availability` view / `ix_seat_claims_active_class` |
| 3.7 | Public rate limits | Per-IP token bucket on search + typeahead; negative-cache short TTL (A04, B9) |

**Depends on:** Phase 1.
**Blocks:** Phase 4 (a bookable schedule and seat map must exist).
**External gates:** Timetable upstream (can seed fixtures instead — read-only, so tests don't need live upstream).
**Exit criteria:** TTFB ≤ 500 ms p95 with cache warm; identical results with Redis up/flushed/down (`INV-S06`); no write path from `search` to any table (Z9 grant enforced).

---

## Phase 4 — Booking

**Goal:** the correctness-critical path — zero double bookings, lock-free inserts (`architecture.md` §5, ADR-003/004).

| # | Deliverable | Notes |
|---|---|---|
| 4.1 | Canonical booking transaction | `bookings → seat_claims → outbox` in one tx, `SET LOCAL` timeouts, **no network I/O** (`INV-G02`); `23505` → typed `409` (`database-design.md` §7.3) |
| 4.2 | `POST /bookings` | **`Idempotency-Key` required**; validated 16–128 chars, scoped `(user_id, idempotency_key)` (B5); server-computed fare (P3); PNR from ≥64-bit CSPRNG (Z2) |
| 4.3 | Read endpoints | `GET /bookings/{pnr}`, `GET /bookings` — ownership predicate in SQL, **404 not 403** (Z1, P0) |
| 4.4 | Expiry scheduler | `scheduler` command: `pg_advisory_xact_lock` + `FOR UPDATE SKIP LOCKED`, 600 s TTL on DB clock, batch 500 (`concurrency.md` §7.3) |
| 4.5 | Soft holds | Redis `hold:{schedule}:{date}:{seat}` written **post-commit only**, ownership-scoped (B4, P0) |
| 4.6 | Cancel — *seat half* | `POST /bookings/{pnr}/cancel`: claims `RELEASED`, booking `CANCELLED`, `RefundDue` deferred to Phase 6 |
| 4.7 | Abuse ceilings | Max concurrent `PENDING` per user (Phase-1 pre-check, never a lock) + verified-contact gate on book (A7, B1, B2, P0) |
| 4.8 | Booking rate limits | Per-IP/per-account buckets on `POST /bookings`; `409` per-seat telemetry (§8.4) |
| 4.9 | Concurrency test suite | V1–V5, V9, V11 from `concurrency.md` §10 — run against **real PgBouncer** (V13) |

**Depends on:** Phase 2 (ownership, RBAC), Phase 3 (sellable schedules/seat maps).
**Blocks:** Phase 5 (`pay` needs a `PENDING` booking), Phase 6 (cancel exists; refund completes it).
**Exit criteria:** 200 concurrent claims of one seat → exactly 1 success (V1); zero double bookings at 10k concurrent (V2); cross-user PNR access → 404; `deadlocks_total = 0`.

---

## Phase 5 — Payment

**Goal:** money moves only on verified webhook confirmation (ADR-008, `architecture.md` §6).

| # | Deliverable | Endpoints |
|---|---|---|
| 5.1 | `PaymentGateway` port + adapter | Provider-specific adapter behind the domain port; `Idempotency-Key = pnr:attempt`, **attempt assigned server-side**, cap per booking (P4) |
| 5.2 | Pay | `POST /bookings/{pnr}/pay` → authorize/capture → `202 { status: PENDING }`; never trusts client-reported success (BR-19) |
| 5.3 | Webhook | `POST /payments/webhook` — raw-body HMAC + timestamp + nonce, constant-time compare, replay cache on `event_id`, IP allowlist, separate rate limit (A11, P1, P12); amount/currency asserted against `payments` row (P3) |
| 5.4 | Confirm transaction | `bookings → payments → outbox` with `FOR UPDATE`; `UPDATE … WHERE status='PENDING'` → 0 rows = already handled (RC-02) |
| 5.5 | Reconciliation job | Poll gateway by `idempotency_key` for `PENDING` past TTL; confirm or expire; `reconciliation_discrepancies_total` alert (RC-07, P6) |
| 5.6 | Late-capture path | Webhook on `EXPIRED`/`CANCELLED` → `RefundDue` outbox event (BR-15) — *emits* the refund, executes in Phase 6 |
| 5.7 | Ticketing | `GET /bookings/{pnr}/ticket` — e-ticket JSON + signed QR payload (FR-TICKET-01), only after `CONFIRMED` |
| 5.8 | Notifications | `BookingConfirmed` consumer from outbox → email/SMS ≤30 s, idempotent (BR-30, ADR-005) |
| 5.9 | Status lookup | `GET /payments/{pnr}` — ownership predicate like Phase 4 |
| 5.10 | PCI posture | Hosted-field/redirect only (SAQ-A); no PAN in logs, DB, or outbox (P10) |

**Depends on:** Phase 4; **external gate: gateway selection (`PRD.md` OQ-1)** — port is written first, adapter second; webhook signature scheme lands here (it is ⏳ in `api-contract.md` §6).
**Blocks:** Phase 6.
**Exit criteria:** forged webhook → `401`, zero state change; duplicate `event_id` → no-op; lost webhook → reconciliation settles; V6/V12 pass (mocked gateway + chaos).

---

## Phase 6 — Refunds

**Goal:** every money-out path is idempotent, ceiling-bounded, and audited (`INV-M02`, `INV-M03`).

| # | Deliverable | Notes |
|---|---|---|
| 6.1 | Refund engine | `PaymentGateway.refund(idempotencyKey = pnr:cancel:seq)`; retry with same key, never double-refund (INV-M03) |
| 6.2 | **Refund-ceiling race fix** | Serialize `trg_refund_ceiling`: `SELECT … FROM payments FOR UPDATE` (lock order `payments → refunds`) or per-payment advisory lock before insert; property test: N concurrent refunds ⇒ `Σ ≤ captured` (P2, `security-review.md` §4) |
| 6.3 | Passenger cancel — money half | Wire Phase 4's `RefundDue`/cancel into actual refund: seats already freed first (BR-24…27), refund preview computed, settlement notice via outbox |
| 6.4 | Operator refund | `POST /admin/bookings/{pnr}/refund` — MFA step-up, value caps, dual approval above threshold, `initiated_by` immutable (Z4, P7) |
| 6.5 | Reschedule | `POST /bookings/{pnr}/reschedule` — server-side fare difference `max(0, new − old)`, never a negative refund (P9); lock order `bookings → payments` |
| 6.6 | Auto-refund on late capture | Execute `RefundDue` from Phase 5.6 with the same idempotency discipline (BR-15) |
| 6.7 | Fare-rule integrity | `CHECK` constraints: `adjustment >= 0`, `PERCENT BETWEEN 0 AND 100`; fare engine clamps ≥0; admin writes behind MFA + audit (P8) |
| 6.8 | Refund observability | Refund velocity alerts, `Σ refunds ≤ captured` under retry storms (V8), settlement notifications (`BR-26`, 5–7 business days) |

**Depends on:** Phase 5 (a capture to refund); Phase 4 (cancel that frees seats).
**Blocks:** Phase 7.
**Exit criteria:** V8 passes; double-refund impossible under retry storm; operator refund above cap demands step-up + second approver; every refund row traceable to `initiated_by` and an audit entry.

---

## Phase 7 — Optimization

**Goal:** pull the scaling levers from `architecture.md` §7 *in trigger order* — each one is a metric-triggered change, not a scheduled rewrite.

| # | Deliverable | Trigger (do not build early) |
|---|---|---|
| 7.1 | Read replica for search & reporting | p95 `/search` > 500 ms or `COUNT(*)` > 60% of DB load (stage 2) |
| 7.2 | Admin dashboard + reports | `GET /admin/dashboard`, `GET /admin/bookings`, `GET /admin/reports/{name}/export` — on the replica; CSV formula neutralisation + MFA step-up + export audit (Z11) |
| 7.3 | Denormalised `available` counter | Availability `COUNT(*)` still dominant (stage 3) — **cold-path/commit-time only**, version-guarded (`INV-S04`); never a hot-path read-modify-write |
| 7.4 | Partition `seat_claims` | > 50 M rows (stage 4) — `PARTITION BY RANGE (journey_date)`; **verify partial unique index on PG16 in staging first**, fallback table documented (`database-design.md` §6.3) |
| 7.5 | Rate-limit & cache tuning | Numbers from load test finally land — tune the defaults shipped in Phases 2–4; widen `avail:*` TTL, key-shape audit, Redis memory alerts (B10) |
| 7.6 | Autovacuum/vacuum tuning | `autovacuum_vacuum_scale_factor = 0.001` on `seat_claims`, dead-tuple alerting (`concurrency.md` §8.2) |
| 7.7 | Load-shedding polish | Pool admission control, circuit breaker thresholds, `503`+`Retry-After` behaviour verified under chaos (V12) |
| 7.8 | Security hardening sweep | P2 items from `security-review.md`: audit hash-chain + WORM checkpoint (Z8), per-module DB grants (Z9/Z10), egress allowlists (A10), signed releases (A06) |
| 7.9 | Split-readiness | Only if `sustained > 30% API CPU in search` — extract along the existing port boundary; booking stays monolithic (stage 4) |

**Depends on:** Phases 4–6 (real traffic to measure) — Phase 2/3 deliverables feed it (audit chain, replica for search).
**Blocks:** nothing; this phase is open-ended and metric-gated.
**Exit criteria (per lever):** the triggering metric recovers; correctness suites (V1–V14) still green — **the `uq_active_seat_claim` guarantee never changes across any lever**.

---

## Cross-phase dependency table

| Phase | Hard dependencies | External gates | Security items folded in |
|---|---|---|---|
| **1 Foundation** | — | — | A05, A06, Z7 (headers, secrets, metrics, SBOM, error hygiene) |
| **2 Authentication** | 1 | OTP/email-SMS provider | A2, A4, A5, A6, A7, A10, A12, Z3, Z6, Z8 |
| **3 Search** | 1 *(parallel with 2)* | Timetable upstream (or fixtures) | A04 defaults, B9, Z9 |
| **4 Booking** | 2, 3 | — | Z1, Z2, B1, B2, B4, B5, B8 |
| **5 Payment** | 4 | **Gateway selection (OQ-1)**; webhook scheme | A11, P1, P3, P4, P5, P10, P12 |
| **6 Refunds** | 5 (and 4's cancel) | — | P2, P7, P8, P9, Z4 |
| **7 Optimization** | 4–6 (traffic), 2–3 (audit/replica) | Load-test results for rate limits | P2-hardening: Z5, Z8, Z10, Z11, A06 |

| Sequencing risk | Mitigation |
|---|---|
| Gateway undecided (OQ-1) stalls Phase 5 | Build the `PaymentGateway` port + a mock adapter in Phase 4's tail; only the adapter waits on the decision |
| Rate-limit numbers deferred to load test (`api-contract.md` §6) | Ship conservative defaults in Phases 2–4 (they are security mitigations); Phase 7 tunes, never invents |
| `openapi.yaml` missing blocks frontend work | Phase 1.7 makes it a build artifact — generated, diffed in PR, client regenerated (ADR-007) |
| Phase 3 stalls on upstream timetable | Fixtures + the ACL interface suffice; search is read-only, so no correctness risk from stubbing |

---

## Traceability

| Phase | Architecture | API contract | ADRs |
|---|---|---|---|
| 1 Foundation | §2 containers, §3 components | §1 conventions, §2 errors, §5 lifecycle | 001, 005, 007, 009, 010 |
| 2 Authentication | §1 exchange (JWT + RBAC) | §3.4 identity, §4 role matrix | 006 |
| 3 Search | §4 request flow | §3.1 search | 011 |
| 4 Booking | §5 booking flow | §3.2 booking | 002, 003, 004, 012 |
| 5 Payment | §6 payment flow | §3.3 payment, §3.2 `pay`/`ticket` | 005, 008 |
| 6 Refunds | §6 refund sub-flow | §3.2 `cancel`/`reschedule`, §3.5 admin refund | 008, 012 |
| 7 Optimization | §7 scaling posture | §3.5 dashboard/reports, §6 pending items | 001, 002, 011 |
