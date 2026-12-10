import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { isSessionSettled, readBet, readBetIds, readMarketQuote, readSeededUser } from '../support/database.js';
import { MockF1Service } from '../support/pages/mock-f1-service.js';
import { BettingBackend } from '../support/pages/betting-backend.js';
import { isYesterdayUtc } from '../support/utc-dates.js';

Given('a seeded user has an initial balance of EUR 100', { timeout: 10_000 }, async function () {
  assert.ok(this.backendDatabase, 'Backend database is not configured');
  const user = await readSeededUser(this.backendDatabase, 1);
  assert.ok(user, 'Seeded user ID 1 must exist');
  assert.equal(BigInt(user.balance_cents), 10_000n, 'Seeded user must have an initial EUR 100 balance');
  this.userId = 1;
});

Given('a user has a balance of EUR 100', { timeout: 10_000 }, async function () {
  assert.ok(this.isolatedDatabaseScenario && this.backendDatabase, 'An isolated backend database is required');
  const user = await readSeededUser(this.backendDatabase, 1);
  assert.ok(user, 'Seeded user ID 1 must exist');
  assert.equal(BigInt(user.balance_cents), 10_000n, 'User must have a EUR 100 balance');
  this.userId = 1;
  this.balanceBeforeCents = BigInt(user.balance_cents);
});

async function captureQuoteQ(expectedOdds) {
  const mockEndpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  const backendEndpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(mockEndpoint && backendEndpoint && this.backendDatabase, 'Suite services must be configured');
  const sessions = await new MockF1Service(mockEndpoint).allSessions();
  const mockSession = sessions.find((candidate) => String(candidate.id) === '101');
  assert.ok(mockSession, 'Mock F1 service must provide session 101');
  assert.ok(Array.isArray(mockSession.participants) && mockSession.participants.some((driver) => driver.number === 11),
    'Mock session 101 must contain driver 11');
  const session = await new BettingBackend(backendEndpoint).findSession(mockSession.id);
  assert.ok(session, 'Backend must list mock session 101');
  assert.equal(session.settled, false, 'Quoted session must be unsettled');
  assert.ok(Array.isArray(session.market), 'Listed session must have a driver market');
  const offer = session.market.find((driver) => driver.number === 11);
  assert.ok(offer, 'Session 101 must offer driver 11');
  assert.ok(typeof offer.quoteId === 'string' && offer.quoteId.trim(), 'Quote Q must have an identifier');
  assert.ok(Number.isInteger(offer.odds) && [2, 3, 4].includes(offer.odds), 'Quote Q must have valid integer odds');
  if (expectedOdds !== undefined) assert.equal(offer.odds, expectedOdds, `Quote Q must offer odds of ${expectedOdds}`);
  const persisted = await readMarketQuote(this.backendDatabase, offer.quoteId);
  assert.ok(persisted, 'Quote Q must be persisted');
  assert.equal(persisted.event_id, String(mockSession.id), 'Quote Q must be bound to session 101');
  assert.equal(persisted.driver_number, 11, 'Quote Q must be bound to driver 11');
  assert.equal(persisted.odds, offer.odds, 'Persisted quote Q must retain the listed odds');
  this.quoteQSession = mockSession;
  this.quoteQ = { sessionId: session.id, driverNumber: offer.number, quoteId: offer.quoteId, odds: offer.odds };
  this.validQuote = this.quoteQ;
}

Given('quote Q offers odds of 3 for driver 11 in session 101', { timeout: 30_000 }, async function () {
  await captureQuoteQ.call(this, 3);
});

Given('quote Q is for driver 11 in session 101', { timeout: 30_000 }, async function () {
  await captureQuoteQ.call(this);
});

Given('user ID {int} is not registered', { timeout: 10_000 }, async function (userId) {
  assert.ok(this.isolatedDatabaseScenario && this.backendDatabase, 'An isolated backend database is required');
  const user = await readSeededUser(this.backendDatabase, userId);
  assert.equal(user, undefined, `User ID ${userId} must not be registered`);
  this.userId = userId;
  this.unknownUserId = userId;
});

