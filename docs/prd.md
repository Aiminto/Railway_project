# PRD — Railway Ticket Booking System

| Field | Value |
|---|---|
| **Status** | Draft v1.0 |
| **Date** | 2026-12-10 |
| **Baseline** | `../PRD.md`, `../docs/ADRs.md` |
| **Module** | 56-Rail |

---

## 1. Problem Statement

Railway operators sell tickets through fragmented, largely manual channels — counters, call centers, and disconnected legacy systems. Passengers face queues, opaque fares, and no reliable way to cancel or get money back. Operators have no real-time view of occupancy or revenue, and cannot enforce seat capacity safely under load.

The result: long purchase times, avoidable support load, revenue leakage from unreconciled refunds, and a genuine risk of **selling the same seat twice** during peak demand.

We need a single digital platform where a passenger can search, pay, and hold a ticket in under two minutes — and where the operator can guarantee that a seat is never sold twice, at any concurrency level.

---

## 2. Goals

| # | Goal | Measure |
|---|---|---|
| G1 | Make digital the default sales channel | ≥ 80% of tickets sold digitally within 12 months |
| G2 | Remove purchase friction | Average booking ≤ 90 s, search → book conversion ≥ 25% |
| G3 | **Eliminate double booking** | Zero occurrences; enforced by database constraint, not application logic |
| G4 | Survive peak demand | 10,000 concurrent users / 2,000 TPS without degradation |
| G5 | Make money movement trustworthy | ≥ 98% payment success; refunds reconciled automatically |
| G6 | Give operators live visibility | Real-time sales, occupancy, and cancellation dashboard |
| G7 | Keep the system operable | 99.95% uptime; single deployable, simple to reason about |

---

## 3. User Roles

| Role | Needs | Key permissions |
|---|---|---|
| **Passenger** | Fast search, clear fares, instant confirmation, easy refunds | Search, book, pay, cancel own bookings, manage profile |
| **Frequent Commuter** | Repeat purchases, saved routes, season tickets | As Passenger + saved passengers, booking history rebook |
| **Business Traveler** | Centralized billing, expense-ready invoices | As Passenger + invoice generation, corporate account |
| **Station Operator** | Handle exceptions, walk-ups, service disruption | View any booking, adjust inventory, issue refunds, override allocations |
| **Administrator** | Configure the platform | Manage users/roles, fare rules, schedules, audit log access |
| **Support Agent** | Resolve complaints quickly | Look up bookings by PNR, initiate refunds |

Authorization is role-based (`PASSENGER` / `OPERATOR` / `ADMIN`) with MFA mandatory for operator and admin accounts.

---

## 4. Functional Requirements

### 4.1 Search & availability
- **FR-01** Search trains by origin, destination, date (±3 days flexible), passengers, and class.
- **FR-02** Show real-time seat availability per class with selectable sort (time, duration, fare).
- **FR-03** Display full seat map for a selected train.
- **FR-04** Show all-inclusive fares — base fare, adjustments, taxes, and fees — before payment.

### 4.2 Booking
- **FR-05** Create a booking for one or more passengers with a unique **PNR**.
- **FR-06** Hold selected seats for **10 minutes** while the passenger pays.
- **FR-07** Reserve specific seats or auto-assign; support window/aisle/accessible preferences.
- **FR-08** **Never allow two active bookings to hold the same seat on the same run.**
- **FR-09** Enforce a configurable maximum seats per transaction (default 9).
- **FR-10** Apply promotional codes at checkout.

### 4.3 Payment
- **FR-11** Support cards, digital wallets, UPI/net banking, and corporate accounts.
- **FR-12** Confirm bookings only via **verified payment webhook** — never on client report.
- **FR-13** Handle payment failure and timeout gracefully with retry and clear messaging.
- **FR-14** Make every money-moving operation **idempotent** (safe to retry).
- **FR-15** Issue tax-compliant invoices for business travelers.

### 4.4 Ticketing
- **FR-16** Generate a QR-code e-ticket containing a signed, tamper-evident payload.
- **FR-17** Deliver tickets by email and SMS; support wallet passes.
- **FR-18** Support group tickets with a single code and headcount.

### 4.5 Cancellation, refund & rescheduling
- **FR-19** Allow cancellation up to a configurable cutoff before departure.
- **FR-20** Compute refund from fare rules — full, partial, or none — and show it before confirming.
- **FR-21** Refund to the original payment method within 5–7 business days, tracked to completion.
- **FR-22** Support rescheduling with automatic fare-difference calculation.
- **FR-23** Auto-release seats from unpaid bookings when the hold expires.
- **FR-24** Refund in full automatically when the operator cancels a service.

### 4.6 Notifications
- **FR-25** Send confirmation, ticket, reminder (24 h / 2 h), disruption, and refund events via email, SMS, and push.
- **FR-26** Let users manage per-channel notification preferences.

### 4.7 Accounts
- **FR-27** Register/login via email or phone with OTP; social login supported.
- **FR-28** Manage profile, saved passengers, and booking history with rebook.
- **FR-29** Support account deletion with compliant data retention.

