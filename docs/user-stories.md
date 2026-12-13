# User Stories & Acceptance Criteria — Railway Ticket Booking System (MVP)

| Field | Value |
|---|---|
| **Status** | Draft v2.0 — PM rewrite |
| **Date** | 2026-12-11 |
| **Owner** | Product |
| **Sources** | `docs/prd.md` v2.0 · `docs/use-cases.md` v2.0 |
| **Scope** | **MVP only** — 9 epics · 30 stories · 349 SP (estimates, tasks, and subtasks in `docs/product-backlog.md`) |
| **Companions** | `docs/use-cases.md` (UC-01…08) · `docs/product-backlog.md` (epics → tasks → subtasks) |

**Format:** `As a <role> / I want <goal> / So that <benefit>` + acceptance criteria (AC).
**Priority:** **P0** = launch-blocking · **P1** = important, may slip one sprint · **P2** = gated, do not start until the trigger fires.
**Ordering:** stories are grouped by epic in delivery sequence; the priority field carries the value judgement.
**Every story maps to at least one use case in `docs/use-cases.md` — no orphan stories, no use case without a story.**

---

## Epic EP1 · Foundation & Platform *(enabler — no direct user, everything depends on it)*

### US-A1 · Repository, CI, and contract-first pipeline

> As an **engineer on this product**, I want every change validated against a living API contract, so that features integrate without drift and defects are caught before release.

- **Priority:** P0 · **Estimate:** 13 SP · **Covers:** PRD §6 Foundation, ADR-007, NFR-25
- **Value:** The rail every other story ships on — a slip here blocks all feature work.

**Acceptance criteria:**
- [ ] Given a clean clone, when install → build → test run, then they pass locally and in CI.
- [ ] Given a DTO changes without a spec diff, when CI runs, then the build fails (ADR-007 drift gate).
- [ ] Given the generated client, when the app compiles, then no hand-written fetch wrapper exists (lint-enforced).
- [ ] Given any API response, when inspected, then it uses the standard envelope and carries `X-Correlation-Id`.
- [ ] Given a feature flag is toggled, when the app runs, then behaviour changes without a redeploy (NFR-25).

### US-A2 · Database schema and the seat-uniqueness invariant

> As a **passenger**, I want certainty that my seat cannot be sold to someone else, so that I am never turned away at the gate.

- **Priority:** P0 · **Estimate:** 18 SP · **Covers:** PRD §6 Foundation, NFR-09/10/11, ADR-003
- **Value:** The MVP's explicit guarantee (G2) lives here — this is the reason the product can be trusted at all.

**Acceptance criteria:**
- [ ] Given an empty database, when migrations run, then they apply clean and are a no-op on re-run.
- [ ] Given `uq_active_seat_claim (schedule_id, journey_date, carriage, seat_no) WHERE status='ACTIVE'`, when a second `ACTIVE` claim for one seat is inserted, then it fails with `23505`.
- [ ] Given the app database role, when it attempts to delete audit rows or claims, then the operation is denied.
- [ ] Given connection settings, when verified through the pooled endpoint, then statement/lock/idle timeouts are enforced (risk MVP-01 closed).
- [ ] Given any booking row, when its status is read, then it is one of `PENDING/CONFIRMED/COMPLETED/EXPIRED` only (NFR-11).

### US-A3 · Observability baseline

> As the **team on call**, I want every request traceable and every critical failure alerted, so that production problems are diagnosed in minutes, not hours.

- **Priority:** P0 · **Estimate:** 8 SP · **Covers:** NFR-23/24
- **Value:** Launch without visibility means every incident starts blind.

**Acceptance criteria:**
- [ ] Given a request, when it completes, then one correlation ID appears on every log line for it.
- [ ] Given log fixtures containing tokens, PNRs, and emails, when written, then all three are redacted.
- [ ] Given a synthetic failure, when health checks evaluate it, then the alert fires (NFR-24).
- [ ] Given the metrics endpoint, when requested from the public port, then it is unreachable.

---

## Epic EP2 · Accounts & Authentication

### US-B1 · Register with OTP

> As a **guest**, I want to register with my email or phone using an OTP, so that my account is verified and my bookings are tied to me.

- **Priority:** P0 · **Estimate:** 16 SP · **Covers:** UC-01, FR-27, NFR-18
- **Value:** Owned bookings and attributable actions — the base for everything personal.

