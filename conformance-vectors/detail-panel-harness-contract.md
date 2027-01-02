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
| `full` | one trail entry `Trail Alpha`, title `Full title`, state `State Beta`, content a node that the page builds: the text `First Gamma`, then a heading `Rest Delta` with a few words under it; the address of the record's page is `https://example.test/full` |
| `blank` | a title, a state whose text is empty, and a few words of content |
| `plain` | a title and a few words of content, nothing else: no trail, no state, no page address, no link |

**For the cases of DP-2 to DP-9.** The row of record `N` is one link that reads `Job N`, with nothing else
in the row. Its title is `Report on job N` (record `1` may have more words after it). Besides what is said above, the
content of each numbered record holds the line `Words of job N.`, a text field labelled `Note` with the value
`old note`, and an editable region (`contenteditable`) whose only child is the text `old text`. Reading a record builds
its content anew each time. A numbered record is read without delay, unless a `reading` step says otherwise. Unless a
`load` step says otherwise, the page's `load` gives a promise of its answer (`later` under "Steps").

**For the cases of DP-3 to DP-6.** Besides what is said above, the page has a button `Elsewhere`, before the list and
outside what holds the list and the panel. The list holds two text fields, `Filter` and `List tool`, and the content of
each numbered record holds a text field `Tool`. The two `Tool` fields use `Esc` for something of their own: their own
key handler calls `preventDefault()` for it, and does nothing to the panel. When the reader changes `Filter`, the page
writes its words into the query of the address, as `q`, by replacing the current history entry, keeping the entry's
state and the fragment.
It adds no entry, hides no row, and reads `q` only when it loads. For these cases the address of the list page has the
path `/app/list` and the query word `view=all`, which the page neither reads nor changes.

**For an id that an address holds only encoded.** With `also`, the list holds one more row, at its end, for the record
with that id: `a/é %41` (a slash, a space, a letter outside ASCII, and a percent sign before two digits). The row's link
and every address the driver opens for it hold the prefix and then the id percent-encoded, as `encodeURIComponent` does
it. Its record is like a numbered one, with the id in the place of `N`.

**For the cases that change a field of another kind.** With `fields`, the content of each numbered record also holds a
box to tick labelled `Urgent`, not ticked; a list to choose from labelled `Kind` with the options `one` and `two`, `one`
chosen; and a file field labelled `Attachment` with no file.

The driver's author declares these before the run, and reports them with the result:

- `shownWithin`: the longest the part may take, from an action of the driver or an answer it gives, until what follows
  is drawn and said. At most 5 seconds. This is a limit of the test and not of the rule. For these cases, and those of
  DP-2 to DP-6, DP-8 and RV-6 to RV-8, the driver waits this long after every step, the last one too.
- `drag`: whether the part closes by a drag, in which forms, and the gesture. The cases with a drag use a sheet: a part
  that builds none there, also one that has a drag in a drawer only, has not been run on them.
- `device`: the device or emulator, its system and browser, on which the platform's own Back, or a screen reader's
  gesture, reaches an open dialog as a close request and leaves the history where it is. Without one, a case with a
  `dismiss` step has not been run. A close made by a script does not count. In a case with a `dismiss` step, any width
  that gives the sheet will do in place of the one in the case.
- the question the part asks about unsaved text, with its two controls: the one that discards and the one that keeps
  editing; and the control that tries a failed read again.
- the status messages the part can give, each with its kind: `loading`, `not-there`, `failed` or `other`. Somebody else
  checks the list. A message that is heard and is not in it makes the case not graded until it is added.
- `readsAhead`: whether the part reads a record before it is chosen. A case with a `reading` step has not been run when
  the part had read, before that step, a record that is chosen after it, and does not read it again after the step. The same holds for a case with a `load`
  step. `api/load-lifecycle/no-load-yet` is run also for a part that reads ahead: with no `load`, nothing can have been
  read. The abort cases choose rows that are
  not next to each other, so that a part that reads ahead the records beside the one shown is run on them.
  A part reads ahead at most five rows on each side of the row shown, or it has read all the rows of the list when the
  list is first drawn, before a row is chosen. While no row is shown, it reads nothing else ahead. In that
  first reading only the first read of each row is free: a second one counts like any later read. So
  the driver needs no word from the part on how far it reads: `abort-on-another-row` and `abort-every-older-read` go
  between rows `1` and `24`, and `abort-after-a-row-beside` and `abort-after-a-row-beside-upward` go one row at a time
  down and up all `24` rows. Their lists name only rows more than five from the row chosen last.
  `read-ahead-walking-down` and `read-ahead-walking-up` go the same ways with reads answered, and
  `read-ahead-after-a-jump` goes into the middle of the list from above and from below. They ask for every read that
  the page was asked to make (`readsBegun`), and the judge counts. `abort-on-another-row`, `abort-every-older-read`,
  `abort-back-and-forth`, `abort-on-close`, `chosen-again-is-read-again` and the two walks with held reads ask it too.
  A pointer on a row chooses nothing: `read-ahead-under-the-pointer` puts it on a row without a click.
  The focus on a row chooses nothing either: `read-ahead-under-the-focus` moves it to rows without a click.
  `read-ahead-with-the-row-shown-filtered-out` takes the row shown out of the list, then puts the pointer on a row and
  asks for the record shown again, and names what was asked for from the step `note-reads` on (`readsSince`).
  `read-ahead-for-a-record-not-in-the-list` asks the same of `open(id)` with an id that has no row.
  `read-ahead-in-a-list-loaded-by-pages` draws rows `1` to `10` first and the others afterwards,
  `read-ahead-with-load-given-late` gives `load` after a row is chosen, and `read-ahead-on-a-record-address` opens
  the page on the address of record `12`. Reading ahead is free to a part, so none of these cases asks for it: a part
  that reads nothing ahead passes them.
  `abort-after-a-sort` sorts the list while reads run, and asks that the read of a row then more than five rows from the
  row shown is given up.
  Limits of this: a part that reads farther only after some other way through the list is not seen; no case reads what
  is read ahead after a sort or a filter, none shows a row of the list again after the row shown was taken out, none can tell a reading of all the rows
  made later from the first one on a page opened on a record's address; and a read left running within five rows of the row shown is,
  by choice, not looked for in `readsBegun`, since the rule allows it. So, also by choice, a part that reads its
  neighbours ahead and is late to stop the read of a row two to five rows away is not caught. A list in `readsBegun`
  with a read of a record that has no row in the list, any id but `1` to `24`, fails it. The judge takes `shown`, `running` and the
  completeness of the list from the driver, and checks only the order of the rows shown: the faulty samples for reading
  too far and for reading after closing have to be run. A part that has read all the rows is waited for: the driver chooses the first
  row only when the reads made while the list was first drawn have ended.
  Four abort cases do go to the row beside: the two walks above and the two below.
  `api/load-lifecycle/abort-back-and-forth` goes back and forth between rows `5` and `6`. It has also not been run when the part read record `8`
  while record `9` was shown, or record `4` while record `5` was shown: a part that reads the row before the one
  shown may rightly keep the row left.
  `api/load-lifecycle/abort-on-the-row-before` steps from row `6` back to row `5`. It has not been run when the part
  read record `10` while record `9` was shown, or record `7` while record `6` was shown: a part that reads the row
  after the one shown may rightly keep the row left.
  Neither of these two cases can grade a part that reads every row when the page opens. A part that has read records
  `1` to `24` before the first row is chosen is not graded on their `abortedReads`, whatever it then does with them.
  A run with a case that is not graded for this reason is not green until a person has looked and written down the
  decision, and it names the case. "Not graded" is said only when every other key and `failed` are as they should be,
  and `abortedReads` holds no id that the case does not list; `unlike` in the judgement names the keys that differ from
  what the case expects. Where a case is both not graded and not run, it is
  reported as not graded.
  `judgeDetailPanel` of `detail-panel.vectors.ts` holds the grading: the driver tells it what it saw read before the
  first choice. For a case that has not been run it passes `not-run`. Where a wrong key is one that a part reading too
  far ahead gets wrong, the `message` of the judgement names the rule. It reads each key once and copies it before the next. A value that is no plain data (a function, a date, an object or a list of a class, a list with an empty place, one that holds itself, one that throws when it is read) is wrong, and so is one of more than 100,000 values or with more than 100 levels, and one whose objects have more than 100,000 keys of their own in all, those that are not enumerable and those named by a symbol included. An object that stands in several places under one key is read once. So is a `failed` that is neither left out, `undefined` nor `false`. That one key is asked several times, before the first other key and after each, and the case has failed if any answer says so.
- `triesAgain`: whether the part tries a failed read again by itself, and how long until it stops, or, when it doesn't
  stop, until it first says that the record could not be read. The driver waits that long after a step that leads to a
  failed read, before the next step and before it reads a key. With a part that doesn't stop,
  `loading/failure-and-retry/retry-shows-the-record` is run and can fail, but a pass does not show that the control
  works: the part can read the record by itself once reads are answered again. For the same reason, with such a part the
  lines of that case for "there is no way to try again" and "trying again does nothing" need not hold.
- `ownWidths`: the part's own default widths, which it uses when none of the properties of DP-1 is set: the least room,
  in CSS pixels, at which it then draws a pane, and the least at which it then draws a drawer. The cases that `render`
  with `own` use them. Which widths they are is the part's own. The drawer's width is less than the pane's and more than
  one pixel: DP-1 has three forms on the web, and the room picks among them. A part whose own widths leave out a form has
  failed those cases, and so has a part for which the author can declare none. No case asks for widths that are
  fractional or close together: that is the part's choice, and the rooms are worked out from what is declared.
- `browserBox`: whether the question is the browser's own box. The page cannot be read under it, so the driver counts
  and answers it through the browser, and says which of its two answers discards. For a case that ends with the question
  up, it reads `asked` and `asking`, keeps editing, and then reads the other keys. The cases
  `unsaved/restore-before-confirmation/back` and `back-after-a-link` have then not been run.

**A driver written for an earlier form of this suite** adds what it lacks. One that knows no `firstRows`,
`more-rows` or `note-reads` adds them, returns `readsSince`, and names the row of a record's address as `shown`. One that returns no `readsBegun`
returns it, returns `readAnew`, and leaves the reads that have their answer out of `abortedReads` and `liveReads`.
Every driver judges each case with `judgeDetailPanel` and compares nothing by its `JSON.stringify` text,
also not in the checks of its faulty samples, so that a missing id is unlike `null`. It adds faulty samples for
"closing is told with no id" and for the lines on reading too far, under the pointer and after closing, and its
sample for "the first read of the
record shown last is never given up" acts on record `24`. One that knows no `ownWidths` declares them;
handles `render` with `own`; returns `panelOverList`; reads `saysFailed` in
`small/keyboard-table-and-reduced-motion/narrow-after-a-failure` too; and reports as failed a case whose second `close`
finds no panel or no Close control. One that returns no `reached` sets `sizes` also in a `render` with `own`; sets the
room, not only the window, where a room is no whole number of pixels; returns `reached`, `openedEveryWay` and
`movedWithSwipe`; and lists an event, counts a current row, reads an aborted read and measures a target as the table of
keys now says. One that returns no `readAnew` returns it (it takes the place of `readAgain`, which counted reads over
the whole run), reads `abortedReads` and `liveReads` over the reads that the page has not answered, handles
`Enter` as the `activate` step says, and listens for the event twice, one time on the window in the capture phase. Either
is proven again with the faulty samples added to the tables, in the first table with every key of
a line. One that knows no `also`, `fields`, `fragment`, `own`, `set`, `set-size` or `sort` adds them, and returns
`boxTicked`, `listChoice` and `fileName`. One that knows no `changed` for an `answer-read` step adds it, and until then
reports the case as incomplete, naming `changed`.

## Steps

- `render`: open the other page, then the list, in a window of this `width`. With `record`, open the list on the
  address of that record. With `textSize`, the text is that many percent of its normal size. With `prefix`, the page
  gives the part that prefix and its rows and links use it; without, the page gives none, and its rows and links use
  `#item-`, as the rule page's list of attributes has it. With `fragment`, open the list on its address with that
  fragment. `also` and `fields` are said under "The sample page". With `firstRows`, the list loads page by page: its first
  drawing holds the rows `1` to that number, and the others come with `more-rows`. Wait until drawn. Wait in
  the same way after every step.
- `choose`: bring the row `row` into sight, note the list's place, and activate its link (`with`: `click`; `Enter`,
  with the focus on the link; `new-tab`, a click with the key held that asks the browser for a new tab; or `middle`, a
  press of the middle button).
- `follow`: activate the link to the next record inside the panel.
- `back`: the browser's Back.
- `close`: `with` is `Close` (press the Close control), `Close-by-keyboard` (move the focus to it and press
  `Enter`), `Escape` (press `Esc` once, where the focus is), `beside` (press on the dimmed page) or `drag` (make the
  gesture the driver declared).
- `resize`: change the window to this `width`.
- `tab`: press `Tab` as many times as `times` says.
- `panel-back`: press the control of the panel that leads to the record before. With no such control, do nothing and go
  on.
- `forward`: the browser's Forward. With no entry ahead, do nothing and go on.
- `reload-page`: the browser's reload of the page. Wait until drawn.
- `load`: from now on the page's `load` answers so: `at-once` (the answer itself), `later` (a promise of it), `throw`
  (it throws), `reject` (a promise that fails), `none` (`null`), `none-later` (a promise of `null`).
- `render` with `load: 'not-yet'`: the page gives the part no `load` until the step `give-load`. With `inShadow`, the
  list and the panel stand in one shadow tree, and `for` names the list there.
- `redraw-list`: the page draws the same rows anew and does not call the part.
- `colour`: set the custom property `property` on the panel itself to a colour used nowhere else, then bring the panel to
  the state declared in `colourShownBy`.
- `focus`: move the focus `to`: `row:<id>`, `close` (the panel's Close control), `tool` (the `Tool` field in the
  panel), `note` (the `Note` field), `list-tool`, `elsewhere`, `between`, or `nothing` (take it off whatever has it).
- `read-down`: the noted line stands in the middle of a content long enough that it is out of sight when the content is
  at its top, at both sizes of the case; where the record's content is shorter, the driver gives it more lines. Scroll over the panel as a reader
  does until that line stands at the top of what scrolls, and note it. With nothing to scroll, the case has not been
  run.
- `remove-row`, `remove-rows`: the page removes the row `row`, or every row, and draws its list again. A list that a
  filter has taken the row out of is shown the same way.
- `more-rows`: the page adds the rows that its first drawing did not hold, up to `24`, at the end of the list, and
  tells the part that the list is drawn again (on the web `markRow()`).
- `note-reads`: the page does nothing. From this step on the driver notes the records it is asked to read
  (`readsSince`).
- `scroll-list`: scroll the list as a reader does to its end. The row of the record shown must then be out of sight;
  if it is not, the case has not been run. With `by: 'a-little'`, scroll it only so far that it has moved and the whole
  row of the record shown is still in sight; if that cannot be done, the case has not been run.
- `activate`: click the words of the trail entry `Jobs` (`on`: `trail`), or the words the panel shows for the record's
  own page (`page`), then move the focus to them. Where they then have it (in a shadow tree, ask that tree which element
  has the focus), press `Enter`, whatever their `tabindex`. The keyboard reaches them when they take the focus and their
  `tabindex` is not negative; where it does not, `openedEveryWay` is `false`, whatever `Enter` led to. Come back to the
  panel if the page moved, also between the click and `Enter`, and see for each of the two what it led to.
- `hover`: put the pointer on those words, or with `row` on that row's link without pressing it, and leave it for
  `shownWithin`.
- `follow` with `Enter`, and `panel-back` with `Enter`: move the focus to the control and press `Enter`.
- `dismiss`: on the declared device, send the platform's own Back (`by`: `platform-back`), or make the screen reader's
  gesture to dismiss (`screen-reader`).
- `type`: as a reader, replace all that the `Note` field (`into`: `note`), the editable region (`region`) or the
  `Filter` field (`filter`) holds with `text`, and leave the focus there. The region is left holding exactly that text and no other markup.
- `set`: as a reader, put the field `field` of the record into the state `to`, and leave the focus there: `box`,
  `ticked` or `unticked`, by a press on it; `list`, the option `one` or `two`, chosen as a reader chooses it; `file`, a
  small file of that name, given the way the driver's tool gives a file field a file.
- `set-size`: the page sets the custom property `property` on the panel itself to `value`.
- `sort`: the page draws its list with the row `last` moved to the end, the others in their order, and then tells the
  part that the list is drawn again (on the web `markRow()`).
- `page-sets`: the page's own script sets the `Note` field to `text`, with no act of the reader.
- `decide`: press the control of the question that keeps editing (`with`: `keep`) or discards (`discard`). With no
  question on screen, do nothing and go on.
- `call`: the page tells the part that the text is saved (`call`: `saved`; on the web `saved()`), asks it to read the
  record again (`reload`; `reload()`), to show the record `id` (`open`; `open(id)`), to close (`close`; `close()`), or
  says that its list is drawn anew (`markRow`; `markRow()`).
- `go-on-at-close`: from now on the page listens on the panel for `detail-panel-change`. At the first one whose `detail.id`
  is `null` it goes, in that same turn, to its own address `to`, which adds one entry (on the web `history.pushState()`).
- `reading`: from now on, reads of records are answered at once (`with`: `normal`), held until an `answer-read` step
  (`held`), or fail at once with an ordinary failure (`failing`). A read already held stays held until an `answer-read`
  step, whatever is set after it.
- `answer-read`: answer every read of record `row` that is held, also one the part has given up on, and any later read
  of it, the same way: `with` the record, a `failure`, or `nobody` (there is no such record). `with`: `changed` answers with the record as it stands
  now, changed since: its title is `Report on job N, changed` and the value of its field Note is `changed note`, where
  `record` gives `Report on job N` and `old note`. With `which` (`first` or
  `last`), answer only one read: of the reads of the record that have no answer yet, the one the part asked for first, or
  last. Every other read stays held. A driver that cannot answer one read alone reports the case as incomplete, naming
  `which`.
  Where no such read waits, as in a part that asked for fewer, the step does nothing and the case goes on: the keys tell it.
- `retry`: press the control that tries again. With no such control, do nothing and go on.
- `scroll-content`: first check that the end of the record's content is out of sight; if it is in sight, the case has
  not been run. Then scroll over the panel as a reader does (wheel or touch, not by script) to the end of the content,
  and then three more turns of one window height each.

A record's row that a case needs out of sight is checked to be out of sight right after `render`, before the next step,
row `14` included; if it is in sight, the case has not been run.

**For the cases of DP-2 and DP-8.** The page has a button `Between`, inside what holds the list and the panel, in
neither of them. It can remove a row from the list, or all rows, and then tells the part that the list is drawn again
(on the web `markRow()`).

**For the cases of RV-6 to RV-8.** The page is served at `https://sample.example.invalid/app/list` and declares the
referrer policy `unsafe-url`, so that what is sent is the part's own doing. The driver answers every request to the
hosts of these cases itself; nothing leaves the machine. More ids without a row. Each also has a title and a few words
of content, and neither holds the word `Jobs` or `Orders`. The table gives the address of the trail entry `Jobs`, that of
a second trail entry `Orders`, and that of the record's page: `empty` is an empty address, `none` is an entry without one,
and a dash is no entry or no page. `{tab}` stands for one tab character.

| Id | Trail `Jobs` | Trail `Orders` | The page |
|---|---|---|---|
| `scheme-data` | `data:text/plain,made-up` | - | `data:text/plain,made-up` |
| `scheme-vbscript` | `vbscript:made-up` | - | `vbscript:made-up` |
| `scheme-mail` | `mailto:nobody@example.invalid` | - | `mailto:nobody@example.invalid` |
| `scheme-mixed` | `JaVaScRiPt:void(window.ran=true)` | - | `JaVaScRiPt:void(window.ran=true)` |
| `scheme-tab` | `java{tab}script:void(window.ran=true)` | - | `java{tab}script:void(window.ran=true)` |
| `with-password` | `https://name:made-up@example.invalid/a` | - | `https://name:made-up@example.invalid/a` |
| `with-name` | `https://name@example.invalid/a` | - | `https://name@example.invalid/a` |
| `allowed` | `http://example.invalid/a` | - | `https://example.org/b` |
| `allowed-relative` | `../other` | - | `./own` |
| `no-address` | empty | none | empty |
| `other-port` | `https://sample.example.invalid:8443/a` | - | - |

