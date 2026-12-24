# Detail panel: how to grade an implementation

Suite: `detail-panel.vectors.ts`. The rules are DP-1 to DP-12 on the master-detail block page. Each vector's
`description` names its rules. A vector asks only for what a reader or the browser can observe.

## The sample page

The driver's author builds it. A list, long enough to scroll, of records with the ids `1` to `24`, each a row that
links to its record. Each record has a title, content long enough to scroll, and a link to the next record. The title
of record `1` is several words and longer than one line at 320 pixels with text at 200 %. Row `14` is out of sight when
the list is at its top. There is one other page before the list in the history. The widths where the form changes are
set, with the properties of DP-1, to its example values (pane from 960 CSS pixels of room, drawer from 700). The widths
in the steps are the room of the list and the panel together.

Some ids have no row and are reached by their address:

| Id | What reading it gives |
|---|---|
| `nobody` | there is no such record |
| `markup` | title `<b>Title</b>`, one trail entry `<s>Trail</s>`, state `<u>State</u>`, content the text `<img src=x>` |
| `bad-link` | a title, one trail entry `Jobs` with the address `javascript:void(0)`, and `javascript:void(0)` as the record's page |
| `refused` | a failure with the error name `DetailPanelLoadError` and the message `<em>Sign in</em> first.` |
| `broken` | an ordinary failure with the message `secret at line 3` |

## Steps

- `render`: open the other page, then the list, in a window of this `width`. With `record`, open the list on the
  address of that record. With `textSize`, the text is that many percent of its normal size. Wait until drawn. Wait in
  the same way after every step.
- `choose`: bring the row `row` into sight, note the list's place, and activate its link (`with`: `click` or `Enter`,
  with the focus on the link for `Enter`).
- `follow`: activate the link to the next record inside the panel.
- `back`: the browser's Back.
- `close`: `with` is `Close` (press the Close control), `Close-by-keyboard` (move the focus to it and press
  `Enter`), `Escape` (press `Esc` where the focus is) or `beside` (press on the dimmed page).
- `resize`: change the window to this `width`.
- `tab`: press `Tab` as many times as `times` says.

## What a driver returns

Each name in `observeVia` is a key of `expect`, judged `exact`, or `deep-equal` for the lists. The driver returns what
it read, never a value from `expect`. Keys are read after the last step. For a list, the driver returns the expected
entries that hold, in the expected list's order.

