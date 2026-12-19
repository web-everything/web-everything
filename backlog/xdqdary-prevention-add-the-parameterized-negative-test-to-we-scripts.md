---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:docs/lane-pool-canonical-origin-spec.md", "we:scripts/lane-pool.mjs", "we:scripts/__tests__/lane-pool.test.mjs"]
dateOpened: "2026-12-19"
tags: []
---

# Prevention — Add the parameterized negative test to we:scripts/__tests__/lane-pool-launch-lane-isolation.test.… (from web-everything/web-everything#7823 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:docs/lane-pool-canonical-origin-spec.md:20` — Add the parameterized negative test to we:scripts/__tests__/lane-pool-launch-lane-isolation.test.mjs and run it as a deterministic gate, asserting both diagnostic and event absence for each suppression condition.
2. `we:scripts/lane-pool.mjs:593` — Classify ownership once and reuse it: have launchLaneOf consume the gitDir/commonDir owners that scanOwnership already resolves, or have resolveRepo record a laneShaped bit. Add an L8 row and a CLI test for a linked worktree of a lane outside the pool, launched with explicit --origin.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7823@4a99007f70d045f3fc32ac930a2f47a6bb6884db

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
