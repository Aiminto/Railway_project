# Milestones — Railway Ticket Booking System (MVP)

| Field | Value |
|---|---|
| **Status** | Draft v1.0 — proposed |
| **Date** | 2026-12-11 |
| **Sources** | `docs/product-backlog.md` v1.0 (9 epics · 30 stories · 78 tasks · **349 SP**) · `docs/use-cases.md` v1.0 · `docs/mvp-scope.md` |
| **Persona** | **Solo developer**, full-time, one repository, one deploy target (Vercel) |
| **Total effort** | **349 SP** → **16 working weeks + 2 weeks buffer = 18 calendar weeks (~4 months)** |

> **Backlog caveat — closed 2026-12-11:** `product-backlog.md` now carries full task/subtask depth for **all nine epics** (9 epics · 30 stories · 79 tasks · 175 subtasks · 349 SP), so the M3 entry criterion is **met**. Milestones M3–M6 below were built from the epic summary (SP, dependencies, exit criteria) and `use-cases.md` UC-03…UC-08; wherever a milestone cites story detail, the expanded backlog is now the source of truth.
>
> **Provisional default:** any milestone item whose shape or existence depends on an unresolved open decision (**Q6** `MAX_SEATS_PER_BOOKING`) is **provisional** — it may be planned against, but must not be started until `prd.md` §8 records the decision. *(**Q1** schedule data was resolved 2026-12-12 — operator tooling; its markers are cleared.)*

---

## 1. Milestone map

| # | Milestone | Epics | SP | Weeks | Primary use case | Gate |
|---|---|---|---|---|---|---|
| **M1** | Foundation | EP1 | **39** | 1–3 | — | Schema invariant proven in CI |
| **M2** | Authentication | EP2 | **48** | 4–6 | UC-01, UC-02 | Default-deny + MFA green |
| **M3** | Search | EP3 | **37** | 7–8 | UC-03 | Search ≤ 500 ms p95 |
| **M4** | Booking | EP4 + EP5 | **78** | 9–12 | UC-04, UC-05 | Double-booking proof |
| **M5** | Payments | EP6 + EP7 | **64** | 13–15 | UC-06, UC-07 | Webhook → email end-to-end |
| **M6** | Release | EP8 + EP9 | **83** | 16–18 | UC-08 | Release DoD §7 |
| | | | **349** | | | |

**Critical path:** `M1 → M2 → M4 (US-E1) → M5 (US-F2) → M6`.
**Fast lane:** EP3 (Search) is independent of EP2 once M1 lands — interleave it into weeks 5–6 if auth runs ahead of schedule (backlog §2). EP8 (Operator Management) is parallel to M5 by dependency (needs EP2 + EP5 only).

---

## 2. Execution timeline — solo developer

**Capacity assumption:** one full-time developer · ~4.5 productive days/week · **sustainable 19–20 SP/week** (349 SP ÷ 18 weeks) · 1 review/buffer day per week for CI failures, spec drift, and rework. No parallel lanes — "parallel" in the backlog means *interleaved context switches*, which costs ~10% throughput; that cost is already absorbed in the 2-week buffer.

```mermaid
gantt
    title MVP execution timeline (solo developer, 18 weeks)
    dateFormat  YYYY-MM-DD
    axisFormat  %b %d
    todayMarker off

    section Milestones
    M1 Foundation            :m1, 2026-12-14, 21d
    M2 Authentication        :m2, after m1, 21d
    M3 Search                :m3, after m2, 14d
    M4 Booking               :m4, after m3, 28d
    M5 Payments + Email      :m5, after m4, 21d
    M6 Release               :m6, after m5, 21d
    Buffer / contingency     :buf, after m6, 14d

    section Overlaps
    EP3 prep (backlog expansion) :crit, after m2, 5d
    EP8 start (after M4)         :active, after m4, 14d
```

