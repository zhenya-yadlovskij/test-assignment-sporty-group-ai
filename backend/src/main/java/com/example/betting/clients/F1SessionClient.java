package com.example.betting.clients;

import java.util.List;

public interface F1SessionClient {
    SessionCollection sessions();
    Session session(String id);

    default List<Session> hydrateParticipants(List<Session> sessions) {
        return sessions;
    }

    record Participant(String name, Integer number) {}
    record Session(String id, String endTime, String sessionType, Integer year, String country,
                   List<Participant> participants) {}
    record Pagination(int page, int pageSize, int pageCount, int total) {}
    record Meta(Pagination pagination) {}
    record SessionCollection(List<Session> data, Meta meta) {}
    record SessionResponse(Session data, Meta meta) {}
}
