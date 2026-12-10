package com.example.mockf1.controllers;

import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

import org.springframework.web.bind.annotation.RestController;
import org.springframework.http.ResponseEntity;
import org.springframework.http.MediaType;
import java.util.LinkedHashMap;
import java.util.Objects;
import java.util.Set;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.ExceptionHandler;
import com.example.mockf1.generated.api.SessionsApi;

@RestController
public class SessionController implements SessionsApi {
    private static final Set<String> ALLOWED_PARAMETERS = Set.of(
            "pagination[page]", "pagination[pageSize]",
            "filters[sessionType][$eq]", "filters[year][$eq]", "filters[country][$eq]");
    private final Supplier<List<Map<String, Object>>> fixtures;

    public SessionController(Supplier<List<Map<String, Object>>> fixtures) {
        this.fixtures = fixtures;
    }

    @Override
    public ResponseEntity<com.example.mockf1.generated.dto.SessionCollection> getSessions(
            String pageValue, String pageSizeValue, String sessionType, String yearValue, String country) {
        HttpServletRequest request = ((org.springframework.web.context.request.ServletRequestAttributes)
                org.springframework.web.context.request.RequestContextHolder.currentRequestAttributes()).getRequest();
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
        var apiSessions = sessions.subList(from, to).stream().map(SessionController::toApiSession).toList();
        var pagination = new com.example.mockf1.generated.dto.Pagination();
        pagination.setPage(page);
        pagination.setPageSize(pageSize);
        pagination.setPageCount(pageCount);
        pagination.setTotal(total);
        var meta = new com.example.mockf1.generated.dto.CollectionMeta();
        meta.setPagination(pagination);
        var response = new com.example.mockf1.generated.dto.SessionCollection();
        response.setData(apiSessions);
        response.setMeta(meta);
        return ResponseEntity.ok(response);
    }

    @SuppressWarnings("unchecked")
    private static com.example.mockf1.generated.dto.Session toApiSession(Map<String, Object> source) {
        var session = new com.example.mockf1.generated.dto.Session();
        session.setId((String) source.get("id"));
        session.setEndTime((String) source.get("endTime"));
        session.setSessionType((String) source.get("sessionType"));
        session.setYear(source.get("year") == null ? null : ((Number) source.get("year")).intValue());
        session.setCountry((String) source.get("country"));
        var participants = (List<Map<String, Object>>) source.get("participants");
        session.setParticipants(participants == null ? null : participants.stream().map(participant -> {
            var apiParticipant = new com.example.mockf1.generated.dto.Participant();
            apiParticipant.setName((String) participant.get("name"));
            apiParticipant.setNumber(participant.get("number") == null
                    ? null : ((Number) participant.get("number")).intValue());
            return apiParticipant;
        }).toList());
        return session;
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

    @Override
    @SuppressWarnings("unchecked")
    public ResponseEntity<com.example.mockf1.generated.dto.SessionResponse> getSession(String id) {
        HttpServletRequest request = ((org.springframework.web.context.request.ServletRequestAttributes)
                org.springframework.web.context.request.RequestContextHolder.currentRequestAttributes()).getRequest();
        if (!request.getParameterMap().isEmpty()) {
            throw new IllegalArgumentException("Unsupported session detail parameter");
        }
        return fixtures.get().stream().filter(item -> id.equals(item.get("id"))).findFirst()
                .map(item -> {
                    var response = new com.example.mockf1.generated.dto.SessionResponse();
                    response.setData(toApiSession(item));
                    response.setMeta(Map.of());
                    return ResponseEntity.ok(response);
                }).orElseGet(() -> {
                    Map<String, Object> body = new LinkedHashMap<>();
                    body.put("data", null);
                    body.put("error", Map.of("status", 404, "name", "NotFoundError",
                            "message", "Unknown session", "details", Map.of()));
                    return (ResponseEntity<com.example.mockf1.generated.dto.SessionResponse>) (ResponseEntity<?>)
                            ResponseEntity.status(404).contentType(MediaType.APPLICATION_JSON).body(body);
                });
    }
}
