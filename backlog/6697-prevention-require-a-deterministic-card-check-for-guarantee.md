---
bornAs: x7iyb9j
kind: story
size: 5
parent: "4075"
status: closed
closedReason: duplicate
closedInto: "5473"
dateClosed: "2026-12-25"
scope: ["we:scripts/check-standards-rules.mjs", "we:scripts/check-standards.mjs", "we:scripts/conveyor/prep-review.mjs", "we:scripts/__tests__/check-standards-rules-content-lint.test.mjs", "we:scripts/conveyor/__tests__/prep-review.test.mjs"]
dateOpened: "2026-10-18"
tags: []
---

# Prevention — Require a deterministic card check for guarantee-to-test mappings containing a repository-qualifi… (from web-everything/web-everything#5668 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/6421-resumed-card-batch-seal-must-restore-hold-protection-before.md:18` — Require a deterministic card check for guarantee-to-test mappings containing a repository-qualified file, planned case name, and assertion. In we:scripts/operations/__tests__/card-batch-seal-io.test.mjs, plan restoreFailureRefusesPublication (no push/ready/merge), truncatedStateRefusesResume (no side effects), nonOwnerCannotResume, identityMismatchRefusesResume, and stateWriteIsAtomicUnderLease, with explicit assertions for each promised safeguard.
2. `we:backlog/6422-red-team-seat-helpers-must-check-results-before-treating-a-r.md:18` — Gate cards on explicit guarantee-to-test mappings. In we:scripts/operations/__tests__/review-extra-seats.test.mjs, plan wrongPrEvidenceIsRejected using matching head/run but a different PR, and unreadableEvidenceRunsRedTeam asserting an actual red-team invocation after a read failure. Include named cases for truncated and non-array record lists.
3. `we:backlog/6423-dispatch-smoke-rollback-must-not-report-removal-or-recovery.md:18` — Gate cards on explicit guarantee-to-test mappings. In we:scripts/lib/__tests__/daemon-load-overlay.test.mjs, plan partialRollbackRetryRereadsList (change list state between attempts and assert fresh-state reporting), lockTimeoutReportsStillRegistered (registered true and rolledBack false), unsafeRefMakesNoGitCalls, and rollbackUsesOwningCloneLock (assert the lock and list paths). Give each A1 failure case explicit expected registered/rolledBack/adopted values.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#5668@30396013753418b7dc28f673021e82cfb3b0d205

## Scope after the 2026-12-25 merge

The planning rule SHIP-PLN-097 to 099 is written; the card check applies it. It adds to, and does not replace, what this card and the merged ones require:

- every guarantee and sub-guarantee maps to a repository-qualified test file, a named case and an observable assertion, and the check refuses an incomplete mapping;
- a criterion that no test can show names the measurement or the person who looks, or says why there is no test;
- at closing, each criterion points to its result, and planned or missing cases do not count.

Also taken over: #6955 (a default guarantee needs a case with its configuration absent), #6521 (keeping data through a migration and staying stable on a repeat run are separate assertions), #4827 (at least one numbered criterion).

## Carried over from #6955 — resolution coverage (part of this card)

The changes-requested review of web-everything/web-everything#7983, posted 2026-12-25T02:41:57Z, owes both guards below. These checks and test cases are planned, not implemented.

1. Finding 1, #6290: require resolution evidence to map every acceptance behavior to a repository-qualified test file, an existing named case and its observable assertion; mechanically reject incomplete mappings. A rejection test does not establish card generation or acceptance pre-filling.
2. Finding 2, #7935: require separate mappings for every enumerated input form, including clone-folder names, event labels and aliases. Run a deterministic completeness check before resolution; a label or alias mapping cannot stand in for an omitted clone-name case.

### Planned acceptance-to-test mappings for these guards

All cases below belong in the planned file we:scripts/__tests__/backlog-resolution-evidence.test.mjs. The future implementation must wire the shared check into both the resolution command and standards validation, so direct status edits also fail validation.

