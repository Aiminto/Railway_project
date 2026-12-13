# Use Cases — Railway Ticket Booking System (MVP)

| Field | Value |
|---|---|
| **Status** | Draft v2.0 — PM rewrite |
| **Date** | 2026-12-11 |
| **Owner** | Product |
| **Sources** | `docs/prd.md` v2.0 · `docs/mvp-scope.md` · `docs/domain-model.md` · `docs/api-contract.md` · `docs/ADRs.md` |
| **Scope** | **MVP only** — UC-01 Registration · UC-02 Login · UC-03 Search · UC-04 Seat Selection · UC-05 Booking · UC-06 Payment · UC-07 Email Confirmation · UC-08 Operator Management |
| **Excluded** | Cancellation · user-initiated refunds · waitlist · reschedule · fare rules & promos · seat classes · fare types · dashboard/reports (see `prd.md` §6.2) |
| **Companions** | `docs/user-stories.md` (stories + AC) · `docs/product-backlog.md` (epics, estimates, tasks) |

> **Reduced-MVP constraints applied throughout:** flat fare (no class/price dimension) · trains capped at **100 seats** · no per-passenger ticket cap (bounded by train capacity + `MAX_SEATS_PER_BOOKING`) · 3 roles (`PASSENGER` / `OPERATOR` / `ADMIN`) · booking states `PENDING → CONFIRMED → COMPLETED` plus `EXPIRED`.
>
> Every use case below is **P0 — launch-blocking**. Gated P2 items (cache, soft holds) live in the backlog, not here.

---

## Index

