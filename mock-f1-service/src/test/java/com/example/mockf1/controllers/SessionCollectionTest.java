package com.example.mockf1.controllers;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.HashSet;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.junit.jupiter.api.Assertions.assertEquals;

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
                .andExpect(jsonPath("$.meta.pagination.total").value(5));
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

    @Test
    void providesSession101WithDriver11() throws Exception {
        http.perform(get("/api/sessions"))
                .andExpect(jsonPath("$.data[2].id").value("101"))
                .andExpect(jsonPath("$.data[2].endTime").value("2023-07-09T15:00:00Z"))
                .andExpect(jsonPath("$.data[2].participants[0].number").value(11));
    }

    @Test
    void providesBobExampleAsParticipantInSession101() throws Exception {
        http.perform(get("/api/sessions"))
                .andExpect(jsonPath("$.data[2].id").value("101"))
                .andExpect(jsonPath("$.data[2].participants[1].name").value("Bob Example"))
                .andExpect(jsonPath("$.data[2].participants[1].number").value(22));
    }

    @Test
    void retrievesOneSessionById() throws Exception {
        http.perform(get("/api/sessions/101"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.id").value("101"))
                .andExpect(jsonPath("$.data.participants[0].number").value(11))
                .andExpect(jsonPath("$.meta").isMap());
    }

    @Test
    void reportsAnUnknownSession() throws Exception {
        http.perform(get("/api/sessions/unknown"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.data").doesNotExist())
                .andExpect(jsonPath("$.error.status").value(404));
    }

    @Test
    void rejectsUnsupportedSessionDetailParameters() throws Exception {
        http.perform(get("/api/sessions/101").param("populate", "*"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.data").doesNotExist())
                .andExpect(jsonPath("$.error.status").value(400))
                .andExpect(jsonPath("$.error.name").isString())
                .andExpect(jsonPath("$.error.message").isString())
                .andExpect(jsonPath("$.error.details").isMap());
    }

    @Test
    void exposesAnExplicitEmptyParticipantListForPractice() throws Exception {
        http.perform(get("/api/sessions/monza-2023-practice"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.participants").isArray())
                .andExpect(jsonPath("$.data.participants").isEmpty());
    }

    @Test
    void providesExactlyThreeDistinctItalianRacesIn2023() throws Exception {
        var response = http.perform(get("/api/sessions")).andExpect(status().isOk()).andReturn();
        var data = new ObjectMapper().readTree(response.getResponse().getContentAsString()).path("data");
        var ids = new HashSet<String>();
        int matches = 0;
        for (var session : data) {
            if (session.path("sessionType").asText().equals("race")
                    && session.path("country").asText().equals("Italy") && session.path("year").asInt() == 2023) {
                matches++;
                ids.add(session.path("id").asText());
            }
        }
        assertEquals(3, matches);
        assertEquals(Set.of("monza-2023-race", "italy-2023-race-2", "italy-2023-race-3"), ids);
    }
}
