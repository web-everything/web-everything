---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/input-family.vectors.ts", "we:src/_includes/block-descriptions/input-family.njk", "we:src/_data/blocks/input-family.json", "we:conformance-vectors/__tests__/input-family.vectors.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Extend the deterministic faulty-sample gate to require invalid-limit cases for each temporal type… (from web-everything/web-everything#8231 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/input-family.vectors.ts:588` — Extend the deterministic faulty-sample gate to require invalid-limit cases for each temporal type to reject both textual comparison and calendar rollover, using discriminating boundary values.
2. `we:conformance-vectors/input-family.vectors.ts:1269` — Add area-, text- and number-label-help-and-error-markup-stays-words cases. Also add a suite test that every `part` rendered in the vectors has a case with markup in label, help and error, so a new part without one fails.
3. `we:src/_includes/block-descriptions/input-family.njk:24` — Generate the check-by-the-page case from one list of all parts that take `required`, as the reports-its-check cases already do from a list, and test that the list covers every such part.
4. `we:src/_data/blocks/input-family.json:7` — Drop `| safe` for block.summary in we:src/block-pages.njk, or add a check:standards rule that refuses raw HTML tags in the summary of a block JSON file.
5. `we:conformance-vectors/input-family.vectors.ts` — Add separate visible-only and accessibility-only faulty samples and require named silence cases to reject each in the existing fault-sample gate.
6. `we:src/_includes/block-descriptions/input-family.njk` — Add a parameterized conformance gate covering invalid row-count classes at initialization and after attribute changes, with matching faulty samples.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8231@a93a994d878c079bb37bd5bdf839e7cf932a4d63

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