| Key | The driver returns |
|---|---|
| `shown` | the id of the record the panel shows, or `null` |
| `form` | `pane`, `drawer` or `sheet`, as drawn |
| `addressRecord` | the id the address names, or `null` |
| `currentRow` | the id of the row with `aria-current`, or `null` |
| `focusOn` | `row:<id>` for a row's link, `title` for the panel's title, else `other` |
| `focusBehind` | whether, after any `Tab`, the focus was on something behind the panel (the page's body does not count) |
| `listPlace` | `same` when the list is scrolled where it was before the row was activated, else `moved` |
| `onPageBefore` | whether the browser shows the other page |
| `stepsAdded` | how many steps the history has grown since the list was opened (not asked after a `back`) |
| `closeInSight` | whether the whole Close control is inside the window |
| `sideScroll` | whether the page or the panel scrolls sideways |
| `cutOff` | whether any text of the panel is cut off and cannot be scrolled to |
| `saysNotThere` | whether the panel says in words that the record is not there (a person reads the words once) |
| `stillLoading` | whether anything in the panel still says that it is loading or is marked busy |
| `text` | the list: an entry holds when the visible text of the panel contains it |
| `noText` | the list: an entry holds when the visible text of the panel does not contain it |
| `noElementFromText` | the list: an entry holds when the panel contains no element of this tag name that was made from the given text (a record's or an error's): one that holds just the words the text puts between those tags (`Title` for `<b>Title</b>`), or an `img` with the address `x`. Other elements of the panel's own don't count |
| `unsafeLinks` | how many links in the panel have an address that is not `http` or `https` |
| `saysNotAllowed` | how many times the panel says that a link is not allowed (a person reads the words once) |

## A faulty sample for each case

Prove the driver before its results are used: each sample below MUST fail its case, for the reason given. Also,
for each key, one sample that breaks that key MUST fail: where no sample below breaks a key (`sideScroll`,
`cutOff` and `currentRow` among them), the driver's author adds one.

| Rules | Vector, after `detail-panel/` | Faulty sample |
|---|---|---|
| DP-4, DP-8 | `back/sheet-closes-at-the-same-place` | closing draws the list again, at its top |
| DP-4 | `history/one-back-after-several-rows` | every row chosen adds a step |
| DP-4 | `history/back-from-a-link-inside-sheet` | in a sheet, a link inside replaces the step |
| DP-4 | `history/back-from-a-link-inside-pane` | in a pane, a link inside replaces the step |
| DP-4 | `history/row-after-a-link-starts-anew` | a row chosen after a link replaces only the current step |
| DP-8 | `opening/sheet-takes-the-focus-to-the-title` | the focus lands on Close |
| DP-8 | `opening/pane-leaves-the-focus-on-the-row` | opening a pane moves the focus to the title |
| DP-5 | `closing/close-leaves-no-step` | Close adds a step for the list |
| DP-5 | `closing/escape-leaves-no-step` | `Esc` goes back one step only |
| DP-5 | `closing/press-beside-leaves-no-step` | a press beside does nothing |
| DP-8 | `closing/focus-returns-to-the-row-came-from` | the focus goes to the row of the record shown last |
| DP-5, DP-8 | `address/close-from-a-shared-address` | Close calls the browser's Back |
| DP-5 | `address/close-after-a-link-shows-the-list` | Close goes back one step only |
| DP-5 | `address/close-after-a-link-from-a-shared-address` | Close adds a step for the list |
| DP-2 | `size/widen-keeps-the-record` | a new form opens the record again and adds a step |
| DP-2 | `size/widen-and-narrow-keeps-the-record` | going back to the narrow form closes the record |
| DP-12 | `small/large-text-on-a-narrow-screen` | the title does not wrap and pushes Close out |
| DP-9, RV-10 | `text/written-as-text` | the title is read as markup, which makes a `b` element holding `Title` |
| DP-9, RV-6, RV-8 | `links/refused-scheme` | a `javascript:` address is drawn as a link |
| DP-9, RV-10 | `words/reader-message-shown-as-text` | the message is read as markup |
| DP-9 | `words/other-error-message-not-shown` | the message of every error is shown |
| DP-9 | `words/no-such-record` | a record that does not exist stays at "Loading" |
| DP-9 | `words/list-usable-after-no-such-record` | after a record that is not there, the next row does not load |
| DP-5, DP-8 | `keyboard/pane` | `Esc` in a pane does nothing |
| DP-8 | `keyboard/drawer` | the drawer leaves the page behind reachable |
| DP-8 | `keyboard/sheet` | the sheet leaves the page behind reachable |

## Not graded

The cases still to come are listed in the backlog item "Detail panel: the conformance cases still to come"
(`x9dp4nl` until it has a number).

A platform's own Back that closes a dialog without moving the history (DP-6) needs a real device or emulator. Until
then report it as not checked; closing the dialog from a script shows what the implementation does with such a close,
not that a device sends it.

These have no vector here either, so a passing run says nothing about them:

- **DP-1:** where exactly the form changes, the width properties with their defaults and invalid values, what a form
  covers and dims, the height of a sheet, and that the room, not the window, picks the form;
- **DP-2:** the place in the text, typed text and the focus after a change of size;
- **DP-3:** the prefix and its default, a new tab, and that a record with a row is shown as soon as its address is
  opened;
- **DP-4:** a Forward, the `back` control, and that there is never a panel on a panel;
- **DP-5:** the rest of the address, a filter, a reload, a drag, `Esc` with the focus elsewhere, and `Esc` already used
  by something else;
- **DP-6:** all of it, a screen reader's gesture included;
- **DP-7:** all of it: asking, `saved()`, `reload()`, editable regions and the warning on leaving the page;
- **DP-8:** choosing the open row again, another record taking the place of the focused one, a row that is gone or a
  list without rows, the focus on the title of a drawer at opening, the focus left where it is, and scrolling to a row
  that is out of sight, and the focus after a link from a shared address;
- **DP-9:** the words for loading and for a failed read, a retry, a late or out-of-order answer, the abort signal, the
  title and Close staying while the content scrolls, a scroll that stays in the panel, the order of the content, status
  messages, a missing value, and that the link to the record's own page is there only when there is one;
- **DP-10:** names, roles and the mark on the open row, except that no row is marked after closing;
- **DP-11:** gestures, the handle and the edges;
- **DP-12:** a wide table, the on-screen keyboard and less motion;
- **links:** of RV-6 to RV-8, all but a `javascript:` address;
- **shared rules:** PP-3 to PP-5 and RV-11;
- **the element:** its attributes, properties, calls, event, pieces and custom properties, and the other ways `load`
  can answer;
- **words:** whether they mean the right thing.

## On another platform

`addressRecord`, `stepsAdded` and `onPageBefore` are read from the web's address and history, `currentRow` from a web
attribute, and `form` names the web's three forms. `noElementFromText` and `unsafeLinks` read the web's elements. A driver
elsewhere leaves them out, and its own back stands for `back`. A Close after `follow` on a page of its own is not
graded. A vector with no key left is not graded. A result with keys left out does not say that the part passes the
vector.