export async function captureValidQuote(sessionId) {
  const mockEndpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  const backendEndpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(mockEndpoint && backendEndpoint && this.backendDatabase, 'Suite services must be configured');
  const sessions = await new MockF1Service(mockEndpoint).allSessions();
  const mockSession = sessions.find((session) =>
    (sessionId === undefined || session.id === sessionId) &&
    Array.isArray(session.participants) && session.participants.some((driver) => driver.number === 11));
  assert.ok(mockSession?.id != null, 'Mock F1 must provide a session with driver 11');
  const session = await new BettingBackend(backendEndpoint).findSession(mockSession.id);
  assert.ok(session, `Backend did not list mock session ${mockSession.id}`);
  assert.equal(session.settled, false, 'Quoted session must be unsettled');
  assert.ok(Array.isArray(session.market), 'Listed session must have a driver market');
  const offer = session.market.find((driver) => driver.number === 11);
  assert.ok(offer, 'Listed session must offer driver 11');
  assert.ok(typeof offer.quoteId === 'string' && offer.quoteId.trim(), 'Driver 11 must have a quote identifier');
  assert.ok(Number.isInteger(offer.odds) && [2, 3, 4].includes(offer.odds), 'Driver 11 must have valid quoted odds');
  const persisted = await readMarketQuote(this.backendDatabase, offer.quoteId);
  assert.ok(persisted, 'The listed quote must be persisted');
  assert.equal(persisted.event_id, session.id, 'Quote must be bound to the listed session');
  assert.equal(persisted.driver_number, offer.number, 'Quote must be bound to driver 11');
  assert.equal(persisted.odds, offer.odds, 'Persisted odds must match the listed quote');
  this.validQuote = { sessionId: session.id, driverNumber: offer.number, quoteId: offer.quoteId, odds: offer.odds };
  return this.validQuote;
}

Given('a valid quote exists for an unsettled session', { timeout: 30_000 }, async function () {
  await captureValidQuote.call(this);
});

Given('a user has a balance of EUR 100 and a valid quote', { timeout: 30_000 }, async function () {
  assert.ok(this.isolatedDatabaseScenario && this.backendDatabase, 'An isolated backend database is required');
  const user = await readSeededUser(this.backendDatabase, 1);
  assert.ok(user, 'Seeded user ID 1 must exist');
  assert.equal(BigInt(user.balance_cents), 10_000n, 'User must have a EUR 100 balance');
  this.userId = 1;
  await captureValidQuote.call(this);
  this.balanceBeforeCents = BigInt(user.balance_cents);
  this.betIdsBefore = await readBetIds(this.backendDatabase);
});

Given('a user has a balance of EUR 100 and valid quotes', { timeout: 30_000 }, async function () {
  assert.ok(this.isolatedDatabaseScenario && this.backendDatabase, 'An isolated backend database is required');
  const user = await readSeededUser(this.backendDatabase, 1);
  assert.ok(user, 'Seeded user ID 1 must exist');
  assert.equal(BigInt(user.balance_cents), 10_000n, 'User must have a EUR 100 balance');
  this.userId = 1;
  const mockEndpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  assert.ok(mockEndpoint, 'Mock F1 endpoint is not configured');
  const sessions = await new MockF1Service(mockEndpoint).allSessions();
  const sessionIds = [...new Set(sessions.filter((session) =>
    session.id != null && Array.isArray(session.participants) &&
    session.participants.some((driver) => driver.number === 11)).map((session) => session.id))];
  assert.ok(sessionIds.length >= 2, 'Mock F1 must provide two distinct sessions with driver 11');
  this.concurrentQuotes = [];
  for (const sessionId of sessionIds.slice(0, 2)) {
    this.concurrentQuotes.push(await captureValidQuote.call(this, sessionId));
  }
  assert.notEqual(this.concurrentQuotes[0].quoteId, this.concurrentQuotes[1].quoteId, 'Concurrent quotes must be distinct');
  this.balanceBeforeCents = BigInt(user.balance_cents);
  this.betIdsBefore = await readBetIds(this.backendDatabase);
});

