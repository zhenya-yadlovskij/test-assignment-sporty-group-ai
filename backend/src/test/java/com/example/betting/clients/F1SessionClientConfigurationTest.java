package com.example.betting.clients;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

import static org.assertj.core.api.Assertions.assertThat;

class F1SessionClientConfigurationTest {
    private final ApplicationContextRunner context = new ApplicationContextRunner()
            .withUserConfiguration(F1SessionClientConfiguration.class);

    @Test
    void selectsTheMockClientByDefault() {
        context.run(application -> assertThat(application.getBean(F1SessionClient.class))
                .isInstanceOf(HttpF1SessionClient.class));
    }

    @Test
    void selectsOpenF1WhenConfigured() {
        context.withPropertyValues("f1.source=openf1").run(application ->
                assertThat(application.getBean(F1SessionClient.class))
                        .isInstanceOf(OpenF1SessionClient.class));
    }

    @Test
    void rejectsAnUnrecognizedSource() {
        context.withPropertyValues("f1.source=unknown").run(application ->
                assertThat(application).hasFailed());
    }
}