**Acceptance criteria:**
- [ ] Given a valid unregistered email, when the form and correct OTP are submitted, then the account activates with role `PASSENGER` and the user is directed to sign in (UC-01 AC).
- [ ] Given an already-registered identifier, when submitted, then registration is rejected with a clear message and **no new account row** is created.
- [ ] Given an expired OTP, when submitted, then it is rejected, a new one can be requested, and the account stays inactive.
- [ ] Given a public-endpoint attempt to create `OPERATOR`/`ADMIN`, when processed, then it returns 403 and no privileged account exists.
- [ ] Given a rate-limit burst, when the threshold is exceeded, then 429 is returned and **no OTP is sent**.
- [ ] Given the OTP provider is down, when registration is attempted, then no half-activated account can sign in.

### US-B2 · Sign in with short-lived JWT and rotating refresh

> As a **returning user**, I want a secure session that survives routine use but can be revoked instantly, so that my account stays protected without constant re-login.

- **Priority:** P0 · **Estimate:** 16 SP · **Covers:** UC-02, FR-27, NFR-15, ADR-006
- **Value:** Session security for every passenger and privileged action.

**Acceptance criteria:**
- [ ] Given correct credentials, when login runs, then a short-lived access token and a rotating refresh cookie are issued (UC-02 AC).
- [ ] Given the refresh cookie, when its attributes are inspected, then it is `__Host-` + `Secure; HttpOnly; SameSite=Strict`; the login body never contains a refresh token.
- [ ] Given a rotated-out refresh token is replayed, when `/auth/refresh` is called, then the whole session family is revoked → 401.
- [ ] Given an unknown user and a wrong password, when compared, then response body and timing are identical (no enumeration).
- [ ] Given logout, when the token is reused, then it returns 401.
- [ ] Given a token expiry mid-session, when the client refreshes silently (one shared in-flight call), then the user never loses the page.

### US-B3 · Role-based access control and MFA

> As an **administrator**, I want privileged actions gated behind MFA and every route deny-by-default, so that a leaked password alone can never expose the platform.

- **Priority:** P0 · **Estimate:** 16 SP · **Covers:** UC-02 A1/A3, UC-08 preconditions, NFR-16, SEC-02/03
- **Value:** Security posture for operator/admin surfaces — a launch gate, not a hardening nicety.

**Acceptance criteria:**
- [ ] Given an unknown or missing role claim, when authorization runs, then access is denied by default — fail-closed, never fail-open (UC-02 A3).
- [ ] Given the route × role matrix, when executed as tests in CI, then every cell returns the expected status; a new unguarded route fails CI.
- [ ] Given an `OPERATOR` login without a valid MFA code, when submitted, then 401 with no token; a wrong code gives a uniform error (no oracle).
- [ ] Given an `ADMIN` login with MFA, when it succeeds, then an audit row records the privileged sign-in (BR-33).
- [ ] Given a passenger calls any `/admin/*` endpoint, when authorization runs, then 403 FORBIDDEN.

---

## Epic EP3 · Search & Discovery

### US-C1 · Search for a train

> As a **guest**, I want to search trains by origin, destination, and date without logging in, so that I can find a journey before committing to anything.

- **Priority:** P0 · **Estimate:** 13 SP · **Covers:** UC-03, FR-01, FR-02, NFR-01/08
- **Value:** Top of the funnel — the entry point of the core loop; friction here costs every downstream conversion.

**Acceptance criteria:**
- [ ] Given origin, destination, and date, when searched, then matching trains return within 500 ms (p95) with seat counts and the flat fare (UC-03 AC).
- [ ] Given an unauthenticated guest, when they search, then no login prompt appears.
- [ ] Given out-of-window dates, flex > ±3, or an unknown station, when submitted, then each returns a typed 400.
- [ ] Given results, when sorted by time/duration/fare, then the sort persists in the URL and a pasted URL reproduces identical results.
- [ ] Given no matches, when results are empty, then a clear message with alternate dates is shown.
- [ ] Given the payment subsystem is down, when the guest searches, then search still works (NFR-08).

### US-C2 · Availability and seat-map reads

> As a **passenger**, I want to see which seats are actually free, so that I can choose where I sit before I pay.

- **Priority:** P0 · **Estimate:** 11 SP · **Covers:** UC-03 A4, FR-02, FR-03, NFR-10/12
- **Value:** Availability truth converts browsers into buyers — and never oversells.

**Acceptance criteria:**
- [ ] Given any query sequence, when availability is read, then the count is never negative and counts `ACTIVE` claims only (NFR-10).
- [ ] Given a hold that has expired, when the seat map is read, then the seat reads as free (lazy expiry).
- [ ] Given an unknown schedule id, when read, then 404 with a typed code.
- [ ] Given the availability query plan at 1 M rows, when inspected, then an index is used — no seq scan on `seat_claims`.
- [ ] Given route suggestions, when typed, then ranked matches return within budget *(P1)*.

