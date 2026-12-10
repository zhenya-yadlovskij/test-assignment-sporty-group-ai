package com.example.mockf1.controllers;

import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.http.ResponseEntity;
import org.springframework.http.MediaType;
import java.util.LinkedHashMap;
import java.util.Objects;
import java.util.Set;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.ExceptionHandler;

@RestController
public class SessionController {
    private static final Set<String> ALLOWED_PARAMETERS = Set.of(
            "pagination[page]", "pagination[pageSize]",
            "filters[sessionType][$eq]", "filters[year][$eq]", "filters[country][$eq]");
    private final Supplier<List<Map<String, Object>>> fixtures;

    public SessionController(Supplier<List<Map<String, Object>>> fixtures) {
        this.fixtures = fixtures;
    }

    @GetMapping("/api/sessions")
    Map<String, Object> sessions(
            @RequestParam(name = "pagination[page]", required = false) String pageValue,
            @RequestParam(name = "pagination[pageSize]", required = false) String pageSizeValue,
            @RequestParam(name = "filters[sessionType][$eq]", required = false) String sessionType,
            @RequestParam(name = "filters[year][$eq]", required = false) String yearValue,
            @RequestParam(name = "filters[country][$eq]", required = false) String country,
            HttpServletRequest request) {
        if (request.getParameterMap().entrySet().stream()
                .anyMatch(entry -> !ALLOWED_PARAMETERS.contains(entry.getKey()) || entry.getValue().length != 1)) {
            throw new IllegalArgumentException("Unsupported or repeated collection parameter");
        }
        int page = positiveParameter(pageValue, 1);
        int pageSize = positiveParameter(pageSizeValue, 25);
        Integer year = yearValue == null ? null : numericParameter(yearValue);
        var sessions = fixtures.get().stream()
                .filter(session -> sessionType == null || Objects.equals(session.get("sessionType"), sessionType))
                .filter(session -> year == null || Objects.equals(session.get("year"), year))
                .filter(session -> country == null || Objects.equals(session.get("country"), country))
                .toList();
        int total = sessions.size();
        int pageCount = (int) (((long) total + pageSize - 1) / pageSize);
        long start = (long) (page - 1) * pageSize;
        int from = (int) Math.min(start, total);
        int to = (int) Math.min(start + pageSize, total);
        return Map.of(
                "data", sessions.subList(from, to),
                "meta", Map.of("pagination", Map.of(
                        "page", page, "pageSize", pageSize, "pageCount", pageCount, "total", total)));
    }

    private static int positiveParameter(String value, int defaultValue) {
        if (value == null) return defaultValue;
        int parsed = numericParameter(value);
        if (parsed < 1) throw new IllegalArgumentException("Page and page size must be positive");
        return parsed;
    }

    private static int numericParameter(String value) {
        if (!value.matches("[0-9]+")) throw new IllegalArgumentException("Expected an integer");
        try {
            return Integer.parseInt(value);
        } catch (NumberFormatException error) {
            throw new IllegalArgumentException("Integer is out of range", error);
        }
    }

    @ExceptionHandler(IllegalArgumentException.class)
    ResponseEntity<Map<String, Object>> invalidParameter(IllegalArgumentException error) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("data", null);
        body.put("error", Map.of("status", 400, "name", "ValidationError",
                "message", "Invalid collection parameter", "details", Map.of()));
        return ResponseEntity.badRequest().contentType(MediaType.APPLICATION_JSON).body(body);
    }

    @GetMapping("/api/sessions/{id}")
    ResponseEntity<Map<String, Object>> session(@PathVariable String id, HttpServletRequest request) {
        if (!request.getParameterMap().isEmpty()) {
            throw new IllegalArgumentException("Unsupported session detail parameter");
        }
        return fixtures.get().stream().filter(item -> id.equals(item.get("id"))).findFirst()
                .map(item -> ResponseEntity.ok(Map.<String, Object>of("data", item, "meta", Map.of())))
                .orElseGet(() -> {
                    Map<String, Object> body = new LinkedHashMap<>();
                    body.put("data", null);
                    body.put("error", Map.of("status", 404, "name", "NotFoundError",
                            "message", "Unknown session", "details", Map.of()));
                    return ResponseEntity.status(404).contentType(MediaType.APPLICATION_JSON).body(body);
                });
    }
}
