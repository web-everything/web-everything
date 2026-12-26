---
kind: story
size: 3
status: open
scope: ["we:config/constellation-ownership.json", "we:custom-elements.json", "we:scripts/gen-cem.mjs", "we:src/_data/blocks/master-detail.json", "we:tests/interaction/fixtures/router-adapter.mjs", "we:tests/interaction/fixtures/router-example.html"]
dateOpened: "2026-12-26"
tags: []
---

# Split PR lane/we-manifest-yaml-router-adapter into focused changes

size-split-key:a8ca1281d2dd2c7a42ee703d53803e27ff617deeecb11b39a281e19e7979a679. Plan follow-up splits for PR lane/we-manifest-yaml-router-adapter. File groups: we:config/constellation-ownership.json: 6; we:custom-elements.json: 2389; we:scripts/gen-cem.mjs: 80; we:src/&#95;data: 2; we:tests/interaction: 52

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