### US-C3 · Fare transparency

> As a **passenger**, I want the all-inclusive price before I pay, so that there are no surprises at checkout or on my statement.

- **Priority:** P0 · **Estimate:** 8 SP · **Covers:** UC-03 step 3, FR-04, INV-M01, NFR-28
- **Value:** Price trust — displayed total is the charged total, which removes a whole class of disputes.

**Acceptance criteria:**
- [ ] Given search results and checkout, when rendered, then the amount comes from the server as integer minor units — no floats (INV-M01).
- [ ] Given client code, when fare arithmetic is attempted, then lint/arch checks fail the build.
- [ ] Given the checkout screen and the payment request, when compared, then the totals are exactly equal (end-to-end test).
- [ ] Given payment submission, when reviewed, then every line item was already visible before it (no post-payment fees).

### US-C4 · Read-through availability cache *(gated)*

> As a **passenger**, I want search to stay fast at peak, so that I am not stuck staring at a spinner while others buy my seat.

- **Priority:** P2 · **Estimate:** 5 SP · **Trigger:** p95 `/search` > 500 ms recorded in a production-like load test · **Covers:** ADR-011 (amended), NFR-12
- **Value:** Performance lever only — never a correctness dependency; building it early is waste.

**Acceptance criteria:**
- [ ] Given a cache miss, when served, then the response falls through to Postgres and is identical.
- [ ] Given the cache is stopped or flushed, when search runs, then responses are byte-identical (INV-S06).
- [ ] Given the trigger metric, when it has not fired, then the story is **not started** (carried as P2).

---

## Epic EP4 · Seat Selection

### US-D1 · Interactive seat map and selection

> As a **passenger**, I want to pick an exact seat — or let the system assign one — so that my travel group sits together.

- **Priority:** P0 · **Estimate:** 13 SP · **Covers:** UC-04 main flow/A1/A2, FR-03, FR-07, NFR-22
- **Value:** Seat choice is the primary purchase driver; this is where browsing becomes intent.

**Acceptance criteria:**
- [ ] Given the seat map, when rendered, then occupied seats are visually distinct and non-selectable; five states shown (available/held/selected/sold/unsellable).
- [ ] Given keyboard-only input, when navigating, then `role="grid"` works with per-seat labels ("Coach A, seat 12, available") and axe is clean (NFR-20).
- [ ] Given auto-assignment, when run 100× against a partially sold map, then zero occupied or nonexistent seats are ever picked (BR-08).
- [ ] Given two passengers race for one seat, when both submit, then exactly one succeeds and the other gets `409 SEAT_UNAVAILABLE` with a refreshed map (BR-18).
- [ ] Given any single seat interaction, when measured, then response ≤ 100 ms.
- [ ] Given search results, when proceeding to seat selection, then the standard booking is completable in ≤ 3 interactions (NFR-22).

### US-D2 · Hold countdown and conflict recovery

> As a **passenger**, I want to see how long my seat is held and recover calmly if I lose a race, so that checkout never feels like a trap.

- **Priority:** P0 · **Estimate:** 11 SP · **Covers:** UC-04 A2/A3/A4, FR-06
- **Value:** Protects the payment step — the last metres before revenue.

**Acceptance criteria:**
- [ ] Given the server-provided `expiresAt`, when the countdown renders, then it is never derived from the local clock — ±5 min skew changes nothing (RC-12).
- [ ] Given under 60 seconds remain, when rendered, then urgency styling appears with a polite `aria-live` announcement.
- [ ] Given a `409 SEAT_UNAVAILABLE`, when received, then the user sees "seat taken", the map refreshes, and **no client retry ever fires on a 409** (asserted).
- [ ] Given the hold expires, when the user is on checkout, then an expired view with a one-click re-search appears — no error boundary, no console error (UC-04 A3).

### US-D3 · Soft holds for instant feedback *(gated)*

> As a **passenger**, I want the seat map to reflect my selection instantly, so that I trust the system while I type my payment details.

- **Priority:** P2 · **Estimate:** 3 SP · **Trigger:** seat-conflict rate > 2 % of booking attempts in load test · **Covers:** ADR-011 (as amended)
- **Value:** UX optimisation layered over the database guarantee — never a substitute for it.

**Acceptance criteria:**
- [ ] Given the booking transaction, when it commits, then the hold key is written **after** commit only; a crash before commit leaves no key.
- [ ] Given the KV store is flushed, when booking runs, then correctness is unaffected (INV-S06).
- [ ] Given another user, when they attempt release, then the ownership-scoped key cannot be released by them.

---

## Epic EP5 · Booking

### US-E1 · Create a booking atomically

