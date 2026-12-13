# @rail/api-v2

Express + TypeScript + **MongoDB Native Driver** (no Mongoose). Clean Architecture with manual dependency injection.

> **Why a new directory:** `apps/api` holds the retired NestJS/Prisma/Redis implementation and stays untouched as a reference (its integration suite gets ported, per `docs/mvp-scope.md` §6). At cutover: delete `apps/api`, rename this to `apps/api`.

## Layout

```
src/
  main.ts              bootstrap: env → container → connect → indexes → listen
  app.ts               express app factory (receives deps — no globals)
  container.ts         composition root: the only file that knows concrete types
  config/env.ts        Zod-validated environment
  shared/
    kernel/errors.ts   AppError + factories (the only errors routes throw)
    http/              envelope · correlation · validate (Zod) · rbac · error-handler
    db/mongo.ts        client lifecycle + withTransaction (needs a replica set)
    db/indexes.ts      idempotent index creation — includes uq_active_seat_claim (INV-1)
  modules/
    health/            /api/health · /api/ready
    auth/session.ts    SessionVerifier port + temporary dev verifier
  types/express.d.ts   Request augmentation (id, user, valid)
test/
  unit/ · integration/
```

**Rules of the house:** routes are thin → services hold transactions → repositories own the driver. Dependencies flow inward via function arguments; `container.ts` is the only place a concrete class is constructed.

## Commands

```bash
pnpm install
pnpm dev        # tsx watch
pnpm test       # vitest (unit + integration)
pnpm typecheck
pnpm build      # tsc → dist/
```

Copy `.env.example` → `.env`. **`MONGODB_URI` must point at a replica set** — transactions fail on a standalone instance.

## Status

| Piece | State |
|---|---|
| Bootstrap, DI, envelope, validation, RBAC, correlation, health | ✅ scaffolded, tested |
| Auth | ⚠️ `DevHeaderSessionVerifier` reads `x-dev-user` and **returns null in production** (fail-closed). Replace with the Better Auth adapter. |
| Search / Booking / Payment / Email / Admin | ⏳ next — see `api/openapi.v2.yaml` |
