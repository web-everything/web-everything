---
bornAs: xfrpl4r
kind: story
size: 2
status: open
scope: ["we:scripts/lib/__tests__/daemon-host-owner-cache.test.mjs"]
dateOpened: "2026-12-20"
tags: []
---

# Make the slow-leader owner-cache test deterministic (it fails in the merge queue)

we:scripts/lib/__tests__/daemon-host-owner-cache.test.mjs 'a slow healthy leader (6 s) causes zero waiter live reads' failed merge-queue run 50654682532 on PR 7880 (got [2,2], expected [1,1]; 1 of 12399 tests; 54/54 pass locally). Cause: release() fires before the waiter waits on the lock, and advance(6000) crosses the 22 s window (WALL starts 18000 ms into it), so a waiter that reads before the leader publishes starts its own generation. Fix: release the leader from inside the waiter's first sleep hook. Open question for a human: should a new-window waiter start a generation while the previous window's lock is live?

## Acceptance

- [A1] **Executable** — `npm run test:unit -- we:scripts/lib/__tests__/daemon-host-owner-cache.test.mjs` with a
  case that delays the leader's publication until after a late waiter's first read: the slow-leader guarantee
  fails on today's test ordering and passes once the leader is released from the waiter's first sleep.

## Non-goals

- [N1] No change to the cache's window or lock behaviour; that question is for a human.

## Edge cases this change must handle

1. **Untrusted text** — n/a: test-only change with fixed fixtures.
2. **Truncated reads** — n/a: no reader changes.
3. **Shared state files** — each test keeps its own temporary home directory.
4. **Fail closed** — the test must still fail when a waiter makes a live read while the leader holds the lock.
5. **Identity scoping** — n/a: one fixture host.
6. **State over time** — the ordering must not depend on real time, including across the 22 s window boundary.
7. **Who wrote it** — n/a: no authorship decision.
