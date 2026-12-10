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
backend to use that database and mock. The hooks expose their URLs to the test
process as `ACCEPTANCE_BACKEND_URL` and `ACCEPTANCE_MOCK_F1_URL`.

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
