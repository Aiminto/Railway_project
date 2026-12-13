# PRD — Railway Ticket Booking System (MVP)

| Field | Value |
|---|---|
| **Status** | Draft v2.0 — MVP-first rewrite |
| **Date** | 2026-12-11 |
| **Owner** | Product |
| **Module** | 56-Rail |
| **Basis** | `docs/mvp-scope.md` (reduced MVP) · `docs/use-cases.md` · `docs/domain-model.md` · `docs/ADRs.md` · PRD v1.0 |
| **Companions** | `docs/use-cases.md` (UC-01…08) · `docs/user-stories.md` (US-*, with AC) · `docs/product-backlog.md` (epics, estimates, tasks) |

> **Scope rule (anti-feature-creep).** This PRD states only what ships in the MVP. §6.2 records what was deferred from v1.0 — deferred items are recorded, not forgotten. Anything new enters §6.2; adding to the MVP requires an explicit swap approved by Product with stakeholder sign-off. If it is not in §4 or §6.1, we are not building it now.

---

## 1. Problem & opportunity

Railway tickets are still sold through fragmented, largely manual channels — counters, call centers, disconnected legacy systems. Passengers face queues, opaque fares, and no instant proof of purchase; operators have no live view of occupancy or revenue, and cannot safely enforce seat capacity under peak load. The result is long purchase times, avoidable support load, and a genuine risk of **selling the same seat twice** during demand peaks — a direct revenue and reputation loss.

**Opportunity:** one platform where a passenger searches, pays, and holds a ticket in under two minutes, and where the operator is guaranteed — by the database itself — that a seat is never sold twice at any concurrency level. That core loop is the entire MVP; everything else waits until it is proven.

---

## 2. Goals & success metrics

Ordered by business value. A goal that cannot be measured is not a goal.

| # | Goal | Measure | When |
|---|---|---|---|
| **G1** | Prove the core digital loop end-to-end | ≥ 70 % of pilot bookings completed unaided; median search → confirm ≤ 90 s | launch + 30 days |
| **G2** | Eliminate double booking | **Zero occurrences** — enforced by a database constraint, proven by a CI race suite | from day one |
| **G3** | Make payments trustworthy | ≥ 98 % payment success on valid instruments; 100 % of confirmations from verified webhooks | launch + 30 days |
| **G4** | Stay fast under peak demand | search p95 ≤ 500 ms; 10,000 concurrent users / 2,000 TPS without degradation | at launch |
| **G5** | Stay operable and recoverable | 99.95 % uptime; restore tested to RTO ≤ 15 min, RPO ≤ 1 min | at launch |
| **G6** | Digital becomes the default sales channel | ≥ 80 % of tickets sold digitally within 12 months | 12 months |
| **G7** | No rework debt for Phase 2 | deferred capabilities (§6.2) addable without schema rewrites of the booking core | at launch |

*Deferred from v1.0 goals: live operator dashboard (Phase 2 with FR-30) and automated refund reconciliation (Phase 2 with FR-21/34).*

---

## 3. Users & roles (MVP)

| Role | Needs | Permissions in MVP |
|---|---|---|
| **Passenger** | Fast search, clear fare, instant confirmation, proof of purchase | Search without login · register/login (OTP) · book own journeys · pay · view own bookings · receive confirmation email |
| **Station Operator** | Load and maintain sellable inventory; handle exceptions | All Passenger rights · create/update trains, schedules, seat maps · adjust capacity · look up any booking · **MFA required** |
| **Administrator** | Configure the platform; own the audit trail | All Operator rights · manage user accounts/roles · view audit log · **MFA required** |

- Authorization is role-based (`PASSENGER` / `OPERATOR` / `ADMIN`), **deny-by-default** for unknown or missing roles.
- Personas **Support Agent, Frequent Commuter, Business Traveler** are deferred with their features (§6.2) — they return in Phase 2, not before.

---

## 4. Functional requirements — MVP

Each requirement carries its v1.0 ID so traceability to use cases, stories, and the backlog survives. The *Why* column is the PM test: if the value is not obvious, the item does not belong in the MVP.

### 4.1 Search & discovery

| ID | Requirement | Why it's in the MVP |
|---|---|---|
| **FR-01** | Search trains by origin, destination, date (±3 days flexible), and passenger count. **No class field** — flat fare, one inventory (re-scoped from v1.0). | Entry point of the core loop; must work without login |
| **FR-02** | Show real-time seat availability per run, sortable by time, duration, or fare | Converts search into bookings |
| **FR-03** | Display the full seat map for a selected run (≤ 100 seats, carriage + seat number) | Seat choice is the primary purchase driver |
| **FR-04** | Show the all-inclusive flat fare (integer minor units) before payment — what is displayed is what is charged | No price surprises → fewer abandonments and disputes |