async function captureUnsettledPastSession() {
  assert.ok(this.isolatedDatabaseScenario && this.refreshPastSessionServices, 'Isolated past-session services are required');
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const mockEndpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
    const backendEndpoint = process.env.ACCEPTANCE_BACKEND_URL;
    assert.ok(mockEndpoint && backendEndpoint, 'Isolated suite services must be configured');
    const sessions = await new MockF1Service(mockEndpoint).allSessions();
    const candidates = sessions.filter((session) =>
      typeof session.id === 'string' && session.id.startsWith('acceptance-yesterday-') &&
      isYesterdayUtc(session.endTime) &&
      Array.isArray(session.participants) && session.participants.some((driver) => driver.number === 11));
    if (candidates.length === 0) {
      const staleFixture = sessions.find((session) =>
        typeof session.id === 'string' && session.id.startsWith('acceptance-yesterday-') &&
        Number.isFinite(Date.parse(session.endTime)) && !isYesterdayUtc(session.endTime));
      if (staleFixture && attempt < 2) {
        await this.refreshPastSessionServices();
        continue;
      }
      assert.fail('Mock F1 must provide a session with driver 11 that ended yesterday (UTC)');
    }
    const backend = new BettingBackend(backendEndpoint);
    for (const candidate of candidates) {
      const session = await backend.findSession(candidate.id);
      assert.ok(session, `Backend did not list mock session ${candidate.id}`);
      assert.equal(typeof session.settled, 'boolean', 'Backend must expose authoritative settlement status');
      if (!session.settled && isYesterdayUtc(candidate.endTime)) return candidate;
    }
    if (candidates.some((candidate) => !isYesterdayUtc(candidate.endTime)) && attempt < 2) {
      await this.refreshPastSessionServices();
      continue;
    }
    assert.fail('At least one mock session ended yesterday (UTC) must be unsettled');
  }
  throw new Error('Could not obtain a current yesterday fixture after restarting isolated services');
}

Given('a session ended yesterday and has not been settled', { timeout: 300_000 }, async function () {
  this.pastSession = await captureUnsettledPastSession.call(this);
});

Given('a user has sufficient balance and a valid quote for that session', { timeout: 300_000 }, async function () {
  assert.ok(this.isolatedDatabaseScenario && this.backendDatabase && this.pastSession?.id != null,
    'An isolated database and past session are required');
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (!isYesterdayUtc(this.pastSession.endTime)) {
      await this.refreshPastSessionServices();
      this.pastSession = await captureUnsettledPastSession.call(this);
    }
    const user = await readSeededUser(this.backendDatabase, 1);
    assert.ok(user, 'Seeded user ID 1 must exist');
    assert.ok(BigInt(user.balance_cents) >= 1_000n, 'User must have sufficient balance for a EUR 10 bet');
    this.userId = 1;
    await captureValidQuote.call(this, this.pastSession.id);
    this.balanceBeforeCents = BigInt(user.balance_cents);
    this.betIdsBefore = await readBetIds(this.backendDatabase);
    if (!isYesterdayUtc(this.pastSession.endTime)) continue;
    return;
  }
  throw new Error('Yesterday fixture became stale during quote setup after repeated retries');
});

Given('a session has been settled', { timeout: 30_000 }, async function () {
  const mockEndpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  const backendEndpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(this.isolatedDatabaseScenario && this.backendDatabase && mockEndpoint && backendEndpoint,
    'Isolated suite services must be configured');
  const sessions = await new MockF1Service(mockEndpoint).allSessions();
  const mockSession = sessions.find((session) =>
    session.id != null && Number.isFinite(Date.parse(session.endTime)) && Date.parse(session.endTime) < Date.now() &&
    Array.isArray(session.participants) && session.participants.some((driver) => driver.number === 11));
  assert.ok(mockSession, 'Mock F1 must provide a finished session with driver 11');
  await captureValidQuote.call(this, mockSession.id);
  const response = await new BettingBackend(backendEndpoint).submitOutcome(mockSession.id, 11);
  assert.ok(response.ok, `Submitting a real session outcome must succeed (HTTP ${response.status})`);
  assert.equal(await isSessionSettled(this.backendDatabase, mockSession.id), true,
    'Successful outcome must settle the session');
  this.settledSession = mockSession;
});

