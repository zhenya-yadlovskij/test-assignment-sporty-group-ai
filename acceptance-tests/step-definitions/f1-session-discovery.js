import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { MockF1Service } from '../support/pages/mock-f1-service.js';
import { BettingBackend } from '../support/pages/betting-backend.js';
import { isSessionSettled } from '../support/database.js';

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
