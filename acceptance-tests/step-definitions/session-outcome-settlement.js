import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { isSessionSettled, readBet, readMarketQuote, readSeededUser, readSettlementState } from '../support/database.js';
import { MockF1Service } from '../support/pages/mock-f1-service.js';
import { BettingBackend } from '../support/pages/betting-backend.js';

Given('session {int} has ended and driver {int} participated', { timeout: 30_000 }, async function (sessionId, driverNumber) {
  const endpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  assert.ok(this.isolatedDatabaseScenario && this.backendDatabase && endpoint, 'Isolated suite services are required');
  const sessions = await new MockF1Service(endpoint).allSessions();
  const matches = sessions.filter((session) => String(session.id) === String(sessionId));
  assert.equal(matches.length, 1, `Mock F1 must provide exactly one session ${sessionId}`);
  const session = matches[0];
  const endTime = Date.parse(session.endTime);
  assert.ok(Number.isFinite(endTime) && endTime < Date.now(), `Session ${sessionId} must have ended`);
  assert.ok(Array.isArray(session.participants) && session.participants.some((driver) => driver.number === driverNumber),
    `Driver ${driverNumber} must participate in session ${sessionId}`);
  assert.equal(await isSessionSettled(this.backendDatabase, String(session.id)), false, 'Session must initially be unsettled');
  this.outcomeSession = session;
  this.outcomeWinnerDriverId = driverNumber;
});

async function captureFinishedSession(sessionId) {
  const endpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  assert.ok(this.isolatedDatabaseScenario && this.backendDatabase && endpoint, 'Isolated suite services are required');
  const sessions = await new MockF1Service(endpoint).allSessions();
  const matches = sessions.filter((session) => String(session.id) === String(sessionId));
  assert.equal(matches.length, 1, `Mock F1 must provide exactly one session ${sessionId}`);
  const session = matches[0];
  const endTime = Date.parse(session.endTime);
  assert.ok(Number.isFinite(endTime) && endTime < Date.now(), `Session ${sessionId} must have ended`);
  assert.equal(await isSessionSettled(this.backendDatabase, String(session.id)), false, 'Session must initially be unsettled');
  this.outcomeSession = session;
}

Given('session {int} has ended', { timeout: 30_000 }, async function (sessionId) {
  await captureFinishedSession.call(this, sessionId);
});

async function placeFixtureBet({ userId, driverNumber, stake, expectedBalanceCents, expectedOdds }) {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(this.isolatedDatabaseScenario && this.backendDatabase && this.outcomeSession && endpoint,
    'Isolated suite services and a finished session are required');
  const user = await readSeededUser(this.backendDatabase, userId);
  assert.ok(user, `Seeded user ID ${userId} must exist`);
  assert.equal(BigInt(user.balance_cents), 10_000n, `Seeded user ID ${userId} must initially have EUR 100`);
  assert.ok(Array.isArray(this.outcomeSession.participants) &&
    this.outcomeSession.participants.some((driver) => driver.number === driverNumber),
  `Driver ${driverNumber} must participate in the mock session`);
  const backend = new BettingBackend(endpoint);
  const session = await backend.findSession(this.outcomeSession.id);
  assert.ok(session && session.settled === false && Array.isArray(session.market), 'Backend session must be unsettled with a market');
  const offer = session.market.find((driver) => driver.number === driverNumber);
  assert.ok(offer && typeof offer.quoteId === 'string' && offer.quoteId.trim(), 'Backend must issue a quote for the driver');
  assert.ok(Number.isInteger(offer.odds) && [2, 3, 4].includes(offer.odds), 'Quote odds must be valid');
  if (expectedOdds !== undefined) assert.equal(offer.odds, expectedOdds, `Quote must offer odds of ${expectedOdds}`);
  const quote = await readMarketQuote(this.backendDatabase, offer.quoteId);
  assert.ok(quote, 'Backend-issued quote must be persisted');
  assert.equal(quote.event_id, this.outcomeSession.id, 'Quote must be bound to the fixture session');
  assert.equal(quote.driver_number, driverNumber, 'Quote must be bound to the fixture driver');
  assert.equal(quote.odds, offer.odds, 'Persisted quote must retain the offered odds');
  const response = await backend.placeBet({
    userId, eventId: this.outcomeSession.id, driverId: driverNumber, stake, quoteId: offer.quoteId,
  });
  assert.ok(response.ok, `Fixture bet must be accepted (HTTP ${response.status})`);
  const body = await response.json();
  const bet = body.data;
  assert.ok(bet && typeof bet.id === 'string' && bet.id.trim(), 'Fixture bet must have an identifier');
  assert.equal(bet.userId, userId, 'Fixture bet must belong to the requested user');
  assert.equal(bet.eventId, this.outcomeSession.id, 'Fixture bet must belong to the session');
  assert.equal(bet.driverId, driverNumber, 'Fixture bet must belong to the driver');
  assert.equal(bet.quoteId, offer.quoteId, 'Fixture bet must use the issued quote');
  assert.equal(bet.odds, offer.odds, 'Fixture bet must retain the issued odds');
  const persisted = await readBet(this.backendDatabase, bet.id);
  assert.ok(persisted, 'Fixture bet must be persisted');
  assert.equal(String(persisted.user_id), String(userId));
  assert.equal(persisted.event_id, this.outcomeSession.id);
  assert.equal(persisted.driver_number, driverNumber);
  assert.equal(persisted.quote_id, offer.quoteId);
  assert.equal(BigInt(persisted.stake_cents), BigInt(stake) * 100n);
  assert.equal(persisted.odds, offer.odds);
  assert.equal(persisted.status, 'pending');
  const updatedUser = await readSeededUser(this.backendDatabase, userId);
  assert.ok(updatedUser, `User ID ${userId} must still exist`);
  assert.equal(BigInt(updatedUser.balance_cents), BigInt(expectedBalanceCents), 'Fixture balance must match after the bet');
  return { userId, betId: bet.id, quoteId: offer.quoteId, driverNumber, odds: offer.odds };
}