| Weeks | Milestone | Focus | SP | Weekly target |
|---|---|---|---|---|
| **1–3** | **M1 — Foundation** | Repo, CI, OpenAPI drift gate, schema + `uq_active_seat_claim`, pooled-connection proof, logging/health/alerts | 39 | 13 |
| **4–6** | **M2 — Authentication** | OTP registration, JWT + rotating refresh, default-deny RBAC, MFA | 48 | 16 |
| **5–6** *(overlap)* | *Backlog prep* | Expand EP3–EP9 in `product-backlog.md` to task depth; ~~resolve **Q1** (seed data vs operator tooling)~~ ✅ **done 2026-12-12** | — | 2 |
| **7–8** | **M3 — Search** | Search endpoint, availability count, seat map read, route typeahead, search UI | 37 | 18–19 |
| **9–12** | **M4 — Booking** | Seat map selection, 10-min hold, claims + state machine, PNR, idempotency, expiry | 78 | 19–20 |
| **13–15** | **M5 — Payments** | Stripe port, raw-body webhook, confirmation state, outbox → cron → email pipeline | 64 | 21 *(watch load)* |
| **16–18** | **M6 — Release** | Operator console (schedules, inventory, lookup, audit), security hardening, load/soak, go-live | 83 | 27–28 *(front-loaded; M6 contains P1 slack)* |
| **19–20** | Buffer | Contingency, defect burn-down, production-readiness blockers | — | — |

**Sequencing rules (non-negotiable):**
1. A milestone's **gate** must be green before the next milestone's P0 work starts — except M3, which may start once M1's gate is green (EP3 depends on EP1 only).
2. **P0 items never slip into the buffer.** The buffer absorbs P1 and rework only.
3. Money-path and correctness items (A2.2, US-E1, US-F2) are never descoped, deferred, or "temporarily" worked around (backlog §1.2).
4. `apps/api` integration tests (`V1` race, `V9` idempotency, `RC-03` expiry) are **ported, not discarded** — the port must land in M4, before any deletion (risk **MVP-05**, Blocker).

---

## 3. Milestone 1 — Foundation

**Goal:** Prove the hard parts of the platform before any feature work — a reproducible build, a schema whose correctness-critical constraint is real and tested, a contract-first API pipeline, and an observability baseline. Nothing in M2–M6 is allowed to proceed on an unproven foundation.

**Features:**
- EP1 · Foundation & Platform — **US-A1** Repository, CI, and contract-first pipeline · **US-A2** Database schema and the seat-uniqueness invariant · **US-A3** Observability baseline

**Deliverables:**
- Clean clone → `install` → `build` → `test` green locally and in CI; Node/pnpm pinned via `packageManager`; lint + typecheck + unit jobs fail on red.
- Feature-flag configuration live (NFR-25) — a flag toggles a stubbed behaviour without redeploy.
- `api/openapi.yaml` covering every MVP endpoint, with a **spec-drift gate** that fails CI on an uncommitted diff; generated typed client compiled into the app; hand-written fetch wrappers lint-forbidden (ADR-007).
- Standard response envelope + `400 VALIDATION_FAILED` with `details[]{field,issue}`; `X-Correlation-Id` generated/echoed; no stack trace or SQLSTATE ever leaks.
- Migration applying to an **empty** database, no-op on re-run (checksum-asserted): users, refresh_sessions, schedules, seat_maps, seat_claims, bookings, booking_passengers, payments, outbox_messages, audit_logs; enums limited to `PENDING/CONFIRMED/COMPLETED/EXPIRED` (no `CANCELLED`).
- `uq_active_seat_claim (schedule_id, journey_date, carriage, seat_no) WHERE status='ACTIVE'` present **byte-for-byte**, `travel_class` not in the key, plus a proof test asserting `23505` on a duplicate `ACTIVE` claim.
- Least-privilege app role (cannot `DELETE FROM seat_claims`, cannot `UPDATE audit_logs`); statement 5 s / lock 2 s / idle 5 s timeouts verified **through the pooled connection**; 50 sequential cold invocations exhaust zero connections (**MVP-01 evidence**).
- JSON structured logs with token/PNR/email redaction fixtures; correlation ID on every line of a request; health endpoint + external synthetic check; internal-only metrics endpoint; alert rules for booking errors, webhook failures, and outbox backlog — each proven to fire.

**Risks:**

