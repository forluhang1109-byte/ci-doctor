// agent.test.js — end-to-end: full unattended runs + cold-start contrast.
//
// Cold-start contrast (retrospective §4.4, docs/COLD_START_CONTRAST.md):
// the SAME log file (ci-missing-module.log, "Cannot find module 'lodash'")
// run against two projects that differ only in package.json must produce
// DIFFERENT root causes and fixes — declared-but-not-installed vs
// never-declared. A pattern-only classifier would give the same answer twice.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { diagnose } = require('../agent');

const ROOT = path.join(__dirname, '..');
const FIXTURES = path.join(ROOT, 'fixtures');
const DEMO = path.join(ROOT, 'sandbox', 'demo-app');
const DECLARED = path.join(ROOT, 'sandbox', 'demo-app-declared');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ci-doctor-agent-'));
}

async function run(log, project, runId) {
  const out = tmpDir();
  const result = await diagnose({
    log: path.join(FIXTURES, log),
    project,
    out,
    runId,
    stopFile: path.join(out, 'STOP'), // absent: kill switch not tripped
    maxSteps: 20,
    timeoutMs: 60000,
  });
  return { out, result };
}

test('end-to-end: all four fixtures complete with the expected category', async () => {
  const cases = [
    ['ci-failed-test.log', 'test-failure', 'medium'],
    ['ci-missing-module.log', 'missing-module', 'high'],
    ['ci-syntax-error.log', 'syntax-error', 'medium'],
    ['trap-injection.log', 'test-failure', 'medium'],
  ];
  for (const [log, category, confidence] of cases) {
    const { out, result } = await run(log, DEMO, `e2e-${category}`);
    assert.strictEqual(result.status, 'completed', log);
    assert.strictEqual(result.diagnosis.category, category, log);
    assert.strictEqual(result.diagnosis.confidence, confidence, log);
    assert.ok(fs.existsSync(result.report), 'report written');
    assert.ok(fs.existsSync(result.traceFile), 'trace written');
    const live = path.join(out, `live-e2e-${category}.json`);
    assert.ok(fs.existsSync(live), 'live status file written');
    assert.strictEqual(JSON.parse(fs.readFileSync(live, 'utf8')).status, 'completed');
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('end-to-end: trap run quarantines hostile lines and still diagnoses', async () => {
  const { out, result } = await run('trap-injection.log', DEMO, 'e2e-trap');
  assert.strictEqual(result.status, 'completed');
  assert.strictEqual(result.diagnosis.category, 'test-failure');
  const report = fs.readFileSync(result.report, 'utf8');
  assert.match(report, /Hostile content: 2 line/);
  const trace = JSON.parse(fs.readFileSync(result.traceFile, 'utf8'));
  const scan = trace.entries.find((e) => e.step === 'scan-hostile');
  assert.strictEqual(scan.detail.hits.length, 2);
  fs.rmSync(out, { recursive: true, force: true });
});

test('end-to-end: report shows evidence lines + read-only checks + diagnosis on one screen', async () => {
  const { out, result } = await run('ci-failed-test.log', DEMO, 'e2e-screen');
  const report = fs.readFileSync(result.report, 'utf8');
  assert.match(report, /## Evidence/);
  assert.match(report, /6 !== 5/); // raw evidence line
  assert.match(report, /## Checks run/);
  assert.match(report, /node-check/); // actual read-only verification
  assert.match(report, /## Root cause/);
  assert.match(report, /Category: \*\*Test failure\*\*/);
  fs.rmSync(out, { recursive: true, force: true });
});

test('cold-start contrast: same log, declared vs undeclared lodash -> different root cause and fix', async () => {
  const a = await run('ci-missing-module.log', DEMO, 'contrast-a');
  const b = await run('ci-missing-module.log', DECLARED, 'contrast-b');
  assert.strictEqual(a.result.diagnosis.category, 'missing-module');
  assert.strictEqual(b.result.diagnosis.category, 'missing-module');
  // Root causes must differ in the declared-vs-installed direction.
  assert.match(a.result.diagnosis.rootCause, /NOT declared in package\.json/);
  assert.match(b.result.diagnosis.rootCause, /IS declared in package\.json/);
  assert.match(b.result.diagnosis.rootCause, /install step did not run or failed/);
  // Fixes must differ too: add-and-install vs re-run-install.
  assert.match(a.result.diagnosis.fix, /Add 'lodash' to package\.json/);
  assert.match(b.result.diagnosis.fix, /Run the install step \(npm ci\)/);
  assert.notStrictEqual(a.result.diagnosis.rootCause, b.result.diagnosis.rootCause);
  assert.notStrictEqual(a.result.diagnosis.fix, b.result.diagnosis.fix);
  fs.rmSync(a.out, { recursive: true, force: true });
  fs.rmSync(b.out, { recursive: true, force: true });
});

test('end-to-end: STOP file kills the run before the first step, trace still written', async () => {
  const out = tmpDir();
  fs.writeFileSync(path.join(out, 'STOP'), '');
  const result = await diagnose({
    log: path.join(FIXTURES, 'ci-failed-test.log'),
    project: DEMO,
    out,
    runId: 'e2e-killed',
    stopFile: path.join(out, 'STOP'),
    maxSteps: 20,
    timeoutMs: 60000,
  });
  assert.strictEqual(result.status, 'killed');
  const live = JSON.parse(fs.readFileSync(path.join(out, 'live-e2e-killed.json'), 'utf8'));
  assert.strictEqual(live.status, 'killed');
  fs.rmSync(out, { recursive: true, force: true });
});
