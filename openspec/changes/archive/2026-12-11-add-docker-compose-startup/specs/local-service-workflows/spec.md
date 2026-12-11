# Local service workflows

## ADDED Requirements

### Requirement: Build and start the application with Docker Compose

From the repository root, `docker compose up --build --wait` SHALL run both Java services from the current checkout, including uncommitted edits, without a host JDK or Gradle. It SHALL start PostgreSQL and succeed only when all three services are ready. Probes SHALL NOT write application data.

The backend and mock SHALL default to loopback ports 8080 and 8081. PostgreSQL SHALL have no published host port.

#### Scenario: Start the full stack from a fresh checkout

```gherkin
Given a fresh checkout and Docker with Compose are available
When a developer runs the Compose startup command
Then the command succeeds with the full stack ready
And the backend serves events from the mock F1 service
```

#### Scenario: Run local changes in the existing stack

```gherkin
Given the Compose stack is running and the developer has edited an application source file without committing
When a developer runs the Compose startup command
Then the running application serves the edited behavior
```

#### Scenario: Report a startup failure

```gherkin
Given a required service cannot become ready
When a developer runs the Compose startup command
Then the command exits with a nonzero status
```

### Requirement: Preserve development data through Compose shutdown

Ordinary shutdown with `docker compose down` SHALL preserve the stack's PostgreSQL data for its next startup.

#### Scenario: Retain data across Compose shutdown

```gherkin
Given the Compose stack has stored an event outcome
When the developer shuts down and restarts the stack with Compose
Then the backend still reports that outcome's event as settled
```
