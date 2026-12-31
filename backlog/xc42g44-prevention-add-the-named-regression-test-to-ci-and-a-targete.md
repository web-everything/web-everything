---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/holds/chain.mjs", "we:src/plateau/types/holds/__tests__/chain.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add the named regression test to CI and a targeted mutation check requiring removal of identical-term loc… (from plateauapp/plateau-app#401 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/holds/chain.mjs:98` — Add the named regression test to CI and a targeted mutation check requiring removal of identical-term lock propagation to fail that test.
2. `we:src/plateau/types/holds/chain.mjs:98` — Add a case to the 'does not take %s' table in we:chain.test.ts: organisation states, team repeats with below fixed, repository changes it, expected not taken as 'fixed'. For the class: a mutation run over changed pure rule modules such as we:src/plateau/types/holds/chain.mjs that fails on surviving mutants.
3. `we:src/plateau/types/holds/chain.mjs:147` — Add a test with a scope of `applies: { kinds: ['secret'] }` against a change with and without that kind, also with no paths. For the class: the same surviving-mutant gate over changed pure rule modules.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#401@1f3097fdb469c84f54e1187833580ae8bd20de83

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
