---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/tooltip.fixture.ts", "we:conformance-vectors/tooltip.vectors.ts", "we:conformance-vectors/dialog.vectors.ts", "we:conformance-vectors/menu.vectors.ts", "we:conformance-vectors/dialog-harness-contract.md", "we:conformance-vectors/__tests__/tooltip.vectors.test.mjs", "we:conformance-vectors/__tests__/dialog.vectors.test.mjs", "we:conformance-vectors/__tests__/menu.vectors.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add the named regression test with identical page and tooltip descriptions, and track their owner… (from web-everything/web-everything#8138 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/tooltip.fixture.ts` — Add the named regression test with identical page and tooltip descriptions, and track their ownership separately during cleanup.
2. `we:conformance-vectors/tooltip.vectors.ts` — Add a parameterized placement matrix covering all four explicit values in LTR and RTL, with separate default and collision cases.
3. `we:conformance-vectors/dialog.vectors.ts` — Add a deterministic focus-restoration matrix covering available, removed, disabled, and hidden openers, with assertions at dialog-closed delivery.
4. `we:conformance-vectors/menu.vectors.ts:257` — Add a case with an aria-disabled button and Control plus Space/Enter, with a faulty sample. As a deterministic gate, have the suite test require that each 'does nothing' rule for disabled items is exercised for every item kind (button, link) times every activation way (press, Enter, Space, with and without a modifier), or that the pair is listed under 'Not graded'.
5. `we:conformance-vectors/dialog.vectors.ts:213` — Add `the-close-control-stopped-twice` with a sample 'closes at the second press on Close without asking', or list it under 'Not graded'. As a gate, let the dialog suite test check that every way to close that has a '-stopped' case also has a '-stopped-twice' case or a 'Not graded' entry.
6. `we:conformance-vectors/dialog.vectors.ts` — Add a deterministic manifest-to-vector coverage gate requiring both directions of reflection for every property marked reflects: true.
7. `we:conformance-vectors/dialog-harness-contract.md` — Require a machine-checked directional coverage matrix for keyboard containment rules, including forward and reverse boundary assertions.
8. `we:conformance-vectors/tooltip.vectors.ts` — Add a deterministic gate comparing supported placement values with vector inputs and explicit placement assertions.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8138@342c7b89deda5b7167d2966cf9def4c64c16d749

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