| # | Risk | Sev | Mitigation |
|---|---|---|---|
| **MVP-01** | Un-pooled serverless connections exhaust `max_connection`s within minutes — the #1 failure mode of this architecture | **Blocker** | A2.3.3 is a gate item: pooled string validated with 50 cold invocations *before* feature work |
| **SEC-01** | `.env.example` JWT secret passes validation | **Blocker** | Startup refuses known-placeholder secrets; fail fast at boot |
| — | Spec drift becomes habitual while no endpoints exist yet | High | Drift gate lands in week 2, not at the end — discipline before code |
| — | Migrating an existing schema twice (port `0001`–`0003` minus cut columns) | Medium | Port once in M1; `0002_uq_active_seat_claim` carried over byte-for-byte |
| — | Solo-dev context switching between infra and domain work | Medium | Weeks 1–3 are infra-only; no feature branches opened |

**Definition of Done:**
- [ ] Clean clone → install → build → test green locally **and** in CI (evidence: CI run link)
- [ ] Schema applies to an empty database; re-run is a no-op (checksum)
- [ ] `uq_active_seat_claim` exists as a database object and the duplicate-`ACTIVE`-claim test asserts `23505`
- [ ] Every MVP endpoint exists in `api/openapi.yaml`; a deliberate spec drift fails CI
- [ ] App role denied on `seat_claims` DELETE and `audit_logs` UPDATE; timeouts verified on the pooled connection
- [ ] 50 sequential cold invocations exhaust zero connections (MVP-01 disproven)
- [ ] Observability baseline live: correlation ID end-to-end, redaction fixtures green, health check + alert rules deployed, each alert proven to fire in a synthetic failure
- [ ] All UC-01…UC-08 endpoints covered by the contract; typed client compiles; no hand-written fetch wrapper

---

## 4. Milestone 2 — Authentication

**Goal:** Every later milestone trusts this one. Deliver accounts (UC-01) and sessions (UC-02) that are safe by default: short-lived tokens, rotating refresh with replay detection, mandatory MFA for privileged roles, and authorization that **fails closed**.

**Features:**
- EP2 · Accounts & Authentication — **US-B1** Register with OTP · **US-B2** Sign in with short-lived JWT and rotating refresh · **US-B3** Role-based access control and MFA

**Deliverables:**
- `POST /auth/register`: pending account + hashed, expiring OTP; activation sets `email_verified_at` and role `PASSENGER`; registration issues **no** session token; OTP-service outage leaves no sign-in-able account.
- Anti-enumeration: identical body and timing class for existing vs new identifiers; rate limit → `429` with zero calls to the OTP provider.
- Registration UI: two-step form with resend cooldown, Playwright-covered; server field errors rendered inline from `details[]`.
- `POST /auth/login`: argon2id verification with timing-equivalent responses for wrong password vs unknown user; access TTL 10 min; `__Host-` + `Secure; HttpOnly; SameSite=Strict` refresh cookie; role claim embedded; login body never contains a refresh token.
- Refresh rotation with **reuse detection**: replaying a rotated token revokes the entire session family → `401` + security event; logout revokes server-side; concurrent sessions independently revocable; silent refresh collapses 5 concurrent `401`s into exactly one refresh call.
- Default-deny guard chain (auth → role → ownership) with a public-route allowlist (register, login, refresh, search, suggest, webhook); **CI fails if any non-public route lacks a guard**; ownership predicate yields `404`, never `403` (INV-G04).
- Executable role matrix: every route × role → expected status, encoded as table tests from `api-contract.md` §4; unknown role → `401/403`, no session.
- TOTP MFA (QR enrolment) gating `OPERATOR`/`ADMIN`: no token without a valid code; uniform error with no oracle; every privileged sign-in writes an audit row (BR-33).

**Risks:**

