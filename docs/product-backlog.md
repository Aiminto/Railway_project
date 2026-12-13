# Product Backlog — Railway Ticket Booking System (MVP)

| Field | Value |
|---|---|
| **Status** | Draft v1.0 — for refinement |
| **Date** | 2026-12-11 |
| **Sources** | `docs/prd.md` v2.0 · `docs/use-cases.md` v2.0 · `docs/user-stories.md` v2.0 · `docs/mvp-scope.md` constraints |
| **Scope** | **MVP only** — 9 epics · 30 stories · 79 tasks · 175 subtasks · **349 SP** |
| **Hierarchy** | Epic → User Story → Task → Subtask |

---

## 1. How to read this backlog

### 1.1 Scope precedence

`prd.md` v2.0 and `use-cases.md` v2.0 both define the reduced MVP (UC-01…UC-08) and agree on exclusions: cancellation · user-initiated refunds · waitlist · reschedule · fare rules & promos · seat classes · fare types · dashboard/reports. Items deferred from PRD v1.0 are recorded in `prd.md` §6.2 and restated in §6 below so nothing is lost silently.

### 1.2 Priority

| Pri | Meaning | Rule |
|---|---|---|
| **P0** | Launch-blocking | Cannot slip or be descoped. Every correctness, security, and money-path item. |
| **P1** | Important quality/operability | Has a workaround; may slip one sprint without blocking release. |
| **P2** | Gated | **Do not start until the trigger fires.** Building early is waste. |

**Provisional marker — `⏳` (none in use as of 2026-12-12).** A task whose *shape or existence* depends on an unresolved open decision (`prd.md` §8) is marked **provisional by default**. A provisional task may be estimated and scheduled, but **must not be started** until its decision is recorded. **No task in this backlog is provisional now** — Q1 resolved toward operator tooling and Q6 at its default of 9, both on 2026-12-12 (see §6.2).

### 1.3 Estimate

- Fibonacci: `1 · 2 · 3 · 5 · 8 · 13` SP.
- **Task SP = Σ subtask SP · Story SP = Σ task SP · Epic SP = Σ story SP.** All roll-ups are arithmetic, not judgment.
- Indicative only: 349 SP ≈ 10 sprints at the 36 SP/sprint team capacity in `sprint-plan.md` §1.1. **This backlog is not a schedule.**

### 1.4 Definition of Done (tiers)

**Item DoD** is written inline for every story, task, and subtask. Each line is *binary and checkable* — a test that passes, a constraint proven to exist, a metric asserted. "Done" = merged to `main` with CI green.

- **Story DoD** = all its tasks merged + every applicable `use-cases.md` acceptance criterion green + spec regenerated (ADR-007).
- **Epic DoD** = all stories done + the epic exit criteria below.
- **Release DoD** = §7, once, before production.

Dependencies reference task IDs (`A2.1`) or story IDs (`US-C1`); `—` means none. A story whose dependencies are unmet is **not ready** — split it, don't start it.

---

## 2. Epic summary

| Epic | Pri | Stories | Tasks | P0 SP | P1 SP | P2 SP | Total SP | Depends on |
|---|---|---|---|---|---|---|---|---|
| **EP1** Foundation & Platform | P0 | 3 | 8 | 39 | — | — | **39** | — |
| **EP2** Accounts & Authentication | P0 | 3 | 12 | 48 | — | — | **48** | EP1 |
| **EP3** Search & Discovery | P0 | 4 | 9 | 32 | — | 5 | **37** | EP1 · schedule data (Q1 ✅) |
| **EP4** Seat Selection | P0 | 3 | 6 | 24 | — | 3 | **27** | EP3 |
| **EP5** Booking | P0 | 4 | 10 | 51 | — | — | **51** | EP1 · EP2 · EP3 |
| **EP6** Payment | P0 | 3 | 9 | 43 | — | — | **43** | EP5 |
| **EP7** Email Confirmation | P0 | 2 | 5 | 21 | — | — | **21** | EP5 · EP1 |
| **EP8** Operator Management | P0 | 4 | 10 | 43 | — | — | **43** | EP2 · EP5 |
| **EP9** Release Readiness | P0 | 4 | 10 | 37 | 3 | — | **40** | EP1–EP8 |
| | | **30** | **79** | **338** | **3** | **8** | **349** | |

**Critical path:** `EP1 → EP2 → EP5 (US-E1) → EP6 (US-F2) → EP7 → EP9`.
EP3 can run in parallel with EP2 once EP1 lands; EP8 is parallel to EP6/EP7.

---

## 3. Epics, stories, tasks, subtasks

### EP1 · Foundation & Platform

**Priority:** P0 · **Estimate:** 39 SP · **Dependencies:** — (first epic)
**Definition of Done (exit criteria):**
- [ ] Clean clone → install → build → test green locally and in CI
- [ ] Schema applies to an empty database; `uq_active_seat_claim` exists and is proven by test
- [ ] Every MVP endpoint exists in `api/openapi.yaml`; drift fails CI
- [ ] Observability baseline live: correlation IDs, redaction, health check, alert rules

---

#### US-A1 · Repository, CI, and contract-first pipeline

**Priority:** P0 · **Estimate:** 13 SP · **Dependencies:** — · **Covers:** PRD §6 Foundation, ADR-007, NFR-25
**Definition of Done:**
- [ ] `build` + lint + typecheck + unit run on every PR and fail when red
- [ ] A DTO change without a spec diff fails CI; generated client compiles into the app
- [ ] Every API response uses the standard envelope and carries `X-Correlation-Id`

**Tasks:**

- **A1.1** Application scaffold and CI pipeline — **P0 · 5 SP · Dep:** —
  - **DoD:** clean clone → install → build → test green; runtime pinned via `packageManager`.
  - **A1.1.1** Initialize repository, toolchain, and pinned Node/pnpm — **P0 · 2 SP · Dep:** — · **DoD:** `install` + `build` reproduce from a clean clone; versions pinned.
  - **A1.1.2** Lint, typecheck, and unit-test jobs in CI — **P0 · 2 SP · Dep:** A1.1.1 · **DoD:** CI fails on a deliberately broken lint rule (link the run as evidence).
  - **A1.1.3** Feature-flag configuration (NFR-25) — **P1 · 1 SP · Dep:** A1.1.1 · **DoD:** a flag toggles a stubbed behaviour in a test without a redeploy.
- **A1.2** OpenAPI contract and drift gate — **P0 · 5 SP · Dep:** A1.1
  - **DoD:** spec is the single source of truth (ADR-007); drift check is required for merge.
  - **A1.2.1** Author `api/openapi.yaml` for all MVP endpoints — **P0 · 3 SP · Dep:** A1.1 · **DoD:** every endpoint in §5 traceability has a path + schema; validates against the spec linter.
  - **A1.2.2** Spec-drift check job — **P0 · 1 SP · Dep:** A1.2.1 · **DoD:** any uncommitted spec diff exits non-zero in CI.
  - **A1.2.3** Generate typed client consumed by the web app — **P0 · 1 SP · Dep:** A1.2.1 · **DoD:** generated client typechecks; hand-written fetch wrappers are lint-forbidden.
- **A1.3** HTTP conventions: envelope, errors, correlation — **P0 · 3 SP · Dep:** A1.1
  - **DoD:** uniform success/error shape; no stack trace or SQLSTATE ever leaks.
  - **A1.3.1** Response envelope + validation error model — **P0 · 2 SP · Dep:** A1.1 · **DoD:** invalid body → `400 VALIDATION_FAILED` with `details[]{field,issue}`; snapshot test proves no internals leak.
  - **A1.3.2** `X-Correlation-Id` generation and echo — **P0 · 1 SP · Dep:** A1.3.1 · **DoD:** generated when absent, echoed when present, present on error responses.

#### US-A2 · Database schema and the seat-uniqueness invariant

**Priority:** P0 · **Estimate:** 18 SP · **Dependencies:** A1.1 · **Covers:** PRD §6 Foundation, NFR-09/10/11, ADR-003
**Definition of Done:**
- [ ] Migration applies clean to an empty DB and is a no-op on re-run
- [ ] `uq_active_seat_claim` exists as a database object; inserting a second `ACTIVE` claim for one seat fails with `23505`
- [ ] App role cannot delete/modify audit rows; timeouts verified **on the pooled connection**
- [ ] Booking states limited to `PENDING → CONFIRMED → COMPLETED` plus `EXPIRED`

**Tasks:**

- **A2.1** Core schema migration — **P0 · 8 SP · Dep:** A1.1
  - **DoD:** all MVP tables present on re-run; constraints asserted by tests.
  - **A2.1.1** Tables: users, refresh_sessions, schedules, seat_maps, seat_claims, bookings, booking_passengers, payments, outbox_messages, audit_logs — **P0 · 3 SP · Dep:** A1.1 · **DoD:** each table exists on an empty DB; FKs asserted by test.
  - **A2.1.2** Enums + booking status machine — **P0 · 2 SP · Dep:** A2.1.1 · **DoD:** statuses limited to `PENDING/CONFIRMED/COMPLETED/EXPIRED`; no `CANCELLED` (mvp-scope §3.2); illegal transitions rejected at DB level.
  - **A2.1.3** Uniqueness: PNR, idempotency key, seat identity — **P0 · 2 SP · Dep:** A2.1.1 · **DoD:** duplicate PNR / duplicate `Idempotency-Key` insert fails with `23505`.
  - **A2.1.4** Idempotent migration tooling — **P0 · 1 SP · Dep:** A2.1.1 · **DoD:** re-running the migration changes nothing (asserted by checksum).
- **A2.2** Partial unique index — the double-booking guarantee — **P0 · 5 SP · Dep:** A2.1
  - **DoD:** correctness lives in the database, not application logic (NFR-09).
  - **A2.2.1** `uq_active_seat_claim (schedule_id, journey_date, carriage, seat_no) WHERE status='ACTIVE'` — **P0 · 3 SP · Dep:** A2.1 · **DoD:** index exists verbatim (byte-for-byte carry-over from `0002`); `travel_class` **not** in the key.
  - **A2.2.2** Constraint proof test — **P0 · 2 SP · Dep:** A2.2.1 · **DoD:** a test inserts two `ACTIVE` claims for one seat and asserts `23505`.
