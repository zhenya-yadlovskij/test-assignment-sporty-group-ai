package com.example.betting;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

@Component
class HttpF1SessionClient implements F1SessionClient {
    private final RestClient client;

    HttpF1SessionClient(@Value("${f1.service.base-url}") String baseUrl) {
        this.client = RestClient.builder().baseUrl(baseUrl).build();
    }

    @Override
    public SessionCollection sessions() {
        return client.get().uri("/api/sessions").retrieve().body(SessionCollection.class);
    }
}
