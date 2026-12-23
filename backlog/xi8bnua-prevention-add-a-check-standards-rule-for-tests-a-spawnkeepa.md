---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/__tests__/lease-reaper-holder-process.test.mjs", "we:scripts/conveyor/lease-reaper.mjs", "we:scripts/lane-pool.mjs", "we:docs/agent/testing/lane-lease-renewal.md", "we:scripts/conveyor/__tests__/lease-reaper.test.mjs", "we:scripts/__tests__/lane-pool.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add a check:standards rule for tests: a spawnKeepAlive maxLifetimeMs must be at least the sum of… (from web-everything/web-everything#7936 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/__tests__/lease-reaper-holder-process.test.mjs:186` — Add a `check:standards` rule for tests: a `spawnKeepAlive` `maxLifetimeMs` must be at least the sum of the enclosing suite's hook and test timeouts. The simpler alternative is to spawn the helper inside the one test that needs it.
2. `we:scripts/conveyor/lease-reaper.mjs:80` — Add a table test of classifyReap with holderAlive=true against every other reap signal (merged, closed, session-gone, pid-dead, ttl-stale), asserting that only ttl-stale reaps. Any reap reason added later would then need an explicit row.
3. `we:scripts/lane-pool.mjs:2277` — Add the named retry test with an identity-reader call-count assertion to the automated test suite.
4. `we:scripts/conveyor/__tests__/lease-reaper-holder-process.test.mjs:67` — Add a deterministic regression test named 'null stored start keeps a reused PID' with different observed start times and an assertion that the lease remains kept.
5. `we:docs/agent/testing/lane-lease-renewal.md:72` — Add or identify a deterministic test named 'reserved holder leases survive TTL and terminal signals', asserting a reserved keep verdict with expired TTL and live, dead, and unknown holder identities.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7936@4f635c4456fb37312d66c13bd78ee219e01ac51f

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
