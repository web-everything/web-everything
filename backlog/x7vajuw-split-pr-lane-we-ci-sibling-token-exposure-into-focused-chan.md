---
kind: story
size: 3
status: open
scope: ["we:.github/workflows/ci-self.yml", "we:.github/workflows/ci-timings-refresh.yml", "we:.github/workflows/ci.yml", "we:.github/workflows/codex-sandbox-proof.yml", "we:.github/workflows/deploy.yml", "we:.github/workflows/test-selection-measure.yml", "we:.github/workflows/update-visual-baselines.yml", "we:scripts/lib/repo-scan-tests.mjs", "we:scripts/operations/urgent-verify-marker.mjs"]
dateOpened: "2026-12-13"
tags: []
---

# Split PR lane/we-ci-sibling-token-exposure into focused changes

size-split-key:39af6300f67dd59cf1dec1ee3c9411f9c1cf628d7ea5902d7dce03adb40ce54c. Plan follow-up splits for PR lane/we-ci-sibling-token-exposure. File groups: we:.github/workflows: 336; we:scripts/lib: 7; we:scripts/operations: 6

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