| # | Risk | Sev | Mitigation |
|---|---|---|---|
| **SEC-02** | Auth fails open for unknown roles | **Blocker** | B3.2.2 test is a gate item; fabricated role claim must be denied |
| **SEC-03** | On Vercel every route handler is public unless middleware protects it — opt-in auth becomes the default exposure | **Blocker** | Default-deny lands *before* any feature route in M3+; CI guard-coverage check prevents regression |
| **SEC-04** | No auth module exists yet — scope creep from profile/saved-passenger features | High | Cut to UC-01/UC-02 only; profile management stays out until after M6 |
| — | OTP provider chosen late (email provider Q4 unresolved) | Medium | Abstract OTP behind a port in B1.1.2; swap cost stays in one file |
| — | Refresh-token design churn (cookie vs header) | Medium | ADR-006 accepted; any change requires a superseding ADR, not an inline edit |
| — | MFA friction mis-tuned → operator lockout during M6 console testing | Low | Test codes + documented reset path before M6 |

**Definition of Done:**
- [ ] All five UC-01 Gherkin ACs pass as automated tests
- [ ] All six UC-02 Gherkin ACs pass as automated tests
- [ ] No half-activated account exists when OTP delivery fails (simulated outage test)
- [ ] `OPERATOR`/`ADMIN` cannot be created through the public endpoint → `403`
- [ ] Refresh cookie attribute test passes; login body contains no refresh token
- [ ] Replaying a rotated refresh token revokes the whole session family → `401`, security event emitted
- [ ] Unknown/missing role denied by default — fail-closed test green; CI fails when an unguarded route is added
- [ ] Role-matrix table test (every route × role → status) green in CI
- [ ] No token issued for `OPERATOR`/`ADMIN` without a valid MFA code
- [ ] Every privileged sign-in writes an append-only audit row
- [ ] Spec regenerated (ADR-007); UC-01/UC-02 acceptance criteria all green

---

## 5. Milestone 3 — Search

**Goal:** The first user-visible value: a guest can find a train and see honest availability — with no login wall, sub-500 ms latency, and a seat count that never contradicts the booking transaction.

**Features:**
- EP3 · Search & Discovery — **US-C1…C4** (search endpoint, availability, fare display, results UI) *(stories to be expanded from the backlog summary row)*

**Deliverables:**
- `POST /search` by origin, destination, date (±3-day flexible option), passenger count — **no class field** (reduced MVP); results sortable by departure time, duration, fare, with sort persisted in the URL.
- Remaining-seat count as a direct count over ≤ 100 seats (no `inventory` join complexity); flat fare as integer minor units (INV-M01).
- `GET /trains/{scheduleId}/availability` with a 15 s cache **hint** and `GET /routes/suggest` typeahead.
- `GET /trains/{scheduleId}` returning the seat map (carriage + seat number, no class dimension) for M4.
- Search UI: results page, empty state with alternate dates, sold-out marking, unauthenticated access with no login prompt (US-01).
- Schedule/seat data available for testing — **Q1 ✅ resolved 2026-12-12**: the **seed script is a development/test fixture** (shipped in S3, M2→M3), and **operator tooling (US-H1, FR-37) is the data strategy**, landing in M6 on the critical path. No first slice of EP8 is pulled forward — see §Risk below.
- Performance evidence: search p95 ≤ 500 ms (NFR-01) under the agreed test load; search still available when payments subsystem is down (NFR-08).

**Risks:**

| # | Risk | Sev | Mitigation |
|---|---|---|---|
| **Q1** ✅ | ~~Schedule/train management missing from scope — the system is unbookable without data~~ | **Closed 2026-12-12** | **Resolved toward operator tooling (FR-37 · US-H1 · P0 · M6, on the critical path).** The S3 seed script is a **development/test fixture**, not the data strategy. **This supersedes the original mitigation** — *"pull the schedule-creation slice of EP8 forward into M3"*: §1.5's WIP limit and "finish a story end-to-end before starting the next" make a S5→S8 split of US-H1 worse than the load it relieves (H1.1's endpoints would sit idle three sprints waiting on H1.2's console UI), nothing in S4–S7 needs operator tooling because the S3 fixture serves EP3–EP7, and S8's 43 SP is already covered by the S10 buffer that follows it. |
| — | ~~Backlog for EP3–EP9 lacked task detail — M3 could not be planned at task depth~~ | **Closed 2026-12-11** | Entry criterion met early: all 9 epics expanded to task/subtask depth in `product-backlog.md` |
| — | Stale availability shown as free (BR-17 violation) | High | Availability is a hint only; M4's claim transaction re-verifies — stated as an invariant, tested in M4 |
| — | Cache introduced early becomes a correctness crutch (ADR-002) | Medium | Cache optional at ≤100 seats; test with cache flushed/disabled |
| — | Scope creep: seat classes, fare types, promos re-entering via "small" requests | Medium | `use-cases.md` scope wins (backlog §1.1); any addition needs a backlog re-estimate |