Given('a user has a quote for that session', { timeout: 10_000 }, async function () {
  assert.ok(this.settledSession && this.validQuote && this.backendDatabase, 'Settled session and prior quote are required');
  assert.equal(this.validQuote.sessionId, this.settledSession.id, 'Prior quote must belong to the settled session');
  assert.equal(await isSessionSettled(this.backendDatabase, this.settledSession.id), true, 'Session must be settled');
  const persisted = await readMarketQuote(this.backendDatabase, this.validQuote.quoteId);
  assert.ok(persisted, 'Previously issued quote must remain persisted');
  assert.equal(persisted.event_id, this.settledSession.id, 'Quote must be bound to the settled session');
  assert.equal(persisted.driver_number, this.validQuote.driverNumber, 'Quote must be bound to the original driver');
  assert.equal(persisted.odds, this.validQuote.odds, 'Quote must retain its originally issued odds');
  const user = await readSeededUser(this.backendDatabase, 1);
  assert.ok(user && BigInt(user.balance_cents) >= 1_000n, 'Seeded user must have funds for a EUR 10 bet');
  this.userId = 1;
  this.balanceBeforeCents = BigInt(user.balance_cents);
  this.betIdsBefore = await readBetIds(this.backendDatabase);
});

When('the user places a EUR 10 bet using that quote', async function () {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(endpoint && this.userId != null && this.validQuote, 'User, quote, and backend must be available');
  const { sessionId, driverNumber, quoteId } = this.validQuote;
  this.betRequest = {
    userId: this.userId, eventId: sessionId, driverId: driverNumber, stake: 10, quoteId,
  };
  this.expectedBetOdds = this.validQuote.odds;
  this.betResponse = await new BettingBackend(endpoint).placeBet(this.betRequest);
});

When('the user places a EUR {int} bet using the quote', { timeout: 15_000 }, async function (stake) {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(endpoint && this.backendDatabase && this.userId != null && this.validQuote,
    'User, quote, database, and backend must be available');
  if (this.pastSession) {
    assert.ok(isYesterdayUtc(this.pastSession.endTime), 'Past-session fixture became stale before the bet request');
    assert.equal(this.validQuote.sessionId, this.pastSession.id, 'Bet must use the quote for the past session');
  }
  const user = await readSeededUser(this.backendDatabase, this.userId);
  assert.ok(user, 'Betting user must exist');
  this.balanceBeforeCents = BigInt(user.balance_cents);
  this.betIdsBefore = await readBetIds(this.backendDatabase);
  const { sessionId, driverNumber, quoteId, odds } = this.validQuote;
  this.betRequest = { userId: this.userId, eventId: sessionId, driverId: driverNumber, stake, quoteId };
  this.expectedBetOdds = odds;
  this.betResponse = await new BettingBackend(endpoint).placeBet(this.betRequest);
});

When('the user places a EUR {float} bet on driver {int} in session {int} using quote Q', { timeout: 15_000 },
  async function (stake, driverNumber, sessionId) {
    const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
    assert.ok(endpoint && this.userId != null && this.quoteQ && this.backendDatabase, 'User, quote Q, database, and backend must be available');
    if (String(sessionId) === String(this.quoteQ.sessionId) && driverNumber !== this.quoteQ.driverNumber) {
      assert.ok(Array.isArray(this.quoteQSession?.participants) &&
        this.quoteQSession.participants.some((driver) => driver.number === driverNumber),
      `Driver ${driverNumber} must participate in session ${sessionId} to isolate a quote mismatch`);
    }
    const user = await readSeededUser(this.backendDatabase, this.userId);
    assert.ok(user, 'Betting user must exist');
    this.balanceBeforeCents = BigInt(user.balance_cents);
    this.betIdsBefore = await readBetIds(this.backendDatabase);
    this.betRequest = {
      userId: this.userId, eventId: String(sessionId), driverId: driverNumber, stake, quoteId: this.quoteQ.quoteId,
    };
    this.expectedBetOdds = this.quoteQ.odds;
    this.betResponse = await new BettingBackend(endpoint).placeBet(this.betRequest);
  });

