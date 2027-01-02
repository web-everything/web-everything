---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/settings/merge-gate.json", "we:scripts/lib/direct-merge-red-team.mjs", "we:scripts/lib/change-kind.mjs", "we:scripts/merge-ai-prs.mjs", "we:scripts/pr-land.mjs", "we:scripts/lib/__tests__/direct-merge-red-team.test.mjs", "we:scripts/lib/__tests__/change-kind.test.mjs", "we:scripts/__tests__/merge-ai-prs.test.mjs", "we:scripts/__tests__/pr-land.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add we:src/delivery/delivery-rules.js to the plateau-app list. Add a check that fails when a list… (from web-everything/web-everything#8390 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/settings/merge-gate.json:8` — Add `we:src/delivery/delivery-rules.js` to the plateau-app list. Add a check that fails when a listed 'keys and secrets' file imports a module the list calls kind A, or when a kind A file exports a name with redact or published in it.
2. `we:scripts/lib/direct-merge-red-team.mjs:75` — Return the labels from `readKind` and apply `sendBackReason` and `redTeamLabelHoldReason` to them. Add a case 'a hold label arrives in the last read' to the describe block 'the last read of a request that merges without evidence because it is kind A'.
3. `we:scripts/lib/change-kind.mjs:75` — Either let a general `off` in the same or a later layer win over a repository's `on`, or say in the settings comment that `off` does not reach repositories with their own value. Pin the chosen behaviour with a named case in `we:change-kind.test.mjs`.
4. `we:scripts/merge-ai-prs.mjs:8238` — Add a case where the last look at one half fails once and then succeeds, and assert that no request of the couple merges in that pass.
5. `we:scripts/pr-land.mjs:1702` — Make `forRepo` required in `loadReviewAfterMerge`, so that a call without it gives `off`, or add a standards check that refuses a call without it outside tests.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8390@5aa904c2605198fe324a40923c5b9865e2269cf6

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
