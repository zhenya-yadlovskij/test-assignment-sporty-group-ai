# F1 betting service guide

This repository contains two independent Java 25 / Spring Boot 3.5.7 HTTP
applications: the betting backend and a mock F1 service. The backend owns
quotes, users, bets, and outcomes in PostgreSQL. It obtains session and driver
data from the mock over a configurable HTTP boundary. There is no frontend,
real F1 provider, authentication, user registration, deposit, or withdrawal.
Caller-provided user IDs are trusted; this is not suitable for real-money or
public deployment.

## Build and start locally

Prerequisites: a JDK 25 available on `PATH` and through `JAVA_HOME`, Bash,
Docker with a running daemon, and network access on first use of the Gradle
wrapper and PostgreSQL image. From the repository root:

```sh
./gradlew build
./scripts/start-local.sh
```

The startup script builds both services, starts or reuses its clearly owned
PostgreSQL container, waits for PostgreSQL and both HTTP services to be ready,
and leaves the Java services running after it exits. By default it uses the
`f1-local-postgres` container, database `f1_betting`, PostgreSQL port 5432,
backend port 8080, and mock port 8081. The backend needs PostgreSQL at startup
for Flyway migrations; event discovery and first-time outcome validation also
need the mock. An identical retry of a persisted outcome does not need the
mock.

Stop only resources owned by the local workflow with:

```sh
./scripts/stop-local.sh
```

This stops the owned backend, mock, and PostgreSQL container, but retains the
container and its database contents. It does not remove a container or stop
services it cannot verify as owned. Use the same startup configuration when
stopping a custom environment; the owner record protects against accidentally
stopping resources with mismatched settings.

| Environment variable | Service | Default | Meaning |
|---|---|---|---|
| `MOCK_F1_PORT` | mock | `8081` | HTTP port |
| `BACKEND_PORT` | backend | `8080` | HTTP port |
| `DATABASE_URL` | backend | `jdbc:postgresql://localhost:5432/f1_betting` | JDBC URL |
| `DATABASE_USER` | backend | `f1` | PostgreSQL user |
| `DATABASE_PASSWORD` | backend | `f1` | PostgreSQL password |
| `F1_SOURCE` | backend | `mock` | Session source: `mock` or `openf1` |
| `F1_SERVICE_URL` | backend | `http://localhost:8081` | Mock F1 HTTP base URL |
| `OPENF1_BASE_URL` | backend | `https://api.openf1.org` | OpenF1 API base URL |

These database credentials are local-development examples, not production
secrets. Spring Boot configuration and command-line overrides also apply. The
backend HTTP adapter currently uses two-second connection and read timeouts.

### Historical OpenF1 source

The backend uses the offline mock by default. To select OpenF1, start the
backend with `F1_SOURCE=openf1`; this replaces the source for both event
discovery and first-time outcome validation. OpenF1 mode requires network access
to the configured provider and only exposes sessions at least 30 minutes after
their end time. It does not fall back to mock data if OpenF1 is unavailable.
Use a filtered request to limit upstream work and stay within the provider's
free-tier request limits. For example, with the backend running in OpenF1 mode:

```sh
F1_SOURCE=openf1 ./gradlew :backend:bootRun

curl -sS -G 'http://localhost:8080/api/events' \
  --data-urlencode 'filters[sessionType][$eq]=race' \
  --data-urlencode 'filters[year][$eq]=2023' \
  --data-urlencode 'filters[country][$eq]=Belgium'
```

The response uses source-specific event IDs such as `openf1-<session_key>`.
To return to the offline mock workflow, restart the backend without the
override (or set `F1_SOURCE=mock`) and ensure the mock service is running:

```sh
F1_SOURCE=mock ./gradlew :backend:bootRun
```

## Docker Compose workflow

Docker Compose is an additional way to run the full stack; the shell scripts
and the independent Gradle service commands remain available. This workflow
builds the Java 25 service artifacts inside Docker, so a host JDK and Gradle are
not required. Docker with the Compose plugin and network access for the first
image and dependency downloads are prerequisites. Ports 8080 and 8081 must be
available; stop a shell-started stack or other process using either port before
starting Compose with its defaults.

From the repository root, start the services and wait for their readiness:

```sh
docker compose up --build --wait
```

The backend is available at <http://localhost:8080> and the mock F1 service at
<http://localhost:8081>. Compose publishes those HTTP ports on loopback only.
PostgreSQL 16 is reachable by the services at `postgres:5432` on the Compose
network and has no published host port. The backend uses the mock at
`http://mock-f1:8081` and the Compose database `f1_betting`.

Rerun `docker compose up --build --wait` after editing source. Docker rebuilds
the Java services from the current checkout, including uncommitted changes,
while reusing valid build cache. It does not fetch Git changes or watch files for
live reload. To inspect startup or runtime diagnostics, use:

```sh
docker compose logs -f backend mock-f1 postgres
```

Stop the stack with `docker compose down`. Ordinary shutdown preserves the
Compose project's named PostgreSQL volume and its data for a later startup with
the same project name. `docker compose down --volumes` removes that volume and
its development data. The Compose database is separate from the shell
workflow's PostgreSQL container and test databases.