> As a **passenger**, I want one transaction to create my booking and hold my seats, so that I get a PNR with no partial states or orphaned holds.

- **Priority:** P0 · **Estimate:** 16 SP · **Covers:** UC-05 main flow/A1/A2/A4/A5, FR-05, FR-08, FR-09, FR-14
- **Value:** The transaction everything else money-related hangs off — correctness here is the product.

**Acceptance criteria:**
- [ ] Given a valid booking request, when the transaction commits, then `bookings → seat_claims → outbox` land together, with **no network I/O inside the transaction** (arch test, INV-G01).
- [ ] Given a seat conflict (`23505`), when mapped, then the caller receives `409 SEAT_UNAVAILABLE` with no SQLSTATE/SQL text leaked, and is **never retried server-side** (ADR-004).
- [ ] Given the same `Idempotency-Key` and payload, when replayed, then the original booking and **same PNR** return — no second row (INV-G05).
- [ ] Given the same key with a *different* payload, when submitted, then `409 IDEMPOTENCY_KEY_REUSED` and zero rows written.
- [ ] Given a request exceeding `MAX_SEATS_PER_BOOKING`, when validated, then it is rejected before any insert (FR-09).
- [ ] Given a foreign PNR, when read, then the response is **404, never 403**, and discloses nothing (INV-G04).

### US-E2 · Prove the no-double-booking guarantee

> As a **passenger**, I want the platform to prove — on every merge — that a seat can never be sold twice, so that the guarantee is a fact, not a hope.

- **Priority:** P0 · **Estimate:** 13 SP · **Covers:** UC-05 A1/A2, FR-08, NFR-09/12, ADR-003/004
- **Value:** This story *is* goal G2 — the reason to choose this platform over a counter.

**Acceptance criteria:**
- [ ] Given 200 concurrent claims for one seat, when they race, then exactly **1 wins** and 199 receive `23505` (CI, required for merge).
- [ ] Given the losing attempts, when the dust settles, then row counts equal pre-race counts plus the single winner — zero orphan claims (INV-S05).
- [ ] Given parallel replays of one `Idempotency-Key`, when run, then exactly one booking and one PNR exist (V9-style).
- [ ] Given the cache layer stopped or flushed, when the suite runs, then it stays green (INV-S06).
- [ ] When the suite finishes, then `deadlocks_total = 0` is asserted.

### US-E3 · Release seats from unpaid bookings

> As a **passenger**, I want abandoned checkouts to free their seats automatically, so that inventory is never stranded while I browse alternatives.

- **Priority:** P0 · **Estimate:** 11 SP · **Covers:** UC-05 A3, FR-23, RC-12
- **Value:** Inventory availability directly gates sellable revenue at peak.

**Acceptance criteria:**
- [ ] Given a `PENDING` booking past `expires_at`, when any read touches it, then it reads as `EXPIRED` with claims released atomically — never one without the other.
- [ ] Given expiry, when computed, then `now()` comes from the **database clock**, immune to function clock skew (RC-12).
- [ ] Given two concurrent scheduler instances, when both sweep, then each booking expires **exactly once** (V7-style).
- [ ] Given a `CONFIRMED` booking, when the sweep runs (even repeatedly), then it is never touched.
- [ ] Given the platform's minimum cron interval, when verified, then it cannot exceed the 10-minute hold window (risk MVP-02 closed).

### US-E4 · Checkout and booking self-service

> As a **passenger**, I want a simple checkout and a history of my own bookings, so that I can confirm what I bought without contacting support.

- **Priority:** P0 · **Estimate:** 11 SP · **Covers:** UC-05 step 1, PRD M3 (view own bookings), NFR-22, FR-28 (history)
- **Value:** Closes the loop post-purchase; deflects the single most common support question ("what did I book?").

**Acceptance criteria:**
- [ ] Given the checkout page, when rendered, then journey, per-traveller detail fields, and the **server** total appear — no client-side price math.
- [ ] Given a timed-out submit, when retried, then the same `Idempotency-Key` is reused → exactly one booking, same PNR.
- [ ] Given `409 IDEMPOTENCY_KEY_REUSED`, when received, then the client refetches — it never silently re-submits.
- [ ] Given the history page, when paginated, then the URL survives a hard reload and shows **only the caller's** bookings.
- [ ] Given a foreign PNR in the URL, when opened, then a not-found page renders — never a retry loop, never another user's data.

---

## Epic EP6 · Payment

### US-F1 · Pay through the provider port

> As a **passenger**, I want to pay with the method I already trust, so that checkout finishes without handing my card details to a new party.

