package com.example.mockf1.fixtures;

import com.example.acceptance.UnfinishedSessionFixtures;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

class UnfinishedAcceptanceFixturesTest {
    @Test
    void replacesSession101WithAnUnfinishedNonparticipantFixture() {
        var old = Map.<String, Object>of(
                "id", "101", "endTime", "2023-07-09T15:00:00Z",
                "participants", List.of(Map.of("name", "Bob Example", "number", 22)));
        var other = Map.<String, Object>of("id", "other", "endTime", "2020-01-01T00:00:00Z");
        var base = List.of(old, other);
        var now = Clock.fixed(Instant.parse("2026-12-10T12:00:00Z"), ZoneOffset.UTC);

        var variant = UnfinishedSessionFixtures.create(base, now);

        assertEquals(2, variant.size());
        assertEquals("101", variant.get(0).get("id"));
        assertEquals("2027-12-10T12:00:00Z", variant.get(0).get("endTime"));
        assertEquals(List.of(Map.of("name", "Alice Example", "number", 11)), variant.get(0).get("participants"));
        assertEquals(other, variant.get(1));
        assertEquals("2023-07-09T15:00:00Z", old.get("endTime"));
    }
}
