---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router.njk", "we:tests/interaction/router-example.spec.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Map this guarantee to an existing test or add the named browser regression test, asserting that t… (from web-everything/web-everything#8205 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router.njk:195` — Map this guarantee to an existing test or add the named browser regression test, asserting that the download proceeds and the guard's returned answer does not replace it; retain that test in the automated suite.
2. `we:tests/interaction/router-example.spec.ts:3916` — Add a test beside the 'also after a visit that has failed' cases: after a failed visit the leave guard moves the view without changing the address, its own navigation is cancelled, and the failed visit's guard must have been asked exactly once. For the whole class, file a mutation check that drops each operand of a changed boolean expression in router-example/*.mjs and requires a red test.
3. `we:src/_includes/block-descriptions/router.njk:195` — Maintain explicit guarantee-to-test references and add a deterministic check that each referenced named test exists.
4. `we:src/_includes/block-descriptions/router.njk:195` — Add a parameterized regression test asserting the guard-started destination or download wins over a returned redirect, and run it in the interaction-test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8205@11b7707adbce7c395411c1293ede973fc49a59e4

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
