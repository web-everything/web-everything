---
bornAs: xaj0sir
kind: story
size: 3
status: open
scope: ["we:src/_includes/block-descriptions/router-example/route-view.mjs", "we:src/_includes/block-descriptions/router.njk", "we:tests/interaction/fixtures/change-in-place.mjs", "we:tests/interaction/router-example.spec.ts"]
dateOpened: "2026-12-26"
tags: ["testing"]
---

# Router example: tell a stopped reload from an overtaken one, and settle its rare cases

Six small points about the example of the Router page, we:src/_includes/block-descriptions/router-example/route-view.mjs, and the page of its browser tests, we:tests/interaction/fixtures/change-in-place.mjs (both arrive with web-everything#8084). No page meets them today. (a) In `changeInPlace()` the listener to `navigateerror` takes every `AbortError` for a newer step that goes on. A reload that is stopped, by the person or by another listener, gives the same error, and the routers stay hidden. How to tell the two apart has to be tried in real browsers. (b) A page that moves the router at every `route-change` makes it draw again each time, without end: each drawn page starts a new count. (c) More than 20 moves while the page shown is still reloading end in an empty view, since a refusal of the address shown clears it. (d) If the view is moved during a step back and that step then fails, `#stay()` does not run, and the page shown is not put back in its place. (e) A page without a guard and a loader is drawn twice, with two `route-change`, if the view is moved at `currententrychange`. (f) In `changeInPlace()` a second change before the new page is drawn calls `saveDraft()` again, while the old content is only hidden and `current` names the account in between. Source: review of web-everything#8084.

## Acceptance

- [A1] **Executable**: browser tests in we:tests/interaction/router-example.spec.ts, in Chromium and in WebKit: after a reload that is stopped, a whole new document is loaded; after one that a newer step overtakes, that step goes on in the same document. Planned tests: "a stopped account reload loads a new document" and "an overtaken account reload goes on in the same document".
- [A2] Step 5 of "Changing in Place" in we:src/_includes/block-descriptions/router.njk says "fails, is stopped or is refused". No test: a change of wording, checked by reading.
- [A3] **Executable**: a page that moves the router at every `route-change` comes to rest, and the error is reported. Or the Router page says that a listener to `route-change` does not move the router. Planned test: "moving the router at every route-change comes to rest and is reported"; none if the page rules it out instead.
- [A4] **Executable**: after more than 20 moves during a reload, the page shown stays. Or the Router page names the empty view as the end of it. Planned test: "more than 20 moves during a reload keep the page shown"; none if the page names the empty view instead.
- [A6] **Executable**: a step back fails after the view was moved during it: the page shown is in its old place. Planned test: "a failed Back after the view was moved leaves the old page in its place".
- [A7] **Executable**: the view is moved at `currententrychange` on the way to a page without a guard and a loader: that page is drawn once, with one `route-change`. Planned test: "moving at currententrychange draws a page without guard and loader once".
- [A8] **Executable**: two changes in place, one right after the other: one draft is saved, for the account that wrote it. Step 1 of "Changing in Place" says that the draft is saved once, at the first change. Planned test: "two changes in place save one draft, for the account that wrote it".

## Non-goals

- [N1] Changing the limit of 20, or what a refusal does elsewhere.

## Edge cases this change must handle

1. **Untrusted text**: n/a: fixed test pages.
2. **Truncated reads**: n/a: none.
3. **Shared state files**: n/a: none.
4. **Fail closed**: an end of the reload that cannot be told apart leaves nothing of the earlier account on the screen.
5. **Identity scoping**: a change of language alone keeps the old content until the new is drawn, as now.
6. **State over time**: a newer step during the reload, a second change before the first has ended, and a router that is taken out meanwhile.
7. **Who wrote it**: n/a: none.
