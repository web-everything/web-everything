---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/status-line.fixture.ts"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [coverage-or-style, theoretical-race] from web-everything/web-everything#8226 (head b5596e310)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8226 (reviewed head `b5596e310f56d4959aec2811f70954e2db500fdf`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/status-line.fixture.ts` — (failing-input, degraded) The reference model treats false boolean properties as enabled.
   - Scenario: Render a line with attributes.text='Paused' and properties.sayFirst=false, then pass 500 ms. runVector announces 'Paused'; it should announce nothing. Likewise, attributes.text='' with properties.keepRoom=false returns takesRoom=[true], which should be [false]. connect copies false into the attribute map, and has treats it as present.
   - Class: coverage-or-style (basis: Reproduced by executing the model with type annotations erased in memory. The same execution matched all 109 shipped vectors. Correcting false handling also passed all 109, demonstrating missing negative boolean coverage. No browser implementation was exercised.)
   - Claude's re-check: demonstrated break
2. `we:conformance-vectors/__tests__/status-line.fixture.ts` — (edge-case, degraded) The modal cases miss announcements already queued when a modal opens.
   - Scenario: Render an outside line with text='Paused', shared='none', and dialog=true. Change its text to 'Saving', immediately open the modal, then pass 500 ms and read said/unheard. The model returns 'Saving' in both lists: its warming fallback region flushes behind the modal. LS-9 requires said=[] while the modal is open, followed by 'Saving' after it closes. Existing modal cases open the dialog before changing the text.
   - Class: coverage-or-style (basis: Observed in the new logic model through a read-only, in-memory execution that also matched all 109 shipped vectors. This demonstrates a missing transition case and incorrect reference-model behavior; it does not establish a browser implementation failure.)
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