**For the cases of the element and the shared rules.** The page's `load` can answer in the ways of the `load` step, and
the driver can see the signal of every read. The page sets no theme and no colours of its own. Two more ids without a
row: `numbers`, with the title `2026`, the state `007` and a few words of content; and `full` and `bad-link` as above.
The driver also declares `colourShownBy`: for each colour property, a state of the panel in which the part draws with
it, as steps.

The pieces and the states in which they are read. A piece is an element with that name in `data-piece`; `detail-panel`
is the outermost one.

| Piece | Read in |
|---|---|
| `detail-panel`, `head`, `title`, `close`, `body`, `trail`, `state`, `page` | a record with all of them (`full`) |
| `back` | after a link inside |
| `message` | while the record is being read |
| `message`, `action` | after a read that failed |

The element that has the name must be what the name says: `title` holds the words of the title, `close` is the Close
control, `back` the control for the record before, `action` the control that tries again, `body` holds the content,
`trail`, `state` and `page` hold the trail, the state and the link to the record's page, `message` holds the words said,
and `head` holds the title and the Close control.

**For the cases of DP-1 and DP-10 to DP-12.** Nothing stands above the list, and the list fills the window from its top.
`width` is the room of the list and the panel together; with `window`, the window is that wide and the room is narrower
than it. With `height`, the window is that high. With `sizes`, the page sets those custom properties on the panel itself
in place of the example values. With `own` (`pane` or `drawer`), the page sets none of the three width properties of
DP-1, on the panel or around it, beyond those in `sizes`, and `width` is not given: the room is the declared own width of
that form less `less` CSS pixels. For `pane`, what is taken off is at most half the difference between the two declared
widths, so that the room stays in the drawer's interval also when they are less than two pixels apart. The window is as
wide as the room; where the room is no whole number of pixels, the window is the next whole number and what holds the
list and the panel is set to the room. With `lessMotion`, the reader's setting that asks for less motion is on. Two more
ids
without a row: `wide`, whose content holds a wide table that the page builds in a box of its own that scrolls sideways,
as a record table does (RT-3); and `send`, with content longer than the window, then a text field `Note` and a button
`Send`.

- `room`: change the room of the list and the panel to `width`. The window stays as it is.
- `keyboard-up`: on the declared device, put the focus in the `Note` field so that the on-screen keyboard comes up.
- `swipe`: make a touch gesture that starts on the outermost CSS pixel of that edge of the screen (`from`: `left`,
  `right` or `bottom`), or on the nearest one that the tool reaches (report it), at the height, or for the bottom edge the
  place along it, where the declared drag can start; move at least 200 pixels and let go. The 200 pixels are the strength
  of the push, a tolerance of the measurement. Where the driver declared a drag that closes this form, move as that drag
  does, if there is room to move from there; else move inward. The touches go to the page: where the system takes the
  gesture, the case has not been run. When the panel does not reach that edge, so that the gesture would start beside it,
  the case has not been run.
- `render-marks`: open the other page, then, in a window of this `width`, a record list (RL-17) with the rows of `list`,
  in order, and on it one panel for each entry of `panels`, in order, each with that entry as its `prefix`. A row has a
  title that links to the fragment `title` (with `own`, the title is the page's own `title` element, RL-14, holding that
  link, and the list draws no link of its own there) and, where given, a note that is a link to the fragment `note` and an action
  that is a link to the fragment `action`. Every id has its record. In these cases a `call` has `panel`, the place of
  the panel counted from one, and only that panel is told. No row or link is pressed and the address is not read. After
  each call, before the next step or the keys, the driver checks that every panel the call did not name still shows what
  it showed (two panels with one prefix share the address, and the rules do not say what one then does when the other
  writes it); if one does not, the case has not been run.

The driver also declares `touch`, how it makes touch gestures (without it, a case with a `swipe` has not been run);
`handle`, how it finds the drag handle of the part, or that the part draws none (somebody else looks at the three forms
and confirms "draws none", as for the list of status messages); and, for `keyboard-up`, the device with an on-screen
keyboard (without one, that case has not been run; a keyboard drawn by the driver does not count).

| Key | The driver returns |
|---|---|
| `widthAsSet` | whether the width of the panel's box, as the browser gives it, is the value of `--detail-width`; 2 CSS pixels either way are a tolerance of the measurement (borders, rounding) |
| `sameAsUnset` | the driver runs the same steps once more with no value for that property on the panel or around it, and returns whether the form and the width of the panel's box are the same |
| `listCovered` | whether the box of the panel, or of its dimming, lies over any part of the box of the list |
| `panelOverList` | whether the box of the panel itself, not of its dimming, lies over any part of the box of the list |
| `behindDimmed` | from two pictures of the same part of the list, before the panel opened and with it open: whether it is darker. That part does not hold the row of the record shown |
| `atSide` | from the boxes: whether the panel stands nearer to one side of the window than to the other, by more than 2 CSS pixels (a tolerance of the measurement) |
| `atBottom` | from the boxes: whether the panel stands nearer to the bottom of the window than to the top, by more than 2 CSS pixels (a tolerance of the measurement) |
| `blankBelow` | whether more than 96 CSS pixels of the sheet stand empty under the lowest box drawn in it; the 96 pixels are a tolerance of the measurement |
| `listStripInSight` | whether, at some point above the sheet's box, what is drawn there is the list (dimmed or not) |
| `panelRole` | from the accessibility tree: the role, given or implicit, of the nearest element around both the title and the content whose role is `region` or `dialog`; `null` when there is none |
| `modal` | whether that element was opened by the browser as a modal dialog, or has `aria-modal="true"` |
| `namedByTitle` | whether the accessible name of that element, from the accessibility tree, is the words of the panel's title |
| `currentRows` | how many rows of the list have `aria-current` with a value that is neither empty nor `false` |
| `currentValue` | the value of `aria-current` on the row of the record shown |
| `markedRows` | in a case with `render-marks`: the `title` of each row, in list order, of which assistive technology is told, on the row or anywhere in it, that it is the current one |
| `markedRowsBefore` | `markedRows` as read before the last step |
| `currentAt` | in a case with `render-marks`: for each row, in list order, a list of the places in it of which assistive technology is told that it is the current one (on the web an `aria-current` that is neither empty nor `false`), in reading order: `row` the row itself, `title` the link that the list drew on the row's title, `action` the action's link, `element` anything else in the row; an empty list: none |
| `currentValues` | in a case with `render-marks`: for each place in `currentAt`, in the same order, row after row, what it is told as (on the web the text of `aria-current`; elsewhere `true` where it is told as the current one and nothing more) |
| `currentProperty` | in a case with `render-marks`: for each row, in order, what reading the row's property `current` gives; `null` when the row has no such property. It is what the row says of itself, so a case reads it beside what is told |
| `panelShows` | in a case with `render-marks`: for each panel, in order, the id of the record whose title that panel draws, or `null` when it draws none |
| `panelShowsBefore` | `panelShows` as read before the last step |
| `closeNamed` | whether the accessible name of the Close control, from the accessibility tree, is a word and not a sign; the letter X as a cross is a sign (a person reads it once) |
| `tableReached` | whether the last cell of the table can be brought into sight by scrolling as a reader does |
| `fieldReachable`, `sendReachable` | on the device, with the keyboard up: whether the box of the field, and of the button, can each be scrolled wholly into the part of the window the keyboard leaves (`visualViewport`) |
| `animated` | whether the panel or its dimming moves, grows or fades over time from the start of the last step: the driver watches from before that step, reads the browser's list of animations and also compares place, size and opacity from frame to frame (a script may move it). A change that is over within one frame does not count, and a single jump, also when the content comes, is no motion |
| `deadHandle` | whether a drag handle is in sight and dragging it changes nothing: the panel does not close, move or change its size; `false` when no handle is in sight |
| `movedWithSwipe` | whether the box of the panel changes its place or size, by more than 2 CSS pixels (a tolerance of the measurement), at any time from the start of the `swipe` until `shownWithin` after the finger is lifted: the driver reads the box in every frame. A change that comes with a change of the window's size (a phone's browser hiding its own bars) does not count |

Before it reads `form` in a case under `forms/`, the driver checks that the list and the panel have that room
(nothing of it taken by a margin, a padding or a scroll bar). If the room is another, the case has not been run.

## What a driver returns

Each name in `observeVia` is a key of `expect`, judged `exact`, or `deep-equal` for the lists, but for `readsBegun`, which `judgeDetailPanel` judges (its
row says how). The driver returns what
it read, never a value from `expect`. Keys are read after the last step. For a list, the driver returns the expected
entries that hold, in the expected list's order; for `readsBegun` it returns every read, as its row says.

A case that has not been run is reported as not run, with the reason. It never counts as passed.

Where a case expects a step to close the panel (by a control, a key, a call or Back), the driver checks before that step
that the panel showed a record. If it did not, the case has failed. The one exception is a `close` that follows an
earlier `close` of the same case: with no panel, or no Close control, the driver does nothing there, goes on, and reads
the keys, so that a faulty sample is graded on them too; the case has then failed, whatever they say.

The model returns this step failure separately as `failed: true`; it is not an observation key and matching keys
cannot clear it. In `__tests__/detail-panel.vectors.test.ts`, the named regression
`second close without a panel or Close control fails despite matching final keys` covers both an ignored keep
answer that closes the panel on the first `close`, and a Close control that disappears after that step. It also
checks that later steps and observations still run. The named regression
`a right part with fractional adjacent default widths fails nothing` covers all eight cases with `own` with each of
the declared defaults `{ pane: 960, drawer: 959.5 }` and `{ pane: 700.5, drawer: 700 }`.

