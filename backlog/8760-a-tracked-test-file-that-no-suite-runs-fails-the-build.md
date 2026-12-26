---
bornAs: xqr2gv7
kind: story
status: open
size: 5
dateOpened: "2026-12-24"
tags: [testing, ci, prevention]
---

# A tracked test file that no suite runs fails the build

PR #7975's security/guard-weakened review requests two prevention guards: reject tracked tests that no configured suite discovers, and flag renames that take a test out of all suites. Both requirements are filed here; neither is implemented by the removal-entry exception.

Also raised by web-everything/web-everything#7975 (2026-12-25 04:43:17Z advisory, `security/guard-weakened`, `we:scripts/ci/__tests__/shard-assign.test.mjs:120`): A1 and A2 capture the requested discovery gate and stranded-rename hold; A3 and its named planned cases cover the reported null-entry renames to `.spec.mjs`, into `off/`, and to a suffixless file inside `__tests__/`. This is the existing prevention filing for that advisory; implementation remains open.

## Reproduction and implementation starting points

A timed test can be renamed outside suite discovery and its old path recorded in `we:scripts/ci/removed-tests.json` with `replacedBy: null`. The old path is absent, so the removal checks accept it. The review observed missed renames to `.spec.mjs`, moves into `off/`, and removal of the `.test` suffix inside `__tests__/`.

PR #7975 keeps this limit open on purpose: a genuine deletion of tested code with its tests has no replacement to name, and the timing bot drops the old entry only after the deletion is on `main`. Refusing null while the test is timed would therefore block every such deletion. The guards below close the limit by looking at the rename itself.

Start from the discovery helpers in `we:scripts/ci/shard-assign.mjs` and freshness tests in `we:scripts/ci/__tests__/shard-assign.test.mjs`. The configured suite entry points include `we:vitest.config.ts`, `we:vitest.integration.config.ts`, `we:vitest.soak.config.ts`, and `we:playwright.config.ts`; inventory their imported configuration and additional browser projects too. The scanner is `we:scripts/lib/pr-merge-gate.mjs`, its tests are `we:scripts/__tests__/pr-merge-gate.test.mjs`, and its production caller is `we:scripts/merge-ai-prs.mjs`. The current scanner already flags renames from a test-named path to a non-test-named path; extend that protection using actual suite membership, since both paths can still look like tests.

## Acceptance

- [A1] **Executable** — Add a deterministic blocking gate that lists tracked test-named files and compares them with the union of actual configured suite discovery (unit, integration, soak, browser). Fail with the undiscovered paths when any tracked candidate belongs to none. Read the configured suites rather than duplicating their include/exclude patterns. Cover `.test.*`, `.spec.*`, and files inside `__tests__/`, including a file whose test suffix was removed.
- [A2] **Executable** — Make `scanTestTampering` flag a rename whose old path was in a blocking suite and whose new path is in none. Compare discovery membership at the base and head, including rename-only diffs without hunks. A removal reason or `replacedBy: null` must not suppress the finding. Keep the existing human-review hold wiring.
- [A3] **Executable** — Add named negative tests for `.test.mjs` to `.spec.mjs`, a move into `off/`, and removal of the `.test` suffix inside `__tests__/`. Start from a discovered timed test and include its old-path removal entry with `replacedBy: null`; the discovery gate must fail and the rename scan must flag each stranded test. Also test a discovered rename and files discovered only by integration, soak, or browser suites so legitimate coverage remains accepted.
- [A4] **Executable** — Exercise the real blocking-gate and merge-gate call paths with fixtures, not just isolated membership helpers. Discovery errors, unreadable configuration, incomplete inventories, or exceeded bounds must fail closed with an actionable diagnostic; they must never become an empty inventory that passes.
- [A5] **Executable** — Bind every suite credited by the inventory to an execution step in `we:.github/workflows/ci.yml` or `we:.github/workflows/live-tests.yml`. Assert the command and its package-script runner/config, and refuse missing or renamed steps, replaced or commented commands, unexecuted command arrays, and job/step conditions set to boolean/string `false` or `${{ false }}`. Include both unit groups, integration, soak, interaction, rendered content, and scheduled live tests. Mutation of either browser command to `true` must fail the inventory guard.
- [A6] **Executable** — Prove that a `via` import survives the actual runner transformation and registers the referenced tests. Cover TypeScript wrappers with side-effect imports and unused default, named, namespace, and mixed type/value imports. Only grant credit for a side-effect import; parsing a value declaration alone is insufficient evidence of execution.
- [A7] **Executable** — The arguments of each counted suite step are an exact list: the test file list built by the shard assignment (unit steps), shard, reporter and output arguments, the fixed config argument of a suite's own command, and quarantine entries. Any other argument fails the inventory, including one that narrows which tests run, changes the config, excludes a suite without a quarantine entry, or lets an empty run pass.
- [A8] **Executable** — A test case that appears only inside a string or a comment of an ordinary file does not count that file as a test.
- [A9] **Executable** — A counted suite step or job whose failure does not fail the run does not count as running its files; the one exception is the `live` job of `we:.github/workflows/live-tests.yml`.
- [A10] **Executable** — A new `NOT_RUN` entry is held for a person at the merge.

