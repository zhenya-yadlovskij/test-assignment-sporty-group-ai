package com.example.betting.repositories;

import java.util.UUID;
import java.util.function.IntSupplier;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class MarketQuoteRepository {
    public record Quote(UUID id, int odds) {}

    private final JdbcTemplate database;
    private final IntSupplier odds;

    public MarketQuoteRepository(JdbcTemplate database, IntSupplier odds) {
        this.database = database;
        this.odds = odds;
    }

    public Quote issue(String eventId, int driverNumber) {
        var quote = new Quote(UUID.randomUUID(), odds.getAsInt());
        int inserted = database.update(
                "insert into market_quotes (id, event_id, driver_number, odds) values (?, ?, ?, ?)",
                quote.id(), eventId, driverNumber, quote.odds());
        if (inserted != 1) {
            throw new IllegalStateException("Could not persist market quote");
        }
        return quote;
    }
}
