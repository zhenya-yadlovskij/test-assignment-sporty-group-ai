package com.example.betting;

import java.util.List;

interface F1SessionClient {
    SessionCollection sessions();

    record Participant(String name, int number) {}
    record Session(String id, String endTime, String sessionType, Integer year, String country,
                   List<Participant> participants) {}
    record Pagination(int page, int pageSize, int pageCount, int total) {}
    record Meta(Pagination pagination) {}
    record SessionCollection(List<Session> data, Meta meta) {}
}
