---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/run.test.mjs"]
dateOpened: "2026-12-13"
tags: []
---

# Prevention — A review lens or prep rule: every clause of a multi-clause allow rule (each && term) gets its own… (from web-everything/web-everything#7840 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/run.test.mjs:203` — A review lens or prep rule: every clause of a multi-clause allow rule (each `&&` term) gets its own mutant in the Test plan, and the negative case must pass every other clause so it fails only on the one under test. Here that means aiming the `.vite` link at `REPO/node_modules/.vite`.
2. `we:scripts/operations/__tests__/run.test.mjs:192` — Record each mutant's actual red or green result in the PR body, produced by a script rather than by hand. That would have shown M5 surviving, and the redundant layer could then get its own test (e.g. an empty outside dir behind a root link) or be documented as defense-in-depth.
3. `we:scripts/operations/__tests__/run.test.mjs` — Use a deterministic invalid fixture root, such as tmpdir itself, and add a test asserting the same boundary behavior for a repository located beneath tmpdir.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7840@fb77763213434cc2092936143948be8791c82b29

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
