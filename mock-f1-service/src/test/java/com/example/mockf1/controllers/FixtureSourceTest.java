package com.example.mockf1.controllers;

import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.test.web.servlet.MockMvc;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@Import(FixtureSourceTest.TestFixtures.class)
class FixtureSourceTest {
    private static final AtomicInteger calls = new AtomicInteger();
    @Autowired MockMvc http;

    @TestConfiguration
    static class TestFixtures {
        @Bean
        @Primary
        Supplier<List<Map<String, Object>>> customFixtures() {
            return () -> {
                calls.incrementAndGet();
                return List.of(Map.of("id", "custom", "endTime", "2024-01-01T12:00:00Z"));
            };
        }
    }

    @Test
    void servesSessionsFromTheInjectedFixtureSource() throws Exception {
        int before = calls.get();
        http.perform(get("/api/sessions"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value("custom"))
                .andExpect(jsonPath("$.meta.pagination.total").value(1));
        assertEquals(before + 1, calls.get());
    }
}
