---
bornAs: xrderc3
kind: task
parent: "4097"
status: open
scope: ["we:scripts/lib/pr-merge-gate.mjs", "we:scripts/merge-ai-prs.mjs", "we:scripts/__tests__/pr-merge-gate.test.mjs"]
dateOpened: "2026-09-24"
tags: []
---

# Bug: a stacked PR is closed when its base PR merges with --delete-branch

Incident I-03 (2026-09-24): merging a PR with --delete-branch deletes its branch through the refs API, and GitHub then CLOSES any PR based on it instead of retargeting. No fix exists. Reproduce with the simulator's fake GitHub (it models close-on-base-delete), then fix at the merge step (retarget dependents before deleting, or skip deletion while dependents are open). See we:reports/2026-09-24-daemon-scenario-simulator.md.

## Done when

1. **Executable** — add a regression to `we:scripts/__tests__/pr-merge-gate.test.mjs` using the simulator's close-on-base-delete behavior. Drive the production merge path and assert dependent PRs are retargeted before branch deletion and remain open afterward; include retarget failure so deletion cannot orphan a dependent. Run `npm run test:unit -- we:scripts/__tests__/pr-merge-gate.test.mjs` from WE, removing the documentary `we:` prefix before execution. This integration case remains required work.

## Resolution withheld 2026-12-24 (backlog review correction)

Keep this card open pending the executable regression above. `we:scripts/__tests__/pr-merge-gate.test.mjs`, `retargets every PR the listing names, onto the default branch, BEFORE any merge/delete happens`, asserts the helper's list/edit arguments and retargeted IDs, but never performs a merge/delete or asserts dependent PR state afterward. Card #4083 and that helper case therefore do not establish the incident's full preservation guarantee.
