---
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

## Acceptance-to-test mapping

File key `gate-tests` means the planned `we:scripts/operations/__tests__/converter-mutation-gate.test.mjs`; `converter-tests` means `we:blocks/__tests__/unit/renderers/crossStrategy.test.ts`. These are planned defending cases for criteria 1–4, not a claim that the gate exists. The converter test `backlog acceptance mappings cover every source row and boundary` validates all identifiers and mapping fields on card changes. Before implementing the gate, run that check; before closing the card, verify the planned test names exist and pass.

| ID | File | Named case | Observable assertion |
|---|---|---|---|
| M01 | gate-tests | scopes mutations to changed converter lines | A diff touching two converter lines selects those lines and the converter suite; unrelated changes select no converter mutations. |
| M02 | gate-tests | bounds mutation time and concurrency | Injected workers never exceed the configured cap, the deadline stops scheduling, and an unfinished run cannot pass. |
| M03 | converter-tests | a key stands after the whole name of <%s> | The key-position mutant fails on qualified and dotted tag names. |
| M04 | converter-tests | leaves {{%s}}, which is no number and no path | The number-boundary mutant fails instead of consuming a numeric prefix. |
| M05 | gate-tests | rejects surviving commented-guard mutations | A synthetic surviving guard mutant fails with its location, mutation and defending test name. |
| M06 | gate-tests | requires an explicit equivalent-mutant review | Only an exact reviewed mutant exemption is accepted; missing, stale and mismatched exemptions fail. |
| M07 | gate-tests | rejects missing test execution and worker timeouts | Zero executed tests, missing reports, worker errors and timeouts all return failure. |
| M08 | gate-tests | requires the scoped gate in CI for converter changes | The actual workflow enables the gate on converter diffs; removing or disabling it fails this case. |
| M09 | gate-tests | reports survivors and defending tests by name | A failed gate report contains the mutant identity and named case; absent report fields fail validation. |
| M10 | gate-tests | retains the converter unit suite alongside mutation checks | The workflow still runs the normal converter suite; an invalid JSX fragment compiler option fails that suite even if mutation checks finish. |

M01–M02 defend criterion 1, M03–M04 criterion 2, M05–M07 criterion 3, and M08–M10 criterion 4. Keep the identifier-to-criterion coverage complete as the gate design changes.
