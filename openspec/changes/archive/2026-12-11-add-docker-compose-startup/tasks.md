## 1. Compose acceptance steps

Use the [local workflow spec](specs/local-service-workflows/spec.md) as the executable source. Give Compose scenarios disposable checkouts, unique project names, and isolated loopback ports. Clean up only the scenario-owned resources, including its volumes, and bypass the normal host-launched services for those scenarios. Exercise the repository-root command and confirm the default port bindings separately from any test-only overrides.

- [x] 1.1 Add the step for a fresh checkout with Docker Compose available; prepare a disposable copy with no prebuilt service JARs and verify that Compose is usable.
- [x] 1.2 Add the Compose startup step; capture exit status and diagnostics from `docker compose up --build --wait` using a bounded test timeout.
- [x] 1.3 Add the step asserting successful startup with all three services ready, including no host-published PostgreSQL port by default and no quotes written by readiness checks. Establish the initial acceptance failure before adding the Compose files.
- [x] 1.4 Add the step verifying the backend serves events from the mock F1 service using the existing HTTP test clients where applicable.
- [x] 1.5 Add the step that starts the stack and makes a recognizable uncommitted application edit in the disposable checkout.
- [x] 1.6 Add the step that verifies the edited behavior is served after rerunning the command against the same project.
- [x] 1.7 Add the step that makes a required service fail to become ready via a test-only Compose override.
- [x] 1.8 Add the step that asserts a nonzero startup status for the unhealthy stack.
- [x] 1.9 Add the step that records a finished event's outcome through the backend against the disposable Compose database.
- [x] 1.10 Add the step that performs an ordinary Compose shutdown and starts the same project again.
- [x] 1.11 Add the step checking that the backend still reports the event as settled after restart.

## 2. Container build and startup

- [x] 2.1 Add the root multi-stage container build and `.dockerignore` per [design](design.md). Build the Java 25 standard `bootJar` artifacts from the root Gradle inputs, without relying on host JARs or including test-only JARs.
- [x] 2.2 Add `compose.yaml` for the backend, mock F1 service, and PostgreSQL 16, with internal service URLs, loopback HTTP bindings, bounded read-only readiness checks, and persistent database storage. Make the startup and failure scenarios pass.
- [x] 2.3 Verify that rerunning against the same project serves the local edit and that normal shutdown and restart preserve the outcome. Correct any build-context, image replacement, or volume lifecycle issue those scenarios expose.
- [x] 2.4 Document startup, URLs, prerequisites, rerunning after edits, log inspection, port conflicts, and shutdown and data retention in `README.md` and `docs/f1-betting.md`.

## 3. Completion

- [ ] 3.1 Run the effective acceptance suite with the active delta, verify that all scenarios pass with zero pending or undefined steps, and confirm the HTML report is generated.
- [x] 3.2 Run `openspec validate add-docker-compose-startup --type change --strict` before archive. The current CLI warns about missing steps in fenced Gherkin; confirm the executable steps with the repository's spec extractor and acceptance runner.
