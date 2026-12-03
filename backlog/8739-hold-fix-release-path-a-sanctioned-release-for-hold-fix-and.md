---
bornAs: xd9xjbu
kind: story
size: 3
status: open
scope: ["we:scripts/conveyor/fix-loop-ledger.mjs", "we:scripts/conveyor/__tests__/fix-loop-ledger.test.mjs", "we:scripts/operations/ci-heal-pr-dispatch.mjs", "we:scripts/operations/__tests__/ci-heal-pr-dispatch.test.mjs"]
dateOpened: "2026-12-02"
tags: []
---

# HOLD-FIX-RELEASE-PATH: a sanctioned release for hold:fix, and auto-release when the hold reason is resolved

PR #7672 (MQ-FAIL-ROUTE-FIXER) is stuck: label hold:fix (set 2026-11-30 22:11Z) makes the fix daemon log 'refused push-hold' every pass, and no sanctioned operation removes hold:fix. Build (1) a sanctioned release operation that removes hold:fix with a required actor and reason and records it, (2) an auto-release when the recorded hold reason is resolved. Live proof: #7672 (the fixer stops refusing push-hold after the release). Rank 1 for #7672.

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
