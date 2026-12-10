package com.example.betting.controllers;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = "spring.flyway.enabled=false")
@AutoConfigureMockMvc
class EventPaginationTest {
    private static final AtomicBoolean failSecondPage = new AtomicBoolean();
    private static final AtomicBoolean inconsistentSecondPage = new AtomicBoolean();
    private static final HttpServer upstream = startUpstream();
    @Autowired MockMvc http;
    @MockitoBean JdbcTemplate database;

    private static HttpServer startUpstream() {
        try {
            var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/api/sessions", exchange -> {
                var raw = exchange.getRequestURI().getRawQuery();
                var query = raw == null ? "" : URLDecoder.decode(raw, StandardCharsets.UTF_8);
                boolean second = query.contains("pagination[page]=2");
                if (second && !query.contains("pagination[pageSize]=2")) {
                    exchange.sendResponseHeaders(400, -1);
                    exchange.close();
                    return;
                }
                if (second && failSecondPage.get()) {
                    exchange.sendResponseHeaders(503, -1);
                    exchange.close();
                    return;
                }
                String data = second ? """
                        [{"id":"race-b","sessionType":"race","year":2023,"country":"Italy"},
                         {"id":"race-c","sessionType":"race","year":2023,"country":"Italy"}]
                        """ : """
                        [{"id":"race-a","sessionType":"race","year":2023,"country":"Italy"},
                         {"id":"practice","sessionType":"practice","year":2023,"country":"Italy"}]
                        """;
                byte[] body = ("{\"data\":" + data + ",\"meta\":{\"pagination\":{\"page\":"
                        + (second ? 2 : 1) + ",\"pageSize\":2,\"pageCount\":2,\"total\":"
                        + (second && inconsistentSecondPage.get() ? 5 : 4) + "}}}")
                        .getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, body.length);
                try (var output = exchange.getResponseBody()) { output.write(body); }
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
    static void stopUpstream() { upstream.stop(0); }

    @Test
    void filtersAcrossAllUpstreamPagesBeforePaginating() throws Exception {
        http.perform(get("/api/events")
                        .param("filters[sessionType][$eq]", "race")
                        .param("filters[year][$eq]", "2023")
                        .param("filters[country][$eq]", "Italy")
                        .param("pagination[page]", "2")
                        .param("pagination[pageSize]", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1))
                .andExpect(jsonPath("$.data[0].id").value("race-c"))
                .andExpect(jsonPath("$.meta.pagination.page").value(2))
                .andExpect(jsonPath("$.meta.pagination.pageSize").value(2))
                .andExpect(jsonPath("$.meta.pagination.pageCount").value(2))
                .andExpect(jsonPath("$.meta.pagination.total").value(3));
    }

    @ParameterizedTest
    @CsvSource({"pagination[page], 0", "pagination[page], -1", "pagination[page], abc",
            "pagination[pageSize], 0", "pagination[pageSize], -1", "pagination[pageSize], abc"})
    void rejectsInvalidPaginationParameters(String name, String value) throws Exception {
        http.perform(get("/api/events").param(name, value))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.status").value(400))
                .andExpect(jsonPath("$.error.name").isString())
                .andExpect(jsonPath("$.error.message").isString())
                .andExpect(jsonPath("$.error.details").isMap());
    }

    @Test
    void rejectsAnExplicitlyEmptyPage() throws Exception {
        http.perform(get("/api/events").param("pagination[page]", ""))
                .andExpect(status().isBadRequest());
    }

    @Test
    void rejectsUnsupportedCollectionParameters() throws Exception {
        http.perform(get("/api/events").param("pagination[start]", "1"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.status").value(400));
    }

    @Test
    void reportsAnUpstreamPageFailureInsteadOfReturningPartialResults() throws Exception {
        failSecondPage.set(true);
        try {
            http.perform(get("/api/events"))
                    .andExpect(status().isBadGateway())
                    .andExpect(jsonPath("$.error.status").value(502));
        } finally {
            failSecondPage.set(false);
        }
    }

    @Test
    void rejectsInconsistentUpstreamPaginationMetadata() throws Exception {
        inconsistentSecondPage.set(true);
        try {
            http.perform(get("/api/events"))
                    .andExpect(status().isBadGateway());
        } finally {
            inconsistentSecondPage.set(false);
        }
    }

    @Test
    void defaultsToPageOneWithTwentyFiveItems() throws Exception {
        http.perform(get("/api/events"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(4))
                .andExpect(jsonPath("$.meta.pagination.page").value(1))
                .andExpect(jsonPath("$.meta.pagination.pageSize").value(25))
                .andExpect(jsonPath("$.meta.pagination.pageCount").value(1))
                .andExpect(jsonPath("$.meta.pagination.total").value(4));
    }

    @Test
    void returnsAnEmptyPageBeyondTheLastPage() throws Exception {
        http.perform(get("/api/events")
                        .param("pagination[page]", "999")
                        .param("pagination[pageSize]", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(0))
                .andExpect(jsonPath("$.meta.pagination.page").value(999))
                .andExpect(jsonPath("$.meta.pagination.pageCount").value(2))
                .andExpect(jsonPath("$.meta.pagination.total").value(4));
    }
}
