---
bornAs: xj4p8q2
kind: story
size: 5
status: open
dateOpened: "2026-12-22"
scope: ["we:src/_data/intents/", "we:src/_data/plugs/", "we:scripts/", "we:src/_includes/plug-descriptions/", "we:tests/content/", "we:.github/workflows/ci.yml", "fui:plugs/"]
tags: [prevention, documentation]
---

# Require traceable evidence for imported intent research and plug summaries

PR #7908 review identified evidence, lifecycle, scope-freeze and CI-discovery gaps. The immediate repair distinguishes invoked hooks from declarations, marks the retired template base, removes the record baseline, tests all ten summaries and runs rendered content checks in CI. The following prevention gates remain open; wording tests do not establish upstream runtime behavior. All cases below are planned unless explicitly marked implemented.

## Acceptance

- [A1] Frontier UI registry contract tests implement every declared hook and separately assert invoked and deliberately unwired hooks. Cover CustomComment options changes and CustomScriptType adoption, plus connected/disconnected effects. Assert invocation counts, arguments, cleanup and repeated upgrades. Every invocation or enforcement verb (including validates, rejects and enforces) must cite a production call site; declarations and test-only callers are insufficient. HTMLInjector exposes a containment predicate; consume does not invoke it.
- [A2] A lint compares canonical class deprecation with plug metadata and summary text; a missing runtime input or revision refuses validation. Include the retired CustomTemplateDirective and its CustomTemplateType replacement. Reconcile its separately rendered description at `we:src/_includes/plug-descriptions/customtemplatedirective.njk:5`, which still recommends the retired base; preserve the summary-only scope of the current fold.
- [A3] The PR-open gate requires Acceptance evidence sections: source oracle and negative exits, scope/order proof, rendered-page and accessibility results, mirror hits, input pins, ten runtime rows and two out-of-scope notes. Validate designSystemResearch entry shape with named malformed-entry tests.
- [A4] A deterministic documentation gate maps each changed behavioral sentence to existing named tests and runtime code at a pinned revision; verify assertions, not only test names. Missing references fail. Cover template attribute reflection and children, text initialization, attribute synchronization, context unsubscribe, parser non-match and HTMLInjector's predicate-versus-consume distinction. A predicate unit test cannot justify an enforced containment claim.
- [A5] Action research mappings distinguish omitted defaults from explicit values for keyboard activation, disabled focus, loading, command precedence and semantic element rendering in the cited upstream systems. Do not substitute WE snapshot tests for upstream behavioral tests.
- [A6] Modal research mappings distinguish omitted defaults from explicit true/false for trapping focus, outside dismissal, Escape, restoration, cancellation and animation completion in the cited upstream systems.
- [A7] The same gate covers all ten plug summaries, including base construction options, type matching, local-name lookup, injector lookup and observation. Fixture mutations that misstate each behavior must fail a named documentation check.
- [A8] Executable validation: add negative cases to `we:scripts/__tests__/intents-plugs-fold-acceptance.test.mjs` or its successor and registry cases under `fui:plugs/`; run the affected named suites through each repository's test runner. Missing source inputs must produce failure rather than a skipped pass.
- [A9] A check:standards rule rejects committed tests asserting whole-record equality of `src/_data` records against a base snapshot fixture. Change-scope oracles live outside the repository and compare against the PR's git merge-base. Legitimate status, projects, dimensions and research corrections must not require fixture rewrites.
- [A10] When a fold promises field placement, its one-off oracle explicitly asserts `Object.keys(actual).at(-1) === 'designSystemResearch'`. This change-scope assertion is not a permanent restriction on future fields.
- [A11] A check:standards rule requires every directory in Playwright testMatch to be invoked by an enabled CI job or explicitly declared manual, with a reason. Reject disabled-job-only coverage and absent commands. Run `tests/content` against the prebuilt site. Current wiring: `we:tests/content/playwright.config.ts` and the smoke job in `we:.github/workflows/ci.yml`.
- [A12] A check:standards rule permits only explicitly allow-listed inline markup in all plug summaries rendered through `| safe`: reject executable tags, event attributes and unsafe link schemes. Plain text is the default; the ten fold summaries already have a stricter plain-text unit assertion.
- [A13] A deterministic card-validation gate requires every Acceptance ID to map to a repository-qualified test file, named implemented or planned case and observable assertion. Reject missing IDs, unqualified paths, unnamed cases and assertions that only say "passes". Require Risks-to-Test-plan mappings too.

