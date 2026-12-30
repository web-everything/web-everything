---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/scope-lease-collect.mjs", "we:scripts/lane-pool.mjs", "we:scripts/readiness/__tests__/scope-lease-collect.test.mjs", "we:scripts/__tests__/lane-pool.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a check:standards rule, or extend the existing source scan in we:lane-pool-config-steers.test… (from web-everything/web-everything#8170 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/scope-lease-collect.mjs:582` — Add a check:standards rule, or extend the existing source scan in we:lane-pool-config-steers.test.mjs, that fails when a git status or diff with a lane path as cwd is run without laneGitHardeningEnv or laneEnvWithoutOwnFilters. Add this reader to the marker test's list.
2. `we:scripts/lane-pool.mjs:1829` — Add a test with a git stand-in that writes a live lease into the lane during the fetch and asserts that the lane is skipped and its files stay. Also add a soak break that removes the post-fetch lease look, so the break gate requires a red test.
3. `we:scripts/lane-pool.mjs:6575` — Add a case to we:lane-pool-reset-windows.test.mjs in which a git stand-in moves refs/remotes/origin/main after the fetch, asserting that the lane is kept. Pair it with a soak break that removes the late check.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8170@cc52289310cecb2c38b56a75596bc23d058f5bfd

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
