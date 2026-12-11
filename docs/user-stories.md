# User Stories — Railway Ticket Booking System

| Field | Value |
|---|---|
| **Source** | `prd.md` v1.0 |
| **Baseline** | `../PRD.md`, `../docs/ADRs.md`, `../docs/domain-model.md` |
| **Date** | 2026-12-10 |

**Format:** `As a <role> / I want <goal> / So that <benefit>` + acceptance criteria (AC).
**Priority:** P0 = MVP, P1 = Phase 2, P2 = Phase 3.

---

## Epic 1 — Search & Discovery

### US-01 · Find a train
> As a **Passenger**
> I want to search trains by origin, destination, date, passenger count, and class
> So that I can find a journey that fits my plans without calling a call center

- **Priority:** P0 · **Covers:** FR-01, FR-02

**AC:**
- [ ] Given an origin, destination, and date, when I search, then I receive matching trains within 500 ms (p95)
- [ ] I can widen the search to ±3 days and see fare indications for adjacent dates
- [ ] Results are sortable by departure time, duration, and fare, with the sort persisted in the URL
- [ ] Each result shows per-class seat counts (e.g. `Standard 42/60`)
- [ ] Given no trains match, when results are empty, then I see a clear message with alternate dates suggested
- [ ] Given I am not authenticated, when I search, then I am not prompted to log in

### US-02 · Inspect seat availability
> As a **Passenger**
> I want to see which seats are free on a specific train
> So that I can choose where I sit before I pay

- **Priority:** P0 · **Covers:** FR-02, FR-03

**AC:**
- [ ] Selecting a result displays the seat map by carriage and class
- [ ] Occupied seats are visually distinct and not selectable
- [ ] Availability may be up to 15 s stale, but I am never shown a seat as free that has already been sold
- [ ] Given a seat is taken while I view it, when I select it, then I receive a clear "no longer available" message and a refreshed map
- [ ] Accessibility-marked seats and their eligibility rules are labelled

### US-03 · See the full price
> As a **Passenger**
> I want the all-inclusive fare before I pay
> So that there are no surprises at checkout or on my statement

- **Priority:** P0 · **Covers:** FR-04

**AC:**
- [ ] The fare breakdown shows base fare, adjustments, taxes, and booking fee as separate lines
- [ ] The total shown before payment equals the amount charged
- [ ] No fee appears for the first time after payment is submitted
- [ ] Discounted fares display both the original and the discounted amount

---

## Epic 2 — Booking

### US-04 · Create a booking
> As a **Passenger**
> I want to book one or more passengers in a single transaction and get a PNR
> So that I have a reference I can use to check in, cancel, or get support

- **Priority:** P0 · **Covers:** FR-05, FR-09

**AC:**
- [ ] A successful booking returns a unique, human-readable PNR
- [ ] I can book up to 9 passengers in one transaction (configurable); exceeding the limit is blocked with a clear message
- [ ] Passenger details are captured per traveller, not per booking
- [ ] Replaying the same request with the same `Idempotency-Key` returns the original booking, never a second one

### US-05 · Choose my seat
> As a **Passenger**
> I want to pick an exact seat or let the system assign one
> So that I can sit together with my travelling companions

- **Priority:** P0 · **Covers:** FR-07

**AC:**
- [ ] I can select specific seats or opt for auto-assignment
- [ ] I can express preferences: window, aisle, quiet coach, accessible
- [ ] Multi-passenger bookings can seat the group adjacently when seats are available
- [ ] Auto-assignment never seats passengers in an occupied or non-existent seat

### US-06 · Hold my seat while I pay
> As a **Passenger**
> I want my selected seat held for 10 minutes during checkout
> So that I don't lose it while entering payment details

- **Priority:** P0 · **Covers:** FR-06

**AC:**
- [ ] The seat is held from selection until payment or a 10-minute timeout
- [ ] A visible countdown shows the remaining hold time
- [ ] On expiry, the seat is released and I can search again without error
- [ ] Extending the hold is not possible once payment has been submitted

### US-07 · Never be sold a seat twice
> As a **Passenger**
> I want certainty that the seat I paid for cannot be sold to anyone else
> So that I can travel without being turned away at the gate

- **Priority:** P0 · **Covers:** FR-08 · **Guarantee:** ADR-003

**AC:**
- [ ] Given two passengers select the same seat simultaneously, when both submit, then exactly one succeeds and the other receives `409 SEAT_UNAVAILABLE`
- [ ] The guarantee holds with the cache layer disabled, flushed, or unavailable
- [ ] After any failed booking attempt, no partial booking or orphaned seat claim remains
- [ ] A database-level constraint enforces this — no application or lock logic is required for correctness

### US-08 · Apply a promo code
> As a **Passenger**
> I want to redeem a discount code at checkout
> So that I pay the price I was promised

