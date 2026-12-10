# Product Requirements Document (PRD)
## Railway Ticketing System — Module 56-Rail

| Field | Detail |
|-------|--------|
| **Document ID** | PRD-56-Rail-001 |
| **Version** | 1.0 |
| **Status** | Draft |
| **Author** | Product Team |
| **Last Updated** | 2026-12-10 |
| **Classification** | Internal |

---

## 1. Executive Summary

### 1.1 Purpose
This PRD defines the requirements for a modern, end-to-end **Railway Ticketing System** — a digital platform enabling passengers to search, book, pay for, and manage rail journey tickets, while providing railway operations staff with the tools needed to manage inventory, pricing, and revenue.

### 1.2 Background
Railway operators need a scalable, reliable ticketing system that replaces legacy manual and fragmented systems. The system must handle high-traffic booking windows (e.g., holiday surges), integrate with existing rail infrastructure (scheduling, gate control, rolling stock), and deliver a seamless experience across web, mobile, and station-based kiosk channels.

### 1.3 Business Goals
| # | Goal | Success Metric |
|---|------|----------------|
| BG-1 | Reduce ticket purchase friction | Average purchase time ≤ 90 seconds |
| BG-2 | Increase digital channel adoption | 80% of tickets sold via digital channels within 12 months |
| BG-3 | Reduce refund/chargeback disputes | < 0.5% of transactions disputed |
| BG-4 | Support peak-scale traffic | 10,000 concurrent bookings without degradation |
| BG-5 | Improve operational visibility | Real-time dashboard for revenue and occupancy |

---

## 2. Scope

### 2.1 In Scope
- Passenger-facing booking (search → select → pay → confirmation)
- Multi-class ticket types (standard, first-class, sleeper, season, group)
- Fare calculation with dynamic pricing support
- Payment processing (card, wallet, UPI/alternative, corporate accounts)
- E-ticket generation (QR/barcode), mobile wallet passes
- Refund, cancellation, and rescheduling workflows
- Train schedule & seat availability lookup
- User accounts, loyalty program, and saved preferences
- Admin/operator console (inventory, pricing rules, reporting)
- Notification engine (email, SMS, push)
- API gateway for third-party integrations (OTA, corporate travel)

### 2.2 Out of Scope (Phase 1)
- On-board catering / ancillary service ordering
- Real-time train tracking / live running status (Phase 2)
- Cross-operator interline ticketing (Phase 3)
- On-train ticket inspection app (separate module)
- Loyalty point redemption against partner networks (Phase 3)

### 2.3 Assumptions
- Rolling stock seat maps and schedules are provided via upstream systems (e.g., timetable service).
- Payment gateway is PCI-DSS certified and already contracted.
- Station gate/scanner hardware supports QR/barcode scanning.
- Passenger identity verification is optional per regulation and route (e.g., high-speed routes may require ID).

### 2.4 Dependencies
| Dependency | Owner | Impact if Delayed |
|---|---|---|
| Timetable / Schedule Service | Operations IT | Cannot display trains |
| Seat Inventory / Carriage Layout Service | Operations IT | Cannot show availability |
| Payment Gateway | Finance / Vendor | Cannot complete transactions |
| Notification Provider (SMS/Email) | IT Infrastructure | No confirmations or alerts |
| Station Gate Integration | Station Ops | E-ticket not validated at entry |

---

## 3. Personas

### 3.1 Passenger — "Frequent Commuter"
- **Profile:** Rides the same route 3–5× per week; buys day or season tickets.
- **Needs:** Fast repeat booking, saved routes, auto-renewal, mobile wallet pass.
- **Pain points:** Long queues, complicated refund processes, no real-time seat status.

### 3.2 Passenger — "Leisure Traveler"
- **Profile:** Books 2–6 trips/year, often for holidays; travels with family.
- **Needs:** Easy search, fare comparison, group/family seating, flexible dates.
- **Pain points:** Confusing fare rules, fear of non-refundable bookings.

