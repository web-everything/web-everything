---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_data/blocks/router.json", "we:src/_includes/block-descriptions/router.njk"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Require a machine-checked contract-to-test manifest for documented behavior, with separate named… (from web-everything/web-everything#7970 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_data/blocks/router.json:30` — Require a machine-checked contract-to-test manifest for documented behavior, with separate named cases for defaults and explicit configuration; add the missing mappings and assertions.
2. `we:src/_data/blocks/router.json:111` — Gate documented API-contract changes on resolvable named test mappings, including assertions for both default and overridden route precedence.
3. `we:src/_data/blocks/router.json:27` — A check:standards rule that compares each block's declared attributes with the observedAttributes of its implementing element, and a gate that refuses to land a card whose 'Done when' is still TODO.
4. `we:src/_data/blocks/router.json:29` — Add conformance cases for the route view's `entry` attribute, one per stated guarantee, run by frontierui, plus a check that a block attribute with behavioural guarantees names its conformance cases.
5. `we:src/_data/blocks/router.json:30` — Add a checked API-contract manifest mapping each documented guarantee to a repository-qualified test and named observable assertion; have a deterministic gate verify that every mapping resolves.
6. `we:src/_data/blocks/router.json:29` — Add a contract-to-test manifest enforced by CI, mapping each routing guarantee to a named behavioral test and observable assertion; include explicit and omitted entry values in the test matrix.
7. `we:src/_includes/block-descriptions/router.njk:428` — Add a check:standards rule: an attribute whose description says its changes have no effect ('read once' or 'no effect') must not appear in the block's njk observedAttributes list. More broadly, cross-check observedAttributes against the attributes declared in the JSON.
8. `we:src/_data/blocks/router.json:108` — Add a check:standards rule: a property whose description says it can be set ('Setting it' or 'Gets or sets') must not have a `ReadonlyArray`/`readonly` type and must not be declared `readonly` in the block's njk interface. Also give the JSON a separate setter type field.
9. `we:src/_data/blocks/router.json:26` — Add a check:standards rule: a new attribute or property in src/_data/blocks/*.json must have a matching conformance fixture or webcase that names it (fixture-driven demos make this checkable by key).
10. `we:src/_includes/block-descriptions/router.njk:437` — Add a check:standards rule: every name in a block's JSON `properties` must appear as a member of the matching class in its njk interface block, and the reverse.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7970@800f2910c282b56dbd4da6d99297a06230a4f8fb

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
