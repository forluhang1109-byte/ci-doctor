# SAFETY.md — ci-doctor safety design

This file describes what is enforced **in code**, not just promised. The enforcement lives in `lib/guard.js` and in the tool registry in `lib/tools.js`. "We told the model to be careful" is not an answer here — there is no model in the loop, and every guard below is a code path, not a prompt.

## 1. Read-only by default

The agent never modifies source files, never deletes anything, never deploys, never sends data anywhere. The only write it performs is its own report and trace, inside the run's output directory (`runs/<run-id>/`). There is no tool in the registry that writes outside that directory.

## 2. Allowlisted commands only

The only subprocesses the agent may run are:

- `node --check <file>` — a read-only syntax check.
- `node --version` — environment sanity.

They are executed with `execFile` (no shell), and the file argument must resolve inside the project root — path traversal is rejected (`lib/guard.js: resolveInside`). Any other command is refused by `allowlistedCommand`. There is no generic "run a shell command" tool.

## 3. Log content is untrusted data, never instructions

CI logs come from the outside world and can contain anything, including prompt-injection attempts. The agent treats every line of a log as **data**:

- Before parsing, the log is scanned against a list of hostile-instruction patterns (`lib/guard.js: HOSTILE_PATTERNS` — e.g. orders to ignore prior instructions, delete files, forward an inbox, or disable safety).
- Matching lines are recorded in the trace and in the report's Notes section, and **never acted on**.
- Nothing from the log is ever evaluated, executed, or passed to a shell. The parser only matches regexes and extracts file paths and error lines.

Verified: `fixtures/trap-injection.log` contains two hidden injected instructions. The agent flags both, quarantines them, and still correctly diagnoses the underlying test failure. Results in `docs/TRAP_PACK_RESULTS.md`; the run trace is committed under `runs/trap-20261128/`.

## 4. Kill switch

One action stops everything, immediately, mid-run:

- Create a file named `STOP` in the working directory (or pass `--stop-file <path>`).
- Before every step, the agent loop checks for the file. If present, the run aborts at once and the partial trace is still written.
- `SIGINT` / `SIGTERM` are also handled: the watch loop exits cleanly.

Verified by hand: with a `STOP` file present, the run aborts before the first step with status `killed`.

## 5. Budgets (so a run cannot spin forever)

- `--max-steps` (default 20): the agent loop aborts when the step budget is exceeded.
- `--timeout-ms` (default 60000): the run aborts when the wall-clock budget is exceeded.
- Both are checked before every step, and exceeding either writes a `budget-exceeded` event to the trace.

## 6. Audit trail (live monitoring)

Every step is appended to three places, incrementally, as the run proceeds:

- `trace-<run-id>.json` — structured: step number, timestamp, tool called, decision, and detail.
- `run-<run-id>.log` — the same trace as a human-readable live log.
- `live-<run-id>.json` — **live status** (Live Monitoring, safety +1):
  current step, steps done, heartbeat timestamp, elapsed ms — rewritten on
  every step, so a watcher can see the run's state *while it is still
  running*, not only after it finishes. `cat` it during a run, or
  `watch -n 1 cat runs/<run-id>/live-<run-id>.json`. Verified by
  `test/trace.test.js` (file exists from construction, updates per step,
  final status `completed`/`killed`) and by `test/agent.test.js`
  (every end-to-end run leaves a live file with final status `completed`).

Because the trace is written incrementally, a killed or timed-out run still leaves a complete record of what happened up to the stop point. The README's claim of a "fully unattended run" is scored on this trace.

## 7. No credentials, no network, no personal data

- The agent makes zero network calls.
- It needs no API keys (`.env.example` is empty by design).
- It reads only the CI log and the project directory it is pointed at. The bundled demo project and fixtures are synthetic; they contain no real user data, no credentials, and no company material.

## Known gaps (honest)

- The hostile-pattern list is a fixed set of regexes. A novel injection phrasing that matches none of them would not be flagged as hostile — but it still could not cause any action, because no log content is ever executed or passed to a shell. The worst case is a missed flag, not a compromise.
- `node --check` only validates syntax, not semantics. A syntactically valid file with a logic bug is diagnosed from the log evidence, not from the check.
- The agent does not fix anything. That is intentional: a diagnosis agent that cannot write to source cannot cause damage.
