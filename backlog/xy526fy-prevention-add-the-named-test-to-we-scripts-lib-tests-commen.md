---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/comment-accounts.mjs", "we:scripts/conveyor/standing-ruling-mark.mjs", "we:scripts/conveyor/load-flake-reverify.mjs", "we:scripts/conveyor/rearm-review.mjs", "we:scripts/lib/red-team-check-run.mjs", "we:scripts/conveyor/stand-down-answer.mjs", "we:scripts/lib/__tests__/comment-accounts.test.mjs", "we:scripts/conveyor/__tests__/standing-ruling-mark.test.mjs", "we:scripts/conveyor/__tests__/load-flake-reverify.test.mjs", "we:scripts/conveyor/__tests__/rearm-review.test.mjs", "we:scripts/lib/__tests__/red-team-check-run.test.mjs", "we:scripts/conveyor/__tests__/stand-down-answer.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add the named test to we:scripts/lib/__tests__/comment-accounts.test.mjs and run it in CI: call t… (from web-everything/web-everything#8172 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/comment-accounts.mjs:15` — Add the named test to we:scripts/lib/__tests__/comment-accounts.test.mjs and run it in CI: call the reader twice with the same unique comment ID and default cache, assert identical account enrichment, and assert exactly one total GitHub request.
2. `we:scripts/conveyor/standing-ruling-mark.mjs:35` — Add a table test over verifyStandingRuling, verifyExitContinueRuling and verifyPreviewDelegation that refuses an author and an editor with the right login but no number or another number. Also assert the author selection in the ISSUES query. A mutation gate on files listed in protected-path-floor would catch the whole class.
3. `we:scripts/conveyor/load-flake-reverify.mjs:333` — Make `accounts` a required option of enrichPrsWithCompleteComments, with an explicit opt-out for already numbered rows, or add a check:standards rule that every production call passes it. Extend we:comment-accounts-wiring.test.mjs to the remaining callers.
4. `we:scripts/conveyor/rearm-review.mjs:235` — Add rearmWindow cases for an answer with viewerDidAuthor true from a stranger, and for one under our login with another account number. A lint that flags isAutomationAuthored calls in authority decisions without `viewerDidAuthor: false` would cover the class.
5. `we:scripts/lib/red-team-check-run.mjs:717` — Add a clearLivePublicationHold case where the hold's creator has our login but no number, or another number, and assert that no clear is posted. A mutation gate on protected-path files would catch the class.
6. `we:scripts/lib/comment-accounts.mjs:18` — Throw when a comment would count by login, has no account number and has no usable id, and add that case to the existing it.each of throwing inputs in we:comment-accounts.test.mjs.
7. `we:scripts/conveyor/stand-down-answer.mjs:116` — Extend the existing comment-read guard (we:scripts/lib/pr-comment-read-guard.mjs) to count `--json comments` reads that reach a trust check without withCommentAccounts, with a list that may only shrink.
8. `we:scripts/lib/comment-accounts.mjs:15` — Add a deterministic regression test in we:scripts/lib/__tests__/comment-accounts.test.mjs that uses the default cache twice for one unique comment ID and asserts exactly one lookup.
9. `we:scripts/lib/comment-accounts.mjs:16` — Add a deterministic test in we:scripts/lib/__tests__/comment-accounts.test.mjs that reads the same comment twice with a shared cache, asserts both enriched results, and asserts exactly one GitHub request.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8172@83fe9092dc6b734f429371667cca02c03bbcf933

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
