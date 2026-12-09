---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/codex-audit-designed.test.mjs", "we:scripts/operations/codex-audit-io.mjs", "we:scripts/operations/codex-audit.mjs", "we:scripts/operations/__tests__/codex-audit-io.test.mjs", "we:scripts/operations/__tests__/codex-audit.test.mjs"]
dateOpened: "2026-12-09"
tags: []
---

# Prevention — Pair every 'X is not called' assertion that guards a short-circuit with a positive control in the… (from web-everything/web-everything#7805 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/codex-audit-designed.test.mjs:96` — Pair every 'X is not called' assertion that guards a short-circuit with a positive control in the same fixture. Better still, run the prep's declared mutants against scratch copies as an admission gate (the mutation-receipt item already listed in backlog card 4773).
2. `we:scripts/operations/codex-audit-io.mjs:131` — Add a D16 case with a deleted line `--- we:a/src/other.mjs` inside a hunk body. More generally, a prep-trace gate (card 4773) that maps each enumerated variant in a guarantee to a test case parameter would catch half-covered symmetric guarantees.
3. `we:scripts/operations/__tests__/codex-audit-designed.test.mjs:97` — Add a lint rule (check:standards) or test helper so that any `not.toHaveBeenCalled()` on a function behind early returns comes with a control: the same fixture, guard removed, must reach the call. Simplest fix here: give the fixture `isAncestor` and an eligible prior record, then assert no `basis` and the full range.
4. `we:scripts/operations/codex-audit.mjs:86` — The prep-to-PR trace gate already recorded in backlog card 4773, extended so every Design ruling obligation (Q1..Qn, Addenda) maps to a named negative test, not just the D-numbered ones.
5. `we:scripts/operations/codex-audit-io.mjs:30` — Add a D14 seam that swaps a path component for a symlink inside `fs.lstatSync`/`openSync` (the same injected-fs pattern D15 uses) and expects the read to be refused. More generally, a review lens: every guard in a file-read helper needs a seam test that can reach it.
6. `we:scripts/operations/codex-audit-io.mjs:113` — In `readDesigned`, parse the prep's `## Designed changes` section and require every DC line in the list to appear there verbatim. Add a test where a valid log and prep come with a list line missing from the prep, and assert `designed-refused`.
7. `we:scripts/operations/__tests__/codex-audit-designed.test.mjs` — Extend the named D15 read_once_and_bounded test with an instrumented filesystem that asserts read position and requested byte length against each file's budget, and run it in the existing test gate.
8. `we:scripts/operations/__tests__/codex-audit-designed.test.mjs` — Add a deterministic readSync spy assertion covering offset, requested length, and call count for each bounded evidence reader.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7805@9900c13110d645f8e71eeda01d23ad06abfd4f2e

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