A7 to A10 come from the reviews of web-everything#8047.

A5 and A6 are the prevention filings requested by PR #8047's 2026-12-25 23:14:30Z advisory (`security/test-coverage` and `correctness/COVERAGE`). The repair adds guards in `we:scripts/ci/__tests__/shard-assign.test.mjs`; the remaining discovery and merge-scan work on this open card remains separate. The workflow guard deliberately does not evaluate arbitrary shell control flow or Actions expressions beyond literal false conditions; those changes still require review.

## Planned regression coverage

These are planned cases, not claims of implemented protection. Each row binds an executable Acceptance ID to a repository-qualified test file, a case name, and an observable assertion. Existing rename freshness cases cover an empty removal map and a line naming the undiscovered new path, not a null line; they do not implement the all-suite inventory or merge-scanner guarantees below.

| Acceptance | Planned test file | Named planned case | Observable assertion |
| --- | --- | --- | --- |
| A5 | `we:scripts/ci/__tests__/shard-assign.test.mjs` | `inventory suites have enabled workflow commands` | Load both real workflow files and package scripts; each counted suite must retain its enabled execution step. Mutate each job, step, command, and package script independently; the same validator used by the inventory must refuse it. Missing or malformed workflow evidence throws. |
| A6 | `we:scripts/ci/__tests__/shard-assign.test.mjs` | `via imports survive the runner transformation` | Run fixture wrappers through the real unit config and inherited TypeScript settings. A side-effect import registers the referenced case; unused default, named, namespace, and mixed type/value imports do not register it and receive no inventory credit. |
| A7 | `we:scripts/ci/__tests__/shard-assign.test.mjs` | `counted steps refuse any other argument` | The real workflow passes; one added argument on each counted step makes the inventory refuse it. |
| A8 | `we:scripts/ci/__tests__/shard-assign.test.mjs` | `a case inside a string or comment is not a test` | An ordinary file whose only case text is in a string or comment is not listed as a test file. |
| A9 | `we:scripts/ci/__tests__/shard-assign.test.mjs` | `a suite that cannot fail the run does not count` | Each counted step and job so marked is refused; the live job is accepted. |
| A10 | `we:scripts/__tests__/pr-merge-gate.test.mjs` | `a new not-run entry is held for a person` | A diff that adds an entry is held; a diff that only removes entries is not held for this reason. |
| A1 | `we:scripts/ci/__tests__/test-discovery-gate.test.mjs` (new) | `uses configured discovery from every blocking suite` | Run the blocking gate on a tracked fixture with unit, integration, soak, and browser tests, including imported config and browser projects; exit 0 and report each path's discovering suite. Changing a configured include or exclude changes the result without changing gate patterns. |
| A1 | `we:scripts/ci/__tests__/test-discovery-gate.test.mjs` (new) | `reports every undiscovered test-named candidate` | Parameterize `.test.*`, `.spec.*`, and a suffixless file inside `__tests__/`; each tracked candidate absent from all discoveries yields nonzero exit and its exact path in the diagnostic, including when other tests are discovered. |
| A1, A4 | `we:scripts/ci/__tests__/test-discovery-gate.test.mjs` (new) | `configuration-only exclusion strands a tracked test` | Keep the tracked test unchanged and change only suite configuration to exclude it; the real blocking entry point exits nonzero and names the test. |
| A2 | `we:scripts/__tests__/pr-merge-gate.test.mjs` | `rename membership uses base and head discovery independently` | A rename-only diff without hunks uses base configuration for the old path and head configuration for the new path; old-discovered/new-undiscovered sets `tampered: true` and names both paths. Reverse membership and a discovered destination produce no stranded-rename finding. |
| A2 | `we:scripts/__tests__/pr-merge-gate.test.mjs` | `removal entries cannot clear a stranded rename` | Repeat the same stranded rename with no entry, a reason plus `replacedBy: null`, and a discovered named replacement; all three retain the same stranded-rename finding. |
| A2, A4 | `we:scripts/lib/__tests__/merge-gate-ci.test.mjs` | `stranded rename retains the human review hold` | Feed rename-only evidence through the production gate evaluator; assert `test-gaming` is `hold` and auto-landing is refused. A clearance for a different head cannot release the hold. |
| A3 | `we:scripts/ci/__tests__/test-discovery-gate.test.mjs` (new); `we:scripts/__tests__/pr-merge-gate.test.mjs` | `null removal entry cannot hide test-to-spec rename` | Start with a discovered timed `.test.mjs`, rename it to an undiscovered `.spec.mjs`, and supply its old-path entry with a nonempty reason and `replacedBy: null`; gate exits nonzero naming the new path, scanner sets `tampered: true` naming old and new paths. |
| A3 | `we:scripts/ci/__tests__/test-discovery-gate.test.mjs` (new); `we:scripts/__tests__/pr-merge-gate.test.mjs` | `null removal entry cannot hide move into off` | Start with a discovered timed test and move it into excluded `off/` with the old-path null entry; assert the same gate failure and scanner finding as above. |
| A3 | `we:scripts/ci/__tests__/test-discovery-gate.test.mjs` (new); `we:scripts/__tests__/pr-merge-gate.test.mjs` | `null removal entry cannot hide suffix removal inside __tests__` | Remove `.test` from a discovered timed file inside `__tests__/` with the old-path null entry; assert the same gate failure and scanner finding as above. |
| A3 | `we:scripts/ci/__tests__/test-discovery-gate.test.mjs` (new); `we:scripts/__tests__/pr-merge-gate.test.mjs` | `rename into a discovered destination remains accepted` | A base-discovered timed test renamed to a head-discovered destination passes the blocking gate and produces no stranded-rename finding. |
| A3 | `we:scripts/ci/__tests__/test-discovery-gate.test.mjs` (new); `we:scripts/__tests__/pr-merge-gate.test.mjs` | `non-unit discovery keeps a tracked test covered` | Parameterize integration-only, soak-only, and browser-only destinations; each passes the gate and produces no stranded-rename finding despite absence from unit discovery. |
| A4 | `we:scripts/ci/__tests__/test-discovery-gate.test.mjs` (new); `we:scripts/lib/__tests__/merge-gate-ci.test.mjs` | `real gates refuse failed discovery evidence` | Parameterize discovery throwing or exiting nonzero, unreadable imported configuration, incomplete tracked-file inventory, and incomplete suite inventory at base and head. Reach both production entry points; blocking gate exits nonzero, merge gate holds, and both name the failed evidence and retry action even if another suite succeeds. |
| A4 | `we:scripts/ci/__tests__/test-discovery-gate.test.mjs` (new); `we:scripts/lib/__tests__/merge-gate-ci.test.mjs` | `real gates refuse discovery bounds instead of accepting partial output` | Inject timeout, output-byte overflow, and inventory-count overflow through each real entry point; assert nonzero exit or hold, the exceeded bound, and an operator-visible retry or escalation instruction. No partial inventory may pass. |
| A1, A2 | `we:scripts/ci/__tests__/test-discovery-gate.test.mjs` (new); `we:scripts/__tests__/pr-merge-gate.test.mjs` | `special paths are listed and compared as data` | Parameterize undiscovered test paths with a space, a quote, a non-ASCII letter, a newline, and a case-only rename; the gate exits nonzero and the scanner sets `tampered: true`, each naming the exact path. The same paths, when discovered, pass both. |

