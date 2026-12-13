---
kind: story
size: 2
status: open
scope: ["we:scripts/pr-land.mjs"]
dateOpened: "2026-12-13"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7843 (head caf8b385f)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7843 (reviewed head `caf8b385f8077dc87a670eddaa7cd267fe2743f7`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/pr-land.mjs:1107` — (edge-case, degraded) Combined draft-state reads reject valid drafts with 100 or more comments
   - Scenario: Run --draft --park=review:pending against an open draft with the expected head, withdrawal label, trusted park marker, and 100 comments. The paginated comments read succeeds, but subsequent combined reads use gh pr view and reject comments.length &gt;= 100. The operation exits 3 despite a valid hold. Combined state checks should obtain comments through the complete paginated reader so long threads can be confirmed.
   - Class: correctness-in-normal-use (basis: An isolated probe executed the unchanged draftObserve function with injected PR responses: 99 comments passed; 100 and 101 failed with 'incomplete comment view' after the complete comments read succeeded. This requires no concurrency or attacker.)
   - Claude's re-check: demonstrated break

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
