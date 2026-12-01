---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lane-pool.mjs", "we:scripts/__tests__/lane-pool-acquire-branch-missing.test.mjs", "we:scripts/__tests__/lane-pool.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add a review-lens rule: when a build narrows a condition written in the prep's Design ruling or A… (from web-everything/web-everything#7712 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lane-pool.mjs:2721` — Add a review-lens rule: when a build narrows a condition written in the prep's Design ruling or Acceptance, the PR must name the deviation and add a test for the exempted negative case (here, `--branch=main` against an origin without `main`, which should refuse or be explicitly pinned as old behaviour). Separately, file a small card to either drop the exemption or test it with an origin lacking `main`.
2. `we:scripts/__tests__/lane-pool-acquire-branch-missing.test.mjs:1` — Add a write-gate on the PR template or land check: if the prep's Acceptance contains a 'LIVE proof' item, require a matching 'Live proof:' section in the PR body before landing.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7712@1f85310f190a50562b7b904d791a5102e4140154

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
