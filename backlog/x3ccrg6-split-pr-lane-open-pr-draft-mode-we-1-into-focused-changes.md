---
kind: story
size: 3
status: open
scope: ["we:scripts/lib/forge-land-provider.mjs", "we:scripts/lib/gh-throttle.mjs", "we:scripts/operations/open-pr.mjs", "we:scripts/operations/pr-land-reasons.mjs", "we:scripts/pr-land.mjs", "we:scripts/push-gate-allowlist.json"]
dateOpened: "2026-12-13"
tags: []
---

# Split PR lane/open-pr-draft-mode-we-1 into focused changes

size-split-key:db8cf14288d39a25bcd1442d8d673fb9e8e52474e61c7c1f8d956da136cb30a5. Plan follow-up splits for PR lane/open-pr-draft-mode-we-1. File groups: we:scripts/lib: 101; we:scripts/operations: 26; we:scripts/pr-land.mjs: 215; we:scripts/push-gate-allowlist.json: 2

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
