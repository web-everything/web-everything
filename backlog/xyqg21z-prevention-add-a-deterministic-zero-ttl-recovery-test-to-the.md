---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/lane-pool-acquire-lane-local-refusal.test.mjs", "we:scripts/lane-pool.mjs", "we:scripts/__tests__/lane-pool.test.mjs"]
dateOpened: "2026-12-12"
tags: []
---

# Prevention — Add a deterministic zero-TTL recovery test to the required suite and mutation-check removal of th… (from web-everything/web-everything#7828 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/lane-pool-acquire-lane-local-refusal.test.mjs:201` — Add a deterministic zero-TTL recovery test to the required suite and mutation-check removal of the in-memory exclusion.
2. `we:scripts/lane-pool.mjs:1764` — Gate changes on deterministic memo-age tests covering the unset default, expiry boundary, and zero-TTL override.
3. `we:scripts/lane-pool.mjs:1243` — Add required table-driven cases combining connectivity output with incomplete termination and assert that alternates remain attached.
4. `we:scripts/lane-pool.mjs:1166` — Add deterministic injected clone and rename failure tests to the required suite, checking destination preservation, staging cleanup, and exactly one clone attempt.
5. `we:scripts/lane-pool.mjs:3814` — Require a failure-injection test for each independent proof prerequisite, with assertions on classification and pool growth.
6. `we:scripts/lane-pool.mjs:3284` — Add a variant of the recovery test with LANE_POOL_ACQUIRE_REFUSAL_TTL_MS=0, plus one where the memo write fails (for example a read-only pool dir), asserting 'kept-unpushed 0'. As a durable gate, add a review lens or a check:standards rule: any comment that names an override value (zero TTL, failed write) as a guaranteed case needs a test that sets that value.
7. `we:scripts/__tests__/lane-pool-acquire-lane-local-refusal.test.mjs:199` — Add deterministic regression tests covering active, expired, zero-TTL, and failed-write memo states, with observable lane selection and recovery assertions.
8. `we:scripts/lane-pool.mjs:1164` — Add a deterministic competing-destination and clone-failure test asserting destination contents remain unchanged and the private staging directory is removed.
9. `we:scripts/lane-pool.mjs:3284` — Add the zero-TTL regression case to we:scripts/__tests__/lane-pool-acquire-lane-local-refusal.test.mjs and a targeted mutation check removing the refusedThisCall filter.
10. `we:scripts/lane-pool.mjs:1790` — Add deterministic clock-controlled expiry and default-value tests to we:scripts/__tests__/lane-pool-acquire-lane-local-refusal.test.mjs.
11. `we:scripts/lane-pool.mjs:1164` — Add deterministic clone-failure and destination-collision fixtures to we:scripts/__tests__/lane-pool-acquire-lane-local-refusal.test.mjs, with assertions preserving the competing destination.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7828@a05d8daaaf0c911f69d7b5977218b1fe8db67bc2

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
