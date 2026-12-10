# ADR-0006: Use contract-first OpenAPI for service APIs

- Status: accepted
- Date: 2026-12-10

## Context

Both services expose HTTP APIs using the Strapi-inspired conventions in ADR-0004. Their contracts must remain compatible as implementations evolve.

## Decision

Maintain a version-controlled OpenAPI contract for each service and generate Java API interfaces and transport DTOs during the build. Handwritten controllers implement those interfaces, and each service exposes Swagger documentation based on its maintained contract. Prefer this to code-first documentation so the contract drives implementation rather than being inferred from it.

## Consequences

- API changes have an explicit contract and generated interfaces, but builds gain generator and documentation dependencies.
- Existing status codes, headers, validation, errors, and wire formats require compatibility tests; generator defaults must not silently change them.
- Generated sources are not manually edited, and ADR-0004's existing conventions remain in force.
