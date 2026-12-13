---
bornAs: xhajosf
kind: story
size: 2
status: open
scope: ["we:scripts/__tests__/lane-pool-stale-checkout.test.mjs", "we:scripts/lane-pool.mjs"]
dateOpened: "2026-12-13"
tags: []
---

# Stabilise the stale-checkout L8 probe-timeout test under CI load

we:scripts/__tests__/lane-pool-stale-checkout.test.mjs L8 failed in the merge queue for PR 7841 (run 49165674841, main at 832c6bd466) and ejected a PR that does not touch it; the same tree passes 30 of 30 locally. Likely cause, not yet proven: L8 sets WE_CHILD_TIMEOUT_MS=300, which caps every git child in the acquire path of we:scripts/lane-pool.mjs, not only the hanging distance probe. Fix: keep the bound on the probe while other git calls get a sane budget, and show a slow non-probe git call no longer fails the test.

## Acceptance

- [A1] **Executable** — `npm run test:unit -- we:scripts/__tests__/lane-pool-stale-checkout.test.mjs` includes a new L8 case that delays one non-probe git call past 300 ms in the fixture shim: it fails on the old test setup and passes after the change. L8 still proves the hanging probe is cut off.

## Non-goals

- [N1] No change to the stale-checkout guard's warn and refuse rules, or to the default child timeouts.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — n/a: fixture-only input.
2. **Truncated reads** — n/a: no new read.
3. **Shared state files** — n/a: each case uses its own scratch pool.
4. **Fail closed** — a timed-out distance probe stays "unknown" and advisory, as the script header states.
5. **Identity scoping** — n/a: no identity check changes.
6. **State over time** — the elapsed-time bound must stay below the probe's own 15 s ceiling, so it still proves the override applied.
7. **Who wrote it** — n/a: no authorship check.
