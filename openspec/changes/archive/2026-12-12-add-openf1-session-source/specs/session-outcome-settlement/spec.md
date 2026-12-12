# Session outcome settlement

## MODIFIED Requirements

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
