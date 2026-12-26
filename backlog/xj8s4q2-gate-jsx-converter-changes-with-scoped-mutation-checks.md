---
kind: story
status: open
size: 3
dateOpened: "2026-12-25"
tags: [testing]
scope: ["we:blocks/renderers/jsx/render-strategy/crossStrategy.ts", "we:blocks/__tests__/unit/renderers/crossStrategy.test.ts", "we:package.json", "we:.github/workflows/ci.yml"]
---

# Gate JSX converter changes with scoped mutation checks

Add a bounded mutation gate for changed lines in `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts`, as requested by the review of PR #8071. Its reverse restoration loop was correct, but reversing its order survived the existing tests. The repair adds a named regression for nested kept text; a recurring gate is still owed.

## Done when

1. A documented gate runs mutation checks against changed converter lines and executes `we:blocks/__tests__/unit/renderers/crossStrategy.test.ts`, with an explicit time and concurrency budget.
2. Reversing kept-text restoration fails the named test `restores earlier kept template text nested inside later kept bind-text`; removing signed-number recognition fails `lifts direct signed numeric literals in %s`.
3. A surviving mutant on a commented guard fails the gate, with an explicit review process for equivalent mutants. Missing test execution or a timeout cannot report success.
4. CI requires the gate for converter changes and reports the surviving mutation and defending test by name. Existing unit-suite execution remains required so JSX compiler-option errors in the rendering helper fail CI too.

Source: PR #8071 review posted 2026-12-26T03:09:41Z, security/test-coverage prevention. This card files the recurring gate; it does not claim mutation verification has run for the repair.
