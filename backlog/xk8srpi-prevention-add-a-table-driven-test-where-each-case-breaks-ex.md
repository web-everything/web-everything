---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/orphan-fix-round.mjs", "we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Prevention — Add a table-driven test where each case breaks exactly one required field or envelope invariant.… (from web-everything/web-everything#7576 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/orphan-fix-round.mjs:397` — Add a table-driven test where each case breaks exactly one required field or envelope invariant. As a durable gate, file a diff-scoped mutation check for fail-closed validation predicates.
2. `we:scripts/conveyor/orphan-fix-round.mjs:219` — Add table-driven rejection tests for readBouncedListing bounds and normalizeOrphanCursors, and file the same diff-scoped mutation check so that an untested guard condition is flagged.
3. `we:scripts/conveyor/orphan-fix-round.mjs:238` — File a backlog item to drop exact overlap rows across page boundaries (or retry the scan once within the same deadline), with a moving-list fixture (insert and close between pages) as the standing test for paginated readers.
4. `we:scripts/conveyor/orphan-fix-round.mjs:247` — File a card: add a listing test that closes a PR between page reads, and require an overlap or page-one re-read check before certifying a multi-page scan complete.
5. `we:scripts/conveyor/orphan-fix-round.mjs:398` — File a card for a diff-scoped mutation check on conveyor guard conditions; in the meantime add table-driven negative cases for each clause.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7576@4377a7b03eb5e8cc7d2612960c07c08083b2a759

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
