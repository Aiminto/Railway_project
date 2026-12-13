# Sprint Plan — Railway Ticket Booking System (MVP)

| Field | Value |
|---|---|
| **Status** | Draft v1.0 — proposed |
| **Date** | 2026-12-11 |
| **Sources** | `docs/product-backlog.md` v1.0 (9 epics · 30 stories · 78 tasks · **349 SP**) · `docs/milestones.md` v1.0 · `docs/use-cases.md` v1.0 |
| **Shape** | **9 delivery sprints × 2 weeks (S1–S9, weeks 1–18) + 1 buffer sprint (S10, weeks 19–20)** |
| **Team** | **Solo developer**, full-time |
| **Supersedes** | The previous 12-sprint / 537 SP team plan — retired with the reduced MVP (`mvp-scope.md` §5): it planned refunds, reschedule, partitioning, and a 3-person team that no longer exists |

**Legend:** `US-*` user story · `X.n.m` task/subtask ID from `product-backlog.md` · `UC-*` use case · `G*` milestone gate from `milestones.md` §10

---

## 1. Planning basis

### 1.1 Capacity (solo developer)

| Measure | Value |
|---|---|
| Sprint length | 2 weeks |
| Sustainable rate | **18–20 SP/week** → **36–40 SP/sprint** |
| Planned total | **341 SP scheduled** + **8 SP gated** = **349 SP** |
| Average sprint load | 37.9 SP (band: 32–43) |
| Buffer | S10 (2 weeks) — contingency only, **never pre-loaded with scope** |

