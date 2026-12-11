import { After, Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { mkdtemp, cp, rm, readdir, readFile, writeFile } from 'node:fs/promises';
import { execFile as execFileCallback } from 'node:child_process';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { BettingBackend } from '../support/pages/betting-backend.js';
import { MockF1Service } from '../support/pages/mock-f1-service.js';

const execFile = promisify(execFileCallback);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const composeTimeoutMs = 240_000;

async function prepareComposeCheckout(context) {
  const compose = await execFile('docker', ['compose', 'version'], {
    encoding: 'utf8',
    timeout: 10_000,
  });
  assert.match(`${compose.stdout}\n${compose.stderr}`, /Docker Compose version/i);

  context.composeCheckout = await mkdtemp(path.join(os.tmpdir(), 'f1-compose-acceptance-'));
  context.composeProject = `f1-acceptance-${randomUUID().replaceAll('-', '').slice(0, 20)}`;
  context.composePorts = {
    backend: await availablePort(),
    mock: await availablePort(),
  };

  await cp(root, context.composeCheckout, {
    recursive: true,
    filter(source) {
      const relative = path.relative(root, source);
      if (!relative) return true;
      const parts = relative.split(path.sep);
      if (parts.some((part) => [
        '.git', '.gradle', 'node_modules', 'build', 'bin', 'out', 'acceptance-tests',
      ].includes(part))) return false;
      return true;
    },
  });

  const serviceJars = [];
  async function findServiceJars(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await findServiceJars(entryPath);
      } else if (
        entry.name.endsWith('.jar')
        && /(?:^|[/\\])(?:backend|mock-f1-service)[/\\]build[/\\]libs[/\\]/.test(entryPath)
      ) {
        serviceJars.push(entryPath);
      }
    }
  }
  await findServiceJars(context.composeCheckout);
  assert.deepEqual(serviceJars, [], 'The disposable checkout must not contain prebuilt service JARs');

  try {
    context.composeDefaultConfig = await runCompose(context, ['config', '--format', 'json']);
  } catch (error) {
    // Keep setup focused on the available Docker Compose executable. Missing
    // project configuration is reported by the startup assertion below.
    context.composeDefaultConfig = {
      stdout: error.stdout ?? '',
      stderr: error.stderr ?? '',
      exitCode: error.code ?? null,
    };
  }
}

async function writeComposeOverride(context, { unhealthyBackend = false } = {}) {
  const override = [
    'services:',
    '  backend:',
    '    ports: !override',
    `      - "127.0.0.1:${context.composePorts.backend}:8080"`,
    ...(unhealthyBackend
      ? [
          '    healthcheck:',
          '      test: ["CMD", "false"]',
          '      interval: 1s',
          '      timeout: 1s',
          '      retries: 2',
          '      start_period: 0s',
        ]
      : []),
    '  mock-f1:',
    '    ports: !override',
    `      - "127.0.0.1:${context.composePorts.mock}:8081"`,
    '',
  ].join('\n');
  await writeFile(path.join(context.composeCheckout, 'compose.override.yaml'), override);
  context.composeOverrideWritten = true;
}

async function startCompose(context) {
  if (!context.composeOverrideWritten) {
    await writeComposeOverride(context, { unhealthyBackend: context.composeUnhealthyOverride });
  }

  const result = {
    exitCode: null,
    stdout: '',
    stderr: '',
    signal: null,
    timedOut: false,
    spawnError: null,
  };
  try {
    const execution = await runCompose(context, ['up', '--build', '--wait']);
    result.exitCode = 0;
    result.stdout = execution.stdout;
    result.stderr = execution.stderr;
  } catch (error) {
    result.exitCode = Number.isInteger(error.code) ? error.code : null;
    result.stdout = error.stdout ?? '';
    result.stderr = error.stderr ?? '';
    result.signal = error.signal ?? null;
    result.timedOut = Boolean(error.killed) || error.code === 'ETIMEDOUT';
    if (error.pid === undefined) result.spawnError = { code: error.code ?? null, message: error.message };
  }
  context.composeStartupResult = result;
  return result;
}

async function availablePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function runCompose(context, args, options = {}) {
  return execFile('docker', ['compose', ...args], {
    cwd: context.composeCheckout,
    encoding: 'utf8',
    timeout: composeTimeoutMs,
    maxBuffer: 20 * 1024 * 1024,
    env: { ...process.env, COMPOSE_PROJECT_NAME: context.composeProject },
    ...options,
  });
}

async function composeSettlementRows(context, eventId) {
  const escapedEventId = String(eventId).replaceAll("'", "''");
  const result = await runCompose(context, [
    'exec', '-T', 'postgres', 'psql', '-U', 'f1', '-d', 'f1_betting', '-Atq',
    '-c', 'BEGIN TRANSACTION READ ONLY',
    '-c', `SELECT event_id || ':' || winning_driver_number FROM session_outcomes WHERE event_id = '${escapedEventId}'`,
    '-c', 'COMMIT',
  ]);
  return result.stdout.trim().split('\n').filter(Boolean);
}

