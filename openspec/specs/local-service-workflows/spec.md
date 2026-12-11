# Local service workflows Specification

## Purpose
TBD.

## Requirements

### Requirement: Build and start local services
The repository SHALL provide a script that builds and starts both Java services in the background and starts PostgreSQL through Docker.

#### Scenario: Start the local environment
```gherkin
Given the local workflow prerequisites are available
When a developer runs the build and start script
Then PostgreSQL and both services are running
And the Java services continue running after the script exits
```

### Requirement: Run all tests with isolated data
The repository SHALL provide a script that runs all tests, including PostgreSQL integration tests, against a dedicated reusable test database. The database SHALL remain after the run, and tests SHALL isolate or clean up data so later runs are not affected.

#### Scenario: Repeat the test suite
```gherkin
Given the dedicated test database remains from an earlier test run
When a developer runs the full test script again
Then all tests including integration tests are executed
And earlier test data does not affect the results
```

#### Scenario: Report test failures
```gherkin
Given at least one test fails
When a developer runs the full test script
Then the script reports failure with a nonzero exit status
```

### Requirement: Smoke-test running services
The repository SHALL provide a smoke-test script that assumes services are already running and exercises representative scenarios including single bet placement and settlement using dedicated data. Documentation SHALL describe prerequisites and resulting data mutations.

#### Scenario: Run smoke scenarios
```gherkin
Given both services and their dependencies are running
And dedicated smoke-test data is available
When a developer runs the smoke-test script
Then the script checks representative scenarios including placing a single bet and settlement
And it reports whether the scenarios passed
```

#### Scenario: Report unavailable services
```gherkin
Given a required service is not running
When a developer runs the smoke-test script
Then the script reports failure with a nonzero exit status
And it does not start the service
```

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
When the developer runs the Compose startup command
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
