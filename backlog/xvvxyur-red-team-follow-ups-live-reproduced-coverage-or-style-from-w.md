---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/detail-panel.vectors.ts"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8139 (head 9a2a50de9)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8139 (reviewed head `9a2a50de96494d91d499080f87eb7d7c6f4ad5af`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/detail-panel.vectors.ts:76` — (failing-input, degraded) The paginated-list case accepts an initial batch begun only at more-rows
   - Scenario: Run read-ahead-in-a-list-loaded-by-pages with no reads at render. At more-rows, read IDs 1 through 10 with shown:null and running:false; then choose 8 and read {id:'8',shown:'8',running:false}. The judge returns passed:true. These reads began after the first drawing while no row was shown, so they should fail readsBegun. The transcript records no step boundary distinguishing this forbidden batch from permitted initial reads.
   - Class: live-reproduced (basis: A read-only Node probe imported the checked-out judge and supplied this exact step-generated transcript; it returned passed:true. This reproduces a conformance false acceptance, not a browser runtime failure.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break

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
