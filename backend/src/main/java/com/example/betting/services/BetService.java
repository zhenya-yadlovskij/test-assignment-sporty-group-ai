package com.example.betting.services;

import com.example.betting.controllers.BetController;
import com.example.betting.exceptions.InvalidBetException;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class BetService {
    private final JdbcTemplate db;

    public BetService(JdbcTemplate db) {
        this.db = db;
    }

    @Transactional
    public BetController.Bet place(BetController.Request bet) {
        if (bet == null || bet.userId() == null || bet.eventId() == null || bet.eventId().isBlank()
                || bet.driverId() == null || bet.quoteId() == null) {
            throw new InvalidBetException("Bet requires user, event, driver, stake, and quote");
        }
        if (bet.stake() == null || bet.stake().signum() <= 0 || bet.stake().scale() > 2) {
            throw new InvalidBetException("Stake must be positive with at most two decimal places");
        }
        long cents;
        try {
            cents = bet.stake().movePointRight(2).longValueExact();
        } catch (ArithmeticException exception) {
            throw new InvalidBetException("Stake is too large");
        }
        db.update("insert into event_betting_state (event_id) values (?) on conflict do nothing", bet.eventId());
        db.queryForObject("select event_id from event_betting_state where event_id = ? for update", String.class, bet.eventId());
        if (Boolean.TRUE.equals(db.queryForObject(
                "select exists(select 1 from session_outcomes where event_id = ?)", Boolean.class, bet.eventId()))) {
            throw new InvalidBetException("Event is settled");
        }
        var balances = db.query("select balance_cents from betting_users where id = ? for update",
                (rs, row) -> rs.getLong("balance_cents"), bet.userId());
        if (balances.isEmpty()) {
            throw new InvalidBetException("Unknown user");
        }
        long balance = balances.get(0);
        if (cents > balance) {
            throw new InvalidBetException("Insufficient funds");
        }
        var quotedOdds = db.query("select odds from market_quotes where id = ? and event_id = ? and driver_number = ?",
                (rs, row) -> rs.getInt("odds"), bet.quoteId(), bet.eventId(), bet.driverId());
        if (quotedOdds.isEmpty()) {
            throw new InvalidBetException("Quote does not match the event and driver");
        }
        int odds = quotedOdds.get(0);
        UUID id = UUID.randomUUID();
        db.update("update betting_users set balance_cents = balance_cents - ? where id = ?", cents, bet.userId());
        db.update("insert into bets (id,user_id,event_id,driver_number,quote_id,stake_cents,odds,status) values (?,?,?,?,?,?,?,'pending')",
                id, bet.userId(), bet.eventId(), bet.driverId(), bet.quoteId(), cents, odds);
        return new BetController.Bet(id, bet.userId(), bet.eventId(), bet.driverId(), bet.quoteId(), odds);
    }
}
