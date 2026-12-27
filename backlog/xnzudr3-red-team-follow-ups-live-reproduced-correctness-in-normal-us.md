---
kind: story
size: 2
status: open
scope: ["we:src/plateau/data/site-stream.ts"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#380 (head a120ccb16)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#380 (reviewed head `a120ccb1649a954c869e3d27d69a65e19883b40a`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/data/site-stream.ts:330` — (edge-case, degraded) A failed count fetch revives an expired count using the new snapshot’s confirmation
   - Scenario: Load a confirmed count of 0 at 2027-03-03T17:00Z. After 25 hours it correctly becomes 'Not known'. Then let /v1 report a new open-count mark and confirmation at 2027-03-04T18:00Z for a replacement count of 3, but make GET /v1/open-count fail. SiteStream publishes the new confirmation before fetching the replacement. The cached record consequently displays '0 decisions are open for you' with the new confirmation time. It should remain unknown until the corresponding replacement count is fetched successfully.
   - Class: live-reproduced (basis: A read-only Node probe exercised the checked-out SiteStream, we:live.ts and openCountLine with mocked transport, clock and DOM. It observed the expired count change from unknown back to 0 when the replacement fetch threw.)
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
