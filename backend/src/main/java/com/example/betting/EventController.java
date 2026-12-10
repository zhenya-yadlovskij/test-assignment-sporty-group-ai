package com.example.betting;

import java.util.List;
import java.util.Objects;
import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
class EventController {
    record Driver(String name, int number, UUID quoteId, int odds) {}
    record Event(String id, String endTime, String sessionType, Integer year, String country, List<Driver> market) {}
    record EventCollection(List<Event> data, F1SessionClient.Meta meta) {}

    private final F1SessionClient sessions;
    private final MarketQuoteRepository quotes;

    EventController(F1SessionClient sessions, MarketQuoteRepository quotes) {
        this.sessions = sessions;
        this.quotes = quotes;
    }

    @GetMapping("/api/events")
    EventCollection events(
            @RequestParam(name = "filters[sessionType][$eq]", required = false) String sessionType,
            @RequestParam(name = "filters[year][$eq]", required = false) Integer year,
            @RequestParam(name = "filters[country][$eq]", required = false) String country) {
        var collection = sessions.sessions();
        List<F1SessionClient.Session> filtered = collection.data().stream()
                .filter(session -> sessionType == null || Objects.equals(session.sessionType(), sessionType))
                .filter(session -> year == null || Objects.equals(session.year(), year))
                .filter(session -> country == null || Objects.equals(session.country(), country))
                .toList();
        var meta = collection.meta();
        if (sessionType != null || year != null || country != null) {
            int total = filtered.size();
            meta = new F1SessionClient.Meta(new F1SessionClient.Pagination(1, 25, total == 0 ? 0 : 1, total));
        }
        return new EventCollection(filtered.stream().map(session -> new Event(
                session.id(), session.endTime(), session.sessionType(), session.year(), session.country(),
                session.participants() == null ? List.of() : session.participants().stream()
                        .map(participant -> {
                            var quote = quotes.issue(session.id(), participant.number());
                            return new Driver(participant.name(), participant.number(), quote.id(), quote.odds());
                        }).toList()
        )).toList(), meta);
    }
}
