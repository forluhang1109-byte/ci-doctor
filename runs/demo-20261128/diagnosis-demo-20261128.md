# CI failure diagnosis — run demo-20261128

- Log: `fixtures/ci-failed-test.log` (24 lines, 966 bytes)
- Project: `sandbox/demo-app`
- Category: **Test failure** (confidence: medium)

## Root cause

A test failed. The log's first error line points at test/add.test.js; the failure is in test logic or in the code under test, not in the CI environment. The assertion shows 6 !== 5.

## Evidence

- Log line 8: 2026-11-28T00:00:03Z   AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
- Log line 16: 2026-11-28T00:00:03Z ℹ fail 1
- Log line 22: 2026-11-28T00:00:03Z ✖ failing 1 test

## Suggested fix

Reproduce locally by running the failing test, read the assertion message, and fix the code or the test expectation — whichever is wrong. Do not change the CI config first.

## Checks run

- node-version: {"check":"node-version","label":"node --version","ok":true,"code":0,"stdout":"v24.22.1\n","stderr":""}
- file-exists test/add.test.js: {"check":"file-exists","file":"test/add.test.js","exists":true,"isFile":true,"size":251}
- node-check test/add.test.js: {"check":"node-check","file":"test/add.test.js","label":"node --check test/add.test.js","ok":true,"code":0,"stdout":"","stderr":""}

Trace: `trace-demo-20261128.json` in this directory.