### 3.3 Passenger — "Business Traveler"
- **Profile:** Books on behalf of self or team; needs invoices and receipts.
- **Needs:** Corporate account, expense-ready invoices, priority support.
- **Pain points:** Manual expense reporting, no central billing.

### 3.4 Operator — "Station Staff"
- **Profile:** Works at ticket counter / gate; handles exceptions and walk-ups.
- **Needs:** Admin console to override, issue manual tickets, view occupancy.
- **Pain points:** System downtime, complex workflows.

### 3.5 Operator — "Revenue Manager"
- **Profile:** Sets pricing, monitors demand, adjusts capacity.
- **Needs:** Pricing rules engine, demand forecasting, reporting dashboards.
- **Pain points:** No visibility into real-time sales velocity.

---

## 4. User Stories & Use Cases

### 4.1 Passenger Booking
| ID | Story | Priority |
|---|---|---|
| US-01 | As a passenger, I want to search trains by origin, destination, and date, so I can find suitable journeys. | P0 |
| US-02 | As a passenger, I want to see real-time seat availability by class, so I can choose confidently. | P0 |
| US-03 | As a passenger, I want to see a clear fare breakdown (base fare, taxes, fees), so there are no surprises. | P0 |
| US-04 | As a passenger, I want to select specific seats (or let the system assign), so I can travel comfortably. | P1 |
| US-05 | As a passenger, I want to pay via my preferred method and receive instant confirmation, so I trust the system. | P0 |
| US-06 | As a passenger, I want to download a QR-code e-ticket, so I can board without a printed copy. | P0 |
| US-07 | As a passenger, I want to cancel or reschedule my booking online, so I don't need to visit a counter. | P0 |
| US-08 | As a passenger, I want automatic refunds to my original payment method, so the process is transparent. | P1 |
| US-09 | As a passenger, I want push/SMS notifications for booking confirmation, delays, and gate changes, so I stay informed. | P1 |

### 4.2 Account & Loyalty
| ID | Story | Priority |
|---|---|---|
| US-10 | As a passenger, I want to create an account with social/email login, so I can manage bookings easily. | P1 |
| US-11 | As a frequent traveler, I want to earn and redeem loyalty points, so I feel rewarded for loyalty. | P2 |
| US-12 | As a passenger, I want saved passenger profiles (for family/dependents), so checkout is faster. | P1 |

### 4.3 Operator / Admin
| ID | Story | Priority |
|---|---|---|
| US-13 | As a revenue manager, I want to define dynamic pricing rules (peak/off-peak, demand-based), so I can optimize revenue. | P1 |
| US-14 | As station staff, I want to view and override seat allocations, so I can handle overbooking or VIP requests. | P1 |
| US-15 | As an operator, I want real-time dashboards for sales, occupancy, and cancellations, so I can make decisions quickly. | P1 |
| US-16 | As an operator, I want to issue complimentary / staff tickets via the console, so special cases are covered. | P2 |
| US-17 | As a support agent, I want to view full booking history and initiate refunds, so I can resolve complaints. | P1 |

### 4.4 Integrations
| ID | Story | Priority |
|---|---|---|
| US-18 | As a third-party OTA, I want to consume booking APIs, so I can resell tickets. | P2 |
| US-19 | As a corporate client, I want to book on behalf of employees with centralized billing, so expense management is easy. | P2 |

---

## 5. Functional Requirements

### 5.1 Search & Discovery
- **FR-SEARCH-01:** System shall accept origin, destination, date (single or range), passengers, and class filters.
- **FR-SEARCH-02:** System shall return matching trains sorted by departure time, duration, or fare (user-selectable).
- **FR-SEARCH-03:** System shall display seat availability per class (e.g., Standard: 42/60, First: 8/12).
- **FR-SEARCH-04:** System shall support flexible-date search (±3 days) with fare indications.
- **FR-SEARCH-05:** System shall handle multi-leg / connecting journeys in Phase 2.

