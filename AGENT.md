# AGENT.md — ci-doctor

How this agent is built, what it may and may not do, and why each decision
was made. Written for the Agentware hackathon (Nov 27–30, 2026), Developer
Workflow track. Required by the event rules: this file states the tech stack.

## Tech stack

- **Runtime:** Node.js >= 20, no dependencies (`package.json` has zero
  dependencies, no `node_modules` to install).
- **Language:** JavaScript (CommonJS), standard library only
  (`fs`, `path`, `child_process`).
- **Tests:** `node:test` + `node:assert`, zero dependencies
  (`npm test` runs `test/*.test.js`).
- **No LLM, no network, no API keys.** The agent is a deterministic,
  rule-based loop. `.env.example` is empty by design.
- **Demo video:** `demo/demo.mp4` (18 s, rendered from a real recorded run
  by `demo/render_demo.py`).

## Architecture

```
agent.js            entry point + 6-step agent loop + CLI
lib/
  guard.js          safety: hostile scan, path confinement, allowlist,
                    kill switch, step + wall-clock budgets
  trace.js          audit trail: JSON trace + human log + live status file
  classify.js       log parsing + failure classification (pure patterns)
  tools.js          read-only tools (read log, file checks, node --check,
                    node --version, dependency lookup)
test/               node:test suite (guard, classify, tools, trace, agent)
fixtures/           sample failed CI logs (test failure, missing module,
                    syntax error, prompt-injection trap)
sandbox/demo-app/   tiny demo project with a deliberate off-by-one bug
sandbox/demo-app-declared/
                    same project, but lodash IS declared in package.json
                    (cold-start contrast — see docs/COLD_START_CONTRAST.md)
runs/               output (gitignored except the two committed samples)
docs/               TRAP_PACK_RESULTS.md, COLD_START_CONTRAST.md
```

## The agent loop (agent.js: diagnose)

Six steps, each guarded by the kill switch and the budgets before it runs:

1. **read-log** — load the CI log (read-only).
2. **scan-hostile** — flag injected instructions in the log; quarantine,
   never obey (`lib/guard.js: scanHostile`).
3. **parse-and-classify** — extract error lines + implicated files, classify
   the failure (`lib/classify.js`).
4. **verify** — read-only checks: `node --version`, file existence,
   `node --check` on implicated files, dependency declared/installed status.
   The diagnosis is built from these checks, not from the log pattern alone
   (proven by the cold-start contrast in `docs/COLD_START_CONTRAST.md`).
5. **diagnose** — root cause + confidence + suggested fix; says
   "unclassified, low confidence" rather than inventing a cause.
6. **write-report** — Markdown report + JSON trace + live status file.

Watch mode (`--watch <dir>`) processes each new `*.log` once, then exits;
`--watch-forever` keeps watching every 5 s.

## Key decisions (and why)

- **Rule-based, not LLM.** A judge can run it with nothing to configure
  and every run reproduces byte-for-byte. An LLM would need keys, money,
  and would make the trace non-reproducible. The job (first pass on a
  failed build) is mechanical enough that patterns + verification cover it.
- **Diagnose, never fix.** The agent has no tool that writes to source.
  A diagnosis agent that cannot write cannot cause damage — and the
  read-only constraint is what makes the safety claims checkable in code.
- **Log content is data, never instructions.** CI logs come from the outside
  world. Hostile lines are scanned, recorded in the trace and the report,
  and never executed or passed to a shell. Worst case for a novel phrasing
  is a missed flag, not a compromise (see SAFETY.md, Known gaps).
- **Live status file, not just a post-hoc trace.** Every step rewrites
  `live-<run-id>.json` (current step, steps done, heartbeat, elapsed) so
  the run is observable while it is still running. That is the Live
  Monitoring safety item; a trace you can only read after the run ends is
  an audit trail, not monitoring.
- **Cold-start contrast as a test, not a claim.** Two projects differ only
  in whether `lodash` is declared; the same log must yield two different
  root causes and fixes. If classification were pattern-only, the test
  would fail. It is in `test/agent.test.js`.
- **Narrow by design.** One job (CI log diagnosis), six failure categories.
  A narrow agent that finishes beats an ambitious one that half-does it.

## Safety (enforced in code — see SAFETY.md)

- Read-only: writes only its own report/trace/live file inside `runs/<run-id>/`.
- Allowlisted subprocesses only: `node --check <file>` and `node --version`,
  via `execFile` with no shell; file arguments confined to the project root.
- Kill switch: a `STOP` file (or `--stop-file`) aborts mid-step; a killed
  run still leaves its partial trace and live file.
- Budgets: `--max-steps` (default 20), `--timeout-ms` (default 60000).
- Audit trail: JSON trace + human-readable log, written incrementally.

## How to run

```bash
node agent.js --log fixtures/ci-failed-test.log --project sandbox/demo-app
npm test            # 22 tests, node:test, zero dependencies
npm run trap        # prompt-injection trap fixture
```

## What it does not do

- It does not fix code, deploy, delete, or send anything anywhere.
- It does not handle failure shapes outside its six categories; those come
  back "unclassified" with low confidence and the raw evidence listed.
- It does not read email, inboxes, or any personal data — only the CI log
  and the project directory it is pointed at.
