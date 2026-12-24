---
kind: story
size: 3
status: open
scope: ["we:AGENTS.md", "we:conformance-vectors/badge.vectors.ts", "we:conformance-vectors/card.vectors.ts", "we:conformance-vectors/disclosure.vectors.ts", "we:conformance-vectors/index.ts", "we:conformance-vectors/meter.vectors.ts", "we:conformance-vectors/plain-parts-harness-contract.md", "we:conformance-vectors/progress.vectors.ts", "we:src/_data/blocks/badge.json", "we:src/_data/blocks/card.json", "we:src/_data/blocks/disclosure.json", "we:src/_data/blocks/meter.json", "we:src/_data/blocks/progress.json", "we:src/_includes/block-descriptions/badge.njk", "we:src/_includes/block-descriptions/card.njk", "we:src/_includes/block-descriptions/disclosure.njk", "we:src/_includes/block-descriptions/meter.njk", "we:src/_includes/block-descriptions/progress.njk", "we:src/_includes/block-descriptions/record-lanes.njk", "we:src/_includes/plug-descriptions/customserializer.njk", "we:src/_includes/plug-descriptions/customserializerregistry.njk", "we:src/_includes/project-webdirectives.njk"]
dateOpened: "2026-12-23"
tags: []
---

# Split PR lane/we-plateau-parts into focused changes

size-split-key:b7f4222ae127aad27204a9ecf02c89052a29080c6248c283109362a2822fef5a. Plan follow-up splits for PR lane/we-plateau-parts. File groups: we:AGENTS.md: 2; we:conformance-vectors/badge.vectors.ts: 49; we:conformance-vectors/card.vectors.ts: 57; we:conformance-vectors/disclosure.vectors.ts: 104; we:conformance-vectors/index.ts: 15; we:conformance-vectors/meter.vectors.ts: 61; we:conformance-vectors/plain-parts-harness-contract.md: 79; we:conformance-vectors/progress.vectors.ts: 62; we:src/&#95;data: 195; we:src/&#95;includes: 120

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
