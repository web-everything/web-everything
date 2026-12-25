---
bornAs: xi4k7mz
kind: story
size: 5
parent: "4075"
status: open
scope: ["we:scripts/check-standards-rules.mjs", "we:scripts/check-standards.mjs", "we:scripts/check-backlog-item.mjs", "we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs"]
dateOpened: "2026-10-03"
tags: []
---

# Prevention — A check:standards rule that resolves we:path:line citations in backlog cards and flags ones that do not… (from chalbert/web-everything#3734 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/4792-an-incomplete-check-read-prefers-the-fresher-rest-rows-over.md` — A check:standards rule that resolves `we:path:line` citations in backlog cards and flags ones that do not land on a line containing the cited symbol; otherwise accept as a doc nit.

Idempotency key (do not edit): approval-prevention-key:chalbert/web-everything#3734@68a2666e8cfe81c853592ee0dd84a77b16cd29cb

## Also raised by

- Also raised by web-everything/web-everything#5074 (finding 2: `we:backlog/4648-reconcile-dead-build-run-records-even-after-their-dispatch-c.md:24` — Add a check:standards rule that resolves we:path:line citations in backlog cards against preparedAgainstSha and flags a cited line that is blank or a bare closing brace.)
- Also raised by web-everything/web-everything#5315 (finding 1: `we:backlog/5209-prevention-delete-the-receipt-after-a-successful-apply-or-re.md:56` — Add a lint to check:standards that resolves we:path:N-M citations in backlog cards and verifies the cited range contains the named symbol or title. Until then, cite by test name.)
- Also raised by web-everything/web-everything#5383 (finding 1: `we:backlog/6156-approval-durability-a-simple-rule-for-who-may-remove-an-oper.md:11` — Add a check:standards rule that resolves every we: path cited in a backlog card body against the tree. It should fail on a path that does not exist, unless the card marks it as from a closed PR.) · key `approval-prevention-key:web-everything/web-everything#5383@8bb2462ea619e628b11f9463029a81f16437af4a`
- Also raised by web-everything/web-everything#5473 (finding 1: `we:backlog/4319-file-the-prevention-guard-s-owed-by-chalbert-web-everything.md:22` — A check:standards rule that resolves each we:path:line citation in a backlog card against the repo and warns when the cited line does not match the symbol named beside it. Alternatively, cite symbol names rather than line numbers.) · key `approval-prevention-key:web-everything/web-everything#5473@1bc579be926f0d436e9ef8352ca06d1611f14348`
- Also raised by web-everything/web-everything#5477 (finding 1: `we:backlog/4327-file-the-prevention-guard-s-owed-by-chalbert-web-everything.md:66` — A check:standards rule that resolves we:path:line citations in backlog cards against the file at the preparedAgainstSha.) · key `approval-prevention-key:web-everything/web-everything#5477@11c4777a39f9f80ee1e4e9f01b6a8b0eccd2fd14`

## Acceptance

- [A1] A we:path:line or line-range citation (at preparedAgainstSha) is flagged when the line is blank, a bare closing brace or lacks the named symbol or title; citing by symbol or test name passes. (from #4829, #4908, #4848)
  Test: we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs, case flagsStaleLineCitation
- [A2] A symbol named in backticks or parentheses beside a cited file resolves in that file. (from #4848)
  Test: we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs, case flagsSymbolMissingFromCitedFile
- [A3] Each card N or #N reference in a body resolves to an existing card. (from #6707)
  Test: we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs, case failsUnknownCardReference
- [A4] A warning is raised when the referenced card is resolved and its title shares no terms with the sentence. (from #6707)
  Test: we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs, case warnsResolvedUnrelatedCardReference
- [A5] In a moved-acceptance card each bare A<n> resolves to an item in the card or carries its source card id. (from #6337)
  Test: we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs, case flagsBareAcceptanceIdFromSourceCard

## Review points (no automatic check)

- Split from 4848 (references inside card text).
- 6357: a card citing a symbol absent from main names the PR or card that adds it (the source asked for a note, not a gate).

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
