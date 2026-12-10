package com.example.betting.clients;

import com.example.betting.exceptions.UnknownSessionException;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClientException;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import java.time.Duration;
import java.util.ArrayList;

@Component
public class HttpF1SessionClient implements F1SessionClient {
    private final RestClient client;

    public HttpF1SessionClient(@Value("${f1.service.base-url}") String baseUrl) {
        var factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(Duration.ofSeconds(2));
        factory.setReadTimeout(Duration.ofSeconds(2));
        this.client = RestClient.builder().baseUrl(baseUrl).requestFactory(factory).build();
    }

    @Override
    public SessionCollection sessions() {
        var first = client.get().uri("/api/sessions").retrieve().body(SessionCollection.class);
        if (first == null || first.data() == null || first.meta() == null || first.meta().pagination() == null) {
            throw new RestClientException("Invalid F1 session collection");
        }
        var pagination = first.meta().pagination();
        if (pagination.page() != 1 || pagination.pageCount() < 0 || pagination.pageSize() < 1 || pagination.total() < 0
                || pagination.pageCount() != ((long) pagination.total() + pagination.pageSize() - 1) / pagination.pageSize()) {
            throw new RestClientException("Invalid F1 pagination");
        }
        var all = new ArrayList<>(first.data());
        for (long page = 2; page <= pagination.pageCount(); page++) {
            final long requested = page;
            var next = client.get().uri(builder -> builder.path("/api/sessions")
                            .queryParam("pagination[page]", requested)
                            .queryParam("pagination[pageSize]", pagination.pageSize()).build())
                    .retrieve().body(SessionCollection.class);
            if (next == null || next.data() == null || next.meta() == null || next.meta().pagination() == null
                    || next.meta().pagination().page() != page
                    || next.meta().pagination().pageCount() != pagination.pageCount()
                    || next.meta().pagination().pageSize() != pagination.pageSize()
                    || next.meta().pagination().total() != pagination.total()) {
                throw new RestClientException("Invalid F1 pagination");
            }
            all.addAll(next.data());
        }
        if (all.size() != pagination.total()) {
            throw new RestClientException("Incomplete F1 session collection");
        }
        return new SessionCollection(all, first.meta());
    }

    @Override
    public Session session(String id) {
        try {
            var response = client.get().uri("/api/sessions/{id}", id).retrieve().body(SessionResponse.class);
            if (response == null || response.data() == null) {
                throw new RestClientException("Invalid F1 session data");
            }
            return response.data();
        } catch (HttpClientErrorException.NotFound error) {
            throw new UnknownSessionException();
        }
    }
}
