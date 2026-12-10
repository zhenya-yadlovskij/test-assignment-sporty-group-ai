## 1. Compatibility baseline

- [x] 1.1 Capture both services' existing success and error responses, headers, validation, filters, pagination, and wire formats before refactoring; include the backend-to-mock boundary.
- [x] 1.2 Capture configuration defaults and overrides and run PostgreSQL transaction, concurrency, and rollback tests as a baseline.

## 2. Java service structure — acceptance-first cycles

For each pending step, use the existing acceptance runner: establish the failing or pending step, implement the smallest behavior needed, make it pass, and commit the code-zone work before the next cycle. Delegate acceptance steps to senior-qa and source work to senior-dev.

- [x] 2.1 Package structure: implement the step establishing a production class and its test — red → green → commit.
- [x] 2.2 Package structure: implement the step locating that class and test — red → green → commit.
- [x] 2.3 Package structure: implement the mirrored-package assertion and move both services' handwritten code and tests into applicable layers without changing scanning or transactional behavior — red → green → commit.
- [x] 2.4 Java 25: implement the step establishing Java 25 availability — red → green → commit.
- [x] 2.5 Java 25: implement the step building, testing, and starting both services with defaults — red → green → commit.
- [x] 2.6 Java 25: implement the assertion for Java 25 and successful startup; update toolchains, acceptance-support targets, and verified compatible build dependencies — red → green → commit.
- [x] 2.7 Lombok: establish a handwritten Lombok-annotated class in both services and add the minimal annotation-processing configuration needed to keep default builds green — red → green → commit.
- [x] 2.8 Lombok: implement the default service-build step — red → green → commit.
- [x] 2.9 Lombok: implement the annotation-processing and behavior assertion; verify selective Lombok use in both services without changing behavior — red → green → commit.
- [x] 2.10 YAML: implement the step establishing an existing environment override — red → green → commit.
- [x] 2.11 YAML: implement the step starting with the override and YAML; migrate both services to YAML so the workflow is runnable — red → green → commit.
- [x] 2.12 YAML: implement the configuration-equivalence assertion; verify defaults, profiles, and external overrides remain preserved — red → green → commit.

## 3. Contract-first APIs — acceptance-first cycles

- [x] 3.1 Generation: establish a minimal version-controlled backend OpenAPI contract and implement the step locating it — red → green → commit.
- [x] 3.2 Generation: implement the service-build step — red → green → commit.
- [x] 3.3 Generation: implement the generated-interface and DTO assertion; add the mock contract, complete both version-controlled contracts, build generation, and controller adapters without manual generated-source edits — red → green → commit.
- [x] 3.4 Swagger: implement the step establishing either running service — red → green → commit.
- [x] 3.5 Swagger: implement the step opening its documentation — red → green → commit.
- [x] 3.6 Swagger: implement the maintained-contract availability assertion for both services — red → green → commit.
- [x] 3.7 Compatibility: implement the step establishing an existing supported endpoint for each service — red → green → commit.
- [x] 3.8 Compatibility: implement the step sending a previously supported request to each service — red → green → commit.
- [x] 3.9 Compatibility: implement assertions against the captured status, headers, and wire format baseline for both services — red → green → commit.
- [x] 3.10 Invalid requests: implement the previously invalid request setup for each service — red → green → commit.
- [x] 3.11 Invalid requests: implement the validation action step for each service — red → green → commit.
- [x] 3.12 Invalid requests: implement assertions against the captured validation and error baseline — red → green → commit.

## 4. Local workflows — acceptance-first cycles

- [ ] 4.1 Startup: implement the local-prerequisites setup step — red → green → commit.
- [ ] 4.2 Startup: implement the build-and-start action step — red → green → commit.
- [ ] 4.3 Startup: implement the PostgreSQL and both-services running assertion; provide the script with readiness and safe resource ownership checks — red → green → commit.
- [ ] 4.4 Startup: implement the assertion that Java services remain running after script exit — red → green → commit.
- [ ] 4.5 Full tests: implement the retained dedicated test-database setup step — red → green → commit.
- [ ] 4.6 Full tests: implement the repeat full-test action step — red → green → commit.
- [ ] 4.7 Full tests: implement the assertion that all tests including integration tests execute; add safe dedicated database provisioning and retention — red → green → commit.
- [ ] 4.8 Full tests: implement the assertion that earlier test data cannot affect results, including failure cleanup or isolation — red → green → commit.
- [ ] 4.9 Test failures: implement the failing-test setup step — red → green → commit.
- [ ] 4.10 Test failures: implement the full-test action step — red → green → commit.
- [ ] 4.11 Test failures: implement the nonzero failure reporting assertion — red → green → commit.
- [ ] 4.12 Smoke: implement the running services and dependencies setup step — red → green → commit.
- [ ] 4.13 Smoke: resolve and implement safe dedicated smoke-data provisioning without mutating unrelated data — red → green → commit.
- [ ] 4.14 Smoke: implement the smoke-script action step — red → green → commit.
- [ ] 4.15 Smoke: implement discovery, single-bet placement, and settlement scenario checks — red → green → commit.
- [ ] 4.16 Smoke: implement per-scenario pass/fail reporting — red → green → commit.
- [ ] 4.17 Unavailable service: implement the missing-service setup step — red → green → commit.
- [ ] 4.18 Unavailable service: implement the smoke-script action step — red → green → commit.
- [ ] 4.19 Unavailable service: implement nonzero failure reporting — red → green → commit.
- [ ] 4.20 Unavailable service: assert that smoke tests do not start services — red → green → commit.

## 5. Completion

- [ ] 5.1 Document Java 25 prerequisites, service startup and shutdown, the retained test database, smoke-data prerequisites, and persistent smoke mutations.
- [ ] 5.2 Verify package structure, both contracts, Swagger, configuration overrides, startup and integration workflows, repeat runs, and safe failure behavior.
- [ ] 5.3 Run the full effective acceptance suite with zero pending or undefined steps and generate its HTML report.
- [ ] 5.4 Run `openspec validate core-and-structure-refactoring --type change --strict` and resolve validation failures before archive.
