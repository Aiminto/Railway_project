# Sprint Plan — Railway Ticket Booking System

| Field | Value |
|---|---|
| **Sources** | `backend-roadmap.md` (7 phases, 63 tasks) · `frontend-roadmap.md` (F0–F6, 35 tasks) · +2 plan-level tasks (release hardening, FE regression pass) |
| **Scope** | 100 tasks across 12 sprints · 537 story points |
| **Companions** | `security-review.md` (mitigations folded into the owning task) |
| **Date** | 2026-12-11 |

**Legend:** `BE-*` backend task · `FE-*` frontend task · `P0/P1/P2` priority · `ADR-*` decision record · `BR-*` business rule · `INV-*` invariant · `V*` verification case from `concurrency.md` §10

---

## 1. Planning basis

### 1.1 Capacity assumptions

| Track | Engineers | SP / engineer / sprint | SP / sprint |
|---|---|---|---|
| Backend | 2 | 18 | **36** |
| Frontend (S1–S4) | 1 | 18 | **18** |
| Frontend (S5–S12) | 2 | 18 | **36** |

> **Why a second frontend engineer at S5.** F2 (seat map) and F3 (checkout) overlap and are both frontend-heavy; F5 and F6 then overlap in turn. Without the second hire, FE runs to S16 and **becomes the critical path**.

### 1.2 Priority definitions

| Pri | Meaning | Rule |
|---|---|---|
| **P0** | Critical path, or a correctness/security guarantee | No workaround. Cannot be descoped or deferred |
| **P1** | Important; quality, safety, or operator enablement | Has a workaround; may slip one sprint |
| **P2** | Gated, polish, or post-launch | **Do not build until its trigger fires** — building early is waste |

### 1.3 Definition of Done — tiers

**Task DoD** appears inline in every task table. Each item is a *binary, checkable* outcome — a test that passes, a metric that is asserted, a constraint proven to exist. "Done" means merged to `main` with CI green.

**Sprint DoD** (applies to every sprint, on top of task DoD):

1. All `P0` tasks for the sprint are merged; a slipped `P0` blocks sprint close and is re-planned before anything new is pulled.
2. CI green on `main`: lint, typecheck, unit, integration, spec-drift, layering gate.
3. Spec regenerated and diffed; `packages/contracts` client regenerated and compiling (ADR-007).
4. No new `P0`/`P1` finding from `security-review.md` left unowned.
5. `uq_active_seat_claim` integrity suite (V1–V5) still green — **this never regresses in any sprint**.
6. Sprint report: committed vs. delivered SP, carry-over with a reason, updated dependency board.

**Release DoD** (once, before production):

- All `P0` tasks across S1–S10 done; `P1` either done or explicitly accepted with a dated follow-up.
- `V1`–`V14` green against **real PgBouncer**, not a direct PG connection (`concurrency.md` V13).
- Load test: `booking_tx p99 < 50 ms`, `deadlocks_total = 0`, `pool_waiting = 0` sustained.
- `INV-S01`–`INV-S06`, `INV-M01`–`INV-M04`, `INV-G01`–`INV-G05` each traced to a passing test.
- Threat-model items `P0` and `P1` closed with evidence links.
- Runbook, dashboards (`concurrency.md` §9.1), and alerts deployed.

### 1.4 Definition of Ready (entry gate for a task)

- Dependencies in the table are merged.
- Endpoint/DTO shape exists in `api/openapi.yaml` (or the task *is* the one that creates it).
- External gate (§6) is resolved or the task explicitly ships against a mock.
- Acceptable "not ready" outcome: **split the task**, do not start it.

---

## 2. Sprint overview

| Sprint | Window | Focus | BE SP | FE SP | Exit gate |
|---|---|---|---|---|---|
| **S1** | W1–2 | Foundation + app shell | 35 | 16 | Migration applies clean on PG16; `INV-S01` exists as a DB object; spec pipeline red on drift |
| **S2** | W3–4 | Security baseline + token plumbing | 31 | 18 | Refresh-reuse revokes a session family; generated client compiles into `packages/contracts` |
| **S3** | W5–6 | Authentication complete | 34 | 16 | Cross-role → `403`; session invalidated on password change; role matrix table test green |
| **S4** | W7–8 | Search (parallel lane) | 34 | 16 | TTFB ≤ 500 ms p95 warm; identical results with Redis up/flushed/down |
| **S5** | W9–10 | Booking core | 32 | 24 | **V1: 200 claims → exactly 1 winner**; cross-user PNR → `404` |
| **S6** | W11–12 | Booking complete + payment start | 30 | 21 | V7 dual-scheduler green; V9 idempotent retry green; `deadlocks_total = 0` |
| **S7** | W13–14 | Payment | 29 | 18 | Forged webhook → `401` + zero state change; V6 late-webhook green |
| **S8** | W15–16 | Refunds core | 28 | 20 | V8 `Σ refunds ≤ captured` under retry storm; double-refund impossible |
| **S9** | W17–18 | Operator refunds + reschedule | 24 | 8 | Above-cap refund demands step-up + second approver; BR-14 reschedule property green |
| **S10** | W19–20 | Admin console + tuning | 27 | 32 | Export audit + CSV neutralisation; rate-limit numbers from load test landed |
| **S11** | W21–22 | Reports, replica, counters *(gated)* | 13 | 10 | Trigger metric recovers; V1–V14 still green |
| **S12** | W23–24 | Partitioning, split, hardening *(gated)* | 21 | — | PG16 partition index verified; correctness suite green on every lever |
| | | **Total** | **338** | **199** | **537** |

**Critical path:** `BE-1.1 → 1.3 → 1.7 → 2.2 → 4.1 → 4.2 → 5.1 → 5.4 → 6.1 → 6.3`

**Parallel lanes:** BE Phase 3 (Search, S4) runs alongside BE Phase 2 (S2–S3). FE F2 runs alongside FE F1.

---

## 3. Sprint detail

### Sprint 1 — Foundation · app shell (W1–2)

**Goal:** an API skeleton where every later phase is *configuration and handlers*, and a web shell that renders the contract's error model.

**Exit gate:** migration applies clean on PG16 · generated client pipeline red on drift · app shell renders every standard error code.

