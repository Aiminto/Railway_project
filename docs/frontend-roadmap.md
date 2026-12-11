# Frontend Roadmap — Railway Ticket Booking System

| Field | Value |
|---|---|
| **Sources** | `architecture.md`, `api-contract.md` (stand-in for `api/openapi.yaml` — ⏳ build artifact per ADR-007) |
| **Scope** | `apps/web` — pages, components, state management, API integration, grouped by feature |
| **Stack facts (given)** | Next.js App Router · SSR · consumes **generated** TS client from `packages/contracts` · cookie-aware fetch (ADR-006, ADR-007) |
| **Companion** | `backend-roadmap.md` — each feature lists the backend phase it needs |
| **Date** | 2026-12-11 |

**Legend:** `BR-*` business rule · `ADR-*` decision record · `US-*` user story · `TTFB ≤ 500ms` = `architecture.md` §4 budget

**Standing rules (from the sources):**
1. **No hand-written fetch wrappers** — every call goes through the generated client; contract drift is a compile error (ADR-007).
2. **The client never decides truth** — availability is a hint (BR-17), confirmation comes only from the server (BR-19), expiry is server-clock `expiresAt` (RC-12). UI may *predict*; only the API may *assert*.
3. **Error envelope is the contract** — `{ error: { code, message, details[] } }`; components render by `code`, never by parsing `message`.

---

## Feature map & build order

```mermaid
flowchart LR
    F0["F0 Foundation<br/>client · shell · tokens"]
    F1["F1 Authentication<br/>& Account"]
    F2["F2 Search<br/>& Discovery"]
    F3["F3 Seat Selection<br/>& Checkout"]
    F4["F4 Payment<br/>& Confirmation"]
    F5["F5 Tickets &<br/>Booking History"]
    F6["F6 Admin Console"]

    F0 --> F1
    F0 --> F2
    F1 --> F3
    F2 --> F3
    F3 --> F4
    F4 --> F5
    F1 --> F6
```

| Feature | Backend phase needed |
|---|---|
| F0 Foundation | Phase 1 (envelopes, generated client) |
| F1 Auth & Account | Phase 2 |
| F2 Search | Phase 3 — *(parallel with F1)* |
| F3 Checkout | Phase 4 |
| F4 Payment | Phase 5 |
| F5 Tickets & History | Phase 5 (+ Phase 6 for cancel/reschedule UX) |
| F6 Admin | Phase 2 for shell; Phase 3/6 for its tools |

---

## F0 — Foundation (app shell)

### Pages
| Route | Purpose |
|---|---|
| `app/layout.tsx` | Root layout: providers, header/nav, footer, global error boundary |
| `app/(marketing)/` | Home / landing — entry to search |
| `app/not-found.tsx` · `app/error.tsx` · `app/global-error.tsx` | 404 and boundary UI rendering the standard error envelope |

### Components
| Component | Responsibility |
|---|---|
| `AppShell` · `Header` · `Nav` · `Footer` | Chrome; nav items gated by auth state (no role leakage) |
| `ErrorBoundary` / `ApiErrorView` | Maps error `code` → friendly copy + action (`SEAT_UNAVAILABLE` → "refresh the map", `RATE_LIMITED` → countdown); renders `details[]` as field errors |
| `ToastProvider` | Transient feedback (409s, copy-PNR, export started) |
| `Spinner` · `Skeleton` · `EmptyState` · `Pagination` | Generic states; `Pagination` reads `X-Total-Count` |
| `MfaChallengeDialog` | Reusable step-up prompt (used by F1, F6) |

### State Management
| Concern | Choice |
|---|---|
| Server state | **Server Components + generated client** for first paint; `revalidate` matching cache headers (search 60 s, availability 15 s) |
| Client server-state | React Query (staleTime aligned to API cache TTLs; `retry: false` for `4xx`) |
| Access token | **In-memory module** (never localStorage/cookie — ADR-006): silent refresh on first `401 UNAUTHENTICATED` via `/auth/refresh`, one in-flight refresh shared across callers |
| URL state | `nuqs`/searchParams as source of truth for anything shareable (search filters, pagination, admin tabs) |
| Global UI state | Context only (theme, toasts) — **no Redux** |

