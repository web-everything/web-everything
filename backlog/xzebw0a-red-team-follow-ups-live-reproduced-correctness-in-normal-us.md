---
kind: story
size: 2
status: open
scope: ["we:tools/live-adapters/usage-days.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#356 (head 561bd0610)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#356 (reviewed head `561bd06104ee5b481484fb3e2847f9dfa47d6fd5`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tools/live-adapters/usage-days.mjs:81` — (edge-case, degraded) The nightly run can freeze totals before refreshing all previously read logs.
   - Scenario: Restore six previously read sessions with 100 input tokens each, then grow all six logs to 200 tokens. With turnMs: 0, the real explorer refreshes only one log but returns more: false and complete: true. The resulting day contains 700 input tokens instead of 1200. The same premature exit occurs when refreshing logs exceeds the default reading budget. The nightly run then preserves that incomplete day on later runs. It should finish refreshing every changed log before committing the day.
   - Class: live-reproduced (basis: A read-only Node probe used the real explorer with six persisted rows and an injected log reader. It observed one log refreshed, more: false, complete: true, and a finished total of 700 rather than 1200.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:tools/live-adapters/usage-days.mjs:97` — (failing-input, degraded) An unreadable log does not prevent partial totals from becoming permanent.
   - Scenario: Provide six sessions for a finished day, each containing 100 input tokens, and make reading one log throw EACCES. The explorer reports '1 log could not be read' but also complete: true and more: false. This guard therefore permits writing a five-session total of 500 tokens, which the usage reader accepts. After the log becomes readable, the existing day is retained instead of recovering the missing 100 tokens. The nightly run should reject the incomplete reading and leave the day available for a successful retry.
   - Class: live-reproduced (basis: A read-only Node probe injected EACCES for one of six logs into the real explorer. It observed the contradictory completeness flag, confirmed this guard would not reject it, and confirmed takeFile accepts the resulting partial total.)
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
