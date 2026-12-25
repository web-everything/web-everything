---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/record-chart.vectors.test.ts", "we:conformance-vectors/record-chart-harness-contract.md", "we:conformance-vectors/__tests__/record-chart.fixture.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add the named boundary test to the automated conformance suite. (from web-everything/web-everything#8031 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/record-chart.vectors.test.ts:145` — Add the named boundary test to the automated conformance suite.
2. `we:conformance-vectors/record-chart-harness-contract.md:30` — Add an automated runner-level test asserting not-run classification and independent-failure precedence.
3. `we:conformance-vectors/__tests__/record-chart.fixture.ts:331` — Add a named test with a cloned case whose hidden number shifts the longest stack by just under 1 px (expect true) and just over 1 px (expect false). For the class, add a gate that mutates numeric tolerances in changed conformance fixtures (to 0 and to a larger value) and requires a named test to redden.
4. `we:conformance-vectors/record-chart-harness-contract.md:169` — Assert that this sample breaks only `scaleKept` in each case of its line. More generally, let a contract line be marked as exact, and have the line test require that exactly the listed keys break for such lines.
5. `we:conformance-vectors/__tests__/record-chart.fixture.ts:241` — Add a test with a plot low enough that the minimum length decides the longest stack, or remove the branch. The same mutation gate on changed fixture lines would catch the class.
6. `we:conformance-vectors/__tests__/record-chart.vectors.test.ts:145` — Add a deterministic boundary test covering unequal lengths below, exactly at, and above one pixel.
7. `we:conformance-vectors/__tests__/record-chart.vectors.test.ts:163` — Add a deterministic runner test asserting not-run status without layout and failed status when an independent key also fails.
8. `we:conformance-vectors/__tests__/record-chart.vectors.test.ts` — Add a deterministic boundary test covering nonzero subpixel differences, exactly one pixel, and a difference above one pixel.
9. `we:conformance-vectors/record-chart-harness-contract.md` — Add a deterministic runner test asserting not-run classification for layout-only uncertainty and failed classification when an unrelated key fails.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8031@d4071ff0d8f4f5f28dd026486dc736ff447990d4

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
