# Project Structure

```tree
module-56-Rail/
│
├── apps/
│   ├── web/                                    # Next.js 15 · App Router · Tailwind
│   │   ├── public/
│   │   │   └── icons/
│   │   ├── src/
│   │   │   ├── app/
│   │   │   │   ├── (marketing)/
│   │   │   │   │   ├── layout.tsx
│   │   │   │   │   └── page.tsx
│   │   │   │   ├── (auth)/
│   │   │   │   │   ├── layout.tsx
│   │   │   │   │   ├── login/page.tsx
│   │   │   │   │   └── register/page.tsx
│   │   │   │   ├── (app)/
│   │   │   │   │   ├── layout.tsx
│   │   │   │   │   ├── search/page.tsx
│   │   │   │   │   ├── trains/[scheduleId]/
│   │   │   │   │   │   ├── page.tsx              # seat map + availability
│   │   │   │   │   │   └── loading.tsx
│   │   │   │   │   ├── checkout/[pnr]/
│   │   │   │   │   │   └── page.tsx              # 600s countdown, BR-06
│   │   │   │   │   ├── bookings/
│   │   │   │   │   │   ├── page.tsx              # history
│   │   │   │   │   │   └── [pnr]/
│   │   │   │   │   │       ├── page.tsx
│   │   │   │   │   │       ├── ticket/page.tsx
│   │   │   │   │   │       ├── cancel/page.tsx   # shows refund quote first
│   │   │   │   │   │       └── reschedule/page.tsx
│   │   │   │   │   ├── refunds/page.tsx
│   │   │   │   │   └── account/
│   │   │   │   │       ├── page.tsx
│   │   │   │   │       ├── saved-passengers/page.tsx
│   │   │   │   │       └── notifications/page.tsx
│   │   │   │   ├── (admin)/
│   │   │   │   │   ├── layout.tsx                # MFA gate, ADR-006
│   │   │   │   │   ├── dashboard/page.tsx
│   │   │   │   │   ├── bookings/page.tsx
│   │   │   │   │   ├── inventory/page.tsx
│   │   │   │   │   ├── fares/page.tsx
│   │   │   │   │   ├── reports/page.tsx
│   │   │   │   │   └── audit/page.tsx
│   │   │   │   ├── api/
│   │   │   │   │   ├── auth/refresh/route.ts     # httpOnly cookie bridge
│   │   │   │   │   └── revalidate/route.ts
│   │   │   │   ├── error.tsx
│   │   │   │   ├── not-found.tsx
│   │   │   │   └── layout.tsx
│   │   │   ├── components/
│   │   │   │   ├── ui/                           # WCAG 2.1 AA primitives
│   │   │   │   ├── search/
│   │   │   │   ├── seat-map/
│   │   │   │   ├── booking/
│   │   │   │   ├── payment/
│   │   │   │   ├── ticket/
│   │   │   │   └── admin/
│   │   │   ├── features/                         # feature-sliced state + server actions
│   │   │   │   ├── search/
│   │   │   │   ├── checkout/
│   │   │   │   ├── booking/
│   │   │   │   └── account/
│   │   │   ├── lib/
│   │   │   │   ├── api/                          # thin wrapper over packages/contracts
│   │   │   │   ├── auth/
│   │   │   │   ├── money.ts                      # minor-unit formatting ONLY
│   │   │   │   ├── date.ts                       # local station date handling
│   │   │   │   └── telemetry.ts
│   │   │   ├── styles/globals.css
│   │   │   └── middleware.ts                     # guard (app) and (admin)
│   │   ├── tests/
│   │   │   ├── unit/
│   │   │   └── e2e/
│   │   ├── next.config.ts                        # standalone output
│   │   ├── tailwind.config.ts
│   │   └── package.json
│   │
│   └── api/                                      # NestJS 11 · ONE image, THREE commands
│       ├── src/
│       │   ├── main.ts                           # cmd: api          (HTTP)
│       │   ├── relay.ts                          # cmd: outbox-relay (N replicas)
│       │   ├── scheduler.ts                      # cmd: scheduler     (1 instance)
│       │   ├── app.module.ts
│       │   ├── modules/
│       │   │   │
│       │   │   ├── identity/                     # Auth · Users
│       │   │   │   ├── domain/
│       │   │   │   │   ├── user.ts
│       │   │   │   │   ├── refresh-session.ts
│       │   │   │   │   ├── user-role.ts
│       │   │   │   │   └── ports.ts
│       │   │   │   ├── application/
│       │   │   │   │   ├── register.ts
│       │   │   │   │   ├── login.ts
│       │   │   │   │   ├── refresh-token.ts
│       │   │   │   │   └── update-profile.ts
│       │   │   │   ├── infrastructure/
│       │   │   │   │   ├── user.repository.prisma.ts
│       │   │   │   │   ├── refresh-session.repository.prisma.ts
│       │   │   │   │   ├── password-hash.argon.ts
│       │   │   │   │   └── otp.repository.redis.ts
│       │   │   │   └── interface/
│       │   │   │       ├── auth.controller.ts
│       │   │   │       ├── users.controller.ts
│       │   │   │       ├── guards/jwt-auth.guard.ts
│       │   │   │       ├── guards/roles.guard.ts
│       │   │   │       └── http-dto/
│       │   │   │
│       │   │   ├── schedule/                     # Stations · Trains · anti-corruption layer
│       │   │   │   ├── domain/
│       │   │   │   │   ├── schedule.ts
│       │   │   │   │   ├── station.ts
│       │   │   │   │   └── journey-date.ts       # local date VO
│       │   │   │   ├── application/
│       │   │   │   │   ├── list-stations.ts
│       │   │   │   │   ├── get-schedule.ts
│       │   │   │   │   └── sync-timetable.ts
│       │   │   │   ├── infrastructure/
│       │   │   │   │   ├── schedule.repository.prisma.ts
│       │   │   │   │   └── upstream/timetable.client.ts   # no raw upstream DTO leaks
│       │   │   │   └── interface/
│       │   │   │       ├── stations.controller.ts
│       │   │   │       ├── trains.controller.ts
│       │   │   │       └── schedules.controller.ts
│       │   │   │
│       │   │   ├── inventory/                    # seat maps · capacity · claims
│       │   │   │   ├── domain/
│       │   │   │   │   ├── seat-map.ts
│       │   │   │   │   ├── seat-ref.ts
│       │   │   │   │   ├── capacity.ts
│       │   │   │   │   └── ports.ts              # SeatClaimWriter, AvailabilityReader
│       │   │   │   ├── application/
│       │   │   │   │   ├── claim-seat.ts
│       │   │   │   │   ├── release-seat.ts
│       │   │   │   │   ├── read-availability.ts
│       │   │   │   │   └── adjust-capacity.ts    # COLD PATH ONLY
│       │   │   │   ├── infrastructure/
│       │   │   │   │   ├── seat-claim.repository.prisma.ts
│       │   │   │   │   ├── availability.cache.redis.ts
│       │   │   │   │   └── availability.view.sql.ts
│       │   │   │   └── interface/
│       │   │   │       ├── availability.controller.ts
│       │   │   │       ├── seat-map.controller.ts
│       │   │   │       └── admin/inventory.controller.ts
│       │   │   │
│       │   │   ├── search/
│       │   │   │   ├── domain/
│       │   │   │   │   ├── search-query.ts
│       │   │   │   │   └── journey.ts
│       │   │   │   ├── application/
│       │   │   │   │   ├── search-journeys.ts
│       │   │   │   │   └── suggest.ts
│       │   │   │   ├── infrastructure/
│       │   │   │   │   ├── search.cache.redis.ts
│       │   │   │   │   └── journey.query.ts
│       │   │   │   └── interface/search.controller.ts
│       │   │   │
│       │   │   ├── booking/                      # ◀ CANONICAL 4-LAYER SHAPE
│       │   │   │   ├── domain/                   #    no framework · no I/O
│       │   │   │   │   ├── booking.ts            #    aggregate root + state machine
│       │   │   │   │   ├── seat-claim.ts
│       │   │   │   │   ├── booking-status.ts
│       │   │   │   │   ├── pnr.ts
│       │   │   │   │   ├── money.ts
│       │   │   │   │   ├── events.ts             #    BookingCreated/Confirmed/Cancelled
│       │   │   │   │   └── ports.ts              #    BookingRepository, Clock
│       │   │   │   ├── application/              #    one file = one use case = one tx
│       │   │   │   │   ├── book-seat.ts
│       │   │   │   │   ├── cancel-booking.ts
│       │   │   │   │   ├── quote-cancellation.ts
│       │   │   │   │   ├── reschedule-booking.ts
│       │   │   │   │   ├── expire-bookings.ts    #    scheduler handler
│       │   │   │   │   └── dto/
│       │   │   │   ├── infrastructure/           #    implements domain ports
│       │   │   │   │   ├── booking.repository.prisma.ts
│       │   │   │   │   ├── seat-claim.repository.prisma.ts
│       │   │   │   │   ├── hold.cache.redis.ts
│       │   │   │   │   └── idempotency.redis.ts
│       │   │   │   └── interface/                #    delivery mechanism
│       │   │   │       ├── booking.controller.ts
│       │   │   │       ├── cancellation-quote.controller.ts
│       │   │   │       ├── http-dto/             #    → feeds OpenAPI (ADR-007)
│       │   │   │       ├── presenters/booking.presenter.ts
│       │   │   │       └── errors/booking.error-mapper.ts   # 409 mapping
│       │   │   │
│       │   │   ├── ticketing/                    # same 4-layer shape as booking/
│       │   │   │   ├── domain/
│       │   │   │   │   ├── ticket.ts
│       │   │   │   │   ├── qr-payload.ts         #    signed + expiring (BR-29)
│       │   │   │   │   └── ports.ts
│       │   │   │   ├── application/
│       │   │   │   │   ├── issue-ticket.ts
│       │   │   │   │   └── get-ticket.ts
│       │   │   │   ├── infrastructure/
│       │   │   │   │   ├── qr-signer.eddsa.ts
│       │   │   │   │   └── wallet-pass.apple.ts
│       │   │   │   └── interface/
│       │   │   │       └── ticket.controller.ts
│       │   │   │
│       │   │   ├── payment/                      # Payment · Refund
│       │   │   │   ├── domain/
│       │   │   │   │   ├── payment.ts
│       │   │   │   │   ├── refund.ts
│       │   │   │   │   └── ports.ts              #    PaymentGateway PORT (ADR-008)
│       │   │   │   ├── application/
│       │   │   │   │   ├── initiate-payment.ts
│       │   │   │   │   ├── confirm-payment.ts    #    webhook → CONFIRMED
│       │   │   │   │   ├── reject-late-payment.ts#    BR-15 auto-refund
│       │   │   │   │   ├── start-refund.ts
│       │   │   │   │   └── reconcile-payments.ts #    scheduler handler
│       │   │   │   ├── infrastructure/
│       │   │   │   │   ├── gateways/
│       │   │   │   │   │   ├── gateway.factory.ts
│       │   │   │   │   │   └── stripe.adapter.ts
│       │   │   │   │   └── webhook.signature.ts
│       │   │   │   └── interface/
│       │   │   │       ├── payment.controller.ts
│       │   │   │       ├── webhook.controller.ts
│       │   │   │       └── refund.controller.ts
│       │   │   │
│       │   │   ├── notification/                 # pure outbox consumer, idempotent
│       │   │   │   ├── domain/notification.ts
│       │   │   │   ├── application/
│       │   │   │   │   ├── send-booking-confirmed.ts
│       │   │   │   │   ├── send-reminders.ts
│       │   │   │   │   └── send-disruption-alert.ts
│       │   │   │   ├── infrastructure/
│       │   │   │   │   ├── providers/email.postmark.ts
│       │   │   │   │   ├── providers/sms.twilio.ts
│       │   │   │   │   └── providers/push.apns.ts
│       │   │   │   └── interface/consumers/
│       │   │   │       └── notification.consumer.ts
│       │   │   │
│       │   │   ├── reporting/
│       │   │   │   ├── domain/metrics.ts
│       │   │   │   ├── application/
│       │   │   │   │   ├── dashboard.ts
│       │   │   │   │   ├── export-report.ts
│       │   │   │   │   └── reconcile-ledger.ts
│       │   │   │   ├── infrastructure/
│       │   │   │   │   └── read-replica.query.ts
│       │   │   │   └── interface/
│       │   │   │       ├── admin/dashboard.controller.ts
│       │   │   │       ├── admin/reports.controller.ts
│       │   │   │       └── admin/audit.controller.ts
│       │   │   │
│       │   │   └── outbox/                       # ADR-005 — same-tx event relay
│       │   │       ├── domain/outbox-message.ts
│       │   │       ├── application/
│       │   │       │   ├── publish.ts
│       │   │       │   └── relay-batch.ts
│       │   │       ├── infrastructure/postgres.poller.ts   # FOR UPDATE SKIP LOCKED
│       │   │       └── interface/consumers/
│       │   │           ├── search-invalidation.consumer.ts
│       │   │           ├── reporting.consumer.ts
│       │   │           └── ticketing.consumer.ts
│       │   │
│       │   └── shared/                          # importable by every module
│       │       ├── kernel/
│       │       │   ├── result.ts
│       │       │   ├── domain-event.ts
│       │       │   ├── clock.ts                 # DB-clock authoritative (RC-12)
│       │       │   └── errors.ts
│       │       ├── prisma/
│       │       │   ├── prisma.service.ts
│       │       │   └── transaction.ts           # one local tx per use case
│       │       ├── redis/
│       │       │   ├── redis.module.ts
│       │       │   └── key-schema.ts            # hold: avail: search: idem: rl:
│       │       ├── config/
│       │       │   └── env.ts                   # Zod schema, fail fast
│       │       ├── observability/
│       │       │   ├── logger.ts                # structured JSON + correlationId
│       │       │   ├── tracing.ts               # OpenTelemetry
│       │       │   └── metrics.ts               # Prometheus (concurrency §9.1)
│       │       └── http/
│       │           ├── error-filter.ts          # → ErrorEnvelope
│       │           ├── correlation.interceptor.ts
│       │           └── rate-limit.guard.ts
│       │
│       ├── prisma/
│       │   ├── schema.prisma
│       │   ├── migrations/
│       │   │   ├── 0001_init/
│       │   │   ├── 0002_uq_active_seat_claim/    # ◀ THE double-booking guarantee
│       │   │   ├── 0003_seat_claim_triggers/     # sellable + capacity guards
│       │   │   └── 0004_partition_seat_claims/   # database-design §6.3, later
│       │   └── seed.ts
│       ├── test/
│       │   ├── unit/
│       │   ├── integration/
│       │   │   ├── booking.spec.ts
│       │   │   ├── late-webhook.spec.ts          # V6 · BR-15
│       │   │   ├── dual-scheduler.spec.ts        # V7 · RC-03
│       │   │   └── pgbouncer.spec.ts             # V13 — real pooler, not direct PG
│       │   ├── concurrency/                      # concurrency.md §10 · V1–V14
│       │   │   ├── single-seat.race.test.ts      # V1 · 200 claims → 1 winner
│       │   │   ├── bulk-booking.load.test.ts     # V2 · 10k, zero deadlocks
│       │   │   ├── triple-race.test.ts           # V8 · webhook+cancel+expiry
│       │   │   ├── idempotent-retry.test.ts      # V9
│       │   │   └── soak-index-bloat.test.ts      # V14
│       │   └── fixtures/
│       │       ├── seat-maps.ts
│       │       └── schedules.ts
│       └── package.json
│
├── packages/
│   └── contracts/                                # ADR-007 · ADR-010 (only package)
│       ├── src/
│       │   ├── generated/                        # ← never hand-edit
│       │   │   ├── client.ts
│       │   │   └── types.ts
│       │   ├── enums.ts                          # BookingStatus, TravelClass, FareType
│       │   └── index.ts
│       ├── openapi.json                          # generated snapshot for diffing
│       └── package.json
│
├── db/                                           # authoritative SQL (database-design.md)
│   ├── ddl/
│   │   ├── 00_extensions.sql
│   │   ├── 01_enums.sql
│   │   ├── 02_identity.sql
│   │   ├── 03_schedule_inventory.sql
│   │   ├── 04_booking.sql                        # ◀ includes uq_active_seat_claim
│   │   ├── 05_payment.sql
│   │   └── 06_platform.sql                       # outbox + audit (REVOKE UPDATE/DELETE)
│   ├── views/
│   │   └── inventory_availability.sql            # INV-S04
│   ├── jobs/
│   │   ├── create-partitions.sql                 # database-design §6.3
│   │   └── purge-old-partitions.sql              # 13-month retention
│   ├── seeds/
│   │   ├── stations.csv
│   │   ├── trains.csv
│   │   └── seat-maps.ts
│   └── queries/
│       ├── availability.sql
│       └── expiry-scan.sql
│
├── infra/
│   ├── docker/
│   │   ├── api.Dockerfile                        # multi-stage · 3 entrypoints
│   │   ├── web.Dockerfile                        # Next standalone output
│   │   └── .dockerignore
│   ├── postgres/
│   │   ├── postgresql.conf                       # autovacuum tuning (concurrency §8.2)
│   │   └── init/
│   │       ├── 01_roles.sql                      # app_role / retention_role REVOKEs
│   │       └── 02_pgbouncer.ini                  # transaction pooling mode
│   ├── redis/
│   │   └── redis.conf                            # appendonly no · allkeys-lru
│   ├── monitoring/
│   │   ├── prometheus/prometheus.yml
│   │   ├── grafana/dashboards/booking.json
│   │   └── alerts.yml                            # concurrency §9.1 thresholds
│   └── k8s/                                      # phase 2 — created only when needed
│
├── tests/
│   ├── e2e/                                      # Playwright
│   │   ├── booking.spec.ts
│   │   └── cancel-refund.spec.ts
│   └── load/                                     # k6
│       ├── search.js                             # NFR-01 · p95 ≤ 500ms
│       ├── booking-peak.js                       # NFR-03 · 10k concurrent
│       └── flash-sale.js                         # RC-01 contention profile
│
├── scripts/
│   ├── dev.mjs
│   ├── gen-openapi.mjs                           # ADR-007 · emit spec from DTOs
│   ├── check-spec-drift.mjs                      # CI · fail on diff vs baseline
│   ├── gen-client.mjs                            # regenerate packages/contracts
│   └── smoke.mjs
│
├── .github/
│   └── workflows/
│       ├── ci.yml                                # lint · unit · spec drift · build
│       ├── integration.yml                       # PG + PgBouncer + Redis services
│       └── release.yml
│
├── api/
│   └── openapi.yaml                              # baseline contract (ADR-007)
│
├── docs/
│   ├── README.md
│   ├── prd.md
│   ├── user-stories.md
│   ├── ADRs.md
│   ├── architecture.md
│   ├── architecture-overview.md
│   ├── domain-model.md
│   ├── database-design.md
│   ├── data-concurrency.md
│   ├── concurrency.md
│   ├── api-contract.md
│   ├── backend-roadmap.md
│   ├── frontend-roadmap.md
│   ├── sprint-plan.md
│   ├── security-review.md
│   └── project-structure.md
│
├── .env.example
├── .gitignore
├── .dockerignore
├── docker-compose.yml                            # postgres · redis · pgbouncer · api · web
├── docker-compose.override.yml                   # local dev only
├── pnpm-workspace.yaml
├── package.json
├── tsconfig.base.json
├── eslint.config.js                              # import/no-restricted-paths enforces A/C rule
└── PRD.md
```
