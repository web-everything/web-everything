---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/codex-audit-designed.test.mjs", "we:scripts/operations/__tests__/runner-freshness.test.mjs", "we:scripts/operations/codex-audit.mjs", "we:scripts/operations/codex-audit-io.mjs", "we:scripts/operations/__tests__/codex-audit.test.mjs", "we:scripts/operations/__tests__/codex-audit-io.test.mjs"]
dateOpened: "2026-12-09"
tags: []
---

# Prevention — Every test that asserts a dependency is NOT called must include a positive control showing the sa… (from web-everything/web-everything#7805 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/codex-audit-designed.test.mjs:95` — Every test that asserts a dependency is NOT called must include a positive control showing the same fixture DOES call it without the guarded condition. Enforce this through the mutation-receipt gate already filed in card 4773 (with the use-basis mutant listed), or a test-lint rule that flags `not.toHaveBeenCalled` on a dependency the fixture leaves out of the prerequisites.
2. `we:scripts/operations/__tests__/runner-freshness.test.mjs:131` — Refusal tests should assert on text only the intended path prints (for example, no 'Cannot resolve commits' prefix), or supply a fully working fixture so the only possible refusal is the one under test. The mutation-receipt gate filed in card 4773 would catch this class.
3. `we:scripts/operations/codex-audit.mjs:86` — Run a mutant per refusal branch in validateDesigned; the mutation-receipt gate filed in card 4773 covers this. More cheaply, a lint could require every `throw new Error('<reason>')` in validateDesigned to have a test that asserts that reason text in stderr.
4. `we:scripts/operations/codex-audit-io.mjs:135` — Add a designedHunks parser test with a whole-file deletion (`+++ /dev/null`, `@@ -1,3 +0,0 @@`) that asserts start 1. In general, any comment stating edge-case behaviour should come with a test; the prep-trace gate filed in card 4773 is where that would be enforced.
5. `we:scripts/operations/__tests__/codex-audit-designed.test.mjs:95` — Backlog 4773 (edited in this PR) asks for mutation receipts on the prep's declared mutants, M6 included. A scratch-copy mutation run would have caught this survivor. Until that gate exists, a review lens: every `not.toHaveBeenCalled` guard assertion needs a positive control in the same fixture.
6. `we:scripts/operations/codex-audit.mjs:85` — Restrict DC descriptions to printable ASCII (the path grammar already does this), or apply a Unicode confusables skeleton before the token check. Add a Cyrillic/Greek homoglyph row to the D10 test table.
7. `we:scripts/operations/codex-audit-io.mjs:35` — Add assertions on allocation size and readSync offset, length, and position to the named D15 test; this regression guard remains to be filed.
8. `we:scripts/operations/codex-audit-io.mjs:136` — Add a table-driven D16 regression test asserting exact start and end values for deletion-only and empty-file hunks; this guard remains to be filed.
9. `we:scripts/operations/__tests__/codex-audit-designed.test.mjs:278` — Extend D15 read_once_and_bounded with a readSync spy asserting a maximum 4097-byte request at position zero, and require that named test in the test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7805@acca01b242f6183961c693f8aa391a32fbee1e3d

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
