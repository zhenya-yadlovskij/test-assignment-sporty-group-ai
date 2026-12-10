package com.example.betting;

class InvalidBetException extends RuntimeException {
    InvalidBetException(String message) {
        super(message);
    }
}
