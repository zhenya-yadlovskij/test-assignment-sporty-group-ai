import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { BettingBackend } from '../support/pages/betting-backend.js';
import { MockF1Service } from '../support/pages/mock-f1-service.js';
import { readSettlementState } from '../support/database.js';
import { captureValidQuote } from './single-bet-placement.js';

Given('the betting backend has an available mock F1 service', { timeout: 30_000 }, async function () {
  const mockEndpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  const backendEndpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(mockEndpoint && backendEndpoint, 'Mock F1 and betting backend endpoints must be configured');
  const sessions = await new MockF1Service(mockEndpoint).allSessions();
  const session = sessions.find((item) => typeof item.id === 'string' && item.id.length > 0);
  assert.ok(session, 'Available mock F1 service must provide a session with an identifier');
  const listed = await new BettingBackend(backendEndpoint).findSession(session.id);
  assert.ok(listed, `Betting backend must be able to list mock session ${session.id}`);
});

Given('the mock service has 3 race sessions in Italy in 2023', { timeout: 30_000 }, async function () {
  const endpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  assert.ok(endpoint, 'Mock F1 endpoint is not configured');
  const sessions = await new MockF1Service(endpoint).allSessions();
  for (const session of sessions) {
    assert.ok(typeof session.sessionType === 'string' && typeof session.country === 'string' &&
      Number.isInteger(session.year), 'Each mock session must have filterable type, country, and year');
  }
  const matching = sessions.filter((session) =>
    session.sessionType === 'race' && session.country === 'Italy' && session.year === 2023);
  assert.equal(matching.length, 3, 'Mock F1 must provide exactly three races in Italy in 2023');
  assert.ok(matching.every((session) => typeof session.id === 'string' && session.id.trim()),
    'Matching sessions must have identifiers');
  assert.equal(new Set(matching.map((session) => session.id)).size, 3, 'Matching sessions must be distinct');
  this.matchingMockSessions = matching;
});

Given('the mock F1 service has 3 sessions', { timeout: 30_000 }, async function () {
  const endpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  assert.ok(this.isolatedDatabaseScenario && endpoint, 'Isolated suite mock service is required');
  const sessions = await new MockF1Service(endpoint).allSessions();
  assert.equal(sessions.length, 3, 'Mock F1 service must have exactly three sessions');
  assert.ok(sessions.every((session) => typeof session.id === 'string' && session.id.trim()),
    'Mock sessions must have identifiers');
  assert.equal(new Set(sessions.map((session) => session.id)).size, 3, 'Mock sessions must be distinct');
  this.mockPaginationSessions = sessions;
});

When('a client requests the event collection', { timeout: 15_000 }, async function () {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(endpoint, 'Betting backend endpoint is not configured');
  this.eventCollectionResponse = await new BettingBackend(endpoint).sessionCollection();
});

When('a client requests its session collection with page {int} and page size {int}',
  { timeout: 15_000 }, async function (page, pageSize) {
    const endpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
    assert.ok(this.isolatedDatabaseScenario && endpoint && this.mockPaginationSessions,
      'Isolated mock service and verified fixture are required');
    this.eventCollectionResponse = await new MockF1Service(endpoint).sessionCollection(page, pageSize);
  });

When('a client requests mock sessions using the race, Italy, and 2023 equality filters with page 2 and page size 2',
  { timeout: 15_000 }, async function () {
    const endpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
    assert.ok(endpoint && this.matchingMockSessions, 'Mock endpoint and verified filter fixtures are required');
    this.eventCollectionResponse = await new MockF1Service(endpoint).filteredSessions({
      sessionType: 'race', country: 'Italy', year: 2023, page: 2, pageSize: 2,
    });
  });

When('a client requests the backend event collection with page zero', { timeout: 15_000 }, async function () {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(endpoint, 'Betting backend endpoint is not configured');
  this.eventCollectionResponse = await new BettingBackend(endpoint).sessionCollection(0);
});

When('a client requests the mock session collection with page zero', { timeout: 15_000 }, async function () {
  const endpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  assert.ok(endpoint, 'Mock F1 endpoint is not configured');
  this.eventCollectionResponse = await new MockF1Service(endpoint).sessionCollection(0);
});

