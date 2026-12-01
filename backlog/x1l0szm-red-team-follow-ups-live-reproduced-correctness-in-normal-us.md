---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/label-swap-reconcile.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7726 (head 132901cdb)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7726 (reviewed head `132901cdb863cdac5925a7014efd08badbcacc06`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/label-swap-reconcile.mjs:116` — (edge-case, degraded) The default reader can reuse stale PR metadata despite disabling ETag caching.
   - Scenario: Run the reporter with WE_GH_READ_MEMO_DIR enabled while head A, the matching verdict comment, and target labels are present. Push head B without adding a comment, then rerun with the same memo directory. The REST read can reuse head A; unchanged comment counts still pass completeness checks. The reporter returns landed instead of unknown/partial for the moved head.
   - Class: live-reproduced (basis: A read-only Node probe executed the unchanged liveGh, runGhSyncReadMemo, and classifier functions with in-memory I/O and matching-comment fixtures. With ETag caching disabled, it observed one memo hit, zero network calls, and landed for A. Bypassing the memo returned B and unknown/partial.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:scripts/operations/label-swap-reconcile.mjs:74` — (edge-case, degraded) Repository case variants bypass the overlapping-attempt guard.
   - Scenario: Supply two attempts for PR 7 with the same attempt timestamp, reviewed SHA, and staged write-up, using fixture/project and Fixture/Project respectively. Supply one matching trusted comment and the target labels. GitHub treats these repository names as equivalent, but the comparison skips the other attempt and returns landed. It should return unknown/overlap because the comment cannot distinguish the attempts.
   - Class: live-reproduced (basis: A read-only Node probe executed the unchanged classifier with injected metadata and comment-helper fixtures. Case-variant repository names produced landed; changing only the other repository name to identical capitalization produced unknown/overlap. This is a deterministic comparison failure on recorded attempts.)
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
