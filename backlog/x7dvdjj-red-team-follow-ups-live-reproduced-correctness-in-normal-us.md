---
kind: story
size: 2
status: open
scope: ["we:src/wip/glance/glance-requests.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#348 (head 83adf91ab)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#348 (reviewed head `83adf91ab46df0fbed04e03b6eb4a7f31ea04073`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/wip/glance/glance-requests.ts:221` — (edge-case, degraded) Retrying a first reply counts its optimistic echo as an earlier confirmed reply.
   - Scenario: Create a request that reaches status 'sent' before it has a thread. Send 'Yes'; its baseline is undefined, and the relay acknowledgement makes the view append an optimistic 'Yes' locally. Let delivery time out without a final acknowledgement, then retry within two minutes using the same replyId. The new nullish fallback recalculates the baseline from that optimistic thread, raising it to 1. When the laptop lists the single saved 'Yes', mergeLaptopRequests keeps the reply marked unconfirmed because it now requires two occurrences. The retry should preserve the original zero baseline and clear t
   - Class: live-reproduced (basis: A read-only Node probe executed the actual sendReply and mergeLaptopRequests functions with in-memory storage, injected relay/timers, and the view's optimistic-echo update. It observed the same replyId reused, the baseline changing from undefined to 1, and the pending reply remaining after the laptop listed its saved occurrence.)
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
