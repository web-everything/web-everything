---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/holds/chain.test.ts", "we:src/plateau/types/holds/chain.mjs", "we:src/plateau/types/holds/model.ts", "we:src/plateau/types/holds/__tests__/chain.test.mjs", "we:src/plateau/types/holds/__tests__/model.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a parameterized selector test matrix and enforce branch coverage for kind-versus-path scope selection… (from plateauapp/plateau-app#401 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/holds/chain.test.ts` — Add a parameterized selector test matrix and enforce branch coverage for kind-versus-path scope selection in CI; this guard remains to be filed.
2. `we:src/plateau/types/holds/chain.mjs:83` — Add a case to the 'does not take' table: organisation states, team repeats with below fixed, repository changes it. For the class, a changed-lines mutation or branch-coverage gate on the pure rule modules (types/**/*.mjs).
3. `we:src/plateau/types/holds/chain.mjs:132` — Add a case with a scope on kinds that matches and one that does not, also with a scope that has both kinds and paths. The same changed-lines mutation or branch-coverage gate on pure rule modules would catch the class.
4. `we:src/plateau/types/holds/model.ts:194` — An exhaustive `Record<Step['says'] | why, words>` test like the one already in we:src/plateau/types/holds/chain.test.ts for `Chain['why']`, so that a new or changed code without tested words fails typecheck or the test.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#401@5e6f643a0ad955c26f34fb7d0bda481e876e6979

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
