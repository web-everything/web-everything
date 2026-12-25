---
bornAs: xrderc3
kind: task
parent: "4097"
status: resolved
scope: ["we:scripts/lib/pr-merge-gate.mjs", "we:scripts/merge-ai-prs.mjs"]
dateOpened: "2026-09-24"
dateResolved: "2026-12-24"
graduatedTo: none
tags: []
---

# Bug: a stacked PR is closed when its base PR merges with --delete-branch

Incident I-03 (2026-09-24): merging a PR with --delete-branch deletes its branch through the refs API, and GitHub then CLOSES any PR based on it instead of retargeting. No fix exists. Reproduce with the simulator's fake GitHub (it models close-on-base-delete), then fix at the merge step (retarget dependents before deleting, or skip deletion while dependents are open). See we:reports/2026-09-24-daemon-scenario-simulator.md.

## Done when

1. **Executable** — TODO: a command that fails before this item lands and passes after.

## Resolved 2026-12-24 (backlog review)

Done by resolved card 4083: we:scripts/merge-ai-prs.mjs calls retargetStackedPrs (we:scripts/lib/pr-merge-gate.mjs) before the branch is deleted.
