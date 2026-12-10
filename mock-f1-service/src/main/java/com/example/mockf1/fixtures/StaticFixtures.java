package com.example.mockf1.fixtures;

import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration(proxyBeanMethods = false)
class StaticFixtures {
    @Bean
    Supplier<List<Map<String, Object>>> staticSessions() {
        var sessions = List.<Map<String, Object>>of(
                Map.of("id", "monza-2023-race", "endTime", "2023-09-03T15:00:00Z",
                        "sessionType", "race", "year", 2023, "country", "Italy",
                        "participants", List.of(
                                Map.of("name", "Alice Example", "number", 11),
                                Map.of("name", "Bob Example", "number", 22))),
                Map.of("id", "monza-2023-practice", "endTime", "2023-09-01T12:30:00Z",
                        "sessionType", "practice", "year", 2023, "country", "Italy", "participants", List.of()),
                Map.of("id", "101", "endTime", "2023-07-09T15:00:00Z",
                        "sessionType", "race", "year", 2023, "country", "United Kingdom",
                        "participants", List.of(
                                Map.of("name", "Alice Example", "number", 11),
                                Map.of("name", "Bob Example", "number", 22))),
                Map.of("id", "italy-2023-race-2", "endTime", "2023-08-20T15:00:00Z",
                        "sessionType", "race", "year", 2023, "country", "Italy",
                        "participants", List.of(
                                Map.of("name", "Alice Example", "number", 11),
                                Map.of("name", "Bob Example", "number", 22))),
                Map.of("id", "italy-2023-race-3", "endTime", "2023-09-10T15:00:00Z",
                        "sessionType", "race", "year", 2023, "country", "Italy",
                        "participants", List.of(
                                Map.of("name", "Alice Example", "number", 11),
                                Map.of("name", "Bob Example", "number", 22))));
        return () -> sessions;
    }
}
