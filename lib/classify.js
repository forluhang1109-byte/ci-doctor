// classify.js — read a CI log and classify the failure.
//
// Pure pattern matching over log text. The log is data: this module only
// reads it, never executes anything it finds in it.
//
// Three jobs:
//   * classify() — score the log against the failure categories and return
//     the best match (or "unknown").
//   * extractFiles() — pull out the project files the log points at, from
//     stack traces and error locations.
//   * extractErrorLines() — pull out the most relevant error lines, bounded
//     so the report stays readable.

const CATEGORIES = [
  {
    id: 'missing-module',
    label: 'Missing module / dependency',
    patterns: [
      /cannot find module\s+['"]([^'"]+)['"]/i,
      /module not found/i,
      /failed to resolve\s+['"]([^'"]+)['"]/i,
      /error:\s*cannot find package\s+['"]([^'"]+)['"]/i,
    ],
  },
  {
    id: 'syntax-error',
    label: 'Syntax error',
    patterns: [
      /syntaxerror/i,
      /unexpected token/i,
      /unexpected identifier/i,
      /missing\s*\)\s*after argument list/i,
    ],
  },
  {
    id: 'test-failure',
    label: 'Test failure',
    patterns: [
      /\b\d+\s+(failing|failed)\b/i,
      /\btest[s]?\s+failed\b/i,
      /assertionerror/i,
      /expected\s+.+\s+to\s+(equal|be|match)/i,
      /\bFAIL\b/,
    ],
  },
  {
    id: 'timeout',
    label: 'Timeout',
    patterns: [
      /timed?\s*out/i,
      /exceeded.*timeout/i,
      /operation timed out/i,
    ],
  },
  {
    id: 'build-error',
    label: 'Build / compile error',
    patterns: [
      /error:\s*.*\bfailed\b/i,
      /command failed/i,
      /exited with code\s+[1-9]/i,
      /npm err!/i,
      /error during build/i,
    ],
  },
  {
    id: 'type-error',
    label: 'Runtime type error',
    patterns: [
      /typeerror/i,
      /referenceerror/i,
      /is not a function/i,
      /cannot read propert/i,
    ],
  },
];

// Score every category by how many of its patterns match, most hits first.
function classify(text) {
  const scores = CATEGORIES.map((c) => {
    let hits = 0;
    let firstMatch = null;
    for (const re of c.patterns) {
      const m = re.exec(text);
      if (m) {
        hits += 1;
        if (!firstMatch) firstMatch = m[0];
      }
    }
    return { id: c.id, label: c.label, hits, firstMatch };
  }).filter((s) => s.hits > 0);
  scores.sort((a, b) => b.hits - a.hits);
  const top = scores[0] || { id: 'unknown', label: 'Unclassified failure', hits: 0, firstMatch: null };
  return { category: top, allScores: scores };
}

// Find file paths mentioned in the log. Only paths that look like project
// files are kept: node_modules and absolute system paths are dropped, except
// that an absolute path under /src/ or /test/ is trimmed back to relative.
function extractFiles(text) {
  const found = new Map();
  const re = /(?:at\s+\S+\s+\()?([A-Za-z0-9_./\\-]+\.(?:js|mjs|cjs|ts|tsx|jsx|json))\b(?::(\d+))?(?::(\d+))?/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    let p = m[1].replace(/\\/g, '/');
    if (p.includes('node_modules')) continue;
    if (p.startsWith('/')) {
      const idx = p.indexOf('/src/');
      const idx2 = p.indexOf('/test/');
      if (idx >= 0) p = p.slice(idx + 1);
      else if (idx2 >= 0) p = p.slice(idx2 + 1);
      else continue;
    }
    if (!found.has(p)) {
      found.set(p, { path: p, line: m[2] ? Number(m[2]) : null, column: m[3] ? Number(m[3]) : null });
    }
  }
  return [...found.values()];
}

// The most relevant error lines, in log order, capped at `limit`. A line
// counts when it matches an error-ish word.
function extractErrorLines(text, limit) {
  const out = [];
  const lines = String(text).split('\n');
  const re = /(error|fail|exception|assert|timeout|exited|not found|cannot|unexpected|missing)/i;
  for (let i = 0; i < lines.length && out.length < (limit || 12); i++) {
    if (re.test(lines[i])) {
      out.push({ line: i + 1, text: lines[i].slice(0, 300) });
    }
  }
  return out;
}

module.exports = { classify, extractFiles, extractErrorLines, CATEGORIES };
