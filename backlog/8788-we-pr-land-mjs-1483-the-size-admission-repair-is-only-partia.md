---
bornAs: x6jz37x
kind: story
size: 2
status: open
scope: ["we:scripts/pr-land.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# we:pr-land.mjs:1483 The size-admission repair is only partial: the diff reader is now pinned, but for an overs (web-everything#8295)

1. `we:scripts/pr-land.mjs:1483` — The size-admission repair is only partial: the diff reader is now pinned, but for an oversized PR the same admitPrSize call still publishes the split card with a `git fetch` in the lane under the caller's plain environment, so the lane's own core.sshCommand runs.

Operator card follow-up for web-everything/web-everything#8295 (head d1c9ff2c079eeb4515eee167dfd7a703c9b23733).

Not worse than main (R903): Main publishes the split card in the same way: we:scripts/pr-land.mjs line 1454 there calls admitPrSize with only the folder, and neither we:scripts/lib/pr-size-admission.mjs nor we:scripts/operations/card-batch-file.mjs is changed by this request. The request adds a check of the lane before the first remote call and checked settings for the other calls.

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
