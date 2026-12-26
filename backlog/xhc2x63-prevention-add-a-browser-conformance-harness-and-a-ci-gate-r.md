---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/project-webdirectives.njk", "we:src/_includes/block-descriptions/router.njk", "we:conformance-vectors/webdirectives-ssr-harness-contract.md"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a browser conformance harness and a CI gate requiring each normative client rule to reference… (from web-everything/web-everything#8080 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/project-webdirectives.njk:870` — Add a browser conformance harness and a CI gate requiring each normative client rule to reference an executable named case, including update-state assertions.
2. `we:src/_includes/block-descriptions/router.njk:749` — Gate router conformance on a parameterized lifecycle suite covering absent, valueless, empty, accepted, and refused values, with and without an original href.
3. `we:conformance-vectors/webdirectives-ssr-harness-contract.md:179` — Extend conformance cases with expected diagnostics and enforce exact diagnostic assertions in CI, including empty-value cases and continued rendering.
4. `we:src/_includes/block-descriptions/router.njk:749` — File a card for router link vectors run in a document: refused, empty, removed, good-to-refused, own `href` refused on click, and prefetch skipped. Until then, name the router rules in the 'No case grades' list. A deterministic gate could require each security MUST on a block page to map to a vector id or an explicit 'not graded' entry, as we:detail-panel.coverage.json does for its page.
5. `we:src/_includes/project-webdirectives.njk:870` — File a card for the client harness that the contract already describes: template and data in, attributes, text, errors and warnings out, then a value change. A `check:standards` rule could require every 'No case grades' line in a harness contract to cite a backlog card.
6. `we:src/_includes/project-webdirectives.njk:870` — File a browser conformance harness task and add a deterministic gate requiring each new normative rule identifier to map to a named executable test.
7. `we:conformance-vectors/webdirectives-ssr-harness-contract.md:179` — File diagnostic capture and named assertion tests, then gate diagnostic contract changes on those tests alongside the HTML vectors.
8. `we:src/_includes/block-descriptions/router.njk:749` — File named router lifecycle tests covering absent, empty, accepted, and rejected values with and without an original href; require those cases through the normative-rule-to-test gate.
9. `we:src/_includes/project-webdirectives.njk:870` — Add a deterministic contract-coverage gate requiring each browser guarantee to reference a named DOM harness test with observable assertions.
10. `we:src/_includes/block-descriptions/router.njk:749` — Require a machine-checked mapping from router behavioral requirements to named runtime tests, including separate valueless and explicitly empty cases.
11. `we:conformance-vectors/webdirectives-ssr-harness-contract.md:179` — Extend conformance cases with expected warnings and errors, and gate diagnostic guarantees on named tests asserting those fields.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8080@29a2f34341f8449531b76c125ee5f08b263d3d7b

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
