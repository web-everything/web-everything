---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/css/style.css"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add or identify a named browser test in the accessibility gate that disables Frontier UI loading… (from web-everything/web-everything#7978 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/css/style.css:1922` — Add or identify a named browser test in the accessibility gate that disables Frontier UI loading and asserts sufficient contrast for rendered code tokens against their effective background.
2. `we:src/css/style.css:1922` — Add `/blocks/action-button/` to ENFORCED_ROUTES in we:tests/a11y/sitemap-routes.ts now that it measures green, and run that lane with the Frontier UI server absent. Open card 3122 already covers the promotion, but no gate exists today.
3. `we:src/css/style.css:1922` — Add a named fallback contrast regression test to the enforced accessibility gate, explicitly running without Frontier UI.
4. `we:src/css/style.css:1922` — Identify or add a named accessibility-gate test that checks fallback code contrast with Frontier UI unavailable and fails when the removed light background is restored.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7978@f644e1fdbd66104ad5cd6d3074aaa7dd2c759543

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
