package com.example.betting.controllers;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {"spring.flyway.enabled=false", "f1.source=openf1"})
@AutoConfigureMockMvc
class OpenF1PageRosterTest {
    private static final AtomicInteger rosterCalls = new AtomicInteger();
    private static final HttpServer upstream = startUpstream();

    @Autowired MockMvc http;
    @MockitoBean JdbcTemplate database;

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("f1.openf1.base-url", () -> "http://127.0.0.1:" + upstream.getAddress().getPort());
    }

    private static HttpServer startUpstream() {
        try {
            var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/v1/sessions", exchange -> respond(exchange, """
                    [{"session_key":1,"meeting_key":10,"date_end":"2023-08-27T13:30:00Z",
                      "session_type":"Race","year":2023,"country_name":"Belgium"},
                     {"session_key":2,"meeting_key":20,"date_end":"2023-08-27T14:30:00Z",
                      "session_type":"Race","year":2023,"country_name":"Belgium"},
                     {"session_key":3,"meeting_key":30,"date_end":"2023-08-27T15:30:00Z",
                      "session_type":"Race","year":2023,"country_name":"Belgium"}]
                    """, 200));
            server.createContext("/v1/drivers", exchange -> {
                rosterCalls.incrementAndGet();
                respond(exchange, "[]", 200);
            });
            server.start();
            return server;
        } catch (Exception error) {
            throw new IllegalStateException(error);
        }
    }

    @AfterAll
    static void stopUpstream() {
        upstream.stop(0);
    }

    @Test
    void resolvesRostersForTheRequestedPageOnly() throws Exception {
        rosterCalls.set(0);
        when(database.queryForObject(anyString(), eq(Boolean.class), any())).thenReturn(false);

        http.perform(get("/api/events")
                        .param("pagination[page]", "2")
                        .param("pagination[pageSize]", "1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value("openf1-2"))
                .andExpect(jsonPath("$.data[0].market").isEmpty());

        org.junit.jupiter.api.Assertions.assertEquals(1, rosterCalls.get());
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
