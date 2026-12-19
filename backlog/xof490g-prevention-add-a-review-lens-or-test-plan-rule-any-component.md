---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:blocks/app-shell/AppShell.ts", "we:blocks/__tests__/unit/app-shell/responsive.test.ts", "we:blocks/app-shell/__tests__/AppShell.test.mjs"]
dateOpened: "2026-12-19"
tags: []
---

# Prevention — Add a review-lens or test-plan rule: any component that re-renders focusable children on observed mutation… (from frontier-ui/frontierui#63 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:blocks/app-shell/AppShell.ts:249` — Add a review-lens or test-plan rule: any component that re-renders focusable children on observed mutations needs a test asserting document.activeElement survives the re-render.
2. `we:blocks/app-shell/AppShell.ts:209` — Add a Playwright e2e test for middle-click and ctrl-click on the compact bar. Alternatively, call preventDefault() on the original only when the forwarded event was prevented.
3. `we:blocks/__tests__/unit/app-shell/responsive.test.ts:1` — Add spy-based teardown assertions and an optional mutation-testing stage, scoped to changed files, in check:standards.
4. `we:blocks/app-shell/AppShell.ts:207` — Add an automated browser test for target and download outcomes through compact links.
5. `we:blocks/app-shell/AppShell.ts` — Add a required browser test asserting the resulting navigation, new browsing context, and download for compact activation.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#63@3e0f74062601f2bb9e084f998b979da86faafe25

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
