package com.example.betting.services;

import com.example.betting.exceptions.OutcomeConflictException;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SettlementTransaction {
    private final JdbcTemplate db;

    public SettlementTransaction(JdbcTemplate db) { this.db = db; }

    @Transactional
    void settle(String event, int winner) {
        db.update("insert into event_betting_state (event_id) values (?) on conflict do nothing", event);
        db.queryForObject("select event_id from event_betting_state where event_id = ? for update", String.class, event);
        var existing = db.query("select winning_driver_number from session_outcomes where event_id = ?",
                (rs, row) -> rs.getInt(1), event);
        if (!existing.isEmpty()) {
            if (existing.get(0) != winner) throw new OutcomeConflictException();
            return;
        }
        db.update("insert into session_outcomes (event_id,winning_driver_number) values (?,?)", event, winner);
        var users = db.queryForList("""
                select id from betting_users
                where id in (select user_id from bets where event_id = ? and status = 'pending')
                order by id for update
                """, Long.class, event);
        for (Long user : users) {
            db.update("""
                    update betting_users set balance_cents = balance_cents +
                        (select coalesce(sum(stake_cents::numeric * odds), 0)
                         from bets where event_id = ? and user_id = ? and driver_number = ? and status = 'pending')
                    where id = ?
                    """, event, user, winner, user);
        }
        db.update("""
                update bets set status = case when driver_number = ? then 'won' else 'lost' end
                where event_id = ? and status = 'pending'
                """, winner, event);
    }
}
