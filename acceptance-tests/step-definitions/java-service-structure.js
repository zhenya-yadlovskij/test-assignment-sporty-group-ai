import { Given } from '@cucumber/cucumber';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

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
