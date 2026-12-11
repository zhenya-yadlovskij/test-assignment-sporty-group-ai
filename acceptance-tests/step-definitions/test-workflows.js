import { After, Given, Then, When } from '@cucumber/cucumber';
import { execFile } from 'node:child_process';
import assert from 'node:assert/strict';
import { open, readdir, readFile, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { load } from 'cheerio';
import { inspectDatabase, readMarketQuote, readSettlementState } from '../support/database.js';
import { BettingBackend } from '../support/pages/betting-backend.js';
import { MockF1Service } from '../support/pages/mock-f1-service.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const execFileAsync = promisify(execFile);
const expectedDatabase = 'f1_betting_test';
const expectedSmokeDatabase = 'f1_acceptance';
const defaultDatabaseUrl = 'jdbc:postgresql://127.0.0.1:5432/f1_betting_test';
const failureFixturePackage = 'com.example.betting.services';
const failureFixtureDirectory = path.join(root, 'backend/src/test/java/com/example/betting/services');

Given('both services and their dependencies are running', async function () {
  const suite = this.runtimeSuite;
  assert.ok(suite?.backendUrl && suite?.mockUrl && suite?.database,
    'The acceptance runtime must provide both services and their database');
  assert.equal(suite.database.database, expectedSmokeDatabase,
    `The smoke scenario may inspect only the disposable ${expectedSmokeDatabase} database`);
  assert.equal(process.env.ACCEPTANCE_BACKEND_URL, suite.backendUrl,
    'The backend endpoint must match the acceptance runtime');
  assert.equal(process.env.ACCEPTANCE_MOCK_F1_URL, suite.mockUrl,
    'The mock endpoint must match the acceptance runtime');

  const [backendResponse, mockResponse, databaseIdentity] = await Promise.all([
    new BettingBackend(suite.backendUrl).sessionCollection(),
    new MockF1Service(suite.mockUrl).sessionCollection(),
    inspectDatabase(suite.database),
  ]);
  assert.equal(backendResponse.status, 200, 'Backend event collection must be ready');
  assert.equal(mockResponse.status, 200, 'Mock session collection must be ready');
  assert.equal(databaseIdentity.database, expectedSmokeDatabase,
    `PostgreSQL must confirm the disposable ${expectedSmokeDatabase} database`);

  this.smokeTestConfiguration = {
    backendUrl: suite.backendUrl,
    mockUrl: suite.mockUrl,
    database: { ...suite.database },
  };
  this.smokeServiceEndpoints = { backendUrl: suite.backendUrl, mockUrl: suite.mockUrl };
  this.smokeDatabaseIdentity = databaseIdentity;
});

Given('a required service is not running', { timeout: 30_000 }, async function () {
  const suite = this.runtimeSuite;
  assert.ok(suite?.backendUrl && suite?.mockUrl && suite?.database,
    'The acceptance runtime must provide its owned backend, mock, and database');
  assert.equal(suite.database.database, expectedSmokeDatabase,
    `The unavailable-service scenario may inspect only the disposable ${expectedSmokeDatabase} database`);

  const mockJar = path.join(root, 'mock-f1-service/build/libs/mock-f1-service.jar');
  const backendJar = path.join(root, 'backend/build/libs/backend.jar');
  const ownedChildren = suite.children;
  const mockChildren = ownedChildren.filter((child) => child.spawnargs?.includes(mockJar));
  const backendChildren = ownedChildren.filter((child) => child.spawnargs?.includes(backendJar));
  assert.equal(mockChildren.length, 1, 'The runtime must own exactly one standard mock F1 Java child');
  assert.equal(backendChildren.length, 1, 'The runtime must own exactly one backend Java child');

  const [mockResponse, backendResponse, databaseIdentity, initialState] = await Promise.all([
    new MockF1Service(suite.mockUrl).session('101'),
    new BettingBackend(suite.backendUrl).sessionCollection(),
    inspectDatabase(suite.database),
    readSettlementState(suite.database),
  ]);
  assert.equal(mockResponse.status, 200, 'The static mock session fixture must be available before stopping its service');
  const mockSession = (await mockResponse.json()).data;
  assert.equal(String(mockSession?.id), '101', 'The static mock fixture must contain session 101');
  assert.equal(backendResponse.status, 200, 'The owned backend must be available before stopping the mock');
  assert.equal(databaseIdentity.database, expectedSmokeDatabase,
    `PostgreSQL must confirm the disposable ${expectedSmokeDatabase} database`);
  const user = initialState.users.find((candidate) => Number(candidate.id) === 1);
  assert.ok(user, 'Seeded smoke-test user 1 must exist');
  const balanceBeforeCents = BigInt(user.balance_cents);
  assert.equal(balanceBeforeCents, 10_000n, 'Seeded smoke-test user 1 must have EUR 100');
  assert.equal(initialState.bets.some((bet) => String(bet.event_id) === '101'), false,
    'The disposable database must have no bet for event 101 before the smoke test');
  assert.equal(initialState.outcomes.some((outcome) => String(outcome.event_id) === '101'), false,
    'The disposable database must have no outcome for event 101 before the smoke test');

  const [mockChild] = mockChildren;
  const [backendChild] = backendChildren;
  const mockWasAlive = mockChild.exitCode === null && mockChild.signalCode === null;
  const backendWasAlive = backendChild.exitCode === null && backendChild.signalCode === null;
  assert.ok(mockWasAlive, 'The owned mock child must be running before the unavailable-service setup');
  assert.ok(backendWasAlive, 'The owned backend child must be running before the unavailable-service setup');
  this.smokeServiceAvailabilityBeforeAction = {
    childPids: ownedChildren.map(({ pid }) => pid),
    services: {
      backend: { available: backendResponse.status === 200, pid: backendChild.pid },
      mockF1: { available: mockResponse.status === 200, pid: mockChild.pid },
    },
    databaseIdentity,
  };

  const mockExited = new Promise((resolve) => mockChild.once('exit', resolve));
  assert.equal(mockChild.kill('SIGTERM'), true, 'SIGTERM must target only the owned mock F1 child');
  await mockExited;
  assert.ok(mockChild.exitCode !== null || mockChild.signalCode !== null,
    'The owned mock F1 child must exit before the Given completes');

  assert.equal(backendChild.exitCode, null, 'The owned backend Java child must remain alive');
  assert.equal(backendChild.signalCode, null, 'The owned backend Java child must remain unsignaled');
  const [databaseAfterStop, stateAfterStop] = await Promise.all([
    inspectDatabase(suite.database),
    readSettlementState(suite.database),
  ]);
  assert.equal(databaseAfterStop.database, expectedSmokeDatabase,
    `PostgreSQL must remain on the disposable ${expectedSmokeDatabase} database`);
  assert.deepEqual(stateAfterStop, initialState, 'Read-only checks must confirm the seeded database remains pristine');
  await assert.rejects(
    new MockF1Service(suite.mockUrl).checkEndpoint(),
    'The mock F1 URL must no longer be reachable after its owned child exits',
  );

  this.smokeTestConfiguration = {
    backendUrl: suite.backendUrl,
    mockUrl: suite.mockUrl,
    database: { ...suite.database },
  };
  this.smokeTestData = { userId: 1, eventId: '101', driverId: 11, balanceBeforeCents };
});

Given('dedicated smoke-test data is available', { timeout: 30_000 }, async function () {
  const configuration = this.smokeTestConfiguration;
  assert.ok(configuration, 'The running-services Given must establish the smoke-test configuration');
  assert.equal(configuration.database.database, expectedSmokeDatabase,
    `Smoke-test data may be inspected only in ${expectedSmokeDatabase}`);
  const identity = await inspectDatabase(configuration.database);
  assert.equal(identity.database, expectedSmokeDatabase,
    `PostgreSQL must confirm the disposable ${expectedSmokeDatabase} database`);

  const userId = 2;
  const eventId = '101';
  const driverId = 11;
  const mockResponse = await new MockF1Service(configuration.mockUrl).session(eventId);
  assert.equal(mockResponse.status, 200, `Mock F1 session ${eventId} must be available`);
  const mockBody = await mockResponse.json();
  const session = mockBody.data;
  assert.ok(session && String(session.id) === eventId, `Mock F1 must provide session ${eventId}`);
  assert.ok(Array.isArray(session.participants) &&
    session.participants.some((participant) => participant.number === driverId),
  `Mock F1 session ${eventId} must include driver ${driverId}`);
  const endTime = Date.parse(session.endTime);
  assert.ok(Number.isFinite(endTime) && endTime < Date.now(),
    `Mock F1 session ${eventId} must be in the past`);

  const state = await readSettlementState(configuration.database);
  const user = state.users.find((candidate) => Number(candidate.id) === userId);
  assert.ok(user, `Seeded smoke-test user ${userId} must exist`);
  const balanceBeforeCents = BigInt(user.balance_cents);
  assert.equal(balanceBeforeCents, 10_000n, 'Seeded smoke-test user must have EUR 100');
  assert.equal(state.bets.some((bet) => bet.event_id === eventId), false,
    `Disposable smoke-test database must have no bets for session ${eventId}`);
  assert.equal(state.outcomes.some((outcome) => outcome.event_id === eventId), false,
    `Disposable smoke-test database must have no outcome for session ${eventId}`);

  this.smokeTestData = { userId, eventId, driverId, balanceBeforeCents };
});

When('a developer runs the smoke-test script', { timeout: 125_000 }, async function () {
  const configuration = this.smokeTestConfiguration;
  const data = this.smokeTestData;
  assert.ok(configuration && data,
    'The smoke-test Given steps must establish configuration and dedicated data');
  assert.equal(configuration.database.database, expectedSmokeDatabase,
    `The smoke-test script may connect only to ${expectedSmokeDatabase}`);

  const scriptPath = path.join(root, 'scripts/smoke-test.sh');
  const timeoutMs = 120_000;
  const environment = {
    ...process.env,
    SMOKE_BACKEND_URL: configuration.backendUrl,
    SMOKE_MOCK_F1_URL: configuration.mockUrl,
    SMOKE_DATABASE_URL: `jdbc:postgresql://${configuration.database.host}:${configuration.database.port}/${configuration.database.database}`,
    SMOKE_DATABASE_NAME: expectedSmokeDatabase,
    SMOKE_DATABASE_USER: configuration.database.user,
    SMOKE_DATABASE_PASSWORD: configuration.database.password,
    SMOKE_USER_ID: String(data.userId),
    SMOKE_EVENT_ID: String(data.eventId),
    SMOKE_DRIVER_ID: String(data.driverId),
    SMOKE_STAKE: '1.00',
  };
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
  this.smokeTestScriptResult = result;
});

Then('the script checks representative scenarios including placing a single bet and settlement', async function () {
  const result = this.smokeTestScriptResult;
  assert.ok(result, 'The smoke-test script When must capture its process result');
  assert.equal(result.spawnError, null,
    `The smoke-test script must spawn successfully: ${result.spawnError?.message ?? ''}`);
  assert.equal(result.timedOut, false, 'The smoke-test script must finish before its timeout');
  assert.equal(result.signal, null, 'The smoke-test script must exit normally without a signal');
  assert.equal(result.exitCode, 0,
    `The smoke-test script must pass; stderr: ${result.stderr}`);

  const configuration = this.smokeTestConfiguration;
  const data = this.smokeTestData;
  assert.ok(configuration && data, 'The smoke-test Given steps must establish configuration and data');
  assert.equal(configuration.database.database, expectedSmokeDatabase,
    `Smoke-test state may be inspected only in ${expectedSmokeDatabase}`);
  const state = await readSettlementState(configuration.database);
  const userBets = state.bets.filter((bet) =>
    String(bet.user_id) === String(data.userId) && bet.event_id === String(data.eventId));
  assert.equal(userBets.length, 1,
    `Exactly one bet for user ${data.userId} and session ${data.eventId} must be settled`);

  const [bet] = userBets;
  assert.equal(bet.driver_number, data.driverId, 'The smoke-test bet must select the expected driver');
  assert.equal(BigInt(bet.stake_cents), 100n, 'The smoke-test bet must have a EUR 1 stake');
  assert.equal(bet.status, 'won', 'The smoke-test bet must be settled as won');

  const quote = await readMarketQuote(configuration.database, bet.quote_id);
  assert.ok(quote, 'The smoke-test bet must reference a persisted quote');
  assert.equal(quote.event_id, String(data.eventId), 'The persisted quote must match the smoke-test session');
  assert.equal(quote.driver_number, data.driverId, 'The persisted quote must match the smoke-test driver');
  assert.ok(Number.isInteger(quote.odds) && [2, 3, 4].includes(quote.odds),
    'The persisted quote must have valid integer odds');
  assert.equal(bet.odds, quote.odds, 'The settled bet must retain its persisted quote odds');

  const outcome = state.outcomes.find((item) => item.event_id === String(data.eventId));
  assert.ok(outcome, `Session ${data.eventId} must have a recorded outcome`);
  assert.equal(outcome.winning_driver_number, data.driverId,
    'The recorded outcome must identify the smoke-test driver as the winner');
  const user = state.users.find((item) => String(item.id) === String(data.userId));
  assert.ok(user, `Smoke-test user ${data.userId} must still exist`);
  const expectedBalanceCents = data.balanceBeforeCents - 100n + 100n * BigInt(quote.odds);
  assert.equal(BigInt(user.balance_cents), expectedBalanceCents,
    'The final balance must include the winning payout, including the returned stake');
});

Then('it reports whether the scenarios passed', { timeout: 90_000 }, async function () {
  const successfulRun = this.smokeTestScriptResult;
  assert.ok(successfulRun, 'The smoke-test script When must capture its process result');
  const successfulOutput = `${successfulRun.stdout}\n${successfulRun.stderr}`;
  for (const stage of ['discovery', 'single-bet', 'settlement']) {
    const passLines = successfulOutput.split(/\r?\n/).filter((line) =>
      new RegExp(`^PASS ${stage}(?:\\s|:|$)`).test(line));
    const failureLines = successfulOutput.split(/\r?\n/).filter((line) =>
      new RegExp(`^FAIL ${stage}(?:\\s|:|$)`).test(line));
    assert.equal(passLines.length, 1,
      `The successful smoke run must report exactly one PASS ${stage} line; output: ${successfulOutput}`);
    assert.equal(failureLines.length, 0,
      `The successful smoke run must not report FAIL ${stage}; output: ${successfulOutput}`);
  }

  const configuration = this.smokeTestConfiguration;
  assert.ok(configuration, 'The smoke-test Given must establish its configuration');
  assert.equal(configuration.database.database, expectedSmokeDatabase,
    `The smoke-test probe may connect only to ${expectedSmokeDatabase}`);
  const databaseIdentity = await inspectDatabase(configuration.database);
  assert.equal(databaseIdentity.database, expectedSmokeDatabase,
    `PostgreSQL must confirm the disposable ${expectedSmokeDatabase} database`);

  const beforeProbe = await readSettlementState(configuration.database);
  const untouchedUser = beforeProbe.users.find((user) => Number(user.id) === 1);
  assert.ok(untouchedUser, 'Seeded probe user 1 must exist');
  assert.equal(BigInt(untouchedUser.balance_cents), 10_000n,
    'Untouched probe user 1 must have EUR 100 before the probe');

  const probeEventId = `smoke-missing-${randomUUID()}`;
  const probeResult = {
    exitCode: null,
    stdout: '',
    stderr: '',
    spawnError: null,
    signal: null,
    timedOut: false,
  };
  const probeEnvironment = {
    ...process.env,
    SMOKE_BACKEND_URL: configuration.backendUrl,
    SMOKE_MOCK_F1_URL: configuration.mockUrl,
    SMOKE_DATABASE_URL: `jdbc:postgresql://${configuration.database.host}:${configuration.database.port}/${configuration.database.database}`,
    SMOKE_DATABASE_NAME: expectedSmokeDatabase,
    SMOKE_DATABASE_USER: configuration.database.user,
    SMOKE_DATABASE_PASSWORD: configuration.database.password,
    SMOKE_USER_ID: '1',
    SMOKE_EVENT_ID: probeEventId,
    SMOKE_DRIVER_ID: '11',
    SMOKE_STAKE: '1.00',
  };
  try {
    const execution = await execFileAsync(successfulRun.scriptPath, [], {
      cwd: root,
      encoding: 'utf8',
      timeout: 80_000,
      maxBuffer: 20 * 1024 * 1024,
      env: probeEnvironment,
    });
    probeResult.exitCode = 0;
    probeResult.stdout = execution.stdout;
    probeResult.stderr = execution.stderr;
  } catch (error) {
    probeResult.exitCode = Number.isInteger(error.code) ? error.code : null;
    probeResult.stdout = error.stdout ?? '';
    probeResult.stderr = error.stderr ?? '';
    probeResult.signal = error.signal ?? null;
    probeResult.timedOut = Boolean(error.killed) || error.code === 'ETIMEDOUT';
    if (!Number.isInteger(error.code)) {
      probeResult.spawnError = { code: error.code ?? null, message: error.message };
    }
  }
  this.smokeTestFailureProbeResult = probeResult;

  assert.equal(probeResult.spawnError, null,
    `The smoke-test probe must spawn successfully: ${probeResult.spawnError?.message ?? ''}`);
  assert.equal(probeResult.timedOut, false, 'The non-mutating smoke-test probe must not time out');
  assert.equal(probeResult.signal, null, 'The smoke-test probe must exit normally without a signal');
  assert.ok(Number.isInteger(probeResult.exitCode), 'The smoke-test probe must report an integer exit status');
  assert.notEqual(probeResult.exitCode, 0,
    'The smoke-test probe must fail because its event is absent from the mock fixture');

  const afterProbeIdentity = await inspectDatabase(configuration.database);
  assert.equal(afterProbeIdentity.database, expectedSmokeDatabase,
    `The smoke-test probe must leave PostgreSQL on ${expectedSmokeDatabase}`);
  assert.deepEqual(await readSettlementState(configuration.database), beforeProbe,
    'The discovery failure probe must leave seeded users, bets, and outcomes unchanged');

  const probeOutput = `${probeResult.stdout}\n${probeResult.stderr}`;
  for (const status of ['FAIL discovery', 'SKIP single-bet', 'SKIP settlement']) {
    assert.ok(probeOutput.split(/\r?\n/).some((line) => line.startsWith(status)),
      `The failed probe must report ${status}; output: ${probeOutput}`);
  }
});

Given('at least one test fails', async function () {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const token = randomUUID().replaceAll('-', '');
    const className = `AcceptanceWorkflowFailureTest${token}`;
    const classNameWithPackage = `${failureFixturePackage}.${className}`;
    const sourcePath = path.join(failureFixtureDirectory, `${className}.java`);
    const compiledClassPath = path.join(
      root,
      'backend/build/classes/java/test/com/example/betting/services',
      `${className}.class`,
    );
    const junitReportPath = path.join(
      root,
      'backend/build/test-results/test',
      `TEST-${classNameWithPackage}.xml`,
    );
    const failureMarker = `ACCEPTANCE_WORKFLOW_FAILURE_${token}`;

    let file;
    try {
      file = await open(sourcePath, 'wx');
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      throw error;
    }

    this.intentionalFailureFixture = {
      className: classNameWithPackage,
      sourcePath,
      compiledClassPath,
      junitReportPath,
      failureMarker,
    };
    try {
      await file.writeFile(
        `package ${failureFixturePackage};\n\n` +
        'import org.junit.jupiter.api.Test;\n\n' +
        `class ${className} {\n` +
        '    @Test\n' +
        '    void failsWithUniqueAcceptanceMarker() {\n' +
        `        throw new AssertionError("${failureMarker}");\n` +
        '    }\n' +
        '}\n',
        'utf8',
      );
    } finally {
      await file.close();
    }
    return;
  }
  throw new Error('Could not exclusively create a unique intentional-failure test fixture');
});

