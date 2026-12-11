# Security Review — Railway Ticket Booking System

| Field | Value |
|---|---|
| **Sources** | `architecture.md`, `database-design.md`, `concurrency.md`, `api-contract.md` (stand-in for `api/openapi.yaml` — ⏳ build artifact per ADR-007), `ADRs.md`, `domain-model.md` |
| **Focus** | AuthN · AuthZ · OWASP Top 10 · Payments · Booking abuse |
| **Format** | Each entry pairs a risk with its **mitigation only** |
| **Date** | 2026-12-11 |

> **Standing rule for this system:** correctness invariants (`INV-S01`, `INV-M02`, `INV-M03`) are database-enforced and out of scope here. This document covers *abuse* of the system by principals who are authenticated, semi-authenticated, or anonymous — the things a unique index does not defend against.

---

## 1. Authentication risks

| # | Risk | Mitigation |
|---|---|---|
| **A1** | Stolen access token is valid for up to 10 min with no denylist (ADR-006 revokes only the refresh row) | Keep the 10 min TTL; add a short `jti` denylist in Redis **for privilege changes only** (password reset, role change, MFA enrolment) — bounded size, expires with the token; on any such event force-refresh all sessions via `refresh_sessions.revoked_at` |
| **A2** | Refresh-token **rotation reuse**: a stolen cookie can be replayed until detected, silently keeping an attacker session alive | Enforce reuse detection on rotation: presenting a token already in the `replaced_by` chain ⇒ revoke the **entire session family** (`user_id` all live rows), alert, and force re-login. `refresh_sessions.replaced_by` already exists — wire the check into `/auth/refresh` |
| **A3** | `token_hash` / `password_hash` / `mfa_secret` stored as bare `text` — algorithm unspecified | Pin algorithms explicitly: **argon2id** (m=64MB, t=3, p=4) for passwords, **SHA-256 + server-side pepper** (or HMAC) for high-entropy refresh tokens, **encrypt `mfa_secret`** at rest with KMS/envelope key; never accept the default hash on verify |
| **A4** | Brute force on `/auth/login`, `/auth/refresh`, and OTP (register is OTP-verified) | Ship default limits **before** the pending rate-limit numbers land: per-IP **and** per-account token bucket (Redis, already the plan in `concurrency.md` §6.5) — e.g. 10 login/5 min per account, 5 OTP verify attempts then regenerate; exponential backoff, generic error text, count `429` as a security metric |
| **A5** | Account enumeration via differing register/login/forgot-password responses | Uniform responses ("if the account exists, you will receive…"); identical timing path; `400 VALIDATION_FAILED` only for shape errors, never for "unknown email" |
| **A6** | Soft-deleted users (`deleted_at`) retain live refresh sessions | Revoke on delete: `UPDATE refresh_sessions SET revoked_at = now() WHERE user_id = ? AND revoked_at IS NULL`; reject login for `deleted_at IS NOT NULL` in the same guard that checks `email_verified_at` |
| **A7** | Booking with an unverified contact — throwaway email/SMS enables multi-account abuse (feeds §5) | Require `email_verified_at IS NOT NULL` (or `phone_verified_at`) **before `POST /bookings`**, not before login; keep `uq_users_*_live` partial indexes as the one-live-identity-per-contact backstop |
| **A8** | JWT algorithm/key confusion; no key rotation story | Fix `alg` at verification (allowlist, reject `none`/asymmetric-to-HMAC downgrades), `kid` header + rotation window, keys from a secret manager — never env-literal in the image |
| **A9** | Refresh cookie flags incomplete (ADR-006 specifies `httpOnly; Secure; SameSite=Strict` but not path/host scoping) | Use `__Host-` prefix: `Path=/`, no `Domain`, `Secure`, `HttpOnly`, `SameSite=Strict`; regenerate the cookie value on login (no fixation); clear with the same attributes on `/auth/logout` |
| **A10** | MFA is login-only (ADR-006 / BR-33) — a stolen admin session performs high-value actions with no second factor | **Step-up MFA** (fresh TOTP or WebAuthn assertion) on: role/permission changes, `POST /admin/bookings/{pnr}/refund`, fare-rule and inventory edits, report exports; re-assert MFA freshness in the guard, not just at login |
| **A11** | `/payments/webhook` is outside JWT auth by design — signature scheme is still ⏳ (`api-contract.md` §6) | Land the scheme before launch: **HMAC over the raw body** with timestamp + nonce, constant-time compare, ±5 min window, replay cache on `event_id` *before* any state change, gateway IP allowlist as defence-in-depth, and preserve the raw body (NestJS body-parser must not JSON-parse before verification) |
| **A12** | OTP flows (register) abused for SMS/email flooding | Per-contact and per-IP OTP send limits, 6-digit code with 5-min TTL, constant-time compare, single-use with `attempt` counter, resend cooldown — cost cap on the notification providers |