### 5.2 Booking & Reservation
- **FR-BOOK-01:** System shall hold a selected seat for **10 minutes** during checkout (soft lock).
- **FR-BOOK-02:** System shall support single and multi-passenger bookings in one transaction.
- **FR-BOOK-03:** System shall enforce maximum seats per transaction (configurable, default 9).
- **FR-BOOK-04:** System shall prevent double-booking of the same seat through atomic inventory operations.
- **FR-BOOK-05:** System shall generate a unique booking reference (PNR) on confirmation.
- **FR-BOOK-06:** System shall support promotional codes / discount vouchers at checkout.
- **FR-BOOK-07:** System shall allow seat preference selection (window, aisle, quiet coach, accessible).
- **FR-BOOK-08:** System shall support unaccompanied minor and accessibility bookings (with special handling).

### 5.3 Pricing & Fare Rules
- **FR-PRICE-01:** System shall calculate fares based on: base fare × class multiplier × demand factor − discounts + taxes + booking fee.
- **FR-PRICE-02:** System shall support fare types: single, return, season (weekly/monthly/annual), group, child, senior, student.
- **FR-PRICE-03:** System shall enforce fare rules (advance purchase, non-refundable, restricted routes).
- **FR-PRICE-04:** System shall support dynamic pricing windows with configurable rules (peak hours, holidays, advance booking).
- **FR-PRICE-05:** System shall display all-inclusive pricing (no hidden fees) before payment.
- **FR-PRICE-06:** System shall support multi-currency display for international routes (Phase 2).

### 5.4 Payment
- **FR-PAY-01:** System shall integrate with PCI-DSS compliant payment gateway.
- **FR-PAY-02:** System shall support: credit/debit cards, digital wallets (Apple Pay, Google Pay), UPI, net banking, corporate account.
- **FR-PAY-03:** System shall handle payment failures gracefully with retry and clear messaging.
- **FR-PAY-04:** System shall support partial payments / installments for season tickets (Phase 2).
- **FR-PAY-05:** System shall issue GST-compliant / tax invoices for business travelers.
- **FR-PAY-06:** System shall support saved payment methods for registered users (tokenized, never stored raw).

### 5.5 Ticketing & Fulfillment
- **FR-TICKET-01:** System shall generate e-tickets with QR code containing encrypted booking data.
- **FR-TICKET-02:** System shall support Apple Wallet / Google Wallet pass integration.
- **FR-TICKET-03:** System shall send tickets via email and SMS as fallback.
- **FR-TICKET-04:** System shall support print-at-station kiosk pickup (Phase 2).
- **FR-TICKET-05:** System shall allow ticket transfer to another passenger (Phase 2, with identity verification).
- **FR-TICKET-06:** System shall support group ticket QR (single code for group, with headcount).

### 5.6 Cancellation, Refund & Rescheduling
- **FR-REFUND-01:** System shall allow cancellation up to configurable time before departure.
- **FR-REFUND-02:** System shall calculate refund amount based on fare rules (full, partial, or none).
- **FR-REFUND-03:** System shall process refunds to original payment method within 5–7 business days.
- **FR-REFUND-04:** System shall support rescheduling (change date/time) with fare difference calculation.
- **FR-REFUND-05:** System shall send cancellation/refund confirmation notifications.
- **FR-REFUND-06:** System shall support operator-initiated cancellations (service disruption) with automatic full refund.

### 5.7 Notifications
- **FR-NOTIF-01:** System shall send booking confirmation (email + SMS + push) within 30 seconds of payment.
- **FR-NOTIF-02:** System shall send reminders (24h and 2h before departure).
- **FR-NOTIF-03:** System shall send service disruption / delay alerts.
- **FR-NOTIF-04:** System shall send refund completion notifications.
- **FR-NOTIF-05:** Users shall be able to manage notification preferences (per channel).

