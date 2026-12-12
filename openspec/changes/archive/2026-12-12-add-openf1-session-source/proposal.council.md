# Council Notes: proposal.md

## Author Summary

The draft proposed opt-in historical OpenF1 discovery, backend-owned odds, source-specific identity, and a mock default for offline operation.

## Reviewer Challenges

- The settlement capability still mentions a mock end time even though the same source supplies data for first-time manual outcome validation.
- The proposal should distinguish drawing odds for new offers from changing earlier quotes, and avoid promising frontend behavior without evidence.
- OpenF1 quota errors and incomplete rosters should not be mistaken for empty data or trigger a mock fallback.

## Resolutions

- Accepted: Add the settlement capability delta and state that payout rules are preserved.
- Accepted: Clarify that earlier quotes retain their issued odds and preserve the existing HTTP contract.
- Deferred to design and specs: Define how to handle unavailable upstream data and document request limits.

## Remaining Risks

- The historical API can be unavailable or rate-limited; configured OpenF1 operation depends on the upstream data available to the assignment.
