---
bornAs: xj8s4q2
kind: story
status: open
size: 3
dateOpened: "2026-12-25"
tags: [testing]
scope: ["we:blocks/renderers/jsx/render-strategy/crossStrategy.ts", "we:blocks/__tests__/unit/renderers/crossStrategy.test.ts", "we:package.json", "we:.github/workflows/ci.yml"]
---

# Gate JSX converter changes with scoped mutation checks

Add a bounded mutation gate for changed lines in `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts`, as requested by the review of PR #8071. A rule of the converter was correct, but bending it survived the existing tests. The converter now also has tests with random sources; a recurring gate is still owed.

It builds on `we:scripts/operations/mutation-check.mjs` (#3219), which bends one rule and runs one test. [#2878](2878-mutation-testing-on-the-trust-chain-tier-stryker-vitest-scop.md) plans the same for the trust-chain files; the two should share one tool.

## Done when

1. A documented gate runs mutation checks against changed converter lines and executes `we:blocks/__tests__/unit/renderers/crossStrategy.test.ts`, with an explicit time and concurrency budget.
2. Putting a key after the first word of a tag name fails the named test `a key stands after the whole name of <%s>`; reading a number without what follows it fails `leaves {{%s}}, which is no number and no path`.
3. A surviving mutant on a commented guard fails the gate, with an explicit review process for equivalent mutants. Missing test execution or a timeout cannot report success.
4. CI requires the gate for converter changes and reports the surviving mutation and defending test by name. Existing unit-suite execution remains required so JSX compiler-option errors in the rendering helper fail CI too.

Source: PR #8071 review posted 2026-12-26T03:09:41Z, security/test-coverage prevention. This card files the recurring gate; it does not claim mutation verification has run for the repair.
