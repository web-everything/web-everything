---
bornAs: xaj0sir
kind: story
size: 3
status: open
scope: ["we:src/_includes/block-descriptions/router-example/route-view.mjs", "we:tests/interaction/fixtures/change-in-place.mjs", "we:tests/interaction/router-example.spec.ts", "we:playwright.config.ts"]
dateOpened: "2026-12-26"
tags: ["testing"]
---

# Router example: run its browser tests in WebKit, and settle two moves of the view

Three small points about the example of the Router page, we:src/_includes/block-descriptions/router-example/route-view.mjs, and the page of its browser tests, we:tests/interaction/fixtures/change-in-place.mjs. No page meets them today. (a) When this card was written, the tests of the example ran in Chromium only. Now we:playwright.config.ts has a WebKit project, `interaction-webkit`, switched on by `WE_WEBKIT=1`. It runs the tests on how the end of a reload is told apart when the account changes in place. (b) If the view is moved during a step back and that step then fails, `#stay()` does not run, and the page shown is not put back in its place. (c) A page without a guard and a loader is drawn twice, with two `route-change`, if the view is moved at `currententrychange`. Source: review of web-everything#8084.

A known gap in WebKit 26.0: after `navigation.navigate()` to an answer without a document (204), the browser runs no timer of the page any more. So when such a step overtakes the reload, the time limit never comes and no new document is loaded. After a link or `location.href` it does. The test for this step is skipped in WebKit 26.0 alone and names the reason, so a newer WebKit runs it by itself.

## Acceptance

- [A1] **Executable**: we:tests/interaction/router-example.spec.ts runs in WebKit too, in a project of its own in we:playwright.config.ts (`interaction-webkit`). After a reload that is stopped, a whole new document is loaded; after one that a newer step overtakes, that step goes on in the same document. Planned tests, as they are for Chromium: "5. a whole new document is loaded when the reload is stopped by a listener", "5. a whole new document is loaded when the reload is stopped by the browser" and "5. a newer step that overtakes the reload goes on in the same document, and its page is shown".
- [A6] **Executable**: a step back fails after the view was moved during it: the page shown is in its old place. Planned test: "a failed Back after the view was moved leaves the old page in its place".
- [A7] **Executable**: the view is moved at `currententrychange` on the way to a page without a guard and a loader: that page is drawn once, with one `route-change`. Planned test: "moving at currententrychange draws a page without guard and loader once".

## Non-goals

- [N1] Changing the limit of 20, or what a refusal does elsewhere.

## Edge cases this change must handle

1. **Untrusted text**: n/a: fixed test pages.
2. **Truncated reads**: n/a: none.
3. **Shared state files**: n/a: none.
4. **Fail closed**: an end of the reload that cannot be told apart leaves nothing of the earlier account on the screen. Planned test, in WebKit: "5. a whole new document is loaded when a step to another document overtakes the reload and brings none"; it is there for Chromium.
5. **Identity scoping**: a change of language alone keeps the old content until the new is drawn, as now. Planned test, in WebKit: "at a change of language alone the old content stays until the new is drawn, and a loader that fails loads no new document"; it is there for Chromium.
6. **State over time**: a newer step during the reload, a second change before the first has ended, and a router that is taken out meanwhile. Planned tests, in WebKit: "5. a newer step that overtakes the reload goes on in the same document, and its page is shown", "1. a draft is saved once, for the account whose content is drawn, and again only when new content is drawn" and "3. a router that is taken out during the change does not hold it up; put back later, it shows only what is new"; they are there for Chromium.
7. **Who wrote it**: n/a: none.