## Test plan

Each row is a concrete implementation target, not evidence that a future gate exists. Test paths prefixed `we:` and `fui:` identify the repository. Where a case is parameterized, all listed values must execute.

| Acceptance | Repository-qualified test file | Named case(s) | Observable assertion |
| --- | --- | --- | --- |
| A1 | `fui:plugs/webdirectives/__tests__/unit/CustomComment.test.ts` | `registry connects and disconnects once with the node`; `options changes leave declared hook unwired`; `repeated upgrade does not duplicate effects`; `disconnect cleans up registry effects` | Spy counts, exact node/options arguments, no options-hook call, no duplicate registration, zero retained effects after removal. |
| A1 | `fui:plugs/webdirectives/__tests__/unit/CustomScriptType.test.ts` (planned file) | `registry connects and disconnects once with the script`; `adoption leaves declared hook unwired`; `repeated upgrade does not duplicate effects`; `disconnect cleans up script effects` | Exact arguments and counts, zero adopted-hook calls, one registration, cleanup after removal. |
| A1 | `we:scripts/__tests__/documentation-evidence.test.mjs` (planned file) | `enforcement verbs require production invocation`; `test-only predicate callers cannot prove enforcement` | Each of validates/rejects/enforces without a production caller yields a diagnostic naming the sentence and verb. |
| A2 | `we:scripts/__tests__/documentation-evidence.test.mjs` | `retired template class requires deprecation and replacement`; `rejects missing runtime input`; `rejects missing pinned revision` | Inconsistent summary/metadata/description, absent source and unresolvable revision each produce a nonzero result with the offending path. |
| A3 | `we:scripts/__tests__/fold-evidence-gate.test.mjs` (planned file) | `requires each fold evidence section`; `requires ten distinct runtime rows`; `requires both out-of-scope notes` | Independently removing oracle, negative exits, scope/order, render, a11y, mirrors, pins, a runtime row or either note rejects PR evidence with the missing section named. |
| A3 | `we:scripts/__tests__/intents-plugs-fold-acceptance.test.mjs` (implemented) | `%s research has complete entries and HTTPS references`; `rejects malformed research: %s` | Both real intent arrays validate; absent/null/empty/non-array/missing fields/blank values/unsafe URLs fail shape checks. No baseline comparison. |
| A4 | `we:scripts/__tests__/documentation-evidence.test.mjs` | `every behavioral sentence requires code and a named assertion`; `rejects missing code reference`; `rejects missing named test`; `containment predicate does not prove consume enforcement` | Missing sentence mapping, runtime line, named case or observable assertion fails closed; HTMLInjector predicate-only evidence cannot support a consume boundary. Include reflection, children, text, sync, unsubscribe and parser non-match fixtures. |
| A5 | `we:scripts/__tests__/action-research-evidence.test.mjs` (planned file) | `action omitted and explicit upstream defaults: %s` with keyboard activation, disabled focus, loading, command precedence, semantic element | For each cited system/behavior, evidence references upstream tests at a pinned revision with separate omitted and explicit input/result pairs; deleting either pair fails. This checks evidence, not third-party behavior in WE. |
| A6 | `we:scripts/__tests__/modal-research-evidence.test.mjs` (planned file) | `modal omitted and explicit upstream defaults: %s` with focus trap, outside dismissal, Escape, restoration, cancellation, animation completion | Each cited behavior has upstream named tests for omitted/true/false outcomes at a pin; absent or contradictory outcomes fail evidence validation. |
| A7 | `we:scripts/__tests__/documentation-evidence.test.mjs` | `%s rejects an inverted behavioral sentence` with customattribute, customcomment, customcontext, customelement, customexpressionparser, customscripttype, customtemplatedirective, customtextnode, htmlinjector, injectorroot | Mutate every sentence independently, including negation of a retained clause; each run fails on that sentence's runtime/test mapping, not on a generic missing-string assertion. |
| A8 | `we:scripts/__tests__/documentation-evidence-runner.test.mjs` (planned file) | `WE runner executes the named negative cases`; `FUI runner executes the registry cases`; `missing source exits nonzero without skipping`; `unknown revision exits nonzero` | Spawn each repository's normal runner with bounded time/output; assert case names executed and expected exit codes. Removing source or pin produces a failure diagnostic, not zero collected cases. |
| A9 | `we:scripts/__tests__/documentation-evidence.test.mjs` | `rejects whole-record base fixtures`; `allows metadata and research evolution`; `scope oracle reads merge-base outside the repo` | Committed baseline/equality fixtures fail lint; status/projects/dimensions/research edits keep durable contracts green; one-off scope comparison resolves actual merge-base. |
| A10 | `we:scripts/__tests__/documentation-evidence.test.mjs` | `one-off placement oracle rejects research as first key`; `one-off placement oracle accepts research as last key` | Moving only the research key yields the specific placement diagnostic; correct placement exits zero without freezing any unrelated field. |
| A11 | `we:scripts/__tests__/playwright-ci-discovery.test.mjs` (planned file) | `every spec directory has an enabled CI invocation or manual reason`; `disabled jobs do not count`; `missing invocation fails`; `content runner serves prebuilt output` | Adding an uncovered directory or disabling its sole job fails with its path; explicit manual reason passes; content runner serves existing artifact without starting a rebuild. |
| A12 | `we:scripts/__tests__/plug-summary-markup.test.mjs` (planned file) | `plain text and allow-listed inline markup pass`; `unsafe summary markup fails: %s` with script, img-onerror, encoded javascript link, event attribute, unknown tag | Every unsafe variant fails with the record ID; allowed tags/attributes pass. Current stricter fold check: `%s summary is nonempty plain text` in `we:scripts/__tests__/intents-plugs-fold-acceptance.test.mjs`. |
| A13 | `we:scripts/__tests__/backlog-acceptance-mappings.test.mjs` (planned file) | `acceptance requirements reject missing named assertion mappings`; `rejects unqualified test paths`; `rejects unnamed cases`; `rejects vacuous assertions`; `rejects unmapped risks`; `complete planned mappings pass` | Delete each required mapping field independently and assert a diagnostic naming its Acceptance/Risk ID; complete planned or implemented rows pass. |

