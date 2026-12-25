---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_data/intents/live-region-status.json", "we:src/_includes/block-descriptions/rich-text-editor.njk", "we:src/_includes/block-descriptions/router.njk", "we:src/_data/blocks/rich-text-editor.json", "we:src/_data/blocks/reorderable-list.json"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Require behavioral contract changes to reference named executable tests in a checked contract-to-… (from web-everything/web-everything#8016 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_data/intents/live-region-status.json:30` — Require behavioral contract changes to reference named executable tests in a checked contract-to-test manifest, including timer-driven competing-event cases.
2. `we:src/_includes/block-descriptions/rich-text-editor.njk:32` — Require a checked contract-to-test mapping for label validation, with separate missing, empty, whitespace-only, and valid-value cases.
3. `we:src/_includes/block-descriptions/router.njk:219` — Execute the published example in a named parameterized test and require its test reference through a checked example-to-test manifest.
4. `we:src/_includes/block-descriptions/router.njk:447` — Require route-validation contracts to map to named tests in a checked manifest, covering diagnostics and matching behavior for both rejected and accepted routes.
5. `we:src/_includes/block-descriptions/router.njk:447` — Add a unit test in Frontier UI's we:RouteViewElement.test.ts: set routes to [{ path: '/x', guard: 'g' }], then assert that the route is absent and that console.error names the path. For the whole class, add a check that a documented router guarantee names the test that covers it.
6. `we:src/_data/intents/live-region-status.json:30` — Require behavioral contract changes to reference named tests; use deterministic announcer tests with controlled timers to assert delivery order and undo suppression.
7. `we:src/_data/blocks/rich-text-editor.json:64` — Require named parameterized tests for absent, empty, whitespace-only, and valid labels whenever the label contract changes.
8. `we:src/_includes/block-descriptions/router.njk:218` — Extract and exercise the published router example in named contract tests, with separate explicit-value, default, rejection, and route-exclusion assertions.
9. `we:src/_data/blocks/reorderable-list.json:100` — Add a named region-selection contract test using a nested moving-list fixture, and require contract changes to reference the defending test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8016@6508b7b99e7230d1d5583bf64686c9e406734560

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
