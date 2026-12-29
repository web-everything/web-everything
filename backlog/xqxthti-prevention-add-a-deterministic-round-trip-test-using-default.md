---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/fix-run.mjs", "we:scripts/operations/__tests__/fix-run.test.mjs"]
dateOpened: "2026-12-28"
tags: []
---

# Prevention — Add a deterministic round-trip test using defaultPendingRearm.write/read and feed the recovered r… (from web-everything/web-everything#8155 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/fix-run.mjs:103` — Add a deterministic round-trip test using defaultPendingRearm.write/read and feed the recovered record into runFixCli; assert that the original review permits completion and a newer changes verdict prevents it.
2. `we:scripts/operations/fix-run.mjs:974` — Save the pushing run's repair kind and merge flag in the pending record and read them on recovery. Add a table test that crosses each recovering launch kind with an owed advisory push and asserts exactly one mark.
3. `we:scripts/operations/fix-run.mjs:419` — Add a test where an advisory changes note from an unknown login arrives during the repair, asserting that the mark and fix-end are still posted. More broadly, a check that each new caller of trustedAdvisoryComments has an untrusted-author case.
4. `we:scripts/operations/fix-run.mjs:103` — Add a round-trip test with defaultPendingRearm on a temporary directory: write with a review key, read it back and assert the key. Use that store in one recovery test.
5. `we:scripts/operations/fix-run.mjs:983` — Add the deterministic during-repair send-back regression test to the required test suite, asserting that no advisory mark is posted and the advisory episode count remains unchanged.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8155@c0d9afcf6b8826a7456405c108f7b97e7c43dbdb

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
