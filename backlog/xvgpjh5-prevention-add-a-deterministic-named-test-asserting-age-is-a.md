---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/now-screen.ts", "we:src/plateau/delivery-milestones.ts", "we:src/plateau/delivery-live.ts", "we:src/plateau/__tests__/now-screen.test.mjs", "we:src/plateau/__tests__/delivery-milestones.test.mjs", "we:src/plateau/__tests__/delivery-live.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic named test asserting age is absent at 14:59 and present at 15:00. (from plateauapp/plateau-app#436 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/now-screen.ts:253` — Add a deterministic named test asserting age is absent at 14:59 and present at 15:00.
2. `we:src/plateau/delivery-milestones.ts:152` — Add a named regression test with distinct low, median, and high forecast times that asserts the range appears before the likely time and disappears afterward.
3. `we:src/plateau/delivery-live.ts:309` — Add a named delivery-page test asserting plan and changes notices occur outside the disclosure and an optional-kind notice occurs only inside it.
4. `we:src/plateau/delivery-live.ts:307` — Add a case to we:delivery-live-off.test.ts that mounts with missing ['plan','journey'] and checks that the plan is named outside the .pl-about fold and the journey only inside it. For the class: a PR check that every behaviour listed in the description names a test.
5. `we:src/plateau/now-screen.ts:34` — Check 14 and 15 minutes in the same test. For the class: a mutation run on changed numeric constants in src/plateau.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#436@676c228899c9b733d346ffdd7898f42e7df1763e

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
