package com.example.betting.exceptions;

public class UnknownSessionException extends RuntimeException {
    public UnknownSessionException() { super("Unknown session"); }
}