### 4.8 Admin & operations
- **FR-30** Dashboard: sales, revenue, occupancy, cancellations, payment success rate, channel split.
- **FR-31** Look up bookings by PNR, passenger name, or payment reference.
- **FR-32** Adjust seat inventory and capacity per train run.
- **FR-33** Manage fare rules and promotions (create, edit, activate, retire).
- **FR-34** Initiate and approve refunds with role-based controls.
- **FR-35** Export reports (CSV/PDF) for finance reconciliation.
- **FR-36** Immutable audit log of all administrative actions.

---

## 5. Non-Functional Requirements

### Performance
| ID | Requirement |
|---|---|
| NFR-01 | Search results in ≤ 500 ms (p95) |
| NFR-02 | Payment → ticket issued in ≤ 3 s (p95) |
| NFR-03 | 10,000 concurrent users; 2,000 TPS at peak |
| NFR-04 | API p95 ≤ 800 ms; page load ≤ 2.5 s on 4G |

### Reliability
| ID | Requirement |
|---|---|
| NFR-05 | 99.95% uptime (≤ 4.4 h downtime/year) |
| NFR-06 | RTO ≤ 15 min, RPO ≤ 1 min |
| NFR-07 | Idempotent booking and payment APIs; safe retries |
| NFR-08 | Graceful degradation — search remains available if payments fail |

### Correctness
| ID | Requirement |
|---|---|
| NFR-09 | **Double booking impossible at the database level**, independent of cache or lock state |
| NFR-10 | Inventory never goes negative after any committed transaction |
| NFR-11 | Booking state changes only along the defined state machine |
| NFR-12 | Losing the cache layer degrades speed, never correctness |

### Security
| ID | Requirement |
|---|---|
| NFR-13 | PCI-DSS-compliant payment handling; no raw card data stored |
| NFR-14 | TLS 1.3 in transit; AES-256 at rest |
| NFR-15 | JWT auth with short-lived access tokens and revocable refresh tokens |
| NFR-16 | MFA mandatory for operator and admin roles |
| NFR-17 | Signed, expiring ticket QR codes with tamper detection |
| NFR-18 | OWASP Top 10 mitigations; rate limiting on public endpoints |
| NFR-19 | GDPR-compliant data handling and right to erasure |

### Usability & accessibility
| ID | Requirement |
|---|---|
| NFR-20 | WCAG 2.1 AA; screen-reader compatible |
| NFR-21 | Mobile-first responsive design |
| NFR-22 | Standard booking completable in ≤ 3 interactions from search |

### Operability
| ID | Requirement |
|---|---|
| NFR-23 | Structured logs with correlation IDs; distributed tracing |
| NFR-24 | Health checks and real-time alerting on critical failures |
| NFR-25 | Feature flags for safe progressive rollout |

### Compliance
| ID | Requirement |
|---|---|
| NFR-26 | National rail ticketing regulations |
| NFR-27 | Automated tax-compliant invoicing |
| NFR-28 | Fare rules and refund policy displayed before purchase |

---

## 6. MVP Scope

Ship in **Phase 1 (4 months)**. Everything here is required for launch.

| Area | Included |
|---|---|
| **Search** | Origin/destination/date search, availability by class, fare breakdown |
| **Booking** | Single + multi-passenger, seat selection, 10-min hold, PNR, seat-map enforcement |
| **Payment** | Card + one wallet provider, webhook confirmation, idempotency |
| **Ticketing** | QR e-ticket via email and SMS |
| **Cancellation** | Passenger-initiated cancellation with fare-rule refund calculation |
| **Refunds** | Automated refund to original payment method, tracked to completion |
| **Accounts** | Email/phone registration with OTP, profile, booking history |
| **Notifications** | Confirmation, ticket, reminder, cancellation, refund (email + SMS) |
| **Admin** | Dashboard, booking lookup, inventory adjustment, refund initiation, audit log |
| **Foundation** | Modular monolith, PostgreSQL as source of truth, Docker deployment, OpenAPI contract, JWT auth |

**Explicit MVP guarantee:** no double booking, enforced by a database unique constraint — not by application logic or distributed locks.

---

## 7. Out of Scope

### Not in MVP
| Item | Target |
|---|---|
| Dynamic / demand-based pricing | Phase 2 |
| Loyalty program and points | Phase 2 |
| Multi-language support | Phase 2 |
| Apple/Google Wallet passes | Phase 2 |
| Corporate accounts and centralized billing | Phase 2 |
| Print-at-station kiosk pickup | Phase 2 |
| Advanced reporting / data warehouse | Phase 2 |
| Multi-currency for international routes | Phase 2 |

### Not in this project
| Item | Reason |
|---|---|
| Real-time live train tracking | Separate upstream system |
| On-board ticket inspection app | Separate module |
| Cross-operator interline/connected journeys | Phase 3+ |
| Ancillary services (catering, seat upgrades on board) | Different domain |
| Payment gateway selection | Pending stakeholder decision (`PRD.md` OQ-1); isolated behind an adapter so it does not block development |
| Station gate/hardware integration | Owned by station operations |
| Timetable and rolling-stock data entry | Consumed from an existing upstream service |

---

*Baseline references: `../PRD.md` (full requirements), `../docs/ADRs.md` (architecture decisions), `../docs/domain-model.md` (invariants).*