## Risks

| Risk | Test-plan coverage |
| --- | --- |
| R1: A declaration or isolated predicate is mistaken for enforced behavior. | A1 production-caller cases; A4 containment case; A7 per-sentence inversions. |
| R2: Pins, source inputs or evidence are absent but validation passes. | A2 missing-input/revision cases; A3 section removal; A8 runner failure cases. |
| R3: Documentation tests freeze normal data evolution. | A9 metadata/research evolution and snapshot lint; A10 external one-off oracle. |
| R4: Omitted and explicit values are conflated across upstream versions. | A5 and A6 parameterized upstream evidence cases. |
| R5: Browser checks never run or markup reaches the safe-render path. | A11 CI discovery/prebuilt runner; A12 unsafe-markup variants. |
| R6: A planned guarantee has no concrete test or risk mapping. | A13 missing-field and unmapped-risk cases. |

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

## Still missing (checked 2026-12-25)

Present: we:scripts/__tests__/intents-plugs-fold-acceptance.test.mjs (summary and research-shape cases) and tests/content run in we:.github/workflows/ci.yml:1183. Missing: registry hook cases in fui:plugs (A1; no CustomScriptType test), we:scripts/__tests__/documentation-evidence.test.mjs and the other planned gate tests (A2-A7, A9-A13).

## Ready to start (2026-12-25)

- Gets: plug and intent texts that fail the check when they claim behaviour that no code or test shows.
- Files: fui:plugs/webdirectives/__tests__/unit/CustomComment.test.ts, fui:plugs/webdirectives/__tests__/unit/CustomScriptType.test.ts (new), we:scripts/__tests__/documentation-evidence.test.mjs (new), we:scripts/__tests__/intents-plugs-fold-acceptance.test.mjs, we:scripts/check-standards.mjs, we:src/_includes/plug-descriptions/customtemplatedirective.njk
- Test: the named cases in the card's test plan table, one row per acceptance point.
- Waits for: nothing. It has 13 acceptance points at size 5, so whoever starts it may want to split it (for example registry tests first).

Update 2026-12-25: the CI run for the five specs in we:blocks/__tests__/e2e is item xq8f6bo.
