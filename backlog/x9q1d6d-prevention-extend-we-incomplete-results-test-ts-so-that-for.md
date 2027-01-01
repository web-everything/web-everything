---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-series-harness-contract.md", "we:conformance-vectors/detail-panel-harness-contract.md"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Extend we:incomplete-results.test.ts so that, for each contract saying a step input is reported a… (from web-everything/web-everything#8336 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-series-harness-contract.md:12` — Extend `we:incomplete-results.test.ts` so that, for each contract saying a step input is reported as incomplete, a report lacking that capability must come out as `incomplete: ['readerZone']` and never as passed.
2. `we:conformance-vectors/detail-panel-harness-contract.md:1226` — Add a case `address/fragment-that-names-no-record/malformed-encoding` with a faulty sample that throws on decoding, or name it under DP-3 in "Not graded". More generally, add a review checklist line: a case that requires decoding also needs an undecodable input.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8336@c643586dd7a6913ae29df6d44690024d28a7a80f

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
