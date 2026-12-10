package com.example.betting.controllers;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "spring.flyway.enabled=false")
@Import(FrameworkErrorHttpTest.FailingEndpoint.class)
class FrameworkErrorHttpTest {
    @LocalServerPort int port;
    private final HttpClient client = HttpClient.newHttpClient();
    private final ObjectMapper json = new ObjectMapper();

    @TestConfiguration
    static class FailingEndpoint {
        @Bean TestController testController() { return new TestController(); }
    }

    @RestController
    static class TestController {
        @GetMapping("/api/test-failure")
        void fail() { throw new IllegalStateException("private internal details"); }
    }

    private HttpResponse<String> send(String method, String path, String contentType) throws Exception {
        var builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path));
        if (contentType != null) builder.header("Content-Type", contentType);
        builder.method(method, method.equals("GET") ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofString("{}"));
        return client.send(builder.build(), HttpResponse.BodyHandlers.ofString());
    }

    private void assertError(HttpResponse<String> response, int status) throws Exception {
        assertEquals(status, response.statusCode());
        JsonNode body = json.readTree(response.body());
        assertTrue(body.has("data") && body.get("data").isNull());
        assertEquals(status, body.path("error").path("status").asInt());
        assertFalse(body.path("error").path("name").asText().isBlank());
        assertFalse(body.path("error").path("message").asText().isBlank());
        assertTrue(body.path("error").path("details").isObject());
    }

    @Test
    void reportsUnknownRoutesWithTheErrorEnvelope() throws Exception {
        assertError(send("GET", "/api/does-not-exist", null), 404);
    }

    @Test
    void reportsUnsupportedMethodsWithTheErrorEnvelope() throws Exception {
        assertError(send("POST", "/api/events", "application/json"), 405);
    }

    @Test
    void reportsUnsupportedMediaTypesWithTheErrorEnvelope() throws Exception {
        assertError(send("POST", "/api/bets", "text/plain"), 415);
    }

    @Test
    void hidesInternalDetailsInUnexpectedErrorResponses() throws Exception {
        var response = send("GET", "/api/test-failure", null);
        assertError(response, 500);
        assertFalse(response.body().contains("private internal details"));
    }

    @Test
    void reportsUnknownRoutesAsJsonEvenForHtmlAccept() throws Exception {
        var response = client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/does-not-exist"))
                        .header("Accept", "text/html").GET().build(), HttpResponse.BodyHandlers.ofString());
        assertError(response, 404);
    }

    @Test
    void reportsInvalidParametersAsJsonEvenForHtmlAccept() throws Exception {
        var response = client.send(HttpRequest.newBuilder(URI.create(
                        "http://127.0.0.1:" + port + "/api/events?pagination%5Bpage%5D=0"))
                        .header("Accept", "text/html").GET().build(), HttpResponse.BodyHandlers.ofString());
        assertError(response, 400);
    }
}
