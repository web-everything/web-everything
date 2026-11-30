---
bornAs: x6pscop
kind: story
size: 3
status: open
dateOpened: "2026-11-29"
scope: ["we:scripts/operations/", "we:scripts/lib/", "we:scripts/conveyor/"]
scopeRationale: "Shared gate must cover build and audit-fix callers and their wiring tests; narrow paths during preparation."
tags: [prevention]
---

# Preserve required prep files through build and audit fixes

Prevention owed by the changes-requested review of PR #7685: commit ac0b2d2d4e restored the old smoke sample and removed we:scripts/settings/rebuild-smoke.json from the net diff, leaving a test-only PR that did not deliver GH-SMOKE-SHARED-READS.S1.1. File this gate separately from the sample-setting repair.

## Design

Add a shared deterministic gate to the build and audit-fix paths before PR opening or publishing a fix. Resolve the PR's own base and compare the final net changed-file set with the required files declared in the prep's Scope or Spec. Preserve the pre-audit changed-file set so an audit removing a required file stops with a diagnostic instead of pushing. Inspect we:scripts/operations/deliver-item-wrapper.mjs, we:scripts/operations/open-pr.mjs and we:scripts/pr-land.mjs when choosing the shared enforcement point; this card proposes a new check, not a claim that their current gates were exhaustively audited.

## Acceptance

- A required settings file absent from the net diff prevents PR opening and audit-fix publication, naming the missing path.
- An audit that removes a previously changed required Scope file stops and reports; it cannot publish a test-only replacement.
- All required files present passes, including a PR whose base is another lane.
- An unreadable prep, unavailable base or incomplete changed-file read refuses with an operator-visible recovery instruction.

## Edge cases

Handle multiple Scope/Spec files, directory prefixes, renames, deleted files and changes fully reverted by an audit. Normalize repository-qualified paths once. Treat prep text as data, never shell commands. Bound reads and refuse truncated input; do not infer success from an empty diff on error.

## Test plan

Use hermetic build and audit-fix wiring tests with captured publication effects. Reproduce the PR #7685 shape with only the test file changed and a required settings path absent; assert no publication. Include all-files-present and stacked-base controls, unreadable inputs and a fix pass that removes one required file.

## Proof plan

Record a red/green replay of both publication paths, including the named refusal and zero publication effects on the missing-file case. This follow-up gate is not implemented by PR #7685's sample-setting repair.