### 5.8 Admin / Operator Console
- **FR-ADMIN-01:** Dashboard showing: today's sales, occupancy %, cancellations, top routes.
- **FR-ADMIN-02:** Inventory management: view/edit seat allocation per train/run.
- **FR-ADMIN-03:** Pricing rule management: create/edit/activate fare rules and promotions.
- **FR-ADMIN-04:** Booking lookup by PNR, passenger name, or payment reference.
- **FR-ADMIN-05:** Refund initiation and approval workflows (with role-based permissions).
- **FR-ADMIN-06:** Export reports (CSV, PDF) for finance reconciliation.
- **FR-ADMIN-07:** Audit log of all admin actions (who, what, when).

### 5.9 User Account
- **FR-USER-01:** Registration via email or phone with OTP verification.
- **FR-USER-02:** Social login (Google, Apple).
- **FR-USER-03:** Profile management (name, contact, saved passengers, preferences).
- **FR-USER-04:** Booking history with rebook capability.
- **FR-USER-05:** Password reset via email/OTP.
- **FR-USER-06:** Account deletion (right to be forgotten) with data retention compliance.

---

## 6. Non-Functional Requirements

### 6.1 Performance
| ID | Requirement |
|---|---|
| NFR-PERF-01 | Search results returned in ≤ **500 ms** (p95) under normal load |
| NFR-PERF-02 | Booking confirmation (payment → ticket issued) in ≤ **3 seconds** (p95) |
| NFR-PERF-03 | Support **10,000 concurrent users** and **2,000 TPS** at peak without degradation |
| NFR-PERF-04 | API response time p95 ≤ **800 ms** for all read endpoints |
| NFR-PERF-05 | Page load time ≤ **2.5 seconds** on 4G mobile networks |

### 6.2 Scalability
| ID | Requirement |
|---|---|
| NFR-SCALE-01 | Horizontal scaling of stateless services |
| NFR-SCALE-02 | Database read replicas for search-heavy workloads |
| NFR-SCALE-03 | Event-driven architecture for booking lifecycle (async processing) |
| NFR-SCALE-04 | Auto-scaling based on CPU/RPS metrics |

### 6.3 Reliability & Availability
| ID | Requirement |
|---|---|
| NFR-REL-01 | **99.95%** uptime (≈ 4.38 hours downtime/year) |
| NFR-REL-02 | RTO (Recovery Time Objective) ≤ **15 minutes** |
| NFR-REL-03 | RPO (Recovery Point Objective) ≤ **1 minute** |
| NFR-REL-04 | Graceful degradation: if payment fails, search still works |
| NFR-REL-05 | Idempotent payment and booking APIs (safe retries) |

### 6.4 Security
| ID | Requirement |
|---|---|
| NFR-SEC-01 | PCI-DSS Level 1 compliance for payment handling |
| NFR-SEC-02 | All data encrypted in transit (TLS 1.3) and at rest (AES-256) |
| NFR-SEC-03 | OWASP Top 10 mitigation (injection, XSS, CSRF, etc.) |
| NFR-SEC-04 | Role-Based Access Control (RBAC) for admin functions |
| NFR-SEC-05 | JWT-based authentication with short-lived access tokens + refresh tokens |
| NFR-SEC-06 | Rate limiting and bot protection on public APIs |
| NFR-SEC-07 | QR code tamper detection (signed payloads, expiry) |
| NFR-SEC-08 | Multi-factor authentication for admin accounts (mandatory) |
| NFR-SEC-09 | GDPR / data protection compliance (data minimization, right to erasure) |

### 6.5 Usability & Accessibility
| ID | Requirement |
|---|---|
| NFR-UX-01 | WCAG 2.1 AA compliance |
| NFR-UX-02 | Mobile-first responsive design |
| NFR-UX-03 | Support for 5+ languages (Phase 2) |
| NFR-UX-04 | Screen reader compatibility |
| NFR-UX-05 | Maximum 3 clicks/taps to complete a standard booking from search |

