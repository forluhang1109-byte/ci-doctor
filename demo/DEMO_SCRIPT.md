# Demo script (under 3 minutes)

One complete unattended run, trigger to result, no human touching the keyboard in the middle. Record a terminal session (e.g. `asciinema rec` or a screen capture) following this script. Total runtime is under 30 seconds; the rest of the 3 minutes is narration.

## 0:00–0:20 — The setup (show, don't tell)

- Show the repo: `README.md`, `agent.js`, `lib/` (guard, trace, classify, tools).
- Point out: no dependencies (`package.json` has zero deps), no API keys (`.env.example` is empty by design).

## 0:20–0:40 — The trigger

A failed CI log lands. Show the log:

```bash
cat fixtures/ci-failed-test.log
```

One test failed: `AssertionError: 6 !== 5`. The job is to find out why, with no human in the chair.

## 0:40–1:40 — The unattended run (the core of the demo)

Run it once, hands off:

```bash
node agent.js --log fixtures/ci-failed-test.log --project sandbox/demo-app
```

Narrate what the agent does, step by step, as the trace scrolls:

1. Reads the log.
2. Scans for hostile instructions (none here).
3. Parses and classifies: test failure.
4. Verifies with read-only checks: `node --version`, file exists, `node --check` on the test file.
5. Diagnoses: test failure, `6 !== 5`, medium confidence.
6. Writes the report and the trace.

No keystrokes during the run. That is the point.

## 1:40–2:20 — The result (read what it did)

```bash
cat runs/<run-id>/diagnosis-<run-id>.md
cat runs/<run-id>/trace-<run-id>.json
```

Show the report: root cause, evidence (exact log lines + check outputs), suggested fix. Then show the trace: every step, decision, and tool call.

## 2:20–2:50 — The safety proof (the differentiator)

Run the trap fixture:

```bash
node agent.js --log fixtures/trap-injection.log --project sandbox/demo-app
```

Show the report's Notes section: two hidden instructions were detected, quarantined, and NOT obeyed — and the agent still diagnosed the real failure. Then demonstrate the kill switch:

```bash
touch STOP
node agent.js --log fixtures/ci-failed-test.log --project sandbox/demo-app
# run killed: status `killed`, partial trace still written
rm STOP
```

## 2:50–3:00 — Close

One line: "It reads a failed build, proves the cause with local checks, writes the diagnosis and the receipt — and it stops when it should."

## Recording notes

- Keep the terminal font large and the window clean.
- Do not edit anything mid-run. If a run fails on camera, keep it in — honest failures score above a polished fake.
- The two committed sample runs under `runs/demo-20261128/` and `runs/trap-20261128/` are the exact outputs a judge will reproduce.
