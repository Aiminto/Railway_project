# API Contract (OpenAPI-first)

Governing decision: **ADR-007** — NestJS DTOs are the single source of truth; `openapi.yaml` is a build artifact; Next.js consumes a generated TypeScript client. This document is the human-readable index, not a substitute for the spec.

---

## 1. Conventions

| Aspect | Rule |
|---|---|
| Base path | `/api/v1` |
| Format | JSON; UTF-8 |
| Auth | `Authorization: Bearer <accessToken>` (ADR-006) |
| Idempotency | `Idempotency-Key` header **required** on all POST that create money or seat state |
| Correlation | `X-Correlation-Id` echoed on every response |
| Pagination | `?page=&limit=` + `X-Total-Count` |
| Rate limit | `X-RateLimit-Limit / -Remaining / -Reset` |
| Validation | Class-validator on DTOs; 400 with field-level errors |
| Time | ISO-8601; dates as `YYYY-MM-DD` (local station date) |
| Money | integer minor units + `currency` |

**Standard success envelope**
```json
{ "data": { }, "meta": { "correlationId": "..." } }
```

**Standard error envelope**
```json
{ "error": { "code": "SEAT_UNAVAILABLE", "message": "…", "details": [ { "field": "…", "issue": "…" } ] } }
```

---

## 2. Error codes

| HTTP | Code | Meaning |
|---|---|---|
| 400 | `VALIDATION_FAILED` | DTO violation |
| 401 | `UNAUTHENTICATED` | Missing/expired access token |
| 403 | `FORBIDDEN` | Insufficient role |
| 404 | `BOOKING_NOT_FOUND` / `TRAIN_NOT_FOUND` | Unknown resource |
| 409 | `SEAT_UNAVAILABLE` | Unique-index rejection — someone else holds the seat |
| 409 | `CLASS_SOLD_OUT` | No sellable seat remains in the class (pre-check) |
| 409 | `ILLEGAL_TRANSITION` | State machine rejection (ADR-012) |
| 409 | `IDEMPOTENCY_KEY_REUSED` | Same key, different payload |
| 422 | `FARE_RULE_VIOLATION` | Booking breaks a fare rule |
| 429 | `RATE_LIMITED` | Token bucket exceeded |
| 502 | `GATEWAY_ERROR` | Payment provider failure |

---

## 3. Endpoints

### 3.1 Search & discovery (public)
| Method | Path | Notes |
|---|---|---|
| `POST` | `/search` | origin, destination, date ± flex, passengers, class → ranked results (cacheable, 60s) |
| `GET` | `/trains/{scheduleId}/availability` | per-class availability (15s cache hint) |
| `GET` | `/trains/{scheduleId}` | seat map + schedule detail |
| `GET` | `/routes/suggest` | typeahead for origin/destination |

### 3.2 Booking (authenticated)
| Method | Path | Idempotent | Notes |
|---|---|---|---|
| `POST` | `/bookings` | **yes** | creates `PENDING` booking + seat claims + Redis soft hold; 409 on conflict |
| `GET` | `/bookings/{pnr}` | — | booking detail |
| `GET` | `/bookings` | — | history (paginated) |
| `POST` | `/bookings/{pnr}/pay` | **yes** | authorize via gateway port; returns `PENDING` until webhook |
| `POST` | `/bookings/{pnr}/cancel` | **yes** | computes refund, frees seats, starts refund |
| `POST` | `/bookings/{pnr}/reschedule` | **yes** | fare-difference calculation |
| `GET` | `/bookings/{pnr}/ticket` | — | e-ticket JSON + signed QR payload (PRD FR-TICKET-01) |

### 3.3 Payment
| Method | Path | Notes |
|---|---|---|
| `POST` | `/payments/webhook` | **signature-verified**, idempotent on gateway event id; drives `CONFIRMED` (ADR-008) |
| `GET` | `/payments/{pnr}` | status lookup |

### 3.4 Identity
| Method | Path | Notes |
|---|---|---|
| `POST` | `/auth/register` | OTP-verified |
| `POST` | `/auth/login` | returns access token; sets refresh cookie |
| `POST` | `/auth/refresh` | rotating refresh token |
| `POST` | `/auth/logout` | revokes refresh session |
| `GET` | `/users/me` · `PATCH /users/me` | profile |
| `GET` | `/users/me/saved-passengers` · `POST` · `DELETE` | PRD FR-USER-03 |

### 3.5 Admin (role `ADMIN` / `OPERATOR`, MFA required)
| Method | Path | Notes |
|---|---|---|
| `GET` | `/admin/dashboard` | sales, occupancy, cancellations, channel split |
| `GET` | `/admin/bookings` | search by PNR / name / payment ref |
| `POST` | `/admin/bookings/{pnr}/refund` | operator-initiated refund (PRD FR-ADMIN-05) |
| `PUT` | `/admin/inventory/{scheduleId}` | adjust capacity |
| `POST` | `/admin/fare-rules` · `PATCH …/{id}` · `DELETE …/{id}` | pricing rules |
| `POST` | `/admin/trains` · `PATCH …/{id}` | schedule management |
| `GET` | `/admin/reports/{name}/export` | CSV/PDF |
| `GET` | `/admin/audit-log` | immutable action history (PRD FR-ADMIN-07) |

### 3.6 Internal / ops
| Method | Path | Notes |
|---|---|---|
| `GET` | `/health/live` · `/health/ready` | liveness / readiness |
| `GET` | `/metrics` | Prometheus |

---

## 4. Role matrix

| Scope | `PASSENGER` | `OPERATOR` | `ADMIN` |
|---|---|---|---|
| Search, book, cancel own | ✅ | ✅ | ✅ |
| View any booking | ❌ | ✅ | ✅ |
| Initiate refund | own only | ✅ | ✅ |
| Edit inventory / fares | ❌ | ✅ | ✅ |
| Manage users & roles | ❌ | ❌ | ✅ |
| Audit log | ❌ | ✅ | ✅ |

Guards: `JwtAuthGuard → RolesGuard`. MFA enforced for `OPERATOR`/`ADMIN` at login (ADR-006).

---

## 5. Contract lifecycle

> **Current state:** [`../api/openapi.yaml`](../api/openapi.yaml) is the **hand-authored baseline** covering Auth, Users, Stations, Trains, Search, Booking, Ticket, Payment, Refund — 29 paths / 77 schemas. Under ADR-007 it is superseded by a generated document once NestJS DTOs exist; CI must fail on any diff between the two. The **Admin** and **Internal/ops** endpoints in §3.5–3.6 are not yet in the spec.

1. Add/modify DTO + controller decorators in `apps/api`.
2. Build → OpenAPI document generated.
3. Diff against the baseline above; investigate every change.
4. Regenerate `packages/contracts` client.
5. Next.js code fails to compile if the shape drifted (ADR-007).
6. Spec diff is reviewed in PR alongside the code change.

**Breaking-change policy:** additive changes only within `v1`. Removals/renames require `/v2`.

---

## 6. Pending

| Artifact | Status |
|---|---|
| `../api/openapi.yaml` | ✅ Baseline authored (9 modules, 32 operations) |
| Admin + ops endpoints in the spec | ⏳ not yet specified (§3.5–3.6) |
| Webhook signature scheme | ⏳ depends on gateway selection (`PRD.md` OQ-1) |
| Rate-limit numbers | ⏳ after load test |
