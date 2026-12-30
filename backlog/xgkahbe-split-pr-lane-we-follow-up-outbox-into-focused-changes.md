---
kind: story
size: 3
status: open
scope: ["we:docs/agent/testing.md", "we:scripts/lib/follow-up-outbox.mjs", "we:scripts/lib/prevention-landing-job.mjs", "we:scripts/lib/protected-path-floor.mjs", "we:scripts/lib/review-loop-policy.mjs", "we:scripts/lib/shared-smoke-identity.mjs", "we:scripts/operations/land-prevention-card.mjs", "we:scripts/operations/needs-you-feed.mjs", "we:scripts/operations/review-loop-cli.mjs", "we:scripts/operations/review-pr.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Split PR lane/we-follow-up-outbox into focused changes

size-split-key:8a9d6af75729a6a033d6b381f9ff90999f12868f1dc4d4c53fd04d1f0e6fc324. Plan follow-up splits for PR lane/we-follow-up-outbox. File groups: we:docs/agent: 2; we:scripts/lib: 228; we:scripts/operations: 301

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
