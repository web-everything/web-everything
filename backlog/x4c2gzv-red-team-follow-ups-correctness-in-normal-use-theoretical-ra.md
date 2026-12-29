---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/review-loop-cli.mjs"]
dateOpened: "2026-12-28"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, theoretical-race] from web-everything/web-everything#8148 (head 03615dd77)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8148 (reviewed head `03615dd77dd97c61d1e023c86bdc773a49d9e9ac`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/review-loop-cli.mjs:1116` — (failing-input, degraded) Uncited follow-ups fail filing without triggering the fallback notification
   - Scenario: A no-way-in review returns one finding with summary 'COVERAGE: missing regression test', disposition 'blocker', impactIfUnfixed 'broken', verdict 'CONFIRMED', and no file field. This permitted finding becomes a follow-up, but its filing input has an empty scope. The parent reports successful queueing; the detached job rejects --scope= during argument parsing, before reaching the new unfiled notification handler. No card, learnings-pool entry, or notification results. Uncited findings should receive a valid filing scope or reach the failure fallback.
   - Class: correctness-in-normal-use (basis: The finding schema permits omitting file, and uncited findings remain admitted. An isolated probe executing the repository's parser and CLI functions with the generated empty-scope argument returned code 1, zero landing calls, and zero notifications.)
   - Claude's re-check: demonstrated break
2. `we:scripts/operations/review-loop-cli.mjs:1114` — (edge-case, degraded) Resuming a completed review queues its follow-up job again
   - Scenario: Complete an accepted review with follow-ups, then invoke --resume=&lt;run-id&gt; before its detached filing job lands. driveRun returns complete for the saved completed run, so this block executes again. The disk-only lookup still misses the queued card and another job is spawned. Repeated sequential resumes keep submitting jobs. The new path should retain and reuse a filing receipt, as the existing round-cards path does.
   - Class: correctness-in-normal-use (basis: Executing the exact new filing block twice with the same completed-run fixture and a not-yet-landed card produced two job submissions and no retained receipt. The CLI explicitly permits loading completed runs, and driveRun returns complete without replaying their recorded effects; this new filing occurs outside that protection.)
   - Also class: theoretical-race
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
