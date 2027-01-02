---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/review-job-store.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from web-everything/web-everything#8389 (head bc14c829d)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8389 (reviewed head `bc14c829d6a237b4a0027e1ad49b2f3363703ec8`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/review-job-store.mjs:66` — (failing-input, degraded) A malformed admission head crashes the job listing instead of marking evidence incomplete.
   - Scenario: Read we:review-7.red-team.loop.json.admission.json containing {"schema":1,"pid":123,"prior":null,"queued":{"status":"queued","pid":123,"repo":"web-everything/web-everything","pr":7,"head":{"toString":null}}}. The new regular-expression check throws TypeError: Cannot convert object to primitive value. This escapes classifyReviewJobFile and listReviewJobAgents. The classifier should return damaged, allowing the listing to return incomplete evidence instead of aborting.
   - Class: live-reproduced (basis: Executed the checked-out classifier with injected JSON and reproduced the exception through listReviewJobAgents using in-memory filesystem responses. Unrelated external agent providers were stubbed; the classifier and listing implementations were unchanged.)
   - Also class: attacker-same-user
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
