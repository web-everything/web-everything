---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/record-chart.fixture.ts", "we:conformance-vectors/record-chart.vectors.ts", "we:conformance-vectors/record-list.vectors.ts", "we:conformance-vectors/__tests__/record-chart.vectors.test.mjs", "we:conformance-vectors/__tests__/record-list.vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a parameterized test asserting the appropriate whyNot reason for hidden, missing, and unreada… (from web-everything/web-everything#8006 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/record-chart.fixture.ts:122` — Add a parameterized test asserting the appropriate whyNot reason for hidden, missing, and unreadable unsplit values, and include it in the existing test gate.
2. `we:conformance-vectors/record-chart.vectors.ts:299` — Extend the suite test with a deterministic check: for each chart mode (split and unsplit), the cases with a readable value under a hidden entry must include both spellings of hidden, both entry shapes (list and single), and at least one with a host wording listed in `nowhere`. Add faulty samples 'reads only one spelling of hidden on an unsplit chart' and 'shows the host wording beside a hidden item'.
3. `we:conformance-vectors/record-list.vectors.ts:84` — Add a suite check that every record-list case whose `action-href` or `actionLink` gives an address and which expects `tabStops` without the action also asks `pressAction: null`. Then add the two cases to the line of 'leaves a refused address clickable'.
4. `we:conformance-vectors/record-list.vectors.ts:78` — Add a vector with a script address in `actionLink.href` and a faulty sample 'trusts the address of a link object'. Back it with a suite check that every scheme refused through `action-href` also has a case through `actionLink`.
5. `we:conformance-vectors/record-list.vectors.ts` — Add a deterministic coverage gate requiring every no-action vector to observe `pressAction: null`, alongside its keyboard assertions.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8006@f3ac9e34a7dbe5b827eaf04259abeb25972a7d83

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
