import pg from 'pg';

const transientCodes = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE', '57P03']);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function probePostgres(configuration, timeoutMs) {
  const client = new pg.Client({ ...configuration, connectionTimeoutMillis: timeoutMs, query_timeout: timeoutMs });
  try {
    await client.connect();
    const result = await client.query('SELECT current_database() AS database, current_user AS username');
    if (result.rows[0]?.database !== configuration.database || result.rows[0]?.username !== configuration.user) {
      throw new Error('PostgreSQL connected with an unexpected database or user');
    }
  } finally {
    await client.end();
  }
}

export async function waitForPostgres(configuration, {
  timeoutMs = 60_000,
  intervalMs = 500,
  probe = probePostgres,
} = {}) {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    try {
      await probe(configuration, Math.max(1, Math.min(2000, deadline - Date.now())));
      return;
    } catch (error) {
      if (!transientCodes.has(error.code) &&
          error.message !== 'timeout expired' &&
          error.message !== 'Query read timeout' &&
          error.message !== 'Connection terminated unexpectedly') throw error;
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error('Test PostgreSQL host connection did not become ready', { cause: error });
      await pause(Math.min(intervalMs, remaining));
    }
  }
}
