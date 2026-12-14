---
bornAs: xfpqx14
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

- [A1] **Executable** — `npx vitest run we:scripts/lib/__tests__/rebase-verdict-carry.test.mjs -t "queue-removal"`: the #7827 replay fixture with the bound shape is refused before and carried after; the unbound form is refused both times.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] Does not accept the unbound "Removed from the merge queue" form, and does not change any other note shape or the carry gate itself.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — the comment body is untrusted; parse only an exact marker line (head sha, no hold words), never free prose.
2. **Truncated reads** — a truncated or paged comment list fails closed (no carry), as today.
3. **Shared state files** — n/a: reads PR comments only; writes no state file.
4. **Fail closed** — any note that does not match the bound shape exactly stays not-head-bound, so the carry refuses.
5. **Identity scoping** — only notes from the queue automation identity count; a human or other bot posting the shape is ignored.
6. **State over time** — the note binds one head sha; a later head is not covered by it.
7. **Who wrote it** — the author check is the same as for the existing head-bound note shapes.