**Definition of Done:**
- [ ] All UC-03 Gherkin ACs green, including the no-login and cache-disabled cases
- [ ] Search p95 ≤ 500 ms recorded against the test dataset (evidence attached)
- [ ] Empty state suggests alternate dates; sold-out runs are marked and unbookable
- [ ] Seat map endpoint returns carriage/seat structure with no `travel_class` reference anywhere in the payload
- [x] Q1 resolved and reflected in `mvp-scope.md` / backlog — ✅ **done 2026-12-12** (operator tooling; seed reframed as fixture)
- [ ] EP3 backlog expanded to task/subtask depth; spec regenerated (ADR-007)
- [ ] `apps/api` integration suite still green (no regressions from M1/M2 merges)

---

## 6. Milestone 4 — Booking

**Goal:** Deliver the product's core guarantee end-to-end — seat selection, a 10-minute hold, and a `PENDING` booking with a PNR, where **double booking is impossible because the database says so**. This is the highest-risk, highest-value milestone.

**Features:**
- EP4 · Seat Selection — **US-D1…D3** (seat map, explicit/auto selection, hold + expiry)
- EP5 · Booking — **US-E1…E4** (create booking + PNR, concurrency/idempotency, state machine, expiry)

**Deliverables:**
- Seat map UI: occupied seats visually distinct and unselectable; explicit selection or auto-assignment (carriage → seat number order); "no longer available" recovery with refreshed map on `409 SEAT_UNAVAILABLE` (BR-18).
- Visible 10-minute countdown; hold expiry releases claims (`ACTIVE → RELEASED`, soft — ADR-003) and the seat returns to free; hold never extends after payment submission (INV-B05).
- `POST /bookings`: single transaction = booking `PENDING` + `ACTIVE` claims + outbox row (INV-G01); unique human-readable PNR; `MAX_SEATS_PER_BOOKING` guard before any insert; network I/O strictly after commit (INV-G02).
- Concurrency proof: `23505 → 409 SEAT_UNAVAILABLE`, **never retried server-side** (ADR-004); no partial booking, no orphaned claim after any failure.
- Idempotency: same `Idempotency-Key` + payload → original booking; different payload → `409 IDEMPOTENCY_KEY_REUSED`; `uq_bookings_idem` authoritative.
- Ownership: cross-account read → `404`, never `403` (INV-G04).
- Expiry: lazy read-time expiry as primary mechanism + Vercel Cron backstop flipping rows (BR-13); `RC-12` — expiry and "today" computed on the **database clock**.
- Ported integration suite: `V1` race, `V9` idempotency, `RC-03` expiry from `apps/api` — **before** any deletion (risk **MVP-05**, Blocker).

**Risks:**

| # | Risk | Sev | Mitigation |
|---|---|---|---|
| **MVP-05** | Deleting `apps/api` before porting the integration suite destroys the only proof of the no-double-booking guarantee | **Blocker (process)** | Port `V1`/`V9`/`RC-03` as an entry criterion of M4's DoD; deletion gated on green |
| **MVP-02** | Vercel Cron minimum interval may exceed the 10-minute hold window | **Critical** | Verify cron granularity in week 9; lazy expiry is primary and needs no scheduler — cron is only the backstop |
| **MVP-03** | Function/DB region mismatch adds latency to every booking transaction | High | Pin regions together before load testing; measure commit latency in M4 |
| **MVP-04** | In-memory state (rate limit, idempotency, cache) silently resets per invocation | High | No correctness may depend on in-memory state; `uq_bookings_idem` is authoritative |
| — | The 10-minute hold vs. payment timing (M5) misaligned — seats released mid-payment | High | INV-B05: `expires_at` set at creation, never extended; test the boundary |
| — | Unbounded booking size as a DoS vector (`INSERT ... VALUES` list) | High · **⏳ Q6 PROVISIONAL** | `MAX_SEATS_PER_BOOKING` guard (Q6) enforced before insert; value agreed in M4 week 1 |
| — | Largest milestone (78 SP) for a solo dev — fatigue-driven shortcuts on the invariant | Medium | Invariant tests are non-negotiable gate items; buffer reserved for this milestone |