---

## 2. Authorization risks

| # | Risk | Mitigation |
|---|---|---|
| **Z1** | **IDOR on `GET /bookings/{pnr}` / pay / cancel / reschedule** — ownership (`INV-G04`, `BR-31`) is application-enforced, i.e. "illegal but physically possible" (`database-design.md` §5.3) | Enforce ownership **in the repository query**: `WHERE pnr = ? AND user_id = ?`; 0 rows ⇒ `404 BOOKING_NOT_FOUND` (not `403`) so PNRs cannot be probed; add a dedicated invariant test asserting cross-user access returns 404 for every `/bookings/{pnr}/*` route |
| **Z2** | PNR doubles as a capability — leakable via URLs, referrers, notifications, support channels | Generate PNRs from ≥64 bits of CSPRNG entropy (base32, no `0/O/1/I`); never place PNR in query strings; `Referrer-Policy: no-referrer` on booking pages; treat PNR as a secret in logs (mask in `audit_logs`/notification payloads) |
| **Z3** | Mass assignment: `PATCH /users/me` escalating `role`, `mfa_enabled`, `email_verified_at` | Strip all privileged fields from the update DTO (allowlist `full_name`, `phone`, `notification_prefs` only); `role` changes only via `PATCH /admin/users/{id}` behind `RolesGuard` + step-up MFA (A10) + audit row |
| **Z4** | Role matrix grants `OPERATOR` **any-booking view + any-booking refund** — broadest fraud surface in the contract | Split the role: introduce `REFUND_APPROVER` (or dual control) for refunds above a value cap; scope operator search to their station/region where feasible; every refund row already carries `initiated_by` — enforce it server-side and alert on `initiated_by ≠ booking owner` for passengers |
| **Z5** | Orphaned bookings: `bookings.user_id ON DELETE SET NULL` leaves bookings with no owner — who may read them after account deletion? | Retention flow anonymises first (strip `booking_passengers` PII, keep financial rows); reads then require staff role + audit entry; never fall back to "anyone with the PNR" |
| **Z6** | Route-level guards only — object-level checks could be forgotten in new use cases | Guard chain `JwtAuthGuard → RolesGuard → ResourceOwnershipGuard` as a NestJS **pipe/guard convention**, and make `INV-G04` a required checklist item on every PR touching a controller (mirrors `INV-G01`/`INV-G02` enforcement style) |
| **Z7** | `/metrics`, `/health/live`, `/health/ready` exposed publicly → internal topology, pool saturation, `409` rates (attack telemetry for free) | Bind metrics to an internal listener / network policy; scrape via sidecar or private ingress; readiness may be public, liveness and metrics private |
| **Z8** | Audit log tamper resistance is privilege-based only (`REVOKE` on `app_role`) — owner/superuser can still rewrite history, and `before`/`after` JSON may hold PII or secrets | Hash-chain each row (`prev_hash` over canonical JSON) with a daily signed checkpoint exported to WORM storage; redact `password_hash`, `mfa_secret`, tokens, and passenger PII from `before`/`after` at write time; restrict `INSERT` to the app role so events cannot be injected by other DB roles |
| **Z9** | Module trust: ADR-001 forbids cross-module table reads, but nothing enforces it — a compromised/buggy `search` could write `payments` | Per-module DB roles with table-level `GRANT`s (search: `SELECT` only on schedules/seat_maps/seat_claims; booking: `INSERT` on bookings/seat_claims/outbox; retention: `DELETE` only, already planned) + keep the ESLint `import/no-restricted-paths` rule |
| **Z10** | Worker commands share the API image and (presumably) the same DB role — `outbox-relay` and `scheduler` need only narrow rights | Separate roles: `relay_role` (`UPDATE processed_at` on outbox only), `scheduler_role` (bookings/seat_claims/outbox), `retention_role` (scheduled purge) — least privilege survives the "one image, three commands" design |
| **Z11** | Admin CSV/PDF export (`/admin/reports/{name}/export`) — bulk PII exfiltration and CSV formula injection | Export behind MFA step-up + audit row with row count; prefix-escape cells starting with `= + - @` with `'`; cap rows and stream with `Content-Disposition: attachment`; watermark exports with the actor id |

