---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/observed.ts", "we:conformance-vectors/__tests__/tooltip.fixture.ts", "we:conformance-vectors/__tests__/observed.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a case to we:observed.test.ts with a shared part such as [deep, 0], where the deep child is n… (from web-everything/web-everything#8244 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/observed.ts:79` — Add a case to we:observed.test.ts with a shared part such as [deep, 0], where the deep child is not the last. As a class guard, run a mutation test step (for example Stryker) over we:conformance-vectors/observed.ts, so a surviving change to Math.max is reported.
2. `we:conformance-vectors/__tests__/tooltip.fixture.ts:119` — Add a tooltip case with two controls where only one tooltip is long enough to scroll, reading the focus after each Tab, plus a line for it in the table of faulty samples. As a class guard, run a mutation test step over the fixture models.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8244@c16f3bcff67bf26056dc8f21693ec96ec23e8adb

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