- **Priority:** P1 · **Covers:** FR-10

**AC:**
- [ ] A valid code reduces the total before payment and shows the applied amount
- [ ] An expired, invalid, or already-used code is rejected with a specific message
- [ ] The discounted total, not the original, is the amount charged

---

## Epic 3 — Payment

### US-09 · Pay my way
> As a **Passenger**
> I want to pay by card, digital wallet, or net banking
> So that I can use the method I already trust

- **Priority:** P0 · **Covers:** FR-11

**AC:**
- [ ] At least cards and one wallet provider are available at launch
- [ ] Saved payment methods are tokenized — no raw card data is ever stored
- [ ] The selected currency and amount are shown before I confirm

### US-10 · Get confirmed only when payment really succeeded
> As a **Passenger**
> I want my booking confirmed only after the payment provider confirms the charge
> So that I never hold a ticket that wasn't paid for

- **Priority:** P0 · **Covers:** FR-12 · **Guarantee:** ADR-008

**AC:**
- [ ] The booking remains `PENDING` until a signature-verified webhook arrives
- [ ] A client-reported success, or a spoofed webhook signature, never confirms a booking
- [ ] A duplicate webhook for the same event changes state exactly once
- [ ] I receive a confirmation notification within 30 seconds of provider confirmation

### US-11 · Recover from a failed payment
> As a **Passenger**
> I want clear feedback and a retry option when payment fails
> So that I don't lose my seat or my booking over a transient error

- **Priority:** P0 · **Covers:** FR-13

**AC:**
- [ ] A declined or timed-out payment shows a specific, non-technical reason
- [ ] I can retry within the hold window without re-entering journey details
- [ ] A failed attempt never double-charges — retries reuse the same idempotency key
- [ ] Given my payment succeeded but confirmation is delayed, when I refresh, then my booking resolves to `CONFIRMED` or `PENDING` — never duplicated

### US-12 · Get an expense-ready invoice
> As a **Business Traveler**
> I want a tax-compliant invoice for each booking
> So that I can expense it without manual work

- **Priority:** P1 · **Covers:** FR-15

**AC:**
- [ ] An invoice is available once the booking is `CONFIRMED`
- [ ] It contains the tax identifier, fare breakdown, and amount paid
- [ ] It is downloadable as PDF from booking history

---

## Epic 4 — Ticketing

### US-13 · Board with a QR ticket
> As a **Passenger**
> I want a scannable QR e-ticket
> So that I can board without a printed copy

- **Priority:** P0 · **Covers:** FR-16

**AC:**
- [ ] The QR payload is cryptographically signed and carries an expiry
- [ ] Tampering with the payload causes verification to fail
- [ ] The ticket displays PNR, journey details, passenger name, carriage, and seat
- [ ] A cancelled or expired ticket fails validation

### US-14 · Receive my ticket where I need it
> As a **Passenger**
> I want my ticket sent by email and SMS
> So that I can retrieve it even without data connectivity at the station

- **Priority:** P0 · **Covers:** FR-17

**AC:**
- [ ] Ticket delivery triggers within 30 seconds of confirmation
- [ ] Both channels receive the same PNR and a retrievable ticket link
- [ ] Delivery failure retries without blocking the booking

### US-15 · Book for a group
> As a **Passenger**
> I want a single ticket code covering my whole group
> So that we can board together without coordinating individual codes

- **Priority:** P1 · **Covers:** FR-18

**AC:**
- [ ] One QR encodes all group members with a headcount
- [ ] Reducing the group size through cancellation reissues a valid code
- [ ] Validation accepts the group code exactly once per passenger count

---

## Epic 5 — Cancellation, Refund & Rescheduling

### US-16 · Cancel my booking
> As a **Passenger**
> I want to cancel online up to a cutoff time
> So that I don't have to visit a counter when my plans change

- **Priority:** P0 · **Covers:** FR-19

**AC:**
- [ ] Cancellation is offered until the configured cutoff before departure
- [ ] After cutoff, cancellation is blocked with the reason and cutoff time shown
- [ ] Cancelling immediately frees the seat for other passengers
- [ ] The booking moves to `CANCELLED` and cannot be cancelled twice

### US-17 · Know my refund before I confirm
> As a **Passenger**
> I want to see the exact refund amount before confirming cancellation
> So that I can decide whether cancelling is worth it

- **Priority:** P0 · **Covers:** FR-20

**AC:**
- [ ] The refund preview is computed from the applicable fare rule
- [ ] Full, partial, and non-refundable outcomes are clearly distinguished
- [ ] Confirming cancels exactly the amount previewed — no later reduction

### US-18 · Track my refund
> As a **Passenger**
> I want confirmation when my refund has been issued and settles
> So that I know when the money is coming back

- **Priority:** P0 · **Covers:** FR-21

