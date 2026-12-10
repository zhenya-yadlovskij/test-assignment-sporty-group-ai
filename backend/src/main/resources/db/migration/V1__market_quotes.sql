CREATE TABLE market_quotes (
    id UUID PRIMARY KEY,
    event_id TEXT NOT NULL,
    driver_number INTEGER NOT NULL,
    odds INTEGER NOT NULL CHECK (odds BETWEEN 2 AND 4)
);
