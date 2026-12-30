---
kind: story
size: 3
status: open
scope: ["we:.github/workflows/deploy.yml", "we:.github/workflows/update-visual-baselines.yml", "we:scripts/ci/copy-build-output.mjs", "we:scripts/ci/locked-build.mjs", "we:scripts/lib/protected-path-floor.mjs", "we:scripts/lib/repo-scan-tests.mjs", "we:src/_data/buildId.js"]
dateOpened: "2026-12-30"
tags: []
---

# Split PR lane/we-deploy-locked-build into focused changes

size-split-key:943c95f2148429ac06dfa87a21d45ec198eee6951beb97ffcc9c0704629ff9c4. Plan follow-up splits for PR lane/we-deploy-locked-build. File groups: we:.github/workflows: 114; we:scripts/ci: 281; we:scripts/lib: 8; we:src/&#95;data: 3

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
