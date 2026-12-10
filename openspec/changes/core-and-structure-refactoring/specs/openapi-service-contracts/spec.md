# OpenAPI service contracts

## ADDED Requirements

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
