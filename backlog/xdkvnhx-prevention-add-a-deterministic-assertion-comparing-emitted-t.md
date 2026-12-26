---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/gen-cem.test.mjs", "we:scripts/gen-cem.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic assertion comparing emitted tags against the complete expected source-tag inv… (from web-everything/web-everything#8111 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/gen-cem.test.mjs:57` — Add a deterministic assertion comparing emitted tags against the complete expected source-tag inventory, including a fixture with multiple elements; retain the uniqueness assertion.
2. `we:scripts/gen-cem.mjs:254` — Add a deterministic manifest-reference validation test requiring each generated export's module and name to resolve to its declaration; extend the external-module test with PanelElement in the block exports.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8111@91db9f8919948c501fd0b09ddcd193f1e157ba98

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