## Committed removal-list wiring (PR #7975 security/test-coverage prevention)

The repair now combines `unfoundTimed` and `removedTestProblems` behind `timingFreshnessProblems`, taking timings, discovered suite files, and removal entries (plus an injectable root). The committed-data test calls only this validator once; the rename, replacement, invalid-entry, and unreadable-directory regressions use the same validator. Preserve this wiring when implementing A4 and extend it with the following planned coverage in `we:scripts/ci/__tests__/shard-assign.test.mjs`:

| Acceptance | Named planned case | Observable assertion |
| --- | --- | --- |
| A4 | `combined freshness validation refuses invalid removal entries` | Parameterize missing or blank reason, undiscovered replacement, still-existing file (including a case variant), and escaping path. With all timed keys otherwise accounted for, each input returns a diagnostic; deleting the internal removal-validation call makes this named case fail. |
| A4 | `combined freshness validation refuses an unaccounted timing` | A missing timed path without a removal entry returns its path; this remains independent of removal-entry validation. |
| A4 | `combined freshness validation propagates unreadable removal evidence` | Inject a read error through the shared validator and committed-data loader; assert a thrown error or failing freshness check, never an empty passing result. |
| A4 | `combined freshness validation accepts a legitimate deletion or discovered replacement` | Valid absent-file entries with null or a discovered replacement produce no diagnostics; an empty committed list still exercises the same validator. |

