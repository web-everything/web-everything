---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/operator-why.mjs", "we:scripts/operations/operator-why-io.mjs"]
dateOpened: "2026-12-07"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7802 (head d53a3edc8)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7802 (reviewed head `d53a3edc8665de9f390861696e880c4c64c3e2e1`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/operator-why.mjs:32` — (edge-case, degraded) A headless follow-up removes the head-move protection
   - Scenario: Log a backed-off hold for PR #9 at head aaaaaaaaa at 20:51, followed by a miss-backoff line at 20:52. At 20:53, push head bbbbbbbbb whose committer date is 20:00, then run why at 20:55 with green checks and no queue membership. The follow-up replaces the known hold head with null, so holdStatus qualifies the old hold and why reports it as the waiting reason. Without that follow-up, the same probe correctly returns 'head moved'. The old hold should remain excluded after the head changes; an older commit timestamp does not establish head identity.
   - Class: live-reproduced (basis: A Node probe using the exported drainHold, holdStatus, lastMentionLine and explainWhy functions reproduced the change from ignored to qualifying. Pushing an existing commit is an ordinary sequential operation.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:scripts/operations/operator-why-io.mjs:156` — (failing-input, degraded) Holds from one repository are attributed to another repository's PR
   - Scenario: Let the local WE drain log contain '2026-12-06T20:51:04.796Z enqueue-on-event: catch-up #9 — skipped: DIRTY'. Request why for frontier-ui/frontierui PR #9, with a clean head committed at 20:00, green checks, no queue membership and a read time of 20:55. The reader uses the same drain log and matches only PR number, producing 'last drain hold: DIRTY' with no gap. It should require matching repository provenance before using another repository's log as this PR's waiting reason.
   - Class: live-reproduced (basis: Reproduced with the real createWhyReader and explanation functions, injected forge/log IO and in-memory stubs for unrelated imports. Both repository requests consumed the same log path and qualified the same hold. The enqueue-on-event producer scopes candidates to localSlug, while the new parser receives no repository identity.)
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