**Definition of Done:**
- [ ] All UC-04 and UC-05 Gherkin ACs green as automated tests
- [ ] Two concurrent bookings for the same seat → exactly one succeeds, loser gets `409 SEAT_UNAVAILABLE`, zero partial rows (race test evidence)
- [ ] Constraint proof re-run in CI: duplicate `ACTIVE` claim → `23505` (not application logic)
- [ ] Idempotent replay returns the original booking; key reuse with different payload → `409`
- [ ] Hold expiry: seat returns to free within one cron tick; lazy expiry works with cron disabled
- [ ] Ownership violation → `404` (never `403`) proven by test
- [ ] Ported `V1` / `V9` / `RC-03` integration tests green against the new codebase
- [ ] `apps/api` retained until the port is green; deletion only after M6 go/no-go
- [ ] Spec regenerated (ADR-007); no endpoint drifted from `api/openapi.yaml`

---

## 7. Milestone 5 — Payments

**Goal:** Turn a `PENDING` booking into a `CONFIRMED` one using only a **verified webhook**, then deliver the confirmation email from the same transaction's outbox — money and mail both safe under retry, replay, and failure.

**Features:**
- EP6 · Payment — **US-F1…F3** (provider integration, webhook confirmation, failure/timeout recovery)
- EP7 · Email Confirmation — **US-G1…G2** (outbox dispatch, delivery reliability)

**Deliverables:**
- Single payment provider behind the payment port/adapter (ADR-008; **Q3** to confirm Stripe); card + one wallet path (FR-11 reduced).
- `POST /bookings/{pnr}/pay` authorizing via the gateway; booking stays `PENDING` until the webhook — **never** on a client-reported result (BR-19).
- `POST /payments/webhook` reading the **raw body** (`await req.text()`) before signature verification; deduplication on provider event id; duplicate delivery → one confirmation, one outbox message.
- Money safety: derived idempotency key per operation (INV-M03), integer minor units only (INV-M01), no DB transaction open while awaiting the gateway (BR-23), `total_amount` frozen at `CONFIRMED` (INV-B04).
- Failure handling: declined card leaves the booking `PENDING` with seats held (BR-22) and retry offered inside the hold window; webhook for an `EXPIRED` booking → confirmation rejected + automatic return of captured money (BR-15).
- Email pipeline: outbox row committed in-transaction (INV-G01) → Vercel Cron with `FOR UPDATE SKIP LOCKED LIMIT n` → Resend (**Q4**) → `processed_at`, `attempts`, `last_error`; backlog alert when the oldest unprocessed row exceeds the threshold (PRR-01 converted into the pipeline).
- Confirmation email content: PNR, journey, seats, amount paid; delivery failure never affects booking state (database is the source of truth).
- Payment evidence: ≥ 98% payment success in test transactions (G5); payment → confirmation ≤ 3 s p95 (NFR-02) where the provider permits.

**Risks:**

| # | Risk | Sev | Mitigation |
|---|---|---|---|
| **Q3 / Q4** | Payment and email providers unconfirmed (Stripe / Resend assumed) | High | Confirm before week 13; both sit behind ports — swapping costs one adapter each |
| — | Webhook signature bug = forged confirmations (money-path integrity) | **Critical** | Raw-body read before verification; signature test with a forged payload must fail; replay test required |
| — | Serverless Cron granularity vs email latency expectations | High | Outbox backlog alert is a gate item; latency measured, not assumed |
| — | Double charge on client retry under flaky network | High | INV-M03 proven by test: same key → one charge (backlog US-F2) |
| — | Money as floats creeping into provider mapping code | High | INV-M01 integer-only assertion in tests; provider amounts mapped explicitly |
| — | Email deliverability (domain auth, spam) discovered late | Medium | Configure sending domain in week 13, not at release |
| — | M5 carries 64 SP at a 21 SP/week target — the densest sustained stretch | Medium | Scope check mid-milestone; P1 items (e.g. wallet path) drop before any P0 |

