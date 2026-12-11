---
kind: story
size: 2
status: open
scope: ["we:scripts/pr-land.mjs"]
dateOpened: "2026-12-10"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7813 (head c1d5fa0b0)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7813 (reviewed head `c1d5fa0b0e703531e7105d8361858c847784a3fc`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/pr-land.mjs:839` — (failing-input, degraded) Redaction erases rejection diagnostics between an HTTPS link and an SSH remote.
   - Scenario: Pass stderr containing, in order: 'remote: Review all repository rules at https://github.com/org/repo/rules', 'remote: - GITHUB PUSH PROTECTION', 'remote: Push cannot contain secrets', and 'error: failed to push some refs to git(at)github.com:org/repo.git'. The redactor removes everything between the first :// and the final (at), including the rejection reason, although neither URL contains credentials. Both emitted stderr and detail lose the actionable diagnosis. Preserve these diagnostics while masking actual URL userinfo.
   - Class: live-reproduced (basis: Executed the checked-out redaction and detail helpers through isolated source extraction. Both outputs omitted GITHUB PUSH PROTECTION and Push cannot contain secrets, replacing the entire span with https://***(at)github.com:org/repo.git.)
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
