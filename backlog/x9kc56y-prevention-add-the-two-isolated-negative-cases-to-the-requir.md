---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/fix-run.mjs", "we:docs/agent/delivery-loop.md", "we:scripts/operations/__tests__/fixer-nocode-audit.test.mjs", "we:scripts/operations/__tests__/fix-run.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add the two isolated negative cases to the required test gate, with mutation checks that removing… (from web-everything/web-everything#7567 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/fix-run.mjs:1265` — Add the two isolated negative cases to the required test gate, with mutation checks that removing each veto makes its corresponding case fail.
2. `we:docs/agent/delivery-loop.md` — Add the two-anonymous-review case to the required test gate and verify that collapsing anonymous reviewer identities makes it fail.
3. `we:docs/agent/delivery-loop.md:330` — Add the two-anonymous-review case to the existing R10-2 identity table and require that regression suite in CI.
4. `we:scripts/operations/__tests__/fixer-nocode-audit.test.mjs` — Add a deterministic regression test using anonymous CHANGES_REQUESTED followed by anonymous APPROVED, and verify that collapsing their identities makes that named test fail.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7567@1006cdd448a7f09289a0f3d1a041a9d4219093c8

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