### 4.2 Booking & holds

| ID | Requirement | Why it's in the MVP |
|---|---|---|
| **FR-05** | Create a booking for one or more passengers with a unique **PNR** | The reference for support, email, and history |
| **FR-06** | Hold selected seats for **10 minutes** while the passenger pays | No lost seat mid-checkout |
| **FR-07** | Reserve specific seats or auto-assign (carriage, then seat number); group selections stay together where possible | Travellers sit together — a basic expectation |
| **FR-08** | **Never allow two active bookings to hold the same seat on the same run** | The guarantee the product is sold on (G2) |
| **FR-09** | Bound a single transaction by `MAX_SEATS_PER_BOOKING` (config, default 9); the 100-seat train is the hard bound | Re-scoped from v1.0's passenger cap — a DoS bound, not a pricing rule |
| **FR-23** | Auto-release seats from unpaid bookings when the hold expires (lazy expiry + cron backstop) | Abandoned checkouts must not strand inventory |

### 4.3 Payment

| ID | Requirement | Why it's in the MVP |
|---|---|---|
| **FR-11** | Pay through **one provider** behind an adapter (cards + the provider's wallets/net banking) | Re-scoped from v1.0's multi-provider list — provider decision is Q3 |
| **FR-12** | Confirm bookings **only** via a verified payment webhook — never on a client report | Never hand over an unpaid seat |
| **FR-13** | Handle payment failure and timeout gracefully: clear message, safe retry inside the hold window | Transient errors must not cost a booking |
| **FR-14** | Every money-moving operation is **idempotent** | No double charges, no disputes |

### 4.4 Accounts & access

| ID | Requirement | Why it's in the MVP |
|---|---|---|
| **FR-27** | Register/login via email or phone with OTP; roles assigned server-side; privileged accounts additionally require MFA (NFR-16) | Bookings are owned, sessions revocable, actions attributable |
| **FR-28** *(split)* | **In MVP:** view own booking history. **Deferred:** saved passengers, one-tap rebook, profile extras | History closes the loop ("what did I book?"); the rest is Phase 2 |

### 4.5 Confirmation email

| ID | Requirement | Why it's in the MVP |
|---|---|---|
| **FR-17** *(email only)* | Deliver the confirmation **by email** containing PNR, journey, seats, and amount paid. SMS, wallet passes, group codes deferred | Proof of purchase; outbox-driven so it cannot be lost |
| **FR-25** *(confirmation only)* | Send the booking confirmation event. Reminders, disruption alerts, and preferences deferred (FR-26) | Kills the "did my booking work?" support ticket |

### 4.6 Operator management

| ID | Requirement | Why it's in the MVP |
|---|---|---|
| **FR-31** | Look up bookings by PNR, passenger name, or payment reference | Exceptions handled without engineering |
| **FR-32** | Adjust seat inventory and capacity per run (no class dimension) | Handle maintenance allocations and overbooking |
| **FR-36** | Immutable audit log of all administrative actions | Disputes and compliance answered factually |
| **FR-37** *(new)* | Create and maintain trains, schedules, and seat maps (≤ 100 seats) | The system must be sellable without database surgery — resolves open question **Q1 ✅** in favour of operator tooling |

---

## 5. Non-functional requirements

IDs preserved from v1.0. **In** = MVP launch requirement. **Deferred** = recorded, not built now.

| ID | Requirement | MVP |
|---|---|---|
| NFR-01 | Search results ≤ 500 ms (p95) | In |
| NFR-02 | Payment verified → confirmation visible ≤ 3 s (p95) | In |
| NFR-03 | 10,000 concurrent users; 2,000 TPS at peak | In |
| NFR-04 | API p95 ≤ 800 ms; page load ≤ 2.5 s on 4G | In |
| NFR-05 | 99.95 % uptime (≤ 4.4 h downtime/year) | In |
| NFR-06 | RTO ≤ 15 min, RPO ≤ 1 min | In |
| NFR-07 | Idempotent booking and payment APIs; safe retries | In |
| NFR-08 | Graceful degradation — search available if payments fail | In |
| NFR-09 | **Double booking impossible at the database level**, independent of cache or lock state | In |
| NFR-10 | Inventory never negative after any committed transaction | In |
| NFR-11 | Booking state changes only along the defined state machine (`PENDING → CONFIRMED → COMPLETED`, `EXPIRED`) | In |
| NFR-12 | Losing the cache layer degrades speed, never correctness | In |
| NFR-13 | PCI-compliant payment handling; no raw card data stored | In |
| NFR-14 | TLS 1.3 in transit; AES-256 at rest | In |
| NFR-15 | JWT with short-lived access tokens and revocable refresh tokens | In |
| NFR-16 | MFA mandatory for operator and admin roles | In |
| NFR-17 | Signed, expiring ticket QR codes with tamper detection | **Deferred** — with QR ticketing (FR-16) |
| NFR-18 | OWASP Top 10 mitigations; rate limiting on public endpoints | In |
| NFR-19 | GDPR-compliant data handling; right to erasure | In *(erasure deferred with FR-29)* |
| NFR-20 | WCAG 2.1 AA; screen-reader compatible | In |
| NFR-21 | Mobile-first responsive design | In |
| NFR-22 | Standard booking completable in ≤ 3 interactions from search | In |
| NFR-23 | Structured logs with correlation IDs; distributed tracing | In |
| NFR-24 | Health checks and real-time alerting on critical failures | In |
| NFR-25 | Feature flags for safe progressive rollout | In |
| NFR-26 | National rail ticketing regulations | In |
| NFR-27 | Automated tax-compliant invoicing | **Deferred** — with FR-15 |
| NFR-28 | Fare and refund policy displayed before purchase | In *(flat fare; refund policy n/a until Phase 2)* |

---

## 6. MVP scope

### 6.1 In scope — the committed MVP

| Capability | What ships | Use case | Primary stories |
|---|---|---|---|
| Registration | Email/phone + OTP, pending → activated account | UC-01 | US-B1 |
| Login | JWT + rotating refresh, MFA for privileged roles | UC-02 | US-B2, US-B3 |
| Train search | Origin/destination/date, ±3 days, availability, flat fare | UC-03 | US-C1, US-C2, US-C3 |
| Seat selection | Seat map, exact seats or auto-assign, 10-minute hold | UC-04 | US-D1, US-D2 |
| Booking | Atomic booking, PNR, idempotency, **zero double bookings** | UC-05 | US-E1, US-E2, US-E3, US-E4 |
| Payment | One provider, webhook confirmation, failure recovery | UC-06 | US-F1, US-F2, US-F3 |
| Email confirmation | Outbox-driven confirmation with journey details | UC-07 | US-G1, US-G2 |
| Operator management | Trains/schedules/seat maps, capacity, lookup, audit log | UC-08 | US-H1 … US-H4 |
| Foundation | Single deployable *(v1.0: modular monolith on Docker; proposed: Next.js on Vercel — **Q7**)*, PostgreSQL as source of truth, OpenAPI contract, JWT auth, observability | — | US-A1, US-A2, US-A3 |
| Release readiness | Security baseline, load validation, backups/runbook, accessibility pass | — | US-I1 … US-I4 |

**Constraints:** ≤ 100 seats per train · flat fare (no class or fare-type dimension) · 3 roles · booking states `PENDING → CONFIRMED → COMPLETED` + `EXPIRED` · `MAX_SEATS_PER_BOOKING` bound.

### 6.2 Deferred from PRD v1.0 §6 (Phase 2)

| Item | FRs | Trigger to reconsider |
|---|---|---|
| Cancellation & reschedule | FR-19, FR-20, FR-22 | Post-launch demand or regulatory requirement |
| Refunds (user- and operator-initiated) | FR-21, FR-34 | Ships with cancellation; *system-initiated* auto-return for late payments stays in MVP (Q8) |
| QR e-ticket, SMS, wallet passes, group codes | FR-16, FR-17 (SMS/wallet), FR-18, NFR-17 | Gate-inspection requirement confirmed (Q9) |
| Notifications: reminders, disruption, preferences | FR-25 (partial), FR-26 | After confirmation email pipeline is proven |
| Admin dashboard & report exports | FR-30, FR-35 | Phase 2 — booking lookup (FR-31) covers launch support needs |
| Fare rules, promotions, invoices | FR-10, FR-15, FR-33, NFR-27 | Pricing strategy decision; flat fare proves the loop first |
| Profile extras: saved passengers, rebook, account deletion | FR-28 (partial), FR-29 | Commuter persona return in Phase 2 |

### 6.3 The explicit MVP guarantee

> **No double booking — enforced by a database unique constraint, not by application logic or distributed locks.** This guarantee survives every simplification in this PRD and is proven on every merge by the concurrency suite (`docs/product-backlog.md`, US-E2). It is not negotiable scope.

---

## 7. Out of scope

### 7.1 Not in MVP (Phase 2+)
Dynamic/demand-based pricing · loyalty program · multi-language · Apple/Google Wallet passes · corporate accounts & centralized billing · kiosk pickup · advanced reporting/data warehouse · multi-currency — *see §6.2 for feature-level deferrals.*

### 7.2 Not in this project
Real-time live train tracking (upstream system) · on-board inspection app (separate module) · cross-operator interline journeys (Phase 3+) · ancillary services (different domain) · **payment gateway selection** (pending Q3 — isolated behind an adapter so it does not block development) · station gate/hardware integration (station operations) · timetable and rolling-stock data entry (existing upstream service).

---

## 8. Open questions

| # | Question | Affects | Interim rule |
|---|---|---|---|
| Q1 | Seeded schedule data vs. operator tooling | FR-37, UC-08 | ✅ **RESOLVED 2026-12-12 — operator tooling (FR-37) is in the MVP.** `OPERATOR` is one of exactly three MVP roles and UC-08 main flows 2–3 *are* US-H1; dropping tooling would ship a role with no function, which is a scope re-baseline, not a scheduling choice. FR-37's bar — "bookable without database surgery" — is a product requirement, not a nicety. 16 SP vs 3 SP is a cost argument, not a scope one: had it been unaffordable, the correct move was an explicit re-baseline removing the `OPERATOR` role, not keeping the role and deleting its capability. **The seed script in S3 survives as a development/test fixture and is explicitly *not* the data strategy** — EP3 cannot be built or demonstrated against an empty database, and tests need known state regardless of who creates production data. The sprint plan's earlier framing ("resolves Q1 toward seeding") was the error; the two were never alternatives. **Clears all six Q1 provisional markers** (`sprint-plan.md` §7.1); US-H1 stays P0 and launch-blocking in S8. Revisit only if schedule volume proves trivial at launch — and then as an explicit supersession. |
| Q2 | Operator cancels a train — no `CANCELLED` state exists | Phase 2 | ✅ **RESOLVED 2026-12-12 at default: out of MVP.** No `CANCELLED` state ships; reopening this requires a cancellation scope re-baseline, not a hotfix. |
| Q3 | Payment provider (Stripe assumed) | FR-11, FR-12 | ✅ **RESOLVED 2026-12-12 at default: Stripe.** ADR-008's port + adapter stands — ship the port and mock first, only the real Stripe adapter waits. **Clears the S6 external gate.** |
| Q4 | Email provider (Resend assumed) | FR-17 | ✅ **RESOLVED 2026-12-12 at default: Resend.** Already behind provider config in §4.4 — no code change. **Clears the S6 external gate.** |
| Q5 | Postgres provider (Neon/Supabase assumed — pooled endpoint required) | NFR-07, foundation | ⚠️ **CANNOT BE DEFAULTED — blocked on stack divergence (A).** `PROJECT_CONTEXT.md` is the declared source of truth for stack and names **MongoDB**, which supersedes the Postgres question outright; `prd.md`/`mvp-scope.md` still carry the Postgres framing. Interim: if Postgres is reaffirmed, the provider must offer a pooler (risk MVP-01). |
| Q6 | `MAX_SEATS_PER_BOOKING` value (default 9) | FR-09 | ✅ **RESOLVED 2026-12-12 at default: 9.** Confirmed as the value, not merely the default — the guard (E1.2.3) and auto-assign bound (D1.2.1) ship at 9, additionally capped by the ≤100 seats on the train. It stays runtime configuration, so it can still be changed without a release. **Clears the final two provisional markers — nothing in the plan is provisional now.** |
| Q7 | Deployment: v1.0 modular monolith on Docker vs. proposed Next.js on Vercel | Foundation | ⚠️ **CANNOT BE DEFAULTED — blocked on stack divergence (A), and it gates scaffold task A1.1.** `PROJECT_CONTEXT.md` (source of truth per `AGENTS.md`) says **Express backend → Railway, React SPA → Vercel**, contradicting accepted ADR-001/ADR-010. `docs/README.md` forbids contradicting an accepted ADR without a **superseding ADR**, and none has been written — so there is no default to take. Interim: platform-neutral except where an item says otherwise (cron, pooling). |
| Q8 | BR-15 auto-return of captured money vs. refunds table cut | FR-12/FR-21 boundary | ✅ **RESOLVED 2026-12-12 at default: minimal system-initiated return.** No `refunds` table ships; user-facing refunds stay deferred (§7.1). |
| Q9 | Is a signed QR e-ticket launch-required? | FR-16, NFR-17 | ✅ **RESOLVED 2026-12-12 at default: no.** Email confirmation only; QR/SMS/wallet stays deferred (§6.1). Adds no story and no SP. |

---

*Traceability: FR → UC → stories in `docs/use-cases.md` §Traceability and `docs/user-stories.md` §Coverage · estimates and tasks in `docs/product-backlog.md` · baseline `PRD.md`, `docs/ADRs.md`, `docs/mvp-scope.md`.*
