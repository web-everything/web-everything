---
bornAs: xrslgat
kind: story
size: 3
status: open
dateOpened: "2026-12-24"
relatedTo: ["1010", "1836", "2884", "3725", "3950", "4105", "4218", "5191"]
scope: ["we:scripts/check-standards.mjs", "we:scripts/check-standards-rules.mjs", "we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs"]
tags: [prevention, coverage, backlog]
---

# Require acceptance-test mappings before behavioral resolution

PR #7979 review requested a deterministic resolution gate for eight cards with incomplete behavioral evidence. Add a shared rule to the standards check that requires every outstanding acceptance obligation and claimed behavioral completion on a resolved card to map to a repository-qualified test file, named case and observable assertion, or an explicit retirement decision. Filing this prevention does not implement the gate.

## Review debts covered

- #1010: the reopened validity-merge-field and async-validator browser fixtures, both plugged and unplugged, require mappings or an explicit retirement decision; general validation cases do not discharge them.
- #1836: name each of the four unplugged template types and the case asserting its rendered result without patching.
- #2884: map the accept → unrelated main advance → rebase convergence scenario and the safety preference; a function reference is insufficient.
- #3725: map pushed-work eligibility, unreachable-remote refusal, targeted refresh and continued refresh with a nonzero final exit after failure, including the shared provision path.
- #3950: require integration evidence for acquisition followed by verification, stale terminal-marker removal and absence of the false exit-3/superseded result, preserving overlap protection.
- #4105: reject TODO executable acceptance; map caller-level retarget order and dependent preservation on retarget failure. An isolated branch-deletion helper assertion does not establish that the merge caller honors it.
- #4218: reject TODO executable acceptance; require pending-smoke/tick-progress evidence, lock availability and rejected-candidate protection.
- #5191: map invalid-policy refusal without fallback and the omitted-configuration path whenever a filing default is claimed; reconcile changed defaults explicitly.

## Done when

1. The rule runs through we:scripts/check-standards.mjs and uses shared validation in we:scripts/check-standards-rules.mjs. Use a structured per-obligation evidence representation so the gate can check completeness deterministically; prose keyword presence alone must not pass. Human review still checks whether each assertion proves its obligation.
2. Named cases in we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs reject resolved behavioral cards with TODO executable acceptance, missing obligations, bare function references, test-file-only references, unnamed cases or missing asserted outcomes. A claimed default without an omitted-configuration mapping is rejected. Include a lifecycle fix with only a manual recipe and a partially mapped multi-mode fixture. Require a caller/integration mapping for an end-to-end guarantee; an explicitly helper-only mapping must not satisfy it.
3. Positive fixtures accept a fully mapped resolution and an explicit retirement decision with a repository-qualified decision reference and the exact retired obligations. Open cards can record missing evidence without being mistaken for resolved work. Retirement is not inferred from deleted code or a newer general-purpose suite.
4. Unknown, unreadable or incomplete evidence refuses resolution with an obligation-specific diagnostic. A cross-repository test that cannot be read must report unverifiable evidence and leave the card open for verification in that repository. Test these refusal paths; an operator can supply verified mappings or a recorded retirement decision.
5. A wiring case invokes the standards check on a resolved fixture and asserts a nonzero exit for missing mappings and a passing result for complete mappings. The affected test suite and scoped standards gate pass.
