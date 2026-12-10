package com.example.betting;

class OutcomeConflictException extends RuntimeException {
    OutcomeConflictException() { super("Event already settled with a different winner"); }
}
