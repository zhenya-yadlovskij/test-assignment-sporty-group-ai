## Context

The shared Gradle build generates OpenAPI interfaces and models for the betting backend and mock F1 service. The betting backend also uses nested records in controllers, `F1SessionClient`, and the OpenF1 provider adapter; services currently return some of the controller records. PostgreSQL access is through `JdbcTemplate`. ADR-0001 through ADR-0006 are in force, including the layered-package, contract-first, and transaction rules.

## Goals / Non-Goals

**Goals:** Make DTOs, JDBC entities, and mappings easy to locate; use Jakarta Bean Validation for existing request-only rules; preserve HTTP and persistence behavior.

**Non-Goals:** Introduce JPA, redesign persistence, change the OpenAPI schemas, change collection-query validation, or give the fixture-only mock a persistence layer.

## Decisions

### Package layout and generation

- Set `modelPackage` to `com.example.betting.dto` and `com.example.mockf1.dto` in the shared Gradle configuration. Keep each `generated.api` package and each service's separate generated output. Verify the relocation from a clean build so stale output cannot mask wrong imports.
- Put handwritten betting inputs under `com.example.betting.dto` (for example, `PlaceBetRequest` and an outcome input carrying the raw winner value). Put normalized F1 client payload records under `com.example.betting.dto.f1`, and keep OpenF1-specific wire records in its `openf1` subpackage. Preserve Jackson property bindings, provider selection, and participant hydration after pagination. Prefer relocating these types over reusing mock-generated DTOs across modules. Remove old duplicates only after checking imports, fixtures, and framework bindings.

### Entities and mapping

Use plain records in `com.example.betting.entities`: `Bet` for the placement result and its persisted inputs, `MarketQuote` for the issued **Market quote**, and `SessionOutcome` for the event and winner. Adapt callers of existing JDBC queries and writes to use the records without changing SQL, data ownership, transaction boundaries, or lock order. Prefer records over an ORM because the existing flows depend on explicit SQL and locking.

Use plain Java mappers in `com.example.betting.mappers` rather than adding a code generation dependency:

- `BetMapper`: map the generated bet request to `PlaceBetRequest`, then map the persisted `Bet` to the generated response. Bet placement still assigns the ID and obtains the odds from stored data.
- `OutcomeMapper`: map the validated outcome request plus its route event ID to a `SessionOutcome` candidate, and map a recorded `SessionOutcome` to the response DTO. The service still checks existing outcomes and F1 session data before persisting a new candidate.
- Map the **Market quote** to the relevant driver response fields using the available participant data. Keep JDBC calls and quote issuance outside mapping code.

```mermaid
flowchart LR
    Client[HTTP client] --> Controller[Betting controllers]
    Controller --> Validation[Jakarta Bean Validation]
    Controller --> Mapper[DTO and entity mappers]
    Controller --> Service[Betting services]
    Service --> Storage[JDBC and PostgreSQL]
    Service --> F1[F1 session client]
```

### Validation and error compatibility

Add Spring Boot's validation starter to the backend. Apply Bean Validation to handwritten request inputs at the API boundary, with explicit handling of absent envelopes and nested data. Keep the generated model package move independent of generation-time constraints so schema defaults do not change parsing or error behavior.

Use standard constraints where they exactly match existing behavior and narrowly scoped constraints for the remaining request rules. Preserve the existing blank-event check, positive stakes with at most two decimal places, overflow message when conversion to signed 64-bit cents fails, and only raw integer values in the signed 32-bit range for winner IDs. Keep existing JSON binding failures and error envelopes. Resolve violations in the existing order instead of relying on the order returned by the validator. Database and F1 session checks remain in the service flow, including outcome retries that can succeed without an upstream call.

## Risks / Trade-offs

- Stale generated classes or name collisions could hide missing imports → verify both builds after cleaning output and keep handwritten and generated types distinct.
- Earlier validation could change which error clients see → cover missing fields, multiple invalid fields, stake scale and overflow, malformed JSON, and wrong winner JSON types alongside success cases.
- Moving entity construction could alter write order → keep the existing SQL and transactional code paths and run the PostgreSQL race, rollback, and durability tests.

## Migration Plan

Regenerate both Java APIs and recompile callers in the same change; run the Java suites and effective acceptance suite. No database or client migration is needed. A revert restores package names and the prior validation implementation.

## Open Questions

None. The change follows the existing ADRs.
