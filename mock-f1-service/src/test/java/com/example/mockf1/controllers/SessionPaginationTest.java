package com.example.mockf1.controllers;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
class SessionPaginationTest {
    @Autowired MockMvc http;

    @Test
    void returnsTheRequestedPageWithPaginationMetadata() throws Exception {
        http.perform(get("/api/sessions")
                        .param("pagination[page]", "2")
                        .param("pagination[pageSize]", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2))
                .andExpect(jsonPath("$.data[0].id").value("101"))
                .andExpect(jsonPath("$.meta.pagination.page").value(2))
                .andExpect(jsonPath("$.meta.pagination.pageSize").value(2))
                .andExpect(jsonPath("$.meta.pagination.pageCount").value(3))
                .andExpect(jsonPath("$.meta.pagination.total").value(5));
    }

    @Test
    void filtersByAllEqualityConditionsBeforePagination() throws Exception {
        http.perform(get("/api/sessions")
                        .param("filters[sessionType][$eq]", "race")
                        .param("filters[year][$eq]", "2023")
                        .param("filters[country][$eq]", "Italy")
                        .param("pagination[page]", "2")
                        .param("pagination[pageSize]", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1))
                .andExpect(jsonPath("$.data[0].id").value("italy-2023-race-3"))
                .andExpect(jsonPath("$.meta.pagination.page").value(2))
                .andExpect(jsonPath("$.meta.pagination.pageSize").value(2))
                .andExpect(jsonPath("$.meta.pagination.pageCount").value(2))
                .andExpect(jsonPath("$.meta.pagination.total").value(3));
    }

    @ParameterizedTest
    @CsvSource({"pagination[page], 0", "pagination[page], -1", "pagination[page], abc",
            "pagination[pageSize], 0", "pagination[pageSize], -1", "pagination[pageSize], abc",
            "filters[year][$eq], abc", "pagination[start], 1"})
    void rejectsInvalidCollectionParameters(String name, String value) throws Exception {
        http.perform(get("/api/sessions").param(name, value))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.status").value(400))
                .andExpect(jsonPath("$.error.name").isString())
                .andExpect(jsonPath("$.error.message").isString())
                .andExpect(jsonPath("$.error.details").isMap());
    }

    @Test
    void rejectsAnExplicitlyEmptyPage() throws Exception {
        http.perform(get("/api/sessions").param("pagination[page]", ""))
                .andExpect(status().isBadRequest());
    }

    @Test
    void reportsEmptyResultsForNonmatchingFilters() throws Exception {
        http.perform(get("/api/sessions").param("filters[year][$eq]", "1900"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(0))
                .andExpect(jsonPath("$.meta.pagination.page").value(1))
                .andExpect(jsonPath("$.meta.pagination.pageSize").value(25))
                .andExpect(jsonPath("$.meta.pagination.pageCount").value(0))
                .andExpect(jsonPath("$.meta.pagination.total").value(0));
    }

    @Test
    void returnsAnEmptyPageBeyondTheLastPage() throws Exception {
        http.perform(get("/api/sessions").param("pagination[page]", "999")
                        .param("pagination[pageSize]", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(0))
                .andExpect(jsonPath("$.meta.pagination.page").value(999))
                .andExpect(jsonPath("$.meta.pagination.pageCount").value(3))
                .andExpect(jsonPath("$.meta.pagination.total").value(5));
    }

    @Test
    void rejectsRepeatedCollectionParameters() throws Exception {
        http.perform(get("/api/sessions").param("pagination[page]", "1", "2"))
                .andExpect(status().isBadRequest());
    }
}
