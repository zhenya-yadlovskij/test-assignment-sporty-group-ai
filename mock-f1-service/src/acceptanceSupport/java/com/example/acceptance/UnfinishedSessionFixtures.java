package com.example.acceptance;

import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class UnfinishedSessionFixtures {
    private UnfinishedSessionFixtures() {}

    public static List<Map<String, Object>> create(List<Map<String, Object>> base, Clock clock) {
        var sessions = new ArrayList<Map<String, Object>>();
        int replacements = 0;
        var endTime = clock.instant().plus(Duration.ofDays(365)).toString();
        for (var session : base) {
            if ("101".equals(String.valueOf(session.get("id")))) {
                var replacement = new LinkedHashMap<>(session);
                replacement.put("endTime", endTime);
                replacement.put("participants", List.of(Map.of("name", "Alice Example", "number", 11)));
                sessions.add(Map.copyOf(replacement));
                replacements++;
            } else {
                sessions.add(session);
            }
        }
        if (replacements != 1) {
            throw new IllegalStateException("Expected exactly one session 101");
        }
        return List.copyOf(sessions);
    }
}