#### Backend — 35 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| BE-1.1 | Monorepo + CI + layering lint | 8 | P0 | — | `pnpm build` produces `apps/api`, `apps/web`, `packages/contracts` from a clean clone · CI runs lint/typecheck/unit/spec-drift on every PR · a deliberately committed `domain → nestjs` import **fails** `import/no-restricted-paths` (link the CI run as evidence) · Node + pnpm pinned via `packageManager` and `.nvmrc` |
| BE-1.2 | Module skeleton (8 modules, port/adapter) | 3 | P0 | BE-1.1 | `booking · inventory · payment · search · ticketing · notification · identity · admin` registered in `app.module.ts` · each has `domain/application/infrastructure/interface` and a `ports.ts` · architecture test asserts no cross-module `infrastructure` import · app boots with no DB attached |
| BE-1.3 | Full schema migration (`database-design.md` §3) | 8 | P0 | BE-1.1 | `migrate:deploy` applies clean to an **empty** PG16 DB and is a no-op on re-run · all 14 tables + enums present · `uq_active_seat_claim`, `fk_seat_claims_seat_map`, `trg_seat_claim_sellable`, `trg_inventory_capacity`, `trg_refund_ceiling` all exist, asserted by a test · a test inserts two `ACTIVE` claims for one seat and asserts `23505` |
| BE-1.4 | DB roles + session timeouts | 3 | P0 | BE-1.3 | connecting as `app_role`: `DELETE FROM seat_claims` denied, `UPDATE audit_logs` denied · role defaults `statement_timeout=5s`, `lock_timeout=2s`, `idle_in_transaction_session_timeout=5s` · **verified through PgBouncer**, not a direct connection |
| BE-1.5 | HTTP conventions: envelopes, correlation, pagination | 5 | P0 | BE-1.1 | every success body matches `Envelope { data, meta }` · `X-Correlation-Id` generated when absent, echoed when present, present on errors · `limit>100` clamped to 100, `page<1` → 400 · invalid body → `400 VALIDATION_FAILED` with `details[]{field,issue}` · contract test against `packages/contracts` passes |
| BE-1.6 | SQLSTATE → contract error mapper | 3 | P0 | BE-1.5 | table-driven map covers every SQLSTATE in `concurrency.md` §6.2 · responses contain **no** stack trace, SQLSTATE, SQL text, or internal message (snapshot test) · `23505` on the seat index → `409 SEAT_UNAVAILABLE` · unmapped code → `503` with correlation ID |
| BE-1.7 | OpenAPI pipeline + generated client (ADR-007) | 5 | P0 | BE-1.5, BE-1.6 | `gen-openapi` emits the spec from DTO decorators · `check-spec-drift` exits non-zero on any diff vs `api/openapi.yaml` · `gen-client` emits `packages/contracts/generated/*` that typechecks · all three run in `ci.yml` · a DTO change without a spec diff **fails CI** |

#### Frontend — 16 / 18 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| FE-F0.1 | App shell + route groups | 3 | P0 | — | root layout with providers/header/nav/footer/global error boundary · `(marketing)/(auth)/(app)/(admin)` render correct chrome · **no role leakage** — logged-out user sees no admin nav item (test) · `not-found.tsx` + `error.tsx` render the standard error envelope |
| FE-F0.2 | Error envelope system | 5 | P0 | — | one `ApiError` type parsed from `{error:{code,message,details[]}}` · `ApiErrorView` maps `code` → copy + action (`SEAT_UNAVAILABLE` → refresh map, `RATE_LIMITED` → countdown) · `details[]` rendered as field errors · component test per mapped code · **no code path renders raw `message` or HTTP internals** |
| FE-F0.3 | State foundations | 3 | P0 | — | React Query: `retry:false` for 4xx, `staleTime` aligned to API TTLs · `nuqs` wired so filters + pagination live in the URL · auth context shell (user/role/mfaRequired, **no refresh token**) · no Redux — theme/toast contexts only · test: back/forward restores search filters |
| FE-F0.6 | Generic UI states | 5 | P1 | FE-F0.1 | `Spinner · Skeleton · EmptyState · Pagination · ToastProvider · MfaChallengeDialog` · `Pagination` reads `X-Total-Count` · keyboard operable with visible focus · `MfaChallengeDialog` consumable standalone by F1/F6 · component tests + axe clean |

---

### Sprint 2 — Security baseline · token plumbing (W3–4)

**Goal:** observability and hardening landed before a single credential is handled; refresh rotation shipped so F1 can integrate.

**Exit gate:** refresh-reuse revokes the whole family · no secret literal in repo · generated client compiles into `packages/contracts`.

#### Backend — 31 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| BE-1.8 | Observability baseline | 3 | P1 | BE-1.5 | structured JSON logs; test asserts token/PNR/email are **redacted** · `/metrics` binds only to the internal listener (asserted not reachable on the public port) · `/health/live` 200 without DB, `/health/ready` 503 without DB and 200 with · one correlation ID traces a request end-to-end in the logs |
| BE-1.9 | Security baseline | 5 | P0 | BE-1.1 | secret scanner in CI with zero findings · CSP, HSTS, `Referrer-Policy` present (response test) · CORS rejects an origin outside the allowlist · boot **fails fast** with a clear message on a missing required env var |
| BE-1.10 | Outbox relay command (ADR-005) | 5 | P0 | BE-1.3 | relay drains `ix_outbox_pending` with `FOR UPDATE SKIP LOCKED` · **two concurrent relays process zero rows twice** (asserted) · failed processing retries with backoff, `processed_at` set once · restart mid-batch leaves the remainder for the next run · `outbox_backlog` metric exported |
| BE-2.1 | Registration + OTP | 5 | P0 | BE-1.5 | `POST /auth/register` creates the user and sends an OTP; verify sets `email_verified_at` · duplicate identity → `409` with **no enumeration signal** · OTP attempt cap enforced → typed error after N tries · integration test against a mocked notification port |
| BE-2.2 | Login + tokens (ADR-006) | 8 | P0 | BE-1.9, BE-1.6 | argon2id verify · wrong password and unknown user return **identical** response body and timing (asserted) · access token 10-min TTL · refresh set as `__Host-` cookie with `Secure; HttpOnly; SameSite=Strict` (attribute test) · login response body **never** contains a refresh token |
| BE-2.3 | Refresh rotation + reuse detection | 5 | P0 | BE-2.2 | each refresh marks the old token `replaced_by` and issues a new one · presenting a replaced token revokes the **entire session family** → 401 · test: replay old refresh → forced logout, then any family token → 401 · a security event is emitted on reuse |

