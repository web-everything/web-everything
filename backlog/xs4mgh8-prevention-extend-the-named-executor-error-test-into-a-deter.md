---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/heavy-admission.mjs", "we:scripts/readiness/__tests__/heavy-admission-mesa-endings.test.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Extend the named executor-error test into a deterministic CI regression test that checks both row… (from web-everything/web-everything#7974 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/heavy-admission.mjs:1725` — Extend the named executor-error test into a deterministic CI regression test that checks both rows and captured logs for normalized causes.
2. `we:scripts/readiness/heavy-admission.mjs:1346` — Gate changes with parameterized fake-timer tests covering absent, valid, invalid, and oversized wait settings, including observable completion deadlines.
3. `we:scripts/readiness/__tests__/heavy-admission-mesa-endings.test.mjs:147` — Add a deterministic CI test that completes remote execution with a known nonzero code, fails the ending-record write, and asserts the unchanged handled flag and exit code.
4. `we:scripts/readiness/heavy-admission.mjs:1725` — Extend the existing thrown-error test to assert on rows plus log output (its file already has an `everything(f)` helper), and add a lint rule in we:scripts/readiness/heavy-admission.mjs that refuses error.message or error.stderr reaching log() except through errorCode/rowReason.
5. `we:scripts/readiness/heavy-admission.mjs:971` — Invert the default: withhold any detail unless its reason has a registered validator. Add a table test that runs every known reason with a marker string and asserts the marker is absent from rows and log.
6. `we:scripts/readiness/heavy-admission.mjs:974` — Add one parameterised test that injects a marker string through each error source (health read, slot-policy read, target admit, executor throw, executor detail) and asserts it is absent from rows and log.
7. `we:scripts/readiness/heavy-admission.mjs:1437` — Add a test that registers a second SIGHUP listener and expects no raise and exactly one final row, and a fake-timer test that sets WE_HEAVY_CONFIRM_WAIT_MS above 30000 and expects the place to be held at 30 s.
8. `we:scripts/readiness/__tests__/heavy-admission-mesa-endings.test.mjs:199` — Set process.exitCode = 2 instead of calling process.exit(2) in the fixture, and add a lint rule for test fixtures that refuses process.exit straight after a large stdout or stderr write.
9. `we:scripts/readiness/__tests__/heavy-admission-mesa-endings.test.mjs` — Strengthen the named test with a deterministic write-failure fixture, an executor-call assertion, and an exact outcome assertion.
10. `we:scripts/readiness/heavy-admission.mjs:1937` — Add a deterministic regression test that throws a sentinel-bearing executor error and asserts that neither captured logs nor ending rows contain the sentinel.
11. `we:scripts/readiness/__tests__/heavy-admission-mesa-endings.test.mjs:145` — Make the ending-row destination unwritable after successful admission, assert that the executor ran, and assert the exact handled result with exit code 5 in a deterministic regression test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7974@144574bb0f334b15e31a18a9cbf4009f6b4c65db

## Acceptance

- [A1] **Executable** — TODO: a command that fails before this item lands and passes after.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] TODO: what this item deliberately does not do — or `n/a: <why>` when nothing is excluded.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — TODO: the handling, or n/a: <why>.
2. **Truncated reads** — TODO: the handling, or n/a: <why>.
3. **Shared state files** — TODO: the handling, or n/a: <why>.
4. **Fail closed** — TODO: the handling, or n/a: <why>.
5. **Identity scoping** — TODO: the handling, or n/a: <why>.
6. **State over time** — TODO: the handling, or n/a: <why>.
7. **Who wrote it** — TODO: the handling, or n/a: <why>.
