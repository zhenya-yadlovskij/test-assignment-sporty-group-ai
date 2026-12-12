## Why

Generated API models and handwritten transfer types are scattered across generated packages, controllers, and the F1 client; some betting services even depend on controller records. Clear package and validation boundaries will make transport, business, and persistence responsibilities easier to find and change.

## What Changes

- Give both Java services a `dto` package under their existing root. Generate OpenAPI models there, keep generated interfaces in `<service-root>.generated.api`, and move active handwritten transfer types under `dto` without conflating them with contract models. Remove superseded controller records after checking their callers and framework bindings.
- Place the betting backend's persisted types, such as a bet, a **Market quote**, and a recorded outcome, in an `entities` package. Continue using JDBC and PostgreSQL.
- Add explicit `mappers` for DTO-to-entity and entity-to-DTO conversion where the source has the required data. Map partial requests, such as bet placement, to service inputs so business logic can supply server-owned values.
- Apply Jakarta Bean Validation to existing request-only rules. Keep stored-state and F1 session checks in the service and preserve the current HTTP validation responses, including which error wins when more than one check fails.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `java-service-structure`: Specify where generated and handwritten DTOs, betting entities, and mappers live, and define the boundary between request validation and service rules.

## Impact

- Changes Gradle generation settings, Java imports, controller and service types, and Java and acceptance tests in the relevant modules.
- Adds a runtime Bean Validation dependency to the betting backend. Existing OpenAPI contracts, wire formats, SQL, database migrations, transactions, and locking remain compatible.
