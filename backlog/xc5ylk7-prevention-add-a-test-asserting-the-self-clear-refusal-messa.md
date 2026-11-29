---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/review-set-label.mjs", "we:skills-src/review/SKILL.md", "we:scripts/__tests__/review-set-label.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add a test asserting the self-clear refusal message does not claim the durable comment records a… (from web-everything/web-everything#7680 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/review-set-label.mjs:1561` — Add a test asserting the self-clear refusal message does not claim the durable comment records a human ceremony, or a check:standards retired-phrase rule that runs over runtime strings when a verdict note is reworded.
2. `we:skills-src/review/SKILL.md:357` — A review check that any sentence describing a conditional comment note names the condition ('on a self-clear, ...').

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7680@1eb19b0af6479ff1fc4d1f31225bae07b0e2a67e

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