Given('Alice placed EUR 10 on driver 11 at odds of 3 and has EUR 90 remaining', { timeout: 30_000 }, async function () {
  this.settlementBets ??= {};
  this.settlementBets.Alice = await placeFixtureBet.call(this, {
    userId: 1, driverNumber: 11, stake: 10, expectedBalanceCents: 9000, expectedOdds: 3,
  });
});

Given('Bob placed EUR 5 on driver 22 and has EUR 95 remaining', { timeout: 30_000 }, async function () {
  this.settlementBets ??= {};
  this.settlementBets.Bob = await placeFixtureBet.call(this, {
    userId: 2, driverNumber: 22, stake: 5, expectedBalanceCents: 9500,
  });
});

Given('session {int} has ended and Alice has a winning bet on driver {int}', { timeout: 30_000 }, async function (sessionId, driverNumber) {
  await captureFinishedSession.call(this, sessionId);
  this.settlementBets ??= {};
  this.settlementBets.Alice = await placeFixtureBet.call(this, {
    userId: 1, driverNumber, stake: 10, expectedBalanceCents: 9000,
  });
  const state = await readSettlementState(this.backendDatabase);
  assert.ok(!state.outcomes.some((outcome) => outcome.event_id === String(sessionId)), 'Session must initially be unsettled');
  const bet = state.bets.find((item) => item.id === this.settlementBets.Alice.betId);
  assert.ok(bet && bet.status === 'pending', "Alice's bet must be outstanding");
  assert.equal(bet.event_id, String(sessionId), "Alice's bet must belong to the session");
  assert.equal(bet.driver_number, driverNumber, "Alice's bet must be on the winning driver");
  const user = state.users.find((item) => String(item.id) === String(this.settlementBets.Alice.userId));
  assert.ok(user, "Alice's user must exist");
  assert.equal(BigInt(user.balance_cents), 9_000n, "Alice's pre-settlement balance must be EUR 90");
  this.outcomeWinnerDriverId = driverNumber;
  this.concurrentOutcomeInitialState = state;
  this.aliceBalanceBeforeSettlementCents = BigInt(user.balance_cents);
  this.aliceExpectedPayoutCents = BigInt(bet.stake_cents) * BigInt(bet.odds);
});

