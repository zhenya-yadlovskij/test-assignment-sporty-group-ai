## Why

The Java services need a clearer structure and explicit API contracts so they can be maintained without changing existing client behavior. A current Java baseline, consistent configuration, and repeatable local workflows will make development and verification easier to run and trust.

## What Changes

- Organize both Java services into layered packages, including services, repositories, utilities, entities, and DTOs where appropriate. Mirror main-source package structures in Java tests.
- Introduce contract-first OpenAPI definitions and Swagger documentation for both services, generating Java API interfaces and DTOs from the contracts. Preserve existing endpoints, status codes, headers, validation and error behavior, and request and response wire formats.
- Make Java 25 the default for building, testing, and running both services, including the local workflows.
- Add Lombok and use it selectively in handwritten code where appropriate, reducing boilerplate without changing runtime or API behavior. Configure annotation processing for the relevant builds.
- Replace `application.properties` with YAML in both services, preserving configuration behavior, including environment variables, defaults, profiles, and external overrides.
- Provide three local scripts:
  - Build and start both Java services in the background and start PostgreSQL through Docker.
  - Run all tests, including integration tests, using a dedicated reusable test database that remains after the run. Tests isolate or clean up their data so it does not affect later runs.
  - Smoke-test already-running services using dedicated data and representative scenarios, including **Single bet** placement and **Settlement**. Document prerequisites and resulting data mutations.

## Capabilities

### New Capabilities

- `java-service-structure`: Layered organization and matching test structures for both Java services, with Java 25 as the default and appropriate Lombok use.
- `openapi-service-contracts`: Contract-first OpenAPI definitions, generated Java interfaces and DTOs, and Swagger documentation for both services.
- `local-service-workflows`: Scripts for building and starting services, running all tests with a reusable test database, and smoke-testing running services.

### Modified Capabilities

None. The change is intended to preserve existing specified behavior.

## Impact

- Both Java services and their tests will be reorganized from their current flat packages under `com.example.betting` and `com.example.mockf1`.
- Build configuration, Java toolchain and runtime requirements, dependencies, API contracts, generated sources, configuration files, documentation, and local scripts will change. Verify Java 25 compatibility of Gradle, Spring Boot, Lombok, generators, and other relevant dependencies. Existing API consumers should not require changes.
- Local workflows require PostgreSQL and Docker. The test database remains after test runs, and smoke tests mutate dedicated data in the running environment.
- Existing behavior in both services needs a compatibility baseline. The existing unarchived betting-backend change should be considered when specifying and sequencing this work.
