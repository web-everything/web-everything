---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/fix-run.mjs", "we:scripts/operations/__tests__/fix-run.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic test named 'carries at most one earlier charge across repeated debt replaceme… (from web-everything/web-everything#8155 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/fix-run.mjs:1516` — Add a deterministic test named 'carries at most one earlier charge across repeated debt replacements' in we:scripts/operations/__tests__/fix-run-borrowed-fix-end.test.mjs; assert the persisted record contains only one non-nested earlier charge after multiple replacements.
2. `we:scripts/operations/fix-run.mjs:1449` — Put the carry-over inside the pending-record store: a write or clear that would replace an unpaid push debt must merge it or refuse. Add a named test 'an evidence-only repair keeps the unpaid debt of an earlier push' in we:fix-run-borrowed-fix-end.test.mjs. File as a backlog item.
3. `we:scripts/operations/fix-run.mjs:1519` — Extract one pure predicate for 'this record is an unpaid advisory charge', use it in both places, and pin it with a table test over send-back, merge, ci-heal, marked, not-rearmed and a second carry. A mutation check on changed conditions in we:scripts/operations/fix-run.mjs would catch the class. File as a backlog item.
4. `we:scripts/operations/fix-run.mjs:1516` — Add a deterministic test covering several unpaid replacements and asserting that the stored record contains at most one earlier charge with no nested predecessor.
5. `we:scripts/operations/fix-run.mjs:1516` — Add a deterministic test performing several unpaid replacements and asserting the exact retained earlier charge, its original timestamp, and the absence of nested earlier records; run it in the existing test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8155@e83e2f44f3b342be6bdac73bef15cb84040531e2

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
