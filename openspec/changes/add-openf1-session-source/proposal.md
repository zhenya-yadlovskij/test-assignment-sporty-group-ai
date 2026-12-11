## Why

Event discovery currently offers only mock Formula 1 data, leaving the assignment requirement to show real **Sessions** and their drivers unmet. Free historical OpenF1 data closes that gap while preserving repeatable local testing.

## What Changes

- Add an explicit mode that lists historical **Sessions** available through the free OpenF1 API. Live and paid data are outside this change.
- Return a **Driver market** for each listed **Session** using its OpenF1 roster. Each offer shows the driver's full name, driver number, and a backend-generated **Market quote** with randomly drawn odds of 2, 3, or 4. Earlier quotes retain their issued odds.
- Keep the mock source as the local and Docker Compose default. Report an upstream failure when the selected OpenF1 source fails; never substitute mock events for OpenF1 events.
- Keep OpenF1 **Session** identifiers distinct from existing mock identifiers so quotes, bets, and **Settlement** cannot attach to the wrong event.
- Use the selected source's end time and participant roster to validate new manual outcomes. Outcome submission and payouts retain their existing rules.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `f1-session-discovery`: Add opt-in discovery of historical OpenF1 **Sessions** and their driver rosters while keeping the existing event response, filters, and pagination.
- `session-outcome-settlement`: Generalize first-time outcome validation to the selected source's **Session** metadata and roster.

## Impact

This affects the Java backend's F1 client, source configuration, and the inputs to discovery and manual outcome validation. API clients keep using the existing routes and response shapes. OpenF1 mode depends on the availability and request limits of the free OpenF1 API; the mock workflow remains offline.