async function findUnsettledFinishedComposeEvent(context) {
  const mockF1 = new MockF1Service(`http://127.0.0.1:${context.composePorts.mock}`);
  const backend = new BettingBackend(`http://127.0.0.1:${context.composePorts.backend}`);
  const sessions = await mockF1.allSessions();
  for (const session of sessions) {
    const endTime = Date.parse(session.endTime);
    if (!Number.isFinite(endTime) || endTime >= Date.now()) continue;
    const winner = session.participants?.find((driver) => Number.isInteger(driver.number));
    if (!winner) continue;
    const backendSession = await backend.findSession(session.id);
    if (backendSession?.settled === false) return { session, winner };
  }
  assert.fail('Compose backend must expose a finished, unsettled mock event with a participating winner');
}

Given('a fresh checkout and Docker with Compose are available', async function () {
  await prepareComposeCheckout(this);
});

Given('a required service cannot become ready', async function () {
  await prepareComposeCheckout(this);
  this.composeUnhealthyOverride = true;
  await writeComposeOverride(this, { unhealthyBackend: true });
});

When(/^(?:a|the) developer runs the Compose startup command$/,
  { timeout: composeTimeoutMs + 10_000 }, async function () {
  if (!this.composeCheckout) await prepareComposeCheckout(this);
  await startCompose(this);
});

Given('the Compose stack is running and the developer has edited an application source file without committing',
  { timeout: composeTimeoutMs + 30_000 }, async function () {
    await prepareComposeCheckout(this);
    const initialStartup = await startCompose(this);
    assert.equal(initialStartup.exitCode, 0,
      `The initial Compose startup must succeed before editing: ${initialStartup.stderr}`);

    const controllerPath = path.join(
      this.composeCheckout, 'backend/src/main/java/com/example/betting/controllers/EventController.java');
    const source = await readFile(controllerPath, 'utf8');
    const originalResponse = 'return ResponseEntity.ok(response);';
    assert.equal(source.split(originalResponse).length - 1, 1,
      'The disposable backend controller must contain exactly one response to edit');
    await writeFile(controllerPath, source.replace(
      originalResponse,
      'return ResponseEntity.ok().header("X-Checkout-Edit", "uncommitted-compose-edit").body(response);',
    ));
  });

Then('the running application serves the edited behavior', { timeout: 30_000 }, async function () {
  const backend = new BettingBackend(`http://127.0.0.1:${this.composePorts.backend}`);
  const response = await backend.sessionCollection();
  assert.equal(response.status, 200, 'The backend event endpoint must remain available after the rebuild');
  assert.equal(response.headers.get('x-checkout-edit'), 'uncommitted-compose-edit',
    'The running backend must serve the recognizable uncommitted source edit');
});

Then('the command succeeds with the full stack ready', async function () {
  const result = this.composeStartupResult;
  assert.ok(result, 'The Compose startup When must capture its process result');
  assert.equal(result.spawnError, null,
    `Docker Compose must start successfully: ${result.spawnError?.message ?? ''}`);
  assert.equal(result.timedOut, false, 'Docker Compose startup must finish before the bounded timeout');
  assert.equal(result.signal, null, 'Docker Compose startup must exit normally');
  assert.equal(result.exitCode, 0,
    `Docker Compose must start all services; stdout: ${result.stdout}\nstderr: ${result.stderr}`);

  assert.equal(this.composeDefaultConfig.exitCode ?? 0, 0,
    `The repository-root Compose configuration must be usable: ${this.composeDefaultConfig.stderr}`);
  const config = JSON.parse(this.composeDefaultConfig.stdout);
  for (const [serviceName, port] of [['backend', 8080], ['mock-f1', 8081]]) {
    const binding = config.services?.[serviceName]?.ports?.find((item) => Number(item.target) === port);
    assert.ok(binding, `${serviceName} must publish its default HTTP port ${port}`);
    assert.equal(binding.host_ip, '127.0.0.1', `${serviceName} must bind only to loopback by default`);
  }
  assert.equal(config.services?.postgres?.ports?.length ?? 0, 0,
    'PostgreSQL must not publish a host port by default');

  const services = await runCompose(this, ['ps', '--format', 'json']);
  const containers = services.stdout.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
  assert.equal(containers.length, 3, 'The Compose project must contain exactly three services');
  for (const service of ['backend', 'mock-f1', 'postgres']) {
    const container = containers.find((item) => item.Service === service);
    assert.ok(container, `Compose service ${service} must be present`);
    assert.equal(container.Health, 'healthy', `Compose service ${service} must be healthy`);
  }

  const quotes = await runCompose(this, [
    'exec', '-T', 'postgres', 'psql', '-U', 'f1', '-d', 'f1_betting', '-Atc',
    'SELECT count(*) FROM market_quotes',
  ]);
  assert.equal(quotes.stdout.trim(), '0', 'Readiness checks must not write market quotes');
});