When('a client requests events using the race, Italy, and 2023 equality filters with page 2 and page size 2',
  { timeout: 15_000 }, async function () {
    const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
    assert.ok(endpoint, 'Betting backend endpoint is not configured');
    this.eventCollectionResponse = await new BettingBackend(endpoint).filteredSessions({
      sessionType: 'race', country: 'Italy', year: 2023, page: 2, pageSize: 2,
    });
  });

When('a client submits a bet for user ID {int}', { timeout: 30_000 }, async function (userId) {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(endpoint && this.isolatedDatabaseScenario && this.backendDatabase,
    'Isolated backend services are required');
  assert.equal(this.unknownUserId, userId, 'The submitted user must be the verified unknown user');
  const quote = await captureValidQuote.call(this);
  this.betBeforeState = await readSettlementState(this.backendDatabase);
  assert.ok(!this.betBeforeState.users.some((user) => String(user.id) === String(userId)),
    'The requested user must remain unregistered');
  this.betRequest = {
    userId, eventId: quote.sessionId, driverId: quote.driverNumber, stake: 10, quoteId: quote.quoteId,
  };
  this.betResponse = await new BettingBackend(endpoint).placeBet(this.betRequest);
});

Then('data contains {int} sessions', { timeout: 10_000 }, async function (count) {
  assert.ok(this.eventCollectionResponse && this.mockPaginationSessions, 'Mock response and fixture must be available');
  assert.equal(this.eventCollectionResponse.status, 200, 'Mock session collection request must succeed');
  assert.equal(this.eventCollectionResponse.headers.get('content-type'), 'application/json');
  const body = await this.eventCollectionResponse.clone().json();
  assert.ok(Array.isArray(body.data), 'Mock session collection data must be an array');
  assert.equal(body.data.length, count, `Mock page must contain exactly ${count} sessions`);
  const ids = body.data.map((session) => session.id);
  assert.equal(new Set(ids).size, count, 'Mock page sessions must be distinct');
  for (const session of body.data) {
    const fixture = this.mockPaginationSessions.find((item) => item.id === session.id);
    assert.ok(fixture, 'Returned session must belong to the verified mock fixture');
    assert.deepEqual(session, fixture, 'Returned session must match the mock fixture');
  }
});

Then('data contains the remaining matching session', { timeout: 15_000 }, async function () {
  const response = this.eventCollectionResponse;
  assert.ok(response && this.matchingMockSessions && process.env.ACCEPTANCE_BACKEND_URL,
    'Filtered response and matching mock sessions are required');
  assert.equal(response.status, 200, 'Filtered event request must succeed');
  const body = await response.clone().json();
  assert.ok(Array.isArray(body.data), 'Filtered event data must be an array');
  assert.equal(body.data.length, 1, 'Second page must contain exactly one event');

  const firstResponse = await new BettingBackend(process.env.ACCEPTANCE_BACKEND_URL).filteredSessions({
    sessionType: 'race', country: 'Italy', year: 2023, page: 1, pageSize: 2,
  });
  assert.equal(firstResponse.status, 200, 'First filtered page request must succeed');
  const first = await firstResponse.json();
  assert.ok(Array.isArray(first.data), 'First page data must be an array');
  assert.equal(first.data.length, 2, 'First page must contain exactly two events');
  const expectedIds = this.matchingMockSessions.map((session) => session.id).sort();
  const actualIds = [...first.data, ...body.data].map((session) => session.id);
  assert.equal(new Set(actualIds).size, 3, 'Filtered pages must contain distinct events');
  assert.deepEqual(actualIds.sort(), expectedIds, 'Both pages must contain exactly the matching mock sessions');
  const actual = body.data[0];
  assert.equal(actual.sessionType, 'race', 'Remaining event must be a race');
  assert.equal(actual.country, 'Italy', 'Remaining event must be in Italy');
  assert.equal(actual.year, 2023, 'Remaining event must be in 2023');
});

Then('the mock returns the remaining filtered session and captured pagination', { timeout: 10_000 }, async function () {
  assert.ok(this.eventCollectionResponse && this.matchingMockSessions, 'Mock filter response and fixtures are required');
  const response = this.eventCollectionResponse;
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/json');
  const body = await response.json();
  assert.deepEqual(Object.keys(body).sort(), ['data', 'meta']);
  assert.equal(body.data.length, 1, 'Second filtered page must contain the remaining event');
  assert.deepEqual(body.meta?.pagination, { page: 2, pageSize: 2, pageCount: 2, total: 3 });
  assert.deepEqual(body.data[0], this.matchingMockSessions.find((session) =>
    session.id === body.data[0].id), 'Mock response must preserve the matching session wire fields');
  assert.equal(body.data[0].sessionType, 'race');
  assert.equal(body.data[0].country, 'Italy');
  assert.equal(body.data[0].year, 2023);
});

