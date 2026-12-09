## Why

Users need a backend to discover Formula 1 events, place bets, and receive winnings when outcomes are simulated. A separately runnable mock F1 service enables the flow without depending on an external integration.

## What Changes

- Organize an independently runnable Java betting backend and mock F1 HTTP service in one monorepository, with a replaceable F1 data boundary.
- Apply a documented subset of [Strapi 5 REST conventions](https://docs.strapi.io/cms/api/rest) to both services: `/api` paths, flattened `data`/`meta` responses, error envelopes, optional session filters using `$eq`, and page-based pagination. Bet placement and outcome simulation remain custom actions; neither service runs Strapi.
- List F1 **sessions** filtered by session type, year, and country, including each **driver market** with participating drivers' full names, ID numbers, and randomly generated integer odds of 2, 3, or 4.
- Provide a **market quote** identifier for offered odds. A quote is valid for its session and driver until settlement, and an accepted bet retains its quoted odds.
- Allow seeded, registered users with an initial EUR 100 balance to place a **single bet**. Deduct the stake from the balance and reject unknown users, non-positive stakes, amounts with more than two decimal places, and stakes exceeding the available balance.
- Accept an outcome request containing a session ID and a participating winning driver ID only after the mock session's end time. Persist the outcome, mark bets as won or lost, and credit each winning user with the stake multiplied by the quoted odds, including the original stake.
- Make **settlement** idempotent for a repeated outcome with the same winner, reject a conflicting winner, and reject new bets after settlement. Betting on past sessions remains possible before settlement.
- Keep deposits, withdrawals, real F1 integration, and unrelated CMS features out of scope.

## Capabilities

### New Capabilities

- `f1-session-discovery`: Discover and filter mock sessions, participating drivers, and quoted odds.
- `single-bet-placement`: Place single EUR bets against valid quotes and debit registered users' balances.
- `session-outcome-settlement`: Record eligible session outcomes, settle bets, and credit winning users without duplicate payouts.
- `strapi-rest-api-contract`: Define the agreed REST convention subset across both services.
- `monorepo-service-runtime`: Organize and run the two services independently in one repository.

### Modified Capabilities

None.

## Impact

- Adds REST operations for session discovery, bet placement, and outcome simulation.
- Introduces persistence for users, balances, quotes, bets, and outcomes.
- Introduces an independently runnable mock F1 HTTP service and monorepository; a real F1 integration is not included.
- Both services adopt the agreed Strapi-inspired API subset, not the full Strapi CMS.
