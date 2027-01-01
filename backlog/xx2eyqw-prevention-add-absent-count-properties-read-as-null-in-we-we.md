---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_data/blocks/data-state.json", "we:conformance-vectors/file-field.vectors.ts", "we:conformance-vectors/__tests__/record-chart.fixture.ts", "we:conformance-vectors/record-chart.vectors.ts", "we:src/_includes/block-descriptions/event-behaviors.njk", "we:conformance-vectors/__tests__/file-field.vectors.test.mjs", "we:conformance-vectors/__tests__/record-chart.vectors.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add absent-count-properties-read-as-null in we:web-everything/web-everything/conformance-vectors/… (from web-everything/web-everything#8283 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_data/blocks/data-state.json:24` — Add `absent-count-properties-read-as-null` in we:web-everything/web-everything/conformance-vectors/__tests__/data-state.vectors.test.ts, checking direct getter results initially and after null/undefined assignments; require it in the suite.
2. `we:conformance-vectors/file-field.vectors.ts:273` — Add `a-known-alias-with-another-ending-is-accepted` in we:web-everything/web-everything/conformance-vectors/__tests__/file-field.vectors.test.ts, using an alias-aware fixture and asserting validity and successful submission despite the unrelated extension.
3. `we:conformance-vectors/__tests__/record-chart.fixture.ts:365` — Add `a-previously-duplicated-key-becoming-unique-keeps-focus-on-the-part` to the vectors exercised by we:web-everything/web-everything/conformance-vectors/__tests__/record-chart.vectors.test.ts, asserting focusBefore on the link and focusOn equal to part.
4. `we:conformance-vectors/record-chart.vectors.ts:117` — Share one RV-6 list of addresses that may not be linked (script, mail, user name, password only) across all record suites, with a check that each suite taking links uses every entry and has a separate faulty sample for user name and for password.
5. `we:conformance-vectors/record-chart.vectors.ts:179` — Add nowhere: ['someone@'] to both refused-address cases of the chart with a faulty sample 'keeps a refused address in a tooltip', and add a suite check that any case holding an address with credentials also asks nowhere for them.
6. `we:src/_data/blocks/data-state.json:24` — Add a deterministic named test that directly reads both getters with absent and unreadable attributes and asserts null.
7. `we:src/_data/blocks/data-state.json:24` — Add a deterministic conformance case that reads both count getters initially and after null/undefined assignments, asserting null independently of attribute presence.
8. `we:src/_includes/block-descriptions/event-behaviors.njk:36` — Add an automated event-behavior test that omits the parser registry and asserts the exact exception type, and require that named test in the protocol coverage mapping.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8283@e7007b26b2f9c8c4ffe54c9a390f019f284e3951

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
