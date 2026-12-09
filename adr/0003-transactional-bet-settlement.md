# ADR-0003: Serialize betting and settlement by event

- Status: accepted
- Date: 2026-12-09

## Context

Bet placement can overlap with other bets and outcome requests; a user must not overspend, miss settlement, or be paid twice.

## Decision Drivers

- Atomic outcomes, bet statuses, and balance credits.
- Predictable behavior for concurrent requests and repeated outcomes.

## Considered Options

- Synchronous database transactions serialized by event with user balance locks.
- Asynchronous event processing and eventual settlement.

## Decision

Serialize bet placement and settlement on a shared per-event database lock, lock affected user balances consistently, and commit each transition atomically. Persist one outcome per event and make identical retries idempotent.

## Consequences

- Bets cannot slip past settlement and repeated outcomes cannot duplicate payouts when all writers follow the locking protocol.
- Hot events and large settlements can cause lock contention; transactions and lock ordering require careful testing.

## Confirmation

Exercise concurrent bets, bet-versus-settlement races, duplicate outcomes, and rollback on failure against the database.