**Definition of Done:**
- [ ] All UC-06 Gherkin ACs green: verified webhook → `CONFIRMED`; duplicate webhook → single effect; declined card → booking stays `PENDING`; expired-booking webhook → rejected + auto-return; same key → one charge
- [ ] All UC-07 Gherkin ACs green: outbox row in-transaction; cron sets `processed_at`; provider failure → retry with `attempts`/`last_error`; rollback → no email; backlog alert fires
- [ ] Forged/invalid webhook signature rejected (negative test evidence)
- [ ] No database transaction observed open during a gateway call (asserted in test)
- [ ] Payment success rate and p95 latency recorded against the test suite
- [ ] Sending domain authenticated; a real confirmation email received end-to-end from a deployed environment
- [ ] Spec regenerated (ADR-007); webhook route present in `api/openapi.yaml` and in the public-route allowlist

---

## 8. Milestone 6 — Release

**Goal:** Give operators their console, close the last production-readiness blockers, and ship — with a go/no-go decision backed by evidence, not optimism.

**Features:**
- EP8 · Operator Management — **US-H1…H4** (train/schedule CRUD, seat map + inventory, booking lookup, audit log)
- EP9 · Release Readiness — **US-I1…I4** (security hardening, performance/soak, deployment + runbooks, go-live checklist)

**Deliverables:**
- Operator console behind MFA: create/update trains and schedules, define seat maps (≤ 100 seats), adjust capacity (`PUT /admin/inventory/{scheduleId}`) with the **BR-16 floor** (never below active claims, message states the count).
- Booking lookup by PNR, passenger name, or payment reference; reads scoped per the role matrix.
- Append-only audit log for every privileged mutation (INV-G03); no update/delete path exists — proven by the denied-UPDATE test from M1.
- Default-deny re-verified end-to-end in the deployed environment: `PASSENGER` → `403` on `/admin/*`; MFA-less operator → no privileged session.
- Security hardening: TLS 1.3 / AES-256 at rest confirmed, rate limiting on public endpoints (Upstash/Vercel KV — in-memory limiter cut), OWASP Top 10 pass, `SEC-01` closed (no placeholder secrets in any environment).
- Performance/soak: search and booking under the agreed concurrency target; no connection exhaustion (MVP-01 re-checked in production topology); region alignment re-measured (MVP-03).
- Operations: production database with tested restore (**PRD-01**), backup tier verified, alert routing live, runbook for outbox backlog / webhook failure / connection exhaustion.
- Release gates: `mvp-scope.md` blockers triaged (**6 remaining, all launch-blocking** — PRR-01, SEC-01…04, PRD-01), production-readiness doc re-scored, feature flags for progressive rollout (NFR-25).
- Go/no-go review with evidence links for every Release DoD item.

**Risks:**

| # | Risk | Sev | Mitigation |
|---|---|---|---|
| **SEC-02 / SEC-03** | Default-deny regressions surface only in the deployed topology | **Blocker** | Re-run the role-matrix suite against staging in week 16; middleware is the only auth surface |
| **PRD-01** | No backups / untested restore | **Blocker** | Verify managed provider backup tier and **actually restore** into a scratch DB before go-live |
| **PRR-01** | Outbox never consumed in production (cron not firing) | **Blocker** | Synthetic end-to-end: book → email received; backlog alert armed |
| **Q2** | Operator cancels a train with confirmed bookings and no `CANCELLED` state exists | Critical (open) | Decide before week 16: minimal handling (documented manual procedure) or a scoped state addition requiring an ADR amendment |
| — | **MVP-02** cron granularity vs 10-minute hold, unverified in production | High | Production verification in week 16; lazy expiry already makes correctness independent of cron |
| — | Solo developer at week 16 — release pressure cutting DoD corners | High | Go/no-go is binary; the 2-week buffer exists precisely for this |
| — | `apps/api` deleted too early (MVP-05) | High | Deletion only after M6 go/no-go; integration suite ported and green since M4 |
| — | Scope pressure to add cancellation/refunds before launch | Medium | `use-cases.md` excludes them; adding requires backlog + PRD re-baseline, not a hotfix |

