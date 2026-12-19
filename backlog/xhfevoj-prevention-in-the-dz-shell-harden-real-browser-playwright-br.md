---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:blocks/breadcrumb/BreadcrumbElement.ts", "we:blocks/__tests__/unit/breadcrumb/breadcrumb.test.ts", "we:blocks/breadcrumb/Breadcrumb.ts", "we:blocks/breadcrumb/breadcrumb.css", "we:tools/blocks-loader/__tests__/blocks-loader.test.mjs", "we:blocks/breadcrumb/__tests__/BreadcrumbElement.test.mjs", "we:blocks/breadcrumb/__tests__/Breadcrumb.test.mjs"]
dateOpened: "2026-12-19"
tags: []
---

# Prevention — In the DZ-SHELL-HARDEN real-browser (Playwright) breadcrumb test, add a case: expand, widen the container,… (from frontier-ui/frontierui#65 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:blocks/breadcrumb/BreadcrumbElement.ts:104` — In the DZ-SHELL-HARDEN real-browser (Playwright) breadcrumb test, add a case: expand, widen the container, collapse, and assert that document.activeElement is a visible element inside the nav. Alternatively, make the collapse path focus the first visible focusable element when moreRow is hidden.
2. `we:blocks/__tests__/unit/breadcrumb/breadcrumb.test.ts:121` — Add a widening case to the expanded-resize test: after resize(80), call resize(240) and assert the button row is not hidden and aria-expanded is still 'true'. More generally, add a review-lens rule that each resize-stability guarantee is tested with both narrowing and widening.
3. `we:blocks/breadcrumb/Breadcrumb.ts:25` — Write one shared URL-sanitizer test table that every href-accepting block must import and run. It would cover mixed case, a leading space, leading C0 controls, an embedded tab or newline, entity-looking text, and protocol-relative URLs. Add a check:standards rule that flags any new `isSafeHref`-style function whose test file does not import that table.
4. `we:blocks/breadcrumb/BreadcrumbElement.ts:110` — Add a deterministic custom-tag registration test that constructs and mounts the registered element.
5. `we:blocks/breadcrumb/Breadcrumb.ts:8` — Add a browser test with an oversized parent that asserts horizontal overflow and successful movement of the scroll position.
6. `we:blocks/breadcrumb/breadcrumb.css:2` — Add a browser test gate exercising custom-tag registration and asserting host width and visible crumbs at a known container width.
7. `we:blocks/__tests__/unit/breadcrumb/breadcrumb.test.ts:165` — Add a browser test gate that mounts an oversized parent in a constrained container, asserts horizontal overflow, and verifies that changing scrollLeft reveals its remaining content.
8. `we:blocks/breadcrumb/BreadcrumbElement.ts:58` — Add an integration test that mounts we-breadcrumb under a CustomAttributeRegistry with `registerNavigation` applied and `upgrade(document)` called, then asserts aria-expanded matches the expanded state after click and Escape. Add a check:standards or lint rule that flags a block which both calls `new <Behavior>(...).attach(el)` and sets that behavior's registered attribute name on the same element.
9. `we:blocks/breadcrumb/BreadcrumbElement.ts:79` — Only set max-width when the plan actually overflows (currentWidth < natural width), or also observe the label nodes / listen for `document.fonts` loadingdone. Add a unit test asserting style.maxWidth === '' when the trail fits.
10. `we:tools/blocks-loader/__tests__/blocks-loader.test.mjs:57` — Change the live-catalog test to a subset check: every pre-split snapshot id still exists in src/_data/blocks unless it is on an explicit removal allowlist. Add a review lens that rejects tests whose expected value is computed by repeating the logic under test.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#65@0937bd378edc39ca367342da44aa1557c45180b9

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
