import { After, Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { MockF1Service } from '../support/pages/mock-f1-service.js';
import { BettingBackend } from '../support/pages/betting-backend.js';
import { isSessionSettled } from '../support/database.js';
import { OpenF1HttpStub } from '../support/openf1-http-stub.js';

Given('OpenF1 is selected and has a historical race and practice session in Belgium in 2023', { timeout: 90_000 }, async function () {
  const suite = this.runtimeSuite;
  assert.ok(this.isolatedDatabaseScenario && suite?.database && suite.mockUrl,
    'An isolated backend database and suite services are required');

  this.openF1Sessions = [
    {
      session_key: 9101,
      meeting_key: 1200,
      session_name: 'Race',
      session_type: 'Race',
      date_start: '2023-08-27T13:00:00+00:00',
      date_end: '2023-08-27T15:00:00+00:00',
      year: 2023,
      country_name: 'Belgium',
    },
    {
      session_key: 9102,
      meeting_key: 1200,
      session_name: 'Practice 1',
      session_type: 'Practice',
      date_start: '2023-08-25T11:30:00+00:00',
      date_end: '2023-08-25T12:30:00+00:00',
      year: 2023,
      country_name: 'Belgium',
    },
  ];
  this.openF1Stub = new OpenF1HttpStub(this.openF1Sessions);
  const openF1BaseUrl = await this.openF1Stub.start();
  this.openF1BackendUrl = await suite.startBackend(suite.mockUrl, {
    backendEnvironment: {
      F1_SOURCE: 'openf1',
      OPENF1_BASE_URL: openF1BaseUrl,
    },
  });
  process.env.ACCEPTANCE_BACKEND_URL = this.openF1BackendUrl;
});

Given('OpenF1 is selected and rate-limits the session listing', { timeout: 90_000 }, async function () {
  const suite = this.runtimeSuite;
  assert.ok(this.isolatedDatabaseScenario && suite?.database && suite.mockUrl,
    'An isolated backend database and suite services are required');

  this.openF1Stub = new OpenF1HttpStub([], {
    statusCode: 429,
    body: { detail: 'Rate limit exceeded' },
  });
  const openF1BaseUrl = await this.openF1Stub.start();
  this.openF1BackendUrl = await suite.startBackend(suite.mockUrl, {
    backendEnvironment: {
      F1_SOURCE: 'openf1',
      OPENF1_BASE_URL: openF1BaseUrl,
    },
  });
  process.env.ACCEPTANCE_BACKEND_URL = this.openF1BackendUrl;
});

Given('two historical OpenF1 sessions have different participating drivers', { timeout: 90_000 }, async function () {
  const suite = this.runtimeSuite;
  assert.ok(this.isolatedDatabaseScenario && suite?.database && suite.mockUrl,
    'An isolated backend database and suite services are required');

  this.openF1Sessions = [
    {
      session_key: 9201,
      meeting_key: 1300,
      session_name: 'Race',
      session_type: 'Race',
      date_start: '2022-07-10T13:00:00+00:00',
      date_end: '2022-07-10T15:00:00+00:00',
      year: 2022,
      country_name: 'Austria',
    },
    {
      session_key: 9202,
      meeting_key: 1300,
      session_name: 'Qualifying',
      session_type: 'Qualifying',
      date_start: '2022-07-09T14:00:00+00:00',
      date_end: '2022-07-09T15:00:00+00:00',
      year: 2022,
      country_name: 'Austria',
    },
  ];
  this.openF1Stub = new OpenF1HttpStub(this.openF1Sessions, {
    drivers: [
      { session_key: 9201, driver_number: 44, full_name: 'Lewis Hamilton' },
      { session_key: 9201, driver_number: 63, full_name: 'George Russell' },
      { session_key: 9202, driver_number: 1, full_name: 'Max Verstappen' },
      { session_key: 9202, driver_number: 11, full_name: 'Sergio Perez' },
    ],
  });
  const openF1BaseUrl = await this.openF1Stub.start();
  this.openF1BackendUrl = await suite.startBackend(suite.mockUrl, {
    backendEnvironment: {
      F1_SOURCE: 'openf1',
      OPENF1_BASE_URL: openF1BaseUrl,
    },
  });
  process.env.ACCEPTANCE_BACKEND_URL = this.openF1BackendUrl;
});

Given('a historical OpenF1 session has no participating drivers in OpenF1', { timeout: 90_000 }, async function () {
  const suite = this.runtimeSuite;
  assert.ok(this.isolatedDatabaseScenario && suite?.database && suite.mockUrl,
    'An isolated backend database and suite services are required');

  this.openF1Sessions = [{
    session_key: 9301,
    meeting_key: 1400,
    session_name: 'Race',
    session_type: 'Race',
    date_start: '2021-06-20T13:00:00+00:00',
    date_end: '2021-06-20T15:00:00+00:00',
    year: 2021,
    country_name: 'France',
  }];
  this.openF1Stub = new OpenF1HttpStub(this.openF1Sessions, {
    driversStatusCode: 404,
    driversResponseBody: { detail: 'Not Found' },
  });
  const openF1BaseUrl = await this.openF1Stub.start();
  this.openF1BackendUrl = await suite.startBackend(suite.mockUrl, {
    backendEnvironment: {
      F1_SOURCE: 'openf1',
      OPENF1_BASE_URL: openF1BaseUrl,
    },
  });
  process.env.ACCEPTANCE_BACKEND_URL = this.openF1BackendUrl;
});

Given('the driver roster lookup fails for a listed OpenF1 session', { timeout: 90_000 }, async function () {
  const suite = this.runtimeSuite;
  assert.ok(this.isolatedDatabaseScenario && suite?.database && suite.mockUrl,
    'An isolated backend database and suite services are required');

  this.openF1Sessions = [{
    session_key: 9401,
    meeting_key: 1500,
    session_name: 'Race',
    session_type: 'Race',
    date_start: '2020-09-06T13:00:00+00:00',
    date_end: '2020-09-06T15:00:00+00:00',
    year: 2020,
    country_name: 'Italy',
  }];
  this.openF1Stub = new OpenF1HttpStub(this.openF1Sessions, {
    driversStatusCode: 500,
    driversResponseBody: { detail: 'Internal Server Error' },
  });
  const openF1BaseUrl = await this.openF1Stub.start();
  this.openF1BackendUrl = await suite.startBackend(suite.mockUrl, {
    backendEnvironment: {
      F1_SOURCE: 'openf1',
      OPENF1_BASE_URL: openF1BaseUrl,
    },
  });
  process.env.ACCEPTANCE_BACKEND_URL = this.openF1BackendUrl;
});

After(async function () {
  if (this.openF1Stub) await this.openF1Stub.stop();
});

Given('OpenF1 lists a finished session in which driver {int} participated', { timeout: 90_000 }, async function (driverNumber) {
  const suite = this.runtimeSuite;
  assert.ok(this.isolatedDatabaseScenario && this.backendDatabase && suite?.database && suite.mockUrl,
    'An isolated backend database and suite services are required');

  this.openF1Sessions = [{
    session_key: 9501,
    meeting_key: 1600,
    session_name: 'Race',
    session_type: 'Race',
    date_start: '2021-07-18T14:00:00+00:00',
    date_end: '2021-07-18T16:00:00+00:00',
    year: 2021,
    country_name: 'United Kingdom',
  }];
  this.openF1Stub = new OpenF1HttpStub(this.openF1Sessions, {
    drivers: [{ session_key: 9501, driver_number: driverNumber, full_name: 'Lewis Hamilton' }],
  });
  const openF1BaseUrl = await this.openF1Stub.start();
  this.openF1BackendUrl = await suite.startBackend(suite.mockUrl, {
    backendEnvironment: {
      F1_SOURCE: 'openf1',
      OPENF1_BASE_URL: openF1BaseUrl,
    },
  });
  process.env.ACCEPTANCE_BACKEND_URL = this.openF1BackendUrl;

  assert.equal(this.openF1Sessions.length, 1, 'OpenF1 fixture must contain exactly the target session');
  assert.ok(Date.parse(this.openF1Sessions[0].date_end) < Date.now(),
    'OpenF1 fixture session must have finished');
  assert.deepEqual(this.openF1Stub.drivers.map((driver) => [driver.session_key, driver.driver_number]),
    [[9501, driverNumber]], 'OpenF1 fixture must include the winner for the exact target session key');
  this.openF1OutcomeSessionKey = this.openF1Sessions[0].session_key;
  this.outcomeWinnerDriverId = driverNumber;
});

Given('driver 44 participated in a different OpenF1 session from the one being settled', { timeout: 90_000 }, async function () {
  const suite = this.runtimeSuite;
  assert.ok(this.isolatedDatabaseScenario && this.backendDatabase && suite?.database && suite.mockUrl,
    'An isolated backend database and suite services are required');

  const targetSessionKey = 9502;
  const otherSessionKey = 9503;
  this.openF1Sessions = [
    {
      session_key: targetSessionKey,
      meeting_key: 1601,
      session_name: 'Race',
      session_type: 'Race',
      date_start: '2021-07-25T14:00:00+00:00',
      date_end: '2021-07-25T16:00:00+00:00',
      year: 2021,
      country_name: 'Hungary',
    },
    {
      session_key: otherSessionKey,
      meeting_key: 1602,
      session_name: 'Race',
      session_type: 'Race',
      date_start: '2021-07-18T14:00:00+00:00',
      date_end: '2021-07-18T16:00:00+00:00',
      year: 2021,
      country_name: 'United Kingdom',
    },
  ];
  this.openF1Stub = new OpenF1HttpStub(this.openF1Sessions, {
    drivers: [
      { session_key: targetSessionKey, driver_number: 63, full_name: 'George Russell' },
      { session_key: otherSessionKey, driver_number: 44, full_name: 'Lewis Hamilton' },
    ],
  });
  const openF1BaseUrl = await this.openF1Stub.start();
  this.openF1BackendUrl = await suite.startBackend(suite.mockUrl, {
    backendEnvironment: {
      F1_SOURCE: 'openf1',
      OPENF1_BASE_URL: openF1BaseUrl,
    },
  });
  process.env.ACCEPTANCE_BACKEND_URL = this.openF1BackendUrl;

  assert.equal(this.openF1Sessions.length, 2, 'OpenF1 fixture must contain the target and different session');
  assert.ok(this.openF1Sessions.every((session) => Date.parse(session.date_end) < Date.now()),
    'Both OpenF1 fixture sessions must have finished');
  assert.ok(!this.openF1Stub.drivers.some((driver) =>
    driver.session_key === targetSessionKey && driver.driver_number === 44),
  'Driver 44 must not have participated in the target session');
  assert.ok(this.openF1Stub.drivers.some((driver) =>
    driver.session_key === otherSessionKey && driver.driver_number === 44),
  'Driver 44 must have participated in the different session');
  assert.ok(this.openF1Stub.drivers.some((driver) =>
    driver.session_key === targetSessionKey && driver.driver_number !== 44),
  'The target session must have a different participating driver');
  this.openF1OutcomeSessionKey = targetSessionKey;
  this.outcomeWinnerDriverId = 44;
  this.expectedOutcomeStatus = 400;
  this.expectedOutcomeErrorMessage = 'Winner did not participate';
});

Given('a session has not been settled', { timeout: 30_000 }, async function () {
  const endpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  assert.ok(this.isolatedDatabaseScenario && this.backendDatabase && endpoint, 'Isolated suite services are required');
  const sessions = await new MockF1Service(endpoint).allSessions();
  const session = sessions.find((item) => item.id === '101');
  assert.ok(session, 'Mock F1 must provide session 101');
  assert.equal(await isSessionSettled(this.backendDatabase, session.id), false, 'Session must have no persisted outcome');
  this.unsettledSession = session;
});

When("a user lists that session's settlement state", { timeout: 30_000 }, async function () {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  const session = this.unsettledSession ?? this.settledSession;
  assert.ok(endpoint && this.isolatedDatabaseScenario && this.backendDatabase && session, 'Isolated services and fixture session are required');
  const listing = await new BettingBackend(endpoint).findSessionListing(session.id);
  assert.ok(listing, `Backend must list session ${session.id}`);
  this.settlementStateListing = listing;
  this.settlementStateSession = session;
});

async function assertListedSettlementState(expected) {
  const listing = this.settlementStateListing;
  const session = this.settlementStateSession;
  assert.ok(listing && session && this.backendDatabase, 'Listed session and database must be available');
  assert.equal(listing.response.status, 200, 'Session listing must succeed');
  assert.equal(listing.session.id, session.id, 'Listed session must match the fixture');
  assert.equal(await isSessionSettled(this.backendDatabase, session.id), expected, 'Persisted outcome state must match');
  assert.equal(typeof listing.session.settled, 'boolean', 'Listed settled state must be Boolean');
  assert.equal(listing.session.settled, expected, 'Listed settled state must match the persisted outcome');
}

Then('the session is shown as unsettled', { timeout: 10_000 }, async function () {
  await assertListedSettlementState.call(this, false);
});

Then('the session is shown as settled', { timeout: 10_000 }, async function () {
  await assertListedSettlementState.call(this, true);
});

Given('the mock data contains a race in Italy in 2023 and a practice session in Italy in 2023', { timeout: 30_000 }, async function () {
  const endpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  assert.ok(endpoint, 'Mock F1 endpoint is not configured');
  const sessions = await new MockF1Service(endpoint).allSessions();
  const matching = (type) => sessions.find((session) =>
    session.sessionType === type && session.country === 'Italy' && session.year === 2023);
  this.raceSession = matching('race');
  this.practiceSession = matching('practice');
  assert.ok(this.raceSession, 'Mock F1 service must contain a race in Italy in 2023');
  assert.ok(this.practiceSession, 'Mock F1 service must contain a practice session in Italy in 2023');
  assert.ok(this.raceSession.id != null && this.practiceSession.id != null, 'Mock sessions must have identifiers');
  assert.notEqual(this.raceSession.id, this.practiceSession.id, 'Mock race and practice sessions must be distinct');
});

Given('the mock data contains no sessions in Italy in 1900', { timeout: 30_000 }, async function () {
  const endpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  assert.ok(endpoint, 'Mock F1 endpoint is not configured');
  const sessions = await new MockF1Service(endpoint).allSessions();
  for (const session of sessions) {
    assert.ok(typeof session.country === 'string' && session.country.length > 0,
      'Every mock session must have a country to verify the fixture');
    assert.ok(Number.isInteger(session.year), 'Every mock session must have a numeric year to verify the fixture');
  }
  assert.ok(!sessions.some((session) => session.country === 'Italy' && session.year === 1900),
    'Mock F1 service must have no sessions in Italy in 1900');
});

Given('the mock data contains two sessions', { timeout: 30_000 }, async function () {
  const endpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  assert.ok(endpoint, 'Mock F1 endpoint is not configured');
  const sessions = await new MockF1Service(endpoint).allSessions();
  assert.ok(sessions.length >= 2, 'Mock F1 service must contain at least two sessions');
  const selected = sessions.slice(0, 2);
  assert.ok(selected.every((session) => session.id != null && session.id !== ''),
    'Both mock sessions must have identifiers');
  assert.notEqual(selected[0].id, selected[1].id, 'The two mock sessions must have distinct identifiers');
  this.unfilteredSessionIds = selected.map((session) => session.id);
});

Given('a mock session has participating drivers Alice Example numbered 11 and Bob Example numbered 22', { timeout: 30_000 }, async function () {
  const endpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  assert.ok(endpoint, 'Mock F1 endpoint is not configured');
  const sessions = await new MockF1Service(endpoint).allSessions();
  const hasDriver = (session, name, number) => Array.isArray(session.participants) &&
    session.participants.some((driver) => driver.name === name && driver.number === number);
  const session = sessions.find((candidate) =>
    hasDriver(candidate, 'Alice Example', 11) && hasDriver(candidate, 'Bob Example', 22));
  assert.ok(session, 'Mock F1 service must have one session with Alice Example 11 and Bob Example 22 as participants');
  assert.ok(session.id != null && session.id !== '', 'Mock participant session must have an identifier');
  this.participantSession = session;
});

Given('a user received a quote for driver 11 in an unsettled session', { timeout: 30_000 }, async function () {
  const mockEndpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  const backendEndpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(mockEndpoint && backendEndpoint, 'Mock F1 and betting backend endpoints must be configured');
  const sessions = await new MockF1Service(mockEndpoint).allSessions();
  const mockSession = sessions.find((session) =>
    Array.isArray(session.participants) && session.participants.some((driver) => driver.number === 11));
  assert.ok(mockSession?.id != null, 'Mock F1 must provide a session with driver 11');
  const session = await new BettingBackend(backendEndpoint).findSession(mockSession.id);
  assert.ok(session, `Backend did not list mock session ${mockSession.id}`);
  assert.ok(Array.isArray(session.market), 'Listed session must have a driver market');
  const offer = session.market.find((driver) => driver.number === 11);
  assert.ok(offer, 'Listed session must include an offer for driver 11');
  assert.ok(
    (typeof offer.quoteId === 'string' && offer.quoteId.trim().length > 0) ||
    Number.isSafeInteger(offer.quoteId),
    'Driver 11 must have a quote identifier',
  );
  assert.ok(Number.isInteger(offer.odds) && [2, 3, 4].includes(offer.odds), 'Driver 11 must have valid quoted odds');
  assert.equal(session.settled, false, 'Cannot verify unsettled session: backend must expose an authoritative unsettled status');
  this.quoteSession = mockSession;
  this.originalQuote = { sessionId: session.id, driverNumber: 11, quoteId: offer.quoteId, odds: offer.odds };
});

When('a user lists sessions filtered by race, 2023, and Italy', async function () {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(endpoint, 'Betting backend endpoint is not configured');
  this.sessionResponse = await new BettingBackend(endpoint).filteredSessions({
    sessionType: 'race', year: 2023, country: 'Italy',
  });
  assert.equal(this.sessionResponse.status, 200, 'Filtered session request must succeed');
});

When('a user lists sessions filtered by race, 2023, and Belgium', async function () {
  const endpoint = this.openF1BackendUrl;
  assert.ok(endpoint, 'OpenF1 betting backend endpoint is not configured');
  this.sessionResponse = await new BettingBackend(endpoint).filteredSessions({
    sessionType: 'race', year: 2023, country: 'Belgium',
  });
});

When('a user requests an unfiltered OpenF1 listing', async function () {
  const endpoint = this.openF1BackendUrl;
  assert.ok(endpoint, 'OpenF1 betting backend endpoint is not configured');
  this.sessionResponse = await new BettingBackend(endpoint).sessionCollection();
});

When('a user lists both OpenF1 sessions', async function () {
  const endpoint = this.openF1BackendUrl;
  assert.ok(endpoint, 'OpenF1 betting backend endpoint is not configured');
  this.sessionResponse = await new BettingBackend(endpoint).sessionCollection();
});

When('a user lists that OpenF1 session', async function () {
  const endpoint = this.openF1BackendUrl;
  assert.ok(endpoint, 'OpenF1 betting backend endpoint is not configured');
  this.sessionResponse = await new BettingBackend(endpoint).sessionCollection();
});

Then('the OpenF1 markets match each session\'s full-name and driver-number roster', async function () {
  assert.ok(this.sessionResponse, 'OpenF1 session response must be available');
  assert.equal(this.sessionResponse.status, 200, 'OpenF1 session listing must succeed');
  assert.equal(this.sessionResponse.headers.get('content-type'), 'application/json',
    'OpenF1 session listing must return JSON');
  const body = await this.sessionResponse.json();
  this.openF1SessionListingData = body.data;
  assert.ok(Array.isArray(body.data), 'OpenF1 session response data must be an array');

  const expectedRosters = new Map([
    ['openf1-9201', [['Lewis Hamilton', 44], ['George Russell', 63]]],
    ['openf1-9202', [['Max Verstappen', 1], ['Sergio Perez', 11]]],
  ]);
  assert.deepEqual(
    body.data.map((session) => session.id).sort(),
    [...expectedRosters.keys()].sort(),
    'OpenF1 response must contain exactly the two expected session IDs',
  );
  for (const [sessionId, expectedRoster] of expectedRosters) {
    const session = body.data.find((item) => item.id === sessionId);
    assert.ok(session, `OpenF1 response must include session ${sessionId}`);
    assert.ok(Array.isArray(session.market), `Session ${sessionId} must have a market array`);
    const actualRoster = session.market.map((offer) => [offer.name, offer.number])
      .sort(([nameA, numberA], [nameB, numberB]) =>
        nameA.localeCompare(nameB) || numberA - numberB);
    const sortedExpectedRoster = [...expectedRoster]
      .sort(([nameA, numberA], [nameB, numberB]) =>
        nameA.localeCompare(nameB) || numberA - numberB);
    assert.deepEqual(actualRoster, sortedExpectedRoster,
      `Session ${sessionId} market must match only its own full-name and driver-number roster`);
  }
});

Then('its driver market is empty', async function () {
  assert.ok(this.sessionResponse, 'OpenF1 session response must be available');
  assert.equal(this.sessionResponse.status, 200, 'OpenF1 session listing must succeed');
  const body = await this.sessionResponse.json();
  assert.ok(Array.isArray(body.data), 'OpenF1 session response data must be an array');
  const session = body.data.find((item) => item.id === 'openf1-9301');
  assert.ok(session, 'OpenF1 response must include session openf1-9301');
  assert.deepEqual(session.market, [], 'Session openf1-9301 must have an empty market');
});

Then('every OpenF1 driver offer has a quote identifier and odds of {int}, {int}, or {int}', function (firstOdds, secondOdds, thirdOdds) {
  const sessions = this.openF1SessionListingData;
  assert.ok(Array.isArray(sessions), 'OpenF1 session listing data must be available');
  for (const session of sessions) {
    assert.ok(Array.isArray(session.market), `Session ${session.id} must have a market array`);
    for (const offer of session.market) {
      assert.ok(
        (typeof offer.quoteId === 'string' && offer.quoteId.trim().length > 0) ||
        Number.isSafeInteger(offer.quoteId),
        `Driver ${offer.number} in session ${session.id} must have a quote identifier`,
      );
      assert.ok(Number.isInteger(offer.odds) && [firstOdds, secondOdds, thirdOdds].includes(offer.odds),
        `Driver ${offer.number} in session ${session.id} must have integer odds of ${firstOdds}, ${secondOdds}, or ${thirdOdds}`);
    }
  }
});

When('a user lists sessions filtered by Italy and 1900', async function () {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(endpoint, 'Betting backend endpoint is not configured');
  this.sessionResponse = await new BettingBackend(endpoint).filteredSessions({ country: 'Italy', year: 1900 });
  assert.equal(this.sessionResponse.status, 200, 'Filtered session request must succeed');
});

When('a user lists sessions without filters', async function () {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(endpoint, 'Betting backend endpoint is not configured');
  this.sessionResponse = await new BettingBackend(endpoint).sessionCollection();
  assert.equal(this.sessionResponse.status, 200, 'Unfiltered session request must succeed');
});

When('a user lists that session', { timeout: 30_000 }, async function () {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(endpoint, 'Betting backend endpoint is not configured');
  assert.ok(this.participantSession?.id != null, 'Mock participant session is not available');
  this.listedParticipantSession = await new BettingBackend(endpoint).findSession(this.participantSession.id);
  assert.ok(this.listedParticipantSession, `Backend did not list mock session ${this.participantSession.id}`);
});

When('the user lists the session again', { timeout: 30_000 }, async function () {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(endpoint, 'Betting backend endpoint is not configured');
  assert.ok(this.originalQuote?.sessionId != null, 'Original quote session is not available');
  const listing = await new BettingBackend(endpoint).findSessionListing(this.originalQuote.sessionId);
  assert.ok(listing, `Backend did not list quoted session ${this.originalQuote.sessionId} again`);
  this.relistedSessionResponse = listing.response;
  this.relistedSessionBody = listing.body;
  this.relistedQuoteSession = listing.session;
});

Then('the session list is empty', async function () {
  const body = await this.sessionResponse.json();
  assert.ok(Array.isArray(body.data), 'Filtered session response data must be an array');
  assert.equal(body.data.length, 0, 'Filtered session list must be empty');
});

Then('only the OpenF1 race is returned with its stable identifier and end time', async function () {
  assert.equal(this.sessionResponse.status, 200, 'Filtered OpenF1 session request must succeed');
  const body = await this.sessionResponse.json();
  assert.ok(Array.isArray(body.data), 'Filtered OpenF1 session response data must be an array');
  assert.equal(body.data.length, 1, 'Filtered OpenF1 response must contain only the race');
  assert.equal(body.data[0].id, 'openf1-9101', 'OpenF1 race ID must be stable and source-specific');
  assert.equal(body.data[0].endTime, '2023-08-27T15:00:00Z',
    'OpenF1 race end time must be normalized to its expected UTC instant');
});

Then('the listing fails with an upstream error', async function () {
  assert.ok(this.sessionResponse, 'OpenF1 upstream-failure response must be available');
  assert.equal(this.sessionResponse.headers.get('content-type'), 'application/json');
  assert.equal(this.sessionResponse.status, 502, 'OpenF1 upstream failure must map to HTTP 502');
  const body = await this.sessionResponse.json();
  assert.equal(body.data, null, 'Failed OpenF1 listing must not return mock or partial sessions');
  assert.deepEqual(Object.keys(body).sort(), ['data', 'error']);
  assert.deepEqual(body.error, {
    status: 502,
    name: 'UpstreamError',
    message: 'F1 service unavailable',
    details: {},
  });
});

Then('both sessions are returned', async function () {
  assert.ok(Array.isArray(this.unfilteredSessionIds) && this.unfilteredSessionIds.length === 2,
    'Two mock session identifiers must be captured');
  const body = await this.sessionResponse.json();
  assert.ok(Array.isArray(body.data), 'Unfiltered session response data must be an array');
  for (const id of this.unfilteredSessionIds) {
    assert.ok(body.data.some((session) => session.id === id),
      `Unfiltered response must include mock session ${id}`);
  }
});

Then('the race is returned with its identifier and end time', async function () {
  assert.ok(this.raceSession?.id != null, 'Mock race must have an identifier');
  assert.ok(this.raceSession.endTime, 'Mock race must have an end time');
  const body = await this.sessionResponse.json();
  assert.ok(Array.isArray(body.data), 'Filtered session response data must be an array');
  this.listedSessions = body.data;
  const race = this.listedSessions.find((session) => session.id === this.raceSession.id);
  assert.ok(race, 'Filtered response must include the mock race identifier');
  assert.equal(race.endTime, this.raceSession.endTime, 'Race end time must match the mock');
});

Then('the practice session is not returned', function () {
  assert.ok(this.practiceSession?.id != null, 'Mock practice session must have an identifier');
  assert.ok(Array.isArray(this.listedSessions), 'Filtered session response must be available');
  assert.ok(!this.listedSessions.some((session) => session.id === this.practiceSession.id),
    `Filtered response must exclude mock practice session ${this.practiceSession.id}`);
});

Then('its market includes Alice Example numbered 11 and Bob Example numbered 22', function () {
  const market = this.listedParticipantSession?.market;
  assert.ok(Array.isArray(market), 'Listed session must include a driver market array');
  for (const [name, number] of [['Alice Example', 11], ['Bob Example', 22]]) {
    assert.ok(market.some((offer) => offer.name === name && offer.number === number),
      `Driver market must include ${name} numbered ${number}`);
  }
});

Then('each driver offer has a quote identifier and odds of 2, 3, or 4', function () {
  const market = this.listedParticipantSession?.market;
  assert.ok(Array.isArray(market) && market.length > 0, 'Listed session must have a nonempty driver market');
  for (const offer of market) {
    assert.ok(
      (typeof offer.quoteId === 'string' && offer.quoteId.trim().length > 0) ||
      Number.isSafeInteger(offer.quoteId),
      `Driver ${offer.number} must have a quote identifier`,
    );
    assert.ok(Number.isInteger(offer.odds) && [2, 3, 4].includes(offer.odds),
      `Driver ${offer.number} must have integer odds of 2, 3, or 4`);
  }
});

Then('the original quote remains usable for driver 11 in that session until settlement', async function () {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(endpoint, 'Betting backend endpoint is not configured');
  assert.ok(this.originalQuote && this.relistedQuoteSession, 'Original quote and repeated listing are required');
  const { sessionId, driverNumber, quoteId, odds } = this.originalQuote;
  const response = await new BettingBackend(endpoint).placeBet({
    userId: 1, eventId: sessionId, driverId: driverNumber, stake: 1, quoteId,
  });
  assert.ok(response.ok, `Bet using the original quote must succeed (HTTP ${response.status})`);
  const body = await response.json();
  assert.ok(body.data && typeof body.data === 'object', 'Accepted bet response must contain data');
  assert.equal(body.data.userId, 1, 'Accepted bet must belong to the requested user');
  assert.equal(body.data.eventId, sessionId, 'Accepted bet must be bound to the quoted session');
  assert.equal(body.data.driverId, driverNumber, 'Accepted bet must be bound to the quoted driver');
  assert.equal(body.data.quoteId, quoteId, 'Accepted bet must use the original quote');
  assert.equal(body.data.odds, odds, 'Accepted bet must retain the original quoted odds');
});
