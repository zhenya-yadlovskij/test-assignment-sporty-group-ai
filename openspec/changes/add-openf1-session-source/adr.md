# ADR Review Manifest

- Status: completed
- Review date: 2026-12-11

## Review Summary

ADR review completed for this change. OpenF1 adds a provider at the existing backend-owned HTTP client boundary. Persistence, transaction ownership, service structure, and public API contracts follow the existing decisions.

## In-Force ADRs Reviewed

- [ADR-0001: Use an independent F1 data service](../../../adr/0001-independent-f1-data-service.md)
- [ADR-0002: Use PostgreSQL for betting persistence](../../../adr/0002-postgresql-betting-persistence.md)
- [ADR-0003: Serialize betting and settlement by event](../../../adr/0003-transactional-bet-settlement.md)
- [ADR-0004: Adopt a Strapi-inspired REST contract](../../../adr/0004-strapi-inspired-rest-contract.md)
- [ADR-0005: Organize Java services into layered packages](../../../adr/0005-layered-java-service-packages.md)
- [ADR-0006: Use contract-first OpenAPI for service APIs](../../../adr/0006-contract-first-openapi.md)

## New Durable ADRs Created

- None. No major durable architectural decisions were introduced and no repository-level ADR files were created.
