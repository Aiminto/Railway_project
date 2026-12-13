# PROJECT_CONTEXT.md — Railway Ticket Booking System

| Field | Value |
|---|---|
| **Status** | Living document · v1.0 · 2026-12-11 |
| **Role** | **Single source of truth for stack, roles, and scope.** Where other docs disagree with this file, this file wins — and the divergence must be flagged, not silently inherited. |
| **Scope** | MVP only |

---

## 1. What we're building

A digital railway ticketing platform: passengers search trains, pick seats, pay, and receive a ticket by email — in under two minutes. Operators manage schedules and inventory. The core guarantee: **a seat is never sold twice**, enforced by the database, not application logic.

## 2. Tech stack

| Layer | Choice |
|---|---|
| Frontend | **React** + **TypeScript** · **Tailwind CSS** + **Shadcn/ui** |
| Backend | **Express** + **TypeScript** (REST API) |
| Database | **MongoDB** via **Native Driver** (no ORM/ODM) |
| Auth | **Better Auth** (sessions, OTP, roles) |
| Email | Transactional provider via outbox queue (pending provider decision) |
| Payments | Single provider behind an adapter interface (pending decision) |
| Monorepo | `apps/web` (frontend) + `apps/api` (backend) |

**Deployment — two separate services:**

```
Browser ──▶ Vercel  (React SPA / static + edge)
              │
              ▼ HTTPS
           Railway (Express API + cron/worker)
              │
              ▼
           MongoDB (Atlas or Railway-managed)
```

- **Frontend → Vercel.** Backend → **Railway.** Different platforms: no shared runtime, no shared process — all integration over HTTP with explicit CORS and cookie settings.
- Background work (email dispatch, hold expiry) runs as a **Railway worker/cron**, not in-process timers.

## 3. Roles

| Role | Access |
|---|---|
| **Passenger** | Search, book, pay, view own bookings, manage profile |
| **Operator** | All passenger rights + manage trains/schedules, seat inventory, booking lookup, audit trail |
| **Admin** | All operator rights + user/role management, configuration |

- Authorization is role-based; **MFA is mandatory for Operator and Admin.**
- Ownership rule: a passenger can only read their own bookings — cross-account access returns **404, never 403**.

## 4. MVP scope

| # | Feature | Notes |
|---|---|---|
| 1 | **Authentication** | Register/login (email + OTP), sessions, RBAC, MFA for privileged roles |
| 2 | **Train Search** | Origin / destination / date; real-time seat availability; flat fare shown before payment |
| 3 | **Booking** | Seat selection, short hold window, unique PNR, idempotent, atomic |
| 4 | **Payment** | Single provider; booking confirms **only** on a verified webhook — never on a client report |
| 5 | **Email Confirmation** | Outbox-driven confirmation email with ticket details |

Also in scope (supporting): operator management of schedules/inventory, audit log.

## 5. Explicitly excluded

**Refunds · Cancellation · Waitlist · Seat classes**

Consequences: one flat fare (no class/fare-type dimension), booking states are `PENDING → CONFIRMED → COMPLETED` plus `EXPIRED` — there is no `CANCELLED`. Adding any excluded item requires a scope re-baseline, not a hotfix.

## 6. Non-negotiable invariants

1. **No double booking** — unique index on active seat claims per `(schedule, date, carriage, seat)`. Concurrent conflict → `409`, never queued, never partially applied.
2. **One transaction, one truth** — booking + seat claims + outbox message commit together or not at all.
3. **Idempotency** — every write (booking, payment, email dispatch) is safe to retry; the same key never produces a second effect.
4. **Money as integer minor units** — no floating-point arithmetic anywhere.
5. **Hold expiry** — unpaid holds lapse automatically; expired seats return to inventory without manual intervention.
6. **Fail closed** — unknown/missing role ⇒ denied; no default-allow paths.

## 7. Working agreements

- Docs live in `docs/`; requirements baseline is `docs/prd.md`.
- New decisions → an architecture decision record, never an inline contradiction of an accepted one.
- API contract is authored first (`api/openapi.yaml`); drift fails CI.

## 8. Known divergence from existing docs ⚠️

The `docs/` set was written against a **different stack** (Next.js on Vercel, PostgreSQL + Prisma, Stripe/Resend) and an earlier, broader scope. This file defines the **actual** stack and MVP. Divergences to reconcile — flag, don't inherit:

| Area | Docs say | This file says |
|---|---|---|
| Backend | Next.js route handlers on Vercel | **Express on Railway** |
| Database | PostgreSQL + Prisma, SQL constraints | **MongoDB Native Driver** — the double-booking guarantee must be re-expressed (unique index + transaction/`withTransaction`) |
| Frontend | Next.js SSR | **React SPA on Vercel** |
| Auth | Hand-rolled JWT + refresh cookies | **Better Auth** |
| Email/payment | Resend / Stripe named | Provider pending — behind ports |
| Scope | `prd.md` includes cancellation/refunds | **Excluded (§5)** |

Affected: `docs/mvp-scope.md`, `docs/architecture*.md`, `docs/database-design.md`, `docs/data-concurrency.md`, `docs/concurrency.md`, `docs/api-contract.md`, `docs/sprint-plan.md`.
