package com.example.betting.controllers;

import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;

@RestControllerAdvice
public class FrameworkErrorHandler extends ResponseEntityExceptionHandler {
    private static final Logger LOG = LoggerFactory.getLogger(FrameworkErrorHandler.class);

    @Override
    protected ResponseEntity<Object> handleExceptionInternal(
            Exception exception, Object ignored, HttpHeaders headers, HttpStatusCode status, WebRequest request) {
        var responseHeaders = new HttpHeaders();
        responseHeaders.putAll(headers);
        responseHeaders.setContentType(MediaType.APPLICATION_JSON);
        return new ResponseEntity<>(envelope(status), responseHeaders, status);
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<Object> unexpected(Exception exception) {
        LOG.error("Unhandled request failure", exception);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR).contentType(MediaType.APPLICATION_JSON)
                .body(envelope(HttpStatus.INTERNAL_SERVER_ERROR));
    }

    private Map<String, Object> envelope(HttpStatusCode status) {
        var known = HttpStatus.resolve(status.value());
        String message = known == null ? "Request failed" : known.getReasonPhrase();
        String name = status.value() == 404 ? "NotFoundError"
                : status.is4xxClientError() ? "ClientError" : "InternalServerError";
        var body = new LinkedHashMap<String, Object>();
        body.put("data", null);
        body.put("error", Map.of("status", status.value(), "name", name, "message", message, "details", Map.of()));
        return body;
    }
}
