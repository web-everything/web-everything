# Dialog: how to grade an implementation

Suite: `dialog.vectors.ts`, rules DG-1 to DG-11 of the Dialog page, for the dialog in the middle of the page that holds
the reader until it is closed. A case asks only for what a reader, a developer or a page can observe. It never asks for
class names or a markup shape.

## Words

A **dialog** is one such part. The **page behind** is everything of the page outside the dialog. **Actions** are the
buttons at the end of the dialog. A dialog is **shown** from its opening to its closing: it is one of the open dialogs,
also while another lies over it and holds the reader. Only the one on top can be used. **Told** means given
to assistive technology. A **press beside** is a pointer pressed and let go outside the dialog. The reader's own ways to
close are `Escape`, a press beside and the control named Close.

## Steps

- `render`: build the page and wait until it is drawn. The page has a button `opener`, a second button `behind`, main
  content, and more content than the window is high. It holds one dialog, `first`, closed. `attributes` are its
  settings (`label`, and `open`, which is `true` when the page has it from the start), `content` its content and `actions` its actions, in order, each with an `id` and its `words`. A
  `kind` of `field` is a text field, `button` a button that does nothing by itself, `text` running text, `form-button` a
  button with the value `value` in a form with `method="dialog"` (the `form-button`s of one dialog stand in the same
  form, in their order), `library-button` a Button of the Button block with `type="submit"` and the value `value` in that
  same form (on a platform without that block, the case is reported as incomplete), and `send-button` the button of another form of the
  page's own, which the page records and then keeps from leaving the page. `autofocus` marks an element with
  `autofocus`. `main: false` is a page without main content. `raised: true` puts something on the page that stands above
  the rest of it. `width: narrow` is a window 320 CSS pixels wide; `textSize: large` is text at twice the usual size;
  `motion: reduced` is a reader who asks for less movement. Set everything before the parts are connected. At the start
  the focus is nowhere.
- `render-second`: the page adds a second dialog, `second`, closed, built the same way; then wait until it is drawn.
  With `inside: first` it stands in the content of `first`, and the page opens it from there.
- `focus`: the reader moves the focus to the button `on` of the page.
- `press-page`: the reader presses the button `on` of the page with a pointer, and the page then sets `open` of `first`.
  `takesFocus: false` is a browser that gives a pressed button no focus: the focus stays where it was. On a browser that
  does focus it, the driver puts the focus back before the page sets `open`.
- `set`: the page sets the property `property` of the dialog `of` (without `of`: `first`) to `to`.
- `change`: the page changes those settings of `first`; `true` sets a setting with no value of its own, `null` takes it
  away. Then wait until it is drawn.
- `tab`: press `Tab` once. When the focus leaves to the browser's own controls, press again until it is back in the page.
- `press`: press with a pointer the element `on` of the dialog on top; `close` is its control named Close.
- `press-beside`: press beside the dialog on top, on a place where the page behind has nothing to press.
- `drag`: press the pointer inside the dialog, move it outside and let go.
- `key`: press that key where the focus is.
- `back`: the system's own way to go back or cancel, such as the back gesture of a phone.
- `stop`: from now on the page stops every event of that name: `dialog-cancel`, or `submit` of the forms in a dialog.
- `type`: the reader types `words` into the field `on`.
- `add`: the page adds that item after the last one of the content; then wait until it is drawn.
- `remove-dialog`: the page takes the dialog on top out of the page.
- `put-back`: the page puts that dialog back where it was; then wait until it is drawn.
- `remove`: the page takes the element `id` of the page out of it.
- `read`: note now, for `readings`, the keys named in `of`.

Wait until the part has finished after each step. A press on a button or a field gives it the focus; where the platform does not focus a button on a press, the driver
does so as part of the step. A step with nothing to act on is still tried, and then does nothing.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built page, never
taken from `expect`. Lists of elements are their ids. Prove the driver first: for each key, one sample that breaks that
key MUST fail.

