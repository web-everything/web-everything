---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/test-network.test.mjs", "we:scripts/live-moved-clock.test.mjs", "we:scripts/test-network.mjs", "we:scripts/test-network-child.mjs", "we:scripts/lib/test-start-setup.mjs", "we:scripts/__tests__/test-network.test.mjs", "we:scripts/__tests__/test-network-child.test.mjs", "we:scripts/lib/__tests__/test-start-setup.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic regression test using a stubbed underlying connect operation that checks both initial… (from plateauapp/plateau-app#421 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/test-network.test.mjs:45` — Add a deterministic regression test using a stubbed underlying connect operation that checks both initial and reset defaults, asserting that connection 2,001 never reaches that operation.
2. `we:scripts/live-moved-clock.test.mjs:69` — Add the shorthand format to the subprocess regression tests, asserting the requested UTC hour and minute, today's UTC date, and advancing time.
3. `we:scripts/test-network.mjs:22` — Have countAnew also return the limit that was in force, and assert in the named test that it was 2000 before the test set its own. More generally, a planted-error check on default values of guards.
4. `we:scripts/test-network.mjs:79` — Start a nested vitest run on a small fixture that goes past the limit and one that asks for a foreign address, and assert a non-zero exit and the reason. we:scripts/live-moved-clock.test.mjs already starts itself anew in this way.
5. `we:scripts/live-moved-clock.test.mjs:10` — Move the parsing into a small pure function and test it with a table: HH:MM, a full stamp, and an invalid value.
6. `we:scripts/test-network-child.mjs:6` — Put the same count in the child preload, load it also through the stand-in harness env, and add a named test that starts a looping program and sees it stopped. Otherwise, word the rule as covering the test process only.
7. `we:scripts/lib/test-start-setup.mjs:11` — Add a deterministic integration test for HH:mm that asserts the requested UTC hour, minute, and current UTC date.
8. `we:scripts/test-network.test.mjs:48` — Add deterministic boundary tests for fresh initialization and countAnew() without arguments, asserting that connection 2,001 is refused before the underlying connect is called.
9. `we:scripts/test-network.test.mjs:43` — Add a deterministic test that initializes and resets the default budget, permits exactly 2,000 connections, and refuses the next connection.
10. `we:scripts/live-moved-clock.test.mjs:68` — Add a deterministic subprocess test using HH:mm that asserts the resulting UTC date, hour, and minute, preferably with a non-UTC process timezone.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#421@2080172f3e14074a6ad29f122612fc60971de87f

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
