# Strapi-inspired REST contract Specification

## Purpose
Define the shared Strapi-inspired REST conventions for both services.

## Requirements

### Requirement: Apply the agreed REST conventions
Both the betting backend and the independent mock F1 service SHALL expose their supported REST operations under `/api`, using the documented subset of [Strapi 5 REST conventions](https://docs.strapi.io/cms/api/rest), without requiring Strapi. Successful responses SHALL contain flattened `data` and `meta` fields; errors SHALL contain `data: null` and an `error` object with `status`, `name`, `message`, and `details`. Custom bet and outcome actions SHALL accept their fields inside a `data` object. CMS functionality and full Strapi compatibility are out of scope.

#### Scenario: Successful collection response
```gherkin
Given the betting backend has an available mock F1 service
When a client requests the event collection
Then the response contains an array in data and pagination information in meta
```

#### Scenario: Error response
```gherkin
Given user ID 999 is not registered
When a client submits a bet for user ID 999
Then the request is rejected with data set to null
And the error contains status, name, message, and details
```

### Requirement: Filter and paginate session collections
Both services SHALL support optional exact-match `filters[sessionType][$eq]`, `filters[year][$eq]`, and `filters[country][$eq]` parameters on their session collection, combining supplied filters with AND. Collections SHALL support `pagination[page]` and `pagination[pageSize]`, defaulting to page 1 and 25 items, and report page, pageSize, pageCount, and total under `meta.pagination`. The backend SHALL account for all matching mock-service pages when calculating its results.

#### Scenario: Filter and paginate events
```gherkin
Given the mock service has 3 race sessions in Italy in 2023
When a client requests events using the race, Italy, and 2023 equality filters with page 2 and page size 2
Then data contains the remaining matching session
And meta reports page 2, page size 2, page count 2, and total 3
```

#### Scenario: Mock service collection pagination
```gherkin
Given the mock F1 service has 3 sessions
When a client requests its session collection with page 1 and page size 2
Then data contains 2 sessions
And meta reports page 1, page size 2, page count 2, and total 3
```