async function establishSettledSession(sessionId, winnerDriverId, { includeLoser = false } = {}) {
  await captureFinishedSession.call(this, sessionId);
  this.settlementBets ??= {};
  this.settlementBets.Alice = await placeFixtureBet.call(this, {
    userId: 1, driverNumber: winnerDriverId, stake: 10, expectedBalanceCents: 9000,
  });
  if (includeLoser) {
    assert.notEqual(winnerDriverId, 22, 'Conflicting driver must differ from the original winner');
    assert.ok(this.outcomeSession.participants?.some((driver) => driver.number === 22),
      `Driver 22 must participate in session ${sessionId}`);
    this.settlementBets.Bob = await placeFixtureBet.call(this, {
      userId: 2, driverNumber: 22, stake: 5, expectedBalanceCents: 9500,
    });
  }
  const before = await readSettlementState(this.backendDatabase);
  assert.ok(!before.outcomes.some((outcome) => outcome.event_id === String(sessionId)), 'Session must initially be unsettled');
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(endpoint, 'Betting backend endpoint is not configured');
  const response = await new BettingBackend(endpoint).submitOutcome(String(sessionId), winnerDriverId);
  assert.ok(response.ok, `Initial outcome must succeed (HTTP ${response.status})`);
  const body = await response.json();
  assert.equal(body.data?.eventId, String(sessionId), 'Initial outcome must identify the session');
  assert.equal(body.data?.winnerDriverId, winnerDriverId, 'Initial outcome must identify the winner');
  const after = await readSettlementState(this.backendDatabase);
  const outcome = after.outcomes.find((item) => item.event_id === String(sessionId));
  assert.ok(outcome, 'Initial outcome must be persisted');
  assert.equal(outcome.winning_driver_number, winnerDriverId, 'Persisted outcome must identify the winner');
  const bet = after.bets.find((item) => item.id === this.settlementBets.Alice.betId);
  assert.ok(bet, "Alice's bet must remain persisted");
  assert.equal(bet.status, 'won', "Alice's bet must be won");
  const user = after.users.find((item) => String(item.id) === String(this.settlementBets.Alice.userId));
  assert.ok(user, "Alice's user must exist");
  const expectedBalance = 9_000n + 1_000n * BigInt(this.settlementBets.Alice.odds);
  assert.equal(BigInt(user.balance_cents), expectedBalance, 'Alice must receive exactly her quoted payout');
  if (includeLoser) {
    const losingBet = after.bets.find((item) => item.id === this.settlementBets.Bob.betId);
    assert.ok(losingBet, "Bob's bet must remain persisted");
    assert.equal(losingBet.status, 'lost', "Bob's bet must be lost");
    const bob = after.users.find((item) => String(item.id) === String(this.settlementBets.Bob.userId));
    assert.ok(bob, "Bob's user must exist");
    assert.equal(BigInt(bob.balance_cents), 9_500n, "Bob's balance must remain EUR 95 after settlement");
  }
  this.settledState = after;
  this.aliceBalanceAfterPayoutCents = BigInt(user.balance_cents);
}

Given('session {int} was settled with winner {int} and Alice received her payout', { timeout: 30_000 }, async function (sessionId, winnerDriverId) {
  await establishSettledSession.call(this, sessionId, winnerDriverId);
});

Given('session {int} was settled with winner {int}', { timeout: 30_000 }, async function (sessionId, winnerDriverId) {
  await establishSettledSession.call(this, sessionId, winnerDriverId, { includeLoser: true });
  this.expectedOutcomeStatus = 409;
});

Given('session {int} has not ended and driver {int} did not participate', { timeout: 30_000 }, async function (sessionId, driverNumber) {
  const endpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  assert.ok(this.isolatedDatabaseScenario && this.backendDatabase && endpoint, 'Isolated suite services are required');
  const sessions = await new MockF1Service(endpoint).allSessions();
  const matches = sessions.filter((session) => String(session.id) === String(sessionId));
  assert.equal(matches.length, 1, `Mock F1 must provide exactly one session ${sessionId}`);
  const session = matches[0];
  const endTime = Date.parse(session.endTime);
  assert.ok(Number.isFinite(endTime), `Session ${sessionId} must have a valid end time`);
  assert.ok(Array.isArray(session.participants), `Session ${sessionId} must list its participants`);
  const now = Date.now();
  const participated = session.participants.some((driver) => driver.number === driverNumber);
  assert.ok(endTime > now && !participated,
    `Session ${sessionId} must not have ended and driver ${driverNumber} must not have participated ` +
    `(endTime=${session.endTime}, now=${new Date(now).toISOString()}, participated=${participated})`);
  assert.equal(await isSessionSettled(this.backendDatabase, String(session.id)), false, 'Session must initially be unsettled');
  this.outcomeSession = session;
  this.outcomeWinnerDriverId = driverNumber;
  this.expectedOutcomeStatus = 400;
});

