---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tests/interaction/router-example.spec.ts", "we:src/_includes/block-descriptions/router.njk", "we:src/_includes/block-descriptions/router-example/route-view.mjs", "we:src/_includes/block-descriptions/router-example/__tests__/route-view.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic browser regression test that records loader invocations and DOM changes, then… (from web-everything/web-everything#8185 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tests/interaction/router-example.spec.ts:3638` — Add a deterministic browser regression test that records loader invocations and DOM changes, then asserts inside the moving leave guard that neither occurred before its answer.
2. `we:src/_includes/block-descriptions/router.njk:653` — Add a table-driven test over each refusal exit (false on a first load, false with a page to go back to, an address) crossed with each step that comes to nothing, asserting that the guard is asked once. Then mark the visit as over on refusal, or narrow the sentence.
3. `we:src/_includes/block-descriptions/router-example/route-view.mjs:215` — Add two tests: a leave guard says yes, then the view is taken out and put back later and draws its page; and a guard navigates on by itself and then moves the view. For the class, a mutation run over changed lines of the router example files would flag surviving mutants.
4. `we:src/_includes/block-descriptions/router-example/route-view.mjs:68` — Add a test that cancels a step in a DOMContentLoaded listener registered before the router's and expects the page of the address to be drawn. For the class, the same mutation run over changed lines, field defaults included.
5. `we:src/_includes/block-descriptions/router.njk:654` — Add a deterministic regression test with load and draw instrumentation checked inside the leave guard immediately after moving the view, and run it in the interaction-test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8185@3e1ce872afee8dd4dd4e6210e7d232feaf6c701b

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
