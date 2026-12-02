---
kind: story
size: 3
status: open
dateOpened: "2026-12-02"
tags: []
---

# Persist `WE_DAEMON_RESTART_MIN_INTERVAL_MS=120000` in the repo plist templates

**Persist `WE_DAEMON_RESTART_MIN_INTERVAL_MS=120000` in the repo plist templates.** Hand-set on 2026-10-05 ~11:55 ET
    (operator: "yes and hot configurable") in all 14 com.we.* plists; backups are in the session scratchpad,
    plist-bak-restartgate/. Today's default is 600000 (`we:scripts/lib/daemon-self-sync.mjs:361`). Consider changing the
    code default as well (card 29). (Held-card #30 from the operator handoff list.)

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
