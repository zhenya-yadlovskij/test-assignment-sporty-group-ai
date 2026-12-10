package com.example.betting;

import javax.sql.DataSource;

import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import static org.junit.jupiter.api.Assertions.assertEquals;

@SpringBootTest(properties = {"spring.datasource.url=jdbc:postgresql://localhost:5432/f1_betting",
        "spring.flyway.enabled=false"})
class PostgresConfigurationTest {
    @Autowired
    DataSource dataSource;

    @Test
    void configuresAPostgresDataSource() {
        assertEquals("jdbc:postgresql://localhost:5432/f1_betting",
                ((HikariDataSource) dataSource).getJdbcUrl());
    }
}
