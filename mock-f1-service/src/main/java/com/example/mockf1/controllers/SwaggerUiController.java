package com.example.mockf1.controllers;

import io.swagger.v3.oas.annotations.Hidden;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Hidden
public class SwaggerUiController {
    @GetMapping(value = "/swagger-ui/index.html", produces = MediaType.TEXT_HTML_VALUE)
    public String swaggerUi() {
        return """
                <!DOCTYPE html>
                <html lang="en">
                  <head>
                    <meta charset="UTF-8"><title>Mock F1 Service API</title>
                    <link rel="stylesheet" href="/swagger-ui/swagger-ui.css">
                  </head>
                  <body>
                    <div id="swagger-ui"></div>
                    <script src="/swagger-ui/swagger-ui-bundle.js"></script>
                    <script>window.onload = () => SwaggerUIBundle({url: "/v3/api-docs", dom_id: "#swagger-ui"});</script>
                  </body>
                </html>
                """;
    }
}
