package com.example.betting.controllers;

import com.example.betting.services.OutcomeService;
import com.example.betting.exceptions.InvalidBetException;
import com.example.betting.exceptions.OutcomeConflictException;
import com.example.betting.exceptions.UnknownSessionException;
import com.example.betting.generated.api.OutcomesApi;

import java.util.Map;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.http.ResponseEntity;
import org.springframework.http.MediaType;
import java.util.LinkedHashMap;
import org.springframework.web.client.RestClientException;
import org.springframework.http.converter.HttpMessageNotReadableException;
import com.fasterxml.jackson.databind.JsonNode;

@RestController
public class OutcomeController implements OutcomesApi {
    public record Request(JsonNode winnerDriverId) {}
    public record Body(Request data) {}
    public record Outcome(String eventId, int winnerDriverId) {}
    public record Response(Outcome data, Object meta) {}

    private final OutcomeService service;

    public OutcomeController(OutcomeService service) {
        this.service = service;
    }

    @Override
    public ResponseEntity<com.example.betting.generated.dto.OutcomeResponse> submitOutcome(
            String id, com.example.betting.generated.dto.OutcomeRequestEnvelope body) {
        Object winnerValue = body == null || body.getData() == null ? null : body.getData().getWinnerDriverId();
        if (!(winnerValue instanceof Integer || winnerValue instanceof Long)
                || ((Number) winnerValue).longValue() < Integer.MIN_VALUE
                || ((Number) winnerValue).longValue() > Integer.MAX_VALUE) {
            throw new InvalidBetException("Winner driver ID is required");
        }
        var result = service.settle(id, ((Number) winnerValue).intValue());
        var outcome = new com.example.betting.generated.dto.Outcome();
        outcome.setEventId(result.eventId());
        outcome.setWinnerDriverId(result.winnerDriverId());
        var response = new com.example.betting.generated.dto.OutcomeResponse();
        response.setData(outcome);
        response.setMeta(Map.of());
        return ResponseEntity.ok(response);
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
