package com.example.acceptance;

import java.util.function.IntSupplier;
import com.example.betting.BettingApplication;
import org.springframework.boot.SpringApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;

/** Separate test-only entry point; never included in the production artifact. */
public class AcceptanceBackend {
    public static void main(String[] args) {
        SpringApplication.run(new Class<?>[]{BettingApplication.class, FixedOdds.class}, args);
    }

    @Configuration(proxyBeanMethods = false)
    static class FixedOdds {
        @Bean
        @Primary
        IntSupplier acceptanceOdds() {
            return () -> 3;
        }
    }
}
