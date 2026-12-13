---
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