**Definition of Done:**
- [ ] All UC-08 Gherkin ACs green: schedule change searchable immediately + audit row; capacity below active claims rejected; `PASSENGER` on `/admin/*` → `403`; MFA-less operator denied
- [ ] Role-matrix suite green against the **deployed** staging environment
- [ ] Production restore tested end-to-end with evidence (PRD-01 closed)
- [ ] Synthetic check: register → search → book → pay (test mode) → `CONFIRMED` → confirmation email received
- [ ] Outbox backlog, webhook-failure, and booking-error alerts each fire in a synthetic failure
- [ ] Load evidence recorded: no connection exhaustion, region-aligned latency, search p95 ≤ 500 ms
- [ ] All six `mvp-scope.md` blockers closed or explicitly waived with sign-off
- [ ] Runbook published for the three critical failure modes; on-call contact and rollback path documented
- [ ] `apps/api` retirement decision recorded (retain until suite port is proven in production traffic)
- [ ] Release DoD (`product-backlog.md` §7) fully green; go/no-go signed

---

## 9. Cross-milestone risks (register)

| # | Risk | Sev | Owner milestone |
|---|---|---|---|
| **MVP-01** | Un-pooled Postgres connections exhaust `max_connections` | Blocker | M1 (prove), M6 (re-verify) |
| **MVP-02** | Vercel Cron granularity vs booking hold window | Critical | M4 (design), M6 (verify) |
| **MVP-03** | Function/DB region mismatch latency | High | M4, M6 |
| **MVP-04** | In-memory state resets per serverless invocation | High | M2, M4, M5 |
| **MVP-05** | `apps/api` deleted before integration suite is ported | Blocker (process) | M4 (port), M6 (delete decision) |
| **SEC-01…04** | Secrets, fail-open roles, opt-in auth, missing auth module | Blockers | M1, M2, M6 |
| **PRR-01** | Outbox never consumed | Blocker | M5 (build), M6 (prove) |
| **PRD-01** | No backups / untested restore | Blocker | M6 |
| **Q1**–Q5 | Open decisions: ~~schedule data~~ **(Q1 ✅ closed 2026-12-12)**, cancelled trains, providers | Critical/High | Q2 → M6 entry; Q3/Q4 → M5 entry; Q5 → M1 |
| **BACKLOG-01** | ~~EP3–EP9 task detail was an unexpanded placeholder~~ **Resolved 2026-12-11** | **Closed** | All 9 epics expanded to task/subtask depth in `product-backlog.md` — M3 entry criterion met |
| **CAP-01** | Solo-dev throughput variance (~19 SP/week sustained) | Medium | 2-week buffer; P1 items yield first |

---

## 10. Milestone gate checklist (summary)

| Gate | Must be true to exit |
|---|---|
| **G1 → M2** | CI green from a clean clone; schema + `uq_active_seat_claim` proven; spec-drift gate enforced; pooled-connection evidence attached |
| **G2 → M3** | UC-01/UC-02 ACs green; default-deny + role matrix in CI; MFA blocks privileged login without a code |
| **G3 → M4** | Backlog EP3–EP9 expanded; **Q1 resolved ✅**; search p95 ≤ 500 ms with evidence |
| **G4 → M5** | Double-booking race proof green; idempotency proof green; ported `V1`/`V9`/`RC-03` suite green |
| **G5 → M6** | Webhook signature + duplicate-delivery tests green; end-to-end confirmation email received from a deployed environment |
| **G6 → Go-live** | UC-08 ACs green in staging; production restore tested; all six `mvp-scope.md` blockers closed/waived; synthetic book→email path green; Release DoD signed |
