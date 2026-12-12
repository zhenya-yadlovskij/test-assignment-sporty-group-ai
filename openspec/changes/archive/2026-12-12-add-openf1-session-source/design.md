## Context

The backend lists **Sessions** through `F1SessionClient.sessions()` and uses `session(id)` for first-time manual **Settlement**. The current HTTP client deserializes the mock service's paginated envelope with embedded participants. OpenF1 instead returns separate arrays from its [Sessions](https://openf1.org/docs/#sessions) and [Drivers](https://openf1.org/docs/#drivers) endpoints. See [proposal](proposal.md), [discovery spec](specs/f1-session-discovery/spec.md), and [settlement spec](specs/session-outcome-settlement/spec.md).

```text
API caller --> Betting backend --> PostgreSQL
                   |
                   +--> Mock F1 service   (default)
                   |
                   +--> OpenF1 HTTPS API  (when selected)
```

- The backend uses one configured data source for discovery and first-time outcome validation.
- The mock F1 service stays independently runnable. The OpenF1 client talks to the external provider through the existing backend-owned boundary.
- PostgreSQL remains the source of truth for **Market quotes**, bets, and recorded outcomes. Only the backend generates odds and settles bets.

## Goals / Non-Goals

**Goals:** Return historical OpenF1 **Sessions** and their **Driver markets** through the existing event API. Preserve the mock workflows, public response shapes, filters, pagination, and quote and outcome semantics.

**Non-Goals:** Paid or real-time access, automatic winner lookup or payout, a new deployable proxy, migrating existing betting records, or mixing the two sources in one listing.

## Decisions

1. **Select the source explicitly at startup.** Add a backend configuration setting such as `F1_SOURCE=mock|openf1`, defaulting to `mock`, and use a separate OpenF1 base URL setting to support HTTP stubs. Keep `F1_SERVICE_URL` for the mock service. Reject unrecognized source values. Separate clients retain the mock transport contract and prevent a misconfigured base URL or outage from silently switching sources.
2. **Normalize data at the client boundary.** Map `session_key` to a stable opaque event ID such as `openf1-<key>`, `date_end` to an ISO UTC instant, `session_type` to the backend's lowercase convention, and `year` and `country_name` to their existing fields. Keep mock IDs as issued. Restrict results to free historical data, using OpenF1's documented window (at least 30 minutes after session end). Use `session_key` to join rosters and `full_name` and `driver_number` for driver entries. A direct lookup validates the ID namespace and exact returned key; never interpret an opaque backend ID as OpenF1's `latest` alias. Using raw numeric keys would risk collisions with stored mock IDs.
3. **Filter and page before fetching driver markets.** Preserve exact conjunctive filters and page totals over the matching catalog, with stable OpenF1 ordering by session end time and key. Separate catalog lookup from roster hydration at the client boundary so only visible rows need rosters. For OpenF1, reuse roster data across requests with a bounded cache and use meeting-level driver reads where useful; group by exact `session_key`, never assume all drivers for a meeting took part in every **Session**. Bound outbound concurrency, timeouts, and the request budget to the free-tier limits. Fetching one roster for every candidate before pagination would spend quota on sessions the user never sees. Cache upstream metadata only: assemble and validate the page before issuing new **Market quotes**, and use the existing issuance path on every listing.
4. **Distinguish empty data from failure.** Treat a successful empty array or OpenF1's specific `404` no-results response as empty for a collection or roster query; an empty exact session lookup means unknown session. Map unexpected errors, throttling, timeouts, or malformed required fields to the existing upstream error response. Ignore additive upstream fields. Treat duplicate identical driver rows as one entry; reject conflicting or invalid rows rather than offering ambiguous driver IDs. Do not retry repeatedly or fall back to mock data.
5. **Keep the existing outcome flow.** On the first submission, validate the exact **Session** and driver against the selected source. Leave stored-outcome retries and conflicts on the existing database path, before upstream lookup. Using OpenF1 results to infer winners would change the existing manual **Settlement** contract.

## Risks / Trade-offs

- Free-tier quota (currently 3 requests per second and 30 per minute), especially for cold or large pages -> Bound requests across discovery and outcome lookups, reuse historical data, and surface the existing `502` error when the requested page cannot be assembled. Use a filtered historical query for the documented demonstration.
- Upstream payload and roster coverage can change -> Validate required fields, verify mappings against representative historical payloads, and keep CI on local stubs.
- Changing sources changes which **Sessions** can be discovered or validated for a new outcome -> Keep IDs disjoint, ensure a source switch does not rewrite records, and return to the original source for new manual outcomes on its events.

## Migration Plan

Keep the current mock-backed local and Compose entry points. Document how to run the backend in OpenF1 mode and how to verify a known historical meeting with `GET /api/events`. Roll back by selecting `mock` again; both sources' betting records retain their original identifiers and storage.

## Open Questions

None for the agreed historical-only scope. Existing ADRs remain in force.
