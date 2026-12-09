# ADR-0001: Use an independent F1 data service

- Status: accepted
- Date: 2026-12-09

## Context

The betting backend needs session and participant data, but the assignment uses mock data and may later adopt a real F1 provider.

## Decision Drivers

- Keep the data provider replaceable.
- Exercise an independently runnable service boundary.

## Considered Options

- Separate mock service reached over HTTP.
- Mock fixtures embedded in the betting backend.

## Decision

Use an independently runnable mock F1 service over HTTP, accessed through a backend-owned client boundary. The betting backend owns odds and betting state.

## Consequences

- The provider can be replaced without moving betting responsibilities.
- Local operation and testing require another service, and discovery and first-time outcome validation depend on its availability.

## Confirmation

Verify independent startup and exercise the service contract through backend integration tests.