Run the new discovery-gate tests and the three existing test files named above through the affected-test gate. As implementation proof, remove each internal refusal or base/head membership check in an isolated mutation run and require its mapped negative case to fail; do not count helper-only tests or the current empty-map rename cases as that proof.

The deterministic card-validation gate requested by PR #7975's coverage findings is tracked in `we:backlog/5360-prevention-add-a-check-standards-rule-that-fails-a-card-movi.md`, including fixtures for each executable Acceptance ID and for the real preparation transition. This card supplies the mappings; neither that validation gate nor this card's runtime guards are implemented here.

## Non-goals

- [N1] Proving from a removal reason that the tested production code is gone, or changing the timing inventory's bot-only ownership.
- [N2] Implementing the unrelated net-diff and landing fixes in card #8614. Its item 17 overlaps suffix-dropping renames; coordinate that overlap while retaining the suite-membership and all-suite discovery requirements here.

## Edge cases this change must handle

1. **Untrusted text** — Treat tracked paths and Git rename metadata as data, including spaces, quoting, Unicode, and case-only renames; use structured arguments and NUL-delimited path lists.
2. **Truncated reads** — Fail on incomplete tracked-file or discovery results. Bound discovery time and output, and report the failed suite and how to retry rather than accepting partial results.
3. **Shared state files** — The `NOT_RUN` list in `we:scripts/ci/__tests__/shard-assign.test.mjs` is the only exemption list: every entry gives a reason, a stale entry is refused, and a new entry is held for a person at the merge (A10). Add no other author-editable exemption list.
4. **Fail closed** — A failing suite discovery or missing base/head evidence refuses the check even when another suite succeeds.
5. **Identity scoping** — Bind old-path membership to the reviewed base and new-path membership to the exact candidate head, including their respective configuration.
6. **State over time** — Cover configuration-only exclusion of a tracked test as well as rename-only changes. Existing undiscovered files must be surfaced explicitly rather than silently grandfathered.
7. **Who wrote it** — A PR author controls paths, suite configuration, and removal reasons; none of those claims alone establishes that a test still runs.