Then('the command exits with a nonzero status', async function () {
  const result = this.composeStartupResult;
  assert.ok(result, 'The Compose startup When must capture its process result');
  assert.ok(Number.isInteger(result.exitCode),
    `Docker Compose must return an exit status for the unhealthy stack: ${result.spawnError?.message ?? ''}`);
  assert.equal(result.timedOut, false,
    'The required service must become unhealthy within the bounded Compose startup timeout');
  assert.notEqual(result.exitCode, 0,
    `Docker Compose must report a nonzero startup status for the unhealthy stack; stdout: ${result.stdout}\nstderr: ${result.stderr}`);
  assert.match(`${result.stdout}\n${result.stderr}`, /unhealthy|health check/i,
    'Docker Compose diagnostics must attribute the failed startup to service readiness');
});

Then('the backend serves events from the mock F1 service', { timeout: 30_000 }, async function () {
  const mockF1 = new MockF1Service(`http://127.0.0.1:${this.composePorts.mock}`);
  const backend = new BettingBackend(`http://127.0.0.1:${this.composePorts.backend}`);
  const mockResponse = await mockF1.session('101');
  assert.equal(mockResponse.status, 200, 'Mock F1 must serve the expected event');
  const mockSession = (await mockResponse.json()).data;
  assert.equal(String(mockSession?.id), '101', 'Mock F1 must provide event 101');

  const backendListing = await backend.findSessionListing('101');
  assert.ok(backendListing, 'Backend must list event 101 from the mock F1 service');
  for (const field of ['id', 'sessionType', 'year', 'country']) {
    assert.equal(String(backendListing.session[field]), String(mockSession[field]),
      `Backend event 101 must retain the mock F1 ${field}`);
  }
});

Given('the Compose stack has stored an event outcome', { timeout: composeTimeoutMs + 40_000 }, async function () {
  await prepareComposeCheckout(this);
  const startup = await startCompose(this);
  assert.equal(startup.exitCode, 0,
    `The Compose stack must start successfully before recording an outcome: ${startup.stderr}`);
  const { session, winner } = await findUnsettledFinishedComposeEvent(this);
  const initialRows = await composeSettlementRows(this, session.id);
  assert.deepEqual(initialRows, [], `Compose database must not already contain an outcome for event ${session.id}`);

  const backend = new BettingBackend(`http://127.0.0.1:${this.composePorts.backend}`);
  const response = await backend.submitOutcome(String(session.id), winner.number);
  assert.ok(response.ok, `Compose backend must record the finished event outcome (HTTP ${response.status})`);
  const body = await response.json();
  assert.equal(String(body.data?.eventId), String(session.id), 'Recorded outcome must identify the finished event');
  assert.equal(body.data?.winnerDriverId, winner.number, 'Recorded outcome must identify its participating winner');

  const storedRows = await composeSettlementRows(this, session.id);
  assert.deepEqual(storedRows, [`${session.id}:${winner.number}`],
    'The disposable Compose database must persist the outcome submitted through its backend');
  this.composeSettledEvent = { id: String(session.id), winnerDriverId: winner.number };
});

When('the developer shuts down and restarts the stack with Compose', { timeout: composeTimeoutMs + 40_000 }, async function () {
  assert.ok(this.composeCheckout && this.composeSettledEvent,
    'The Compose stack and its recorded event outcome are required before restart');
  const shutdown = await runCompose(this, ['down']);
  assert.equal(shutdown.code ?? 0, 0, 'Ordinary Compose down must complete successfully');

  const startup = await startCompose(this);
  assert.equal(startup.spawnError, null,
    `Docker Compose restart must start successfully: ${startup.spawnError?.message ?? ''}`);
  assert.equal(startup.timedOut, false, 'Docker Compose restart must finish before the bounded timeout');
  assert.equal(startup.signal, null, 'Docker Compose restart must exit normally');
  assert.equal(startup.exitCode, 0,
    `Docker Compose must restart the same project: stdout: ${startup.stdout}\nstderr: ${startup.stderr}`);
});

Then("the backend still reports that outcome's event as settled", { timeout: 30_000 }, async function () {
  assert.ok(this.composeSettledEvent, 'A Compose event outcome must have been recorded before restart');
  const backend = new BettingBackend(`http://127.0.0.1:${this.composePorts.backend}`);
  const session = await backend.findSession(this.composeSettledEvent.id);
  assert.ok(session, `Compose backend must still list event ${this.composeSettledEvent.id}`);
  assert.equal(session.settled, true, 'Compose backend must report the event as settled after restart');
  const storedRows = await composeSettlementRows(this, this.composeSettledEvent.id);
  assert.deepEqual(storedRows, [`${this.composeSettledEvent.id}:${this.composeSettledEvent.winnerDriverId}`],
    'The same disposable Compose database must retain the outcome after ordinary shutdown and restart');
});

After({ timeout: 60_000 }, async function () {
  if (!this.composeCheckout) return;
  try {
    await runCompose(this, ['down', '--volumes', '--remove-orphans'], { timeout: 30_000 }).catch(() => {});
  } finally {
    await rm(this.composeCheckout, { recursive: true, force: true });
    this.composeCheckout = null;
  }
});
