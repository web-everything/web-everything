---
kind: story
size: 2
status: open
scope: ["we:src/plateau/data/format.ts", "we:src/plateau/types/holds/model.ts"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from plateauapp/plateau-app#422 (head 1aa43311b)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#422 (reviewed head `1aa43311b10dc62a67980f84fedb8b3ba7aec91f`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/data/format.ts:278` — (edge-case, degraded) Historical time remains active after navigating to Now
   - Scenario: At 15:00, open Plan’s Earlier reading from 14:00, wait for it to load, then navigate to Now without selecting Back to live. A current reading timestamped 14:59 is described as 'in 59 min' instead of '1 min ago'. mountDetail.earlier sets the module-wide historical clock, but unmount never clears it; Now’s ago calls therefore keep using 14:00.
   - Class: correctness-in-normal-use (basis: The ordinary navigation path disposes mountDetail without resetting countFromEarlier. Now uses the same format module and calls ago for current readings without clearing the historical override.)
   - Claude's re-check: demonstrated break
2. `we:src/plateau/types/holds/model.ts:110` — (failing-input, degraded) A book hold and label hold double-count the same change
   - Scenario: Provide two holds with answer 'holds' and change 'web-shop#41': one from source 'book', the other from 'labels web-shop' with link 'https://example.com/web-shop/41'. Held work reports '2 changes are held', although both holds name the same change. thingOf returns the change identifier for the book entry and the URL for the label entry, so heldCounted treats them as distinct. The headline should count one change while retaining both hold records.
   - Class: correctness-in-normal-use (basis: A read-only recordsOf probe confirmed that both entries are accepted and preserve their shared change identifier and different source metadata. The new thingOf and heldCounted logic then produces two distinct identity keys for that one change.)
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
