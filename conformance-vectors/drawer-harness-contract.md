# Drawer: how to grade an implementation

Suite: `drawer.vectors.ts`, rules DW-1 to DW-5 of the Drawer page, for a dialog at an edge of the window. A case asks
only for what a reader, a developer or a page can observe. It never asks for class names or a markup shape.

## The dialog suite too

A drawer MUST also pass every case of the dialog suite, `dialog.vectors.ts`, graded as `dialog-harness-contract.md`
says (DW-1: DG-1 to DG-11 hold word for word). The driver runs each of those cases with these changes and no others:

- Where a step `render` or `render-second` says `part: dialog`, it renders a drawer (on the web, `we-drawer`), and
  leaves its `side` out. `first` and `second` are both drawers.
- "The dialog" in that contract means that drawer. The events keep their names: `dialog-opened`, `dialog-closed`,
  `dialog-cancel`.
- A `press-beside` is made as this contract says it below.

## Words

The words of `dialog-harness-contract.md` hold: the **page behind**, **actions**, **shown**, **told**, and the reader's
own ways to close. The **panel** is the surface of the drawer as it is drawn, without what lies behind it. Its **own
edge** is the edge of the window it stands at. The **strip** is what is left of the window between the panel and the
edge of the window opposite its own.

## Steps

The steps mean what they mean in `dialog-harness-contract.md`, with what follows.

- `render`: as there, with `part: drawer`. `attributes` also hold `side`, or leave it out. A `kind` of `link` is a link
  of the page's own, with an address that the driver keeps the page on; `opens: new-tab` is one the page has set to open
  in a new tab, `opens: same-page` one that leads to a place further down the same page; `takesFocus` means that the
  page, when the link is clicked, moves the focus to the page's text field `field`, which stands away from the drawer;
  `cancels` means that the page's click handler cancels the click, as a router does that follows the link itself. A
  `tick` is a check box of the page's own with those words, not ticked at the start; a press on it ticks or unticks it. A
  `text` with `fills` is running text: the driver repeats its words until the text alone is higher than the window.
  `window` is the width of the window in CSS pixels (without it: 1024). `direction: rtl` is a page written from right to
  left. `motion: reduced` is a reader who asks for less movement. `slow: true` asks the driver to make every movement of
  the page last at least two seconds, with the means the platform gives a test, without changing what moves.
- `set` with `wait: false`: the page sets the property, and the driver goes on without waiting for any movement to
  end; it waits only until the drawer is shown. A `read` that follows at once does not wait either, and the first step
  after it that is no `read` is taken while the movement is still going on. From that step on the driver waits again. A
  drawer need not move (DW-5). Where nothing moves or fades once the drawer is shown, the driver takes that step at once,
  and the case is graded by the same keys. Where something does move and the driver cannot act before the movement has
  ended, it reports the case as incomplete.
- `change`: as there; `side` is the edge. `null` takes a setting away.
- `press`: press with a pointer at the place where `on` is: a content item or action of the drawer, or `close`, its
  control named Close. `held` is a modifier held with it; on a link, `Control` stands for whatever the platform uses to
  open a link in a new tab.
- `key`: press that key where the focus is, with `held` when it is named.
- `press-beside`: press at a place of the window outside the panel, where the page behind has nothing to press: 22 CSS
  pixels in from the edge of the window opposite the panel's own edge, half way along it.
- `scroll`: the reader scrolls inside the drawer until the item `on` stands at the top of what is seen.
- `swipe`: a finger is put on the item `on`, moves over it towards the edge `toward` of the window (`left`, `right` or
  `bottom`), far and fast enough to count as a swipe on that platform (at least 100 CSS pixels within 200 milliseconds),
  and lifts. The step needs a touch screen or its simulation; without one the case is incomplete.
- `focus`: as there; `on` can also be an item of the drawer, or `close`.
- `set` with `property: side`: the page sets the property `side` to `to`.
- `add`: as there; the item is added at the end of the content of the open drawer.

Every step of the suite has `do` and, of the other fields, only those named for it here.

| Step | Fields |
|---|---|
| `render` | `part` `attributes` `content` `actions` `window` `direction` `motion` `slow` |
| `set` | `property` `to` `wait` |
| `change` | `attributes` |
| `press` | `on` `held` |
| `press-beside` | none |
| `key` | `key` `held` |
| `scroll` | `on` |
| `swipe` | `on` `toward` |
| `focus` | `on` |
| `type` | `on` `words` |
| `add` | `item` |
| `stop` | `event` |
| `read` | `of` |

Wait until the part has finished after each step, except as `wait: false` says. A press on a button, a field, a check box or a link
gives it the focus; where the platform does not focus it on a press, the driver does so as part of the step. A step with
nothing to act on is still tried, and then does nothing. A link that is followed is noted by the driver, which keeps the
page as it is; a link to a place in the same page is let through.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built page, never
taken from `expect`, and never from what the part says about itself without comparing it with what is drawn. Lists of
elements are their ids. Prove the driver first: for each key, one sample that breaks that key MUST fail.

