---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/status-line.vectors.ts", "we:conformance-vectors/live-region-status.vectors.ts", "we:conformance-vectors/__tests__/status-line.vectors.test.mjs", "we:conformance-vectors/__tests__/live-region-status.vectors.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add the conflicting-language case and an ancestor-first faulty sample to the existing determinist… (from web-everything/web-everything#8226 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/status-line.vectors.ts` — Add the conflicting-language case and an ancestor-first faulty sample to the existing deterministic sample-failure gate.
2. `we:conformance-vectors/status-line.vectors.ts:100` — Add a case such as `markup-in-say-is-said-as-text` (say: '<b>Done</b>', expecting `said` to hold the literal words) with its own faulty sample. For the class: a standards check that every free-text attribute of a block with a conformance suite has at least one case whose value contains '<'.
3. `we:conformance-vectors/live-region-status.vectors.ts` — Add the named case and a deterministic faulty sample that cancels recognized kinds only; require the existing sample-to-case checks to detect it.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8226@b5596e310f56d4959aec2811f70954e2db500fdf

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
