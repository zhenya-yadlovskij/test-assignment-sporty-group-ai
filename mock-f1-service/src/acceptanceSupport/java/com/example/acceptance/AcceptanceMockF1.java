package com.example.acceptance;

import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import com.example.mockf1.MockF1Application;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.SpringApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;

/** Separate test-only entry point; never included in the production artifact. */
public class AcceptanceMockF1 {
    public static void main(String[] args) {
        SpringApplication.run(new Class<?>[]{MockF1Application.class, Fixtures.class}, args);
    }

    @Configuration(proxyBeanMethods = false)
    static class Fixtures {
        @Bean
        @Primary
        Supplier<List<Map<String, Object>>> acceptanceSessions(
                @Qualifier("staticSessions") Supplier<List<Map<String, Object>>> original) {
            var snapshot = PastSessionFixtures.create(original.get(), Clock.systemUTC());
            return () -> snapshot;
        }
    }
}
