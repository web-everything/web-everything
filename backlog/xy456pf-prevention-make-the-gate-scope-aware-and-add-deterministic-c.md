---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/real-waits.mjs", "we:scripts/lib/test-clock.mjs", "we:scripts/live-reports-sender.test.mjs", "we:scripts/lib/__tests__/real-waits.test.mjs", "we:scripts/lib/__tests__/test-clock.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Make the gate scope-aware and add deterministic cases for mixed real/fake suites and partial timer mockin… (from plateauapp/plateau-app#407 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/real-waits.mjs:13` — Make the gate scope-aware and add deterministic cases for mixed real/fake suites and partial timer mocking.
2. `we:scripts/lib/test-clock.mjs:25` — Add a deterministic helper test asserting the Date delta and timer firing boundaries for durations below and between step multiples, including the default step.
3. `we:scripts/live-reports-sender.test.mjs:106` — Add a deterministic check on the test report: a live test that uses more than about a third of its own timeout fails the check or is listed. For this case, pass far less clock time (a few seconds covers many ticks and beats) or raise the limit.
4. `we:scripts/lib/real-waits.mjs:13` — Add a deterministic mixed-scope scanner test and scope fake-timer exemptions to the tests they actually cover.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#407@31e3fca48b6fd7905ada0d82435c2dc7b4d1900e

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
