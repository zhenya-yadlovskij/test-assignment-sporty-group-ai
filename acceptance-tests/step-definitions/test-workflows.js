import { Given, Then, When } from '@cucumber/cucumber';
import { execFile } from 'node:child_process';
import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { load } from 'cheerio';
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
    startedAt: Date.now(),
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

Then('all tests including integration tests are executed', async function () {
  const result = this.fullTestScriptResult;
  assert.ok(result, 'The full test script When must capture its process result');
  assert.equal(result.spawnError, null,
    `The full test script must spawn successfully: ${result.spawnError?.message ?? ''}`);
  assert.equal(result.timedOut, false, 'The full test script must finish before its timeout');
  assert.equal(result.exitCode, 0,
    `The full test script must pass; stderr: ${result.stderr}`);

  const freshSince = result.startedAt - 1_000;
  const moduleReports = [
    { module: 'backend', directory: path.join(root, 'backend/build/test-results/test') },
    { module: 'mock-f1-service', directory: path.join(root, 'mock-f1-service/build/test-results/test') },
  ];
  const reportsByModule = new Map();
  for (const { module, directory } of moduleReports) {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      assert.fail(`${module} must produce Gradle JUnit XML reports in ${directory}: ${error.message}`);
    }

    const reports = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.xml')) continue;
      const reportPath = path.join(directory, entry.name);
      const [xml, metadata] = await Promise.all([
        readFile(reportPath, 'utf8'),
        stat(reportPath),
      ]);
      if (metadata.mtimeMs < freshSince) continue;

      const document = load(xml, { xmlMode: true });
      const suites = document('testsuite');
      const testCases = document('testsuite testcase');
      const skippedCases = document('testsuite testcase skipped');
      const skippedSuiteCount = suites.toArray().reduce(
        (total, suite) => total + Number(document(suite).attr('skipped') || 0),
        0,
      );
      reports.push({
        name: entry.name,
        path: reportPath,
        testCases: testCases.length,
        skippedCases: skippedCases.length + skippedSuiteCount,
      });
    }
    assert.ok(reports.length > 0,
      `${module} must have fresh Gradle JUnit XML reports created by this test-script run`);
    assert.ok(reports.reduce((total, report) => total + report.testCases, 0) > 0,
      `${module} fresh JUnit reports must contain test cases`);
    reportsByModule.set(module, reports);
  }

  const integrationTestClasses = [
    'com.example.betting.services.SettlementPostgresTest',
    'com.example.betting.repositories.UserSeedPostgresTest',
    'com.example.betting.repositories.MarketQuotePostgresTest',
    'com.example.betting.services.BetPlacementPostgresTest',
    'com.example.betting.services.BetSettlementSafetyPostgresTest',
    'com.example.betting.services.BettingDurabilityPostgresTest',
  ];
  const backendReports = reportsByModule.get('backend');
  for (const className of integrationTestClasses) {
    const reportName = `TEST-${className}.xml`;
    const report = backendReports.find(({ name }) => name === reportName);
    assert.ok(report, `Backend must produce a fresh JUnit report for ${className}`);
    assert.ok(report.testCases > 0, `${className} must report at least one executed test case`);
    assert.equal(report.skippedCases, 0, `${className} must not report skipped tests`);
  }

  const testDatabaseConfiguration = this.testDatabaseConfiguration;
  const earlierIdentity = this.testDatabaseIdentity;
  assert.ok(testDatabaseConfiguration && earlierIdentity,
    'The dedicated test database Given must store its configuration and verified identity');
  const currentIdentity = await inspectDatabase(testDatabaseConfiguration);
  assert.equal(currentIdentity.database, expectedDatabase,
    'The test database must remain available after the full test script');
  assert.equal(currentIdentity.username, earlierIdentity.username,
    'The test database user must remain the same after the full test script');

  this.fullTestRunEvidence = {
    moduleReports: Object.fromEntries([...reportsByModule].map(([module, reports]) => [
      module,
      reports.map(({ name, testCases }) => ({ name, testCases })),
    ])),
    integrationTestClasses,
    databaseIdentity: currentIdentity,
  };
});
