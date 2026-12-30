---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/stepper.njk", "we:conformance-vectors/input-family.vectors.ts", "we:conformance-vectors/__tests__/input-family.vectors.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add the named page-integration test to the deterministic test gate, asserting that final outer co… (from web-everything/web-everything#8214 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/stepper.njk:47` — Add the named page-integration test to the deterministic test gate, asserting that final outer completion cannot submit while the required inner flow remains unfinished.
2. `we:conformance-vectors/input-family.vectors.ts:494` — Add markup cases for an own option (at render and when added or reworded later), a group name, the placeholder, and the select's label, help and error, with one faulty sample per source. As a gate, a suite check that every rule saying "never HTML" has a markup case for each string source in the block's JSON.
3. `we:src/_includes/block-descriptions/stepper.njk:47` — Add the proposed deterministic page-integration test to the browser test gate, covering both submission suppression and the unfinished-work explanation.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8214@aa14115fca464d3ab3eaacbb5f9355a84913314d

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