#### Frontend — 18 / 18 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| FE-F0.4 | Generated-client adapter | 8 | P0 | BE-1.7 | client instantiated once from `packages/contracts` with **zero hand-written fetch wrappers** (lint-enforced) · attaches `Authorization` when held, generates + sends `X-Correlation-Id` · reuses one `Idempotency-Key` across retries of a single logical action · parses the envelope into typed `ApiError` · **compile fails on contract drift** — proven with a deliberate DTO change |
| FE-F0.5 | Response middleware | 5 | P0 | FE-F0.4 | `401` → silent refresh via `/auth/refresh` with **one shared in-flight promise**, then replay · `429` → `RATE_LIMITED` with `Retry-After` countdown, **no auto-retry** · `503` → honour `Retry-After`, bounded retry **only** when an `Idempotency-Key` was sent · never retry `409`-derived codes · test: 5 concurrent 401s trigger exactly **one** refresh call |
| FE-F1.2 | Session bootstrap + silent refresh | 5 | P0 | FE-F0.4, BE-2.3 | one `me` query at layout level, `staleTime` = 10 min · silent refresh on first `401` · `401` after refresh → hard logout with an explanatory toast (rotation-reuse, A2) · `?next=` deep-link preserved, no open redirects · test: token expiry mid-session re-auths without losing the page |

---

### Sprint 3 — Authentication complete (W5–6)

**Goal:** every later endpoint is guarded by a tested, revocable identity layer.

**Exit gate:** cross-role → `403` · session invalidated on password change · role-matrix table test green · security-event stream emitting.

#### Backend — 34 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| BE-2.4 | Logout + revocation | 3 | P1 | BE-2.3 | `POST /auth/logout` revokes the presented session · password change/reset revokes **all** sessions for that user · test: a token used after logout → 401 |
| BE-2.5 | Guard chain | 5 | P0 | BE-2.2 | `JwtAuthGuard → RolesGuard → ResourceOwnershipGuard`, **deny-by-default** · CI enumerates controllers and **fails on any unguarded non-public route** · public routes (`login`, `register`, `search`, `stations`, `webhook`) explicitly allowlisted |
| BE-2.6 | RBAC role matrix | 3 | P0 | BE-2.5 | the matrix from `api-contract.md` §4 encoded as a **table-driven test: every route × role → expected status** · `users_role_mfa_chk` constraint present and tested · cross-role request → `403 FORBIDDEN` |
| BE-2.7 | MFA + step-up | 8 | P0 | BE-2.6 | TOTP enrolment returns a QR; valid code required for `OPERATOR`/`ADMIN` login (BR-33) · step-up demanded for refunds, role changes, fare/inventory edits, exports — asserted **per endpoint** · missing/invalid step-up → `403` with a code the client maps to an MFA prompt · wrong code → uniform error, no oracle |
| BE-2.8 | Profile + saved passengers | 5 | P1 | BE-2.5 | `GET/PATCH /users/me` + CRUD on saved passengers · patch DTO **allowlist** rejects `role`, `mfa_enabled`, `email_verified_at` → 400 · user A cannot read user B's passenger → 404 |
| BE-2.9 | Auth hardening | 5 | P0 | BE-2.2 | per-IP **and** per-account token buckets → `429` + `Retry-After` · OTP attempt cap per account · login/register responses **uniform** for existing vs non-existing accounts · default limits shipped as config now, **not** deferred to the load test |
| BE-2.10 | Audit writer | 5 | P1 | BE-2.7 | every admin mutation writes an `audit_logs` row with redacted `before`/`after` · `GET /admin/audit-log` requires step-up + `OPERATOR`/`ADMIN` · **no endpoint can update or delete an audit row** · security-event stream emits failed logins and lockouts |

#### Frontend — 16 / 18 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| FE-F1.1 | Register + login pages | 8 | P0 | BE-2.1, BE-2.2 | `/register` two-step (details → OTP) with resend cooldown and attempt-cap feedback · `/login` with MFA challenge for `OPERATOR`/`ADMIN` · field errors re-seated from `details[]` · uniform "if the account exists…" copy — **no enumeration** · Playwright: register → login → authenticated home |
| FE-F1.3 | Profile + saved passengers | 5 | P1 | BE-2.8 | `/account` GET/PATCH profile and **never sends `role`** · `/account/saved-passengers` list/add/remove · mutations invalidate `me` + relevant caches · test: server rejects a `role` field with 400 and the UI surfaces it as a field error |
| FE-F1.5 | Notification preferences | 3 | P2 | BE-2.8 | `/account/notifications` per-channel prefs (EMAIL/SMS/PUSH) · allowlisted DTO only · unsaved-changes guard · test: save → refetch reflects the change |

---

### Sprint 4 — Search (parallel lane) (W7–8)

**Goal:** the read path — public, cacheable, never on a transactional path (ADR-011).

**Exit gate:** TTFB ≤ 500 ms p95 with warm cache · identical results with Redis up/flushed/down (`INV-S06`) · no write path from search to any table.

#### Backend — 34 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| BE-3.1 | Schedule module + timetable ACL | 8 | P0 | BE-1.3 | upstream DTOs mapped inside `infrastructure/upstream/`; a test asserts **no upstream type appears in `domain/` or `interface/`** · `schedules`, `seat_maps`, `inventory` populated from fixtures · re-sync is idempotent (same payload → no duplicates) |
| BE-3.2 | Admin data endpoints | 5 | P1 | BE-2.7 | `POST/PATCH /admin/trains`, `PUT /admin/inventory/{scheduleId}` · version guard: stale `version` → **409 with no write** · MFA step-up + audit row on every write · `trg_inventory_capacity` rejects `available < 0` |
| BE-3.3 | Search | 5 | P0 | BE-3.1 | `POST /search` returns ranked results with a server-computed fare breakdown · bounds enforced: date > 60 days → 400, flex > ±3 → 400, unknown station → 400 · p95 < 500 ms with warm cache (load-test evidence attached) |
| BE-3.4 | Availability + seat map | 5 | P0 | BE-3.1 | `GET /trains/{scheduleId}/availability` returns per-class `available`, **never negative** · `GET /trains/{scheduleId}` returns the seat map with `AVAILABLE`/`UNSELLABLE` states · `GET /routes/suggest` returns ranked suggestions · unknown schedule → 404 |
| BE-3.5 | Read-through cache (ADR-011) | 5 | P1 | BE-3.4 | `avail:*` TTL 15 s, `search:*` TTL 60 s, **hashed keys** · miss falls through to Postgres · **Redis stopped → identical responses from Postgres** (`INV-S06`) · no client-invented key variants |
| BE-3.6 | Availability query | 3 | P1 | BE-3.4 | uses `inventory_availability` view / `ix_seat_claims_active_class` · query-plan test: index used, **no seq scan** on `seat_claims` at 1 M rows · `available` counts `ACTIVE` claims only |
| BE-3.7 | Public rate limits | 3 | P1 | BE-1.9 | per-IP token bucket on search + typeahead · negative cache with short TTL for unknown stations · `429` carries `Retry-After` and `X-RateLimit-*` |