- **A2.3** Database roles, timeouts, pooling — **P0 · 5 SP · Dep:** A2.1
  - **DoD:** the #1 serverless failure mode (MVP-01) is disproven before any feature work.
  - **A2.3.1** Least-privilege app role — **P0 · 2 SP · Dep:** A2.1 · **DoD:** `DELETE FROM seat_claims` and `UPDATE audit_logs` denied as the app role.
  - **A2.3.2** Statement/lock/idle-in-transaction timeouts — **P0 · 2 SP · Dep:** A2.1 · **DoD:** defaults set and verified through the pooler (statement 5s, lock 2s, idle 5s).
  - **A2.3.3** Pooled connection string validated — **P0 · 1 SP · Dep:** A2.1 · **DoD:** 50 sequential cold invocations exhaust zero connections (MVP-01 evidence).

#### US-A3 · Observability baseline

**Priority:** P0 · **Estimate:** 8 SP · **Dependencies:** A1.3 · **Covers:** NFR-23/24
**Definition of Done:**
- [ ] One correlation ID traces a request end-to-end in the logs
- [ ] Log fixtures prove token/PNR/email are redacted
- [ ] Health check + alert rules deployed; alert proven to fire in a synthetic failure

**Tasks:**

- **A3.1** Structured logging with redaction — **P0 · 3 SP · Dep:** A1.3
  - **DoD:** JSON logs only; secrets never reach the log sink.
  - **A3.1.1** JSON logs + redaction of token/PNR/email — **P0 · 2 SP · Dep:** A1.3 · **DoD:** fixture test asserts the three patterns are redacted.
  - **A3.1.2** Correlation ID propagation — **P0 · 1 SP · Dep:** A3.1.1 · **DoD:** one ID appears on every log line for a single request.
- **A3.2** Health checks and alerting — **P0 · 5 SP · Dep:** A3.1
  - **DoD:** no orchestrator exists, so health is proven externally (mvp-scope §4.3).
  - **A3.2.1** Health endpoint + external synthetic check — **P0 · 2 SP · Dep:** A3.1 · **DoD:** synthetic monitor hits the endpoint; failure raises a page.
  - **A3.2.2** Metrics endpoint (internal only) — **P0 · 2 SP · Dep:** A3.1 · **DoD:** endpoint not reachable from the public port (asserted).
  - **A3.2.3** Alert rules on critical failures — **P0 · 1 SP · Dep:** A3.2.1 · **DoD:** rules exist for booking errors, webhook failures, and outbox backlog; each fires in a test.

### EP2 · Accounts & Authentication

**Priority:** P0 · **Estimate:** 48 SP · **Dependencies:** EP1
**Definition of Done (exit criteria):**
- [ ] UC-01 and UC-02 acceptance criteria green as automated tests
- [ ] Default-deny authorization proven for unknown roles; role-matrix table test green
- [ ] MFA enforced for `OPERATOR`/`ADMIN`; no token issued without a valid second factor
- [ ] Refresh-token replay revokes the whole session family

---

#### US-B1 · Register with OTP

**Priority:** P0 · **Estimate:** 16 SP · **Dependencies:** A2.1 (users table), A1.2 (contract) · **Covers:** UC-01, FR-27, NFR-18
**Definition of Done:**
- [ ] All five UC-01 gherkin ACs pass as automated tests
- [ ] No half-activated account exists when OTP delivery fails
- [ ] `OPERATOR`/`ADMIN` cannot be created through the public endpoint (403)
- [ ] Registration issues no session token

**Tasks:**

- **B1.1** Registration endpoint with pending account — **P0 · 5 SP · Dep:** A2.1
  - **DoD:** `POST /auth/register` creates a pending user and queues an OTP; no activation on submit.
  - **B1.1.1** Input validation + pending user row — **P0 · 3 SP · Dep:** A2.1 · **DoD:** valid email/phone creates a `pending` row; invalid input → 400 with `details[]`.
  - **B1.1.2** OTP generation, hashing, expiry — **P0 · 2 SP · Dep:** B1.1.1 · **DoD:** OTP stored hashed with an expiry; raw code never logged or returned.
- **B1.2** OTP verification and activation — **P0 · 5 SP · Dep:** B1.1
  - **DoD:** verified account authenticates via UC-02; abuse paths are bounded.
  - **B1.2.1** Verify + activate with role `PASSENGER` — **P0 · 2 SP · Dep:** B1.1.2 · **DoD:** correct OTP sets `email_verified_at` and activates; wrong/expired OTP rejected.
  - **B1.2.2** Resend limit, attempt cap, cooldown — **P0 · 2 SP · Dep:** B1.2.1 · **DoD:** Nth failed attempt returns a typed error; resend respects cooldown (asserted).
  - **B1.2.3** OTP-service failure leaves no usable account — **P0 · 1 SP · Dep:** B1.2.1 · **DoD:** simulated provider outage → account cannot sign in; retry succeeds.
- **B1.3** Anti-enumeration and rate limiting — **P0 · 3 SP · Dep:** B1.1
  - **DoD:** registration leaks no account-existence signal (UC-01 A1/A4).
  - **B1.3.1** Uniform responses for existing vs new identifiers — **P0 · 2 SP · Dep:** B1.1 · **DoD:** identical body and timing class for both cases (asserted).
  - **B1.3.2** Rate limit → `429` with no OTP issued — **P0 · 1 SP · Dep:** B1.1 · **DoD:** burst test returns 429 and the OTP provider receives zero calls.
- **B1.4** Registration UI — **P0 · 3 SP · Dep:** B1.2, A1.2.3
  - **DoD:** guest completes registration without support intervention.
  - **B1.4.1** Two-step form (details → OTP) with resend cooldown — **P0 · 2 SP · Dep:** B1.2 · **DoD:** Playwright: register → OTP → directed to sign in; cooldown blocks resend.
  - **B1.4.2** Field errors re-seated from `details[]` — **P0 · 1 SP · Dep:** A1.2.3 · **DoD:** server field errors render inline; no raw messages shown.

#### US-B2 · Sign in with short-lived JWT and rotating refresh

**Priority:** P0 · **Estimate:** 16 SP · **Dependencies:** B1.1 · **Covers:** UC-02, FR-27, NFR-15, ADR-006
**Definition of Done:**
- [ ] All six UC-02 gherkin ACs pass as automated tests
- [ ] Refresh cookie is `__Host-` + `Secure; HttpOnly; SameSite=Strict`; login body never contains a refresh token
- [ ] Replaying a rotated refresh token revokes the entire session family → 401
- [ ] Logout revokes server-side; token used after logout → 401

**Tasks:**

- **B2.1** Login endpoint — **P0 · 5 SP · Dep:** B1.1
  - **DoD:** credentials verified; tokens issued per ADR-006 with no enumeration.
  - **B2.1.1** argon2id verification + short-lived access token — **P0 · 3 SP · Dep:** B1.1 · **DoD:** wrong password and unknown user return identical body and timing (asserted); access TTL = 10 min.
  - **B2.1.2** Rotating refresh cookie — **P0 · 2 SP · Dep:** B2.1.1 · **DoD:** attribute test passes (`__Host-`, Secure, HttpOnly, SameSite=Strict); role claim embedded.
- **B2.2** Refresh rotation with reuse detection — **P0 · 5 SP · Dep:** B2.1
  - **DoD:** stolen-token replay cannot survive (NFR-15).
  - **B2.2.1** Rotation marks old token replaced and issues a new one — **P0 · 3 SP · Dep:** B2.1 · **DoD:** refresh chain recorded in `refresh_sessions`; new access token issued.
  - **B2.2.2** Replayed refresh revokes the session family — **P0 · 2 SP · Dep:** B2.2.1 · **DoD:** test: replay old token → forced logout, then any family token → 401; security event emitted.
- **B2.3** Logout and session revocation — **P0 · 3 SP · Dep:** B2.1
  - **DoD:** users can end access immediately; concurrent sessions are independently revocable (UC-02 A5/A6).
  - **B2.3.1** `POST /auth/logout` revokes the presented session — **P0 · 2 SP · Dep:** B2.1 · **DoD:** token used after logout → 401 (test).
  - **B2.3.2** Independent concurrent sessions — **P0 · 1 SP · Dep:** B2.3.1 · **DoD:** revoking one session leaves others valid (test).
- **B2.4** Sign-in UI and session bootstrap — **P0 · 3 SP · Dep:** B2.2, A1.2.3
  - **DoD:** silent refresh never drops the user mid-session.
  - **B2.4.1** Login page + silent refresh on 401 — **P0 · 2 SP · Dep:** B2.2 · **DoD:** test: 5 concurrent 401s trigger exactly one refresh call; token expiry mid-session re-auths without losing the page.
  - **B2.4.2** Session bootstrap and logout affordance — **P0 · 1 SP · Dep:** A1.2.3 · **DoD:** one `me` query at layout level; logout clears state and redirects safely (no open redirect).

#### US-B3 · Role-based access control and MFA

**Priority:** P0 · **Estimate:** 16 SP · **Dependencies:** B2.1 · **Covers:** UC-02 A1/A3, UC-08 preconditions, NFR-16, SEC-02/03
**Definition of Done:**
- [ ] Unknown/missing role is denied by default — fail-closed, never fail-open
- [ ] Role-matrix table test (every route × role → expected status) green in CI
- [ ] No token issued for `OPERATOR`/`ADMIN` without a valid MFA code
- [ ] Every privileged sign-in writes an audit row

**Tasks:**

- **B3.1** Default-deny authorization layer — **P0 · 5 SP · Dep:** B2.1
  - **DoD:** every route is protected unless explicitly allowlisted (SEC-03).
  - **B3.1.1** Auth → role → ownership guard chain — **P0 · 3 SP · Dep:** B2.1 · **DoD:** chain order asserted by test; ownership predicate yields 404, never 403 (INV-G04).
  - **B3.1.2** Public-route allowlist + CI coverage check — **P0 · 2 SP · Dep:** B3.1.1 · **DoD:** CI fails if any non-public route lacks a guard; allowlist = register, login, refresh, search, suggest, webhook.
- **B3.2** Role matrix enforcement — **P0 · 3 SP · Dep:** B3.1
  - **DoD:** the matrix is executable, not documentation.
  - **B3.2.1** Table-driven route × role → status test — **P0 · 2 SP · Dep:** B3.1 · **DoD:** matrix from `api-contract.md` §4 encoded as tests; all green.
  - **B3.2.2** Unknown role denied by default — **P0 · 1 SP · Dep:** B3.2.1 · **DoD:** fabricated role claim → 401/403, no session (test).
