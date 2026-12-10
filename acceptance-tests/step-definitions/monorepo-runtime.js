import { After, Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { SuiteLifecycle } from '../support/lifecycle.js';
import { MockF1Service } from '../support/pages/mock-f1-service.js';
import { BettingBackend } from '../support/pages/betting-backend.js';
import { MockF1Proxy } from '../support/mock-f1-proxy.js';
import { inspectDatabase } from '../support/database.js';

Given('the monorepository has been built', async function () {
  for (const jar of [
    '../../backend/build/libs/backend.jar',
    '../../mock-f1-service/build/libs/mock-f1-service.jar',
  ]) {
    const artifact = fileURLToPath(new URL(jar, import.meta.url));
    assert.ok((await stat(artifact)).isFile(), `Expected built service artifact: ${artifact}`);
  }
});

Given('the mock F1 service is running at a configured HTTP endpoint', async function () {
  const endpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  assert.ok(endpoint, 'Mock F1 endpoint is not configured');
  const response = await new MockF1Service(endpoint).checkEndpoint();
  assert.ok(response.status >= 100 && response.status < 600, 'Mock F1 endpoint did not return an HTTP response');
  this.mockServiceUrl = endpoint;
  this.mockProxy = new MockF1Proxy(endpoint);
  this.configuredMockUrl = await this.mockProxy.start();
});

Given('the betting backend database is available', { timeout: 10_000 }, async function () {
  assert.ok(this.backendDatabase, 'Backend database is not configured');
  const identity = await inspectDatabase(this.backendDatabase);
  assert.equal(identity.database, this.backendDatabase.database, 'Connected to the wrong database');
  assert.equal(identity.username, this.backendDatabase.user, 'Connected as the wrong database user');
});

When('an operator starts the betting backend with that endpoint', { timeout: 70_000 }, async function () {
  assert.ok(this.configuredMockUrl, 'Mock F1 endpoint is not configured');
  this.operatorBackendUrl = await this.runtimeSuite.startBackend(this.configuredMockUrl);
});

When('an operator starts only the mock F1 service', { timeout: 70_000 }, async function () {
  this.operatorMock = new SuiteLifecycle();
  this.operatorMockUrl = await this.operatorMock.startJava(
    'mock-f1-service/build/libs/mock-f1-service.jar',
    { MOCK_F1_PORT: '0' },
  );
});

Then('its session collection is available over HTTP', async function () {
  const response = await new MockF1Service(this.operatorMockUrl).sessionCollection();
  assert.equal(response.status, 200, 'Mock session collection must be available over HTTP');
  const body = await response.json();
  assert.ok(Array.isArray(body.data), 'Mock session collection data must be an array');
});

Then('the backend retrieves sessions from the mock service', async function () {
  const priorRequests = this.mockProxy.requests.length;
  const response = await new BettingBackend(this.operatorBackendUrl).sessionCollection();
  assert.equal(response.status, 200, 'Backend event collection must be available over HTTP');
  const backend = await response.json();
  assert.ok(Array.isArray(backend.data), 'Backend event collection data must be an array');
  assert.ok(this.mockProxy.requests.slice(priorRequests).some(
    ({ method, path }) => method === 'GET' && path === '/api/sessions',
  ), 'Backend event request did not retrieve sessions through its configured mock endpoint');

  const mockResponse = await new MockF1Service(this.mockServiceUrl).sessionCollection();
  assert.equal(mockResponse.status, 200, 'Mock session collection must be available over HTTP');
  const mock = await mockResponse.json();
  assert.ok(Array.isArray(mock.data) && mock.data.length > 0, 'Mock must provide at least one session to prove retrieval');
  assert.ok(mock.data.some((session) => session.id != null && session.endTime != null),
    'Mock must provide a session with an id and endTime');
  assert.ok(backend.data.some((event) => mock.data.some((session) =>
    session.id != null && session.endTime != null &&
    event.id === session.id && event.endTime === session.endTime)),
    'Backend must return a session identifier and end time from the configured mock');
});

After({ timeout: 30_000 }, async function () {
  if (this.operatorMock) await this.operatorMock.stop();
  if (this.mockProxy) await this.mockProxy.stop();
});
