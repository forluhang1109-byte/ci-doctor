const test = require('node:test');
const assert = require('node:assert');
const { add } = require('../src/add');

test('adds 2 + 3', () => {
  assert.strictEqual(add(2, 3), 5);
});

test('adds -1 + 1', () => {
  assert.strictEqual(add(-1, 1), 0);
});