- **B3.3** MFA for `OPERATOR`/`ADMIN` — **P0 · 5 SP · Dep:** B3.2
  - **DoD:** privileged accounts cannot authenticate with password alone (NFR-16).
  - **B3.3.1** TOTP enrolment returning a QR — **P0 · 2 SP · Dep:** B3.2 · **DoD:** enrolment returns QR + secret; verified code activates MFA.
  - **B3.3.2** MFA challenge gates privileged login — **P0 · 2 SP · Dep:** B3.3.1 · **DoD:** missing/invalid code → 401, no token; wrong code gives a uniform error (no oracle).
  - **B3.3.3** Privileged sign-in audited — **P0 · 1 SP · Dep:** B3.3.2 · **DoD:** audit row written for operator/admin login (BR-33).
- **B3.4** MFA challenge UI — **P0 · 3 SP · Dep:** B3.3, A1.2.3
  - **DoD:** operator can complete MFA without guidance.
  - **B3.4.1** MFA challenge dialog on login — **P0 · 2 SP · Dep:** B3.3 · **Playwright:** password → code → authenticated landing.
  - **B3.4.2** Uniform error and no oracle — **P0 · 1 SP · Dep:** B3.4.1 · **DoD:** invalid code renders the same message regardless of account state.

### EP3 · Search & Discovery

**Priority:** P0 · **Estimate:** 37 SP · **Dependencies:** EP1 · schedule data exists — **Q1 ✅ resolved 2026-12-12** (dev/test seed fixture from S3; production data created by US-H1) — **entry criterion met, epic unblocked**
**Definition of Done (exit criteria):**
- [ ] UC-03 acceptance criteria green; search works with no session (US-C1)
- [ ] p95 ≤ 500 ms evidenced under load (NFR-01)
- [ ] Results identical whether the cache is up, flushed, or down (INV-S06)

---

#### US-C1 · Search for a train

**Priority:** P0 · **Estimate:** 13 SP · **Dependencies:** A2.1 (schedules), seed fixture **(Q1 ✅)** · **Covers:** UC-03, FR-01, FR-02, NFR-01/08
**Definition of Done:**
- [ ] UC-03 ACs green, including unauthenticated search with no login prompt
- [ ] Query bounds enforced: date window, ±3 flex, unknown station → 400
- [ ] Sort persists in the URL; pasting a shared URL reproduces identical results
- [ ] Empty state suggests alternate dates

**Tasks:**

- **C1.1** Search endpoint — **P0 · 5 SP · Dep:** A2.1
  - **DoD:** ranked, read-only results; no write path from search (ADR-011).
  - **C1.1.1** `POST /search` with validation bounds — **P0 · 3 SP · Dep:** A2.1 · **DoD:** out-of-window date, flex > ±3, unknown station each → 400 with typed codes.
  - **C1.1.2** Ranked results with seats and flat fare — **P0 · 2 SP · Dep:** C1.1.1 · **DoD:** response includes times, duration, remaining-seat count, fare in integer minor units (INV-M01).
- **C1.2** Search UI — **P0 · 5 SP · Dep:** C1.1, A1.2.3
  - **DoD:** search-to-results in one interaction; state is shareable.
  - **C1.2.1** Form with URL-serialized parameters — **P0 · 3 SP · Dep:** C1.1 · **DoD:** origin/destination/date/passengers all serialize to the URL; back/forward restores filters (test).
  - **C1.2.2** Sortable results list — **P0 · 2 SP · Dep:** C1.2.1 · **DoD:** sort by time/duration/fare; sort persists in the URL.
- **C1.3** Empty and degraded states — **P0 · 3 SP · Dep:** C1.2
  - **DoD:** search never dead-ends and survives downstream failure (NFR-08).
  - **C1.3.1** Empty state with alternate dates — **P0 · 2 SP · Dep:** C1.2 · **DoD:** no-match query shows a clear message with adjacent-date suggestions (test).
  - **C1.3.2** Search available when payments fail — **P0 · 1 SP · Dep:** F6.9.1 · **DoD:** simulated payment outage → search and results still respond (test).

#### US-C2 · Availability and seat-map reads

**Priority:** P0 · **Estimate:** 11 SP · **Dependencies:** C1.1, A2.2 · **Covers:** UC-03 A4, FR-02, FR-03, NFR-10/12
**Definition of Done:**
- [ ] Availability never negative and counts `ACTIVE` claims only
- [ ] Seat map reflects lazy expiry (`expires_at <= now()` reads as free)
- [ ] Unknown schedule → 404; query plan uses the index (no seq scan)

**Tasks:**

- **C2.1** Availability endpoint — **P0 · 5 SP · Dep:** A2.2
  - **DoD:** correctness independent of any cache (INV-S06).
  - **C2.1.1** Direct availability count over ≤ 100 seats — **P0 · 3 SP · Dep:** A2.2 · **DoD:** counts `ACTIVE` claims only; never returns a negative value under any test sequence.
  - **C2.1.2** Query-plan test — **P0 · 2 SP · Dep:** C2.1.1 · **DoD:** plan shows index usage, no seq scan on `seat_claims`.
- **C2.2** Seat-map endpoint — **P0 · 3 SP · Dep:** A2.1
  - **DoD:** the read model the seat-map UI renders from (UC-04 preconditions).
  - **C2.2.1** `GET /trains/{scheduleId}` with per-seat state — **P0 · 2 SP · Dep:** A2.1 · **DoD:** states `AVAILABLE/HELD/SOLD/UNSELLABLE`; expired holds read as available.
  - **C2.2.2** Unknown schedule → 404 — **P0 · 1 SP · Dep:** C2.2.1 · **DoD:** test asserts 404 with typed code.
- **C2.3** Route suggest typeahead — **P1 · 3 SP · Dep:** C1.1
  - **DoD:** fast, bounded suggestions; abuse-resistant.
  - **C2.3.1** `GET /routes/suggest` ranked suggestions — **P1 · 2 SP · Dep:** C1.1 · **DoD:** returns ranked matches within budget; vocabulary-constrained (test).
  - **C2.3.2** Negative cache for unknown stations — **P1 · 1 SP · Dep:** C2.3.1 · **DoD:** repeat unknown-station query served from cache; no DB hit (asserted).

#### US-C3 · Fare transparency

**Priority:** P0 · **Estimate:** 8 SP · **Dependencies:** C1.1 · **Covers:** UC-03 step 3, FR-04, INV-M01, NFR-28
**Definition of Done:**
- [ ] Every displayed total comes from the server; client performs no fare arithmetic (lint/test)
- [ ] UI total equals the server response exactly, in all views
- [ ] No fee appears for the first time after payment

**Tasks:**

- **C3.1** Server-computed fare everywhere — **P0 · 5 SP · Dep:** C1.1
  - **DoD:** one authority for price: the server.
  - **C3.1.1** Flat fare × seats as integer minor units — **P0 · 3 SP · Dep:** C1.1 · **DoD:** search results and checkout both render the server amount; no floats anywhere (INV-M01 test).
  - **C3.1.2** No client-side fare arithmetic — **P0 · 2 SP · Dep:** C3.1.1 · **DoD:** lint/arch test fails the build if fare math appears in client code.
- **C3.2** Total-integrity proof — **P0 · 3 SP · Dep:** C3.1
  - **DoD:** the number pre-payment is the number charged.
  - **C3.2.1** Displayed-total == charged-total test — **P0 · 2 SP · Dep:** F6.2.1 · **DoD:** end-to-end test asserts UI total equals payment amount exactly.
  - **C3.2.2** No post-payment fee — **P0 · 1 SP · Dep:** C3.2.1 · **DoD:** checkout snapshot test shows every line item before payment is submitted.

#### US-C4 · Read-through availability cache *(gated)*

**Priority:** P2 · **Estimate:** 5 SP · **Dependencies:** C2.1, I9.5 · **Trigger:** p95 `/search` > 500 ms recorded in production-like load test · **Covers:** ADR-011 (amended), NFR-12
**Definition of Done:**
- [ ] Cache miss falls through to Postgres with identical results
- [ ] Redis/KV stopped → identical responses (INV-S06)
- [ ] Trigger evidence attached; task not started before it fires

**Tasks:**

- **C4.1** Read-through cache — **P2 · 5 SP · Dep:** C2.1, I9.5
  - **DoD:** a performance lever, never a correctness dependency (ADR-002).
  - **C4.1.1** Hashed keys + TTLs for availability and search — **P2 · 3 SP · Dep:** C2.1 · **DoD:** `avail:*` 15 s / `search:*` 60 s; no client-invented key variants.
  - **C4.1.2** Degradation test — **P2 · 2 SP · Dep:** C4.1.1 · **DoD:** flushed/stopped/down KV → byte-identical responses from Postgres.

### EP4 · Seat Selection

**Priority:** P0 · **Estimate:** 27 SP · **Dependencies:** EP3
**Definition of Done (exit criteria):**
- [ ] UC-04 acceptance criteria green, including the simultaneous-selection conflict case
- [ ] Seat map keyboard-operable and axe-clean (NFR-20)
- [ ] Hold countdown derives from server time; expiry never causes an error dead-end

---

#### US-D1 · Interactive seat map and selection

**Priority:** P0 · **Estimate:** 13 SP · **Dependencies:** C2.2 · **Covers:** UC-04 main flow/A1/A2, FR-03, FR-07, NFR-22
**Definition of Done:**
- [ ] Occupied seats visually distinct and non-selectable
- [ ] Auto-assignment never picks an occupied or nonexistent seat (BR-08)
- [ ] `409 SEAT_UNAVAILABLE` → clear message + refreshed map (BR-18)
- [ ] Keyboard operable with per-seat `aria-label`; axe clean; interaction ≤ 100 ms

**Tasks:**

- **D1.1** Seat map component — **P0 · 8 SP · Dep:** C2.2
  - **DoD:** the primary interaction surface of the product — fast and accessible.
  - **D1.1.1** Carriage grid with five seat states — **P0 · 3 SP · Dep:** C2.2 · **DoD:** `AVAILABLE/HELD/SELECTED/SOLD/UNSELLABLE` rendered distinctly; disabled seats non-interactive (component test).
  - **D1.1.2** Keyboard and screen-reader support — **P0 · 3 SP · Dep:** D1.1.1 · **DoD:** `role="grid"` navigation; labels like "Coach A, seat 12, available"; axe clean.
  - **D1.1.3** Interaction latency budget — **P0 · 2 SP · Dep:** D1.1.1 · **DoD:** ≤ 100 ms per input measured in a CI performance test.
