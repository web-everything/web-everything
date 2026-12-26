---
kind: story
size: 2
status: open
scope: ["we:tools/live-adapters/adapters/explorer.mjs", "we:tools/live-adapters/projects.mjs", "we:src/plateau/types/explorer/views.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#351 (head 2897f548b)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#351 (reviewed head `2897f548bdaa5436fc7dbf7dada22b66ba797d7a`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tools/live-adapters/adapters/explorer.mjs:315` — (edge-case, degraded) Multiple PRs in the same repository erase a work item’s project
   - Scenario: Provide build events for step SHOP-PAY with PRs owner/shop#7 and owner/shop#8, plus a session linked to SHOP-PAY whose folder is outside a repository. With only the first event, its project is shop; adding the second changes it to Other folders. facts.prOfStep discards differing PR references before the new repository calculation sees them. Both PRs identify shop, so the project should remain shop.
   - Class: live-reproduced (basis: Executed the production explorer adapter with synthetic build-ledger records and a restored session row. Observed shop for one PR and Other folders for two PRs in the same repository.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:tools/live-adapters/projects.mjs:49` — (failing-input, degraded) Sessions inside Git submodules are assigned to the parent repository
   - Scenario: Use an app repository containing vendor/lib as a submodule. Its .git file contains gitdir: ../../.git/modules/vendor/lib, whose config names origin owner/library.git. Asking for the project of /work/app/vendor/lib/src returns app instead of library. The parser accepts only worktree-shaped gitdir references, then ascends into the parent repository. It should resolve the submodule’s gitdir and use its repository configuration.
   - Class: live-reproduced (basis: Executed production projects().of() against an in-memory file-reading fixture containing standard submodule metadata and both repository configurations. Observed app where the submodule origin identifies library.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
3. `we:src/plateau/types/explorer/views.ts:381` — (edge-case, degraded) Derived budgets omit planned categories with zero current usage
   - Scenario: Set week.level to median and provide complete Review usage of 110 new tokens in each week starting March 1, 8, and 15, 2027. Open Budget on March 24 with no current-week Review usage. planned() calculates a Review budget of 110, but the category row is absent: current usage supplies no group, and plannedKeys() supplies no keys for a derived plan. Review should still appear with 110 planned and zero used. The same omission affects project and model splits.
   - Class: correctness-in-normal-use (basis: Executed the production planning and grouping functions with this fixture: three whole weeks, Review planned at 110, and an empty rendered category-key list. The renderer creates rows exclusively from that key list.)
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
