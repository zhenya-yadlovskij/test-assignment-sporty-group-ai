package com.example.betting.controllers;

import com.example.betting.services.BetService;
import com.example.betting.exceptions.InvalidBetException;
import com.example.betting.generated.api.BetsApi;

import java.math.BigDecimal;
import java.util.UUID;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.http.ResponseEntity;
import org.springframework.http.MediaType;
import org.springframework.http.converter.HttpMessageNotReadableException;
import java.util.LinkedHashMap;
import java.util.Map;

@RestController
public class BetController implements BetsApi {
    public record Request(Long userId, String eventId, Integer driverId, BigDecimal stake, UUID quoteId) {}
    public record Body(Request data) {}
    public record Bet(UUID id, long userId, String eventId, int driverId, UUID quoteId, int odds) {}
    public record Response(Bet data, Object meta) {}

    private final BetService bets;

    public BetController(BetService bets) {
        this.bets = bets;
    }

    @Override
    public ResponseEntity<com.example.betting.generated.dto.BetResponse> placeBet(
            com.example.betting.generated.dto.BetRequestEnvelope body) {
        var request = body == null || body.getData() == null ? null : body.getData();
        Request serviceRequest = request == null ? null : new Request(
                request.getUserId(), request.getEventId(), request.getDriverId(), request.getStake(), request.getQuoteId());
        var placed = bets.place(serviceRequest);
        var apiBet = new com.example.betting.generated.dto.Bet();
        apiBet.setId(placed.id());
        apiBet.setUserId(placed.userId());
        apiBet.setEventId(placed.eventId());
        apiBet.setDriverId(placed.driverId());
        apiBet.setQuoteId(placed.quoteId());
        apiBet.setOdds(placed.odds());
        var response = new com.example.betting.generated.dto.BetResponse();
        response.setData(apiBet);
        response.setMeta(java.util.Map.of());
        return ResponseEntity.ok(response);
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
