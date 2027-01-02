---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_data/__tests__/block-examples.test.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic test comparing the example-bearing part IDs against the required inventory. (from web-everything/web-everything#8366 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_data/__tests__/block-examples.test.ts:90` — Add a deterministic test comparing the example-bearing part IDs against the required inventory.
2. `we:src/_data/__tests__/block-examples.test.ts:105` — Maintain a checked mapping from behavioral example guarantees to named runtime tests, using observable assertions for each promised outcome.
3. `we:src/_data/__tests__/block-examples.test.ts:78` — In the same test, refuse text that begins with [ or { in any setting, or parse it and run linksOut and addresses on the result. Add an it.each case for { part: 'breadcrumb', set: { items: '[{"label":"Orders","href":"https://example.com/"}]' } }.
4. `we:src/_data/__tests__/block-examples.test.ts:73` — Widen the name check to anything that ends in href or src in any spelling, for example /(href|src|links?)$/i, or refuse app-shell `config` in examples, as was done for pagination's `param`. Add an it.each case for the `logoSrc` example above.
5. `we:src/_data/__tests__/block-examples.test.ts:73` — Add one it.each case for each name form with plain text: links: ['../tasks'], laneLinks: ['tasks'], link: 'tasks' and 'action-href': 'review'.
6. `we:src/_data/__tests__/block-examples.test.ts:25` — Add it.each cases for innerHTML, srcdoc, outerHTML and `is` that expect the 'refused:' fault.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8366@4e84b949753903609b26a700997d8c28b79c91c5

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
