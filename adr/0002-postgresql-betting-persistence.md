# ADR-0002: Use PostgreSQL for betting persistence

- Status: accepted
- Date: 2026-12-09

## Context

Balances, quotes, bets, and outcomes must survive restarts, and concurrent requests must preserve monetary consistency.

## Decision Drivers

- Durable storage and integrity constraints.
- Transactional updates and row locking.

## Considered Options

- PostgreSQL relational persistence.
- An in-memory data store.

## Decision

Use PostgreSQL to persist betting state and provide database transactions, constraints, and row-level locking.

## Consequences

- Betting state is durable and consistency mechanisms are available across backend instances.
- Development and deployment require a PostgreSQL service and managed schema migrations.

## Confirmation

Verify persistence across restarts and run concurrent betting and settlement tests against PostgreSQL.
