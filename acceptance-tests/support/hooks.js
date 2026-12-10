import { BeforeAll, Before, After, AfterAll } from '@cucumber/cucumber';
import { SuiteLifecycle } from './lifecycle.js';

const suite = new SuiteLifecycle();
let running = false;

BeforeAll({ timeout: 300_000 }, async function () {
  await suite.build();
});

Before({ timeout: 300_000 }, async function ({ pickle }) {
  const independentMockScenario =
    pickle.name === 'Start the mock independently' &&
    pickle.uri.endsWith('/monorepo-service-runtime/spec.feature');
  const configureBackendScenario =
    pickle.name === 'Configure the backend data source' &&
    pickle.uri.endsWith('/monorepo-service-runtime/spec.feature');

  if ((independentMockScenario || configureBackendScenario) && running) {
    await suite.stop();
    running = false;
    delete process.env.ACCEPTANCE_BACKEND_URL;
    delete process.env.ACCEPTANCE_MOCK_F1_URL;
  }
  if (!independentMockScenario && !running) {
    const { backendUrl, mockUrl } = await suite.start({ startBackend: !configureBackendScenario });
    running = true;
    if (backendUrl) process.env.ACCEPTANCE_BACKEND_URL = backendUrl;
    process.env.ACCEPTANCE_MOCK_F1_URL = mockUrl;
  }
  if (!independentMockScenario) {
    if (!configureBackendScenario && !suite.backendUrl) {
      await suite.startBackend(suite.mockUrl);
    }
    if (!configureBackendScenario) process.env.ACCEPTANCE_BACKEND_URL = suite.backendUrl;
    this.backendDatabase = suite.database;
    this.runtimeSuite = suite;
  }
});

After({ timeout: 60_000 }, async function () {
  if (!this.mockProxy) return;
  try {
    await suite.stop();
    running = false;
  } finally {
    delete process.env.ACCEPTANCE_BACKEND_URL;
    delete process.env.ACCEPTANCE_MOCK_F1_URL;
  }
});

AfterAll({ timeout: 60_000 }, async function () {
  try {
    await suite.stop();
  } finally {
    delete process.env.ACCEPTANCE_BACKEND_URL;
    delete process.env.ACCEPTANCE_MOCK_F1_URL;
  }
});
