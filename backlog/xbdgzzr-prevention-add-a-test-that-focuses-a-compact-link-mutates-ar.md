---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:blocks/app-shell/AppShell.ts", "we:blocks/app-shell/AppShellElement.ts", "we:blocks/__tests__/unit/app-shell/responsive.test.ts", "we:demos/app-shell-demo.html", "we:blocks/app-shell/__tests__/AppShell.test.mjs", "we:blocks/app-shell/__tests__/AppShellElement.test.mjs"]
dateOpened: "2026-12-19"
tags: []
---

# Prevention — Add a test that focuses a compact link, mutates aria-current on config.nav, and asserts document.activeEle… (from frontier-ui/frontierui#63 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:blocks/app-shell/AppShell.ts:211` — Add a test that focuses a compact link, mutates aria-current on config.nav, and asserts document.activeElement still resolves to the matching link. A lint rule is not feasible.
2. `we:blocks/app-shell/AppShell.ts:190` — Guard on layout.isConnected and re-run update on connect. Treat 'no links' as 'no compact bar'. Add tests for the detached mount and for responsiveNav without nav.
3. `we:blocks/app-shell/AppShellElement.ts:26` — Skip the attribute-triggered build until the first connectedCallback has run, or compare old and new values. Add an element test for slotMain together with responsive-nav.
4. `we:blocks/__tests__/unit/app-shell/responsive.test.ts:1` — Add a wide-band test with navInHeader:true that asserts the nav sits in .fui-app-shell__nav and not in the header.
5. `we:blocks/__tests__/unit/app-shell/responsive.test.ts:38` — Add a deterministic test that omits measureNavLink, stubs getBoundingClientRect, and asserts that positive versus zero dimensions change compact-nav visibility.
6. `we:demos/app-shell-demo.html:34` — Add a deterministic browser layout test with a controlled bottom inset that asserts both compact-bar padding and sufficient content clearance.
7. `we:blocks/app-shell/AppShell.ts` — Add a regression test comparing target and download behavior across side and compact presentations, and run it in the required test gate.
8. `we:blocks/__tests__/unit/app-shell/responsive.test.ts` — Require a default-path regression test that omits measureNavLink, stubs getBoundingClientRect, and asserts the resulting navigation visibility.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#63@024eab30f29b2dbae5b0e5db88b8021d46b5304b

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