### 6.6 Maintainability & Observability
| ID | Requirement |
|---|---|
| NFR-OPS-01 | Centralized logging (structured JSON, correlation IDs) |
| NFR-OPS-02 | Distributed tracing across services |
| NFR-OPS-03 | Real-time alerting (PagerDuty/Opsgenie) for critical failures |
| NFR-OPS-04 | Health check endpoints for all services |
| NFR-OPS-05 | Feature flags for safe rollouts |

### 6.7 Compliance & Legal
| ID | Requirement |
|---|---|
| NFR-COMP-01 | Compliance with national rail ticketing regulations |
| NFR-COMP-02 | Tax compliance (GST/VAT) with automated invoice generation |
| NFR-COMP-03 | Consumer protection: clear fare rules, refund policies displayed pre-purchase |
| NFR-COMP-04 | Data residency requirements (in-country hosting where mandated) |
| NFR-COMP-05 | Accessibility legislation compliance (ADA / equivalent) |

---

## 7. System Architecture (High-Level)

```
┌─────────────────────────────────────────────────────────────────────┐
│                          CLIENTS                                    │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌───────────────────┐   │
│  │ Web App  │  │ Mobile   │  │ Kiosk    │  │ Third-Party APIs  │   │
│  │ (React)  │  │ (RN/Nav) │  │          │  │ (OTA/Corporate)   │   │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────────┬──────────┘   │
└───────┼──────────────┼─────────────┼─────────────────┼─────────────┘
        │              │             │                 │
        ▼              ▼             ▼                 ▼
┌─────────────────────────────────────────────────────────────────────┐
│                        API GATEWAY                                  │
│            (Rate limiting, Auth, Routing, WAF)                      │
└───────┬──────────┬──────────┬──────────┬──────────┬────────────────┘
        │          │          │          │          │
        ▼          ▼          ▼          ▼          ▼
┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────────┐
│  Search  │ │ Booking  │ │ Payment  │ │ Notif.   │ │   User /     │
│ Service  │ │ Service  │ │ Service  │ │ Service  │ │  Auth Svc    │
└────┬─────┘ └────┬─────┘ └────┬─────┘ └────┬─────┘ └──────┬───────┘
     │            │            │             │              │
     ▼            ▼            ▼             ▼              ▼
┌─────────────────────────────────────────────────────────────────────┐
│                      MESSAGE BROKER (Kafka / RabbitMQ)              │
└───────┬──────────┬──────────┬──────────┬──────────┬────────────────┘
        │          │          │          │          │
        ▼          ▼          ▼          ▼          ▼
┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────────┐
│ Schedule │ │ Inventory│ │ Pricing  │ │ Reporting│ │  Audit Log   │
│ Service  │ │ Service  │ │ Service  │ │ Service  │ │   Service    │
└──────────┘ └──────────┘ └──────────┘ └──────────┘ └──────────────┘
        │          │          │          │          │
        ▼          ▼          ▼          ▼          ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    DATA LAYER                                       │
│  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌──────────────────────┐  │
│  │PostgreSQL│  │  Redis  │  │   S3    │  │ Data Warehouse/OLAP  │  │
│  │ (Core)   │  │ (Cache) │  │ (Files) │  │  (Reporting)         │  │
│  └─────────┘  └─────────┘  └─────────┘  └──────────────────────┘  │
└─────────────────────────────────────────────────────────────────────┘
```

### 7.1 Microservices Breakdown
| Service | Responsibility | Key Dependencies |
|---|---|---|
| **API Gateway** | Routing, rate limiting, auth | All services |
| **Search Service** | Train search, availability | Schedule, Inventory, Pricing |
| **Booking Service** | Booking lifecycle, PNR generation | Inventory, Payment, Pricing |
| **Inventory Service** | Seat allocation, locks, atomic ops | Redis, PostgreSQL |
| **Pricing Service** | Fare calculation, rules engine | Pricing rules DB |
| **Payment Service** | Payment processing, webhooks | Payment gateway |
| **Notification Service** | Email, SMS, push | Message broker, providers |
| **User Service** | Auth, profiles, loyalty | User DB |
| **Reporting Service** | Dashboards, exports | Data warehouse |
| **Audit Service** | Immutable audit trail | Audit DB / immutable store |