Given('session {int} does not exist', { timeout: 30_000 }, async function (sessionId) {
  const endpoint = process.env.ACCEPTANCE_MOCK_F1_URL;
  assert.ok(this.isolatedDatabaseScenario && this.backendDatabase && endpoint, 'Isolated suite services are required');
  const mock = new MockF1Service(endpoint);
  const sessions = await mock.allSessions();
  assert.ok(sessions.length > 0 && sessions[0].id != null, 'Mock F1 must provide a known session for lookup');
  assert.ok(!sessions.some((session) => String(session.id) === String(sessionId)),
    `Mock session collection must not contain session ${sessionId}`);
  const knownResponse = await mock.session(sessions[0].id);
  assert.equal(knownResponse.status, 200, 'Mock session lookup must work for a known session');
  assert.equal(knownResponse.headers.get('content-type'), 'application/json');
  const known = await knownResponse.json();
  assert.equal(String(known.data?.id), String(sessions[0].id), 'Known session lookup must return the expected session');
  const missingResponse = await mock.session(sessionId);
  assert.equal(missingResponse.status, 404, `Mock lookup must reject unknown session ${sessionId}`);
  assert.equal(missingResponse.headers.get('content-type'), 'application/json');
  const missing = await missingResponse.json();
  assert.equal(missing.data, null, 'Unknown session response must have null data');
  assert.deepEqual(missing, {
    data: null,
    error: { status: 404, name: 'NotFoundError', message: 'Unknown session', details: {} },
  });
  assert.equal(await isSessionSettled(this.backendDatabase, String(sessionId)), false,
    'Unknown session must have no persisted outcome');
  this.unknownSessionId = String(sessionId);
  this.expectedOutcomeStatus = 404;
});

async function submitOutcome(sessionId, winnerDriverId, expectedBeforeState) {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(this.isolatedDatabaseScenario && this.backendDatabase && endpoint, 'Isolated suite services are required');
  this.outcomeBeforeState = await readSettlementState(this.backendDatabase);
  if (expectedBeforeState) assert.deepEqual(this.outcomeBeforeState, expectedBeforeState, 'Settled state must be unchanged before the retry');
  this.outcomeRequest = { sessionId: String(sessionId), winnerDriverId };
  this.outcomeResponse = await new BettingBackend(endpoint).submitOutcome(this.outcomeRequest.sessionId, winnerDriverId);
}

When('an outcome is submitted for session {int} with winner {int}', { timeout: 15_000 }, async function (sessionId, winnerDriverId) {
  await submitOutcome.call(this, sessionId, winnerDriverId);
});

When('an outcome is submitted for that OpenF1 session with winner {int}', { timeout: 15_000 }, async function (winnerDriverId) {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(this.isolatedDatabaseScenario && this.backendDatabase && endpoint && this.openF1OutcomeSessionKey != null,
    'Isolated services and an OpenF1 target session are required');

  const collectionResponse = await new BettingBackend(endpoint).sessionCollection();
  assert.equal(collectionResponse.status, 200, 'OpenF1 session discovery must succeed');
  const collectionBody = await collectionResponse.json();
  assert.ok(Array.isArray(collectionBody.data), 'OpenF1 session discovery must return a session array');
  const expectedSessionId = `openf1-${this.openF1OutcomeSessionKey}`;
  const matches = collectionBody.data.filter((session) => session.id === expectedSessionId);
  assert.equal(matches.length, 1, `Backend discovery must return exactly one target session ${expectedSessionId}`);

  await submitOutcome.call(this, matches[0].id, winnerDriverId);
});

When('the outcome for session {int} is submitted again with winner {int}', { timeout: 15_000 }, async function (sessionId, winnerDriverId) {
  assert.ok(this.settledState, 'Previously settled state must be available');
  const outcome = this.settledState.outcomes.find((item) => item.event_id === String(sessionId));
  assert.ok(outcome, `Session ${sessionId} must already have an outcome`);
  assert.equal(outcome.winning_driver_number, winnerDriverId, 'Retry must use the original winner');
  await submitOutcome.call(this, sessionId, winnerDriverId, this.settledState);
});

