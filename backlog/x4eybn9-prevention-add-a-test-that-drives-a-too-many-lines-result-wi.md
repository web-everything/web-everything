---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/merge-ai-prs.mjs", "we:scripts/lib/merge-gate-ci.mjs", "we:scripts/__tests__/merge-gate-large-patch.test.mjs", "we:scripts/__tests__/merge-ai-prs.test.mjs", "we:scripts/lib/__tests__/merge-gate-ci.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a test that drives a 'too-many-lines' result with a matching humanClearedSha through the merg… (from web-everything/web-everything#8387 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/merge-ai-prs.mjs:4600` — Add a test that drives a 'too-many-lines' result with a matching humanClearedSha through the merge service and the gate, and asserts the intended outcome and the printed reason. Give this reason its own text, for example 'split this change'.
2. `we:scripts/lib/merge-gate-ci.mjs:229` — Add a gate test with reviewAfterMerge {value:'on'}, a kind A change, a clearable size reason and an oversized netDiffText, expecting review-acceptance to hold.
3. `we:scripts/__tests__/merge-gate-large-patch.test.mjs:5` — Add a lint rule for test files that rejects unused imports and named imports the target module does not export (no-unused-vars and import/named).

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8387@03c1cbe733ae701262cc98797b55d7e626744bd6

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
