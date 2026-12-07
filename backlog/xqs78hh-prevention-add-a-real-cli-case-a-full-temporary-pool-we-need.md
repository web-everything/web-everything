---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lane-pool.mjs", "we:scripts/lib/lane-pool-recover.mjs", "we:scripts/__tests__/lane-pool.test.mjs", "we:scripts/lib/__tests__/lane-pool-recover.test.mjs"]
dateOpened: "2026-12-06"
tags: []
---

# Prevention — Add a real-CLI case: a full temporary pool, WE_NEEDS_YOU_FEED unset, WE_UNDER_TEST and VITEST rem… (from web-everything/web-everything#7801 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lane-pool.mjs:3198` — Add a real-CLI case: a full temporary pool, WE_NEEDS_YOU_FEED unset, WE_UNDER_TEST and VITEST removed, and HOME set to a temporary workspace that owns the pool. Assert that one lane-pool-full row lands in that HOME's default feed.
2. `we:scripts/lib/lane-pool-recover.mjs:201` — In that case, stub the ambient VITEST and WE_UNDER_TEST to undefined before passing the injected env, as the neighbouring ambient-env case already does in reverse.
3. `we:scripts/lib/lane-pool-recover.mjs:208` — Compute the protected set as every non-env source resolveSettings can produce (the default plus the settings-file path), and compare the env feed's real path against all of them. Add a test that sets `file: { path: P }` and `env: { WE_NEEDS_YOU_FEED: P }` (and a symlink to P) and asserts the row is suppressed. As a review-lens rule: an 'is this target private' check must enumerate every configuration source, not just the default.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7801@2333e4bfdb24369e0b16738768fbecb1157d20aa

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