| Behavior | Planned named case | Observable assertion |
| --- | --- | --- |
| Every behavior has complete resolution evidence | "rejects incomplete resolution evidence: %s" | Independently omit a behavior ID, repository-qualified file, named case or observable assertion; assert refusal naming the missing field and behavior. |
| Generation evidence reaches the producer | "rejection evidence cannot resolve pre-filling" | A #6290 fixture containing only a placeholder-rejection case refuses with pre-filling identified as uncovered; a fixture mapping a producer case that checks the generated acceptance items passes. |
| Every enumerated input form is covered | "rejects an unmapped input form: %s" | Remove clone-folder, event-label and alias rows independently from a #7935 fixture; each omission refuses and identifies that input form. Complete rows assert the resolved daemon identity. |
| Resolution requires observed tests | "planned or missing cases cannot resolve a card" | Explicitly planned cases, nonexistent files and absent named cases refuse resolution; complete mappings to existing cases pass the completeness check. Planned mappings may still describe open work. |
| Both resolution entry paths enforce the check | "resolution command and standards reject incomplete mappings" | On temporary card fixtures, the resolution command refuses before changing status, and standards validation rejects a directly edited resolved card with the same missing mapping. |

Run the planned file we:scripts/__tests__/backlog-resolution-evidence.test.mjs as a focused unit suite from the WE checkout when implementing these guards. A passing completeness check establishes mapping completeness; reviewers must still inspect the cited assertions and execution evidence before accepting a behavioral claim.

## Acceptance