| Use case | ID | Feature | Actors | Priority | Stories |
|---|---|---|---|---|---|
| [Register an account](#uc-01--register-an-account) | UC-01 | Registration | Guest · System | P0 | US-B1 |
| [Sign in](#uc-02--sign-in) | UC-02 | Login | Passenger · Operator · Admin | P0 | US-B2, US-B3 |
| [Search for a train](#uc-03--search-for-a-train) | UC-03 | Train Search | Guest · Passenger | P0 | US-C1, US-C2, US-C3 |
| [Select seats](#uc-04--select-seats) | UC-04 | Seat Selection | Passenger | P0 | US-D1, US-D2 |
| [Create a booking](#uc-05--create-a-booking) | UC-05 | Booking | Passenger | P0 | US-E1 … US-E4 |
| [Pay for a booking](#uc-06--pay-for-a-booking) | UC-06 | Payment | Passenger | P0 | US-F1, US-F2, US-F3 |
| [Receive email confirmation](#uc-07--receive-email-confirmation) | UC-07 | Email Confirmation | Passenger (recipient) | P0 | US-G1, US-G2 |
| [Manage services and inventory](#uc-08--manage-services-and-inventory) | UC-08 | Operator Management | Operator · Admin | P0 | US-H1 … US-H4 |

---

## UC-01 · Register an account

**Feature:** Registration · **Use case ID:** UC-01 · **Priority:** P0 · **Stories:** US-B1
**Actors:**
- **Primary:** Guest (unauthenticated visitor)
- **Secondary:** Verification service (OTP delivery), System (role assignment, audit log)

**Preconditions:**
1. The guest has a valid email address or phone number.
2. The identifier is not already registered (`POST /auth/register` is reachable and rate-limited per NFR-18).
3. OTP delivery channel (email/SMS provider) is operational.

**Main flow:**
1. Guest opens the registration form and submits email or phone number, password, and display name.
2. System validates input format and checks the identifier against existing accounts.
3. System creates a **pending** account and issues a one-time password (OTP) to the identifier (FR-27).
4. Guest enters the OTP within its validity window.
5. System verifies the OTP and activates the account with the default role `PASSENGER`.
6. System writes an audit-relevant event and logs the registration.
7. System confirms activation and offers immediate sign-in (UC-02).

**Alternative flows:**
- **A1 — Identifier already registered.** Reject at step 2 with a message that discloses no more than anti-enumeration policy permits; offer sign-in (UC-02) or password recovery.
- **A2 — OTP expired or invalid.** Guest may request a new OTP up to the configured resend limit; exceeding the limit locks the attempt with a clear message and a cooldown.
- **A3 — Operator/Admin self-registration is not permitted.** Privileged accounts are created only by an existing Administrator (UC-08) and **must** enrol MFA at first sign-in (NFR-16).
- **A4 — Rate limiting / abuse.** Repeated attempts from one source trip the rate limiter (NFR-18) → `429`, no OTP issued.
- **A5 — OTP service unavailable.** Registration is not completed; the guest may retry. No half-activated account is left usable for sign-in.

**Postconditions:**
- A verified account exists with role `PASSENGER` (or an Administrator-created `OPERATOR`/`ADMIN` account pending MFA enrolment).
- The account can authenticate via UC-02; registration itself issues no session token.

**Acceptance criteria:**

```gherkin
Given a guest provides a valid, unregistered email address
When they submit the form and enter a correct OTP
Then the account is activated with role PASSENGER and they are directed to sign in

Given an email address that is already registered
When the guest submits the registration form
Then registration is rejected with a clear message and no new account row is created

Given an OTP that has expired
When the guest submits it
Then the OTP is rejected, a new OTP can be requested, and the account remains inactive

Given a registration attempt for an OPERATOR or ADMIN role via the public endpoint
When the request is processed
Then it is rejected (403 FORBIDDEN) and no privileged account is created

Given repeated registration attempts from the same source
When the configured rate limit is exceeded
Then the request returns 429 and no OTP is sent
```

---

## UC-02 · Sign in

**Feature:** Login · **Use case ID:** UC-02 · **Priority:** P0 · **Stories:** US-B2, US-B3
**Actors:**
- **Primary:** Passenger, Operator, Administrator
- **Secondary:** Authentication service (JWT issuance, MFA challenge), Audit log

**Preconditions:**
1. A verified account exists (UC-01 or Administrator-created).
2. The client is not already holding a valid access token.
3. For `OPERATOR`/`ADMIN`: MFA is enrolled and enforced (NFR-16).

**Main flow:**
1. Actor submits identifier and password to `POST /auth/login`.
2. System verifies credentials against stored salted, hashed secrets.
3. System issues a **short-lived JWT access token** and sets a **rotating refresh token cookie** (ADR-006, NFR-15).
4. The actor's role is embedded in the token claims.
5. Actor is redirected to their landing surface — passenger → search; operator/admin → management console (UC-08).

**Alternative flows:**
- **A1 — MFA challenge (Operator/Admin only).** After password verification a second factor is required; only a valid MFA code completes login. Missing/invalid MFA → `401`, no token issued.
- **A2 — Invalid credentials.** Generic failure message (no account enumeration), attempt counter incremented; lockout after the configured threshold with cooldown.
- **A3 — Unknown role / role not in enum.** Access is **denied by default** — never fail open (SEC-02). `401 UNAUTHENTICATED`.
- **A4 — Token refresh.** On access-token expiry the client calls `POST /auth/refresh`; the refresh token rotates and the old one is revoked. Reuse of a revoked refresh token revokes the whole session family (NFR-15).
- **A5 — Logout.** `POST /auth/logout` revokes the refresh session; the access token dies at its natural expiry.
- **A6 — Concurrent sessions.** Allowed; each refresh session is revocable independently.

**Postconditions:**
- A session exists scoped to the actor's role; access token short-lived, refresh revocable server-side.
- Every privileged sign-in is recorded in the append-only audit log (INV-G03).

**Acceptance criteria:**

```gherkin
Given a valid Passenger account
When correct credentials are submitted
Then a short-lived access token and a rotating refresh cookie are issued

Given an Operator account with MFA enrolled
When the password is correct but the MFA code is missing or invalid
Then login fails with 401 and no token is issued

Given an account with an unknown or unsupported role
When login is attempted
Then access is denied by default (fail-closed) and no session is created

Given an expired access token and a valid refresh cookie
When POST /auth/refresh is called
Then a new access token is issued and the refresh token is rotated

Given a revoked refresh token is replayed
When POST /auth/refresh is called
Then the entire session family is revoked and the client must sign in again

Given repeated failed sign-in attempts for one identifier
When the lockout threshold is reached
Then further attempts are blocked for the cooldown period with a clear message
```

---

## UC-03 · Search for a train

**Feature:** Train Search · **Use case ID:** UC-03 · **Priority:** P0 · **Stories:** US-C1, US-C2, US-C3
**Actors:**
- **Primary:** Guest or Passenger (search requires **no** authentication)
- **Secondary:** Availability cache (hint only, ADR-011), schedule and seat-map data

**Preconditions:**
1. Schedule data (trains, routes, dates, seat maps ≤ 100 seats) exists — **created by an Operator (UC-08, FR-37)**. **✅ Q1 resolved 2026-12-12:** operator tooling is the data strategy. The S3 seed script supplies **development/test fixtures only** and does *not* satisfy this precondition in production.
2. Origin and destination exist in the route directory (`GET /routes/suggest` available).
3. The requested journey date is within the bookable window.

**Main flow:**
1. Actor enters origin, destination, and journey date (optional passenger count; **no class field**).
2. System validates the query and executes `POST /search`.
3. System returns matching schedules with departure/arrival time, duration, remaining seat count (direct count over ≤ 100 seats), and the **flat fare** as an integer amount in minor units (INV-M01, FR-04).
4. Results are sortable by departure time, duration, or fare; the sort persists in the URL.
5. Actor selects a result → seat map / detail view (UC-04).

**Alternative flows:**
- **A1 — Flexible date (±3 days).** Actor widens the search; system returns availability and fare hints for adjacent dates (FR-01).
- **A2 — No results.** Clear empty-state message with alternate dates suggested; search itself remains available even if other subsystems fail (NFR-08).
- **A3 — Sold-out run.** Result shows `0` remaining seats and is not bookable; no `CLASS_SOLD_OUT` exists (single inventory).
- **A4 — Stale availability.** The displayed count may be up to 15 s stale (cache hint) — but a seat with an `ACTIVE` claim is **never** presented as free; the booking transaction re-verifies against the database (BR-17).
- **A5 — Unauthenticated search.** No login prompt is shown.
- **A6 — Performance breach.** p95 > 500 ms triggers the performance alarm (NFR-01) — treated as a defect, not degraded UX.

**Postconditions:**
- Actor has a ranked, bookable result set (or a clear empty state). No data is written; search is read-only.
- Correctness never depends on cache state (ADR-002, INV-S06).

**Acceptance criteria:**

```gherkin
Given an origin, destination, and journey date
When the search is submitted
Then matching trains are returned within 500 ms (p95) with remaining-seat counts and the flat fare

Given a guest who is not signed in
When they run a search
Then results are returned and no login prompt is shown

Given a run with zero remaining seats
When it appears in results
Then it is displayed as sold out and cannot proceed to booking

Given two searches for the same query
When the availability cache is disabled or flushed
Then the same seats are reported as occupied in both responses (cache is a hint only)

Given no trains match the query
When results are empty
Then a clear message with alternate dates is displayed
```

---

## UC-04 · Select seats

**Feature:** Seat Selection · **Use case ID:** UC-04 · **Priority:** P0 · **Stories:** US-D1, US-D2
**Actors:**
- **Primary:** Passenger
- **Secondary:** Seat-map service, hold/claim mechanism (`seat_claims`)

**Preconditions:**
1. A schedule with a seat map (≤ 100 seats, carriage + seat number; **no class dimension**) exists for the journey date.
2. The passenger has chosen a result from UC-03.
3. Seats shown as occupied carry an `ACTIVE` claim or are expired-but-not-yet-released (lazy expiry treats `expires_at <= now()` as free at read time).

**Main flow:**
1. Passenger opens the seat map for the selected run (`GET /trains/{scheduleId}`).
2. System renders seats by carriage; occupied seats are visually distinct and unselectable.
3. Passenger selects one or more specific seats, or requests auto-assignment.
4. System validates: seat exists in the seat map (BR-03), not already `ACTIVE` for `(schedule_id, journey_date, carriage, seat_no)` (BR-09), and within `MAX_SEATS_PER_BOOKING`.
5. On continuation, the claim is created inside the booking transaction (UC-05) and a **10-minute countdown** begins (FR-06).
6. Passenger proceeds to booking/payment (UC-05 → UC-06).

**Alternative flows:**
- **A1 — Auto-assignment.** System picks free seats by carriage, then seat number. Never assigns an occupied or nonexistent seat (BR-08).
- **A2 — Seat taken while viewing.** On submit, the partial unique index rejects the claim → `409 SEAT_UNAVAILABLE`; the passenger gets a clear "no longer available" message and a refreshed map (BR-18). **Never queued, never partially applied.**
- **A3 — Hold expiry.** If payment is not completed within 10 minutes, the claim is released (`ACTIVE → RELEASED`, soft release — ADR-003) and the seat returns to free; the passenger may search again. The countdown is shown visibly.
- **A4 — Hold extension.** Not possible once payment has been submitted.
- **A5 — Selection exceeds bounds.** Rejected before claim creation when the selection exceeds `MAX_SEATS_PER_BOOKING` or the train's remaining seats (the 100-seat train is the hard bound).

**Postconditions:**
- Either zero claims exist (validation failed / conflict), or the selected seats hold `ACTIVE` claims tied to a `PENDING` booking (INV-S05 — no orphan claims).
- Seat state is identical whether or not the cache layer is reachable (INV-S06).

**Acceptance criteria:**

```gherkin
Given a free seat on the selected run
When the passenger selects it and continues
Then an ACTIVE claim is created for that (schedule_id, journey_date, carriage, seat_no)

Given two passengers select the same seat at the same time
When both submit their selections
Then exactly one succeeds and the other receives 409 SEAT_UNAVAILABLE with a refreshed seat map

Given a seat already held by a PENDING booking that has not expired
When another passenger attempts to select it
Then the seat is shown as occupied and selection is refused

Given a passenger abandons checkout for 10 minutes
When the hold expires
Then the claim is released (ACTIVE → RELEASED, never deleted) and the seat becomes bookable again

Given the availability cache is unavailable or flushed
When the seat map is rendered and a booking is submitted
Then no seat that is actively claimed can be sold (correctness independent of cache — INV-S06)
```

---

## UC-05 · Create a booking

**Feature:** Booking · **Use case ID:** UC-05 · **Priority:** P0 · **Stories:** US-E1, US-E2, US-E3, US-E4
**Actors:**
- **Primary:** Passenger
- **Secondary:** Booking service, seat-claim table (database constraint), expiry mechanism (lazy read + cron backstop)

**Preconditions:**
1. Passenger is authenticated (UC-02) — a booking is owned by exactly one account (INV-G04).
2. Seats are selected/assigned (UC-04).
3. Passenger details are captured per traveller (no fare-type dimension).
4. An `Idempotency-Key` is supplied by the client (INV-G05).

**Main flow:**
1. Passenger reviews journey, passenger details, and the **total amount** (flat fare × seats, integer minor units — INV-M01, FR-04).
2. Passenger submits `POST /bookings` with the `Idempotency-Key`.
3. System opens **one database transaction**: inserts the booking as `PENDING`, inserts `seat_claims` (`ACTIVE`), and writes the outbox row — atomically (INV-G01).
4. The partial unique index `uq_active_seat_claim (schedule_id, journey_date, carriage, seat_no) WHERE status='ACTIVE'` arbitrates concurrency (ADR-003, BR-09, FR-08).
5. On success the system commits, returns a unique human-readable **PNR** and `expires_at` (10-minute hold), and only then performs network I/O (INV-G02).
6. Passenger proceeds to payment (UC-06).

**Alternative flows:**
- **A1 — Seat conflict.** Constraint violation `23505` is mapped to `409 SEAT_UNAVAILABLE`, **never retried server-side** (ADR-004); the transaction rolls back leaving **no** partial booking and **no** orphaned claim.
- **A2 — Idempotent replay.** Same `Idempotency-Key` + payload returns the original booking (INV-G05); same key with a *different* payload → `409 IDEMPOTENCY_KEY_REUSED`. Never a second booking or second charge (INV-M03).
- **A3 — Hold expiry before payment.** Lazy expiry (`expires_at <= now()` treated as free at read time) plus a cron backstop flips the booking to `EXPIRED` and releases claims atomically with the status change (FR-23, BR-13). Self-healing — no manual intervention.
- **A4 — Booking-size guard.** A single transaction exceeding `MAX_SEATS_PER_BOOKING` is rejected before any insert (FR-09).
- **A5 — Unauthenticated or cross-account access.** Ownership is enforced in the `WHERE` clause → `404` (never `403`) for reads of bookings not owned by the caller (INV-G04).

**Postconditions:**
- On success: a `PENDING` booking exists with a unique PNR, frozen `total_amount`, `expires_at` ≤ 10 minutes out, and one `ACTIVE` claim per seat (INV-B02, INV-B05).
- On failure: **zero** rows committed — no booking, no claim, no outbox message (INV-G01).
- Exactly one outbox message exists per committed state change (INV-B06) — this is what drives UC-07.
- The seat is now unavailable to all other passengers — **database-enforced, not application logic** (NFR-09).

**Acceptance criteria:**

```gherkin
Given a passenger with selected free seats
When POST /bookings is submitted with a valid Idempotency-Key
Then a PENDING booking with a unique PNR and a 10-minute expires_at is returned

Given two concurrent bookings for the same physical seat
When both transactions commit
Then exactly one succeeds; the loser receives 409 SEAT_UNAVAILABLE and no partial rows remain

Given the same Idempotency-Key is replayed with the identical payload
When the request is re-sent
Then the original booking is returned and no second booking or seat claim is created

Given the same Idempotency-Key is reused with a different payload
When the request is processed
Then it returns 409 IDEMPOTENCY_KEY_REUSED and no data is written

Given a booking whose hold has expired
When any subsequent read or write touches it
Then it is treated as EXPIRED, its claims are RELEASED, and its seats are bookable again

Given a passenger attempts to read another passenger's booking by PNR
When the ownership filter is applied
Then the response is 404 (never 403) and no booking data is disclosed
```

---

## UC-06 · Pay for a booking

**Feature:** Payment · **Use case ID:** UC-06 · **Priority:** P0 · **Stories:** US-F1, US-F2, US-F3
**Actors:**
- **Primary:** Passenger
- **Secondary:** Payment provider (single provider behind an adapter — FR-11, Q3), webhook route handler, booking service

**Preconditions:**
1. A `PENDING` booking with a valid, unexpired hold exists (UC-05).
2. The payment provider is reachable and configured behind the payment port/adapter.
3. The amount to charge equals the amount displayed at confirmation — integer minor units, no floats (INV-M01, FR-04).

**Main flow:**
1. Passenger submits payment details on the hosted/redirected provider page (no raw card data touches our systems — NFR-13).
2. System calls the provider through the payment port with a derived **idempotency key** (INV-M03, FR-14).
3. Provider responds; the booking stays `PENDING` — **confirmation never comes from the client report** (FR-12).
4. Provider sends a webhook to `POST /payments/webhook`; the route handler reads the **raw body** before signature verification.
5. System verifies the signature and deduplicates on the provider event id.
6. On successful verified payment: booking transitions `PENDING → CONFIRMED`, payment recorded as `AUTHORIZED`/`CAPTURED`, exactly one outbox message is written (INV-B03, INV-B06).
7. System proceeds to confirmation delivery (UC-07).

**Alternative flows:**
- **A1 — Payment failure (card declined).** The booking is **not destroyed** — it remains `PENDING` inside the hold window so the passenger can retry (FR-13, BR-22). Clear messaging; no state transition beyond `PAYMENT_FAILED` on the payment row.
- **A2 — Payment timeout.** Client may retry safely: the same idempotency key never produces a second charge (FR-14). No database transaction remains open while awaiting the gateway response (INV-G02).
- **A3 — Webhook arrives for an expired booking.** Confirmation is rejected; any captured money is automatically returned (BR-15, Q8). Booking does not move to `CONFIRMED`.
- **A4 — Duplicate webhook.** Deduplicated on provider event id — at-most-once effect, no double confirmation, no double outbox message (BR-30).
- **A5 — Hold expires during checkout.** Booking → `EXPIRED`, claims released (UC-05 A3); a late-success webhook follows A3.
- **A6 — Payment subsystem down.** Search and seat selection remain available (NFR-08); checkout degrades with a clear retry message.

**Postconditions:**
- On success: exactly one `CONFIRMED` booking with `total_amount` frozen forever (INV-B04), one captured/authorized payment, one outbox message.
- On failure: booking remains `PENDING` with claims intact until `expires_at`; money never moves twice under one idempotency key.
- No raw card data is stored anywhere (NFR-13).

**Acceptance criteria:**

```gherkin
Given a PENDING booking within its hold window
When the payment provider sends a signature-verified success webhook
Then the booking transitions to CONFIRMED and exactly one confirmation event is written

Given a booking paid for successfully
When the booking status is inspected
Then payment status is AUTHORIZED or CAPTURED in the database — never a client-supplied claim

Given the same webhook event is delivered twice
When both deliveries are processed
Then only one confirmation and one outbox message result (deduplicated on event id)

Given a card is declined
When the passenger is shown the result
Then the booking remains PENDING with its seats held, and retry is offered within the hold window

Given a successful payment webhook arrives for an EXPIRED booking
When the handler processes it
Then confirmation is rejected and the captured amount is refunded automatically (BR-15)

Given two payment attempts using the same idempotency key
When both reach the provider
Then only one charge is created

Given a payment attempt that times out
When the client retries
Then no database transaction was held open during the wait and no duplicate charge occurs
```

---

## UC-07 · Receive email confirmation

**Feature:** Email Confirmation · **Use case ID:** UC-07 · **Priority:** P0 · **Stories:** US-G1, US-G2
**Actors:**
- **Primary:** Passenger (email recipient)
- **Secondary:** Outbox dispatcher (cron), email provider (Q4), alerting

**Preconditions:**
1. The booking transaction has committed with its outbox row written **in the same transaction** (INV-G01, ADR-005) — this is the email trigger.
2. The passenger account has a verified, deliverable email address (UC-01).
3. Email provider credentials are configured.

**Main flow:**
1. Booking reaches `CONFIRMED` (UC-06); the outbox row for the confirmation event is already committed.
2. Cron dispatcher reads pending rows: `WHERE processed_at IS NULL ORDER BY occurred_at FOR UPDATE SKIP LOCKED LIMIT n`.
3. Dispatcher renders the confirmation email (PNR, journey, seats, amount paid — FR-17) and sends via the provider.
4. On success, sets `processed_at` on the outbox row.
5. Passenger receives the confirmation; the booking is visible in their booking history (FR-28).

**Alternative flows:**
- **A1 — Send failure.** `attempts` and `last_error` are recorded; the row remains `processed_at IS NULL` and is retried on the next tick (at-least-once; consumers dedupe on `event_id` — BR-30).
- **A2 — Backlog breach.** If the oldest unprocessed row exceeds the configured threshold, an alert fires (PRR-01 closed by this pipeline).
- **A3 — Crash between commit and send.** The booking is already `CONFIRMED`; the outbox row persists and is picked up later — no lost email, no duplicate state change (INV-G01).
- **A4 — Booking rolled back.** No outbox row exists, therefore no email is ever sent for a non-existent booking.
- **A5 — Invalid/bounced address.** Recorded as a failure on the row; booking confirmation in the UI is unaffected (email is delivery, not source of truth).

**Postconditions:**
- One confirmation email per `CONFIRMED` booking is attempted (retries at-least-once, deduplicated downstream).
- Every outbox row eventually reaches `processed_at IS NOT NULL` or is alerting.
- The database — not the email — remains the source of truth for booking state.

**Acceptance criteria:**

```gherkin
Given a booking that has just been CONFIRMED
When the transaction commits
Then an outbox row exists in the same transaction as the status change

Given a committed outbox row with processed_at IS NULL
When the cron dispatcher runs
Then the confirmation email is sent and processed_at is set

Given the email provider fails transiently
When the dispatcher retries
Then attempts and last_error are incremented and the email is eventually delivered

Given a booking transaction that rolls back
When the rollback completes
Then no outbox row exists and no confirmation email is sent

Given duplicate delivery of the same outbox event
When consumers process it
Then the passenger receives no duplicate confirmation (dedupe on event_id)

Given the oldest unprocessed outbox row exceeds the threshold
When the health check evaluates it
Then an alert is raised before passengers report missing confirmations
```

---

## UC-08 · Manage services and inventory

**Feature:** Operator Management · **Use case ID:** UC-08 · **Priority:** P0 · **Stories:** US-H1, US-H2, US-H3, US-H4
**Actors:**
- **Primary:** Station Operator (`OPERATOR`), Administrator (`ADMIN`)
- **Secondary:** Audit-log service (append-only), booking lookup service

**Preconditions:**
1. Actor holds role `OPERATOR` or `ADMIN` and has completed MFA (NFR-16).
2. Route/seat data is editable only by privileged roles (role matrix).
3. Seats exist per schedule with capacity ≤ 100.

**Main flow:**
1. Operator signs in with MFA (UC-02) and opens the management console.
2. Operator creates or updates a train and its schedule (`POST /admin/trains`, `PATCH /admin/trains/{id}`), defining route, departure/arrival, and date window (**FR-37**).
3. Operator defines/updates the seat map (carriage + seat numbers, ≤ 100 seats) (**FR-37**).
4. Operator adjusts inventory/capacity for a run (`PUT /admin/inventory/{scheduleId}`) — FR-32.
5. Operator looks up bookings by PNR, passenger name, or payment reference to handle exceptions (`GET /admin/bookings`) — FR-31.
6. Every action is written to the **append-only audit log** with actor, action, target, and timestamp — FR-36.

**Alternative flows:**
- **A1 — Capacity below active claims.** Rejected: capacity may never be set below the count of `ACTIVE` claims for that run (BR-16). Message states the current active-claim count.
- **A2 — Insufficient role.** A `PASSENGER` calling any `/admin/*` endpoint → `403 FORBIDDEN`; middleware **defaults to deny** for unknown or missing roles (SEC-02/03 — fail-closed).
- **A3 — MFA missing.** The privileged session is not established; the console is unreachable without the second factor.
- **A4 — Read-only operator.** Where the role matrix restricts an action, the endpoint returns `403`; no fare, refund, or report flows exist in the MVP.
- **A5 — Seat map edit on a run with existing claims.** Seats with `ACTIVE` claims cannot be removed or renumbered; the operator must first resolve those bookings (capacity reduction bound by BR-16).
- **A6 — Attempt to modify audit history.** No update/delete path exists — audit rows are append-only (INV-G03).

**Postconditions:**
- Schedule, seat map, and capacity reflect the operator's changes and are immediately visible in search (UC-03) and seat selection (UC-04).
- Inventory never goes negative (INV-S04) and capacity ≥ active claims (BR-16).
- Every mutation is recorded in the immutable audit log; no row can be altered afterwards.

**Acceptance criteria:**

```gherkin
Given an authenticated OPERATOR with MFA completed
When they create or update a train schedule
Then the schedule becomes searchable immediately and an audit log row is appended

Given an ADMIN attempts to set capacity below the current ACTIVE claim count
When the update is validated
Then it is rejected with a message stating the active-claim count, and capacity is unchanged

Given a PASSENGER calls any admin endpoint
When authorization runs
Then the request fails with 403 FORBIDDEN (default-deny middleware)

Given an OPERATOR without a completed MFA challenge
When they attempt to open the management console
Then access is denied and no privileged session is issued

Given any operator or admin mutation
When it commits
Then exactly one append-only audit row records actor, action, target, and timestamp

Given an operator edits a seat map for a run that has ACTIVE claims
When the edit would remove a claimed seat
Then the edit is refused until those bookings are resolved
```

---

## Traceability

| Use case | PRD FRs | Stories | Domain rules | API endpoints |
|---|---|---|---|---|
| UC-01 | FR-27 | US-B1 | BR-33 | `POST /auth/register` |
| UC-02 | FR-27, NFR-15, NFR-16 | US-B2, US-B3 | ADR-006, BR-33 | `POST /auth/login`, `/auth/refresh`, `/auth/logout` |
| UC-03 | FR-01, FR-02, FR-04 | US-C1, US-C2, US-C3 (+US-C4 *gated*) | BR-17, INV-M01, ADR-002/011 | `POST /search`, `GET /routes/suggest`, `GET /trains/{scheduleId}/availability` |
| UC-04 | FR-03, FR-06, FR-07, FR-08 | US-D1, US-D2 (+US-D3 *gated*) | BR-03, BR-08, BR-09, BR-18, INV-S01/S05/S06 | `GET /trains/{scheduleId}` |
| UC-05 | FR-05, FR-08, FR-09, FR-23 | US-E1, US-E2, US-E3, US-E4 | INV-G01/G04/G05, INV-B02/B05, INV-S01, ADR-003/004 | `POST /bookings`, `GET /bookings/{pnr}` |
| UC-06 | FR-11, FR-12, FR-13, FR-14 | US-F1, US-F2, US-F3 | BR-15, BR-19, BR-22, BR-23, INV-M01/M03, ADR-008 | `POST /bookings/{pnr}/pay`, `POST /payments/webhook`, `GET /payments/{pnr}` |
| UC-07 | FR-17 (email), FR-25 (confirmation), FR-28 (history) | US-G1, US-G2 | INV-G01, INV-B06, BR-30, ADR-005 | Outbox → cron → email provider |
| UC-08 | FR-31, FR-32, FR-36, FR-37 | US-H1, US-H2, US-H3, US-H4 | BR-16, BR-33, INV-G03, INV-S04 | `POST/PATCH /admin/trains`, `PUT /admin/inventory/{scheduleId}`, `GET /admin/bookings`, `GET /admin/audit-log` |

**Out-of-use-case scope (deferred to Phase 2, `prd.md` §6.2):** cancellation, user-initiated refunds, waitlist, reschedule, fare rules/promo codes, seat classes, fare types, dashboard/reports, reminders/prefs, QR ticketing. Open decisions affecting these use cases are tracked in `prd.md` §8 (Q1–Q9).

*Companions: `docs/prd.md` v2.0 · `docs/user-stories.md` (stories + acceptance criteria) · `docs/product-backlog.md` (epics, estimates, tasks).*