When('two outcomes for session {int} with winner {int} are submitted concurrently', { timeout: 30_000 }, async function (sessionId, winnerDriverId) {
  const endpoint = process.env.ACCEPTANCE_BACKEND_URL;
  assert.ok(this.isolatedDatabaseScenario && this.backendDatabase && endpoint && this.concurrentOutcomeInitialState,
    'Isolated services and pre-settlement state are required');
  assert.equal(String(this.outcomeSession?.id), String(sessionId), 'Concurrent outcomes must target the fixture session');
  assert.equal(this.outcomeWinnerDriverId, winnerDriverId, 'Concurrent outcomes must use Alice’s winning driver');
  this.concurrentOutcomeBeforeState = await readSettlementState(this.backendDatabase);
  assert.deepEqual(this.concurrentOutcomeBeforeState, this.concurrentOutcomeInitialState,
    'Pre-request state must match the verified outstanding bet');
  this.concurrentOutcomeRequests = Array.from({ length: 2 }, () => ({ sessionId: String(sessionId), winnerDriverId }));
  const backend = new BettingBackend(endpoint);
  const pending = this.concurrentOutcomeRequests.map((request) =>
    backend.submitOutcome(request.sessionId, request.winnerDriverId));
  const results = await Promise.allSettled(pending);
  const failures = results.filter((result) => result.status === 'rejected').map((result) => result.reason);
  if (failures.length) throw new AggregateError(failures, 'Concurrent outcome requests failed');
  this.concurrentOutcomeResponses = results.map((result) => result.value);
  this.concurrentOutcomeAfterState = await readSettlementState(this.backendDatabase);
});

Then('the outcome is recorded with winner {int}', { timeout: 10_000 }, async function (winnerDriverId) {
  assert.ok(this.outcomeResponse && this.outcomeRequest && this.outcomeBeforeState && this.backendDatabase,
    'Outcome request, response, and pre-state must be available');
  assert.equal(this.outcomeRequest.winnerDriverId, winnerDriverId, 'Requested winner must match the expected winner');
  assert.ok(!this.outcomeBeforeState.outcomes.some((outcome) => outcome.event_id === this.outcomeRequest.sessionId),
    'Session must have no outcome before submission');
  assert.equal(this.outcomeResponse.status, 200, 'Successful outcome must retain HTTP 200');
  assert.equal(this.outcomeResponse.headers.get('content-type'), 'application/json');
  const body = await this.outcomeResponse.json();
  assert.deepEqual(Object.keys(body).sort(), ['data', 'meta'], 'Outcome success must use the data/meta envelope');
  assert.deepEqual(body.meta, {}, 'Outcome success must retain an empty metadata object');
  assert.ok(body.data && typeof body.data === 'object' && !Array.isArray(body.data), 'Outcome response must contain data');
  assert.equal(body.data.eventId, this.outcomeRequest.sessionId, 'Response must identify the requested session');
  assert.equal(body.data.winnerDriverId, winnerDriverId, 'Response must identify the winning driver');
  const state = await readSettlementState(this.backendDatabase);
  const outcomes = state.outcomes.filter((outcome) => outcome.event_id === this.outcomeRequest.sessionId);
  assert.equal(outcomes.length, 1, 'Exactly one outcome must be persisted for the session');
  assert.equal(outcomes[0].winning_driver_number, winnerDriverId, 'Persisted outcome must identify the winning driver');
  this.recordedOutcome = body.data;
});

Then('the request succeeds without another payout', { timeout: 10_000 }, async function () {
  assert.ok(this.outcomeResponse && this.outcomeRequest && this.outcomeBeforeState && this.backendDatabase,
    'Outcome retry response and pre-state must be available');
  assert.ok(this.outcomeResponse.ok, `Outcome retry must succeed (HTTP ${this.outcomeResponse.status})`);
  const body = await this.outcomeResponse.clone().json();
  assert.equal(body.data?.eventId, this.outcomeRequest.sessionId, 'Retry response must identify the session');
  assert.equal(body.data?.winnerDriverId, this.outcomeRequest.winnerDriverId, 'Retry response must identify the original winner');
  assert.deepEqual(await readSettlementState(this.backendDatabase), this.outcomeBeforeState,
    'Outcome retry must not change users, bets, or outcomes');
});

