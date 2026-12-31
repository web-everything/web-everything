# Popover: how to grade an implementation

Suite: `popover.vectors.ts`, rules PO-1 to PO-9 of the Popover page, for a small panel with any content that a button of
the page opens. A case asks only for what a reader, a developer or a page can observe. It never asks for class names or
a markup shape.

## Words

The **part** is one popover: the page's **button** and the **panel** with the page's content. The **page behind** is
everything of the page outside the part. The panel has two forms: **beside** (the wide form, next to its button) and
**sheet** (the narrow form, at the lower edge of the window). A panel is **shown** while the reader sees it. **Told**
means given to assistive technology. A **press beside** is a pointer pressed and let go outside the panel.

Around the part the page has, in this order when moving with `Tab`: a button `before`, the part, and a button `after`.
Away from them stands a text field `field`.

## Steps

- `render`: build one part in the page and wait until it is drawn. `attributes` are its settings (`label`,
  `narrow-below`, and `open`, which is `true` when the page has it from the start). `buttons` are the page's native
  buttons for the slot `button`, each given by its words; empty words are a button that shows only a picture with no
  name. A button's words are set as text, also where they hold signs of markup. The first is `button`, a second `button-2`. `content` is everything else, in order, each with an `id` and its
  `words`. A `kind` of `field` is a text field, `button` a button that does nothing by itself, `text` running text,
  `link` a link of the page, and `inner` a button that opens something of the page over the panel, a menu or a dialog as
  `opens` says, which closes at `Escape` and at a press beside it. A link with `opens: new-tab` is one the page has set
  to open in a new tab; `takesFocus` means that the page, when the link is clicked, moves the focus to `field`;
  `cancels` means that the page's click handler cancels the click. `autofocus` marks an element with `autofocus`.
  `window` is the width of the window in CSS pixels (without it: 1024). `main: false` is a page without main content.
  `raised: true` puts something on the page that stands above the rest of it. `inside: dialog` puts the part in
  something of the page that `Escape` closes. `at: edge` puts the part in the bottom corner of the window on the end
  side; `at: clipped` puts it in a small box that cuts off what reaches outside it; `at: bar` puts the button in a bar
  that stays at the lower edge of the window, the bar higher than the button. The button is as wide as the window, with no
  room at either side; above it there is room of the bar, and below it only a little of the bar, less than the height of
  one text field. `textSize: large` is text at twice
  the usual size; `motion: reduced` is a reader who asks for less movement; `script: off` is a page on which the part's
  own behaviour never starts. Set everything before the part is connected. At the start the focus is nowhere.
- `focus`: the reader moves the focus to `on`.
- `press`: press with a pointer at the place where `on` is: `button`, `button-2`, `before`, `after`, a content item of
  the panel, or `close`, its control named Close. What lies on top at that place gets the press, so that a press at
  `after` under a sheet is a press beside. `held` is a modifier held with it; on a link, `Control` stands for whatever
  the platform uses to open a link in a new tab.
- `press-beside`: press beside what is on top, on a place where the page has nothing to press.
- `key`: press that key where the focus is; `' '` is the blank.
- `tab`: press `Tab` once. `back-tab`: press `Tab` once with `Shift` held. When the focus leaves to the browser's own
  controls, press again until it is back in the page.
- `set`: the page sets the property `property` of the part to `to`.
- `change`: the page changes those settings; `true` sets a setting with no value of its own, `null` takes it away.
- `width`: the width of the window becomes `to`.
- `type`: the reader types `words` into the field `on`. `scroll`: the reader scrolls the panel until the item `to` stands
  at the top of what is seen.
- `add`: the page adds that item after the last one of the content.
- `remove`: the page takes the element `id` out. `hide`: the page hides it.
- `remove-part`: the page takes the whole part out of the page.
- `leave-window`: the focus goes to another window or to the browser's own controls.
- `stop`: from now on the page cancels every event of that name.
- `read`: note now, for `readings`, the keys named in `of`.

Wait until the part has finished after each step. A press on a button or a field gives it the focus; where the platform
does not focus a button on a press, the driver does so as part of the step. A step with nothing to act on is still
tried, and then does nothing. A link that is followed is noted by the driver, which keeps the page as it is.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built page, never
taken from `expect`. Lists of elements are their ids. Prove the driver first: for each key, one sample that breaks that
key MUST fail.

