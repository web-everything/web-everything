---
kind: story
size: 2
status: open
scope: ["we:tools/live-adapters/send.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from plateauapp/plateau-app#322 (head 3148dd4f8)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#322 (reviewed head `3148dd4f80eee72aad11e856e716d0dbb4656fcc`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:tools/live-adapters/send.mjs:421` — (failing-input, degraded) A plain, allowlisted name can stop all capacity updates
   - Scenario: Set hosted.machines to {"box-one":{"name":"chat-on-studio"}} and include "chat-on-studio" in both hosted.machineNames and LIVE_MACHINE_NAMES. After the site advertises name support, the sender adds this name, but findPrivate identifies it as a session name. The sender then sends only problem:"private-content" and withholds subsequent capacity measurements. A probe changing x-total from 1 to 2 left the site showing 1. The unsafe display name should stay home while updated figures continue under the machine's mark.
   - Class: live-reproduced (basis: Ran the actual startSender and PlateauLive with in-memory filesystem replacements and injected reader snapshots. Observed the accepted problem-only delivery and the withheld second measurement; an otherwise identical run using "Attic" delivered both measurements.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:tools/live-adapters/send.mjs:455` — (edge-case, degraded) A source label can assign another machine's chosen name
   - Scenario: Configure hosted.machines as {"box-one":{"name":"Attic"},"box-two":{"name":"Cellar"}}, allow both names, and configure capacity.options.labels as {"box-two":"box-one"}. With readings for box-two alone, chosenFor matches box-one's label before reaching box-two's exact host match. The site accepts and shows box-two as "Attic" instead of "Cellar". Exact machine identity should take precedence over a display label; ambiguous labels should not assign another machine's name.
   - Class: live-reproduced (basis: Generated the record using the actual capacity adapter with its supported labels option, evaluated the production withNames function, and passed the result through leave, toFigures and PlateauLive. The delivery returned 204 and the stored machine's display name was "Attic", although its host was machineId("box-two").)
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
