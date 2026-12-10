import { Given, When } from '@cucumber/cucumber';
import { execFile } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { inspectDatabase } from '../support/database.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const execFileAsync = promisify(execFile);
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

When('a developer runs the full test script again', { timeout: 910_000 }, async function () {
  const configuration = this.testDatabaseConfiguration;
  assert.ok(configuration, 'The dedicated test database Given must establish the script configuration');

  const scriptPath = path.join(root, 'scripts/test-all.sh');
  const timeoutMs = 900_000;
  const environment = {
    ...process.env,
    TEST_DATABASE_URL: configuration.jdbcUrl,
    TEST_DATABASE_USER: configuration.user,
    TEST_DATABASE_PASSWORD: configuration.password,
  };
  // The full test workflow must consume only its dedicated test-database settings.
  delete environment.DATABASE_URL;

  const result = {
    scriptPath,
    timeoutMs,
    exitCode: null,
    stdout: '',
    stderr: '',
    spawnError: null,
    signal: null,
    timedOut: false,
  };
  try {
    const execution = await execFileAsync(scriptPath, [], {
      cwd: root,
      encoding: 'utf8',
      timeout: timeoutMs,
      maxBuffer: 20 * 1024 * 1024,
      env: environment,
    });
    result.exitCode = 0;
    result.stdout = execution.stdout;
    result.stderr = execution.stderr;
  } catch (error) {
    result.exitCode = Number.isInteger(error.code) ? error.code : null;
    result.stdout = error.stdout ?? '';
    result.stderr = error.stderr ?? '';
    result.signal = error.signal ?? null;
    result.timedOut = Boolean(error.killed) || error.code === 'ETIMEDOUT';
    if (error.pid === undefined) {
      result.spawnError = { code: error.code ?? null, message: error.message };
    }
  }
  this.fullTestScriptResult = result;
});
