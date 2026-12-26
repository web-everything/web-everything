---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/detail-panel.coverage.json", "we:conformance-vectors/detail-panel.vectors.ts", "we:conformance-vectors/__tests__/detail-panel.vectors.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add the named focus test and a deterministic coverage gate requiring separate test mappings for d… (from web-everything/web-everything#8092 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/detail-panel.coverage.json:304` — Add the named focus test and a deterministic coverage gate requiring separate test mappings for distinct interaction triggers.
2. `we:conformance-vectors/detail-panel.coverage.json:309` — Add the named test and a coverage gate rejecting newly introduced behavioral guarantees mapped only to notTested.
3. `we:conformance-vectors/detail-panel.coverage.json:310` — Add the named test and a coverage gate rejecting newly introduced behavioral guarantees mapped only to notTested.
4. `we:conformance-vectors/detail-panel.coverage.json:311` — Add the named test and a coverage gate rejecting newly introduced behavioral guarantees mapped only to notTested.
5. `we:conformance-vectors/detail-panel.coverage.json:312` — Add the named test and a coverage gate rejecting newly introduced behavioral guarantees mapped only to notTested.
6. `we:conformance-vectors/detail-panel.coverage.json:313` — Add the named test and a coverage gate rejecting newly introduced behavioral guarantees mapped only to notTested.
7. `we:conformance-vectors/detail-panel.coverage.json:314` — Add the named test using nonconsecutive IDs and reordered rows, plus a coverage gate rejecting new behavioral guarantees mapped only to notTested.
8. `we:conformance-vectors/detail-panel.coverage.json:305` — Split the sentence in the rule page and the map so that each trigger has its own entry. Then add a case with `focus` on far rows that observes `readsBegun`, with its own faulty sample. As a gate, let the coverage test accept a `partly` field and fail when the contract names a limit that the map shows as fully covered.
9. `we:conformance-vectors/detail-panel.coverage.json:310` — File a follow-up card that adds a case and a faulty sample for each of the six promises, with the visible row order passed to `keepsTheLimit`. As a gate, let the coverage test require every `notTested` entry to name an open backlog card.
10. `we:conformance-vectors/detail-panel.vectors.ts:65` — Add direct `judgeDetailPanel` tests for the three branches: a `render` with `record`, the message on the upward walk, and an all-rows reading that is still running. A mutation or branch-coverage check on `we:conformance-vectors/detail-panel.vectors.ts` would catch the whole class.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8092@54abc0c8a5e439f1a0dc322c0851e55a4d3bdfa3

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
