---
kind: story
size: 3
status: open
scope: ["we:scripts/conveyor/fix-context-pack.mjs", "we:scripts/conveyor/fix-round-history.mjs", "we:scripts/conveyor/repeated-finding-reset.mjs", "we:scripts/lib/converge-core.mjs", "we:scripts/lib/jury-core.mjs", "we:scripts/lib/listed-points.mjs", "we:scripts/lib/repair-list.mjs", "we:scripts/lib/review-core.mjs", "we:scripts/lib/review-render.mjs", "we:scripts/lib/review-round-rules.mjs", "we:scripts/lib/verdict-ledger.mjs", "we:scripts/operations/coroner-rounds.mjs", "we:scripts/operations/review-pr-constants.mjs", "we:scripts/operations/review-pr-io.mjs", "we:scripts/operations/review-pr.mjs", "we:scripts/review-core-cli.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Split PR lane/we-send-back-case-9 into focused changes

size-split-key:c48a9c127c8adcb76585ea8ee82dc5078370c01ea4b393e42ae9d13615a7cfa0. Plan follow-up splits for PR lane/we-send-back-case-9. File groups: we:scripts/conveyor: 32; we:scripts/lib: 366; we:scripts/operations: 69; we:scripts/review-core-cli.mjs: 6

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
