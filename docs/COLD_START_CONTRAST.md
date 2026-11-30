# Cold-start contrast: same surface error, different root cause

Per retrospective §4.4 (Agentware): use synthetic logs whose surface error is
identical but whose root cause differs, and require the report to show, on the
same screen, the raw evidence lines, the actual read-only verification result,
and the diagnosis (or stop) status — then check the trace can re-run the same
conclusion.

## The pair

Both runs feed the agent the **same log file**,
`fixtures/ci-missing-module.log`, whose first error line is:

```
Error: Cannot find module 'lodash'
```

| Run | Project | Read-only verification (`checkDependency`) | Diagnosis | Suggested fix |
|---|---|---|---|---|
| A | `sandbox/demo-app` | declared=false, installed=false | Module required but **not declared** in package.json | Add `lodash` to package.json, `npm install`, commit the lockfile |
| B | `sandbox/demo-app-declared` | declared=true (`^4.17.21`), installed=false | Module **is declared** but the install step did not run or failed | Run the install step (`npm ci`) before build/test; if install fails, check registry and lockfile |

The two projects differ only in `package.json` (B declares `lodash`, and
neither has `node_modules/lodash`). The log text is byte-identical. If the
agent classified by log pattern alone, both runs would produce the same
diagnosis; they do not — the diagnosis comes from the verification step, not
from the pattern. That is the point of the contrast.

## What the report shows on one screen

Each run's `diagnosis-<run-id>.md` carries, in a single file:

1. **Raw evidence lines** — "Evidence" section, with the exact log lines.
2. **Actual read-only verification** — "Checks run" section, with the
   `checkDependency` result (`declared=…`, `installed=…`) and the
   `node --check` / `file-exists` results.
3. **Diagnosis / stop status** — the category line at the top
   (`Missing module / dependency`, confidence `high`) plus the root cause
   and suggested fix.

## Trace re-runs the conclusion

Each run's `trace-<run-id>.json` records every step (read-log →
scan-hostile → parse-and-classify → verify → diagnose → write-report) with
the check outputs inline, so a reader can re-derive the diagnosis from the
trace alone without re-running the agent.

## Test

`test/agent.test.js` ("cold-start contrast") runs both projects against the
same log on the same machine and asserts the root causes and fixes differ in
exactly the declared-vs-installed direction above. Run it with `npm test`.