#### Frontend — 16 / 18 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| FE-F1.4 | Security page | 8 | P1 | BE-2.4, BE-2.7 | `/account/security`: password change (revokes sessions), MFA enrol + QR, active session list · password change forces re-login everywhere · recovery path shown after MFA setup · component tests for `MfaSetup` and `SessionList` |
| FE-F2.1 | Search form + typeahead | 5 | P0 | BE-3.3 | origin/destination typeahead debounced and vocabulary-constrained · date picker with ±flex, passengers, class · **all inputs serialize to URL params** (shareable, back-button correct) · on typeahead `429` → degrade to Enter-to-search · test: pasting a shared URL reproduces identical results |
| FE-F2.5 | Rate-limit + cache discipline | 3 | P1 | FE-F0.5, BE-3.7 | typeahead on a separate, gentler budget · `429` → graceful Enter-to-search fallback, **no error wall** · cache keys mirror the server (`search:{sha}`), no client-only variants · `X-RateLimit-*` respected |

---

### Sprint 5 — Booking core (W9–10)

**Goal:** the correctness-critical path — zero double bookings, lock-free inserts (ADR-003/004).

**Exit gate:** **V1 — 200 concurrent claims of one seat → exactly 1 success, 199 × `23505`** · cross-user PNR access → `404` · `deadlocks_total = 0`.

*Second frontend engineer joins this sprint.*

#### Backend — 32 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| BE-4.1 | Canonical booking transaction | 8 | P0 | BE-1.3, BE-1.6 | exactly three inserts `bookings → seat_claims → outbox` in one tx, matching `database-design.md` §7.3 · `SET LOCAL statement_timeout='2s'`, `lock_timeout='500ms'` · **no network I/O in the tx** (lint/arch test) · `23505` → rollback → `409 SEAT_UNAVAILABLE` · no `UPDATE inventory` anywhere on this path (arch test) |
| BE-4.2 | `POST /bookings` | 5 | P0 | BE-4.1, BE-2.5 | `Idempotency-Key` **required**, 16–128 chars, missing → 400 · same key + same body → replayed original response with the **same PNR** · same key + different body → `409 IDEMPOTENCY_KEY_REUSED` · PNR from CSPRNG, unique under retry · fare computed server-side; a client-supplied price is ignored |
| BE-4.3 | Booking read endpoints | 3 | P0 | BE-4.2 | `GET /bookings/{pnr}`, `GET /bookings` with the ownership predicate **in SQL** · non-owner → **404, never 403** (Z1) — asserted as a test · operator may read any booking per the role matrix |
| BE-4.4 | Expiry scheduler | 8 | P0 | BE-4.1 | `scheduler` command takes `pg_advisory_xact_lock` → single flight · `FOR UPDATE SKIP LOCKED`, batch 500, **DB clock** · **V7**: two scheduler instances → each booking expired exactly once · expired → claim `RELEASED` + outbox `BookingExpired` · **V10**: `expires_at` from `now()`, immune to app clock skew |
| BE-4.5 | Soft holds | 3 | P1 | BE-4.2 | Redis `hold:{schedule}:{date}:{seat}` written **after COMMIT only** · key is ownership-scoped — another user cannot release it · test: crash before commit → no hold; Redis flush → correctness unaffected (`INV-S06`) |
| BE-4.7 | Abuse ceilings | 5 | P0 | BE-4.2 | max concurrent `PENDING` per user enforced as a **pre-check, never a lock** · verified-contact gate on book · exceeding → typed `409`/`429` the client renders as "you have N active holds" · test: 20 concurrent `PENDING` attempts → capped at the limit |

#### Frontend — 24 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| FE-F2.2 | SSR results page | 8 | P0 | BE-3.3 | `/search` server-renders within **TTFB ≤ 500 ms**, measured and logged · **no client-side waterfalls** — parallel prefetch on route entry · `ResultCard` ranked with server fare only · perf budget script runs in CI |
| FE-F2.3 | Availability hint | 3 | P1 | BE-3.4 | `AvailabilityBadge` with `staleTime: 15_000`, auto-revalidate on focus/interval · labelled as a hint — **"N left", never "N seats"** (BR-17) · **never gates the booking button** on a client-side count (asserted) · test: stale value still permits booking; the server `409` wins |
| FE-F2.4 | Seat map | 8 | P0 | BE-3.4 | carriage grid with `AVAILABLE · HELD · SELECTED · SOLD · UNSELLABLE` · keyboard-operable: `role="grid"`, per-seat `aria-label` ("Coach A, seat 12, available") · click-to-select; disabled seats non-interactive · interaction ≤ 100 ms per input (measured) · component test + axe clean |
| FE-F3.1 | Checkout review page | 5 | P0 | FE-F2.4, BE-4.2 | `/checkout/[pnr]`: passengers, server-computed `FareBreakdown`, terms · **client displays price, never calculates it** (no arithmetic on fare in client code — asserted) · `422 FARE_RULE_VIOLATION` shows the rule name from `details[]` · test: displayed total equals the server response exactly |

---

### Sprint 6 — Booking complete · payment start (W11–12)

**Goal:** cancel frees seats, idempotency is proven, and the payment port exists so only the adapter waits on OQ-1.

**Exit gate:** V7 dual-scheduler green · V9 idempotent retry green · V11 reschedule property green · `deadlocks_total = 0`.

