# Single bet placement Specification

## Purpose
Allow registered users to place validated single bets using quoted odds.

## Requirements

### Requirement: Seed registered users
The system SHALL provide seeded registered users, each initially credited with EUR 100, and SHALL reject requests to place bets for unknown user IDs. Deposits and withdrawals are outside this capability.

#### Scenario: Seeded user places a bet
```gherkin
Given a seeded user has an initial balance of EUR 100
And a valid quote exists for an unsettled session
When the user places a EUR 10 bet using that quote
Then the bet is accepted
And the user's balance is EUR 90
```

#### Scenario: Unknown user
```gherkin
Given user ID 999 is not registered
And a valid quote exists for an unsettled session
When user ID 999 places a EUR 10 bet using that quote
Then the bet is rejected
And no bet is placed
```

### Requirement: Validate and place a single bet
The system SHALL expose a REST operation to place a single EUR bet for a user, session, and driver using a matching quote. The stake MUST be positive, have at most two decimal places, and not exceed the user's available balance. Acceptance SHALL persist the bet and its quoted odds and deduct the stake from the balance as one atomic operation. A rejected bet SHALL leave the balance and existing bets unchanged.

#### Scenario: Accepted bet retains quoted odds
```gherkin
Given a user has a balance of EUR 100
And quote Q offers odds of 3 for driver 11 in session 101
When the user places a EUR 10.50 bet on driver 11 in session 101 using quote Q
Then the bet is accepted with odds of 3
And the user's balance is EUR 89.50
```

#### Scenario: Reject invalid stakes
```gherkin
Given a user has a balance of EUR 100 and a valid quote
When the user attempts to bet EUR 0, EUR -1, EUR 1.001, or EUR 100.01
Then each bet is rejected
And the user's balance remains EUR 100
```

#### Scenario: Reject mismatched quote
```gherkin
Given quote Q is for driver 11 in session 101
And a user has a balance of EUR 100
When the user places a EUR 10 bet on driver 22 in session 101 using quote Q
Then the bet is rejected
And the user's balance remains EUR 100
```

#### Scenario: Concurrent bets cannot overspend
```gherkin
Given a user has a balance of EUR 100 and valid quotes
When two EUR 70 bets are placed concurrently by that user
Then at most one bet is accepted
And the user's balance is never negative
```

### Requirement: Reject settled sessions
The system SHALL reject new bets for a settled session. A session's past end time alone SHALL NOT prevent betting before settlement.

#### Scenario: Bet on an unsettled past session
```gherkin
Given a session ended yesterday and has not been settled
And a user has sufficient balance and a valid quote for that session
When the user places a EUR 10 bet using the quote
Then the bet is accepted
```

#### Scenario: Bet after settlement
```gherkin
Given a session has been settled
And a user has a quote for that session
When the user places a EUR 10 bet using the quote
Then the bet is rejected
And the user's balance is unchanged
```
