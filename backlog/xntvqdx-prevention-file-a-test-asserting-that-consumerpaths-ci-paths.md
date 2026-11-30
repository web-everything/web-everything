---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/forge-disk-budget.mjs", "we:scripts/conveyor/run-rating.mjs", "we:scripts/readiness/__tests__/forge-disk-budget.test.mjs", "we:scripts/conveyor/__tests__/run-rating.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — File a test asserting that consumerPaths('ci', {paths: [a, b]}) returns exactly those roots, or t… (from web-everything/web-everything#7721 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/forge-disk-budget.mjs:222` — File a test asserting that `consumerPaths('ci', {paths: [a, b]})` returns exactly those roots, or that `defaultMeasure` measures two temp directories. As a review lens: when a default is removed, require a positive test for the configured value reaching its consumer.
2. `we:scripts/conveyor/run-rating.mjs:1463` — File a test that runs `scanClaudeProjectsCoverage` without `orchestratorDirName`, under a stubbed HOME and a temp projects root, and asserts the derived directory lands in `orchestration-overhead`.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7721@ceb6d87d1948ffc5a6a8cb4a950d919a97d225e2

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
