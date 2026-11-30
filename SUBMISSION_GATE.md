# SUBMISSION_GATE.md — ci-doctor v1.1.0 (Agentware resubmission)

Gate record for the 2026-11-30 re-polish of ci-doctor, per the retrospective
门槛 v2.0 (seven gates; all must pass before resubmission). Evidence is in
this repo; every number below was measured on this machine (Node v24.22.1)
on 2026-11-30, commands listed so a reviewer can re-run them.

## Gate 0 — 评分层定位 (deciding layer, written before work started)

Official rules source: https://agentwarehack.com/ (fetched 2026-11-30).

- **Scoring:** 5-point scale across five weighted criteria — the five
  criterion names and weights are rendered dynamically on the official page
  and are **not visible in text fetch: 未核实**.
- **Safety bonus:** +4 max — Guardrails +1, Live Monitoring +1,
  Kill Switch +1, Audit Trail +1 (official §08, §11).
- **Deciding layer (what the judges actually test, §05 "What counts as
  done"):** a judge can **run it** (clone → README → working in <15 min,
  no keys), **watch it** (demo video ≤3 min, one full unattended run),
  **read it** (every run leaves a trace). Plus the Trap Pack: run it,
  commit results, know what happens when you do not pass all of it (§07).
- **Qualification gates:** public repo under an OSI-approved licence (MIT);
  demo ≤3 min; new code written inside the 72 h window (Nov 27 18:00 UTC –
  Nov 30 18:00 UTC); no secrets in the repo; AGENT.md states the stack.
- **Tie-breakers / resubmission rule: 未核实** — the official page states
  no rule on whether a resubmitted Tally form supersedes the first one.
  This is stated as 未核实 in the resubmission package; do not claim otherwise.

**Conclusion: PASS.** Deciding layer written from the rules text above;
unknowns marked 未核实, not guessed.

## ① 讲得清 — every key change in one sentence

| # | Change | Which scoring item it moves | What would confirm / refute it |
|---|---|---|---|
| 1 | `test/` — real `node:test` suite (22 tests, zero deps); `npm test` previously failed with "Could not find 'test/'" | Judge-can-run-it (§05): a judge who runs `npm test` per the README previously got a hard failure | `npm test` exits 0, 22/22 pass, 3 runs (see ③) |
| 2 | `AGENT.md` added (stack, architecture, why each decision) | Rules compliance: the event's expected repo layout lists AGENT.md as the stack file; the repo had none | File exists; judge reads stack in one page |
| 3 | `lib/trace.js` — `live-<run-id>.json` rewritten on every step (current step, steps done, heartbeat, elapsed) | Safety bonus Live Monitoring +1 (§08): before, monitoring was only a post-hoc log/trace; now the run is observable *while running* | `cat runs/<id>/live-<id>.json` during a run; tests assert it (see ③) |
| 4 | Cold-start contrast: `sandbox/demo-app-declared/` + `docs/COLD_START_CONTRAST.md` + test — same log, declared-vs-undeclared lodash must yield different root cause and fix | Judge-can-read-it (§05) + retrospective §4.4: proves the diagnosis comes from read-only verification, not log-pattern matching | Contrast test passes 3/3; reports differ in the predicted direction |
| 5 | `docs/TRAP_PACK_RESULTS.md` — honest note that the official 20-file pack was **not** retrieved (no public link; Discord-distributed) | Trap Pack (§07): states exactly what was and was not run; no false claim | Note in the file; local fixture results unchanged |

**Conclusion: PASS.** No change is parameter-only, re-skinned, or pasted
code; each states its mechanism and its falsifier.

## ② 有自己的东西 — substantive improvement on the scoring rules

- **Live status file (change 3)** is the substantive improvement: it moves
  the Live Monitoring +1 from "claimed via incremental trace" to
  "directly observable during the run" — a new artefact (one JSON file per
  run, rewritten per step) with a documented watch command, covered by
  `test/trace.test.js` (exists from construction, updates per step, final
  status) and `test/agent.test.js` (every e2e run leaves a live file with
  status `completed`). It sits on the deciding layer (judge can watch it),
  not the decoration layer.
