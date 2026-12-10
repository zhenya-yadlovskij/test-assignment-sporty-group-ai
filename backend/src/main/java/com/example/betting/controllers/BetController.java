package com.example.betting.controllers;

import com.example.betting.services.BetService;
import com.example.betting.exceptions.InvalidBetException;

import java.math.BigDecimal;
import java.util.UUID;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.http.ResponseEntity;
import org.springframework.http.MediaType;
import org.springframework.http.converter.HttpMessageNotReadableException;
import java.util.LinkedHashMap;
import java.util.Map;

@RestController
public class BetController {
    public record Request(Long userId, String eventId, Integer driverId, BigDecimal stake, UUID quoteId) {}
    public record Body(Request data) {}
    public record Bet(UUID id, long userId, String eventId, int driverId, UUID quoteId, int odds) {}
    public record Response(Bet data, Object meta) {}

    private final BetService bets;

    public BetController(BetService bets) {
        this.bets = bets;
    }

    @PostMapping("/api/bets")
    Response place(@RequestBody Body body) {
        return new Response(bets.place(body.data()), java.util.Map.of());
    }

    @ExceptionHandler(InvalidBetException.class)
    ResponseEntity<Map<String, Object>> invalid(InvalidBetException exception) {
        var response = new LinkedHashMap<String, Object>();
        response.put("data", null);
        response.put("error", Map.of("status", 400, "name", "ValidationError",
                "message", exception.getMessage(), "details", Map.of()));
        return ResponseEntity.badRequest().contentType(MediaType.APPLICATION_JSON).body(response);
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<Map<String, Object>> malformed(HttpMessageNotReadableException exception) {
        return invalid(new InvalidBetException("Invalid bet request"));
    }
}
