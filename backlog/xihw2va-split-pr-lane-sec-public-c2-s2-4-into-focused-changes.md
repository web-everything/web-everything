---
kind: story
size: 3
status: open
scope: ["we:scripts/lib/private-publish-policy.mjs", "we:scripts/lib/settings-registry-metadata.d/settings/privatePublishPolicy.json", "we:scripts/rust-scan/src/main.rs", "we:scripts/rust-scan/src/private_match.rs", "we:scripts/settings/private-publish-policy.json"]
dateOpened: "2026-12-22"
tags: []
---

# Split PR lane/sec-public-c2-s2-4 into focused changes

size-split-key:28ffb302a8e2a5d587c6645b62b607334a203a5dcca9839257a1c5fba2a595e0. Plan follow-up splits for PR lane/sec-public-c2-s2-4. File groups: we:scripts/lib: 157; we:scripts/rust-scan: 207; we:scripts/settings: 4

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