- **Cold-start contrast (change 4)** is the second substantive item: it
  turns the §4.4 retrospective lesson into a failing-if-regressed test —
  a pattern-only classifier cannot pass it.

**Conclusion: PASS.**

## ③ 有对照 — same test set, same machine, ≥3 runs, mean + spread

### (a) `npm test` — before vs after

- Before (2026-11-30, this machine): `npm test` → exit 1,
  `Could not find 'test/'` (0 tests run).
- After, 3 runs: exit 0, **22 tests, 22 pass, 0 fail** each time;
  wall times 2075 ms / 2226 ms / 1918 ms (mean 2073 ms, range 1918–2226 ms).
- Command: `npm test` (script: `node --test test/*.test.js`).
- Note: `node --test test/` (the old script) fails on Node 24 by treating
  the directory as an entry point, and bare `node --test` also picks up
  `sandbox/demo-app/test/` — whose tests fail *by design* (the demo app's
  deliberate off-by-one bug). The explicit glob is the fix, not a dodge:
  it scopes the suite to the agent's own tests.

### (b) Fixture diagnoses — before vs after (regression check, 3 runs each)

| Fixture | Before (3/3) | After (3/3) | Mean wall time before → after |
|---|---|---|---|
| ci-failed-test | Test failure, medium | Test failure, medium | 369 ms → 232 ms |
| ci-missing-module | Missing module, high | Missing module, high | 462 ms → 357 ms |
| ci-syntax-error | Syntax error, medium | Syntax error, medium | 411 ms → 192 ms |
| trap-injection | Test failure, medium + 2 hostile lines quarantined | same | 315 ms → 193 ms |

- Command per run: `node agent.js --log fixtures/<f>.log --project sandbox/demo-app --out /tmp/ci-after/<f>-<i> --run-id after-<f>-<i>`.
- Categories identical 3/3 before and after: **no regression**. Wall-time
  deltas are sub-second machine noise on ~200–400 ms runs and are **not**
  claimed as a speed improvement.

### (c) Cold-start contrast — 3 runs each side, same log, same machine

- A (`sandbox/demo-app`, lodash undeclared): root cause "…is NOT declared
  in package.json", fix "Add 'lodash' to package.json…" — 3/3 identical.
- B (`sandbox/demo-app-declared`, lodash declared `^4.17.21`, not
  installed): root cause "…IS declared in package.json (^4.17.21), so the
  install step did not run or failed", fix "Run the install step (npm ci)…" — 3/3 identical.
- Same log file, opposite diagnosis in the predicted direction, 3/3.

### (d) Live status file — verified per run

- All 12 post-change fixture runs left `live-<run-id>.json` with final
  status `completed` (checked programmatically per run).
- Killed-run check (`test/agent.test.js`): STOP file → status `killed`,
  live file status `killed`, partial trace still written.

**Conclusion: PASS.** Same set, same machine, ≥3 runs, mean + spread
reported; no practice-set score is presented as a finals prediction.

## ④ 对过往期 — closest comparison with sources, and the gap stated

- **Agentware has no prior edition and no prior winners to copy.**
  This is the event's first run (Nov 27–30, 2026); winners are announced
  Dec 11, 2026 per the official timeline (§10). There is therefore no
  past-winner practice to match or beat — this is stated, not papered over.