### API Integration
- Instantiate the generated `packages/contracts` client once, with a fetch adapter that: attaches `Authorization` when held, sends `X-Correlation-Id` (generated, echoed), **reuses the same `Idempotency-Key` across retries of one logical action**, and parses the standard error envelope into a typed `ApiError`.
- Global response middleware: on `401` → silent refresh then replay; on `429` → surface `RATE_LIMITED` with `Retry-After` countdown, no auto-retry; on `503` → honor `Retry-After`, bounded retry **only when an `Idempotency-Key` was sent** (mirrors `concurrency.md` §6.3).
- Feature flags / env: API base `https://…/api/v1`.

---

## F1 — Authentication & Account

### Pages
| Route | Notes |
|---|---|
| `/register` | OTP-verified signup (2 steps: details → code) |
| `/login` | Email/password + MFA challenge for `OPERATOR`/`ADMIN` |
| `/logout` | Server action → `/auth/logout` → redirect |
| `/account` | Profile: `GET/PATCH /users/me` |
| `/account/saved-passengers` | List/add/remove (`FR-USER-03`) |
| `/account/security` | Password change (revokes sessions), MFA enrol/QR, active sessions |
| `/account/notifications` | `notification_prefs` per channel (EMAIL/SMS/PUSH) |

### Components
| Component | Responsibility |
|---|---|
| `AuthForm` + field set | Field-level mapping from `details[]`; uniform "if the account exists…" copy (no enumeration) |
| `OtpInput` | Resend cooldown, attempt-cap feedback, constant-time server compare assumed |
| `MfaChallenge` / `MfaSetup` | TOTP entry + enrolment QR |
| `PassengerCard` · `PassengerForm` | Saved-passenger CRUD |
| `SessionList` · `RoleBadge` | Security page; role badge drives nav rendering only |
| `ProtectedRoute` wrapper | Client-side redirect for UX — **server guards remain authoritative** (Z6) |

### State Management
| Concern | Choice |
|---|---|
| Auth context | `AuthProvider` (client): `{ user, role, mfaRequired, isAuthenticated }` hydrated from `GET /users/me`; holds *no* refresh token |
| Session bootstrap | One `me` query at layout level; `staleTime` = access-token TTL (10 min) |
| Forms | React Hook Form; server validation errors from `details[]` re-seated onto fields |
| Post-login navigation | URL-deep-link preservation (`?next=`), never open redirects |

### API Integration
- `POST /auth/register` → `POST /auth/login` → tokens (cookie handled server-side by the adapter).
- `POST /auth/refresh` (cookie) — invoked by the silent-refresh middleware, **and on rotation-reuse the server revokes the family → forced re-login** (A2): UI treats `401` after refresh as hard logout with an explanatory toast.
- `POST /auth/logout` clears in-memory token + context; `PATCH /users/me` allowlists only profile fields (server rejects the rest — Z3; client never sends `role`).
- All account mutations invalidate the `me` query + relevant caches.

---

## F2 — Search & Discovery

### Pages
| Route | Notes |
|---|---|
| `/` | Search form (SSR) |
| `/search?from&to&date&flex&passengers&class` | **SSR results** — URL is the state, shareable; server-render within the 500 ms TTFB budget |
| `/trains/[scheduleId]` | Seat map + schedule detail (client-interactive) |
| `/routes/suggest` (endpoint) | Typeahead — consumed inline, not a page |

### Components
| Component | Responsibility |
|---|---|
| `SearchForm` | Origin/destination with `GET /routes/suggest` typeahead (debounced, vocabulary-constrained), date picker with ±flex, passengers, class |
| `ResultCard` / `ResultsList` | Ranked results; per-class **availability hint** labelled as such (BR-17: "N left" not "N seats") |
| `AvailabilityBadge` | 15 s stale-tolerant badge; auto-revalidate on focus/interval |
| `SeatMap` | Carriage grid from `GET /trains/{scheduleId}`: `AVAILABLE · HELD · SELECTED · SOLD · UNSELLABLE`; click-to-select; disabled seats are non-interactive |
| `FilterBar` · `DateStrip` | URL-synced filters |

