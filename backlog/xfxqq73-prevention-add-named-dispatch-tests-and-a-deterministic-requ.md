---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/project-webexpressions.njk", "we:conformance-vectors/one-value.vectors.json", "we:conformance-vectors/webdirectives-ssr-harness-contract.md", "we:conformance-vectors/one-value-harness-contract.md", "we:conformance-vectors/webdirectives-ssr.vectors.ts", "we:scripts/lib/repo-scan-tests.mjs", "we:src/_includes/project-webdirectives.njk", "we:conformance-vectors/__tests__/one-value.vectors.test.ts", "we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.mjs", "we:scripts/lib/__tests__/repo-scan-tests.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add named dispatch tests and a deterministic requirement-to-test mapping check for the documented… (from web-everything/web-everything#8060 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/project-webexpressions.njk:629` — Add named dispatch tests and a deterministic requirement-to-test mapping check for the documented registry guarantees.
2. `we:conformance-vectors/one-value.vectors.json:4` — Add the pipe dependency vector and fault samples that independently drop the input and filter queries, enforced by the existing faulty-sample test pattern.
3. `we:conformance-vectors/webdirectives-ssr-harness-contract.md:110` — Add parameterized SSR refusal vectors for every named option and a deterministic coverage check mapping those contract requirements to vector IDs.
4. `we:conformance-vectors/one-value-harness-contract.md:63` — Add a missing-evaluate fixture and named diagnostic test, with a fault sample suppressing the diagnostic.
5. `we:conformance-vectors/webdirectives-ssr.vectors.ts:1311` — Add typeRefusals for `match`, `items`, the `as` name, `key` and a branch not taken, plus typeVectors for an empty value and an empty `key`. Then add a named test in we:webdirectives-ssr.vectors.test.ts that lists the required refusal ids per place, as the existing `default-not-taken` check does, so a missing or removed place reddens.
6. `we:scripts/lib/repo-scan-tests.mjs:296` — Add a generic check in we:repo-scan-tests.test.mjs that every REPO_SCAN_TESTS entry declares at least one sample path that selects it and one that does not. At minimum, add a named selection test for this entry with a path in src/_data/plugs and one in src/_includes/plug-descriptions.
7. `we:src/_includes/project-webdirectives.njk:801` — Add a check:standards rule that flags a `template` start tag carrying `shadowrootmode` together with `type` or `is` in site and block sources, with an exception for the pass-through cases. Alternatively, settle what a server renderer must do with a known directive that carries the attribute and add a case for it.
8. `we:conformance-vectors/__tests__/one-value.vectors.test.ts:42` — Review mutation harnesses for witness-based assertions: require designated cases to detect each fault without forbidding additional detection. This simplicity judgment does not need a structural lint rule.
9. `we:conformance-vectors/one-value-harness-contract.md:63` — Add the named diagnostic case and a faulty sample that suppresses its error, then require that sample to fail the case in the existing automated harness.
10. `we:conformance-vectors/one-value.vectors.json:18` — Add deterministic faulty samples for subscribing to either endpoint and require each to fail a named case that changes the corresponding dependency.
11. `we:conformance-vectors/one-value.vectors.json:4` — Add query-dropping pipe faults to the existing deterministic faulty-sample gate and assert queries on combining cases.
12. `we:src/_includes/project-webexpressions.njk:627` — Add a deterministic documentation-example execution gate and a registry contract matrix mapping each stated behavior to a named test.
13. `we:conformance-vectors/one-value-harness-contract.md:63` — Represent missing evaluation in the conformance harness and gate its named cases with faulty samples for accidental execution and omitted diagnostics.
14. `we:conformance-vectors/webdirectives-ssr-harness-contract.md:109` — Add a deterministic server contract matrix requiring named positive and negative vectors for each path-bearing option, including empty defaults and diagnostic assertions.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8060@6bc146a6329b665bb5295967a7d8ab99b6fa925d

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
