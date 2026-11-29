---
bornAs: xr7f3c4
kind: story
size: 5
status: open
scope: ["we:scripts/lib/daemon-jobs.mjs", "we:scripts/lib/daemon-jobs-runtime.mjs", "we:scripts/lib/__tests__/daemon-jobs.test.mjs", "we:scripts/lib/__tests__/daemon-jobs-runtime.test.mjs"]
dateOpened: "2026-11-29"
tags: [prevention]
---

# Bound daemon job checkpoint patches and require recurring retention

Prevention owed by PR #7629's 2026-11-29 review, correctness finding 3. Full sweep results and unpruned recurring records grew the store by approximately 23 MB/day in the reviewer probe. The reaper repair stores counts and retains bounded terminal history; enforce these contracts across recurring job kinds.

## Acceptance

- The runtime refuses or explicitly truncates checkpoint patches above a documented fixed byte cap. Test exact boundary, multibyte data, oversize patches and repeated merges; preserve ownership and progress on refusal and expose an actionable error.
- Recurring kinds declared with `defineJobKind` and interval/ensure helpers must declare terminal retention. A daemon-jobs unit test rejects missing retention and verifies enforcement.
- Pruning re-reads under the record lock, preserves active jobs and the newest cadence anchor, tolerates already-removed records, and refuses corrupt records. Cover concurrent completion, stale listings, crash recovery, and legacy large checkpoints.

## Non-goals

- Do not prune active job checkpoints or their referenced snapshots, or silently classify incomplete history as a successful sweep.
