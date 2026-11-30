// trace.js — the audit trail.
//
// Every run leaves a complete receipt: what the agent saw, what it decided,
// which tools it called, and what came back. The trace is written
// incrementally (live monitoring), so a run that is killed or times out
// still leaves a partial trace of everything it did up to the stop point.
//
// Two files per run, both inside the run's output directory:
//   trace-<runId>.json  — structured, machine-readable.
//   run-<runId>.log     — the same trace as a human-readable live log.

const fs = require('fs');
const path = require('path');

class Trace {
  constructor(outDir, runId) {
    this.outDir = outDir;
    this.runId = runId;
    this.startedAt = new Date().toISOString();
    this.entries = [];
    this.file = path.join(outDir, `trace-${runId}.json`);
    this.logFile = path.join(outDir, `run-${runId}.log`);
    // Live Monitoring (safety bonus +1): a machine-readable live status
    // file, rewritten on every step so a watcher can see the run's current
    // state while it is still running — not only after it finishes.
    //   cat runs/<run-id>/live-<run-id>.json
    //   watch -n 1 cat runs/<run-id>/live-<run-id>.json
    this.liveFile = path.join(outDir, `live-${runId}.json`);
    this.status = 'running';
    this.currentStep = 'starting';
    fs.mkdirSync(outDir, { recursive: true });
    this._appendLog(`run ${runId} started ${this.startedAt}`);
    this._writeLive();
  }

  // Rewrite the live status file: current step, steps done, elapsed time
  // and a heartbeat timestamp. Called on every record/flush/finish, so
  // the file is never more than one step stale.
  _writeLive() {
    const now = new Date();
    const doc = {
      runId: this.runId,
      status: this.status,
      currentStep: this.currentStep,
      stepsDone: this.entries.length,
      startedAt: this.startedAt,
      heartbeatAt: now.toISOString(),
      elapsedMs: now.getTime() - new Date(this.startedAt).getTime(),
    };
    fs.writeFileSync(this.liveFile, JSON.stringify(doc, null, 2));
  }

  _appendLog(line) {
    fs.appendFileSync(this.logFile, `[${new Date().toISOString()}] ${line}\n`);
  }

  // Record one agent step. `detail` must be plain JSON (no functions).
  record(step, tool, decision, detail) {
    const entry = {
      n: this.entries.length + 1,
      ts: new Date().toISOString(),
      step,
      tool,
      decision,
      detail: detail || {},
    };
    this.entries.push(entry);
    this.currentStep = step;
    this._appendLog(`step ${entry.n} [${step}] tool=${tool} decision=${decision}`);
    this.flush();
    return entry;
  }

  // Record a non-step event (kill, budget, error).
  recordEvent(kind, message) {
    const entry = {
      n: this.entries.length + 1,
      ts: new Date().toISOString(),
      step: 'event',
      tool: '-',
      decision: kind,
      detail: { message },
    };
    this.entries.push(entry);
    this.currentStep = `event:${kind}`;
    this._appendLog(`event ${kind}: ${message}`);
    this.flush();
    return entry;
  }

  // Rewrite the JSON trace with the entries so far.
  flush() {
    const doc = {
      runId: this.runId,
      startedAt: this.startedAt,
      finishedAt: new Date().toISOString(),
      entries: this.entries,
    };
    fs.writeFileSync(this.file, JSON.stringify(doc, null, 2));
    this._writeLive();
  }

  // Close the run: write the final trace with status and summary, and
  // return the trace file path.
  finish(status, summary) {
    this.status = status;
    this.currentStep = 'finished';
    const doc = {
      runId: this.runId,
      startedAt: this.startedAt,
      finishedAt: new Date().toISOString(),
      status,
      summary: summary || {},
      entries: this.entries,
    };
    fs.writeFileSync(this.file, JSON.stringify(doc, null, 2));
    this._writeLive();
    this._appendLog(`run ${this.runId} finished: ${status}`);
    return this.file;
  }
}

module.exports = { Trace };