- **Priority:** P0 · **Estimate:** 16 SP · **Covers:** UC-06 preconditions/steps 1–3, FR-11, FR-14, ADR-008, NFR-13
- **Value:** Revenue capture — and the adapter keeps provider decision Q3 from blocking development.

**Acceptance criteria:**
- [ ] Given the payment port, when tested against the mock adapter, then the domain has zero imports from the adapter file (arch test).
- [ ] Given `POST /bookings/{pnr}/pay`, when called, then it returns `202 {status: PENDING}` and the booking state does not change (FR-12 precondition).
- [ ] Given a client-reported "success", when received, then nothing confirms — only the webhook does (BR-19).
- [ ] Given the payment page, when inspected, then **no card input elements exist in our DOM** — hosted fields/redirect only (NFR-13).
- [ ] Given the displayed amount and the charge, when compared, then they are exactly equal (FR-04 chain).
- [ ] Given a foreign PNR or an expired hold, when paying, then 404 and 409 respectively.

### US-F2 · Confirm only on a verified webhook

> As a **passenger**, I want my booking confirmed only when the provider has really charged me, so that I never hold a ticket that wasn't paid for.

- **Priority:** P0 · **Estimate:** 16 SP · **Covers:** UC-06 steps 4–7/A3/A4, FR-12, ADR-008, BR-15/30
- **Value:** The money-truth boundary — the single most security-sensitive story in the MVP.

**Acceptance criteria:**
- [ ] Given a forged or missing webhook signature, when received, then `401` with **zero state change** (asserted).
- [ ] Given the raw body, when verified, then the handler reads it *before* signature verification (constant-time compare).
- [ ] Given the same `event_id` delivered twice, when processed, then `200` + no-op: one confirmation, one outbox row (BR-30).
- [ ] Given a verified success webhook, when processed, then `PENDING → CONFIRMED`, payment recorded, and one outbox message commit in **one** transaction.
- [ ] Given an amount/currency mismatch against the payments row, when verified, then the event is rejected and alerted.
- [ ] Given a successful webhook for an `EXPIRED` booking, when processed, then confirmation is refused and captured money is automatically returned (BR-15, Q8).
- [ ] Given a late webhook after expiry (V6), when run, then expiry always wins — never a confirmed booking.

### US-F3 · Recover from failed payments

> As a **passenger**, I want clear feedback and a safe retry when payment fails, so that a transient error doesn't cost me my seat.

- **Priority:** P0 · **Estimate:** 11 SP · **Covers:** UC-06 A1/A2/A5/A6, FR-13, NFR-08
- **Value:** Payment success rate is revenue — every recovered decline is money (goal G3).

**Acceptance criteria:**
- [ ] Given a declined card, when shown, then the booking remains `PENDING` with seats held, and a non-technical reason is displayed (BR-22).
- [ ] Given a retry, when submitted, then it reuses the same idempotency key → **exactly one charge** ever exists (INV-M03).
- [ ] Given the payment status page, when polling, then backoff runs 2 s → 10 s, stops on terminal status, and cancels on unmount (zero requests after).
- [ ] Given any UI state, when `CONFIRMED` is shown, then it came from a server read — never from a client callback (BR-19).
- [ ] Given a gateway outage, when checkout runs, then a clear retry message appears while search stays available (NFR-08).
- [ ] Given a timeout followed by a refresh, when state resolves, then it is `CONFIRMED` or `PENDING` — never duplicated.

---

## Epic EP7 · Email Confirmation

### US-G1 · Outbox-driven confirmation email

> As a **passenger**, I want a confirmation email with my PNR and journey details the moment my booking is confirmed, so that I have proof of purchase I can retrieve offline.

- **Priority:** P0 · **Estimate:** 13 SP · **Covers:** UC-07 main flow/A3/A4, FR-17 (email), FR-25 (confirmation), FR-28 (history), ADR-005
- **Value:** Proof of purchase; the outbox pattern also closes readiness risk PRR-01.

**Acceptance criteria:**
- [ ] Given a booking transitions to `CONFIRMED`, when its transaction commits, then the outbox row commits **in the same transaction** (INV-G01).
- [ ] Given a rolled-back booking, when the rollback completes, then no outbox row and no email exist.
- [ ] Given pending rows, when two dispatchers run concurrently, then zero rows are processed twice (`FOR UPDATE SKIP LOCKED`).
- [ ] Given a send, when completed, then `processed_at` is set exactly once and failures increment `attempts`/`last_error`.
- [ ] Given a confirmed booking, when the email arrives, then it contains PNR, journey, seats, and amount paid — and the booking is visible in history (FR-17, FR-28).

### US-G2 · Delivery resilience and backlog alerting

