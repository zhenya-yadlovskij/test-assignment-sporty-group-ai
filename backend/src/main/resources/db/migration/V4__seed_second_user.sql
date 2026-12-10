INSERT INTO betting_users (id, balance_cents)
VALUES (2, 10000)
ON CONFLICT (id) DO NOTHING;
