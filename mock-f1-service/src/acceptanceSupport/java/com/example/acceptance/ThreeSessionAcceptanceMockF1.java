package com.example.acceptance;

import com.example.mockf1.MockF1Application;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.SpringApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;

/** Separate scenario-only mock entry point; excluded from the production artifact. */
public class ThreeSessionAcceptanceMockF1 {
    public static void main(String[] args) {
        SpringApplication.run(new Class<?>[]{MockF1Application.class, Fixtures.class}, args);
    }

    @Configuration(proxyBeanMethods = false)
    public static class Fixtures {
        @Bean
        @Primary
        Supplier<List<Map<String, Object>>> threeSessions(
                @Qualifier("staticSessions") Supplier<List<Map<String, Object>>> original) {
            var base = original.get();
            if (base.size() < 3) throw new IllegalStateException("At least three mock sessions are required");
            var snapshot = List.copyOf(base.subList(0, 3));
            if (snapshot.stream().map(session -> session.get("id")).distinct().count() != 3) {
                throw new IllegalStateException("Three distinct mock sessions are required");
            }
            return () -> snapshot;
        }
    }
}
