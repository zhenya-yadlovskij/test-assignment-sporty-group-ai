## Context

The repository currently contains planning artifacts but no betting application. The proposal and capability specifications define a REST backend with mock F1 data, seeded users, quoted odds, single bets, and outcome settlement. The mock F1 service will run independently and communicate with the backend over HTTP. No existing ADRs were found.

## Goals / Non-Goals

**Goals:**
- Deliver the specified discovery, betting, and settlement flows with durable balances and outcomes.
- Isolate F1 data retrieval behind a replaceable service boundary.
- Prevent overspending, missed bets, and duplicate payouts under concurrent requests.

**Non-Goals:**
- Integrate a real F1 provider, implement registration, deposits, withdrawals, or a frontend.
- Add authentication or production-grade authorization in this assignment; caller-provided user IDs are trusted.

## Decisions

### Container boundaries

```mermaid
flowchart LR
    Client["API client<br/>Person or external application"]
    Backend["F1 betting backend<br/>REST application<br/>Odds, bets, balances and settlement"]
    Mock["Mock F1 service<br/>REST application<br/>Sessions and participating drivers"]
    DB[("Betting database<br/>Users, balances, quotes, bets and outcomes")]
    Client -->|"Lists sessions, places bets,<br/>submits outcomes over HTTP"| Backend
    Backend -->|"Fetches session and driver data<br/>over HTTP"| Mock
    Backend -->|"Reads and writes betting data"| DB
```

- The backend and mock are independently runnable services; deployment and network configuration are environment-specific.
- The mock owns static F1 fixtures, including **session** identifiers, end times, and participants. It does not own bets, odds, or balances.
- The backend owns the HTTP API, **driver market** generation, and all persistent betting state.
- The mock service is assumed to expose session listing and lookup with participant data; its precise wire contract is defined alongside implementation.
- No production F1 provider or external identity system is included.

### Java services and relational persistence

Use Java with Spring Boot for the backend and the independently runnable mock service, and PostgreSQL for durable betting data. Spring's HTTP and transaction support and PostgreSQL's row locking and constraints fit the consistency requirements. A single-process in-memory mock or in-memory database would be simpler but would not exercise the requested service boundary or durable transactional behavior. The exact Java and dependency versions will be selected from supported releases during implementation.

Use a backend F1 client interface with an HTTP adapter to the mock service. The adapter translates service responses into backend domain data, so a future provider adapter can be introduced without changing betting rules. Mock availability is required for discovery and first-time outcome validation; failures are reported as upstream-service errors rather than fabricated data.

### HTTP operations and quoted odds

Provide `GET /events` with optional session type, year, and country filters, `POST /bets`, and `POST /events/{eventId}/outcome`. The outcome body supplies the winning driver ID; bet requests supply user, event, driver, stake, and quote ID. Return stable machine-readable errors for invalid input, missing resources, conflicting outcomes, insufficient funds, and upstream failures. Exact error codes and response fields are implementation-level API contract work.

Each listing generates independent random integer odds in the inclusive range 2–4 and persists a **market quote** binding its identifier to the event, driver, and odds. A quote may be reused until its event is settled; each accepted **single bet** snapshots its quoted odds. Listing a settled event can still return a market and quote identifiers, but those quotes cannot be used to place bets. Persisting offers rather than trusting client-supplied odds avoids tampering and preserves previously shown offers; a stateless signed quote is an alternative but adds signing and key-management complexity.

### Consistent money and state transitions

Store EUR as integer cents, validate at most two decimal places at the API boundary, and use integer odds. Seed fixed documented user IDs with 10,000 cents exactly once through an idempotent database migration or equivalent bootstrap that never resets existing balances. Persist event betting state, quotes, bets with pending/won/lost status and locked-in odds, and one outcome per event. Represent mock event identifiers consistently across service and backend.

Use database transactions and row-level locking. Both bet placement and **settlement** first acquire the same per-event betting-state lock, creating the state row safely if needed. Bet placement then locks the user balance, checks settlement, quote binding, stake, and funds, and inserts the bet and debits the user atomically. Settlement validates F1 data before the transaction, locks the event state, rechecks whether it is settled, and then resolves pending bets and credits affected users in a consistent user-ID order within the same transaction. Enforce a unique outcome per event and nonnegative balances as database constraints. This lock ordering serializes betting against settlement and prevents double payouts and overspending; transactional rollback prevents partial settlement.

For an already settled event, compare the requested winner with the persisted outcome: return success without re-crediting for the same winner, and a conflict for a different winner. Check persisted outcomes before relying on the mock for retries, so an idempotent retry still works when the mock is unavailable. A database-serialized transaction is preferable to asynchronous settlement here because the requirements do not need background processing and atomicity is simpler to establish.

### Time and external data

Use UTC instants and an injectable clock to decide whether the mock event has finished. The backend verifies that the winner belongs to the event before recording an outcome. Validation occurs before entering the database transaction; mock fixture identifiers and participation are assumed stable for the lifetime of an event. If data can change in a future integration, that assumption must be revisited rather than holding a database lock during an external HTTP call.

## Risks / Trade-offs

- [Mock service unavailable or slow] -> Set bounded HTTP timeouts, surface an upstream error, and do not mutate betting state on failed validation; persisted outcome retries remain available.
- [Concurrent requests cause overspending or inconsistent settlement] -> Use the shared event lock, user locks in deterministic order, transactional updates, constraints, and concurrent acceptance tests.
- [Persisted quotes grow without bound] -> Document retention as a future operational concern; do not expire unsettled quotes contrary to the specification.
- [Mock fixture changes invalidate earlier offers] -> Keep fixture identifiers and participation stable and test service contract compatibility.
- [No authentication] -> Treat this as an assignment-only trust model; require authorization before any real-money or public deployment.
- [Strict OpenSpec validation reports warnings for fenced Gherkin] -> Preserve the required spec-as-source format and separately validate extracted scenarios; resolve tooling compatibility before relying on strict validation as a gate.

## Migration Plan

1. Start PostgreSQL and run versioned schema and seed migrations, ensuring repeat startup does not reset balances.
2. Start the mock F1 service, then configure and start the backend with the mock URL and database connection.
3. Verify discovery, bet placement, and settlement against seeded data.
4. On rollback, stop the services and restore the prior application and database backup if data migrations must be reversed; do not silently discard betting records.

## Open Questions

- Exact supported Java, Spring Boot, and PostgreSQL versions and local deployment packaging remain to be selected during implementation.
- The mock's specific fixture set and exact API error and response schemas need to be documented during implementation.
