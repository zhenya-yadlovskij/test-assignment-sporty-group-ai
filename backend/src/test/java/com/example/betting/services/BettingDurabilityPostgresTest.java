package com.example.betting.services;
import com.example.betting.BettingApplication;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.DriverManager;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.web.servlet.context.ServletWebServerApplicationContext;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.junit.jupiter.api.Assertions.*;

@EnabledIfEnvironmentVariable(named = "TEST_DATABASE_URL", matches = ".+")
class BettingDurabilityPostgresTest {
    private final String schema = "durability_" + UUID.randomUUID().toString().replace("-", "");
    private final String url = System.getenv("TEST_DATABASE_URL");
    private final String user = System.getenv().getOrDefault("TEST_DATABASE_USER", "f1");
    private final String password = System.getenv().getOrDefault("TEST_DATABASE_PASSWORD", "f1");
    private final HttpClient client = HttpClient.newHttpClient();
    private final ObjectMapper json = new ObjectMapper();
    private final AtomicBoolean offline = new AtomicBoolean();
    private final AtomicInteger upstreamCalls = new AtomicInteger();
    private HttpServer upstream;

    @BeforeEach
    void startIsolatedDependencies() throws Exception {
        try (var connection = DriverManager.getConnection(url, user, password);
             var statement = connection.createStatement()) {
            statement.execute("create schema " + schema);
        }
        upstream = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        upstream.createContext("/api/sessions", exchange -> {
            upstreamCalls.incrementAndGet();
            if (offline.get()) {
                exchange.sendResponseHeaders(503, -1);
                exchange.close();
                return;
            }
            String session = """
                    {"id":"durable-session","endTime":"2020-01-01T00:00:00Z",
                     "sessionType":"race","year":2020,"country":"Italy",
                     "participants":[{"name":"Alice Example","number":11}]}
                    """;
            String body = exchange.getRequestURI().getPath().equals("/api/sessions")
                    ? "{\"data\":[" + session + "],\"meta\":{\"pagination\":{\"page\":1,\"pageSize\":25,\"pageCount\":1,\"total\":1}}}"
                    : "{\"data\":" + session + ",\"meta\":{}}";
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, bytes.length);
            try (var output = exchange.getResponseBody()) { output.write(bytes); }
        });
        upstream.start();
    }

    @AfterEach
    void cleanup() throws Exception {
        if (upstream != null) upstream.stop(0);
        try (var connection = DriverManager.getConnection(url, user, password);
             var statement = connection.createStatement()) {
            statement.execute("drop schema if exists " + schema + " cascade");
        }
    }

    private ConfigurableApplicationContext startBackend() {
        String separator = url.contains("?") ? "&" : "?";
        return new SpringApplicationBuilder(BettingApplication.class).run(
                "--server.port=0",
                "--spring.datasource.url=" + url + separator + "currentSchema=" + schema,
                "--spring.datasource.username=" + user,
                "--spring.datasource.password=" + password,
                "--spring.flyway.default-schema=" + schema,
                "--f1.service.base-url=http://127.0.0.1:" + upstream.getAddress().getPort());
    }

    private String address(ConfigurableApplicationContext app) {
        return "http://127.0.0.1:" + ((ServletWebServerApplicationContext) app).getWebServer().getPort();
    }

    private HttpResponse<String> get(String url) throws Exception {
        return client.send(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(5)).GET().build(),
                HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> post(String url, String body) throws Exception {
        return client.send(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(5))
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(body)).build(),
                HttpResponse.BodyHandlers.ofString());
    }

    private record BetFixture(UUID betId, UUID quoteId, int odds) {}

    private BetFixture placeBet(ConfigurableApplicationContext app) throws Exception {
        String base = address(app);
        var listing = get(base + "/api/events");
        assertEquals(200, listing.statusCode());
        JsonNode offer = json.readTree(listing.body()).path("data").get(0).path("market").get(0);
        String quote = offer.path("quoteId").asText();
        int odds = offer.path("odds").asInt();
        var bet = post(base + "/api/bets", """
                {"data":{"userId":1,"eventId":"durable-session","driverId":11,"stake":10,"quoteId":"%s"}}
                """.formatted(quote));
        assertEquals(200, bet.statusCode());
        return new BetFixture(UUID.fromString(json.readTree(bet.body()).path("data").path("id").asText()),
                UUID.fromString(quote), odds);
    }

    private HttpResponse<String> submitOutcome(ConfigurableApplicationContext app) throws Exception {
        return post(address(app) + "/api/events/durable-session/outcome", "{\"data\":{\"winnerDriverId\":11}}");
    }

    @Test
    void preservesQuotesBetsOutcomesAndBalancesAcrossBackendRestart() throws Exception {
        BetFixture fixture;
        try (var app = startBackend()) {
            fixture = placeBet(app);
            assertEquals(200, submitOutcome(app).statusCode());
        }
        try (var app = startBackend()) {
            var db = app.getBean(JdbcTemplate.class);
            var quote = db.queryForMap("select event_id,driver_number,odds from market_quotes where id=?", fixture.quoteId());
            assertEquals("durable-session", quote.get("event_id"));
            assertEquals(11, quote.get("driver_number"));
            assertEquals(fixture.odds(), quote.get("odds"));
            var bet = db.queryForMap("select quote_id,stake_cents,odds,status from bets where id=?", fixture.betId());
            assertEquals(fixture.quoteId(), bet.get("quote_id"));
            assertEquals(1000L, bet.get("stake_cents"));
            assertEquals(fixture.odds(), bet.get("odds"));
            assertEquals("won", bet.get("status"));
            assertEquals(9000L + 1000L * fixture.odds(),
                    db.queryForObject("select balance_cents from betting_users where id=1", Long.class));
            assertEquals(11, db.queryForObject(
                    "select winning_driver_number from session_outcomes where event_id='durable-session'", Integer.class));
        }
    }

    @Test
    void retryingARealSettlementWhenUpstreamIsDownDoesNotPayAgain() throws Exception {
        try (var app = startBackend()) {
            var fixture = placeBet(app);
            assertEquals(200, submitOutcome(app).statusCode());
            var db = app.getBean(JdbcTemplate.class);
            long balance = db.queryForObject("select balance_cents from betting_users where id=1", Long.class);
            assertEquals(9000L + 1000L * fixture.odds(), balance);
            int callsBeforeRetry = upstreamCalls.get();
            offline.set(true);

            var retry = submitOutcome(app);

            assertEquals(200, retry.statusCode());
            assertEquals(11, json.readTree(retry.body()).path("data").path("winnerDriverId").asInt());
            assertEquals(callsBeforeRetry, upstreamCalls.get());
            assertEquals(balance, db.queryForObject("select balance_cents from betting_users where id=1", Long.class));
            assertEquals("won", db.queryForObject("select status from bets where id=?", String.class, fixture.betId()));
            assertEquals(1, db.queryForObject("select count(*) from session_outcomes where event_id='durable-session'",
                    Integer.class));
        }
    }

    @Test
    void upstreamFailureLeavesAnExistingBetAndBalanceUnchanged() throws Exception {
        try (var app = startBackend()) {
            var fixture = placeBet(app);
            var db = app.getBean(JdbcTemplate.class);
            int callsBefore = upstreamCalls.get();
            offline.set(true);

            var response = submitOutcome(app);

            assertEquals(502, response.statusCode());
            assertEquals(502, json.readTree(response.body()).path("error").path("status").asInt());
            assertEquals(callsBefore + 1, upstreamCalls.get());
            assertEquals(9000L, db.queryForObject("select balance_cents from betting_users where id=1", Long.class));
            assertEquals("pending", db.queryForObject("select status from bets where id=?", String.class, fixture.betId()));
            assertEquals(0, db.queryForObject("select count(*) from session_outcomes where event_id='durable-session'",
                    Integer.class));
            assertEquals(1, db.queryForObject("select count(*) from market_quotes where id=?", Integer.class, fixture.quoteId()));
        }
    }

    @Test
    void settlementRollsBackOutcomeAndCreditWhenBetUpdateFails() throws Exception {
        try (var app = startBackend()) {
            var fixture = placeBet(app);
            var db = app.getBean(JdbcTemplate.class);
            db.execute("""
                    CREATE FUNCTION reject_settlement() RETURNS trigger LANGUAGE plpgsql AS $$
                    BEGIN RAISE EXCEPTION 'injected update failure'; END $$
                    """);
            db.execute("CREATE TRIGGER reject_settlement BEFORE UPDATE ON bets FOR EACH ROW EXECUTE FUNCTION reject_settlement()");

            var response = submitOutcome(app);

            assertEquals(500, response.statusCode());
            var error = json.readTree(response.body());
            assertTrue(error.has("data") && error.path("data").isNull());
            assertEquals(500, error.path("error").path("status").asInt());
            assertFalse(error.path("error").path("name").asText().isBlank());
            assertFalse(error.path("error").path("message").asText().isBlank());
            assertTrue(error.path("error").path("details").isObject());
            assertFalse(response.body().contains("injected update failure"));
            assertEquals(9000L, db.queryForObject("select balance_cents from betting_users where id=1", Long.class));
            assertEquals("pending", db.queryForObject("select status from bets where id=?", String.class, fixture.betId()));
            assertEquals(0, db.queryForObject("select count(*) from session_outcomes where event_id='durable-session'",
                    Integer.class));
        }
    }
}
