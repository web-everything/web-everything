---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/detail-panel.fixture.ts", "we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/__tests__/detail-panel.vectors.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Compute opened from what a browser does with the drawn address (http, https and javascript lead s… (from web-everything/web-everything#7986 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/detail-panel.fixture.ts:531` — Compute `opened` from what a browser does with the drawn address (http, https and javascript lead somewhere), separate from `allowedLink`. Add a test that `trailDrawn` and `pageDrawn` give `opened: true` for mixed-case, tab-split, password and name-only, and list `opened` for those cases on the two contract lines, so the existing check 'breaks its keys in each case of its line' guards it.
2. `we:conformance-vectors/detail-panel.vectors.ts:341` — The obligation-to-case inventory and check:standards rule planned in backlog card 8758, with 'only http or https' as its own RV-6 clause that needs a deny-list faulty sample. The card is filed but not implemented.
3. `we:conformance-vectors/detail-panel.vectors.ts:351` — The clause inventory of backlog card 8758, with 'no user name' and 'no password' as separate RV-6 entries, each with its own faulty sample. The card is filed but not implemented.
4. `we:conformance-vectors/detail-panel.vectors.ts:333` — The clause inventory of backlog card 8758, with the RV-6 no-fetch clause mapped to both a drawn and a refused address. The card is filed but not implemented.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7986@cdbf59a8d39a26af850f78fc4760ba08ee8ae46e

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
