---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/test-clock.mjs", "we:scripts/live-session-names.test.mjs", "we:scripts/live-keep.test.mjs", "we:scripts/live-reports-sender.test.mjs", "we:scripts/live-keep-two.test.mjs", "we:scripts/live-titles-send.test.mjs", "we:scripts/lib/__tests__/test-clock.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic timer-budget test covering both timer types, the default step, and the exact acceptan… (from plateauapp/plateau-app#408 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/test-clock.mjs:49` — Add a deterministic timer-budget test covering both timer types, the default step, and the exact acceptance/rejection boundary to the regular test gate.
2. `we:scripts/lib/test-clock.mjs:27` — Add a deterministic test asserting equal Date and performance elapsed time after pass(), together with a scheduled callback firing, to the regular test gate.
3. `we:scripts/live-session-names.test.mjs:422` — In `running()` of this file, write a changed reading after the site has answered once, and wait for its delivery before the 'not sent' assertion. For the class: a mutation check in CI over the sender's setting checks (titles, sentences, lines, names) that requires a named 'off' test to go red for each.
4. `we:scripts/lib/test-clock.mjs:50` — A small we:scripts/live-test-clock.test.mjs with two named cases: `pass()` over a 1 ms interval rejects with 'timers went off', and `performance.now()` advances by the same amount as `Date.now()` over a `pass()`.
5. `we:scripts/live-keep.test.mjs:903` — Give `spawn` its own `timeout` and `killSignal` options, which run on real time, in place of a `setTimeout` kill. A rule in we:scripts/lib/real-waits.mjs can refuse `setTimeout(() => child.kill(` in a file whose clock is moved for all tests.
6. `we:scripts/lib/test-clock.mjs:50` — Add the named boundary test to a dedicated clock-helper suite and run it as a required deterministic test gate.
7. `we:scripts/lib/test-clock.mjs:26` — Require the named synchronization test in the clock-helper test gate, using useTestClock's default configuration.
8. `we:scripts/lib/test-clock.mjs:49` — Add a deterministic boundary test in we:scripts/live-test-clock.test.mjs that accepts 2000 callbacks and rejects 2001, and include it in the standard test gate.
9. `we:scripts/lib/test-clock.mjs:27` — Add a deterministic synchronization test in we:scripts/live-test-clock.test.mjs and include it in the standard test gate.
10. `we:scripts/live-reports-sender.test.mjs:217` — A check in we:scripts/lib/test-clock.mjs's pass(): when a sender is started on the test clock, record its slowest configured pace, and have pass() warn or throw when a span used for a 'nothing more happens' assertion is shorter than that pace. Cheaper: a review lens rule that every shortened quiet window must name the slowest `every.*` value of the run it observes.
11. `we:scripts/lib/test-clock.mjs:49` — Add a small live-test-clock test. One case: under useTestClock, a setInterval(…, 1) followed by pass(3_000, 1) rejects with 'more than 2000 timers'. Another case: performance.now() advances by about ms across pass(ms). Longer term, a review lens: every 'refuses/never' sentence in a PR body needs a named test.
12. `we:scripts/live-keep-two.test.mjs:74` — A review lens: after turning a pause into a wait-for-progress, check whether any later assertion follows from the wait condition itself, and either drop it or assert something independent (for example reads or contention counts).
13. `we:scripts/lib/test-clock.mjs:13` — Make counted() idempotent (mark the wrapper with a symbol and skip if it is already present), and add a test-clock unit case: two calls to useTestClock, then one timer firing, gives turns === 1.
14. `we:scripts/live-titles-send.test.mjs:225` — A review lens: a comment that states a ratio of span to pace must use the largest pace it lists. Or derive the span in code (for example `pass(25 * LONGEST)`) so the arithmetic cannot drift from the comment.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#408@25fa4abefdcfe91e3a640209dc51a3f32cc2209c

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
