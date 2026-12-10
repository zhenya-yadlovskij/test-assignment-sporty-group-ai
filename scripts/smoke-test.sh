#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

node --input-type=module <<'NODE'
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const required = [
  'SMOKE_BACKEND_URL',
  'SMOKE_MOCK_F1_URL',
  'SMOKE_DATABASE_URL',
  'SMOKE_DATABASE_NAME',
  'SMOKE_DATABASE_USER',
  'SMOKE_DATABASE_PASSWORD',
  'SMOKE_USER_ID',
  'SMOKE_EVENT_ID',
  'SMOKE_DRIVER_ID',
  'SMOKE_STAKE',
];
for (const name of required) {
  if (!process.env[name]) throw new Error(`Missing required configuration: ${name}`);
}

function fail(message) {
  throw new Error(message);
}

function positiveInteger(name) {
  const value = process.env[name];
  if (!/^[1-9]\d*$/.test(value)) fail(`${name} must be a positive integer`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) fail(`${name} must be a safe integer`);
  return parsed;
}

const backendUrl = new URL(process.env.SMOKE_BACKEND_URL);
const mockUrl = new URL(process.env.SMOKE_MOCK_F1_URL);
if (!['http:', 'https:'].includes(backendUrl.protocol) ||
    !['http:', 'https:'].includes(mockUrl.protocol)) fail('Service URLs must use HTTP or HTTPS');

const jdbcPrefix = 'jdbc:postgresql://';
const jdbcUrl = process.env.SMOKE_DATABASE_URL;
if (!jdbcUrl.startsWith(jdbcPrefix)) fail('SMOKE_DATABASE_URL must be a PostgreSQL JDBC URL');
const dbUrl = new URL(jdbcUrl.slice('jdbc:'.length));
const loopbackHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
if (dbUrl.protocol !== 'postgresql:' || !loopbackHosts.has(dbUrl.hostname.toLowerCase())) {
  fail('SMOKE_DATABASE_URL must target loopback PostgreSQL');
}
if (dbUrl.search || dbUrl.hash || dbUrl.password) fail('SMOKE_DATABASE_URL may not include query, fragment, or password');
let databaseName;
try {
  databaseName = decodeURIComponent(dbUrl.pathname.replace(/^\/+/, ''));
} catch {
  fail('SMOKE_DATABASE_URL contains an invalid database name');
}
const allowedDatabases = new Set(['f1_acceptance', 'f1_betting_smoke']);
if (!allowedDatabases.has(databaseName) ||
    !allowedDatabases.has(process.env.SMOKE_DATABASE_NAME) ||
    databaseName !== process.env.SMOKE_DATABASE_NAME) {
  fail('Refusing database: only f1_acceptance or the dedicated f1_betting_smoke database is allowed');
}
const userId = positiveInteger('SMOKE_USER_ID');
const driverId = positiveInteger('SMOKE_DRIVER_ID');
const eventId = process.env.SMOKE_EVENT_ID;
if (!eventId || eventId.length > 200) fail('SMOKE_EVENT_ID must be provided');
const stake = process.env.SMOKE_STAKE;
if (!/^(?:0|[1-9]\d*)\.\d{2}$/.test(stake) || Number(stake) <= 0) {
  fail('SMOKE_STAKE must be a positive amount with two decimal places');
}

