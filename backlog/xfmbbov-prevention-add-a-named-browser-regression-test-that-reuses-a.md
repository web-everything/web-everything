---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs", "we:src/_includes/block-descriptions/router-example/route-view.mjs", "we:src/_includes/block-descriptions/router-example/__tests__/ask-before-leaving.test.mjs", "we:src/_includes/block-descriptions/router-example/__tests__/route-view.test.mjs"]
dateOpened: "2026-12-28"
tags: []
---

# Prevention — Add a named browser regression test that reuses approved info with changed state and asserts no a… (from web-everything/web-everything#8157 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs:5` — Add a named browser regression test that reuses approved info with changed state and asserts no additional dialog, then verifies drawing or refusal invalidates approval; run it in CI.
2. `we:src/_includes/block-descriptions/router-example/route-view.mjs:93` — Add a browser test beside the existing limit tests: a guard that always throws plus an error listener that re-appends the view must stop after the adapter's limit (or yield to the event loop between tries). If a failed visit is meant to count anew, say so in the comment on `limit`.
3. `we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs:5` — Add a case to the 'a yes to a step of the kind ...' tests: cancel the agreed step, send it again with the kept info and another state, and expect no new question. More generally, a review check that each new behaviour sentence in we:router.njk names its test.
4. `we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs:5` — Add the named browser regression test to the automated suite, explicitly replaying retained approval info multiple times with different states before drawing and asserting no additional dialog.
5. `we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs:5` — Add named browser regression tests for changed-state approval and repeated approval reuse, with assertions on dialog invocation counts, to the required test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8157@94289f74c3440a3d1d3d1ce0f77624f5174d6c29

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