### 7.2 Key Design Decisions
| Decision | Choice | Rationale |
|---|---|---|
| Booking hold | Redis-based soft lock with TTL | Fast, atomic, auto-expires |
| Inventory consistency | Optimistic locking + saga pattern | Avoids double-booking without global lock |
| Payment | Idempotency keys | Safe retries without duplicate charges |
| Notifications | Async via message broker | Decouples from booking path, retryable |
| QR codes | Signed JWT payload | Tamper-proof, verifiable offline |

---

## 8. Data Model (Conceptual)

### 8.1 Core Entities
```
┌──────────────┐       ┌──────────────────┐       ┌──────────────┐
│   Passenger   │       │     Booking      │       │    Train     │
├──────────────┤       ├──────────────────┤       ├──────────────┤
│ id (PK)      │◄──┐   │ id (PK)          │   ┌──►│ id (PK)      │
│ name         │   │   │ pnr (unique)     │   │   │ code         │
│ email        │   ├───│ passenger_id(FK) │   │   │ name         │
│ phone        │   │   │ train_id (FK)    │───┘   │ operator_id  │
│ date_of_birth│   │   │ journey_date     │       │ status       │
│ id_document  │   │   │ status           │       └──────────────┘
│ loyalty_pts  │   │   │ total_fare       │
└──────────────┘   │   │ payment_id (FK)  │       ┌──────────────┐
                   │   │ created_at       │       │   Schedule   │
                   │   └──────────────────┘       ├──────────────┤
                   │                              │ id (PK)      │
                   │   ┌──────────────────┐      │ train_id(FK) │
                   │   │ BookingPassenger │      │ origin       │
                   │   ├──────────────────┤      │ destination  │
                   │   │ id (PK)          │      │ departure_at │
                   │   │ booking_id (FK)──┤      │ arrival_at   │
                   │   │ passenger_id(FK)─┘      │ day_of_week  │
                   │   │ class                 │ └──────────────┘
                   │   │ seat_no               │
                   │   │ ticket_qr            │       ┌──────────────┐
                   │   │ ticket_status        │       │   Inventory  │
                   │   └──────────────────┘       ├──────────────┤
                   │                              │ id (PK)      │
                   │   ┌──────────────────┐      │ schedule_id  │
                   └───│   Payment        │      │ class        │
                       ├──────────────────┤      │ total_seats  │
                       │ id (PK)          │      │ available    │
                       │ booking_id (FK)  │      │ version      │
                       │ amount           │      └──────────────┘
                       │ method           │
                       │ gateway_ref      │       ┌──────────────┐
                       │ status           │       │    Fare      │
                       │ transaction_id   │       ├──────────────┤
                       │ refunded_amount  │       │ id (PK)      │
                       └──────────────────┘      │ route_id     │
                                                  │ class        │
┌──────────────────┐                              │ base_fare    │
│   FareRule       │                              │ rules (JSON) │
├──────────────────┤                              │ valid_from   │
│ id (PK)          │                              │ valid_to     │
│ name             │                              └──────────────┘
│ type             │
│ conditions (JSON)│
│ adjustment       │
│ priority         │
└──────────────────┘
```

### 8.2 Key Enums
```
BookingStatus: PENDING | CONFIRMED | CANCELLED | COMPLETED | EXPIRED
PaymentStatus: INITIATED | AUTHORIZED | CAPTURED | FAILED | REFUNDED
TicketStatus:  VALID | USED | EXPIRED | CANCELLED
TravelClass:   STANDARD | FIRST_CLASS | SLEEPER | BUSINESS | ACCESSIBLE
FareType:      SINGLE | RETURN | SEASON | GROUP | CHILD | SENIOR | STUDENT
```