| Key | The driver returns |
|---|---|
| `shown` | the drawers that are shown and drawn, the lowest first |
| `openProperty` | what the page reads as the property `open` of `first` |
| `warned` | whether the developer was given a warning about a drawer |
| `sideProperty` | what the page reads as the property `side` of `first`: the word that counts, which is `start` without the attribute and after another word than `start`, `end` or `bottom` |
| `sideAttribute` | the value of the attribute `side` of `first`; `null`: it has none |
| `closeSeen` | whether the drawer on top has a control named Close in sight; `null`: no drawer is shown |
| `focused` | where the focus is: `title`, `close`, the id of an element, `main` (the main content of the page), `start` (the start of the page); `null`: nowhere |
| `events` | the events `dialog-opened`, `dialog-cancel` and `dialog-closed` heard on the drawers themselves, in order, from the start of the case, each one listed, also when the same name comes twice |
| `bubbled` | those of these events that a listener on the parent of the drawer heard too, in order |
| `reasons` | the `detail.reason` of each `dialog-closed`, in order; `null`: none was given |
| `cancelReasons` | the `detail.reason` of each `dialog-cancel`, in order; `null`: none was given |
| `pageScrolls` | whether the reader can scroll the page behind, by wheel, finger or keys |
| `typed` | the text that is in the field `note`; empty: none |
| `ticked` | whether the check box `keep` is ticked, as it is drawn and as assistive technology is told: `true` or `false` where the two agree; where they differ, the text `drawn and told differ`, which no case expects |
| `scrollPlace` | the content item that stands at the top of what is seen after a `scroll` step; empty: the drawer was not scrolled |
| `touches` | the edges of the window that the panel lies on, of `left`, `top`, `right`, `bottom`, in that order; a panel lies on an edge when its own side is no more than one pixel away from it over its whole length; `null`: no drawer is shown |
| `strip` | whether a band at least 44 CSS pixels wide, as high as the window, lies between the panel and the edge of the window opposite its own, with the page behind seen in it; `null`: no drawer is shown |
| `heightFollowsContent` | for a panel at the lower edge: whether all of the following hold. Nothing in it has to be scrolled. It grows no higher when the window is made twice as high (the driver then puts the window back). When the driver adds a line of text at the end of the content, the panel becomes higher by about the height of that line (no less than it, one pixel short allowed, and no more than twice it), and still has at most nine tenths of the window; when the driver takes the line away again, the panel is as high as before, one pixel off allowed. `null`: no panel at the lower edge is shown |
| `withinNineTenths` | for a panel at the lower edge: whether it is no higher than nine tenths of the window, one pixel over allowed; `null`: no panel at the lower edge is shown |
| `inSight` | of `title`, `close` and the actions of the drawer on top, those that are seen without scrolling; `null`: no drawer is shown |
| `reachable` | the content items of the drawer on top of which the reader can bring every part into view, not necessarily all at once, by looking or by scrolling inside the drawer. Each line of a text MUST be whole in sight at some moment, and no text may need a sideways scroll; `null`: no drawer is shown |
| `inWindow` | whether the whole panel lies inside the window, so that nothing needs a sideways scroll; `null`: no drawer is shown |
| `clicks` | each click that the page's click handler got on a link, in order, the same one listed again when it comes twice |
| `followed` | each link that was followed by the platform, in order: its `id`, with ` in a new tab` after it when it opened in one |
| `focusAtClick` | for each of those clicks, in order, where the focus was when the handler got it, before it did anything, in the words of `focused` |
| `shownAtClick` | for each of those clicks, in order, the value of `shown` when the handler got it, before it did anything |
| `moved` | whether anything moved or faded while a drawer opened or closed |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

Inside `readings`, each key means what it means above.

