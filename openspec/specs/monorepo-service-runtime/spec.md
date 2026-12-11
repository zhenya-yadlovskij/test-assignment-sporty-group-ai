# Monorepository service runtime Specification

## Purpose
Provide independently runnable betting and mock F1 services in one repository.

## Requirements

### Requirement: Independent services in one repository
The repository SHALL contain separate Java betting backend and mock F1 HTTP service projects with documented build and startup commands. Each service SHALL be independently runnable and configurable. The backend SHALL obtain session and participant data through an HTTP client boundary whose endpoint can be configured, while retaining ownership of odds and betting state.

#### Scenario: Start the mock independently
```gherkin
Given the monorepository has been built
When an operator starts only the mock F1 service
Then its session collection is available over HTTP
```

#### Scenario: Configure the backend data source
```gherkin
Given the mock F1 service is running at a configured HTTP endpoint
And the betting backend database is available
When an operator starts the betting backend with that endpoint
Then the backend retrieves sessions from the mock service
```
