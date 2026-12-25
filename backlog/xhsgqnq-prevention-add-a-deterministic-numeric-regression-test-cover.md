---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/view-docs/totals.ts", "we:src/plateau/view-docs/render.ts", "we:src/plateau/data/live.ts", "we:src/plateau/view-docs/__tests__/totals.test.mjs", "we:src/plateau/view-docs/__tests__/render.test.mjs", "we:src/plateau/data/__tests__/live.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic numeric regression test covering widely separated magnitudes and perform range-safe r… (from plateauapp/plateau-app#344 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/view-docs/totals.ts:80` — Add a deterministic numeric regression test covering widely separated magnitudes and perform range-safe rational conversion with rounding after division.
2. `we:src/plateau/view-docs/render.ts:38` — Add a CI renderer test using hidden cells containing extra metadata and partial cells, asserting rendered text and graphical attributes.
3. `we:src/plateau/view-docs/totals.ts:13` — Add a deterministic CI test for a branching dependency graph below TOTAL_LIMIT that exceeds PART_LIMIT, alongside an accepted boundary case.
4. `we:src/plateau/view-docs/render.ts:40` — A table-driven render test that draws every part kind with a hidden cell that also holds a value, count and form, and with a partial cell, asserting on the text and attributes; plus a check that each display vector is run through we:src/plateau/view-docs/render.ts.
5. `we:src/plateau/data/live.ts:366` — Extend we:figures-first.test.ts: press the notice's button in the unsent-text case and assert one reload, and assert that title and figure lookups are empty after a kind is taken off.
6. `we:src/plateau/view-docs/render.ts:458` — Include array inputs of record parts in the table-driven hidden-cell render test, and route every cell read in we:src/plateau/view-docs/render.ts through one accessor, with a lint rule against reading .value elsewhere in the file.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#344@5e1cca57e840c0019bb076dda2a3f4a350b9a9a5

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
