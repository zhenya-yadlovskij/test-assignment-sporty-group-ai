# Council Notes: proposal

## Author Summary
The draft proposed session discovery, single-bet placement, and outcome settlement using mock F1 data and seeded users.

## Reviewer Challenges
- The draft did not explicitly require random odds or identify the caller as supplying the winning driver.
- Stake debiting, losing bets, and protection from duplicate payouts needed clearer wording.
- Concurrency and mock data coverage require attention in subsequent planning.

## Resolutions
- Accepted: Specify random odds, caller-supplied IDs, balance debits, winning and losing statuses, and idempotent payouts.
- Accepted: Clarify that betting on past sessions remains possible before settlement, as agreed.
- Deferred: Address concurrency, seeded-user identifiers, and representative mock data in the design and specifications.

## Remaining Risks
- Concurrent betting and settlement must not cause overspending, duplicate payouts, or acceptance after settlement.

## Subsequent Review: Monorepository and REST Conventions

- Author: Proposed separate capabilities for the monorepository runtime and the Strapi-inspired REST contract, preserving the betting behavior.
- Reviewer: Requested explicit optional filters, preserved quote validity, clear settlement ownership, and a bounded compatibility scope.
- Accepted: Specify optional filters and a limited Strapi 5 subset; retain backend ownership and existing settlement and quote guarantees in the design and specifications.
- Deferred: Confirm the assumption that driver identifiers and displayed numbers are the same; full Strapi compatibility and CMS functionality are not required.
