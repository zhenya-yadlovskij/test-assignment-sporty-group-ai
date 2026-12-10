import pg from 'pg';

export async function inspectDatabase(configuration) {
  const client = new pg.Client({ ...configuration, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    const result = await client.query('SELECT current_database() AS database, current_user AS username');
    return result.rows[0];
  } finally {
    await client.end();
  }
}

export async function readSeededUser(configuration, userId) {
  const client = new pg.Client({ ...configuration, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    const result = await client.query('SELECT id, balance_cents FROM betting_users WHERE id = $1', [userId]);
    return result.rows[0];
  } finally {
    await client.end();
  }
}

export async function readMarketQuote(configuration, quoteId) {
  const client = new pg.Client({ ...configuration, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    const result = await client.query(
      'SELECT event_id, driver_number, odds FROM market_quotes WHERE id = $1',
      [quoteId],
    );
    return result.rows[0];
  } finally {
    await client.end();
  }
}

export async function readBet(configuration, betId) {
  const client = new pg.Client({ ...configuration, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    const result = await client.query(
      'SELECT id, user_id, event_id, driver_number, quote_id, stake_cents, odds, status FROM bets WHERE id = $1',
      [betId],
    );
    return result.rows[0];
  } finally {
    await client.end();
  }
}

export async function readBetIds(configuration) {
  const client = new pg.Client({ ...configuration, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    const result = await client.query('SELECT id FROM bets ORDER BY id');
    return result.rows.map((row) => row.id);
  } finally {
    await client.end();
  }
}

export async function isSessionSettled(configuration, sessionId) {
  const client = new pg.Client({ ...configuration, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    const result = await client.query(
      'SELECT EXISTS (SELECT 1 FROM session_outcomes WHERE event_id = $1) AS settled',
      [sessionId],
    );
    return result.rows[0].settled;
  } finally {
    await client.end();
  }
}

export async function readSettlementState(configuration) {
  const client = new pg.Client({ ...configuration, connectionTimeoutMillis: 5000 });
  try {
    await client.connect();
    await client.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const users = await client.query('SELECT id, balance_cents FROM betting_users ORDER BY id');
    const bets = await client.query(
      'SELECT id, user_id, event_id, driver_number, quote_id, stake_cents, odds, status FROM bets ORDER BY id',
    );
    const outcomes = await client.query('SELECT event_id, winning_driver_number FROM session_outcomes ORDER BY event_id');
    await client.query('COMMIT');
    return { users: users.rows, bets: bets.rows, outcomes: outcomes.rows };
  } finally {
    await client.end();
  }
}