> As the **team on call**, I want every confirmation eventually delivered or alerting, so that passengers never silently lose their proof of purchase.

- **Priority:** P0 · **Estimate:** 8 SP · **Covers:** UC-07 A1/A2/A5, PRR-01
- **Value:** Converts a known production risk (outbox never consumed) into the product's own email pipeline.

**Acceptance criteria:**
- [ ] Given a transient provider failure, when the next tick runs, then the email retries until delivered with attempts recorded.
- [ ] Given the same outbox event redelivered 3×, when consumed, then the passenger receives **one** email (dedupe on `event_id`).
- [ ] Given the oldest unprocessed row over threshold, when health evaluates it, then an alert fires **before** passengers report missing confirmations.
- [ ] Given a bounced address, when recorded, then the failure sits on the row and the booking stays `CONFIRMED` — email is delivery, not truth.

---

## Epic EP8 · Operator Management

### US-H1 · Maintain trains, schedules, and seat maps

> As a **station operator**, I want to create and update trains, schedules, and seat maps through the console, so that inventory goes on sale without engineering involvement.

- **Priority:** P0 · **Estimate:** 16 SP · **Covers:** UC-08 main flow 2–3/A5, FR-37 (new), Q1
- **Value:** Removes the operator tooling gap — without this the system is only sellable via database surgery.

**Acceptance criteria:**
- [ ] Given an MFA-completed operator, when they create or update a train schedule, then it becomes searchable immediately and an audit row is appended (UC-08 AC).
- [ ] Given a seat map request over 100 seats, when validated, then it is rejected (mvp-scope constraint).
- [ ] Given a run with `ACTIVE` claims, when an edit would remove a claimed seat, then the edit is refused with the claim count (UC-08 A5).
- [ ] Given a `PASSENGER` or unauthenticated caller, when calling any `/admin/*` route, then 403 — default-deny (SEC-02/03).
- [ ] Given an operator without MFA, when opening the console, then access is denied and no privileged session issues.
- [ ] Given the same schedule payload re-synced, when applied twice, then no duplicate rows exist.

### US-H2 · Adjust capacity safely

> As a **station operator**, I want to raise or lower capacity for a specific run with confidence checks, so that maintenance allocations and overbooking cases are handled without breaking sold seats.

- **Priority:** P0 · **Estimate:** 11 SP · **Covers:** UC-08 main flow 4/A1, FR-32, BR-16, INV-S04
- **Value:** Protects inventory truth under human error — the one place capacity can be corrupted.

**Acceptance criteria:**
- [ ] Given capacity below the current `ACTIVE` claim count, when saved, then it is rejected with a message stating that count (BR-16).
- [ ] Given a stale `version`, when saved, then 409 with **no write**; the UI shows a diff prompt, never a silent overwrite.
- [ ] Given any attempt to drive `available` below zero, when executed (even via direct SQL), then the database refuses it (INV-S04).
- [ ] Given a capacity change, when the next search runs, then the new count is visible without redeploy.
- [ ] Given the inventory editor, when saving, then there is **no optimistic write** — the UI waits for server confirmation.

### US-H3 · Booking lookup for support

> As a **support handler**, I want to look up any booking by PNR, name, or payment reference, so that I can resolve an exception without transferring the passenger or paging an engineer.

- **Priority:** P0 · **Estimate:** 8 SP · **Covers:** UC-08 main flow 5, FR-31, INV-G04
- **Value:** Launch-day support capability — the operator surface that actually gets used daily.

**Acceptance criteria:**
- [ ] Given a PNR, passenger name, or payment reference, when searched, then status, payment state, passengers, and seat claims return.
- [ ] Given any lookup, when executed, then an audit row records the access.
- [ ] Given a PNR the role may not read, when rendered, then the UI shows **"not found", never "forbidden"** — no existence leak (INV-G04).
- [ ] Given a `PASSENGER` caller, when calling the endpoint, then 403.

### US-H4 · Immutable audit log

> As an **administrator**, I want an append-only record of every administrative action, so that disputes and compliance reviews can be answered factually.

- **Priority:** P0 · **Estimate:** 8 SP · **Covers:** UC-08 main flow 6/A6, FR-36, INV-G03
- **Value:** The compliance backbone — cheap now, impossible to retrofit later.

**Acceptance criteria:**
- [ ] Given any admin mutation (trains, inventory, lookup), when it commits, then exactly one row records actor, action, target, timestamp, and before/after (redacted).
- [ ] Given the application and the database role, when update/delete on `audit_logs` is attempted, then both are denied — no route, no SQL (INV-G03).
- [ ] Given the audit viewer, when used, then entries filter by actor, action, and date, and **viewing the log is itself audited** *(viewer UI is P1)*.
- [ ] Given the viewer UI, when inspected, then no edit or delete affordance exists.

