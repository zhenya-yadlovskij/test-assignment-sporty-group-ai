package com.example.mockf1.fixtures;

import com.example.acceptance.PastSessionFixtures;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.junit.jupiter.api.Assertions.assertEquals;

class AcceptanceFixturesTest {
    @ParameterizedTest
    @CsvSource({
            "2026-01-01T00:00:01Z, 2025-12-31T12:00:00Z",
            "2024-03-01T23:59:59Z, 2024-02-29T12:00:00Z",
            "2026-12-10T12:00:00Z, 2026-12-09T12:00:00Z"
    })
    void createsAStableYesterdayFixtureInUtc(String now, String expected) {
        Clock clock = Clock.fixed(Instant.parse(now), ZoneOffset.UTC);
        var fixture = PastSessionFixtures.create(List.of(), clock).get(0);
        assertEquals("acceptance-yesterday-" + expected.substring(0, 10), fixture.get("id"));
        assertEquals(expected, fixture.get("endTime"));
        assertEquals(List.of(Map.of("name", "Alice Example", "number", 11)), fixture.get("participants"));
    }
}