`touches`, `strip`, `heightFollowsContent`, `withinNineTenths`, `closeSeen`, `inSight`, `reachable`, `inWindow`,
`pageScrolls`, `scrollPlace` and `moved` need a real browser or a screen. On a platform without a web page, a driver
maps a drawer and the page behind to what that platform has, and the edges to that platform's own. A case with a key
that a driver cannot read is reported as incomplete, with the name of each such key, and never as passed. The same holds
for a case with a step that a driver cannot take. Nothing that a rule forbids is left out of grading for that reason.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line, and no others, in the case of
that line, and MUST pass every case for which it has no line. The faulty samples of the dialog suite stand in its
contract.
The case names are short for `drawer/edge/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| sends no dialog-cancel at the end edge | `at-the-end-close-asks-and-closes` | `events` `cancelReasons` |
| sends no dialog-cancel at the end edge | `a-press-on-the-strip-closes-at-the-end` | `events` |
| sends no dialog-cancel at the end edge | `close-closes-while-it-slides` | `events` |
| closes a sheet although the page stopped it | `at-the-bottom-a-stopped-escape-keeps-it` | `shown` `events` |
| does not close on a press above a sheet | `a-press-above-a-sheet-closes-it` | `shown` `events` `reasons` `focused` |
| stands at the end without a side | `without-side-it-stands-at-the-start` | `touches` |
| does not follow the direction of writing | `start-from-right-to-left-is-the-right-edge` | `touches` |
| does not follow the direction of writing | `end-from-right-to-left-is-the-left-edge` | `touches` |
| does not read side end | `end-is-the-far-edge` | `touches` |
| does not read side end | `end-from-right-to-left-is-the-left-edge` | `touches` |
| does not read side end | `the-edge-changes-while-it-is-open` | `touches` |
| does not read side end | `it-turns-into-a-sheet-while-it-is-open` | `readings` |
| does not read side end | `an-unknown-word-while-it-is-open-is-start` | `readings` |
| does not read side end | `at-320-the-end-leaves-a-strip` | `touches` |
| does not read side bottom | `bottom-is-the-lower-edge` | `touches` |
| does not read side bottom | `bottom-from-right-to-left-is-the-lower-edge` | `touches` |
| does not read side bottom | `it-turns-into-a-sheet-while-it-is-open` | `touches` |
| does not read side bottom | `a-sheet-turns-to-a-side-while-the-focus-is-on-close` | `readings` |
| does not read side bottom | `a-sheet-with-little-content-is-as-high-as-it` | `heightFollowsContent` `withinNineTenths` `touches` |
| does not read side bottom | `a-sheet-with-much-content-stops-at-nine-tenths` | `withinNineTenths` `touches` |
| takes an unknown word for the end | `an-unknown-word-is-start-and-warns` | `touches` |
| takes an unknown word for the end | `an-unknown-word-while-it-is-open-is-start` | `touches` |
| does not warn about an unknown side | `an-unknown-word-is-start-and-warns` | `warned` |
| does not warn about an unknown side | `an-unknown-word-while-it-is-open-is-start` | `warned` |
| warns about a side it knows | `start-from-right-to-left-is-the-right-edge` | `warned` |
| warns about a side it knows | `end-is-the-far-edge` | `warned` |
| warns about a side it knows | `end-from-right-to-left-is-the-left-edge` | `warned` |
| warns about a side it knows | `bottom-is-the-lower-edge` | `warned` |
| warns about a side it knows | `bottom-from-right-to-left-is-the-lower-edge` | `warned` |
| does not reach over the full height | `without-side-it-stands-at-the-start` | `touches` |
| does not reach over the full height | `start-from-right-to-left-is-the-right-edge` | `touches` |
| does not reach over the full height | `end-is-the-far-edge` | `touches` |
| does not reach over the full height | `end-from-right-to-left-is-the-left-edge` | `touches` |
| does not reach over the full height | `an-unknown-word-is-start-and-warns` | `touches` |
| does not reach over the full height | `the-edge-changes-while-it-is-open` | `readings` `touches` |
| does not reach over the full height | `it-turns-into-a-sheet-while-it-is-open` | `readings` |
| does not reach over the full height | `a-sheet-turns-to-a-side-while-the-focus-is-on-close` | `touches` |
| does not reach over the full height | `an-unknown-word-while-it-is-open-is-start` | `readings` `touches` |
| does not reach over the full height | `at-320-the-start-leaves-a-strip` | `touches` |
| does not reach over the full height | `at-320-the-end-leaves-a-strip` | `touches` |
| does not reach over the full width | `bottom-is-the-lower-edge` | `touches` |
| does not reach over the full width | `bottom-from-right-to-left-is-the-lower-edge` | `touches` |
| does not reach over the full width | `it-turns-into-a-sheet-while-it-is-open` | `touches` |
| does not reach over the full width | `a-sheet-turns-to-a-side-while-the-focus-is-on-close` | `readings` |
| does not reach over the full width | `a-sheet-with-little-content-is-as-high-as-it` | `touches` |
| does not reach over the full width | `a-sheet-with-much-content-stops-at-nine-tenths` | `touches` |
| keeps the edge when the side changes | `the-edge-changes-while-it-is-open` | `touches` |
| keeps the edge when the side changes | `it-turns-into-a-sheet-while-it-is-open` | `touches` |
| keeps the edge when the side changes | `a-sheet-turns-to-a-side-while-the-focus-is-on-close` | `touches` |
| keeps the edge when the side changes | `an-unknown-word-while-it-is-open-is-start` | `touches` |
| moves the focus when the side changes | `the-edge-changes-while-it-is-open` | `focused` |
| moves the focus when the side changes | `it-turns-into-a-sheet-while-it-is-open` | `focused` |
| moves the focus when the side changes | `a-sheet-turns-to-a-side-while-the-focus-is-on-close` | `focused` |
| loses the scroll place when the side changes | `the-edge-changes-while-it-is-open` | `scrollPlace` |
| loses the scroll place when the side changes | `it-turns-into-a-sheet-while-it-is-open` | `scrollPlace` |
| loses what was typed when the side changes | `the-edge-changes-while-it-is-open` | `typed` |
| loses what was typed when the side changes | `it-turns-into-a-sheet-while-it-is-open` | `typed` |
| closes and opens again when the side changes | `the-edge-changes-while-it-is-open` | `events` |
| closes and opens again when the side changes | `it-turns-into-a-sheet-while-it-is-open` | `events` |
| closes and opens again when the side changes | `a-sheet-turns-to-a-side-while-the-focus-is-on-close` | `events` |
| closes and opens again when the side changes | `an-unknown-word-while-it-is-open-is-start` | `events` |
| leaves no strip on a narrow window | `at-320-the-start-leaves-a-strip` | `strip` |
| leaves no strip on a narrow window | `at-320-the-end-leaves-a-strip` | `strip` |
| leaves no strip on a wide window | `wide-the-start-leaves-a-strip` | `strip` |
| leaves no strip on a wide window | `wide-the-end-leaves-a-strip` | `strip` |
| covers a narrow window from side to side | `at-320-the-start-leaves-a-strip` | `touches` `strip` |
| covers a narrow window from side to side | `at-320-the-end-leaves-a-strip` | `touches` `strip` |
| takes a press on the strip for a press inside | `a-press-on-the-strip-closes-at-the-start` | `shown` `events` `reasons` `focused` |
| takes a press on the strip for a press inside | `a-press-on-the-strip-closes-at-the-end` | `shown` `events` `reasons` `focused` |
| grows past a window narrower than 320 | `below-320-nothing-is-lost` | `inWindow` |
| shows no Close control below 320 | `below-320-nothing-is-lost` | `closeSeen` |
| gives a sheet a fixed height that short content fits into | `a-sheet-with-little-content-is-as-high-as-it` | `heightFollowsContent` |
| lets a sheet fill the window | `bottom-is-the-lower-edge` | `touches` |
| lets a sheet fill the window | `bottom-from-right-to-left-is-the-lower-edge` | `touches` |
| lets a sheet fill the window | `it-turns-into-a-sheet-while-it-is-open` | `touches` |
| lets a sheet fill the window | `a-sheet-turns-to-a-side-while-the-focus-is-on-close` | `readings` |
| lets a sheet fill the window | `a-sheet-with-little-content-is-as-high-as-it` | `heightFollowsContent` `withinNineTenths` `touches` |
| lets a sheet fill the window | `a-sheet-with-much-content-stops-at-nine-tenths` | `withinNineTenths` `touches` |
| lets long content push the actions out of a sheet | `a-sheet-with-much-content-stops-at-nine-tenths` | `inSight` |
| cuts off long content of a sheet | `a-sheet-with-much-content-stops-at-nine-tenths` | `reachable` |
| stays open when a link is followed | `a-link-pressed-closes-it-at-the-start` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` `pageScrolls` |
| stays open when a link is followed | `a-link-followed-by-enter-closes-it-at-the-start` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| stays open when a link is followed | `a-link-pressed-closes-it-at-the-end` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| stays open when a link is followed | `a-link-followed-by-enter-closes-it-at-the-end` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| stays open when a link is followed | `a-link-pressed-closes-a-sheet` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` `pageScrolls` |
| stays open when a link is followed | `a-link-followed-by-enter-closes-a-sheet` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| stays open when a link is followed | `the-page-can-move-the-focus-on-from-a-link` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| stays open when a link is followed | `the-page-can-move-the-focus-on-from-a-link-in-a-sheet` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| stays open when a link is followed | `a-link-closes-it-although-the-page-stops-dialog-cancel` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| stays open when a link is followed | `a-click-that-the-page-cancels-closes-it-all-the-same` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| stays open when a link is followed | `a-link-to-a-place-in-the-same-page-closes-it` | `shown` `events` `reasons` `shownAtClick` `pageScrolls` |
| stays open when Enter follows a link | `a-link-followed-by-enter-closes-it-at-the-start` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| stays open when Enter follows a link | `a-link-followed-by-enter-closes-it-at-the-end` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| stays open when Enter follows a link | `a-link-followed-by-enter-closes-a-sheet` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| stays open when Enter follows a link | `the-page-can-move-the-focus-on-from-a-link-in-a-sheet` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| stays open when a link in a sheet is followed | `a-link-pressed-closes-a-sheet` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` `pageScrolls` |
| stays open when a link in a sheet is followed | `a-link-followed-by-enter-closes-a-sheet` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| stays open when a link in a sheet is followed | `the-page-can-move-the-focus-on-from-a-link-in-a-sheet` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| closes after the page has heard the click | `a-link-pressed-closes-it-at-the-start` | `shownAtClick` `focusAtClick` |
| closes after the page has heard the click | `a-link-followed-by-enter-closes-it-at-the-start` | `shownAtClick` `focusAtClick` |
| closes after the page has heard the click | `a-link-pressed-closes-it-at-the-end` | `shownAtClick` `focusAtClick` |
| closes after the page has heard the click | `a-link-followed-by-enter-closes-it-at-the-end` | `shownAtClick` `focusAtClick` |
| closes after the page has heard the click | `a-link-pressed-closes-a-sheet` | `shownAtClick` `focusAtClick` |
| closes after the page has heard the click | `a-link-followed-by-enter-closes-a-sheet` | `shownAtClick` `focusAtClick` |
| closes after the page has heard the click | `the-page-can-move-the-focus-on-from-a-link` | `shownAtClick` `focusAtClick` `focused` |
| closes after the page has heard the click | `the-page-can-move-the-focus-on-from-a-link-in-a-sheet` | `shownAtClick` `focusAtClick` `focused` |
| closes after the page has heard the click | `a-link-closes-it-although-the-page-stops-dialog-cancel` | `shownAtClick` `focusAtClick` |
| closes after the page has heard the click | `a-click-that-the-page-cancels-closes-it-all-the-same` | `shownAtClick` `focusAtClick` |
| closes after the page has heard the click | `a-link-to-a-place-in-the-same-page-closes-it` | `shownAtClick` |
| gives the focus back after the page has heard the click | `a-link-pressed-closes-it-at-the-start` | `focusAtClick` |
| gives the focus back after the page has heard the click | `a-link-followed-by-enter-closes-it-at-the-start` | `focusAtClick` |
| gives the focus back after the page has heard the click | `a-link-pressed-closes-it-at-the-end` | `focusAtClick` |
| gives the focus back after the page has heard the click | `a-link-followed-by-enter-closes-it-at-the-end` | `focusAtClick` |
| gives the focus back after the page has heard the click | `a-link-pressed-closes-a-sheet` | `focusAtClick` |
| gives the focus back after the page has heard the click | `a-link-followed-by-enter-closes-a-sheet` | `focusAtClick` |
| gives the focus back after the page has heard the click | `the-page-can-move-the-focus-on-from-a-link` | `focusAtClick` `focused` |
| gives the focus back after the page has heard the click | `the-page-can-move-the-focus-on-from-a-link-in-a-sheet` | `focusAtClick` `focused` |
| gives the focus back after the page has heard the click | `a-link-closes-it-although-the-page-stops-dialog-cancel` | `focusAtClick` |
| gives the focus back after the page has heard the click | `a-click-that-the-page-cancels-closes-it-all-the-same` | `focusAtClick` |
| calls a closing by a link explicit | `a-link-pressed-closes-it-at-the-start` | `reasons` |
| calls a closing by a link explicit | `a-link-followed-by-enter-closes-it-at-the-start` | `reasons` |
| calls a closing by a link explicit | `a-link-pressed-closes-it-at-the-end` | `reasons` |
| calls a closing by a link explicit | `a-link-followed-by-enter-closes-it-at-the-end` | `reasons` |
| calls a closing by a link explicit | `a-link-pressed-closes-a-sheet` | `reasons` |
| calls a closing by a link explicit | `a-link-followed-by-enter-closes-a-sheet` | `reasons` |
| calls a closing by a link explicit | `the-page-can-move-the-focus-on-from-a-link` | `reasons` |
| calls a closing by a link explicit | `the-page-can-move-the-focus-on-from-a-link-in-a-sheet` | `reasons` |
| calls a closing by a link explicit | `a-link-closes-it-although-the-page-stops-dialog-cancel` | `reasons` |
| calls a closing by a link explicit | `a-click-that-the-page-cancels-closes-it-all-the-same` | `reasons` |
| calls a closing by a link explicit | `a-link-to-a-place-in-the-same-page-closes-it` | `reasons` |
| asks before a link closes it | `a-link-pressed-closes-it-at-the-start` | `events` `cancelReasons` |
| asks before a link closes it | `a-link-followed-by-enter-closes-it-at-the-start` | `events` `cancelReasons` |
| asks before a link closes it | `a-link-pressed-closes-it-at-the-end` | `events` `cancelReasons` |
| asks before a link closes it | `a-link-followed-by-enter-closes-it-at-the-end` | `events` `cancelReasons` |
| asks before a link closes it | `a-link-pressed-closes-a-sheet` | `events` `cancelReasons` |
| asks before a link closes it | `a-link-followed-by-enter-closes-a-sheet` | `events` `cancelReasons` |
| asks before a link closes it | `the-page-can-move-the-focus-on-from-a-link` | `events` `cancelReasons` |
| asks before a link closes it | `the-page-can-move-the-focus-on-from-a-link-in-a-sheet` | `events` `cancelReasons` |
| asks before a link closes it | `a-link-closes-it-although-the-page-stops-dialog-cancel` | `shown` `openProperty` `events` `reasons` `cancelReasons` `shownAtClick` `focusAtClick` `focused` |
| asks before a link closes it | `a-click-that-the-page-cancels-closes-it-all-the-same` | `events` `cancelReasons` |
| asks before a link closes it | `a-link-to-a-place-in-the-same-page-closes-it` | `events` |
| sends no dialog-closed for a link | `a-link-pressed-closes-it-at-the-start` | `events` `reasons` |
| sends no dialog-closed for a link | `a-link-followed-by-enter-closes-it-at-the-start` | `events` `reasons` |
| sends no dialog-closed for a link | `a-link-pressed-closes-it-at-the-end` | `events` `reasons` |
| sends no dialog-closed for a link | `a-link-followed-by-enter-closes-it-at-the-end` | `events` `reasons` |
| sends no dialog-closed for a link | `a-link-pressed-closes-a-sheet` | `events` `reasons` |
| sends no dialog-closed for a link | `a-link-followed-by-enter-closes-a-sheet` | `events` `reasons` |
| sends no dialog-closed for a link | `the-page-can-move-the-focus-on-from-a-link` | `events` `reasons` |
| sends no dialog-closed for a link | `the-page-can-move-the-focus-on-from-a-link-in-a-sheet` | `events` `reasons` |
| sends no dialog-closed for a link | `a-link-closes-it-although-the-page-stops-dialog-cancel` | `events` `reasons` |
| sends no dialog-closed for a link | `a-click-that-the-page-cancels-closes-it-all-the-same` | `events` `reasons` |
| sends no dialog-closed for a link | `a-link-to-a-place-in-the-same-page-closes-it` | `events` `reasons` |
| says it is open after a link closed it | `a-link-pressed-closes-it-at-the-start` | `openProperty` |
| says it is open after a link closed it | `a-link-followed-by-enter-closes-it-at-the-start` | `openProperty` |
| says it is open after a link closed it | `a-link-pressed-closes-it-at-the-end` | `openProperty` |
| says it is open after a link closed it | `a-link-followed-by-enter-closes-it-at-the-end` | `openProperty` |
| says it is open after a link closed it | `a-link-pressed-closes-a-sheet` | `openProperty` |
| says it is open after a link closed it | `a-link-followed-by-enter-closes-a-sheet` | `openProperty` |
| says it is open after a link closed it | `the-page-can-move-the-focus-on-from-a-link` | `openProperty` |
| says it is open after a link closed it | `the-page-can-move-the-focus-on-from-a-link-in-a-sheet` | `openProperty` |
| says it is open after a link closed it | `a-link-closes-it-although-the-page-stops-dialog-cancel` | `openProperty` |
| says it is open after a link closed it | `a-click-that-the-page-cancels-closes-it-all-the-same` | `openProperty` |
| keeps the page locked after a link closed it | `a-link-pressed-closes-it-at-the-start` | `pageScrolls` |
| keeps the page locked after a link closed it | `a-link-pressed-closes-a-sheet` | `pageScrolls` |
| keeps the page locked after a link closed it | `a-link-to-a-place-in-the-same-page-closes-it` | `pageScrolls` |
| stays open when the page cancels the click | `a-click-that-the-page-cancels-closes-it-all-the-same` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| stays open for a link to a place in the same page | `a-link-to-a-place-in-the-same-page-closes-it` | `shown` `events` `reasons` `shownAtClick` `pageScrolls` |
| closes for a link with a modifier key | `a-link-with-a-modifier-key-leaves-it-open` | `shown` `events` `focused` |
| closes for a link with a modifier key | `enter-with-a-modifier-key-leaves-a-sheet-open` | `shown` `events` `focused` |
| closes for a link that opens a new tab | `a-link-that-opens-a-new-tab-leaves-it-open` | `shown` `events` `focused` |
| closes on every press inside | `the-edge-changes-while-it-is-open` | `readings` `touches` `shown` `focused` `scrollPlace` `typed` `events` |
| closes on every press inside | `it-turns-into-a-sheet-while-it-is-open` | `readings` `touches` `shown` `focused` `scrollPlace` `typed` `events` |
| closes on every press inside | `a-sheet-turns-to-a-side-while-the-focus-is-on-close` | `readings` `touches` `events` |
| closes on every press inside | `a-press-on-what-is-no-link-leaves-it-open` | `readings` `shown` `events` `focused` |
| cancels the click of a link it closes for | `a-link-pressed-closes-it-at-the-start` | `followed` |
| cancels the click of a link it closes for | `a-link-followed-by-enter-closes-it-at-the-start` | `followed` |
| cancels the click of a link it closes for | `a-link-pressed-closes-it-at-the-end` | `followed` |
| cancels the click of a link it closes for | `a-link-followed-by-enter-closes-it-at-the-end` | `followed` |
| cancels the click of a link it closes for | `a-link-pressed-closes-a-sheet` | `followed` |
| cancels the click of a link it closes for | `a-link-followed-by-enter-closes-a-sheet` | `followed` |
| cancels the click of a link it closes for | `the-page-can-move-the-focus-on-from-a-link` | `followed` |
| cancels the click of a link it closes for | `the-page-can-move-the-focus-on-from-a-link-in-a-sheet` | `followed` |
| cancels the click of a link it closes for | `a-link-closes-it-although-the-page-stops-dialog-cancel` | `followed` |
| cancels the click of a link it closes for | `a-link-to-a-place-in-the-same-page-closes-it` | `followed` |
| clicks the link a second time | `a-link-pressed-closes-it-at-the-start` | `clicks` `shownAtClick` `focusAtClick` |
| clicks the link a second time | `a-link-followed-by-enter-closes-it-at-the-start` | `clicks` `shownAtClick` `focusAtClick` |
| clicks the link a second time | `a-link-pressed-closes-it-at-the-end` | `clicks` `shownAtClick` `focusAtClick` |
| clicks the link a second time | `a-link-followed-by-enter-closes-it-at-the-end` | `clicks` `shownAtClick` `focusAtClick` |
| clicks the link a second time | `a-link-pressed-closes-a-sheet` | `clicks` `shownAtClick` `focusAtClick` |
| clicks the link a second time | `a-link-followed-by-enter-closes-a-sheet` | `clicks` `shownAtClick` `focusAtClick` |
| clicks the link a second time | `the-page-can-move-the-focus-on-from-a-link` | `clicks` `shownAtClick` `focusAtClick` |
| clicks the link a second time | `the-page-can-move-the-focus-on-from-a-link-in-a-sheet` | `clicks` `shownAtClick` `focusAtClick` |
| clicks the link a second time | `a-link-closes-it-although-the-page-stops-dialog-cancel` | `clicks` `shownAtClick` `focusAtClick` |
| clicks the link a second time | `a-click-that-the-page-cancels-closes-it-all-the-same` | `clicks` `shownAtClick` `focusAtClick` |
| clicks the link a second time | `a-link-to-a-place-in-the-same-page-closes-it` | `shownAtClick` |
| slides in although the reader asks for less | `no-slide-when-the-reader-asks-for-less` | `moved` |
| slides in although the reader asks for less | `a-sheet-does-not-slide-when-the-reader-asks-for-less` | `moved` |
| takes the focus only when it has slid in | `the-focus-is-in-while-it-slides` | `readings` |
| does not hear Escape until it has slid in | `escape-closes-while-it-slides` | `shown` `events` `reasons` `focused` |
| does not take a press on Close until it has slid in | `close-closes-while-it-slides` | `shown` `events` `reasons` `focused` |
| does not take a press on Close until it has slid in | `close-closes-a-sheet-while-it-slides` | `shown` `events` `reasons` `focused` |
| stands at the end without a side | `the-side-taken-away-while-it-is-open-is-start` | `touches` |
| does not read side end | `the-page-sets-the-side-by-the-property` | `touches` |
| does not read side end | `the-side-taken-away-while-it-is-open-is-start` | `readings` |
| does not read side bottom | `a-side-turned-into-a-sheet-stops-at-nine-tenths` | `touches` `withinNineTenths` |
| warns about a side it knows | `the-side-taken-away-while-it-is-open-is-start` | `warned` |
| does not reach over the full height | `the-page-sets-the-side-by-the-property` | `touches` |
| does not reach over the full height | `the-side-taken-away-while-it-is-open-is-start` | `readings` `touches` |
| does not reach over the full height | `a-sheet-turned-to-a-side-leaves-a-strip` | `touches` |
| does not reach over the full width | `a-side-turned-into-a-sheet-stops-at-nine-tenths` | `touches` |
| keeps the edge when the side changes | `the-page-sets-the-side-by-the-property` | `touches` |
| keeps the edge when the side changes | `the-side-taken-away-while-it-is-open-is-start` | `touches` |
| keeps the edge when the side changes | `a-sheet-turned-to-a-side-leaves-a-strip` | `touches` |
| keeps the edge when the side changes | `a-side-turned-into-a-sheet-stops-at-nine-tenths` | `touches` `withinNineTenths` |
| closes and opens again when the side changes | `the-page-sets-the-side-by-the-property` | `events` |
| closes and opens again when the side changes | `the-side-taken-away-while-it-is-open-is-start` | `events` |
| leaves no strip on a narrow window | `a-sheet-turned-to-a-side-leaves-a-strip` | `strip` |
| covers a narrow window from side to side | `a-sheet-turned-to-a-side-leaves-a-strip` | `touches` `strip` |
| takes a press on the strip for a press inside | `a-press-beside-closes-while-it-slides` | `shown` `events` `reasons` `focused` |
| lets a sheet fill the window | `a-side-turned-into-a-sheet-stops-at-nine-tenths` | `touches` `withinNineTenths` |
| stays open when a link is followed | `a-link-closes-it-while-it-slides` | `shown` `events` `reasons` `focused` |
| stays open when a link is followed | `a-link-among-the-actions-closes-it` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| stays open when a link is followed | `a-link-added-while-it-is-open-closes-it` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| closes after the page has heard the click | `a-link-among-the-actions-closes-it` | `shownAtClick` `focusAtClick` |
| closes after the page has heard the click | `a-link-added-while-it-is-open-closes-it` | `shownAtClick` `focusAtClick` |
| gives the focus back after the page has heard the click | `a-link-among-the-actions-closes-it` | `focusAtClick` |
| gives the focus back after the page has heard the click | `a-link-added-while-it-is-open-closes-it` | `focusAtClick` |
| calls a closing by a link explicit | `a-link-closes-it-while-it-slides` | `reasons` |
| calls a closing by a link explicit | `a-link-among-the-actions-closes-it` | `reasons` |
| calls a closing by a link explicit | `a-link-added-while-it-is-open-closes-it` | `reasons` |
| asks before a link closes it | `a-link-closes-it-while-it-slides` | `events` |
| asks before a link closes it | `a-link-among-the-actions-closes-it` | `events` `cancelReasons` |
| asks before a link closes it | `a-link-added-while-it-is-open-closes-it` | `events` `cancelReasons` |
| sends no dialog-closed for a link | `a-link-closes-it-while-it-slides` | `events` `reasons` |
| sends no dialog-closed for a link | `a-link-among-the-actions-closes-it` | `events` `reasons` |
| sends no dialog-closed for a link | `a-link-added-while-it-is-open-closes-it` | `events` `reasons` |
| says it is open after a link closed it | `a-link-among-the-actions-closes-it` | `openProperty` |
| says it is open after a link closed it | `a-link-added-while-it-is-open-closes-it` | `openProperty` |
| cancels the click of a link it closes for | `a-link-closes-it-while-it-slides` | `followed` |
| cancels the click of a link it closes for | `a-link-among-the-actions-closes-it` | `followed` |
| cancels the click of a link it closes for | `a-link-added-while-it-is-open-closes-it` | `followed` |
| clicks the link a second time | `a-link-among-the-actions-closes-it` | `clicks` `shownAtClick` `focusAtClick` |
| clicks the link a second time | `a-link-added-while-it-is-open-closes-it` | `clicks` `shownAtClick` `focusAtClick` |
| does not hear a press beside until it has slid in | `a-press-beside-closes-while-it-slides` | `shown` `events` `reasons` `focused` |
| does not close for a link until it has slid in | `a-link-closes-it-while-it-slides` | `shown` `events` `reasons` `focused` |
| does not take the side from the property | `the-page-sets-the-side-by-the-property` | `touches` |
| does not put a side set by the page on the attribute | `the-page-sets-the-side-by-the-property` | `sideAttribute` |
| reads back the side it started with | `the-page-sets-the-side-by-the-property` | `sideProperty` |
| keeps the edge when the side is taken away | `the-side-taken-away-while-it-is-open-is-start` | `touches` |
| keeps the width of a sheet when it turns to a side | `a-sheet-turned-to-a-side-leaves-a-strip` | `touches` `strip` |
| keeps the height of a side when it turns into a sheet | `a-side-turned-into-a-sheet-stops-at-nine-tenths` | `touches` `withinNineTenths` |
| does not close for a link among the actions | `a-link-among-the-actions-closes-it` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| does not close for a link that was added later | `a-link-added-while-it-is-open-closes-it` | `shown` `openProperty` `events` `reasons` `shownAtClick` `focusAtClick` `focused` |
| closes on a swipe towards its edge | `a-swipe-at-the-start-leaves-it-open` | `shown` `events` `cancelReasons` |
| closes on a swipe towards its edge | `a-swipe-at-the-end-leaves-it-open` | `shown` `events` `cancelReasons` |
| closes on a swipe towards its edge | `a-swipe-down-leaves-a-sheet-open` | `shown` `events` `cancelReasons` |
| does not read side end | `an-unknown-word-set-by-the-property-is-start-and-warns` | `readings` |
| takes an unknown word for the end | `an-unknown-word-set-by-the-property-is-start-and-warns` | `touches` |
| does not warn about an unknown side | `an-unknown-word-set-by-the-property-is-start-and-warns` | `warned` |
| warns about a side it knows | `an-unknown-word-set-by-the-property-is-start-and-warns` | `readings` |
| does not reach over the full height | `an-unknown-word-set-by-the-property-is-start-and-warns` | `readings` `touches` |
| keeps the edge when the side changes | `an-unknown-word-set-by-the-property-is-start-and-warns` | `touches` |
| closes and opens again when the side changes | `an-unknown-word-set-by-the-property-is-start-and-warns` | `events` |
| stays open when a link is followed | `what-was-typed-is-there-again-after-a-cancelled-click` | `readings` |
| stays open when the page cancels the click | `what-was-typed-is-there-again-after-a-cancelled-click` | `readings` |
| closes on every press inside | `what-was-typed-is-there-again-after-a-cancelled-click` | `readings` `typed` `ticked` |
| does not take the side from the property | `an-unknown-word-set-by-the-property-is-start-and-warns` | `touches` |
| reads back the side it started with | `an-unknown-word-while-it-is-open-is-start` | `sideProperty` |
| reads back the side it started with | `an-unknown-word-set-by-the-property-is-start-and-warns` | `sideProperty` |
| reads back the side it started with | `the-side-taken-away-while-it-is-open-is-start` | `sideProperty` |
| loses what was typed when a link closes it | `what-was-typed-is-there-again-after-a-cancelled-click` | `typed` |
| lets only the closing by a link bubble | `a-link-pressed-closes-it-at-the-start` | `bubbled` |
| does not warn about an unknown side set by the property | `an-unknown-word-set-by-the-property-is-start-and-warns` | `warned` |
| gives no side word without the attribute | `without-side-it-stands-at-the-start` | `sideProperty` |
| gives no side word without the attribute | `the-side-taken-away-while-it-is-open-is-start` | `sideProperty` |
| reads an unknown side back as it was written | `an-unknown-word-is-start-and-warns` | `sideProperty` |
| reads an unknown side back as it was written | `an-unknown-word-while-it-is-open-is-start` | `sideProperty` |
| reads an unknown side back as it was written | `an-unknown-word-set-by-the-property-is-start-and-warns` | `sideProperty` |
| keeps the width of a sheet when it turns to a side | `a-sheet-turns-to-a-side-while-the-focus-is-on-close` | `touches` |
| keeps the height of a side when it turns into a sheet | `it-turns-into-a-sheet-while-it-is-open` | `touches` |
| loses what was ticked when a link closes it | `what-was-typed-is-there-again-after-a-cancelled-click` | `ticked` |
| draws a tick that it does not tell | `what-was-typed-is-there-again-after-a-cancelled-click` | `readings` `ticked` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input,
and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`drawerSuite` and `dialogSuite` from `@webeverything/conformance-vectors`. The pointer, keys, focus, scrolling and what
is seen need a real browser or device; elsewhere report those cases as not run.