---

## Epic EP9 · Release Readiness

### US-I1 · Security baseline

> As a **passenger**, I want my data and payments handled with launch-grade security, so that I can trust the platform with my money and identity.

- **Priority:** P0 · **Estimate:** 16 SP · **Covers:** NFR-13/14/18, SEC-01/02/03, OWASP Top 10
- **Value:** Non-negotiable launch gate — a breach ends the product, not just a sprint.

**Acceptance criteria:**
- [ ] Given a missing required env var, when the app boots, then it fails fast with a clear message — no silent defaults (SEC-01).
- [ ] Given the repository, when the secret scanner runs in CI, then zero findings.
- [ ] Given responses, when headers are checked, then TLS 1.3, HSTS, CSP, and `Referrer-Policy` are present; CORS rejects non-allowlisted origins.
- [ ] Given bursts on auth, search, and booking routes, when limits are hit, then `429` + `Retry-After` return — and limits **survive a cold start** (shared storage, MVP-04).
- [ ] Given logs, database, and outbox, when fixtures containing card-shaped data are scanned, then zero hits (NFR-13).
- [ ] Given storage providers, when configured, then encryption at rest is verified with evidence (NFR-14).

### US-I2 · Performance and load validation

> As a **passenger at peak hour**, I want the platform to stay fast while thousands buy at the same time, so that I don't abandon a slow checkout.

- **Priority:** P0 · **Estimate:** 11 SP · **Covers:** NFR-01/02/03/04
- **Value:** Speed is conversion (G1, G4) — proven before launch, not after the first incident.

**Acceptance criteria:**
- [ ] Given a production-like load run, when measured, then search p95 ≤ 500 ms with evidence attached; a breach raises the NFR-01 alarm.
- [ ] Given 10,000 concurrent users / 2,000 TPS, when sustained, then no degradation occurs (NFR-03).
- [ ] Given the booking path under peak, when profiled, then `booking_tx p99 < 50 ms`, `deadlocks_total = 0`, `pool_waiting = 0`.
- [ ] Given CI, when perf budgets run, then a regression fails the build (TTFB, no client waterfalls).
- [ ] Given the race suite, when re-run at peak load, then it stays green.

### US-I3 · Operability and release readiness

> As the **team on call**, I want tested restores, a runbook, and live alerts, so that a 3 a.m. incident is a procedure, not a panic.

- **Priority:** P0 · **Estimate:** 10 SP · **Covers:** NFR-05/06/24, PRD-01
- **Value:** Keeps the 99.95 % and RTO/RPO promises (G5) believable.

**Acceptance criteria:**
- [ ] Given a real backup, when a restore into a scratch environment is executed, then it passes within RTO ≤ 15 min / RPO ≤ 1 min with timings recorded (PRD-01 closed).
- [ ] Given each critical alert (booking errors, webhook failures, outbox backlog, pool saturation), when fired, then it links to a runbook section with diagnosis and action.
- [ ] Given dashboards, when deployed, then panels and firing rules exist for all of the above and have been proven to fire.

### US-I4 · Accessibility and responsive release pass

> As a **passenger using a screen reader or a small phone**, I want the core journey to be fully usable, so that the product works for everyone, not just the majority.

- **Priority:** P1 · **Estimate:** 3 SP · **Covers:** NFR-20/21
- **Value:** Inclusive access is a launch requirement (NFR-20); the per-story ACs are P0, this sweep is the cross-cutting proof.

**Acceptance criteria:**
- [ ] Given every core route (search → seat map → checkout → booking detail), when axe runs in CI, then zero violations or documented waivers.
- [ ] Given viewports at 360 px and 768 px, when core flows are exercised, then they complete without horizontal scroll or broken layout (NFR-21).
- [ ] At release, then **no open P0/P1 accessibility defect** remains.

---

## Coverage matrix

Every MVP FR maps to at least one story; every story maps to a use case. Deferred FRs are listed beneath — they are **not** in this document by design (`prd.md` §6.2).

| FR | Story | FR | Story | FR | Story |
|---|---|---|---|---|---|
| FR-01 | US-C1 | FR-11 | US-F1 | FR-27 | US-B1, US-B2 |
| FR-02 | US-C1, US-C2 | FR-12 | US-F2 | FR-28 (history) | US-E4, US-G1 |
| FR-03 | US-C2, US-D1 | FR-13 | US-F3 | FR-31 | US-H3 |
| FR-04 | US-C3 | FR-14 | US-F1, US-E1, US-E2 | FR-32 | US-H2 |
| FR-05 | US-E1 | FR-17 (email) | US-G1 | FR-36 | US-H4 |
| FR-06 | US-D2, US-E3 | FR-23 | US-E3 | FR-37 | US-H1 |
| FR-07 | US-D1 | FR-25 (confirmation) | US-G1, US-G2 | | |
| FR-08 | US-E1, US-E2 | | | | |
| FR-09 | US-E1 | | | | |

