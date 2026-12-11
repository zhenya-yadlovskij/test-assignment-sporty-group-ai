import { After, Given, Then, When } from '@cucumber/cucumber';
import { execFile } from 'node:child_process';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const execFileAsync = promisify(execFile);

async function reserveEphemeralLocalPort(excludedPorts = new Set()) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const server = createServer();
    const port = await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve(server.address().port));
    });
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
    if (!excludedPorts.has(port)) {
      excludedPorts.add(port);
      return port;
    }
  }
  throw new Error('Could not reserve a distinct ephemeral local port');
}

async function javaFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return javaFiles(entryPath);
    return entry.isFile() && entry.name.endsWith('.java') ? [entryPath] : [];
  }));
  return nested.flat();
}

async function filesBelow(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const nested = await Promise.all(entries.map(async (entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return filesBelow(entryPath);
    return entry.isFile() ? [entryPath] : [];
  }));
  return nested.flat();
}

async function locateClass(sourceRoot, className) {
  const matches = (await javaFiles(sourceRoot))
    .filter((filePath) => path.basename(filePath) === `${className}.java`);
  assert.equal(matches.length, 1, `Expected one ${className}.java under ${sourceRoot}`);
  const filePath = matches[0];
  const source = await readFile(filePath, 'utf8');
  const packageName = source.match(/^\s*package\s+([\w.]+)\s*;/m)?.[1];
  assert.ok(packageName, `${className} must declare a Java package`);
  return { name: className, packageName, path: filePath };
}

async function classMajorVersion(classFilePath) {
  const bytes = await readFile(classFilePath);
  assert.ok(bytes.length >= 8 && bytes.readUInt32BE(0) === 0xcafebabe,
    `Expected a valid Java class file at ${classFilePath}`);
  return bytes.readUInt16BE(6);
}

