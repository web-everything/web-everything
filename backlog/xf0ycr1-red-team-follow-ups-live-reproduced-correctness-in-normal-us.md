---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/coroner-extract.mjs"]
dateOpened: "2026-12-15"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#7866 (head 9b0c60817)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7866 (reviewed head `9b0c6081792d21f534864c572a07f935f6aa0975`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/coroner-extract.mjs:959` — (failing-input, degraded) Producer retry launches are ignored, leaving owner waits open after work resumes
   - Scenario: For --supervision --since=2026-12-10T05:00:00Z --until=2026-12-11T05:00:00Z, a failed OPEN-PR-RESUME-PROBE.1 build at 16:36:56.836Z is followed by workers.txt line '12-10 11:46 ET OPEN-PR-RESUME-PROBE.1 (open-pr-resume-probe-1-1) fix round run 2 of open-pr-resume-probe-1-1 (lane 65, head cbfb0c566b5e) pid 60190: fix round 1'. The parser returns no observations and the report leaves the owner wait open at 743.1 minutes. The retry should close it after 9.1 minutes.
   - Class: live-reproduced (basis: Observed with the actual persisted failure and retry records, then reproduced through runCoroner with read-only in-memory inputs. The current approve-dispatch producer emits this retry format; it also escapes driftSuspect detection.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:scripts/operations/coroner-extract.mjs:961` — (edge-case, degraded) A colon after the step name causes END records to disappear
   - Scenario: With empty build-events.jsonl, workers.txt containing '12-10 12:00 ET END 0a1b2c3d X-STEP: STOPPED', and window 2026-12-10T05:00:00Z to 2026-12-11T05:00:00Z, runCoroner reports no owner wait. The whitespace-only step terminator rejects the colon. It should recognize the failed END and report an open X-STEP owner wait aged 720 minutes.
   - Class: live-reproduced (basis: Reproduced through runCoroner with read-only in-memory inputs. Removing only the colon produces the expected failed END and owner wait. Colon-terminated step names also occur in the actual worker END logs.)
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
