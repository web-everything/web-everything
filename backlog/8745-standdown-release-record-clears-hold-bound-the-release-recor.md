---
bornAs: x851v16
kind: story
size: 3
status: open
scope: ["we:scripts/conveyor/reconcile-core.mjs", "we:scripts/conveyor/__tests__/reconcile-core.test.mjs"]
dateOpened: "2026-12-06"
tags: []
---

# STANDDOWN-RELEASE-RECORD-CLEARS-HOLD: bound the release record that clears a stand-down hold (S2 build audit finding 1)

Reinforce card for the STANDDOWN-RERECORD-RELEASE.S2 build audit finding 1 (judged deliberate, 2026-12-05). At build b148ee99 the planner skips a held stand-down when an explicit, content-bound release record exists (we:scripts/conveyor/reconcile-core.mjs:904, S2 Ruling 3(a)). That loosening rests on the release-record parse rules alone. Outcome: a table test pins that only a parse-valid release record by an allowlisted poster, bound to the answer id and digest, the stand-down id, the head and the stand-down's live digest, clears the hold, and that each single mismatch keeps it held. Deadline: deep prep ready by 2026-12-08 12:00 ET, before the S2.3 prototype-load.

## Acceptance

- [A1] **Executable** Table test in we:scripts/conveyor/__tests__/reconcile-core.test.mjs on unresolvedStandDownIndices: the hold clears only for a parse-valid release record by an allowlisted poster bound to the answer id and digest, the stand-down id, the head and the stand-down's live digest. Each single mismatch (other author, other answer id, other digest, other head, edited stand-down, an answer in between) keeps it held (count 1). Rows already green at b148ee99 are pins; the card's deep prep names the red rows.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] No change to the release-record format or the planner's other skip rules.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — only records with the exact marker, trailer and rebuild round-trip count
2. **Truncated reads** — an incomplete thread keeps the hold
3. **Shared state files** — n/a: pure reader of the thread
4. **Fail closed** — any throw: the hold stays
5. **Identity scoping** — the release is bound to answer id, digest, stand-down id and head
6. **State over time** — a later edit to the stand-down voids the release on the next tick
7. **Who wrote it** — the author via the shared trusted-marker helper plus the allowlist on the actual login