When('user ID {int} places a EUR 10 bet using that quote', { timeout: 10_000 }, async function (userId) {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(endpoint && this.backendDatabase && this.validQuote, 'Quote, database, and backend must be available');
  assert.equal(userId, this.unknownUserId, 'Bet must use the previously checked unknown user');
  this.betIdsBefore = await readBetIds(this.backendDatabase);
  const { sessionId, driverNumber, quoteId } = this.validQuote;
  this.betRequest = { userId, eventId: sessionId, driverId: driverNumber, stake: 10, quoteId };
  this.betResponse = await new BettingBackend(endpoint).placeBet(this.betRequest);
});

When('the user attempts to bet EUR 0, EUR -1, EUR 1.001, or EUR 100.01', { timeout: 30_000 }, async function () {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(endpoint && this.userId != null && this.validQuote, 'User, quote, and backend must be available');
  assert.ok(this.balanceBeforeCents != null && Array.isArray(this.betIdsBefore), 'Pre-request state must be available');
  const { sessionId, driverNumber, quoteId } = this.validQuote;
  const backend = new BettingBackend(endpoint);
  this.invalidStakeAttempts = [];
  for (const stakeText of ['0', '-1', '1.001', '100.01']) {
    const stake = Number(stakeText);
    assert.equal(JSON.stringify(stake), stakeText, `Stake ${stakeText} must retain its exact JSON representation`);
    const request = { userId: this.userId, eventId: sessionId, driverId: driverNumber, stake, quoteId };
    const response = await backend.placeBet(request);
    const betIdsAfter = await readBetIds(this.backendDatabase);
    const user = await readSeededUser(this.backendDatabase, this.userId);
    const balanceAfterCents = user ? BigInt(user.balance_cents) : null;
    this.invalidStakeAttempts.push({ stakeText, request, response, betIdsAfter, balanceAfterCents });
  }
});

When('two EUR {int} bets are placed concurrently by that user', { timeout: 30_000 }, async function (stake) {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(endpoint && this.backendDatabase && this.userId != null, 'User, database, and backend must be available');
  assert.ok(Array.isArray(this.concurrentQuotes) && this.concurrentQuotes.length === 2, 'Two quotes must be available');
  assert.notEqual(this.concurrentQuotes[0].sessionId, this.concurrentQuotes[1].sessionId,
    'Concurrent bets must use different sessions');
  assert.notEqual(this.concurrentQuotes[0].quoteId, this.concurrentQuotes[1].quoteId,
    'Concurrent bets must use different quotes');
  assert.ok(this.balanceBeforeCents != null && Array.isArray(this.betIdsBefore), 'Pre-request state must be available');
  const user = await readSeededUser(this.backendDatabase, this.userId);
  assert.ok(user, 'Betting user must exist');
  assert.equal(BigInt(user.balance_cents), this.balanceBeforeCents, 'Balance must match the pre-request snapshot');
  assert.deepEqual(await readBetIds(this.backendDatabase), this.betIdsBefore, 'Bet IDs must match the pre-request snapshot');

  this.concurrentBetRequests = this.concurrentQuotes.map((quote) => ({
    userId: this.userId, eventId: quote.sessionId, driverId: quote.driverNumber, stake, quoteId: quote.quoteId,
  }));
  const backend = new BettingBackend(endpoint);
  const pending = this.concurrentBetRequests.map((request) => backend.placeBet(request));
  const results = await Promise.allSettled(pending);
  const failures = results.filter((result) => result.status === 'rejected').map((result) => result.reason);
  if (failures.length) throw new AggregateError(failures, 'Concurrent bet requests failed');
  this.concurrentBetResponses = results.map((result) => result.value);
  const userAfter = await readSeededUser(this.backendDatabase, this.userId);
  assert.ok(userAfter, 'Betting user must still exist');
  this.balanceAfterCents = BigInt(userAfter.balance_cents);
  this.betIdsAfter = await readBetIds(this.backendDatabase);
});

