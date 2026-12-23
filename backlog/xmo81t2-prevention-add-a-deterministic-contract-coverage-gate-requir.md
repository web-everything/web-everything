---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/rich-text-editor.njk", "we:src/_includes/project-webexpressions.njk", "we:src/_includes/plug-descriptions/customserializer.njk"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add a deterministic contract-coverage gate requiring each admission requirement to reference an e… (from web-everything/web-everything#7947 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/rich-text-editor.njk:36` — Add a deterministic contract-coverage gate requiring each admission requirement to reference an executable named conformance test, parameterized across paste policies and input routes.
2. `we:src/_includes/block-descriptions/rich-text-editor.njk:41` — Require a named state-transition test matrix for fallback contracts, with exact stored-value and event assertions, enforced by the contract-coverage gate.
3. `we:src/_includes/block-descriptions/rich-text-editor.njk:39` — Gate adapter conformance on a shared parameterized suite and require specification guarantees to reference its named cases.
4. `we:src/_includes/project-webexpressions.njk:907` — Include literal-value lifecycle requirements in the contract-to-test mapping gate, requiring named cases for text, attributes, regions, and bound attributes.
5. `we:src/_includes/block-descriptions/rich-text-editor.njk:28` — Add an editor-sanitization vectors file under conformance-vectors/ with one case per rule, run against every engine. Add a check:standards rule that a block description containing MUST or MUST NOT names a vector file or a tracked exemption.
6. `we:src/_includes/plug-descriptions/customserializer.njk:16` — Reword both rows to say the output is HTML that the consumer must clean where it is shown. Add a check:standards content-lint rule that flags 'sanitized HTML' as a description of serializer or editor output.
7. `we:src/_includes/block-descriptions/rich-text-editor.njk:36` — Add a deterministic standards gate requiring each added normative guarantee to reference a named implemented or explicitly planned test, with separate cases for omitted, unknown and explicit default values.
8. `we:src/_includes/block-descriptions/rich-text-editor.njk:37` — Add a requirement-to-test manifest and a deterministic check that every ingress requirement references an existing named test, or a concrete planned test for preparation work.
9. `we:src/_includes/block-descriptions/rich-text-editor.njk:40` — Require named schema-filtering and formatting-round-trip cases in a mechanically validated requirement-to-test manifest.
10. `we:src/_includes/block-descriptions/rich-text-editor.njk:42` — Gate this contract on a mapped provider-failure test matrix with explicit value, event, editability, resource-loading, and recovery assertions.
11. `we:src/_includes/project-webexpressions.njk:907` — Include explicit-upgrade exclusions and stamped-template assumptions in the validated requirement-to-test manifest.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7947@3ae7b7945189a42741d2fc9845706a11d4042048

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
