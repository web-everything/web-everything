---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/rebase-verdict-carry.mjs", "we:scripts/lib/__tests__/rebase-verdict-carry.test.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Head-bound queue-removal note shape for rebase-verdict-carry (REDTEAM-CARRY-QUEUE-REMOVAL-NOTE)

we:scripts/lib/rebase-verdict-carry.mjs:65 (isHeadBoundNote) returns false for 'Removed from the merge queue' comments, so a merge-only head's verdict carry still refuses threads like #7827's (R10 judge on #7848 head 56623c14, 2026-12-14). The exclusion is deliberate: that note is not tied to a head and may restate a live hold. Define a head-bound queue-removal note shape (names the head sha, carries no hold) that the carry accepts, and keep refusing the unbound form. Tests: a replay fixture from the #7827 thread (bound shape accepted) and the unbound form still refused. This card is the backlog reference for a judge card ruling on #7848.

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
