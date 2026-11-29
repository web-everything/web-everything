---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/fix-learning-cause.mjs", "we:docs/agent/platform-decisions.md", "we:scripts/conveyor/__tests__/fix-learning-cause.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — In the classifier test, add an embedded-prefix negative case (for example 'x: cannot bound confli… (from web-everything/web-everything#7678 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/fix-learning-cause.mjs:6` — In the classifier test, add an embedded-prefix negative case (for example 'x: cannot bound conflict markers' with infra false → unknown) for each anchored alternative. A review lens should ask that every regex anchor stated in a decision record has a test where the phrase appears mid-string.
2. `we:docs/agent/platform-decisions.md:6923` — Add the named invariance tests and a deterministic dependency/usage gate preventing classifier IO and decision-making consumers of learningCause.
3. `we:scripts/conveyor/__tests__/fix-learning-cause.test.mjs:69` — Add a deterministic, parameterized invariance test covering active hold, retry, discount, and executor-choice branches with each learningCause value and with the field absent.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7678@c5651133e3a22e4166a421da2ddc550a4fb47345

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
