---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/webdirectives-ssr.vectors.ts", "we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.ts", "we:src/_includes/project-webdirectives.njk", "we:conformance-vectors/webdirectives-ssr-harness-contract.md", "we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Let the validator accept an input that holds an expression or a plaintext tag, add a refused/plai… (from web-everything/web-everything#7941 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/webdirectives-ssr.vectors.ts:968` — Let the validator accept an input that holds an expression or a `<plaintext` tag, add a `refused/plaintext-without-expression` vector, and list it in the `covers every kind of place` test.
2. `we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.ts:275` — Add a deterministic test over all goldens: parse `expectedHtml` in the DOM and assert that no address attribute that held an expression resolves to a scheme off the list, and pin the required vector ids by name.
3. `we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.ts:285` — Assert the exact set of refusal ids in the test, so that removing any one reddens it.
4. `we:conformance-vectors/webdirectives-ssr.vectors.ts:592` — Extend the existing `it.each(directives)` pattern, which already requires an escaping golden per directive, to require at least one refusal and one refused-address golden per interpolating directive.
5. `we:src/_includes/project-webdirectives.njk:542` — Give each normative rule in the wire-format section an id and add a standards check that each id is named by at least one vector or is explicitly listed as ungraded.
6. `we:conformance-vectors/webdirectives-ssr.vectors.ts:967` — Add `expect(() => assertSsrWireSuite(suite([r, r]))).toThrow(/duplicate vector id/)` to `refuses a refusal that is malformed`.
7. `we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.ts:277` — Add a suite-wide assertion, in the test or in assertSsrWireSuite: decode every address attribute in every `expectedHtml`, apply the page's scheme rule with its element and attribute exceptions, and fail on a refused one. Also assert that the inner templates in inner-template-unread are byte-identical in `input` and `expectedHtml`.
8. `we:conformance-vectors/webdirectives-ssr.vectors.ts:968` — Let the validator accept a refusal whose input holds an expression or a `plaintext` tag, add a plaintext-without-expression refusal, and list it in the test 'covers every kind of place that takes no value, and judges the template and not the data'.
9. `we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.ts:288` — Assert the exact set of refusal ids in the test, so that a removal is always a visible change, and add at least one ambiguous-place refusal such as `<!{{x}}>`.
10. `we:conformance-vectors/webdirectives-ssr-harness-contract.md:124` — Add two gates to 'Required implementation gates': run the address vectors and all refusals through every supported configuration, and assert that the error message contains no sentinel value from `data`. A check that each 'MUST NOT offer an option' sentence on the page maps to a gate name would catch the whole class.
11. `we:conformance-vectors/webdirectives-ssr.vectors.ts:968` — Add a deterministic corpus coverage gate requiring both expression-bearing and expression-free fixtures for unconditional refusal rules, with schema validation accepting both.
12. `we:conformance-vectors/webdirectives-ssr.vectors.ts:968` — Add a deterministic schema-and-corpus test requiring an expression-free plaintext refusal, paired with a named renderer conformance case asserting UnsafeTemplateExpression and zero output.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7941@8d17c43caacb7411fcc48b9c7a57675243395fd2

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
