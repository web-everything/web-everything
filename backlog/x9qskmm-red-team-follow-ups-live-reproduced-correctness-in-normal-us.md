---
kind: story
size: 2
status: open
scope: ["we:live-hosted.js"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#333 (head fed21f8d5)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#333 (reviewed head `fed21f8d57ea982bf1ada84440ca0fc0a2c68f64`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:live-hosted.js:309` — (failing-input, degraded) The write used to flush stream costs is omitted from row totals.
   - Scenario: Send keep with n=1 and capacity listed, deliver capacity number 1, open a capacity stream, then disconnect its last follower after 61 seconds without intervening writes. The flush writes one additional database row. The harness records six total writes, but summing rows from the costs endpoint gives five. The flush row should also be counted.
   - Class: live-reproduced (basis: Reproduced through PlateauLive using the existing memory harness. Its write counter increased during flush, while the reported row total did not.)
   - Also class: correctness-in-normal-use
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
