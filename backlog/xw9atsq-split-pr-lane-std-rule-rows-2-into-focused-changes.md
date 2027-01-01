---
kind: story
size: 3
status: open
scope: ["we:conformance-vectors/badge.vectors.ts", "we:conformance-vectors/button.vectors.ts", "we:conformance-vectors/card.vectors.ts", "we:conformance-vectors/detail-panel-harness-contract.md", "we:conformance-vectors/disclosure.vectors.ts", "we:conformance-vectors/meter.vectors.ts", "we:conformance-vectors/picture-pair-harness-contract.md", "we:conformance-vectors/plain-parts-harness-contract.md", "we:conformance-vectors/plain-parts.vectors.json", "we:conformance-vectors/record-chart-harness-contract.md", "we:conformance-vectors/record-chart.vectors.ts", "we:conformance-vectors/record-list-harness-contract.md", "we:conformance-vectors/record-list.vectors.ts", "we:conformance-vectors/record-series-harness-contract.md", "we:conformance-vectors/record-series.vectors.ts"]
dateOpened: "2026-12-31"
tags: []
---

# Split PR lane/std-rule-rows-2 into focused changes

size-split-key:562bb584d1441007cc9c623c7c1aa732761bcc9aa6520b12942d277ebe607534. Plan follow-up splits for PR lane/std-rule-rows-2. File groups: we:conformance-vectors/badge.vectors.ts: 28; we:conformance-vectors/button.vectors.ts: 15; we:conformance-vectors/card.vectors.ts: 33; we:conformance-vectors/detail-panel-harness-contract.md: 23; we:conformance-vectors/disclosure.vectors.ts: 49; we:conformance-vectors/meter.vectors.ts: 44; we:conformance-vectors/picture-pair-harness-contract.md: 62; we:conformance-vectors/plain-parts-harness-contract.md: 111; we:conformance-vectors/plain-parts.vectors.json: 41; we:conformance-vectors/record-chart-harness-contract.md: 160; we:conformance-vectors/record-chart.vectors.ts: 83; we:conformance-vectors/record-list-harness-contract.md: 179; we:conformance-vectors/record-list.vectors.ts: 91; we:conformance-vectors/record-series-harness-contract.md: 73; we:conformance-vectors/record-series.vectors.ts: 15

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
