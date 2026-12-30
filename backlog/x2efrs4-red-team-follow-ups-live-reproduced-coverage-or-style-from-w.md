---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/lane-git-hardening.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8170 (head df31c9717)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8170 (reviewed head `df31c97172fea522c8167ba717e4634f6ca91eec`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/lane-git-hardening.mjs:476` — (failing-input, degraded) Argument rewriting deletes regex values that resemble the submodule option.
   - Scenario: Pass the arguments of git diff --no-index --name-only -G '--ignore-submodules=dirty' we:scripts/lib/lane-git-hardening.mjs we:scripts/lib/lane-repair.mjs through laneReadArgs. Its filter deletes the regex argument, so -G consumes the first filename and Git receives only one comparison path. The original command reports differences with exit 1; the rewritten command fails with usage and exit 129. Option values must be preserved when replacing actual --ignore-submodules options.
   - Class: live-reproduced (basis: Executed both argument arrays against the checked-out files and observed exit codes 1 and 129 respectively. This demonstrates a helper input failure; no current production caller using this regex was identified.)
   - Also class: coverage-or-style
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
