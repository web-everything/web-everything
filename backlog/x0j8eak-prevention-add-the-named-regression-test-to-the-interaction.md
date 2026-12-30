---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router-example/route-view.mjs", "we:src/_includes/block-descriptions/router-example/__tests__/route-view.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add the named regression test to the interaction suite, asserting that moving the view preserves… (from web-everything/web-everything#8197 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router-example/route-view.mjs:81` — Add the named regression test to the interaction suite, asserting that moving the view preserves and completes the guard-started page visit.
2. `we:src/_includes/block-descriptions/router-example/route-view.mjs:82` — Add a named case: a leave guard navigates to a route by itself, moves the view and answers false, and that route is still shown. For the class: a mutation check in CI over the changed lines of router-example/*.mjs that fails when a changed condition can be altered with no red test.
3. `we:src/_includes/block-descriptions/router-example/route-view.mjs:222` — Add one case with a back step under way, a leave guard that starts a download and answers false, and an assertion on scrollY. The same mutation check on changed lines would catch the whole class.
4. `we:src/_includes/block-descriptions/router-example/route-view.mjs:81` — Add the named interaction test to the automated suite, asserting that the replacement visit completes and its page remains displayed after the move.
5. `we:src/_includes/block-descriptions/router-example/route-view.mjs:81` — Add a named page-navigation control test asserting that moving the view preserves and completes the newer visit, and run it in the interaction-test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8197@094e2feef5e01e45c3ecec69c71e85ddbeedd09f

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
