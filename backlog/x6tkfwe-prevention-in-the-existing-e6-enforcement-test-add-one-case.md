---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/reconcile-fix-dispatch.mjs", "we:scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — In the existing E6 enforcement test, add one case for each fail-closed check: readDeclaredSetting… (from web-everything/web-everything#7662 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:118` — In the existing E6 enforcement test, add one case for each fail-closed check: `readDeclaredSettings` returning `tainted:['x']`, returning `duplicates:[{path:'drain.waitForRedTeamBeforeEnqueue'}]`, and `readPlatformPreferences` returning `errors:['x']`. Each must assert HELD. A future review lens: every early `return false` in a fail-closed helper needs a named test that reaches it.
2. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:118` — Extend the 'E6 fails closed when head-bound red-team enforcement is disabled or unknown' test with three cases: `readDeclaredSettings` returning `tainted: ['x']`, returning `duplicates: [{ path: 'drain.waitForRedTeamBeforeEnqueue' }]`, and `readPlatformPreferences` returning `errors: ['x']`. Each should assert HELD. As a class guard, add a mutation-testing gate (a Stryker-style run limited to push-hold/exemption modules) that fails when a `return false` in a fail-closed predicate survives.
3. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:688` — Add a deterministic parameterized regression covering both planner branches; dropping malformed evidence in either branch must fail its named refusal/no-launch assertion.
4. `we:scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs:3422` — Add a deterministic parameterized regression test for platform drain false, malformed values, and read errors, with hold and no-launch assertions; require that test in the existing test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7662@59f1895984b8fdd25954d82a44f20b54920c670f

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