Then("Alice's balance is unchanged", { timeout: 10_000 }, async function () {
  const alice = this.settlementBets?.Alice;
  assert.ok(alice && this.backendDatabase && this.outcomeBeforeState && this.aliceBalanceAfterPayoutCents != null,
    "Alice's original payout state must be available");
  const before = this.outcomeBeforeState.users.find((user) => String(user.id) === String(alice.userId));
  assert.ok(before, "Alice's pre-retry balance must exist");
  assert.equal(BigInt(before.balance_cents), this.aliceBalanceAfterPayoutCents, "Pre-retry balance must match Alice's paid balance");
  const after = await readSeededUser(this.backendDatabase, alice.userId);
  assert.ok(after, "Alice's user must still exist");
  assert.equal(BigInt(after.balance_cents), this.aliceBalanceAfterPayoutCents, "Alice's balance must remain unchanged");
});

async function verifySettledBet(person, expectedStatus, expectedBalanceCents) {
  const fixture = this.settlementBets?.[person];
  assert.ok(fixture && this.outcomeRequest && this.outcomeResponse && this.outcomeBeforeState && this.backendDatabase,
    `${person}'s bet and outcome state must be available`);
  assert.ok(this.outcomeResponse.ok, `Outcome submission must succeed (HTTP ${this.outcomeResponse.status})`);
  const body = await this.outcomeResponse.clone().json();
  assert.equal(body.data?.eventId, this.outcomeRequest.sessionId, 'Outcome response must identify the session');
  assert.equal(body.data?.winnerDriverId, this.outcomeRequest.winnerDriverId, 'Outcome response must identify the winner');
  const before = this.outcomeBeforeState;
  assert.ok(!before.outcomes.some((outcome) => outcome.event_id === this.outcomeRequest.sessionId),
    'Session must have no outcome before submission');
  const previousBet = before.bets.find((bet) => bet.id === fixture.betId);
  assert.ok(previousBet, `${person}'s bet must exist before settlement`);
  assert.equal(previousBet.status, 'pending', `${person}'s bet must be pending before settlement`);
  const state = await readSettlementState(this.backendDatabase);
  const outcomes = state.outcomes.filter((outcome) => outcome.event_id === this.outcomeRequest.sessionId);
  assert.equal(outcomes.length, 1, 'Exactly one outcome must be persisted');
  assert.equal(outcomes[0].winning_driver_number, this.outcomeRequest.winnerDriverId, 'Persisted outcome must identify the winner');
  const settledBet = state.bets.find((bet) => bet.id === fixture.betId);
  assert.ok(settledBet, `${person}'s bet must remain persisted`);
  assert.deepEqual(settledBet, { ...previousBet, status: expectedStatus }, `${person}'s bet must have the expected status and unchanged terms`);
  const user = state.users.find((candidate) => String(candidate.id) === String(fixture.userId));
  assert.ok(user, `${person}'s user must exist`);
  assert.equal(BigInt(user.balance_cents), expectedBalanceCents, `${person}'s balance must match exactly`);
}

Then("Alice's bet is won and her balance is EUR {int}", { timeout: 10_000 }, async function (euros) {
  await verifySettledBet.call(this, 'Alice', 'won', BigInt(euros) * 100n);
});

Then("Bob's bet is lost and his balance is EUR {int}", { timeout: 10_000 }, async function (euros) {
  await verifySettledBet.call(this, 'Bob', 'lost', BigInt(euros) * 100n);
});

Then("Alice's bet is won", { timeout: 10_000 }, async function () {
  const alice = this.settlementBets?.Alice;
  assert.ok(alice && this.backendDatabase && this.concurrentOutcomeBeforeState && this.concurrentOutcomeAfterState,
    'Concurrent settlement state and Alice’s bet must be available');
  assert.ok(Array.isArray(this.concurrentOutcomeResponses) && this.concurrentOutcomeResponses.length === 2,
    'Both outcome responses must be available');
  assert.ok(Array.isArray(this.concurrentOutcomeRequests) && this.concurrentOutcomeRequests.length === 2,
    'Both outcome requests must be available');
  for (let index = 0; index < 2; index += 1) {
    const response = this.concurrentOutcomeResponses[index];
    const request = this.concurrentOutcomeRequests[index];
    assert.ok(response.ok, `Concurrent outcome ${index + 1} must succeed (HTTP ${response.status})`);
    const body = await response.clone().json();
    assert.equal(body.data?.eventId, request.sessionId, 'Outcome response must identify the session');
    assert.equal(body.data?.winnerDriverId, request.winnerDriverId, 'Outcome response must identify the winner');
  }
  const before = this.concurrentOutcomeBeforeState;
  const after = this.concurrentOutcomeAfterState;
  const previousBet = before.bets.find((bet) => bet.id === alice.betId);
  assert.ok(previousBet && previousBet.status === 'pending', "Alice's original bet must be pending");
  assert.equal(previousBet.driver_number, this.outcomeWinnerDriverId, "Alice's bet must select the winning driver");
  const winningBet = after.bets.find((bet) => bet.id === alice.betId);
  assert.ok(winningBet, "Alice's bet must remain persisted");
  assert.deepEqual(winningBet, { ...previousBet, status: 'won' }, "Alice's bet must be won with unchanged terms");
  const outcomes = after.outcomes.filter((outcome) => outcome.event_id === String(this.outcomeSession.id));
  assert.equal(outcomes.length, 1, 'Exactly one outcome must be recorded for the session');
  assert.equal(outcomes[0].winning_driver_number, this.outcomeWinnerDriverId, 'Persisted outcome must identify the winner');
  assert.deepEqual(await readSettlementState(this.backendDatabase), after, 'Persisted state must match the post-request snapshot');
});

