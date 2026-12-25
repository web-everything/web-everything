---
bornAs: x7iyb9j
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/x77rl7p-resumed-card-batch-seal-must-restore-hold-protection-before.md", "we:backlog/x8upf00-red-team-seat-helpers-must-check-results-before-treating-a-r.md", "we:backlog/xqyusxh-dispatch-smoke-rollback-must-not-report-removal-or-recovery.md"]
dateOpened: "2026-10-18"
tags: []
---

# Prevention — Require a deterministic card check for guarantee-to-test mappings containing a repository-qualifi… (from web-everything/web-everything#5668 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/6421-resumed-card-batch-seal-must-restore-hold-protection-before.md:18` — Require a deterministic card check for guarantee-to-test mappings containing a repository-qualified file, planned case name, and assertion. In we:scripts/operations/__tests__/card-batch-seal-io.test.mjs, plan restoreFailureRefusesPublication (no push/ready/merge), truncatedStateRefusesResume (no side effects), nonOwnerCannotResume, identityMismatchRefusesResume, and stateWriteIsAtomicUnderLease, with explicit assertions for each promised safeguard.
2. `we:backlog/6422-red-team-seat-helpers-must-check-results-before-treating-a-r.md:18` — Gate cards on explicit guarantee-to-test mappings. In we:scripts/operations/__tests__/review-extra-seats.test.mjs, plan wrongPrEvidenceIsRejected using matching head/run but a different PR, and unreadableEvidenceRunsRedTeam asserting an actual red-team invocation after a read failure. Include named cases for truncated and non-array record lists.
3. `we:backlog/6423-dispatch-smoke-rollback-must-not-report-removal-or-recovery.md:18` — Gate cards on explicit guarantee-to-test mappings. In we:scripts/lib/__tests__/daemon-load-overlay.test.mjs, plan partialRollbackRetryRereadsList (change list state between attempts and assert fresh-state reporting), lockTimeoutReportsStillRegistered (registered true and rolledBack false), unsafeRefMakesNoGitCalls, and rollbackUsesOwningCloneLock (assert the lock and list paths). Give each A1 failure case explicit expected registered/rolledBack/adopted values.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#5668@30396013753418b7dc28f673021e82cfb3b0d205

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
