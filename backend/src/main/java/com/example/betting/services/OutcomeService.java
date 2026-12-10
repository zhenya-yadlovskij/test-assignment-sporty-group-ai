package com.example.betting.services;

import com.example.betting.controllers.OutcomeController;
import com.example.betting.clients.F1SessionClient;
import com.example.betting.repositories.SessionOutcomeRepository;
import com.example.betting.exceptions.InvalidBetException;
import com.example.betting.exceptions.OutcomeConflictException;

import org.springframework.stereotype.Service;
import java.time.Clock;
import java.time.Instant;
import java.time.DateTimeException;
import org.springframework.web.client.RestClientException;

@Service
public class OutcomeService {
    private final F1SessionClient f1;
    private final SettlementTransaction transaction;
    private final SessionOutcomeRepository outcomes;
    private final Clock clock;

    public OutcomeService(F1SessionClient f1, SettlementTransaction transaction, SessionOutcomeRepository outcomes, Clock clock) {
        this.f1 = f1;
        this.transaction = transaction;
        this.outcomes = outcomes;
        this.clock = clock;
    }

    public OutcomeController.Outcome settle(String event, int winner) {
        var existing = outcomes.winner(event);
        if (existing.isPresent()) {
            if (existing.get() != winner) throw new OutcomeConflictException();
            return new OutcomeController.Outcome(event, winner);
        }
        var session = f1.session(event);
        if (session == null || !event.equals(session.id()) || session.endTime() == null || session.participants() == null) {
            throw new RestClientException("Invalid F1 session data");
        }
        Instant endTime;
        try {
            endTime = Instant.parse(session.endTime());
        } catch (DateTimeException error) {
            throw new RestClientException("Invalid F1 session data", error);
        }
        if (!endTime.isBefore(clock.instant())) {
            throw new InvalidBetException("Event has not finished");
        }
        if (session.participants().stream().anyMatch(p -> p == null || p.number() == null)) {
            throw new RestClientException("Invalid F1 session data");
        }
        if (session.participants().stream().noneMatch(p -> p.number() == winner)) {
            throw new InvalidBetException("Winner did not participate");
        }
        transaction.settle(event, winner);
        return new OutcomeController.Outcome(event, winner);
    }
}
