---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-table-harness-contract.md"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic driver test that asserts distinct page instances per press and captures a sec… (from web-everything/web-everything#8187 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-table-harness-contract.md:67` — Add a deterministic driver test that asserts distinct page instances per press and captures a second navigation scheduled just before the one-second deadline; run it as a required harness check.
2. `we:conformance-vectors/record-table-harness-contract.md:67` — Add a driver self-test to the harness kit: a sample page that opens a second address about 500 ms after the right one, and one whose refused link opens late. A driver must report `not as pressed` and `refused, but followed` for them before its results count.
3. `we:conformance-vectors/record-table-harness-contract.md:67` — Add deterministic driver tests to CI that assert distinct page instances per press and capture a second navigation arriving just before the one-second deadline.
4. `we:conformance-vectors/record-table-harness-contract.md:67` — Add deterministic driver tests with a controlled clock and page instrumentation, and require them in the conformance test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8187@c060ef5ca382596f97093496ddf62df09de376d0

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
