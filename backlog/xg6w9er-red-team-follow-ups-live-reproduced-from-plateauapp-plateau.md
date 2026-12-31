---
kind: story
size: 2
status: open
scope: ["we:packages/dev-browser/scripts/fetch-electron.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [live-reproduced] from plateauapp/plateau-app#409 (head 1cd7d73f1)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#409 (reviewed head `1cd7d73f148300db526798d512c9ac8f297bd4e7`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:packages/dev-browser/scripts/fetch-electron.mjs:13` — (edge-case, degraded) A corrupt Electron marker now aborts startup instead of triggering a fetch
   - Scenario: Set Electron's path.txt contents to "electron" followed by a NUL byte, with the executable missing, then call fetchElectron(dir). The new statSync call throws ERR_INVALID_ARG_VALUE before we:install.js runs, preventing desktop startup. Previously, existsSync returned false and triggered installation. An invalid marker should be treated as a missing executable and trigger the installer.
   - Class: live-reproduced (basis: A read-only probe supplied the marker contents through in-memory filesystem stubs and called the actual fetchElectron function. Node's real statSync threw ERR_INVALID_ARG_VALUE; the installer stub recorded zero calls. The previous existsSync check returned false for the same path.)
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
