---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_data/semantics/result-range-label.json", "we:conformance-vectors/record-list.vectors.ts", "we:conformance-vectors/record-list-harness-contract.md", "we:conformance-vectors/input-family.vectors.ts", "we:conformance-vectors/live-region-status-harness-contract.md", "we:conformance-vectors/data-state.vectors.ts", "we:conformance-vectors/__tests__/record-list.vectors.test.mjs", "we:conformance-vectors/__tests__/input-family.vectors.test.mjs", "we:conformance-vectors/__tests__/data-state.vectors.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Require changed behavioral guarantees to reference a repository-qualified test file and named cas… (from web-everything/web-everything#8267 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_data/semantics/result-range-label.json:3` — Require changed behavioral guarantees to reference a repository-qualified test file and named case, with a deterministic check that each reference resolves.
2. `we:conformance-vectors/record-list.vectors.ts:573` — Add a suite check that every resolved link object in the vectors carries what RV-6 requires (href, plus origin for an address, or standard and id for a record), except in cases that name the missing field. Alternatively, make the model refuse an object without origin and add a faulty sample that refuses only for that reason.
3. `we:conformance-vectors/record-list-harness-contract.md:1206` — Add a deterministic check to the shared contract parsing or to check:standards: within the faulty-samples section, a table row must follow a header, a separator or another row directly.
4. `we:src/_data/semantics/result-range-label.json:3` — Add the named case and a deterministic gate requiring changed behavioral guarantees to reference registered conformance cases and assertion keys.
5. `we:conformance-vectors/input-family.vectors.ts:1165` — Add an assertion in we:input-family.vectors.test.ts: for every case that expects `thumbAt`, compute the exact fraction from `value` and the limits, and fail if it is within about 0.02 of a tie (x.x5). Values like 160/200 or 26/100 avoid the tie.
6. `we:conformance-vectors/live-region-status-harness-contract.md:31` — Add one sentence to the contract: only nodes produced by parsing a message's text count (innerHTML, insertAdjacentHTML, DOMParser, createContextualFragment, setHTMLUnsafe); elements the announcer creates itself and then fills with text do not.
7. `we:conformance-vectors/data-state.vectors.ts:869` — Review lens or test-plan rule: when a rule lists alternatives in parentheses (A, B, C), each one needs its own case. Add `a-warning-tone-on-a-very-late-line-without-why` and `a-warning-tone-on-an-unknown-age-without-why`, each mapped to 'tells the word of a tone that changes nothing'.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8267@82eaabcf5b1dbc73487956878ce1927eb0915112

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