Flyway seeds registered user IDs **1** and **2** with EUR 100 each on their
initial migration. Restarting the backend does not reset balances; the second
seed migration also leaves a pre-existing ID 2 untouched. The database stores
users by ID and balance, not name; acceptance examples call IDs 1 and 2 Alice
and Bob. There is currently no user or balance read API.

## HTTP contract

The services implement a limited [Strapi 5-inspired REST subset](https://docs.strapi.io/cms/api/rest);
they do not run Strapi or provide full CMS, relation-population, sorting, or
arbitrary filtering features. Session IDs are strings, driver IDs are their
integer numbers, timestamps are UTC ISO-8601 instants, and monetary stakes are
EUR.

| Service | Operation | Purpose |
|---|---|---|
| Mock | `GET /api/sessions` | List mock sessions and participants |
| Mock | `GET /api/sessions/{id}` | Fetch one session; unknown IDs return 404 |
| Backend | `GET /api/events` | List sessions with settlement state and driver markets |
| Backend | `POST /api/bets` | Place one bet using an issued quote |
| Backend | `POST /api/events/{id}/outcome` | Record a winner and settle bets |

### Collections

Both collection operations accept only the following query parameters:

- `filters[sessionType][$eq]`, `filters[year][$eq]`, and
  `filters[country][$eq]`: optional exact matches combined with AND. Year is
  an integer; type and country are case-sensitive strings.
- `pagination[page]` and `pagination[pageSize]`: positive integers, defaulting
  to 1 and 25. No maximum page size smaller than the signed 32-bit integer
  limit is configured. An out-of-range page returns an empty `data` array.

The collection endpoints reject unsupported or repeated parameters and invalid
pagination values with HTTP 400. Responses contain a `data` array and
`meta.pagination` with `page`, `pageSize`, `pageCount`, and `total`.
`pageCount` is zero when there are no matches. The backend fetches all mock
pages before filtering and paginating its own results.

For example:

```sh
curl -sS -G 'http://localhost:8080/api/events' \
  --data-urlencode 'filters[sessionType][$eq]=race' \
  --data-urlencode 'filters[year][$eq]=2023' \
  --data-urlencode 'filters[country][$eq]=Italy' \
  --data-urlencode 'pagination[page]=2' \
  --data-urlencode 'pagination[pageSize]=2'
```

Each backend event includes `id`, `endTime`, `sessionType`, `year`, `country`,
Boolean `settled`, and a `market` array. The backend derives `settled` from
persisted outcomes. Each market item contains `name`, `number`, `quoteId`,
and integer `odds` of 2–4. A listing generates new random, persisted quotes;
older quotes remain usable for the same session and driver until settlement.
Listing a settled session can still issue quotes, but bets on it are rejected.

### Place a bet

Obtain a `quoteId` from a listing, then replace `<quote-id>` below with the
quote for driver 11 in event `101`:

```sh
curl -sS 'http://localhost:8080/api/events'
curl -sS -X POST 'http://localhost:8080/api/bets' \
  -H 'Content-Type: application/json' \
  -d '{"data":{"userId":1,"eventId":"101","driverId":11,"stake":10.50,"quoteId":"<quote-id>"}}'
```

The stake must be positive, have at most two decimal places, and not exceed
the user's balance. Unknown users, mismatched quotes, insufficient funds, and
settled sessions are rejected. A past end time alone does not close betting.
On success, `data` contains the bet `id`, `userId`, `eventId`, `driverId`,
`quoteId`, and locked-in `odds`; `meta` is empty. The debit and pending bet
are persisted together. The response does not include the new balance.

### Submit an outcome

```sh
curl -sS -X POST 'http://localhost:8080/api/events/101/outcome' \
  -H 'Content-Type: application/json' \
  -d '{"data":{"winnerDriverId":11}}'
```

For a first submission, the session must exist in the mock, its end time must
have passed, and the winner must have participated. Success returns
`{"data":{"eventId":"101","winnerDriverId":11},"meta":{}}`. Winning bets are
marked `won` and credited stake multiplied by locked-in odds, including the
stake; others become `lost`. Repeating the same winner succeeds without
another payout, even if the mock is unavailable. A conflicting winner returns
HTTP 409. Unknown sessions return 404, invalid outcomes 400, and an unavailable
or invalid upstream response returns 502.

Application-level API errors use `data: null` and an `error` object containing
`status`, `name`, `message`, and `details`. Framework-level errors such as
unknown routes, unsupported methods, and unexpected server failures use the
same envelope. Internal failure details are not returned to callers. For example:

```json
{"data":null,"error":{"status":400,"name":"ValidationError","message":"Invalid collection parameter","details":{}}}
```

## Default mock fixtures

These are synthetic, stable fixtures, not a historical F1 dataset. All IDs
are strings; timestamps below are UTC. Drivers are `{name, number}` objects.

| ID | Type | Year | Country | End time | Participants |
|---|---|---:|---|---|---|
| `monza-2023-race` | race | 2023 | Italy | `2023-09-03T15:00:00Z` | Alice Example 11, Bob Example 22 |
| `monza-2023-practice` | practice | 2023 | Italy | `2023-09-01T12:30:00Z` | none (`participants: []`) |
| `101` | race | 2023 | United Kingdom | `2023-07-09T15:00:00Z` | Alice Example 11, Bob Example 22 |
| `italy-2023-race-2` | race | 2023 | Italy | `2023-08-20T15:00:00Z` | Alice Example 11, Bob Example 22 |
| `italy-2023-race-3` | race | 2023 | Italy | `2023-09-10T15:00:00Z` | Alice Example 11, Bob Example 22 |

The mock practice fixture has an explicit empty `participants` array; the
backend displays an empty market and rejects any proposed winner as a
nonparticipant (HTTP 400). Fixture order is the list order above. Test-only
mock and deterministic-odds artifacts are separate from
production JARs; see
the [acceptance test guide](../acceptance-tests/README.md).

## Test workflow

Run all Java module tests, including the PostgreSQL integration tests, with:

```sh
./scripts/test-all.sh
```

By default this safely creates or reuses an owned Docker PostgreSQL container
and runs tests against the separate `f1_betting_test` database. The database is
retained after the tests. Never use `f1_betting` for tests. You can instead set
`TEST_DATABASE_URL` to an already-running dedicated database whose name is
exactly `f1_betting_test`; `TEST_DATABASE_USER` and `TEST_DATABASE_PASSWORD`
default to `f1`. If that explicit database is unavailable, the script fails
rather than provisioning or falling back to another database. The workflow
removes `DATABASE_URL` before invoking Gradle and checks that both services
produced test reports and all six PostgreSQL integration test classes ran.

The acceptance suite is a separate JavaScript project. Install its locked
dependencies and run it from `acceptance-tests/`:

```sh
cd acceptance-tests
npm ci
npm test
```

It uses uniquely named disposable `f1_acceptance` databases for scenario
fixtures and writes `acceptance-tests/reports/cucumber-report.html`. See the
[acceptance test guide](../acceptance-tests/README.md) for runtime details and
other commands.

## Smoke-test workflow and data

The smoke script assumes both services and PostgreSQL are already running. It
does not start or stop services, containers, or databases. It accepts only a
loopback PostgreSQL connection to the dedicated `f1_betting_smoke` database
(or the disposable `f1_acceptance` database used by acceptance tests), verifies
the connected database identity and fresh smoke fixture, and refuses
`f1_betting`, `f1_betting_test`, remote hosts, or a fixture that has already
been used.

For a manual local run, start an isolated smoke database and services using
distinct resource names, ports, and workflow state from the default local
environment:

```sh
export LOCAL_POSTGRES_CONTAINER=f1-betting-smoke-1
export LOCAL_POSTGRES_DB=f1_betting_smoke
export LOCAL_POSTGRES_PORT=55432
export BACKEND_PORT=8082
export MOCK_F1_PORT=8083
export LOCAL_WORKFLOW_STATE_DIR="$HOME/.local/state/f1-local-workflow/f1-betting-smoke-1"
export DATABASE_URL=jdbc:postgresql://127.0.0.1:55432/f1_betting_smoke
./scripts/start-local.sh
```

Install the acceptance project's dependencies once (the smoke script uses its
pinned PostgreSQL client library), then run the smoke test with the same
database and service settings:

