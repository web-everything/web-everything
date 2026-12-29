---
kind: story
size: 3
status: open
scope: ["we:scripts/conveyor/lane-pool-health-watch.mjs", "we:scripts/conveyor/lease-reaper.mjs", "we:scripts/conveyor/soak/breaks/refresh-config-before-healing.mjs", "we:scripts/lane-drain.mjs", "we:scripts/lane-pool.mjs", "we:scripts/lane-whois.mjs", "we:scripts/lib/health-watch-lane-scan.mjs", "we:scripts/lib/lane-card-salvage.mjs", "we:scripts/lib/lane-git-hardening.mjs", "we:scripts/lib/lane-history.mjs", "we:scripts/lib/lane-litter.mjs", "we:scripts/lib/lane-pool-recover.mjs", "we:scripts/lib/lane-repair.mjs", "we:scripts/lib/lane-salvage.mjs", "we:scripts/lib/verify-lane-gate.mjs", "we:scripts/push-gate-allowlist.json", "we:scripts/readiness/scope-lease-collect.mjs", "we:scripts/verify-lane.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Split PR lane/we-lane-followups-2 into focused changes

size-split-key:9c597d8aa37b9e387ee00c201b6aba46ab9a4901ead19737b24e65249f254cac. Plan follow-up splits for PR lane/we-lane-followups-2. File groups: we:scripts/conveyor: 20; we:scripts/lane-drain.mjs: 2; we:scripts/lane-pool.mjs: 273; we:scripts/lane-whois.mjs: 4; we:scripts/lib: 379; we:scripts/push-gate-allowlist.json: 4; we:scripts/readiness: 2; we:scripts/verify-lane.mjs: 8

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
