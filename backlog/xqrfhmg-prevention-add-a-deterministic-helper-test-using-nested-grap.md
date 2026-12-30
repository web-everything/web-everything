---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/helpers/our-account-facts.mjs", "we:scripts/conveyor/__tests__/ci-heal-mark.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic helper test using nested GraphQL and REST accounts that asserts enrichment, u… (from web-everything/web-everything#8190 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/helpers/our-account-facts.mjs:15` — Add a deterministic helper test using nested GraphQL and REST accounts that asserts enrichment, unchanged unrelated data, and an unchanged original input.
2. `we:scripts/conveyor/__tests__/ci-heal-mark.test.mjs:32` — Use one shared fake answer for the account query, as `we:fake-gh-shim.mjs` already does with `nameWithOwner`, and add one test that passes that answer through the real `withCommentAccounts` with a repo. A `check:standards` rule could refuse hand-written `nodes(ids` branches in test files outside that shared helper.
3. `we:scripts/lib/__tests__/helpers/our-account-facts.mjs:14` — Add a CI-run test named 'copies nested fixtures without mutating inputs or changing outsider fields' in web-everything/web-everything:we:scripts/lib/__tests__/our-account-facts.test.mjs, asserting unchanged input, preserved unrelated fields, and the expected GraphQL and REST enrichment.
4. `we:scripts/lib/__tests__/helpers/our-account-facts.mjs:17` — Add a deterministic helper contract test covering nested arrays, known and unknown accounts, both API shapes, and input immutability; run it in the normal test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8190@02fc7c209de49fb9711d36e182ad0b1c51f4d84f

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
