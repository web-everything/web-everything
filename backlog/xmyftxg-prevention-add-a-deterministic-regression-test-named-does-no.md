---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/types/holds/records.mjs", "we:src/plateau/types/holds/chain.mjs", "we:src/plateau/types/holds/__tests__/records.test.mjs", "we:src/plateau/types/holds/__tests__/chain.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic regression test named 'does not restore fallback terms for malformed supplied organis… (from plateauapp/plateau-app#401 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/types/holds/records.mjs:141` — Add a deterministic regression test named 'does not restore fallback terms for malformed supplied organisation policies', with a valid separate policy present, asserting layers-not-valid, absent shared terms, and an unrelated hold remaining readable.
2. `we:src/plateau/types/holds/chain.mjs:83` — Add a named case to the 'does not take' table in we:chain.test.ts: [ORG, team repeating LEAK with below 'fixed', repository with WEAK] expects 'leak' not taken with why 'fixed'. For the class, run a mutation check over we:src/plateau/types/holds/chain.mjs that fails when a changed guard line has no reddening test.
3. `we:src/plateau/types/holds/records.mjs:142` — Add a deterministic regression test supplying a malformed organisation policy alongside a valid separate policy; assert layers-not-valid, absence of fallback terms, and continued resolution of an unrelated valid hold. Preserve invalid snapshot identity through validation.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#401@c6f960cdf83672cddf3a61506a2ed23cd0141ced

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