- **D1.2** Selection and auto-assignment — **P0 · 5 SP · Dep:** D1.1
  - **DoD:** both paths (exact seat, auto) end in a valid, conflict-free selection.
  - **D1.2.1** Select specific seats or auto-assign (carriage → seat order) — **P0 · 3 SP · Dep:** D1.1 **⏳ Q6 PROVISIONAL (bound applies)** · **DoD:** auto-assignment follows reduced-MVP ordering; group selection supported up to `MAX_SEATS_PER_BOOKING`.
  - **D1.2.2** Never assign occupied/nonexistent seat — **P0 · 2 SP · Dep:** D1.2.1 · **DoD:** property test: 100 auto-assignments against a partially sold map produce zero invalid picks.

#### US-D2 · Hold countdown and conflict recovery

**Priority:** P0 · **Estimate:** 11 SP · **Dependencies:** D1.1, E1.1 (expiresAt), E3.1 (expiry) · **Covers:** UC-04 A2/A3/A4, FR-06
**Definition of Done:**
- [ ] Countdown renders the **server-provided** `expiresAt` — never derived from the local clock (RC-12)
- [ ] ±5 min client clock skew does not change displayed remaining time (test)
- [ ] Expiry → re-search path, no error wall; no auto-retry on 409 anywhere in the client

**Tasks:**

- **D2.1** Countdown from server time — **P0 · 5 SP · Dep:** E1.1
  - **DoD:** the hold window is authoritative server-side (FR-06).
  - **D2.1.1** Render server `expiresAt` — **P0 · 3 SP · Dep:** E1.1 · **DoD:** test with ±5 min skew shows unchanged remaining time.
  - **D2.1.2** Urgency styling + polite announcement — **P0 · 2 SP · Dep:** D2.1.1 · **DoD:** red under 60 s; `aria-live` announcement tested.
- **D2.2** Seat-conflict recovery — **P0 · 3 SP · Dep:** E1.3 (409 path)
  - **DoD:** a lost race is a clear message, never a silent failure (UC-04 A2).
  - **D2.2.1** `409 SEAT_UNAVAILABLE` → message + refreshed map — **P0 · 2 SP · Dep:** E1.3 · **DoD:** Playwright conflict path green: dialog shown, map refreshed, selection cleared.
  - **D2.2.2** No auto-retry on 409 — **P0 · 1 SP · Dep:** D2.2.1 · **DoD:** test asserts zero client retries on any 409-derived code.
- **D2.3** Expired-hold UX — **P0 · 3 SP · Dep:** E3.1
  - **DoD:** abandoned checkout is recoverable without support (UC-04 A3).
  - **D2.3.1** Expired view with re-search CTA — **P0 · 2 SP · Dep:** E3.1 · **DoD:** expiry shows a calm expired state with a one-click re-search.
  - **D2.3.2** No error wall on expiry — **P0 · 1 SP · Dep:** D2.3.1 · **DoD:** no unhandled error boundary or console error on expiry (test).

#### US-D3 · Soft holds for instant feedback *(gated)*

**Priority:** P2 · **Estimate:** 3 SP · **Dependencies:** E1.1, A1.1 · **Trigger:** seat-conflict rate > 2% of booking attempts in load test · **Covers:** ADR-011 (as amended)
**Definition of Done:**
- [ ] Hold key written **after commit only**; crash before commit → no key
- [ ] KV flush → correctness unaffected (INV-S06)
- [ ] Trigger evidence attached; task not started before it fires

**Tasks:**

- **D3.1** Soft hold keys — **P2 · 3 SP · Dep:** E1.1
  - **DoD:** a UX optimisation layered over the database guarantee, never a substitute for it.
  - **D3.1.1** Write `hold:{schedule}:{date}:{seat}` post-commit — **P2 · 2 SP · Dep:** E1.1 · **DoD:** test: kill before commit → no key; after commit → key present with hold TTL.
  - **D3.1.2** Ownership-scoped release — **P2 · 1 SP · Dep:** D3.1.1 · **DoD:** another user cannot release the key (test).

### EP5 · Booking

**Priority:** P0 · **Estimate:** 51 SP · **Dependencies:** EP1 · EP2 · EP3
**Definition of Done (exit criteria):**
- [ ] UC-05 acceptance criteria green as automated tests
- [ ] **Zero double bookings** — proven in CI on every merge, database-enforced (NFR-09, ADR-003)
- [ ] Idempotent booking API: replay never creates a second booking or charge (INV-G05, NFR-07)
- [ ] Expired holds release seats automatically and never touch `CONFIRMED` bookings

---

#### US-E1 · Create a booking atomically

**Priority:** P0 · **Estimate:** 16 SP · **Dependencies:** A2.2, B3.1, C3.1 · **Covers:** UC-05 main flow/A1/A2/A4/A5, FR-05, FR-08, FR-09 (re-scoped), FR-14
**Definition of Done:**
- [ ] One transaction inserts `bookings → seat_claims → outbox`; no network I/O inside it (arch test)
- [ ] `23505` → rollback → `409 SEAT_UNAVAILABLE`, **never retried server-side** (ADR-004)
- [ ] Same `Idempotency-Key` + payload → original PNR; different payload → `409 IDEMPOTENCY_KEY_REUSED`
- [ ] Cross-account read → **404, never 403** (INV-G04); `MAX_SEATS_PER_BOOKING` enforced pre-insert

**Tasks:**

- **E1.1** Canonical booking transaction — **P0 · 8 SP · Dep:** A2.2
  - **DoD:** the correctness core of the product; three inserts, one tx, zero side effects on failure.
  - **E1.1.1** Single tx: booking `PENDING` + `ACTIVE` claims + outbox row — **P0 · 3 SP · Dep:** A2.2 · **DoD:** integration test asserts all three rows commit or none (INV-G01); no network call inside the tx (arch test).
  - **E1.1.2** Statement/lock timeouts; no inventory UPDATE on this path — **P0 · 3 SP · Dep:** E1.1.1 · **DoD:** `SET LOCAL` timeouts asserted; arch test fails if `inventory` is written during booking.
  - **E1.1.3** Conflict mapping `23505` → `409 SEAT_UNAVAILABLE` — **P0 · 2 SP · Dep:** E1.1.1 · **DoD:** loser gets 409; response contains no SQLSTATE/SQL text (snapshot test).
- **E1.2** `POST /bookings` with idempotency — **P0 · 5 SP · Dep:** E1.1, B3.1
  - **DoD:** retries are always safe (FR-14); price is server-owned.
  - **E1.2.1** Required `Idempotency-Key` (16–128 chars) — **P0 · 3 SP · Dep:** E1.1 · **DoD:** missing key → 400; replay with identical payload returns the original response with the **same PNR**.
  - **E1.2.2** Key reuse with different payload → `409 IDEMPOTENCY_KEY_REUSED` — **P0 · 1 SP · Dep:** E1.2.1 · **DoD:** test asserts 409 and zero rows written.
  - **E1.2.3** `MAX_SEATS_PER_BOOKING` guard — **P0 · 1 SP · Dep:** E1.2.1 **⏳ Q6 PROVISIONAL — value pending `prd.md` §8** · **DoD:** oversized request rejected before any insert; limit is configuration (mvp-scope Q6).
- **E1.3** Booking reads with ownership — **P0 · 3 SP · Dep:** E1.2
  - **DoD:** a passenger only ever sees their own bookings (INV-G04).
  - **E1.3.1** `GET /bookings/{pnr}` + list with predicate in SQL — **P0 · 2 SP · Dep:** E1.2 · **DoD:** ownership filter is in the query, not post-filtered in code (test).
  - **E1.3.2** Non-owner → 404, never 403 — **P0 · 1 SP · Dep:** E1.3.1 · **DoD:** test asserts 404 and zero booking data in the body; operators read any booking per role matrix.

#### US-E2 · Prove the no-double-booking guarantee

**Priority:** P0 · **Estimate:** 13 SP · **Dependencies:** US-E1 · **Covers:** UC-05 A1/A2, FR-08, NFR-09/12, ADR-003/004
**Definition of Done:**
- [ ] Concurrency suite is required for merge and green on every PR
- [ ] 200 concurrent claims of one seat → exactly 1 winner, 199 × `23505`
- [ ] Failed attempts leave **zero** partial rows (INV-S05); `deadlocks_total = 0`
- [ ] Suite passes with the cache layer disabled or flushed

**Tasks:**

- **E2.1** Concurrency race suite — **P0 · 8 SP · Dep:** US-E1
  - **DoD:** this suite is the regression net for the MVP's explicit guarantee.
  - **E2.1.1** 200-way race → exactly one winner — **P0 · 3 SP · Dep:** E1.1 · **DoD:** V1-style test green: 1 success, 199 × `23505`.
  - **E2.1.2** Failed attempt leaves no orphan claim or partial booking — **P0 · 3 SP · Dep:** E2.1.1 · **DoD:** post-race row counts equal pre-race counts plus the single winner (INV-S05).
  - **E2.1.3** Suite wired into CI as a merge requirement — **P0 · 2 SP · Dep:** E2.1.2 · **DoD:** merge blocked when the suite fails; runtime ≤ 2 min.
- **E2.2** Idempotency and cache-independence proofs — **P0 · 5 SP · Dep:** E2.1
  - **DoD:** retries and cache loss can never corrupt correctness (NFR-07/12).
  - **E2.2.1** Same-key replay → one booking — **P0 · 2 SP · Dep:** E1.2 · **DoD:** V9-style test: N parallel replays produce one booking, one PNR.
  - **E2.2.2** Correctness with cache disabled/flushed — **P0 · 2 SP · Dep:** E2.2.1 · **DoD:** full booking flow green with KV stopped (INV-S06).
  - **E2.2.3** `deadlocks_total = 0` asserted — **P0 · 1 SP · Dep:** E2.2.1 · **DoD:** metric asserted at the end of the race suite.

#### US-E3 · Release seats from unpaid bookings

**Priority:** P0 · **Estimate:** 11 SP · **Dependencies:** US-E1, A1.1 (cron) · **Covers:** UC-05 A3, FR-23, RC-12, BR-13
**Definition of Done:**
- [ ] Lazy expiry is the primary mechanism; cron is the backstop (mvp-scope §4.3)
- [ ] Expiry and "today" computed on the **database clock** (RC-12)
- [ ] Concurrent schedulers process each booking exactly once; `CONFIRMED` bookings never touched
- [ ] Cron interval verified against the 10-minute hold window (MVP-02)

**Tasks:**