**AC:**
- [ ] Refunds return to the original payment method only
- [ ] Expected settlement is 5–7 business days and stated in the confirmation
- [ ] I am notified when the refund is issued and when it settles
- [ ] A failed refund is retried and visible to support, not silently dropped

### US-19 · Change my travel date
> As a **Passenger**
> I want to reschedule instead of cancel
> So that I keep my booking when only the timing changes

- **Priority:** P1 · **Covers:** FR-22

**AC:**
- [ ] Rescheduling shows any fare difference before I confirm
- [ ] A higher fare charges the difference; a lower fare credits it per policy
- [ ] The original seat claim is released atomically with the new one — never both, never neither

### US-20 · Recover seats from unpaid bookings
> As a **Station Operator**
> I want expired checkouts released automatically
> So that seats aren't held hostage by abandoned carts during peak demand

- **Priority:** P0 · **Covers:** FR-23

**AC:**
- [ ] A `PENDING` booking older than 10 minutes is moved to `EXPIRED`
- [ ] Its seat claims are released in the same transaction
- [ ] Re-running the expiry job never affects a booking already `CONFIRMED`
- [ ] Concurrent scheduler instances do not double-process a booking

### US-21 · Refund passengers when we cancel a service
> As a **Passenger**
> I want an automatic full refund if the operator cancels my train
> So that I'm not out of pocket for a disruption I didn't cause

- **Priority:** P0 · **Covers:** FR-24

**AC:**
- [ ] Operator cancellation triggers a full refund without passenger action
- [ ] Affected passengers are notified before departure time
- [ ] Seats from cancelled services return to inventory

---

## Epic 6 — Notifications

### US-22 · Stay informed without checking manually
> As a **Passenger**
> I want timely alerts for confirmations, reminders, delays, and refunds
> So that I don't miss my train or wonder what happened to my money

- **Priority:** P0 · **Covers:** FR-25

**AC:**
- [ ] Confirmation, ticket, and refund events are sent by email and SMS; reminders at 24 h and 2 h
- [ ] Delay and disruption alerts reach affected passengers only
- [ ] Each notification fires exactly once per event — no duplicates on retry
- [ ] Notifications arrive even if the provider was temporarily down (queued, then delivered)

### US-23 · Control what I'm notified about
> As a **Passenger**
> I want to toggle notification channels
> So that I'm not contacted in ways I don't want

- **Priority:** P1 · **Covers:** FR-26

**AC:**
- [ ] I can enable/disable email, SMS, and push independently
- [ ] Booking confirmations cannot be fully disabled (transactional minimum)
- [ ] Preferences take effect on the next event without re-login

---

## Epic 7 — Accounts & Profile

### US-24 · Register and sign in securely
> As a **Passenger**
> I want to register with my email or phone using OTP
> So that my account is verified and my bookings are tied to me

- **Priority:** P0 · **Covers:** FR-27

**AC:**
- [ ] Registration requires a verified OTP sent to the provided email or phone
- [ ] Duplicate accounts on the same email/phone are rejected with a sign-in hint
- [ ] Sessions expire; I can log out and revoke other sessions
- [ ] Operator and admin accounts additionally require MFA (NFR-16)

### US-25 · Rebook without retyping
> As a **Frequent Commuter**
> I want saved passengers and my booking history with one-tap rebook
> So that my routine journey takes seconds, not minutes

- **Priority:** P1 · **Covers:** FR-28

**AC:**
- [ ] Saved passenger details prefill at checkout
- [ ] Booking history lists past and upcoming journeys with status
- [ ] Rebook pre-populates the same route, date, class, and passengers
- [ ] I can only see my own bookings; other passengers' bookings are never exposed

### US-26 · Delete my account
> As a **Passenger**
> I want to delete my account and personal data
> So that my data isn't retained longer than I want

- **Priority:** P1 · **Covers:** FR-29

**AC:**
- [ ] Deletion removes personal data subject to documented legal retention
- [ ] Upcoming bookings are flagged before deletion proceeds
- [ ] After deletion, the old credentials can no longer authenticate
- [ ] The deletion is recorded in the audit log without exposing the deleted data

---

## Epic 8 — Admin & Operations

### US-27 · See how the business is doing right now
> As an **Administrator**
> I want a live dashboard of sales, revenue, occupancy, and cancellations
> So that I can act on problems the same day instead of next month

- **Priority:** P0 · **Covers:** FR-30

**AC:**
- [ ] Shows today/week/month sales, net revenue, occupancy %, cancellation rate, payment success rate
- [ ] Channel split is broken out (web, mobile, kiosk, API)
- [ ] Data is no more than 5 minutes stale
- [ ] Values are filterable by date range and route

### US-28 · Resolve a passenger's problem quickly
> As a **Support Agent**
> I want to look up any booking by PNR, name, or payment reference
> So that I can answer a call without transferring the passenger

