---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/update-branch.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — File a deterministic PR-body gate: when a card's Acceptance asks for a live proof, require an evi… (from web-everything/web-everything#7687 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/update-branch.test.mjs:1` — File a deterministic PR-body gate: when a card's Acceptance asks for a live proof, require an evidence entry (status line, head before and after), or an explicit deferral naming the follow-up step, and use a 40-hex placeholder in the card's command.
2. `we:scripts/operations/__tests__/update-branch.test.mjs` — Add a deterministic PR-body check requiring a named live verification and its refusal result plus before/after head values whenever Acceptance requires live wrong-head proof.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7687@f0decb74b8bbdfc173dec74e588bef0be1c6985a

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