### State Management
| Concern | Choice |
|---|---|
| Search inputs | **URL query params** (server-rendered, shareable, back-button correct) |
| Results | Server Component fetch; client-side refetch via React Query only on filter change (keeps SSR first paint) |
| Availability | Cached query with `staleTime: 15_000`; **display-only** — never gates the booking button on a client-side count |
| Seat map selection | Local component state (single seat) + lifted to checkout context on Continue |
| Typeahead | Debounced React Query with `placeholderData` (keeps previous list) |

### API Integration
- `POST /search` (60 s cacheable) · `GET /trains/{scheduleId}/availability` · `GET /trains/{scheduleId}` · `GET /routes/suggest`.
- Respect `X-RateLimit-*`; typeahead hits a **separate, gentler** budget — on `429`, degrade to Enter-to-search.
- Cache-key discipline mirrors the server (`search:{sha}`) — do not invent client-only variants that fragment the cache.

---

## F3 — Seat Selection & Checkout (Booking)

### Pages
| Route | Notes |
|---|---|
| `/trains/[scheduleId]` (continue) | Seat selection lives here; "Continue" enters checkout |
| `/checkout/[pnr]?` | Review: passengers, fare breakdown, **10:00 countdown**, terms |
| `/checkout/[pnr]/expired` | Hold lapsed → re-search CTA |

### Components
| Component | Responsibility |
|---|---|
| `SeatMap` (from F2) + `HoldIndicator` | Shows soft-hold advisory state ("someone's in checkout") — advisory only (ADR-003) |
| `Countdown` | Renders **server-provided `expiresAt`** as remaining time; never derives expiry from the local clock (RC-12); turns red < 60 s; on expiry → `ExpiredView` |
| `PassengerEditor` | Add travellers, fare types (CHILD/SENIOR/…), saved-passenger import |
| `FareBreakdown` | Server-computed total (P3) — client displays, never calculates |
| `ConflictDialog` | `409 SEAT_UNAVAILABLE` → "seat taken" + auto-refresh map; `CLASS_SOLD_OUT` → nearest alternatives |
| `IdempotencyGuard` | Generates + retains the `Idempotency-Key` for this checkout attempt; reuses it verbatim on retry (RC-09), regenerates only after a *confirmed* success |

### State Management
| Concern | Choice |
|---|---|
| Checkout context | Small client store (Zustand/context): `{ scheduleId, seat, passengers, idempotencyKey, expiresAt, pnr }` — cleared on success/abandon; **no payment or price data lives here** |
| Seat selection | Local state; server is arbiter — selection is a *proposal* |
| Form data | React Hook Form + saved-passenger hydration; `422 FARE_RULE_VIOLATION` shows the rule name from `details[]` |
| Retry | Same `Idempotency-Key` + same payload; on `409 IDEMPOTENCY_KEY_REUSED` → refetch, do not silently re-submit |

### API Integration
- `POST /bookings` with **`Idempotency-Key` (required)** → `201 { pnr, expiresAt }`; then poll nothing — payment is the next step.
- Failure mapping: `409 SEAT_UNAVAILABLE`/`CLASS_SOLD_OUT` → conflict UI; `429` → `RATE_LIMITED` with countdown; `503` + `Retry-After` → bounded retry **only** because the key exists (never retry `23505`-derived codes server- or client-side — `concurrency.md` §6.1).
- Abuse ceilings (B1) surface as a friendly `409`/`429` code: "you have N active holds" with a manage-holds link.
- Soft hold (`hold:{seat}`) is written server-side post-commit — the client never calls a hold endpoint directly (B4).

---

## F4 — Payment & Confirmation

### Pages
| Route | Notes |
|---|---|
| `/checkout/[pnr]/pay` | Payment method (gateway-hosted fields/redirect — SAQ-A, no card data touches our DOM) |
| `/checkout/[pnr]/status` | **Waiting-for-confirmation page** — the webhook is async, so this page polls until `CONFIRMED` |

