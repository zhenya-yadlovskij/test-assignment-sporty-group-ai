# Session outcome settlement Specification

## Purpose
Record session outcomes and settle bets atomically without duplicate payouts.

## Requirements

### Requirement: Record valid outcomes
The system SHALL expose a REST operation accepting a session ID and winning driver ID. For an initial outcome, the system MUST validate the end time and participant roster against the selected session source. It MUST reject unknown sessions, nonparticipating drivers, and sessions whose end time has not passed. A valid outcome SHALL be persisted. If the selected source cannot supply the data needed for validation, the operation SHALL fail with an upstream error and MUST NOT record the outcome.

#### Scenario: Finished session with a participating winner
```gherkin
Given session 101 has ended and driver 11 participated
When an outcome is submitted for session 101 with winner 11
Then the outcome is recorded with winner 11
```

#### Scenario: Reject invalid outcomes
```gherkin
Given session 101 has not ended and driver 22 did not participate
When an outcome is submitted for session 101 with winner 22
Then the outcome is rejected
And session 101 remains unsettled
```

#### Scenario: Reject an unknown session
```gherkin
Given session 999 does not exist
When an outcome is submitted for session 999 with winner 11
Then the outcome is rejected
```

#### Scenario: Validate the winner of a historical OpenF1 session
```gherkin
Given OpenF1 lists a finished session in which driver 44 participated
When an outcome is submitted for that OpenF1 session with winner 44
Then the outcome is recorded with winner 44
```

#### Scenario: Reject a driver from a different OpenF1 session
```gherkin
Given driver 44 participated in a different OpenF1 session from the one being settled
When an outcome is submitted for that OpenF1 session with winner 44
Then the outcome is rejected
And that OpenF1 session remains unsettled
```

### Requirement: Settle bets and credit winners
When a valid outcome is recorded, the system SHALL mark each bet on the winning driver as won and all other bets on that session as lost. Each winning user's balance SHALL be credited by the stake multiplied by the bet's quoted odds, including the original stake. Losing bets SHALL receive no payout. Recording the outcome, resolving bets, and crediting balances SHALL be atomic.

#### Scenario: Resolve winning and losing bets
```gherkin
Given session 101 has ended
And Alice placed EUR 10 on driver 11 at odds of 3 and has EUR 90 remaining
And Bob placed EUR 5 on driver 22 and has EUR 95 remaining
When an outcome is submitted for session 101 with winner 11
Then Alice's bet is won and her balance is EUR 120
And Bob's bet is lost and his balance is EUR 95
```

### Requirement: Prevent repeated or conflicting settlement
Submitting the same winner for an already settled session SHALL be idempotent and MUST NOT pay out again. A different winner for an already settled session MUST be rejected without changing the outcome, bets, or balances. Concurrent settlement and bet placement SHALL NOT accept an unresolved bet after settlement or cause duplicate payouts.

#### Scenario: Repeat an outcome
```gherkin
Given session 101 was settled with winner 11 and Alice received her payout
When the outcome for session 101 is submitted again with winner 11
Then the request succeeds without another payout
And Alice's balance is unchanged
```

#### Scenario: Conflicting outcome
```gherkin
Given session 101 was settled with winner 11
When an outcome is submitted for session 101 with winner 22
Then the outcome is rejected
And the recorded winner remains 11
And all bet statuses and balances are unchanged
```

#### Scenario: Concurrent outcome submissions
```gherkin
Given session 101 has ended and Alice has a winning bet on driver 11
When two outcomes for session 101 with winner 11 are submitted concurrently
Then Alice's bet is won
And Alice receives exactly one payout
```
