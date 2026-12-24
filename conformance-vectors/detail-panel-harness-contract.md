# Detail panel: how to grade an implementation

Suite: `detail-panel.vectors.ts`. The rules are DP-1 to DP-12 on the master-detail block page. Each vector's
`description` names its rules. A vector asks only for what a reader or the browser can observe.

## The sample page

The driver's author builds it. A list, long enough to scroll, of records with the ids `1` to `24`, each a row that
links to its record. Each record has a title, content long enough to scroll, and a link to the next record. The title
of record `1` is several words and longer than one line at 320 pixels with text at 200 %. No record has the id
`nobody`. Row `14` is out of sight when the list is at its top. There is one other page before the list in the history.
The widths where the form changes are set, with the properties of DP-1, to its example values (pane from 960 CSS pixels of room, drawer from 700). The widths in the steps are the room
of the list and the panel together.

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
- `tab`: press `Tab` this many times.

## What a driver returns

Each name in `observeVia` is a key of `expect`, judged `exact`. The driver returns what it read, never a value from
`expect`. Keys are read after the last step.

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

## A faulty sample for each case

Prove the driver before its results are used: each sample below MUST fail its case, for the reason given.

| Case | Vector, after `detail-panel/` | Faulty sample |
|---|---|---|
| D1 | `back/sheet-closes-at-the-same-place` | closing draws the list again, at its top |
| D2 | `history/one-back-after-several-rows` | every row chosen adds a step |
| D3 | `history/back-from-a-link-inside-sheet` | in a sheet, a link inside replaces the step |
| D3 | `history/back-from-a-link-inside-pane` | in a pane, a link inside replaces the step |
| DP-4 | `history/row-after-a-link-starts-anew` | a row chosen after a link replaces only the current step |
| D4 | `closing/close-leaves-no-step` | Close adds a step for the list |
| D4 | `closing/escape-leaves-no-step` | `Esc` goes back one step only |
| D4 | `closing/press-beside-leaves-no-step` | a press beside does nothing |
| D4 | `closing/focus-returns-to-the-row-came-from` | the focus goes to the row of the record shown last |
| D5 | `address/close-from-a-shared-address` | Close calls the browser's Back |
| D5 | `address/close-after-a-link-from-a-shared-address` | Close goes back one step only |
| D7 | `size/widen-keeps-the-record` | a new form opens the record again and adds a step |
| D7 | `size/widen-and-narrow-keeps-the-record` | going back to the narrow form closes the record |
| D8 | `small/large-text-on-a-narrow-screen` | the title does not wrap and pushes Close out |
| D9 | `words/no-such-record` | a record that does not exist stays at "Loading" |
| D9 | `words/list-usable-after-no-such-record` | after a record that is not there, the next row does not load |
| D10 | `opening/sheet-takes-the-focus-to-the-title` | the focus lands on Close |
| D10 | `keyboard/pane` | `Esc` in a pane does nothing |
| D10 | `keyboard/drawer` | the drawer leaves the page behind reachable |
| D10 | `keyboard/sheet` | the sheet leaves the page behind reachable |

## Not graded

D6 (a platform's own Back that closes a dialog without moving the history, DP-6) needs a real device or emulator.
Until then report it as not checked; closing the dialog from a script shows what the implementation does with such a
close, not that a device sends it.

These have no vector here either, so a passing run says nothing about them:

- the widths themselves and what a form covers or dims (DP-1);
- the place in the text, typed text and the focus after a change of size (DP-2);
- opening a row in a new tab (DP-3);
- a Forward, and the way back shown inside the panel (DP-4);
- the rest of the address, a filter changed while a record is open, a reload, and `Esc` used by something else (DP-5);
- typed text (DP-7);
- the focus when the open row is chosen again, when another record takes its place, or when the row is gone (DP-8);
- a failed read and its retry, a late answer, status messages, the order of the content and a missing value (DP-9);
- roles, names and the mark on the open row (DP-10), except that no row is marked after closing;
- gestures (DP-11);
- a wide table, the on-screen keyboard and less motion (DP-12);
- whether words mean the right thing.

## On another platform

`addressRecord`, `stepsAdded` and `onPageBefore` are read from the web's address and history, and `currentRow` from a
web attribute, and `form` names the web's three forms. A driver elsewhere leaves them out, and its own back stands for
`back`. A Close after `follow` on a page of its own is not graded. A vector with no key left is
not graded. A result with keys left out does not say that the part passes the vector.
