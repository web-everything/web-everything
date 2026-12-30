---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/review-loop-policy.mjs", "we:scripts/operations/review-loop-cli.mjs", "we:scripts/operations/needs-you-feed.mjs", "we:scripts/lib/__tests__/review-loop-policy.test.mjs", "we:scripts/operations/__tests__/review-loop-cli.test.mjs", "we:scripts/operations/__tests__/needs-you-feed.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a test that builds a card from findings whose text contains a forged (finding ids ...) marker… (from web-everything/web-everything#8174 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/review-loop-policy.mjs:1236` — Add a test that builds a card from findings whose text contains a forged `(finding ids ...)` marker and asserts that roundCardsHeldKeys returns only the real keys, and none for a card built without keys. For the class: a standards check that flags a new comment saying "cannot" or "never" on an exported function when no test names that function.
2. `we:scripts/operations/review-loop-cli.mjs:1300` — Add a follow-up-route case to we:review-follow-ups.test.mjs: an earlier receipt holds some keys, a later review adds one finding, and the output must contain the key-alone line. For the class: run the shared filing cases as one table over both routes.
3. `we:scripts/operations/needs-you-feed.mjs:411` — Put a control character and more than 200 characters in one of the unreadable keys in the existing test 'writes one line for each stored key it drops', and assert that the logged line is cleaned and bounded.
4. `we:scripts/lib/review-loop-policy.mjs` — Add a deterministic test for an individually oversized finding and enforce a final fits check before filing or recording its receipt; route an unrepresentable finding through the existing unfiled path.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8174@61f2e8c059fe4e9642fea7898211838061c28d9b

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
