---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/helpers/our-account-facts.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add deterministic helper contract tests covering unknown logins, both output formats, nested auth… (from web-everything/web-everything#8189 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/helpers/our-account-facts.mjs:17` — Add deterministic helper contract tests covering unknown logins, both output formats, nested author/user enrichment, unchanged unrelated fields, and input immutability.
2. `we:scripts/lib/__tests__/helpers/our-account-facts.mjs:10` — Add a small test for the helper: every Bot login resolves in its bare, `[bot]` and `app/` forms; the User login resolves only in its bare form; `chalbert[bot]`, `app/chalbert` and an unknown login return `{}`. Also give each row of the reader-agreement test an explicit expected true or false.
3. `we:scripts/lib/__tests__/helpers/our-account-facts.mjs:14` — Add a deterministic helper contract test covering unknown logins, nested author/user enrichment, and unchanged input, and run it in the normal test gate.
4. `we:scripts/lib/__tests__/helpers/our-account-facts.mjs:17` — Add a table-driven helper contract test to the normal test gate, covering GraphQL and REST fields, normalized aliases, unknown logins, nested structures, unrelated-field preservation, and unchanged input.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8189@68c4d3db3976bcc66cbaca69ad2d42c3a77b8d43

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
