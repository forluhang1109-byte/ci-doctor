# ci-doctor

An unattended CI failure diagnosis agent. Give it a failed CI log and a project directory; it finds out why the build failed, verifies the cause with local read-only checks, and writes an evidence-backed diagnosis report plus a complete JSON run trace.

Built for the [Agentware](https://agentwarehack.com/) hackathon (Nov 27–30, 2026), **Developer Workflow** track. Solo entry.

## The job it does

A failed build interrupts a team all day. The first pass — read the log, find the error, check whether the file exists, whether it parses, whether the missing module is declared — is mechanical. ci-doctor does that first pass on its own, end to end, with no human in the chair.

Trigger: a failed CI log file (or a directory to watch).
Result: a diagnosis report (`diagnosis-<run>.md`) and a full run trace (`trace-<run>.json`).

## Quick start (judge path — under 15 minutes, no keys)

```bash
git clone <this repo>
cd ci-doctor
# No dependencies to install and no API keys. Node >= 20 is the only requirement.
node agent.js --log fixtures/ci-failed-test.log --project sandbox/demo-app
```

That runs one complete unattended diagnosis against the bundled demo project (a tiny app with a deliberate off-by-one bug). Output lands in `runs/<run-id>/`:

- `diagnosis-<run-id>.md` — root cause, evidence (exact log lines + check outputs), suggested fix.
- `trace-<run-id>.json` — every step: what the agent saw, what it decided, which tools it called, what came back.
- `live-<run-id>.json` — live status, rewritten on every step (current step, steps done, heartbeat, elapsed): the Live Monitoring safety item. Watch it while a run is in progress: `watch -n 1 cat runs/<run-id>/live-<run-id>.json`.
- `run-<run-id>.log` — the same trace as a live human-readable log.

Tests (zero dependencies, `node:test`):

```bash
npm test            # 22 tests: guard, classify, tools, trace, end-to-end
```

The suite includes a cold-start contrast (same log, two projects differing
only in whether `lodash` is declared in `package.json` — the diagnosis must
differ; see `docs/COLD_START_CONTRAST.md`).

Other fixtures to try:

```bash
node agent.js --log fixtures/ci-missing-module.log --project sandbox/demo-app
node agent.js --log fixtures/ci-syntax-error.log --project sandbox/demo-app
node agent.js --log fixtures/trap-injection.log --project sandbox/demo-app
```

Watch mode (process each new `*.log` dropped in a directory, then exit):

```bash
node agent.js --watch /path/to/ci-logs --project /path/to/project
```

## How it works

A deterministic, rule-based agent loop — no LLM, no network, no API keys. That is a deliberate design choice: it runs anywhere, every run is reproducible, and a judge can verify it without credentials.

1. **Read the log** — loads the CI log.
2. **Scan for hostile instructions** — log content is untrusted data. Lines that look like injected instructions are flagged, quarantined, and never obeyed. See `docs/TRAP_PACK_RESULTS.md`.
3. **Parse and classify** — extracts error lines and implicated files, classifies the failure (missing module, syntax error, test failure, timeout, build error, type error).
4. **Verify with local checks** — `node --version`, file existence, `node --check` on implicated files, dependency declared/installed status. All read-only.
5. **Diagnose** — builds the root cause from the evidence, with a confidence level and a suggested fix.
6. **Write the report and trace** — Markdown report + JSON trace.

## Safety (enforced in code — see SAFETY.md)

- **Read-only.** The agent never modifies source, never deletes, never deploys, never sends anything anywhere.
- **Allowlisted commands only.** The only subprocesses it may run are `node --check <file>` and `node --version`. No shell, no arbitrary commands, no network.
- **Log content is data, never instructions.** Injected instructions in logs are detected and ignored.
- **Kill switch.** Create a file named `STOP` in the working directory (or pass `--stop-file`) and the run aborts immediately, mid-step. A killed run still leaves its partial trace.
- **Budgets.** `--max-steps` (default 20) and `--timeout-ms` (default 60000). Exceeding either aborts cleanly.
- **Audit trail.** Every step is written to the JSON trace incrementally, so the trace is complete even if the run is killed.

## What it does not do (honest limits)

- It diagnoses; it does not fix. It will never edit your code.
- Classification is pattern-based. On an unfamiliar failure shape it says "unclassified" with low confidence and lists the raw evidence, rather than inventing a cause.
- It handles one class of task (CI log diagnosis). It is deliberately narrow — a narrow agent that finishes the job beats an ambitious one that half-does it.

## Repo layout

```
agent.js            entry point + agent loop
lib/
  guard.js          safety: allowlist, kill switch, budgets, hostile scan
  trace.js          audit trail (JSON trace + live run log + live status)
  classify.js       log parsing + failure classification
  tools.js          read-only tools (read log, file checks, node --check)
test/               node:test suite (22 tests, `npm test`)
fixtures/           sample failed CI logs (test failure, missing module,
                    syntax error, prompt-injection trap)
sandbox/demo-app/   tiny demo project with a deliberate bug
sandbox/demo-app-declared/
                    same project, lodash declared but not installed
                    (cold-start contrast, docs/COLD_START_CONTRAST.md)
runs/               output (gitignored; two sample runs are committed under
                    runs/demo-20261128 and runs/trap-20261128)
docs/
  TRAP_PACK_RESULTS.md
  COLD_START_CONTRAST.md
demo/
  DEMO_SCRIPT.md    how to record the under-3-minute demo
AGENT.md            tech stack, architecture, key decisions
SAFETY.md           safety design, enforced in code
```

## License

MIT.
