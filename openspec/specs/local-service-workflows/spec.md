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
