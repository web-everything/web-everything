---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:blocks/app-shell/AppShell.ts", "we:blocks/app-shell/__tests__/AppShell.test.mjs"]
dateOpened: "2026-12-19"
tags: []
---

# Prevention — In the teardown test, spy on window.addEventListener/removeEventListener and assert that each add of 'resi… (from frontier-ui/frontierui#63 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:blocks/app-shell/AppShell.ts:267` — In the teardown test, spy on window.addEventListener/removeEventListener and assert that each add of 'resize' has a matching remove after teardown. A general version is a shared test helper that checks every add has a remove after teardown, for any block that returns a teardown.
2. `we:blocks/app-shell/AppShell.ts:215` — Add a real-browser check for compact-nav activation, covering middle-click and modifier-click opening a tab, to the planned DZ-SHELL-HARDEN real-browser suite. As a lint-style guard, have check:standards flag preventDefault() on a trusted event followed by re-dispatching the same event type, unless a browser test sits next to it.
3. `we:blocks/app-shell/AppShell.ts` — Add browser integration tests asserting actual target navigation and download outcomes for compact activation, and run them in CI.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#63@56894f2b048f85ae3de2a3a0b9d1dbfc1b06c38f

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
