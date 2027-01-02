---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:custom-elements.json", "we:conformance-vectors/__tests__/record-chart.fixture.ts"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a deterministic registry test asserting both tag-to-class mappings and their agreement with b… (from web-everything/web-everything#8388 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:custom-elements.json:1879` — Add a deterministic registry test asserting both tag-to-class mappings and their agreement with block metadata.
2. `we:conformance-vectors/__tests__/record-chart.fixture.ts:217` — Add rows to the `holds` table test: ['10.57','0.57',false], ['0.57','0.57',true], ['3,0.57','0.57',false]. As a general gate, a mutation check on the exported matcher helpers of the fixtures that fails when a regex alternative can be removed with all tests green.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8388@1313335cc585039d9650d0eaa6782726d30df125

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
