---
kind: story
size: 2
status: open
scope: ["we:blocks/sectioned-nav/SectionedNav.ts"]
dateOpened: "2026-12-19"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from frontier-ui/frontierui#62 (head 85f84d6fb)

Filed mechanically by the red-team gate: the post-accept red team on frontier-ui/frontierui#62 (reviewed head `85f84d6fb618a2fe984f13dc729ff167379cda86`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:blocks/sectioned-nav/SectionedNav.ts:107` — (failing-input, degraded) Compact navigation intercepts the browser's Alt+Left Back shortcut.
   - Scenario: Focus A in a compact nav containing A, B and C, then press Alt+ArrowLeft on a browser using that combination for Back. The handler ignores altKey, cancels the default action and wraps focus to C. Modified arrow shortcuts should retain their browser behavior instead of triggering roving navigation.
   - Class: live-reproduced (basis: An in-memory happy-dom probe dispatched a cancelable ArrowLeft keydown with altKey true and confirmed defaultPrevented became true and focus moved from A to C.)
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
