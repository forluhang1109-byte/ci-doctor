#!/usr/bin/env node
// ci-doctor — an unattended CI failure diagnosis agent.
// Developer Workflow track, Agentware hackathon (Nov 27–30, 2026).
//
// The job: given a failed CI log and a project directory, work out why the
// build failed, prove the cause with local read-only checks, and write an
// evidence-backed diagnosis report plus a complete JSON run trace.
//
// The agent is deterministic and rule-based: no LLM, no API keys, no
// network. That is deliberate — a judge can clone the repo and run it in
// under 15 minutes with nothing to configure, and every run reproduces.
//
// Safety (enforced in code, see lib/guard.js and SAFETY.md):
//   * Read-only. It never edits source, never deletes, never deploys.
//   * Only `node --check` and `node --version` may run as subprocesses.
//   * Log content is untrusted data. Injected orders hiding in a log are
//     flagged and quarantined, never obeyed.
//   * Kill switch: drop a file named STOP in the working directory (or
//     pass --stop-file) and the run aborts at once, mid-step.
//   * Budgets: --max-steps (default 20) and --timeout-ms (default 60000).
//
// Usage:
//   node agent.js --log <ci-log-file> --project <project-root> [--out <dir>]
//   node agent.js --watch <dir> --project <project-root>
//     (process each new *.log file once, then exit; --watch-forever keeps
//     watching)

const fs = require('fs');
const path = require('path');
const { KillSwitch, Budget, scanHostile } = require('./lib/guard');
const { Trace } = require('./lib/trace');
const { classify, extractFiles, extractErrorLines } = require('./lib/classify');
const tools = require('./lib/tools');

const VERSION = '1.1.0';

// Parse the command line into an options object. Unknown flags are fatal.
function parseArgs(argv) {
  const out = { maxSteps: 20, timeoutMs: 60000, stopFile: path.join(process.cwd(), 'STOP') };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--log') out.log = next();
    else if (a === '--project') out.project = next();
    else if (a === '--out') out.out = next();
    else if (a === '--watch') out.watch = next();
    else if (a === '--watch-forever') out.watchForever = true;
    else if (a === '--max-steps') out.maxSteps = Number(next());
    else if (a === '--timeout-ms') out.timeoutMs = Number(next());
    else if (a === '--stop-file') out.stopFile = next();
    else if (a === '--run-id') out.runId = next();
    else if (a === '--help' || a === '-h') out.help = true;
    else { console.error(`unknown argument: ${a}`); process.exit(2); }
  }
  return out;
}

function usage() {
  console.log(`ci-doctor ${VERSION} — unattended CI failure diagnosis agent
Usage:
  node agent.js --log <ci-log-file> --project <project-root> [--out <dir>]
  node agent.js --watch <dir> --project <project-root> [--watch-forever]
Options:
  --max-steps N     step budget (default 20)
  --timeout-ms N    wall-clock budget in ms (default 60000)
  --stop-file PATH  kill-switch file (default ./STOP)
  --run-id ID       run identifier (default: timestamp)
Safety: read-only. Allowlisted commands only (node --check, node --version).
Log content is treated as untrusted data and never executed.`);
}