async function verifyAcceptedBet() {
  assert.ok(this.betResponse && this.betRequest && this.backendDatabase, 'Bet response and request must be available');
  assert.equal(this.betResponse.status, 200, 'Accepted bet must retain HTTP 200');
  assert.equal(this.betResponse.headers.get('content-type'), 'application/json');
  const body = await this.betResponse.json();
  assert.deepEqual(Object.keys(body).sort(), ['data', 'meta'], 'Accepted bet must use the data/meta wire envelope');
  assert.deepEqual(body.meta, {}, 'Accepted bet response must retain an empty metadata object');
  const bet = body.data;
  assert.ok(bet && typeof bet === 'object' && !Array.isArray(bet), 'Accepted bet response must contain data');
  assert.ok(typeof bet.id === 'string' && bet.id.trim(), 'Accepted bet must have an identifier');
  assert.equal(bet.userId, this.betRequest.userId, 'Accepted bet must belong to the requested user');
  assert.equal(bet.eventId, this.betRequest.eventId, 'Accepted bet must belong to the requested session');
  assert.equal(bet.driverId, this.betRequest.driverId, 'Accepted bet must belong to the requested driver');
  assert.equal(bet.quoteId, this.betRequest.quoteId, 'Accepted bet must use the requested quote');
  assert.equal(bet.odds, this.expectedBetOdds, 'Accepted bet must retain the quoted odds');

  const persisted = await readBet(this.backendDatabase, bet.id);
  assert.ok(persisted, 'Accepted bet must be persisted');
  assert.equal(String(persisted.user_id), String(this.betRequest.userId), 'Persisted bet must belong to the requested user');
  assert.equal(persisted.event_id, this.betRequest.eventId, 'Persisted bet must belong to the requested session');
  assert.equal(persisted.driver_number, this.betRequest.driverId, 'Persisted bet must belong to the requested driver');
  assert.equal(persisted.quote_id, this.betRequest.quoteId, 'Persisted bet must use the requested quote');
  assert.equal(BigInt(persisted.stake_cents), BigInt(Math.round(this.betRequest.stake * 100)), 'Persisted stake must match the request');
  assert.equal(persisted.odds, this.expectedBetOdds, 'Persisted bet must retain the quoted odds');
  assert.equal(persisted.status, 'pending', 'Accepted bet must be pending');
  if (this.pastSession) {
    const endedAt = Date.parse(this.pastSession.endTime);
    assert.ok(Number.isFinite(endedAt) && endedAt < Date.now(), 'Quoted session must have ended');
    assert.equal(persisted.event_id, this.pastSession.id, 'Accepted bet must belong to the ended session');
    assert.equal(await isSessionSettled(this.backendDatabase, this.pastSession.id), false,
      'Accepted past session must remain unsettled');
  }
  this.acceptedBet = bet;
}

Then('the bet is accepted', { timeout: 10_000 }, verifyAcceptedBet);

Then('the bet is accepted with odds of {int}', { timeout: 10_000 }, async function (odds) {
  await verifyAcceptedBet.call(this);
  assert.equal(this.acceptedBet.odds, odds, `Accepted bet must have odds of ${odds}`);
});

async function verifyRejectedBet(response, description = 'Bet request') {
  assert.ok(response, `${description} response must be available`);
  assert.equal(response.status, 400, `${description} must retain the observed validation status`);
  assert.equal(response.headers.get('content-type'), 'application/json', `${description} must use JSON`);
  const body = await response.clone().json();
  assert.deepEqual(Object.keys(body).sort(), ['data', 'error'], `${description} must use the error wire envelope`);
  assert.equal(body.data, null, 'Rejected bet response must have null data');
  assert.ok(body.error && typeof body.error === 'object', 'Rejected bet response must contain an error');
  assert.equal(body.error.status, response.status, 'Error status must match the HTTP response');
  assert.equal(body.error.name, 'ValidationError', 'Rejected bet must retain the validation error type');
  assert.ok(typeof body.error.name === 'string' && body.error.name.trim(), 'Error name must be nonempty');
  assert.ok(typeof body.error.message === 'string' && body.error.message.trim(), 'Error message must be nonempty');
  assert.deepEqual(body.error.details, {}, 'Bet validation errors must retain empty details');
  return body;
}