## Checks by hand

A test cannot set these up, so somebody makes them on a real device. A check that was not made is reported as
incomplete, never as passed.

### `field-with-the-focus-stays-above-the-keyboard`

- Setup: a phone or tablet with an on-screen keyboard. A drawer whose content is running text higher than the window and
  after it a text field, with a button among the actions. Made at `start`, `end` and `bottom`, each upright and on its
  side.
- Steps: open the drawer, scroll to the field, tap it, wait for the keyboard, type a word.
- Measured: the rectangle of the field with the focus lies whole inside the visible part of the window, which is what the
  keyboard leaves, and the typed word is seen.

### `nothing-lies-under-what-the-device-covers`

- Setup: a device that covers parts of its screen (a notch, rounded corners, a bar at the bottom), and a page that lets
  its content reach under them. A drawer with a title, running text higher than the window, a text field and a button
  among the actions. Made at `start`, `end` and `bottom`, each upright and on its side both ways round, in a page written
  from left to right and in one from right to left.
- Steps: open the drawer, scroll to the top, then to the end.
- Measured: no word of the title, the content or the actions, and no control (Close, the field, the button), overlaps an
  area that the device reports as covered or shows as covered.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| DW-1 | `at-the-end-close-asks-and-closes` `at-the-bottom-a-stopped-escape-keeps-it` `a-press-above-a-sheet-closes-it` `a-swipe-at-the-start-leaves-it-open` `a-swipe-at-the-end-leaves-it-open` `a-swipe-down-leaves-a-sheet-open` and the whole dialog suite | the dialog's rules at `end` and `bottom` beyond the press cases here; a swipe that does not go towards the drawer's own edge, and a swipe in a page written from right to left |
