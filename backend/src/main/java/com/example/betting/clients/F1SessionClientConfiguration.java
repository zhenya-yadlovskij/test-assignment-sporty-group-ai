package com.example.betting.clients;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class F1SessionClientConfiguration {
    @Bean
    F1SessionClient f1SessionClient(
            @Value("${f1.source:mock}") String source,
            @Value("${f1.service.base-url:http://localhost:8081}") String mockBaseUrl,
            @Value("${f1.openf1.base-url:https://api.openf1.org}") String openF1BaseUrl) {
        return switch (source) {
            case "mock" -> new HttpF1SessionClient(mockBaseUrl);
            case "openf1" -> new OpenF1SessionClient(openF1BaseUrl);
            default -> throw new IllegalArgumentException("F1_SOURCE must be either 'mock' or 'openf1'");
        };
    }
}
