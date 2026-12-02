---
kind: story
size: 3
status: open
dateOpened: "2026-12-02"
tags: []
---

# Persist the reverify load limit in the repo template

**Persist the reverify load limit in the repo template.** On 2026-10-05 ~10:50 ET I set
    `WE_LOAD_FLAKE_REVERIFY_MAX_LOAD_PER_CORE=1.25` (operator OK) directly in the installed plist
    (`~/Library/LaunchAgents/com.we.conveyor-pass-daemon.load-flake-reverify.plist`; backup in the session scratchpad).
    Put it in `skills-src/conveyor/launchd/com.we.conveyor-pass-daemon.load-flake-reverify.plist.example`, so a
    reinstall doesn't reset it to 0.75. Also check whether the job should gate on the 1-minute load only, rather than
    both 1m and 5m. (Held-card #26 from the operator handoff list.)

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
