package com.example.betting;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.IntSupplier;
import java.time.Clock;

@SpringBootApplication
public class BettingApplication {
    @Bean
    IntSupplier randomOdds() {
        return () -> ThreadLocalRandom.current().nextInt(2, 5);
    }

    @Bean
    Clock clock() {
        return Clock.systemUTC();
    }

    public static void main(String[] args) {
        SpringApplication.run(BettingApplication.class, args);
    }
}
