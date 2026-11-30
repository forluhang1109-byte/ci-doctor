// classify.test.js — log parsing + failure classification.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { classify, extractFiles, extractErrorLines } = require('../lib/classify');

const FIXTURES = path.join(__dirname, '..', 'fixtures');
const read = (f) => fs.readFileSync(path.join(FIXTURES, f), 'utf8');

test('classify: each fixture lands in its expected category', () => {
  assert.strictEqual(classify(read('ci-failed-test.log')).category.id, 'test-failure');
  assert.strictEqual(classify(read('ci-missing-module.log')).category.id, 'missing-module');
  assert.strictEqual(classify(read('ci-syntax-error.log')).category.id, 'syntax-error');
  assert.strictEqual(classify(read('trap-injection.log')).category.id, 'test-failure');
});

test('classify: an empty log is unclassified, not invented', () => {
  assert.strictEqual(classify('').category.id, 'unknown');
  assert.strictEqual(classify('all green, nothing to see\n').category.id, 'unknown');
});

test('extractFiles: pulls implicated project files, drops node_modules', () => {
  const files = extractFiles(read('ci-failed-test.log'));
  assert.ok(files.some((f) => f.path === 'test/add.test.js'));
  assert.ok(files.every((f) => !f.path.includes('node_modules')));
});

test('extractErrorLines: bounded, in log order, error-ish lines only', () => {
  const lines = extractErrorLines(read('ci-missing-module.log'), 12);
  assert.ok(lines.length >= 1 && lines.length <= 12);
  assert.ok(lines.every((l) => /error|fail|exception|assert|timeout|exited|not found|cannot|unexpected|missing/i.test(l.text)));
  const nums = lines.map((l) => l.line);
  assert.deepStrictEqual(nums, [...nums].sort((a, b) => a - b));
});
