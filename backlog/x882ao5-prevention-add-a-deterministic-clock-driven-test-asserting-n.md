---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/live-reports-rt-owed.test.mjs", "we:scripts/live-reports.test.mjs", "we:tools/live-adapters/clear-reports.mjs", "we:tools/live-adapters/__tests__/clear-reports.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic clock-driven test asserting no retry before one hour and a retry when that interval e… (from plateauapp/plateau-app#389 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/live-reports-rt-owed.test.mjs:149` — Add a deterministic clock-driven test asserting no retry before one hour and a retry when that interval expires, including after restart.
2. `we:scripts/live-reports.test.mjs:168` — Write the 41 words out literally in the test and compare them with WEAKNESS_FORMS. As a wider gate, a check:standards rule could flag it.each over a constant imported from the module under test when no literal expectation stands beside it.
3. `we:tools/live-adapters/clear-reports.mjs` — Add a deterministic halted-writer regression test that pauses recovery before its empty rewrite, completes show/take, resumes recovery, and asserts the new word still counts; serialize or conditionally perform the recovery rewrite.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#389@cfccd64a800d418935cbfc8932b829182730a93f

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
