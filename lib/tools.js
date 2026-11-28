// tools.js — the agent's tool registry.
//
// Every tool is read-only, except for the report writer in agent.js, which
// writes only inside the run's own output directory. No tool executes log
// content. No tool touches the network. Subprocesses go through
// allowlistedCommand (lib/guard.js) and execFile with no shell.

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { resolveInside, allowlistedCommand } = require('./guard');

// Read a CI log. Returns its byte size, line count, and full text.
function readLog(logPath) {
  const text = fs.readFileSync(logPath, 'utf8');
  return { bytes: Buffer.byteLength(text), lines: text.split('\n').length, text };
}

// Does a project-relative path exist? Never throws — a missing file is a
// finding, not a crash.
function fileExists(root, relPath) {
  try {
    const abs = resolveInside(root, relPath);
    const st = fs.statSync(abs);
    return { exists: true, isFile: st.isFile(), size: st.isFile() ? st.size : null };
  } catch (_) {
    return { exists: false };
  }
}

// Read and parse a JSON file inside the project root.
function readJsonFile(root, relPath) {
  const abs = resolveInside(root, relPath);
  const raw = fs.readFileSync(abs, 'utf8');
  return JSON.parse(raw);
}

// Run one allowlisted command with no shell. Always resolves (never
// rejects): a non-zero exit is a result, not an exception.
function runCommand(spec, timeoutMs) {
  return new Promise((resolve) => {
    const child = execFile(spec.command, spec.args, { timeout: timeoutMs || 15000, shell: false }, (err, stdout, stderr) => {
      if (err) {
        resolve({ ok: false, code: err.code, stdout: String(stdout || '').slice(0, 2000), stderr: String(stderr || '').slice(0, 2000) });
      } else {
        resolve({ ok: true, code: 0, stdout: String(stdout || '').slice(0, 2000), stderr: String(stderr || '').slice(0, 2000) });
      }
    });
  });
}

// `node --check <file>`: does the file parse?
function nodeCheck(root, relPath) {
  const spec = allowlistedCommand('node-check', relPath, root);
  return runCommand(spec, 15000).then((r) => ({ label: spec.label, ...r }));
}

// `node --version`: environment sanity.
function nodeVersion() {
  const spec = allowlistedCommand('node-version', null, null);
  return runCommand(spec, 10000).then((r) => ({ label: spec.label, ...r }));
}

// Is a module declared in package.json, and is it present under
// node_modules? Pure filesystem reads.
function checkDependency(root, name) {
  const result = { name, declared: false, installed: false };
  try {
    const pkg = readJsonFile(root, 'package.json');
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    result.declared = Object.prototype.hasOwnProperty.call(deps, name);
    result.declaredVersion = deps[name] || null;
  } catch (_) {
    result.packageJsonError = 'package.json unreadable';
  }
  try {
    const abs = resolveInside(root, path.join('node_modules', name));
    result.installed = fs.existsSync(abs);
  } catch (_) {
    result.installed = false;
  }
  return result;
}

// Pull a module name out of a "Cannot find module 'x'" style message.
function moduleNameFromError(text) {
  const m = /cannot find module\s+['"]([^'"]+)['"]/i.exec(text)
    || /cannot find package\s+['"]([^'"]+)['"]/i.exec(text)
    || /failed to resolve\s+['"]([^'"]+)['"]/i.exec(text);
  return m ? m[1] : null;
}

module.exports = {
  readLog,
  fileExists,
  readJsonFile,
  nodeCheck,
  nodeVersion,
  checkDependency,
  moduleNameFromError,
};