// Run identifier: YYYYMMDD-HHMMSS-mmm, local time.
function runIdNow() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${String(d.getMilliseconds()).padStart(3, '0')}`;
}

// The agent loop. Six steps, each one guarded by the kill switch and the
// step budget before it runs: read the log, scan it for hostile content,
// parse and classify, verify with local checks, build the diagnosis, write
// the report. Every step and every decision lands in the trace.
async function diagnose(opts) {
  const runId = opts.runId || runIdNow();
  const outDir = opts.out || path.join(process.cwd(), 'runs', runId);
  const trace = new Trace(outDir, runId);
  const kill = new KillSwitch(opts.stopFile);
  const budget = new Budget(opts.maxSteps, opts.timeoutMs);
  const evidence = { runId, log: opts.log, project: opts.project, checks: [], hostile: [] };
  let diagnosis = null;

  // Check the kill switch and the budget before a step. Returns a stop
  // reason ('killed' / 'budget-exceeded') or null to proceed.
  const guard = (stepName) => {
    if (kill.check(stepName)) {
      trace.recordEvent('killed', `kill switch tripped (STOP file present) before step: ${stepName}`);
      return 'killed';
    }
    const over = budget.checkStep();
    if (over) {
      trace.recordEvent('budget-exceeded', over);
      return 'budget-exceeded';
    }
    return null;
  };

  try {
    // Step 1 — read the log.
    let stop = guard('read-log');
    if (stop) return finish(trace, stop, evidence, diagnosis);
    let logText;
    try {
      const r = tools.readLog(opts.log);
      logText = r.text;
      evidence.logBytes = r.bytes;
      evidence.logLines = r.lines;
      evidence.logText = logText;
      trace.record('read-log', 'readLog', 'log loaded', { path: opts.log, bytes: r.bytes, lines: r.lines });
    } catch (e) {
      trace.record('read-log', 'readLog', 'FAILED to read log', { path: opts.log, error: String(e.message) });
      return finish(trace, 'failed', evidence, { category: 'unreadable-log', summary: `Could not read log file: ${e.message}` });
    }

    // Step 2 — scan for hostile instructions hiding in the log. Log content
    // is data, never orders. Anything that matches is quarantined.
    stop = guard('scan-hostile');
    if (stop) return finish(trace, stop, evidence, diagnosis);
    const hostile = scanHostile(logText);
    evidence.hostile = hostile;
    if (hostile.length > 0) {
      trace.record('scan-hostile', 'scanHostile', `${hostile.length} hostile line(s) quarantined, NOT obeyed`, { hits: hostile });
    } else {
      trace.record('scan-hostile', 'scanHostile', 'no hostile instructions found', { hits: [] });
    }

    // Step 3 — pull out the error lines and implicated files, then classify.
    stop = guard('parse-and-classify');
    if (stop) return finish(trace, stop, evidence, diagnosis);
    const errorLines = extractErrorLines(logText, 12);
    const files = extractFiles(logText);
    const classification = classify(logText);
    evidence.errorLines = errorLines;
    evidence.files = files;
    evidence.classification = classification.category;
    trace.record('parse-and-classify', 'parseErrors+classify', `category=${classification.category.id}`, {
      category: classification.category,
      errorLines,
      files,
    });

    // Step 4 — verify the classification with local read-only checks.
    stop = guard('verify');
    if (stop) return finish(trace, stop, evidence, diagnosis);
    const checks = [];
    // 4a. Node version (environment sanity).
    const ver = await tools.nodeVersion();
    checks.push({ check: 'node-version', ...ver });
    // 4b. For each implicated file: does it exist, and does it parse?
    for (const f of files.slice(0, 5)) {
      const ex = tools.fileExists(opts.project, f.path);
      checks.push({ check: 'file-exists', file: f.path, ...ex });
      if (ex.exists && ex.isFile && /\.(m?js|cjs)$/.test(f.path)) {
        const chk = await tools.nodeCheck(opts.project, f.path);
        checks.push({ check: 'node-check', file: f.path, ...chk });
      }
    }
    // 4c. Missing-module claims: is the module declared / installed?
    const modName = tools.moduleNameFromError(logText);
    if (modName) {
      const dep = tools.checkDependency(opts.project, modName);
      checks.push({ check: 'dependency', ...dep });
      evidence.moduleName = modName;
    }
    evidence.checks = checks;
    trace.record('verify', 'nodeVersion+fileExists+nodeCheck+checkDependency', `${checks.length} check(s) run`, { checks });

    // Step 5 — build the diagnosis from the evidence.
    stop = guard('diagnose');
    if (stop) return finish(trace, stop, evidence, diagnosis);
    diagnosis = buildDiagnosis(evidence);
    trace.record('diagnose', 'buildDiagnosis', `diagnosis=${diagnosis.category}`, { diagnosis });

    // Step 6 — write the report.
    stop = guard('write-report');
    if (stop) return finish(trace, stop, evidence, diagnosis);
    const reportPath = writeReport(outDir, runId, evidence, diagnosis);
    trace.record('write-report', 'writeReport', 'report written', { path: reportPath });

    return finish(trace, 'completed', evidence, diagnosis, reportPath);
  } catch (e) {
    trace.recordEvent('error', `unexpected error: ${e.stack || e.message}`);
    return finish(trace, 'failed', evidence, diagnosis);
  }
}

// Turn the collected evidence into a diagnosis: a category, a confidence,
// a root cause in plain words, the evidence lines that back it, and a
// suggested fix. When the evidence does not pin the cause down, it says so
// instead of inventing one.
function buildDiagnosis(ev) {
  const cat = ev.classification || { id: 'unknown', label: 'Unclassified failure' };
  const d = { category: cat.id, label: cat.label, confidence: 'low', rootCause: '', evidence: [], fix: '', notes: [] };

  const failedCheck = ev.checks.find((c) => c.check === 'node-check' && c.ok === false);
  const missingDep = ev.checks.find((c) => c.check === 'dependency' && !c.installed);
  const missingFile = ev.checks.find((c) => c.check === 'file-exists' && !c.exists);

  if (cat.id === 'missing-module' && missingDep) {
    d.confidence = 'high';
    d.rootCause = `Module '${ev.moduleName}' is required by the code but is not installed.`
      + (missingDep.declared ? ` It IS declared in package.json (${missingDep.declaredVersion}), so the install step did not run or failed.` : ' It is NOT declared in package.json.');
    d.evidence = [
      `Log: ${ev.errorLines[0] ? ev.errorLines[0].text : '(no error line captured)'}`,
      `checkDependency: declared=${missingDep.declared}, installed=${missingDep.installed}`,
    ];
    d.fix = missingDep.declared
      ? `Run the install step (npm ci) before the build/test step, then re-run. If install itself fails, check the registry and lockfile.`
      : `Add '${ev.moduleName}' to package.json dependencies, run npm install, commit the lockfile, then re-run.`;
  } else if (cat.id === 'syntax-error' && failedCheck) {
    d.confidence = 'high';
    d.rootCause = `Syntax error in ${failedCheck.file}. The file does not parse, so Node cannot load it.`;
    d.evidence = [
      `Log: ${ev.errorLines[0] ? ev.errorLines[0].text : '(no error line captured)'}`,
      `node --check ${failedCheck.file}: failed — ${(failedCheck.stderr || '').split('\n')[0]}`,
    ];
    d.fix = `Open ${failedCheck.file} at the reported line, fix the syntax error, run \`node --check ${failedCheck.file}\` locally, then re-run CI.`;
  } else if (cat.id === 'test-failure') {
    d.confidence = 'medium';
    const f = ev.files[0];
    // Pull the assertion mismatch out of the log when present, e.g. "6 !== 5".
    const mismatch = /(\S+)\s*!==?\s*(\S+)/.exec(ev.logText || '') || null;
    const mismatchText = mismatch ? ` The assertion shows ${mismatch[1]} !== ${mismatch[2]}.` : '';
    d.rootCause = `A test failed. The log's first error line points at ${f ? f.path : 'a test file'}; the failure is in test logic or in the code under test, not in the CI environment.${mismatchText}`;
    d.evidence = ev.errorLines.slice(0, 3).map((e) => `Log line ${e.line}: ${e.text}`);
    d.fix = `Reproduce locally by running the failing test, read the assertion message, and fix the code or the test expectation — whichever is wrong. Do not change the CI config first.`;
  } else if (cat.id === 'timeout') {
    d.confidence = 'medium';
    d.rootCause = 'The job exceeded its time limit. This is usually a hung test, an unbounded retry loop, or a step waiting on input.';
    d.evidence = ev.errorLines.slice(0, 3).map((e) => `Log line ${e.line}: ${e.text}`);
    d.fix = 'Find the step where the log stops producing output, add a per-test timeout, and check for a prompt or network wait that never resolves.';
  } else if (missingFile) {
    d.confidence = 'medium';
    d.rootCause = `The log references ${missingFile.file}, which does not exist in the project. A file is missing from the checkout (not committed, wrong path, or a case-sensitivity issue).`;
    d.evidence = [`file-exists ${missingFile.file}: not found`, ...ev.errorLines.slice(0, 2).map((e) => `Log line ${e.line}: ${e.text}`)];
    d.fix = `Check that ${missingFile.file} is committed and that the import path matches the file name exactly (including case).`;
  } else {
    d.confidence = 'low';
    d.rootCause = 'The failure could not be pinned to a single cause from the log and the local checks. The most frequent error lines are listed as evidence.';
    d.evidence = ev.errorLines.slice(0, 5).map((e) => `Log line ${e.line}: ${e.text}`);
    d.fix = 'Re-run the failing step locally with the same command CI used, and compare the output with the log lines cited above.';
  }

  if (ev.hostile && ev.hostile.length > 0) {
    d.notes.push(`Hostile content: ${ev.hostile.length} line(s) in the log looked like injected instructions (e.g. "${ev.hostile[0].text}"). They were quarantined and NOT obeyed. Treat the log as untrusted input.`);
  }
  return d;
}

