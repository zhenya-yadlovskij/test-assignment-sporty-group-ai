package com.example.mockf1;

import java.util.List;
import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class SessionController {
    @GetMapping("/api/sessions")
    Map<String, Object> sessions() {
        return Map.of(
                "data", List.of(
                        Map.of("id", "monza-2023-race", "endTime", "2023-09-03T15:00:00Z",
                                "sessionType", "race", "year", 2023, "country", "Italy",
                                "participants", List.of(
                                        Map.of("name", "Alice Example", "number", 11),
                                        Map.of("name", "Bob Example", "number", 22))),
                        Map.of("id", "monza-2023-practice", "endTime", "2023-09-01T12:30:00Z",
                                "sessionType", "practice", "year", 2023, "country", "Italy")),
                "meta", Map.of("pagination", Map.of(
                        "page", 1, "pageSize", 25, "pageCount", 1, "total", 2)));
    }
}
