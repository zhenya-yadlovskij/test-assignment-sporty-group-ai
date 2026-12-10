# F1 betting service guide

This repository contains two independent Java 17 / Spring Boot 3.5.7 HTTP
applications: the betting backend and a mock F1 service. The backend owns
quotes, users, bets, and outcomes in PostgreSQL. It obtains session and driver
data from the mock over a configurable HTTP boundary. There is no frontend,
real F1 provider, authentication, user registration, deposit, or withdrawal.
Caller-provided user IDs are trusted; this is not suitable for real-money or
public deployment.

## Build and start locally

Prerequisites: JDK 17, a running PostgreSQL server, and network access on the
first Gradle build. Docker is optional if PostgreSQL is already available.
From the repository root:

```sh
./gradlew build
docker run --name f1-postgres -e POSTGRES_DB=f1_betting \
  -e POSTGRES_USER=f1 -e POSTGRES_PASSWORD=f1 -p 5432:5432 -d postgres:16
```

In separate terminals:

```sh
./gradlew :mock-f1-service:bootRun
./gradlew :backend:bootRun
```

Alternatively, after `./gradlew build`, run
`java -jar mock-f1-service/build/libs/mock-f1-service.jar` and
`java -jar backend/build/libs/backend.jar`. The mock can run without the
backend or PostgreSQL. The backend needs PostgreSQL at startup for Flyway
migrations; discovery and first-time outcome validation also need the mock.
An identical retry of a persisted outcome does not need the mock.

To stop the example database use `docker stop f1-postgres`; restart it with
`docker start f1-postgres`. Removing the container also removes its
container-local data unless a volume was configured.

| Environment variable | Service | Default | Meaning |
|---|---|---|---|
| `MOCK_F1_PORT` | mock | `8081` | HTTP port |
| `BACKEND_PORT` | backend | `8080` | HTTP port |
| `DATABASE_URL` | backend | `jdbc:postgresql://localhost:5432/f1_betting` | JDBC URL |
| `DATABASE_USER` | backend | `f1` | PostgreSQL user |
| `DATABASE_PASSWORD` | backend | `f1` | PostgreSQL password |
| `F1_SERVICE_URL` | backend | `http://localhost:8081` | Mock F1 HTTP base URL |

These database credentials are local-development examples, not production
secrets. Spring Boot configuration and command-line overrides also apply. The
backend HTTP adapter currently uses two-second connection and read timeouts.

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

## Tests and current limitations

`./gradlew test` runs Java tests; PostgreSQL-backed tests are skipped unless
`TEST_DATABASE_URL` is set. Against a **disposable** database, set that
variable to a JDBC URL and optionally set `TEST_DATABASE_USER` and
`TEST_DATABASE_PASSWORD` (both default to `f1`). Those tests create schemas,
modify data, and some operate on the configured database's default schema; do
not point them at a database containing data you need.

The acceptance project, commands, prerequisites, and HTML report location are
documented in [acceptance-tests/README.md](../acceptance-tests/README.md).

Quote retention is not bounded. Pagination reads all upstream pages into
memory, and no maximum page size smaller than the integer limit is enforced.