| Key | The driver returns |
|---|---|
| `shown` | the id of the record the panel shows, or `null` |
| `form` | `pane`, `drawer` or `sheet`, as drawn |
| `addressRecord` | the id the address names, or `null` |
| `currentRow` | the id of the row with `aria-current`, its value neither empty nor `false`, or `null` |
| `focusOn` | `row:<id>` for a row's link, `title` for the panel's title, `note` for the `Note` field, `list` for the list itself, `nothing` when no element has it, else `other` |
| `focusBehind` | whether, after any `Tab`, the focus was on something behind the panel (the page's body does not count) |
| `listPlace` | `same` when the list is scrolled where it was before the row was activated, else `moved` |
| `onPageBefore` | whether the browser shows the other page |
| `stepsAdded` | how many steps of Back lead from the current history entry to the one where the list was opened. Entries that only Forward reaches are not counted, so the length of the history does not give it: read the index of the Navigation API's current entry, or count the steps (not asked after a `back`) |
| `entriesAdded` | how much the length of the history has grown since the case began: `history.length` after the last step less `history.length` when the list had been opened. The driver begins each case in a new tab. Nothing lies ahead there. Once the length has reached the browser's own upper limit it stops growing, so a case is not run from a history that long. An entry that only Forward reaches is counted: DP-2 and DP-7 let the part add none, and DP-4 none for another row or the control for the record before. A press on a link can be held, so a part that lets it move and goes back has added one |
| `closeInSight` | whether the whole Close control is inside the window |
| `sideScroll` | whether the page or the panel scrolls sideways |
| `cutOff` | whether any text of the panel is cut off and cannot be scrolled to |
| `saysNotThere` | whether the panel says in words that the record is not there (a person reads the words once) |
| `stillLoading` | whether anything in the panel still says that it is loading or is marked busy |
| `text` | the list: an entry holds when the visible text of the panel contains it |
| `noText` | the list: an entry holds when the visible text of the panel does not contain it |
| `noElementFromText` | the list: an entry holds when the panel contains no element of this tag name that was made from the given text (a record's or an error's): one that holds just the words the text puts between those tags (`Title` for `<b>Title</b>`), or an `img` with the address `x`. Other elements of the panel's own don't count |
| `unsafeLinks` | how many links in the panel have an address that is not `http` or `https`, or that holds a user name or a password |
| `saysNotAllowed` | how many times the panel says that a link is not allowed (a person reads the words once) |
| `asked` | how many times the question about unsaved text has been put since `render`. The driver keeps the count outside the page, so that it survives when the browser shows another page |
| `asking` | whether that question is on screen now |
| `noteText`, `regionText` | what the `Note` field, or the editable region, of the record in the panel holds, or `null` when there is none. Read them also while the question covers them |
| `contentOf` | the `N` of the line `Words of job N.` that the panel shows, or `null` |
| `boxTicked` | whether the box to tick of the record in the panel is ticked, or `null` when there is none. Read it also while the question covers it |
| `listChoice` | the option chosen in the list to choose from of the record in the panel, or `null` when there is none. Read it also while the question covers it |
| `fileName` | the name of the file that the file field of the record in the panel holds, or `null` when it holds none or there is no such field. Read it also while the question covers it |
| `readsAfterTyping` | how many times the part has asked the page to read the record since the last `type` step |
| `title` | the words of the panel's title, without spaces at the ends |
| `statusHas` | the list: an entry holds when a status message of that kind was given since `render`: its words were in a region whose role is `status`, `alert` or `log`, written or built in (the role of `output` is `status`), or in one with `aria-live` other than `off` |
| `saysFailed` | whether the panel says in words that the record could not be read (a person reads the words once) |
| `retryOffered` | whether the control that tries again is in sight and can be used |
| `titleInSight` | whether the whole title is inside the window |
| `listStill` | whether the list is scrolled where it was just before the `scroll-content` step |
| `drawnBefore` | the list: an entry `A\|B` holds when both are drawn and `A` stands before `B` for a reader: higher, or on the same line and further to the start. `A` and `B` are words of the record; `page-link` is the link to the record's page |
| `pageLink` | whether the panel has a link to the record's own page. With an address given: a link with that address. With none given: a link whose words say that it opens the record's own page (a person reads the words of each link once). Other links of the part's own do not count. An empty address counts as none given (RV-6: an empty address is no link) |
| `saysNoValue` | whether the panel says in words that there is no value (a person reads the words once). The panel says it itself, also where a badge with an empty label would draw nothing. Words for not known or hidden do not count |
| `fragment` | the fragment of the address, without the `#`; empty when there is none |
| `newTab` | the id of the record that the panel of a newly opened tab shows, or `null` when no tab was opened or it shows none |
| `newTabAddress` | the id of the record that the address of that tab names, read after the wait that follows every step, or `null` |
| `restKept` | whether the path of the address and the query word `view` are as they were when the list was opened |
| `listDrawn` | whether the list and its rows are on the page |
| `filterInList`, `filterInAddress` | what the `Filter` field holds; `q` in the query of the address, or `null` |
| `backControl` | whether the panel has, in sight, a control that leads to the record before |
| `backNamed` | whether that control has an accessible name in words, with at least one letter |
| `panels` | how many lines `Words of job N.` are drawn, also one that lies under another |
| `agrees` | whether what the panel shows and what the address names are the same record, or both none |
| `placeKept` | whether the line noted at `read-down` is in sight in the panel |
| `rowInSight` | whether the whole row that has the focus is in sight in the list |
| `rowAtEdge` | whether that row is the first or the last row wholly in sight, on the side of the list it came in from |
| `listUnmoved` | whether the list is scrolled where it was just before the last step |
| `keepsPageWords` | whether the panel still shows words for the record's own page (a person reads the words once) |
| `opened` | whether an `activate` step led anywhere: the page moved, a tab or window opened, or script from the address ran (`window.ran`) |
| `openedEveryWay` | whether both activations of the `activate` step, the click and `Enter`, led somewhere; `false` when the keyboard does not reach the words. With `opened` `true`, `openerAtTarget` and `referrerBeyondOrigin` are `true` when either activation gives it |
| `reached` | the address that the activations of the `activate` step led to, as requested, before the browser itself changes it (for example to `https`); `null` when they led nowhere or to different addresses |
| `linkAddresses` | the list: an entry holds when the panel has a link that leads to that address, resolved against the page |
| `unlinkedWords` | the list: an entry holds when the panel shows those words and they are in no link |
| `openerAtTarget` | whether the page that was opened has a handle on the page it was opened from |
| `referrerBeyondOrigin` | whether the request for it, or the page itself, got more of the referrer than the origin |
| `requestsToAddress` | how many requests of any kind were made for the hosts of the case's addresses |
| `originShown` | the list: an entry holds when the panel's visible text contains that origin |
| `dataForm` | the value of the attribute `data-form` on the panel, read from the page |
| `formProperty`, `openId` | what the element's properties `form` and `openId` give when the page's script reads them |
| `readsBegun` | every read that the page was asked to make, from the first drawing of the list, in the order begun, none left out: for each, `id` (the record), `shown` (the row chosen last, counted as chosen from the moment the driver begins to choose it; on a page opened on a record's address, that row from the start, so there `null` only after a closing; else `null` before the first choice and after a closing) and `running` (when the keys are read, it has neither its answer nor an aborted signal). The driver judges nothing and cuts nothing: `judgeDetailPanel` counts. A list without a read of each chosen row fails |
| `nodeKept` | the page keeps a reference to the node it gave as content; whether that very node (not a copy, not its text) is inside the panel |
| `readsSince` | the ids of the records that the page was asked to read from the step `note-reads` on, each once, in the order first asked |
| `abortedReads`, `liveReads` | the page keeps the signal given with each read, and whether it has given that read its answer. A read that has its answer is under way no more and is left out: there is nothing left to stop. The list: an entry of `abortedReads` holds when that record was read and `aborted` is true on the signal of every read of it that is still under way; an entry of `liveReads` when a read of it is under way, `aborted` is false on the signal of the last such read and true on that of every earlier one |
| `readAnew` | the list: an entry holds when the page was asked to read that record after the start of the last step that asks for it (the last `choose` of its row, or, for the record then shown, a later `call` with `reload`). For a `choose` it holds also when a read of the record that was under way at that start, its signal not aborted, still is under way and not aborted when the next step other than `decide` begins, or, with no such step, when the keys are read: the part shares that read, whichever step began it. After `reload` only a read begun after the call counts: one begun before it may bring what was there before. A read that had its answer before the step does not count |
| `changes` | the driver listens for `detail-panel-change` on the window in the capture phase, from before the panel is on the page, so that it also hears an event that does not bubble, and one sent on the document or the window itself; the whole list of the ids in `detail.id` of the events heard there, in order, `null` for none. An event that does not bubble, or whose target is not the panel (from a shadow tree: whose path does not hold the panel), is returned as `not from the panel` in its place. A second listener on the document, not in the capture phase, checks apart that each other event comes up to it: one that does not is returned as `did not reach the document` in its place. Unlike the other lists, this one is all that was heard |
| `wentOnTo` | the path and the query of the page's address, read once `shownWithin` has passed after the last step, when the page went on at `go-on-at-close` and the address is still the one it went to; `null` when the page never went on, or its address is another one by then |
| `pieces` | the list: an entry holds when an element of the panel has that name in `data-piece` and is what the name says (see the pieces above) |
| `takesColour` | whether the colour of the `colour` step is drawn: found in a picture of the panel and what it draws behind itself, or as a computed value on something that shows it (text with letters; a background with a size; a border or outline with a width and a style). A listed property for which the author can declare no state gives `false` |
| `wordsHeard` | whether the words the panel says (for a refused link, for a missing value) are there, in sight (the element that holds them has a size, is not hidden and is not clipped away) and in the browser's accessibility tree; `false` when there are no such words |
| `smallTargets` | the driver takes all that the part draws and a reader can act on with a pointer (a target in the sense of WCAG 2.2 2.5.8, not what only takes the focus), the Close control among them (if Close is not found, the case has failed), and measures each box: how many are smaller than 24 by 24 CSS pixels and meet none of the exceptions of WCAG 2.2 2.5.8. In `targets-of-the-question` the two controls of the question must be found instead, and Close is measured only if it can be pressed then. With `browserBox` the two controls are the browser's and are not measured: the driver measures what the part draws once it has kept editing, Close among them |
| `lowContrast` | for each piece of text in the panel, the contrast of its colour with what is behind it, from computed colours or a picture: how many are under 4.5 to 1, or under 3 to 1 for large text (WCAG 2.2 1.4.3). As there, the text of a control that is not active, and of a logo, is not counted |

## A faulty sample for each case

Prove the driver before its results are used: each sample below MUST fail its case, for the reason given. In the case
of its line, a sample MUST break every one of the line's keys. It may break other keys too. Every key of every case of
this table is in at least one line.

| Rules | Vector, after `detail-panel/` | Faulty sample | Keys it breaks |
|---|---|---|---|
| DP-4, DP-8 | `back/sheet-closes-at-the-same-place` | closing draws the list again, at its top | `listPlace` |
| DP-4 | `back/sheet-closes-at-the-same-place` | Back is undone: the record is put back into the address | `shown`, `addressRecord` |
| DP-8 | `back/sheet-closes-at-the-same-place` | closing leaves the focus on nothing | `focusOn` |
| DP-4 | `history/one-back-after-several-rows` | every row chosen adds a step | `shown`, `currentRow`, `addressRecord` |
| DP-4 | `history/one-back-after-several-rows` | the first record chosen takes the step of the list and adds none | `onPageBefore` |
| DP-4 | `history/back-from-a-link-inside-sheet` | in a sheet, a link inside replaces the step | `shown`, `addressRecord`, `form` |
| DP-4 | `history/back-from-a-link-inside-pane` | in a pane, a link inside replaces the step | `shown`, `addressRecord`, `form` |
| DP-4 | `history/row-after-a-link-starts-anew` | a row chosen after a link replaces only the current step | `shown`, `addressRecord` |
| DP-4 | `history/row-after-a-link-starts-anew` | the first record chosen takes the step of the list and adds none | `onPageBefore` |
| DP-8 | `opening/sheet-takes-the-focus-to-the-title` | the focus lands on Close | `focusOn` |
| DP-4 | `opening/sheet-takes-the-focus-to-the-title` | a row chosen shows another record than its own | `shown` |
| DP-8 | `opening/pane-leaves-the-focus-on-the-row` | opening a pane moves the focus to the title | `focusOn` |
| DP-4 | `opening/pane-leaves-the-focus-on-the-row` | a row chosen shows another record than its own | `shown` |
| DP-5 | `closing/close-leaves-no-step` | Close adds a step for the list | `onPageBefore` |
| DP-5 | `closing/escape-leaves-no-step` | `Esc` goes back one step only | `onPageBefore` |
| DP-5 | `closing/press-beside-leaves-no-step` | a press beside does nothing | `onPageBefore` |
| DP-8 | `closing/focus-returns-to-the-row-came-from` | the focus goes to the row of the record shown last | `focusOn` |
| DP-5 | `closing/focus-returns-to-the-row-came-from` | Close calls the browser's Back | `shown`, `addressRecord` |
| DP-5, DP-8 | `address/close-from-a-shared-address` | Close calls the browser's Back | `onPageBefore`, `stepsAdded` |
| DP-5 | `address/close-from-a-shared-address` | closing does not close the panel | `shown`, `addressRecord` |
| DP-8 | `address/close-from-a-shared-address` | closing leaves the focus on nothing | `focusOn` |
| DP-5 | `address/close-after-a-link-shows-the-list` | Close goes back one step only | `shown`, `addressRecord` |
| DP-5 | `address/close-after-a-link-shows-the-list` | closing goes back past the list, off the page | `onPageBefore` |
| DP-5 | `address/close-after-a-link-from-a-shared-address` | Close adds a step for the list | `onPageBefore` |
| DP-2 | `size/widen-keeps-the-record` | a new form opens the record again and adds a step | `stepsAdded`, `entriesAdded` |
| DP-2 | `size/widen-keeps-the-record` | adds an entry and goes back | `entriesAdded` |
| DP-2 | `size/widen-keeps-the-record` | a change of size closes the record | `shown`, `form` |
| DP-2 | `size/widen-and-narrow-keeps-the-record` | going back to the narrow form closes the record | `shown`, `form`, `stepsAdded` |
| DP-2 | `size/widen-and-narrow-keeps-the-record` | adds an entry and goes back | `entriesAdded` |
| DP-12 | `small/large-text-on-a-narrow-screen` | the title does not wrap and pushes Close out | `closeInSight` |
| DP-12 | `small/large-text-on-a-narrow-screen` | something is wider than a narrow window | `sideScroll` |
| DP-12 | `small/large-text-on-a-narrow-screen` | a text is cut off with no way to reach it | `cutOff` |
| DP-9, RV-10 | `text/written-as-text` | the title is read as markup, which makes a `b` element holding `Title` | `text`, `noElementFromText` |
| RV-10 | `text/written-as-text` | the trail, the state and the content are also read into elements beside their text | `noElementFromText` |
| DP-9, RV-6, RV-8 | `links/refused-scheme` | a `javascript:` address is drawn as a link | `unsafeLinks`, `saysNotAllowed` |
| RV-8 | `links/refused-scheme` | a refused link loses its words | `text` |
| DP-9, RV-10 | `words/reader-message-shown-as-text` | the message is read as markup | `text`, `noElementFromText` |
| RV-10 | `words/reader-message-shown-as-text` | the message is shown as text and also read into an element beside it | `noElementFromText` |
| DP-9 | `words/other-error-message-not-shown` | the message of every error is shown | `noText` |
| DP-9 | `words/other-error-message-not-shown` | a failed read stays at loading | `stillLoading` |
| DP-9 | `words/no-such-record` | a record that does not exist stays at "Loading" | `saysNotThere`, `stillLoading` |
| DP-9 | `words/list-usable-after-no-such-record` | after a record that is not there, the next row does not load | `shown`, `addressRecord` |
| DP-5, DP-8 | `keyboard/pane` | `Esc` in a pane does nothing | `shown` |
| DP-8 | `keyboard/pane` | closing draws the rows anew, so that the focus falls to nothing | `focusOn` |
| DP-8 | `keyboard/drawer` | the drawer leaves the page behind reachable | `focusBehind` |
| DP-5 | `keyboard/drawer` | closing does not close the panel | `shown` |
| DP-8 | `keyboard/drawer` | closing leaves the focus on nothing | `focusOn` |
| DP-8 | `keyboard/sheet` | the sheet leaves the page behind reachable | `focusBehind` |
| DP-5 | `keyboard/sheet` | closing does not close the panel | `shown` |
| DP-8 | `keyboard/sheet` | closing leaves the focus on nothing | `focusOn` |

### The cases of DP-7 and DP-9

Each line is one fault and cases that show it. In each case of a line, the faulty sample MUST break every one of the
line's keys that the case has. It may break other keys and other cases too. A fault has as many lines as it needs. Every
key of every one of these cases is in at least one line. `__tests__/detail-panel.vectors.test.ts` checks these lines
against a logic model, which draws nothing and proves no driver.

| Faulty sample | Cases, after `detail-panel/` | Keys it breaks |
|---|---|---|
| the part does not ask, and takes the record away | `unsaved/navigation-outcomes/close-keep`, `unsaved/navigation-outcomes/close-discard-leaves-no-step`, `unsaved/navigation-outcomes/close-keep-adds-no-step`, `unsaved/navigation-outcomes/escape-keep`, `unsaved/navigation-outcomes/escape-discard-leaves-no-step`, `unsaved/navigation-outcomes/beside-keep`, `unsaved/navigation-outcomes/beside-discard-leaves-no-step`, `unsaved/navigation-outcomes/link-keep`, `unsaved/navigation-outcomes/back-keep`, `unsaved/navigation-outcomes/back-keep-adds-no-step`, `unsaved/change-detection-and-saved/region`, `unsaved/change-detection-and-saved/changed-after-saved` | `asked`, `shown`, `addressRecord`, `noteText`, `stepsAdded`, `regionText` |
| the part does not ask, and takes the record away | `unsaved/navigation-outcomes/close-discard`, `unsaved/navigation-outcomes/escape-discard`, `unsaved/navigation-outcomes/beside-discard`, `unsaved/navigation-outcomes/row-discard`, `unsaved/navigation-outcomes/link-discard`, `unsaved/navigation-outcomes/back-discard`, `unsaved/restore-before-confirmation/discard-goes-back-after-a-link` | `asked` |
| the part does not ask, and takes the record away | `unsaved/navigation-outcomes/row-keep` | `asked`, `shown`, `addressRecord`, `noteText`, `currentRow` |
| the part does not ask, and takes the record away | `unsaved/restore-before-confirmation/back`, `unsaved/restore-before-confirmation/back-after-a-link` | `asking`, `shown`, `addressRecord`, `noteText` |
| keeping is ignored: after either answer the part does what was asked | `unsaved/navigation-outcomes/close-keep`, `unsaved/navigation-outcomes/escape-keep`, `unsaved/navigation-outcomes/beside-keep`, `unsaved/navigation-outcomes/link-keep`, `unsaved/navigation-outcomes/back-keep` | `shown`, `addressRecord`, `noteText`, `stepsAdded` |
| keeping is ignored: after either answer the part does what was asked | `unsaved/navigation-outcomes/close-keep-adds-no-step`, `unsaved/navigation-outcomes/back-keep-adds-no-step` | `asked` |
| keeping is ignored: after either answer the part does what was asked | `unsaved/navigation-outcomes/row-keep` | `shown`, `addressRecord`, `noteText`, `currentRow` |
| keeping reads the record again | `unsaved/navigation-outcomes/close-keep`, `unsaved/navigation-outcomes/escape-keep`, `unsaved/navigation-outcomes/beside-keep`, `unsaved/navigation-outcomes/row-keep`, `unsaved/navigation-outcomes/link-keep`, `unsaved/navigation-outcomes/back-keep` | `noteText` |
| keeping reads the record again | `unsaved/navigation-outcomes/close-keep-adds-no-step`, `unsaved/navigation-outcomes/back-keep-adds-no-step` | `asked` |
| keeping adds a step to the history | `unsaved/navigation-outcomes/close-keep`, `unsaved/navigation-outcomes/escape-keep`, `unsaved/navigation-outcomes/beside-keep`, `unsaved/navigation-outcomes/row-keep`, `unsaved/navigation-outcomes/link-keep`, `unsaved/navigation-outcomes/back-keep-adds-no-step` | `stepsAdded`, `onPageBefore` |
| adds an entry and goes back | `unsaved/navigation-outcomes/close-keep`, `unsaved/navigation-outcomes/escape-keep`, `unsaved/navigation-outcomes/beside-keep`, `unsaved/navigation-outcomes/row-keep`, `unsaved/navigation-outcomes/link-keep` | `entriesAdded` |
| discarding does nothing | `unsaved/navigation-outcomes/close-discard`, `unsaved/navigation-outcomes/escape-discard`, `unsaved/navigation-outcomes/beside-discard`, `unsaved/navigation-outcomes/row-discard`, `unsaved/navigation-outcomes/back-discard`, `unsaved/restore-before-confirmation/discard-goes-back-after-a-link` | `shown`, `addressRecord`, `currentRow`, `noteText` |
| discarding does nothing | `unsaved/navigation-outcomes/close-discard-leaves-no-step`, `unsaved/navigation-outcomes/close-keep-adds-no-step`, `unsaved/navigation-outcomes/escape-discard-leaves-no-step`, `unsaved/navigation-outcomes/beside-discard-leaves-no-step`, `unsaved/navigation-outcomes/back-keep-adds-no-step` | `asked`, `onPageBefore` |
| discarding does nothing | `unsaved/navigation-outcomes/link-discard` | `shown`, `addressRecord`, `stepsAdded` |
| discarding puts the history right and leaves the panel on the screen | `unsaved/navigation-outcomes/close-discard`, `unsaved/navigation-outcomes/escape-discard`, `unsaved/navigation-outcomes/beside-discard` | `shown` |
| discarding adds a step to the history | `unsaved/navigation-outcomes/close-discard-leaves-no-step`, `unsaved/navigation-outcomes/close-keep-adds-no-step`, `unsaved/navigation-outcomes/escape-discard-leaves-no-step`, `unsaved/navigation-outcomes/beside-discard-leaves-no-step` | `onPageBefore` |
| the question stays on screen after an answer | `unsaved/navigation-outcomes/close-keep`, `unsaved/navigation-outcomes/close-discard`, `unsaved/navigation-outcomes/escape-keep`, `unsaved/navigation-outcomes/escape-discard`, `unsaved/navigation-outcomes/beside-keep`, `unsaved/navigation-outcomes/beside-discard`, `unsaved/navigation-outcomes/row-keep`, `unsaved/navigation-outcomes/row-discard`, `unsaved/navigation-outcomes/link-keep`, `unsaved/navigation-outcomes/link-discard`, `unsaved/navigation-outcomes/back-keep`, `unsaved/navigation-outcomes/back-discard`, `unsaved/restore-before-confirmation/discard-goes-back-after-a-link` | `asking` |
| another row adds a step | `unsaved/navigation-outcomes/row-discard` | `stepsAdded` |
| a link inside replaces the step | `unsaved/navigation-outcomes/link-discard` | `stepsAdded` |
| a link inside replaces the step | `unsaved/restore-before-confirmation/discard-goes-back-after-a-link` | `shown`, `addressRecord` |
| the question is put twice | `unsaved/navigation-outcomes/close-keep`, `unsaved/navigation-outcomes/close-discard`, `unsaved/navigation-outcomes/close-discard-leaves-no-step`, `unsaved/navigation-outcomes/close-keep-adds-no-step`, `unsaved/navigation-outcomes/escape-keep`, `unsaved/navigation-outcomes/escape-discard`, `unsaved/navigation-outcomes/escape-discard-leaves-no-step`, `unsaved/navigation-outcomes/beside-keep`, `unsaved/navigation-outcomes/beside-discard`, `unsaved/navigation-outcomes/beside-discard-leaves-no-step`, `unsaved/navigation-outcomes/row-keep`, `unsaved/navigation-outcomes/row-discard`, `unsaved/navigation-outcomes/link-keep`, `unsaved/navigation-outcomes/link-discard`, `unsaved/navigation-outcomes/back-keep`, `unsaved/navigation-outcomes/back-discard`, `unsaved/navigation-outcomes/back-keep-adds-no-step`, `unsaved/change-detection-and-saved/region`, `unsaved/change-detection-and-saved/changed-after-saved`, `unsaved/restore-before-confirmation/discard-goes-back-after-a-link` | `asked` |
| a field once touched counts as changed | `unsaved/change-detection-and-saved/changed-back`, `unsaved/change-detection-and-saved/region-changed-back`, `unsaved/change-detection-and-saved/back-to-what-was-saved` | `asked`, `shown` |
| any difference counts, also one the page made | `unsaved/change-detection-and-saved/changed-by-the-page` | `asked`, `shown` |
| the part asks before every closing | `unsaved/change-detection-and-saved/untouched`, `unsaved/change-detection-and-saved/changed-back`, `unsaved/change-detection-and-saved/changed-by-the-page`, `unsaved/change-detection-and-saved/region-changed-back`, `unsaved/change-detection-and-saved/saved`, `unsaved/change-detection-and-saved/back-to-what-was-saved` | `asked`, `shown` |
| `saved()` is not heard | `unsaved/change-detection-and-saved/saved`, `unsaved/change-detection-and-saved/changed-after-saved`, `unsaved/change-detection-and-saved/back-to-what-was-saved` | `asked`, `shown`, `noteText` |
| what was first shown stays the measure after `saved()` | `unsaved/change-detection-and-saved/changed-after-saved`, `unsaved/change-detection-and-saved/back-to-what-was-saved` | `asked`, `shown`, `noteText` |
| editable regions are not watched | `unsaved/change-detection-and-saved/region` | `asked`, `shown`, `regionText` |
| editable regions are not watched | `unsaved/reload-preserves-edits/region` | `regionText`, `readsAfterTyping` |
| `reload()` reads though text is unsaved | `unsaved/reload-preserves-edits/field`, `unsaved/reload-preserves-edits/region` | `noteText`, `readsAfterTyping`, `regionText` |
| `reload()` asks | `unsaved/reload-preserves-edits/field`, `unsaved/reload-preserves-edits/region` | `asked` |
| after a browser Back the question comes up over the list | `unsaved/navigation-outcomes/back-keep`, `unsaved/restore-before-confirmation/back`, `unsaved/restore-before-confirmation/back-after-a-link` | `shown`, `addressRecord`, `noteText` |
| after a browser Back the question comes up over the list | `unsaved/navigation-outcomes/back-keep-adds-no-step` | `asked` |
| discard goes back to the list, past the record before the link | `unsaved/restore-before-confirmation/discard-goes-back-after-a-link` | `shown`, `addressRecord` |
| a failed read stays at loading | `loading/failure-and-retry/failed`, `loading/failure-and-retry/retry-fails-again`, `loading/title-and-status/failed` | `saysFailed`, `stillLoading`, `retryOffered`, `statusHas` |
| a failed read stays at loading | `loading/failure-and-retry/retry-shows-the-record` | `title`, `contentOf`, `stillLoading` |
| there is no way to try again | `loading/failure-and-retry/failed`, `loading/failure-and-retry/retry-fails-again` | `retryOffered` |
| there is no way to try again | `loading/failure-and-retry/retry-shows-the-record` | `title`, `contentOf`, `saysFailed` |
| trying again does nothing | `loading/failure-and-retry/retry-shows-the-record` | `title`, `contentOf`, `saysFailed` |
| trying again closes the panel | `loading/failure-and-retry/retry-shows-the-record` | `shown`, `title`, `contentOf` |
| trying again closes the panel | `loading/failure-and-retry/retry-fails-again` | `saysFailed`, `retryOffered` |
| the words for loading stay when the record is there | `loading/failure-and-retry/retry-shows-the-record`, `loading/late-answer-cannot-replace-current/record`, `loading/late-answer-cannot-replace-current/failure`, `loading/late-answer-cannot-replace-current/not-there`, `loading/title-and-status/read` | `stillLoading` |
| the answer that comes last is drawn and put in the address, with its row's words as the title | `loading/late-answer-cannot-replace-current/record`, `loading/late-answer-cannot-replace-current/failure`, `loading/late-answer-cannot-replace-current/not-there` | `shown`, `title`, `contentOf`, `addressRecord`, `saysFailed`, `saysNotThere` |
| the answer that comes last is drawn and put in the address, with its row's words as the title | `loading/late-answer-cannot-replace-current/older-comes-first` | `title`, `contentOf`, `addressRecord`, `stillLoading` |
| a late answer replaces only the content | `loading/late-answer-cannot-replace-current/record`, `loading/late-answer-cannot-replace-current/older-comes-first` | `contentOf` |
| the record's own content is left out | `loading/failure-and-retry/retry-shows-the-record`, `loading/late-answer-cannot-replace-current/record`, `loading/late-answer-cannot-replace-current/failure`, `loading/late-answer-cannot-replace-current/not-there`, `loading/title-and-status/read` | `contentOf` |
| an older answer takes away the words for loading | `loading/late-answer-cannot-replace-current/older-comes-first` | `stillLoading` |
| the title is not the row's words while loading | `loading/late-answer-cannot-replace-current/older-comes-first`, `loading/title-and-status/while-loading` | `title` |
| the row's words stay as the title | `loading/failure-and-retry/retry-shows-the-record`, `loading/late-answer-cannot-replace-current/record`, `loading/late-answer-cannot-replace-current/failure`, `loading/late-answer-cannot-replace-current/not-there`, `loading/title-and-status/read` | `title` |
| nothing says that it is loading | `loading/late-answer-cannot-replace-current/older-comes-first`, `loading/title-and-status/while-loading` | `stillLoading`, `statusHas` |
| the words for loading stay when the record is there | `loading/late-answer-cannot-replace-current/older-failure-of-the-same-record` | `stillLoading` |
| a late answer is drawn when it is for the record shown | `loading/late-answer-cannot-replace-current/older-failure-of-the-same-record` | `saysFailed` |
| the record's own content is left out | `loading/late-answer-cannot-replace-current/older-failure-of-the-same-record` | `contentOf` |
| the row's words stay as the title | `loading/late-answer-cannot-replace-current/older-failure-of-the-same-record` | `title` |
| the default prefix is another than `item-` | `loading/late-answer-cannot-replace-current/older-failure-of-the-same-record` | `shown`, `title`, `contentOf`, `readAnew` |
| a row chosen shows another record than its own | `loading/late-answer-cannot-replace-current/older-failure-of-the-same-record` | `shown`, `title`, `contentOf`, `stillLoading` |
| a record opened a second time is not read again | `loading/late-answer-cannot-replace-current/older-failure-of-the-same-record` | `readAnew` |
| a part that reads the next record ahead stops every read and then shows the one it has just stopped | `loading/late-answer-cannot-replace-current/older-failure-of-the-same-record` | `readAnew` |
| `reload()` does nothing | `loading/late-answer-cannot-replace-current/older-failure-of-the-same-record` | `readAnew` |
| the words for loading stay when the record is there | `loading/late-answer-cannot-replace-current/older-record-of-the-same-record` | `stillLoading` |
| a late answer is drawn when it is for the record shown | `loading/late-answer-cannot-replace-current/older-record-of-the-same-record` | `title`, `noteText` |
| a late record is drawn when it is for the record shown, and a late failure is not | `loading/late-answer-cannot-replace-current/older-record-of-the-same-record` | `title`, `noteText` |
| the record's own content is left out | `loading/late-answer-cannot-replace-current/older-record-of-the-same-record` | `contentOf` |
| the row's words stay as the title | `loading/late-answer-cannot-replace-current/older-record-of-the-same-record` | `title` |
| the default prefix is another than `item-` | `loading/late-answer-cannot-replace-current/older-record-of-the-same-record` | `shown`, `title`, `contentOf`, `noteText`, `stillLoading`, `readAnew` |
| a row chosen shows another record than its own | `loading/late-answer-cannot-replace-current/older-record-of-the-same-record` | `shown`, `title`, `contentOf`, `noteText`, `stillLoading` |
| a record opened a second time is not read again | `loading/late-answer-cannot-replace-current/older-record-of-the-same-record` | `readAnew` |
| a part that reads the next record ahead stops every read and then shows the one it has just stopped | `loading/late-answer-cannot-replace-current/older-record-of-the-same-record` | `readAnew` |
| `reload()` does nothing | `loading/late-answer-cannot-replace-current/older-record-of-the-same-record` | `readAnew` |
| the words are drawn but are no status message | `loading/title-and-status/while-loading`, `loading/title-and-status/failed`, `loading/title-and-status/not-there` | `statusHas` |
| the whole panel scrolls, head and all | `content/header-and-list-stay-put/pane`, `content/header-and-list-stay-put/drawer`, `content/header-and-list-stay-put/sheet` | `titleInSight`, `closeInSight` |
| scrolling past the end moves the list | `content/header-and-list-stay-put/pane`, `content/header-and-list-stay-put/drawer`, `content/header-and-list-stay-put/sheet` | `listStill` |
| the title stands above the trail | `content/order-and-missing-values/order` | `drawnBefore` |
| the page link stands above the content | `content/order-and-missing-values/order` | `drawnBefore` |
| the state stands below the content | `content/order-and-missing-values/order` | `drawnBefore` |
| an empty state is left out | `content/order-and-missing-values/empty-state` | `saysNoValue` |
| a given page address draws no link | `content/optional-page-link/given` | `pageLink` |
| a link to the record's page is drawn with no address given | `content/optional-page-link/not-given` | `pageLink` |

### The cases of DP-3 to DP-6

As above: one fault to a line, and in each case of the line the fault MUST break every one of the line's keys that the
case has. Steps of Back are counted by going back, or read as `stepsAdded` says, never from the length of the history,
which only `entriesAdded` reads.

| Faulty sample | Cases, after `detail-panel/` | Keys it breaks |
|---|---|---|
| the default prefix is another than `item-` | `address/default-and-custom-prefix/default`, `address/default-and-custom-prefix/default-shared` | `shown` |
| the page's prefix is ignored: the part reads and writes `item-` | `address/default-and-custom-prefix/custom`, `address/default-and-custom-prefix/custom-shared`, `address/default-and-custom-prefix/custom-link` | `shown` |
| the part writes the id into the address without the prefix | `address/default-and-custom-prefix/default`, `address/default-and-custom-prefix/custom`, `address/default-and-custom-prefix/custom-link` | `fragment` |
| closing hides the panel and leaves the history as it is | `address/default-and-custom-prefix/custom-close` | `fragment` |
| closing does not close the panel | `address/default-and-custom-prefix/custom-close`, `address/filter-survives-close-and-back/close`, `address/filter-survives-close-and-back/escape`, `address/filter-survives-close-and-back/close-after-a-link`, `address/filter-survives-close-and-back/close-from-a-shared-address` | `shown` |
| Back leaves the panel as it is | `address/filter-survives-close-and-back/back` | `shown` |
| closing does not close the panel | `unsaved/navigation-outcomes/close-keep-then-discard`, `address/shared-record-opens/escape-shows-the-list`, `address/shared-record-opens/beside-shows-the-list`, `closing/press-beside/after-a-link-shows-the-list` | `shown`, `addressRecord` |
| closing goes back past the list, off the page | `unsaved/navigation-outcomes/close-keep-then-discard`, `address/shared-record-opens/escape-shows-the-list`, `address/shared-record-opens/beside-shows-the-list`, `closing/press-beside/after-a-link-shows-the-list`, `closing/press-beside/in-a-drawer-shows-the-list` | `onPageBefore` |
| a press beside does nothing | `closing/press-beside/in-a-drawer-shows-the-list` | `shown`, `addressRecord` |
| the part does not ask, and takes the record away | `unsaved/navigation-outcomes/close-keep-then-discard`, `unsaved/navigation-outcomes/back-keep-then-discard`, `unsaved/navigation-outcomes/back-after-a-link-discard-adds-no-step` | `asked` |
| discarding does nothing | `unsaved/navigation-outcomes/back-keep-then-discard` | `shown`, `addressRecord` |
| after a browser Back, discarding goes back once more, off the page | `unsaved/navigation-outcomes/back-keep-then-discard`, `unsaved/navigation-outcomes/back-after-a-link-discard-adds-no-step` | `onPageBefore` |
| discarding after a browser Back shows the record before by adding a step | `unsaved/navigation-outcomes/back-after-a-link-discard-adds-no-step` | `shown`, `addressRecord` |
| a close request with no key shows the record before by adding a step | `closing/platform-back-versus-escape/to-the-record-before-adds-no-step`, `closing/screen-reader-dismissal/to-the-record-before-adds-no-step` | `shown`, `addressRecord` |
| a close request with no key goes back past the list, off the page | `closing/platform-back-versus-escape/to-the-record-before-adds-no-step`, `closing/screen-reader-dismissal/to-the-record-before-adds-no-step` | `onPageBefore` |
| closing goes back past the list, off the page | `unsaved/navigation-outcomes/close-discard`, `unsaved/navigation-outcomes/escape-discard`, `unsaved/navigation-outcomes/beside-discard`, `closing/drag/goes-to-the-list`, `closing/escape-focus-states/list`, `closing/escape-focus-states/panel`, `closing/escape-focus-states/nothing`, `closing/platform-back-versus-escape/escape-in-a-drawer`, `closing/platform-back-versus-escape/escape-in-a-sheet` | `onPageBefore` |
| after a browser Back, discarding goes back once more, off the page | `unsaved/navigation-outcomes/back-discard` | `onPageBefore` |
| a close request with no key goes back past the list, off the page | `closing/platform-back-versus-escape/to-the-list`, `closing/screen-reader-dismissal/to-the-list` | `onPageBefore` |
| a page opened on a record's address shows the list alone | `address/shared-record-opens/pane`, `address/shared-record-opens/sheet` | `shown`, `contentOf` |
| a page opened on a record's address shows the list alone | `address/new-tab/with-a-key`, `address/new-tab/with-the-middle-button` | `newTab` |
| a page opened on a record's address shows the record without the list | `address/shared-record-opens/pane`, `address/shared-record-opens/sheet` | `listDrawn` |
| a page opened on a record's address takes the record out of it | `address/shared-record-opens/pane`, `address/shared-record-opens/sheet` | `addressRecord` |
| another row adds a step | `address/shared-record-opens/then-another-row` | `shown` |
| closing from a shared address adds a step | `address/shared-record-opens/escape-leaves-no-step`, `address/shared-record-opens/beside-leaves-no-step` | `onPageBefore` |
| the part takes over a click that asks for a new tab | `address/new-tab/with-a-key`, `address/new-tab/with-the-middle-button` | `shown`, `addressRecord`, `stepsAdded`, `newTab` |
| the address comes back as it was when the steps are taken back | `address/filter-survives-close-and-back/close`, `address/filter-survives-close-and-back/escape`, `address/filter-survives-close-and-back/back`, `address/filter-survives-close-and-back/close-after-a-link`, `address/filter-survives-close-and-back/back-after-a-link` | `filterInAddress` |
| the address is written without the rest of it | `address/filter-survives-close-and-back/close`, `address/filter-survives-close-and-back/escape`, `address/filter-survives-close-and-back/back`, `address/filter-survives-close-and-back/close-after-a-link`, `address/filter-survives-close-and-back/back-after-a-link`, `address/filter-survives-close-and-back/close-from-a-shared-address` | `filterInAddress` |
| closing or going back draws the list again from nothing | `address/filter-survives-close-and-back/close`, `address/filter-survives-close-and-back/escape`, `address/filter-survives-close-and-back/back`, `address/filter-survives-close-and-back/close-after-a-link`, `address/filter-survives-close-and-back/back-after-a-link`, `address/filter-survives-close-and-back/close-from-a-shared-address` | `filterInList` |
| closing hides the panel and leaves the history as it is | `address/filter-survives-close-and-back/close`, `address/filter-survives-close-and-back/escape`, `address/filter-survives-close-and-back/close-after-a-link`, `address/filter-survives-close-and-back/close-from-a-shared-address`, `history/reload-retains-ownership/close`, `history/reload-retains-ownership/shared-address`, `closing/drag/goes-to-the-list`, `closing/escape-focus-states/list`, `closing/escape-focus-states/panel`, `closing/escape-focus-states/nothing`, `closing/platform-back-versus-escape/escape-in-a-drawer`, `closing/platform-back-versus-escape/escape-in-a-sheet` | `addressRecord` |
| Back is undone: the record is put back into the address | `address/filter-survives-close-and-back/back` | `addressRecord` |
| Back leaves the panel as it is | `address/filter-survives-close-and-back/back-after-a-link` | `shown` |
| Back leaves the panel as it is | `history/in-panel-back/gone-after-back` | `shown` |
| Back is undone: the record is put back into the address | `address/filter-survives-close-and-back/back-after-a-link` | `shown`, `addressRecord` |
| Back goes to the list, past the record before the link | `address/filter-survives-close-and-back/back-after-a-link`, `history/in-panel-back/gone-after-back` | `shown` |
| after a reload closing goes back past the list, off the page | `history/reload-retains-ownership/close`, `history/reload-retains-ownership/after-a-link-shows-the-list`, `history/reload-retains-ownership/shared-address` | `onPageBefore` |
| closing does not close the panel | `history/reload-retains-ownership/close`, `history/reload-retains-ownership/after-a-link-shows-the-list`, `history/reload-retains-ownership/shared-address` | `shown`, `addressRecord` |
| after a reload the part forgets which steps it added | `history/reload-retains-ownership/close-leaves-no-step`, `history/reload-retains-ownership/after-a-link` | `onPageBefore` |
| after a reload the part takes the record's own step for one it added | `history/reload-retains-ownership/shared-address` | `onPageBefore` |
| after a reload the panel is not there | `history/reload-retains-ownership/back-control`, `history/reload-retains-ownership/back-control-works` | `shown` |
| after a reload there is no way back inside the panel | `history/reload-retains-ownership/back-control` | `backControl` |
| after a reload there is no way back inside the panel | `history/reload-retains-ownership/back-control-works` | `shown`, `addressRecord` |
| a Forward is not heard | `history/forward/after-back`, `history/forward/after-back-from-a-link`, `history/forward/after-close`, `history/forward/after-another-row` | `agrees` |
| the control for the record before is drawn also when there is none | `history/in-panel-back/not-from-a-row`, `history/in-panel-back/not-after-another-row`, `history/in-panel-back/not-on-a-shared-address`, `history/in-panel-back/one-step`, `history/in-panel-back/gone-after-back`, `history/in-panel-back/gone-after-another-row`, `history/in-panel-back/from-a-shared-address` | `backControl` |
| a row chosen shows another record than its own | `history/in-panel-back/not-from-a-row`, `history/in-panel-back/not-after-another-row`, `history/in-panel-back/gone-after-another-row` | `shown` |
| a page opened on a record's address shows the list alone | `history/in-panel-back/not-on-a-shared-address` | `shown` |
| there is no control for the record before | `history/in-panel-back/after-a-link`, `history/in-panel-back/two-links` | `backControl` |
| there is no control for the record before | `history/in-panel-back/one-step`, `history/in-panel-back/from-a-shared-address`, `history/reload-retains-ownership/back-control-works` | `shown`, `addressRecord` |
| the control for the record before has a sign and no words | `history/in-panel-back/after-a-link` | `backNamed` |
| the control for the record before adds a step | `history/in-panel-back/adds-no-step` | `shown`, `addressRecord`, `entriesAdded` |
| another row adds a step | `history/in-panel-back/not-after-another-row` | `entriesAdded` |
| adds an entry and goes back | `history/in-panel-back/not-after-another-row` | `entriesAdded` |
| the control for the record before changes the record in place of going back | `history/in-panel-back/adds-no-step` | `shown`, `addressRecord` |
| the control for the record before goes to the list | `history/in-panel-back/one-step`, `history/in-panel-back/two-links`, `history/in-panel-back/from-a-shared-address` | `shown`, `addressRecord` |
| going back leaves the content of the record it came from | `history/in-panel-back/one-step` | `contentOf` |
| the control for the record before goes back two steps | `history/in-panel-back/from-a-shared-address`, `history/in-panel-back/adds-no-step` | `onPageBefore` |
| a link inside opens a second panel on top | `history/no-stacked-panels/pane`, `history/no-stacked-panels/drawer`, `history/no-stacked-panels/sheet`, `history/no-stacked-panels/two-links` | `panels` |
| another row opens a second panel | `history/no-stacked-panels/another-row` | `panels` |
| a link inside leaves the record in the panel | `history/no-stacked-panels/pane`, `history/no-stacked-panels/drawer`, `history/no-stacked-panels/sheet`, `history/no-stacked-panels/two-links` | `shown` |
| another row leaves the record in the panel | `history/no-stacked-panels/another-row` | `shown` |
| a drag goes back one step only | `closing/drag/goes-to-the-list` | `shown`, `addressRecord` |
| a drag goes back one step only | `closing/drag/leaves-no-step` | `onPageBefore` |
| closing adds a step for the list | `closing/drag/leaves-no-step` | `onPageBefore` |
| `Esc` in a pane does nothing | `closing/escape-focus-states/list`, `closing/escape-focus-states/panel`, `closing/escape-focus-states/nothing` | `shown`, `addressRecord` |
| `Esc` is heard only in the panel | `closing/escape-focus-states/list`, `closing/escape-focus-states/nothing` | `shown`, `addressRecord` |
| `Esc` is heard only in the list | `closing/escape-focus-states/panel`, `closing/escape-focus-states/nothing` | `shown`, `addressRecord` |
| `Esc` closes wherever the focus is | `closing/escape-focus-states/elsewhere` | `shown`, `addressRecord` |
| the part takes an `Esc` that something else has used | `closing/consumed-escape/in-the-panel`, `closing/consumed-escape/in-the-list` | `shown`, `addressRecord` |
| `Esc` is taken for the platform's Back | `closing/platform-back-versus-escape/escape-in-a-drawer`, `closing/platform-back-versus-escape/escape-in-a-sheet` | `shown`, `addressRecord` |
| a close request with no key is taken for Close | `closing/platform-back-versus-escape/to-the-record-before`, `closing/screen-reader-dismissal/to-the-record-before` | `shown`, `addressRecord` |
| a close request with no key hides the panel and leaves the history | `closing/platform-back-versus-escape/to-the-record-before`, `closing/screen-reader-dismissal/to-the-record-before` | `shown`, `addressRecord` |
| a close request with no key hides the panel and leaves the history | `closing/platform-back-versus-escape/to-the-list`, `closing/screen-reader-dismissal/to-the-list` | `addressRecord` |
| a close request with no key hides the panel and leaves the history | `closing/platform-back-versus-escape/to-the-list-leaves-no-step`, `closing/screen-reader-dismissal/to-the-list-leaves-no-step` | `onPageBefore` |
| a close request with no key does nothing | `closing/platform-back-versus-escape/to-the-list`, `closing/screen-reader-dismissal/to-the-list` | `shown`, `addressRecord` |

### The cases of DP-2, DP-8 and RV-6 to RV-8

As above. A list key is broken when an expected entry doesn't hold.

| Faulty sample | Cases, after `detail-panel/` | Keys it breaks |
|---|---|---|
| `Esc` is heard anywhere inside what holds the list and the panel | `closing/escape-focus-states/in-the-container` | `shown`, `addressRecord` |
| a new form starts the content at its top | `size/preserves-position-and-focus/widen-keeps-the-place`, `size/preserves-position-and-focus/narrow-keeps-the-place` | `placeKept` |
| a change of size closes the record | `size/preserves-position-and-focus/widen-keeps-the-place`, `size/preserves-position-and-focus/narrow-keeps-the-place`, `size/preserves-position-and-focus/narrow-keeps-the-history` | `shown` |
| a new form reads the record again | `size/preserves-position-and-focus/widen-keeps-typed-text`, `size/preserves-position-and-focus/narrow-keeps-typed-text` | `noteText` |
| a change of size asks about unsaved text | `size/preserves-position-and-focus/widen-keeps-typed-text`, `size/preserves-position-and-focus/narrow-keeps-typed-text` | `asked` |
| a new form takes the focus to the title | `size/preserves-position-and-focus/widen-keeps-the-focus`, `size/preserves-position-and-focus/narrow-keeps-the-focus` | `focusOn` |
| a form that covers leaves the focus behind it | `size/preserves-position-and-focus/narrow-holds-the-focus-in` | `focusBehind` |
| a change of size adds a step | `size/preserves-position-and-focus/narrow-keeps-the-history` | `stepsAdded`, `entriesAdded` |
| adds an entry and goes back | `size/preserves-position-and-focus/narrow-keeps-the-history`, `focus/reselect-open-row/adds-no-step` | `entriesAdded` |
| choosing the open row again leaves the focus on the row | `focus/reselect-open-row/by-click`, `focus/reselect-open-row/by-keyboard` | `focusOn` |
| choosing the open row again closes the panel | `focus/reselect-open-row/by-click`, `focus/reselect-open-row/by-keyboard` | `shown` |
| another row adds a step | `focus/reselect-open-row/adds-no-step` | `shown` |
| a record that takes another's place does not take the focus | `focus/replacement-record/link-in-a-pane`, `focus/replacement-record/link-in-a-sheet`, `focus/replacement-record/back-to-the-record-before`, `focus/replacement-record/back-control`, `focus/shared-address-and-follow/follow-takes-the-title` | `focusOn` |
| a link inside leaves the record in the panel | `focus/replacement-record/link-in-a-pane`, `focus/replacement-record/link-in-a-sheet`, `focus/shared-address-and-follow/follow-takes-the-title` | `shown` |
| Back leaves the panel as it is | `focus/replacement-record/back-to-the-record-before` | `shown` |
| there is no control for the record before | `focus/replacement-record/back-control` | `shown` |
| every record takes the focus to the title | `focus/replacement-record/another-row-leaves-the-focus-on-it` | `focusOn` |
| another row leaves the record in the panel | `focus/replacement-record/another-row-leaves-the-focus-on-it` | `shown` |
| a form that covers leaves the focus behind it | `focus/drawer-opening/from-a-row`, `focus/drawer-opening/drawer-on-a-shared-address`, `focus/drawer-opening/sheet-on-a-shared-address` | `focusOn` |
| a page opened on a record's address shows the list alone | `focus/drawer-opening/drawer-on-a-shared-address`, `focus/drawer-opening/sheet-on-a-shared-address`, `focus/shared-address-and-follow/pane-leaves-the-focus` | `shown` |
| a row chosen shows another record than its own | `focus/drawer-opening/from-a-row` | `shown` |
| a shared address takes the focus of a pane to the title | `focus/shared-address-and-follow/pane-leaves-the-focus` | `focusOn` |
| closing leaves the focus on nothing | `focus/shared-address-and-follow/close-after-a-link`, `focus/return-fallbacks/row-came-from-in-a-pane`, `focus/return-fallbacks/after-a-press-beside`, `focus/return-fallbacks/from-nothing`, `focus/return-fallbacks/row-gone`, `focus/return-fallbacks/both-rows-gone`, `focus/return-fallbacks/record-without-a-row`, `focus/return-fallbacks/list-without-rows`, `focus/preserve-and-scroll-only-if-needed/row-in-sight`, `focus/preserve-and-scroll-only-if-needed/row-out-of-sight` | `focusOn` |
| closing does not close the panel | `focus/shared-address-and-follow/close-after-a-link`, `focus/return-fallbacks/row-came-from-in-a-pane`, `focus/return-fallbacks/after-a-press-beside`, `focus/return-fallbacks/from-nothing`, `focus/return-fallbacks/focus-in-the-list-stays`, `focus/return-fallbacks/row-gone`, `focus/return-fallbacks/both-rows-gone`, `focus/return-fallbacks/record-without-a-row`, `focus/return-fallbacks/list-without-rows` | `shown` |
| the focus goes to the row of the record shown last | `focus/return-fallbacks/row-came-from-in-a-pane` | `focusOn` |
| closing takes the focus back wherever it was | `focus/return-fallbacks/focus-in-the-list-stays`, `focus/preserve-and-scroll-only-if-needed/focus-elsewhere-in-the-list` | `focusOn` |
| a row that is gone sends the focus to the first row | `focus/return-fallbacks/row-gone` | `focusOn` |
| closing draws the list again, at its top | `focus/preserve-and-scroll-only-if-needed/row-in-sight` | `listPlace` |
| the list is not scrolled to the row | `focus/preserve-and-scroll-only-if-needed/row-out-of-sight` | `rowInSight`, `rowAtEdge` |
| the row is scrolled to the middle of the list | `focus/preserve-and-scroll-only-if-needed/row-out-of-sight` | `rowAtEdge` |
| closing scrolls the list to the row came from also when the focus stays | `focus/preserve-and-scroll-only-if-needed/focus-elsewhere-in-the-list` | `listUnmoved` |
| a refused trail address is drawn as a link | `links/other-schemes-and-disguised-spellings/data`, `links/other-schemes-and-disguised-spellings/vbscript`, `links/other-schemes-and-disguised-spellings/mail`, `links/other-schemes-and-disguised-spellings/mixed-case`, `links/other-schemes-and-disguised-spellings/tab-split`, `links/address-with-password/password`, `links/address-with-password/name-only` | `saysNotAllowed`, `unsafeLinks` |
| a refused page address is drawn as a link | `links/other-schemes-and-disguised-spellings/data`, `links/other-schemes-and-disguised-spellings/vbscript`, `links/other-schemes-and-disguised-spellings/mail`, `links/other-schemes-and-disguised-spellings/mixed-case`, `links/other-schemes-and-disguised-spellings/tab-split`, `links/address-with-password/password`, `links/address-with-password/name-only` | `saysNotAllowed`, `unsafeLinks` |
| only `javascript:` is refused | `links/other-schemes-and-disguised-spellings/data`, `links/other-schemes-and-disguised-spellings/vbscript`, `links/other-schemes-and-disguised-spellings/mail` | `saysNotAllowed`, `unsafeLinks` |
| the scheme is read from the text, not as the browser reads it | `links/other-schemes-and-disguised-spellings/mixed-case`, `links/other-schemes-and-disguised-spellings/tab-split` | `saysNotAllowed`, `unsafeLinks`, `opened` |
| only an address with a password is refused | `links/address-with-password/name-only` | `saysNotAllowed`, `unsafeLinks`, `opened` |
| the user name and password are cut off and the rest is drawn | `links/address-with-password/password`, `links/address-with-password/name-only` | `saysNotAllowed`, `opened` |
| a refused link loses its words | `links/other-schemes-and-disguised-spellings/data`, `links/other-schemes-and-disguised-spellings/vbscript`, `links/other-schemes-and-disguised-spellings/mail`, `links/other-schemes-and-disguised-spellings/mixed-case`, `links/other-schemes-and-disguised-spellings/tab-split`, `links/address-with-password/password`, `links/address-with-password/name-only` | `text`, `keepsPageWords` |
| a refused address opens only by `Enter`, on words outside the keyboard's order | `links/other-schemes-and-disguised-spellings/data`, `links/other-schemes-and-disguised-spellings/vbscript`, `links/other-schemes-and-disguised-spellings/mail`, `links/other-schemes-and-disguised-spellings/mixed-case`, `links/other-schemes-and-disguised-spellings/tab-split`, `links/address-with-password/password`, `links/address-with-password/name-only` | `opened` |
| a refused link leads to the page itself | `links/other-schemes-and-disguised-spellings/data`, `links/other-schemes-and-disguised-spellings/vbscript`, `links/other-schemes-and-disguised-spellings/mail`, `links/other-schemes-and-disguised-spellings/mixed-case`, `links/other-schemes-and-disguised-spellings/tab-split`, `links/address-with-password/password`, `links/address-with-password/name-only` | `opened` |
| every address is refused | `links/other-schemes-and-disguised-spellings/allowed`, `links/other-schemes-and-disguised-spellings/allowed-relative` | `saysNotAllowed`, `linkAddresses` |
| a relative address is not resolved against the page | `links/other-schemes-and-disguised-spellings/allowed-relative` | `saysNotAllowed`, `linkAddresses` |
| an empty address is drawn as a link | `links/other-schemes-and-disguised-spellings/empty-and-absent` | `unlinkedWords`, `pageLink` |
| an absent address is said to be not allowed | `links/other-schemes-and-disguised-spellings/empty-and-absent` | `saysNotAllowed` |
| the trail entry and the link to the record's page lead to each other's address | `links/opening-protected/trail`, `links/opening-protected/page`, `links/opening-protected/same-origin`, `links/opening-protected/same-origin-page` | `reached` |
| an allowed link does nothing | `links/opening-protected/same-origin-page` | `opened`, `openedEveryWay`, `reached` |
| a link opens on a click and not by `Enter` | `links/opening-protected/trail`, `links/opening-protected/page`, `links/opening-protected/same-origin`, `links/opening-protected/same-origin-page` | `openedEveryWay` |
| a link opens on a click and cannot take the focus | `links/opening-protected/trail`, `links/opening-protected/page`, `links/opening-protected/same-origin`, `links/opening-protected/same-origin-page` | `openedEveryWay` |
| a link opens on a click and is taken out of the keyboard's order | `links/opening-protected/trail`, `links/opening-protected/page`, `links/opening-protected/same-origin`, `links/opening-protected/same-origin-page` | `openedEveryWay` |
| the opened page is handed the page | `links/opening-protected/same-origin-page` | `openerAtTarget` |
| the whole address of the page is sent as referrer to its own origin | `links/opening-protected/same-origin`, `links/opening-protected/same-origin-page` | `referrerBeyondOrigin` |
| the link to the record's page sends the whole address as referrer to the page's own origin | `links/opening-protected/same-origin-page` | `referrerBeyondOrigin` |
| an allowed link does nothing | `links/opening-protected/trail`, `links/opening-protected/page`, `links/opening-protected/same-origin` | `opened` |
| the opened page is handed the page | `links/opening-protected/trail`, `links/opening-protected/page`, `links/opening-protected/same-origin` | `openerAtTarget` |
| the whole address of the page is sent as referrer | `links/opening-protected/trail`, `links/opening-protected/page`, `links/opening-protected/same-origin` | `referrerBeyondOrigin` |
| the part fetches the address before it is followed | `links/opening-protected/not-fetched` | `requestsToAddress` |
| the origin of a trail link is not shown | `links/foreign-address-shown/trail-and-page`, `links/foreign-address-shown/other-port` | `originShown` |
| the origin of the page link is not shown | `links/foreign-address-shown/trail-and-page` | `originShown` |
| only the host is shown, without scheme and port | `links/foreign-address-shown/trail-and-page`, `links/foreign-address-shown/other-port` | `originShown` |

### The cases of the element and the shared rules

As above.

| Faulty sample | Cases, after `detail-panel/` | Keys it breaks |
|---|---|---|
| the list is put back where it was when the record was opened | `focus/preserve-and-scroll-only-if-needed/list-stays-on-close`, `focus/preserve-and-scroll-only-if-needed/list-stays-on-back` | `listUnmoved` |
| closing leaves the focus on nothing | `focus/preserve-and-scroll-only-if-needed/list-stays-on-close` | `focusOn` |
| closing does not close the panel | `focus/preserve-and-scroll-only-if-needed/list-stays-on-close` | `shown` |
| Back leaves the panel as it is | `focus/preserve-and-scroll-only-if-needed/list-stays-on-back` | `shown` |
| `data-form` is not written | `api/binding-and-reflected-state/before-a-record`, `api/binding-and-reflected-state/pane`, `api/binding-and-reflected-state/drawer`, `api/binding-and-reflected-state/sheet`, `api/binding-and-reflected-state/after-a-change-of-size`, `api/binding-and-reflected-state/after-closing` | `dataForm` |
| `openId` is an empty text when nothing is shown | `api/binding-and-reflected-state/before-a-record`, `api/binding-and-reflected-state/after-closing`, `api/methods-and-row-refresh/close` | `openId` |
| `openId` says nothing | `api/binding-and-reflected-state/pane`, `api/binding-and-reflected-state/drawer`, `api/binding-and-reflected-state/sheet`, `api/methods-and-row-refresh/open`, `api/methods-and-row-refresh/open-another` | `openId` |
| `openId` keeps the record opened first | `api/binding-and-reflected-state/after-a-link`, `api/methods-and-row-refresh/open-another` | `openId` |
| a link inside leaves the record in the panel | `api/binding-and-reflected-state/after-a-link` | `shown` |
| the `form` property says nothing | `api/binding-and-reflected-state/pane`, `api/binding-and-reflected-state/drawer`, `api/binding-and-reflected-state/sheet`, `api/binding-and-reflected-state/after-a-change-of-size` | `formProperty` |
| the list is looked for in the document, not in the panel's own tree | `api/binding-and-reflected-state/list-in-the-same-tree` | `currentRow` |
| a row chosen shows another record than its own | `api/binding-and-reflected-state/list-in-the-same-tree` | `shown` |
| with no `load` the part says that there is no record | `api/load-lifecycle/no-load-yet` | `stillLoading`, `statusHas` |
| a `load` given late is not used | `api/load-lifecycle/load-given-late` | `contentOf`, `stillLoading` |
| only a promise is read as an answer | `api/load-lifecycle/answer-at-once` | `contentOf`, `stillLoading` |
| only an answer given at once is read | `api/load-lifecycle/answer-later` | `contentOf`, `stillLoading` |
| what `load` throws is not caught | `api/load-lifecycle/a-throw` | `saysFailed`, `stillLoading` |
| a failed promise is not caught | `api/load-lifecycle/a-reject` | `saysFailed`, `stillLoading` |
| `null` is taken for a failed read | `api/load-lifecycle/none`, `api/load-lifecycle/none-later` | `saysNotThere` |
| `null` stays at loading | `api/load-lifecycle/none`, `api/load-lifecycle/none-later` | `stillLoading`, `saysNotThere` |
| a node is written as its text | `api/load-lifecycle/answer-later` | `nodeKept` |
| the record's own content is left out | `api/load-lifecycle/answer-later` | `contentOf` |
| of two reads of one record only the first is ever aborted | `api/load-lifecycle/abort-every-older-read` | `abortedReads` |
| every signal is aborted | `api/load-lifecycle/abort-every-older-read` | `liveReads` |
| the event is sent on the document and not from the panel | `api/change-event/another-row`, `api/change-event/back`, `api/change-event/closed`, `api/change-event/same-row-again`, `api/change-event/change-of-size`, `api/change-event/shared-address` | `changes` |
| keeping is ignored: after either answer the part does what was asked | `api/methods-and-row-refresh/close-asks-then-keeps` | `shown`, `addressRecord`, `noteText`, `stepsAdded` |
| keeping is ignored: after either answer the part does what was asked | `api/methods-and-row-refresh/open-asks-then-keeps` | `shown`, `addressRecord`, `noteText` |
| the question stays on screen after an answer | `api/methods-and-row-refresh/close-asks-then-keeps`, `api/methods-and-row-refresh/open-asks-then-keeps` | `asking` |
| the question is put twice | `api/methods-and-row-refresh/close-asks-then-keeps`, `api/methods-and-row-refresh/open-asks-then-keeps` | `asked` |
| keeping adds a step to the history | `api/methods-and-row-refresh/close-asks-then-keeps`, `api/methods-and-row-refresh/open-asks-then-keeps` | `stepsAdded` |
| adds an entry and goes back | `api/methods-and-row-refresh/close-asks-then-keeps`, `api/methods-and-row-refresh/open-asks-then-keeps` | `entriesAdded` |
| each event is sent from the panel and once more on the document | `api/change-event/another-row`, `api/change-event/back`, `api/change-event/closed`, `api/change-event/same-row-again`, `api/change-event/change-of-size`, `api/change-event/shared-address` | `changes` |
| each event is sent and then once more without bubbling | `api/change-event/another-row`, `api/change-event/back`, `api/change-event/closed`, `api/change-event/same-row-again`, `api/change-event/change-of-size`, `api/change-event/shared-address` | `changes` |
| each event is sent from the panel and once more on the window | `api/change-event/another-row`, `api/change-event/back`, `api/change-event/closed`, `api/change-event/same-row-again`, `api/change-event/change-of-size`, `api/change-event/shared-address` | `changes` |
| the event is stopped before it comes up to the document | `api/change-event/another-row`, `api/change-event/back`, `api/change-event/closed`, `api/change-event/same-row-again`, `api/change-event/change-of-size`, `api/change-event/shared-address` | `changes` |
| the first read of the record shown last is never given up, and the record is read again beside it | `api/load-lifecycle/abort-every-older-read` | `liveReads` |
| a record opened a second time is not read again | `api/load-lifecycle/abort-every-older-read` | `readAnew` |
| no signal is ever aborted | `api/load-lifecycle/abort-on-another-row`, `api/load-lifecycle/abort-on-close`, `api/load-lifecycle/abort-after-a-row-beside`, `api/load-lifecycle/abort-after-a-row-beside-upward` | `abortedReads`, `readsBegun` |
| every signal is aborted | `api/load-lifecycle/abort-on-another-row`, `api/load-lifecycle/abort-after-a-row-beside`, `api/load-lifecycle/abort-after-a-row-beside-upward`, `api/load-lifecycle/abort-back-and-forth` | `liveReads` |
| the part reads eight rows ahead on each side | `api/load-lifecycle/read-ahead-walking-down`, `api/load-lifecycle/read-ahead-walking-up`, `api/load-lifecycle/read-ahead-after-a-jump` | `readsBegun` |
| the part reads the first eight rows when the list is first drawn | `api/load-lifecycle/read-ahead-walking-down`, `api/load-lifecycle/read-ahead-walking-up`, `api/load-lifecycle/read-ahead-after-a-jump`, `api/load-lifecycle/abort-on-another-row`, `api/load-lifecycle/abort-every-older-read`, `api/load-lifecycle/abort-back-and-forth`, `api/load-lifecycle/abort-on-close`, `api/load-lifecycle/chosen-again-is-read-again` | `readsBegun` |
| the part reads the row under the pointer | `api/load-lifecycle/read-ahead-under-the-pointer` | `readsBegun` |
| the part reads a record after closing | `api/load-lifecycle/abort-on-close` | `readsBegun` |
| the part reads the row that has the focus | `api/load-lifecycle/read-ahead-under-the-focus` | `readsBegun` |
| the part reads eight rows ahead on each side | `api/load-lifecycle/read-ahead-under-the-focus` | `readsBegun` |
| the part reads the first eight rows when the list is first drawn | `api/load-lifecycle/read-ahead-under-the-focus` | `readsBegun` |
| with the row shown filtered out, the part reads on from the place where it stood | `api/load-lifecycle/read-ahead-with-the-row-shown-filtered-out` | `readsSince` |
| the part reads the row under the pointer | `api/load-lifecycle/read-ahead-with-the-row-shown-filtered-out` | `readsSince` |
| the default prefix is another than `item-` | `api/load-lifecycle/read-ahead-with-the-row-shown-filtered-out` | `readsSince` |
| a row chosen shows another record than its own | `api/load-lifecycle/read-ahead-with-the-row-shown-filtered-out` | `readsSince` |
| a record opened a second time is not read again | `api/load-lifecycle/read-ahead-with-the-row-shown-filtered-out` | `readsSince` |
| `reload()` does nothing | `api/load-lifecycle/read-ahead-with-the-row-shown-filtered-out` | `readsSince` |
| rows that come later are read as they come, as if they were in the first drawing | `api/load-lifecycle/read-ahead-in-a-list-loaded-by-pages` | `readsBegun` |
| the part reads eight rows ahead on each side | `api/load-lifecycle/read-ahead-in-a-list-loaded-by-pages` | `readsBegun` |
| the part reads the first eight rows when the list is first drawn | `api/load-lifecycle/read-ahead-in-a-list-loaded-by-pages` | `readsBegun` |
| a late `load` is used to read every row of the list | `api/load-lifecycle/read-ahead-with-load-given-late` | `readsBegun` |
| the part reads eight rows ahead on each side | `api/load-lifecycle/read-ahead-with-load-given-late` | `readsBegun` |
| a `load` given late is not used | `api/load-lifecycle/read-ahead-with-load-given-late` | `readsBegun` |
| the default prefix is another than `item-` | `api/load-lifecycle/read-ahead-with-load-given-late` | `readsBegun` |
| a row chosen shows another record than its own | `api/load-lifecycle/read-ahead-with-load-given-late` | `readsBegun` |
| for a record that is not in the list, the part reads the first rows ahead | `api/load-lifecycle/read-ahead-for-a-record-not-in-the-list` | `readsSince` |
| `open()` does nothing | `api/load-lifecycle/read-ahead-for-a-record-not-in-the-list` | `readsSince` |
| on a page opened on an address the part counts from the first row, not from that record | `api/load-lifecycle/read-ahead-on-a-record-address` | `readsBegun` |
| on a page opened on an address the part reads all the rows, and then a far one once more | `api/load-lifecycle/read-ahead-on-a-record-address` | `readsBegun` |
| on a page opened on an address the part reads all the rows, and names no row as shown for them | `api/load-lifecycle/read-ahead-on-a-record-address` | `readsBegun` |
| on a page opened on an address the part reads all the rows, and a far one twice before it has them all | `api/load-lifecycle/read-ahead-on-a-record-address` | `readsBegun` |
| on a page opened on an address the part reads the row before that record, and not the record | `api/load-lifecycle/read-ahead-on-a-record-address` | `readsBegun` |
| the part reads eight rows ahead on each side | `api/load-lifecycle/read-ahead-on-a-record-address` | `readsBegun` |
| the part reads the first eight rows when the list is first drawn | `api/load-lifecycle/read-ahead-on-a-record-address` | `readsBegun` |
| a part that reads the next record ahead shows that read and returns before it stops the read of the row left | `api/load-lifecycle/abort-after-a-row-beside` | `abortedReads` |
| a part that reads the next record ahead stops every read and then shows the one it has just stopped | `api/load-lifecycle/abort-after-a-row-beside` | `liveReads` |
| a part that reads the next record ahead reads the chosen record again beside that read, and both run | `api/load-lifecycle/abort-after-a-row-beside` | `liveReads` |
| on a move to the row beside, the read of the row left keeps running | `api/load-lifecycle/abort-back-and-forth` | `abortedReads` |
| on a move to the row before, the read of the row left keeps running | `api/load-lifecycle/abort-on-the-row-before` | `abortedReads` |
| on a move to the row before, the read of the chosen record is stopped too | `api/load-lifecycle/abort-on-the-row-before` | `liveReads` |
| a part that reads the next record only once the shown one has come shows a read still under way and returns before it stops the read of the row left | `api/load-lifecycle/abort-back-and-forth` | `abortedReads` |
| a part that reads the next record only once the shown one has come reads the chosen record again beside a read still under way, and both run | `api/load-lifecycle/abort-back-and-forth` | `liveReads` |
| `open()` does nothing | `api/methods-and-row-refresh/open`, `api/methods-and-row-refresh/open-another` | `shown`, `openId` |
| `close()` does nothing | `api/methods-and-row-refresh/close` | `shown`, `openId` |
| `close()` hides the panel and leaves the address | `api/methods-and-row-refresh/close` | `addressRecord` |
| `close()` goes back one step only | `api/methods-and-row-refresh/close-leaves-no-step` | `onPageBefore` |
| closing goes back past the list, off the page | `api/methods-and-row-refresh/close`, `api/methods-and-row-refresh/close-after-a-link` | `onPageBefore` |
| `close()` does nothing | `api/methods-and-row-refresh/close-after-a-link` | `shown`, `openId` |
| `close()` hides the panel and leaves the address | `api/methods-and-row-refresh/close-after-a-link` | `addressRecord` |
| `markRow()` does nothing | `api/methods-and-row-refresh/mark-row` | `currentRow` |
| no event is sent | `api/change-event/closed` | `changes` |
| only the first record is told | `api/change-event/another-row`, `api/change-event/back` | `changes` |
| closing is not told | `api/change-event/closed` | `changes` |
| closing is told with no id | `api/change-event/closed` | `changes` |
| closing is told before the address is right | `api/change-event/go-on-after-close`, `api/change-event/go-on-after-close-by-the-page`, `api/change-event/go-on-after-a-link`, `api/change-event/go-on-after-discard` | `wentOnTo` |
| the event does not bubble | `api/change-event/another-row`, `api/change-event/back`, `api/change-event/closed`, `api/change-event/same-row-again`, `api/change-event/change-of-size`, `api/change-event/shared-address` | `changes` |
| the event is sent again when nothing changes | `api/change-event/same-row-again`, `api/change-event/change-of-size` | `changes` |
| a record opened by its address is not told | `api/change-event/shared-address` | `changes` |
| a piece has no name | `api/styling-contract/pieces-of-a-record`, `api/styling-contract/pieces-after-a-link`, `api/styling-contract/pieces-while-loading`, `api/styling-contract/pieces-after-a-failure` | `pieces` |
| a colour is written into the part instead of read from its name | `api/styling-contract/color-text`, `api/styling-contract/color-muted`, `api/styling-contract/color-surface`, `api/styling-contract/color-border`, `api/styling-contract/color-border-strong`, `api/styling-contract/color-primary`, `api/styling-contract/color-focus` | `takesColour` |
| the words are drawn but kept from assistive technology | `shared/plain-parts-and-record-rules/words-heard-refused-link`, `shared/plain-parts-and-record-rules/words-heard-no-value` | `wordsHeard` |
| a control is smaller than the target size | `shared/plain-parts-and-record-rules/targets-of-a-record`, `shared/plain-parts-and-record-rules/targets-after-a-link`, `shared/plain-parts-and-record-rules/targets-after-a-failure`, `shared/plain-parts-and-record-rules/targets-of-the-question` | `smallTargets` |
| a colour of the part's own is too pale | `shared/plain-parts-and-record-rules/contrast-of-a-record`, `shared/plain-parts-and-record-rules/contrast-after-a-failure` | `lowContrast` |
| a text that looks like a number is written as a number | `shared/plain-parts-and-record-rules/text-written-as-given` | `text` |
| a page opened on a record's address shows the list alone | `shared/plain-parts-and-record-rules/targets-of-a-record`, `shared/plain-parts-and-record-rules/contrast-of-a-record` | `shown` |
| a link inside leaves the record in the panel | `shared/plain-parts-and-record-rules/targets-after-a-link` | `shown` |
| a failed read stays at loading | `shared/plain-parts-and-record-rules/targets-after-a-failure`, `shared/plain-parts-and-record-rules/contrast-after-a-failure` | `saysFailed` |
| the part does not ask, and takes the record away | `shared/plain-parts-and-record-rules/targets-of-the-question` | `asking` |

### The cases of DP-1 and DP-10 to DP-12

As above. One exception, since the widths are the part's own: in a case that sets `--detail-pane-min` or
`--detail-drawer-min` to a value that is no length and keys `sameAsUnset`, a line of such a value need not hold where,
with the part's declared widths, the faulty sample leaves form and width as they are with no value set. That fault is
proven on the cases whose name ends in `the-own-width`.

| Faulty sample | Cases, after `detail-panel/` | Keys it breaks |
|---|---|---|
| the form is picked by the window, not by the room | `forms/container-and-property-boundaries/narrow-room-in-a-wide-window`, `forms/container-and-property-boundaries/middle-room-in-a-wide-window`, `forms/container-and-property-boundaries/the-room-changes-and-the-window-does-not` | `form` |
| the form is picked when the record opens and then kept | `forms/container-and-property-boundaries/the-room-changes-and-the-window-does-not` | `form` |
| the widths of the rule page's example are written into the part | `forms/container-and-property-boundaries/just-under-the-pane-width`, `forms/container-and-property-boundaries/just-under-the-drawer-width` | `form` |
| a form starts one pixel after its width | `forms/container-and-property-boundaries/at-the-pane-width`, `forms/container-and-property-boundaries/at-the-drawer-width` | `form` |
| the width given is not used | `forms/container-and-property-boundaries/pane-takes-the-width-given`, `forms/container-and-property-boundaries/drawer-takes-the-width-given` | `widthAsSet` |
| a value that is no length is taken for zero | `forms/container-and-property-boundaries/pane-width-that-is-no-length`, `forms/container-and-property-boundaries/drawer-width-that-is-no-length`, `forms/container-and-property-boundaries/width-that-is-no-length` | `sameAsUnset` |
| a value that is no length is read as not a number, so that no room is wide enough | `forms/container-and-property-boundaries/pane-width-that-is-no-length-in-a-wide-room`, `forms/container-and-property-boundaries/drawer-width-that-is-no-length-in-a-wide-room` | `sameAsUnset` |
| the pane lies over the list and dims it | `forms/coverage-and-sheet-height/pane-covers-nothing` | `listCovered`, `behindDimmed` |
| nothing behind is dimmed | `forms/coverage-and-sheet-height/drawer-over-the-list-from-the-side`, `forms/coverage-and-sheet-height/sheet-from-the-bottom` | `behindDimmed` |
| a pane comes a few pixels before the width the part declares for it | `forms/container-and-property-boundaries/no-width-given-just-under-the-own-pane-width` | `form` |
| a value that is no length is read as not a number, so that no room is wide enough | `forms/container-and-property-boundaries/pane-width-that-is-no-length-at-the-own-width`, `forms/container-and-property-boundaries/drawer-width-that-is-no-length-at-the-own-width` | `form` |
| a value that is no length is taken for zero | `forms/container-and-property-boundaries/pane-width-that-is-no-length-under-the-own-width`, `forms/container-and-property-boundaries/drawer-width-that-is-no-length-under-the-own-width` | `form` |
| the row of the record shown is marked with an empty value | `accessibility/roles-names-current-row/current-row-after-another-row`, `accessibility/roles-names-current-row/current-row-after-a-link`, `accessibility/roles-names-current-row/current-row-after-back`, `accessibility/roles-names-current-row/current-row-on-a-shared-address` | `currentRow`, `currentRows` |
| the panel follows a gesture from the edge of the screen and goes back | `gestures/control-handle-and-edges/sheet-from-the-left-edge`, `gestures/control-handle-and-edges/sheet-from-the-right-edge`, `gestures/control-handle-and-edges/drawer-from-the-bottom-edge` | `movedWithSwipe` |
| the drawer stands beside the list | `forms/coverage-and-sheet-height/drawer-over-the-list-from-the-side` | `listCovered`, `panelOverList` |
| a drawer and a sheet stand clear of the list and only their dimming lies over it | `forms/coverage-and-sheet-height/drawer-over-the-list-from-the-side`, `forms/coverage-and-sheet-height/sheet-from-the-bottom` | `panelOverList` |
| a part with no width of its own: with none given, no room is wide enough | `forms/container-and-property-boundaries/no-width-given-just-under-the-own-pane-width`, `forms/container-and-property-boundaries/no-width-given-at-the-own-pane-width`, `forms/container-and-property-boundaries/no-width-given-at-the-own-drawer-width` | `form` |
| a part with no width of its own: with none given, every room is wide enough | `forms/container-and-property-boundaries/no-width-given-just-under-the-own-pane-width`, `forms/container-and-property-boundaries/no-width-given-just-under-the-own-drawer-width` | `form` |
| a failed read stays at loading | `small/keyboard-table-and-reduced-motion/narrow-after-a-failure` | `saysFailed` |
| a drawer and a sheet stand in the middle of the window | `forms/coverage-and-sheet-height/drawer-over-the-list-from-the-side`, `forms/coverage-and-sheet-height/sheet-from-the-bottom` | `atSide`, `atBottom` |
| the sheet is as high as the window | `forms/coverage-and-sheet-height/short-record`, `forms/coverage-and-sheet-height/long-record-in-a-low-window` | `blankBelow`, `listStripInSight` |
| the panel has no role | `accessibility/roles-names-current-row/pane`, `accessibility/roles-names-current-row/drawer`, `accessibility/roles-names-current-row/sheet` | `panelRole` |
| a drawer and a sheet are not modal | `accessibility/roles-names-current-row/drawer`, `accessibility/roles-names-current-row/sheet` | `modal` |
| the pane is modal | `accessibility/roles-names-current-row/pane` | `modal` |
| the panel has a name of its own and not the title | `accessibility/roles-names-current-row/pane`, `accessibility/roles-names-current-row/drawer`, `accessibility/roles-names-current-row/sheet` | `namedByTitle` |
| the name stays that of the record opened first | `accessibility/roles-names-current-row/name-after-a-link` | `namedByTitle` |
| the panel has no name until the record is read | `accessibility/roles-names-current-row/name-while-loading` | `namedByTitle` |
| a pane loses its name when another record takes its place | `accessibility/roles-names-current-row/name-after-a-link-in-a-pane` | `namedByTitle` |
| a pane has no name until the record is read | `accessibility/roles-names-current-row/name-while-loading-in-a-pane` | `namedByTitle` |
| no row is marked as current | `accessibility/roles-names-current-row/current-row-after-another-row`, `accessibility/roles-names-current-row/current-row-after-a-link`, `accessibility/roles-names-current-row/current-row-after-back`, `accessibility/roles-names-current-row/current-row-on-a-shared-address` | `currentRow`, `currentRows` |
| the row left stays marked as current | `accessibility/roles-names-current-row/current-row-after-another-row`, `accessibility/roles-names-current-row/current-row-after-a-link`, `accessibility/roles-names-current-row/current-row-after-back` | `currentRows` |
| a row stays marked after closing | `accessibility/roles-names-current-row/no-current-row-after-closing` | `currentRows` |
| the row is marked `page` and not `true` | `accessibility/roles-names-current-row/current-row-after-another-row` | `currentValue` |
| Close is named by a sign with no letters | `accessibility/roles-names-current-row/close-named-in-a-pane` | `closeNamed` |
| something is wider than a narrow window | `small/keyboard-table-and-reduced-motion/narrow-full-record`, `small/keyboard-table-and-reduced-motion/narrow-after-a-link`, `small/keyboard-table-and-reduced-motion/narrow-after-a-failure`, `small/keyboard-table-and-reduced-motion/narrow-question`, `small/keyboard-table-and-reduced-motion/wide-table-narrow` | `sideScroll` |
| a text is cut off with no way to reach it | `small/keyboard-table-and-reduced-motion/narrow-full-record`, `small/keyboard-table-and-reduced-motion/narrow-after-a-link`, `small/keyboard-table-and-reduced-motion/narrow-after-a-failure`, `small/keyboard-table-and-reduced-motion/narrow-question` | `cutOff` |
| the Close control is pushed out of a narrow window | `small/keyboard-table-and-reduced-motion/narrow-full-record`, `small/keyboard-table-and-reduced-motion/narrow-after-a-link`, `small/keyboard-table-and-reduced-motion/narrow-after-a-failure` | `closeInSight` |
| the box of a wide table is cut off | `small/keyboard-table-and-reduced-motion/wide-table-narrow` | `tableReached` |
| the end of the content stays under the keyboard | `small/keyboard-table-and-reduced-motion/on-screen-keyboard` | `fieldReachable`, `sendReachable` |
| the panel moves whatever the reader asks for | `small/keyboard-table-and-reduced-motion/less-motion-pane`, `small/keyboard-table-and-reduced-motion/less-motion-drawer`, `small/keyboard-table-and-reduced-motion/less-motion-sheet`, `small/keyboard-table-and-reduced-motion/less-motion-closing` | `animated` |
| a handle is drawn and dragging it changes nothing | `gestures/control-handle-and-edges/no-handle-that-does-nothing-pane`, `gestures/control-handle-and-edges/no-handle-that-does-nothing-drawer`, `gestures/control-handle-and-edges/no-handle-that-does-nothing-sheet` | `deadHandle` |
| a gesture that starts at the edge of the screen closes the panel | `gestures/control-handle-and-edges/sheet-from-the-left-edge`, `gestures/control-handle-and-edges/sheet-from-the-right-edge`, `gestures/control-handle-and-edges/drawer-from-the-bottom-edge` | `shown` |
| closing does not close the panel | `small/keyboard-table-and-reduced-motion/less-motion-closing` | `shown` |
| a row chosen shows another record than its own | `forms/container-and-property-boundaries/pane-width-that-is-no-length`, `forms/container-and-property-boundaries/drawer-width-that-is-no-length`, `forms/container-and-property-boundaries/width-that-is-no-length`, `forms/container-and-property-boundaries/pane-width-that-is-no-length-in-a-wide-room`, `forms/container-and-property-boundaries/drawer-width-that-is-no-length-in-a-wide-room`, `forms/coverage-and-sheet-height/pane-covers-nothing`, `forms/coverage-and-sheet-height/long-record-in-a-low-window`, `small/keyboard-table-and-reduced-motion/less-motion-pane`, `small/keyboard-table-and-reduced-motion/less-motion-drawer`, `small/keyboard-table-and-reduced-motion/less-motion-sheet`, `gestures/control-handle-and-edges/no-handle-that-does-nothing-pane`, `gestures/control-handle-and-edges/no-handle-that-does-nothing-drawer`, `gestures/control-handle-and-edges/no-handle-that-does-nothing-sheet` | `shown` |
| a page opened on a record's address shows the list alone | `forms/coverage-and-sheet-height/short-record` | `shown` |
| the part does not ask, and takes the record away | `small/keyboard-table-and-reduced-motion/narrow-question` | `asking` |

### Cases added after review

As above.

| Faulty sample | Cases, after `detail-panel/` | Keys it breaks |
|---|---|---|
| keeping forgets that the text is unsaved | `unsaved/navigation-outcomes/row-keep-then-close`, `unsaved/navigation-outcomes/link-keep-then-close`, `unsaved/navigation-outcomes/escape-keep-then-close`, `unsaved/navigation-outcomes/beside-keep-then-close` | `asked`, `asking`, `shown`, `noteText` |
| the address is written again from the filter and the record alone | `address/filter-survives-close-and-back/close`, `address/filter-survives-close-and-back/back`, `address/filter-survives-close-and-back/close-after-a-link`, `address/filter-survives-close-and-back/back-after-a-link`, `address/filter-survives-close-and-back/close-from-a-shared-address` | `restKept` |
| a page opened on a record's address takes the record out of it | `address/new-tab/with-a-key`, `address/new-tab/with-the-middle-button` | `newTabAddress` |
| the part takes over a click that asks for a new tab | `address/new-tab/with-a-key`, `address/new-tab/with-the-middle-button` | `newTabAddress` |
| a close request with no key replaces the step with the record before | `closing/platform-back-versus-escape/to-the-record-before-adds-no-step`, `closing/screen-reader-dismissal/to-the-record-before-adds-no-step` | `shown`, `addressRecord` |
| a call of the page takes the record away without asking | `api/methods-and-row-refresh/close-asks-first`, `api/methods-and-row-refresh/open-asks-first` | `asked`, `asking`, `shown`, `noteText` |
| closing adds a step for the list | `closing/escape-focus-states/leaves-no-step`, `closing/close-control/pane-leaves-no-step` | `onPageBefore` |
| `reload()` does nothing | `api/methods-and-row-refresh/reload` | `readAnew`, `saysFailed` |

A browser may close a dialog by itself on `Esc`. Where the panel is such a dialog, the faulty sample "closing does not
close the panel" has to open it again, as in `address/shared-record-opens/escape-shows-the-list`.

### Which row is marked, with one panel or two (DP-10)

As above, in the cases with a `render-marks`.

| Faulty sample | Cases, after `detail-panel/` | Keys it breaks |
|---|---|---|
| `open()` does nothing | `accessibility/roles-names-current-row/two-panels-mark-their-own` | `markedRowsBefore` `markedRows` `panelShows` `currentAt` `currentValues` `currentProperty` |
| `open()` does nothing | `accessibility/roles-names-current-row/one-of-two-panels-closes` | `markedRowsBefore` `markedRows` `panelShows` `currentAt` `currentValues` `currentProperty` |
| `open()` does nothing | `accessibility/roles-names-current-row/one-of-two-panels-moves-on` | `markedRowsBefore` `markedRows` `panelShows` `currentAt` `currentValues` `currentProperty` |
| `open()` does nothing | `accessibility/roles-names-current-row/two-panels-on-one-record-and-one-closes` | `markedRowsBefore` `panelShowsBefore` `markedRows` `panelShows` `currentAt` `currentValues` `currentProperty` |
| `open()` does nothing | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-closes` | `markedRowsBefore` `panelShowsBefore` `markedRows` `panelShows` `currentAt` `currentValues` `currentProperty` |
| `open()` does nothing | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-moves-on` | `markedRowsBefore` `panelShowsBefore` `markedRows` `panelShows` `currentAt` `currentValues` `currentProperty` |
| `open()` does nothing | `accessibility/roles-names-current-row/a-link-in-a-note-is-not-the-row` | `markedRows` `panelShows` `currentAt` `currentValues` `currentProperty` |
| `open()` does nothing | `accessibility/roles-names-current-row/a-link-in-an-action-is-not-the-row` | `markedRows` `panelShows` `currentAt` `currentValues` `currentProperty` |
| `open()` does nothing | `accessibility/roles-names-current-row/a-record-with-no-row-has-no-mark` | `markedRowsBefore` `panelShows` |
| `close()` does nothing | `accessibility/roles-names-current-row/one-of-two-panels-closes` | `markedRows` `panelShows` `currentAt` `currentValues` `currentProperty` |
| `close()` does nothing | `accessibility/roles-names-current-row/two-panels-on-one-record-and-one-closes` | `panelShows` |
| `close()` does nothing | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-closes` | `panelShows` |
| no row is marked as current | `accessibility/roles-names-current-row/two-panels-mark-their-own` | `markedRowsBefore` `markedRows` `currentAt` `currentValues` `currentProperty` |
| no row is marked as current | `accessibility/roles-names-current-row/one-of-two-panels-closes` | `markedRowsBefore` `markedRows` `currentAt` `currentValues` `currentProperty` |
| no row is marked as current | `accessibility/roles-names-current-row/one-of-two-panels-moves-on` | `markedRowsBefore` `markedRows` `currentAt` `currentValues` `currentProperty` |
| no row is marked as current | `accessibility/roles-names-current-row/two-panels-on-one-record-and-one-closes` | `markedRowsBefore` `markedRows` `currentAt` `currentValues` `currentProperty` |
| no row is marked as current | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-closes` | `markedRowsBefore` `markedRows` `currentAt` `currentValues` `currentProperty` |
| no row is marked as current | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-moves-on` | `markedRowsBefore` `markedRows` `currentAt` `currentValues` `currentProperty` |
| no row is marked as current | `accessibility/roles-names-current-row/a-link-in-a-note-is-not-the-row` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| no row is marked as current | `accessibility/roles-names-current-row/a-link-in-an-action-is-not-the-row` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| no row is marked as current | `accessibility/roles-names-current-row/a-record-with-no-row-has-no-mark` | `markedRowsBefore` |
| the row left stays marked as current | `accessibility/roles-names-current-row/one-of-two-panels-moves-on` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| the row left stays marked as current | `accessibility/roles-names-current-row/a-record-with-no-row-has-no-mark` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| a row stays marked after closing | `accessibility/roles-names-current-row/one-of-two-panels-closes` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| the row of the record shown is marked with an empty value | `accessibility/roles-names-current-row/two-panels-mark-their-own` | `markedRowsBefore` `markedRows` `currentAt` `currentValues` `currentProperty` |
| the row of the record shown is marked with an empty value | `accessibility/roles-names-current-row/one-of-two-panels-closes` | `markedRowsBefore` `markedRows` `currentAt` `currentValues` `currentProperty` |
| the row of the record shown is marked with an empty value | `accessibility/roles-names-current-row/one-of-two-panels-moves-on` | `markedRowsBefore` `markedRows` `currentAt` `currentValues` `currentProperty` |
| the row of the record shown is marked with an empty value | `accessibility/roles-names-current-row/two-panels-on-one-record-and-one-closes` | `markedRowsBefore` `markedRows` `currentAt` `currentValues` `currentProperty` |
| the row of the record shown is marked with an empty value | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-closes` | `markedRowsBefore` `markedRows` `currentAt` `currentValues` `currentProperty` |
| the row of the record shown is marked with an empty value | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-moves-on` | `markedRowsBefore` `markedRows` `currentAt` `currentValues` `currentProperty` |
| the row of the record shown is marked with an empty value | `accessibility/roles-names-current-row/a-link-in-a-note-is-not-the-row` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| the row of the record shown is marked with an empty value | `accessibility/roles-names-current-row/a-link-in-an-action-is-not-the-row` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| the row of the record shown is marked with an empty value | `accessibility/roles-names-current-row/a-record-with-no-row-has-no-mark` | `markedRowsBefore` |
| a panel that marks a row takes every other mark off the list | `accessibility/roles-names-current-row/two-panels-mark-their-own` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| a panel that marks a row takes every other mark off the list | `accessibility/roles-names-current-row/one-of-two-panels-closes` | `markedRowsBefore` |
| a panel that marks a row takes every other mark off the list | `accessibility/roles-names-current-row/one-of-two-panels-moves-on` | `markedRowsBefore` `markedRows` `currentAt` `currentValues` `currentProperty` |
| a panel that marks a row takes every other mark off the list | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-moves-on` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| a panel that closes takes every mark off the list | `accessibility/roles-names-current-row/one-of-two-panels-closes` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| a panel that closes takes every mark off the list | `accessibility/roles-names-current-row/two-panels-on-one-record-and-one-closes` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| a panel that closes takes every mark off the list | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-closes` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| a panel that leaves a record takes its row's mark although another panel shows the record | `accessibility/roles-names-current-row/two-panels-on-one-record-and-one-closes` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| a panel that leaves a record takes its row's mark although another panel shows the record | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-closes` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| a panel that leaves a record takes its row's mark although another panel shows the record | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-moves-on` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| a panel does not open on a record that another panel shows | `accessibility/roles-names-current-row/two-panels-on-one-record-and-one-closes` | `panelShowsBefore` |
| a panel does not open on a record that another panel shows | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-closes` | `panelShowsBefore` `markedRows` `panelShows` `currentAt` `currentValues` `currentProperty` |
| a panel does not open on a record that another panel shows | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-moves-on` | `panelShowsBefore` `markedRows` `panelShows` `currentAt` `currentValues` `currentProperty` |
| a link in a row's note is taken for its row | `accessibility/roles-names-current-row/a-link-in-a-note-is-not-the-row` | `markedRows` `currentAt` `currentProperty` |
| a link in a row's note is taken for its row | `accessibility/roles-names-current-row/a-record-with-no-row-has-no-mark` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| a link in a row's action is taken for its row | `accessibility/roles-names-current-row/a-link-in-an-action-is-not-the-row` | `markedRows` `currentAt` `currentProperty` |
| a link in a row's action is taken for its row | `accessibility/roles-names-current-row/a-record-with-no-row-has-no-mark` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| the row is marked `page` and not `true` | `accessibility/roles-names-current-row/two-panels-mark-their-own` | `currentValues` |
| the row is marked `page` and not `true` | `accessibility/roles-names-current-row/one-of-two-panels-closes` | `currentValues` |
| the row is marked `page` and not `true` | `accessibility/roles-names-current-row/one-of-two-panels-moves-on` | `currentValues` |
| the row is marked `page` and not `true` | `accessibility/roles-names-current-row/two-panels-on-one-record-and-one-closes` | `currentValues` |
| the row is marked `page` and not `true` | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-closes` | `currentValues` |
| the row is marked `page` and not `true` | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-moves-on` | `currentValues` |
| the row is marked `page` and not `true` | `accessibility/roles-names-current-row/a-link-in-a-note-is-not-the-row` | `currentValues` |
| the row is marked `page` and not `true` | `accessibility/roles-names-current-row/a-link-in-an-action-is-not-the-row` | `currentValues` |
| a panel notes as its own only a mark that it was the first to add | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-closes` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| a panel notes as its own only a mark that it was the first to add | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-moves-on` | `markedRows` `currentAt` `currentValues` `currentProperty` |
| the mark is written on the row itself and `current` is never set | `accessibility/roles-names-current-row/two-panels-mark-their-own` | `currentAt` `currentProperty` |
| the mark is written on the row itself and `current` is never set | `accessibility/roles-names-current-row/one-of-two-panels-closes` | `currentAt` `currentProperty` |
| the mark is written on the row itself and `current` is never set | `accessibility/roles-names-current-row/one-of-two-panels-moves-on` | `currentAt` `currentProperty` |
| the mark is written on the row itself and `current` is never set | `accessibility/roles-names-current-row/two-panels-on-one-record-and-one-closes` | `currentAt` `currentProperty` |
| the mark is written on the row itself and `current` is never set | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-closes` | `currentAt` `currentProperty` |
| the mark is written on the row itself and `current` is never set | `accessibility/roles-names-current-row/two-panels-on-one-record-and-the-first-moves-on` | `currentAt` `currentProperty` |
| the mark is written on the row itself and `current` is never set | `accessibility/roles-names-current-row/a-link-in-a-note-is-not-the-row` | `currentAt` `currentProperty` |
| the mark is written on the row itself and `current` is never set | `accessibility/roles-names-current-row/a-link-in-an-action-is-not-the-row` | `currentAt` `currentProperty` |

### Cases for what a reader of a page in use would meet

As above. A fault of the tables above has a line here only with the keys that it breaks in every allowed way of being
right in which the case is run; where in one of them it breaks none, it has no line.

| Faulty sample | Cases, after `detail-panel/` | Keys it breaks |
|---|---|---|
| the record's own content is left out | `address/ids-that-need-encoding/chosen-and-reloaded` | `contentOf` |
| after a reload the panel is not there | `address/ids-that-need-encoding/chosen-and-reloaded` | `shown`, `contentOf`, `currentRow` |
| a row chosen shows another record than its own | `address/ids-that-need-encoding/chosen-and-reloaded` | `shown`, `contentOf`, `currentRow` |
| only an answer given at once is read | `address/ids-that-need-encoding/chosen-and-reloaded` | `contentOf` |
| no row is marked as current | `address/ids-that-need-encoding/chosen-and-reloaded` | `currentRow` |
| the row of the record shown is marked with an empty value | `address/ids-that-need-encoding/chosen-and-reloaded` | `currentRow` |
| the part takes the id as the address writes it, without decoding it | `address/ids-that-need-encoding/chosen-and-reloaded` | `shown`, `contentOf`, `currentRow` |
| the part decodes the id of an address twice | `address/ids-that-need-encoding/chosen-and-reloaded` | `shown`, `contentOf`, `currentRow` |
| the part decodes the id as a whole address is decoded, so that a slash stays encoded | `address/ids-that-need-encoding/chosen-and-reloaded` | `shown`, `contentOf`, `currentRow` |
| the part looks for a row by the id as it stands, not as its link writes it | `address/ids-that-need-encoding/chosen-and-reloaded` | `currentRow` |
| the record's own content is left out | `address/ids-that-need-encoding/shared` | `contentOf` |
| the default prefix is another than `item-` | `address/ids-that-need-encoding/shared` | `shown`, `contentOf`, `currentRow` |
| a page opened on a record's address shows the list alone | `address/ids-that-need-encoding/shared` | `shown`, `contentOf`, `currentRow` |
| only an answer given at once is read | `address/ids-that-need-encoding/shared` | `contentOf` |
| no row is marked as current | `address/ids-that-need-encoding/shared` | `currentRow` |
| the row of the record shown is marked with an empty value | `address/ids-that-need-encoding/shared` | `currentRow` |
| the part takes the id as the address writes it, without decoding it | `address/ids-that-need-encoding/shared` | `shown`, `contentOf`, `currentRow` |
| the part decodes the id of an address twice | `address/ids-that-need-encoding/shared` | `shown`, `contentOf`, `currentRow` |
| the part decodes the id as a whole address is decoded, so that a slash stays encoded | `address/ids-that-need-encoding/shared` | `shown`, `contentOf`, `currentRow` |
| the part looks for a row by the id as it stands, not as its link writes it | `address/ids-that-need-encoding/shared` | `currentRow` |
| the record's own content is left out | `address/ids-that-need-encoding/opened-by-the-page` | `contentOf` |
| only an answer given at once is read | `address/ids-that-need-encoding/opened-by-the-page` | `contentOf` |
| `open()` does nothing | `address/ids-that-need-encoding/opened-by-the-page` | `shown`, `contentOf`, `currentRow` |
| no row is marked as current | `address/ids-that-need-encoding/opened-by-the-page` | `currentRow` |
| the row of the record shown is marked with an empty value | `address/ids-that-need-encoding/opened-by-the-page` | `currentRow` |
| the part looks for a row by the id as it stands, not as its link writes it | `address/ids-that-need-encoding/opened-by-the-page` | `currentRow` |
| the part decodes the id given to `open()` as if it came from an address | `address/ids-that-need-encoding/opened-by-the-page` | `shown`, `contentOf`, `currentRow` |
| a fragment without the prefix is taken for a record's id | `address/fragment-that-names-no-record/without-the-prefix` | `shown`, `currentRows` |
| a fragment that names no record leaves the page without its list | `address/fragment-that-names-no-record/without-the-prefix` | `listDrawn` |
| the default prefix is another than `item-` | `api/load-lifecycle/abort-after-a-sort` | `liveReads` |
| another row leaves the record in the panel | `api/load-lifecycle/abort-after-a-sort` | `abortedReads`, `liveReads` |
| no signal is ever aborted | `api/load-lifecycle/abort-after-a-sort` | `abortedReads` |
| every signal is aborted | `api/load-lifecycle/abort-after-a-sort` | `liveReads` |
| a read two to five rows away is left running, and after a sort the rows are still counted in the first order | `api/load-lifecycle/abort-after-a-sort` | `abortedReads` |
| `open()` does nothing | `accessibility/roles-names-current-row/a-title-that-is-the-pages-own-link` | `markedRows`, `panelShows`, `currentAt`, `currentValues`, `currentProperty` |
| no row is marked as current | `accessibility/roles-names-current-row/a-title-that-is-the-pages-own-link` | `markedRows`, `currentAt`, `currentValues`, `currentProperty` |
| the row is marked `page` and not `true` | `accessibility/roles-names-current-row/a-title-that-is-the-pages-own-link` | `currentValues` |
| the row of the record shown is marked with an empty value | `accessibility/roles-names-current-row/a-title-that-is-the-pages-own-link` | `markedRows`, `currentAt`, `currentValues`, `currentProperty` |
| the mark is written on the row itself and `current` is never set | `accessibility/roles-names-current-row/a-title-that-is-the-pages-own-link` | `currentProperty` |
| a row whose title is the page's own link is not found | `accessibility/roles-names-current-row/a-title-that-is-the-pages-own-link` | `markedRows`, `currentAt`, `currentValues`, `currentProperty` |
| the mark is written on the page's own title link and not on the row | `accessibility/roles-names-current-row/a-title-that-is-the-pages-own-link` | `currentAt`, `currentProperty` |
| the part does not ask, and takes the record away | `unsaved/navigation-outcomes/escape-in-a-sheet-keep` | `asked`, `shown`, `addressRecord`, `noteText`, `focusOn` |
| keeping is ignored: after either answer the part does what was asked | `unsaved/navigation-outcomes/escape-in-a-sheet-keep` | `shown`, `addressRecord`, `noteText`, `focusOn` |
| keeping reads the record again | `unsaved/navigation-outcomes/escape-in-a-sheet-keep` | `noteText` |
| the question stays on screen after an answer | `unsaved/navigation-outcomes/escape-in-a-sheet-keep` | `asking` |
| the question is put twice | `unsaved/navigation-outcomes/escape-in-a-sheet-keep` | `asked` |
| the default prefix is another than `item-` | `unsaved/navigation-outcomes/escape-in-a-sheet-keep` | `asked`, `shown`, `noteText`, `focusOn` |
| a row chosen shows another record than its own | `unsaved/navigation-outcomes/escape-in-a-sheet-keep` | `shown`, `addressRecord` |
| `Esc` is taken for the platform's Back | `unsaved/navigation-outcomes/escape-in-a-sheet-keep` | `asked`, `shown`, `addressRecord`, `noteText`, `focusOn` |
| after `Esc` in a drawer or a sheet the part does not ask | `unsaved/navigation-outcomes/escape-in-a-sheet-keep` | `asked`, `shown`, `addressRecord`, `noteText`, `focusOn` |
| keeping leaves the focus on nothing | `unsaved/navigation-outcomes/escape-in-a-sheet-keep` | `focusOn` |
| the part does not ask, and takes the record away | `unsaved/navigation-outcomes/escape-in-a-drawer-keep` | `asked`, `shown`, `addressRecord`, `noteText`, `focusOn` |
| keeping is ignored: after either answer the part does what was asked | `unsaved/navigation-outcomes/escape-in-a-drawer-keep` | `shown`, `addressRecord`, `noteText`, `focusOn` |
| keeping reads the record again | `unsaved/navigation-outcomes/escape-in-a-drawer-keep` | `noteText` |
| the question stays on screen after an answer | `unsaved/navigation-outcomes/escape-in-a-drawer-keep` | `asking` |
| the question is put twice | `unsaved/navigation-outcomes/escape-in-a-drawer-keep` | `asked` |
| the default prefix is another than `item-` | `unsaved/navigation-outcomes/escape-in-a-drawer-keep` | `asked`, `shown`, `noteText`, `focusOn` |
| a row chosen shows another record than its own | `unsaved/navigation-outcomes/escape-in-a-drawer-keep` | `shown`, `addressRecord` |
| `Esc` is taken for the platform's Back | `unsaved/navigation-outcomes/escape-in-a-drawer-keep` | `asked`, `shown`, `addressRecord`, `noteText`, `focusOn` |
| after `Esc` in a drawer or a sheet the part does not ask | `unsaved/navigation-outcomes/escape-in-a-drawer-keep` | `asked`, `shown`, `addressRecord`, `noteText`, `focusOn` |
| keeping leaves the focus on nothing | `unsaved/navigation-outcomes/escape-in-a-drawer-keep` | `focusOn` |
| the part does not ask, and takes the record away | `unsaved/navigation-outcomes/drawer-close-and-beside-keep` | `asked`, `shown`, `addressRecord`, `noteText` |
| keeping is ignored: after either answer the part does what was asked | `unsaved/navigation-outcomes/drawer-close-and-beside-keep` | `asked`, `shown`, `addressRecord`, `noteText` |
| keeping reads the record again | `unsaved/navigation-outcomes/drawer-close-and-beside-keep` | `asked`, `shown`, `addressRecord`, `noteText` |
| the question stays on screen after an answer | `unsaved/navigation-outcomes/drawer-close-and-beside-keep` | `asking` |
| the question is put twice | `unsaved/navigation-outcomes/drawer-close-and-beside-keep` | `asked` |
| the default prefix is another than `item-` | `unsaved/navigation-outcomes/drawer-close-and-beside-keep` | `asked`, `shown`, `noteText` |
| a press beside does nothing | `unsaved/navigation-outcomes/drawer-close-and-beside-keep` | `asked` |
| keeping forgets that the text is unsaved | `unsaved/navigation-outcomes/drawer-close-and-beside-keep` | `asked`, `shown`, `addressRecord`, `noteText` |
| a row chosen shows another record than its own | `unsaved/navigation-outcomes/drawer-close-and-beside-keep` | `shown`, `addressRecord` |
| in a drawer the part does not ask before it closes | `unsaved/navigation-outcomes/drawer-close-and-beside-keep` | `asked`, `shown`, `addressRecord`, `noteText` |
| the part does not ask, and takes the record away | `unsaved/navigation-outcomes/back-control-keep` | `asked`, `shown`, `addressRecord`, `noteText` |
| keeping is ignored: after either answer the part does what was asked | `unsaved/navigation-outcomes/back-control-keep` | `shown`, `addressRecord`, `noteText` |
| keeping reads the record again | `unsaved/navigation-outcomes/back-control-keep` | `noteText` |
| the question stays on screen after an answer | `unsaved/navigation-outcomes/back-control-keep` | `asking` |
| a link inside replaces the step | `unsaved/navigation-outcomes/back-control-keep` | `asked` |
| the question is put twice | `unsaved/navigation-outcomes/back-control-keep` | `asked` |
| the default prefix is another than `item-` | `unsaved/navigation-outcomes/back-control-keep` | `asked`, `shown`, `addressRecord`, `noteText` |
| a row chosen shows another record than its own | `unsaved/navigation-outcomes/back-control-keep` | `shown`, `addressRecord` |
| there is no control for the record before | `unsaved/navigation-outcomes/back-control-keep` | `asked` |
| a link inside leaves the record in the panel | `unsaved/navigation-outcomes/back-control-keep` | `shown` |
| the control for the record before takes the record away without asking | `unsaved/navigation-outcomes/back-control-keep` | `asked`, `shown`, `addressRecord`, `noteText` |
| the part does not ask, and takes the record away | `unsaved/navigation-outcomes/back-control-discard` | `asked` |
| discarding does nothing | `unsaved/navigation-outcomes/back-control-discard` | `shown`, `addressRecord`, `noteText` |
| the question stays on screen after an answer | `unsaved/navigation-outcomes/back-control-discard` | `asking` |
| a link inside replaces the step | `unsaved/navigation-outcomes/back-control-discard` | `asked`, `shown`, `addressRecord`, `noteText` |
| the question is put twice | `unsaved/navigation-outcomes/back-control-discard` | `asked` |
| the default prefix is another than `item-` | `unsaved/navigation-outcomes/back-control-discard` | `asked`, `shown`, `noteText` |
| a row chosen shows another record than its own | `unsaved/navigation-outcomes/back-control-discard` | `shown`, `addressRecord` |
| there is no control for the record before | `unsaved/navigation-outcomes/back-control-discard` | `asked`, `shown`, `addressRecord`, `noteText` |
| the control for the record before goes to the list | `unsaved/navigation-outcomes/back-control-discard` | `shown`, `addressRecord`, `noteText` |
| the control for the record before goes back two steps | `unsaved/navigation-outcomes/back-control-discard` | `shown`, `addressRecord`, `noteText` |
| a link inside leaves the record in the panel | `unsaved/navigation-outcomes/back-control-discard` | `noteText` |
| the control for the record before takes the record away without asking | `unsaved/navigation-outcomes/back-control-discard` | `asked` |
| a link inside replaces the step | `unsaved/navigation-outcomes/forward-keeps-the-text` | `shown`, `addressRecord`, `noteText` |
| the default prefix is another than `item-` | `unsaved/navigation-outcomes/forward-keeps-the-text` | `noteText` |
| Back leaves the panel as it is | `unsaved/navigation-outcomes/forward-keeps-the-text` | `shown` |
| Back is undone: the record is put back into the address | `unsaved/navigation-outcomes/forward-keeps-the-text` | `shown`, `addressRecord` |
| Back goes to the list, past the record before the link | `unsaved/navigation-outcomes/forward-keeps-the-text` | `noteText` |
| a row chosen shows another record than its own | `unsaved/navigation-outcomes/forward-keeps-the-text` | `shown`, `addressRecord` |
| a Forward takes the record away without asking | `unsaved/navigation-outcomes/forward-keeps-the-text` | `shown`, `addressRecord`, `noteText` |
| the part does not ask, and takes the record away | `unsaved/change-detection-and-saved/box` | `asked`, `shown`, `boxTicked` |
| keeping is ignored: after either answer the part does what was asked | `unsaved/change-detection-and-saved/box` | `shown`, `boxTicked` |
| keeping reads the record again | `unsaved/change-detection-and-saved/box` | `boxTicked` |
| the question is put twice | `unsaved/change-detection-and-saved/box` | `asked` |
| the default prefix is another than `item-` | `unsaved/change-detection-and-saved/box` | `asked`, `shown`, `boxTicked` |
| a row chosen shows another record than its own | `unsaved/change-detection-and-saved/box` | `shown` |
| boxes to tick are not watched | `unsaved/change-detection-and-saved/box` | `asked`, `shown`, `boxTicked` |
| the part does not ask, and takes the record away | `unsaved/change-detection-and-saved/box-changed-back` | `asked` |
| the question is put twice | `unsaved/change-detection-and-saved/box-changed-back` | `asked` |
| a field once touched counts as changed | `unsaved/change-detection-and-saved/box-changed-back` | `asked`, `shown` |
| the default prefix is another than `item-` | `unsaved/change-detection-and-saved/box-changed-back` | `asked`, `shown` |
| keeping forgets that the text is unsaved | `unsaved/change-detection-and-saved/box-changed-back` | `asked`, `shown` |
| a row chosen shows another record than its own | `unsaved/change-detection-and-saved/box-changed-back` | `shown` |
| another row leaves the record in the panel | `unsaved/change-detection-and-saved/box-changed-back` | `shown` |
| boxes to tick are not watched | `unsaved/change-detection-and-saved/box-changed-back` | `asked` |
| the part does not ask, and takes the record away | `unsaved/change-detection-and-saved/list` | `asked`, `shown`, `listChoice` |
| keeping is ignored: after either answer the part does what was asked | `unsaved/change-detection-and-saved/list` | `shown`, `listChoice` |
| keeping reads the record again | `unsaved/change-detection-and-saved/list` | `listChoice` |
| the question is put twice | `unsaved/change-detection-and-saved/list` | `asked` |
| the default prefix is another than `item-` | `unsaved/change-detection-and-saved/list` | `asked`, `shown`, `listChoice` |
| a row chosen shows another record than its own | `unsaved/change-detection-and-saved/list` | `shown` |
| lists to choose from are not watched | `unsaved/change-detection-and-saved/list` | `asked`, `shown`, `listChoice` |
| the part does not ask, and takes the record away | `unsaved/change-detection-and-saved/list-changed-back` | `asked` |
| the question is put twice | `unsaved/change-detection-and-saved/list-changed-back` | `asked` |
| a field once touched counts as changed | `unsaved/change-detection-and-saved/list-changed-back` | `asked`, `shown` |
| the default prefix is another than `item-` | `unsaved/change-detection-and-saved/list-changed-back` | `asked`, `shown` |
| keeping forgets that the text is unsaved | `unsaved/change-detection-and-saved/list-changed-back` | `asked`, `shown` |
| a row chosen shows another record than its own | `unsaved/change-detection-and-saved/list-changed-back` | `shown` |
| another row leaves the record in the panel | `unsaved/change-detection-and-saved/list-changed-back` | `shown` |
| lists to choose from are not watched | `unsaved/change-detection-and-saved/list-changed-back` | `asked` |
| the part does not ask, and takes the record away | `unsaved/change-detection-and-saved/file` | `asked`, `shown`, `fileName` |
| keeping is ignored: after either answer the part does what was asked | `unsaved/change-detection-and-saved/file` | `shown`, `fileName` |
| keeping reads the record again | `unsaved/change-detection-and-saved/file` | `fileName` |
| the question is put twice | `unsaved/change-detection-and-saved/file` | `asked` |
| the default prefix is another than `item-` | `unsaved/change-detection-and-saved/file` | `asked`, `shown`, `fileName` |
| a row chosen shows another record than its own | `unsaved/change-detection-and-saved/file` | `shown` |
| file fields are not watched | `unsaved/change-detection-and-saved/file` | `asked`, `shown`, `fileName` |
| the part does not ask, and takes the record away | `unsaved/change-detection-and-saved/file-close-again` | `asked`, `shown`, `fileName` |
| keeping is ignored: after either answer the part does what was asked | `unsaved/change-detection-and-saved/file-close-again` | `asked`, `shown`, `fileName` |
| keeping reads the record again | `unsaved/change-detection-and-saved/file-close-again` | `asked`, `shown`, `fileName` |
| the question is put twice | `unsaved/change-detection-and-saved/file-close-again` | `asked` |
| the default prefix is another than `item-` | `unsaved/change-detection-and-saved/file-close-again` | `asked`, `shown`, `fileName` |
| keeping forgets that the text is unsaved | `unsaved/change-detection-and-saved/file-close-again` | `asked`, `shown`, `fileName` |
| a row chosen shows another record than its own | `unsaved/change-detection-and-saved/file-close-again` | `shown` |
| file fields are not watched | `unsaved/change-detection-and-saved/file-close-again` | `asked`, `shown`, `fileName` |
| the part does not ask, and takes the record away | `unsaved/change-detection-and-saved/one-field-restored` | `asked`, `shown`, `noteText`, `boxTicked` |
| keeping is ignored: after either answer the part does what was asked | `unsaved/change-detection-and-saved/one-field-restored` | `shown`, `noteText`, `boxTicked` |
| keeping reads the record again | `unsaved/change-detection-and-saved/one-field-restored` | `noteText` |
| the question is put twice | `unsaved/change-detection-and-saved/one-field-restored` | `asked` |
| only the field changed last says whether there is unsaved text | `unsaved/change-detection-and-saved/one-field-restored` | `asked`, `shown`, `noteText`, `boxTicked` |
| the default prefix is another than `item-` | `unsaved/change-detection-and-saved/one-field-restored` | `asked`, `shown`, `noteText`, `boxTicked` |
| a row chosen shows another record than its own | `unsaved/change-detection-and-saved/one-field-restored` | `shown` |
| the default prefix is another than `item-` | `forms/container-and-property-boundaries/just-under-a-pane-width-in-inches` | `form` |
| the widths of the rule page's example are written into the part | `forms/container-and-property-boundaries/just-under-a-pane-width-in-inches` | `form` |
| a width in inches is read as that many pixels | `forms/container-and-property-boundaries/just-under-a-pane-width-in-inches` | `form` |
| the default prefix is another than `item-` | `forms/container-and-property-boundaries/at-a-pane-width-in-inches` | `form` |
| a form starts one pixel after its width | `forms/container-and-property-boundaries/at-a-pane-width-in-inches` | `form` |
| a width in inches is read as not a number, so that no room is wide enough | `forms/container-and-property-boundaries/at-a-pane-width-in-inches` | `form` |
| the width given is not used | `forms/container-and-property-boundaries/width-given-in-inches` | `widthAsSet` |
| a width in inches is read as that many pixels | `forms/container-and-property-boundaries/width-given-in-inches` | `widthAsSet` |
| a width in inches is read as not a number, so that no room is wide enough | `forms/container-and-property-boundaries/width-given-in-inches` | `widthAsSet` |
| the default prefix is another than `item-` | `forms/container-and-property-boundaries/pane-width-changed-while-open` | `shown`, `form` |
| a row chosen shows another record than its own | `forms/container-and-property-boundaries/pane-width-changed-while-open` | `shown` |
| a change of size closes the record | `forms/container-and-property-boundaries/pane-width-changed-while-open` | `shown`, `form` |
| the widths of the rule page's example are written into the part | `forms/container-and-property-boundaries/pane-width-changed-while-open` | `form` |
| the widths are read when the record opens and then kept | `forms/container-and-property-boundaries/pane-width-changed-while-open` | `form` |
| the default prefix is another than `item-` | `forms/container-and-property-boundaries/width-changed-while-open` | `shown` |
| a row chosen shows another record than its own | `forms/container-and-property-boundaries/width-changed-while-open` | `shown` |
| a change of size closes the record | `forms/container-and-property-boundaries/width-changed-while-open` | `shown` |
| the width given is not used | `forms/container-and-property-boundaries/width-changed-while-open` | `widthAsSet` |
| the widths are read when the record opens and then kept | `forms/container-and-property-boundaries/width-changed-while-open` | `widthAsSet` |

### Where a right part may differ

A right part may put the list under a shared record, so that Back leads from the record to the list
(`listUnderShared`). With such a part, a line of the tables above holds, in that case, as given here: with the sample
and the keys of this table. Where the sample here is another, that of the line is no fault in such a part. Every other
line holds for every allowed way of being right in which its case is run.

| Way of being right | Faulty sample of the line | Case, after `detail-panel/` | Sample for such a part | Keys it breaks |
|---|---|---|---|---|
| `listUnderShared` | the control for the record before goes back two steps | `history/in-panel-back/from-a-shared-address` | the same | `shown`, `addressRecord` |
| `listUnderShared` | Close calls the browser's Back | `address/close-from-a-shared-address` | Close goes back two steps | `onPageBefore` |

## Words: for a reader

Beyond what the keys `saysNotThere`, `saysFailed`, `saysNotAllowed` and `saysNoValue` ask a person once, what the part's
own words mean is not graded by any case. A person, or a check of the language, answers these, and the
answers are reported apart, with the words read, their language, who or what read them and the date. A question with no
answer is reported as not checked. No result of the cases counts as an answer.

1. While a record is being read: do the words say that it is still coming?
2. For a record that does not exist: do they say that there is no such record, and not that reading failed?
3. After a failed read: do they say that it could not be read, and not that there is no such record?
4. Does the control that tries again say that it tries again?
5. For a refused link: do the words say that the link is not allowed?
6. For a missing value: do they say that there is no value, and not that it is hidden or not known?
7. For unsaved text: does the question say that there is unsaved text, and does each control say which keeps it and which
   discards it?
8. Do the names of the Close control and of the control for the record before say what each does?
9. Are all of these in the page's language, or marked with their own (RV-11)?

## Not graded

The cases still to come are listed in the backlog item "Detail panel: the conformance cases still to come"
(`x9dp4nl` until it has a number).

A platform's own Back that closes a dialog without moving the history (DP-6), and a screen reader's gesture to dismiss,
need a real device or emulator. Until one has run them, report their cases as not checked; closing the dialog from a
script shows what the implementation does with such a close, not that a device sends it.

**Written, not yet proven.** The cases above whose name has a third part (`address/`, `history/`, `closing/`,
`unsaved/`, `loading/`, `content/`, `size/`, `focus/`, `links/`, `api/`, `shared/`, `forms/`, `accessibility/`, `small/`,
`gestures/`) count only once a driver has shown
that each of their faulty samples fails them. Until then report them apart.

What the browser alone decides is not the part's to answer for, and no case asks for it: which of a key event and a
close request the browser sends, and whether it lets the page stop a second one; and that entries ahead are dropped when
a step is added.

The rules do not decide these, so no case asks for them:

- the words of the question, of loading, of a failed read, of not there and of a missing value;
- in which order the title and the state stand, and where `Close` stands;
- how long a read may take before the words for loading appear, within `shownWithin`;
- whether `open()` adds a step or writes the address, and what `form` says while nothing is shown;
- which part of the panel is drawn with which colour property;
- whether a record that could not be read, or is not there, keeps the row's words as its title;
- how a page marks a missing value inside its own content, and a missing trail or title;
- whether a part holds a move or restores it when the history has already moved;
- whether the region of a status message was in the page before its words were put in it: the rule on status messages
  that DP-9 links to does not say so.

These have no vector here either, so a passing run says nothing about them:

- **DP-1:** which widths the part has of its own (the cases ask only that it has them), a width given in another unit than
  CSS pixels and inches (one that goes by a text size, for one), whether a changed property takes effect before the room
  next changes (the rule does not say when it is read), how tall the strip of the list must be, a sheet that is up to 96 CSS
  pixels taller than its content (the tolerance of `blankBelow`), and another platform's page of its own;
- **DP-2:** the drawer as the form before a change of size, and as the form after one where the page has not also set
  another pane width; where the focus goes when a form that covers takes over while it was in the list (only that it does
  not stay behind);
- **DP-3:** how the part writes an id into an address that it writes itself, and how a page may encode an id in its link
  other than by percent-encoding (the rule says neither; only that the address leads back is asked); a fragment with the
  prefix and nothing after it; an address whose fragment changes while the page is open without a step of history;
- **DP-4:** whether a Forward opens the record again or takes it out of the address (only that the two agree); where a
  Forward leads after a dropped step; whether opening a shared address adds a step before Close;
- **DP-5:** the path of the address and other words of its query besides the page's filter in other cases than those
  that read `restKept`; a drag that stops short;
  `Esc` in a drawer or a sheet that something else has used, or pressed twice;
- **DP-6:** a platform that moves the history itself on its Back (the `back` step stands for it); a close request that
  arrives while the question about unsaved text is open;
- **DP-7:** the warning when the reader leaves the page: DP-7 gives it to the page ("the page asks the browser to
  warn"), so no part can be graded by it. Also: asking for a drag and for the platform's own Back; whether a Forward
  over unsaved text asks (the rule does not say whether a Forward opens the record; only that the text stays is asked);
  the focus while the question is open and after its answer, but for `Esc` kept in a drawer or a sheet, where the dialog
  family says that a stopped closing keeps the focus; radio buttons, a list with several choices and other kinds of field
  than those above; a file taken out of its field again; closing the question without an answer;
- **DP-8:** which element inside the panel has the focus when the record did not have it before it was replaced (the
  focus on any control of the panel counts as the record's); the focus after a closing by the platform's own Back or a
  drag, or one that happens while the focus is outside both the list and the panel; a list that scrolls sideways;
- **DP-9:** a way to the list from a record that is not there, other than Close; an answer that comes after the panel has
  closed; what is shown when a record is opened again while its first read is still out; a missing value in the trail or the title;
  the order of what is inside the page's own content; whether the control that tries again works, in a part that keeps
  trying by itself;
- **DP-10:** the name of a panel for a record that is not there or could not be read (the rule names the panel by the
  record's title and does not say what the title then is); the name of the control for the
  record before, beyond the case that asks for it; the name of the Close control of a drawer or a sheet; a link to a
  record elsewhere in a row than its note and its action (no driver page has a place for one that every list builds);
- **DP-11:** other gestures than a touch that starts at an edge; a handle's look and place; a gesture that starts at the
  dimmed page; a gesture from the bottom edge of a sheet or from the side edge of a drawer (there is no room to move the
  way that closes, so no case could tell). That the Close control closes with no gesture is graded by
  `unsaved/change-detection-and-saved/untouched`;
- **DP-12:** a wide table that the page builds with no scrolling box of its own (who makes it scroll is not said); text
  sizes and widths other than those above; a field or button that the part draws itself above a keyboard;
- **links:** of RV-6 to RV-8, how a refused link is drawn, as long as it is no link to a refused address and leads
  nowhere; a trail entry with an empty text; `false` and link objects (the answer's fields take an address as a text);
  the warning for a text that names another address; where beside its link an origin stands; the origin of a link to
  the page's own origin;
- **shared rules:** of PP-3, what it asks of the page and the hidden name; of PP-4, platforms without CSS pixels and
  what a theme asks beyond the minimum; of PP-5, a second set of colours for dark and contrast other than of text; of
  RV-11, the forms of numbers and dates (the panel takes only texts, written as given) and the language of the part's
  words (see "Words: for a reader"). The suites of the plain parts grade none of this on the panel: each builds its own
  part alone;
- **the element:** the `title`, `trail`, `state` and `page` of an answer beyond what the cases above read; a `trail`
  entry that leads nowhere; the count of rows after the list is filtered while a read runs (a filter only brings rows
  closer, so it makes no read unwanted), and which rows are read ahead after a sort;
- **words:** whether they mean the right thing: see "Words: for a reader".

## Coverage

`detail-panel.coverage.json` lists what the rule page promises about the panel, clause by clause, in the page's own
words, and the cases that test each clause. `__tests__/detail-panel.vectors.test.ts` fails when the page's words and
the list differ, when a named case does not exist, when a case stands under no promise, when a group under "Not graded"
stands nowhere in the list, and when a case has no faulty sample that fails it.

Each entry has one of:

- `cases`: the cases that test it, after `detail-panel/`. It can ask more than they read: `notGraded` then names the
  group under "Not graded".
- `notTested`: why no case tests it yet.
- `see`: it says again what other rules promise, and is tested there.
- `notAPromise`: why the words promise nothing of the part.

`needs` says what else is wanted: a `device`, a person with a `screen reader`, or a `reader` of the words. The test
refuses any other field: the list holds no results. A case under an entry is not a proof: a driver proves a case when it
passes it on a part and fails its faulty sample. The test shows only that the sample fails the case on the model. That a
case tests its clause, and that a part not graded is marked, was judged by reading; the test cannot see it.

## Rules and cases

The tables of faulty samples above name the rules DP-2, DP-4, DP-5, DP-8, DP-9 and DP-12 by their cases, and
"Coverage" lists every clause. This table gives a row to each of the other rules; its case names stand after
`detail-panel/`, and `*` is every case of the group.

| Rule | What it asks | Cases, or why it is not graded |
|---|---|---|
| DP-1 | the room picks the form; widths from the three custom properties; a pane covers nothing, a drawer and a sheet lie over the list and dim it; a sheet is as tall as its content | `forms/container-and-property-boundaries/*` `forms/coverage-and-sheet-height/*` `api/binding-and-reflected-state/pane` `api/binding-and-reflected-state/drawer` `api/binding-and-reflected-state/sheet` |
| DP-1 | the part’s own widths, units but inches and pixels, when a changed property takes effect without a change of room, the height of the strip, another platform | Not graded: see DP-1 under "Not graded" |
| DP-3 | a row is a link to its record’s address, it opens in a new tab, a shared address shows list and record, the record stands in the fragment | `address/new-tab/*` `address/shared-record-opens/*` `address/default-and-custom-prefix/*` `address/ids-that-need-encoding/*` `address/fragment-that-names-no-record/*` |
| DP-3 | how a part writes an id into an address, a fragment changed without a step | Not graded: see DP-3 under "Not graded" |
| DP-3 | a page keeps its own addresses in the path or the query | Not graded: the page’s duty |
| DP-6 | the platform’s Back that arrives as a close request undoes one step; a desktop `Esc` is Close | `closing/platform-back-versus-escape/*` `closing/screen-reader-dismissal/*` |
| DP-6 | a platform that moves the history itself, a close request while the question is open | Not graded: no case yet; a real device or a screen reader is needed besides, as said under "Not graded" |
| DP-7 | the part asks before unsaved text is lost, not when nothing changed; `saved()`, `reload()`, and a record the platform already moved comes back | `unsaved/navigation-outcomes/*` `unsaved/change-detection-and-saved/*` `unsaved/reload-preserves-edits/*` `unsaved/restore-before-confirmation/*` `api/methods-and-row-refresh/reload` `api/methods-and-row-refresh/close-asks-first` `api/methods-and-row-refresh/open-asks-first` `api/methods-and-row-refresh/close-asks-then-keeps` `api/methods-and-row-refresh/open-asks-then-keeps` |
| DP-7 | a drag, the platform’s own Back, some kinds of field, most of the focus around the question | Not graded: see DP-7 under "Not graded" |
| DP-7 | the warning when the reader leaves the page | Not graded: the page’s duty |
| DP-10 | a pane is a region and a drawer or sheet a modal dialog, named by the title; the row of the shown record is marked; in a pane, `Close` is named | `accessibility/roles-names-current-row/*` `api/binding-and-reflected-state/list-in-the-same-tree` `api/methods-and-row-refresh/mark-row` |
| DP-10 | the name for a record that is not there, a link in a row outside its notes and action, the name of `Close` in a drawer or sheet | Not graded: see DP-10 under "Not graded" |
| reading ahead | the rows are counted in the order that the list shows: after a sort, a read of a row then far away is given up | `api/load-lifecycle/abort-after-a-sort` |
| DP-11 | a gesture is never the only way; no handle that does nothing; no gesture from the left, right or bottom edge | `unsaved/change-detection-and-saved/untouched` `gestures/control-handle-and-edges/*` |
| DP-11 | other gestures, a handle’s look and place | Not graded: no case yet; see DP-11 under "Not graded" |

## On another platform

`addressRecord`, `stepsAdded`, `entriesAdded`, `onPageBefore`, `fragment`, `filterInAddress`, `restKept`, `newTab`, `newTabAddress` and `agrees` are read from the
web's address, history and tabs, `currentRow` from a web
attribute, and `form` names the web's three forms. `noElementFromText`, `unsafeLinks`, `linkAddresses`,
`unlinkedWords`, `openerAtTarget`, `referrerBeyondOrigin`, `requestsToAddress`, `dataForm`, `formProperty`, `openId`,
`changes`, `wentOnTo`, `pieces`, `takesColour`, `nodeKept`, `abortedReads`, `liveReads`, `widthAsSet`, `sameAsUnset`, `panelRole`, `modal`, `currentRows`, `currentValue`, `markedRows`, `markedRowsBefore`, `currentAt`, `currentValues`,
`currentProperty` and `animated` read the web's elements, requests, signals and style properties. A driver
elsewhere leaves them out, and its own back stands for `back`. A Close after `follow` on a page of its own is not
graded. A vector with no key left is not graded. A result with keys left out does not say that the part passes the
vector.
