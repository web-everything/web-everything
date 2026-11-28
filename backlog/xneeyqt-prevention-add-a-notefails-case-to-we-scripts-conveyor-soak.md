---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/rearm-review.mjs", "we:scripts/conveyor/soak/breaks/no-code-resume-spent-rearm.mjs", "we:scripts/conveyor/__tests__/rearm-review.test.mjs", "we:scripts/conveyor/soak/breaks/__tests__/no-code-resume-spent-rearm.test.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Prevention — Add a noteFails case to we:scripts/conveyor/soak/breaks/no-code-resume-spent-rearm.mjs: pr commen… (from web-everything/web-everything#7567 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/rearm-review.mjs:434` — Add a `noteFails` case to `we:scripts/conveyor/soak/breaks/no-code-resume-spent-rearm.mjs`: `pr comment` throws, and the case asserts 0 handoffs and exit 1. Longer term, a lint could require a test reference for comments that promise "even when X fails".
2. `we:scripts/conveyor/soak/breaks/no-code-resume-spent-rearm.mjs:59` — Use a marker unique to the CLI block, for example the `no-code authorization unreadable; operator inspection required` reason string. Or have `fixPresent` run the probe instead of grepping source.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7567@0a8c8734b3a7e8d6d310d09dc564dcb1f4451a32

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
