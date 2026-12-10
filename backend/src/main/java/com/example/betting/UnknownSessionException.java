package com.example.betting;

class UnknownSessionException extends RuntimeException {
    UnknownSessionException() { super("Unknown session"); }
}
