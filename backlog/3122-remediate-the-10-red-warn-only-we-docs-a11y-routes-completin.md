---
bornAs: xuy000v
kind: story
size: 5
parent: "777"
status: open
scope: ["we:tests/a11y/sitemap-routes.ts", "we:src/", "we:demos/playground.css", "we:demos/validator-resolution-demo.css", "we:demos/validity-merge-demo.css"]
scopeRationale: "The fix files are unknown until each of the 10 routes is triaged to root cause — mirrors #2376's shape (3 routes touched a layout front-matter key, a CSS theme file, and 25 unrelated data files depending on cause). we:src/ is a placeholder for whatever templates/CSS/data files the 10 routes' violations trace back to; narrow this once triage is done."
dateOpened: "2026-08-15"
tags: [dogfood, a11y, ratchet]
---

# Remediate the 10 red warn-only WE-docs a11y routes, completing the #867 ratchet drain

Ten of the 43 scope-C-derived a11y routes are still red, blocking the #867 Fork-2 enforce-by-default
flip (#2379). Fix each at root cause and promote all 10 into `ENFORCED_ROUTES`.

Measured 2026-08-15 via a live scope-C run against the running WE-docs origin (`:8080`): `/assets/visual-diff-surface-demo/` (color-contrast, html-has-lang, scrollable-region-focusable), `/backlog/001-resource-specs-and-plans/` (color-contrast, list, listitem), `/blocks/action-button/` (color-contrast), `/capabilities/adapters/base-select/` (select-name), `/cases/accordion/01-standard/` (document-title, html-has-lang), `/compat/` (color-contrast), `/demos/analytics-conformance-demo/` (color-contrast), `/module-resolution/` (document-title, html-has-lang), `/plugs/customattribute/` (color-contrast), `/semantics/` (select-name).

These are the same 10 routes the `we:tests/a11y/sitemap-routes.ts:34-37` comment named stale as of the 2026-07-28 `#2378` promotion pass — zero further remediation/promotion has landed since (`git log` shows no commits to that file since `#2378`). Fix each at root cause (mirror `#2376`/`#2377`'s per-route approach — both fixed the real markup/CSS defect, never suppressed the check), re-measure green, then append all 10 to `ENFORCED_ROUTES` (`we:tests/a11y/sitemap-routes.ts`) so the derived set fully equals the enforced set.

This is the genuine blocker on `#2379` (the Fork-2 enforce-by-default flip): `#2379`'s own precondition ("once `ENFORCED_ROUTES` equals the derived set and the lane is green") does not hold yet, and no open item was driving it there before this one was filed. Landing this item will make the self-announcing drain-trigger test (`we:tests/a11y/rendered-site-a11y.spec.ts:83-99`) FAIL by design ("drain complete — execute the #867 flip") — that is the intended signal, not a regression; `#2379` should land immediately after to clear it, ideally the same session/batch.

## Source repairs, 2026-12-24 (not yet measured)

The causes were found by reading the sources; no site was built or measured. The routes are therefore **not** yet in `ENFORCED_ROUTES`, and this card stays open.

- Repaired in this repo: the visual-diff demo (language, keyboard reach, contrast), the two pages with no layout (`we:src/module-resolution.md`, `we:src/cases/`), and the contrast causes behind `/blocks/action-button/`, `/compat/`, `/plugs/customattribute/` and `/backlog/001-resource-specs-and-plans/`. For `/demos/analytics-conformance-demo/` the cause is the white "Open Demo" link in `we:src/demo-pages.njk`, not the demo's own style sheet (which was repaired too, for the separate `.html` demo pages).
- Expected to be fixed already by Frontier UI commit `03d455e` (escaped tags in card bodies came out as real tags): `list` and `listitem` on `/backlog/001-resource-specs-and-plans/`, and `select-name` on `/capabilities/adapters/base-select/` and `/semantics/`. This is read from the code, not measured.
- Still to do: run the browser test `we:tests/a11y/rendered-site-a11y.spec.ts` with `A11Y_ENFORCE=1` (`npm run test:a11y`), with a current Frontier UI beside the repo, then promote the green routes.

## Still missing (checked 2026-12-25)

Fixes merged (web-everything PR 7973, 7978, 8020; measured green). Missing: the ten routes are not in ENFORCED_ROUTES, we:tests/a11y/sitemap-routes.ts:39-77

## Ready to start (2026-12-25)

- Gets: a later change cannot quietly break accessibility on these pages.
- Files: we:tests/a11y/sitemap-routes.ts (add the ten routes, and any other green route not yet listed, to ENFORCED_ROUTES).
- Test: the accessibility run in we:tests/a11y with A11Y_ENFORCE=1 against a current site, all pages green.
- Waits for: nothing. It makes the "drain complete" test fail on purpose, so ship it together with 2379.
