---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/needs-git-route.mjs", "we:scripts/readiness/__tests__/needs-git-route.test.mjs"]
dateOpened: "2026-12-05"
tags: []
---

# Prevention — Add a syntax-form test row for import x = require() in the forms table. Alternatively, make the v… (from web-everything/web-everything#7792 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/needs-git-route.mjs:206` — Add a syntax-form test row for `import x = require()` in the `forms` table. Alternatively, make the visitor throw 'unsupported-module-syntax' on `ts.isImportEqualsDeclaration`, so unknown module syntax fails closed.
2. `we:scripts/readiness/needs-git-route.mjs:205` — Fail closed on any `require` identifier that is not the callee of a call expression (for example, assigned, passed or member-accessed), and add a named test case for `const r = require; r('we:./x.cjs')` to the fails-closed it.each table.
3. `we:scripts/readiness/needs-git-route.mjs` — Add a deterministic parameterized dependency-syntax test including TypeScript import-equals, requiring either traversal or an unproven result for its git-dependent fixture.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7792@412dde4c0a1f38266052e163964f9ed7c590d625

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