> **Calibration caveat.** The retired team plan assumed 18 SP/engineer/*sprint*. This plan runs ~2× that per sprint because (a) it is one person on one thread of work, and (b) SP here roll up from 1–3 SP subtasks (`product-backlog.md` §1.3) on a different decomposition than the old backend/frontend split. **Fallback trigger:** if two consecutive sprints deliver < 30 SP, re-baseline to **12 sprints / 24 weeks** and notify the stakeholder — do not silently absorb slippage (risk `CAP-01`).

### 1.2 Priority → MoSCoW

| Mark | Backlog priority | Rule |
|---|---|---|
| 🔴 **Must Have** | P0 | Launch-blocking. Correctness, security, money path. **Cannot be descoped, deferred, or carried without re-planning the sprint.** |
| 🟡 **Should Have** | P1 | Quality/operability. Has a workaround; may slip one sprint. First thing cut under pressure. |
| ⚪ **Nice To Have** | P2 (gated) | **Do not start until the trigger fires.** Not scheduled — listed only so nobody builds it early. |

**Drop order under pressure:** Nice → Should → *never* Must. A sprint that cannot fit its Must Haves is **re-planned at the sprint boundary**, not crashed.

**Provisional marker — `⏳` (none in use as of 2026-12-12).** Work whose shape or existence depends on an unresolved open decision is **provisional by default**: it may be scheduled for capacity, but **must not start** until the decision is recorded in `prd.md` §8. Provisional items are listed in §7. **§7 is currently empty** — Q1 resolved toward operator tooling and Q6 at its default of 9, both on 2026-12-12.

### 1.3 Definition of Done — tiers

**Item DoD** is inline in `product-backlog.md` (binary and checkable). Above it:

**Sprint DoD (every sprint):**
1. All 🔴 Must Have stories for the sprint merged to `main`; a slipped Must Have **blocks sprint close** and is re-planned before anything new is pulled.
2. CI green on `main`: lint · typecheck · unit · integration · **spec-drift** · guard-coverage.
3. Spec regenerated and diffed; generated client compiles (ADR-007).
4. `uq_active_seat_claim` proof test (`23505`) and the concurrency suite still green — **this never regresses in any sprint**.
5. Every applicable `use-cases.md` acceptance criterion for stories completed this sprint is green as an automated test.
6. Sprint report: committed vs delivered SP, carry-over **with a reason**, updated dependency board.
7. No new P0/P1 security finding left unowned (`security-review.md`).

**Release DoD (once — S9/S10):** `milestones.md` G6 + `product-backlog.md` §7.

### 1.4 Definition of Ready (entry gate)

- Dependencies in §4 are merged.
- Endpoint/DTO shape exists in `api/openapi.yaml` (or the story *is* the one that creates it).
- External gates: **all cleared 2026-12-12** — **Q1 ✅** operator tooling (S3 fixture cleared) · **Q3 ✅ Stripe** and **Q4 ✅ Resend** (S6 gate cleared) · **EP9 backlog expansion ✅** (closed early, 2026-12-11).
- **No story in this plan is provisional.** Every decision that gated work is recorded in `prd.md` §8 — Q1, Q2, Q3, Q4, Q6, Q8, Q9 resolved at their defaults; **Q5/Q7 remain open only as stack divergence (A)**, which gates scaffold task A1.1 and no sprint here.
- Not ready → **split the story, don't start it.**

### 1.5 Solo working agreements

- **WIP limit: 1 Must-Have story in progress + 1 in review.** No parallel lanes — "parallel" in the backlog means interleaved, which costs throughput.
- Frontend and backend work stays **inside the same story** (no FE/BE handoff to yourself); finish a story end-to-end before starting the next.
- Fridays (or the last half-day of each sprint): CI hygiene, spec diff, carry-over triage, backlog refinement for the next sprint.
- **Schedule reserve is not scope:** the plan runs ~1 week ahead of `milestones.md` from S1 — that week stays as reserve (§5).

---

## 2. Sprint overview

| Sprint | Window | Milestone | Focus | Stories | SP | Exit gate |
|---|---|---|---|---|---|---|
| **S1** | W1–2 | **M1** | Foundation: repo, CI, contract, schema, invariant, observability | A1, A2, A3 | **39** | **G1** — `uq_active_seat_claim` proven; drift gate red on drift; pooled-connection evidence |
| **S2** | W3–4 | **M2** | Registration with OTP; sessions (JWT + rotating refresh) | B1, B2 | **32** | UC-01/UC-02 ACs green; refresh-reuse revokes family |
| **S3** | W5–6 | **M2 → M3** | RBAC + MFA; search core; fare display (server-side) | B3, C1, C3.1 | **34** +3⚑ | **G2** — default-deny + role matrix in CI; MFA gates privileged login |
| **S4** | W7–8 | **M3 → M4** | Availability + seat-map reads; interactive seat map; booking transaction | C2, D1, E1 | **40** | **G3** — search p95 ≤ 500 ms; `POST /bookings` atomic with `23505 → 409` |
| **S5** | W9–10 | **M4** | Concurrency proofs; expiry (lazy + cron); checkout & history | E2, E3, E4 | **35** | **G4a** — 200-way race → 1 winner; idempotent replay; expiry self-healing |
| **S6** | W11–12 | **M4 → M5** | Hold countdown + conflict recovery; payment port + pay UI; outbox email core | D2, F1, G1 | **40** | **G4 (M4 exit)** — UC-04 + UC-05 ACs green; **G5a** — pay → `PENDING` until webhook |
| **S7** | W13–14 | **M5** | Webhook confirmation; failure recovery; email resilience; total-integrity proof | F2, F3, G2, C3.2 | **38** | **G5 (M5 exit)** — forged webhook rejected; duplicate → one effect; email end-to-end |
| **S8** | W15–16 | **M6** | Operator console: trains/schedules, inventory, lookup, audit | H1, H2, H3, H4 | **43** | **G6a** — UC-08 rejection cases green; audit append-only |
| **S9** | W17–18 | **M6** | Release readiness: security, performance, ops, go-live | I1–I4 | **40** | **G6 (release)** — `milestones.md` §10 final gate |
| **S10** | W19–20 | — | **Buffer / contingency** — defect burn-down, rework, unplanned blockers | — | 0 | Delivery complete; no new scope |
| | | | | **30 stories** | **341 + 8 gated = 349** | |

**Not scheduled (gated — ⚪ Nice To Have):**

| Story | SP | Trigger — do not start until it fires |
|---|---|---|
| **US-C4** Read-through availability cache | 5 | Measured `/search` p95 > 500 ms in a production-like load test |
| **US-D3** Soft holds for instant feedback | 3 | Seat-conflict rate > 2% of booking attempts in load test |

**⚑ Plan-level tasks (not in the 349 SP — add to backlog at refinement):**

| Sprint | Task | Est. | Why |
|---|---|---|---|
| S3 | **Seed schedule/seat data — development/test fixture** (Q1 ✅ resolved *toward operator tooling*; this is **not** the data strategy) | 3 SP | C1 has no data without it — hard dependency |
| S7 | **Expand EP9** in `product-backlog.md` to task/subtask depth — ✅ **done 2026-12-11** (all 9 epics now at full task/subtask depth) | — | Entry criterion for S9 — **closed early** |

---

## 3. Dependency and critical path

**Critical path:** `S1 (A2.2) → S2 (B1) → S3 (B3) → S4 (E1) → S5 (E2/E3) → S6 (F1) → S7 (F2) → S8 (H1) → S9 (I*)`

- **Fast lane:** C1/C3 start in S3 alongside B3 (EP3 depends on EP1 only) — this is what puts the plan one week ahead of `milestones.md`.
- **Cross-sprint dependency flagged:** `C3.2.1` (displayed total == charged total) carries a **stale task ID** in the backlog (`Dep: F6.2.1` — an artifact of the retired plan). Reconciled here to **`F1.3.2`**; the proof therefore lands in **S7**, not with the rest of C3. *Backlog edit required at refinement.*
- **Sequencing rules:** a milestone gate (G1–G6) must be green before the next milestone's Must-Have work starts — except S3, which may start after G1 only.
- **`apps/api` retention:** the integration suite (`V1` race, `V9` idempotency, `RC-03` expiry) is ported in **S5**; deletion is a **S9/S10 decision** — never earlier (risk `MVP-05`, Blocker).

---

## 4. Sprints

### S1 · Foundation — weeks 1–2

**Goal:** Prove the platform before any feature work — reproducible build, contract-first pipeline, and a schema whose correctness-critical constraint is real, tested, and proven against the pooled connection (disproving `MVP-01` before a single feature line exists).

**Stories:**

| ID | Story | SP | Mark | Deps |
|---|---|---|---|---|
| US-A1 | Repository, CI, and contract-first pipeline | 13 | 🔴 Must | — |
| US-A2 | Database schema and the seat-uniqueness invariant | 18 | 🔴 Must | A1.1 |
| US-A3 | Observability baseline | 8 | 🔴 Must | A1.3 |

**Tasks:**

- **A1.1** Application scaffold and CI pipeline — 5 SP
  - A1.1.1 Repository, toolchain, pinned Node/pnpm (2) 🔴 · A1.1.2 Lint/typecheck/unit jobs in CI (2) 🔴 · A1.1.3 Feature-flag configuration (1) 🟡 *Should Have*
- **A1.2** OpenAPI contract and drift gate — 5 SP 🔴
  - A1.2.1 Author `api/openapi.yaml` for all MVP endpoints (3) · A1.2.2 Spec-drift check job (1) · A1.2.3 Generated typed client (1)
- **A1.3** HTTP conventions: envelope, errors, correlation — 3 SP 🔴
  - A1.3.1 Response envelope + validation error model (2) · A1.3.2 `X-Correlation-Id` generation and echo (1)
- **A2.1** Core schema migration — 8 SP 🔴
  - A2.1.1 Ten MVP tables + FKs (3) · A2.1.2 Enums + booking status machine, no `CANCELLED` (2) · A2.1.3 Uniqueness: PNR, idempotency key, seat identity (2) · A2.1.4 Idempotent migration tooling (1)
- **A2.2** Partial unique index — the double-booking guarantee — 5 SP 🔴
  - A2.2.1 `uq_active_seat_claim … WHERE status='ACTIVE'`, byte-for-byte, no `travel_class` (3) · A2.2.2 Constraint proof test asserting `23505` (2)
- **A2.3** Database roles, timeouts, pooling — 5 SP 🔴
  - A2.3.1 Least-privilege app role (2) · A2.3.2 Statement/lock/idle timeouts on the **pooled** connection (2) · A2.3.3 Pooled connection string validated — 50 cold invocations, zero exhaustion (1)
- **A3.1** Structured logging with redaction — 3 SP 🔴
  - A3.1.1 JSON logs + token/PNR/email redaction fixtures (2) · A3.1.2 Correlation ID propagation (1)
- **A3.2** Health checks and alerting — 5 SP 🔴
  - A3.2.1 Health endpoint + external synthetic check (2) · A3.2.2 Internal-only metrics endpoint (2) · A3.2.3 Alert rules: booking errors, webhook failures, outbox backlog (1)

**Estimated Story Points:** **39** (38 🔴 + 1 🟡)
**Dependencies:** none — this is the first sprint. Internal order is strict: A1.1 → A1.2/A1.3 → A2 → A3.
**Exit gate (→ G1):**
- [ ] Clean clone → install → build → test green locally and in CI
- [ ] Schema applies to an empty DB; re-run is a no-op (checksum)
- [ ] Duplicate `ACTIVE` claim test asserts `23505` (evidence linked)
- [ ] Deliberate spec drift fails CI; generated client compiles
- [ ] App role denied on `seat_claims` DELETE / `audit_logs` UPDATE; timeouts verified through the pooler
- [ ] 50 sequential cold invocations exhaust zero connections (`MVP-01` disproven)
- [ ] Redaction fixtures green; each alert rule proven to fire synthetically

---

### S2 · Accounts and sessions — weeks 3–4

**Goal:** Deliver registration (UC-01) and sessions (UC-02) — OTP-verified accounts, short-lived JWTs, rotating refresh with reuse detection — so every later story can trust authentication.

**Stories:**

| ID | Story | SP | Mark | Deps |
|---|---|---|---|---|
| US-B1 | Register with OTP | 16 | 🔴 Must | A2.1, A1.2 |
| US-B2 | Sign in with short-lived JWT and rotating refresh | 16 | 🔴 Must | B1.1 |

**Tasks:**

- **B1.1** Registration endpoint with pending account — 5 SP 🔴 · B1.1.1 Input validation + pending user row (3) · B1.1.2 OTP generation, hashing, expiry (2)
- **B1.2** OTP verification and activation — 5 SP 🔴 · B1.2.1 Verify + activate as `PASSENGER` (2) · B1.2.2 Resend limit, attempt cap, cooldown (2) · B1.2.3 OTP-service failure leaves no usable account (1)
- **B1.3** Anti-enumeration and rate limiting — 3 SP 🔴 · B1.3.1 Uniform responses for existing vs new identifiers (2) · B1.3.2 Rate limit → `429`, zero OTP calls (1)
- **B1.4** Registration UI — 3 SP 🔴 · B1.4.1 Two-step form with resend cooldown, Playwright (2) · B1.4.2 Field errors from `details[]` (1)
- **B2.1** Login endpoint — 5 SP 🔴 · B2.1.1 argon2id + short-lived access token, timing-equivalent errors (3) · B2.1.2 Rotating refresh cookie with attribute test (2)
- **B2.2** Refresh rotation with reuse detection — 5 SP 🔴 · B2.2.1 Rotation recorded in `refresh_sessions` (3) · B2.2.2 Replayed refresh revokes session family → `401` + security event (2)
- **B2.3** Logout and session revocation — 3 SP 🔴 · B2.3.1 Logout revokes presented session (2) · B2.3.2 Independent concurrent sessions (1)
- **B2.4** Sign-in UI and session bootstrap — 3 SP 🔴 · B2.4.1 Login page + silent refresh (5×`401` → 1 refresh call) (2) · B2.4.2 Session bootstrap, safe logout redirect (1)

**Estimated Story Points:** **32** (all 🔴)
**Dependencies:** S1 (A2.1 users table, A1.2 contract). B2 starts after B1.1 merges — sequence within the sprint, do not parallelize.
**Exit gate:**
- [ ] All five UC-01 Gherkin ACs green as automated tests
- [ ] All six UC-02 Gherkin ACs green as automated tests
- [ ] No half-activated account after a simulated OTP-provider outage
- [ ] Public registration as `OPERATOR`/`ADMIN` → `403`
- [ ] Refresh cookie attributes pass; login body contains no refresh token; replay revokes the family
- [ ] Registration issues no session token

---

### S3 · Authorization, MFA, and search core — weeks 5–6

**Goal:** Close the security blockers (`SEC-02`/`SEC-03`: default-deny, executable role matrix, MFA for privileged roles) while opening the fast lane into search — the first user-visible value.

**Stories:**

| ID | Story | SP | Mark | Deps |
|---|---|---|---|---|
| US-B3 | Role-based access control and MFA | 16 | 🔴 Must | B2.1 |
| US-C1 | Search for a train | 13 | 🔴 Must | A2.1 + **seed fixture (Q1 ✅)** |
| US-C3 *(partial)* | Fare transparency — **C3.1 only**; C3.2 split to S7 | 5 | 🔴 Must | C1.1 |
| ⚑ *Plan* | Seed schedule/seat data — dev/test fixture (Q1 ✅) | (3) | 🔴 Must | A2.1 |

**Tasks:**

- **B3.1** Default-deny authorization layer — 5 SP 🔴 · B3.1.1 Auth → role → ownership guard chain; ownership yields `404` never `403` (3) · B3.1.2 Public-route allowlist + CI guard-coverage check (2)
- **B3.2** Role matrix enforcement — 3 SP 🔴 · B3.2.1 Table-driven route × role → status test (2) · B3.2.2 Unknown role denied by default (1)
- **B3.3** MFA for `OPERATOR`/`ADMIN` — 5 SP 🔴 · B3.3.1 TOTP enrolment with QR (2) · B3.3.2 MFA gates privileged login, uniform error (2) · B3.3.3 Privileged sign-in audited (1)
- **B3.4** MFA challenge UI — 3 SP 🔴 · B3.4.1 Challenge dialog, Playwright (2) · B3.4.2 Uniform error, no oracle (1)
- ⚑ **Seed** Schedule + seat-map **fixture** script for dev/test — Q1 ✅ resolved 2026-12-12 (3) 🔴
- **C1.1** Search endpoint — 5 SP 🔴 · C1.1.1 `POST /search` validation bounds (3) · C1.1.2 Ranked results with seats + flat fare in minor units (2)
- **C1.2** Search UI — 5 SP 🔴 · C1.2.1 Form with URL-serialized parameters (3) · C1.2.2 Sortable results list (2)
- **C1.3** Empty and degraded states — 3 SP 🔴 · C1.3.1 Empty state with alternate dates (2) · C1.3.2 Search available when payments fail (1)
- **C3.1** Server-computed fare everywhere — 5 SP 🔴 · C3.1.1 Flat fare × seats, integer minor units (3) · C3.1.2 No client-side fare arithmetic — arch/lint test (2)

**Estimated Story Points:** **34** backlog + **3** plan-level = **37 effective**
**Dependencies:** S2 (B2.1); S1 (A2.1, A2.2); **Q1 ✅ resolved — the seed fixture is unblocked.**
**Exit gate (→ G2, M2 exit):**
- [ ] Unknown/missing role denied by default; CI fails when an unguarded route is added
- [ ] Role-matrix table test green; no token for `OPERATOR`/`ADMIN` without a valid MFA code
- [ ] Every privileged sign-in writes an audit row
- [ ] UC-03 ACs for search core green; search works with no session; sort persists in the URL
- [ ] Seed data present; a new schedule is searchable (setup for S4/S8)

---

### S4 · Availability, seat map, and the booking transaction — weeks 7–8

**Goal:** Land the correctness core: honest availability reads, the interactive seat map, and the single-transaction booking path where `23505` becomes `409` and nothing partial is ever written.

**Stories:**

| ID | Story | SP | Mark | Deps |
|---|---|---|---|---|
| US-C2 | Availability and seat-map reads | 11 | 🔴 Must | C1.1, A2.2 |
| US-D1 | Interactive seat map and selection | 13 | 🔴 Must | C2.2 |
| US-E1 | Create a booking atomically | 16 | 🔴 Must | A2.2, B3.1, C3.1 |

**Tasks:**

- **C2.1** Availability endpoint — 5 SP 🔴 · C2.1.1 Direct count over ≤ 100 seats, `ACTIVE` only, never negative (3) · C2.1.2 Query-plan test — index usage, no seq scan (2)
- **C2.2** Seat-map endpoint — 3 SP 🔴 · C2.2.1 `GET /trains/{scheduleId}` per-seat state, expired holds read free (2) · C2.2.2 Unknown schedule → `404` (1)
- **C2.3** Route suggest typeahead — 3 SP 🟡 *Should Have* · C2.3.1 Ranked suggestions within budget (2) · C2.3.2 Negative cache for unknown stations (1)
- **D1.1** Seat map component — 8 SP 🔴 · D1.1.1 Carriage grid, five seat states (3) · D1.1.2 Keyboard + screen-reader support, axe clean (3) · D1.1.3 Interaction latency ≤ 100 ms in CI (2)
- **D1.2** Selection and auto-assignment — 5 SP 🔴 · D1.2.1 Exact seat or auto-assign (carriage → seat) up to `MAX_SEATS_PER_BOOKING` (3) · D1.2.2 Property test: 100 auto-assignments, zero invalid picks (2)
- **E1.1** Canonical booking transaction — 8 SP 🔴 · E1.1.1 One tx: booking + claims + outbox, no network I/O (3) · E1.1.2 `SET LOCAL` timeouts; no `inventory` UPDATE on this path (3) · E1.1.3 `23505 → 409 SEAT_UNAVAILABLE`, no SQLSTATE leak (2)
- **E1.2** `POST /bookings` with idempotency — 5 SP 🔴 · E1.2.1 Required `Idempotency-Key`; replay returns same PNR (3) · E1.2.2 Key reuse, different payload → `409` (1) · E1.2.3 `MAX_SEATS_PER_BOOKING` guard (1)
- **E1.3** Booking reads with ownership — 3 SP 🔴 · E1.3.1 Ownership predicate in SQL (2) · E1.3.2 Non-owner → `404` never `403` (1)

**Estimated Story Points:** **40** (37 🔴 + 3 🟡)
**Dependencies:** S1 (A2.2), S3 (B3.1, C3.1, seed), S1 (A1.2.3 client).
**Exit gate (→ G3, M3 partial + M4 core):**
- [ ] UC-03 ACs green incl. cache-disabled case; search p95 ≤ 500 ms evidenced
- [ ] Availability counts `ACTIVE` claims only; never negative; seat-map reads treat expired holds as free
- [ ] One transaction inserts booking + claims + outbox — asserted; arch test proves no network I/O inside it
- [ ] `23505 → 409`, rollback leaves zero partial rows; idempotent replay returns the original PNR
- [ ] Cross-account read → `404` with zero booking data; seat map keyboard-operable and axe-clean

**🟡 Carry candidate:** US-C2.3 (typeahead) may slip to S5 without blocking the gate.

---

### S5 · Booking proofs, expiry, and checkout — weeks 9–10

**Goal:** Turn "it works" into "it is proven": the race suite that is the MVP's explicit guarantee, self-healing seat expiry, and the checkout path a passenger can actually complete.

**Stories:**

| ID | Story | SP | Mark | Deps |
|---|---|---|---|---|
| US-E2 | Prove the no-double-booking guarantee | 13 | 🔴 Must | US-E1 |
| US-E3 | Release seats from unpaid bookings | 11 | 🔴 Must | US-E1, cron (A1.1) |
| US-E4 | Checkout and booking self-service | 11 | 🔴 Must | US-E1, A1.2.3 |

**Tasks:**

- **E2.1** Concurrency race suite — 8 SP 🔴 · E2.1.1 200-way race → 1 winner, 199 × `23505` (3) · E2.1.2 Failed attempts leave zero orphan rows (3) · E2.1.3 Suite wired as a merge requirement, ≤ 2 min (2)
- **E2.2** Idempotency and cache-independence proofs — 5 SP 🔴 · E2.2.1 N parallel replays → one booking, one PNR (2) · E2.2.2 Full flow green with KV stopped/flushed (2) · E2.2.3 `deadlocks_total = 0` asserted (1)
- **E3.1** Lazy expiry on read — 5 SP 🔴 · E3.1.1 `expires_at <= now()` reads as free (frozen DB clock) (3) · E3.1.2 Status flip + claim release commit together (2)
- **E3.2** Cron backstop sweep — 4 SP 🔴 · E3.2.1 Single-flight `FOR UPDATE SKIP LOCKED` + DB clock (3) · E3.2.2 Two schedulers → each booking expired exactly once (1)
- **E3.3** Expiry safety — 2 SP 🔴 · E3.3.1 Re-run never touches `CONFIRMED`/`COMPLETED` (1) · E3.3.2 Cron interval vs 10-min hold verified — **`MVP-02` closed** (1)
- **E4.1** Checkout review and submit — 6 SP 🔴 · E4.1.1 Review page: per-traveller details, server total (3) · E4.1.2 Idempotency key per checkout intent (2) · E4.1.3 Submit → `201 {pnr, expiresAt}`; key-reuse refetch, never silent re-submit (1)
- **E4.2** Booking history and detail — 5 SP 🔴 · E4.2.1 Paginated own-bookings list (3) · E4.2.2 Detail with status; foreign PNR → 404 page (2)

**Estimated Story Points:** **35** (all 🔴)
**Dependencies:** S4 (E1.1/E1.2/E1.3 merged first — E2/E3/E4 all hang off E1); S1 (A1.1 cron config, A1.2.3).
**Exit gate (→ G4a):**
- [ ] 200 concurrent claims of one seat → exactly 1 winner; suite required for merge
- [ ] Post-race row counts = pre-race + single winner (INV-S05); `deadlocks_total = 0`
- [ ] Same-key replay × N → one booking; full flow green with cache disabled (INV-S06)
- [ ] Lazy expiry frees seats with cron disabled; cron flips rows exactly once under two schedulers
- [ ] **`apps/api` port of `V1` / `V9` / `RC-03` merged and green** (`MVP-05` satisfied — `apps/api` may only be deleted after S9 go/no-go)
- [ ] Checkout → history completable in ≤ 3 interactions from results (NFR-22)

---

### S6 · Hold UX, payment port, and confirmation email — weeks 11–12

**Goal:** Close Milestone 4 (hold countdown + conflict recovery) and open Milestone 5: the payment port with a pay flow that **never** confirms on a client report, plus the outbox-driven confirmation email.

**Stories:**

| ID | Story | SP | Mark | Deps |
|---|---|---|---|---|
| US-D2 | Hold countdown and conflict recovery | 11 | 🔴 Must | D1.1, E1.1, E3.1 |
| US-F1 | Pay through the provider port | 16 | 🔴 Must | US-E1, A1.2 · **Q3** |
| US-G1 | Outbox-driven confirmation email | 13 | 🔴 Must | US-E1, A2.1 · **Q4** |

**Tasks:**

- **D2.1** Countdown from server time — 5 SP 🔴 · D2.1.1 Render server `expiresAt`; ±5 min skew test (3) · D2.1.2 Urgency styling + polite `aria-live` announcement (2)
- **D2.2** Seat-conflict recovery — 3 SP 🔴 · D2.2.1 `409` → message + refreshed map, Playwright (2) · D2.2.2 Zero client auto-retry on `409` (1)
- **D2.3** Expired-hold UX — 3 SP 🔴 · D2.3.1 Expired view with one-click re-search (2) · D2.3.2 No error wall on expiry (1)
- **F1.1** `PaymentGateway` port + mock adapter — 5 SP 🔴 · F1.1.1 Port + mock; real adapter swappable, zero domain imports (3) · F1.1.2 Server-derived idempotency key + attempt cap (2)
- **F1.2** Pay endpoint — 5 SP 🔴 · F1.2.1 `POST /bookings/{pnr}/pay` → `202`; client success changes nothing (3) · F1.2.2 Ownership + hold-window guards (1) · F1.2.3 `GET /payments/{pnr}` status lookup (1)
- **F1.3** Payment UI (SAQ-A) — 6 SP 🔴 · F1.3.1 Hosted fields/redirect — no card input in our DOM (3) · F1.3.2 Amount shown before confirm (2) · F1.3.3 Return to `/checkout/[pnr]/status` (1)
- **G1.1** Outbox invariant assertions — 3 SP 🔴 · G1.1.1 Outbox row in same tx as `CONFIRMED` (2) · G1.1.2 Rollback → zero rows, zero emails (1)
- **G1.2** Cron dispatcher — 5 SP 🔴 · G1.2.1 `FOR UPDATE SKIP LOCKED` poll, two dispatchers never double-process (3) · G1.2.2 `processed_at` once; `attempts`/`last_error` recorded (2)
- **G1.3** Render and send — 5 SP 🔴 · G1.3.1 Confirmation email end-to-end to the provider (3) · G1.3.2 Booking visible in history matching the email (2)

**Estimated Story Points:** **40** (all 🔴)
**Dependencies:** S4 (E1), S5 (E3.1 for D2; E1.3 for F1.2 guards), S1 (A1.2 contract, A2.1 outbox table). **External gates: Q3 (payment provider) and Q4 (email provider) resolved before F1.2.1/G1.3.1 go live** — mocks are acceptable until then (DoR).
**Exit gate (→ G4, M4 exit · G5a, M5 start):**
- [ ] **G4 (Milestone 4 exit):** all UC-04 + UC-05 Gherkin ACs green; countdown immune to client clock skew; conflict path never dead-ends
- [ ] Pay call leaves booking `PENDING` — asserted; card data never in our DOM or DTOs
- [ ] Amount charged == amount displayed (server-owned, integer minor units)
- [ ] Outbox row commits with the state change; rollback produces no email; two dispatchers process zero rows twice
- [ ] UC-07 main-flow ACs green end-to-end against a real (or staging) provider

---

### S7 · Verified webhook, failure recovery, and email resilience — weeks 13–14

**Goal:** Finish Milestone 5: only a signature-verified webhook can confirm a booking; failures converge to the truth; every email is eventually delivered or alerting. Includes the split total-integrity proof.

**Stories:**

| ID | Story | SP | Mark | Deps |
|---|---|---|---|---|
| US-F2 | Confirm only on a verified webhook | 16 | 🔴 Must | US-F1, US-E1 |
| US-F3 | Recover from failed payments | 11 | 🔴 Must | US-F1, US-D2 |
| US-G2 | Delivery resilience and backlog alerting | 8 | 🔴 Must | US-G1, A3.2 |
| US-C3 *(remainder)* | C3.2 total-integrity proof (split from S3 — stale `F6.2.1` dep reconciled to `F1.3.2`) | 3 | 🔴 Must | F1.3.2 |
| ⚑ *Plan* | Expand **EP9** in the backlog to task depth (entry criterion for S9) | — | 🔴 Must | — |

**Tasks:**

- **F2.1** Webhook handler — 8 SP 🔴 · F2.1.1 Raw-body (`await req.text()`) constant-time signature verify; forged → `401` + zero state change (3) · F2.1.2 Dedupe on provider event id → `200` no-op (3) · F2.1.3 Amount/currency asserted against payments row (2)
- **F2.2** Confirm transaction — 5 SP 🔴 · F2.2.1 bookings → payments → outbox in one tx, `WHERE status='PENDING'`; 0 rows = no-op (3) · F2.2.2 Webhook on `EXPIRED` → reject + automatic return (2)
- **F2.3** Late-success and timeout safety — 3 SP 🔴 · F2.3.1 Late webhook after expiry never confirms (2) · F2.3.2 Gateway I/O outside any transaction (1)
- **F3.1** Failure handling server-side — 5 SP 🔴 · F3.1.1 Decline → `PAYMENT_FAILED`, booking stays `PENDING`, seats held (3) · F3.1.2 Retry reuses the same key → one charge (2)
- **F3.2** Status polling UI — 4 SP 🔴 · F3.2.1 Backoff polling, cancelled on unmount (2) · F3.2.2 `CONFIRMED` only from server reads (1) · F3.2.3 Failure copy + retry in hold window (1)
- **F3.3** Degradation and convergence — 2 SP 🔴 · F3.3.1 Gateway down → retry message, search unaffected (1) · F3.3.2 Timeout then refresh resolves once, never duplicated (1)
- **G2.1** Retry and dedupe — 5 SP 🔴 · G2.1.1 Transient failure retried until delivered (3) · G2.1.2 Triple redelivery → one email (2)
- **G2.2** Backlog alerting — 3 SP 🔴 · G2.2.1 Threshold alert on oldest unprocessed row (2) · G2.2.2 Bounce recorded without affecting booking (1)
- **C3.2** Total-integrity proof — 3 SP 🔴 · C3.2.1 Displayed-total == charged-total end-to-end (2) · C3.2.2 No post-payment fee — checkout snapshot (1)

**Estimated Story Points:** **38** (all 🔴)
**Dependencies:** S6 (F1, G1); S4 (E1); S1 (A3.2 alerting). **EP9 expansion must complete in this sprint** or S9 cannot start (DoR).
**Exit gate (→ G5, Milestone 5 exit):**
- [ ] Forged/missing signature → `401` with **zero** state change (asserted)
- [ ] Duplicate `event_id` → `200` + no-op; one confirmation, one outbox message
- [ ] Webhook for `EXPIRED` booking rejected, captured money returned exactly once; late webhook never confirms (V6-style)
- [ ] Decline keeps booking `PENDING` with seats held; same key → one charge ever (INV-M03)
- [ ] All UC-06 + UC-07 Gherkin ACs green; backlog alert fires synthetically; no DB transaction open during gateway calls
- [ ] **`PRR-01` closed:** every outbox row reaches `processed_at` or is alerting
- [ ] ⚑ EP9 expanded; spec regenerated; **G5 recorded in `milestones.md` §10**

---

### S8 · Operator console — weeks 15–16

**Goal:** Give operators their tooling (UC-08) — schedules, seat maps, guarded capacity edits, support lookup, immutable audit — with every rejection case green and MFA wrapping the whole console.

**Stories:**

| ID | Story | SP | Mark | Deps |
|---|---|---|---|---|
| US-H1 | Maintain trains, schedules, and seat maps | 16 | 🔴 Must | US-B3, A2.1, C1.1 |
| US-H2 | Adjust capacity safely | 11 | 🔴 Must | US-H1, A2.2 |
| US-H3 | Booking lookup for support | 8 | 🔴 Must | US-E1, US-B3 |
| US-H4 | Immutable audit log | 8 | 🔴 Must (H4.2 🟡) | A2.1, US-B3 |

**Tasks:**

- **H1.1** Admin train/schedule endpoints — 8 SP 🔴 · H1.1.1 `POST/PATCH /admin/trains`, stale version → `409`, MFA step-up + audit (3) · H1.1.2 Seat-map definition ≤ 100 seats, no class dimension (3) · H1.1.3 Claimed seats cannot be removed or renumbered (2)
- **H1.2** Admin console UI — 5 SP 🔴 · H1.2.1 Role-gated layout with MFA step-up; `403` renders guidance (3) · H1.2.2 Forms with `details[]` errors inline (2)
- **H1.3** Immediate visibility — 3 SP 🔴 · H1.3.1 New schedule searchable without redeploy (2) · H1.3.2 Idempotent re-sync of schedule data (1)
- **H2.1** Inventory update endpoint — 5 SP 🔴 · H2.1.1 `PUT /admin/inventory/{scheduleId}` with version guard (3) · H2.1.2 Reject capacity < active claims, message states count (2)
- **H2.2** Inventory editor UI — 3 SP 🔴 · H2.2.1 Version sent; stale `409` → reload + diff prompt (2) · H2.2.2 No optimistic writes on capacity (1)
- **H2.3** Negative-inventory protection — 3 SP 🔴 · H2.3.1 DB constraint rejects `available < 0` (2) · H2.3.2 Capacity change effective on next search read (1)
- **H3.1** Lookup endpoint — 5 SP 🔴 · H3.1.1 Search by PNR / name / payment reference (3) · H3.1.2 Role-restricted + audited (2)
- **H3.2** Lookup UI — 3 SP 🔴 · H3.2.1 Results view: status timeline, payment, passengers, claims (2) · H3.2.2 Unauthorized read renders "not found" (1)
- **H4.1** Audit writer — 5 SP 🔴 · H4.1.1 actor/action/target/before-after on every mutation, redacted (3) · H4.1.2 No update/delete path — DB role + no route (2)
- **H4.2** Audit viewer — 3 SP 🟡 *Should Have* · H4.2.1 Filter by actor/action/date, view access audited (2) · H4.2.2 Append-only rendering (1)

**Estimated Story Points:** **43** (40 🔴 + 3 🟡) — **deliberately front-loaded**; it is the one sprint above the 40 SP band.
**Dependencies:** S3 (B3, MFA), S4 (E1 lookup, A2.2 capacity floor), S3 (C1.1 visibility test), S1 (A2.3.1 audit write-denial).
**Exit gate (→ G6a):**
- [ ] All UC-08 Gherkin ACs green **including every rejection case A1–A6**
- [ ] Capacity < active claims rejected with the claim count; stale version → `409` with zero write; direct SQL to negative inventory fails at the database
- [ ] `PASSENGER` on `/admin/*` → `403`; console unreachable without MFA; unknown role denied
- [ ] Every mutation writes exactly one append-only audit row; no route or UI path can alter one
- [ ] New schedule searchable on the next read without redeploy

**🟡 Contingency:** if S8 exceeds capacity, **US-H4.2 (audit viewer, 3 SP) slips to S9** — the gate holds on H4.1 (writer + append-only), not the viewer. S8 → 40 SP, S9 → 43 SP.

---

### S9 · Release readiness — weeks 17–18

**Goal:** Ship. Close the remaining production-readiness blockers, prove the system under load and in the deployed topology, and pass the go/no-go with evidence — not optimism.

**Stories:** *(EP9 in `product-backlog.md` is now expanded to task/subtask depth — the table below is **confirmed** against it, not provisional.)*

| ID | Story | SP | Mark | Deps |
|---|---|---|---|---|
| US-I1 | Security baseline | 16 | 🔴 Must | A1.1, US-B3 |
| US-I2 | Performance and load validation | 11 | 🔴 Must | US-E2, US-C1 |
| US-I3 | Operability and release readiness | 10 | 🔴 Must | US-G2, US-A3, US-I1 |
| US-I4 | Accessibility and responsive release pass | 3 | 🟡 Should | US-D1, US-E4 |

**Tasks** *(confirmed — full subtask detail lives in `product-backlog.md` EP9):*

- **I1** Security baseline — 16 SP 🔴 · **I1.1** secrets & config (3, `SEC-01` fail-fast boot) · **I1.2** transport & browser hardening (3, TLS 1.3 / HSTS / CSP / CORS) · **I1.3** rate limiting (5, shared storage — Upstash/KV; in-memory limiter was cut, MVP-04) · **I1.4** data protection (5, encryption-at-rest evidence, no-PAN fixture test, NFR-13/14) · plus: OWASP Top 10 pass · webhook + auth penetration pass · role-matrix suite re-run **against staging** (`SEC-02`/`SEC-03` in deployed topology)
- **I2** Performance and load validation — 11 SP 🔴 · **I2.1** performance budgets (5, search p95 ≤ 500 ms measured + CI budgets) · **I2.2** peak load test (6, 10k users / 2k TPS, `booking_tx p99`, `deadlocks_total = 0`) · plus: `MVP-01`/`MVP-03` re-verified in the production topology · soak run with zero connection exhaustion
- **I3** Operability and release readiness — 10 SP 🔴 · **I3.1** backup & restore (5, tested restore → `PRD-01` closed) · **I3.2** runbook & alerting (5, runbook + dashboards proven to fire, `PRR-01`) · plus: synthetic book→pay→email check deployed · rollback path documented
- **I4** Accessibility & responsive pass — 3 SP 🟡 · **I4.1** axe sweep across core routes (2) · **I4.2** 360 px / 768 px verification (1)

**Go/no-go checklist (S9 exit):** Release DoD (`product-backlog.md` §7) green — plus the sprint-only items: `mvp-scope.md` blockers closed or explicitly waived with sign-off · `apps/api` retirement decision recorded (with **Q7**) · feature flags configured for progressive rollout (NFR-25, task A1.1.3) · **G6 evidence pack** assembled · UC traceability spot-check (`use-cases.md` → tests).

**Estimated Story Points:** **40** (37 🔴 + 3 🟡)
**Dependencies:** S8 (all feature epics done); ~~EP9 expanded in S7~~ **satisfied 2026-12-11**; staging environment provisioned before S9 starts.
**Exit gate (→ G6, Milestone 6 / Release DoD):**
- [ ] UC-08 ACs green in **staging** (not just local)
- [ ] Production restore tested end-to-end with evidence (`PRD-01`)
- [ ] Synthetic path green: register → search → book → pay (test mode) → `CONFIRMED` → email received
- [ ] All three critical alerts fire in a synthetic failure
- [ ] Load evidence: no connection exhaustion, region-aligned latency, search p95 ≤ 500 ms
- [ ] All six `mvp-scope.md` blockers closed or waived with sign-off
- [ ] Release DoD signed; go/no-go recorded

---

### S10 · Buffer — weeks 19–20

**Goal:** Contingency only. Burn down defects, absorb carry-over, re-run the full proof suite, and protect the go/no-go date.

**Contents (in priority order):**
1. 🔴 Any Must-Have carry-over from S1–S9 (these block release until done).
2. 🔴 Defect burn-down from staging soak and the go/no-go review.
3. 🟡 Deferred Should Haves (candidates: `C2.3` typeahead, `H4.2` audit viewer, `A1.1.3` feature flags — only if everything else is green).
4. ⚪ Gated stories **only if their trigger fired** (`US-C4`, `US-D3`) — otherwise they stay unscheduled.

**No new scope may enter S10.** Anything new goes to the post-MVP backlog with a re-estimate.

---

## 5. Schedule vs `milestones.md`

| Gate | `milestones.md` week | Sprint plan | Delta |
|---|---|---|---|
| **G1** Foundation | end w3 | end **S1 (w2)** | **1 week ahead** — held as reserve, not re-absorbed |
| **G2** Authentication | end w6 | end **S3 (w6)** | on plan |
| **G3** Search | end w8 | end **S4 (w8)** | on plan (C3.2 proof split to S7) — **Q1 ✅ resolved, exit criterion unblocked** |
| **G4** Booking | end w12 | end **S6 (w12)** | on plan |
| **G5** Payments | end w15 | end **S7 (w14)** | **1 week ahead** |
| **G6** Release | end w18 | end **S9 (w18)** | on plan |
| Buffer | w19–20 | **S10** | on plan |

**Rule:** the ~1 week of gain is **schedule reserve**. Do not pull S10 scope forward into S1–S9; do not start gated stories early to "use the time".

---

## 6. Carry-over and re-planning rules

1. **A slipped 🔴 Must-Have story blocks sprint close.** Re-plan at the boundary: either (a) reduce the next sprint's scope by the carry amount, or (b) invoke the fallback trigger (§1.1) and notify the stakeholder.
2. **Maximum one story carry-over per sprint.** Two or more means the sprint was over-committed — reduce the *next* sprint's committed SP by the overflow.
3. **Split, don't stall:** a story that is not Ready (§1.4) is split at its task boundary (as C3 was: C3.1 → S3, C3.2 → S7).
4. **Gated stories are never carry-over candidates** — they are not committed in the first place.
5. Every carry-over is recorded in the sprint report with a **reason** (dependency, estimate miss, defect, external gate) — reasons drive the calibration review after S3 and S6.

---

## 7. Traceability

| Sprint | Milestone | Use cases | Epics |
|---|---|---|---|
| S1 | M1 Foundation | — | EP1 |
| S2 | M2 Authentication | UC-01, UC-02 | EP2 |
| S3 | M2 → M3 | UC-02, UC-03 | EP2, EP3 |
| S4 | M3 → M4 | UC-03, UC-04, UC-05 | EP3, EP4, EP5 |
| S5 | M4 | UC-04, UC-05 | EP5 |
| S6 | M4 → M5 | UC-04, UC-05, UC-06, UC-07 | EP4, EP6, EP7 |
| S7 | M5 | UC-06, UC-07 | EP6, EP7 |
| S8 | M6 | UC-08 | EP8 |
| S9 | M6 | UC-01…UC-08 (release evidence) | EP9 |
| S10 | — | — | — |

**Open dependencies at plan time:** **EP9 expansion** (S9 entry) · `C3.2.1` stale dependency ID (backlog edit, S3/S7 split) · staging environment provisioned before S9. *(**Q1** closed 2026-12-12 — operator tooling · **Q3/Q4** closed 2026-12-12 — Stripe/Resend · **Q6** closed 2026-12-12 — value 9. **Q5/Q7** stay open as stack divergence (A); they gate A1.1, not a sprint.)*

### 7.1 Provisional register — **empty as of 2026-12-12**

**Nothing in this plan is provisional.** Every decision that gated work has been recorded in `prd.md` §8, so every row below — and every story in §4 — is startable as soon as its *ordinary* dependencies are met.

Standing rule, retained for any future decision: work whose shape or existence depends on an unresolved open decision is **provisional by default** — schedulable for capacity, not startable until `prd.md` §8 records the decision.

**Cleared:**

| Item | Sprint | Was blocked on | Now |
|---|---|---|---|
| ⚑ Seed schedule/seat data (3 SP) | S3 | **Q1** | ✅ **Startable** — a **dev/test fixture**, not the data strategy |
| **US-C1** Search for a train (13 SP) | S3 | **Q1** (data source) | ✅ **Startable** — EP3 entry criterion met |
| **US-H1** Operator tooling (16 SP) | S8 | **Q1** | ✅ **Startable, P0, launch-blocking** — the "drop to Phase 2" contingency is void |
| EP3 entry criterion | S3 | **Q1** | ✅ **Met** |
| **E1.2.3** `MAX_SEATS_PER_BOOKING` guard (1 SP) | S4 | **Q6** | ✅ **Startable** — ships at **9**, confirmed rather than provisional |
| **D1.2.1** auto-assign bound (3 SP) | S4 | **Q6** | ✅ **Startable** — bound applies at **9** |

> **✅ Divergence closed 2026-12-12.** `prd.md` §8 recorded Q1 as *"Resolved toward operator tooling (FR-37)"* while this plan and `milestones.md` treated Q1 as open with *seeding* as the S3 default. **The PRD stands; the plan was wrong — and not about the outcome, about the question.** The plan's seed task claimed to *"resolve Q1 toward seeding,"* but a seed script answers *"how does data reach dev/test?"*, not *"is schedule management an MVP capability?"* Those were never alternatives: EP3 needs fixtures whoever creates production data, and `OPERATOR` needs FR-37 or the role ships inert. Both documents now say the same thing — **tooling is the product, the seed script is the fixture.** Q6 followed the same day: **`MAX_SEATS_PER_BOOKING = 9`** was adopted as the confirmed value, so the guard and bound are no longer provisional either. **All six rows above are cleared; the register is empty.**
>
> ⚠️ **One thing was deliberately *not* defaulted.** Q5 (Postgres provider) and Q7 (deployment) cannot take a default: `PROJECT_CONTEXT.md` is the declared source of truth for stack and names **MongoDB / Express / Railway + Vercel**, contradicting accepted ADR-001/ADR-010. `docs/README.md` forbids contradicting an accepted ADR without a **superseding ADR**, which does not yet exist. Those two stay open and are tracked as **stack divergence (A)** — they gate scaffold task A1.1, but they gate no sprint above.
