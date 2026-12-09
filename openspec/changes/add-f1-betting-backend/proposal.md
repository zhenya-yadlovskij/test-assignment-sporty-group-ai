## Why

Users need a backend to discover Formula 1 events, place bets, and receive winnings when outcomes are simulated. Mock data enables the complete flow without depending on an external F1 integration.

## What Changes

- List F1 **sessions** filtered by session type, year, and country, including each **driver market** with participating drivers' full names, ID numbers, and randomly generated integer odds of 2, 3, or 4.
- Provide a **market quote** identifier for offered odds. A quote is valid for its session and driver until settlement, and an accepted bet retains its quoted odds.
- Allow seeded, registered users with an initial EUR 100 balance to place a **single bet**. Deduct the stake from the balance and reject unknown users, non-positive stakes, amounts with more than two decimal places, and stakes exceeding the available balance.
- Accept an outcome request containing a session ID and a participating winning driver ID only after the mock session's end time. Persist the outcome, mark bets as won or lost, and credit each winning user with the stake multiplied by the quoted odds, including the original stake.
- Make **settlement** idempotent for a repeated outcome with the same winner, reject a conflicting winner, and reject new bets after settlement. Betting on past sessions remains possible before settlement.
- Provide mock F1 data behind a replaceable boundary for a potential future integration. Deposits and withdrawals are out of scope.

## Capabilities

### New Capabilities

- `f1-session-discovery`: Discover and filter mock sessions, participating drivers, and quoted odds.
- `single-bet-placement`: Place single EUR bets against valid quotes and debit registered users' balances.
- `session-outcome-settlement`: Record eligible session outcomes, settle bets, and credit winning users without duplicate payouts.

### Modified Capabilities

None.

## Impact

- Adds REST operations for session discovery, bet placement, and outcome simulation.
- Introduces persistence for users, balances, quotes, bets, and outcomes.
- Introduces a replaceable mock F1 data source; a real F1 integration is not included.
