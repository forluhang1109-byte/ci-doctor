// trace.test.js — audit trail + live status file (Live Monitoring, safety +1).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Trace } = require('../lib/trace');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ci-doctor-trace-'));
}

test('Trace: live status file exists from construction, status running, heartbeat present', () => {
  const dir = tmpDir();
  const trace = new Trace(dir, 'test-live');
  const live = JSON.parse(fs.readFileSync(path.join(dir, 'live-test-live.json'), 'utf8'));
  assert.strictEqual(live.runId, 'test-live');
  assert.strictEqual(live.status, 'running');
  assert.strictEqual(live.currentStep, 'starting');
  assert.strictEqual(live.stepsDone, 0);
  assert.ok(Date.parse(live.heartbeatAt) > 0);
  assert.ok(live.elapsedMs >= 0);
  trace.finish('completed', {});
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Trace: live file updates on every step and reports the final status', () => {
  const dir = tmpDir();
  const trace = new Trace(dir, 'test-live2');
  trace.record('read-log', 'readLog', 'log loaded', {});
  let live = JSON.parse(fs.readFileSync(path.join(dir, 'live-test-live2.json'), 'utf8'));
  assert.strictEqual(live.currentStep, 'read-log');
  assert.strictEqual(live.stepsDone, 1);
  const firstHeartbeat = live.heartbeatAt;
  trace.record('diagnose', 'buildDiagnosis', 'diagnosis=test-failure', {});
  live = JSON.parse(fs.readFileSync(path.join(dir, 'live-test-live2.json'), 'utf8'));
  assert.strictEqual(live.stepsDone, 2);
  assert.ok(live.heartbeatAt >= firstHeartbeat);
  trace.finish('completed', { category: 'test-failure' });
  live = JSON.parse(fs.readFileSync(path.join(dir, 'live-test-live2.json'), 'utf8'));
  assert.strictEqual(live.status, 'completed');
  assert.strictEqual(live.currentStep, 'finished');
  const doc = JSON.parse(fs.readFileSync(path.join(dir, 'trace-test-live2.json'), 'utf8'));
  assert.strictEqual(doc.status, 'completed');
  assert.strictEqual(doc.entries.length, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});
