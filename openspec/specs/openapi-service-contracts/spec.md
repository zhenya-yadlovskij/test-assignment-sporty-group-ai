# OpenAPI service contracts Specification

## Purpose
TBD.

## Requirements

### Requirement: Contract-first APIs
Both services SHALL maintain OpenAPI definitions as the source for generated Java API interfaces and DTOs, and SHALL provide Swagger documentation for their endpoints. Generated sources SHALL NOT require manual edits.

#### Scenario: Generate service API types
```gherkin
Given the OpenAPI contract for either service
When a developer builds that service
Then its Java API interfaces and DTOs are generated from the contract
```

#### Scenario: View API documentation
```gherkin
Given either service is running
When a developer opens its Swagger documentation
Then the service's API contract is available for inspection
```

### Requirement: Existing API compatibility
The contracts and implementations SHALL preserve existing endpoints, status codes, headers, validation and error behavior, and request and response wire formats for both services.

#### Scenario: Existing client request
```gherkin
Given a client uses an existing supported service endpoint
When the client sends a previously supported request
Then the response preserves the existing status, headers, and wire format
```

#### Scenario: Existing invalid request
```gherkin
Given a client sends a previously invalid request to an existing endpoint
When the service validates the request
Then the response preserves the existing validation and error behavior
```

#### Scenario: Capture the backend-to-mock error boundary
```gherkin
Given the backend is started through the mock service boundary
When a client requests the event collection
Then the backend retrieves sessions from the mock service
When the mock service becomes unavailable and a client requests events
Then the backend reports the captured upstream failure envelope
```

#### Scenario: Preserve backend collection validation
```gherkin
When a client requests the backend event collection with page zero
Then the response matches the captured collection-validation envelope
```

#### Scenario: Preserve mock collection validation
```gherkin
When a client requests the mock session collection with page zero
Then the response matches the captured collection-validation envelope
```

#### Scenario: Filter and paginate mock sessions
```gherkin
Given the mock service has 3 race sessions in Italy in 2023
When a client requests mock sessions using the race, Italy, and 2023 equality filters with page 2 and page size 2
Then the mock returns the remaining filtered session and captured pagination
```
