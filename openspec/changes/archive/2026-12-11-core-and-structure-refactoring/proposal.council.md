# Council Notes: proposal

## Author Summary

The draft covers the layered restructuring, contract-first APIs, configuration migration, and three local workflows while preserving API behavior.

## Reviewer Challenges

- Compatibility needed to cover error behavior and other wire-level details, not just successful responses.
- Reusable test data and smoke-test mutations need explicit boundaries and reliable isolation.
- Existing unarchived work may overlap; both services need a compatibility baseline.

## Resolutions

- Accepted: Explicitly preserve status codes, headers, validation, errors, wire formats, and configuration behavior.
- Accepted: Clarify test database retention, test-data isolation, and documented smoke-test mutations.
- Deferred: Database safeguards, repeat and concurrent execution, and generated-type boundaries belong in specifications and design.
- Deferred: Assess overlap with the unarchived change during subsequent planning.

## Remaining Risks

- Existing undocumented behavior must be established before compatibility can be verified.
- Smoke tests change data in a running environment; safeguards and dedicated-data selection require design.
- Java 25 compatibility must be verified across build tools, dependencies, annotation processing, tests, and service startup. Selective Lombok use must not change serialization or other existing behavior.

## Java 25 and Lombok Amendment

- Author: Proposed Java 25 for builds and runtime and selective Lombok use in handwritten code.
- Reviewer: Recommended including tests and scripts in the Java 25 baseline and checking compatibility rather than assuming it.
- Accepted: Included those workflows and identified dependency compatibility and behavioral risks. Existing database isolation and smoke-test requirements remain unchanged.
