---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/main-ci-red-core.mjs", "we:scripts/conveyor/__tests__/main-ci-red-core.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add a tip test with a full-suite smoke, a light-only test and runStatus 'completed' that asserts… (from web-everything/web-everything#7916 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/main-ci-red-core.mjs:339` — Add a tip test with a full-suite smoke, a light-only test and runStatus 'completed' that asserts 'pending'. For the class, run a diff-scoped mutation check that requires each new boolean clause in a CI-proof reader to redden a test.
2. `we:scripts/conveyor/main-ci-red-core.mjs:360` — Add recovery-path cases in which all causes pass and the only defect is one row with no suite on the tip page or on the red page. A diff-scoped mutation check would catch the class.
3. `we:scripts/conveyor/main-ci-red-core.mjs:339` — Add a case to we:main-ci-red-tip.test.mjs with a full suite holding only smoke=success beside a complete light suite and runStatus 'completed', expecting 'pending'. For the whole class, add a changed-line mutation gate over the CI-evidence modules that fails when a new guard clause can be removed with no test failing.
4. `we:scripts/conveyor/main-ci-red-core.mjs:360` — Add one mainRedState case per page with a suite-less marker and otherwise clearing facts, expecting 'red'. The same changed-line mutation gate would catch this class.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7916@4ce8ac4e6006f90bc6cc679cd73e3feef458b258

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