---

## 9. API Design (Summary)

### 9.1 Public / Passenger APIs
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/v1/search` | Search trains |
| `GET` | `/api/v1/trains/{id}/availability` | Seat availability |
| `POST` | `/api/v1/bookings` | Create booking |
| `GET` | `/api/v1/bookings/{pnr}` | Get booking by PNR |
| `POST` | `/api/v1/bookings/{pnr}/pay` | Initiate payment |
| `POST` | `/api/v1/payments/webhook` | Payment gateway callback |
| `POST` | `/api/v1/bookings/{pnr}/cancel` | Cancel booking |
| `POST` | `/api/v1/bookings/{pnr}/reschedule` | Reschedule booking |
| `GET` | `/api/v1/bookings/{pnr}/ticket` | Get e-ticket (QR) |
| `POST` | `/api/v1/auth/register` | Register |
| `POST` | `/api/v1/auth/login` | Login |
| `POST` | `/api/v1/auth/refresh` | Refresh token |
| `GET` | `/api/v1/users/me/bookings` | Booking history |

### 9.2 Admin APIs
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/v1/admin/dashboard` | Dashboard metrics |
| `GET` | `/api/v1/admin/bookings` | List/search bookings |
| `POST` | `/api/v1/admin/bookings/{id}/refund` | Initiate refund |
| `PUT` | `/api/v1/admin/inventory/{scheduleId}` | Update inventory |
| `POST` | `/api/v1/admin/fare-rules` | Create fare rule |
| `GET` | `/api/v1/admin/reports/export` | Export report |

### 9.3 API Conventions
- Versioned under `/api/v1/`
- JSON request/response bodies
- Standard error envelope: `{ "error": { "code": "...", "message": "...", "details": [...] } }`
- Pagination: `?page=1&limit=20` with `X-Total-Count` header
- Idempotency: `Idempotency-Key` header on all POST payment/booking endpoints
- Rate limits: `X-RateLimit-*` headers

---

## 10. Notification Matrix

| Event | Email | SMS | Push | In-App |
|---|---|---|---|---|
| Booking confirmed | ✅ | ✅ | ✅ | ✅ |
| Payment failed | ✅ | ✅ | ✅ | ✅ |
| Ticket issued | ✅ | ✅ | ✅ | ✅ |
| Departure reminder (24h) | ✅ | ✅ | ✅ | ✅ |
| Departure reminder (2h) | — | ✅ | ✅ | ✅ |
| Delay / disruption alert | ✅ | ✅ | ✅ | ✅ |
| Gate/platform change | — | ✅ | ✅ | ✅ |
| Booking cancelled | ✅ | ✅ | ✅ | ✅ |
| Refund processed | ✅ | ✅ | — | ✅ |
| Reschedule confirmed | ✅ | ✅ | ✅ | ✅ |

---

## 11. Reporting & Analytics

### 11.1 Dashboard Metrics
- Total bookings (today / this week / this month)
- Revenue (gross, net of refunds)
- Occupancy rate per train/route
- Cancellation rate
- Top routes by volume
- Payment success rate
- Average booking value
- Channel breakdown (web / mobile / kiosk / API)

### 11.2 Scheduled Reports
| Report | Frequency | Audience |
|---|---|---|
| Daily sales summary | Daily (06:00) | Finance |
| Weekly occupancy report | Weekly (Monday) | Operations |
| Monthly revenue reconciliation | Monthly (1st) | Finance, Exec |
| Cancellation & refund analysis | Monthly | Operations, Finance |
| Channel performance | Monthly | Product, Marketing |

---

## 12. Milestones & Phasing

### Phase 1 — MVP (Months 1–4)
| Milestone | Target |
|---|---|
| Core search & availability | Month 1 |
| Booking + payment + e-ticket | Month 2 |
| Cancellation & refunds | Month 3 |
| Admin console (basic) | Month 3 |
| Notifications | Month 3 |
| UAT & performance testing | Month 4 |
| **Go-Live** | **Month 4** |

