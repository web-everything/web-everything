---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-extra-seats.mjs", "we:scripts/lib/drain-red-team-evidence.mjs", "we:scripts/operations/__tests__/review-extra-seats.test.mjs", "we:scripts/lib/__tests__/drain-red-team-evidence.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add deterministic integration tests using the real status writer and retry spender, covering reco… (from web-everything/web-everything#8402 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-extra-seats.mjs:2281` — Add deterministic integration tests using the real status writer and retry spender, covering recovery ownership and both bypass conditions; this guard remains to be filed.
2. `we:scripts/operations/review-extra-seats.mjs:2279` — Add the deterministic publication-failure regression test with explicit zero-call assertions for both spending and model invocation; this guard remains to be filed.
3. `we:scripts/operations/review-extra-seats.mjs:2281` — Add one test that runs a recovery with the real status writer and the real spendRedTeamRetry in a temporary state folder and expects exactly one model call. Add a mutation check on changed conditions in the red-team files.
4. `we:scripts/operations/review-extra-seats.mjs:2279` — Add a test in which redTeamStatus returns `published: false` and the take spy must not have been called.
5. `we:scripts/operations/review-extra-seats.mjs:2284` — Add a test that gives the further pass a quota failure and states the wanted result for the next review. Name this case in the refusal text.
6. `we:scripts/lib/drain-red-team-evidence.mjs:250` — Add a check:standards rule that allows `.retry-1` to be removed only inside refundQueuedRetry, so the exact promise is checked by a gate and not by prose.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8402@edcb9b45b86b6ba3b1a60a4ecd1d9826292aa032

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