- [A1] For a card being prepared, each behaviour acceptance line must give a repo-qualified test file, a named or planned case and an observable assertion; a line missing any of the three, or marked TODO, is refused, and a justified n/a passes. (from #6697, #5590, #5668, #6245, #6484, #6589, #7207)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case refusesMappingMissingFileCaseOrAssertion
- [A2] Each edge-case or non-goal line that is not n/a cites an acceptance id that has such a mapping and appears in the Test plan. (from #5590, #6001, #6141)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case refusesEdgeCaseLineWithoutMappedAcceptanceId
- [A3] State transitions, lifecycle, permission-boundary, default-setting and side-effect guarantees written as acceptance lines need the same mapping. (from #6094, #5590)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case refusesUnmappedStateTransitionGuarantee
- [A4] A behaviour card cannot become ready without the mapping; planned cases are allowed. (from #6737)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case rejectsBehavioralCardsWithoutNamedTestMappings
- [A5] Each mapping states the input and the expected observable result, one per bundled requirement, including a planned negative case per acceptance predicate. (from #6677, #5636)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case refusesBundledRequirementsUnderOneMapping
- [A6] Every acceptance id and numbered obligation is mapped on its own; a descriptive test reference with no case name is refused. (from #6905, #6639, #6735)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case refusesIdWithDescriptiveTestReferenceOnly
- [A7] For decision cards, each behaviour constraint under Risks needs the same mapping. (from #5668)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case refusesDecisionRiskWithoutMapping
- [A8] For an implementation slice, each mapped test reference must resolve to an existing, executable test. (from #5668)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case refusesSliceMappingToMissingTest
- [A9] An explicitly named manual check is accepted for live evidence. (from #7207)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case acceptsNamedManualCheckForLiveEvidence
- [A10] we:scripts/conveyor/prep-review.mjs requires each [A#] line to name a test file or test-case identifier. (from #6914)
  Test: we:scripts/conveyor/__tests__/prep-review.test.mjs, case flagsAcceptanceIdWithoutTestReference
- [A11] we:scripts/conveyor/prep-review.mjs checks that each Risk maps to the Test plan. (from #6914)
  Test: we:scripts/conveyor/__tests__/prep-review.test.mjs, case flagsRiskMissingFromTestPlan
- [A12] A shared-cache card without planned invalidation and concurrent-change cases is refused. (from #5668)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case refusesSharedCacheCardWithoutInvalidationAndConcurrentCases
- [A13] An invariant-test card lists the whole input domain and the expected outcome for each value. (from #4842)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case mergedDemand4842
- [A14] Each Done when line maps to a named MVP or Test plan item. (from #4877)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case mergedDemand4877
- [A15] Removing an acceptance predicate must turn its negative test red (checked at implementation). (from #5636)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case mergedDemand5636
- [A16] A fail-closed design with a legacy fallback lists the full present/absent matrix, one outcome per cell. (from #5853)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case mergedDemand5853
- [A17] A plan that turns tolerant reads into hard failures states the persistent-failure behaviour and names its test. (from #5978)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case mergedDemand5978
- [A18] Each fail-closed Must names a fixture that passes only through that guard, and the mutation that turns it red. (from #6030)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case mergedDemand6030
- [A19] Each separately stated budget or cooldown limit has its own boundary test with a side-effect assertion. (from #6191)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case mergedDemand6191
- [A20] Each separately named category (hold type, concurrency limit, host-wide rule) and each operation spy is mapped on its own. (from #6245, #6628)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case mergedDemand6245
- [A21] Cover every named workload and concurrency boundary. (from #6484, #6735)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case mergedDemand6484
- [A22] One independent case per suppression condition, with the other sufficient conditions absent. (from #6625)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case mergedDemand6625
- [A23] Map each recorded failure, isolated degradation, boundary condition and publication effect separately. (from #6639)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case mergedDemand6639

## Review points (no automatic check)

- 4883: a wiring card lists every branch of the decision helper at each call site, with one test per branch.

## Non-goals

- [N1] No rewrite of closed or resolved cards.

## Edge cases this change must handle

1. **Untrusted text** — card and finding text is parsed only, never executed.
2. **Truncated reads** — a card that cannot be read in full is reported, not passed.
3. **Shared state files** — n/a: the check only reads card files.
4. **Fail closed** — a parse error is an error, never a pass.
5. **Identity scoping** — n/a: the check does not depend on who runs it.
6. **State over time** — n/a: the check reads the current files.
7. **Who wrote it** — the same rule applies to every author.

## Also raised by (moved from merged cards)

- Also raised by web-everything/web-everything#5611 (correctness/COVERAGE: `we:backlog/6305-we-file-claims-last-until-the-pr-merges-or-closes-overlappin.md` — Add a deterministic card-validation gate requiring every behavioral edge-case requirement to reference a repository-qualified planned test file, named case, and observable assertion. Reject a card when any of those three fields is absent; add negative fixtures for each omission and a positive fixture with all three.)
- Also raised by web-everything/web-everything#5525 (finding 2: `we:backlog/6240-overlap-yield-known-holds.md:43` — Card-lint gate: each Edge case item must map to an Acceptance ID.)
- Also raised by web-everything/web-everything#5531 (finding 2: `we:backlog/5749-drain-remove-the-unlocked-fallback-on-the-numbering-and-land.md:35` — Same card-lint rule as above: any Acceptance reference to a test must use a named [A<n>] case that appears in the Test plan.)
- Also raised by web-everything/web-everything#5525 (finding 1: `we:backlog/6240-overlap-yield-known-holds.md:28` — Add a check:standards rule requiring every backlog Acceptance line marked Executable to cite a test file and a test name, or planned: <name> .)
- Also raised by web-everything/web-everything#5546 (finding 1: `we:backlog/6242-the-drain-honours-mergegate-reviewauthority-labels-both-ledg.md:18` — A card-lint gate in check:standards requiring every non-n/a edge-case line to cite a test name that also appears in an [A#] tests list.)
- Also raised by web-everything/web-everything#5546 (finding 8: `we:backlog/6244-ledger-shadow-comparison-counts-the-drain-s-own-facts.md:35` — Require every behavioral edge-case ID to map to a named planned test and observable assertion through a deterministic card check.)
- Also raised by web-everything/web-everything#5546 (finding 12: `we:backlog/6243-gradual-ledger-authority-per-fact-type-and-pr-class.md:32` — Require each behavioral edge-case ID to reference a named planned test, its repository-qualified file, and an observable assertion through a deterministic backlog validation gate.)
- Also raised by web-everything/web-everything#5525 (finding 1: `we:backlog/6240-overlap-yield-known-holds.md:24` — Add a check:standards rule that fails a card when an edge-case or non-goal guarantee has no Acceptance or Test plan line naming a test file and case. A card-gate item for this class already exists backlog 5668 .)
- Also raised by web-everything/web-everything#5649 (finding 2: `we:backlog/6470-prevention-cards-stop-editing-the-shared-parent-card-the-par.md:17` — Require repository-qualified test files, named cases, and observable assertions for behavioral acceptance criteria through a deterministic card-readiness gate.)
- Also raised by web-everything/web-everything#5613 (finding 2: `we:backlog/6300-we-trim-the-codex-fixer-brief-and-sandbox.md:18` — Require each behavioral guarantee to map to a named planned case and observable assertion through a deterministic card-schema check, including lifecycle and permission-boundary guarantees.)
- Also raised by web-everything/web-everything#5632 (finding 3: `we:backlog/6348-a-later-ordinary-acceptance-must-not-bypass-the-disabled-hum.md:12` — Require a planned test file, named case, and asserted outcome for every behavioral criterion through card validation.)
- Also raised by web-everything/web-everything#5632 (finding 5: `we:backlog/6350-migratelegacyruns-link-and-eexist-paths-have-a-real-test.md:12` — Require coverage cards to declare planned test files, case names, and assertions through deterministic card validation.)
- Also raised by web-everything/web-everything#5635 (finding 2: `we:backlog/6363-run-record-retention-tiered-prune-and-archive-of-old-operati.md:31` — Require acceptance-to-test mappings through a deterministic card-validation gate, including named planned cases and observable side-effect assertions.)
- Also raised by web-everything/web-everything#4822 (finding 3: `we:backlog/5785-one-event-stream-and-one-state-manager-for-all-daemons-the-o.md` — Add a deterministic preparation gate requiring each behavioral constraint to reference a repository-qualified planned test, named case, and observable assertion; implementation slices must resolve those references to executable tests.)
- Also raised by web-everything/web-everything#5432 (finding 1: `we:backlog/5960-pass-daemons-self-sync-onto-adopted-code-like-the-other-daem.md:55` — Add a preparation write-gate requiring each new behavioral constraint to reference a repository-qualified planned test, case name, and observable assertion.) · key `approval-prevention-key:web-everything/web-everything#5432@fb485e23a96fb24c3a113ab661e125b3c2dd22fb`
- Also raised by web-everything/web-everything#5469 (finding 1: `we:backlog/6184-build-failure-ledger-release-legacy-exhausted-lookup-outage.md:17` — Require behavioral acceptance constraints to reference a repository-qualified planned test, case name, and observable assertion; gate missing mappings in backlog validation and review their semantic adequacy.) · key `approval-prevention-key:web-everything/web-everything#5469@f37d9162778276100124c243aa7cb78619c2a0ed`
- Also raised by web-everything/web-everything#5503 (finding 1: `we:backlog/6197-default-rulings-for-needs-you-cap-held-breaks-and-the-human.md:81` — Add a deterministic decision-card gate requiring a Test plan with repository-qualified test files, named planned cases, and observable assertions for each behavioral constraint in Risks; file this gate as follow-up work.) · key `approval-prevention-key:web-everything/web-everything#5503@1a8d23078ce50aa7bac9295f8ecf31afeed58ac0`
- Also raised by web-everything/web-everything#5536 (finding 5: `we:backlog/6228-drain-prestage-cached-admission-must-not-survive-changes-to.md:16` — Add a deterministic card-readiness gate requiring each acceptance item to reference a repository-qualified planned test, case name, and observable assertion, rejecting TODO acceptance entries before implementation begins.)
- Also raised by web-everything/web-everything#5536 (finding 6: `we:backlog/6229-fix-scope-fence-human-review-send-back-header-must-not-disab.md:16` — Add a deterministic card-readiness gate requiring each acceptance item to reference a repository-qualified planned test, case name, and observable assertion, rejecting TODO acceptance entries before implementation begins.)
- Also raised by web-everything/web-everything#5513 (finding 3: `we:backlog/6209-red-team-setting-redteam-speculativebrief-independent-specul.md:16` — Add a deterministic preparation gate requiring each behavioral acceptance or risk constraint to reference a repository-qualified test file, a named planned test, and its observable assertion before a card becomes implementation-ready; reject unresolved Acceptance placeholders at that transition.)
- Also raised by web-everything/web-everything#5528 (finding 6: `we:backlog/6224-catch-up-fast-drains-skip-a-pr-still-held-on-the-same-head.md:20` — Gate cards on named, repository-qualified planned tests and assertions for each guarantee; require separate omitted-setting and explicit-setting cases whenever a behavioral default is specified.)
- Also raised by web-everything/web-everything#5528 (finding 9: `we:backlog/6224-catch-up-fast-drains-skip-a-pr-still-held-on-the-same-head.md:16` — Require structured guarantee-to-test mappings in card validation, including separate absent-setting and explicit-setting cases whenever a behavioral default is specified.)
- Also raised by web-everything/web-everything#5598 (finding 3: `we:backlog/6293-nightly-coroner-calls-coroner-false-findings-with-options-it.md:16` — Gate cards on explicit behavioral-constraint mappings to repository-qualified test files, named planned cases, and observable assertions, allowing a justified non-applicability entry for irrelevant template constraints.)
- Also raised by web-everything/web-everything#5613 (finding 1: `we:backlog/6299-we-skip-ci-heal-and-fix-launches-that-cannot-change-anything.md:18` — Add a deterministic card gate requiring behavioral guarantee IDs to reference repository-qualified planned test files, case names, and observable assertions; review assertion adequacy separately.) · key `approval-prevention-key:web-everything/web-everything#5613@84bda424c0c6adca26b7ecf6f6ef50a2ba421f43`
- Also raised by web-everything/web-everything#5625 (finding 1: `we:backlog/6303-operator-override-apply-time-freshness-cannot-be-bypassed-by.md:16` — Add a deterministic backlog-card check requiring behavioral constraint IDs to map to repository-qualified test files, explicit planned case names, and observable assertions; file this guard as future work.) · key `approval-prevention-key:web-everything/web-everything#5625@52641f5fd8cad5f17f86f5c874baa6b07e5237ca`
- Also raised by web-everything/web-everything#5683 (finding 1: `we:backlog/6521-prevention-gate-card-readiness-on-explicit-acceptance-to-tes.md:22` — Implement the deterministic readiness check tracked by cards #5668 and #5590, requiring each behavioral criterion to name a repository-qualified test file, case, and observable assertion before readiness.) · key `approval-prevention-key:web-everything/web-everything#5683@a229f7d8461cfaa1df6bc779591d73b31ec538cf`
- Also raised by web-everything/web-everything#5649 (finding 1: `we:backlog/6470-prevention-cards-stop-editing-the-shared-parent-card-the-par.md:16` — Add a deterministic card-readiness gate requiring each behavioral acceptance criterion to reference a repository-qualified planned test, named case, and observable assertion.)
- Also raised by web-everything/web-everything#5635 (finding 3: `we:backlog/6363-run-record-retention-tiered-prune-and-archive-of-old-operati.md:44` — Give behavioral constraints structured identifiers and gate cards on complete mappings to named planned tests and assertions, including explicit default-setting cases.)
- Also raised by web-everything/web-everything#5839 (finding 10: `we:backlog/xqccjvp-make-explicit-lanes-refusal-test-deterministic.md:19` — Require explicit case names alongside repository-qualified test paths in executable Acceptance mappings, checked by a backlog validation gate.)
- Also raised by web-everything/web-everything#5870 (finding 1: `we:backlog/x3vjaag-prevention-add-a-test-that-iterates-every-key-of-detector-de.md:23` — Add a deterministic card-readiness check requiring each behavioral acceptance ID to reference a repository-qualified test file, named case, and observable assertion; allow explicitly planned cases for preparation reviews.) · key `approval-prevention-key:web-everything/web-everything#5870@f5fcc11518ce70372f9d3abc50b2471c817a4876`

## Closed 2026-12-25 (backlog review)

Merged into #5473, which carries this card's points.
