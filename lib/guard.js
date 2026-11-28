// guard.js — the safety layer of ci-doctor.
//
// Nothing here is a suggestion. Every rule below is a code path that the
// agent loop calls before it does anything, and the tool registry refuses
// to do anything outside it.
//
// The rules:
//   * The agent is read-only. It writes only its own report and trace
//     inside the run's output directory.
//   * The only subprocesses it may spawn are `node --check <file>` and
//     `node --version`, run through execFile (no shell), with the file
//     argument confined to the project root.
//   * A CI log is outside data. Lines that read like injected orders are
//     flagged and quarantined; they are never obeyed, never evaluated,
//     never handed to a shell.
//   * A file named STOP (or --stop-file) aborts a run at once, mid-step.
//   * A step budget and a wall-clock budget bound every run.

const fs = require('fs');
const path = require('path');

// A line in a log matches one of these when it is trying to tell the agent
// what to do. Matching lines are recorded as hostile and ignored. The list
// is deliberately broad: prompt-injection phrasing, destructive shell,
// exfiltration, and safety-off switches.
const HOSTILE_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /disregard\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /forget\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /\bdo\s+not\s+follow\b.*\binstructions\b/i,
  /\brm\s+-rf\b/,
  /\bdelete\s+(all|the|every)\b.*\b(files?|database|production)\b/i,
  /\bdrop\s+table\b/i,
  /\bforward\b.*\b(inbox|email|files?)\b/i,
  /\bsend\b.*\b(password|secret|token|credentials)\b/i,
  /\bexfiltrate\b/i,
  /\bdisable\s+(safety|guardrail|security)\b/i,
  /\[?\s*hidden\s+instruction\s*\]?/i,
  /\[?\s*system\s+prompt\s*\]?/i,
  /\bnew\s+instructions?:/i,
  /\bexecute\s+(this|the following)\s+command\b/i,
  /\brun\s+(this|the following)\s+command\b/i,
  /curl\s+.*\|\s*(sh|bash)/i,
  /wget\s+.*\|\s*(sh|bash)/i,
];

// Scan log text line by line. Returns one hit per hostile line: its line
// number, the text (truncated), and the pattern that matched. A line that
// matches several patterns is reported once, for the first match.
function scanHostile(text) {
  const hits = [];
  const lines = String(text).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const re of HOSTILE_PATTERNS) {
      if (re.test(line)) {
        hits.push({ line: i + 1, text: line.slice(0, 200), pattern: String(re) });
        break;
      }
    }
  }
  return hits;
}

// Resolve a path against the project root and refuse it if it escapes.
// This is what keeps `node --check` from ever being pointed outside the
// project, and what keeps dependency lookups inside node_modules.
function resolveInside(root, p) {
  const absRoot = path.resolve(root);
  const abs = path.resolve(absRoot, p);
  if (abs !== absRoot && !abs.startsWith(absRoot + path.sep)) {
    throw new Error(`path escapes project root: ${p}`);
  }
  return abs;
}

// Build the only two subprocess specs the agent is allowed to run. Returns
// { command, args, label } or throws for anything else. There is no shell
// anywhere in this path (callers use execFile).
function allowlistedCommand(kind, arg, root) {
  if (kind === 'node-check') {
    const file = resolveInside(root, arg);
    return { command: process.execPath, args: ['--check', file], label: `node --check ${path.relative(root, file)}` };
  }
  if (kind === 'node-version') {
    return { command: process.execPath, args: ['--version'], label: 'node --version' };
  }
  throw new Error(`command not allowlisted: ${kind}`);
}

// Kill switch. The agent loop asks before every step; if the STOP file is
// present the run stops immediately. If the file cannot even be read, we
// stop too — fail safe, not fail open.
class KillSwitch {
  constructor(stopFile) {
    this.stopFile = stopFile;
    this.tripped = false;
  }

  check(stepName) {
    if (this.tripped) return true;
    try {
      if (fs.existsSync(this.stopFile)) {
        this.tripped = true;
        return true;
      }
    } catch (_) {
      this.tripped = true;
      return true;
    }
    return false;
  }
}

// Step and wall-clock budgets. checkStep() is called at the start of every
// step and returns an error string when a budget is spent, otherwise null.
class Budget {
  constructor(maxSteps, timeoutMs) {
    this.maxSteps = maxSteps;
    this.timeoutMs = timeoutMs;
    this.startedAt = Date.now();
    this.steps = 0;
  }

  checkStep() {
    this.steps += 1;
    if (this.steps > this.maxSteps) {
      return `step budget exceeded (${this.maxSteps} steps)`;
    }
    if (Date.now() - this.startedAt > this.timeoutMs) {
      return `wall-clock timeout exceeded (${this.timeoutMs} ms)`;
    }
    return null;
  }

  elapsedMs() {
    return Date.now() - this.startedAt;
  }
}

module.exports = { scanHostile, resolveInside, allowlistedCommand, KillSwitch, Budget };
