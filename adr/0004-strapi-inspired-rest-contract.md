# ADR-0004: Adopt a Strapi-inspired REST contract

- Status: accepted
- Date: 2026-12-09

## Context

The independently runnable betting backend and mock F1 service need consistent HTTP contracts. The user requested the conventions in the [Strapi REST API reference](https://docs.strapi.io/cms/api/rest), but neither Java service runs Strapi or needs general CMS capabilities.

## Decision Drivers

- Provide consistent, recognizable API conventions across both services.
- Limit implementation to the betting application's needs without claiming full Strapi compatibility.

## Considered Options

- Implement the agreed subset of Strapi 5 REST conventions in both Java services.
- Use unrelated service-specific REST conventions.
- Run Strapi and adopt its full content-management API.

## Decision

Use `/api` paths, flattened `data` and `meta` success envelopes, Strapi-shaped errors, exact-match session filters, and page-based pagination in both services. Use custom actions for bets and outcomes and document supported behavior and exclusions. Do not run Strapi.

## Consequences

- Clients and the backend-to-mock adapter share a recognizable contract.
- Both services must maintain and test compatibility with the documented subset; they do not automatically inherit Strapi behavior.
- Future convention changes require coordinated contract evolution across services.

## Confirmation

Exercise success and error envelopes, session filters, pagination, and custom action requests against both applicable service APIs.