- **E3.1** Lazy expiry on read — **P0 · 5 SP · Dep:** E1.1
  - **DoD:** abandoned checkouts free seats without any scheduler running.
  - **E3.1.1** `expires_at <= now()` treated as free at query time — **P0 · 3 SP · Dep:** E1.1 · **DoD:** availability and seat-map reads treat expired holds as free (test with frozen DB clock).
  - **E3.1.2** Expired booking reads as `EXPIRED` with claims released atomically — **P0 · 2 SP · Dep:** E3.1.1 · **DoD:** status flip and `ACTIVE → RELEASED` commit together; never one without the other.
- **E3.2** Cron backstop sweep — **P0 · 4 SP · Dep:** E3.1
  - **DoD:** rows are flipped even if never read again; safe under concurrency.
  - **E3.2.1** Single-flight sweep with `FOR UPDATE SKIP LOCKED` + DB clock — **P0 · 3 SP · Dep:** E3.1 · **DoD:** advisory lock or skip-locked batching asserted; `now()` from the database, not the function.
  - **E3.2.2** Concurrent schedulers → each booking expired exactly once — **P0 · 1 SP · Dep:** E3.2.1 · **DoD:** V7-style test: two schedulers, zero double-processing.
- **E3.3** Expiry safety — **P0 · 2 SP · Dep:** E3.2
  - **DoD:** expiry is self-healing and never destructive (UC-05 A3).
  - **E3.3.1** Re-run never affects `CONFIRMED`/`COMPLETED` bookings — **P0 · 1 SP · Dep:** E3.2 · **DoD:** idempotency test over an already-processed batch.
  - **E3.3.2** Cron interval vs hold window verified — **P0 · 1 SP · Dep:** E3.2 · **DoD:** documented proof that the platform's minimum cron interval cannot exceed the 10-minute hold (MVP-02 closed).

#### US-E4 · Checkout and booking self-service

**Priority:** P0 · **Estimate:** 11 SP · **Dependencies:** US-E1, A1.2.3 · **Covers:** UC-05 step 1, M3 (view own bookings), NFR-22
**Definition of Done:**
- [ ] Checkout shows the server total and captures details per traveller
- [ ] Timeout + retry → exactly one booking, same PNR (idempotency key retained)
- [ ] Booking history lists **only** the caller's bookings; 404 page on foreign PNR

**Tasks:**

- **E4.1** Checkout review and submit — **P0 · 6 SP · Dep:** US-E1
  - **DoD:** search → book completable in ≤ 3 interactions from results (NFR-22).
  - **E4.1.1** Review page: journey, per-traveller details, server total — **P0 · 3 SP · Dep:** US-E1 · **DoD:** passenger fields captured per traveller; total rendered from server response (no client math).
  - **E4.1.2** Idempotency key per checkout intent — **P0 · 2 SP · Dep:** E4.1.1 · **DoD:** key retained across retries, regenerated only after a **confirmed** success (test).
  - **E4.1.3** Submit → `201 {pnr, expiresAt}`; key-reuse handled correctly — **P0 · 1 SP · Dep:** E4.1.2 · **DoD:** on `409 IDEMPOTENCY_KEY_REUSED` the client refetches — never silently re-submits (test).
- **E4.2** Booking history and detail — **P0 · 5 SP · Dep:** E1.3
  - **DoD:** M3 ("view own bookings") satisfied end-to-end.
  - **E4.2.1** Paginated own-bookings list — **P0 · 3 SP · Dep:** E1.3 · **DoD:** URL pagination survives hard reload; empty and error states from the envelope.
  - **E4.2.2** Booking detail with status; foreign PNR → not-found — **P0 · 2 SP · Dep:** E4.2.1 · **DoD:** status badge non-color-only; foreign PNR renders 404 page, never a retry loop.

### EP6 · Payment

**Priority:** P0 · **Estimate:** 43 SP · **Dependencies:** EP5 · open decision **Q3** (provider confirmation)
**Definition of Done (exit criteria):**
- [ ] UC-06 acceptance criteria green, including forged-webhook and duplicate-webhook cases
- [ ] Booking confirms **only** on a signature-verified webhook — never on a client report (FR-12, ADR-008)
- [ ] Every money-moving operation idempotent: one charge per key, ever (INV-M03)
- [ ] No raw card data in request logs, database, or outbox (NFR-13)

---

#### US-F1 · Pay through the provider port

**Priority:** P0 · **Estimate:** 16 SP · **Dependencies:** US-E1, A1.2 · **Covers:** UC-06 preconditions/steps 1–3, FR-11, FR-14, ADR-008
**Definition of Done:**
- [ ] Port defined; mock adapter satisfies it; real adapter is a swappable file with no domain import
- [ ] `POST /bookings/{pnr}/pay` → `202`; booking **stays `PENDING`** until the webhook (asserted)
- [ ] Card data never touches our DOM or DTOs (SAQ-A posture)
- [ ] Amount charged equals amount displayed (INV-M01, BR-06)

**Tasks:**

- **F1.1** PaymentGateway port + mock adapter — **P0 · 5 SP · Dep:** US-E1
  - **DoD:** development proceeds regardless of provider decision (Q3/OQ-1).
  - **F1.1.1** Port definition + mock adapter; real adapter swappable — **P0 · 3 SP · Dep:** US-E1 · **DoD:** mock implements the port in tests; adapter file has zero domain imports (arch test).
  - **F1.1.2** Server-derived idempotency key + attempt cap — **P0 · 2 SP · Dep:** F1.1.1 · **DoD:** key = `pnr:attempt` assigned server-side; attempt cap returns a typed error (INV-M03).
- **F1.2** Pay endpoint — **P0 · 5 SP · Dep:** F1.1
  - **DoD:** payment is requested, never assumed (FR-12).
  - **F1.2.1** `POST /bookings/{pnr}/pay` → `202 {status: PENDING}` — **P0 · 3 SP · Dep:** F1.1 · **DoD:** client-reported success changes nothing (BR-19 test); booking state untouched by the call itself.
  - **F1.2.2** Ownership and hold-window guards — **P0 · 1 SP · Dep:** F1.2.1 · **DoD:** non-owner → 404; expired booking → 409 (tests).
  - **F1.2.3** Payment status lookup — **P0 · 1 SP · Dep:** F1.2.1 · **DoD:** `GET /payments/{pnr}` ownership-checked; attempts newest-first.
- **F1.3** Payment UI (SAQ-A) — **P0 · 6 SP · Dep:** F1.2, A1.2.3
  - **DoD:** card data stays entirely in the provider's hands.
  - **F1.3.1** Hosted fields or full redirect — **P0 · 3 SP · Dep:** F1.2 · **DoD:** asserted: no card input elements exist in our DOM; passes against the mock gateway.
  - **F1.3.2** Amount and method shown before confirm — **P0 · 2 SP · Dep:** F1.3.1 · **DoD:** displayed amount equals server total exactly (C3.2.1).
  - **F1.3.3** Return to status page — **P0 · 1 SP · Dep:** F1.3.1 · **DoD:** provider return lands on `/checkout/[pnr]/status` with state refetched from the server.

#### US-F2 · Confirm only on a verified webhook

**Priority:** P0 · **Estimate:** 16 SP · **Dependencies:** US-F1, US-E1 · **Covers:** UC-06 steps 4–7/A3/A4, FR-12, ADR-008, BR-15/30
**Definition of Done:**
- [ ] Invalid or missing signature → `401` with **zero state change** (asserted)
- [ ] Duplicate `event_id` → `200` + no-op; at-most-once effect
- [ ] Confirm transition `PENDING → CONFIRMED` atomic with payment + outbox in one tx
- [ ] Webhook for an `EXPIRED` booking is rejected and captured money is automatically returned (BR-15)

**Tasks:**

- **F2.1** Webhook handler — **P0 · 8 SP · Dep:** F1.1
  - **DoD:** only the provider can move money-state; nobody can spoof it.
  - **F2.1.1** Raw-body signature verification, constant-time — **P0 · 3 SP · Dep:** F1.1 · **DoD:** handler reads `await req.text()` before verify; forged signature → 401 + zero state change (test); compare is constant-time.
  - **F2.1.2** Deduplicate on provider event id — **P0 · 3 SP · Dep:** F2.1.1 · **DoD:** duplicate delivery → 200 + no state change, no second outbox row (BR-30 test).
  - **F2.1.3** Amount/currency asserted against the payments row — **P0 · 2 SP · Dep:** F2.1.1 · **DoD:** mismatch rejected and alerted; no confirm on wrong amount.
- **F2.2** Confirm transaction — **P0 · 5 SP · Dep:** F2.1, E1.1
  - **DoD:** confirmation is one atomic, idempotent transition (RC-02).
  - **F2.2.1** bookings → payments → outbox in one tx, `WHERE status='PENDING'` — **P0 · 3 SP · Dep:** F2.1 · **DoD:** 0 rows updated = already handled, returns 200 no-op; single outbox message (INV-B06 test).
  - **F2.2.2** Webhook on `EXPIRED` → reject + automatic return of captured money — **P0 · 2 SP · Dep:** F2.2.1 · **DoD:** booking unchanged; a system-initiated return is emitted exactly once (see §6, BR-15 note).
- **F2.3** Late-success and timeout safety — **P0 · 3 SP · Dep:** F2.2
  - **DoD:** time and retries can never produce a wrong state (V6).
  - **F2.3.1** Late webhook after expiry never confirms — **P0 · 2 SP · Dep:** F2.2 · **DoD:** V6-style test green: expiry wins; money returned, booking not confirmed.
  - **F2.3.2** No DB transaction held open while awaiting the gateway — **P0 · 1 SP · Dep:** F2.2 · **DoD:** arch test: pay flow performs gateway I/O outside any transaction (BR-23, INV-G02).

#### US-F3 · Recover from failed payments

**Priority:** P0 · **Estimate:** 11 SP · **Dependencies:** US-F1, US-D2 · **Covers:** UC-06 A1/A2/A5/A6, FR-13, NFR-08
**Definition of Done:**
- [ ] Decline keeps the booking `PENDING` with seats held for retry inside the hold window (BR-22)
- [ ] Retries reuse the same idempotency key → never a double charge (INV-M03)
- [ ] `CONFIRMED` is shown only from a server read, never from a client callback (BR-19)
- [ ] Payment outage degrades checkout; search stays available (NFR-08)

**Tasks:**