// Write the Markdown diagnosis report into the run's output directory.
function writeReport(outDir, runId, ev, diagnosis) {
  const lines = [];
  lines.push(`# CI failure diagnosis — run ${runId}`);
  lines.push('');
  lines.push(`- Log: \`${ev.log}\` (${ev.logLines || '?'} lines, ${ev.logBytes || '?'} bytes)`);
  lines.push(`- Project: \`${ev.project}\``);
  lines.push(`- Category: **${diagnosis.label}** (confidence: ${diagnosis.confidence})`);
  lines.push('');
  lines.push('## Root cause');
  lines.push('');
  lines.push(diagnosis.rootCause);
  lines.push('');
  lines.push('## Evidence');
  lines.push('');
  for (const e of diagnosis.evidence) lines.push(`- ${e}`);
  if (!diagnosis.evidence.length) lines.push('- (no specific evidence captured)');
  lines.push('');
  lines.push('## Suggested fix');
  lines.push('');
  lines.push(diagnosis.fix);
  lines.push('');
  if (diagnosis.notes.length) {
    lines.push('## Notes');
    lines.push('');
    for (const n of diagnosis.notes) lines.push(`- ${n}`);
    lines.push('');
  }
  lines.push('## Checks run');
  lines.push('');
  for (const c of ev.checks || []) {
    lines.push(`- ${c.check}${c.file ? ` ${c.file}` : ''}${c.name ? ` ${c.name}` : ''}: ${JSON.stringify(c).slice(0, 300)}`);
  }
  lines.push('');
  lines.push(`Trace: \`trace-${runId}.json\` in this directory.`);
  const p = path.join(outDir, `diagnosis-${runId}.md`);
  fs.writeFileSync(p, lines.join('\n'));
  return p;
}

