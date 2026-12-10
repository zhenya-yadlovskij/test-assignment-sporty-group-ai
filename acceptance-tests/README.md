# Acceptance tests

This is an independent JavaScript project. Commands below run from the
repository root unless otherwise noted.

## Prerequisites

- Node.js and npm. The installed Cucumber version declares support for Node
  18, 20, 22, and 23 or later; use a supported Node release. Node 26 produced
  a Cucumber warning that it has not been tested with that version.
- A JDK 17 installation available to Gradle, and `java` on `PATH`. The Gradle
  wrapper builds both services; a separate Gradle installation is not needed.
- Docker CLI and a running Docker daemon accessible to the current user. The
  suite uses the `postgres:16-alpine` image, pulling it if necessary, and needs
  permission to publish a dynamically assigned port on `127.0.0.1`.
- Network access on first setup as needed for npm packages, the Gradle wrapper
  and Java dependencies, and the PostgreSQL image.

## Install and run

```sh
cd acceptance-tests
npm install
npm test
```

`npm test` extracts the effective OpenSpec specifications and runs Cucumber.
The effective suite includes active change specifications, excludes archived
changes, and excludes source-of-truth scenarios superseded by active deltas.
The current change's step definitions are incomplete: the last full
run found 25 undefined scenarios and 99 undefined steps and exited nonzero.
That is expected until the step definitions are implemented; startup, extraction,
or other runtime errors are separate failures and should be investigated.

At suite startup the hooks build the backend and mock F1 service. For ordinary
scenarios, they start a uniquely named disposable PostgreSQL container, then
start the mock and backend on dynamically assigned ports, configuring the
backend to use that database and mock. Before starting Java, the hooks wait for
an authenticated SQL query through the same host port and credentials the
backend will use. Transient startup failures are retried within a deadline;
configuration and authentication errors are reported. The hooks expose the
service URLs to the test process as `ACCEPTANCE_BACKEND_URL` and
`ACCEPTANCE_MOCK_F1_URL`.

The **Start the mock independently** scenario is an exception: before it runs,
the hooks stop the shared suite services and database if they were started by
an earlier scenario. Its When step starts a separate mock process without a
suite backend or database, and a scenario hook stops that process afterward.
The shared services are started again if a later ordinary scenario needs them;
the disposable database is fresh, so state is not preserved across this
transition.

For **Configure the backend data source**, the hooks instead start only the
shared mock and database before the scenario. The When step starts the backend
with that mock endpoint. If shared services were already running, the hooks
stop them and create a fresh database before this scenario.

For **Quote survives a later listing**, **List an unsettled session**, and
**List a settled session**, the hooks also use a fresh disposable database and
remove it after the scenario.

**Seeded user places a bet**, **Unknown user**, **Accepted bet retains quoted
odds**, **Reject invalid stakes**, **Reject mismatched quote**, **Concurrent
bets cannot overspend**, **Bet on an unsettled past session**, **Bet after
settlement**, **Finished session with a participating winner**, **Reject invalid
outcomes**, **Reject an unknown session**, **Resolve winning and losing bets**,
**Repeat an outcome**, **Conflicting outcome**, **Concurrent outcome
submissions**, **Error response**, and **Mock service collection pagination**
likewise start with fresh disposable
databases and remove them afterward, so their preconditions do not depend on
other scenarios.

**Mock service collection pagination** alone uses the three-session acceptance
mock artifact, built from `:mock-f1-service:threeSessionAcceptanceBootJar`.

For **Accepted bet retains quoted odds** and **Resolve winning and losing
bets** only, the suite also builds and runs `backend-acceptance.jar`, whose
test-only odds source returns 3. Other scenarios run the normal backend
artifact with its production odds source.

For **Bet on an unsettled past session** only, the suite builds and runs
`mock-f1-service-acceptance.jar`, which snapshots a yesterday-UTC session at
startup; the backend remains the normal artifact. The Givens recheck the date
and restart their isolated services if the fixture becomes stale across UTC
midnight. Other scenarios use the normal mock artifact.

For **Reject invalid outcomes** only, the suite builds and runs
`mock-f1-service-acceptance-unfinished.jar`, where session 101 is unfinished
and driver 22 is not a participant. Other scenarios retain their own fixture
selection and the production mock is unchanged.

The suite stops its own Java processes and removes its container after the run,
including on handled startup failure. It does not reset an existing database or
stop existing services. An abrupt termination may require manual inspection
and cleanup of resources created by that run.

Every Cucumber run writes an HTML report to
`acceptance-tests/reports/cucumber-report.html`, replacing the previous report.
Open that file in a browser. Extracted features and reports are generated
artifacts and are ignored by Git.

## Other commands

Run these from `acceptance-tests/`:

```sh
npm run test:specs    # source-of-truth specs only, without active deltas
npm run extract:specs # rebuild .extracted from OpenSpec Markdown
npm run lint:specs    # rebuild .extracted, then lint it
```

The source-of-truth-only profile currently finds zero scenarios because this
change's scenarios are in an active delta. It is not a substitute for the
effective suite. Lint locations correspond to lines in the source `spec.md`;
the lint tool's AST rules do not descend into `Rule:` children.
