---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/holds/chain.mjs", "we:src/plateau/types/holds/chain.test.ts", "we:src/plateau/types/holds/__tests__/chain.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add 'enforces a lock introduced by identical nearer terms' to we:plateauapp/plateau-app/src/plateau/types… (from plateauapp/plateau-app#401 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/holds/chain.mjs` — Add 'enforces a lock introduced by identical nearer terms' to we:plateauapp/plateau-app/src/plateau/types/holds/chain.test.ts and run it in CI. Assert that subsequent replacement and drop attempts both produce notTaken with why 'fixed', preserving the original terms and deciding layer; this test should fail when the assignment is removed.
2. `we:src/plateau/types/holds/chain.mjs:97` — Add a case to the 'does not take %s' table in we:src/plateau/types/holds/chain.test.ts: ORG, then a team repeating LEAK with `below: 'fixed'`, then a repository stating WEAK; expect leak decided by org-a and notTaken [\['leak','fixed']\]. For the whole class, add a mutation-test gate over we:src/plateau/types/holds/chain.mjs that fails when a removed statement leaves all tests green.
3. `we:src/plateau/types/holds/chain.test.ts` — Add a named test, 'resolves kind scopes for a change with no paths', in we:plateauapp/plateau-app/src/plateau/types/holds/chain.test.ts. Assert the resulting part, matching scope ID, winning reason and deciding layer, including a nonmatching-kind case. Require this test in CI; removing the pathless fallback should make it fail.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#401@72b7406705db2d0da7a62b2af58fa64a71d01f2e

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