### Components
| Component | Responsibility |
|---|---|
| `PaymentForm` / `GatewayRedirect` | Hosted fields or full redirect; returns → status page |
| `PaymentStatus` | `PENDING → CONFIRMED` with progress steps: *authorising → confirming (webhook) → ticket issued* |
| `PollingIndicator` | Backoff polling with a hard ceiling, then "we'll email you" fallback |
| `FailureCard` | `502 GATEWAY_ERROR` → retry **same** `Idempotency-Key` (same `attempt`); declined → method change |
| `LateCaptureNotice` | If booking expired mid-payment: "payment received — refund on its way" (BR-15) |

### State Management
| Concern | Choice |
|---|---|
| Confirmation truth | **Server-only**: UI shows `CONFIRMED` exclusively from `GET /bookings/{pnr}` / `GET /payments/{pnr}` responses — never from a client callback (BR-19, A08) |
| Polling | React Query `refetchInterval` with exponential backoff (2 s → 10 s cap), stop on terminal status or page hidden; cancel on unmount |
| Idempotency | Reuse the checkout `Idempotency-Key`; `attempt` is server-assigned — UI never sends it |
| Post-confirm | Invalidate booking + availability queries, navigate to F5 with PNR |

### API Integration
- `POST /bookings/{pnr}/pay` → `202 { status: PENDING }` — treat `202` as *accepted*, not *done*.
- `GET /bookings/{pnr}` / `GET /payments/{pnr}` for status (ownership-checked server-side → `404` renders the not-found page, not a retry loop).
- No client webhook endpoints; no client-side "success" events trusted.

---

## F5 — Tickets & Booking History

### Pages
| Route | Notes |
|---|---|
| `/bookings` | History, paginated (`?page&limit`, `X-Total-Count`) |
| `/bookings/[pnr]` | Detail: status timeline, passengers, fare, payment state |
| `/bookings/[pnr]/ticket` | E-ticket + signed QR (render + download) |
| `/bookings/[pnr]/cancel` | Cancellation with **refund preview** |
| `/bookings/[pnr]/reschedule` | New journey selection + fare-difference review |

### Components
| Component | Responsibility |
|---|---|
| `BookingCard` · `StatusBadge` | Status per state machine (`PENDING/CONFIRMED/CANCELLED/EXPIRED/COMPLETED`) with distinct, non-color-only styling |
| `Timeline` | Created → paid → confirmed → (cancelled/expired) with timestamps |
| `QrTicket` | Renders server-signed QR payload; download as PDF/PNG; **no client-side signing** |
| `RefundPreview` | Server-computed amounts (`BR-24…27`): fare refunded, fee, settlement ETA (5–7 business days) |
| `CancelDialog` · `RescheduleFlow` | Confirmations; `ILLEGAL_TRANSITION` → refresh status + explain current state |
| `PastBookingNotice` | Non-owning/orphaned access shows 404 → "not found" (Z1), never another user's data |

### State Management
| Concern | Choice |
|---|---|
| List | Server Component + `revalidate`; URL pagination |
| Detail | React Query keyed by PNR, `staleTime` short (status can change server-side) |
| Cancel/reschedule | Wizard local state; after success invalidate the booking query + list; refund row appears only after server confirms |
| Optimistic UI | **Not used** for cancel/reschedule/refund — state transitions are server-ordered (INV-B01); show pending spinner instead |

### API Integration
- `GET /bookings`, `GET /bookings/{pnr}`, `GET /bookings/{pnr}/ticket`.
- `POST /bookings/{pnr}/cancel` / `reschedule` — both **idempotent** with `Idempotency-Key`; retries reuse it.
- `404 BOOKING_NOT_FOUND` renders the not-found page (also the IDOR-safe response — Z1); `409 ILLEGAL_TRANSITION` → status refresh + explanation.
- Phase-6 backend enables refund execution; UI ships preview-first (preview comes with cancel).

---

## F6 — Admin Console

### Pages
| Route | Roles |
|---|---|
| `/admin/dashboard` | sales, occupancy, cancellations, channel split |
| `/admin/bookings` | search by PNR / name / payment ref |
| `/admin/bookings/[pnr]` | detail + **refund** action |
| `/admin/inventory/[scheduleId]` | capacity editor (version-guarded) |
| `/admin/fare-rules` (+ `new`/`[id]`) | CRUD |
| `/admin/trains` (+ `new`/`[id]`) | schedule management |
| `/admin/reports` | export triggers (CSV/PDF) |
| `/admin/audit-log` | append-only viewer with filters |

