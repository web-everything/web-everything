---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/__tests__/shard-assign.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — File a deterministic regression in this test suite that supplies a tracked directory symlink and… (from web-everything/web-everything#8047 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/__tests__/shard-assign.test.mjs:109` — File a deterministic regression in this test suite that supplies a tracked directory symlink and asserts that freshness validation rejects a removal entry for its existing descendant.
2. `we:scripts/ci/__tests__/shard-assign.test.mjs:309` — In ciWorkflowProblems, refuse a truthy `continue-on-error` on the job or step of every blocking suite, with an explicit exception for we:live-tests.yml:live, and add step and job variants to the existing mutation table in `refuses missing, disabled or replaced execution`.
3. `we:scripts/ci/__tests__/shard-assign.test.mjs:190` — Add an Executable acceptance item to #8760: the merge scan holds for human review any pull request that adds a NOT_RUN entry, comparing base and head entries, with a named case in we:scripts/__tests__/pr-merge-gate.test.mjs. Also reconcile the card's edge case 3 with the list that now exists.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8047@38ae2704e6c9f5f20cbdd2226a821a34615926da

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
