package com.example.betting.controllers;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = "spring.flyway.enabled=false")
@AutoConfigureMockMvc
class EventCollectionTest {
    private static final AtomicInteger requests = new AtomicInteger();
    private static final HttpServer upstream = startUpstream();

    @Autowired
    MockMvc http;
    @MockitoBean
    JdbcTemplate database;

    @BeforeEach
    void allowQuoteInserts() {
        when(database.update(anyString(), any(), any(), any(), any())).thenReturn(1);
    }

    private static HttpServer startUpstream() {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/api/sessions", exchange -> {
                requests.incrementAndGet();
                byte[] body = """
                        {"data":[{"id":"test-session","endTime":"2024-01-01T12:00:00Z",
                                  "participants":[{"name":"Charlie Test","number":7},{"name":"Dana Test","number":9}]}],
                         "meta":{"pagination":{"page":1,"pageSize":25,"pageCount":1,"total":1}}}
                        """.getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, body.length);
                try (var output = exchange.getResponseBody()) {
                    output.write(body);
                }
            });
            server.start();
            return server;
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("f1.service.base-url", () -> "http://127.0.0.1:" + upstream.getAddress().getPort());
    }

    @AfterAll
    static void stopUpstream() {
        upstream.stop(0);
    }

    @Test
    void returnsSessionsRetrievedFromTheConfiguredHttpService() throws Exception {
        int previousRequests = requests.get();
        http.perform(get("/api/events"))
                .andExpect(status().isOk())
                .andExpect(content().contentTypeCompatibleWith("application/json"))
                .andExpect(jsonPath("$.data[0].id").value("test-session"))
                .andExpect(jsonPath("$.data[0].endTime").value("2024-01-01T12:00:00Z"))
                .andExpect(jsonPath("$.meta.pagination.page").value(1))
                .andExpect(jsonPath("$.meta.pagination.pageSize").value(25))
                .andExpect(jsonPath("$.meta.pagination.pageCount").value(1))
                .andExpect(jsonPath("$.meta.pagination.total").value(1));
        assertEquals(previousRequests + 1, requests.get());
    }

    @Test
    void mapsUpstreamParticipantsIntoTheSessionMarket() throws Exception {
        http.perform(get("/api/events"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].market.length()").value(2))
                .andExpect(jsonPath("$.data[0].market[0].name").value("Charlie Test"))
                .andExpect(jsonPath("$.data[0].market[0].number").value(7))
                .andExpect(jsonPath("$.data[0].market[1].name").value("Dana Test"))
                .andExpect(jsonPath("$.data[0].market[1].number").value(9));
    }
}
