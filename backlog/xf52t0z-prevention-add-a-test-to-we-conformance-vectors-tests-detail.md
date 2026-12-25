---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/detail-panel-harness-contract.md", "we:conformance-vectors/__tests__/detail-panel.vectors.test.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a test to we:conformance-vectors/__tests__/detail-panel.vectors.test.ts: every case with more… (from web-everything/web-everything#8005 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/detail-panel-harness-contract.md:238` — Add a test to we:conformance-vectors/__tests__/detail-panel.vectors.test.ts: every case with more than one `close` step (or `close()` call) must observe `asked` with a value of at least 2.
2. `we:conformance-vectors/__tests__/detail-panel.vectors.test.ts:73` — Add a test to we:conformance-vectors/__tests__/detail-panel.vectors.test.ts: every key named in a fault line must be observed by at least one case of that line. That would catch e10. Catching e14 as well needs lines whose cases all share the same keys to require every key in every case.
3. `we:conformance-vectors/detail-panel-harness-contract.md:238` — Add a parameterized driver-contract test covering all repeated-close cases against the three negative controls, and require it in the conformance test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8005@4264cb577a96a270794e43e76a4efda0b083309b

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
