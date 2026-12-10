# Railway Ticket Booking System — Architecture Documentation

| Field | Detail |
|---|---|
| **Status** | Living document |
| **Baseline** | `PRD.md` v1.0 |
| **Rule** | New decisions go into `ADRs.md`. Never contradict an accepted ADR without superseding it. |

## Index

| Doc | Purpose |
|---|---|
| [`ADRs.md`](./ADRs.md) | **Decision log — source of truth for "why"** |
| [`architecture-overview.md`](./architecture-overview.md) | Containers, request flows, monorepo layout, Clean Architecture layering, deployment |
| [`domain-model.md`](./domain-model.md) | Bounded contexts, aggregates, entities/value objects, domain events, invariants |
| [`data-concurrency.md`](./data-concurrency.md) | Schema, transactional flows, **no-double-booking guarantee**, Redis keyspace, failure matrix |
| [`api-contract.md`](./api-contract.md) | OpenAPI-first contract, endpoints, auth, error model |

## Artifact status

| Artifact | Status |
|---|---|
| PRD | ✅ Baseline (`../PRD.md`) |
| ADRs | ✅ v1 |
| Architecture overview | ✅ v1 |
| Domain model | ✅ v1 |
| Data & concurrency | ✅ v1 |
| API contract | ✅ v1 |
| OpenAPI spec (`openapi.yaml`) | ⏳ Pending — generated from NestJS DTOs |
| Test strategy | ⏳ Pending |
| TDD (technical design) | ⏳ Pending |

## How to use this set

1. Read `ADRs.md` first — it constrains every other doc.
2. `data-concurrency.md` is the correctness-critical doc; review before any booking code is written.
3. Any change that would violate an ADR requires a **superseding ADR**, not an inline edit.