Then('the bet is rejected', { timeout: 10_000 }, async function () {
  await verifyRejectedBet(this.betResponse);
  assert.ok(this.backendDatabase && Array.isArray(this.betIdsBefore), 'Pre-request bet state must be available');
  assert.deepEqual(await readBetIds(this.backendDatabase), this.betIdsBefore,
    'Rejected bet must not change persisted bet IDs');
});

Then('each bet is rejected', { timeout: 10_000 }, async function () {
  assert.ok(Array.isArray(this.invalidStakeAttempts), 'Invalid stake attempts must be available');
  assert.deepEqual(this.invalidStakeAttempts.map((attempt) => attempt.stakeText), ['0', '-1', '1.001', '100.01']);
  assert.ok(Array.isArray(this.betIdsBefore) && this.balanceBeforeCents != null, 'Pre-request state must be available');
  for (const attempt of this.invalidStakeAttempts) {
    const body = await verifyRejectedBet(attempt.response, `Stake EUR ${attempt.stakeText}`);
    if (attempt.stakeText === '0') {
      assert.equal(body.error.message, 'Stake must be positive with at most two decimal places',
        'Zero-stake validation must retain the captured message');
    }
    assert.deepEqual(attempt.betIdsAfter, this.betIdsBefore, `Stake EUR ${attempt.stakeText} must not change persisted bets`);
    assert.equal(attempt.balanceAfterCents, this.balanceBeforeCents, `Stake EUR ${attempt.stakeText} must not change the balance`);
  }
});

Then('at most one bet is accepted', { timeout: 10_000 }, async function () {
  assert.ok(Array.isArray(this.concurrentBetResponses) && this.concurrentBetResponses.length === 2,
    'Both concurrent responses must be available');
  assert.ok(Array.isArray(this.concurrentBetRequests) && this.concurrentBetRequests.length === 2,
    'Both concurrent requests must be available');
  assert.ok(Array.isArray(this.betIdsBefore) && Array.isArray(this.betIdsAfter), 'Bet ID snapshots must be available');
  const acceptedIndices = this.concurrentBetResponses.flatMap((response, index) => response.ok ? [index] : []);
  assert.equal(acceptedIndices.length, 1, 'Exactly one valid funded concurrent bet must be accepted');
  const acceptedIndex = acceptedIndices[0];
  const rejectedIndex = 1 - acceptedIndex;
  await verifyRejectedBet(this.concurrentBetResponses[rejectedIndex], 'Other concurrent bet');
  const body = await this.concurrentBetResponses[acceptedIndex].clone().json();
  const bet = body.data;
  const request = this.concurrentBetRequests[acceptedIndex];
  const quote = this.concurrentQuotes[acceptedIndex];
  assert.ok(bet && typeof bet.id === 'string' && bet.id.trim(), 'Accepted concurrent bet must have an identifier');
  assert.equal(bet.userId, request.userId, 'Accepted bet must belong to the requested user');
  assert.equal(bet.eventId, request.eventId, 'Accepted bet must belong to the requested session');
  assert.equal(bet.driverId, request.driverId, 'Accepted bet must belong to the requested driver');
  assert.equal(bet.quoteId, request.quoteId, 'Accepted bet must use the requested quote');
  assert.equal(bet.odds, quote.odds, 'Accepted bet must retain the quoted odds');

  const expectedIds = [...this.betIdsBefore, bet.id].sort();
  assert.ok(!this.betIdsBefore.includes(bet.id), 'Accepted bet must be new');
  assert.deepEqual(this.betIdsAfter, expectedIds, 'Exactly the accepted bet must be newly persisted');
  assert.deepEqual(await readBetIds(this.backendDatabase), expectedIds, 'Persisted bet IDs must match the post-request snapshot');
  const persisted = await readBet(this.backendDatabase, bet.id);
  assert.ok(persisted, 'Accepted concurrent bet must be persisted');
  assert.equal(String(persisted.user_id), String(request.userId), 'Persisted bet must belong to the user');
  assert.equal(persisted.event_id, request.eventId, 'Persisted bet must belong to the requested session');
  assert.equal(persisted.driver_number, request.driverId, 'Persisted bet must belong to the requested driver');
  assert.equal(persisted.quote_id, request.quoteId, 'Persisted bet must use the requested quote');
  assert.equal(BigInt(persisted.stake_cents), BigInt(request.stake) * 100n, 'Persisted stake must match the request');
  assert.equal(persisted.odds, quote.odds, 'Persisted odds must match the quote');
  assert.equal(persisted.status, 'pending', 'Accepted bet must be pending');
  this.concurrentAcceptedStakeCents = BigInt(persisted.stake_cents);
});