Then('Alice receives exactly one payout', { timeout: 10_000 }, async function () {
  const alice = this.settlementBets?.Alice;
  const before = this.concurrentOutcomeBeforeState;
  const after = this.concurrentOutcomeAfterState;
  assert.ok(alice && before && after && this.backendDatabase &&
    this.aliceBalanceBeforeSettlementCents != null && this.aliceExpectedPayoutCents != null,
  'Alice’s pre-settlement balance and payout must be available');
  const beforeUser = before.users.find((user) => String(user.id) === String(alice.userId));
  assert.ok(beforeUser, "Alice's pre-settlement user must exist");
  assert.equal(BigInt(beforeUser.balance_cents), this.aliceBalanceBeforeSettlementCents, 'Pre-settlement balance must match');
  const priorBet = before.bets.find((bet) => bet.id === alice.betId);
  assert.ok(priorBet && priorBet.status === 'pending', "Alice's original bet must be pending");
  assert.equal(BigInt(priorBet.stake_cents) * BigInt(priorBet.odds), this.aliceExpectedPayoutCents,
    'Expected payout must match the persisted stake and locked odds');
  const expectedBalance = this.aliceBalanceBeforeSettlementCents + this.aliceExpectedPayoutCents;
  const expectedUsers = before.users.map((user) => String(user.id) === String(alice.userId)
    ? { ...user, balance_cents: String(expectedBalance) }
    : user);
  const expectedBets = before.bets.map((bet) => bet.id === alice.betId ? { ...bet, status: 'won' } : bet);
  assert.deepEqual(after.users, expectedUsers, 'Exactly one payout must be credited and other balances unchanged');
  assert.deepEqual(after.bets, expectedBets, 'Only Alice’s bet status may change');
  assert.ok(!before.outcomes.some((outcome) => outcome.event_id === String(this.outcomeSession.id)),
    'The fixture session must have been unsettled');
  assert.equal(after.outcomes.length, before.outcomes.length + 1, 'Exactly one new outcome must be recorded');
  for (const outcome of before.outcomes) {
    assert.ok(after.outcomes.some((item) => item.event_id === outcome.event_id &&
      item.winning_driver_number === outcome.winning_driver_number), 'Existing outcomes must remain unchanged');
  }
  const outcomes = after.outcomes.filter((outcome) => outcome.event_id === String(this.outcomeSession.id));
  assert.equal(outcomes.length, 1, 'Exactly one outcome must be recorded for the fixture session');
  assert.equal(outcomes[0].winning_driver_number, this.outcomeWinnerDriverId, 'The fixture winner must be recorded');
  assert.deepEqual(await readSettlementState(this.backendDatabase), after, 'Persisted state must match the post-request snapshot');
});

