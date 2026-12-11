# F1 session discovery Specification

## Purpose
Enable users to discover F1 sessions, driver markets, and settlement state.

## Requirements

### Requirement: Discover and filter sessions
The system SHALL expose a REST operation listing mock F1 sessions, with optional session type, year, and country filters. When multiple filters are supplied, a session MUST satisfy all of them. A session SHALL have an identifier and an end time. The mock data source SHALL be replaceable without requiring a real integration for this change.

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

### Requirement: Offer driver markets
For each listed session, the system SHALL return its participating drivers' full names and driver ID numbers, and generate random integer odds from 2, 3, or 4 for each offer. Each offer SHALL include a quote identifier bound to its session, driver, and odds. A quote SHALL remain usable until the session is settled.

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
