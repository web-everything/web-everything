---
kind: story
size: 3
status: open
scope: ["we:conformance-vectors/index.ts", "we:conformance-vectors/webdirectives-ssr-harness-contract.md", "we:conformance-vectors/webdirectives-ssr.vectors.json", "we:conformance-vectors/webdirectives-ssr.vectors.ts", "we:docs/agent/platform-decisions.md", "we:src/_includes/project-webdirectives.njk"]
dateOpened: "2026-12-23"
tags: []
---

# Split PR lane/we-ssr-unsafe-places-1 into focused changes

size-split-key:2317ab750028bc33e8e20ae54f37354dc6eb99889cd102df15054920e7554cce. Plan follow-up splits for PR lane/we-ssr-unsafe-places-1. File groups: we:conformance-vectors/index.ts: 2; we:conformance-vectors/webdirectives-ssr-harness-contract.md: 26; we:conformance-vectors/webdirectives-ssr.vectors.json: 474; we:conformance-vectors/webdirectives-ssr.vectors.ts: 466; we:docs/agent: 6; we:src/&#95;includes: 96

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
