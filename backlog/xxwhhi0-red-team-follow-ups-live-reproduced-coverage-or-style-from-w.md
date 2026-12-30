---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/sectioned-nav.fixture.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8224 (head 6e297b8f5)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8224 (reviewed head `6e297b8f5a5d34b1ed9a1aacbc9fab56e824ff77`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/sectioned-nav.fixture.ts:210` — (edge-case, degraded) Identical links lose their focus order after unchanged updates in the reference model.
   - Scenario: Render an open section 'docs' containing two identical links with label 'API' and href '/api'. Focus 'docs/2:API', then set the same sections twice. The model returns focused='docs/1:API'; SN-6 requires focus to remain on the second occurrence. oldElements keys both links by the same item.thing, assigning both the same element identity after the first update. The next update consequently identifies the focused occurrence as the first.
   - Class: live-reproduced (basis: Executed the added reference model with TypeScript annotations erased in memory. Focus remained on the second link after one unchanged update but moved to the first after two. All 81 shipped vectors passed through the same probe. This demonstrates a reference-model defect; runtime behavior was not tested.)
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
