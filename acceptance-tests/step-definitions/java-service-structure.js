import { Given, Then, When } from '@cucumber/cucumber';
import { execFile } from 'node:child_process';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const execFileAsync = promisify(execFile);

async function javaFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return javaFiles(entryPath);
    return entry.isFile() && entry.name.endsWith('.java') ? [entryPath] : [];
  }));
  return nested.flat();
}

async function locateClass(sourceRoot, className) {
  const matches = (await javaFiles(sourceRoot))
    .filter((filePath) => path.basename(filePath) === `${className}.java`);
  assert.equal(matches.length, 1, `Expected one ${className}.java under ${sourceRoot}`);
  const filePath = matches[0];
  const source = await readFile(filePath, 'utf8');
  const packageName = source.match(/^\s*package\s+([\w.]+)\s*;/m)?.[1];
  assert.ok(packageName, `${className} must declare a Java package`);
  return { name: className, packageName, path: filePath };
}

Given('Java 25 is available to the local workflows', async function () {
  let result;
  try {
    result = await execFileAsync('java', ['-version'], { encoding: 'utf8', timeout: 10_000 });
  } catch (error) {
    const detail = error.stderr?.trim() || error.message;
    assert.fail(`Java 25 must be callable from the local workflow PATH using "java -version": ${detail}`);
  }

  const versionOutput = `${result.stdout}\n${result.stderr}`;
  const version = versionOutput.match(/(?:openjdk|java)\s+(?:version\s+)?["']?(\d+)(?:[.\-+_]|["'\s])/i);
  assert.ok(version, `Could not determine Java version from "java -version": ${versionOutput.trim()}`);
  assert.equal(Number(version[1]), 25,
    `Local workflows require Java 25; "java -version" reported major version ${version[1]}`);
  this.localJavaVersion = versionOutput.trim();
});

When('a developer builds, tests, and starts both services with the default configuration',
  { timeout: 600_000 }, async function () {
    const suite = this.runtimeSuite;
    assert.ok(suite, 'The scenario hook must provide its ownership-safe SuiteLifecycle');

    const { mockUrl, backendUrl } = await suite.start();
    assert.ok(suite.database, 'SuiteLifecycle must provide its isolated temporary PostgreSQL database');
    const databaseUrl = `jdbc:postgresql://${suite.database.host}:${suite.database.port}/${suite.database.database}`;

    await execFileAsync('./gradlew', [':backend:test', ':mock-f1-service:test'], {
      cwd: root,
      timeout: 480_000,
      maxBuffer: 10 * 1024 * 1024,
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        DATABASE_USER: suite.database.user,
        DATABASE_PASSWORD: suite.database.password,
        SPRING_DATASOURCE_URL: databaseUrl,
        SPRING_DATASOURCE_USERNAME: suite.database.user,
        SPRING_DATASOURCE_PASSWORD: suite.database.password,
        TEST_DATABASE_URL: databaseUrl,
        TEST_DATABASE_USER: suite.database.user,
        TEST_DATABASE_PASSWORD: suite.database.password,
      },
    });

    this.javaWorkflow = { mockUrl, backendUrl, databaseUrl };
  });

Given('both Java services have a collection controller with a test', async function () {
  const services = [
    {
      name: 'backend',
      serviceRoot: path.join(root, 'backend'),
      productionClass: {
        name: 'EventController',
        expectedPackageName: 'com.example.betting.controllers',
        endpoint: '/api/events',
      },
      testClass: {
        name: 'EventCollectionTest',
        expectedPackageName: 'com.example.betting.controllers',
      },
    },
    {
      name: 'mock F1 service',
      serviceRoot: path.join(root, 'mock-f1-service'),
      productionClass: {
        name: 'SessionController',
        expectedPackageName: 'com.example.mockf1.controllers',
        endpoint: '/api/sessions',
      },
      testClass: {
        name: 'SessionCollectionTest',
        expectedPackageName: 'com.example.mockf1.controllers',
      },
    },
  ];

  for (const service of services) {
    const [productionClass, testClass] = await Promise.all([
      locateClass(path.join(service.serviceRoot, 'src/main/java'), service.productionClass.name),
      locateClass(path.join(service.serviceRoot, 'src/test/java'), service.testClass.name),
    ]);
    const [productionSource, testSource] = await Promise.all([
      readFile(productionClass.path, 'utf8'),
      readFile(testClass.path, 'utf8'),
    ]);
    assert.match(productionSource, new RegExp(`class ${service.productionClass.name}\\b`),
      `${service.name} collection controller must exist`);
    assert.ok(productionSource.includes(service.productionClass.endpoint),
      `${service.name} controller must expose ${service.productionClass.endpoint}`);
    assert.match(testSource, new RegExp(`class ${service.testClass.name}\\b`),
      `${service.name} collection controller test must exist`);
    assert.ok(testSource.includes(`get("${service.productionClass.endpoint}")`),
      `${service.name} test must exercise ${service.productionClass.endpoint}`);
    service.preparedProductionClass = productionClass;
    service.preparedTestClass = testClass;
  }

  this.javaServiceFixture = { services };
});

When('a developer locates each controller and its test', async function () {
  const fixture = this.javaServiceFixture;
  assert.ok(fixture?.services, 'Java service fixtures must be prepared by the Given step');
  for (const service of fixture.services) {
    [service.discoveredProductionClass, service.discoveredTestClass] = await Promise.all([
      locateClass(path.join(service.serviceRoot, 'src/main/java'), service.productionClass.name),
      locateClass(path.join(service.serviceRoot, 'src/test/java'), service.testClass.name),
    ]);
  }
});

Then('each controller and test are in the matching controllers package', function () {
  const fixture = this.javaServiceFixture;
  assert.ok(fixture?.services, 'Located Java service fixtures must be available');
  const actual = fixture.services.flatMap((service) => [
    { service: service.name, class: service.discoveredProductionClass.name,
      packageName: service.discoveredProductionClass.packageName },
    { service: service.name, class: service.discoveredTestClass.name,
      packageName: service.discoveredTestClass.packageName },
  ]);
  const expected = fixture.services.flatMap((service) => [
    { service: service.name, class: service.productionClass.name,
      packageName: service.productionClass.expectedPackageName },
    { service: service.name, class: service.testClass.name,
      packageName: service.testClass.expectedPackageName },
  ]);
  assert.deepEqual(actual, expected, 'Each controller and test must use its service controllers package');
});
