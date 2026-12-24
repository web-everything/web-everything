---
kind: story
size: 2
status: open
scope: ["we:src/plateau/no-data.ts"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from plateauapp/plateau-app#319 (head 43c2a60c2)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#319 (reviewed head `43c2a60c279607cbc97302d42202cc7d86d482f9`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/no-data.ts:21` — (failing-input, degraded) The reader-help link opens a source chooser without setup instructions.
   - Scenario: With no source selected and no local reader running, open /now, click “Use this computer’s data”, then click “How to start it” after the connection fails. The destination /start displays another source chooser without the reader command. Instructions appear only after clicking “Connect to this computer” and failing again. The help link should display the setup instructions immediately.
   - Class: correctness-in-normal-use (basis: Static control flow: the new link targets /start; mountStart initializes its help container empty and populates it through howToStart only after a failed connection attempt.)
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
