---
bornAs: xj4p8q2
kind: story
size: 5
status: open
dateOpened: "2026-12-22"
scope: ["we:src/_data/intents/", "we:src/_data/plugs/", "we:scripts/", "we:src/_includes/plug-descriptions/", "fui:plugs/"]
tags: [prevention, documentation]
---

# Require traceable evidence for imported intent research and plug summaries

PR #7908 review identified seven evidence and lifecycle documentation gaps. The immediate repair distinguishes invoked hooks from declarations, marks the retired template base, and adds documentation regression tests. The following prevention work remains open; snapshot equality alone does not establish upstream runtime behavior.

## Acceptance

- [A1] Frontier UI registry contract tests implement every declared hook and separately assert invoked and deliberately unwired hooks. Cover CustomComment options changes and CustomScriptType adoption, plus connected/disconnected effects. Assert invocation counts, arguments, cleanup and repeated upgrades. A summary claiming invocation must cite the runtime call site.
- [A2] A lint compares canonical class deprecation with plug metadata and summary text; a missing runtime input or revision refuses validation. Include the retired CustomTemplateDirective and its CustomTemplateType replacement. Reconcile its separately rendered description at `we:src/_includes/plug-descriptions/customtemplatedirective.njk:5`, which still recommends the retired base; preserve the summary-only scope of the current fold.
- [A3] The PR-open gate requires Acceptance evidence sections: source oracle and negative exits, scope/order proof, rendered-page and accessibility results, mirror hits, input pins, ten runtime rows and two out-of-scope notes. Validate designSystemResearch entry shape with named malformed-entry tests.
- [A4] A deterministic documentation gate maps each changed behavioral sentence to existing named tests and runtime code at a pinned revision; verify assertions, not only test names. Missing references fail. Cover template attribute reflection and children, text initialization, attribute synchronization, context unsubscribe, parser non-match and HTMLInjector containment rejection.
- [A5] Action research mappings distinguish omitted defaults from explicit values for keyboard activation, disabled focus, loading, command precedence and semantic element rendering in the cited upstream systems. Do not substitute WE snapshot tests for upstream behavioral tests.
- [A6] Modal research mappings distinguish omitted defaults from explicit true/false for trapping focus, outside dismissal, Escape, restoration, cancellation and animation completion in the cited upstream systems.
- [A7] The same gate covers all ten plug summaries, including base construction options, type matching, local-name lookup, injector lookup and observation. Fixture mutations that misstate each behavior must fail a named documentation check.
- [A8] Executable validation: add negative cases to `we:scripts/__tests__/intents-plugs-fold-acceptance.test.mjs` or its successor and registry cases under `fui:plugs/`; run the affected named suites through each repository's test runner. Missing source inputs must produce failure rather than a skipped pass.

## Non-goals

- Implementing new lifecycle invocation semantics or changing third-party design-system runtimes in the documentation repair.

## Edge cases this change must handle

1. Untrusted text — treat reference URLs, descriptions and test names as data; never execute strings from evidence.
2. Truncated reads — reject partial manifests and missing source records.
3. Shared state files — n/a: validators read pinned inputs and do not coordinate writers.
4. Fail closed — unknown revision, missing code, missing tests, malformed research and missing evidence refuse validation.
5. Identity scoping — bind each contract to repository, revision, class and named test; WE snapshots cannot attest third-party behavior.
6. State over time — changing defaults or deprecating classes invalidates prior evidence; test omitted and explicit values separately.
7. Who wrote it — preserve source provenance and distinguish upstream observations from proposed tests.