Then('the outcome is rejected', { timeout: 10_000 }, async function () {
  assert.ok(this.outcomeResponse && this.outcomeBeforeState && this.backendDatabase,
    'Outcome response and pre-state must be available');
  assert.equal(this.outcomeResponse.status, this.expectedOutcomeStatus,
    'Outcome rejection must retain its observed status');
  assert.equal(this.outcomeResponse.headers.get('content-type'), 'application/json');
  const body = await this.outcomeResponse.clone().json();
  assert.deepEqual(Object.keys(body).sort(), ['data', 'error']);
  assert.equal(body.data, null, 'Rejected outcome response must have null data');
  assert.ok(body.error && typeof body.error === 'object', 'Rejected outcome response must contain an error');
  assert.equal(body.error.status, this.outcomeResponse.status, 'Error status must match the HTTP response');
  const expectedError = this.expectedOutcomeStatus === 409
    ? {
        status: 409,
        name: 'ConflictError',
        message: 'Event already settled with a different winner',
        details: {},
      }
      : this.expectedOutcomeStatus === 404
        ? { status: 404, name: 'NotFoundError', message: 'Unknown session', details: {} }
        : {
            status: 400,
            name: 'ValidationError',
            message: this.expectedOutcomeErrorMessage ?? 'Event has not finished',
            details: {},
          };
  assert.deepEqual(body.error, expectedError);
  assert.deepEqual(await readSettlementState(this.backendDatabase), this.outcomeBeforeState,
    'Rejected outcome must not change users, bets, or outcomes');
});

Then('that OpenF1 session remains unsettled', { timeout: 10_000 }, async function () {
  assert.ok(this.outcomeRequest && this.backendDatabase, 'Outcome request and isolated database must be available');
  assert.equal(await isSessionSettled(this.backendDatabase, this.outcomeRequest.sessionId), false,
    `Session ${this.outcomeRequest.sessionId} must remain unsettled`);
});

Then('the recorded winner remains {int}', { timeout: 10_000 }, async function (winnerDriverId) {
  assert.ok(this.outcomeResponse && this.outcomeRequest && this.outcomeBeforeState && this.settledState && this.backendDatabase,
    'Conflict response and prior settled state must be available');
  assert.equal(this.outcomeResponse.status, 409, 'Conflicting outcome must return HTTP 409');
  assert.equal(this.outcomeResponse.headers.get('content-type'), 'application/json');
  const conflictBody = await this.outcomeResponse.clone().json();
  assert.deepEqual(conflictBody, {
    data: null,
    error: {
      status: 409,
      name: 'ConflictError',
      message: 'Event already settled with a different winner',
      details: {},
    },
  });
  assert.notEqual(this.outcomeRequest.winnerDriverId, winnerDriverId, 'Requested winner must conflict with the original winner');
  assert.deepEqual(this.outcomeBeforeState, this.settledState, 'Pre-request state must match the original settlement');
  const before = this.settledState.outcomes.filter((outcome) => outcome.event_id === this.outcomeRequest.sessionId);
  assert.equal(before.length, 1, 'Original settlement must have exactly one outcome');
  assert.equal(before[0].winning_driver_number, winnerDriverId, 'Original settlement must have the expected winner');
  const after = await readSettlementState(this.backendDatabase);
  const outcomes = after.outcomes.filter((outcome) => outcome.event_id === this.outcomeRequest.sessionId);
  assert.equal(outcomes.length, 1, 'Session must retain exactly one outcome');
  assert.equal(outcomes[0].winning_driver_number, winnerDriverId, 'Recorded winner must remain unchanged');
});

Then('all bet statuses and balances are unchanged', { timeout: 10_000 }, async function () {
  assert.ok(this.backendDatabase && this.outcomeBeforeState && this.settledState && this.settlementBets?.Alice && this.settlementBets?.Bob,
    'Original settled bets and state must be available');
  assert.deepEqual(this.outcomeBeforeState, this.settledState, 'Pre-request state must match the original settlement');
  for (const fixture of [this.settlementBets.Alice, this.settlementBets.Bob]) {
    assert.ok(this.settledState.bets.some((bet) => bet.id === fixture.betId), 'Original settled bet must exist');
    assert.ok(this.settledState.users.some((user) => String(user.id) === String(fixture.userId)), 'Original user balance must exist');
  }
  assert.deepEqual(await readSettlementState(this.backendDatabase), this.settledState,
    'Conflicting outcome must not change persisted users, bets, or outcomes');
});

Then('session {int} remains unsettled', { timeout: 10_000 }, async function (sessionId) {
  assert.ok(this.backendDatabase && this.outcomeRequest && this.outcomeBeforeState, 'Outcome request and pre-state must be available');
  assert.equal(this.outcomeRequest.sessionId, String(sessionId), 'Unsettled check must target the requested session');
  assert.ok(!this.outcomeBeforeState.outcomes.some((outcome) => outcome.event_id === String(sessionId)),
    'Session must have been unsettled before submission');
  assert.equal(await isSessionSettled(this.backendDatabase, String(sessionId)), false,
    `Session ${sessionId} must remain unsettled`);
});
