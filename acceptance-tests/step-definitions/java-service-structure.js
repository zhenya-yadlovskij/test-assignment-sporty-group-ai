import { Given, Then, When } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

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
