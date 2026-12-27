---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/input-family.vectors.ts", "we:src/_includes/block-descriptions/input-family.njk", "we:conformance-vectors/notification.vectors.ts", "we:conformance-vectors/notification-harness-contract.md", "we:conformance-vectors/input-family-harness-contract.md", "we:conformance-vectors/__tests__/input-family.vectors.test.mjs", "we:conformance-vectors/__tests__/notification.vectors.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a machine-checked guarantee-to-case matrix that requires explicit default cases and expands s… (from web-everything/web-everything#8121 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/input-family.vectors.ts:45` — Add a machine-checked guarantee-to-case matrix that requires explicit default cases and expands shared guarantees across both field types; this guard needs a backlog item.
2. `we:src/_includes/block-descriptions/input-family.njk:24` — Require every attribute covered by IN-7 to appear in a checked transition matrix with observable preservation assertions; file this as a future gate.
3. `we:conformance-vectors/input-family.vectors.ts:126` — Add a deterministic coverage matrix requiring absent-min, fractional-origin and no-steps keyboard cases for IN-11; the gate needs filing.
4. `we:conformance-vectors/notification.vectors.ts:92` — Gate NT-5 coverage on separate omitted, explicit-one, positive-stack, fractional, zero and negative cases; file the missing matrix gate.
5. `we:conformance-vectors/notification.vectors.ts:69` — Require a checked NT-2 matrix across shown/waiting state, changed/unchanged message, position, timer, events and updated options; file this coverage gate.
6. `we:conformance-vectors/notification-harness-contract.md:156` — Gate each documented Escape branch on a representable focus target and a named vector with observable dismissal assertions; file this gate.
7. `we:conformance-vectors/notification-harness-contract.md:155` — Require pairwise overlap vectors for pause causes, including release of each cause first; capture this as a deterministic coverage gate in a backlog item.
8. `we:conformance-vectors/input-family-harness-contract.md:176` — Extend the guarantee coverage gate to require named browser tests or named manual checks with measurable assertions for visual requirements; file the missing gate.
9. `we:src/_includes/block-descriptions/input-family.njk:15` — Add RV-10 to the line of shared rules, plus a case like notification's `markup-is-text` with label, help, error and unit that look like markup, observed through `text` and `noElement`. As a gate, add a check:standards rule: any block with a string attribute that is shown must cite RV-10 (or its own text rule) and have at least one case that observes `noElement`.
10. `we:conformance-vectors/notification.vectors.ts:58` — Widen NT-2 to every word the page gives, and extend `markup-is-text` with an action whose label holds a tag. The same check:standards rule (each shown string needs a `noElement` observation or a "Not graded" entry) would catch this whole class.
11. `we:conformance-vectors/input-family.vectors.ts:47` — Add a one-step case that renders `type: 'password'` and expects `inputType: 'password'`, with the faulty sample "shows a password as text". As a gate, check that every value in an attribute's declared union in the block JSON appears in at least one case.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8121@c21dc35072df6688352bffbc7561905b8723969a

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