### Phase 2 — Enhancement (Months 5–8)
- Loyalty program
- Dynamic pricing rules
- Multi-language support
- Apple/Google Wallet passes
- Corporate accounts & invoicing
- Print-at-station kiosk
- Advanced reporting / data warehouse

### Phase 3 — Scale (Months 9–12)
- Third-party OTA API (public)
- Connecting journeys / interline
- Real-time train tracking integration
- AI-based demand forecasting
- Ticket transfer between passengers
- Accessibility enhancements (audio, high-contrast)

---

## 13. Risks & Mitigations

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R-1 | Payment gateway downtime | Medium | High | Multi-gateway fallback, circuit breaker |
| R-2 | Double-booking under load | Low | Critical | Atomic inventory ops, load testing |
| R-3 | Peak traffic overload (holiday) | High | High | Auto-scaling, CDN, rate limiting, queueing |
| R-4 | QR code fraud | Low | High | Signed payloads, expiry, offline verification |
| R-5 | Data breach | Low | Critical | Encryption, pen testing, bug bounty |
| R-6 | Regulatory non-compliance | Medium | High | Legal review, automated tax, audit logs |
| R-7 | Third-party API failure | Medium | Medium | Retry, fallback, status page |
| R-8 | Scope creep | High | Medium | Strict phase gating, change control board |

---

## 14. Success Metrics (KPIs)

| Category | KPI | Target |
|---|---|---|
| Adoption | Digital channel ticket share | ≥ 80% within 12 months |
| Experience | Average booking completion time | ≤ 90 seconds |
| Experience | Search → booking conversion rate | ≥ 25% |
| Reliability | System uptime | ≥ 99.95% |
| Reliability | Payment success rate | ≥ 98% |
| Support | Booking-related support tickets | < 2% of bookings |
| Revenue | Revenue per available seat (RASK) | +10% YoY |
| Satisfaction | Net Promoter Score (NPS) | ≥ 50 |
| Efficiency | Manual counter ticket sales | -60% vs. baseline |

---

## 15. Open Questions

| # | Question | Owner | Due |
|---|---|---|---|
| OQ-1 | Which payment gateway(s) are contracted? | Finance | Week 1 |
| OQ-2 | What is the seat hold duration policy — 10 min sufficient? | Product | Week 1 |
| OQ-3 | Are ID checks required on all routes or only high-speed? | Legal / Ops | Week 2 |
| OQ-4 | Is multi-currency needed in Phase 1 or deferred? | Product | Week 2 |
| OQ-5 | Data residency: which regions must host data? | Legal / IT | Week 2 |
| OQ-6 | What is the existing timetable service API contract? | Ops IT | Week 1 |
| OQ-7 | Loyalty program: build in-house or integrate 3rd party? | Product | Week 3 |
| OQ-8 | Kiosk hardware: existing or to be procured? | Station Ops | Week 3 |

---

## 16. Appendices

### Appendix A — Glossary
| Term | Definition |
|---|---|
| **PNR** | Passenger Name Record — unique booking reference |
| **Soft Lock** | Temporary seat reservation with auto-expiry during checkout |
| **Idempotency** | Property where repeated API calls produce the same result |
| **Saga Pattern** | Distributed transaction pattern using compensating actions |
| **RASK** | Revenue per Available Seat Kilometer |
| **OTA** | Online Travel Agency |
| **WCAG** | Web Content Accessibility Guidelines |

### Appendix B — Related Documents
- Technical Design Document (TDD) — *to be created*
- API Specification (OpenAPI) — *to be created*
- Test Strategy & Plan — *to be created*
- Security & Compliance Checklist — *to be created*
- Operations Runbook — *to be created*

### Appendix C — Revision History
| Version | Date | Author | Changes |
|---|---|---|---|
| 1.0 | 2026-12-10 | Product Team | Initial draft |

---

*End of Document*
