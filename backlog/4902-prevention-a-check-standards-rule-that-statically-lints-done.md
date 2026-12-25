---
bornAs: xrxjilh
kind: story
size: 5
parent: "4075"
status: open
scope: ["we:scripts/check-standards-rules.mjs", "we:scripts/check-standards.mjs", "we:scripts/audit-backlog-health.mjs", "we:scripts/backlog.mjs", "we:scripts/__tests__/check-standards-rules-content-lint.test.mjs", "we:scripts/__tests__/audit-backlog-health.test.mjs", "we:scripts/__tests__/backlog-prepare-stamp-status.test.mjs"]
dateOpened: "2026-10-01"
tags: []
---

# Prevention — A check:standards rule that statically lints ## Done when inline code and shell fences to ensure comman… (from chalbert/web-everything#3321 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/4471-file-the-prevention-guard-s-owed-by-chalbert-web-everything.md:43` — A `check:standards` rule that statically lints `## Done when` inline code and shell fences to ensure commands do not contain pseudo-repository prefixes (like `we:`) and represent valid, mechanically executable paths.

Idempotency key (do not edit): approval-prevention-key:chalbert/web-everything#3321@0d4d9ada6edb29d39161dc0a631e7cac897b9bb4

## Acceptance

- [A1] Inline code and shell fences under Done when (and documented commands) carry no repo prefix such as we: in executable paths. (from #4902, #4736)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case failsRepoPrefixInCommandPath
- [A2] Each such command names a valid, mechanically runnable path. (from #4902)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case failsCommandWithUnrunnablePath
- [A3] Each documented test selector finds at least one test. (from #4736)
  Test: we:scripts/__tests__/check-standards-rules-content-lint.test.mjs, case failsTestSelectorMatchingNoTest
- [A4] The prepare stamp is refused when Done when has no backticked command or path (the missingDoneWhenProof check). (from #4833)
  Test: we:scripts/__tests__/backlog-prepare-stamp-status.test.mjs, case refusesPrepareStampWithoutDoneWhenProof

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
