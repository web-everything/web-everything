---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/merge-owner-check.test.mjs", "we:scripts/lib/merge-owner-check.mjs", "we:scripts/lib/run-in-group.mjs", "we:scripts/lib/pr-merge-gate.mjs", "we:scripts/lib/__tests__/run-in-group.test.mjs", "we:scripts/lib/__tests__/pr-merge-gate.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Pass the isolation variables explicitly and add a regression test asserting the account home insi… (from web-everything/web-everything#8241 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/merge-owner-check.test.mjs` — Pass the isolation variables explicitly and add a regression test asserting the account home inside this exact subprocess fixture.
2. `we:scripts/lib/__tests__/merge-owner-check.test.mjs` — Add a deterministic transport-options assertion for an ownership-checked enqueue with no timeout override.
3. `we:scripts/lib/merge-owner-check.mjs:72` — On ENOENT at the fixed place, call lstat on the path and treat an existing entry as a broken setting. Add a named test to the 'the file at the fixed place' group that creates a dangling link and expects a hold.
4. `we:scripts/lib/run-in-group.mjs:1` — Add the runner to GUARD_FLOOR, and add a source-scan test that requires every module we:scripts/lib/pr-merge-gate.mjs and we:scripts/lib/merge-owner-check.mjs import or start directly to match GUARD_FLOOR, as is already done for the review and auditor lists.
5. `we:scripts/lib/pr-merge-gate.mjs:368` — Add a test in we:merge-ai-prs-prestage.test.mjs (drain-direct strategy): the merge call throws `{endedAtLimit:true}`, the first check shows OPEN, the next pass shows MERGED, and the post-land follow-up must still run. Alternatively, stop timing direct merges at all.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8241@5bd9c38b771a2773ec40714dcba2f22b6aad956b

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
