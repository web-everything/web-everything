---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router.njk"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add the two proposed cases to the browser-test gate, asserting unchanged guard invocation counts… (from web-everything/web-everything#8177 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router.njk:653` — Add the two proposed cases to the browser-test gate, asserting unchanged guard invocation counts after response completion and successful navigation on the next step.
2. `we:src/_includes/block-descriptions/router.njk:653` — Add a parameterized browser test for 204 and attachment responses that asserts no additional visit after completion, then verifies a subsequent navigation works; run it in CI.
3. `we:src/_includes/block-descriptions/router.njk:653` — Add a parameterized browser regression test for 204 and attachment responses that checks the guard or loader invocation count after response completion and confirms a subsequent navigation still works.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8177@64abc67268dd6085b22f90d8c0713d3cf00a8b76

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
