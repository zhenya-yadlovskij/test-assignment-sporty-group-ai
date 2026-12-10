package com.example.betting;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import java.util.Optional;

@Repository
class SessionOutcomeRepository {
    private final JdbcTemplate database;

    SessionOutcomeRepository(JdbcTemplate database) {
        this.database = database;
    }

    boolean isSettled(String eventId) {
        return Boolean.TRUE.equals(database.queryForObject(
                "select exists(select 1 from session_outcomes where event_id = ?)",
                Boolean.class, eventId));
    }

    Optional<Integer> winner(String eventId) {
        return database.query("select winning_driver_number from session_outcomes where event_id = ?",
                (rs, row) -> rs.getInt(1), eventId).stream().findFirst();
    }
}
