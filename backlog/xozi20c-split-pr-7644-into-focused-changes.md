---
kind: story
size: 3
status: open
scope: ["we:docs/agent/platform-decisions.md", "we:scripts/conveyor/reconcile-pass.mjs", "we:scripts/conveyor/soak/breaks/rebuild-dry-run-json-timing.mjs", "we:scripts/lib/bounded-child.mjs", "we:scripts/lib/daemon-live-smoke.mjs", "we:scripts/lib/daemon-rebuild.mjs", "we:scripts/lib/daemon-rebuild/rebuild-job.mjs", "we:scripts/lib/gh-throttle.mjs", "we:scripts/lib/rebuild-smoke-trace.mjs", "we:scripts/operations/canonical-audit-gate.mjs", "we:scripts/operations/prototype-load-io.mjs", "we:scripts/operations/ruled-weakened-reader.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Split PR #7644 into focused changes

size-split-key:6b9180e871476f225ba1093928ad58a22bc7b960ad2bfb4592448c3fb2f2fca6. Plan follow-up splits for PR #7644. File groups: we:docs/agent: 75; we:scripts/conveyor: 16; we:scripts/lib: 516; we:scripts/operations: 39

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
