package com.example.mockf1.fixtures;
import com.example.mockf1.MockF1Application;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.HashSet;
import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.web.servlet.context.ServletWebServerApplicationContext;
import org.springframework.web.client.RestClient;

import static org.junit.jupiter.api.Assertions.*;

class ThreeSessionAcceptanceMockTest {
    @Test
    void servesExactlyThreeRealSessionsThroughHttp() throws Exception {
        Class<?> fixtures = Class.forName("com.example.acceptance.ThreeSessionAcceptanceMockF1$Fixtures");
        try (var app = new SpringApplicationBuilder(MockF1Application.class, fixtures)
                .run("--server.port=0")) {
            int port = ((ServletWebServerApplicationContext) app).getWebServer().getPort();
            var client = RestClient.create("http://127.0.0.1:" + port);
            JsonNode response = client.get().uri("/api/sessions").retrieve().body(JsonNode.class);
            assertNotNull(response);
            assertEquals(3, response.path("data").size());
            assertEquals(3, response.path("meta").path("pagination").path("total").asInt());
            var ids = new HashSet<String>();
            for (var session : response.path("data")) {
                var id = session.path("id").asText();
                assertFalse(id.isBlank());
                assertTrue(ids.add(id));
                assertFalse(session.path("endTime").asText().isBlank());
                var detail = client.get().uri("/api/sessions/{id}", id).retrieve().body(JsonNode.class);
                assertNotNull(detail);
                assertEquals(session, detail.path("data"));
            }
        }
    }
}