const requireFromAcceptance = createRequire(new URL('./acceptance-tests/package.json', import.meta.url));
const pg = requireFromAcceptance('pg');
const db = new pg.Client({
  host: dbUrl.hostname,
  port: dbUrl.port ? Number(dbUrl.port) : 5432,
  database: databaseName,
  user: process.env.SMOKE_DATABASE_USER,
  password: process.env.SMOKE_DATABASE_PASSWORD,
  connectionTimeoutMillis: 5000,
});
try {
  await db.connect();
  await db.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const identity = await db.query('SELECT current_database() AS database');
  if (identity.rows[0]?.database !== databaseName) fail('PostgreSQL database identity does not match the allowed target');
  const userResult = await db.query(
    'SELECT balance_cents FROM betting_users WHERE id = $1',
    [userId],
  );
  if (userResult.rowCount !== 1 || BigInt(userResult.rows[0].balance_cents) !== 10_000n) {
    fail(`Smoke user ${userId} must exist with an EUR 100 balance`);
  }
  const bets = await db.query('SELECT 1 FROM bets WHERE event_id = $1 LIMIT 1', [eventId]);
  if (bets.rowCount !== 0) fail(`Event ${eventId} already has bets; refusing non-fresh fixture`);
  const outcomes = await db.query('SELECT 1 FROM session_outcomes WHERE event_id = $1 LIMIT 1', [eventId]);
  if (outcomes.rowCount !== 0) fail(`Event ${eventId} already has an outcome; refusing non-fresh fixture`);
  await db.query('COMMIT');
} finally {
  await db.end();
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(10_000) });
  let body;
  try {
    body = await response.json();
  } catch {
    fail(`${url} returned a non-JSON response (HTTP ${response.status})`);
  }
  if (!response.ok) fail(`${url} failed with HTTP ${response.status}`);
  return body;
}

async function runStage(name, operation) {
  try {
    const value = await operation();
    console.log(`PASS ${name}`);
    return { value, failed: false };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.log(`FAIL ${name}: ${reason}`);
    return { failed: true };
  }
}

function skipStage(name, blockedBy) {
  console.log(`SKIP ${name}: blocked by ${blockedBy}`);
}

const discovery = await runStage('discovery', async () => {
  const mockBody = await requestJson(new URL('/api/sessions', mockUrl));
  if (!Array.isArray(mockBody.data)) fail('Mock session discovery returned invalid data');
  const mockSession = mockBody.data.find((session) => String(session.id) === eventId);
  if (!mockSession) fail(`Mock session ${eventId} was not discovered`);
  if (!Array.isArray(mockSession.participants) ||
      !mockSession.participants.some((participant) => Number(participant.number) === driverId)) {
    fail(`Mock session ${eventId} does not contain driver ${driverId}`);
  }

  const backendBody = await requestJson(new URL('/api/events', backendUrl));
  if (!Array.isArray(backendBody.data)) fail('Backend event discovery returned invalid data');
  const event = backendBody.data.find((candidate) => String(candidate.id) === eventId);
  if (!event) fail(`Backend event ${eventId} was not discovered`);
  const driver = event.market?.find((candidate) => Number(candidate.number) === driverId);
  if (!driver?.quoteId) fail(`Backend event ${eventId} has no generated quote for driver ${driverId}`);
  return driver;
});
if (discovery.failed) {
  skipStage('single-bet', 'discovery');
  skipStage('settlement', 'discovery');
  process.exitCode = 1;
} else {
  const singleBet = await runStage('single-bet', async () => {
    const betBody = await requestJson(new URL('/api/bets', backendUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        data: {
          userId,
          eventId,
          driverId,
          stake,
          quoteId: discovery.value.quoteId,
        },
      }),
    });
    if (!betBody.data?.id) fail('Bet placement response did not include a bet ID');
  });
  if (singleBet.failed) {
    skipStage('settlement', 'single-bet');
    process.exitCode = 1;
  } else {
    const settlement = await runStage('settlement', async () => {
      const settlementBody = await requestJson(
        new URL(`/api/events/${encodeURIComponent(eventId)}/outcome`, backendUrl),
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ data: { winnerDriverId: driverId } }),
        },
      );
      if (String(settlementBody.data?.eventId) !== eventId ||
          Number(settlementBody.data?.winnerDriverId) !== driverId) {
        fail('Settlement response did not confirm the requested event and winner');
      }
    });
    if (settlement.failed) process.exitCode = 1;
  }
}
NODE
