---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/github-app-token.mjs", "we:scripts/lib/__tests__/github-app-token.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add a fake-timer test: a mint without permissions whose fetch resolves after more than 10s still… (from web-everything/web-everything#7711 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/github-app-token.mjs:187` — Add a fake-timer test: a mint without `permissions` whose fetch resolves after more than 10s still returns the token, `init.signal` is undefined and no timer is scheduled. For the class, add a review-lens rule that an 'omitting X preserves behaviour' claim needs an assertion for each mechanism gated on X; a mutation check on the gating conditions would enforce it deterministically.
2. `we:scripts/lib/github-app-token.mjs:117` — Add a test that requests {contents:'write'}, gets a grant of {contents:'admin'}, and expects the call to be refused and the token revoked. As a durable guard, add a review lens or check:standards rule: every ordered-level comparison guarding a credential must have a test at the step just above the highest level a caller can request.
3. `we:scripts/lib/github-app-token.mjs:196` — Add the named regression test to we:scripts/lib/__tests__/github-app-token.test.mjs, using throwing getters and asserting the exact fixed error and revocation attempt; run it in the deterministic test gate.
4. `we:scripts/lib/github-app-token.mjs:195` — Add the named deterministic regression test with a secret-bearing throwing permissions getter; assert the exact fixed error, absence of the secret, and the DELETE request.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7711@445d204a303d1745c921b45bd9aafe6da403541a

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