#### Backend — 30 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| BE-4.6 | Cancel — seat half | 5 | P0 | BE-4.3 | `POST /bookings/{pnr}/cancel` → claims `RELEASED` + booking `CANCELLED` **in one tx** · illegal state → `409 ILLEGAL_TRANSITION` · `RefundDue` emitted as an outbox event, **no refund executed yet** · idempotent: repeat cancel → `200` unchanged |
| BE-4.8 | Booking rate limits + telemetry | 3 | P1 | BE-3.7 | per-IP and per-account buckets on `POST /bookings` · `409` per-seat counter exported (`seat_conflict_total{reason}`) · **defaults shipped now**, tuning deferred to BE-7.5 |
| BE-4.9 | Concurrency test suite | 8 | P0 | BE-4.1 … BE-4.6 | **V1–V5, V9, V11** implemented and green · **V13: the suite runs against real PgBouncer, not a direct PG connection** · `deadlocks_total = 0` asserted at the end of V2 · wired into `integration.yml` and required for merge |
| BE-5.1 | `PaymentGateway` port + mock adapter | 8 | P0 | BE-4.1 | port defined in `domain/ports.ts`; mock adapter implements it · `Idempotency-Key = pnr:attempt`, **attempt assigned server-side** · attempt cap per booking enforced · the real adapter is a separate swappable file with **no domain import** — unblocks S6 even while OQ-1 is open |
| BE-5.2 | Pay | 3 | P0 | BE-5.1 | `POST /bookings/{pnr}/pay` → `202 { status: PENDING }` · booking **stays `PENDING` until the webhook** (asserted) · client-reported success never changes state (BR-19) · 404 for non-owner, 409 for an expired booking |
| BE-5.9 | Payment status lookup | 3 | P1 | BE-5.2 | `GET /payments/{pnr}` with the ownership predicate · non-owner → 404 · attempts returned newest-first |

#### Frontend — 21 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| FE-F3.2 | Countdown + expiry view | 3 | P0 | BE-4.4 | `Countdown` renders the **server-provided `expiresAt`**; never derives expiry from the local clock (RC-12) · turns red < 60 s, announced politely (`aria-live`) · on expiry → `ExpiredView` with a re-search CTA · test: ±5 min clock skew does not change displayed remaining time |
| FE-F3.3 | Passenger editor | 5 | P1 | FE-F3.1 | add travellers, fare types (CHILD/SENIOR/…), saved-passenger import · validation re-seated from `details[]` · ≤ 9 passengers enforced client-side with the **server as authority** · component tests |
| FE-F3.4 | Idempotency guard + booking submit | 8 | P0 | BE-4.2 | key generated per checkout intent, retained, **reused verbatim on retry**, regenerated only after a *confirmed* success · `POST /bookings` → `201 { pnr, expiresAt }` · on `409 IDEMPOTENCY_KEY_REUSED` → refetch, **never silently re-submit** · `503` retried only because the key exists · test: timeout + retry → exactly one booking, same PNR |
| FE-F3.5 | Conflict dialog | 5 | P0 | FE-F3.4 | `409 SEAT_UNAVAILABLE` → "seat taken" + auto-refresh the map · `409 CLASS_SOLD_OUT` → nearest alternatives · **no auto-retry on 409 anywhere in the client** (asserted by test) · abuse ceiling renders as "you have N active holds" with a manage-holds link · Playwright conflict path green |

---

### Sprint 7 — Payment (W13–14)

**Goal:** money moves only on verified webhook confirmation (ADR-008).

**Exit gate:** forged webhook → `401` with **zero state change** · duplicate `event_id` → no-op · lost webhook → reconciliation settles · V6 green.

#### Backend — 29 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| BE-5.3 | Webhook | 8 | P0 | BE-5.1 | raw-body HMAC + timestamp + nonce, **constant-time compare** · invalid or missing signature → `401` with **zero state change** (asserted) · duplicate `event_id` → `200` + no-op (replay cache) · IP allowlist + separate rate limit · amount/currency asserted against the `payments` row, mismatch rejected · **external gate: signature scheme (OQ-1)** |
| BE-5.4 | Confirm transaction | 5 | P0 | BE-5.3, BE-4.6 | `bookings → payments → outbox` in one tx with `FOR UPDATE` · `UPDATE … WHERE status='PENDING'` → 0 rows = already handled (RC-02) · webhook on `EXPIRED`/`CANCELLED` → reject + `RefundDue` · **V6** green: late webhook after expiry refunds, never confirms |
| BE-5.5 | Reconciliation job | 5 | P1 | BE-5.4 | polls the gateway by `idempotency_key` for `PENDING` past TTL · confirms or expires, emitting outbox either way · `reconciliation_discrepancies_total` exported and alerted · test with a **lost webhook** → booking settles |
| BE-5.6 | Late-capture path | 3 | P0 | BE-5.4 | webhook on a terminal booking emits `RefundDue` and executes **no direct refund** (BR-15) · test: capture after expiry → `RefundDue` in outbox, booking unchanged · no duplicate emit under webhook retry |
| BE-5.7 | Ticketing | 5 | P1 | BE-5.4 | `GET /bookings/{pnr}/ticket` returns e-ticket + signed QR payload · only after `CONFIRMED`; `PENDING`/`CANCELLED` → `409` · signature verifiable **offline**; a tampered payload fails verification · response grants no client-side signing capability |
| BE-5.10 | PCI posture | 3 | P0 | BE-5.2 | hosted-field/redirect only — **no PAN in request logs, DB, or outbox** (log-fixture test) · `paymentMethodToken` opaque; no card field in any DTO · SAQ-A posture documented in the runbook |

#### Frontend — 18 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| FE-F4.1 | Payment page | 5 | P0 | BE-5.2 | `/checkout/[pnr]/pay` uses gateway hosted fields or a full redirect (SAQ-A) · **no card data touches our DOM** (asserted: no card input elements exist) · returns to `/checkout/[pnr]/status` · passes against a mocked gateway |
| FE-F4.2 | Status page | 5 | P0 | BE-5.4 | `/checkout/[pnr]/status` shows `PENDING → CONFIRMED` progress steps · `202` treated as *accepted*, never *done* · **`CONFIRMED` shown only from `GET /bookings/{pnr}` / `GET /payments/{pnr}`** — never from a client callback (BR-19) · non-owner `404` renders not-found, **not a retry loop** |
| FE-F4.3 | Polling + failure handling | 5 | P0 | FE-F4.2 | `PollingIndicator`: exponential backoff 2 s → 10 s cap, stops on terminal status or hidden page, **cancels on unmount** · `FailureCard`: `502 GATEWAY_ERROR` → retry with the **same** `Idempotency-Key` (same attempt) · declined → method change, not a blind retry · test: unmount during poll → zero further requests |
| FE-F4.4 | Late capture + post-confirm | 3 | P1 | BE-5.6 | `LateCaptureNotice`: "payment received — refund on its way" (BR-15) · on confirm: invalidate booking + availability queries, navigate to F5 with the PNR · test: expiry mid-payment → notice shown, **no false success** |

