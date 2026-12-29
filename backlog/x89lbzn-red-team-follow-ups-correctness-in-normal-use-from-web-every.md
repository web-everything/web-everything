---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/review-loop-cli.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8148 (head caa01dfed)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8148 (reviewed head `caa01dfed5be7978c829be4de829bd0ae1925278`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/review-loop-cli.mjs:1113` — (failing-input, degraded) Cross-repository follow-ups are filed with WE file scopes.
   - Scenario: Review frontier-ui/frontierui#7 adding we:blocks/spacer/spacer.ts with a degraded correctness/coverage finding. The production policy permits the follow-up, but the card builder emits scope we:blocks/spacer/spacer.ts and the same incorrect locus in its digest. The new caller forwards these unchanged. The card should identify the Frontier UI file with fui:, so subsequent work targets the correct repository.
   - Class: correctness-in-normal-use (basis: Read-only probes of the production policy and builder returned eligible=true, findingHolds=false, and scope we:blocks/spacer/spacer.ts for the Frontier UI input.)
   - Claude's re-check: demonstrated break
2. `we:scripts/operations/review-loop-cli.mjs:1117` — (edge-case, degraded) A different finding at the same location can reuse an earlier follow-up receipt.
   - Scenario: On one head, accept and queue a mandatory correctness/layout finding at we:blocks/button/button.ts:4 saying 'Long labels wrap below the button'. Re-review that head within six hours and accept a different mandatory correctness/layout finding there saying 'Focus ring is clipped by the container'. Both produce the same fingerprint, so the earlier receipt suppresses filing the second finding. The second claim should be added to a card instead of being reported as already filed.
   - Class: correctness-in-normal-use (basis: A read-only probe produced fingerprint 0834086bc785c847 for both distinct findings, and the exact retained-receipt function accepted the first receipt for the second. The new cross-run receipt lookup therefore treats their shared location and lens as sufficient evidence of filing.)
   - Claude's re-check: demonstrated break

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
