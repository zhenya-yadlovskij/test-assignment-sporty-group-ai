import { test } from 'node:test';
import assert from 'node:assert/strict';
import { waitForPostgres } from '../support/postgres-readiness.js';

test('retries refused host connections until a database query succeeds', async () => {
  let attempts = 0;
  await waitForPostgres({}, {
    timeoutMs: 200,
    intervalMs: 1,
    probe: async () => {
      attempts += 1;
      if (attempts < 3) throw Object.assign(new Error('refused'), { code: 'ECONNREFUSED' });
    },
  });
  assert.equal(attempts, 3);
});

test('reports permanent database authentication errors without retrying', async () => {
  let attempts = 0;
  await assert.rejects(waitForPostgres({}, {
    timeoutMs: 200,
    intervalMs: 1,
    probe: async () => {
      attempts += 1;
      throw Object.assign(new Error('bad password'), { code: '28P01' });
    },
  }), /bad password/);
  assert.equal(attempts, 1);
});

test('retries the PostgreSQL client connection timeout', async () => {
  let attempts = 0;
  await waitForPostgres({}, {
    timeoutMs: 200,
    intervalMs: 1,
    probe: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('timeout expired');
    },
  });
  assert.equal(attempts, 2);
});

test('retries a connection terminated during database startup', async () => {
  let attempts = 0;
  await waitForPostgres({}, {
    timeoutMs: 200,
    intervalMs: 1,
    probe: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('Connection terminated unexpectedly');
    },
  });
  assert.equal(attempts, 2);
});

test('retries a readiness query timeout within the overall deadline', async () => {
  let attempts = 0;
  await waitForPostgres({}, {
    timeoutMs: 200,
    intervalMs: 1,
    probe: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('Query read timeout');
    },
  });
  assert.equal(attempts, 2);
});

test('reports a bounded timeout when host connections remain refused', async () => {
  await assert.rejects(waitForPostgres({}, {
    timeoutMs: 10,
    intervalMs: 1,
    probe: async () => { throw Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }); },
  }), (error) => /PostgreSQL.*ready/.test(error.message) && error.cause?.code === 'ECONNREFUSED');
});