---

## 3. OWASP Top 10 (2021) — risks & mitigations

| # | Category | Risk in this system | Mitigation |
|---|---|---|---|
| **A01** | **Broken Access Control** | IDOR on PNR routes (Z1), operator breadth (Z4), public metrics (Z7), route-guard-only checks (Z6) | Ownership predicate in SQL + 404-not-403; least-privilege roles (Z4, Z9, Z10); metrics internal (Z7); guard/pipe convention + PR checklist (Z6); deny-by-default: every route declares its guard, CI fails on unguarded controllers |
| **A02** | **Cryptographic Failures** | Unspecified hash algorithms (A3), plaintext `mfa_secret`, PII in `audit_logs.before/after` and `booking_passengers.id_doc_ref`, possible missing encryption at rest | Argon2id passwords, peppered token hashes, KMS-encrypted MFA secrets (A3); TLS 1.2+ everywhere incl. DB/Redis; disk/snapshot encryption; column-level encryption for `id_doc_ref`; redact audit payloads (Z8); log scrubbing of `Authorization`, cookies, PNR |
| **A03** | **Injection** | Admin/operator-supplied `full_name`, station names, fare-rule `conditions` JSON rendered in console and exports; raw SQL used for partial index and `ON CONFLICT` (ADR-009) | Parameterised queries only (Prisma/`$1` placeholders — never string-built SQL); output-encoding + CSP in the Next.js admin console; CSV formula neutralisation (Z11); validate `conditions` JSON against a schema before insert; strict DTO `@MaxLength` on all free-text fields |
| **A04** | **Insecure Design** | Rate-limit numbers and webhook scheme both ⏳ (`api-contract.md` §6); no per-user hold/booking ceilings; refund and cancellation flows have no abuse model | Ship **default** rate limits and velocity caps at launch (§4, §5) — "after load test" can tune, not invent; threat-model the five flows in this document as a standing artifact; abuse telemetry from day one (`seat_conflict_total`, 409 rate, refund counts) |
| **A05** | **Security Misconfiguration** | Cookie attributes incomplete (A9), public metrics (Z7), no security-header baseline, error `details` array could leak internals, DB role privileges partially specified | Header baseline: `Content-Security-Policy` (Next.js SSR — no `unsafe-inline`), `Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`/`frame-ancestors`; CORS allowlist (no `*` with credentials); `NODE_ENV=production` asserts; error envelopes return field rules only, never stack traces or SQLSTATE |
| **A06** | **Vulnerable & Outdated Components** | pnpm monorepo with NestJS/Next.js/Prisma — supply-chain and CVE exposure | `pnpm audit`/Dependabot in CI with fail-on-high; lockfile committed and verified (`--frozen-lockfile`); periodic `pnpm licenses` review; pin gateway SDK versions; SBOM per release |
| **A07** | **Identification & Authentication Failures** | Brute force (A4), enumeration (A5), no session invalidation on delete/password change (A6), rotation reuse (A2), no MFA step-up (A10) | Implement A2, A4, A5, A6, A10 as listed; invalidate **all** refresh sessions on password change/reset; bind refresh session to `ip`/`user_agent` *as a signal* (mismatch ⇒ re-auth, not hard block — mobile IPs change) |
| **A08** | **Software & Data Integrity Failures** | At-least-once outbox consumers (ADR-005) must dedupe; webhook replay; generated client/spec drift; unsigned CI artifacts | Consumers dedupe on `event_id` (`uq_outbox_event`, BR-30) — keep the DB unique as the arbiter; webhook replay cache + timestamp window (A11); verify `openapi.yaml` diff in PR (`api-contract.md` §5) and fail build on drift; sign releases/provenance (cosign/attestation) |
| **A09** | **Security Logging & Monitoring Failures** | `audit_logs` covers admin actions (BR-33) but no login failures, 401/403/409 spikes, OTP misuse, or webhook signature rejections are specified as security events | Add a `security_events` stream (or `action` namespace in `audit_logs`): failed logins, lockouts, role changes, refunds, webhook rejections, cross-user 404s; alert on: signature-failure spikes, `reconciliation_discrepancies_total > 0`, refund velocity, OTP resends; define retention (13 months, matching §6.4) and PII scrubbing |
| **A10** | **Server-Side Request Forgery** | Adapters call the payment gateway, notification providers, and the upstream timetable service — any config- or payload-influenced URL is an SSRF vector | Egress allowlist at the adapter port (only configured provider hosts); resolve-and-pin DNS (block link-local/metadata `169.254.169.254`, RFC1918); never accept a user-supplied callback/webhook URL; notification template variables are data, never URLs |