```sh
(cd acceptance-tests && npm ci)
SMOKE_BACKEND_URL=http://127.0.0.1:8082 \
SMOKE_MOCK_F1_URL=http://127.0.0.1:8083 \
SMOKE_DATABASE_URL=jdbc:postgresql://127.0.0.1:55432/f1_betting_smoke \
SMOKE_DATABASE_NAME=f1_betting_smoke \
SMOKE_DATABASE_USER=f1 \
SMOKE_DATABASE_PASSWORD=f1 \
SMOKE_USER_ID=1 \
SMOKE_EVENT_ID=101 \
SMOKE_DRIVER_ID=11 \
SMOKE_STAKE=1.00 \
./scripts/smoke-test.sh
./scripts/stop-local.sh
```

User IDs 1 and 2 are seeded with EUR 100 on a fresh database. Session `101` is
a synthetic, already-finished race with drivers 11 and 22; the smoke workflow
uses user 1, places EUR 1 on driver 11, and settles the event. Discovery
persists market quotes; betting persists a bet and debits the stake; settlement
persists the outcome, updates bet status, and credits the winning payout
(including the stake). These changes remain in the dedicated database after
the run. A second run against the same fixture is refused; provision a new,
separately named dedicated smoke container/database for another run and retain
the previous data if it is needed. The script never resets or deletes data.
If a failure occurs after bet placement, inspect the dedicated database before
reusing it because a pending bet or other partial mutation may remain.

Keep the smoke database, state directory, and ports distinct from the ordinary
`f1_betting` application database and from `f1_betting_test`. The default
`start-local.sh` configuration is for local application development, not for
smoke tests.

Quote retention is not bounded. Pagination reads all upstream pages into
memory, and no maximum page size smaller than the integer limit is enforced.
