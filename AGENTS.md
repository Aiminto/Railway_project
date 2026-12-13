# AGENTS.md

## Read first

`PROJECT_CONTEXT.md` is the declared source of truth for **stack and scope** — where any other doc disagrees, it wins, and the divergence must be **flagged, not silently inherited** (its §8 lists known conflicts). Most of `docs/` was written against a superseded stack; treat it as design history, not current truth.

- Index and rules → `docs/README.md` (notably: **never contradict an accepted ADR without a superseding ADR**).
- Decisions → `docs/ADRs.md`. Requirements → `docs/prd.md`. Plan → `docs/sprint-plan.md` + `docs/milestones.md`.
- `PRD.md` at the root is the older baseline; `docs/prd.md` is current.

## Two backends coexist — this is the #1 thing to get right

| Dir | Stack | Status |
|---|---|---|
| `apps/api-v2` | Express + TypeScript + **MongoDB native driver** (no Mongoose) | **Active.** Extend this. |
| `apps/api` | NestJS + Prisma + PostgreSQL + Redis | **Retired.** Reference only — do not add features. Its integration suite gets ported before deletion. |

- **Root `package.json` scripts point at the retired app** (`--filter @rail/api`). `pnpm test` at the root runs the *old* Jest suite, not the active one.
- There is **no root script for `@rail/api-v2`** — run its commands from inside `apps/api-v2`.
- **`apps/web` exists** (React SPA, mock-first data layer) — run its commands from inside `apps/web` (`pnpm dev` → :5173, `pnpm typecheck`, `pnpm build`). It defaults to fixture data (`VITE_API_MODE=mock`, see `apps/web/.env.example`) because `api-v2` implements only health + auth routes today; `VITE_API_MODE=http` points it at the real contract endpoints.
- `packages/` does not exist yet, though `pnpm-workspace.yaml` globs it.

## Commands

```bash
pnpm install                      # required first — node_modules is not committed

# active backend (run from apps/api-v2)
pnpm dev        # tsx watch
pnpm test       # vitest — unit + integration, hermetic (no external services)
pnpm typecheck  # tsc --noEmit
pnpm build      # tsc → dist/

# retired backend (root scripts delegate here)
pnpm build | pnpm test | pnpm test:unit | pnpm test:integration | pnpm generate | pnpm migrate
```

- **No lint, no formatter, no CI, no pre-commit hooks** exist anywhere. Nothing runs automatically — you must run `typecheck` and `test` yourself before claiming work is done.
- `pnpm typecheck` only exists in `api-v2`. `apps/api` typechecks via its `build` script.

## api-v2 architecture (not obvious from filenames)

- `src/container.ts` is the **composition root — the only file that may construct a concrete class.** Dependencies flow inward as function arguments; `app.ts` receives them and has no globals.
- Routes stay thin → services own transactions → repositories own the driver. `src/shared/kernel/errors.ts` defines the only error type routes throw; `src/shared/http/*` provides envelope, correlation, Zod validation, RBAC, error handler.
- **MongoDB must be a replica set.** `withTransaction` (`src/shared/db/mongo.ts`) fails on a standalone instance.
- Indexes are created **idempotently at boot** in `src/shared/db/indexes.ts`, including `uq_active_seat_claim` — the no-double-booking guarantee (INV-1). Don't hand-create it elsewhere.
- **Auth is a fail-closed dev stub.** `DevHeaderSessionVerifier` reads `x-dev-user` and returns `null` in production. It is not real auth — do not treat a passing test as proof of authentication.
- Two `.env.example` files: root (old Postgres/Redis stack) and `apps/api-v2/.env.example`. They are not interchangeable. Copy the one for the app you are in.

## Testing quirks

- **api-v2 tests are hermetic** — the integration suite injects a `ping` stub, so no database is needed. Run freely.
- **`apps/api` integration tests self-skip** without `TEST_DATABASE_URL` (`describe.skip`), so they pass green while never having run. There is no CI to un-skip them.
- That suite **runs destructive `DELETE FROM`** against `seat_claims`, `bookings`, `schedules`, etc. Point `TEST_DATABASE_URL` only at a disposable test database — there is no guard preventing a production target.
- It is the regression net for the no-double-booking guarantee (V1 race, V9 idempotency, RC-03 expiry): **port it, never discard it.**

## Non-negotiables

- **One `ACTIVE` seat claim per `(schedule, date, carriage, seat)`** — enforced by a unique index, never by application logic. Concurrent conflict → `409`, never queued, never partially applied.
- Booking writes (`bookings → seat_claims → outbox`) commit in **one transaction or not at all**; no network I/O inside it.
- Money is **integer minor units**; the server computes every amount. Cross-account reads return **404, never 403**.
- Unknown/missing role ⇒ **denied** (fail-closed). No default-allow paths.
- Excluded from scope: refunds, cancellation, waitlist, seat classes. Adding one requires a scope re-baseline, not a hotfix.

## Planning docs

- **Q6** (`MAX_SEATS_PER_BOOKING`) dependent work is marked **⏳ provisional** — schedulable, not startable, until `prd.md` §8 records the decision. Register: `docs/sprint-plan.md` §7.1. *(**Q1** seed-vs-tooling was resolved 2026-12-12 toward operator tooling — its markers are cleared, and the S3 seed script is a dev/test fixture, not the data strategy. **US-H1 stays P0 and launch-blocking; it is not dropped to Phase 2.**)*
- Validators referenced in older notes (`check_prd.py`, `check_sprint.py`) are **not in the repo**; `check_sprint.py` is also stale (hardcoded to a retired 100-task plan).
