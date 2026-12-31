---
kind: story
size: 2
status: open
scope: ["we:src/plateau/types/schedule/all.ts"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from plateauapp/plateau-app#419 (head baf09316f)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#419 (reviewed head `baf09316f672300844e0ee6857dad7cdaeb8b0c2`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/types/schedule/all.ts:36` — (failing-input, degraded) Result corrections overwrite the badge glyph instead of its label.
   - Scenario: Open All jobs with a paused job having no known run and incomplete coverage. The result badge has a decorative glyph before its 'Paused' label. The new walker replaces that first text node with 'Paused, no run known', leaving the actual label unchanged. Likewise, a lower-bound failure count leaves the announced label as 'Failed 3 times in a row'. Update the label node so the corrected wording is accessible and the glyph remains intact.
   - Class: correctness-in-normal-use (basis: The result renderer uses badge(), which supplies a textual GLYPH icon alongside the label. reword selects the first nonblank text node without excluding the decorative icon. The added tests inspect combined textContent, so wording placed in the icon satisfies them without correcting the label.)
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
