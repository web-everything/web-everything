---
kind: story
size: 3
status: open
scope: ["we:scripts/lib/could-let-somebody-in.mjs", "we:scripts/lib/__tests__/could-let-somebody-in.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Follow the imports of Frontier UI's build tools in the deploy test

The web-everything deploy job builds two Frontier UI tools before it uses the deploy token. The list that says which changes get a red team names Frontier UI's files by hand. Acceptance: a test starts at the build:tools entries of the checked out Frontier UI and fails when a loaded file answers no; planned test 'everything the deploy build loads from Frontier UI answers yes'. Where the checkout is missing the test says so and does not pass silently. Goes with the split of build and deploy into two jobs.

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

## Duplicate admission

The import trace test of could-let-somebody-in covers web-everything only; no card asks for Frontier UI's half
