---
kind: story
size: 2
status: open
scope: ["we:src/_data/intents/modal.json"]
dateOpened: "2026-12-22"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7908 (head 8a45858bd)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7908 (reviewed head `8a45858bde47fde07a04e75b0bc21cb3cd865210`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_data/intents/modal.json:76` — (failing-input, degraded) Material research identifies a boolean property as the Promise-returning opening API
   - Scenario: Following 'open/close return Promises' with await dialog.open() fails because open is a boolean property. Awaiting dialog.open likewise does not wait for animation. The Promise-returning opening method is show(); document show()/close() instead. The cited [Material documentation] (https://raw.githubusercontent.com/material-components/material-web/main/docs/components/dialog.md) explicitly distinguishes these APIs.
   - Class: correctness-in-normal-use (basis: The upstream implementation defines an open getter/setter and async show()/close() methods, establishing the API mismatch without assuming a race.)
   - Claude's re-check: demonstrated break
2. `we:src/_data/intents/modal.json:112` — (edge-case, degraded) Radix research incorrectly makes Dialog.Description mandatory
   - Scenario: A dialog containing Dialog.Title and Dialog.Content with aria-describedby={undefined}, but no Dialog.Description, is explicitly supported. The new research incorrectly describes that configuration as missing a required screen-reader component. Preserve Description's optional status and the supported omission described in the cited [Radix API] (https://www.radix-ui.com/primitives/docs/components/dialog#description).
   - Class: correctness-in-normal-use (basis: The cited API explicitly calls Description optional and gives the exact omission configuration; the new requirement contradicts that documented ordinary use.)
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
