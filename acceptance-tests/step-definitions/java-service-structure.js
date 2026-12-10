import { Given, When } from '@cucumber/cucumber';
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

Given('a Java service has a test for a production class', async function () {
  const serviceRoot = path.join(root, 'backend');
  const productionClass = {
    name: 'EventController',
    packageName: 'com.example.betting',
    path: path.join(serviceRoot, 'src/main/java/com/example/betting/EventController.java'),
  };
  const testClass = {
    name: 'EventCollectionTest',
    packageName: 'com.example.betting',
    path: path.join(serviceRoot, 'src/test/java/com/example/betting/EventCollectionTest.java'),
  };
  const [productionSource, testSource] = await Promise.all([
    readFile(productionClass.path, 'utf8'),
    readFile(testClass.path, 'utf8'),
  ]);

  assert.match(productionSource, /class EventController\b/, 'Selected production class must exist');
  assert.match(productionSource, /@GetMapping\("\/api\/events"\)/,
    'Selected production class must own the event collection endpoint');
  assert.match(testSource, /class EventCollectionTest\b/, 'Selected production-class test must exist');
  assert.match(testSource, /get\("\/api\/events"\)/,
    'Selected test must exercise the production class event endpoint');

  this.javaServiceFixture = {
    serviceRoot,
    productionClass,
    testClass,
  };
});

When('a developer locates the class and its test', async function () {
  const fixture = this.javaServiceFixture;
  assert.ok(fixture, 'Java service fixture must be prepared by the Given step');
  const [productionClass, testClass] = await Promise.all([
    locateClass(path.join(fixture.serviceRoot, 'src/main/java'), fixture.productionClass.name),
    locateClass(path.join(fixture.serviceRoot, 'src/test/java'), fixture.testClass.name),
  ]);
  fixture.discoveredProductionClass = productionClass;
  fixture.discoveredTestClass = testClass;
});