---

## 4. Payment risks

| # | Risk | Mitigation |
|---|---|---|
| **P1** | Forged webhook confirms a booking without money moving | Signature over raw body + timestamp + nonce, constant-time verify, replay cache on `event_id` **before** the transaction (A11); `INV-B03` stays: `CONFIRMED ⇒ verified gateway state only`; invalid signature ⇒ `401`, zero state change (already in `architecture.md` §6) |
| **P2** | **Refund-ceiling race**: `trg_refund_ceiling` does `SELECT sum(refunds)` then the row `INSERT` — two concurrent refunds under `READ COMMITTED` both read the same sum and both pass, breaking `INV-M02` | Serialize per payment: `SELECT … FROM payments WHERE id = ? FOR UPDATE` (lock order `payments → refunds` already matches §7.1) *or* `pg_advisory_xact_lock(hashtext(payment_id))` inside the refund transaction, before the insert; add a property test: N concurrent refunds ⇒ `Σ ≤ captured` (extend `database-design.md` §8.5) |
| **P3** | Amount/currency tampering — client-supplied price, or webhook event amount ≠ booked amount | Server computes the fare (pure function, `concurrency.md` §5.1 Phase 1) — **never** accept an amount from the client; webhook handler asserts `event.amount == payments.amount` and `event.currency == payments.currency`, else refuse, alert, and route to manual reconciliation; `INV-M04` (charged = displayed) as a test |
| **P4** | Double capture: a second `/pay` with a fresh `attempt` key charges twice | `attempt` is assigned **server-side**, one open payment per booking (`uq_payments_attempt`); cap attempts (e.g. 3/booking) ⇒ `409`; gateway idempotency key stays `pnr:attempt` (ADR-008) and is derived, never client-provided |
| **P5** | Client-side "payment succeeded" trusted anywhere | Already rejected by ADR-008/BR-19 — enforce by construction: no API path sets `CAPTURED`/`CONFIRMED` from a request body; only the verified-webhook adapter and the reconciliation job may write those transitions (code-owner rule on `payment` module) |
| **P6** | Lost webhook strands money or seat (RC-02/RC-07) | Keep reconciliation polling by `idempotency_key` (architecture §6) with `reconciliation_discrepancies_total` alerting (concurrency §9.1); late capture on `EXPIRED`/`CANCELLED` ⇒ auto-refund `RefundDue` (BR-15) — never manual-only |
| **P7** | Refund abuse: operator-initiated refunds as an embezzlement vector, or passenger refund-churning | Value caps + step-up MFA (A10) + dual approval above threshold (Z4); per-booking refund velocity alert; `initiated_by` mandatory and immutable; free-cancellation window per fare type so cancel→rebook cycles don't become a refund machine |
| **P8** | `fare_rules.adjustment` abused — negative `ABSOLUTE` or >100 `PERCENT` ⇒ free tickets | `CHECK` constraints: `adjustment >= 0`; `PERCENT` ⇒ `adjustment BETWEEN 0 AND 100`; fare-rule writes behind step-up MFA + audit (BR-33) + same-day diff report; fare engine clamps computed fare at `>= 0` |
| **P9** | Reschedule repricing downward (fare drops between book and reschedule) | Fare difference computed **server-side against the original `fare_amount`**, `max(0, new − old)`; never a negative "refund" through reschedule; new fare locked at request time inside the booking transaction (`bookings → payments` lock order) |
| **P10** | Card data or secrets leaking into logs, outbox payloads, or audit rows | Gateway tokenization only — **no PAN/CVC anywhere** (PCI DSS scope = SAQ-A: redirect/Hosted Fields); `payments.method` stores a brand/token reference only; scrub `Authorization`, webhook bodies, and gateway refs from logs; assert with a log-scanning test in CI |
| **P11** | `IDEMPOTENCY_KEY_REUSED` (same key, different payload) not honoured ⇒ replay returns a *different* booking's response | Store a request-payload hash with the idempotency record; key mismatch ⇒ `409 IDEMPOTENCY_KEY_REUSED`, no state change; scope keys per user (see B5) so one client cannot probe another's stored response |
| **P12** | Webhook endpoint abused as an unauthenticated load amplifier | Separate rate limit (per source IP + signature-failure budget), cheap rejection before any DB work, `200` fast + async apply, and circuit-break on provider outage (already: breaker in `concurrency.md` §6.3) |