---

### Sprint 8 — Refunds core (W15–16)

**Goal:** every money-out path is idempotent, ceiling-bounded, and audited (`INV-M02`, `INV-M03`).

**Exit gate:** V8 `Σ refunds ≤ captured` under retry storm · double-refund impossible · every refund traceable to `initiated_by` + an audit row.

#### Backend — 28 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| BE-6.1 | Refund engine | 5 | P0 | BE-5.4 | `PaymentGateway.refund(idempotencyKey = pnr:cancel:seq)` · same key retried → **one** gateway call (test: 5 retries → 1 call) · `Σ refunds ≤ captured` holds (`INV-M02`) |
| BE-6.2 | Refund-ceiling race fix | 8 | P0 | BE-6.1 | `SELECT … FROM payments FOR UPDATE` (or a per-payment advisory lock) before the refund insert · lock order `payments → refunds` documented **and asserted** · property test: N concurrent refunds → `Σ ≤ captured` · V8 green under a retry storm |
| BE-6.3 | Passenger cancel — money half | 5 | P0 | BE-4.6, BE-6.1 | Phase 4's `RefundDue` now executes a real refund · **seat release strictly precedes the refund** (ordering asserted) · refund preview computed and returned by the quote endpoint · settlement notice emitted via outbox; 5–7 business days surfaced (`BR-26`) |
| BE-6.7 | Fare-rule integrity | 5 | P1 | BE-3.2 | `CHECK` constraints `adjustment >= 0` and `PERCENT BETWEEN 0 AND 100` present and tested · fare engine clamps the result at ≥ 0 · admin fare writes behind MFA + audit |
| BE-5.8 | Notifications consumer | 5 | P1 | BE-1.10 | `BookingConfirmed` consumer sends email/SMS ≤ 30 s after confirm · **idempotent: redelivered event → one message** (test ×3 redelivery) · provider failure retries with backoff; booking unaffected |

#### Frontend — 20 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| FE-F5.1 | Booking history | 5 | P0 | BE-4.3 | `/bookings` server-rendered, paginated via `?page&limit` + `X-Total-Count` · URL pagination (shareable, back-button correct) · empty and error states from the envelope · test: a page-2 URL survives a hard reload |
| FE-F5.2 | Booking detail | 5 | P0 | BE-4.3 | `/bookings/[pnr]`: status timeline, passengers, fare, payment state · `StatusBadge` distinct and **non-color-only** · `404 BOOKING_NOT_FOUND` → not-found page (the IDOR-safe response, Z1) · `409 ILLEGAL_TRANSITION` → refresh status + explain current state · component test per status |
| FE-F5.3 | E-ticket | 5 | P1 | BE-5.7 | `/bookings/[pnr]/ticket` renders `QrTicket`, download as PDF/PNG · **no client-side signing** — signature comes from the server · only reachable in `CONFIRMED`; other states → `409` handled · test: a tampered payload fails verification in the UI |
| FE-F6.1 | Admin shell + step-up | 5 | P0 | BE-2.5, BE-2.7 | separate `(admin)` layout with `AdminShell` + `RoleGate` · server-side role check is authoritative; the client gate is **UX only** · every sensitive action wrapped in `MfaStepUp` · `403 FORBIDDEN` → MFA/role guidance, **never a dead end** · test: logged-out and `PASSENGER` both land on the correct page |

---

### Sprint 9 — Operator refunds · reschedule (W17–18)

**Goal:** operator-initiated money-out under step-up and dual approval; reschedule as a single atomic claim swap.

**Exit gate:** above-cap refund demands step-up + second approver · BR-14 reschedule property green (never 0 or 2 active claims).

#### Backend — 24 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| BE-6.4 | Operator refund | 8 | P1 | BE-6.1, BE-2.7 | `POST /admin/bookings/{pnr}/refund` requires MFA step-up · value caps enforced; **above threshold requires a second approver** · `initiated_by` immutable; audit row written · test: above-cap without step-up → 403; without the second approver → 409 |
| BE-6.5 | Reschedule | 8 | P1 | BE-4.6, BE-6.1 | `POST /bookings/{pnr}/reschedule` releases the old claim and creates the new one **in a single transaction** · **never 0 or 2 active claims** (property test, BR-14) · server-side fare difference `max(0, new − old)`, **never a negative refund** · lock order `bookings → payments` |
| BE-6.6 | Auto-refund on late capture | 3 | P0 | BE-5.6, BE-6.1 | executes `RefundDue` with the same idempotency discipline · test: duplicate `RefundDue` → **one** refund · booking and money state consistent afterwards |
| BE-6.8 | Refund observability | 5 | P1 | BE-6.2 | refund velocity metric + `Σ refunds ≤ captured` alert · settlement notification emitted (`BR-26`) · **V8** (triple concurrency: webhook + cancel + expiry) green |

#### Frontend — 8 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| FE-F5.4 | Cancel flow + refund preview | 8 | P0 | BE-6.3 | `/bookings/[pnr]/cancel` with `RefundPreview`: fare refunded, fee, settlement ETA (5–7 days) · all amounts **server-computed** (`BR-24…27`) · confirm requires `acknowledgeFareRules` for a partial/zero refund · idempotent with `Idempotency-Key` · **no optimistic UI** — pending spinner instead (`INV-B01`) · Playwright: the refund row appears only after the server confirms |

> FE is deliberately light this sprint (**8 / 36 SP**). Spare capacity is the buffer for pulling `F6.3` / `F6.4` forward if their backend lands early — see §7 R7.

---

### Sprint 10 — Admin console + tuning (W19–20)

**Goal:** operator tools complete; the load test lands and its numbers replace the shipped rate-limit defaults.

**Exit gate:** export audit + CSV formula neutralisation · rate-limit numbers from the load test landed · V1–V14 green.

