## 1. Acceptance steps

- [ ] 1.1 Resolve the contract precondition in “Locate contract models and handwritten transfer types” using both existing OpenAPI inputs.
- [ ] 1.2 Implement the clean-build step using the suite's Gradle workflow without cleaning artifacts used by running scenarios.
- [ ] 1.3 Assert that the generated contract models are under each service's `dto` package; confirm the assertion fails against the old package.
- [ ] 1.4 Assert that the generated interfaces remain under each service's `generated.api` package.
- [ ] 1.5 Assert that the backend-owned request and F1 client payload DTOs live under `dto`.
- [ ] 1.6 Establish the bet-placement and outcome-submission precondition using the existing backend contract.
- [ ] 1.7 Implement the step that inspects the placement and outcome controller-to-service paths using the existing Java structure test helpers.
- [ ] 1.8 Assert that those paths use `entities` and `mappers`; confirm the assertion fails before the refactor.
- [ ] 1.9 Assert that the betting services do not depend on controller records.

## 2. Java refactor and compatibility

- [ ] 2.1 Update each service's generated model package and all affected production, test, and acceptance-support imports. Verify generated interface packages and both OpenAPI YAML files are unchanged.
- [ ] 2.2 Move live handwritten betting inputs, normalized F1 payloads, and OpenF1 wire records under `dto`. Preserve Jackson property bindings and run the existing mock and OpenF1 client tests, including paginated participant hydration. Remove duplicate controller records after checking callers and framework bindings.
- [ ] 2.3 Introduce JDBC-backed `Bet`, `MarketQuote`, and `SessionOutcome` records and explicit transport mappers. Run focused tests for each direction used by a controller, verifying response fields, server-assigned values, and the partial bet request.
- [ ] 2.4 Before changing validation, cover gaps in the existing HTTP tests for missing data, multi-error precedence, stake scale and overflow, and raw winner JSON types and bounds. Record the current messages and envelopes as expectations.
- [ ] 2.5 Wire Jakarta Bean Validation into the betting request flow. Run the compatibility tests and confirm that stored-state and F1-session checks, transaction boundaries, and outcome retry behavior are preserved.

## 3. Completion

- [ ] 3.1 Run a clean build for both Java services and their test suites with PostgreSQL coverage for placement, settlement, durability, and concurrency enabled.
- [ ] 3.2 Run the effective suite with `npm test` from `acceptance-tests/`; verify zero pending or undefined steps and an HTML report. Run `openspec validate refactor-java-dtos-entities --type change` and `npm run lint:specs`; use the fenced-Gherkin check for scenario steps that OpenSpec's Markdown validator does not read.