Then("the user's balance is never negative", { timeout: 10_000 }, async function () {
  assert.ok(this.balanceBeforeCents != null && this.balanceAfterCents != null &&
    this.concurrentAcceptedStakeCents != null, 'Balance snapshots and accepted stake must be available');
  assert.ok(this.balanceBeforeCents >= 0n && this.balanceAfterCents >= 0n, 'Observed balances must be nonnegative');
  assert.equal(this.balanceAfterCents, this.balanceBeforeCents - this.concurrentAcceptedStakeCents,
    'Post-request balance must reflect exactly the accepted stake');
  const user = await readSeededUser(this.backendDatabase, this.userId);
  assert.ok(user, 'Betting user must still exist');
  assert.equal(BigInt(user.balance_cents), this.balanceAfterCents, 'Persisted balance must match the post-request snapshot');
});

Then('no bet is placed', { timeout: 10_000 }, async function () {
  assert.ok(this.backendDatabase && Array.isArray(this.betIdsBefore), 'Pre-request bet state must be available');
  const betIdsAfter = await readBetIds(this.backendDatabase);
  assert.deepEqual(betIdsAfter, this.betIdsBefore, 'Rejected request must not change the persisted bet IDs');
});

Then("the user's balance is unchanged", { timeout: 10_000 }, async function () {
  assert.ok(this.backendDatabase && this.userId != null && this.balanceBeforeCents != null,
    'User and pre-request balance must be available');
  assert.ok(Array.isArray(this.betIdsBefore), 'Pre-request bet state must be available');
  const user = await readSeededUser(this.backendDatabase, this.userId);
  assert.ok(user, 'Betting user must still exist');
  assert.equal(BigInt(user.balance_cents), this.balanceBeforeCents, 'Rejected bet must not change the user balance');
  assert.deepEqual(await readBetIds(this.backendDatabase), this.betIdsBefore, 'Rejected bet must not create a bet');
  if (this.settledSession) {
    assert.equal(this.betRequest?.eventId, this.settledSession.id, 'Bet must target the settled session');
    assert.equal(this.betRequest?.quoteId, this.validQuote?.quoteId, 'Bet must use the earlier quote');
    assert.equal(await isSessionSettled(this.backendDatabase, this.settledSession.id), true,
      'Session must remain settled after the rejected bet');
  }
});

async function verifyBalance(amount) {
  assert.ok(this.backendDatabase && this.userId != null, 'User and backend database must be available');
  const [euros, fraction = ''] = amount.split('.');
  const expectedCents = BigInt(euros) * 100n + BigInt(fraction.padEnd(2, '0'));
  const user = await readSeededUser(this.backendDatabase, this.userId);
  assert.ok(user, `User ${this.userId} must exist`);
  assert.equal(BigInt(user.balance_cents), expectedCents, `User balance must be EUR ${amount}`);
}

Then(/^the user's balance is EUR (\d+(?:\.\d{1,2})?)$/, { timeout: 10_000 }, verifyBalance);

Then(/^the user's balance remains EUR (\d+(?:\.\d{1,2})?)$/, { timeout: 10_000 }, async function (amount) {
  assert.ok(this.balanceBeforeCents != null, 'Pre-request balance must be available');
  await verifyBalance.call(this, amount);
  const user = await readSeededUser(this.backendDatabase, this.userId);
  assert.equal(BigInt(user.balance_cents), this.balanceBeforeCents, 'User balance must remain unchanged');
});
