---
kind: story
size: 2
status: open
scope: ["we:scripts/merge-ai-prs.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8318 (head 6d99611b7)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8318 (reviewed head `6d99611b7dcde9111be4975c984174d8ce842004`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/merge-ai-prs.mjs:5195` — (edge-case, degraded) The new origin guard rejects valid GitHub URLs ending in a slash.
   - Scenario: Set origin to https://github.com/web-everything/web-everything.git/ and run a non-dry-run --this-repo pass. localRepoSlug returns null, so the new guard throws and stops the pass, even when GH_REPO names the correct repository. The safety reader readOriginSlug accepts this same URL and resolves web-everything/web-everything. The pass should normalize the trailing slash and continue with that repository pinned.
   - Class: live-reproduced (basis: A read-only Node probe called both real exported parsers with that URL, then executed the new guard in a VM. It observed localRepoSlug=null, successful resolution by readOriginSlug, and the guard's refusal. This reproduces the parser/guard failure in isolation; the full drain was not executed.)
   - Also class: correctness-in-normal-use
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
