---
kind: story
size: 2
status: open
scope: ["we:scripts/ci/crash-rerun.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [live-reproduced, theoretical-race] from web-everything/web-everything#8369 (head 887297aa1)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8369 (reviewed head `887297aa1b14bf5b87b51ad946f3426465dc5d05`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/ci/crash-rerun.mjs:57` — (failing-input, degraded) An additional Node out-of-memory fatal error does not prevent a retry.
   - Scenario: Pass exit 133 and a log containing 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory', followed by a recognized '# Fatal error in ...' section with V8_Fatal and SourceTextModule::AsyncModuleExecutionFulfilled frames. The detector ignores the OOM section and authorizes a retry. If that retry passes, the additional failure is discarded. The original run should stay red because it contains an unrecognized fatal error alongside the allowed crash.
   - Class: live-reproduced (basis: A read-only Node probe supplied both fatal sections to main() through /dev/stdin with --exit=133. It emitted the CRASH-RERUN notice authorizing another run; crashForm() also returned node-v8-module for this input.)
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
