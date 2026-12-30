---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/helpers/our-account-facts.mjs", "we:scripts/lib/__tests__/jury-core.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add deterministic helper contract tests to the normal test gate, asserting GraphQL and REST metad… (from web-everything/web-everything#8186 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/helpers/our-account-facts.mjs:17` — Add deterministic helper contract tests to the normal test gate, asserting GraphQL and REST metadata, unknown-account preservation, nested traversal, and input immutability.
2. `we:scripts/lib/__tests__/jury-core.test.mjs:2127` — Add a check:standards rule for test files that flags a comment literal with `viewerDidAuthor: true` next to one of our own accounts as author, unless it is marked as intended. Such a fixture cannot show which signal granted trust.
3. `we:scripts/lib/__tests__/helpers/our-account-facts.mjs:15` — Add a deterministic helper contract test to the existing test gate covering nested arrays, unrelated accounts and fields, and input immutability.
4. `we:scripts/lib/__tests__/helpers/our-account-facts.mjs:17` — Add deterministic contract tests in web-everything/web-everything:we:scripts/lib/__tests__/our-account-facts.test.mjs covering explicit expected metadata, unknown logins, nested arrays and objects, and input preservation; include them in CI.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8186@b8a8727aa3d0f8fb3b277798779a471ce649b5c7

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