- **Priority:** P0 · **Covers:** FR-31

**AC:**
- [ ] Search returns booking status, payment status, passengers, and seat claims
- [ ] Full booking history and all state transitions are visible
- [ ] Access is logged in the audit log
- [ ] A passenger's personal data is only visible to authorized roles

### US-29 · Adjust seat inventory
> As a **Station Operator**
> I want to change capacity or release seats for a specific run
> So that I can handle maintenance allocations and overbooking cases

- **Priority:** P0 · **Covers:** FR-32

**AC:**
- [ ] Capacity can be increased or decreased per train, date, and class
- [ ] Capacity can never be set below the number of active seat claims
- [ ] Changes take effect on the next search read without redeploying
- [ ] Every change is recorded in the audit log with before/after values

### US-30 · Manage fares and promotions
> As an **Administrator**
> I want to create and retire fare rules and promo codes
> So that pricing reflects demand and campaigns without a code release

- **Priority:** P1 · **Covers:** FR-33

**AC:**
- [ ] Rules have explicit validity windows and a priority order
- [ ] A rule can be activated, edited, and retired without deleting history
- [ ] Retiring a rule affects only future bookings — confirmed bookings keep their fare
- [ ] Rule changes are audited

### US-31 · Issue a refund on a passenger's behalf
> As a **Support Agent**
> I want to initiate and approve refunds under role-based controls
> So that genuine complaints are resolved without waiting for a manager

- **Priority:** P0 · **Covers:** FR-34

**AC:**
- [ ] Refund amount and reason are recorded before submission
- [ ] Amounts above a threshold require a second approver (segregation of duties)
- [ ] Operator-initiated cancellations trigger a full refund automatically
- [ ] Duplicate refund attempts are rejected by idempotency key

### US-32 · Export reports for finance
> As an **Administrator**
> I want scheduled CSV/PDF exports of sales and refunds
> So that reconciliation doesn't depend on manual screenshots

- **Priority:** P1 · **Covers:** FR-35

**AC:**
- [ ] Reports export as CSV and PDF for a chosen date range
- [ ] Totals reconcile with the payment ledger for the same period
- [ ] Exports are generated asynchronously for large ranges
- [ ] Access is restricted to authorized roles

### US-33 · Prove who changed what
> As an **Administrator**
> I want an immutable audit log of all administrative actions
> So that disputes and compliance reviews can be answered factually

- **Priority:** P0 · **Covers:** FR-36

**AC:**
- [ ] Every admin action records actor, timestamp, target, and before/after values
- [ ] Entries cannot be edited or deleted through the application
- [ ] Log entries are filterable by actor, action, and date
- [ ] Viewing the log is itself an audited action

---

## Coverage matrix

Every PRD FR maps to exactly one story — no gaps, no duplicates.

| PRD | Story | PRD | Story | PRD | Story |
|---|---|---|---|---|---|
| FR-01 | US-01 | FR-13 | US-11 | FR-25 | US-22 |
| FR-02 | US-01, US-02 | FR-14 | US-04, US-11 | FR-26 | US-23 |
| FR-03 | US-02 | FR-15 | US-12 | FR-27 | US-24 |
| FR-04 | US-03 | FR-16 | US-13 | FR-28 | US-25 |
| FR-05 | US-04 | FR-17 | US-14 | FR-29 | US-26 |
| FR-06 | US-06 | FR-18 | US-15 | FR-30 | US-27 |
| FR-07 | US-05 | FR-19 | US-16 | FR-31 | US-28 |
| FR-08 | US-07 | FR-20 | US-17 | FR-32 | US-29 |
| FR-09 | US-04 | FR-21 | US-18 | FR-33 | US-30 |
| FR-10 | US-08 | FR-22 | US-19 | FR-34 | US-31 |
| FR-11 | US-09 | FR-23 | US-20 | FR-35 | US-32 |
| FR-12 | US-10 | FR-24 | US-21 | FR-36 | US-33 |

**Non-functional coverage:** NFRs are not restated as stories. They are asserted as acceptance criteria where binding — NFR-09/12 in US-07, NFR-01 in US-01, NFR-16 in US-24, NFR-19 in US-26 — and the remainder live in `prd.md` §5 as testable system requirements.

---

## MVP cut line

| Priority | Stories |
|---|---|
| **P0 (MVP)** | US-01, 02, 03, 04, 05, 06, 07, 09, 10, 11, 13, 14, 16, 17, 18, 20, 21, 22, 24, 27, 28, 29, 31, 33 |
| **P1 (Phase 2)** | US-08, 12, 15, 19, 23, 25, 26, 30, 32 |

No P2 stories — everything deferred beyond Phase 2 was placed out of scope in `prd.md` §7.