After({ timeout: 30_000 }, async function () {
  const fixture = this.intentionalFailureFixture;
  if (!fixture) return;

  for (const target of [
    fixture.sourcePath,
    fixture.compiledClassPath,
    fixture.junitReportPath,
  ]) {
    try {
      await unlink(target);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
});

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

When('a developer runs the full test script', { timeout: 910_000 }, async function () {
  let configuration = this.testDatabaseConfiguration;
  if (!configuration) {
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
    let database;
    try {
      database = decodeURIComponent(databaseUrl.pathname.replace(/^\/+/, ''));
    } catch (error) {
      assert.fail(`TEST_DATABASE_URL must contain a valid database name: ${error.message}`);
    }
    assert.equal(database, expectedDatabase,
      `This acceptance scenario may connect only to ${expectedDatabase}; refusing any other database`);

    const identity = await inspectDatabase({
      host: databaseUrl.hostname,
      port: databaseUrl.port ? Number(databaseUrl.port) : 5432,
      database,
      user,
      password,
      connectionTimeoutMillis: 5_000,
    });
    assert.equal(identity.database, expectedDatabase,
      `PostgreSQL must confirm the retained ${expectedDatabase} database`);
    assert.equal(identity.username, user, 'PostgreSQL must confirm the configured test database user');
    configuration = { jdbcUrl, user, password };
    this.testDatabaseConfiguration = configuration;
    this.testDatabaseIdentity = identity;
  }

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
  this.failureTestScriptResult = result;
});

Then('the script reports failure with a nonzero exit status', async function () {
  if (this.smokeTestScriptResult) {
    const result = this.smokeTestScriptResult;
    assert.equal(result.timedOut, false, 'The smoke-test script must finish before its timeout');
    assert.equal(result.signal, null, 'The smoke-test script must exit normally without a signal');
    assert.ok(Number.isInteger(result.exitCode), 'The smoke-test script must report an integer exit status');
    assert.ok(result.spawnError === null || result.spawnError.code === result.exitCode,
      `The smoke-test script must spawn successfully rather than fail to launch: ${result.spawnError?.message ?? ''}`);
    assert.notEqual(result.exitCode, 0, 'The unavailable service must produce a nonzero exit status');

    const output = `${result.stdout}\n${result.stderr}`;
    for (const stage of ['FAIL discovery', 'SKIP single-bet', 'SKIP settlement']) {
      const stageLines = output.split(/\r?\n/).filter((line) =>
        new RegExp(`^${stage.replace(' ', '\\s+')}(?:\\s|:|$)`).test(line));
      assert.equal(stageLines.length, 1,
        `The unavailable-service smoke run must report exactly one ${stage} line; output: ${output}`);
    }

    const configuration = this.smokeTestConfiguration;
    const data = this.smokeTestData;
    assert.ok(configuration && data, 'The unavailable-service Given must establish configuration and data');
    assert.equal(configuration.database.database, expectedSmokeDatabase,
      `Smoke-test state may be inspected only in ${expectedSmokeDatabase}`);
    const databaseIdentity = await inspectDatabase(configuration.database);
    assert.equal(databaseIdentity.database, expectedSmokeDatabase,
      `PostgreSQL must confirm the disposable ${expectedSmokeDatabase} database`);
    const state = await readSettlementState(configuration.database);
    const user = state.users.find((candidate) => Number(candidate.id) === data.userId);
    assert.ok(user, `Seeded smoke-test user ${data.userId} must still exist`);
    assert.equal(BigInt(user.balance_cents), data.balanceBeforeCents,
      'The unavailable-service smoke run must not change the seeded user balance');
    assert.equal(state.bets.some((bet) => String(bet.event_id) === String(data.eventId)), false,
      `The unavailable-service smoke run must not create a bet for event ${data.eventId}`);
    assert.equal(state.outcomes.some((outcome) => String(outcome.event_id) === String(data.eventId)), false,
      `The unavailable-service smoke run must not create an outcome for event ${data.eventId}`);
    return;
  }

  const fixture = this.intentionalFailureFixture;
  assert.ok(fixture, 'The intentional-failure Given must create its unique test fixture');

  const result = this.failureTestScriptResult;
  assert.ok(result, 'The full test script When must capture its process result');
  assert.equal(result.timedOut, false, 'The full test script must finish before its timeout');
  assert.equal(result.signal, null, 'The full test script must exit normally without a signal');
  assert.ok(Number.isInteger(result.exitCode), 'The full test script must report an integer exit status');
  assert.notEqual(result.exitCode, 0, 'The intentional test failure must produce a nonzero exit status');
  assert.ok(result.spawnError === null || result.spawnError.code === result.exitCode,
    `The script must spawn successfully rather than fail to launch: ${result.spawnError?.message ?? ''}`);

  const output = `${result.stdout}\n${result.stderr}`;
  const fixtureSimpleName = fixture.className.split('.').at(-1);
  assert.ok(output.includes(fixture.failureMarker) || output.includes(fixtureSimpleName),
    'The script output must identify the unique intentional-failure fixture');

  let xml;
  try {
    xml = await readFile(fixture.junitReportPath, 'utf8');
  } catch (error) {
    assert.fail(`The intentional test must produce its exact JUnit report ${fixture.junitReportPath}: ${error.message}`);
  }
  const document = load(xml, { xmlMode: true });
  const matchingCases = document('testsuite testcase').filter(
    (_, testCase) => document(testCase).attr('classname') === fixture.className,
  );
  assert.ok(matchingCases.length > 0,
    `The exact JUnit report must describe a testcase for ${fixture.className}`);

  const failedCase = matchingCases.filter((_, testCase) => {
    const testcase = document(testCase);
    return testcase.find('failure, error').length > 0 &&
      testcase.html().includes(fixture.failureMarker);
  });
  assert.ok(failedCase.length > 0,
    `The JUnit testcase for ${fixture.className} must record a failure containing ${fixture.failureMarker}`);
});

Then('it does not start the service', async function () {
  const suite = this.runtimeSuite;
  const beforeAction = this.smokeServiceAvailabilityBeforeAction;
  const configuration = this.smokeTestConfiguration;
  assert.ok(suite,
    'The service check must use the lifecycle-owned runtime suite');
  assert.ok(beforeAction && configuration,
    'The unavailable-service Given must record the owned children and service configuration');
  assert.ok(Array.isArray(suite.children),
    'The runtime suite must expose its lifecycle-owned service children');
  assert.equal(suite.backendUrl, configuration.backendUrl,
    'The runtime suite must still own the configured backend endpoint');
  assert.equal(suite.mockUrl, configuration.mockUrl,
    'The runtime suite must still own the configured mock endpoint');
  assert.deepEqual(suite.database, configuration.database,
    'The runtime suite must still own the configured disposable database');
  assert.equal(configuration.database.database, expectedSmokeDatabase,
    `The service check may inspect only the disposable ${expectedSmokeDatabase} database`);

  const childPidsAfter = suite.children.map(({ pid }) => pid);
  assert.deepEqual(childPidsAfter, beforeAction.childPids,
    'The script must not add or replace any lifecycle-managed Java service child');

  const backend = suite.children.find(({ pid }) => pid === beforeAction.services.backend.pid);
  const mockF1 = suite.children.find(({ pid }) => pid === beforeAction.services.mockF1.pid);
  assert.ok(backend, 'The originally owned backend child must remain in the runtime suite');
  assert.ok(mockF1, 'The originally owned mock child must remain tracked by the runtime suite');
  assert.equal(backend.exitCode, null, 'The original backend child must remain alive');
  assert.equal(backend.signalCode, null, 'The original backend child must remain unsignaled');
  assert.ok(mockF1.exitCode !== null || mockF1.signalCode !== null,
    'The original mock child must remain exited; the script must not restart it');

  await assert.rejects(
    new MockF1Service(configuration.mockUrl).checkEndpoint(),
    'The configured mock endpoint must remain unreachable after the script runs',
  );

  const databaseIdentity = await inspectDatabase(configuration.database);
  assert.equal(databaseIdentity.database, expectedSmokeDatabase,
    `PostgreSQL must confirm the disposable ${expectedSmokeDatabase} database`);
  assert.deepEqual(databaseIdentity, beforeAction.databaseIdentity,
    'The smoke-test database identity must remain unchanged');

  this.smokeServiceAvailabilityEvidence = {
    childPidsBefore: beforeAction.childPids,
    childPidsAfter,
    mockEndpoint: configuration.mockUrl,
    mockEndpointReachable: false,
    databaseIdentity,
  };
  console.log(`[service availability] ${JSON.stringify(this.smokeServiceAvailabilityEvidence)}`);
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

Then('earlier test data does not affect the results', { timeout: 910_000 }, async function () {
  const firstEvidence = this.fullTestRunEvidence;
  const configuration = this.testDatabaseConfiguration;
  const earlierIdentity = this.testDatabaseIdentity;
  assert.ok(firstEvidence && configuration && earlierIdentity,
    'The first full test run and retained test database must be verified before repeating the run');

  const scriptPath = path.join(root, 'scripts/test-all.sh');
  const timeoutMs = 900_000;
  const secondRun = {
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
  const environment = {
    ...process.env,
    TEST_DATABASE_URL: configuration.jdbcUrl,
    TEST_DATABASE_USER: configuration.user,
    TEST_DATABASE_PASSWORD: configuration.password,
  };
  delete environment.DATABASE_URL;

  try {
    const execution = await execFileAsync(scriptPath, [], {
      cwd: root,
      encoding: 'utf8',
      timeout: timeoutMs,
      maxBuffer: 20 * 1024 * 1024,
      env: environment,
    });
    secondRun.exitCode = 0;
    secondRun.stdout = execution.stdout;
    secondRun.stderr = execution.stderr;
  } catch (error) {
    secondRun.exitCode = Number.isInteger(error.code) ? error.code : null;
    secondRun.stdout = error.stdout ?? '';
    secondRun.stderr = error.stderr ?? '';
    secondRun.signal = error.signal ?? null;
    secondRun.timedOut = Boolean(error.killed) || error.code === 'ETIMEDOUT';
    if (error.pid === undefined) {
      secondRun.spawnError = { code: error.code ?? null, message: error.message };
    }
  }
  this.repeatTestScriptResult = secondRun;

  assert.equal(secondRun.spawnError, null,
    `The repeated full test script must spawn successfully: ${secondRun.spawnError?.message ?? ''}`);
  assert.equal(secondRun.timedOut, false, 'The repeated full test script must finish before its timeout');
  assert.equal(secondRun.exitCode, 0,
    `The repeated full test script must pass against the same retained database; stderr: ${secondRun.stderr}`);

  const integrationResults = [];
  for (const className of firstEvidence.integrationTestClasses) {
    const reportName = `TEST-${className}.xml`;
    const reportPath = path.join(root, 'backend/build/test-results/test', reportName);
    const [xml, metadata] = await Promise.all([
      readFile(reportPath, 'utf8'),
      stat(reportPath),
    ]);
    assert.ok(metadata.mtimeMs >= secondRun.startedAt - 1_000,
      `${className} must have a fresh JUnit report from the repeated run`);

    const document = load(xml, { xmlMode: true });
    const testCases = document('testsuite testcase').length;
    const skippedCases = document('testsuite testcase skipped').length +
      document('testsuite').toArray().reduce(
        (total, suite) => total + Number(document(suite).attr('skipped') || 0),
        0,
      );
    assert.ok(testCases > 0, `${className} must execute tests on the repeated run`);
    assert.equal(skippedCases, 0, `${className} must not skip tests on the repeated run`);

    const firstReport = firstEvidence.moduleReports.backend.find(({ name }) => name === reportName);
    assert.ok(firstReport, `The first run must include a report for ${className}`);
    assert.equal(testCases, firstReport.testCases,
      `${className} test count must match the first run on the retained database`);
    integrationResults.push({ className, testCases, skippedCases });
  }

  const currentIdentity = await inspectDatabase(configuration);
  assert.equal(currentIdentity.database, expectedDatabase,
    'The dedicated test database must remain available after the repeated run');
  assert.equal(currentIdentity.username, earlierIdentity.username,
    'The repeated run must leave the dedicated test database identity unchanged');
  this.repeatTestRunEvidence = {
    integrationResults,
    databaseIdentity: currentIdentity,
  };
});
