package com.example.acceptance;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

public final class PastSessionFixtures {
    private PastSessionFixtures() {}

    public static List<Map<String, Object>> create(List<Map<String, Object>> base, Clock clock) {
        var date = LocalDate.now(clock.withZone(ZoneOffset.UTC)).minusDays(1);
        var endTime = date.atTime(LocalTime.NOON).toInstant(ZoneOffset.UTC).toString();
        var sessions = new ArrayList<>(base);
        sessions.add(Map.of(
                "id", "acceptance-yesterday-" + date,
                "endTime", endTime,
                "sessionType", "race",
                "year", date.getYear(),
                "country", "Testland",
                "participants", List.of(Map.of("name", "Alice Example", "number", 11))));
        return List.copyOf(sessions);
    }
}
