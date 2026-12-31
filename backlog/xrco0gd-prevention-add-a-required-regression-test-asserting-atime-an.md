---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/moved-clock.mjs", "we:scripts/lib/test-clock.mjs", "we:scripts/test-network.test.mjs", "we:scripts/test-network-child.mjs", "we:scripts/lib/test-start-setup.mjs", "we:scripts/lib/__tests__/moved-clock.test.mjs", "we:scripts/lib/__tests__/test-clock.test.mjs", "we:scripts/__tests__/test-network-child.test.mjs", "we:scripts/lib/__tests__/test-start-setup.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a required regression test asserting atime and mtime independently for both combinations of synthetic… (from plateauapp/plateau-app#421 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/moved-clock.mjs:36` — Add a required regression test asserting atime and mtime independently for both combinations of synthetic and current timestamps, and apply the cutoff per timestamp.
2. `we:scripts/lib/test-clock.mjs:26` — Require a subprocess regression test that calls useTestClock without arguments under PLATEAU_TEST_CLOCK and asserts both the requested starting time and subsequent timer advancement.
3. `we:scripts/test-network.test.mjs:26` — Add a required subprocess test that swallows connection errors, exceeds 2,000 allowed-port requests in afterAll, and asserts a nonzero exit with the connection-budget diagnostic.
4. `we:scripts/test-network-child.mjs:33` — Add a case to we:scripts/test-network.test.mjs that starts a program with two `--import=we:...test-network-child.mjs?tell=` options and expects the reason in both files. For the class: a mutation run over the test guards (test-network*.mjs) that fails on a surviving error.
5. `we:scripts/lib/test-start-setup.mjs:9` — Add a case that starts a test file outside scripts/live-* with PLATEAU_TEST_CLOCK set and expects `globalThis.__movedClock` to be undefined. The same mutation run over test setup files would catch the class.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#421@b7635cc98784447567022fc43bea93667f4e0f35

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
