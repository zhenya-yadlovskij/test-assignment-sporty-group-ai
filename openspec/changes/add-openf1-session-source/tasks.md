## 1. Acceptance steps

Use the fenced examples in [F1 session discovery](specs/f1-session-discovery/spec.md) and [session outcome settlement](specs/session-outcome-settlement/spec.md). Run each new scenario against local OpenF1-shaped HTTP fixtures, never the public API in CI. Add the pending steps before the corresponding production slice, make the scenario fail for the intended missing behavior, then make it pass and commit the slice.

- [x] 1.1 Filtered discovery: add the Given configuring OpenF1 with the historical Belgian race and practice, using an isolated backend and a local HTTP stub.
- [x] 1.2 Filtered discovery: add the When applying the three existing filters.
- [x] 1.3 Filtered discovery: add the Then checking that only the race appears, with an end time and a stable, source-specific ID.
- [x] 1.4 Upstream limit: add the Given returning a rate-limit error for the catalog.
- [x] 1.5 Upstream limit: add the When requesting an unfiltered OpenF1 listing without pre-asserting success.
- [x] 1.6 Upstream limit and roster failure: add the shared Then asserting the existing upstream error envelope and the absence of mock or partial data.
- [x] 1.7 Per-session markets: add the Given supplying two historical sessions with different rosters in the same meeting.
- [x] 1.8 Per-session markets: add the When listing both OpenF1 sessions.
- [x] 1.9 Per-session markets: add the Then comparing each market's full names and driver numbers to its own roster.
- [x] 1.10 Per-session markets: add the And checking quote IDs and integer odds in `2`, `3`, or `4`.
- [x] 1.11 Empty roster: add the Given returning OpenF1's explicit no-results response for the test session.
- [x] 1.12 Empty roster and roster failure: add the shared When requesting a listing that includes the test session.
- [x] 1.13 Empty roster: add the Then checking that the session is present with an empty market.
- [x] 1.14 Roster failure: add the Given returning an upstream roster failure rather than a no-results response.
- [x] 1.15 Manual outcomes: add the Given supplying a finished historical session in which driver 44 participated.
- [x] 1.16 Manual outcomes: add the shared When submitting driver 44 for the target session using its returned event ID; capture the response for the existing outcome assertions.
- [x] 1.17 Manual outcomes: add the Given supplying the target session and a different session in which driver 44 participated.
- [x] 1.18 Manual outcomes: add the And checking that the rejected target session is still unsettled.

## 2. Backend slices

- [x] 2.1 Implement source selection and historical OpenF1 session normalization per [design](design.md). Use focused tests for the default and invalid configuration, date eligibility, stable ID mapping, no-results handling, and upstream failures.
- [x] 2.2 Resolve OpenF1 rosters for only the requested page, group by exact session key, and bound and reuse upstream requests. Cover pagination, fixture isolation, malformed data, empty rosters, rate limits, and fresh persisted quotes with the current odds supplier.
- [x] 2.3 Implement exact OpenF1 session lookup for manual outcomes and verify participating and unrelated drivers, unknown IDs, unavailable rosters, and retry behavior after a recorded outcome. Preserve mock event IDs and database behavior per [ADR review](adr.md).
- [x] 2.4 Document the source switch, a focused historical `/api/events` example, and how to return to the offline mock workflow.

## 3. Completion

- [x] 3.1 Run the full suite with active deltas and verify zero pending or undefined steps, existing mock workflow coverage, and the generated acceptance HTML report.
- [x] 3.2 Run `openspec validate add-openf1-session-source --type change --strict` before archive. If the CLI still flags fenced steps, verify the deltas with normal OpenSpec validation and run `npm --prefix acceptance-tests run lint:specs` to check the executable scenarios.
