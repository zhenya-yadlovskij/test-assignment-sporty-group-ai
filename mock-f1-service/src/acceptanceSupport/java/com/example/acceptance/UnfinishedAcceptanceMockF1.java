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

/** Separate scenario-only mock entry point; excluded from the production artifact. */
public class UnfinishedAcceptanceMockF1 {
    public static void main(String[] args) {
        SpringApplication.run(new Class<?>[]{MockF1Application.class, Fixtures.class}, args);
    }

    @Configuration(proxyBeanMethods = false)
    static class Fixtures {
        @Bean
        @Primary
        Supplier<List<Map<String, Object>>> unfinishedSessions(
                @Qualifier("staticSessions") Supplier<List<Map<String, Object>>> original) {
            var snapshot = UnfinishedSessionFixtures.create(original.get(), Clock.systemUTC());
            return () -> snapshot;
        }
    }
}
