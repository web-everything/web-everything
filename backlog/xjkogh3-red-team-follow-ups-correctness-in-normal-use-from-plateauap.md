---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/capacity/records.ts", "we:src/plateau/types/sessions/views.ts", "we:src/plateau/types/reviews/views.ts"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from plateauapp/plateau-app#454 (head 1c55582aa)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#454 (reviewed head `1c55582aae7fadea4ac5e71e50e07e6f57518f62`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/capacity/records.ts:545` — (failing-input, degraded) An unknown limit kind produces a false clear heading.
   - Scenario: Open Limits now with one current x-reading whose data has x-factor='review.queue', x-label='Waiting for review', x-scope='All machines', x-unit='requests', x-limit=10, x-limitKind='zq-held-up', and x-series containing the readAt timestamp with value 11. The new guard produces level 'none', but heading() still counts the non-null limit and displays 'The one limit read isn’t reached'. It should say whether the limit is reached is not known.
   - Class: correctness-in-normal-use (basis: Static trace: the new guard suppresses comparison without clearing the numeric limit or marking doubt; heading() counts any current, non-doubtful reading with a non-null limit as checked.)
   - Claude's re-check: demonstrated break
2. `we:src/plateau/types/sessions/views.ts:115` — (failing-input, degraded) Mixed session states leave definite counts in Right now.
   - Scenario: Supply two otherwise valid sessions without errors, one with x-state='working' and one with x-state='zq-held-up'. Right now displays Working 1 and Waiting 0 alongside State not known 1. The unknown session could be working or waiting, so Working should be qualified as at least 1 and Waiting should be unknown.
   - Class: correctness-in-normal-use (basis: Static trace: nowCounts excludes unknown states from both counts. The new working-count condition handles uncertainty only when the known working count is zero; Waiting remains unconditional.)
   - Claude's re-check: demonstrated break
3. `we:src/plateau/types/reviews/views.ts:192` — (failing-input, degraded) Reviews still reports zero running when run status is unknown.
   - Scenario: At readAt='2026-12-30T15:00:00Z', supply one judge review with runId='u', goal='verdict', subject={kind:'card',card:'step'}, startedAt='2026-12-30T14:55:00Z', x-status='zq-held-up', and no verdict or endedAt. Open now correctly makes its main answer unknown, but immediately displays 'Running now: 0'. Since this review may still be running, that count should also be unknown.
   - Class: correctness-in-normal-use (basis: Static trace: runningOf selects only the literal 'running' status. The new unsure handling reaches the main heading but does not qualify the separate zero-running sentence.)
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
