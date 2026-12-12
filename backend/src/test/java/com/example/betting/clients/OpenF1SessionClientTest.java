package com.example.betting.clients;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.RestClientException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class OpenF1SessionClientTest {
    private HttpServer server;

    private String serve(String response) throws Exception {
        return serve(response, 200);
    }

    private String serve(String response, int status) throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/sessions", exchange -> {
            byte[] body = response.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(status, body.length);
            try (var output = exchange.getResponseBody()) {
                output.write(body);
            }
        });
        server.start();
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    @AfterEach
    void stopServer() {
        if (server != null) server.stop(0);
    }

    @Test
    void normalizesHistoricalOpenF1SessionsToBackendSessions() throws Exception {
        var client = new OpenF1SessionClient(serve("""
                [{"session_key":9158,"date_end":"2023-08-27T13:30:00+00:00",
                  "session_type":"Race","year":2023,"country_name":"Netherlands"}]
                """), Clock.fixed(Instant.parse("2023-08-27T14:00:00Z"), ZoneOffset.UTC));

        var session = client.sessions().data().getFirst();

        assertEquals("openf1-9158", session.id());
        assertEquals("2023-08-27T13:30:00Z", session.endTime());
        assertEquals("race", session.sessionType());
        assertEquals(2023, session.year());
        assertEquals("Netherlands", session.country());
    }

    @Test
    void excludesSessionsUntilThirtyMinutesAfterTheirEnd() throws Exception {
        var client = new OpenF1SessionClient(serve("""
                [{"session_key":1,"date_end":"2023-08-27T13:30:00Z","session_type":"Race",
                  "year":2023,"country_name":"Belgium"},
                 {"session_key":2,"date_end":"2023-08-27T13:30:01Z","session_type":"Race",
                  "year":2023,"country_name":"Belgium"}]
                """), Clock.fixed(Instant.parse("2023-08-27T14:00:00Z"), ZoneOffset.UTC));

        var sessions = client.sessions().data();

        assertEquals(1, sessions.size());
        assertEquals("openf1-1", sessions.getFirst().id());
    }

    @Test
    void treatsOpenF1NoResultsAsAnEmptyCollection() throws Exception {
        var client = new OpenF1SessionClient(serve("{\"detail\":\"Not found\"}", 404));

        assertEquals(0, client.sessions().data().size());
    }

    @Test
    void reportsUnexpectedUpstreamFailures() throws Exception {
        var client = new OpenF1SessionClient(serve("{}", 429));

        assertThrows(RestClientException.class, client::sessions);
    }

    @Test
    void rejectsSessionsWithMissingRequiredFields() throws Exception {
        var client = new OpenF1SessionClient(serve("""
                [{"session_key":9158,"date_end":"2023-08-27T13:30:00Z",
                  "session_type":"Race","year":2023}]
                """));

        assertThrows(RestClientException.class, client::sessions);
    }

    @Test
    void reportsMalformedUpstreamJson() throws Exception {
        var client = new OpenF1SessionClient(serve("[not-json]"));

        assertThrows(RestClientException.class, client::sessions);
    }

    @Test
    void looksUpAnExactOpenF1SessionAndItsExactRoster() throws Exception {
        var sessionQuery = new java.util.concurrent.atomic.AtomicReference<String>();
        var rosterQuery = new java.util.concurrent.atomic.AtomicReference<String>();
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/sessions", exchange -> {
            sessionQuery.set(exchange.getRequestURI().getRawQuery());
            respond(exchange, """
                    [{"session_key":9158,"date_end":"2023-08-27T13:30:00+00:00",
                      "session_type":"Race","year":2023,"country_name":"Netherlands"}]
                    """, 200);
        });
        server.createContext("/v1/drivers", exchange -> {
            rosterQuery.set(exchange.getRequestURI().getRawQuery());
            respond(exchange, """
                    [{"session_key":9158,"driver_number":44,"full_name":"Lewis Hamilton"},
                     {"session_key":9159,"driver_number":1,"full_name":"Max Verstappen"}]
                    """, 200);
        });
        server.start();
        var client = new OpenF1SessionClient("http://127.0.0.1:" + server.getAddress().getPort(),
                Clock.fixed(Instant.parse("2023-08-27T15:00:00Z"), ZoneOffset.UTC));

        var session = client.session("openf1-9158");

        assertEquals("session_key=9158", sessionQuery.get());
        assertEquals("session_key=9158", rosterQuery.get());
        assertEquals("openf1-9158", session.id());
        assertEquals("2023-08-27T13:30:00Z", session.endTime());
        assertEquals(List.of(new F1SessionClient.Participant("Lewis Hamilton", 44)), session.participants());
    }

    @Test
    void rejectsUnknownOpenF1SessionsAndNonOpenF1Identifiers() throws Exception {
        var requests = new AtomicInteger();
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/sessions", exchange -> {
            requests.incrementAndGet();
            respond(exchange, """
                    [{"session_key":999998,"date_end":"2023-08-27T13:30:00Z","session_type":"Race",
                      "year":2023,"country_name":"Netherlands"}]
                    """, 200);
        });
        server.start();
        var client = new OpenF1SessionClient("http://127.0.0.1:" + server.getAddress().getPort());

        assertThrows(com.example.betting.exceptions.UnknownSessionException.class,
                () -> client.session("openf1-999999"));
        assertThrows(com.example.betting.exceptions.UnknownSessionException.class,
                () -> client.session("101"));
        assertThrows(com.example.betting.exceptions.UnknownSessionException.class,
                () -> client.session("openf1-latest"));

        assertEquals(1, requests.get());
    }

    @Test
    void rejectsRosterFailureDuringExactSessionLookup() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/sessions", exchange -> respond(exchange, """
                [{"session_key":9158,"date_end":"2023-08-27T13:30:00Z","session_type":"Race",
                  "year":2023,"country_name":"Netherlands"}]
                """, 200));
        server.createContext("/v1/drivers", exchange -> respond(exchange, "{}", 429));
        server.start();
        var client = new OpenF1SessionClient("http://127.0.0.1:" + server.getAddress().getPort());

        assertThrows(RestClientException.class, () -> client.session("openf1-9158"));
    }

    @Test
    void reportsMalformedExactSessionDataAsAnUpstreamFailure() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/sessions", exchange -> respond(exchange, """
                [{"session_key":9158,"date_end":"2023-08-27T13:30:00Z","session_type":"Race",
                  "year":2023}]
                """, 200));
        server.start();
        var client = new OpenF1SessionClient("http://127.0.0.1:" + server.getAddress().getPort());

        assertThrows(RestClientException.class, () -> client.session("openf1-9158"));
    }

    @Test
    void loadsRosterOnlyWhenRequestedForASession() throws Exception {
        var rosterCalls = new AtomicInteger();
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/sessions", exchange -> respond(exchange, """
                [{"session_key":101,"date_end":"2023-08-27T13:30:00Z","session_type":"Race",
                  "year":2023,"country_name":"Belgium","meeting_key":77},
                 {"session_key":102,"date_end":"2023-08-27T14:30:00Z","session_type":"Race",
                  "year":2023,"country_name":"Belgium","meeting_key":77}]
                """, 200));
        server.createContext("/v1/drivers", exchange -> {
            rosterCalls.incrementAndGet();
            respond(exchange, """
                    [{"session_key":101,"driver_number":44,"full_name":"Lewis Hamilton"},
                     {"session_key":102,"driver_number":1,"full_name":"Max Verstappen"}]
                    """, 200);
        });
        server.start();
        var client = new OpenF1SessionClient("http://127.0.0.1:" + server.getAddress().getPort(),
                Clock.fixed(Instant.parse("2023-08-27T15:00:00Z"), ZoneOffset.UTC));

        var catalog = client.sessions();
        assertEquals(0, rosterCalls.get());
        var visible = client.hydrateParticipants(List.of(catalog.data().getFirst()));

        assertEquals(1, rosterCalls.get());
        assertEquals(List.of(new F1SessionClient.Participant("Lewis Hamilton", 44)),
                visible.getFirst().participants());
    }

    @Test
    void groupsMeetingRowsByExactSessionAndReusesTheMeetingRoster() throws Exception {
        var rosterCalls = new AtomicInteger();
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/sessions", exchange -> respond(exchange, """
                [{"session_key":101,"date_end":"2023-08-27T13:30:00Z","session_type":"Race",
                  "year":2023,"country_name":"Belgium","meeting_key":77},
                 {"session_key":102,"date_end":"2023-08-27T14:30:00Z","session_type":"Practice",
                  "year":2023,"country_name":"Belgium","meeting_key":77}]
                """, 200));
        server.createContext("/v1/drivers", exchange -> {
            rosterCalls.incrementAndGet();
            assertEquals("meeting_key=77", exchange.getRequestURI().getRawQuery());
            respond(exchange, """
                    [{"session_key":101,"driver_number":44,"full_name":"Lewis Hamilton"},
                     {"session_key":102,"driver_number":1,"full_name":"Max Verstappen"},
                     {"session_key":102,"driver_number":1,"full_name":"Max Verstappen"}]
                    """, 200);
        });
        server.start();
        var client = new OpenF1SessionClient("http://127.0.0.1:" + server.getAddress().getPort(),
                Clock.fixed(Instant.parse("2023-08-27T15:00:00Z"), ZoneOffset.UTC));
        var catalog = client.sessions().data();

        var first = client.hydrateParticipants(catalog);
        var nextListing = client.hydrateParticipants(catalog);

        assertEquals(List.of(new F1SessionClient.Participant("Lewis Hamilton", 44)),
                first.get(0).participants());
        assertEquals(List.of(new F1SessionClient.Participant("Max Verstappen", 1)),
                first.get(1).participants());
        assertEquals(first.stream().map(F1SessionClient.Session::participants).toList(),
                nextListing.stream().map(F1SessionClient.Session::participants).toList());
        assertEquals(1, rosterCalls.get());
    }

    @Test
    void rejectsMalformedRosterRows() throws Exception {
        var client = rosterClient("""
                [{"session_key":101,"driver_number":44,"full_name":""}]
                """, 200);
        var session = client.sessions().data().getFirst();

        assertThrows(RestClientException.class, () -> client.hydrateParticipants(List.of(session)));
    }

    @Test
    void rejectsConflictingDuplicateDriverNumbers() throws Exception {
        var client = rosterClient("""
                [{"session_key":101,"driver_number":44,"full_name":"Lewis Hamilton"},
                 {"session_key":101,"driver_number":44,"full_name":"Different Driver"}]
                """, 200);
        var session = client.sessions().data().getFirst();

        assertThrows(RestClientException.class, () -> client.hydrateParticipants(List.of(session)));
    }

    @Test
    void treatsSuccessfulEmptyRosterAsNoParticipants() throws Exception {
        var client = rosterClient("[]", 200);

        assertEquals(List.of(), client.hydrateParticipants(client.sessions().data()).getFirst().participants());
    }

    @Test
    void treatsRosterNotFoundAsNoParticipants() throws Exception {
        var client = rosterClient("{\"detail\":\"Not found\"}", 404);

        assertEquals(List.of(), client.hydrateParticipants(client.sessions().data()).getFirst().participants());
    }

    @Test
    void treatsUppercaseRosterNotFoundAsNoParticipants() throws Exception {
        var client = rosterClient("{\"detail\":\"Not Found\"}", 404);

        assertEquals(List.of(), client.hydrateParticipants(client.sessions().data()).getFirst().participants());
    }

    @Test
    void rejectsRosterNotFoundResponsesOtherThanDocumentedNoResults() throws Exception {
        var client = rosterClient("{\"detail\":\"Provider error\"}", 404);

        assertThrows(RestClientException.class, () -> client.hydrateParticipants(client.sessions().data()));
    }

    @Test
    void rejectsRateLimitedRosterInsteadOfReturningPartialSessions() throws Exception {
        var client = rosterClient("{}", 429);

        assertThrows(RestClientException.class, () -> client.hydrateParticipants(client.sessions().data()));
    }

    @Test
    void keepsRosterCachesIsolatedBetweenClientFixtures() throws Exception {
        var firstClient = rosterClient("""
                [{"session_key":101,"driver_number":44,"full_name":"Lewis Hamilton"}]
                """, 200);
        var session = firstClient.sessions().data().getFirst();
        var firstRoster = firstClient.hydrateParticipants(List.of(session)).getFirst().participants();
        server.stop(0);

        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/sessions", exchange -> respond(exchange, """
                [{"session_key":101,"date_end":"2023-08-27T13:30:00Z","session_type":"Race",
                  "year":2023,"country_name":"Belgium","meeting_key":77}]
                """, 200));
        server.createContext("/v1/drivers", exchange -> respond(exchange, """
                [{"session_key":101,"driver_number":1,"full_name":"Max Verstappen"}]
                """, 200));
        server.start();
        var secondClient = new OpenF1SessionClient("http://127.0.0.1:" + server.getAddress().getPort(),
                Clock.fixed(Instant.parse("2023-08-27T15:00:00Z"), ZoneOffset.UTC));
        var secondRoster = secondClient.hydrateParticipants(secondClient.sessions().data()).getFirst().participants();

        assertEquals(List.of(new F1SessionClient.Participant("Lewis Hamilton", 44)), firstRoster);
        assertEquals(List.of(new F1SessionClient.Participant("Max Verstappen", 1)), secondRoster);
    }

    @Test
    void rejectsRosterPagesThatWouldExceedTheFreeTierRequestBudget() throws Exception {
        var catalogJson = new StringBuilder("[");
        for (int i = 1; i <= 26; i++) {
            if (i > 1) catalogJson.append(",");
            catalogJson.append("""
                    {"session_key":%d,"meeting_key":%d,"date_end":"2023-08-27T13:30:00Z",
                     "session_type":"Race","year":2023,"country_name":"Belgium"}
                    """.formatted(i, i));
        }
        catalogJson.append("]");
        var client = rosterClient(catalogJson.toString(), "[]", 200);

        assertThrows(RestClientException.class, () -> client.hydrateParticipants(client.sessions().data()));
    }

    private OpenF1SessionClient rosterClient(String roster, int rosterStatus) throws Exception {
        return rosterClient("""
                [{"session_key":101,"date_end":"2023-08-27T13:30:00Z","session_type":"Race",
                  "year":2023,"country_name":"Belgium","meeting_key":77}]
                """, roster, rosterStatus);
    }

    private OpenF1SessionClient rosterClient(String sessions, String roster, int rosterStatus) throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/sessions", exchange -> respond(exchange, sessions, 200));
        server.createContext("/v1/drivers", exchange -> respond(exchange, roster, rosterStatus));
        server.start();
        return new OpenF1SessionClient("http://127.0.0.1:" + server.getAddress().getPort(),
                Clock.fixed(Instant.parse("2023-08-27T15:00:00Z"), ZoneOffset.UTC));
    }

    private static void respond(com.sun.net.httpserver.HttpExchange exchange, String body, int status)
            throws java.io.IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        try (var output = exchange.getResponseBody()) {
            output.write(bytes);
        }
    }
}
