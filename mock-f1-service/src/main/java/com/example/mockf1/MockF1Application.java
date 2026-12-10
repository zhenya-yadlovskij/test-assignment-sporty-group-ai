package com.example.mockf1;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import io.swagger.v3.oas.annotations.OpenAPIDefinition;
import io.swagger.v3.oas.annotations.info.Info;

@SpringBootApplication
@OpenAPIDefinition(info = @Info(title = "Mock F1 Service API", version = "1.0.0"))
public class MockF1Application {
    public static void main(String[] args) {
        SpringApplication.run(MockF1Application.class, args);
    }
}
