## Context

The Gradle monorepository contains independently runnable Spring Boot betting and mock F1 services. Both currently use flat Java packages and properties configuration; the shared toolchain targets Java 17, and acceptance-support boot jars explicitly target Java 17. The backend persists betting state in PostgreSQL and retrieves F1 data over HTTP. The proposal and delta specs require a Java 25 baseline, layered structure, contract-first APIs, and three local workflows while retaining existing behavior.

All four existing ADRs are accepted and none declares a supersession. This design retains the independent F1 service boundary, PostgreSQL persistence, transactional event-level locking, and Strapi-inspired API conventions established by ADRs 0001–0004.

```mermaid
flowchart LR
    Client["API client"] --> Backend["Betting backend<br/>Java / Spring Boot"]
    Backend -->|"HTTP: session data"| Mock["Mock F1 service<br/>Java / Spring Boot"]
    Backend -->|"Betting state"| DB[("PostgreSQL")]
    Developer["Developer"] -->|"Build, start, test, smoke"| Workflows["Local workflow scripts"]
    Workflows --> Backend
    Workflows --> Mock
    Workflows --> DB
```

- The backend owns betting state; the mock remains independently runnable and replaceable.
- The scripts coordinate local workflows, while smoke tests use already-running services.
- The test database is separate from application data and remains available after tests.
- OpenAPI generation belongs to each build and Swagger documentation to each service, not separate deployed services.

## Goals / Non-Goals

**Goals:**
- Preserve existing HTTP and configuration behavior while restructuring both services.
- Establish Java 25, contract-first API generation, and selective Lombok use.
- Make local startup, complete testing, and smoke scenarios repeatable and observable.

**Non-Goals:**
- Change betting rules, persistence semantics, public API conventions, or service ownership.
- Replace PostgreSQL or embed the mock service in the backend.
- Treat generated files as hand-maintained source.

## Decisions

### Package boundaries

Organize handwritten classes under each service's existing root package into controllers, services, repositories, entities, DTOs, clients, exceptions, and utilities as appropriate; avoid empty layers. Keep the application entry point at the root for Spring component scanning. Mirror corresponding packages in test sources and preserve transaction boundaries and lock ordering. Generated API types live in separate generated packages and are mapped to internal representations where necessary.

An alternative is retaining the flat package layout; it minimizes movement but does not provide the requested layered organization.

### Java 25 and Lombok

Use the Gradle Java toolchain at version 25 for both modules and update acceptance-support jar targets and all build, test, and launch paths consistently. Select compatible Gradle wrapper, Spring Boot, Lombok, OpenAPI generator, and plugin versions based on verified support; test compilation, annotation processing, test execution, and startup rather than assuming compatibility. Configure Lombok as compile-only and annotation processor in relevant source sets and use it selectively in handwritten code. Avoid changes to constructors, equality, serialization, or persistence semantics.

Keeping Java 17 would reduce migration effort but conflicts with the requested baseline; applying Lombok indiscriminately or editing generated sources risks behavior drift.

### Contract-first APIs

Maintain a version-controlled OpenAPI document for each service. Generate Spring-compatible interfaces and transport DTOs during Gradle builds into build output, not manually edited source; handwritten controllers implement the generated interfaces and adapt to the existing service layer. Configure Swagger UI to serve the maintained contract for each service. Model the existing `/api` endpoints, success and error envelopes, filters, pagination, status codes, headers, validation, and custom actions, including the mock's supported subset.

Establish compatibility tests against the current implementations before refactoring, including success and error paths, JSON shapes, absent versus null values, and the backend-to-mock boundary. Generated validation and serialization must not silently change observed behavior. Code-first documentation is simpler initially but cannot make the contract the source of truth.

### Configuration and local workflows

Translate each properties file to `application.yml`, preserving existing placeholders, defaults, profiles, and external override precedence. Verify representative overrides for ports, database credentials, and the F1 service URL.

Provide three documented scripts:
1. Build both services, start or reuse a clearly identified local PostgreSQL Docker instance, and launch both services in the background. Check prerequisites, port conflicts, readiness, process ownership, logs, and nonzero failures; document how to stop them.
2. Run the complete test suite, including acceptance and PostgreSQL integration tests, with a separate dedicated reusable test database. Provision or reuse it without targeting the application database, supply the integration-test connection explicitly, and isolate or clean test data on success and failure. Do not remove the database after the run. Fail rather than silently skip required tests.
3. Check already-running services and exercise discovery, **Single bet** placement, and **Settlement** using dedicated smoke data. Report each scenario and return nonzero on failure; document prerequisites and persistent mutations. Do not start or reset services.

The scripts must guard against accidental use of non-test databases and avoid killing processes or deleting containers they do not own. Dedicated smoke data must be demonstrably safe to mutate; fail with an actionable message if it is unavailable. Reusing the application database for integration tests is rejected because it risks application state.

## Risks / Trade-offs

- [Java 25 or generator dependency incompatibility] -> Verify compatible versions and run both service builds, acceptance-support builds, tests, and startup before completing migration.
- [Generated contracts alter existing wire behavior] -> Capture current success and error behavior first; verify generated implementations against the baseline and existing Strapi-inspired contract.
- [Package moves affect scanning or transaction proxies] -> Keep root entry points and test startup, transactional concurrency, and rollback behavior against PostgreSQL.
- [Retained test data or concurrent runs contaminate results] -> Isolate test data per run or clean it safely, and document or guard unsupported concurrent runs.
- [Smoke scenarios mutate real betting data] -> Require dedicated smoke data and explicit local prerequisites; document persistent effects and refuse unsafe or missing targets.
- [Background processes or reused containers conflict] -> Track only script-owned processes, check readiness and ports, and fail safely on conflicting resources.

## Migration Plan

1. Capture current API, configuration, and transactional behavior with tests; retain existing accepted ADR constraints.
2. Upgrade the Java toolchain and compatible build dependencies, including acceptance-support paths; verify both services.
3. Introduce OpenAPI contracts and generation, reorganize packages, configure Lombok, and migrate configuration to YAML in small behavior-preserving steps.
4. Add and verify the three scripts, repeat test runs against the retained test database, and run smoke scenarios against a dedicated local environment.
5. Document Java 25 prerequisites, service lifecycle, database setup, smoke side effects, and rollback. Roll back application and configuration changes together to a previous compatible build if necessary; do not delete or reset existing databases during rollback.

## Open Questions

- How should dedicated smoke fixtures be provisioned safely given the existing mock sessions and persistent outcomes? Resolve before implementing mutating smoke scenarios; do not silently reuse real user data.
- Which exact versions of the build tools and dependencies satisfy Java 25 and preserve existing behavior? Confirm during implementation.
- No in-force ADR is currently identified for supersession.
