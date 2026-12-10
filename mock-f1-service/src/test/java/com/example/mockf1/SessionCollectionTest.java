package com.example.mockf1;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
class SessionCollectionTest {
    @Autowired
    MockMvc http;

    @Test
    void returnsASessionCollectionInTheStrapiEnvelope() throws Exception {
        http.perform(get("/api/sessions"))
                .andExpect(status().isOk())
                .andExpect(content().contentTypeCompatibleWith("application/json"))
                .andExpect(jsonPath("$.data").isArray())
                .andExpect(jsonPath("$.data[0].id").value("monza-2023-race"))
                .andExpect(jsonPath("$.data[0].endTime").value("2023-09-03T15:00:00Z"))
                .andExpect(jsonPath("$.meta.pagination.page").value(1))
                .andExpect(jsonPath("$.meta.pagination.pageSize").value(25))
                .andExpect(jsonPath("$.meta.pagination.pageCount").value(1))
                .andExpect(jsonPath("$.meta.pagination.total").value(2));
    }

    @Test
    void providesDistinctItalianRaceAndPracticeSessionsIn2023() throws Exception {
        http.perform(get("/api/sessions"))
                .andExpect(jsonPath("$.data[0].id").value("monza-2023-race"))
                .andExpect(jsonPath("$.data[0].endTime").value("2023-09-03T15:00:00Z"))
                .andExpect(jsonPath("$.data[0].sessionType").value("race"))
                .andExpect(jsonPath("$.data[0].year").value(2023))
                .andExpect(jsonPath("$.data[0].country").value("Italy"))
                .andExpect(jsonPath("$.data[1].id").value("monza-2023-practice"))
                .andExpect(jsonPath("$.data[1].endTime").value("2023-09-01T12:30:00Z"))
                .andExpect(jsonPath("$.data[1].sessionType").value("practice"))
                .andExpect(jsonPath("$.data[1].year").value(2023))
                .andExpect(jsonPath("$.data[1].country").value("Italy"));
    }

    @Test
    void providesBothDriversAsParticipantsInTheRace() throws Exception {
        http.perform(get("/api/sessions"))
                .andExpect(jsonPath("$.data[0].id").value("monza-2023-race"))
                .andExpect(jsonPath("$.data[0].participants[0].name").value("Alice Example"))
                .andExpect(jsonPath("$.data[0].participants[0].number").value(11))
                .andExpect(jsonPath("$.data[0].participants[1].name").value("Bob Example"))
                .andExpect(jsonPath("$.data[0].participants[1].number").value(22));
    }
}
