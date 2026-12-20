---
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
