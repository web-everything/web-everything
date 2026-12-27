---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/__tests__/detail-panel.vectors.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add ['11', ...ids(1, 10)] to the refused lists at we:detail-panel.vectors.test.ts:315. For the wh… (from web-everything/web-everything#8139 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/detail-panel.vectors.ts:87` — Add `['11', ...ids(1, 10)]` to the refused lists at we:detail-panel.vectors.test.ts:315. For the whole class, add a gate that removes each `&&` or `||` operand in the judge functions `keepsTheLimit` and `judgeDetailPanel` in turn, and requires a named test to redden.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8139@9a2a50de96494d91d499080f87eb7d7c6f4ad5af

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
