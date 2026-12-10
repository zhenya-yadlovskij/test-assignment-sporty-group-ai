package com.example.betting.controllers;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = "spring.flyway.enabled=false")
@AutoConfigureMockMvc
class EventFilterTest {
    private static final HttpServer upstream = startUpstream();

    @Autowired MockMvc http;
    @MockitoBean JdbcTemplate database;

    private static HttpServer startUpstream() {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            server.createContext("/api/sessions", exchange -> {
                byte[] body = """
                        {"data":[
                          {"id":"match","endTime":"2023-09-03T15:00:00Z","sessionType":"race","year":2023,"country":"Italy"},
                          {"id":"wrong-type","endTime":"2023-09-03T15:00:00Z","sessionType":"practice","year":2023,"country":"Italy"},
                          {"id":"wrong-year","endTime":"2022-09-03T15:00:00Z","sessionType":"race","year":2022,"country":"Italy"},
                          {"id":"wrong-country","endTime":"2023-09-03T15:00:00Z","sessionType":"race","year":2023,"country":"France"}
                        ],"meta":{"pagination":{"page":1,"pageSize":25,"pageCount":1,"total":4}}}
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
    void filtersSessionsByAllSuppliedEqualityFilters() throws Exception {
        http.perform(get("/api/events")
                        .param("filters[sessionType][$eq]", "race")
                        .param("filters[year][$eq]", "2023")
                        .param("filters[country][$eq]", "Italy"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1))
                .andExpect(jsonPath("$.data[0].id").value("match"))
                .andExpect(jsonPath("$.meta.pagination.total").value(1));
    }
}
