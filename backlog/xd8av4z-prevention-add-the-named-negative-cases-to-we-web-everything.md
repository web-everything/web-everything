---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/fix-run.mjs", "we:docs/agent/delivery-loop.md", "we:scripts/operations/__tests__/fixer-nocode-audit.test.mjs", "we:scripts/operations/__tests__/fix-run.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add the named negative cases to we:web-everything/scripts/operations/__tests__/fixer-nocode-audit… (from web-everything/web-everything#7567 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/fix-run.mjs:1265` — Add the named negative cases to we:web-everything/scripts/operations/__tests__/fixer-nocode-audit.test.mjs and require them in the deterministic test gate.
2. `we:docs/agent/delivery-loop.md:336` — Add both named cases to we:web-everything/scripts/operations/__tests__/fixer-nocode-audit.test.mjs, asserting authorization and CLI handoff outcomes in the deterministic test gate.
3. `we:scripts/operations/__tests__/fixer-nocode-audit.test.mjs` — Add the named regression to checkReviews, asserting authorization is denied and the CLI makes zero label handoffs for anonymous CHANGES_REQUESTED followed by anonymous APPROVED.
4. `we:scripts/operations/__tests__/fixer-nocode-audit.test.mjs` — Add deterministic tests named 'login-less approval cannot lift a separate login-less changes request' and 'review at the inclusive 2000 lower boundary is allowed' in we:web-everything/web-everything/scripts/operations/__tests__/fixer-nocode-audit.test.mjs, asserting authorization and CLI handoff results.
5. `we:scripts/operations/__tests__/fixer-nocode-audit.test.mjs` — Extend the marker matrix with a named 'untrusted marker does not spend the honoured resume' test in we:web-everything/web-everything/scripts/operations/__tests__/fixer-nocode-audit.test.mjs for REARM_COMMENT_MARKER and NO_CHANGE_COMMENT_MARKER, asserting allowed authorization and one CLI handoff, including viewerDidAuthor=true.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7567@854ce85201cc4b073bd8cf81fc153d163ea8aee1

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
