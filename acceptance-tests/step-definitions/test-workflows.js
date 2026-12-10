import { Given } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { inspectDatabase } from '../support/database.js';

const expectedDatabase = 'f1_betting_test';
const defaultDatabaseUrl = 'jdbc:postgresql://127.0.0.1:5432/f1_betting_test';

Given('the dedicated test database remains from an earlier test run', async function () {
  const jdbcUrl = process.env.TEST_DATABASE_URL || defaultDatabaseUrl;
  const user = process.env.TEST_DATABASE_USER || 'f1';
  const password = process.env.TEST_DATABASE_PASSWORD || 'f1';

  assert.ok(jdbcUrl.startsWith('jdbc:'), 'TEST_DATABASE_URL must be a JDBC URL');
  let databaseUrl;
  try {
    databaseUrl = new URL(jdbcUrl.slice('jdbc:'.length));
  } catch (error) {
    assert.fail(`TEST_DATABASE_URL must be a valid PostgreSQL JDBC URL: ${error.message}`);
  }
  assert.equal(databaseUrl.protocol, 'postgresql:', 'TEST_DATABASE_URL must use PostgreSQL');
  assert.ok(databaseUrl.hostname, 'TEST_DATABASE_URL must specify a database host');

  let database;
  try {
    database = decodeURIComponent(databaseUrl.pathname.replace(/^\/+/, ''));
  } catch (error) {
    assert.fail(`TEST_DATABASE_URL must contain a valid database name: ${error.message}`);
  }
  assert.equal(database, expectedDatabase,
    `This acceptance scenario may connect only to ${expectedDatabase}; refusing any other database`);

  const configuration = {
    host: databaseUrl.hostname,
    port: databaseUrl.port ? Number(databaseUrl.port) : 5432,
    database,
    user,
    password,
    connectionTimeoutMillis: 5_000,
  };
  const identity = await inspectDatabase(configuration);
  assert.equal(identity.database, expectedDatabase,
    `PostgreSQL must confirm the retained ${expectedDatabase} database`);
  assert.equal(identity.username, user,
    'PostgreSQL must confirm the configured test database user');

  this.testDatabaseConfiguration = {
    jdbcUrl,
    host: configuration.host,
    port: configuration.port,
    database,
    user,
    password,
  };
  this.testDatabaseIdentity = identity;
});