| Key | The driver returns |
|---|---|
| `shown` | whether the panel is seen |
| `form` | `beside` when the panel lies next to the button, `sheet` when it lies at the lower edge as the narrow form does; `null`: not shown |
| `openProperty` | what the page reads as the property `open` of the part |
| `openAttribute` | whether the part carries the attribute `open` |
| `buttonTold` | whether the button is told as `open` or `closed`; `null`: it is told neither, or there is no button |
| `warned` | whether the developer was given a warning about this part |
| `name` | the accessible name of the panel; empty: none; `null`: not shown |
| `heading` | the words seen as a heading of the panel; empty: none; `null`: not shown |
| `role` | what the panel is told as: `group` or `dialog`; `null`: not shown |
| `closeSeen` | whether the panel has a control named Close in sight; `null`: not shown |
| `focused` | where the focus is: the id of an element, `button`, `title` (the heading of the panel), `close`, `inner` (in what was opened from inside), `main` (the main content of the page), `start` (the start of the page: the next `Tab` reaches the first thing on it); `null`: nowhere |
| `events` | the events `open-change` heard by the page on the part, in order, from the start of the case, each as its `open` and `reason`, each one listed, also when two are equal |
| `openAtEvent` | for each of those events, in order, what the page read as the property `open` when it heard it |
| `bubbled` | those of these events that a listener on the parent of the part heard too, in order, each as its `open` and `reason`, each one listed, also when two are equal |
| `focusInPanel` | whether the focus is on something of the panel: its heading, its control named Close, or a content item or something inside one; `null`: not shown |
| `pointerReaches` | which of `before` and `after` a pointer can press |
| `readerReaches` | which of `before` and `after` are told to assistive technology |
| `pageScrolls` | whether the reader can scroll the page behind, by wheel, finger or keys |
| `onTop` | whether nothing of the page lies over the panel; `null`: not shown |
| `byButton` | whether the panel lies next to its button, nearer to it than to any other control of the page; `null`: not shown |
| `above` | whether no part of the panel reaches lower than the upper edge of the button; `null`: not shown |
| `atLowerEdge` | whether the lower edge of the panel is the lower edge of the window; `null`: not shown |
| `pageMoved` | whether anything of the page outside the panel changed place or size when the panel opened |
| `cutOff` | whether any of the panel is cut off by what the part stands in; `null`: not shown |
| `inWindow` | whether the whole panel lies inside the window; `null`: not shown |
| `reachable` | the content items of which the reader can bring every part into view, not necessarily all at once, by looking or by scrolling inside the panel. Each line of a text MUST be whole in sight at some moment, and no text may need a sideways scroll; `null`: not shown |
| `inSight` | of `title` (the heading) and `close`, those seen without scrolling; `null`: not shown |
| `typed` | the text that is in the field `note`; empty: none |
| `scrollPlace` | the content item that stands at the top of what is seen after a `scroll` step; empty: the panel was not scrolled |
| `followed` | each link that was followed, in order: its `id`, with ` in a new tab` after it when it opened in one |
| `clicks` | each click that the page's click handler got on a link, in order, the same one listed again when it comes twice |
| `focusAtClick` | for each of those clicks, in order, what had the focus when the handler got it, before it did anything |
| `innerOpen` | whether what was opened from inside the panel is still shown |
| `outerOpen` | whether the thing of the page that the part stands in is still open |
| `windowLeft` | whether the focus is still in the other window, after `leave-window` |
| `moved` | whether anything moved or faded while the panel opened or closed |
| `parts` | which of the part names `panel`, `title`, `close`, in that order, the page can style what stands there by, from outside (on the web, `::part()`); `null`: not shown |
| `smallTargets` | `close` in a list when it is smaller than 24 by 24 CSS pixels (or the platform's own unit) and no exception of the rule allows it, else an empty list; `null`: not shown |
| `readerOrder` | of `before`, `button`, `panel` and `after`, those told to assistive technology, in the order in which it goes through them |
| `seenOrder` | of `before`, `button`, the content items and `after`, those seen in the page itself, in reading order |
| `noElement` | the expected element names of which the part has no element made from a host text |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

Inside `readings`, each key means what it means above.

`form`, `onTop`, `byButton`, `atLowerEdge`, `above`, `pageMoved`, `cutOff`, `inWindow`, `reachable`, `inSight`, `pageScrolls`,
`pointerReaches`, `scrollPlace`, `moved` and `smallTargets` need a real browser or a screen. On a platform without a web
page, a driver maps a button, a panel and the page behind to what that platform has, and the part names to that
platform's own way of styling a part. A case with a key that a driver cannot read is reported as incomplete, with the
name of each such key, and never as passed. The same holds for a case with a step that a driver cannot take. Nothing
that a rule forbids is left out of grading for that reason.

**Web only:** `noElement`.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line, and no others, in the case of
that line, and MUST pass every case for which it has no line.
The case names are short for `popover/panel/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| does not tell the button whether it is open | `the-button-is-told-whether-it-is-open` | `readings` `buttonTold` |
| does not tell the button whether it is open | `the-property-opens-and-closes-without-an-event` | `readings` |
| does not tell the button whether it is open | `open-from-the-start` | `buttonTold` |
| does not warn without a button | `no-button-warns` | `warned` |
| does not warn about two buttons | `of-two-buttons-the-first-counts` | `warned` |
| lets the second button count | `of-two-buttons-the-first-counts` | `readings` `shown` `name` |
| does not name the panel | `of-two-buttons-the-first-counts` | `name` |
| does not name the panel | `the-buttons-words-name-the-panel` | `name` |
| does not name the panel | `the-label-comes-before-the-buttons-words` | `name` |
| does not name the panel | `the-label-is-the-heading-of-the-sheet` | `name` `heading` |
| does not name the panel | `the-buttons-words-are-the-heading-of-the-sheet` | `name` `heading` |
| does not name the panel | `wide-it-is-a-named-group-after-the-button` | `name` |
| does not name the panel | `content-and-label-change-while-it-is-open` | `readings` `heading` `name` |
| does not name the panel | `without-a-label-the-focus-goes-to-the-heading` | `heading` |
| does not name the panel | `without-a-label-a-sheet-that-the-page-opens-takes-the-focus` | `heading` |
| does not name the panel | `a-label-is-never-markup` | `name` `heading` |
| does not name the panel | `the-buttons-words-are-never-markup` | `name` `heading` |
| does not name the panel | `a-label-changed-later-is-never-markup` | `readings` `name` `heading` |
| takes the words of the button before the label | `the-label-comes-before-the-buttons-words` | `name` |
| takes the words of the button before the label | `the-label-is-the-heading-of-the-sheet` | `name` `heading` |
| takes the words of the button before the label | `wide-it-is-a-named-group-after-the-button` | `name` |
| takes the words of the button before the label | `content-and-label-change-while-it-is-open` | `readings` `heading` `name` |
| takes the words of the button before the label | `a-label-is-never-markup` | `name` `heading` |
| takes the words of the button before the label | `a-label-changed-later-is-never-markup` | `readings` `name` `heading` |
| does not take the name from the button | `of-two-buttons-the-first-counts` | `name` |
| does not take the name from the button | `the-buttons-words-name-the-panel` | `name` |
| does not take the name from the button | `the-buttons-words-are-the-heading-of-the-sheet` | `name` `heading` |
| does not take the name from the button | `without-a-label-the-focus-goes-to-the-heading` | `heading` |
| does not take the name from the button | `without-a-label-a-sheet-that-the-page-opens-takes-the-focus` | `heading` |
| does not take the name from the button | `the-buttons-words-are-never-markup` | `name` `heading` |
| shows the name in the wide form | `the-buttons-words-name-the-panel` | `heading` |
| shows the name in the wide form | `the-label-comes-before-the-buttons-words` | `heading` |
| gives the sheet no heading | `the-label-is-the-heading-of-the-sheet` | `heading` |
| gives the sheet no heading | `the-buttons-words-are-the-heading-of-the-sheet` | `heading` |
| gives the sheet no heading | `long-content-scrolls-inside-the-sheet` | `inSight` |
| gives the sheet no heading | `content-and-label-change-while-it-is-open` | `readings` `heading` |
| gives the sheet no heading | `the-part-names-for-styling` | `parts` |
| gives the sheet no heading | `without-a-label-the-focus-goes-to-the-heading` | `heading` |
| gives the sheet no heading | `without-a-label-a-sheet-that-the-page-opens-takes-the-focus` | `heading` |
| gives the sheet no heading | `a-label-is-never-markup` | `heading` |
| gives the sheet no heading | `the-buttons-words-are-never-markup` | `heading` |
| gives the sheet no heading | `a-label-changed-later-is-never-markup` | `readings` `heading` |
| does not warn without a name | `neither-label-nor-words-warns` | `warned` |
| warns although there is a name and one button | `the-button-is-told-whether-it-is-open` | `warned` |
| warns although there is a name and one button | `the-buttons-words-name-the-panel` | `warned` |
| warns although there is a name and one button | `the-label-comes-before-the-buttons-words` | `warned` |
| warns although there is a name and one button | `the-buttons-words-are-the-heading-of-the-sheet` | `warned` |
| takes the limit as still narrow | `at-600-it-lies-beside` | `form` |
| takes the limit as still narrow | `at-narrow-below-it-lies-beside` | `form` |
| takes the limit as still narrow | `a-narrow-below-that-cannot-be-read-is-the-default` | `form` |
| turns to a sheet one pixel late | `just-below-600-is-a-sheet` | `form` |
| turns to a sheet one pixel late | `narrow-below-moves-the-limit-up` | `form` |
| turns to a sheet one pixel late | `a-narrow-below-that-cannot-be-read-is-the-default` | `readings` |
| does not read narrow-below | `narrow-below-moves-the-limit-up` | `form` |
| does not read narrow-below | `at-narrow-below-it-lies-beside` | `form` |
| reads an unreadable narrow-below as zero | `a-narrow-below-that-cannot-be-read-is-the-default` | `readings` |
| keeps the form when the window changes | `a-narrow-below-that-cannot-be-read-is-the-default` | `form` |
| keeps the form when the window changes | `the-window-becomes-narrow-while-it-is-open` | `form` `pointerReaches` |
| keeps the form when the window changes | `the-window-becomes-wide-while-it-is-open` | `form` `pointerReaches` |
| keeps the form when the window changes | `narrow-the-focus-goes-from-the-button-to-the-heading` | `form` `focused` |
| keeps the form when the window changes | `wide-the-focus-goes-from-the-heading-to-the-button` | `form` `focused` |
| keeps the form when the window changes | `wide-the-focus-goes-from-close-to-the-button` | `form` `focused` |
| keeps the form when the window changes | `narrow-a-focus-elsewhere-on-the-page-goes-to-the-heading` | `form` `focused` `focusInPanel` |
| closes when the window changes | `a-narrow-below-that-cannot-be-read-is-the-default` | `form` |
| closes when the window changes | `the-window-becomes-narrow-while-it-is-open` | `form` `shown` `pointerReaches` `events` |
| closes when the window changes | `the-window-becomes-wide-while-it-is-open` | `form` `shown` `events` |
| closes when the window changes | `narrow-the-focus-goes-from-the-button-to-the-heading` | `form` `focused` `events` |
| closes when the window changes | `wide-the-focus-goes-from-the-heading-to-the-button` | `form` `focused` `events` |
| closes when the window changes | `wide-the-focus-goes-from-close-to-the-button` | `form` `focused` `events` |
| closes when the window changes | `narrow-a-focus-elsewhere-on-the-page-goes-to-the-heading` | `form` `focused` `focusInPanel` `events` |
| sends an event when the form changes | `the-window-becomes-narrow-while-it-is-open` | `events` |
| sends an event when the form changes | `the-window-becomes-wide-while-it-is-open` | `events` |
| sends an event when the form changes | `narrow-the-focus-goes-from-the-button-to-the-heading` | `events` |
| sends an event when the form changes | `wide-the-focus-goes-from-the-heading-to-the-button` | `events` |
| sends an event when the form changes | `wide-the-focus-goes-from-close-to-the-button` | `events` |
| sends an event when the form changes | `narrow-a-focus-elsewhere-on-the-page-goes-to-the-heading` | `events` |
| loses what was typed when the form changes | `the-window-becomes-narrow-while-it-is-open` | `typed` |
| loses what was typed when the form changes | `the-window-becomes-wide-while-it-is-open` | `typed` |
| loses the scroll place when the form changes | `the-window-becomes-narrow-while-it-is-open` | `scrollPlace` |
| loses the scroll place when the form changes | `the-window-becomes-wide-while-it-is-open` | `scrollPlace` |
| moves the focus when the form changes | `the-window-becomes-narrow-while-it-is-open` | `focused` |
| moves the focus when the form changes | `the-window-becomes-wide-while-it-is-open` | `focused` |
| moves the focus when the form changes | `narrow-the-focus-goes-from-the-button-to-the-heading` | `focused` |
| moves the focus when the form changes | `wide-the-focus-goes-from-the-heading-to-the-button` | `focused` |
| moves the focus when the form changes | `wide-the-focus-goes-from-close-to-the-button` | `focused` |
| moves the focus when the form changes | `narrow-a-focus-elsewhere-on-the-page-goes-to-the-heading` | `focused` |
| leaves the focus out of reach when the form changes | `narrow-the-focus-goes-from-the-button-to-the-heading` | `focused` |
| leaves the focus out of reach when the form changes | `wide-the-focus-goes-from-the-heading-to-the-button` | `focused` |
| leaves the focus out of reach when the form changes | `wide-the-focus-goes-from-close-to-the-button` | `focused` |
| leaves the focus out of reach when the form changes | `narrow-a-focus-elsewhere-on-the-page-goes-to-the-heading` | `focused` `focusInPanel` |
| opens under what stands high on the page | `wide-it-lies-over-the-page-beside-its-button` | `onTop` |
| opens under what stands high on the page | `narrow-the-page-behind-is-out-of-reach` | `onTop` |
| opens away from its button | `wide-it-lies-over-the-page-beside-its-button` | `byButton` |
| opens away from its button | `it-stays-in-the-window` | `byButton` |
| pushes the page | `wide-it-lies-over-the-page-beside-its-button` | `pageMoved` |
| is cut off by what it stands in | `it-is-not-cut-off-by-what-it-stands-in` | `cutOff` |
| leaves the window | `it-is-not-cut-off-by-what-it-stands-in` | `inWindow` |
| leaves the window | `it-stays-in-the-window` | `inWindow` |
| cuts off long content | `long-content-scrolls-inside-the-panel` | `reachable` |
| cuts off long content | `long-content-scrolls-inside-the-sheet` | `reachable` |
| keeps the page behind out of reach in the wide form | `the-window-becomes-narrow-while-it-is-open` | `readings` |
| keeps the page behind out of reach in the wide form | `the-window-becomes-wide-while-it-is-open` | `pointerReaches` |
| keeps the page behind out of reach in the wide form | `wide-the-page-behind-stays-usable` | `pointerReaches` `readerReaches` `pageScrolls` |
| lets the page behind be reached in the narrow form | `the-window-becomes-narrow-while-it-is-open` | `pointerReaches` |
| lets the page behind be reached in the narrow form | `the-window-becomes-wide-while-it-is-open` | `readings` |
| lets the page behind be reached in the narrow form | `narrow-the-page-behind-is-out-of-reach` | `pointerReaches` `readerReaches` `pageScrolls` |
| lets the page behind be reached in the narrow form | `taken-out-of-the-page-while-open` | `readings` |
| tells the wide form as a dialog | `wide-it-is-a-named-group-after-the-button` | `role` |
| tells the sheet as a group | `the-sheet-stands-at-the-lower-edge-with-close` | `role` |
| places the panel at the end of the page for readers | `wide-it-is-a-named-group-after-the-button` | `readerOrder` |
| leaves the panel out of the Tab order after the button | `tab-goes-from-the-button-into-the-panel` | `readings` `focused` `shown` |
| leaves the panel out of the Tab order after the button | `it-closes-when-the-focus-goes-on-at-the-end` | `readings` `focused` |
| stands in the middle instead of the lower edge | `the-sheet-stands-at-the-lower-edge-with-close` | `atLowerEdge` |
| shows no Close control | `wide-the-focus-goes-from-close-to-the-button` | `readings` `focused` |
| shows no Close control | `the-sheet-stands-at-the-lower-edge-with-close` | `closeSeen` |
| shows no Close control | `tab-stays-in-the-sheet` | `readings` `focused` |
| shows no Close control | `long-content-scrolls-inside-the-sheet` | `inSight` |
| shows no Close control | `close-closes-the-sheet` | `shown` `focused` `events` |
| shows no Close control | `the-part-names-for-styling` | `parts` |
| shows no Close control | `close-is-large-enough` | `closeSeen` |
| shows no Close control | `shift-tab-from-the-first-place-stays-in-the-sheet` | `readings` |
| lets Tab leave the sheet | `wide-the-focus-goes-from-close-to-the-button` | `readings` `focused` |
| lets Tab leave the sheet | `tab-stays-in-the-sheet` | `readings` `focused` |
| lets Tab leave the sheet | `shift-tab-from-the-first-place-stays-in-the-sheet` | `readings` `focusInPanel` |
| lets Tab leave the sheet | `shift-tab-from-the-heading-stays-in-the-sheet` | `focusInPanel` |
| lets long content push Close out of sight | `long-content-scrolls-inside-the-sheet` | `inSight` |
| does not open on a press | `the-button-is-told-whether-it-is-open` | `readings` |
| does not open on a press | `of-two-buttons-the-first-counts` | `shown` `name` |
| does not open on a press | `the-buttons-words-name-the-panel` | `name` `heading` |
| does not open on a press | `the-label-comes-before-the-buttons-words` | `name` `heading` |
| does not open on a press | `the-label-is-the-heading-of-the-sheet` | `name` `heading` |
| does not open on a press | `the-buttons-words-are-the-heading-of-the-sheet` | `name` `heading` |
| does not open on a press | `just-below-600-is-a-sheet` | `form` |
| does not open on a press | `at-600-it-lies-beside` | `form` |
| does not open on a press | `narrow-below-moves-the-limit-up` | `form` |
| does not open on a press | `at-narrow-below-it-lies-beside` | `form` |
| does not open on a press | `a-narrow-below-that-cannot-be-read-is-the-default` | `readings` `form` |
| does not open on a press | `the-window-becomes-narrow-while-it-is-open` | `readings` `form` `shown` `typed` `scrollPlace` `focused` `pointerReaches` `events` |
| does not open on a press | `the-window-becomes-wide-while-it-is-open` | `readings` `form` `shown` `typed` `scrollPlace` `focused` `events` |
| does not open on a press | `narrow-the-focus-goes-from-the-button-to-the-heading` | `readings` `form` `focused` `events` |
| does not open on a press | `wide-the-focus-goes-from-the-heading-to-the-button` | `readings` `form` `events` |
| does not open on a press | `wide-the-focus-goes-from-close-to-the-button` | `readings` `form` `focused` `events` |
| does not open on a press | `the-window-changes-while-it-is-closed` | `readings` `form` `events` |
| does not open on a press | `wide-it-lies-over-the-page-beside-its-button` | `shown` `onTop` `byButton` |
| does not open on a press | `it-is-not-cut-off-by-what-it-stands-in` | `shown` `cutOff` `inWindow` |
| does not open on a press | `it-stays-in-the-window` | `shown` `inWindow` `byButton` |
| does not open on a press | `long-content-scrolls-inside-the-panel` | `reachable` `inWindow` |
| does not open on a press | `wide-the-page-behind-stays-usable` | `shown` |
| does not open on a press | `wide-it-is-a-named-group-after-the-button` | `role` `name` `readerOrder` |
| does not open on a press | `tab-goes-from-the-button-into-the-panel` | `readings` `focused` `shown` |
| does not open on a press | `narrow-the-page-behind-is-out-of-reach` | `pointerReaches` `readerReaches` `pageScrolls` `onTop` |
| does not open on a press | `the-sheet-stands-at-the-lower-edge-with-close` | `role` `atLowerEdge` `closeSeen` |
| does not open on a press | `tab-stays-in-the-sheet` | `readings` `focused` `shown` |
| does not open on a press | `long-content-scrolls-inside-the-sheet` | `inSight` `reachable` `inWindow` |
| does not open on a press | `a-press-opens-and-the-focus-stays-on-the-button` | `shown` `events` |
| does not open on a press | `autofocus-takes-the-focus-at-the-buttons-opening` | `shown` `focused` |
| does not open on a press | `in-the-sheet-the-focus-goes-to-the-heading` | `shown` `focused` |
| does not open on a press | `in-the-sheet-autofocus-takes-the-focus` | `shown` `focused` |
| does not open on a press | `escape-closes-the-panel-and-not-what-it-stands-in` | `readings` `outerOpen` `events` |
| does not open on a press | `escape-closes-the-sheet` | `readings` `events` |
| does not open on a press | `wide-a-press-beside-leaves-the-focus-where-it-put-it` | `readings` `events` |
| does not open on a press | `narrow-a-press-beside-gives-the-focus-to-the-button` | `readings` `focused` `events` |
| does not open on a press | `it-closes-when-the-focus-goes-on-at-the-end` | `readings` `focused` `events` |
| does not open on a press | `it-closes-when-the-focus-goes-back-past-the-button` | `readings` `events` |
| does not open on a press | `another-window-does-not-close-it` | `shown` `events` |
| does not open on a press | `a-link-followed-in-place-closes-it` | `readings` `focusAtClick` `followed` `events` |
| does not open on a press | `the-page-can-move-the-focus-on-from-a-link` | `readings` `focused` `events` |
| does not open on a press | `a-link-with-a-modifier-key-leaves-it-open` | `shown` `followed` `events` |
| does not open on a press | `a-link-that-opens-a-new-tab-leaves-it-open` | `shown` `followed` `events` |
| does not open on a press | `a-click-that-the-page-cancels-leaves-it-open` | `shown` `clicks` `events` |
| does not open on a press | `another-press-inside-leaves-it-open` | `readings` `shown` `events` |
| does not open on a press | `close-closes-the-sheet` | `readings` `events` |
| does not open on a press | `escape-closes-only-what-was-opened-from-inside` | `readings` `shown` `events` |
| does not open on a press | `a-press-closes-only-what-was-opened-from-inside` | `readings` `shown` `events` |
| does not open on a press | `each-change-sends-one-event-after-it` | `readings` `events` `openAtEvent` |
| does not open on a press | `the-event-cannot-be-stopped` | `readings` `events` |
| does not open on a press | `content-and-label-change-while-it-is-open` | `readings` `heading` `name` `reachable` `typed` `focused` `shown` |
| does not open on a press | `taken-out-of-the-page-while-open` | `readings` `events` |
| does not open on a press | `the-button-goes-while-it-is-open` | `readings` `focused` `events` |
| does not open on a press | `the-button-is-hidden-while-the-sheet-is-open` | `readings` `focused` `events` |
| does not open on a press | `no-movement-when-the-reader-asks-for-less` | `readings` |
| does not open on a press | `the-part-names-for-styling` | `shown` `parts` |
| does not open on a press | `close-is-large-enough` | `closeSeen` `smallTargets` |
| does not open on a press | `shift-tab-from-the-first-place-stays-in-the-sheet` | `readings` `focusInPanel` `shown` |
| does not open on a press | `shift-tab-from-the-heading-stays-in-the-sheet` | `readings` `focusInPanel` `shown` |
| does not open on a press | `without-a-label-the-focus-goes-to-the-heading` | `shown` `form` `heading` `focused` |
| does not open on a press | `the-event-bubbles` | `readings` `events` `bubbled` |
| does not open on a press | `a-label-is-never-markup` | `name` `heading` |
| does not open on a press | `the-buttons-words-are-never-markup` | `name` `heading` |
| does not open on a press | `a-label-changed-later-is-never-markup` | `readings` `name` `heading` `shown` |
| does not open on Enter | `enter-opens-and-closes` | `readings` `events` |
| does not open on a blank | `a-blank-opens-and-closes` | `readings` `events` |
| does not close on the button | `the-button-is-told-whether-it-is-open` | `buttonTold` `shown` |
| does not close on the button | `the-window-changes-while-it-is-closed` | `readings` `form` `events` |
| does not close on the button | `enter-opens-and-closes` | `shown` `events` |
| does not close on the button | `a-blank-opens-and-closes` | `shown` `events` |
| does not close on the button | `each-change-sends-one-event-after-it` | `events` `openAtEvent` |
| moves the focus into the wide panel | `narrow-the-focus-goes-from-the-button-to-the-heading` | `readings` `focused` |
| moves the focus into the wide panel | `tab-goes-from-the-button-into-the-panel` | `readings` `focused` `shown` |
| moves the focus into the wide panel | `a-press-opens-and-the-focus-stays-on-the-button` | `focused` |
| moves the focus into the wide panel | `enter-opens-and-closes` | `shown` `events` `focused` |
| moves the focus into the wide panel | `a-blank-opens-and-closes` | `shown` `events` `focused` |
| moves the focus into the wide panel | `it-closes-when-the-focus-goes-on-at-the-end` | `readings` `focused` |
| moves the focus into the wide panel | `it-closes-when-the-focus-goes-back-past-the-button` | `shown` `focused` `events` |
| does not look for autofocus | `autofocus-takes-the-focus-at-the-buttons-opening` | `focused` |
| does not look for autofocus | `in-the-sheet-autofocus-takes-the-focus` | `focused` |
| does not look for autofocus | `a-sheet-that-the-page-opens-looks-for-autofocus` | `focused` |
| looks for autofocus when the page opens it | `autofocus-takes-no-focus-when-the-page-opens-it` | `focused` |
| leaves the focus on the button in the narrow form | `wide-the-focus-goes-from-the-heading-to-the-button` | `readings` |
| leaves the focus on the button in the narrow form | `in-the-sheet-the-focus-goes-to-the-heading` | `focused` |
| leaves the focus on the button in the narrow form | `in-the-sheet-autofocus-takes-the-focus` | `focused` |
| leaves the focus on the button in the narrow form | `shift-tab-from-the-heading-stays-in-the-sheet` | `readings` |
| leaves the focus on the button in the narrow form | `without-a-label-the-focus-goes-to-the-heading` | `focused` |
| does not close on Escape | `escape-closes-the-panel-and-not-what-it-stands-in` | `shown` `focused` `events` |
| does not close on Escape | `escape-closes-the-sheet` | `shown` `focused` `events` |
| does not close on Escape | `escape-closes-only-what-was-opened-from-inside` | `innerOpen` |
| does not close on Escape | `each-change-sends-one-event-after-it` | `openProperty` `openAttribute` `events` `openAtEvent` |
| does not close on Escape | `the-event-cannot-be-stopped` | `shown` `events` |
| does not close on Escape | `no-movement-when-the-reader-asks-for-less` | `shown` |
| does not close on Escape | `the-event-bubbles` | `shown` `events` `bubbled` |
| closes what it stands in too | `escape-closes-the-panel-and-not-what-it-stands-in` | `outerOpen` |
| leaves the focus nowhere after closing | `enter-opens-and-closes` | `focused` |
| leaves the focus nowhere after closing | `a-blank-opens-and-closes` | `focused` |
| leaves the focus nowhere after closing | `escape-closes-the-panel-and-not-what-it-stands-in` | `focused` |
| leaves the focus nowhere after closing | `escape-closes-the-sheet` | `focused` |
| leaves the focus nowhere after closing | `wide-a-press-beside-leaves-the-focus-where-it-put-it` | `focused` |
| leaves the focus nowhere after closing | `narrow-a-press-beside-gives-the-focus-to-the-button` | `focused` |
| leaves the focus nowhere after closing | `a-link-followed-in-place-closes-it` | `focused` |
| leaves the focus nowhere after closing | `close-closes-the-sheet` | `focused` |
| does not close on a press beside | `wide-a-press-beside-leaves-the-focus-where-it-put-it` | `shown` `events` |
| does not close on a press beside | `narrow-a-press-beside-gives-the-focus-to-the-button` | `shown` `focused` `events` |
| pulls the focus to the button after a press beside | `wide-a-press-beside-leaves-the-focus-where-it-put-it` | `focused` |
| leaves the focus where the press beside was in the narrow form | `narrow-a-press-beside-gives-the-focus-to-the-button` | `focused` |
| stays open when the focus goes on | `it-closes-when-the-focus-goes-on-at-the-end` | `shown` `events` |
| stays open when the focus goes on | `it-closes-when-the-focus-goes-back-past-the-button` | `shown` `events` |
| closes when the reader goes to another window | `another-window-does-not-close-it` | `shown` `events` |
| takes the focus back from another window | `another-window-does-not-close-it` | `windowLeft` |
| stays open when a link is followed | `a-link-followed-in-place-closes-it` | `shown` `focused` `focusAtClick` `events` |
| stays open when a link is followed | `the-page-can-move-the-focus-on-from-a-link` | `shown` `events` |
| gives the focus to the button after the click | `a-link-followed-in-place-closes-it` | `focusAtClick` |
| takes the focus back from the page after a link | `the-page-can-move-the-focus-on-from-a-link` | `focused` |
| closes for a link with a modifier key | `a-link-with-a-modifier-key-leaves-it-open` | `shown` `events` |
| closes for a link that opens a new tab | `a-link-that-opens-a-new-tab-leaves-it-open` | `shown` `events` |
| closes although the page cancelled the click | `a-click-that-the-page-cancels-leaves-it-open` | `shown` `events` |
| closes on any press inside | `the-window-becomes-narrow-while-it-is-open` | `readings` `form` `shown` `typed` `scrollPlace` `focused` `pointerReaches` `events` |
| closes on any press inside | `the-window-becomes-wide-while-it-is-open` | `readings` `form` `shown` `typed` `scrollPlace` `focused` `events` |
| closes on any press inside | `escape-closes-the-panel-and-not-what-it-stands-in` | `readings` `outerOpen` `events` |
| closes on any press inside | `wide-a-press-beside-leaves-the-focus-where-it-put-it` | `readings` |
| closes on any press inside | `narrow-a-press-beside-gives-the-focus-to-the-button` | `readings` `focused` |
| closes on any press inside | `another-window-does-not-close-it` | `shown` `events` |
| closes on any press inside | `another-press-inside-leaves-it-open` | `readings` `shown` `events` |
| closes on any press inside | `content-and-label-change-while-it-is-open` | `readings` `heading` `name` `reachable` `typed` `focused` `shown` |
| closes on any press inside | `the-button-goes-while-it-is-open` | `readings` `focused` `events` |
| does not close on Close | `close-closes-the-sheet` | `shown` `focused` `events` |
| closes together with what was opened from inside | `escape-closes-only-what-was-opened-from-inside` | `shown` `events` |
| closes together with what was opened from inside | `a-press-closes-only-what-was-opened-from-inside` | `shown` `events` |
| sends an event when the page opens or closes it | `a-sheet-that-the-page-opens-takes-the-focus` | `events` |
| sends an event when the page opens or closes it | `a-sheet-that-the-page-opens-looks-for-autofocus` | `events` |
| sends an event when the page opens or closes it | `the-property-opens-and-closes-without-an-event` | `events` |
| sends an event when the page opens or closes it | `the-attribute-opens-and-closes-without-an-event` | `events` |
| sends an event when the page opens or closes it | `open-from-the-start` | `events` |
| sends an event when the page opens or closes it | `the-button-goes-while-it-is-open` | `events` |
| sends an event when the page opens or closes it | `the-button-is-hidden-while-the-sheet-is-open` | `events` |
| sends an event when the page opens or closes it | `without-a-label-a-sheet-that-the-page-opens-takes-the-focus` | `events` |
| sends an event when the page opens or closes it | `narrow-a-focus-elsewhere-on-the-page-goes-to-the-heading` | `events` |
| moves the focus when the page opens or closes it | `autofocus-takes-no-focus-when-the-page-opens-it` | `focused` |
| moves the focus when the page opens or closes it | `a-sheet-that-the-page-opens-takes-the-focus` | `focused` |
| moves the focus when the page opens or closes it | `a-sheet-that-the-page-opens-looks-for-autofocus` | `focused` |
| moves the focus when the page opens or closes it | `the-property-opens-and-closes-without-an-event` | `readings` `focused` |
| moves the focus when the page opens or closes it | `the-attribute-opens-and-closes-without-an-event` | `readings` `focused` |
| moves the focus when the page opens or closes it | `without-a-label-a-sheet-that-the-page-opens-takes-the-focus` | `focused` |
| moves the focus when the page opens or closes it | `narrow-a-focus-elsewhere-on-the-page-goes-to-the-heading` | `readings` |
| does not move the focus into a sheet that the page opens | `a-sheet-that-the-page-opens-takes-the-focus` | `focused` |
| does not move the focus into a sheet that the page opens | `a-sheet-that-the-page-opens-looks-for-autofocus` | `focused` |
| does not move the focus into a sheet that the page opens | `without-a-label-a-sheet-that-the-page-opens-takes-the-focus` | `focused` |
| looks for no autofocus in a sheet that the page opens | `a-sheet-that-the-page-opens-looks-for-autofocus` | `focused` |
| does not open by the property | `autofocus-takes-no-focus-when-the-page-opens-it` | `shown` |
| does not open by the property | `a-sheet-that-the-page-opens-takes-the-focus` | `shown` `form` `focused` |
| does not open by the property | `a-sheet-that-the-page-opens-looks-for-autofocus` | `shown` `form` `focused` |
| does not open by the property | `the-property-opens-and-closes-without-an-event` | `readings` |
| does not open by the property | `without-a-label-a-sheet-that-the-page-opens-takes-the-focus` | `shown` `form` `heading` `focused` |
| does not open by the property | `narrow-a-focus-elsewhere-on-the-page-goes-to-the-heading` | `readings` `form` `focused` `focusInPanel` |
| does not open by the attribute | `the-attribute-opens-and-closes-without-an-event` | `readings` |
| does not open by the attribute | `open-from-the-start` | `shown` `openProperty` `buttonTold` |
| does not open from the start | `open-from-the-start` | `shown` `openProperty` `buttonTold` |
| does not reflect the attribute | `the-property-opens-and-closes-without-an-event` | `readings` |
| does not reflect the attribute | `each-change-sends-one-event-after-it` | `readings` |
| says it is closed while it is shown | `the-attribute-opens-and-closes-without-an-event` | `readings` |
| says it is closed while it is shown | `open-from-the-start` | `openProperty` |
| says it is closed while it is shown | `each-change-sends-one-event-after-it` | `readings` |
| sends no event | `the-window-becomes-narrow-while-it-is-open` | `events` |
| sends no event | `the-window-becomes-wide-while-it-is-open` | `events` |
| sends no event | `narrow-the-focus-goes-from-the-button-to-the-heading` | `events` |
| sends no event | `wide-the-focus-goes-from-the-heading-to-the-button` | `events` |
| sends no event | `wide-the-focus-goes-from-close-to-the-button` | `events` |
| sends no event | `the-window-changes-while-it-is-closed` | `readings` `events` |
| sends no event | `a-press-opens-and-the-focus-stays-on-the-button` | `events` |
| sends no event | `enter-opens-and-closes` | `events` |
| sends no event | `a-blank-opens-and-closes` | `events` |
| sends no event | `escape-closes-the-panel-and-not-what-it-stands-in` | `events` |
| sends no event | `escape-closes-the-sheet` | `events` |
| sends no event | `wide-a-press-beside-leaves-the-focus-where-it-put-it` | `events` |
| sends no event | `narrow-a-press-beside-gives-the-focus-to-the-button` | `events` |
| sends no event | `it-closes-when-the-focus-goes-on-at-the-end` | `events` |
| sends no event | `it-closes-when-the-focus-goes-back-past-the-button` | `events` |
| sends no event | `another-window-does-not-close-it` | `events` |
| sends no event | `a-link-followed-in-place-closes-it` | `events` |
| sends no event | `the-page-can-move-the-focus-on-from-a-link` | `events` |
| sends no event | `a-link-with-a-modifier-key-leaves-it-open` | `events` |
| sends no event | `a-link-that-opens-a-new-tab-leaves-it-open` | `events` |
| sends no event | `a-click-that-the-page-cancels-leaves-it-open` | `events` |
| sends no event | `another-press-inside-leaves-it-open` | `events` |
| sends no event | `close-closes-the-sheet` | `events` |
| sends no event | `escape-closes-only-what-was-opened-from-inside` | `events` |
| sends no event | `a-press-closes-only-what-was-opened-from-inside` | `events` |
| sends no event | `each-change-sends-one-event-after-it` | `events` `openAtEvent` |
| sends no event | `the-event-cannot-be-stopped` | `events` |
| sends no event | `taken-out-of-the-page-while-open` | `events` |
| sends no event | `the-button-goes-while-it-is-open` | `events` |
| sends no event | `the-button-is-hidden-while-the-sheet-is-open` | `events` |
| sends no event | `the-event-bubbles` | `events` `bubbled` |
| sends the event twice | `the-window-becomes-narrow-while-it-is-open` | `events` |
| sends the event twice | `the-window-becomes-wide-while-it-is-open` | `events` |
| sends the event twice | `narrow-the-focus-goes-from-the-button-to-the-heading` | `events` |
| sends the event twice | `wide-the-focus-goes-from-the-heading-to-the-button` | `events` |
| sends the event twice | `wide-the-focus-goes-from-close-to-the-button` | `events` |
| sends the event twice | `the-window-changes-while-it-is-closed` | `readings` `events` |
| sends the event twice | `a-press-opens-and-the-focus-stays-on-the-button` | `events` |
| sends the event twice | `enter-opens-and-closes` | `events` |
| sends the event twice | `a-blank-opens-and-closes` | `events` |
| sends the event twice | `escape-closes-the-panel-and-not-what-it-stands-in` | `events` |
| sends the event twice | `escape-closes-the-sheet` | `events` |
| sends the event twice | `wide-a-press-beside-leaves-the-focus-where-it-put-it` | `events` |
| sends the event twice | `narrow-a-press-beside-gives-the-focus-to-the-button` | `events` |
| sends the event twice | `it-closes-when-the-focus-goes-on-at-the-end` | `events` |
| sends the event twice | `it-closes-when-the-focus-goes-back-past-the-button` | `events` |
| sends the event twice | `another-window-does-not-close-it` | `events` |
| sends the event twice | `a-link-followed-in-place-closes-it` | `events` |
| sends the event twice | `the-page-can-move-the-focus-on-from-a-link` | `events` |
| sends the event twice | `a-link-with-a-modifier-key-leaves-it-open` | `events` |
| sends the event twice | `a-link-that-opens-a-new-tab-leaves-it-open` | `events` |
| sends the event twice | `a-click-that-the-page-cancels-leaves-it-open` | `events` |
| sends the event twice | `another-press-inside-leaves-it-open` | `events` |
| sends the event twice | `close-closes-the-sheet` | `events` |
| sends the event twice | `escape-closes-only-what-was-opened-from-inside` | `events` |
| sends the event twice | `a-press-closes-only-what-was-opened-from-inside` | `events` |
| sends the event twice | `each-change-sends-one-event-after-it` | `events` `openAtEvent` |
| sends the event twice | `the-event-cannot-be-stopped` | `events` |
| sends the event twice | `taken-out-of-the-page-while-open` | `events` |
| sends the event twice | `the-button-goes-while-it-is-open` | `events` |
| sends the event twice | `the-button-is-hidden-while-the-sheet-is-open` | `events` |
| sends the event twice | `the-event-bubbles` | `events` `bubbled` |
| sends the event before the change | `each-change-sends-one-event-after-it` | `openAtEvent` |
| calls every closing Escape | `the-window-changes-while-it-is-closed` | `readings` `events` |
| calls every closing Escape | `enter-opens-and-closes` | `events` |
| calls every closing Escape | `a-blank-opens-and-closes` | `events` |
| calls every closing Escape | `wide-a-press-beside-leaves-the-focus-where-it-put-it` | `events` |
| calls every closing Escape | `narrow-a-press-beside-gives-the-focus-to-the-button` | `events` |
| calls every closing Escape | `it-closes-when-the-focus-goes-on-at-the-end` | `events` |
| calls every closing Escape | `it-closes-when-the-focus-goes-back-past-the-button` | `events` |
| calls every closing Escape | `a-link-followed-in-place-closes-it` | `events` |
| calls every closing Escape | `the-page-can-move-the-focus-on-from-a-link` | `events` |
| calls every closing Escape | `close-closes-the-sheet` | `events` |
| calls every closing Escape | `each-change-sends-one-event-after-it` | `events` |
| lets the page stop the event | `the-event-cannot-be-stopped` | `readings` `events` |
| does not show added content | `content-and-label-change-while-it-is-open` | `reachable` |
| keeps the old name and heading | `content-and-label-change-while-it-is-open` | `heading` `name` |
| keeps the old name and heading | `a-label-changed-later-is-never-markup` | `name` `heading` |
| moves the focus when content changes | `content-and-label-change-while-it-is-open` | `focused` |
| keeps the page locked after it is removed | `taken-out-of-the-page-while-open` | `pointerReaches` `pageScrolls` |
| stays open when the button goes | `the-button-goes-while-it-is-open` | `shown` `openProperty` `focused` |
| stays open when the button goes | `the-button-is-hidden-while-the-sheet-is-open` | `shown` `openProperty` `focused` `pointerReaches` |
| sends an event when the button goes | `the-button-goes-while-it-is-open` | `events` |
| sends an event when the button goes | `the-button-is-hidden-while-the-sheet-is-open` | `events` |
| leaves the focus nowhere when the button goes | `the-button-goes-while-it-is-open` | `focused` |
| leaves the focus nowhere when the button goes | `the-button-is-hidden-while-the-sheet-is-open` | `focused` |
| moves although the reader asks for less | `no-movement-when-the-reader-asks-for-less` | `moved` |
| hides the content without script | `without-script-the-content-follows-the-button` | `seenOrder` |
| gives no part names | `the-part-names-for-styling` | `parts` |
| makes the Close control too small | `close-is-large-enough` | `smallTargets` |
| does not let the event bubble | `the-event-bubbles` | `bubbled` |
| lets Shift with Tab leave the sheet from the first place | `shift-tab-from-the-first-place-stays-in-the-sheet` | `focusInPanel` |
| lets Shift with Tab leave the sheet from the heading | `shift-tab-from-the-heading-stays-in-the-sheet` | `focusInPanel` |
| leaves the focus on the button in a sheet without a label | `without-a-label-the-focus-goes-to-the-heading` | `focused` |
| leaves the focus where it was when the page opens a sheet without a label | `without-a-label-a-sheet-that-the-page-opens-takes-the-focus` | `focused` |
| leaves a focus elsewhere on the page behind the sheet when the form changes | `narrow-a-focus-elsewhere-on-the-page-goes-to-the-heading` | `focused` `focusInPanel` |
| reads a changed label as markup | `a-label-changed-later-is-never-markup` | `name` `heading` `noElement` |
| reads the label as markup | `a-label-is-never-markup` | `name` `heading` `noElement` |
| reads the label as markup | `a-label-changed-later-is-never-markup` | `name` `heading` `noElement` |
| reads the words of the button as markup | `the-buttons-words-are-never-markup` | `name` `heading` `noElement` |
| does not read narrow-below | `above-a-button-in-a-bar-with-narrow-below-0` | `form` `role` `above` `byButton` `pointerReaches` |
| opens away from its button | `above-a-button-in-a-bar-with-narrow-below-0` | `byButton` |
| leaves the window | `above-a-button-in-a-bar-with-narrow-below-0` | `inWindow` |
| keeps the page behind out of reach in the wide form | `above-a-button-in-a-bar-with-narrow-below-0` | `pointerReaches` |
| tells the wide form as a dialog | `above-a-button-in-a-bar-with-narrow-below-0` | `role` |
| does not open on a press | `above-a-button-in-a-bar-with-narrow-below-0` | `shown` `form` `role` `above` `inWindow` `byButton` `reachable` |
| opens below a button at the lower edge | `above-a-button-in-a-bar-with-narrow-below-0` | `above` `inWindow` |
| reads a narrow-below of zero as none | `above-a-button-in-a-bar-with-narrow-below-0` | `form` `role` `above` `byButton` `pointerReaches` |
| squeezes the panel into the little room below | `above-a-button-in-a-bar-with-narrow-below-0` | `above` `reachable` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input,
and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`popoverSuite` from `@webeverything/conformance-vectors`.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| PO-1 | `the-button-is-told-whether-it-is-open` `no-button-warns` `of-two-buttons-the-first-counts` | what the warning says; what a second button does besides not opening the panel; a button that comes later |
| PO-2 | `the-buttons-words-name-the-panel` `the-label-comes-before-the-buttons-words` `the-label-is-the-heading-of-the-sheet` `the-buttons-words-are-the-heading-of-the-sheet` `neither-label-nor-words-warns` | the name of a button that is named in other ways than its words |
| PO-3 | `above-a-button-in-a-bar-with-narrow-below-0` `just-below-600-is-a-sheet` `at-600-it-lies-beside` `narrow-below-moves-the-limit-up` `at-narrow-below-it-lies-beside` `a-narrow-below-that-cannot-be-read-is-the-default` `the-window-becomes-narrow-while-it-is-open` `the-window-becomes-wide-while-it-is-open` `narrow-the-focus-goes-from-the-button-to-the-heading` `narrow-a-focus-elsewhere-on-the-page-goes-to-the-heading` `wide-the-focus-goes-from-the-heading-to-the-button` `wide-the-focus-goes-from-close-to-the-button` `the-window-changes-while-it-is-closed` | a `narrow-below` below zero |
| PO-4 | `above-a-button-in-a-bar-with-narrow-below-0` `wide-it-lies-over-the-page-beside-its-button` `it-is-not-cut-off-by-what-it-stands-in` `it-stays-in-the-window` `long-content-scrolls-inside-the-panel` `wide-the-page-behind-stays-usable` `wide-it-is-a-named-group-after-the-button` `tab-goes-from-the-button-into-the-panel` | on which side of the button it lies where it has room on more than one; whether it leaves a bar that its button stands in free; whether the wide form has a control of the part's own, such as Close |
| PO-5 | `narrow-the-page-behind-is-out-of-reach` `the-sheet-stands-at-the-lower-edge-with-close` `tab-stays-in-the-sheet` `long-content-scrolls-inside-the-sheet` `shift-tab-from-the-first-place-stays-in-the-sheet` `shift-tab-from-the-heading-stays-in-the-sheet` | how high the sheet is; where Close is seen (in the `Tab` order it comes before the content, as in the Dialog's case); where in the sheet `Shift` with `Tab` puts the focus; the browser's own controls |
| PO-6 | `a-press-opens-and-the-focus-stays-on-the-button` `enter-opens-and-closes` `a-blank-opens-and-closes` `autofocus-takes-the-focus-at-the-buttons-opening` `autofocus-takes-no-focus-when-the-page-opens-it` `in-the-sheet-the-focus-goes-to-the-heading` `in-the-sheet-autofocus-takes-the-focus` `a-sheet-that-the-page-opens-takes-the-focus` `a-sheet-that-the-page-opens-looks-for-autofocus` `without-a-label-the-focus-goes-to-the-heading` `without-a-label-a-sheet-that-the-page-opens-takes-the-focus` | closing by a press on the button in the sheet, where the button is behind it |
| PO-7 | `escape-closes-the-panel-and-not-what-it-stands-in` `escape-closes-the-sheet` `wide-a-press-beside-leaves-the-focus-where-it-put-it` `narrow-a-press-beside-gives-the-focus-to-the-button` `it-closes-when-the-focus-goes-on-at-the-end` `it-closes-when-the-focus-goes-back-past-the-button` `another-window-does-not-close-it` `a-link-followed-in-place-closes-it` `the-page-can-move-the-focus-on-from-a-link` `a-link-with-a-modifier-key-leaves-it-open` `a-link-that-opens-a-new-tab-leaves-it-open` `a-click-that-the-page-cancels-leaves-it-open` `another-press-inside-leaves-it-open` `close-closes-the-sheet` `escape-closes-only-what-was-opened-from-inside` `a-press-closes-only-what-was-opened-from-inside` | a press that began inside and ended outside; the system's own back gesture; where the focus is after a click that the page cancels |
| PO-8 | `the-property-opens-and-closes-without-an-event` `the-attribute-opens-and-closes-without-an-event` `open-from-the-start` `each-change-sends-one-event-after-it` `the-event-cannot-be-stopped` `the-event-bubbles` | where the focus goes when the page closes the panel while the focus is in it |
| PO-9 | `content-and-label-change-while-it-is-open` `taken-out-of-the-page-while-open` `the-button-goes-while-it-is-open` `the-button-is-hidden-while-the-sheet-is-open` `a-label-is-never-markup` `a-label-changed-later-is-never-markup` `the-buttons-words-are-never-markup` `no-movement-when-the-reader-asks-for-less` `without-script-the-content-follows-the-button` `the-part-names-for-styling` `close-is-large-enough` | that a page hides no word (PP-3), and colours and dark pages (PP-5): both are asked of the page that styles the part, no case and no other test here covers them, and a person checks them on the finished page with its theme; a part that is put back after it was taken out; the focus when the button goes while the focus is outside the part |
