---
kind: story
size: 2
status: open
scope: ["we:scripts/merge-ai-prs.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, security-reachable-today] from web-everything/web-everything#7654 (head 61d51eac6)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7654 (reviewed head `61d51eac66ad676ca4584b5f0c02444d7bb0f212`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/merge-ai-prs.mjs:1005` — (edge-case, degraded) The bare merge sweep bypasses the new clearance-lapse check for non-workflow changes.
   - Scenario: Clear head C as the operator, push non-workflow head H, record a plain acceptance of H, then run the bare merge sweep without --label or --no-review-escalation. REVIEW_ESCALATION is false, and the backstop calls the acceptance reader only for workflow edits, so H remains admitted without checking the original clearance. The workflowOnly helper likewise returns merge before reaching this new guard for complete non-workflow files. The sweep should refuse H pending human clearance; merge_group may subsequently block it, but drain admission has already bypassed the stated rule.
   - Class: correctness-in-normal-use (basis: The production bare-sweep branch explicitly supports this invocation and skips acceptance verification for non-workflow files. A read-only VM probe executing the checked-in decision function and its workflow predicates returned action=merge with zero head/comment reads for workflowOnly=true and files=['we:docs/fixture.md']. This establishes the admission bypass; an end-to-end merge was not attempted.)
   - Also class: security-reachable-today
   - Security class: security-reachable-today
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
