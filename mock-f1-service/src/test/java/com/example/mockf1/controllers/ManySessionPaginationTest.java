package com.example.mockf1.controllers;

import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@Import(ManySessionPaginationTest.Fixtures.class)
class ManySessionPaginationTest {
    @Autowired MockMvc http;

    @TestConfiguration
    static class Fixtures {
        @Bean
        @Primary
        Supplier<List<Map<String, Object>>> manySessions() {
            var sessions = IntStream.range(0, 30)
                    .mapToObj(index -> Map.<String, Object>of("id", "event-" + index))
                    .toList();
            return () -> sessions;
        }
    }

    @Test
    void defaultsToTwentyFiveItemsWhenThereAreMoreSessions() throws Exception {
        http.perform(get("/api/sessions"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(25))
                .andExpect(jsonPath("$.meta.pagination.pageCount").value(2))
                .andExpect(jsonPath("$.meta.pagination.total").value(30));
    }
}