- **F3.1** Failure handling server-side — **P0 · 5 SP · Dep:** F1.2
  - **DoD:** failure is a state, not a crash (UC-06 A1).
  - **F3.1.1** Decline → `PAYMENT_FAILED` on payment row; booking stays `PENDING` — **P0 · 3 SP · Dep:** F1.2 · **DoD:** test asserts booking untouched and seats still held after a decline.
  - **F3.1.2** Retry reuses the same idempotency key — **P0 · 2 SP · Dep:** F3.1.1 · **DoD:** two attempts with one key → exactly one charge at the provider (test).
- **F3.2** Status polling UI — **P0 · 4 SP · Dep:** F1.3
  - **DoD:** the passenger always knows the real state (UC-06 postconditions).
  - **F3.2.1** Polling with backoff, cancelled on unmount — **P0 · 2 SP · Dep:** F1.3 · **DoD:** backoff 2 s → 10 s cap; stops on terminal status/hidden page; zero requests after unmount (test).
  - **F3.2.2** `CONFIRMED` only from server reads — **P0 · 1 SP · Dep:** F3.2.1 · **DoD:** test: forged client callback never renders CONFIRMED.
  - **F3.2.3** Specific failure copy + retry in hold window — **P0 · 1 SP · Dep:** F3.2.1 · **DoD:** non-technical reason shown; retry offered without re-entering journey details.
- **F3.3** Degradation and convergence — **P0 · 2 SP · Dep:** F3.1
  - **DoD:** the system converges to the truth under adverse conditions.
  - **F3.3.1** Gateway-down → clear retry message; search unaffected — **P0 · 1 SP · Dep:** F3.1 · **DoD:** simulated outage: checkout shows retry state, search still serves (NFR-08 test).
  - **F3.3.2** Timeout then refresh resolves to `CONFIRMED` or `PENDING`, never duplicated — **P0 · 1 SP · Dep:** F3.3.1 · **DoD:** refresh-after-timeout test shows one booking, one payment row.

### EP7 · Email Confirmation

**Priority:** P0 · **Estimate:** 21 SP · **Dependencies:** EP5 (outbox in tx) · EP1 · open decision **Q4** (provider)
**Definition of Done (exit criteria):**
- [ ] UC-07 acceptance criteria green
- [ ] Outbox row committed in the same transaction as the state change (INV-G01) — asserted
- [ ] Every outbox row eventually reaches `processed_at IS NOT NULL` or is alerting (PRR-01 closed)
- [ ] No email is ever sent for a booking that rolled back

---

#### US-G1 · Outbox-driven confirmation email

**Priority:** P0 · **Estimate:** 13 SP · **Dependencies:** US-E1, A2.1 · **Covers:** UC-07 main flow/A3/A4, FR-17 (email), FR-25 (confirmation), ADR-005
**Definition of Done:**
- [ ] Confirmation email (PNR, journey, seats, amount) sent after `CONFIRMED`, driven by the outbox
- [ ] Rollback → no outbox row → no email (INV-G01)
- [ ] Booking visible in history when the email arrives

**Tasks:**

- **G1.1** Outbox invariant assertions — **P0 · 3 SP · Dep:** US-E1
  - **DoD:** the email trigger cannot drift from the state change.
  - **G1.1.1** Outbox row committed in the same tx as status change — **P0 · 2 SP · Dep:** US-E1 · **DoD:** test asserts row presence alongside `CONFIRMED` (INV-G01).
  - **G1.1.2** Rollback leaves no outbox row — **P0 · 1 SP · Dep:** G1.1.1 · **DoD:** forced rollback → zero rows, zero emails.
- **G1.2** Cron dispatcher — **P0 · 5 SP · Dep:** G1.1, A1.1
  - **DoD:** at-least-once delivery with safe concurrent consumers.
  - **G1.2.1** Poll `WHERE processed_at IS NULL … FOR UPDATE SKIP LOCKED` — **P0 · 3 SP · Dep:** G1.1 · **DoD:** two concurrent dispatchers process zero rows twice (asserted).
  - **G1.2.2** Set `processed_at` once; record `attempts`/`last_error` — **P0 · 2 SP · Dep:** G1.2.1 · **DoD:** failure increments attempts and leaves the row pending; success marks it processed exactly once.
- **G1.3** Render and send — **P0 · 5 SP · Dep:** G1.2
  - **DoD:** the passenger can find their booking from the email alone.
  - **G1.3.1** Render confirmation (PNR, journey, seats, amount) and send — **P0 · 3 SP · Dep:** G1.2 · **DoD:** end-to-end test: confirmed booking → provider receives one well-formed email.
  - **G1.3.2** Booking visible in history after confirmation — **P0 · 2 SP · Dep:** E4.2 · **DoD:** test: history shows the booking in `CONFIRMED` state matching the email.

#### US-G2 · Delivery resilience and backlog alerting

**Priority:** P0 · **Estimate:** 8 SP · **Dependencies:** US-G1, A3.2 · **Covers:** UC-07 A1/A2/A5, FR-13 (applies to delivery), PRR-01
**Definition of Done:**
- [ ] Transient provider failure → retried next tick until delivered
- [ ] Duplicate event delivery → no duplicate email (dedupe on `event_id`)
- [ ] Backlog alert fires **before** passengers report missing confirmations
- [ ] Bounce recorded as a failure; booking state unaffected (email is delivery, not truth)

**Tasks:**

- **G2.1** Retry and dedupe — **P0 · 5 SP · Dep:** US-G1
  - **DoD:** at-least-once upstream, exactly-once downstream perception (BR-30).
  - **G2.1.1** Transient failure retried until delivered — **P0 · 3 SP · Dep:** US-G1 · **DoD:** simulated provider outage → email eventually delivered; attempts recorded.
  - **G2.1.2** Redelivered event → no duplicate email — **P0 · 2 SP · Dep:** G2.1.1 · **DoD:** triple redelivery test produces one message.
- **G2.2** Backlog alerting — **P0 · 3 SP · Dep:** A3.2
  - **DoD:** PRR-01 is closed by the MVP's own pipeline (mvp-scope §4.4).
  - **G2.2.1** Threshold alert on oldest unprocessed row — **P0 · 2 SP · Dep:** A3.2 · **DoD:** synthetic backlog triggers the alert; threshold is configuration.
  - **G2.2.2** Bounce/failure recorded without affecting the booking — **P0 · 1 SP · Dep:** G2.1.1 · **DoD:** bounced address → failure on the row; booking stays `CONFIRMED` (test).

### EP8 · Operator Management

**Priority:** P0 · **Estimate:** 43 SP · **Dependencies:** EP2 (MFA) · EP5 (bookings to look up) · **Q1 ✅ resolved** (operator tooling — US-H1 is the answer, not the alternative)
**Definition of Done (exit criteria):**
- [ ] UC-08 acceptance criteria green, including every rejection case (A1–A6)
- [ ] Every mutation writes exactly one append-only audit row (INV-G03)
- [ ] Capacity can never fall below active claims (BR-16); inventory never negative (INV-S04)
- [ ] `PASSENGER` calling any `/admin/*` → 403; console unreachable without MFA

---

#### US-H1 · Maintain trains, schedules, and seat maps

**Priority:** P0 · **Estimate:** 16 SP · **Dependencies:** US-B3, A2.1 **— Q1 ✅ resolved 2026-12-12: launch-blocking, S8, not droppable to Phase 2 (that contingency is void)** · **Covers:** UC-08 main flow 2–3/A5, FR-37 (new), FR-32 (partial), Q1
**Definition of Done:**
- [ ] Operator can create/update a train, schedule, and ≤ 100-seat map end-to-end
- [ ] Seats with `ACTIVE` claims cannot be removed or renumbered (UC-08 A5)
- [ ] New schedule is searchable immediately, without redeploy (postcondition)
- [ ] MFA-gated; every mutation audited

**Tasks:**

- **H1.1** Admin train/schedule endpoints — **P0 · 8 SP · Dep:** US-B3, A2.1
  - **DoD:** the system is bookable without database surgery (Q1 ✅ resolved 2026-12-12 toward operator tooling).
  - **H1.1.1** `POST/PATCH /admin/trains` (route, times, date window) — **P0 · 3 SP · Dep:** A2.1 · **DoD:** create + update tested; stale version → 409 with no write; MFA step-up + audit row required.
  - **H1.1.2** Seat-map definition, ≤ 100 seats (carriage + seat number) — **P0 · 3 SP · Dep:** H1.1.1 · **DoD:** over-capacity map rejected; no class dimension exists (mvp-scope constraint).
  - **H1.1.3** Claimed seats cannot be removed or renumbered — **P0 · 2 SP · Dep:** H1.1.2 · **DoD:** test: edit that would drop a claimed seat is refused with the claim count.
- **H1.2** Admin console UI — **P0 · 5 SP · Dep:** H1.1, A1.2.3
  - **DoD:** operators work through the UI, never SQL; 403 never a dead end.
  - **H1.2.1** Role-gated console layout with MFA step-up — **P0 · 3 SP · Dep:** H1.1 · **DoD:** logged-out and `PASSENGER` land on correct pages (test); 403 renders guidance, not a blank screen.
  - **H1.2.2** Train/schedule forms with server validation surfaced — **P0 · 2 SP · Dep:** H1.2.1 · **DoD:** `details[]` errors render inline; successful save reflects in search (test).
- **H1.3** Immediate visibility — **P0 · 3 SP · Dep:** C1.1
  - **DoD:** postcondition of UC-08: changes are live on the next read.
  - **H1.3.1** New schedule searchable without redeploy — **P0 · 2 SP · Dep:** C1.1 · **DoD:** test: create schedule → appears in search results on the next request.
  - **H1.3.2** Idempotent re-sync of upstream schedule data — **P0 · 1 SP · Dep:** H1.1.1 · **DoD:** same payload applied twice creates no duplicates.

#### US-H2 · Adjust capacity safely

**Priority:** P0 · **Estimate:** 11 SP · **Dependencies:** US-H1, A2.2 · **Covers:** UC-08 main flow 4/A1, FR-32, BR-16, INV-S04
**Definition of Done:**
- [ ] Capacity < `ACTIVE` claims rejected with the current claim count in the message (BR-16)
- [ ] Stale-version writes blocked with 409 and **no write**
- [ ] `available` never goes negative under any sequence (INV-S04)
- [ ] Change visible on the next search read; no optimistic UI on capacity

**Tasks:**

