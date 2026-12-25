---
bornAs: xljeszd
kind: story
size: 5
parent: "4075"
status: open
scope: ["we:scripts/check-standards-rules.mjs", "we:scripts/check-standards.mjs", "we:scripts/check-backlog-item.mjs", "we:scripts/operations/land-prevention-card.mjs", "we:scripts/lane-drain.mjs", "we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs", "we:scripts/operations/__tests__/land-prevention-card.test.mjs", "we:scripts/__tests__/lane-drain-numbering.test.mjs"]
dateOpened: "2026-10-01"
tags: []
---

# Prevention — A check:standards rule that every path in a card's scope: exists on disk and that symbols named in back… (from chalbert/web-everything#3404 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/4969-stuck-pr-health-episodes-draft-not-promoted-red-pr-unattende.md:5` — A check:standards rule that every path in a card's `scope:` exists on disk and that symbols named in backticks/parens resolve in the cited file.
2. `we:backlog/4969-stuck-pr-health-episodes-draft-not-promoted-red-pr-unattende.md:13` — Same as above: a card-lint that resolves referenced symbols/ids against current main when the card is filed.
3. `we:backlog/4969-stuck-pr-health-episodes-draft-not-promoted-red-pr-unattende.md:16` — check:standards rule rejecting status:open cards whose Done-when still contains 'TODO:' (card 4785-style rule covers a neighbouring case).

Idempotency key (do not edit): approval-prevention-key:chalbert/web-everything#3404@22bda0eac6a3855749e8cf9bbc2379d50755cbd7

## Acceptance

- [A1] Each we: scope entry of an open card, including we:backlog/ ones, resolves to an existing file or directory. (from #4848, #4751, #6019, #6288, #5081, #5604, #6319)
  Test: we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs, case failsUnresolvedScopeEntry
- [A2] A scope path absent from main passes only when marked new or when the card names the blocking PR or dependency that adds it. (from #4657, #6014, #6472, #5604, #4763)
  Test: we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs, case allowsMissingPathOnlyWhenNewOrDependencyNamed
- [A3] Each non-glob we: path cited in the card body resolves the same way, unless marked as from a closed PR. (from #4657, #4748, #6288)
  Test: we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs, case failsUnresolvedBodyPath
- [A4] A we:backlog/ path under a birth id or old name maps to the current numbered file through the rename record, or is reported. (from #4748, #5081, #5604)
  Test: we:scripts/__tests__/check-standards-rules-backlog-integrity.test.mjs, case mapsBornAsSlugToNumberedFile
- [A5] we:scripts/operations/land-prevention-card.mjs rewrites or drops an unresolved scope path before writing, or holds the filing until the source PR lands. (from #5081, #6014, #4763)
  Test: we:scripts/operations/__tests__/land-prevention-card.test.mjs, case filerNeverWritesUnresolvedScope
- [A6] The filer checks each repo-prefixed path in the named repo, takes the prefix from the origin PR repo, and fails or rewrites an absent entry. (from #5168)
  Test: we:scripts/operations/__tests__/land-prevention-card.test.mjs, case filerChecksPathInOriginRepo
- [A7] The numbering step rewrites scope frontmatter as well as body text when a card is renumbered. (from #5604)
  Test: we:scripts/__tests__/lane-drain-numbering.test.mjs, case numberingRewritesScopeFrontmatter

## Review points (no automatic check)

- Own item 2 (symbols) is carried by 4829. Own item 3 (TODO in Done when) is carried by 5605.
- Existing partial checks to extend, not duplicate: we:scripts/check-standards-rules.mjs findDanglingBacklogRefs and scopeBasenameMismatches.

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

- Also raised by web-everything/web-everything#5051 (finding 1: `we:backlog/6008-prevention-restrict-the-ledger-excuse-to-rows-whose-reason-i.md:6` — Make the approval-time prevention filer add a dependency on the source PR, or a check:standards rule that open backlog card scope paths resolve on main or name an open blocking PR.) · key `approval-prevention-key:web-everything/web-everything#5051@809e1f0d20d6dac08221bc79f8ef1a540710e8ae`
- Also raised by web-everything/web-everything#5582 (finding 2: `we:backlog/6290-prevention-have-the-prevention-filer-pre-fill-a1-with-each-o.md:6` — Have the filer or a check:standards rule verify that scope paths resolve on main, or order the filing after the source PR lands.)
- Also raised by web-everything/web-everything#4991 (finding 1: `we:backlog/5921-guard-refuse-the-merge-queue-strategy-while-merge-gate-is-no.md:13` — Backlog-card lint: every repo path in scope or body must exist on main, or the card must declare a dependency on the PR that adds it. Filed as a future check:standards rule.)
- Also raised by web-everything/web-everything#5677 (finding 1: `we:backlog/6466-operator-override-feed-dedups-ended-events-by-their-own-key.md:6` — Add a check:standards rule that every path in a card's scope frontmatter exists on main, or the card declares a dependency on the PR that adds it.)
- Also raised by web-everything/web-everything#4811 (finding 1: `we:backlog/5786-prevention-a-checklist-or-review-bot-that-cross-references-e.md:4` — Have the approval-time prevention filer resolve each cited we:backlog/x… slug to its current numbered filename or drop paths that don't exist before writing scope: . Add a check:standards rule that every scope: entry of a backlog card must exist.)
- Also raised by web-everything/web-everything#5543 (finding 1: `we:backlog/6262-prevention-card-lint-plus-review-lens-when-prose-enumerates.md:8` — A check:standards rule that every scope path in a backlog card's frontmatter resolves to an existing file. The filer could also normalise scope to the numbered filename.) · key `approval-prevention-key:web-everything/web-everything#5543@878c3257f75a55a056c40abac45ba533c57d23eb`
- Also raised by web-everything/web-everything#5561 (finding 1: `we:backlog/6278-prevention-add-a-deterministic-filer-validation-that-flags-s.md:8` — Add a check:standards or filer rule that every scope entry must resolve to an existing file or a path the PR creates. For we:backlog/<slug> entries it should also try the JIT-renumbered name.) · key `approval-prevention-key:web-everything/web-everything#5561@fc1931a229f23ab2b412354950693786aaef5cff`
- Also raised by web-everything/web-everything#5532 (finding 1: `we:backlog/6245-prevention-require-structured-guarantee-to-test-mappings-thr.md:7` — Add a check:standards rule that every scope entry must resolve to an existing backlog file, or make the JIT-renumber step rewrite scope frontmatter as well as body text.) · key `approval-prevention-key:web-everything/web-everything#5532@3402fc5ad48952eeb8fa630eaa5a74a54b14d259`
