// tools.test.js — read-only tools: file checks, node --check, dependency lookup.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const tools = require('../lib/tools');

const PROJECT = path.join(__dirname, '..', 'sandbox', 'demo-app');
const DECLARED = path.join(__dirname, '..', 'sandbox', 'demo-app-declared');

test('fileExists: present file found, missing file is a finding not a crash', () => {
  const hit = tools.fileExists(PROJECT, 'src/add.js');
  assert.strictEqual(hit.exists, true);
  assert.strictEqual(hit.isFile, true);
  assert.deepStrictEqual(tools.fileExists(PROJECT, 'src/nope.js'), { exists: false });
});

test('nodeCheck: clean file passes, broken file fails with stderr', async () => {
  const ok = await tools.nodeCheck(PROJECT, 'src/add.js');
  assert.strictEqual(ok.ok, true);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-doctor-tools-'));
  fs.writeFileSync(path.join(tmp, 'bad.js'), 'function broken( {');
  const bad = await tools.nodeCheck(tmp, 'bad.js');
  assert.strictEqual(bad.ok, false);
  assert.ok(bad.stderr.length > 0);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('nodeVersion: returns the running node version', async () => {
  const v = await tools.nodeVersion();
  assert.strictEqual(v.ok, true);
  assert.match(v.stdout.trim(), /^v\d+\./);
});

test('checkDependency: lodash undeclared in demo-app, declared-not-installed in demo-app-declared', () => {
  const a = tools.checkDependency(PROJECT, 'lodash');
  assert.strictEqual(a.declared, false);
  assert.strictEqual(a.installed, false);
  const b = tools.checkDependency(DECLARED, 'lodash');
  assert.strictEqual(b.declared, true);
  assert.strictEqual(b.declaredVersion, '^4.17.21');
  assert.strictEqual(b.installed, false);
});

test('moduleNameFromError: extracts the missing module name', () => {
  assert.strictEqual(tools.moduleNameFromError("Error: Cannot find module 'lodash'"), 'lodash');
  assert.strictEqual(tools.moduleNameFromError('nothing wrong here'), null);
});
