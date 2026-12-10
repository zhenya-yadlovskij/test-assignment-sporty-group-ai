package com.example.betting;

import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class MarketQuoteRepository {
    record Quote(UUID id, int odds) {}

    private final JdbcTemplate database;

    MarketQuoteRepository(JdbcTemplate database) {
        this.database = database;
    }

    Quote issue(String eventId, int driverNumber) {
        var quote = new Quote(UUID.randomUUID(), ThreadLocalRandom.current().nextInt(2, 5));
        int inserted = database.update(
                "insert into market_quotes (id, event_id, driver_number, odds) values (?, ?, ?, ?)",
                quote.id(), eventId, driverNumber, quote.odds());
        if (inserted != 1) {
            throw new IllegalStateException("Could not persist market quote");
        }
        return quote;
    }
}
