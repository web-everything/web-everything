---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lane-pool.mjs", "we:scripts/readiness/scope-lease-collect.mjs", "we:scripts/__tests__/lane-pool.test.mjs", "we:scripts/readiness/__tests__/scope-lease-collect.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic parameterized regression test covering failed pre-reset fetches across ordina… (from web-everything/web-everything#8170 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lane-pool.mjs:6502` — Add a deterministic parameterized regression test covering failed pre-reset fetches across ordinary, override, and salvage reclaim paths.
2. `we:scripts/lane-pool.mjs:6502` — Turn the existing test 'reclaim --salvage saves but does not reset when origin cannot be reached' into an it.each over reclaim, reclaim --override and reclaim --salvage, with the origin folder moved away, asserting that HEAD does not move and that the output says 'origin cannot be fetched'. Add a soak break that drops the plain-path check.
3. `we:scripts/readiness/scope-lease-collect.mjs:582` — Add a check:standards rule: any `git status` or `git diff` that runs with a lane folder as cwd must take its environment from laneGitHardeningEnv or laneEnvWithoutOwnFilters. Extend the 'status read runs no program that the lane names' test to this collector.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8170@b636c4c7e8b83253b746ff9cc9e35a31d07cd697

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
