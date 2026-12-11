# Java service structure Specification

## Purpose
TBD.

## Requirements

### Requirement: Layered Java services
Both Java services SHALL organize handwritten production code into packages by architectural responsibility, including services, repositories, utilities, entities, and DTOs where applicable. Java tests SHALL mirror the corresponding production package structure.

#### Scenario: Locate tested controllers in both Java services
```gherkin
Given both Java services have a collection controller with a test
When a developer locates each controller and its test
Then each controller and test are in the matching controllers package
```

### Requirement: Java 25 baseline
The build, test, and runtime workflows for both services SHALL default to Java 25.

#### Scenario: Build and run with the default Java version
```gherkin
Given Java 25 is available to the local workflows
When a developer builds, tests, and starts both services with the default configuration
Then the workflows use Java 25 and both services start successfully
```

### Requirement: Selective Lombok use
Both services SHALL configure Lombok annotation processing and use Lombok where appropriate in handwritten code without changing existing runtime or API behavior.

#### Scenario: Compile handwritten Lombok code
```gherkin
Given a handwritten Java class uses Lombok annotations
When the service is built with its default configuration
Then annotation processing succeeds and the class retains its intended behavior
```

### Requirement: YAML configuration compatibility
Both services SHALL use YAML instead of application.properties for application configuration while preserving existing defaults, profiles, environment variables, and external overrides.

#### Scenario: Apply an existing environment override
```gherkin
Given a service has an existing environment variable override
When the service starts with that override and YAML configuration
Then the configured value matches the value used before the migration
```
