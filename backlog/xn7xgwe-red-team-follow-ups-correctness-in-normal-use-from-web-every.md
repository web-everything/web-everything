---
kind: story
size: 2
status: open
scope: ["we:scripts/ci/__tests__/shard-assign.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7975 (head fc0ead92f)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7975 (reviewed head `fc0ead92fa8d3fe63760b48a4311fe20b7df58b9`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/ci/__tests__/shard-assign.test.mjs:101` — (edge-case, degraded) A valid case-only test rename cannot clear freshness validation.
   - Scenario: Start with timed we:scripts/ci/__tests__/Shard-assign.test.mjs and rename it to we:scripts/ci/__tests__/shard-assign.test.mjs. Supply the old-path removal entry with reason "renamed" and replacedBy naming the discovered new path. The case-insensitive existence check matches the replacement and returns "the file is still there; remove its line". Removing the entry instead produces an unaccounted timing failure. Because the bot updates timings only after landing, this legitimate rename remains blocked. Validation should accept a discovered case-only replacement when the original Git path was removed.
   - Class: correctness-in-normal-use (basis: A read-only filesystem probe confirmed the exact uppercase entry is absent, the lowercase replacement exists, and the new case-folding predicate treats the old entry as present. Both names match the configured unit-suite include pattern; the replacement passes the membership check but is then rejected by the existence check.)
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