- **H2.1** Inventory update endpoint — **P0 · 5 SP · Dep:** US-H1
  - **DoD:** capacity edits are guarded, versioned, and audited.
  - **H2.1.1** `PUT /admin/inventory/{scheduleId}` with version guard — **P0 · 3 SP · Dep:** US-H1 · **DoD:** stale `version` → 409, zero write (test); MFA step-up + audit row per write.
  - **H2.1.2** Reject capacity below active claims — **P0 · 2 SP · Dep:** H2.1.1 · **DoD:** test asserts rejection message states the active-claim count; capacity unchanged.
- **H2.2** Inventory editor UI — **P0 · 3 SP · Dep:** H2.1
  - **DoD:** concurrent operators cannot silently overwrite each other.
  - **H2.2.1** Editor sends `version`; stale 409 → reload + diff prompt — **P0 · 2 SP · Dep:** H2.1 · **DoD:** two-tab test: second save blocked with a diff prompt, no silent overwrite.
  - **H2.2.2** No optimistic writes on capacity — **P0 · 1 SP · Dep:** H2.2.1 · **DoD:** UI shows pending state until the server confirms (test).
- **H2.3** Negative-inventory protection — **P0 · 3 SP · Dep:** H2.1
  - **DoD:** the invariant holds even if application checks are bypassed.
  - **H2.3.1** DB constraint/trigger rejects `available < 0` — **P0 · 2 SP · Dep:** H2.1 · **DoD:** direct SQL attempt to go negative fails at the database.
  - **H2.3.2** Capacity change effective on next search read — **P0 · 1 SP · Dep:** C1.1 · **DoD:** test: raise capacity → next search reports the new count.

#### US-H3 · Booking lookup for support

**Priority:** P0 · **Estimate:** 8 SP · **Dependencies:** US-E1, US-B3 · **Covers:** UC-08 main flow 5, FR-31, INV-G04
**Definition of Done:**
- [ ] Lookup by PNR, passenger name, or payment reference returns status, payment, passengers, seat claims
- [ ] Every lookup access is written to the audit log
- [ ] Unauthorized reads render **"not found", never "forbidden"**
- [ ] Passenger personal data visible only to authorized roles

**Tasks:**

- **H3.1** Lookup endpoint — **P0 · 5 SP · Dep:** US-E1, US-B3
  - **DoD:** support answers without a DBA (UC-08 step 5).
  - **H3.1.1** Search by PNR / passenger name / payment reference — **P0 · 3 SP · Dep:** US-E1 · **DoD:** all three keys return matching bookings with status, payment, passengers, claims (tests).
  - **H3.1.2** Role-restricted + audited access — **P0 · 2 SP · Dep:** B3.1 · **DoD:** `PASSENGER` → 403; operator lookup writes an audit row (test).
- **H3.2** Lookup UI — **P0 · 3 SP · Dep:** H3.1
  - **DoD:** the console never leaks existence of a booking the role cannot read (INV-G04).
  - **H3.2.1** Results view with booking state and history — **P0 · 2 SP · Dep:** H3.1 · **DoD:** detail shows status timeline, payment state, passengers, seat claims.
  - **H3.2.2** Unauthorized read renders "not found" — **P0 · 1 SP · Dep:** H3.2.1 · **DoD:** test: foreign/unauthorized PNR → not-found copy, never "forbidden".

#### US-H4 · Immutable audit log

**Priority:** P0 · **Estimate:** 8 SP · **Dependencies:** A2.1, US-B3 · **Covers:** UC-08 main flow 6/A6, FR-36, INV-G03
**Definition of Done:**
- [ ] Every admin mutation records actor, action, target, timestamp, before/after
- [ ] No endpoint or UI path can update or delete an audit row (INV-G03)
- [ ] Log entries filterable by actor, action, and date
- [ ] Viewing the log is itself an audited action

**Tasks:**

- **H4.1** Audit writer — **P0 · 5 SP · Dep:** A2.1, US-B3
  - **DoD:** if it mutated state, it left a trail.
  - **H4.1.1** Write actor/action/target/before/after on every mutation — **P0 · 3 SP · Dep:** US-B3 · **DoD:** test covers train, inventory, and lookup mutations; redaction applied to sensitive values.
  - **H4.1.2** No update/delete path exists — **P0 · 2 SP · Dep:** H4.1.1 · **DoD:** DB role denies `UPDATE/DELETE` on `audit_logs` (A2.3.1); no route exposes either (test).
- **H4.2** Audit viewer — **P1 · 3 SP · Dep:** H4.1
  - **DoD:** compliance reviews answered from the UI, not from SQL.
  - **H4.2.1** Filter by actor/action/date — **P1 · 2 SP · Dep:** H4.1 · **DoD:** all three filters work and persist in the URL; view access audited.
  - **H4.2.2** Append-only rendering — **P1 · 1 SP · Dep:** H4.2.1 · **DoD:** no edit/delete affordance exists in the UI (test).

### EP9 · Release Readiness

**Priority:** P0 · **Estimate:** 40 SP · **Dependencies:** EP1–EP8
**Definition of Done (exit criteria):**
- [ ] Security P0/P1 findings closed with evidence links
- [ ] Load evidence attached: target concurrency/TPS met, `booking_tx p99 < 50 ms`, `deadlocks_total = 0`
- [ ] Restore tested within RTO ≤ 15 min / RPO ≤ 1 min
- [ ] Runbook, dashboards, and alerts deployed; a11y pass with no open P0/P1 findings

---

#### US-I1 · Security baseline

**Priority:** P0 · **Estimate:** 16 SP · **Dependencies:** A1.1, US-B3 · **Covers:** NFR-13/14/18, SEC-01/02/03, OWASP Top 10
**Definition of Done:**
- [ ] Missing required env var fails boot fast with a clear message (SEC-01)
- [ ] Secret scanner clean; no PAN in logs, DB, or outbox (fixture test)
- [ ] Security headers present; CORS rejects non-allowlisted origins
- [ ] Rate limits on auth/search/booking survive cold starts (MVP-04)

**Tasks:**

- **I1.1** Secrets and configuration — **P0 · 3 SP · Dep:** A1.1
  - **DoD:** no secret in the repo; misconfiguration fails loudly.
  - **I1.1.1** Fail-fast env validation — **P0 · 2 SP · Dep:** A1.1 · **DoD:** boot without a required var → clear error, no silent default (SEC-01 test).
  - **I1.1.2** Secret scanner in CI — **P0 · 1 SP · Dep:** I1.1.1 · **DoD:** scanner runs on every PR with zero findings.
- **I1.2** Transport and browser hardening — **P0 · 3 SP · Dep:** A1.1
  - **DoD:** baseline OWASP mitigations live before launch traffic.
  - **I1.2.1** TLS 1.3 in transit; HSTS, CSP, `Referrer-Policy` — **P0 · 2 SP · Dep:** A1.1 · **DoD:** response test asserts all three headers; TLS 1.2 rejected.
  - **I1.2.2** CORS allowlist — **P0 · 1 SP · Dep:** I1.2.1 · **DoD:** unknown origin rejected (test).
- **I1.3** Rate limiting — **P0 · 5 SP · Dep:** A1.1, B3.1
  - **DoD:** limits live in shared storage — in-memory resets per invocation (MVP-04).
  - **I1.3.1** Per-IP and per-account limits on auth, search, booking — **P0 · 3 SP · Dep:** B3.1 · **DoD:** burst tests return `429` + `Retry-After` on each route; limits survive a cold start.
  - **I1.3.2** 429 surfaced in the UI — **P0 · 2 SP · Dep:** I1.3.1 · **DoD:** countdown rendered, no error wall, no auto-retry (test).
- **I1.4** Data protection — **P0 · 5 SP · Dep:** F1.3
  - **DoD:** money and personal data posture verified, not assumed.
  - **I1.4.1** Encryption at rest verified on DB/storage provider — **P0 · 2 SP · Dep:** — · **DoD:** provider config evidence attached (NFR-14).
  - **I1.4.2** No PAN anywhere — log/DB/outbox fixture test — **P0 · 3 SP · Dep:** F1.3 · **DoD:** test scans all sinks for card-shaped data; zero hits (NFR-13).

#### US-I2 · Performance and load validation

**Priority:** P0 · **Estimate:** 11 SP · **Dependencies:** US-E2, US-C1 · **Covers:** NFR-01/02/03/04
**Definition of Done:**
- [ ] Search p95 ≤ 500 ms evidenced under load (NFR-01)
- [ ] 10,000 concurrent users / 2,000 TPS without degradation (NFR-03)
- [ ] `booking_tx p99 < 50 ms`, `deadlocks_total = 0`, `pool_waiting = 0`
- [ ] Perf budgets enforced in CI so regressions fail the build

**Tasks:**

- **I2.1** Performance budgets — **P0 · 5 SP · Dep:** US-C1
  - **DoD:** budgets are executable, not aspirational.
  - **I2.1.1** Search p95 ≤ 500 ms measured — **P0 · 3 SP · Dep:** US-C1 · **DoD:** load-test evidence attached; breach raises the NFR-01 alarm.
  - **I2.1.2** CI perf budgets (TTFB, no client waterfalls) — **P0 · 2 SP · Dep:** I2.1.1 · **DoD:** budget script runs in CI and fails on regression.
- **I2.2** Peak load test — **P0 · 6 SP · Dep:** I2.1, US-E2
  - **DoD:** the concurrency target is proven against the real topology (pooler included).
  - **I2.2.1** 10,000 concurrent users / 2,000 TPS run — **P0 · 3 SP · Dep:** I2.1 · **DoD:** sustained run with no degradation; report attached.
  - **I2.2.2** Booking-transaction invariants under load — **P0 · 3 SP · Dep:** I2.2.1 · **DoD:** `booking_tx p99 < 50 ms`, `deadlocks_total = 0`, `pool_waiting = 0` asserted; V1-style race re-run green at peak.

#### US-I3 · Operability and release readiness

**Priority:** P0 · **Estimate:** 10 SP · **Dependencies:** US-G2, US-A3, US-I1 · **Covers:** NFR-05/06/24, PRD-01
**Definition of Done:**
- [ ] Restore tested — evidence shows RTO ≤ 15 min, RPO ≤ 1 min
- [ ] Runbook covers booking, payment, and email failure modes
- [ ] Dashboards and alerts deployed and proven to fire

**Tasks:**

- **I3.1** Backup and restore — **P0 · 5 SP · Dep:** US-I1
  - **DoD:** recovery is demonstrated, not documented.
  - **I3.1.1** Managed backup tier verified + restore executed — **P0 · 3 SP · Dep:** US-I1 · **DoD:** a real restore into a scratch environment passes (PRD-01 closed).
  - **I3.1.2** RTO/RPO evidence documented — **P0 · 2 SP · Dep:** I3.1.1 · **DoD:** timings recorded against NFR-06 and attached to the release.
