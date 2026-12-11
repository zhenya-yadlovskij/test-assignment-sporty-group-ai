# Council Notes: proposal

## Author Summary

Add a single Compose command that builds the current checkout and starts both Java services and PostgreSQL, alongside existing local workflows.

## Reviewer Challenges

- Distinguish building new images from actually running the edited code.
- Assert readiness rather than container liveness, without recurring writes.
- Identify the existing capability as an additive requirement and clarify the Compose version constraint.

## Resolutions

- Accepted: Specify freshness for an already-running stack, allow valid cache reuse, and require successful readiness before startup reports success.
- Accepted: Add the requirement to `local-service-workflows` and keep current APIs and startup commands compatible.
- Accepted: State that Compose must support `up --wait` and distinguish downloading build dependencies from pulling Git changes.

## Remaining Risks

- The default ports may conflict with a separately running local stack. Compose database access is internal by default; ordinary shutdown retains its data.
