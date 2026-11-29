---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-pr.mjs", "we:scripts/operations/__tests__/review-pr.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add a source-text assertion that we:scripts/operations/review-pr.mjs declares export const SECURI… (from web-everything/web-everything#7671 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-pr.mjs:1089` — Add a source-text assertion that we:scripts/operations/review-pr.mjs declares `export const SECURITY_JUDGE_MODEL = '<name>';` as a quoted literal, ideally one table-driven check over all juror literals (JUDGE_MODEL, SECURITY_JUDGE_MODEL, JUDGE_EFFORT).
2. `we:scripts/operations/review-pr.mjs:1083` — Add a createDefaultJudge test with an injected concrete `judge` route asserting the security request keeps opus (or assert in the routing-policy validator that `judge` routes cannot replace a declared model); otherwise narrow the sentence to name the policy route.
3. `we:scripts/operations/review-pr.mjs:1089` — A source-shape assertion or check:standards rule requiring `export const (SECURITY_)?JUDGE_(MODEL|EFFORT) = '<literal>';`, like the regex we:mine-review-corpus.identity.test.mjs already applies to JUDGE_MODEL.
4. `we:scripts/operations/__tests__/review-pr.test.mjs` — Keep the card open until the live-proof rows (PR, head, run id) are recorded; optionally add a run-record test asserting the telemetry model and effort per judge step.
5. `we:scripts/operations/review-pr.mjs:1083` — Add a deterministic regression test at the automatic-review entry point covering omitted, explicit Opus, and explicit Sonnet model values.
6. `we:scripts/operations/review-pr.mjs:1083` — Add a parameterized automatic-review entry-point test that accepts explicit Opus and rejects explicit Sonnet and other disallowed models before spawning; run it as a required test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7671@1e06174fd8bd3b7592c16548124b0af3e5710cbb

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
