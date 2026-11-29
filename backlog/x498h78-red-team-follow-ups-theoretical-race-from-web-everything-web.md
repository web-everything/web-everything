---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/orphan-fix-round.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Red-team follow-ups [theoretical-race] from web-everything/web-everything#7576 (head 4377a7b03)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7576 (reviewed head `4377a7b03eb5e8cc7d2612960c07c08083b2a759`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/orphan-fix-round.mjs:249` — (edge-case, degraded) Closing a previously scanned PR can make an incomplete listing report complete.
   - Scenario: Start with 101 open PRs numbered 101 through 1. Page one returns 101 through 2. Close PR 101 before requesting page two: the remaining 100 PRs shift onto page one, so page two returns empty. The new reader reports complete=true with 100 items while still-open PR 1 was never scanned. The decreasing-number validation detects no problem. The guard can consequently release ordinary fixes without checking PR 1's orphan cap. This sequence should remain uncertified rather than report a complete listing.
   - Class: theoretical-race (basis: A deterministic probe executing the checked-out reader with injected REST responses reproduced complete=true and omission of PR 1. Production reachability requires a PR closure during pagination; no live GitHub concurrency was observed. This exposes a gap in the new completeness guarantee inherited from offset pagination.)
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
