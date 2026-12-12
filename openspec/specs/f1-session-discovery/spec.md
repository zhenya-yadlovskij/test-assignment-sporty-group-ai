# F1 session discovery Specification

## Purpose
Enable users to discover F1 sessions, driver markets, and settlement state.

## Requirements

### Requirement: Discover and filter sessions
The REST listing SHALL return session IDs and end times and match all supplied type, year, and country filters. It SHALL use the local mock by default. When OpenF1 is selected, the listing SHALL use the free historical OpenF1 API and return stable IDs distinct from mock IDs. OpenF1 failure or throttling SHALL produce an upstream error without mock fallback.

#### Scenario: Combined filters
```gherkin
Given the mock data contains a race in Italy in 2023 and a practice session in Italy in 2023
When a user lists sessions filtered by race, 2023, and Italy
Then the race is returned with its identifier and end time
And the practice session is not returned
```

#### Scenario: No matching sessions
```gherkin
Given the mock data contains no sessions in Italy in 1900
When a user lists sessions filtered by Italy and 1900
Then the session list is empty
```

#### Scenario: Unfiltered sessions
```gherkin
Given the mock data contains two sessions
When a user lists sessions without filters
Then both sessions are returned
```

#### Scenario: Discover historical OpenF1 sessions
```gherkin
Given OpenF1 is selected and has a historical race and practice session in Belgium in 2023
When a user lists sessions filtered by race, 2023, and Belgium
Then only the OpenF1 race is returned with its stable identifier and end time
```

#### Scenario: Selected OpenF1 source cannot supply the listing
```gherkin
Given OpenF1 is selected and rate-limits the session listing
When a user requests an unfiltered OpenF1 listing
Then the listing fails with an upstream error
```

### Requirement: Offer driver markets
Each listed session SHALL show its source roster's full driver names and driver ID numbers. Each offer SHALL draw random integer odds of 2, 3, or 4 and include a quote ID bound to its session, driver, and odds. A quote SHALL remain usable until the session is settled. No participants SHALL yield an empty market; a roster lookup failure SHALL yield an upstream error.

#### Scenario: Market contains driver offers
```gherkin
Given a mock session has participating drivers Alice Example numbered 11 and Bob Example numbered 22
When a user lists that session
Then its market includes Alice Example numbered 11 and Bob Example numbered 22
And each driver offer has a quote identifier and odds of 2, 3, or 4
```

#### Scenario: Quote survives a later listing
```gherkin
Given a user received a quote for driver 11 in an unsettled session
When the user lists the session again
Then the original quote remains usable for driver 11 in that session until settlement
```

#### Scenario: OpenF1 markets use the roster of each session
```gherkin
Given two historical OpenF1 sessions have different participating drivers
When a user lists both OpenF1 sessions
Then the OpenF1 markets match each session's full-name and driver-number roster
And every OpenF1 driver offer has a quote identifier and odds of 2, 3, or 4
```

#### Scenario: OpenF1 has no participants for a listed session
```gherkin
Given a historical OpenF1 session has no participating drivers in OpenF1
When a user lists that OpenF1 session
Then its driver market is empty
```

#### Scenario: OpenF1 roster is unavailable
```gherkin
Given the driver roster lookup fails for a listed OpenF1 session
When a user lists that OpenF1 session
Then the listing fails with an upstream error
```

### Requirement: Expose session settlement state
Each listed session SHALL include a Boolean `settled` field reflecting whether a persisted outcome exists for that session. The field SHALL be false before settlement and true after settlement.

#### Scenario: List an unsettled session
```gherkin
Given a session has not been settled
When a user lists that session's settlement state
Then the session is shown as unsettled
```

#### Scenario: List a settled session
```gherkin
Given a session has been settled
When a user lists that session's settlement state
Then the session is shown as settled
```
