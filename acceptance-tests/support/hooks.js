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
    (pickle.name === 'Configure the backend data source' &&
      pickle.uri.endsWith('/monorepo-service-runtime/spec.feature')) ||
    (pickle.name === 'Capture the backend-to-mock error boundary' &&
      pickle.uri.endsWith('/openapi-service-contracts/spec.feature'));
  const javaWorkflowScenario =
    pickle.name === 'Build and run with the default Java version' &&
    pickle.uri.endsWith('/java-service-structure/spec.feature');
  const isolatedQuoteScenario =
    ['Quote survives a later listing', 'List an unsettled session', 'List a settled session'].includes(pickle.name) &&
    pickle.uri.endsWith('/f1-session-discovery/spec.feature');
  const deterministicOddsScenario =
    (pickle.name === 'Accepted bet retains quoted odds' &&
      pickle.uri.endsWith('/single-bet-placement/spec.feature')) ||
    (pickle.name === 'Resolve winning and losing bets' &&
      pickle.uri.endsWith('/session-outcome-settlement/spec.feature'));
  const pastSessionScenario =
    pickle.name === 'Bet on an unsettled past session' &&
    pickle.uri.endsWith('/single-bet-placement/spec.feature');
  const unfinishedOutcomeScenario =
    pickle.name === 'Reject invalid outcomes' &&
    pickle.uri.endsWith('/session-outcome-settlement/spec.feature');
  const threeSessionScenario =
    pickle.name === 'Mock service collection pagination' &&
    pickle.uri.endsWith('/strapi-rest-api-contract/spec.feature');
  const openF1ConfiguredScenario =
    ['Discover historical OpenF1 sessions', 'Selected OpenF1 source cannot supply the listing',
      'OpenF1 markets use the roster of each session', 'OpenF1 has no participants for a listed session',
      'OpenF1 roster is unavailable'].includes(pickle.name) &&
    pickle.uri.endsWith('/f1-session-discovery/spec.feature');
  const openF1OutcomeScenario =
    ['Validate the winner of a historical OpenF1 session',
      'Reject a driver from a different OpenF1 session'].includes(pickle.name) &&
    pickle.uri.endsWith('/session-outcome-settlement/spec.feature');
  const isolatedSeedScenario =
    ['Seeded user places a bet', 'Unknown user', 'Accepted bet retains quoted odds', 'Reject invalid stakes',
      'Reject mismatched quote', 'Concurrent bets cannot overspend', 'Bet on an unsettled past session',
      'Bet after settlement'].includes(pickle.name) &&
    pickle.uri.endsWith('/single-bet-placement/spec.feature');
  const isolatedErrorScenario =
    ['Error response', 'Mock service collection pagination'].includes(pickle.name) &&
    pickle.uri.endsWith('/strapi-rest-api-contract/spec.feature');
  const isolatedOutcomeScenario =
    ['Finished session with a participating winner', 'Reject invalid outcomes', 'Reject an unknown session',
      'Resolve winning and losing bets', 'Repeat an outcome', 'Conflicting outcome',
      'Concurrent outcome submissions', 'Validate the winner of a historical OpenF1 session',
      'Reject a driver from a different OpenF1 session'].includes(pickle.name) &&
    pickle.uri.endsWith('/session-outcome-settlement/spec.feature');
  const isolatedSmokeScenario =
    ['Run smoke scenarios', 'Report unavailable services'].includes(pickle.name) &&
    pickle.uri.endsWith('/local-service-workflows/spec.feature');
  const composeStartupScenario =
    ['Start the full stack from a fresh checkout', 'Report a startup failure',
      'Retain data across Compose shutdown'].includes(pickle.name) &&
    pickle.uri.endsWith('/local-service-workflows/spec.feature');
  this.composeStartupScenario = composeStartupScenario;
  this.isolatedDatabaseScenario =
    isolatedQuoteScenario || isolatedSeedScenario || isolatedErrorScenario || isolatedOutcomeScenario ||
    isolatedSmokeScenario || openF1ConfiguredScenario || openF1OutcomeScenario;

  if ((independentMockScenario || configureBackendScenario || this.isolatedDatabaseScenario || javaWorkflowScenario ||
    composeStartupScenario) && running) {
    await suite.stop();
    running = false;
    delete process.env.ACCEPTANCE_BACKEND_URL;
    delete process.env.ACCEPTANCE_MOCK_F1_URL;
  }
  if (!composeStartupScenario && !independentMockScenario && !javaWorkflowScenario && !running) {
    const { backendUrl, mockUrl } = await suite.start({
      deterministicOdds: deterministicOddsScenario,
      pastSessionFixture: pastSessionScenario,
      unfinishedSessionFixture: unfinishedOutcomeScenario,
      threeSessionFixture: threeSessionScenario,
      startBackend: !configureBackendScenario && !openF1ConfiguredScenario && !openF1OutcomeScenario,
    });
    running = true;
    if (backendUrl) process.env.ACCEPTANCE_BACKEND_URL = backendUrl;
    process.env.ACCEPTANCE_MOCK_F1_URL = mockUrl;
  }
  if (!composeStartupScenario && !independentMockScenario && !javaWorkflowScenario) {
    if (!configureBackendScenario && !openF1ConfiguredScenario && !openF1OutcomeScenario && !suite.backendUrl) {
      await suite.startBackend(suite.mockUrl);
    }
    if (!configureBackendScenario && !openF1ConfiguredScenario && !openF1OutcomeScenario)
      process.env.ACCEPTANCE_BACKEND_URL = suite.backendUrl;
    this.backendDatabase = suite.database;
    this.runtimeSuite = suite;
    if (pastSessionScenario) {
      this.refreshPastSessionServices = async () => {
        await suite.stop();
        running = false;
        delete process.env.ACCEPTANCE_BACKEND_URL;
        delete process.env.ACCEPTANCE_MOCK_F1_URL;
        const { backendUrl, mockUrl } = await suite.start({ pastSessionFixture: true });
        running = true;
        process.env.ACCEPTANCE_BACKEND_URL = backendUrl;
        process.env.ACCEPTANCE_MOCK_F1_URL = mockUrl;
        this.backendDatabase = suite.database;
      };
    }
  }
  if (javaWorkflowScenario) {
    this.javaWorkflowScenario = true;
    this.runtimeSuite = suite;
  }
});

After({ timeout: 60_000 }, async function () {
  if (this.composeStartupScenario) return;
  if (!this.mockProxy && !this.isolatedDatabaseScenario && !this.javaWorkflowScenario) return;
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