- **I3.2** Runbook and alerting — **P0 · 5 SP · Dep:** US-G2, US-A3
  - **DoD:** an on-call engineer can act without reading the source.
  - **I3.2.1** Runbook for booking/payment/email failure modes — **P0 · 3 SP · Dep:** US-G2 · **DoD:** each critical alert links to a runbook section with diagnosis and action.
  - **I3.2.2** Dashboards + alerts deployed — **P0 · 2 SP · Dep:** I3.2.1 · **DoD:** booking errors, webhook failures, outbox backlog, and pool saturation each have a panel and a firing rule.

#### US-I4 · Accessibility and responsive release pass

**Priority:** P1 · **Estimate:** 3 SP · **Dependencies:** US-D1, US-E4 · **Covers:** NFR-20/21
**Definition of Done:**
- [ ] axe clean across every core route
- [ ] Screen-reader labels verified on the seat map and checkout
- [ ] Core flows usable on a mobile viewport; no open P0/P1 a11y defects at release

**Tasks:**

- **I4.1** Accessibility sweep — **P1 · 2 SP · Dep:** US-D1, US-E4
  - **DoD:** accessibility is proven across the whole journey, not just components.
  - **I4.1.1** axe clean across search → seat map → checkout → booking detail — **P1 · 2 SP · Dep:** US-E4 · **DoD:** CI job runs axe on all core routes with zero violations (or documented waivers).
- **I4.2** Responsive verification — **P1 · 1 SP · Dep:** I4.1
  - **DoD:** mobile-first claim checked on real viewports (NFR-21).
  - **I4.2.1** Core flows verified at 360 px and 768 px — **P1 · 1 SP · Dep:** I4.1 · **DoD:** screenshots + interaction test green at both widths.

---

## 4. Readiness and sequencing

**Definition of Ready (entry gate for any item):**
- Dependencies in its Dep field are merged.
- Its endpoint/DTO shape exists in `api/openapi.yaml` — or the item *is* the one that creates it.
- External provider decisions (**Q3–Q5**) are resolved, or the item explicitly ships against a mock (US-F1 already does).
- Not-ready outcome: **split the item, don't start it.**

**Parallel lanes (after EP1):**

| Lane A | Lane B | Lane C |
|---|---|---|
| EP2 accounts & MFA | EP3 search (needs seed fixture — **Q1 ✅**) | EP8 operator tooling (**Q1 ✅ — chosen, launch-blocking**) |

EP5 starts the moment US-E1's dependencies (A2.2, B3.1, C3.1) land — it is the critical path. EP6/EP7/EP9 follow in order; EP8's H1 can also start once B3.1 lands.

## 5. Traceability

### 5.1 Use case → epic/story

| Use case | Feature | Stories |
|---|---|---|
| UC-01 | Registration | US-B1 |
| UC-02 | Login | US-B2, US-B3 |
| UC-03 | Train Search | US-C1, US-C2, US-C3 (+ US-C4 *gated*) |
| UC-04 | Seat Selection | US-D1, US-D2 (+ US-D3 *gated*) |
| UC-05 | Booking | US-E1, US-E2, US-E3, US-E4 |
| UC-06 | Payment | US-F1, US-F2, US-F3 |
| UC-07 | Email Confirmation | US-G1, US-G2 |
| UC-08 | Operator Management | US-H1, US-H2, US-H3, US-H4 |
| PRD §6 Foundation | — | US-A1, US-A2, US-A3 |
| NFRs / release | — | US-I1, US-I2, US-I3, US-I4 |

### 5.2 FR coverage (in scope)

| FR | Story | FR | Story | FR | Story |
|---|---|---|---|---|---|
| FR-01 | US-C1 | FR-11 | US-F1 | FR-25 (confirm) | US-G1, US-G2 |
| FR-02 | US-C1, US-C2 | FR-12 | US-F2 | FR-27 | US-B1, US-B2 |
| FR-03 | US-C2, US-D1 | FR-13 | US-F3 | FR-28 (history) | US-E4, US-G1 |
| FR-04 | US-C3 | FR-14 | US-E1, US-E2, US-F1 | FR-31 | US-H3 |
| FR-05 | US-E1 | FR-17 (email) | US-G1 | FR-32 | US-H1, US-H2 |
| FR-06 | US-D2, US-E3 | FR-23 | US-E3 | FR-36 | US-H4 |
| FR-07 | US-D1 | FR-08 | US-E1, US-E2 | FR-37 | US-H1 |
| FR-09 | US-E1 | | | | |

**NFR anchors:** NFR-01/03/04 → US-I2 · NFR-07/09/12 → US-A2, US-E2 · NFR-08 → US-C1.3, US-F3.3 · NFR-10 → US-H2.3 · NFR-11 → A2.1.2 · NFR-13/14/18 → US-I1 · NFR-15/16 → US-B2, US-B3 · NFR-20/21 → US-I4 · NFR-23/24 → US-A3, US-I3.2 · NFR-25 → A1.1.3 · NFR-28 → US-C3.

## 6. Scope deltas and open decisions

### 6.1 Deferred from the MVP (PRD v1.0 §6 → now recorded in `prd.md` §6.2)

These were cut by `mvp-scope.md` §1 and are now explicitly deferred in `prd.md` §6.2. Each needs stakeholder sign-off before it re-enters scope — silently dropping them is not acceptable, and silently re-adding them is equally not acceptable.

| Deferred item | FRs | Disposition |
|---|---|---|
| Cancellation & reschedule | FR-19, FR-20, FR-22 | **Deferred** (mvp-scope §2) — Phase 2 |
| Refunds (user/operator-initiated) | FR-20, FR-21, FR-34 | **Deferred** — except the *system-initiated* return in US-F2.2.2 (BR-15); see Q8 |
| QR e-ticket + SMS/wallet delivery | FR-16, FR-17 (partial), FR-18 | **Deferred** — email confirmation only; see Q9 |
| Notifications (reminders, disruption, prefs) | FR-25, FR-26 | **Deferred** — transactional confirmation email only |
| Admin dashboard & report exports | FR-30, FR-35 | **Deferred** (mvp-scope §3.1) — Phase 2 |
| Promo codes / fare rules / invoices | FR-10, FR-15, FR-33 | **Deferred** — flat fare |
| Profile extras: saved passengers, rebook, account deletion | FR-28 (saved passengers/rebook only — **booking history stays in MVP**), FR-29 | **Deferred** — not in any UC |

### 6.2 Open decisions blocking or shaping items

| # | Decision | Affects | Interim rule |
|---|---|---|---|
| **Q1** ✅ *resolved 2026-12-12* | Seeded schedule data vs. operator tooling launch-blocking | US-H1, US-C1 dependency | **RESOLVED: operator tooling (FR-37) is in the MVP.** US-H1 stays **P0, 16 SP, S8, launch-blocking** — the "drop H1.1/H1.2 to Phase 2 if seeding is accepted" contingency is **void**. The S3 seed script is a **dev/test fixture**, not the data strategy. Full rationale: `prd.md` §8 |
| **Q2** ✅ *resolved 2026-12-12* | Operator cancels a train with no `CANCELLED` state | post-MVP | **Default adopted: out of MVP.** No `CANCELLED` state ships; reopening needs a scope re-baseline |
| **Q3** ✅ *resolved 2026-12-12* | Payment provider | US-F1, US-F2 | **Default adopted: Stripe.** Ship port + mock; only the adapter waits |
| **Q4** ✅ *resolved 2026-12-12* | Email provider | US-G1 | **Default adopted: Resend.** Ship dispatcher behind provider config |
| **Q5** ⚠️ *blocked on (A)* | Postgres provider | A2.3.3 (pooled endpoint) | **Cannot be defaulted** — `PROJECT_CONTEXT.md` names MongoDB, superseding the Postgres question. Interim: must offer a pooler (MVP-01) if Postgres is reaffirmed |
| **Q6** ✅ *resolved 2026-12-12* | `MAX_SEATS_PER_BOOKING` value | E1.2.3, D1.2.1 | **Default adopted: 9 — confirmed, not provisional.** The guard ships at 9 and the value stays runtime configuration |
| **Q7** ⚠️ *blocked on (A)* | Deployment: `prd.md` §6 says modular monolith + Docker; `PROJECT_CONTEXT.md` says Express → Railway + React SPA → Vercel | EP1 scaffold | **Cannot be defaulted** — contradicts accepted ADR-001/ADR-010, and `docs/README.md` requires a superseding ADR that does not exist. **Resolve before A1.1**; backlog stays platform-neutral (cron, pooling) |
| **Q8** ✅ *resolved 2026-12-12* | BR-15 auto-return vs. `refunds` table cut | F2.2.2 | **Default adopted: minimal system-initiated return.** No `refunds` table; user-facing refunds stay out |
| **Q9** ✅ *resolved 2026-12-12* | Is a signed QR e-ticket launch-required? | §6.1 | **Default adopted: no.** Email confirmation only; adds no story and no SP |

## 7. Release DoD (once, before production)

- [ ] All **P0** stories (338 SP) done; P1 done or explicitly accepted with a dated follow-up; no P2 started without its trigger.
- [ ] Concurrency proof suite (US-E2) green in CI — **this never regresses.**
- [ ] All UC-01…UC-08 acceptance criteria green end-to-end against a staging environment.
- [ ] Load evidence attached (US-I2) and security findings closed with links (US-I1).
- [ ] Restore tested (US-I3.1); runbook, dashboards, and alerts live.
- [ ] Spec regenerated and diffed; generated client compiles (ADR-007).
- [ ] §6.1 deltas signed off by the stakeholder — no silent scope loss.
- [ ] Open decisions Q1–Q9 each resolved or explicitly deferred with an owner. *(**Q1 ✅** resolved 2026-12-12; **Q6** remains provisional.)*

---

*Sources: `docs/prd.md` v2.0 · `docs/use-cases.md` v2.0 · `docs/user-stories.md` v2.0 (stories + acceptance criteria) · `docs/mvp-scope.md` (constraints, Q1–Q7) · `docs/sprint-plan.md` (DoD conventions, capacity baseline). Story IDs follow the `US-<epic-letter><n>` scheme; a migration map from the legacy `US-01…US-33` numbering (still used by `domain-model.md`, `architecture.md`, `milestones.md`) is appended to `docs/user-stories.md`.*
