---
bornAs: xaj0sir
kind: story
size: 3
status: open
scope: ["we:src/_includes/block-descriptions/router-example/route-view.mjs", "we:src/_includes/block-descriptions/router.njk", "we:tests/interaction/fixtures/change-in-place.mjs", "we:tests/interaction/router-example.spec.ts"]
dateOpened: "2026-12-26"
tags: ["testing"]
---

# Router example: tell a stopped reload from an overtaken one, and bound two rare moves

Six small points about the example of the Router page, we:src/_includes/block-descriptions/router-example/route-view.mjs, and the page of its browser tests, we:tests/interaction/fixtures/change-in-place.mjs (both arrive with web-everything#8084). No page meets them today. (a) In `changeInPlace()` the listener to `navigateerror` takes every `AbortError` for a newer step that goes on. A reload that is stopped, by the person or by another listener, gives the same error, and the routers stay hidden. How to tell the two apart has to be tried in real browsers. (b) A page that moves the router at every `route-change` makes it draw again each time, without end: each drawn page starts a new count. (c) More than 20 moves while the page shown is still reloading end in an empty view, since a refusal of the address shown clears it. (d) If a component navigates, or takes the view out, while a page with a loader's error is drawn, `route-error` is not sent for it. (e) If the view is moved during a step back and that step then fails, `#stay()` does not run, and the page shown is not put back in its place. (f) A page without a guard and a loader is drawn twice, with two `route-change`, if the view is moved at `currententrychange`. Source: review of web-everything#8084.

## Acceptance

- [A1] **Executable**: browser tests in we:tests/interaction/router-example.spec.ts, in Chromium and in WebKit: after a reload that is stopped, a whole new document is loaded; after one that a newer step overtakes, that step goes on in the same document.
- [A2] Step 5 of "Changing in Place" in we:src/_includes/block-descriptions/router.njk says "fails, is stopped or is refused".
- [A3] **Executable**: a page that moves the router at every `route-change` comes to rest, and the error is reported. Or the Router page says that a listener to `route-change` does not move the router.
- [A4] **Executable**: after more than 20 moves during a reload, the page shown stays. Or the Router page names the empty view as the end of it.
- [A5] **Executable**: a component navigates, or takes the view out, while a page with a loader's error is drawn: `route-error` is sent for that error, once.
- [A6] **Executable**: a step back fails after the view was moved during it: the page shown is in its old place.
- [A7] **Executable**: the view is moved at `currententrychange` on the way to a page without a guard and a loader: that page is drawn once, with one `route-change`.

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
