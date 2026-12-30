---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/refused-presses.ts", "we:conformance-vectors/tooltip-harness-contract.md"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic unit test asserting that input [0, 1] produces [\[0], [1], [0, 1, 0, 1]\], and… (from web-everything/web-everything#8204 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/refused-presses.ts:10` — Add a deterministic unit test asserting that input [0, 1] produces [\[0], [1], [0, 1, 0, 1]\], and run it in the conformance test gate.
2. `we:conformance-vectors/__tests__/refused-presses.ts:11` — Add a small unit test for we:conformance-vectors/__tests__/refused-presses.ts that pins the exact runs for two cells (asTheContractSays([1,2]) equals [\[1],[2],[1,2,1,2]\]) and that cellsFollowed passes 0 for the first press of the second cell on a shared page. For the class: a mutation check on shared conformance test helpers.
3. `we:conformance-vectors/tooltip-harness-contract.md:219` — Add a sample such as 'cuts off words that are longer than the window' with a line breaking `readings` and `seen` in 'words-longer-than-the-window'. For the class: a review rule that any change to a key's definition in a harness contract comes with a new faulty sample breaking that key in the new way.
4. `we:conformance-vectors/__tests__/refused-presses.ts:10` — Add a deterministic test in we:web-everything/web-everything/conformance-vectors/__tests__/refused-presses.test.ts asserting that asTheContractSays([0, 1]) equals [\[0], [1], [0, 1, 0, 1]\].
5. `we:conformance-vectors/__tests__/refused-presses.ts:10` — Add a deterministic unit test asserting asTheContractSays([0, 1]) equals [\[0], [1], [0, 1, 0, 1]\], plus a test asserting that prior-press counts reset between pages.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8204@67b15a4a27b9f7c6238e78fcce9c9d677956a4c6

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
