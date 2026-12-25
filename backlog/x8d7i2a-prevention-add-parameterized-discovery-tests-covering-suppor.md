---
kind: story
size: 3
status: open
scope: ["we:backlog/8755-intents-plugs-fold-review-prevention.md", "we:scripts/__tests__/browser-test-folders.test.mjs", "we:scripts/__tests__/intents-plugs-fold-contracts.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add parameterized discovery tests covering supported spec filenames and align the repo-scan trigg… (from web-everything/web-everything#8038 review)

Filed mechanically by the unattended review loop (#2749) — every finding below reduced web-everything/web-everything#8038's review (reviewed head `4a41b17b251433ac76d494d4dd0a883e245caffe`) to prevention-outstanding by naming a guard neither captured nor filed:
1. `we:scripts/__tests__/browser-test-folders.test.mjs:21` — Add parameterized discovery tests covering supported spec filenames and align the repo-scan trigger with that discovery rule; alternatively, enforce .spec.ts as the repository's sole supported convention.
2. `we:scripts/__tests__/browser-test-folders.test.mjs:24` — In enabledCommands, also drop jobs and steps with `continue-on-error` set to anything but false, and add a job case and a step case to `does not count a switched-off job or step`. Name the follow-up in card 8755 under 'To file'.
3. `we:scripts/__tests__/intents-plugs-fold-contracts.test.mjs:18` — Add cases to we:scripts/__tests__/intents-plugs-fold-contracts.test.mjs that read the two description pages and assert `tryParse(`, no `parse(text`, and the 'declared, not invoked' notes.
4. `we:backlog/8755-intents-plugs-fold-review-prevention.md:54` — File a card for a small check that compares `(at)deprecated` marks on Frontier UI plug classes with `replacedBy` in src/_data/plugs, and fails when the Frontier UI checkout is missing.
5. `we:scripts/__tests__/intents-plugs-fold-contracts.test.mjs:59` — Add independent assertions for both omitted clauses and require each newly added guarantee to map to a named assertion.
6. `we:backlog/8755-intents-plugs-fold-review-prevention.md` — Plan we:scripts/__tests__/documentation-evidence.test.mjs cases 'upstream retirement matches plug metadata' and 'changed behavior invalidates summary evidence', asserting diagnostics when pinned upstream retirement or behavioral evidence disagrees with the records.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 1 → #5360, finding 6 → #5473.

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