### Components
| Component | Responsibility |
|---|---|
| `AdminShell` · `RoleGate` | Separate layout group; server-side role check mirrored client-side for UX only |
| `MfaStepUp` (wraps actions) | Required before refund, fare/inventory edit, export, role change (A10) |
| `RefundDialog` | Amount, reason, caps; dual-approval state shown above threshold (Z4) |
| `InventoryEditor` | Editable `capacity` with `version` → `409` on stale write → reload + diff prompt (ADR-004 cold path) |
| `FareRuleForm` | Client mirror of DB checks: `adjustment ≥ 0`, percent 0–100 (P8) |
| `DataTable` · `ExportButton` · `AuditFilter` | Generic; export shows "preparing" then downloads; audit rows never editable/deletable in UI (INV-G03) |
| `PnrLookup` | Returns `404` for unauthorized reads — renders as "not found", never "forbidden" |

### State Management
| Concern | Choice |
|---|---|
| Tables | URL-synced: filters, sort, pagination (shareable, back-button correct) |
| Mutations | React Query mutations with explicit invalidation (dashboard, inventory, fare rules); **no optimistic writes** on money or capacity |
| Stale-version conflicts | Server `409` → refetch + banner with what changed |
| Exports | Job-style polling ("preparing → ready") with download link; never block the page |

### API Integration
- All `/admin/*` calls carry the same client; the adapter attaches step-up proof when the server demands it (`403` → prompt MFA → replay once).
- `PUT /admin/inventory/{scheduleId}` with `version`; `POST/PATCH/DELETE /admin/fare-rules`, `/admin/trains`; `POST /admin/bookings/{pnr}/refund` (**idempotent key required**); `GET /admin/reports/{name}/export` (streamed download, formula-safe server-side — Z11); `GET /admin/audit-log`.
- Every `403 FORBIDDEN` → MFA/role guidance, not a dead end; role changes elsewhere mean immediate re-login (session family revocation, A2).

---

## Cross-cutting standards

| Area | Standard |
|---|---|
| **Performance** | SSR first paint for search/results (TTFB ≤ 500 ms); seat map interactivity ≤ 100 ms per `concurrency.md` G3; no client-side waterfalls — parallel query prefetch on route entry |
| **Error handling** | One `ApiError` type; render by `code`; `details[]` → field errors; never surface raw `message` or HTTP internals |
| **Idempotency** | Key generated per *user intent*, reused across retries, cleared on success — same rule in F3, F4, F5, F6 |
| **Truth discipline** | Availability = hint · confirmation = webhook-derived · expiry = server `expiresAt` · prices = server-computed · QR signature = server |
| **Accessibility** | Keyboard-operable seat map (`role="grid"`, `aria-label` per seat: "Coach A, seat 12, available"), countdown announced politely, status changes via `aria-live`, color-independent status badges |
| **Security headers** | CSP without `unsafe-inline`, `Referrer-Policy: no-referrer` on booking routes (PNR leakage — Z2), `__Host-` refresh cookie read server-side only |
| **Testing** | Contract tests from the generated client (compile-time drift = ADR-007); Playwright for the checkout happy path + `409` conflict path; component tests for `Countdown`, `ApiErrorView`, `QrTicket` |

---

## Traceability

| Feature | Architecture | API contract | Backend phase |
|---|---|---|---|
| F0 Foundation | §2 container (Next.js SSR) | §1 conventions, §2 errors, §5 lifecycle | 1 |
| F1 Auth & Account | §1 exchange (JWT + RBAC) | §3.4 identity, §4 role matrix | 2 |
| F2 Search | §4 request flow | §3.1 search | 3 |
| F3 Checkout | §5 booking flow | §3.2 booking | 4 |
| F4 Payment | §6 payment flow | §3.3 payment, §3.2 `pay` | 5 |
| F5 Tickets & History | §6 refund sub-flow | §3.2 history/`ticket`/`cancel`/`reschedule` | 5–6 |
| F6 Admin | §1 actors (operator/admin/support) | §3.5 admin | 2, 3, 6 |