| DW-2 | `without-side-it-stands-at-the-start` `start-from-right-to-left-is-the-right-edge` `end-is-the-far-edge` `end-from-right-to-left-is-the-left-edge` `bottom-is-the-lower-edge` `bottom-from-right-to-left-is-the-lower-edge` `an-unknown-word-is-start-and-warns` `the-edge-changes-while-it-is-open` `it-turns-into-a-sheet-while-it-is-open` `a-sheet-turns-to-a-side-while-the-focus-is-on-close` `an-unknown-word-while-it-is-open-is-start` `an-unknown-word-set-by-the-property-is-start-and-warns` `the-page-sets-the-side-by-the-property` `the-side-taken-away-while-it-is-open-is-start` | what the warning says; a direction of writing that runs from top to bottom |
| DW-3 | `at-320-the-start-leaves-a-strip` `at-320-the-end-leaves-a-strip` `wide-the-start-leaves-a-strip` `wide-the-end-leaves-a-strip` `a-press-on-the-strip-closes-at-the-start` `a-press-on-the-strip-closes-at-the-end` `below-320-nothing-is-lost` `a-sheet-with-little-content-is-as-high-as-it` `a-sheet-with-much-content-stops-at-nine-tenths` `a-sheet-turned-to-a-side-leaves-a-strip` `a-side-turned-into-a-sheet-stops-at-nine-tenths` | that the field with the focus stays in sight above the on-screen keyboard (by hand: `field-with-the-focus-stays-above-the-keyboard`) and that what the device covers hides no word and no control (by hand: `nothing-lies-under-what-the-device-covers`), since a test can't set them up; below 320 pixels, whether there is a strip |
| DW-4 | `a-link-pressed-closes-it-at-the-start` `a-link-followed-by-enter-closes-it-at-the-start` `a-link-pressed-closes-it-at-the-end` `a-link-followed-by-enter-closes-it-at-the-end` `a-link-pressed-closes-a-sheet` `a-link-followed-by-enter-closes-a-sheet` `the-page-can-move-the-focus-on-from-a-link` `the-page-can-move-the-focus-on-from-a-link-in-a-sheet` `a-link-closes-it-although-the-page-stops-dialog-cancel` `a-click-that-the-page-cancels-closes-it-all-the-same` `what-was-typed-is-there-again-after-a-cancelled-click` `a-link-to-a-place-in-the-same-page-closes-it` `a-link-with-a-modifier-key-leaves-it-open` `enter-with-a-modifier-key-leaves-a-sheet-open` `a-link-that-opens-a-new-tab-leaves-it-open` `a-press-on-what-is-no-link-leaves-it-open` `a-link-among-the-actions-closes-it` `a-link-added-while-it-is-open-closes-it` | whether `dialog-closed` is heard before or after the click; where the focus is after a link to a place in the same page; a link that downloads; a click with the middle button, which the platform does not report as a click; a link in a dialog opened from inside the drawer; after a cancelled click, what a field holds besides its words (the place of the cursor, what Undo takes back) |
| DW-5 | `no-slide-when-the-reader-asks-for-less` `a-sheet-does-not-slide-when-the-reader-asks-for-less` `the-focus-is-in-while-it-slides` `escape-closes-while-it-slides` `close-closes-while-it-slides` `close-closes-a-sheet-while-it-slides` `a-press-beside-closes-while-it-slides` `a-link-closes-it-while-it-slides` | that it slides at all (it may); how long; a movement while it closes |