---

## 5. Booking abuse risks

| # | Risk | Mitigation |
|---|---|---|
| **B1** | **Seat hoarding**: many `PENDING` bookings per account hold seats for the full 600 s (insert-only hot path makes this cheap) | Enforce per-user ceilings *outside* the hot path: max concurrent `PENDING` bookings per user (e.g. 3) checked in Phase 1 as a cheap indexed read on `ix_bookings_user` + Redis counter for pre-filtering; raise the ceiling only after `CONFIRMED`; require verified contact (A7) to book at all |
| **B2** | Multi-account hoarding / scalping across throwaway identities | One live identity per email/phone (already enforced by `uq_users_*_live`); verified contact required (A7); device/IP velocity signals on register→book→abandon patterns; progressive friction (CAPTCHA) when an IP/account crosses thresholds; alert on bookings-per-identity spike |
| **B3** | Bot sniping during flash sales (10k concurrent users is the stated target) | Per-IP + per-account token buckets on `POST /bookings` (ship defaults now — A4); bot challenge on anomalous 409 loops; keep `409` telemetry **per seat** (concurrency §8.4) as the attack signal; consider a purchase-limit per schedule per account for launches, honoured as a Phase-1 pre-check (never as a lock) |
| **B4** | **Soft-hold poisoning**: `concurrency.md` §7.1 shows a Redis `hold:{seat}` written at seat-*selection* time, before `POST /bookings` — an unauthenticated client could hold seats it never books, griefing checkout for everyone | Make holds **server-issued and ownership-scoped**: only an authenticated session's own booking writes `hold:{schedule}:{date}:{seat}` with the booking id as value; on select, honour a hold only if it belongs to the caller or has expired; cap holds per session; keep TTL ≤ 600 s; DB remains authoritative (ADR-002) so the worst case stays "one wasted checkout attempt" |
| **B5** | **Client-controlled `Idempotency-Key`** stored in `bookings.idempotency_key` — unbounded cardinality (DB/index growth) and cross-user replay probing | Validate: 16–128 chars, charset allowlist; **namespace the unique index on `(user_id, idempotency_key)`** so another user's key can never collide with (or replay) your stored response; treat key as per-user secret in logs |
| **B6** | PNR scraping / booking enumeration via `GET /bookings/{pnr}` | Ownership predicate + 404 (Z1); ≥64-bit PNR entropy (Z2); rate limit PNR lookups harder than general reads (e.g. 10/min/IP); alert on distributed 404 patterns |
| **B7** | Cancel→rebook cycles to manipulate availability, test prices, or churn refunds | Per-booking transition rate limit (e.g. ≤3 cancels/reschedules per booking, then `429` + review); cancellation fee windows per fare type; count `ILLEGAL_TRANSITION` and cancel-rate per user as abuse metrics |
| **B8** | Payment-test / card-testing via repeated `POST /bookings/{pnr}/pay` | Cap `payments.attempt` per booking (P4); velocity limit `/pay` per user/IP; step-up verification (3DS via gateway) on anomaly; circuit-break bookings from an account with >N failed payments |
| **B9** | Search/availability endpoints as a DoS and cache-poisoning vector (`POST /search` public, 60 s cache; typeahead) | Strict DTO bounds: station codes from a fixed vocabulary, date range ≤ 60 days, flex ≤ ±3 days, `limit` capped (≤100 for pagination too); hash cache keys (already `search:{sha}`) so attacker input can't fragment Redis; per-IP rate limit; negative-cache short TTL; read-through degrades safely (ADR-011) |
| **B10** | Redis memory exhaustion via unbounded keys (`idem:*`, `hold:*`, `avail:*`, rate-limit buckets) | Key-shape allowlist with TTL on **every** write (all listed already carry TTLs — enforce as a lint/contract test); `maxmemory-policy noeviction` for correctness-irrelevant namespaces only, with alerting; bound `idem` key length (B5) |
| **B11** | Denial via connection starvation — attackers driving `409` storms or slow bookings to exhaust the pool | Already designed (`concurrency.md` §6.5): keep pool admission control + fast `503` + `Retry-After`, never server-side retry of `23505`; add per-account admission so one client can't consume the pool; load-shed non-critical work first (§6.5.3) |
| **B12** | Expiry-boundary gaming: booking at `expires_at` to catch released seats, or hammering the scheduler window | Expiry is DB-clock driven (RC-12) and `SKIP LOCKED` (RC-03) — no gaming vector; keep the hold/pre-check ceilings (B1) as the control; treat a seat's `409` loop as an anomaly signal rather than a queue (BR-18 stands) |
| **B13** | PII abuse through passenger fields — `full_name`/`id_doc_ref` rendered in admin console or exports (stored XSS, formula injection) | Output-encoding + CSP (A03/Z11), CSV neutralisation, `@MaxLength` on DTOs, and strip control characters at validation; never echo raw passenger data into notification bodies without templated escaping |

