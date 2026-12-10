# ADR-0005: Organize Java services into layered packages

- Status: accepted
- Date: 2026-12-10

## Context

Both Java services currently use flat packages. Future changes need clear boundaries for HTTP handling, business services, persistence, and external clients while retaining independent service ownership and existing transactional behavior.

## Decision

Organize handwritten code in each service by architectural responsibility under its existing root package, using only layers that are applicable. Keep generated transport types separate from internal representations and mirror production packages in Java tests. Prefer this over retaining flat packages because boundaries and responsibilities remain easier to locate as the services evolve.

## Consequences

- Responsibilities and corresponding tests are easier to find, at the cost of more packages and explicit mapping where needed.
- Refactoring must preserve Spring component scanning, transactional boundaries, and the locking protocol established by ADR-0003.