Then('the response matches the captured collection-validation envelope', { timeout: 10_000 }, async function () {
  assert.ok(this.eventCollectionResponse, 'Collection validation response must be available');
  assert.equal(this.eventCollectionResponse.status, 400);
  assert.equal(this.eventCollectionResponse.headers.get('content-type'), 'application/json');
  assert.deepEqual(await this.eventCollectionResponse.json(), {
    data: null,
    error: {
      status: 400,
      name: 'ValidationError',
      message: 'Invalid collection parameter',
      details: {},
    },
  });
});

Then('meta reports page {int}, page size {int}, page count {int}, and total {int}',
  { timeout: 10_000 }, async function (page, pageSize, pageCount, total) {
    assert.ok(this.eventCollectionResponse, 'Event collection response must be available');
    assert.equal(this.eventCollectionResponse.status, 200);
    assert.equal(this.eventCollectionResponse.headers.get('content-type'), 'application/json');
    const body = await this.eventCollectionResponse.clone().json();
    const pagination = body.meta?.pagination;
    assert.ok(pagination && typeof pagination === 'object' && !Array.isArray(pagination),
      'Event collection must include meta.pagination');
    assert.equal(pagination.page, page, 'Reported page must match');
    assert.equal(pagination.pageSize, pageSize, 'Reported page size must match');
    assert.equal(pagination.pageCount, pageCount, 'Reported page count must match');
    assert.equal(pagination.total, total, 'Reported total must match');
  });

Then('the response contains an array in data and pagination information in meta', { timeout: 10_000 }, async function () {
  const response = this.eventCollectionResponse;
  assert.ok(response, 'Event collection response must be available');
  assert.equal(response.status, 200, 'Event collection request must succeed');
  assert.equal(response.headers.get('content-type'), 'application/json');
  const body = await response.json();
  assert.ok(Array.isArray(body.data), 'Event collection data must be an array');
  const pagination = body.meta?.pagination;
  assert.ok(pagination && typeof pagination === 'object' && !Array.isArray(pagination),
    'Event collection must include meta.pagination');
  assert.equal(pagination.page, 1, 'Default page must be 1');
  assert.equal(pagination.pageSize, 25, 'Default page size must be 25');
  assert.ok(Number.isInteger(pagination.total) && pagination.total >= 0, 'Total must be a nonnegative integer');
  assert.equal(pagination.pageCount, Math.ceil(pagination.total / pagination.pageSize), 'Page count must match total and page size');
  assert.equal(body.data.length, Math.min(pagination.total, pagination.pageSize), 'First page must contain the expected number of events');
});

Then('the request is rejected with data set to null', { timeout: 10_000 }, async function () {
  assert.ok(this.betResponse && this.betBeforeState && this.backendDatabase, 'Bet response and pre-request state are required');
  assert.ok(this.betResponse.status >= 400 && this.betResponse.status < 500,
    `Unknown-user bet must be rejected with a client error (HTTP ${this.betResponse.status})`);
  const body = await this.betResponse.clone().json();
  assert.equal(body.data, null, 'Rejected bet response data must be null');
  assert.deepEqual(await readSettlementState(this.backendDatabase), this.betBeforeState,
    'Rejected bet must not change users, bets, or outcomes');
});

Then('the error contains status, name, message, and details', { timeout: 10_000 }, async function () {
  assert.ok(this.betResponse, 'Bet response must be available');
  assert.equal(this.betResponse.headers.get('content-type'), 'application/json');
  const body = await this.betResponse.clone().json();
  const error = body.error;
  assert.ok(error && typeof error === 'object' && !Array.isArray(error), 'Error must be an object');
  assert.equal(error.status, this.betResponse.status, 'Error status must match the HTTP status');
  assert.ok(typeof error.name === 'string' && error.name.trim(), 'Error name must be a nonempty string');
  assert.ok(typeof error.message === 'string' && error.message.trim(), 'Error message must be a nonempty string');
  assert.ok(error.details && typeof error.details === 'object' && !Array.isArray(error.details),
    'Error details must be an object');
});
