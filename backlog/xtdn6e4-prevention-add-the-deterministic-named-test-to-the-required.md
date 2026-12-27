---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:blocks/__tests__/unit/renderers/crossStrategy.test.ts"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add the deterministic named test to the required test suite, using controlled clock measurements;… (from web-everything/web-everything#8135 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:blocks/__tests__/unit/renderers/crossStrategy.test.ts:39` — Add the deterministic named test to the required test suite, using controlled clock measurements; it should fail if rejection is restored immediately after the first over-limit step.
2. `we:blocks/__tests__/unit/renderers/crossStrategy.test.ts:37` — Give rows with a converter cap their own check: let expectSteady take a largest length and judge on the first step alone when 4 * length exceeds it, and add a permanent test with a reader that is quadratic only up to a cap. The scoped mutation gate for the JSX converter (backlog 8779, judged by its title only) could include a depth-quadratic mutant.
3. `we:blocks/__tests__/unit/renderers/crossStrategy.test.ts:38` — Add a companion test with a synthetic reader that is over the limit from length / 4 to length but grows evenly after that, and assert that expectSteady does not throw. Also match both measured times in the message of the refusing test.
4. `we:blocks/__tests__/unit/renderers/crossStrategy.test.ts:39` — Add the named recovery test with controlled clock measurements and run it in the unit-test gate so rejecting an isolated slow step deterministically fails.
5. `we:blocks/__tests__/unit/renderers/crossStrategy.test.ts` — Add a deterministic timing test for an over-limit first step followed by a below-limit second step, and run it in the normal test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8135@17bbcbfd516efda9dd87ccb5cb1baa9ce1bfe076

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
