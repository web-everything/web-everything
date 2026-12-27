---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/record-table.njk", "we:conformance-vectors/record-list.vectors.ts", "we:conformance-vectors/record-list-harness-contract.md", "we:src/_includes/block-descriptions/record-list.njk", "we:conformance-vectors/__tests__/record-list.vectors.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add element-kind-parameterized update cases and require each newly covered kind to appear in the… (from web-everything/web-everything#8119 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/record-table.njk:42` — Add element-kind-parameterized update cases and require each newly covered kind to appear in the conformance suite.
2. `we:src/_includes/block-descriptions/record-table.njk:42` — Add deterministic driver assertions for redraw count, scroll position, fold state and focus destination, with named cases mapped to each guarantee.
3. `we:conformance-vectors/record-list.vectors.ts:82` — Add a deterministic precedence matrix covering absent and explicitly supplied actionLink values alongside action-refused.
4. `we:conformance-vectors/record-list.vectors.ts:94` — Add a case with a hidden title plus href and action that asserts tabStops, and a faulty sample 'keeps a hidden title in the name of the action'. As a deterministic gate, have the vector test fail when any returned string of a case with a hidden title contains the raw title.
5. `we:conformance-vectors/record-list.vectors.ts:88` — Add cases for action-refused set later over an action-href, for link=false and link-refused set later over an href, and for a resolved actionLink beside action-refused. As a gate, require each refusal input declared in we:record-list.json to appear in at least one 'set' step of the suite.
6. `we:conformance-vectors/record-list-harness-contract.md:16` — Put the reading moment in the step, for example read: 'same-turn', and add a faulty sample 'applies a refusal only with the next redraw' that must fail refusal-set-later and hidden-title-set-later. The existing test that every faulty sample breaks its keys would then guard it.
7. `we:src/_includes/block-descriptions/record-table.njk:42` — Add named cases in we:web-everything/web-everything/conformance-vectors/record-list.vectors.ts for tile/group updates, immediate hiding, refusal focus fallback, and preservation of scroll/folds; add a CI-checked mapping from each new RV-16 obligation to its case and observable assertion.
8. `we:src/_includes/block-descriptions/record-list.njk:27` — Add action-link-wins-over-action-refused in we:web-everything/web-everything/conformance-vectors/record-list.vectors.ts, asserting the resolved link's tab stop and destination with action-refused present; add a fixture fault that reverses this precedence and require the named case to reject it in CI.
9. `we:src/_includes/block-descriptions/record-table.njk:42` — Add named conformance cases for tile/group updates, reader-state preservation, focus fallback, synchronous removal, and one redraw per turn; require each new normative guarantee to map to an observable assertion, with timing assertions made during step execution.
10. `we:src/_includes/block-descriptions/record-list.njk:27` — Add a table-driven precedence test covering action-refused together with resolved, null, and false actionLink values, and require conflicting-input cases whenever another fallback source is introduced.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8119@5072b85577b847beb6c949752b5b3dc453d5b711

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
