# Java service structure

## MODIFIED Requirements

### Requirement: Layered Java services

Both Java services SHALL organize handwritten production code into packages by architectural responsibility, including services, repositories, utilities, entities, DTOs, and mappers where applicable. Java tests SHALL mirror the corresponding production package structure.

#### Scenario: Locate tested controllers in both Java services

```gherkin
Given both Java services have a collection controller with a test
When a developer locates each controller and its test
Then each controller and test are in the matching controllers package
```

## ADDED Requirements

### Requirement: Java DTO packages

OpenAPI models SHALL be generated into each service's `dto` package under its existing root, with API interfaces remaining in `generated.api`. Handwritten DTOs SHALL reside under `dto` and remain distinct from contract-generated models.

#### Scenario: Locate contract models and handwritten transfer types

```gherkin
Given the betting backend and mock F1 OpenAPI contracts
When a developer builds both Java services from clean outputs
Then both services generate their contract models into their dto packages
And both services retain their generated API interfaces in generated.api
And the betting backend keeps its handwritten transfer types under dto
```

### Requirement: Betting mapping and request boundaries

The backend SHALL keep persisted types exchanged across layers in `entities` and use `mappers` for transport conversion. Partial DTOs SHALL map to service inputs; the services assign server-owned state. The backend SHALL use Jakarta Bean Validation for request-only bet and outcome rules without moving stored-state or F1-session checks out of the service flow or changing accepted inputs, HTTP errors, messages, or precedence.

#### Scenario: Locate persisted types and transport conversion

```gherkin
Given the betting backend accepts bet placement and outcome submissions
When a developer follows those requests from the controllers to the services
Then the backend keeps persisted types in entities and transport conversion in mappers
And the services do not depend on controller records
```