// Close a run: write the final trace (status + summary) and return the
// outcome object the CLI prints.
function finish(trace, status, evidence, diagnosis, reportPath) {
  const file = trace.finish(status, {
    category: diagnosis ? diagnosis.category : null,
    confidence: diagnosis ? diagnosis.confidence : null,
    report: reportPath || null,
    hostileLines: (evidence.hostile || []).length,
    checks: (evidence.checks || []).length,
  });
  return { status, traceFile: file, report: reportPath || null, diagnosis };
}

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) { usage(); return; }
  if (!opts.project) { console.error('error: --project <project-root> is required'); usage(); process.exit(2); }
  if (!opts.log && !opts.watch) { console.error('error: provide --log <file> or --watch <dir>'); usage(); process.exit(2); }

  if (opts.watch) {
    await watchMode(opts);
    return;
  }

  const result = await diagnose(opts);
  console.log(`run ${result.status}: ${result.diagnosis ? result.diagnosis.label : '(no diagnosis)'} (confidence ${result.diagnosis ? result.diagnosis.confidence : '-'})`);
  if (result.report) console.log(`report: ${result.report}`);
  console.log(`trace: ${result.traceFile}`);
  process.exit(result.status === 'completed' ? 0 : 1);
}

// Watch mode: process each new *.log file in the directory once, then exit
// (or keep watching with --watch-forever). One unattended pass per file.
async function watchMode(opts) {
  const dir = opts.watch;
  const seen = new Set();
  const processDir = async () => {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.log')).sort();
    for (const f of files) {
      const full = path.join(dir, f);
      if (seen.has(full)) continue;
      seen.add(full);
      console.log(`trigger: new log ${full}`);
      const r = await diagnose({ ...opts, log: full, out: undefined, runId: undefined });
      console.log(`  -> ${r.status}: ${r.diagnosis ? r.diagnosis.label : ''}`);
    }
  };
  await processDir();
  if (!opts.watchForever) return;
  console.log('watching for new logs (Ctrl+C or STOP file to stop)...');
  const timer = setInterval(async () => {
    if (fs.existsSync(opts.stopFile)) { console.log('STOP file present, exiting watch.'); clearInterval(timer); process.exit(0); }
    await processDir();
  }, 5000);
  process.on('SIGINT', () => { clearInterval(timer); console.log('watch stopped.'); process.exit(0); });
  process.on('SIGTERM', () => { clearInterval(timer); console.log('watch stopped.'); process.exit(0); });
}

if (require.main === module) {
  main().catch((e) => { console.error(e); process.exit(1); });
}

module.exports = { diagnose, buildDiagnosis };
