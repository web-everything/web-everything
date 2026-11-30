---
kind: story
size: 2
status: open
scope: ["we:scripts/ci/prune-actions-caches.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7451 (head 32bebe050)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7451 (reviewed head `32bebe0503749d5c3f718211ce119e8b4bcb8182`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/ci/prune-actions-caches.mjs:120` — (edge-case, degraded) Immediate usage verification can fail after successful pruning because GitHub reports stale totals.
   - Scenario: Run --apply --verify-acceptance with 9,690,000,000 bytes before pruning. Deletions succeed, leaving 3,000,000,000 bytes and every npm cache ID intact, but the usage endpoint still returns 9,690,000,000. The CLI immediately exits 1, making the scheduled workflow fail despite meeting acceptance. GitHub documents that this endpoint refreshes approximately every five minutes: [cache usage API] (https://docs.github.com/en/rest/actions/cache#get-github-actions-cache-usage-for-a-repository). Verification should allow the aggregate to refresh or use the remaining inventory's sizes.
   - Class: correctness-in-normal-use (basis: Reproduced with the actual CLI and an in-memory replacement for spawnSync: successful deletion, a remaining inventory totaling 3 GB, preserved npm ID, and stale usage produced exit 1. The response sequence follows GitHub's documented refresh behavior; no live repository mutation was performed.)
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
