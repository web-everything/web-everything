---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/disclosure.njk", "we:src/_includes/block-descriptions/record-table.njk", "we:src/_includes/block-descriptions/tabs.njk", "we:conformance-vectors/picture-pair-harness-contract.md", "we:conformance-vectors/record-list.vectors.ts", "we:conformance-vectors/record-list-harness-contract.md", "we:conformance-vectors/__tests__/record-list.fixture.ts", "we:conformance-vectors/__tests__/code-view.vectors.test.ts", "we:conformance-vectors/__tests__/record-list.vectors.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add a deterministic assertion to disclosure/summary/nothing-to-say that the fallback words are vi… (from web-everything/web-everything#8124 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/disclosure.njk:29` — Add a deterministic assertion to disclosure/summary/nothing-to-say that the fallback words are visible, with a faulty sample that supplies an accessible name alone.
2. `we:src/_includes/block-descriptions/record-table.njk:52` — Add transition vectors and faulty samples for both arrival orders, asserting removal of the element's link, retained replacement text, refusal messaging, and warning; for rows, observe the immediate effect required by RV-16.
3. `we:src/_includes/block-descriptions/tabs.njk:31` — Add a narrow-list vector initially selecting the last tab, assert chosenInView and unchanged page scroll, and require a faulty sample that omits initial reveal to fail.
4. `we:conformance-vectors/picture-pair-harness-contract.md:83` — Run a shared reporting-contract test against every affected suite, checking omitted, undefined, and inherited observations, complete missing-key lists, and readable failures alongside missing keys.
5. `we:conformance-vectors/record-list.vectors.ts:198` — Add a vector with a named and an unnamed closed element beside `link-refused`, plus a faulty sample 'shows a closed element where the link is refused'. As a gate, run a mutation or branch check over the fixture models that fails when a guard branch such as `keptOut` can be removed with all tests green.
6. `we:src/_includes/block-descriptions/record-table.njk:52` — Add `set`-after-render vectors for a refusal, a hidden entry and a link beside an element, in both suites. As a gate, extend the 'every rule of the page has a line' test so that each MUST or MUST NOT clause carries an id that maps to a case or to an explicit 'no case yet' entry.
7. `we:conformance-vectors/record-list-harness-contract.md:25` — Add a kind such as `wrapped-link` to both harness contracts, with a refused-link vector and a faulty sample 'looks only at the element itself for a link'. The same clause-to-case mapping gate as for the later refusal would catch the class.
8. `we:conformance-vectors/__tests__/record-list.fixture.ts:91` — Add row vectors with `link: false` and a refused link object beside a title element, or parametrize the model test over all refusal forms as we:record-table.vectors.test.ts does. The mutation or branch check over the fixture models would flag the unused alternatives.
9. `we:conformance-vectors/__tests__/code-view.vectors.test.ts` — Use a shared reporting contract test and a deterministic registry check requiring every contract promising incomplete reporting to participate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8124@ac6133c0763686fb5aaef64015243867020d771b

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