#### Backend — 27 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| BE-7.2 | Admin dashboard + reports | 8 | P1 | BE-6.4 | `GET /admin/dashboard`, `/admin/bookings`, `/admin/reports/{name}/export` · **CSV formula neutralisation** (leading `'` on `=`, `+`, `-`, `@`) · MFA step-up + audit row per export · reads from the replica if present, primary otherwise |
| BE-7.5 | Rate-limit + cache tuning | 3 | P1 | BE-4.8, load test | numbers from the load test **replace** the shipped defaults in config · `avail:*` TTL widened only where metrics justify; key-shape audit done · Redis memory alerts configured · no behaviour change without a recorded before/after metric |
| BE-7.6 | Autovacuum / vacuum tuning | 3 | P1 | BE-4.9 | `autovacuum_vacuum_scale_factor = 0.001` on `seat_claims` (+ `threshold = 500`) · `autovacuum_vacuum_insert_scale_factor = 0.01` · dead-tuple alert at 100 k configured · **V14 soak**: index size bounded after 1 M claim/release cycles |
| BE-7.7 | Load-shedding polish | 5 | P1 | BE-4.8 | pool admission control returns `503` + `Retry-After` **before** queueing · circuit breaker opens at threshold and fails fast with `502` · **V12 chaos**: retry storm → no connection-pool exhaustion |
| BE-7.8 | Security hardening sweep | 8 | P2 | BE-2.10 | audit hash-chain + WORM checkpoint (Z8) · per-module DB grants — search role has **no write grant** (Z9/Z10) · egress allowlists (A10) · signed releases (A06) · every `P2` item in `security-review.md` marked resolved with an evidence link |

#### Frontend — 32 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| FE-F6.2 | Admin dashboard | 8 | P1 | BE-7.2 | `/admin/dashboard`: sales, occupancy, cancellations, channel split · `DataTable` with URL-synced filters, sort, pagination · **no optimistic writes on money or capacity** · loading/empty/error states · data resolves against `BE-7.2` in the same sprint |
| FE-F5.5 | Reschedule flow | 8 | P1 | BE-6.5 | `/bookings/[pnr]/reschedule`: new journey selection + fare-difference review · `acceptFareDifference` required when the new fare is higher · server is the arbiter; `ILLEGAL_TRANSITION` → refresh + explain · idempotent with `Idempotency-Key` · test: retry after timeout → **one** reschedule |
| FE-F6.3 | Booking lookup + operator refund | 8 | P1 | BE-6.4 | `/admin/bookings` search by PNR/name/payment ref; detail page · `PnrLookup` renders unauthorized reads as **"not found", never "forbidden"** · `RefundDialog`: amount, reason, caps, dual-approval state above threshold · idempotency key required on submit · test: a cross-user PNR renders not-found |
| FE-F6.4 | Inventory + fare-rule editors | 8 | P1 | BE-3.2, BE-6.7 | `InventoryEditor` sends `version`; stale `409` → reload + diff prompt, **no silent overwrite** · `/admin/fare-rules` CRUD mirroring the DB checks (`adjustment ≥ 0`, percent 0–100) · **no optimistic writes on capacity** · test: two tabs editing → the second save is blocked with a diff prompt |

---

### Sprint 11 — Reports · replica · counters (W21–22) — *metric-gated*

**Goal:** pull the scaling levers that have actually triggered. **A gated task that has not triggered is not started — it is carried forward as `P2`.**

**Exit gate:** the triggering metric recovers · V1–V14 still green · `uq_active_seat_claim` guarantee unchanged.

#### Backend — 13 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| BE-7.1 | Read replica for search + reporting | 5 | **P2 — gated** | BE-7.2 | **Trigger:** p95 `/search` > 500 ms **or** `COUNT(*)` > 60 % of DB load · search + reporting read from the replica; **booking writes stay on primary** · replication lag surfaced as a metric; booking re-verifies (`INV-S04` unaffected) · V1–V14 green on the split topology |
| BE-7.3 | Denormalised `available` counter | 8 | **P2 — gated** | BE-7.1 | **Trigger:** `COUNT(*)` still dominant after BE-7.1 · counter written **only** on the cold path / commit-time, version-guarded · arch test asserts **no read-modify-write on the booking path** · `INV-S04` property test still green |

#### Frontend — 10 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| FE-F6.5 | Reports export + audit viewer | 5 | **P2 — gated** | BE-7.2 | `/admin/reports`: job-style export ("preparing → ready") with a download link, **never blocks the page** · CSV is formula-safe **server-side**; the client does not post-process · `/admin/audit-log`: append-only viewer with filters; rows not editable or deletable in the UI (`INV-G03`) · MFA step-up on export · test: export completes **and** an audit row is written |
| FE-S11-a | Hardening + regression pass | 5 | P1 | all S1–S10 FE | axe clean across every route · `ApiErrorView` coverage complete for all 14 codes · perf budgets re-asserted (TTFB 500 ms, seat map 100 ms) · Playwright suite green in CI · no `P1` a11y or error-handling finding open |

---

### Sprint 12 — Partitioning · split · release (W23–24) — *metric-gated*

**Goal:** the last two scaling levers plus release hardening. Same rule: **a lever that has not triggered is not built.**

**Exit gate:** PG16 partial-index behaviour on a partitioned table **verified and recorded** · correctness suite green on every lever · Release DoD (§1.3) satisfied.

#### Backend — 21 / 36 SP

| ID | Task | SP | Pri | Depends on | Definition of Done |
|---|---|---|---|---|---|
| BE-7.4 | Partition `seat_claims` | 8 | **P2 — gated** | BE-4.9 | **Trigger:** > 50 M rows · **first** verify the partial unique index on PG16 in staging and **record the result in `ADRs.md`** · if unsupported → fall back to the `active_seat_holds` table (`database-design.md` §6.3) · `PARTITION BY RANGE (journey_date)` with uniqueness **still global** · V1 + V2 re-run green on the partitioned schema |
| BE-7.9 | Split-readiness (search extract) | 8 | **P2 — gated** | BE-7.1 | **Trigger:** sustained > 30 % API CPU in search · extract along the **existing port boundary**; booking stays monolithic · the same test suite runs against the extracted service · **`uq_active_seat_claim` guarantee unchanged** — no schema or lock change |
| BE-S12-a | Release hardening | 5 | P0 | all BE P0/P1 | Release DoD (§1.3) satisfied · runbook written, dashboards + alerts from `concurrency.md` §9.1 deployed · `V1`–`V14` green against real PgBouncer · load test evidence attached: `booking_tx p99 < 50 ms`, `deadlocks_total = 0`, `pool_waiting = 0` · every `INV-*` traced to a passing test |

---

## 4. Task summary

| Track | P0 | P1 | P2 | Total tasks | Total SP |
|---|---|---|---|---|---|
| Backend | 37 | 22 | 5 | 64 | 338 |
| Frontend | 21 | 13 | 2 | 36 | 199 |
| **Total** | **58** | **35** | **7** | **100** | **537** |

