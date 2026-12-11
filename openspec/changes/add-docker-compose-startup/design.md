## Context

The [proposal](proposal.md) adds a Docker-only entry point to the existing Java 25/Spring Boot application. The [local workflow spec](specs/local-service-workflows/spec.md) defines readiness, freshness, and persistence. The current shell workflow builds on the host. The Compose workflow uses the same service boundaries and deployable artifacts:

- The developer reaches the betting backend (loopback:8080) and mock F1 service (loopback:8081) over HTTP.
- The backend fetches upstream data from the mock F1 service over HTTP on the Compose network, as in ADR-0001.
- The backend connects to PostgreSQL over JDBC on that network for Flyway and betting persistence, as in ADR-0002. PostgreSQL owns a project-scoped named volume.

## Goals / Non-Goals

**Goals:** Use one command for a ready local stack, rebuild affected application images from the working tree, and retain database state through normal Compose lifecycle operations.

**Non-Goals:** Live reload, automatic Git updates, host database access by default, changes to API contracts, or production deployment.

## Decisions

1. **Use Compose from the repository root.** Declare both Java services and PostgreSQL 16 in `compose.yaml`. Use Compose service names in `DATABASE_URL` and `F1_SERVICE_URL` and the existing database credential variables. Publish only the two HTTP ports on loopback. Compose gives the project a shared network, startup status, and an owned lifecycle without a new wrapper or a container supervisor.
2. **Build the standard JARs inside Docker.** Use a multi-stage Java 25 build from the root context so both module targets share the Gradle wrapper and root build configuration. Run the respective `bootJar` tasks, including existing OpenAPI generation, and copy only each standard executable JAR into its runtime image. Ignore host build outputs and caches in `.dockerignore`, while keeping Java, resources, contracts, and Gradle inputs in context. This avoids stale host JARs and lets Docker reuse valid layers. Compose will replace a service when its built image changes.
3. **Wait for the services using read-only probes.** Check PostgreSQL over TCP with an authenticated `SELECT 1` against the configured database. Probe mock `GET /api/sessions` and backend `GET /v3/api-docs` over container-local HTTP using a probe client installed in the runtime image. Order backend startup after PostgreSQL and the mock are healthy; the backend must complete Spring Boot startup, including Flyway migrations, before it can serve its probe. Use bounded health checks and verify that Compose returns nonzero on startup failure. HTTP probes catch failures a pure process check would miss. The backend event listing persists quotes and is suitable only as an explicit functional check, not as a readiness probe.
4. **Keep the database volume project-scoped.** Use a Compose-managed named volume for development data. This preserves application state across container replacement and `docker compose down`, without adopting the existing shell workflow or test database.

## Risks / Trade-offs

- Default ports are shared with the shell workflow → document that developers must free 8080 and 8081 before starting Compose with defaults.
- Cold builds need image and dependency downloads → document network access on first use and allow normal Docker layer caching.
- Runtime probes verify each component's readiness → separately exercise a backend API request that reads mock data and uses PostgreSQL in an isolated Compose test project.

## Migration Plan

Document first startup, rerunning after edits, checking logs, and shutdown with `docker compose down`. Existing shell workflows remain available for independent runs. The Compose database starts separately and does not migrate or replace shell-workflow data. To return to the shell workflow, bring down the Compose project and leave its named volume intact.

## Open Questions

None. Compose is scoped to the current local development workflow; no accepted ADR requires revision.
