# Railway Ticket Booking System — Architecture Documentation

| Field | Detail |
|---|---|
| **Status** | Living document |
| **Baseline** | `PRD.md` v1.0 |
| **Rule** | New decisions go into `ADRs.md`. Never contradict an accepted ADR without superseding it. |
| **Scope** | ⚠️ A reduced MVP was announced on 2026-12-11. Nothing has been rewritten yet — see [`mvp-scope.md`](./mvp-scope.md) for the CUT/KEEP plan. |

## Index

| Doc | Purpose |
|---|---|
| [`prd.md`](./prd.md) | Requirements baseline: goals, roles, FRs, NFRs, MVP scope |
| [`user-stories.md`](./user-stories.md) | 33 stories by epic, with acceptance criteria and FR coverage matrix |
| [`ADRs.md`](./ADRs.md) | **Decision log — source of truth for "why"** |
| [`mvp-scope.md`](./mvp-scope.md) | **Reduced-MVP scope + delta**: CUT/KEEP inventory, per-artifact impact, ADR supersession list, new serverless risks |
| [`architecture.md`](./architecture.md) | **Mermaid diagrams**: context, container, component, request, booking, payment + scaling posture |
| [`architecture-overview.md`](./architecture-overview.md) | Narrative: Clean Architecture layering, SOLID/DDD mapping, monorepo layout, deployment |
| [`domain-model.md`](./domain-model.md) | Bounded contexts, aggregates, entities/value objects, domain events, invariants |
| [`data-concurrency.md`](./data-concurrency.md) | Schema, transactional flows, **no-double-booking guarantee**, Redis keyspace, failure matrix |
| [`database-design.md`](./database-design.md) | **PostgreSQL DDL**, indexes, constraints, partitioning, transaction boundaries, double-booking proof |
| [`concurrency.md`](./concurrency.md) | **Seat reservation concurrency**: races, locking, transactions, retries, reservation timeout, high-traffic tuning |
| [`api-contract.md`](./api-contract.md) | Human-readable API index: conventions, endpoints, error codes, role matrix |
| [`../api/openapi.yaml`](../api/openapi.yaml) | **Machine-readable contract** — 29 paths, 77 schemas (OpenAPI 3.0.3) |
| [`project-structure.md`](./project-structure.md) | **Monorepo directory tree**: apps, packages, db, infra, tests, scripts |
| [`backend-roadmap.md`](./backend-roadmap.md) | Build order for `apps/api`: 7 phases with deliverables, dependencies, exit criteria |
| [`frontend-roadmap.md`](./frontend-roadmap.md) | `apps/web` build order: F0–F6 features, pages, components, state, API integration |
| [`sprint-plan.md`](./sprint-plan.md) | **12-sprint plan**: 100 tasks with story points, priority, dependencies, and DoD |
| [`security-review.md`](./security-review.md) | Threat model and P0/P1/P2 mitigations, folded into roadmap phases |
| [`production-readiness.md`](./production-readiness.md) | **Go/no-go assessment**: 38 production-critical risks across scalability, reliability, observability, security, DR and cost, with severity and fixes |

## Artifact status

| Artifact | Status |
|---|---|
| PRD | ✅ v1.0 (`prd.md`) |
| User stories | ✅ v1 (`user-stories.md`) |
| ADRs | ✅ v1 |
| MVP scope & delta | 🟡 v1 (`mvp-scope.md`) — **PROPOSED; supersedes nothing yet until approved** |
| Architecture overview | ✅ v1 |
| Architecture diagrams | ✅ v1 (`architecture.md`) |
| Domain model | ✅ v1 |
| Data & concurrency | ✅ v1 |
| Database design (DDL) | ✅ v1 (`database-design.md`) |
| Concurrency strategy | ✅ v1 (`concurrency.md`) |
| API contract | ✅ v1 (`api-contract.md`) |
| OpenAPI spec | ✅ v1 (`../api/openapi.yaml`) — hand-authored baseline; becomes a generated artifact under ADR-007 once DTOs exist |
| Project structure | ✅ v1 (`project-structure.md`) |
| Backend roadmap | ✅ v1 (`backend-roadmap.md`) |
| Frontend roadmap | ✅ v1 (`frontend-roadmap.md`) |
| Sprint plan | ✅ v1 (`sprint-plan.md`) — 12 sprints, 100 tasks, 537 SP |
| Security review | ✅ v1 (`security-review.md`) |
| Production readiness | ⚠️ v1 (`production-readiness.md`) — **NOT READY: 7 Blockers, 14 Critical, 17 High** |
| Test strategy | ⏳ Pending |
| TDD (technical design) | ⏳ Pending |

## How to use this set

1. Read `ADRs.md` first — it constrains every other doc.
2. `data-concurrency.md` is the correctness-critical doc; review before any booking code is written.
3. Any change that would violate an ADR requires a **superseding ADR**, not an inline edit.