| Phase / Feature | Sprints | Tasks | SP |
|---|---|---|---|
| BE Phase 1 — Foundation | S1–S2 | 10 | 48 |
| BE Phase 2 — Authentication | S2–S3 | 10 | 52 |
| BE Phase 3 — Search | S4 | 7 | 34 |
| BE Phase 4 — Booking | S5–S6 | 9 | 48 |
| BE Phase 5 — Payment | S6–S8 | 10 | 48 |
| BE Phase 6 — Refunds | S8–S9 | 8 | 47 |
| BE Phase 7 — Optimization *(gated)* | S10–S12 | 9 | 56 |
| BE release hardening | S12 | 1 | 5 |
| FE F0 — Foundation | S1–S2 | 6 | 29 |
| FE F1 — Auth & Account | S2–S4 | 5 | 29 |
| FE F2 — Search & Discovery | S4–S5 | 5 | 27 |
| FE F3 — Seat Selection & Checkout | S5–S6 | 5 | 26 |
| FE F4 — Payment & Confirmation | S7 | 4 | 18 |
| FE F5 — Tickets & History | S8–S10 | 5 | 31 |
| FE F6 — Admin Console | S8–S11 | 5 | 34 |
| FE hardening + regression pass | S11 | 1 | 5 |
| | | **100** | **537** |

---

## 5. Critical path

```
BE-1.1 → BE-1.3 → BE-1.7 → BE-2.2 → BE-2.5 → BE-4.1 → BE-4.2
       → BE-4.4 → BE-5.1 → BE-5.3 → BE-5.4 → BE-6.1 → BE-6.3
       → BE-6.5 → BE-7.2 → BE-7.1 → BE-7.4
```

| Segment | Owner | Risk if it slips |
|---|---|---|
| S1 Foundation (BE-1.1 … 1.7) | Backend | Everything downstream stops — no task in S2+ has a ready dependency |
| S2–S3 Auth (BE-2.2 → 2.7) | Backend | Booking cannot be guarded; FE F1 integration stalls |
| S5 Booking (BE-4.1 → 4.4) | Backend | **The core guarantee lands here** — any slip pushes payment and refunds |
| S6 Payment port (BE-5.1) | Backend | Only the adapter waits on OQ-1; the port must not |
| S10–S12 Gated levers | Backend | Not actually critical — they are `P2` and carry forward rather than block |

**Frontend is not on the critical path** provided the second engineer joins at S5. With one engineer, FE runs to S16 and *becomes* the critical path — this is the single most important staffing decision in the plan.

---

## 6. External gates

| Gate | Blocks | Sprint needed | Mitigation if open |
|---|---|---|---|
| **OTP / SMS provider** | BE-2.1 | S2 | Mock behind the notification port (already the design) |
| **Timetable upstream** | BE-3.1 | S4 | Fixtures + the ACL interface — search is read-only, so stubbing carries no correctness risk |
| **Gateway selection (`PRD.md` OQ-1)** | BE-5.3 signature scheme, the real adapter | S7 | **BE-5.1 port + mock adapter ships in S6 regardless** — only the adapter and signature scheme wait |
| **Load-test results** | BE-7.5 | S10 | Conservative defaults already shipped in S2–S4; S10 *tunes*, never invents |
| **PG16 staging environment** | BE-7.4 verification | S12 | Fallback path documented in advance (`database-design.md` §6.3) |

---

## 7. Sequencing risks

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | OQ-1 gateway undecided past S6 | Medium | Payment blocked at S7 | BE-5.1 port + mock in S6; only the adapter is gated |
| R2 | Second frontend engineer not approved | Medium | **FE becomes the critical path (S16)** | Highest-leverage decision in the plan — approve before S5 |
| R3 | BE-1.7 OpenAPI pipeline slips | Low | FE F0.4 blocked → FE stalls from S2 | It is `P0` and first in the plan; treat a slip as a sprint-level incident |
| R4 | V1 fails in S5 | Low | Core guarantee in doubt | Do not proceed to S6; the fix is in the index or the transaction, not in a lock |
| R5 | Gated levers built early | Medium | Waste, and risk to the guarantee | `P2` rule: **trigger fires or the task is carried forward**, never started on speculation |
| R6 | Phase 7 scope creeps into S10–S11 | Medium | Delivery slips past S12 | Phase 7 is explicitly open-ended; anything untriggered after S12 goes to a post-launch backlog |
| R7 | Admin console (F6) under-estimated | Medium | S10–S11 FE pressure | F6.2/F6.3/F6.4 are 24 SP across two sprints at 36 SP capacity — has headroom |

---

## 8. Traceability

| Sprint | Backend roadmap | Frontend roadmap | ADRs |
|---|---|---|---|
| S1 | Phase 1 (1.1–1.7) | F0 (F0.1, F0.2, F0.3, F0.6) | 001, 005, 007, 009, 010 |
| S2 | Phase 1 (1.8–1.10) + Phase 2 (2.1–2.3) | F0 (F0.4, F0.5) + F1 (F1.2) | 005, 006, 007 |
| S3 | Phase 2 (2.4–2.10) | F1 (F1.1, F1.3, F1.5) | 006 |
| S4 | Phase 3 (3.1–3.7) | F1 (F1.4) + F2 (F2.1, F2.5) | 006, 011 |
| S5 | Phase 4 (4.1–4.5, 4.7) | F2 (F2.2–F2.4) + F3 (F3.1) | **002, 003, 004, 012** |
| S6 | Phase 4 (4.6, 4.8, 4.9) + Phase 5 (5.1, 5.2, 5.9) | F3 (F3.2–F3.5) | 003, 004, 005, 008, 012 |
| S7 | Phase 5 (5.3–5.7, 5.10) | F4 (F4.1–F4.4) | 005, 008 |
| S8 | Phase 5 (5.8) + Phase 6 (6.1–6.3, 6.7) | F5 (F5.1–F5.3) + F6 (F6.1) | 005, 008, 012 |
| S9 | Phase 6 (6.4–6.6, 6.8) | F5 (F5.4) + F6 (F6.2) | 006, 008, 012 |
| S10 | Phase 7 (7.2, 7.5–7.8) | F5 (F5.5) + F6 (F6.3, F6.4) | 001, 002, 011 |
| S11 | Phase 7 (7.1, 7.3) | F6 (F6.5) + hardening | 001, 002, 011 |
| S12 | Phase 7 (7.4, 7.9) + release | — | 001, 002, 011 |

