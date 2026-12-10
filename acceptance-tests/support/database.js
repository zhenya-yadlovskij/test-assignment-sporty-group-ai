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
