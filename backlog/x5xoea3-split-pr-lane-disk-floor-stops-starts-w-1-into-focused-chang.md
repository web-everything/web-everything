---
kind: story
size: 3
status: open
scope: ["we:scripts/conveyor/await-verify-pass.mjs", "we:scripts/conveyor/health-smells/disk-space.mjs", "we:scripts/conveyor/health-watch.mjs", "we:scripts/conveyor/load-flake-reverify.mjs", "we:scripts/conveyor/review-tmp-health.mjs", "we:scripts/conveyor/soak/breaks/verify-request-local-policy.mjs", "we:scripts/conveyor/verify-dispatch.mjs", "we:scripts/lane-pool.mjs", "we:scripts/lib/disk-floor.mjs", "we:scripts/lib/dispatch-throttle.mjs", "we:scripts/lib/repo-scan-tests.mjs", "we:scripts/lib/resource-gate.mjs", "we:scripts/lib/settings-registry-metadata.d/settings/diskFloor.json", "we:scripts/settings/disk-floor.json", "we:skills-src/conveyor/review-daemon.mjs", "we:skills-src/conveyor/verify-daemon.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Split PR lane/disk-floor-stops-starts.w-1 into focused changes

size-split-key:e9072e5f9bc5faa03993d9e9a9fc03ad092a7b1fa2e0a7cecd34e55f54cacafc. Plan follow-up splits for PR lane/disk-floor-stops-starts.w-1. File groups: we:scripts/conveyor: 75; we:scripts/lane-pool.mjs: 4; we:scripts/lib: 235; we:scripts/settings: 4; we:skills-src/conveyor: 9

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
