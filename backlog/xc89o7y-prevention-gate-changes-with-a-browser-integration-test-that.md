---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/data/detail.ts", "we:src/plateau/data/detail.css", "we:src/plateau/types/reviews/details.ts", "we:src/plateau/data/detail.test.ts", "we:src/plateau/data/__tests__/detail.test.mjs", "we:src/plateau/types/reviews/__tests__/details.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Gate changes with a browser integration test that opens a list and entry, invokes Back twice, and asserts… (from plateauapp/plateau-app#347 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/data/detail.ts:5` — Gate changes with a browser integration test that opens a list and entry, invokes Back twice, and asserts the destination and preservation of the mounted page.
2. `we:src/plateau/data/detail.css:4` — Add a browser-test gate asserting panel form, visibility, target bounding rectangles, and hit testing at both stated widths.
3. `we:src/plateau/data/detail.ts:429` — Gate the redraw mechanism with a test that expands a list, focuses and scrolls its content, supplies an equivalent snapshot, and asserts retained DOM identity and interaction state.
4. `we:src/plateau/data/detail.ts:457` — Give we-detail-panel a public clear() (or have close() empty it) and use it here. Extend the switch-off test in we:src/plateau/data/detail.test.ts with an entry that has a `state`, and assert that the whole panel's textContent holds nothing of the record.
5. `we:src/plateau/types/reviews/details.ts:273` — Add one shared test that opens every list of every source with `of` set to constructor, __proto__ and junk text, and expects null or a normal list without a throw. Return null for an `of` that is not in the list's own closed set.
6. `we:src/plateau/data/detail.test.ts:198` — Add an import rule (lint or check:standards) that lets details files, we:closed.ts and we:all.ts import only onThisComputer from data/live, and nothing from stored-keys.
7. `we:src/plateau/data/detail.ts` — Add a deterministic interaction test that focuses and scrolls an expanded panel, delivers equivalent snapshots, and asserts the same focused node, scroll position, and expanded rows remain.
8. `we:src/plateau/data/detail.ts` — Add a deterministic browser test that focuses and scrolls an expanded detail list, delivers an equivalent snapshot, and asserts those states remain intact.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#347@56d937e0dc929156824f6767a8aed80c9eacb141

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
