---
kind: story
size: 3
status: open
scope: ["we:docs/agent/platform-decisions.md", "we:scripts/conveyor/soak/breaks/card-batch-prevention-cap-unbounded.mjs", "we:scripts/lib/card-batch-settings.mjs", "we:scripts/operations/card-batch-file.mjs", "we:scripts/operations/card-batch-io.mjs", "we:scripts/operations/card-batch.mjs", "we:scripts/operations/land-prevention-card.mjs", "we:scripts/push-gate-allowlist.json", "we:scripts/settings/prevention-batch.json"]
dateOpened: "2026-12-03"
tags: []
---

# Split PR lane/prevention-batch-max-open-prs-1 into focused changes

size-split-key:8464f40e24ad69e3484114612c553408fe2fa95c16bffbca66ef081e94c14d91. Plan follow-up splits for PR lane/prevention-batch-max-open-prs-1. File groups: we:docs/agent: 16; we:scripts/conveyor: 46; we:scripts/lib: 43; we:scripts/operations: 269; we:scripts/push-gate-allowlist.json: 1; we:scripts/settings: 6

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