| Key | The driver returns |
|---|---|
| `shown` | the dialogs that are shown, the lowest first |
| `openProperty` | what the page reads as the property `open` of `first` |
| `focusIn` | the dialog on top, when the focus is in it; `null`: the focus is in none |
| `title` | the words seen as the title of the dialog on top; empty: none; `null`: no dialog is shown |
| `name` | the accessible name of the dialog on top; empty: none; `null`: no dialog is shown |
| `warned` | whether the developer was given a warning about a dialog |
| `closeSeen` | whether the dialog on top has a control named Close in sight; `null`: no dialog is shown |
| `pointerReaches` | which of `opener` and `behind`, as far as they are on the page, a pointer can press |
| `readerReaches` | which of `opener` and `behind`, as far as they are on the page, are told to assistive technology |
| `onTop` | whether nothing of the page lies over the dialog on top; `null`: no dialog is shown |
| `pageScrolls` | whether the reader can scroll the page behind, by wheel, finger or keys |
| `focused` | where the focus is: `title`, `close`, the id of an element, `main` (the main content of the page), `start` (the start of the page: the next `Tab` reaches the first thing on it); `null`: nowhere |
| `events` | the events `dialog-opened`, `dialog-cancel` and `dialog-closed` heard on the dialogs themselves, in order, from the start of the case, each one listed, also when the same name comes twice |
| `bubbled` | those of these events that a listener on the parent of the dialog heard too, in order |
| `closedOrder` | the dialogs in the order in which their `dialog-closed` was heard |
| `reasons` | the `detail.reason` of each `dialog-closed`, in order; `null`: none was given |
| `cancelReasons` | the `detail.reason` of each `dialog-cancel`, in order; `null`: none was given |
| `tabReached` | where the focus was after each of the first three `tab` steps, in the words of `focused`, sorted alphabetically; a place reached twice stands twice |
| `tabAgain` | whether the fourth `tab` step put the focus where the first one did |
| `contentFirst` | whether a `tab` step put the focus on `note` before any put it on `done`, wherever Close stands |
| `focusAtClosed` | for each `dialog-closed`, in order, where the focus was when the page heard it, in the words of `focused` |
| `typed` | the text that is in the field `note`; empty: none |
| `returnValue` | what the page reads as `returnValue` of `first`; empty: nothing |
| `submitted` | the send buttons whose forms the page saw sent, in order |
| `inSight` | of `title`, `close` and the actions of the dialog on top, those that are seen without scrolling; `null`: no dialog is shown |
| `reachable` | the content items of the dialog on top of which the reader can bring every part into view, not necessarily all at once, by looking or by scrolling inside the dialog. Each line of a text MUST be whole in sight at some moment, and no text may need a sideways scroll; `null`: no dialog is shown |
| `inWindow` | whether the whole dialog on top lies inside the window, so that nothing needs a sideways scroll; `null`: no dialog is shown |
| `smallTargets` | of `close` and the actions, those smaller than 24 by 24 CSS pixels (or the platform's own unit) that no exception of the rule allows; `null`: no dialog is shown |
| `moved` | whether anything moved or faded while a dialog opened or closed |
| `parts` | which of the part names `panel`, `title`, `close`, `content` and `actions`, in that order, the page can style the dialog on top by, from outside (on the web, `::part()`) |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

Inside `readings`: `shown`, `openProperty`, `title`, `focused`, `focusIn`, `events`, `returnValue`, `pointerReaches`,
`readerReaches` and `pageScrolls`, as above.

`closeSeen`, `pointerReaches`, `onTop`, `pageScrolls`, `inSight`, `reachable`, `inWindow`, `smallTargets` and `moved`
need a real browser or a screen. On a platform without a web page, a driver maps a dialog, its buttons and the page
behind to what that platform has, and the part names to that platform's own way of styling a part. A case with a key that
a driver cannot read is reported as incomplete, with the name of each such key, and never as passed.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line, and no others, in the case of
that line, and MUST pass every case for which it has no line.
The case names are short for `dialog/modal/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| shows no title | `the-label-is-the-title-and-the-name` | `title` |
| shows no title | `long-content-scrolls-inside` | `inSight` |
| shows no title | `narrow-with-large-text` | `inSight` |
| shows no title | `content-and-label-change-while-open` | `readings` `title` |
| does not name the dialog by the label | `the-label-is-the-title-and-the-name` | `name` |
| does not name the dialog by the label | `content-and-label-change-while-open` | `name` |
| does not warn about a missing label | `no-label-warns` | `warned` |
| warns although the dialog has a label | `the-label-is-the-title-and-the-name` | `warned` |
| does not open by the property | `the-label-is-the-title-and-the-name` | `title` `name` `closeSeen` |
| does not open by the property | `opened-by-property` | `shown` `openProperty` `events` |
| does not open by the property | `the-page-behind-is-out-of-reach` | `pointerReaches` `readerReaches` `onTop` |
| does not open by the property | `the-page-behind-does-not-scroll` | `pageScrolls` |
| does not open by the property | `the-focus-goes-to-the-title` | `focused` |
| does not open by the property | `the-focus-goes-to-autofocus` | `focused` |
| does not open by the property | `without-a-title-the-focus-goes-to-close` | `focused` |
| does not open by the property | `tab-stays-in-the-dialog` | `tabReached` `tabAgain` `contentFirst` |
| does not open by the property | `the-close-control-closes` | `readings` `events` `reasons` `focusAtClosed` |
| does not open by the property | `escape-closes` | `readings` `events` `reasons` |
| does not open by the property | `a-press-beside-closes` | `readings` `events` `reasons` |
| does not open by the property | `a-press-begun-inside-does-not-close` | `shown` `events` |
| does not open by the property | `gone-and-a-dialog-below` | `readings` `shown` `focusIn` |
| does not open by the property | `escape-stopped` | `shown` `openProperty` `events` `cancelReasons` `typed` `focused` |
| does not open by the property | `a-press-beside-stopped` | `shown` `events` `cancelReasons` `typed` `focused` |
| does not open by the property | `the-close-control-stopped` | `shown` `events` `cancelReasons` `typed` `focused` |
| does not open by the property | `the-back-gesture-is-asked-first` | `shown` `events` `cancelReasons` |
| does not open by the property | `closed-by-property-asks-nothing` | `readings` `events` `reasons` `focusAtClosed` |
| does not open by the property | `the-earlier-element-is-gone` | `readings` `focused` `focusAtClosed` |
| does not open by the property | `gone-and-no-main-content` | `readings` `focused` `focusAtClosed` |
| does not open by the property | `a-dialog-form-closes-with-the-value` | `readings` `returnValue` `events` `reasons` |
| does not open by the property | `a-form-sends-no-cancel` | `readings` `events` |
| does not open by the property | `a-form-that-the-page-stops` | `shown` `openProperty` `events` |
| does not open by the property | `the-value-is-empty-at-each-opening` | `readings` |
| does not open by the property | `another-form-works-as-anywhere` | `shown` `events` `submitted` |
| does not open by the property | `escape-closes-the-one-on-top` | `readings` `shown` `focused` |
| does not open by the property | `a-press-beside-closes-the-one-on-top` | `readings` `shown` `focused` |
| does not open by the property | `the-page-closes-the-lower-one` | `readings` `closedOrder` `reasons` |
| does not open by the property | `long-content-scrolls-inside` | `inSight` `reachable` `inWindow` `pageScrolls` |
| does not open by the property | `narrow-with-large-text` | `inSight` `reachable` `inWindow` `smallTargets` |
| does not open by the property | `content-and-label-change-while-open` | `readings` `title` `name` `reachable` `focused` `typed` |
| does not open by the property | `removed-while-open` | `readings` |
| does not open by the property | `put-back-it-is-open-again` | `readings` `shown` `openProperty` `pointerReaches` |
| does not open by the property | `no-movement-when-the-reader-asks-for-less` | `readings` |
| does not open by the property | `the-part-names-for-styling` | `shown` `parts` |
| does not open by the property | `the-events-do-not-bubble` | `events` |
| does not open by the attribute | `open-from-the-start` | `shown` `openProperty` `pointerReaches` |
| does not open by the attribute | `opened-by-attribute` | `shown` `openProperty` `events` |
| does not open by the attribute | `closed-by-attribute-asks-nothing` | `readings` `events` `reasons` |
| says it is closed while it is shown | `open-from-the-start` | `openProperty` |
| says it is closed while it is shown | `opened-by-property` | `openProperty` |
| says it is closed while it is shown | `opened-by-attribute` | `openProperty` |
| says it is closed while it is shown | `escape-stopped` | `openProperty` |
| says it is closed while it is shown | `closed-by-attribute-asks-nothing` | `readings` |
| says it is closed while it is shown | `a-form-that-the-page-stops` | `openProperty` |
| says it is closed while it is shown | `put-back-it-is-open-again` | `openProperty` |
| sends no dialog-opened | `opened-by-property` | `events` |
| sends no dialog-opened | `opened-by-attribute` | `events` |
| sends no dialog-opened | `the-close-control-closes` | `events` |
| sends no dialog-opened | `escape-closes` | `events` |
| sends no dialog-opened | `a-press-beside-closes` | `events` |
| sends no dialog-opened | `a-press-begun-inside-does-not-close` | `events` |
| sends no dialog-opened | `escape-stopped` | `events` |
| sends no dialog-opened | `a-press-beside-stopped` | `events` |
| sends no dialog-opened | `the-close-control-stopped` | `events` |
| sends no dialog-opened | `the-back-gesture-is-asked-first` | `events` |
| sends no dialog-opened | `closed-by-property-asks-nothing` | `events` |
| sends no dialog-opened | `closed-by-attribute-asks-nothing` | `events` |
| sends no dialog-opened | `a-dialog-form-closes-with-the-value` | `events` |
| sends no dialog-opened | `a-form-sends-no-cancel` | `events` |
| sends no dialog-opened | `a-form-that-the-page-stops` | `events` |
| sends no dialog-opened | `another-form-works-as-anywhere` | `events` |
| sends no dialog-opened | `put-back-it-is-open-again` | `readings` |
| sends no dialog-opened | `the-events-do-not-bubble` | `events` |
| sends dialog-opened twice | `opened-by-property` | `events` |
| sends dialog-opened twice | `opened-by-attribute` | `events` |
| sends dialog-opened twice | `the-close-control-closes` | `events` |
| sends dialog-opened twice | `escape-closes` | `events` |
| sends dialog-opened twice | `a-press-beside-closes` | `events` |
| sends dialog-opened twice | `a-press-begun-inside-does-not-close` | `events` |
| sends dialog-opened twice | `escape-stopped` | `events` |
| sends dialog-opened twice | `a-press-beside-stopped` | `events` |
| sends dialog-opened twice | `the-close-control-stopped` | `events` |
| sends dialog-opened twice | `the-back-gesture-is-asked-first` | `events` |
| sends dialog-opened twice | `closed-by-property-asks-nothing` | `events` |
| sends dialog-opened twice | `closed-by-attribute-asks-nothing` | `events` |
| sends dialog-opened twice | `a-dialog-form-closes-with-the-value` | `events` |
| sends dialog-opened twice | `a-form-sends-no-cancel` | `events` |
| sends dialog-opened twice | `a-form-that-the-page-stops` | `events` |
| sends dialog-opened twice | `another-form-works-as-anywhere` | `events` |
| sends dialog-opened twice | `put-back-it-is-open-again` | `readings` |
| sends dialog-opened twice | `the-events-do-not-bubble` | `events` |
| lets the pointer reach the page behind | `open-from-the-start` | `pointerReaches` |
| lets the pointer reach the page behind | `the-page-behind-is-out-of-reach` | `pointerReaches` |
| lets the pointer reach the page behind | `removed-while-open` | `readings` |
| lets the pointer reach the page behind | `put-back-it-is-open-again` | `pointerReaches` |
| lets assistive technology reach the page behind | `the-page-behind-is-out-of-reach` | `readerReaches` |
| lets assistive technology reach the page behind | `removed-while-open` | `readings` |
| lets the page behind scroll | `the-page-behind-does-not-scroll` | `pageScrolls` |
| lets the page behind scroll | `long-content-scrolls-inside` | `pageScrolls` |
| lets the page behind scroll | `removed-while-open` | `readings` |
| opens under what stands high on the page | `the-page-behind-is-out-of-reach` | `onTop` |
| does not move the focus into the dialog | `the-focus-goes-to-the-title` | `focused` |
| does not move the focus into the dialog | `the-focus-goes-to-autofocus` | `focused` |
| does not move the focus into the dialog | `without-a-title-the-focus-goes-to-close` | `focused` |
| does not move the focus into the dialog | `gone-and-a-dialog-below` | `readings` |
| puts the focus on Close first | `the-focus-goes-to-the-title` | `focused` |
| does not look for autofocus | `the-focus-goes-to-autofocus` | `focused` |
| lets Tab leave the dialog | `tab-stays-in-the-dialog` | `tabAgain` |
| reaches the actions before the content | `tab-stays-in-the-dialog` | `contentFirst` |
| shows no Close control | `the-label-is-the-title-and-the-name` | `closeSeen` |
| shows no Close control | `tab-stays-in-the-dialog` | `tabReached` `tabAgain` |
| shows no Close control | `the-close-control-closes` | `shown` `openProperty` `events` `reasons` `focused` `focusAtClosed` |
| shows no Close control | `the-close-control-stopped` | `events` `cancelReasons` `focused` |
| shows no Close control | `long-content-scrolls-inside` | `inSight` |
| shows no Close control | `narrow-with-large-text` | `inSight` |
| does not close on Close | `the-close-control-closes` | `shown` `openProperty` `events` `reasons` `focused` `focusAtClosed` |
| does not close on Close | `the-close-control-stopped` | `events` `cancelReasons` |
| does not close on Escape | `escape-closes` | `shown` `events` `reasons` `focused` |
| does not close on Escape | `back-to-the-control-pressed-last` | `shown` `focused` |
| does not close on Escape | `gone-and-a-dialog-below` | `shown` `focusIn` |
| does not close on Escape | `escape-stopped` | `events` `cancelReasons` |
| does not close on Escape | `the-earlier-element-is-gone` | `shown` `focused` `focusAtClosed` |
| does not close on Escape | `gone-and-no-main-content` | `shown` `focused` `focusAtClosed` |
| does not close on Escape | `the-value-is-empty-at-each-opening` | `shown` |
| does not close on Escape | `escape-closes-the-one-on-top` | `shown` `focused` |
| does not close on Escape | `no-movement-when-the-reader-asks-for-less` | `shown` |
| does not close on Escape | `the-events-do-not-bubble` | `events` |
| does not close on a press beside | `a-press-beside-closes` | `shown` `events` `reasons` `focused` |
| does not close on a press beside | `a-press-beside-stopped` | `events` `cancelReasons` |
| does not close on a press beside | `a-press-beside-closes-the-one-on-top` | `shown` `focused` |
| closes on a press that began inside | `a-press-begun-inside-does-not-close` | `shown` `events` |
| sends no dialog-cancel | `the-close-control-closes` | `events` |
| sends no dialog-cancel | `escape-closes` | `events` |
| sends no dialog-cancel | `a-press-beside-closes` | `events` |
| sends no dialog-cancel | `escape-stopped` | `shown` `openProperty` `events` `cancelReasons` `focused` |
| sends no dialog-cancel | `a-press-beside-stopped` | `shown` `events` `cancelReasons` `focused` |
| sends no dialog-cancel | `the-close-control-stopped` | `shown` `events` `cancelReasons` `focused` |
| sends no dialog-cancel | `the-back-gesture-is-asked-first` | `shown` `events` `cancelReasons` |
| sends no dialog-cancel | `the-events-do-not-bubble` | `events` |
| closes although the page stopped it | `escape-stopped` | `shown` `openProperty` `events` `focused` |
| closes although the page stopped it | `a-press-beside-stopped` | `shown` `events` `focused` |
| closes although the page stopped it | `the-close-control-stopped` | `shown` `events` `focused` |
| closes although the page stopped it | `the-back-gesture-is-asked-first` | `shown` `events` |
| loses the content when stopped | `escape-stopped` | `typed` |
| loses the content when stopped | `a-press-beside-stopped` | `typed` |
| loses the content when stopped | `the-close-control-stopped` | `typed` |
| moves the focus when stopped | `escape-stopped` | `focused` |
| moves the focus when stopped | `a-press-beside-stopped` | `focused` |
| moves the focus when stopped | `the-close-control-stopped` | `focused` |
| does not ask on the back gesture | `the-back-gesture-is-asked-first` | `shown` `events` `cancelReasons` |
| asks before the page closes it | `closed-by-property-asks-nothing` | `shown` `events` `reasons` `focused` `focusAtClosed` |
| asks before the page closes it | `closed-by-attribute-asks-nothing` | `shown` `openProperty` `events` `reasons` `focused` |
| asks before the page closes it | `the-page-closes-the-lower-one` | `cancelReasons` |
| asks before a form closes it | `a-dialog-form-closes-with-the-value` | `events` |
| asks before a form closes it | `a-form-sends-no-cancel` | `events` `cancelReasons` |
| does not close when the property is set to false | `closed-by-property-asks-nothing` | `shown` `events` `reasons` `focused` `focusAtClosed` |
| does not close when the property is set to false | `the-page-closes-the-lower-one` | `shown` `closedOrder` `reasons` `pointerReaches` `focused` |
| does not close when the attribute is taken away | `closed-by-attribute-asks-nothing` | `shown` `openProperty` `events` `reasons` `focused` |
| says it is open after it closed | `the-close-control-closes` | `openProperty` |
| says it is open after it closed | `closed-by-attribute-asks-nothing` | `openProperty` |
| says it is open after it closed | `a-dialog-form-closes-with-the-value` | `openProperty` |
| does not say why it closed | `the-close-control-closes` | `reasons` |
| does not say why it closed | `escape-closes` | `reasons` |
| does not say why it closed | `a-press-beside-closes` | `reasons` |
| does not say why it closed | `closed-by-property-asks-nothing` | `reasons` |
| does not say why it closed | `closed-by-attribute-asks-nothing` | `reasons` |
| does not say why it closed | `a-dialog-form-closes-with-the-value` | `reasons` |
| does not say why it closed | `the-page-closes-the-lower-one` | `reasons` |
| calls Escape a press beside | `escape-closes` | `reasons` |
| calls Escape a press beside | `escape-stopped` | `cancelReasons` |
| calls a press beside the Close control | `a-press-beside-closes` | `reasons` |
| calls a press beside the Close control | `a-press-beside-stopped` | `cancelReasons` |
| calls the Close control Escape | `the-close-control-closes` | `reasons` |
| calls the Close control Escape | `the-close-control-stopped` | `cancelReasons` |
| leaves the focus nowhere after closing | `the-close-control-closes` | `focused` `focusAtClosed` |
| leaves the focus nowhere after closing | `escape-closes` | `focused` |
| leaves the focus nowhere after closing | `a-press-beside-closes` | `focused` |
| leaves the focus nowhere after closing | `back-to-the-control-pressed-last` | `focused` |
| leaves the focus nowhere after closing | `gone-and-a-dialog-below` | `focusIn` |
| leaves the focus nowhere after closing | `closed-by-property-asks-nothing` | `focused` `focusAtClosed` |
| leaves the focus nowhere after closing | `closed-by-attribute-asks-nothing` | `focused` |
| leaves the focus nowhere after closing | `the-earlier-element-is-gone` | `focused` `focusAtClosed` |
| leaves the focus nowhere after closing | `gone-and-no-main-content` | `focused` `focusAtClosed` |
| leaves the focus nowhere after closing | `a-dialog-form-closes-with-the-value` | `focused` |
| leaves the focus nowhere after closing | `escape-closes-the-one-on-top` | `focused` |
| leaves the focus nowhere after closing | `a-press-beside-closes-the-one-on-top` | `focused` |
| leaves the focus nowhere after closing | `the-page-closes-the-lower-one` | `focused` |
| gives the focus back only when the reader closes | `closed-by-property-asks-nothing` | `focused` `focusAtClosed` |
| gives the focus back only when the reader closes | `closed-by-attribute-asks-nothing` | `focused` |
| gives the focus back only when the reader closes | `a-dialog-form-closes-with-the-value` | `focused` |
| gives the focus back only when the reader closes | `the-page-closes-the-lower-one` | `focused` |
| leaves the focus nowhere when the earlier element is gone | `gone-and-a-dialog-below` | `focusIn` |
| leaves the focus nowhere when the earlier element is gone | `the-earlier-element-is-gone` | `focused` `focusAtClosed` |
| leaves the focus nowhere when the earlier element is gone | `gone-and-no-main-content` | `focused` `focusAtClosed` |
| goes to the start although there is main content | `the-earlier-element-is-gone` | `focused` `focusAtClosed` |
| goes to main content that is not there | `gone-and-no-main-content` | `focused` `focusAtClosed` |
| sends dialog-closed before the focus is back | `the-close-control-closes` | `focusAtClosed` |
| sends dialog-closed before the focus is back | `closed-by-property-asks-nothing` | `focusAtClosed` |
| sends dialog-closed before the focus is back | `the-earlier-element-is-gone` | `focusAtClosed` |
| sends dialog-closed before the focus is back | `gone-and-no-main-content` | `focusAtClosed` |
| sends dialog-closed twice | `the-close-control-closes` | `events` `reasons` `focusAtClosed` |
| sends dialog-closed twice | `escape-closes` | `events` `reasons` |
| sends dialog-closed twice | `a-press-beside-closes` | `events` `reasons` |
| sends dialog-closed twice | `closed-by-property-asks-nothing` | `events` `reasons` `focusAtClosed` |
| sends dialog-closed twice | `closed-by-attribute-asks-nothing` | `events` `reasons` |
| sends dialog-closed twice | `the-earlier-element-is-gone` | `focusAtClosed` |
| sends dialog-closed twice | `gone-and-no-main-content` | `focusAtClosed` |
| sends dialog-closed twice | `a-dialog-form-closes-with-the-value` | `events` `reasons` |
| sends dialog-closed twice | `a-form-sends-no-cancel` | `events` |
| sends dialog-closed twice | `the-page-closes-the-lower-one` | `closedOrder` `reasons` |
| sends dialog-closed twice | `the-events-do-not-bubble` | `events` |
| does not close for a dialog form | `a-dialog-form-closes-with-the-value` | `shown` `openProperty` `returnValue` `events` `reasons` `focused` |
| does not close for a dialog form | `a-form-sends-no-cancel` | `shown` `events` |
| does not close for a dialog form | `the-value-is-empty-at-each-opening` | `readings` |
| does not take the value of the pressed button | `a-dialog-form-closes-with-the-value` | `returnValue` |
| does not take the value of the pressed button | `the-value-is-empty-at-each-opening` | `readings` |
| closes for every form | `another-form-works-as-anywhere` | `shown` `events` |
| keeps other forms from sending | `another-form-works-as-anywhere` | `submitted` |
| closes every dialog on Escape | `gone-and-a-dialog-below` | `shown` `focusIn` |
| closes every dialog on Escape | `escape-closes-the-one-on-top` | `shown` `focused` |
| closes every dialog on a press beside | `a-press-beside-closes-the-one-on-top` | `shown` `focused` |
| lets long content push the actions out of sight | `long-content-scrolls-inside` | `inSight` |
| lets long content push the actions out of sight | `narrow-with-large-text` | `inSight` |
| cuts off long content | `long-content-scrolls-inside` | `reachable` |
| cuts off long content | `narrow-with-large-text` | `reachable` |
| grows past a narrow window | `narrow-with-large-text` | `inWindow` |
| makes the Close control too small | `narrow-with-large-text` | `smallTargets` |
| moves the focus when content changes | `content-and-label-change-while-open` | `focused` |
| keeps the old title | `content-and-label-change-while-open` | `title` |
| keeps the old name | `content-and-label-change-while-open` | `name` |
| does not show added content | `content-and-label-change-while-open` | `reachable` |
| keeps the page locked after it is removed | `removed-while-open` | `pointerReaches` `readerReaches` `pageScrolls` |
| moves although the reader asks for less | `no-movement-when-the-reader-asks-for-less` | `moved` |
| gives the panel no part name | `the-part-names-for-styling` | `parts` |
| gives the title no part name | `the-part-names-for-styling` | `parts` |
| gives the Close control no part name | `the-part-names-for-styling` | `parts` |
| gives the content no part name | `the-part-names-for-styling` | `parts` |
| gives the actions no part name | `the-part-names-for-styling` | `parts` |
| gives dialog-cancel no reason | `escape-stopped` | `cancelReasons` |
| gives dialog-cancel no reason | `a-press-beside-stopped` | `cancelReasons` |
| gives dialog-cancel no reason | `the-close-control-stopped` | `cancelReasons` |
| gives dialog-cancel no reason | `the-back-gesture-is-asked-first` | `cancelReasons` |
| calls the back gesture the Close control | `the-back-gesture-is-asked-first` | `cancelReasons` |
| calls closing by the page Escape | `closed-by-property-asks-nothing` | `reasons` |
| calls closing by the page Escape | `closed-by-attribute-asks-nothing` | `reasons` |
| calls closing by the page Escape | `the-page-closes-the-lower-one` | `reasons` |
| calls closing by a form a press beside | `a-dialog-form-closes-with-the-value` | `reasons` |
| does not open from the start | `open-from-the-start` | `shown` `openProperty` `pointerReaches` |
| puts the focus on a title that is not there | `without-a-title-the-focus-goes-to-close` | `focused` |
| returns to where the focus was, not to the control pressed last | `back-to-the-control-pressed-last` | `focused` |
| passes over the dialog below | `gone-and-a-dialog-below` | `focusIn` |
| closes although the page stopped the form | `a-form-that-the-page-stops` | `shown` `openProperty` `returnValue` `events` |
| keeps the value of the last closing | `the-value-is-empty-at-each-opening` | `readings` `returnValue` |
| leaves the one inside open when the page closes the lower one | `the-page-closes-the-lower-one` | `shown` `closedOrder` `reasons` `pointerReaches` |
| closes the lower one before the one inside it | `the-page-closes-the-lower-one` | `closedOrder` `focused` |
| sends dialog-closed when it is taken out | `put-back-it-is-open-again` | `readings` |
| is closed when it is put back | `put-back-it-is-open-again` | `shown` `openProperty` `pointerReaches` |
| lets the events bubble | `the-events-do-not-bubble` | `bubbled` |
| does not open by the property | `escape-stopped-twice` | `readings` `shown` `openProperty` `events` `cancelReasons` `typed` `focused` |
| does not open by the property | `a-press-beside-stopped-twice` | `readings` `shown` `openProperty` `events` `cancelReasons` `typed` `focused` |
| does not open by the property | `the-back-gesture-closes` | `readings` `events` `cancelReasons` `reasons` `focusAtClosed` |
| says it is closed while it is shown | `escape-stopped-twice` | `openProperty` |
| says it is closed while it is shown | `a-press-beside-stopped-twice` | `openProperty` |
| sends no dialog-opened | `escape-stopped-twice` | `readings` `events` |
| sends no dialog-opened | `a-press-beside-stopped-twice` | `readings` `events` |
| sends no dialog-opened | `the-back-gesture-closes` | `events` |
| sends dialog-opened twice | `escape-stopped-twice` | `readings` `events` |
| sends dialog-opened twice | `a-press-beside-stopped-twice` | `readings` `events` |
| sends dialog-opened twice | `the-back-gesture-closes` | `events` |
| does not close on Escape | `escape-stopped-twice` | `readings` `events` `cancelReasons` |
| does not close on a press beside | `a-press-beside-stopped-twice` | `readings` `events` `cancelReasons` |
| sends no dialog-cancel | `escape-stopped-twice` | `readings` `shown` `openProperty` `events` `cancelReasons` `focused` |
| sends no dialog-cancel | `a-press-beside-stopped-twice` | `readings` `shown` `openProperty` `events` `cancelReasons` `focused` |
| sends no dialog-cancel | `the-back-gesture-closes` | `events` `cancelReasons` |
| closes although the page stopped it | `escape-stopped-twice` | `readings` `shown` `openProperty` `events` `cancelReasons` `focused` |
| closes although the page stopped it | `a-press-beside-stopped-twice` | `readings` `shown` `openProperty` `events` `cancelReasons` `focused` |
| loses the content when stopped | `escape-stopped-twice` | `typed` |
| loses the content when stopped | `a-press-beside-stopped-twice` | `typed` |
| moves the focus when stopped | `escape-stopped-twice` | `focused` |
| moves the focus when stopped | `a-press-beside-stopped-twice` | `focused` |
| does not ask on the back gesture | `the-back-gesture-closes` | `events` `cancelReasons` |
| says it is open after it closed | `the-back-gesture-closes` | `openProperty` |
| does not say why it closed | `the-back-gesture-closes` | `reasons` |
| calls Escape a press beside | `escape-stopped-twice` | `cancelReasons` |
| calls a press beside the Close control | `a-press-beside-stopped-twice` | `cancelReasons` |
| leaves the focus nowhere after closing | `the-back-gesture-closes` | `focused` `focusAtClosed` |
| sends dialog-closed before the focus is back | `the-back-gesture-closes` | `focusAtClosed` |
| sends dialog-closed twice | `the-back-gesture-closes` | `events` `reasons` `focusAtClosed` |
| gives dialog-cancel no reason | `escape-stopped-twice` | `cancelReasons` |
| gives dialog-cancel no reason | `a-press-beside-stopped-twice` | `cancelReasons` |
| gives dialog-cancel no reason | `the-back-gesture-closes` | `cancelReasons` |
| calls the back gesture the Close control | `the-back-gesture-closes` | `cancelReasons` `reasons` |
| closes at the second Escape without asking | `escape-stopped-twice` | `shown` `openProperty` `events` `cancelReasons` `focused` |
| closes at the second press beside without asking | `a-press-beside-stopped-twice` | `shown` `openProperty` `events` `cancelReasons` `focused` |
| does not close on the back gesture | `the-back-gesture-closes` | `shown` `openProperty` `events` `reasons` `focused` `focusAtClosed` |
| calls a closing by the back gesture a press beside | `the-back-gesture-closes` | `reasons` |
| leaves the focus nowhere after the back gesture | `the-back-gesture-closes` | `focused` `focusAtClosed` |
| does not open by the property | `the-page-closes-the-lower-one-with-one-opened-from-it` | `readings` `closedOrder` |
| does not close when the property is set to false | `the-page-closes-the-lower-one-with-one-opened-from-it` | `shown` `closedOrder` |
| sends dialog-closed twice | `the-page-closes-the-lower-one-with-one-opened-from-it` | `closedOrder` |
| leaves the one inside open when the page closes the lower one | `the-page-closes-the-lower-one-with-one-opened-from-it` | `shown` `closedOrder` |
| closes the lower one before the one inside it | `the-page-closes-the-lower-one-with-one-opened-from-it` | `closedOrder` |
| takes the value of the first button of the form | `a-dialog-form-closes-with-the-value` | `returnValue` |
| closes first only those that stand inside the one the page closes | `the-page-closes-the-lower-one-with-one-opened-from-it` | `shown` `closedOrder` |
| does not open by the property | `closed-by-the-reader-it-reads-closed-and-opens-again` | `readings` `events` |
| does not open by the property | `a-button-of-the-library-gives-its-value` | `readings` `returnValue` `events` `reasons` |
| does not open by the attribute | `open-from-the-start-holds-the-reader-as-any-opening` | `shown` `focused` `readerReaches` `pageScrolls` |
| says it is closed while it is shown | `closed-by-the-reader-it-reads-closed-and-opens-again` | `readings` |
| sends no dialog-opened | `closed-by-the-reader-it-reads-closed-and-opens-again` | `events` |
| sends no dialog-opened | `a-button-of-the-library-gives-its-value` | `events` |
| sends dialog-opened twice | `closed-by-the-reader-it-reads-closed-and-opens-again` | `events` |
| sends dialog-opened twice | `a-button-of-the-library-gives-its-value` | `events` |
| lets assistive technology reach the page behind | `open-from-the-start-holds-the-reader-as-any-opening` | `readerReaches` |
| lets the page behind scroll | `open-from-the-start-holds-the-reader-as-any-opening` | `pageScrolls` |
| does not move the focus into the dialog | `open-from-the-start-holds-the-reader-as-any-opening` | `focused` |
| puts the focus on Close first | `open-from-the-start-holds-the-reader-as-any-opening` | `focused` |
| does not close on Escape | `closed-by-the-reader-it-reads-closed-and-opens-again` | `readings` `events` |
| does not close on a press beside | `closed-by-the-reader-it-reads-closed-and-opens-again` | `openProperty` `shown` `events` |
| sends no dialog-cancel | `closed-by-the-reader-it-reads-closed-and-opens-again` | `events` |
| asks before a form closes it | `a-button-of-the-library-gives-its-value` | `events` |
| says it is open after it closed | `closed-by-the-reader-it-reads-closed-and-opens-again` | `readings` `openProperty` |
| does not say why it closed | `a-button-of-the-library-gives-its-value` | `reasons` |
| sends dialog-closed twice | `closed-by-the-reader-it-reads-closed-and-opens-again` | `events` |
| sends dialog-closed twice | `a-button-of-the-library-gives-its-value` | `events` `reasons` |
| does not close for a dialog form | `a-button-of-the-library-gives-its-value` | `shown` `returnValue` `events` `reasons` |
| does not take the value of the pressed button | `a-button-of-the-library-gives-its-value` | `returnValue` |
| calls closing by a form a press beside | `a-button-of-the-library-gives-its-value` | `reasons` |
| does not open from the start | `open-from-the-start-holds-the-reader-as-any-opening` | `shown` `focused` `readerReaches` `pageScrolls` |
| does not open again after the reader closed it | `closed-by-the-reader-it-reads-closed-and-opens-again` | `readings` `events` |
| does not take in a dialog that is open from the start | `open-from-the-start-holds-the-reader-as-any-opening` | `focused` |
| loses the value of a button of the library | `a-button-of-the-library-gives-its-value` | `returnValue` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input,
and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`dialogSuite` from `@webeverything/conformance-vectors`. The pointer, keys, the back gesture, focus, scrolling and what
is seen need a real browser or device; elsewhere report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| DG-1 | `the-label-is-the-title-and-the-name` `no-label-warns` | what the warning says; what a dialog without `label` shows |
| DG-2 | `open-from-the-start` `open-from-the-start-holds-the-reader-as-any-opening` `closed-by-the-reader-it-reads-closed-and-opens-again` `opened-by-property` `opened-by-attribute` `the-page-behind-is-out-of-reach` `the-page-behind-does-not-scroll` | whether a dialog that has `open` from the start sends `dialog-opened`; the keyboard reaching the page behind other than by `Tab` |
| DG-3 | `open-from-the-start-holds-the-reader-as-any-opening` `the-focus-goes-to-the-title` `the-focus-goes-to-autofocus` `without-a-title-the-focus-goes-to-close` `tab-stays-in-the-dialog` | `Shift` with `Tab`; the browser's own controls |
| DG-4 | `the-close-control-closes` `escape-closes` `a-press-beside-closes` `a-press-begun-inside-does-not-close` | a press that began outside and ended inside; where Close stands |
| DG-5 | `escape-stopped` `a-press-beside-stopped` `the-close-control-stopped` `the-back-gesture-is-asked-first` `closed-by-property-asks-nothing` `closed-by-attribute-asks-nothing` `escape-stopped-twice` `a-press-beside-stopped-twice` | a second back gesture, after which the browser may close without asking |
| DG-6 | `back-to-the-control-pressed-last` `gone-and-a-dialog-below` `the-earlier-element-is-gone` `gone-and-no-main-content` `the-close-control-closes` `closed-by-property-asks-nothing` `the-back-gesture-closes` | an earlier element that is still there and cannot take the focus |
| DG-7 | `a-button-of-the-library-gives-its-value` `a-dialog-form-closes-with-the-value` `a-form-sends-no-cancel` `a-form-that-the-page-stops` `the-value-is-empty-at-each-opening` `another-form-works-as-anywhere` | a form that closes it with `Enter` in a field |
| DG-8 | `escape-closes-the-one-on-top` `a-press-beside-closes-the-one-on-top` `the-page-closes-the-lower-one` `the-page-closes-the-lower-one-with-one-opened-from-it` | how the lower one looks; closing the lower one first; more than two |
| DG-9 | `long-content-scrolls-inside` `narrow-with-large-text` | how it wraps; a window very low in height; actions that are many |
| DG-10 | `content-and-label-change-while-open` `removed-while-open` `put-back-it-is-open-again` | what is removed from the content while it has the focus; focus after the dialog is taken out or put back; whether `dialog-opened` is sent when it is put back |
| Names | `the-events-do-not-bubble` | |
| DG-11 | `narrow-with-large-text` `no-movement-when-the-reader-asks-for-less` `the-part-names-for-styling` | that a page hides no word (PP-3), and colours and dark pages (PP-5): both are asked of the page that styles the part, and need the page's theme |
