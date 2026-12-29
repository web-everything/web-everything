---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/fix-run.mjs", "we:scripts/operations/__tests__/fix-run.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic regression test with distinct advisory comment IDs and identical timestamps a… (from web-everything/web-everything#8155 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/fix-run.mjs:423` — Add a deterministic regression test with distinct advisory comment IDs and identical timestamps and bodies, asserting that the repair posts neither mark nor fix-end for the newer review.
2. `we:scripts/operations/fix-run.mjs:1521` — Add two named cases to we:fix-run-borrowed-fix-end.test.mjs: a refused push followed by a send-back repair posts no mark, and an unpaid send-back repair is not carried as an advisory charge. For the class: a mutation gate on changed boolean guards in scripts/operations that fails when removing one conjunct reddens no test.
3. `we:scripts/operations/fix-run.mjs:86` — A repair-push step that flags a PR description for a refresh when a later commit changes a constant or duration the description names, for example a check that compares durations in the PR body with those in the net diff.
4. `we:scripts/operations/fix-run.mjs` — Add a deterministic regression test with distinct advisory comment IDs and identical timestamps and bodies, asserting that the newer comment prevents completion publication; incorporate comment identity into advisory keys with persisted-record compatibility.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8155@2e60c7c0372f10577f319a416e44181aadfee903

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