---

## 6. Priority backlog (mitigations only)

| Priority | Items | Rationale |
|---|---|---|
| **P0 — before launch** | A2, A4, A7, A11 · Z1, Z3, Z7 · P1, P2, P3, P4 · B1, B4, B5 | Unauthenticated money/auth paths and object-level access; P2 is a genuine invariant race (`INV-M02`) |
| **P1 — first sprint** | A3, A6, A10 · Z4, Z6, Z9, Z10 · P5, P7, P8, P11 · B2, B6, B9 | Privilege breadth, fare integrity, abuse ceilings — all cheap to add while DTOs are still being written |
| **P2 — hardening** | A1, A5, A8, A9, A12 · Z2, Z5, Z8, Z11 · A02…A10 residual items · P6, P9, P10, P12 · B3, B7, B8, B10–B13 | Defence-in-depth, supply chain, telemetry — schedule with the rate-limit tuning the contract defers to load testing |

> **Sequencing note:** `api-contract.md` §6 defers rate-limit numbers to post-load-test. Ship *conservative defaults* now (they are mitigations A4/B3/B9) and tune later — a missing limit is not a tuning problem.

---

## Traceability

| This document | Sources |
|---|---|
| §1 Authentication | ADR-006, ADR-008 · `database-design.md` §3.2 (`users`, `refresh_sessions`) · `api-contract.md` §3.4 |
| §2 Authorization | BR-31, BR-33, INV-G03, INV-G04 · `database-design.md` §5.2–5.3 · `api-contract.md` §4 |
| §3 OWASP Top 10 | ADR-001, ADR-005, ADR-007, ADR-009, ADR-011 · `api-contract.md` §1, §6 |
| §4 Payments | BR-15, BR-19, INV-M02, INV-M03, INV-M04 · ADR-008 · `architecture.md` §6 · `database-design.md` §3.5, §7.2 |
| §5 Booking abuse | BR-17, BR-18, INV-S01, INV-G05 · ADR-002, ADR-011 · `concurrency.md` §5.1, §6.5, §7.1, §8.4 |
