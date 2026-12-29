---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/land-prevention-card.mjs", "we:scripts/lib/review-security-history.mjs", "we:scripts/lib/review-red-team-policy.mjs", "we:scripts/operations/__tests__/review-follow-ups.test.mjs", "we:scripts/operations/__tests__/land-prevention-card.test.mjs", "we:scripts/lib/__tests__/review-security-history.test.mjs", "we:scripts/lib/__tests__/review-red-team-policy.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add deterministic fault-injection tests for the changed internal logging paths, asserting the exp… (from web-everything/web-everything#8165 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/land-prevention-card.mjs:418` — Add deterministic fault-injection tests for the changed internal logging paths, asserting the expected failure kind and absence of a distinctive raw error message.
2. `we:scripts/operations/land-prevention-card.mjs:369` — Set `stdio: ['ignore','pipe','pipe']` in defaultExec and add a test that runs a real failing child in a subprocess and asserts that its stderr text is absent. Add a check:standards rule that flags execFileSync/execSync without an explicit stdio in jobs started through defaultSpawnDetached.
3. `we:scripts/operations/land-prevention-card.mjs:873` — A source-level check (check:standards or a unit test reading the file) that no write/writeErr template in we:scripts/operations/land-prevention-card.mjs interpolates an error message, `reason` or errorReason() except through failureKind().
4. `we:scripts/lib/review-security-history.mjs:20` — Drive the test from the exported REVIEW_LEADS list, with one unmarked comment per entry, so an entry without a case cannot exist.
5. `we:scripts/lib/review-red-team-policy.mjs:141` — Add one case with a security word at depth seven and one with a self-referencing object, both expected to count as security.
6. `we:scripts/operations/__tests__/review-follow-ups.test.mjs` — Add a deterministic, parameterized history-failure test covering missing storage, read failure, and malformed JSON, with explicit assertions that acceptance conversion remains disabled.
7. `we:scripts/operations/__tests__/review-follow-ups.test.mjs` — Add a parameterized regression test for malformed stored JSON and a history-read failure, and run it in the existing test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8165@09e6cfc78d7e34be7ff58d3cb5cb9269f8439ef2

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