async function backendPortConfiguration() {
  const resourcesRoot = path.join(root, 'backend/src/main/resources');
  const available = new Set(await readdir(resourcesRoot));
  const configurationName = ['application.yml', 'application.yaml', 'application.properties']
    .find((name) => available.has(name));
  assert.ok(configurationName, `Backend must have application.properties, application.yml, or application.yaml under ${resourcesRoot}`);
  const configurationPath = path.join(resourcesRoot, configurationName);
  const source = await readFile(configurationPath, 'utf8');

  let mapping;
  if (configurationName.endsWith('.properties')) {
    mapping = source.match(/^\s*server\.port\s*=\s*["']?(\$\{\s*BACKEND_PORT\s*:\s*([^}\s]+)\s*\})["']?\s*(?:#.*)?$/m);
  } else {
    const lines = source.split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const server = lines[index].match(/^([ \t]*)server\s*:\s*(?:#.*)?$/);
      if (!server) continue;
      const serverIndent = server[1].length;
      for (let child = index + 1; child < lines.length; child += 1) {
        const line = lines[child];
        if (line.trim() && line.match(/^[ \t]*/)[0].length <= serverIndent) break;
        const port = line.match(/^[ \t]+port\s*:\s*["']?(\$\{\s*BACKEND_PORT\s*:\s*([^}\s]+)\s*\})["']?\s*(?:#.*)?$/);
        if (port) {
          mapping = port;
          break;
        }
      }
      if (mapping) break;
    }
  }
  assert.ok(mapping,
    `${configurationPath} must map server.port to the \${BACKEND_PORT:8080} environment placeholder`);
  return { configurationPath, placeholder: mapping[1], defaultValue: mapping[2] };
}

function yamlPropertyValue(source, propertyPath) {
  const parents = [];
  for (const line of source.split(/\r?\n/)) {
    if (/^\s*---\s*$/.test(line)) {
      parents.length = 0;
      continue;
    }
    const entry = line.match(/^([ \t]*)([A-Za-z0-9_-]+)\s*:\s*(.*?)\s*$/);
    if (!entry || /^\s*#/.test(line)) continue;
    const indentation = entry[1].length;
    while (parents.length && parents.at(-1).indentation >= indentation) parents.pop();
    const currentPath = [...parents.map((parent) => parent.key), entry[2]];
    const value = entry[3];
    if (value) {
      if (currentPath.join('.') !== propertyPath) continue;
      if ((value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))) return value.slice(1, -1);
      return value;
    }
    parents.push({ key: entry[2], indentation });
  }
  return undefined;
}

Given('Java 25 is available to the local workflows', async function () {
  let result;
  try {
    result = await execFileAsync('java', ['-version'], { encoding: 'utf8', timeout: 10_000 });
  } catch (error) {
    const detail = error.stderr?.trim() || error.message;
    assert.fail(`Java 25 must be callable from the local workflow PATH using "java -version": ${detail}`);
  }

  const versionOutput = `${result.stdout}\n${result.stderr}`;
  const version = versionOutput.match(/(?:openjdk|java)\s+(?:version\s+)?["']?(\d+)(?:[.\-+_]|["'\s])/i);
  assert.ok(version, `Could not determine Java version from "java -version": ${versionOutput.trim()}`);
  assert.equal(Number(version[1]), 25,
    `Local workflows require Java 25; "java -version" reported major version ${version[1]}`);
  this.localJavaVersion = versionOutput.trim();
});

Given('the local workflow prerequisites are available', async function () {
  let javaResult;
  try {
    javaResult = await execFileAsync('java', ['-version'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 10_000,
    });
  } catch (error) {
    assert.fail(`Java 25 must be available on PATH: ${error.stderr?.trim() || error.message}`);
  }
  const javaOutput = `${javaResult.stdout}\n${javaResult.stderr}`.trim();
  const javaVersion = javaOutput.match(/(?:openjdk|java)\s+(?:version\s+)?["']?(\d+)(?:[.\-+_]|["'\s])/i);
  assert.ok(javaVersion, `Could not determine Java version from "java -version": ${javaOutput}`);
  assert.equal(Number(javaVersion[1]), 25,
    `Local workflows require Java 25; "java -version" reported major version ${javaVersion[1]}`);

  let dockerCli;
  try {
    dockerCli = await execFileAsync('docker', ['--version'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 10_000,
    });
  } catch (error) {
    assert.fail(`Docker CLI must be available on PATH: ${error.stderr?.trim() || error.message}`);
  }
  const dockerCliVersion = `${dockerCli.stdout}\n${dockerCli.stderr}`.trim();
  assert.match(dockerCliVersion, /^Docker version\s+\S+/i,
    `Could not determine Docker CLI version from "docker --version": ${dockerCliVersion}`);

  let dockerDaemon;
  try {
    dockerDaemon = await execFileAsync('docker', ['info', '--format', '{{.ServerVersion}}'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 15_000,
    });
  } catch (error) {
    assert.fail(`Docker daemon must be running and accessible: ${error.stderr?.trim() || error.message}`);
  }
  const dockerDaemonVersion = dockerDaemon.stdout.trim();
  assert.ok(dockerDaemonVersion, 'Docker daemon must report its server version');

  let gradle;
  try {
    gradle = await execFileAsync('./gradlew', ['--version'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 120_000,
      maxBuffer: 2 * 1024 * 1024,
    });
  } catch (error) {
    assert.fail(`The repository Gradle wrapper must be executable: ${error.stderr?.trim() || error.message}`);
  }
  const gradleOutput = `${gradle.stdout}\n${gradle.stderr}`.trim();
  assert.match(gradleOutput, /Gradle\s+\d/i,
    `Could not determine Gradle wrapper version from "./gradlew --version": ${gradleOutput}`);

  this.localWorkflowPrerequisites = {
    javaVersion: javaOutput,
    dockerCliVersion,
    dockerDaemonVersion,
    gradleVersion: gradleOutput,
    dockerComposeRequired: false,
  };
});

When('a developer runs the build and start script', { timeout: 610_000 }, async function () {
  const scriptPath = path.join(root, 'scripts/start-local.sh');
  const timeoutMs = 600_000;
  const reservedPorts = new Set();
  const postgresPort = await reserveEphemeralLocalPort(reservedPorts);
  const backendPort = await reserveEphemeralLocalPort(reservedPorts);
  const mockPort = await reserveEphemeralLocalPort(reservedPorts);
  const postgresContainerName = `f1-startup-acceptance-${process.pid}`;
  const postgresDatabase = 'f1_betting_test';
  const databaseUrl = `jdbc:postgresql://127.0.0.1:${postgresPort}/${postgresDatabase}`;
  const result = {
    scriptPath,
    timeoutMs,
    postgresContainerName,
    postgresDatabase,
    postgresPort,
    backendPort,
    mockPort,
    databaseUrl,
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
      maxBuffer: 10 * 1024 * 1024,
      env: {
        ...process.env,
        LOCAL_POSTGRES_CONTAINER: postgresContainerName,
        LOCAL_POSTGRES_DB: postgresDatabase,
        LOCAL_POSTGRES_PORT: String(postgresPort),
        BACKEND_PORT: String(backendPort),
        MOCK_F1_PORT: String(mockPort),
        DATABASE_URL: databaseUrl,
        DATABASE_USER: 'f1',
        DATABASE_PASSWORD: 'f1',
      },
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
  this.localStartupScriptResult = result;
});

Then('PostgreSQL and both services are running', async function () {
  const scriptResult = this.localStartupScriptResult;
  assert.ok(scriptResult, 'When must capture the local startup script result');
  assert.equal(scriptResult.spawnError, null,
    `Local startup script must spawn successfully: ${scriptResult.spawnError?.message ?? ''}`);
  assert.equal(scriptResult.timedOut, false, 'Local startup script must finish before its timeout');
  assert.equal(scriptResult.exitCode, 0,
    `Local startup script must exit successfully; stderr: ${scriptResult.stderr}`);

  const { postgresContainerName, postgresDatabase, postgresPort, databaseUrl, backendPort, mockPort } = scriptResult;
  assert.match(postgresContainerName, /^f1-startup-acceptance-\d+$/,
    'Startup test must use its dedicated acceptance-only PostgreSQL container');
  assert.equal(postgresDatabase, 'f1_betting_test',
    'Startup test must use the dedicated f1_betting_test database');
  assert.notEqual(postgresDatabase, 'f1_betting',
    'Startup test must never target the user application database');
  assert.equal(databaseUrl, `jdbc:postgresql://127.0.0.1:${postgresPort}/${postgresDatabase}`,
    'Startup script must receive a JDBC URL for its dedicated test database');
  assert.ok(new Set([postgresPort, backendPort, mockPort]).size === 3,
    'PostgreSQL and service ports must be distinct ephemeral local ports');

  let postgresInspect;
  try {
    postgresInspect = await execFileAsync('docker', [
      'inspect', '--format', '{{.State.Running}}|{{index .Config.Labels "com.sporty-group.local-workflow"}}',
      postgresContainerName,
    ], { cwd: root, encoding: 'utf8', timeout: 10_000 });
  } catch (error) {
    assert.fail(`Expected the workflow-owned PostgreSQL container "${postgresContainerName}": ${error.stderr?.trim() || error.message}`);
  }
  assert.equal(postgresInspect.stdout.trim(), 'true|start-local',
    `Workflow-owned PostgreSQL container "${postgresContainerName}" must be running and carry its ownership label`);

  let postgresPublishedPort;
  try {
    postgresPublishedPort = await execFileAsync('docker', [
      'port', postgresContainerName, '5432/tcp',
    ], { cwd: root, encoding: 'utf8', timeout: 10_000 });
  } catch (error) {
    assert.fail(`Workflow-owned PostgreSQL must publish its container port: ${error.stderr?.trim() || error.message}`);
  }
  const publishedPortLines = postgresPublishedPort.stdout.trim().split(/\r?\n/);
  assert.deepEqual(publishedPortLines, [`127.0.0.1:${postgresPort}`],
    `Workflow-owned PostgreSQL must publish only on the reserved loopback port ${postgresPort}`);

  let postgresReady;
  try {
    postgresReady = await execFileAsync('docker', [
      'exec', postgresContainerName, 'pg_isready', '-U', 'f1', '-d', postgresDatabase,
    ], { cwd: root, encoding: 'utf8', timeout: 10_000 });
  } catch (error) {
    assert.fail(`Workflow-owned PostgreSQL must accept connections for ${postgresDatabase}: ${error.stderr?.trim() || error.message}`);
  }
  assert.match(postgresReady.stdout, /accepting connections/i,
    'Workflow-owned PostgreSQL must report accepting connections');

  const localService = async ({ name, port, endpoint }) => {
    const url = `http://127.0.0.1:${port}${endpoint}`;
    let response;
    try {
      response = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5_000),
      });
    } catch (error) {
      assert.fail(`${name} must respond at ${url}: ${error.message}`);
    }
    assert.equal(response.status, 200, `${name} collection endpoint must respond successfully at ${url}`);
    return { port, url, status: response.status };
  };
  const backend = await localService({
    name: 'Backend', port: backendPort, endpoint: '/api/events',
  });
  const mock = await localService({
    name: 'Mock F1 service', port: mockPort, endpoint: '/api/sessions',
  });
  this.localStartupReadiness = {
    postgres: {
      containerName: postgresContainerName,
      port: postgresPort,
      database: postgresDatabase,
      user: 'f1',
      ready: true,
    },
    backend,
    mock,
  };
});

Then('the Java services continue running after the script exits', async function () {
  const scriptResult = this.localStartupScriptResult;
  assert.ok(scriptResult, 'The startup script result must be available after When completes');
  assert.equal(scriptResult.spawnError, null, 'The startup script must have spawned');
  assert.equal(scriptResult.timedOut, false, 'The startup script must have exited without timing out');
  assert.equal(scriptResult.exitCode, 0, 'The startup script must have exited successfully');
  assert.ok(this.localStartupReadiness?.backend && this.localStartupReadiness?.mock,
    'PostgreSQL and both services must have passed the previous readiness assertion');

  const configuredStateDir = process.env.LOCAL_WORKFLOW_STATE_DIR ??
    path.join(process.env.HOME, '.local/state/f1-local-workflow', scriptResult.postgresContainerName);
  const stateDirectory = path.resolve(root, configuredStateDir);
  const expectedWorkflowOwner = [
    'version=1',
    `root=${root}`,
    `container=${scriptResult.postgresContainerName}`,
    'label=com.sporty-group.local-workflow=start-local',
    `database=${scriptResult.postgresDatabase}`,
    'database_user=f1',
    `postgres_port=${scriptResult.postgresPort}`,
    `backend_port=${scriptResult.backendPort}`,
    `mock_port=${scriptResult.mockPort}`,
    `database_url=${scriptResult.databaseUrl}`,
  ].join('\n');
  assert.equal((await readFile(path.join(stateDirectory, 'workflow.owner'), 'utf8')).trimEnd(),
    expectedWorkflowOwner, 'Workflow owner record must identify this exact acceptance startup configuration');

  const services = [
    {
      name: 'backend',
      jarPath: path.join(root, 'backend/build/libs/backend.jar'),
      port: scriptResult.backendPort,
      upstream: `http://127.0.0.1:${scriptResult.mockPort}`,
      endpoint: '/api/events',
    },
    {
      name: 'mock-f1',
      jarPath: path.join(root, 'mock-f1-service/build/libs/mock-f1-service.jar'),
      port: scriptResult.mockPort,
      upstream: '',
      endpoint: '/api/sessions',
    },
  ];
  for (const service of services) {
    const pidText = (await readFile(path.join(stateDirectory, `${service.name}.pid`), 'utf8')).trim();
    assert.match(pidText, /^\d+$/, `${service.name} PID record must contain a numeric process ID`);
    const pid = Number(pidText);
    try {
      process.kill(pid, 0);
    } catch (error) {
      assert.fail(`${service.name} process ${pid} must still be running after the startup script exits: ${error.message}`);
    }

    const expectedOwner = [
      `service=${service.name}`,
      `pid=${pid}`,
      `jar=${service.jarPath}`,
      `port=${service.port}`,
      `upstream=${service.upstream}`,
      `root=${root}`,
      `container=${scriptResult.postgresContainerName}`,
      `database=${scriptResult.postgresDatabase}`,
      `database_url=${scriptResult.databaseUrl}`,
    ].join('\n');
    assert.equal((await readFile(path.join(stateDirectory, `${service.name}.owner`), 'utf8')).trimEnd(),
      expectedOwner, `${service.name} owner record must match this workflow and expected jar`);

    const [uidResult, commandResult] = await Promise.all([
      execFileAsync('ps', ['-o', 'uid=', '-p', String(pid)], { encoding: 'utf8', timeout: 5_000 }),
      execFileAsync('ps', ['-o', 'args=', '-p', String(pid)], { encoding: 'utf8', timeout: 5_000 }),
    ]);
    if (typeof process.getuid === 'function') {
      assert.equal(Number(uidResult.stdout.trim()), process.getuid(),
        `${service.name} process must be owned by the acceptance-test user`);
    }
    assert.ok(commandResult.stdout.includes(`-jar ${service.jarPath}`),
      `${service.name} process must run its expected Java jar`);

    const url = `http://127.0.0.1:${service.port}${service.endpoint}`;
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5_000),
    });
    assert.equal(response.status, 200,
      `${service.name} must remain reachable at ${url} after the startup script exits`);
  }
  this.localServicePersistenceCheck = { stateDirectory, checkedServices: services.map(({ name }) => name) };
});

After({ timeout: 60_000 }, async function () {
  const scriptResult = this.localStartupScriptResult;
  if (!scriptResult) return;

  const configuredStateDir = process.env.LOCAL_WORKFLOW_STATE_DIR ??
    path.join(process.env.HOME, '.local/state/f1-local-workflow', scriptResult.postgresContainerName);
  const stateDirectory = path.resolve(root, configuredStateDir);
  try {
    const result = await execFileAsync(path.join(root, 'scripts/stop-local.sh'), [], {
      cwd: root,
      encoding: 'utf8',
      timeout: 45_000,
      maxBuffer: 2 * 1024 * 1024,
      env: {
        ...process.env,
        LOCAL_WORKFLOW_STATE_DIR: stateDirectory,
        LOCAL_POSTGRES_CONTAINER: scriptResult.postgresContainerName,
        LOCAL_POSTGRES_DB: scriptResult.postgresDatabase,
        LOCAL_POSTGRES_PORT: String(scriptResult.postgresPort),
        BACKEND_PORT: String(scriptResult.backendPort),
        MOCK_F1_PORT: String(scriptResult.mockPort),
        DATABASE_URL: scriptResult.databaseUrl,
        DATABASE_USER: 'f1',
        DATABASE_PASSWORD: 'f1',
      },
    });
    this.localStartupCleanupResult = { stdout: result.stdout, stderr: result.stderr };
  } catch (error) {
    throw new Error(
      `Could not safely stop acceptance-owned local workflow resources: ${error.stderr?.trim() || error.message}`,
      { cause: error },
    );
  }
});

Given('the OpenAPI contract for either service', async function () {
  const contract = {
    serviceName: 'backend',
    path: path.join(root, 'backend/src/main/openapi/openapi.yaml'),
  };
  let source;
  try {
    source = await readFile(contract.path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      assert.fail(`Expected the version-controlled backend OpenAPI contract at ${contract.path}, but the file is absent`);
    }
    throw error;
  }
  assert.ok(source.trim(), `Backend OpenAPI contract must not be empty: ${contract.path}`);
  this.openApiContract = contract;
});

Given('either service is running', async function () {
  const suite = this.runtimeSuite;
  assert.ok(suite?.backendUrl, 'Acceptance lifecycle must provide the running backend URL');
  const service = { name: 'backend', baseUrl: suite.backendUrl };
  let response;
  try {
    response = await fetch(new URL('/', service.baseUrl), {
      signal: AbortSignal.timeout(5_000),
    });
  } catch (error) {
    assert.fail(`Lifecycle-owned ${service.name} did not respond to a readiness request: ${error.message}`);
  }
  assert.ok(response.status >= 100 && response.status < 600,
    `Lifecycle-owned ${service.name} did not return an HTTP response`);
  this.documentationService = service;
});

Given('a client sends a previously invalid request to an existing endpoint', function () {
  const suite = this.runtimeSuite;
  assert.ok(suite?.backendUrl && suite?.mockUrl,
    'Acceptance lifecycle must provide both running service URLs');
  const expectedBaseline = {
    status: 400,
    contentType: 'application/json',
    envelopeKeys: ['data', 'error'],
    data: null,
    error: {
      status: 400,
      name: 'ValidationError',
      message: 'Invalid collection parameter',
      details: {},
    },
  };
  this.invalidCompatibilityRequests = [
    {
      serviceName: 'backend',
      baseUrl: suite.backendUrl,
      method: 'GET',
      path: '/api/events?pagination%5Bpage%5D=0',
      expectedBaseline,
    },
    {
      serviceName: 'mock F1 service',
      baseUrl: suite.mockUrl,
      method: 'GET',
      path: '/api/sessions?pagination%5Bpage%5D=0',
      expectedBaseline,
    },
  ].map((request) => ({
    ...request,
    url: new URL(request.path, request.baseUrl).href,
  }));
});

When('the service validates the request', async function () {
  const requests = this.invalidCompatibilityRequests;
  const suite = this.runtimeSuite;
  assert.ok(Array.isArray(requests) && suite?.backendUrl && suite?.mockUrl,
    'Given and lifecycle hooks must provide both invalid requests and running service URLs');
  const services = {
    backend: { baseUrl: suite.backendUrl, method: 'GET', path: '/api/events?pagination%5Bpage%5D=0' },
    'mock F1 service': { baseUrl: suite.mockUrl, method: 'GET', path: '/api/sessions?pagination%5Bpage%5D=0' },
  };
  assert.equal(requests.length, Object.keys(services).length,
    'Given must define one invalid request for each lifecycle-owned service');

  const results = {};
  for (const request of requests) {
    const expected = services[request.serviceName];
    assert.ok(expected, `Unexpected invalid-request service: ${request.serviceName}`);
    assert.equal(request.method, expected.method, `${request.serviceName} invalid-request method must match`);
    assert.equal(request.path, expected.path, `${request.serviceName} invalid-request path must match`);
    assert.equal(request.baseUrl, expected.baseUrl,
      `${request.serviceName} invalid request must use its lifecycle-owned base URL`);
    const expectedUrl = new URL(expected.path, expected.baseUrl);
    assert.equal(request.url, expectedUrl.href,
      `${request.serviceName} invalid request must target its lifecycle-owned endpoint`);
    assert.equal(results[request.serviceName], undefined,
      `Only one invalid request is expected for ${request.serviceName}`);

    const response = await fetch(request.url, {
      method: request.method,
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    const headers = { contentType: response.headers.get('content-type') };
    const cacheControl = response.headers.get('cache-control');
    if (cacheControl !== null) headers.cacheControl = cacheControl;
    results[request.serviceName] = {
      status: response.status,
      headers,
      body: await response.text(),
    };
  }
  this.invalidCompatibilityResponses = results;
});

Then('the response preserves the existing validation and error behavior', function () {
  const requests = this.invalidCompatibilityRequests;
  const responses = this.invalidCompatibilityResponses;
  assert.ok(Array.isArray(requests) && requests.length > 0,
    'Given must define the invalid service requests');
  assert.ok(responses && typeof responses === 'object' && !Array.isArray(responses),
    'When must capture invalid-request responses by service');

  const serviceNames = requests.map((request) => request.serviceName);
  assert.equal(new Set(serviceNames).size, serviceNames.length,
    'Each service must have exactly one invalid-request baseline');
  assert.deepEqual(Object.keys(responses).sort(), [...serviceNames].sort(),
    'Captured responses must exist for every configured service and contain no unexpected services');

  for (const request of requests) {
    const { serviceName, expectedBaseline } = request;
    assert.ok(expectedBaseline, `${serviceName} request must include its recorded error baseline`);
    const response = responses[serviceName];
    assert.ok(response, `A captured invalid-request response must exist for ${serviceName}`);
    assert.equal(response.status, expectedBaseline.status,
      `${serviceName} response status must preserve the baseline`);
    const contentType = response.headers?.contentType ?? '';
    assert.equal(contentType.split(';', 1)[0].trim().toLowerCase(), expectedBaseline.contentType,
      `${serviceName} response content type must preserve the baseline`);
    if (Object.hasOwn(expectedBaseline, 'cacheControl')) {
      assert.equal(response.headers?.cacheControl, expectedBaseline.cacheControl,
        `${serviceName} cache-control header must preserve the baseline`);
    }

    let body;
    try {
      body = JSON.parse(response.body);
    } catch (error) {
      assert.fail(`${serviceName} response body must be valid JSON: ${error.message}`);
    }
    assert.ok(body && typeof body === 'object' && !Array.isArray(body),
      `${serviceName} response body must be a JSON object`);
    assert.deepEqual(Object.keys(body).sort(), [...expectedBaseline.envelopeKeys].sort(),
      `${serviceName} response must preserve the baseline top-level envelope`);
    assert.equal(body.data, expectedBaseline.data,
      `${serviceName} response data must preserve the baseline`);
    assert.ok(body.error && typeof body.error === 'object' && !Array.isArray(body.error),
      `${serviceName} response error must be an object`);
    assert.deepEqual(Object.keys(body.error).sort(), Object.keys(expectedBaseline.error).sort(),
      `${serviceName} error must preserve the baseline error object shape`);
    assert.deepEqual(body.error, expectedBaseline.error,
      `${serviceName} error fields must preserve the baseline`);
  }
});

Given('a client uses an existing supported service endpoint', function () {
  const suite = this.runtimeSuite;
  assert.ok(suite?.backendUrl && suite?.mockUrl,
    'Acceptance lifecycle must provide both running service URLs');
  const definitions = [
    {
      serviceName: 'backend',
      baseUrl: suite.backendUrl,
      method: 'GET',
      path: '/api/events',
      expectedBaseline: {
        status: 200,
        contentType: 'application/json',
        envelopeKeys: ['data', 'meta'],
        dataType: 'array',
        firstRecordFields: ['id', 'endTime', 'market'],
        paginationPath: 'meta.pagination',
        paginationFields: ['page', 'pageSize', 'pageCount', 'total'],
        defaultPagination: { page: 1, pageSize: 25 },
      },
    },
    {
      serviceName: 'mock F1 service',
      baseUrl: suite.mockUrl,
      method: 'GET',
      path: '/api/sessions',
      expectedBaseline: {
        status: 200,
        contentType: 'application/json',
        envelopeKeys: ['data', 'meta'],
        dataType: 'array',
        firstRecordFields: ['id', 'endTime', 'sessionType', 'year', 'country', 'participants'],
        paginationPath: 'meta.pagination',
        paginationFields: ['page', 'pageSize', 'pageCount', 'total'],
        defaultPagination: { page: 1, pageSize: 25 },
      },
    },
  ];
  this.compatibilityRequests = definitions.map((definition) => ({
    ...definition,
    url: new URL(definition.path, definition.baseUrl).href,
  }));
  this.compatibilityRequest = this.compatibilityRequests.find((request) => request.serviceName === 'backend');
});

When('the client sends a previously supported request', async function () {
  const requests = this.compatibilityRequests;
  const suite = this.runtimeSuite;
  assert.ok(Array.isArray(requests) && suite?.backendUrl && suite?.mockUrl,
    'Given and lifecycle hooks must provide both requests and running service URLs');
  const services = {
    backend: { baseUrl: suite.backendUrl, method: 'GET', path: '/api/events' },
    'mock F1 service': { baseUrl: suite.mockUrl, method: 'GET', path: '/api/sessions' },
  };
  assert.equal(requests.length, Object.keys(services).length,
    'Given must define one compatibility request for each lifecycle-owned service');

  const results = {};
  for (const request of requests) {
    const expected = services[request.serviceName];
    assert.ok(expected, `Unexpected compatibility service: ${request.serviceName}`);
    assert.equal(request.method, expected.method, `${request.serviceName} compatibility method must match`);
    assert.equal(request.path, expected.path, `${request.serviceName} compatibility path must match`);
    const expectedUrl = new URL(expected.path, expected.baseUrl);
    assert.equal(request.url, expectedUrl.href,
      `${request.serviceName} compatibility request must target its lifecycle-owned endpoint`);
    assert.equal(request.baseUrl, expected.baseUrl,
      `${request.serviceName} compatibility request must use its lifecycle-owned base URL`);
    assert.equal(results[request.serviceName], undefined,
      `Only one compatibility request is expected for ${request.serviceName}`);

    const response = await fetch(request.url, {
      method: request.method,
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    const headers = { contentType: response.headers.get('content-type') };
    const cacheControl = response.headers.get('cache-control');
    if (cacheControl !== null) headers.cacheControl = cacheControl;
    results[request.serviceName] = {
      status: response.status,
      headers,
      body: await response.text(),
    };
  }
  this.compatibilityResponses = results;
});

Then('the response preserves the existing status, headers, and wire format', function () {
  const requests = this.compatibilityRequests;
  const responses = this.compatibilityResponses;
  assert.ok(Array.isArray(requests) && requests.length > 0,
    'Given must define the supported service requests');
  assert.ok(responses && typeof responses === 'object' && !Array.isArray(responses),
    'When must capture responses by service');

  const serviceNames = requests.map((request) => request.serviceName);
  assert.equal(new Set(serviceNames).size, serviceNames.length,
    'Each supported service must have exactly one request baseline');
  assert.deepEqual(Object.keys(responses).sort(), [...serviceNames].sort(),
    'Captured responses must exist for every requested service and contain no unexpected services');

  for (const request of requests) {
    const { serviceName, expectedBaseline } = request;
    assert.ok(expectedBaseline, `${serviceName} request must include its recorded compatibility baseline`);
    const response = responses[serviceName];
    assert.ok(response, `A captured response must exist for ${serviceName}`);
    assert.equal(response.status, expectedBaseline.status,
      `${serviceName} response status must preserve the baseline`);
    const contentType = response.headers?.contentType ?? '';
    assert.equal(contentType.split(';', 1)[0].trim().toLowerCase(), expectedBaseline.contentType,
      `${serviceName} response content type must preserve the baseline`);

    const body = JSON.parse(response.body);
    assert.deepEqual(Object.keys(body).sort(), [...expectedBaseline.envelopeKeys].sort(),
      `${serviceName} response must preserve the baseline top-level envelope`);
    assert.ok(Array.isArray(body.data), `${serviceName} response data must be an array`);
    if (body.data.length > 0) {
      const firstRecord = body.data[0];
      assert.ok(firstRecord && typeof firstRecord === 'object' && !Array.isArray(firstRecord),
        `${serviceName} first data record must be an object`);
      for (const field of expectedBaseline.firstRecordFields) {
        assert.ok(Object.hasOwn(firstRecord, field),
          `${serviceName} first data record must include baseline field "${field}"`);
      }
    }

    const pagination = body.meta?.pagination;
    assert.ok(pagination && typeof pagination === 'object' && !Array.isArray(pagination),
      `${serviceName} response must include ${expectedBaseline.paginationPath}`);
    for (const field of expectedBaseline.paginationFields) {
      assert.ok(Object.hasOwn(pagination, field),
        `${serviceName} pagination metadata must include baseline field "${field}"`);
    }
    assert.equal(pagination.page, expectedBaseline.defaultPagination.page,
      `${serviceName} default pagination page must preserve the baseline`);
    assert.equal(pagination.pageSize, expectedBaseline.defaultPagination.pageSize,
      `${serviceName} default pagination page size must preserve the baseline`);
  }
});

When('a developer opens its Swagger documentation', async function () {
  const service = this.documentationService;
  assert.ok(service?.baseUrl, 'Given must select a running service for documentation inspection');
  const requestedUrl = new URL('/swagger-ui/index.html', service.baseUrl);
  const response = await fetch(requestedUrl, {
    redirect: 'follow',
    signal: AbortSignal.timeout(10_000),
  });
  this.documentationResponse = {
    requestedUrl: requestedUrl.href,
    finalUrl: response.url,
    status: response.status,
    contentType: response.headers.get('content-type'),
    body: await response.text(),
  };
});

Then('the service\'s API contract is available for inspection', async function () {
  const suite = this.runtimeSuite;
  assert.ok(suite?.backendUrl && suite?.mockUrl,
    'Both documentation endpoints must come from the lifecycle-owned services');
  const selected = this.documentationService;
  const documentation = this.documentationResponse;
  assert.equal(selected?.name, 'backend', 'Given must select the backend for Swagger UI inspection');
  assert.equal(selected?.baseUrl, suite.backendUrl, 'Selected backend URL must belong to SuiteLifecycle');
  assert.ok(documentation, 'When must capture the Swagger UI response');

  const backendOrigin = new URL(suite.backendUrl).origin;
  const requestedUrl = new URL(documentation.requestedUrl);
  const finalUrl = new URL(documentation.finalUrl);
  assert.equal(requestedUrl.origin, backendOrigin, 'Requested Swagger URL must use the lifecycle-owned backend');
  assert.equal(finalUrl.origin, backendOrigin, 'Final Swagger URL must remain on the lifecycle-owned backend');
  assert.ok(requestedUrl.pathname.includes('/swagger-ui/index.html'),
    'Requested Swagger UI URL must include /swagger-ui/index.html');
  assert.ok(finalUrl.pathname.includes('/swagger-ui/index.html'),
    'Final Swagger UI URL must include /swagger-ui/index.html');
  assert.equal(documentation.status, 200, 'Swagger UI document must respond with HTTP 200');
  assert.match(documentation.contentType ?? '', /^text\/html\b/i,
    'Swagger UI document must have an HTML content type');
  assert.ok(documentation.body.includes('<html') &&
    documentation.body.includes('id="swagger-ui"') &&
    documentation.body.includes('SwaggerUIBundle'),
  'Swagger UI response body must contain the interactive Swagger UI document');

  for (const [service, baseUrl, expectedTitle, expectedPath] of [
    ['backend', suite.backendUrl, 'Betting Backend API', '/api/events'],
    ['mock F1 service', suite.mockUrl, 'Mock F1 Service API', '/api/sessions'],
  ]) {
    const url = new URL('/v3/api-docs', baseUrl);
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    assert.equal(response.status, 200, `${service} OpenAPI JSON must respond with HTTP 200`);
    assert.match(response.headers.get('content-type') ?? '', /^application\/json\b/i,
      `${service} OpenAPI document must have an application/json content type`);
    const contract = await response.json();
    assert.equal(contract.info?.title, expectedTitle, `${service} OpenAPI info.title must match`);
    assert.ok(Object.hasOwn(contract.paths ?? {}, expectedPath),
      `${service} OpenAPI paths must include ${expectedPath}`);
  }
});

When('a developer builds that service', { timeout: 600_000 }, async function () {
  const contract = this.openApiContract;
  assert.ok(contract, 'Given must locate an OpenAPI contract before the service build');
  const services = {
    backend: {
      contractPath: path.join(root, 'backend/src/main/openapi/openapi.yaml'),
      gradleTask: ':backend:build',
    },
  };
  const service = services[contract.serviceName];
  assert.ok(service, `No Gradle build mapping exists for OpenAPI service ${contract.serviceName}`);
  assert.equal(path.resolve(contract.path), service.contractPath,
    `${contract.serviceName} OpenAPI contract must be at its maintained source path`);

  const database = this.runtimeSuite?.database;
  assert.ok(database, 'Acceptance lifecycle must provide its owned temporary PostgreSQL database');
  const testDatabaseUrl = `jdbc:postgresql://${database.host}:${database.port}/${database.database}`;
  const result = await execFileAsync('./gradlew', [service.gradleTask, '--console=plain'], {
    cwd: root,
    timeout: 540_000,
    maxBuffer: 10 * 1024 * 1024,
    env: {
      ...process.env,
      TEST_DATABASE_URL: testDatabaseUrl,
      TEST_DATABASE_USER: database.user,
      TEST_DATABASE_PASSWORD: database.password,
    },
  });
  this.openApiBuildResult = {
    serviceName: contract.serviceName,
    contractPath: contract.path,
    gradleTask: service.gradleTask,
    succeeded: true,
    stdout: result.stdout.trim(),
    stderr: result.stderr.trim(),
  };
});

Then('its Java API interfaces and DTOs are generated from the contract', async function () {
  const contract = this.openApiContract;
  assert.ok(contract, 'Given must locate the OpenAPI contract');
  assert.equal(contract.serviceName, 'backend', 'This scenario build must target the backend contract');
  assert.equal(path.resolve(contract.path), path.join(root, 'backend/src/main/openapi/openapi.yaml'),
    'Generated backend types must come from the maintained backend OpenAPI contract');

  const build = this.openApiBuildResult;
  assert.ok(build?.succeeded, 'The backend Gradle build must have succeeded');
  assert.equal(build.serviceName, contract.serviceName, 'Stored build result must correspond to the backend contract');
  assert.equal(path.resolve(build.contractPath), path.resolve(contract.path),
    'Stored build result must correspond to the located contract');
  assert.equal(build.gradleTask, ':backend:build', 'The stored build result must cover the backend build');
  assert.match(build.stdout, /BUILD SUCCESSFUL/, 'The stored backend build output must report success');

  const generatedRoot = path.join(root, 'backend/build/generated');
  const generatedJavaPaths = (await filesBelow(generatedRoot))
    .filter((filePath) => filePath.endsWith('.java'));
  const generatedSources = await Promise.all(generatedJavaPaths.map(async (filePath) => ({
    path: filePath,
    source: await readFile(filePath, 'utf8'),
  })));
  const apiInterface = generatedSources.find(({ source }) =>
    /\binterface\s+[A-Za-z_$][\w$]*/.test(source) && source.includes('/api/events'));
  assert.ok(apiInterface,
    `Generated Java API interface for /api/events is missing under ${generatedRoot}`);

  const transportDto = generatedSources.find(({ source }) =>
    /\b(?:class|record)\s+[A-Za-z_$][\w$]*/.test(source) &&
    /@(?:JsonProperty|JsonTypeName|Schema)\b/.test(source));
  assert.ok(transportDto, `Generated Java transport DTO is missing under ${generatedRoot}`);
});

Given('a service has an existing environment variable override', async function () {
  const configuration = await backendPortConfiguration();
  assert.equal(configuration.placeholder, '${BACKEND_PORT:8080}',
    `Backend ${configuration.configurationPath} must preserve the pre-migration port default`);
  this.environmentOverride = {
    service: 'backend',
    configurationPath: configuration.configurationPath,
    environmentKey: 'BACKEND_PORT',
    environmentValue: '0',
    springProperty: 'server.port',
    preMigrationDefault: configuration.defaultValue,
    preMigrationValue: configuration.defaultValue,
  };
});

When('the service starts with that override and YAML configuration',
  { timeout: 360_000 }, async function () {
    const override = this.environmentOverride;
    assert.ok(override, 'Given must prepare the backend environment override');
    assert.equal(override.service, 'backend');
    assert.equal(override.environmentKey, 'BACKEND_PORT');
    assert.equal(override.environmentValue, '0');
    assert.equal(override.springProperty, 'server.port');

    const suite = this.runtimeSuite;
    assert.ok(suite?.backendUrl && suite?.mockUrl && suite?.database,
      'Scenario hooks must provide both services and the owned temporary PostgreSQL');
    const resourcesRoot = path.join(root, 'backend/src/main/resources');
    const available = new Set(await readdir(resourcesRoot));
    const yamlConfiguration = ['application.yml', 'application.yaml']
      .find((name) => available.has(name));
    assert.ok(yamlConfiguration,
      `Backend YAML configuration is required under ${resourcesRoot} before restarting with the override`);

    await suite.stop();
    const { mockUrl, backendUrl } = await suite.start({
      backendEnvironment: { [override.environmentKey]: override.environmentValue },
    });
    assert.ok(backendUrl, 'Backend must start with the configured environment override');
    const boundPort = Number(new URL(backendUrl).port);
    assert.ok(Number.isInteger(boundPort) && boundPort > 0,
      `Backend must bind an ephemeral port; received ${backendUrl}`);

    override.yamlConfigurationPath = path.join(resourcesRoot, yamlConfiguration);
    override.startedUrl = backendUrl;
    override.boundPort = boundPort;
    override.mockUrl = mockUrl;
    process.env.ACCEPTANCE_BACKEND_URL = backendUrl;
    process.env.ACCEPTANCE_MOCK_F1_URL = mockUrl;
  });

Then('the configured value matches the value used before the migration',
  { timeout: 45_000 }, async function () {
    const override = this.environmentOverride;
    assert.ok(override, 'Given must prepare the pre-migration backend override');
    assert.equal(override.environmentKey, 'BACKEND_PORT');
    assert.equal(override.environmentValue, '0');
    assert.equal(override.springProperty, 'server.port');
    assert.equal(override.preMigrationDefault, '8080');
    assert.equal(override.preMigrationValue, '8080');

    const services = [
      { name: 'backend', serviceRoot: path.join(root, 'backend') },
      { name: 'mock F1 service', serviceRoot: path.join(root, 'mock-f1-service') },
    ];
    const yamlSources = new Map();
    for (const service of services) {
      const resourcesRoot = path.join(service.serviceRoot, 'src/main/resources');
      const resources = await readdir(resourcesRoot);
      assert.ok(!resources.includes('application.properties'),
        `${service.name} old application.properties must be absent after migration`);
      const profileFiles = resources.filter((name) =>
        /^application-.+\.(?:properties|ya?ml)$/.test(name));
      assert.deepEqual(profileFiles, [],
        `${service.name} must not introduce profile-specific configuration absent from the pre-migration baseline`);
      const yamlName = ['application.yml', 'application.yaml'].find((name) => resources.includes(name));
      assert.ok(yamlName, `${service.name} must have an active application.yml or application.yaml`);
      service.yamlPath = path.join(resourcesRoot, yamlName);
      yamlSources.set(service.name, await readFile(service.yamlPath, 'utf8'));
    }

    const backendYaml = yamlSources.get('backend');
    const backendMappings = [
      ['server.port', `\${BACKEND_PORT:${override.preMigrationDefault}}`],
      ['spring.datasource.url', '${DATABASE_URL:jdbc:postgresql://localhost:5432/f1_betting}'],
      ['spring.datasource.username', '${DATABASE_USER:f1}'],
      ['spring.datasource.password', '${DATABASE_PASSWORD:f1}'],
      ['f1.service.base-url', '${F1_SERVICE_URL:http://localhost:8081}'],
    ];
    for (const [property, expectedValue] of backendMappings) {
      assert.equal(yamlPropertyValue(backendYaml, property), expectedValue,
        `Backend YAML ${property} must preserve its former properties placeholder and default`);
    }
    assert.equal(yamlPropertyValue(yamlSources.get('mock F1 service'), 'server.port'),
      '${MOCK_F1_PORT:8081}', 'Mock YAML server.port must preserve its former properties placeholder and default');

    for (const service of services) {
      const yaml = yamlSources.get(service.name);
      for (const profileProperty of [
        'spring.profiles.active',
        'spring.profiles.default',
        'spring.config.activate.on-profile',
      ]) {
        assert.equal(yamlPropertyValue(yaml, profileProperty), undefined,
          `${service.name} YAML must not introduce ${profileProperty} behavior absent from the baseline`);
      }
    }

    const suite = this.runtimeSuite;
    assert.ok(suite?.backendUrl && suite?.mockUrl,
      'Lifecycle-owned backend and mock endpoints must remain available');
    assert.equal(override.startedUrl, suite.backendUrl, 'Recorded backend URL must belong to SuiteLifecycle');
    assert.equal(override.mockUrl, suite.mockUrl, 'Recorded mock URL must belong to SuiteLifecycle');
    assert.equal(Number(new URL(override.startedUrl).port), override.boundPort,
      'Backend URL must use the recorded bound port');
    assert.ok(override.boundPort > 0, 'BACKEND_PORT=0 must resolve to an ephemeral nonzero port');

    for (const [service, endpoint] of [
      ['backend', new URL('/api/events', override.startedUrl)],
      ['mock F1 service', new URL('/api/sessions', override.mockUrl)],
    ]) {
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(10_000) });
      assert.equal(response.status, 200, `${service} must respond successfully through its lifecycle-owned URL`);
    }
  });

Given('a handwritten Java class uses Lombok annotations', async function () {
  const targets = [
    {
      service: 'backend',
      serviceRoot: path.join(root, 'backend'),
      className: 'FrameworkErrorHandler',
      expectedPackageName: 'com.example.betting.controllers',
    },
    {
      service: 'mock F1 service',
      serviceRoot: path.join(root, 'mock-f1-service'),
      className: 'FrameworkErrorHandler',
      expectedPackageName: 'com.example.mockf1.controllers',
    },
  ];
  this.lombokFixtures = await Promise.all(targets.map(async (target) => {
    const located = await locateClass(
      path.join(target.serviceRoot, 'src/main/java'),
      target.className,
    );
    assert.equal(located.packageName, target.expectedPackageName,
      `${target.service} error handler must be in ${target.expectedPackageName}`);
    return {
      service: target.service,
      className: target.className,
      packageName: located.packageName,
      sourcePath: located.path,
    };
  }));

  for (const fixture of this.lombokFixtures) {
    const source = await readFile(fixture.sourcePath, 'utf8');
    assert.match(source, new RegExp(`class ${fixture.className}\\b`),
      `${fixture.service} error handler must be handwritten production code`);
    assert.match(source, /@RestControllerAdvice\b/,
      `${fixture.service} error handler must retain its REST advice role`);
    assert.match(source, /@Slf4j\b/,
      `${fixture.service} error handler must use Lombok @Slf4j`);
  }
});

When('the service is built with its default configuration', { timeout: 600_000 }, async function () {
  const database = this.runtimeSuite?.database;
  assert.ok(database, 'Acceptance lifecycle must provide its owned temporary PostgreSQL database');
  const testDatabaseUrl = `jdbc:postgresql://${database.host}:${database.port}/${database.database}`;
  const tasks = [':backend:build', ':mock-f1-service:build'];
  const result = await execFileAsync('./gradlew', [...tasks, '--console=plain'], {
    cwd: root,
    timeout: 540_000,
    maxBuffer: 10 * 1024 * 1024,
    env: {
      ...process.env,
      TEST_DATABASE_URL: testDatabaseUrl,
      TEST_DATABASE_USER: database.user,
      TEST_DATABASE_PASSWORD: database.password,
    },
  });
  this.lombokBuildResult = {
    command: `./gradlew ${tasks.join(' ')}`,
    succeeded: true,
    stdout: result.stdout.trim(),
    stderr: result.stderr.trim(),
  };
});

Then('annotation processing succeeds and the class retains its intended behavior',
  { timeout: 45_000 }, async function () {
    const build = this.lombokBuildResult;
    assert.ok(build?.succeeded, 'The default Gradle build for both services must have succeeded');
    assert.ok(build.command.includes(':backend:build') && build.command.includes(':mock-f1-service:build'),
      'The stored build result must cover both services');
    assert.match(build.stdout, /BUILD SUCCESSFUL/,
      'The stored default Gradle build output must report success');

    assert.equal(this.lombokFixtures?.length, 2, 'Given must prepare both handwritten error-handler fixtures');
    for (const fixture of this.lombokFixtures) {
      const serviceModule = path.relative(root, fixture.sourcePath).split(path.sep)[0];
      const classFile = path.join(
        root,
        serviceModule,
        'build/classes/java/main',
        ...fixture.packageName.split('.'),
        `${fixture.className}.class`,
      );
      const { stdout } = await execFileAsync('javap', ['-private', classFile], {
        cwd: root,
        timeout: 15_000,
        maxBuffer: 1024 * 1024,
      });
      assert.match(stdout, /private\s+static\s+final\s+org\.slf4j\.Logger\s+log\s*;/,
        `${fixture.service} ${fixture.className} must contain Lombok's generated private static final log field`);
    }

    const suite = this.runtimeSuite;
    assert.ok(suite?.backendUrl && suite?.mockUrl,
      'Both services must be available from the acceptance lifecycle');
    for (const [service, endpoint] of [
      ['backend', new URL('/api/__lombok-compatibility-missing-route__', suite.backendUrl)],
      ['mock F1 service', new URL('/api/__lombok-compatibility-missing-route__', suite.mockUrl)],
    ]) {
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(10_000) });
      assert.equal(response.status, 404, `${service} unknown route must remain HTTP 404`);
      assert.match(response.headers.get('content-type') ?? '', /^application\/json\b/i,
        `${service} 404 must retain its JSON content type`);
      const body = await response.json();
      assert.equal(body.data, null, `${service} 404 envelope must have null data`);
      assert.equal(body.error?.status, 404, `${service} error status must match the HTTP response`);
      assert.equal(body.error?.name, 'NotFoundError', `${service} 404 must retain its error name`);
      assert.ok(typeof body.error?.message === 'string' && body.error.message.trim(),
        `${service} 404 must retain a nonempty error message`);
      assert.deepEqual(body.error?.details, {}, `${service} 404 must retain empty error details`);
    }
  });

When('a developer builds, tests, and starts both services with the default configuration',
  { timeout: 600_000 }, async function () {
    const suite = this.runtimeSuite;
    assert.ok(suite, 'The scenario hook must provide its ownership-safe SuiteLifecycle');

    const { mockUrl, backendUrl } = await suite.start();
    assert.ok(suite.database, 'SuiteLifecycle must provide its isolated temporary PostgreSQL database');
    const databaseUrl = `jdbc:postgresql://${suite.database.host}:${suite.database.port}/${suite.database.database}`;

    await execFileAsync('./gradlew', [':backend:test', ':mock-f1-service:test'], {
      cwd: root,
      timeout: 480_000,
      maxBuffer: 10 * 1024 * 1024,
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        DATABASE_USER: suite.database.user,
        DATABASE_PASSWORD: suite.database.password,
        SPRING_DATASOURCE_URL: databaseUrl,
        SPRING_DATASOURCE_USERNAME: suite.database.user,
        SPRING_DATASOURCE_PASSWORD: suite.database.password,
        TEST_DATABASE_URL: databaseUrl,
        TEST_DATABASE_USER: suite.database.user,
        TEST_DATABASE_PASSWORD: suite.database.password,
      },
    });

    this.javaWorkflow = { mockUrl, backendUrl, databaseUrl };
  });

Then('the workflows use Java {int} and both services start successfully', { timeout: 180_000 },
  async function (version) {
    assert.ok(this.localJavaVersion, 'Given must record the Java runtime used by local workflows');
    const runtimeVersion = this.localJavaVersion.match(/(?:openjdk|java)\s+(?:version\s+)?["']?(\d+)(?:[.\-+_]|["'\s])/i);
    assert.ok(runtimeVersion, `Could not read the recorded Java runtime version: ${this.localJavaVersion}`);
    assert.equal(Number(runtimeVersion[1]), version,
      `The available Java runtime must match the requested Java ${version}`);

    const workflow = this.javaWorkflow;
    assert.ok(workflow?.backendUrl && workflow?.mockUrl,
      'The workflow must record both started service endpoints');
    for (const [service, endpoint] of [
      ['betting backend', new URL('/api/events', workflow.backendUrl)],
      ['mock F1 service', new URL('/api/sessions', workflow.mockUrl)],
    ]) {
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(15_000) });
      assert.ok(response.ok, `${service} endpoint ${endpoint} must respond successfully (HTTP ${response.status})`);
    }

    const database = this.runtimeSuite?.database;
    assert.ok(database, 'The workflow must retain its isolated temporary PostgreSQL configuration');
    const databaseUrl = workflow.databaseUrl;
    await execFileAsync('./gradlew', [
      ':backend:acceptanceSupportClasses',
      ':mock-f1-service:acceptanceSupportClasses',
    ], {
      cwd: root,
      timeout: 150_000,
      maxBuffer: 10 * 1024 * 1024,
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        DATABASE_USER: database.user,
        DATABASE_PASSWORD: database.password,
        SPRING_DATASOURCE_URL: databaseUrl,
        SPRING_DATASOURCE_USERNAME: database.user,
        SPRING_DATASOURCE_PASSWORD: database.password,
        TEST_DATABASE_URL: databaseUrl,
        TEST_DATABASE_USER: database.user,
        TEST_DATABASE_PASSWORD: database.password,
      },
    });

    const targets = [
      {
        name: 'backend main class',
        path: path.join(root, 'backend/build/classes/java/main/com/example/betting/BettingApplication.class'),
      },
      {
        name: 'mock F1 main class',
        path: path.join(root, 'mock-f1-service/build/classes/java/main/com/example/mockf1/MockF1Application.class'),
      },
      {
        name: 'backend acceptance-support class',
        path: path.join(root, 'backend/build/classes/java/acceptanceSupport/com/example/acceptance/AcceptanceBackend.class'),
      },
      {
        name: 'mock F1 acceptance-support class',
        path: path.join(root, 'mock-f1-service/build/classes/java/acceptanceSupport/com/example/acceptance/AcceptanceMockF1.class'),
      },
    ];
    const expectedMajorVersion = version + 44;
    for (const target of targets) {
      const actualMajorVersion = await classMajorVersion(target.path);
      assert.equal(actualMajorVersion, expectedMajorVersion,
        `${target.name} must target Java ${version} class-file major ${expectedMajorVersion}; found ${actualMajorVersion}`);
    }
  });

Given('both Java services have a collection controller with a test', async function () {
  const services = [
    {
      name: 'backend',
      serviceRoot: path.join(root, 'backend'),
      productionClass: {
        name: 'EventController',
        expectedPackageName: 'com.example.betting.controllers',
        apiInterface: 'EventsApi',
        endpoint: '/api/events',
      },
      testClass: {
        name: 'EventCollectionTest',
        expectedPackageName: 'com.example.betting.controllers',
      },
    },
    {
      name: 'mock F1 service',
      serviceRoot: path.join(root, 'mock-f1-service'),
      productionClass: {
        name: 'SessionController',
        expectedPackageName: 'com.example.mockf1.controllers',
        apiInterface: 'SessionsApi',
        endpoint: '/api/sessions',
      },
      testClass: {
        name: 'SessionCollectionTest',
        expectedPackageName: 'com.example.mockf1.controllers',
      },
    },
  ];

  for (const service of services) {
    const [productionClass, apiInterface, testClass] = await Promise.all([
      locateClass(path.join(service.serviceRoot, 'src/main/java'), service.productionClass.name),
      locateClass(path.join(service.serviceRoot, 'build/generated/src/main/java'),
        service.productionClass.apiInterface),
      locateClass(path.join(service.serviceRoot, 'src/test/java'), service.testClass.name),
    ]);
    const [productionSource, apiInterfaceSource, testSource] = await Promise.all([
      readFile(productionClass.path, 'utf8'),
      readFile(apiInterface.path, 'utf8'),
      readFile(testClass.path, 'utf8'),
    ]);
    assert.match(productionSource, new RegExp(`class ${service.productionClass.name}\\b`),
      `${service.name} collection controller must exist`);
    assert.match(apiInterfaceSource, new RegExp(`interface ${service.productionClass.apiInterface}\\b`),
      `${service.name} generated API interface must exist`);
    assert.ok(apiInterfaceSource.includes(service.productionClass.endpoint),
      `${service.name} generated API interface must expose ${service.productionClass.endpoint}`);
    assert.match(testSource, new RegExp(`class ${service.testClass.name}\\b`),
      `${service.name} collection controller test must exist`);
    assert.ok(testSource.includes(`get("${service.productionClass.endpoint}")`),
      `${service.name} test must exercise ${service.productionClass.endpoint}`);
    service.preparedProductionClass = productionClass;
    service.preparedApiInterface = apiInterface;
    service.preparedTestClass = testClass;
  }

  this.javaServiceFixture = { services };
});

When('a developer locates each controller and its test', async function () {
  const fixture = this.javaServiceFixture;
  assert.ok(fixture?.services, 'Java service fixtures must be prepared by the Given step');
  for (const service of fixture.services) {
    [service.discoveredProductionClass, service.discoveredTestClass] = await Promise.all([
      locateClass(path.join(service.serviceRoot, 'src/main/java'), service.productionClass.name),
      locateClass(path.join(service.serviceRoot, 'src/test/java'), service.testClass.name),
    ]);
  }
});

Then('each controller and test are in the matching controllers package', function () {
  const fixture = this.javaServiceFixture;
  assert.ok(fixture?.services, 'Located Java service fixtures must be available');
  const actual = fixture.services.flatMap((service) => [
    { service: service.name, class: service.discoveredProductionClass.name,
      packageName: service.discoveredProductionClass.packageName },
    { service: service.name, class: service.discoveredTestClass.name,
      packageName: service.discoveredTestClass.packageName },
  ]);
  const expected = fixture.services.flatMap((service) => [
    { service: service.name, class: service.productionClass.name,
      packageName: service.productionClass.expectedPackageName },
    { service: service.name, class: service.testClass.name,
      packageName: service.testClass.expectedPackageName },
  ]);
  assert.deepEqual(actual, expected, 'Each controller and test must use its service controllers package');
});
