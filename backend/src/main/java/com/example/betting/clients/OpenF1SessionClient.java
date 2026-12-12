package com.example.betting.clients;

import com.example.betting.exceptions.UnknownSessionException;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.time.Clock;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayDeque;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/** OpenF1 adapter for the historical session catalog. */
public class OpenF1SessionClient implements F1SessionClient {
    private static final Duration HISTORICAL_DELAY = Duration.ofMinutes(30);
    private static final int MAX_ROSTER_REQUESTS_PER_LISTING = 25;
    private static final int MAX_CACHED_MEETINGS = 256;
    private static final long MIN_REQUEST_INTERVAL_NANOS = Duration.ofMillis(334).toNanos();
    private static final long REQUEST_WINDOW_NANOS = Duration.ofMinutes(1).toNanos();
    private static final int MAX_REQUESTS_PER_WINDOW = 30;
    private final RestClient client;
    private final Clock clock;
    private final Map<Long, Long> meetingKeysBySession = new LinkedHashMap<>(16, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<Long, Long> eldest) {
            return size() > 4096;
        }
    };
    private final ArrayDeque<Long> rosterRequestTimes = new ArrayDeque<>();
    private long lastRosterRequestNanos;
    private final LinkedHashMap<String, Map<Long, List<Participant>>> rosterCache =
            new LinkedHashMap<>(16, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String, Map<Long, List<Participant>>> eldest) {
                    return size() > MAX_CACHED_MEETINGS;
                }
            };

    public OpenF1SessionClient(String baseUrl) {
        this(baseUrl, Clock.systemUTC());
    }

    OpenF1SessionClient(String baseUrl, Clock clock) {
        var factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofSeconds(2));
        factory.setReadTimeout(Duration.ofSeconds(2));
        this.client = RestClient.builder().baseUrl(baseUrl).requestFactory(factory).build();
        this.clock = clock;
    }

    @Override
    public synchronized SessionCollection sessions() {
        final OpenF1Session[] records;
        try {
            throttleRequest();
            records = client.get().uri("/v1/sessions").retrieve().body(OpenF1Session[].class);
        } catch (HttpClientErrorException.NotFound noResults) {
            return collection(List.of());
        }
        if (records == null) throw new RestClientException("Invalid OpenF1 session collection");

        var sessions = java.util.Arrays.stream(records).map(this::normalize)
                .filter(session -> isHistorical(session.endTime()))
                .sorted(Comparator.comparing(Session::endTime).thenComparing(Session::id))
                .toList();
        return collection(sessions);
    }

    private Session normalize(OpenF1Session record) {
        if (record.sessionKey() == null || record.dateEnd() == null || record.sessionType() == null
                || record.year() == null || record.countryName() == null) {
            throw new RestClientException("Invalid required OpenF1 session field");
        }
        final OffsetDateTime end;
        try {
            end = OffsetDateTime.parse(record.dateEnd());
        } catch (RuntimeException invalidDate) {
            throw new RestClientException("Invalid OpenF1 session end time", invalidDate);
        }
        if (record.meetingKey() != null) meetingKeysBySession.put(record.sessionKey(), record.meetingKey());
        return new Session("openf1-" + record.sessionKey(),
                DateTimeFormatter.ISO_INSTANT.format(end.toInstant()),
                record.sessionType().toLowerCase(java.util.Locale.ROOT),
                record.year(), record.countryName(), List.of());
    }

    @Override
    public synchronized List<Session> hydrateParticipants(List<Session> sessions) {
        var groups = sessions.stream().collect(Collectors.groupingBy(
                session -> rosterCacheKey(session), LinkedHashMap::new, Collectors.toList()));
        long uncached = groups.keySet().stream().filter(key -> !rosterCache.containsKey(key)).count();
        if (uncached > MAX_ROSTER_REQUESTS_PER_LISTING) {
            throw new RestClientException("OpenF1 roster request budget exceeded");
        }
        var resolvedRosters = new LinkedHashMap<String, Map<Long, List<Participant>>>();
        for (var entry : groups.entrySet()) {
            Map<Long, List<Participant>> roster = rosterCache.get(entry.getKey());
            if (roster == null) {
                roster = fetchRoster(entry.getValue().getFirst());
                rosterCache.put(entry.getKey(), roster);
            }
            resolvedRosters.put(entry.getKey(), roster);
        }
        return sessions.stream().map(session -> {
            long sessionKey = sessionKey(session.id());
            String cacheKey = rosterCacheKey(session);
            List<Participant> participants = resolvedRosters.get(cacheKey).getOrDefault(sessionKey, List.of());
            return new Session(session.id(), session.endTime(), session.sessionType(), session.year(),
                    session.country(), participants);
        }).toList();
    }

    private Map<Long, List<Participant>> fetchRoster(Session session) {
        return fetchRoster(session, meetingKeysBySession.get(sessionKey(session.id())));
    }

    private Map<Long, List<Participant>> fetchRoster(Session session, Long meetingKey) {
        throttleRequest();
        final OpenF1Driver[] records;
        try {
            records = client.get().uri(builder -> {
                builder.path("/v1/drivers");
                if (meetingKey != null) builder.queryParam("meeting_key", meetingKey);
                else builder.queryParam("session_key", sessionKey(session.id()));
                return builder.build();
            }).retrieve().body(OpenF1Driver[].class);
        } catch (HttpClientErrorException.NotFound noResults) {
            String body = noResults.getResponseBodyAsString();
            if (body.contains("\"Not found\"") || body.contains("\"Not Found\"")) return Map.of();
            throw new RestClientException("Unexpected OpenF1 roster not-found response", noResults);
        }
        if (records == null) throw new RestClientException("Invalid OpenF1 driver collection");
        var bySession = new LinkedHashMap<Long, LinkedHashMap<Integer, Participant>>();
        for (var record : records) {
            if (record.sessionKey() == null || record.driverNumber() == null || record.driverNumber() < 1
                    || record.fullName() == null || record.fullName().isBlank()) {
                throw new RestClientException("Invalid required OpenF1 driver field");
            }
            var participant = new Participant(record.fullName(), record.driverNumber());
            var drivers = bySession.computeIfAbsent(record.sessionKey(), ignored -> new LinkedHashMap<>());
            var prior = drivers.putIfAbsent(record.driverNumber(), participant);
            if (prior != null && !prior.equals(participant)) {
                throw new RestClientException("Conflicting OpenF1 driver rows");
            }
        }
        var result = new LinkedHashMap<Long, List<Participant>>();
        bySession.forEach((key, drivers) -> result.put(key, List.copyOf(drivers.values())));
        return Map.copyOf(result);
    }

    private void throttleRequest() {
        long now = System.nanoTime();
        while (!rosterRequestTimes.isEmpty() && now - rosterRequestTimes.getFirst() >= REQUEST_WINDOW_NANOS) {
            rosterRequestTimes.removeFirst();
        }
        long waitNanos = Math.max(0, lastRosterRequestNanos + MIN_REQUEST_INTERVAL_NANOS - now);
        if (rosterRequestTimes.size() >= MAX_REQUESTS_PER_WINDOW) {
            waitNanos = Math.max(waitNanos,
                    rosterRequestTimes.getFirst() + REQUEST_WINDOW_NANOS - now);
        }
        if (waitNanos > 0) {
            try {
                long millis = waitNanos / 1_000_000;
                int nanos = (int) (waitNanos % 1_000_000);
                Thread.sleep(millis, nanos);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                throw new RestClientException("Interrupted while pacing OpenF1 roster requests", interrupted);
            }
        }
        now = System.nanoTime();
        while (!rosterRequestTimes.isEmpty() && now - rosterRequestTimes.getFirst() >= REQUEST_WINDOW_NANOS) {
            rosterRequestTimes.removeFirst();
        }
        rosterRequestTimes.addLast(now);
        lastRosterRequestNanos = now;
    }

    private String rosterCacheKey(Session session) {
        Long meetingKey = meetingKeysBySession.get(sessionKey(session.id()));
        return meetingKey == null ? "session:" + sessionKey(session.id()) : "meeting:" + meetingKey;
    }

    private static long sessionKey(String id) {
        try {
            if (id == null || !id.startsWith("openf1-")) throw new NumberFormatException();
            return Long.parseLong(id.substring("openf1-".length()));
        } catch (NumberFormatException invalid) {
            throw new RestClientException("Invalid OpenF1 session identifier", invalid);
        }
    }

    private boolean isHistorical(String endTime) {
        return !OffsetDateTime.parse(endTime).toInstant().plus(HISTORICAL_DELAY).isAfter(clock.instant());
    }

    private static SessionCollection collection(List<Session> sessions) {
        return new SessionCollection(sessions,
                new Meta(new Pagination(1, Math.max(sessions.size(), 1),
                        sessions.isEmpty() ? 0 : 1, sessions.size())));
    }

    @Override
    public synchronized Session session(String id) {
        final long requestedKey;
        try {
            if (id == null || !id.matches("openf1-[0-9]+")) throw new NumberFormatException();
            requestedKey = Long.parseLong(id.substring("openf1-".length()));
        } catch (NumberFormatException invalid) {
            throw new UnknownSessionException();
        }

        final OpenF1Session[] records;
        try {
            throttleRequest();
            records = client.get().uri(builder -> builder.path("/v1/sessions")
                            .queryParam("session_key", requestedKey).build())
                    .retrieve().body(OpenF1Session[].class);
        } catch (HttpClientErrorException.NotFound noResults) {
            throw new UnknownSessionException();
        }
        if (records == null) throw new RestClientException("Invalid OpenF1 session data");
        OpenF1Session exact = java.util.Arrays.stream(records)
                .filter(record -> record.sessionKey() != null && record.sessionKey() == requestedKey)
                .findFirst().orElseThrow(UnknownSessionException::new);
        Session normalized = normalize(exact);
        Map<Long, List<Participant>> roster = fetchRoster(normalized, null);
        return new Session(normalized.id(), normalized.endTime(), normalized.sessionType(), normalized.year(),
                normalized.country(), roster.getOrDefault(requestedKey, List.of()));
    }

    private record OpenF1Session(
            @JsonProperty("session_key") Long sessionKey,
            @JsonProperty("date_end") String dateEnd,
            @JsonProperty("session_type") String sessionType,
            Integer year,
            @JsonProperty("country_name") String countryName,
            @JsonProperty("meeting_key") Long meetingKey) {}

    private record OpenF1Driver(
            @JsonProperty("session_key") Long sessionKey,
            @JsonProperty("driver_number") Integer driverNumber,
            @JsonProperty("full_name") String fullName) {}
}