**NFR anchors:** NFR-01/03/04 → US-I2 · NFR-02 → US-F2 · NFR-05/06 → US-I3 · NFR-07 → US-E1, US-E2 · NFR-08 → US-C1, US-F3 · NFR-09/12 → US-A2, US-E2 · NFR-10 → US-A2, US-H2 · NFR-11 → US-A2 · NFR-13/14/18 → US-I1 · NFR-15/16 → US-B2, US-B3 · NFR-20/21 → US-D1, US-I4 · NFR-22 → US-D1, US-E4 · NFR-23/24 → US-A3, US-I3 · NFR-25 → US-A1 · NFR-28 → US-C3.

**Deferred (Phase 2, `prd.md` §6.2) — no stories exist for these on purpose:** FR-10 promo codes · FR-15/27 invoices · FR-16/18 QR & group tickets · FR-19/20/22 cancellation & reschedule · FR-21/34 refunds · FR-24 operator-cancelled service · FR-25 (reminders/disruption) & FR-26 preferences · FR-28 (saved passengers, rebook) · FR-29 account deletion · FR-30 dashboard · FR-33 fare rules · FR-35 exports · NFR-17 · NFR-27.

**P2 (gated, not scheduled):** US-C4 availability cache · US-D3 soft holds — triggers recorded on each story; a P2 whose trigger has not fired is carried, never started.

---

---

## Appendix · Story ID migration (legacy `US-xx` → current)

Earlier drafts numbered stories `US-01`…`US-33`. Baseline documents written against that scheme — `domain-model.md`, `architecture.md`, `milestones.md` — still carry legacy references; this table keeps them traceable. Current IDs are `US-<epic-letter><n>` (e.g. `US-E1`), matching `docs/product-backlog.md`.

| Legacy | Title (legacy) | Current home |
|---|---|---|
| US-01 | Find a train | US-C1 |
| US-02 | Inspect seat availability | US-C2 |
| US-03 | See the full price | US-C3 |
| US-04 | Create a booking | US-E1 (creation) · US-E4 (checkout & history) |
| US-05 | Choose my seat | US-D1 |
| US-06 | Hold my seat while I pay | US-D2 (hold countdown) · US-E3 (release) |
| US-07 | Never be sold a seat twice | US-E2 (proof) · US-A2 (invariant) |
| US-09 | Pay my way | US-F1 |
| US-10 | Get confirmed only when payment really succeeded | US-F2 |
| US-11 | Recover from a failed payment | US-F3 |
| US-14 | Receive my ticket where I need it | US-G1 — **email only**; SMS/wallet deferred (`prd.md` §6.2) |
| US-15 | Book for a group | Multi-seat booking → US-E1 / US-D1; group codes deferred (FR-18) |
| US-20 | Recover seats from unpaid bookings | US-E3 |
| US-22 | Stay informed without checking manually | US-G2 — delivery + backlog alerting only; reminders/disruption deferred |
| US-24 | Register and sign in securely | US-B1 · US-B2 · US-B3 |
| US-28 | Resolve a passenger's problem quickly | US-H3 |
| US-29 | Adjust seat inventory | US-H2 (capacity) · US-H1 (trains/schedules/seat maps — FR-37, new) |
| US-33 | Prove who changed what | US-H4 |

**Legacy → deferred (Phase 2, `prd.md` §6.2):** US-08 promo codes · US-12 invoices · US-13 QR tickets · US-16/17/18/21 cancellation & refunds · US-19 reschedule · US-23 notification prefs · US-25 rebook · US-26 account deletion · US-27 dashboard · US-30 fares & promos · US-31 operator refunds · US-32 report exports.

**New in this revision (no legacy equivalent):** US-A1/A2/A3 foundation · US-C4 availability cache *(gated)* · US-D3 soft holds *(gated)* · US-H1 operator tooling (FR-37, resolves **Q1** ✅ *2026-12-12*) · US-I1…I4 release readiness.

---

*Companions: `docs/prd.md` v2.0 (requirements) · `docs/use-cases.md` v2.0 (flows + gherkin AC) · `docs/product-backlog.md` (epics → tasks → subtasks, estimates, dependencies, task-level DoD).*
