package com.example.betting.controllers;

import com.example.betting.clients.F1SessionClient;
import com.example.betting.repositories.MarketQuoteRepository;
import com.example.betting.repositories.SessionOutcomeRepository;
import com.example.betting.exceptions.InvalidBetException;
import com.example.betting.generated.api.EventsApi;

import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.Map;
import java.util.LinkedHashMap;
import java.util.Set;
import jakarta.servlet.http.HttpServletRequest;

import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.http.ResponseEntity;
import org.springframework.http.MediaType;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.client.RestClientException;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

@RestController
public class EventController implements EventsApi {
    private static final Set<String> ALLOWED_PARAMETERS = Set.of(
            "filters[sessionType][$eq]", "filters[year][$eq]", "filters[country][$eq]",
            "pagination[page]", "pagination[pageSize]");
    record Driver(String name, int number, UUID quoteId, int odds) {}
    record Event(String id, String endTime, String sessionType, Integer year, String country,
                 boolean settled, List<Driver> market) {}
    record EventCollection(List<Event> data, F1SessionClient.Meta meta) {}

    private final F1SessionClient sessions;
    private final MarketQuoteRepository quotes;
    private final SessionOutcomeRepository outcomes;

    public EventController(F1SessionClient sessions, MarketQuoteRepository quotes, SessionOutcomeRepository outcomes) {
        this.sessions = sessions;
        this.quotes = quotes;
        this.outcomes = outcomes;
    }

    @Override
    public ResponseEntity<com.example.betting.generated.dto.EventCollection> getEvents(
            String sessionType, Integer year, String country, String pageValue, String pageSizeValue) {
        HttpServletRequest request = ((ServletRequestAttributes) RequestContextHolder.currentRequestAttributes()).getRequest();
        if (request.getParameterMap().entrySet().stream()
                .anyMatch(entry -> !ALLOWED_PARAMETERS.contains(entry.getKey()) || entry.getValue().length != 1)) {
            throw new InvalidBetException("Unsupported or repeated collection parameter");
        }
        int page = positiveParameter(pageValue, 1);
        int pageSize = positiveParameter(pageSizeValue, 25);
        var collection = sessions.sessions();
        List<F1SessionClient.Session> filtered = collection.data().stream()
                .filter(session -> sessionType == null || Objects.equals(session.sessionType(), sessionType))
                .filter(session -> year == null || Objects.equals(session.year(), year))
                .filter(session -> country == null || Objects.equals(session.country(), country))
                .toList();
        int total = filtered.size();
        int pageCount = (int) (((long) total + pageSize - 1) / pageSize);
        long start = (long) (page - 1) * pageSize;
        int from = (int) Math.min(start, total);
        int to = (int) Math.min(start + pageSize, total);
        var meta = new F1SessionClient.Meta(new F1SessionClient.Pagination(page, pageSize, pageCount, total));
        var pageSessions = sessions.hydrateParticipants(filtered.subList(from, to));
        var apiEvents = pageSessions.stream().map(session -> {
            var event = new com.example.betting.generated.dto.Event();
            event.setId(session.id());
            event.setEndTime(session.endTime());
            event.setSessionType(session.sessionType());
            event.setYear(session.year());
            event.setCountry(session.country());
            event.setSettled(outcomes.isSettled(session.id()));
            event.setMarket(session.participants() == null ? List.of() : session.participants().stream()
                    .map(participant -> {
                        var quote = quotes.issue(session.id(), participant.number());
                        var driver = new com.example.betting.generated.dto.Driver();
                        driver.setName(participant.name());
                        driver.setNumber(participant.number());
                        driver.setQuoteId(quote.id());
                        driver.setOdds(quote.odds());
                        return driver;
                    }).toList());
            return event;
        }).toList();
        var pagination = new com.example.betting.generated.dto.Pagination();
        pagination.setPage(page);
        pagination.setPageSize(pageSize);
        pagination.setPageCount(pageCount);
        pagination.setTotal(total);
        var collectionMeta = new com.example.betting.generated.dto.CollectionMeta();
        collectionMeta.setPagination(pagination);
        var response = new com.example.betting.generated.dto.EventCollection();
        response.setData(apiEvents);
        response.setMeta(collectionMeta);
        return ResponseEntity.ok(response);
    }

    private static int positiveParameter(String value, int defaultValue) {
        if (value == null) return defaultValue;
        if (!value.matches("[0-9]+")) throw new InvalidBetException("Page and page size must be positive");
        try {
            int parsed = Integer.parseInt(value);
            if (parsed > 0) return parsed;
        } catch (NumberFormatException ignored) {
            // Values outside the supported integer range are invalid.
        }
        throw new InvalidBetException("Page and page size must be positive");
    }

    @ExceptionHandler({InvalidBetException.class, MethodArgumentTypeMismatchException.class})
    ResponseEntity<Map<String, Object>> invalidParameter(Exception error) {
        var body = new LinkedHashMap<String, Object>();
        body.put("data", null);
        body.put("error", Map.of("status", 400, "name", "ValidationError",
                "message", "Invalid collection parameter", "details", Map.of()));
        return ResponseEntity.badRequest().contentType(MediaType.APPLICATION_JSON).body(body);
    }

    @ExceptionHandler(RestClientException.class)
    ResponseEntity<Map<String, Object>> upstreamFailure(RestClientException error) {
        var body = new LinkedHashMap<String, Object>();
        body.put("data", null);
        body.put("error", Map.of("status", 502, "name", "UpstreamError",
                "message", "F1 service unavailable", "details", Map.of()));
        return ResponseEntity.status(502).contentType(MediaType.APPLICATION_JSON).body(body);
    }
}