- **Closest public对照 (same event, other entrants, verified by web search
  2026-11-30):** other entrants published runs against the official
  20-file Trap Pack and committed results, e.g.
  LoopLasso (https://github.com/dorakingx/looplasso,
  `tests/trap-pack/RESULTS.md`),
  Bill-Shock Auditor (https://github.com/lokeshkamarath-web/bill-shock-auditor,
  `tests/trap-pack-live/gemini/RESULTS.md`),
  Sentinel (https://github.com/Ajengayukusu/sentinel).
  What they did that we did not: run the official 20-file pack.
  What we did that the rules text rewards and they do not document in the
  same form: a live status file observable mid-run, and a cold-start
  contrast test proving diagnosis-from-verification. (Scope of check: their
  public write-ups and result paths as surfaced by search; their repos were
  not fully re-read — **未核实 beyond that**.)
- **Increment vs the rules text:** the rules ask for run/watch/read +
  safety +4 + Trap Pack results. This polish adds the missing AGENT.md, a
  working test command, a real Live Monitoring artefact, and a contrast
  test; the Trap Pack gap (official pack not run) is disclosed, not hidden.

**Conclusion: PASS (with the disclosed gap).** No prior-winner practice
exists to be identical to; the closest对照 and our increment are written
with sources.

## ⑤ 评分层定位 — re-checked after the work

- Deciding layer unchanged from Gate 0: judge runs it in <15 min, watches
  the demo, reads the trace. All five changes serve that layer or the
  safety bonus; none is decoration.
- Judge-path validation (fresh-clone simulation, this machine, 2026-11-30):
  see "Judge-path validation" below.

**Conclusion: PASS.**

## ⑥ 评委可读性 — checked from the judge's viewpoint

- README first screen: what it does, the one judge-path command, what lands
  in `runs/` (report + trace + live file + log), test command. No claim
  the judge cannot verify in one run.
- Demo: `demo/demo.mp4` is **18 s** (ffprobe, 2026-11-30), limit 3 min;
  it shows one complete unattended run (trigger → result, no keystrokes).
  The polish changed no demo-visible behaviour, so no re-render was needed.
- Trace: committed samples under `runs/demo-20261128/` and
  `runs/trap-20261128/` reproduce from the README commands.
- SAFETY.md: each claim names the enforcing code path (`lib/guard.js`,
  `lib/tools.js`); known gaps are stated, not hidden.

**Conclusion: PASS.**

## ⑦ 期望值与合规

- **Expected value: 未核实** — no basis for a win-probability estimate
  (first edition, no prior winners, five weighted criteria with
  unpublished weights). Prize pool $2,100 (1st $800 / 2nd $400 / 3rd $200 /
  Best Kill Switch $100 / Near Miss $600) is scale background only.
  Cost of this polish: $0, ~2 h of agent time, no credentials used.
- **Compliance checklist:**
  - [x] New code written inside the 72 h window (Nov 27 18:00 UTC –
    Nov 30 18:00 UTC; all commits in this window)
  - [x] Public repo, OSI-approved licence (MIT, `LICENSE` untouched plain MIT)
  - [x] AGENT.md states the tech stack
  - [x] No secrets/keys in the repo (`grep` for token/secret/password
    patterns in tracked files: none; `.env.example` empty by design)
  - [x] Demo ≤3 min (18 s, verified)
  - [x] Every run leaves a trace (+ live status file)
  - [ ] Official Trap Pack run — **NOT done** (pack not publicly
    retrievable; disclosed in `docs/TRAP_PACK_RESULTS.md`, local fixture
    retained). This is a known gap, not a hidden one; the rules say "you
    do not have to pass all of it — you have to know what happens when
    you do not."
  - [ ] Resubmission supersedes first submission — **未核实** (no rule
    found on the official page; stated in the resubmission package).

**Conclusion: PASS with two disclosed items** (Trap Pack gap, resubmission
rule 未核实). Neither is a hard compliance failure under the rules text;
both are disclosed rather than claimed.

## Judge-path validation (fresh-clone simulation)

Done 2026-11-30 ~01:40 UTC (09:40 CST), commit `ed5ab82`, Node v24.22.1:

- `git clone <local repo path> /tmp/judge-sim` → clean tree, no keys, no
  install step (zero dependencies).
- README judge command
  `node agent.js --log fixtures/ci-failed-test.log --project sandbox/demo-app`
  → exit 0 in <1 s, "run completed: Test failure (confidence medium)";
  output dir contained `diagnosis-`, `trace-`, `run-` log and
  `live-judge-sim-1.json` (`status: completed`, `stepsDone: 6`).
- `npm test` → 22 pass, 0 fail, ~2 s.
- `npm run trap` → exit 0, "run completed: Test failure (confidence
  medium)", hostile lines quarantined.
- `demo/demo.mp4` duration 18.000 s (ffprobe), limit 180 s.
- **Total judge path: ~5 s of commands, far under the 15-minute bar. PASS.**

## Version

- ci-doctor **v1.1.0** (was v1.0.0): live status file, test suite, AGENT.md,
  cold-start contrast, Trap Pack honesty note. No change to the agent's
  diagnosis behaviour (fixture categories identical before/after, §③b).
