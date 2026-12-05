---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/needs-git-route.mjs", "we:scripts/readiness/__tests__/needs-git-route.test.mjs"]
dateOpened: "2026-12-05"
tags: []
---

# Prevention — Add a parameterized test over every template position (head, middle, tail) for the cooked git-com… (from web-everything/web-everything#7792 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/needs-git-route.mjs:225` — Add a parameterized test over every template position (head, middle, tail) for the cooked git-command predicate. Better, make the visitor check cooked text for every TemplateLiteralLikeNode.
2. `we:scripts/readiness/__tests__/needs-git-route.test.mjs:1` — Add a named test that reads we:scripts/readiness/needs-git-route.mjs and asserts it has no `^import .* from 'typescript'` or `require('typescript')` at top level. More generally, add a check:standards / review-lens rule: when a prep Test plan exists, every bullet must map to a named `it(...)` in the PR. Flag any unmapped bullet.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7792@ea2288003402ad86072d39a9f85eec0502cb7dac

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
