---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/antigravity-judge-spawn.mjs", "we:scripts/lib/codex-usage-ledger.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#8144 (head 61bb3e38e)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8144 (reviewed head `61bb3e38e33b4b2b0ec75f130a6ea6602aa3a3e0`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/antigravity-judge-spawn.mjs:651` — (failing-input, degraded) Wrapped production spawns silently disable agy usage recording
   - Scenario: Configure review-recheck to use antigravity for a recheck without repository reads. we:review-extra-seats.mjs passes a spawnFn wrapper that tracks real children, without passing recordUsage. Because that wrapper differs from nodeSpawn, the new default becomes a no-op: the recheck consumes tokens but writes no usage record. Wrapped production launches should retain accounting.
   - Class: live-reproduced (basis: A read-only probe launched two real Node children emitting valid agy results, with filesystem writes captured in memory and unrelated collaborators stubbed. The wrapped spawn returned successfully with zero default writes; explicitly supplying appendAgyUsage produced one row. The production wrapper is present at we:review-extra-seats.mjs:2462.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:scripts/lib/codex-usage-ledger.mjs:214` — (edge-case, degraded) The default agy ledger can collide with a custom Codex ledger
   - Scenario: Set WE_CODEX_USAGE_LEDGER=/state/agy-usage.jsonl and leave WE_AGY_USAGE_LEDGER unset. Both ledger path functions return /state/agy-usage.jsonl, so agy rows enter the Codex ledger. A Codex run with 10 input tokens followed by an agy run with 100 input tokens produces a Codex report of two runs and 110 input tokens. The ledgers should remain distinct, leaving that report at one run and 10 input tokens.
   - Class: live-reproduced (basis: Using injected append operations without filesystem writes, both writers selected the same path. Passing the resulting rows to aggregateCodexUsage reproduced the incorrect two-run, 110-input-token report.)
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
