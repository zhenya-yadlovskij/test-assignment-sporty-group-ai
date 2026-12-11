## Why

The existing local startup script requires a host JDK 25. Developers should be able to start the full application with Docker alone and pick up current local changes by rerunning the same command.

## What Changes

- Support `docker compose up --build --wait` from the repository root to build and start the betting backend, mock F1 service, and PostgreSQL 16.
- On every invocation, run both Java services from the current checkout, including relevant uncommitted changes even if the stack is already running. Reuse valid build cache; do not pull Git changes or watch for edits.
- Return success only when the stack is ready, using probes that do not write application data.
- Make the backend and mock available on local ports 8080 and 8081. Keep PostgreSQL on the Compose network and preserve its development data through normal shutdown and restart.
- Document Compose as an additional workflow alongside the existing scripts and independent service startup.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `local-service-workflows`: Add a requirement for one-command Compose startup of the full local stack. The existing script startup, isolated test, and smoke requirements remain in effect.

## Impact

- Adds root-level Compose and container build configuration for the two Gradle modules. Developers need Docker with Compose support for `up --wait`; the build uses Java 25 inside Docker.
- Updates `README.md` and `docs/f1-betting.md` with the command, service URLs, and shutdown and data retention behavior. Existing startup commands and application APIs remain compatible.
