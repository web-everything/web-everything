---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-story.vectors.ts", "we:src/_includes/block-descriptions/record-strip.njk", "we:src/_includes/block-descriptions/record-table.njk", "we:tests/interaction/fixtures/change-in-place.mjs", "we:conformance-vectors/picture-pair.vectors.ts", "we:conformance-vectors/__tests__/record-story.vectors.test.mjs", "we:tests/interaction/fixtures/__tests__/change-in-place.test.mjs", "we:conformance-vectors/__tests__/picture-pair.vectors.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add the equality input and a faulty sample using a strict comparison to the existing deterministi… (from web-everything/web-everything#8161 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-story.vectors.ts:272` — Add the equality input and a faulty sample using a strict comparison to the existing deterministic conformance tests.
2. `we:src/_includes/block-descriptions/record-strip.njk:36` — Add deterministic sizing cases with non-default property values and faulty samples that ignore each property.
3. `we:src/_includes/block-descriptions/record-table.njk:97` — Add a shared browser conformance test covering hidden mount and reveal for each record part that measures its container.
4. `we:conformance-vectors/record-story.vectors.ts:92` — Add '/tries/2' to `nowhere`, or ask `tabStops`, with a faulty sample 'keeps the link of a hidden title'. For the class: a suite check that for each row with a hidden title, every host-given address of that title is named in `nowhere` or settled by `tabStops`.
5. `we:tests/interaction/fixtures/change-in-place.mjs:126` — Run the existing cases 'a change while the page still comes in' and 'before there is a body' against we:tests/interaction/fixtures/change-in-place.mjs too, or let the fixture import the hiding step from the published example so that one test covers both.
6. `we:conformance-vectors/picture-pair.vectors.ts:76` — One test that passes an array with its own iterator or a changing place, and expects `takenOut` in the result to be the list that was checked.
7. `we:src/_includes/block-descriptions/record-strip.njk:35` — A `check:standards` rule that every custom property named in a block's rules appears in that block's harness contract, either in a case or under 'Not graded'.
8. `we:src/_includes/block-descriptions/record-strip.njk:36` — Require new normative sizing clauses to reference named cases in a machine-checked coverage manifest, including default and explicit-value assertions.
9. `we:src/_includes/block-descriptions/record-table.njk:98` — Add a shared hidden-to-visible conformance case and require each applicable record suite to reference it through a deterministic coverage check.
10. `we:src/_includes/block-descriptions/record-strip.njk:36` — Add a deterministic contract-coverage gate requiring each new behavioral promise to reference a named test and observable assertions.
11. `we:src/_includes/block-descriptions/record-table.njk:98` — Require shared behavioral guarantees to map to named lifecycle tests for each applicable record part through a deterministic coverage gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8161@49faa28f5e7c9949fff09b43fc3f4dabfee9a109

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
