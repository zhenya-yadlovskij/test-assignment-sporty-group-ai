package com.example.betting.controllers;

import com.example.betting.services.OutcomeService;
import com.example.betting.exceptions.InvalidBetException;
import com.example.betting.exceptions.OutcomeConflictException;
import com.example.betting.exceptions.UnknownSessionException;

import java.util.Map;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.http.ResponseEntity;
import org.springframework.http.MediaType;
import java.util.LinkedHashMap;
import org.springframework.web.client.RestClientException;
import org.springframework.http.converter.HttpMessageNotReadableException;
import com.fasterxml.jackson.databind.JsonNode;

@RestController
public class OutcomeController {
    public record Request(JsonNode winnerDriverId) {}
    public record Body(Request data) {}
    public record Outcome(String eventId, int winnerDriverId) {}
    public record Response(Outcome data, Object meta) {}

    private final OutcomeService service;

    public OutcomeController(OutcomeService service) {
        this.service = service;
    }

    @PostMapping("/api/events/{id}/outcome")
    Response submit(@PathVariable String id, @RequestBody Body body) {
        if (body == null || body.data() == null || body.data().winnerDriverId() == null
                || !body.data().winnerDriverId().isIntegralNumber() || !body.data().winnerDriverId().canConvertToInt()) {
            throw new InvalidBetException("Winner driver ID is required");
        }
        return new Response(service.settle(id, body.data().winnerDriverId().intValue()), Map.of());
    }

    @ExceptionHandler(OutcomeConflictException.class)
    ResponseEntity<Map<String, Object>> conflict(OutcomeConflictException error) {
        var body = new LinkedHashMap<String, Object>();
        body.put("data", null);
        body.put("error", Map.of("status", 409, "name", "ConflictError",
                "message", error.getMessage(), "details", Map.of()));
        return ResponseEntity.status(409).contentType(MediaType.APPLICATION_JSON).body(body);
    }

    @ExceptionHandler(InvalidBetException.class)
    ResponseEntity<Map<String, Object>> invalid(InvalidBetException error) {
        var body = new LinkedHashMap<String, Object>();
        body.put("data", null);
        body.put("error", Map.of("status", 400, "name", "ValidationError",
                "message", error.getMessage(), "details", Map.of()));
        return ResponseEntity.badRequest().contentType(MediaType.APPLICATION_JSON).body(body);
    }

    @ExceptionHandler(UnknownSessionException.class)
    ResponseEntity<Map<String, Object>> unknown(UnknownSessionException error) {
        var body = new LinkedHashMap<String, Object>();
        body.put("data", null);
        body.put("error", Map.of("status", 404, "name", "NotFoundError",
                "message", error.getMessage(), "details", Map.of()));
        return ResponseEntity.status(404).contentType(MediaType.APPLICATION_JSON).body(body);
    }

    @ExceptionHandler(RestClientException.class)
    ResponseEntity<Map<String, Object>> upstream(RestClientException error) {
        var body = new LinkedHashMap<String, Object>();
        body.put("data", null);
        body.put("error", Map.of("status", 502, "name", "UpstreamError",
                "message", "F1 service unavailable", "details", Map.of()));
        return ResponseEntity.status(502).contentType(MediaType.APPLICATION_JSON).body(body);
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<Map<String, Object>> malformed(HttpMessageNotReadableException error) {
        return invalid(new InvalidBetException("Invalid outcome request"));
    }
}
