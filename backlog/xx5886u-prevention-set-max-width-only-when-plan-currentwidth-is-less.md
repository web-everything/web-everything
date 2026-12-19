---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:blocks/breadcrumb/BreadcrumbElement.ts", "we:blocks/breadcrumb/Breadcrumb.ts", "we:blocks/breadcrumb/__tests__/BreadcrumbElement.test.mjs", "we:blocks/breadcrumb/__tests__/Breadcrumb.test.mjs"]
dateOpened: "2026-12-19"
tags: []
---

# Prevention — Set max-width only when plan.currentWidth is less than the measured natural width, and re-measure on docum… (from frontier-ui/frontierui#65 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:blocks/breadcrumb/BreadcrumbElement.ts:71` — Set `max-width` only when `plan.currentWidth` is less than the measured natural width, and re-measure on `document.fonts.ready` or observe the list as well as the host. Add a tier-1 assertion that the fitting state leaves `maxWidth === ''`, and a DZ-SHELL-HARDEN real-browser case that swaps in a wider font after mount.
2. `we:blocks/breadcrumb/BreadcrumbElement.ts:104` — After collapsing, if moreRow is hidden, focus the first visible label (or the nav) instead of the button. Add a test helper or lint rule that asserts the focus target is not inside a `[hidden]` ancestor after every focus move, and cover this in the DZ-SHELL-HARDEN real-browser suite.
3. `we:blocks/breadcrumb/Breadcrumb.ts:27` — Add 'JAVASCRIPT:alert(1)', ' javascript:alert(1)' and '\u0001javascript:alert(1)' to the unsafe-destination it.each in we:blocks/__tests__/unit/breadcrumb/breadcrumb.test.ts. Longer term: put URL-scheme sanitisation in one shared helper with a shared adversarial corpus of inputs, and add a check:standards rule that flags any new isSafeHref-style scheme regex outside that helper.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#65@d3654a67bb176447eabce036fb2281b28f2caa2d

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
