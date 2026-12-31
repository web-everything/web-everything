---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_data/__tests__/block-summary-text.test.ts"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a test in the CI job that already builds the FUI tools: render the overview through the real… (from web-everything/web-everything#8242 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_data/__tests__/block-summary-text.test.ts:13` — Add a test in the CI job that already builds the FUI tools: render the overview through the real weCard macro and spliceComponentsBatch, then assert that the summary adds no element. Also raise the producer pin whenever the FUI serializer's escaping changes, so an old artifact stops the build.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8242@2f330d55055960af01e0e48778e205068a5405f1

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
