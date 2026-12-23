---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/land-prevention-card.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — File a test-hardening item: derive the guard from every read-capable export of both node:fs and n… (from web-everything/web-everything#7931 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/land-prevention-card.test.mjs:232` — File a test-hardening item: derive the guard from every read-capable export of both node:fs and node:fs/promises (deny by default), so a newly used read API is intercepted without editing a list.
2. `we:scripts/operations/__tests__/land-prevention-card.test.mjs:232` — Make the armed node:fs mock deny by default: wrap every function export and allow only an explicit list, so new read primitives are refused automatically. A shared test helper doing this would cover sibling suites, and a check:standards rule could flag hand-listed fs read guards.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7931@958c13b85f588efd7e9e8b1d064f20d944bd7cd6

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
