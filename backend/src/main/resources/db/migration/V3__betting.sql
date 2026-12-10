CREATE TABLE betting_users (
    id BIGINT PRIMARY KEY,
    balance_cents BIGINT NOT NULL CHECK (balance_cents >= 0)
);

INSERT INTO betting_users (id, balance_cents) VALUES (1, 10000);

CREATE TABLE event_betting_state (
    event_id TEXT PRIMARY KEY
);

CREATE TABLE bets (
    id UUID PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES betting_users(id),
    event_id TEXT NOT NULL REFERENCES event_betting_state(event_id),
    driver_number INTEGER NOT NULL,
    quote_id UUID NOT NULL REFERENCES market_quotes(id),
    stake_cents BIGINT NOT NULL CHECK (stake_cents > 0),
    odds INTEGER NOT NULL CHECK (odds BETWEEN 2 AND 4),
    status TEXT NOT NULL CHECK (status IN ('pending', 'won', 'lost'))
);
