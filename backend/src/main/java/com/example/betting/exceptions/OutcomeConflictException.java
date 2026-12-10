package com.example.betting.exceptions;

public class OutcomeConflictException extends RuntimeException {
    public OutcomeConflictException() { super("Event already settled with a different winner"); }
}
