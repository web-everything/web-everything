---
kind: story
size: 3
status: open
scope: ["we:conformance-vectors/index.ts", "we:conformance-vectors/one-value-harness-contract.md", "we:conformance-vectors/one-value.vectors.json", "we:conformance-vectors/one-value.vectors.ts", "we:conformance-vectors/webdirectives-ssr-harness-contract.md", "we:conformance-vectors/webdirectives-ssr.vectors.json", "we:conformance-vectors/webdirectives-ssr.vectors.ts", "we:scripts/lib/repo-scan-tests.mjs", "we:src/_includes/plug-descriptions/customexpressionparser.njk", "we:src/_includes/plug-descriptions/customexpressionparserregistry.njk", "we:src/_includes/project-webdirectives.njk", "we:src/_includes/project-webexpressions.njk"]
dateOpened: "2026-12-25"
tags: []
---

# Split PR lane/we-plug-pages-expressions into focused changes

size-split-key:35f0b66b435a05ca01cae919dcda8c9ae17c21d7203920d60587ad11d7f58cf2. Plan follow-up splits for PR lane/we-plug-pages-expressions. File groups: we:conformance-vectors/index.ts: 3; we:conformance-vectors/one-value-harness-contract.md: 117; we:conformance-vectors/one-value.vectors.json: 58; we:conformance-vectors/one-value.vectors.ts: 11; we:conformance-vectors/webdirectives-ssr-harness-contract.md: 7; we:conformance-vectors/webdirectives-ssr.vectors.json: 33; we:conformance-vectors/webdirectives-ssr.vectors.ts: 21; we:scripts/lib: 7; we:src/&#95;includes: 366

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
