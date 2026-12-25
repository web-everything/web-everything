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

**For the cases of DP-7 and DP-9.** The row of record `N` is one link that reads `Job N`, with nothing else
in the row. Its title is `Report on job N` (record `1` may have more words after it). Besides what is said above, the
content of each numbered record holds the line `Words of job N.`, a text field labelled `Note` with the value
`old note`, and an editable region (`contenteditable`) whose only child is the text `old text`. Reading a record builds
its content anew each time. A numbered record is read at once, unless a `reading` step says otherwise.

**For the cases of DP-3 to DP-6.** Besides what is said above, the page has a button `Elsewhere`, before the list and
outside what holds the list and the panel. The list holds two text fields, `Filter` and `List tool`, and the content of
each numbered record holds a text field `Tool`. The two `Tool` fields use `Esc` for something of their own: their own
key handler calls `preventDefault()` for it, and does nothing to the panel. When the reader changes `Filter`, the page
writes its words into the query of the address, as `q`, by replacing the current history entry, keeping the entry's
state and the fragment.
It adds no entry, hides no row, and reads `q` only when it loads.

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
  the part had read, before that step, a record that is chosen after it, and does not read it again after the step.
- `triesAgain`: whether the part tries a failed read again by itself, and how long until it stops, or, when it doesn't
  stop, until it first says that the record could not be read. The driver waits that long after a step that leads to a
  failed read, before it reads a key.
- `browserBox`: whether the question is the browser's own box. The page cannot be read under it, so the driver counts
  and answers it through the browser, and says which of its two answers discards. For a case that ends with the question
  up, it reads `asked` and `asking`, keeps editing, and then reads the other keys. The cases
  `unsaved/restore-before-confirmation/back` and `back-after-a-link` have then not been run.

## Steps

- `render`: open the other page, then the list, in a window of this `width`. With `record`, open the list on the
  address of that record. With `textSize`, the text is that many percent of its normal size. With `prefix`, the page
  gives the part that prefix and its rows and links use it; without, the page gives none, and its rows and links use
  `#item-`, as the rule page's list of attributes has it. Wait until drawn. Wait in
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
- `focus`: move the focus `to`: `row:<id>`, `close` (the panel's Close control), `tool` (the `Tool` field in the
  panel), `note` (the `Note` field), `list-tool`, `elsewhere`, `between`, or `nothing` (take it off whatever has it).
- `read-down`: the noted line stands in the middle of a content long enough that it is out of sight when the content is
  at its top; where the record's content is shorter, the driver gives it more lines. Scroll over the panel as a reader
  does until that line stands at the top of what scrolls, and note it. With nothing to scroll, the case has not been
  run.
- `remove-row`, `remove-rows`: the page removes the row `row`, or every row, and draws its list again.
- `scroll-list`: scroll the list as a reader does to its end. The row of the record shown must then be out of sight;
  if it is not, the case has not been run.
- `activate`: click the words of the trail entry `Jobs` (`on`: `trail`), or the words the panel shows for the record's
  own page (`page`), and press `Enter` on them when they can take the focus. Come back to the panel if the page moved.
- `hover`: put the pointer on those words and leave it for `shownWithin`.
- `follow` with `Enter`, and `panel-back` with `Enter`: move the focus to the control and press `Enter`.
- `dismiss`: on the declared device, send the platform's own Back (`by`: `platform-back`), or make the screen reader's
  gesture to dismiss (`screen-reader`).
- `type`: as a reader, replace all that the `Note` field (`into`: `note`), the editable region (`region`) or the
  `Filter` field (`filter`) holds with `text`, and leave the focus there. The region is left holding exactly that text and no other markup.
- `page-sets`: the page's own script sets the `Note` field to `text`, with no act of the reader.
- `decide`: press the control of the question that keeps editing (`with`: `keep`) or discards (`discard`). With no
  question on screen, do nothing and go on.
- `call`: the page tells the part that the text is saved (`call`: `saved`; on the web `saved()`), or asks it to read the
  record again (`reload`; `reload()`).
- `reading`: from now on, reads of records are answered at once (`with`: `normal`), held until an `answer-read` step
  (`held`), or fail at once with an ordinary failure (`failing`).
- `answer-read`: answer every read of record `row` that is held, also one the part has given up on, and any later read
  of it, the same way: `with` the record, a `failure`, or `nobody` (there is no such record).
- `retry`: press the control that tries again. With no such control, do nothing and go on.
- `scroll-content`: first check that the end of the record's content is out of sight; if it is in sight, the case has
  not been run. Then scroll over the panel as a reader does (wheel or touch, not by script) to the end of the content,
  and then three more turns of one window height each.

A record's row that a case needs out of sight is checked to be out of sight before the first step, row `14` included; if
it is in sight, the case has not been run.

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

## What a driver returns

Each name in `observeVia` is a key of `expect`, judged `exact`, or `deep-equal` for the lists. The driver returns what
it read, never a value from `expect`. Keys are read after the last step. For a list, the driver returns the expected
entries that hold, in the expected list's order.

A case that has not been run is reported as not run, with the reason. It never counts as passed.

| Key | The driver returns |
|---|---|
| `shown` | the id of the record the panel shows, or `null` |
| `form` | `pane`, `drawer` or `sheet`, as drawn |
| `addressRecord` | the id the address names, or `null` |
| `currentRow` | the id of the row with `aria-current`, or `null` |
| `focusOn` | `row:<id>` for a row's link, `title` for the panel's title, `note` for the `Note` field, `list` for the list itself, `nothing` when no element has it, else `other` |
| `focusBehind` | whether, after any `Tab`, the focus was on something behind the panel (the page's body does not count) |
| `listPlace` | `same` when the list is scrolled where it was before the row was activated, else `moved` |
| `onPageBefore` | whether the browser shows the other page |
| `stepsAdded` | how many steps of Back lead from the current history entry to the one where the list was opened. Entries that only Forward reaches are not counted, so the length of the history does not give it: read the index of the Navigation API's current entry, or count the steps (not asked after a `back`) |
| `entriesAdded` | how much the length of the history has grown since the case began: `history.length` after the last step less `history.length` when the list had been opened. The driver begins each case in a new tab. Nothing lies ahead there. Once the length has reached the browser's own upper limit it stops growing, so a case is not run from a history that long. An entry that only Forward reaches is counted: DP-2 and DP-7 let the part add none. A press on a link can be held, so a part that lets it move and goes back has added one |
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
| `linkAddresses` | the list: an entry holds when the panel has a link that leads to that address, resolved against the page |
| `unlinkedWords` | the list: an entry holds when the panel shows those words and they are in no link |
| `openerAtTarget` | whether the page that was opened has a handle on the page it was opened from |
| `referrerBeyondOrigin` | whether the request for it, or the page itself, got more of the referrer than the origin |
| `requestsToAddress` | how many requests of any kind were made for the hosts of the case's addresses |
| `originShown` | the list: an entry holds when the panel's visible text contains that origin |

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
| DP-2 | `size/widen-keeps-the-record` | adds an entry and goes back |
| DP-2 | `size/widen-and-narrow-keeps-the-record` | going back to the narrow form closes the record |
| DP-2 | `size/widen-and-narrow-keeps-the-record` | adds an entry and goes back |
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
| closing does not close the panel | `address/default-and-custom-prefix/custom-close` | `shown` |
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
| after a reload closing goes back past the list, off the page | `history/reload-retains-ownership/close`, `history/reload-retains-ownership/shared-address` | `onPageBefore` |
| closing does not close the panel | `history/reload-retains-ownership/close`, `history/reload-retains-ownership/shared-address` | `shown`, `addressRecord` |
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
| a refused link leads to the page itself | `links/other-schemes-and-disguised-spellings/data`, `links/other-schemes-and-disguised-spellings/vbscript`, `links/other-schemes-and-disguised-spellings/mail`, `links/other-schemes-and-disguised-spellings/mixed-case`, `links/other-schemes-and-disguised-spellings/tab-split`, `links/address-with-password/password`, `links/address-with-password/name-only` | `opened` |
| every address is refused | `links/other-schemes-and-disguised-spellings/allowed`, `links/other-schemes-and-disguised-spellings/allowed-relative` | `saysNotAllowed`, `linkAddresses` |
| a relative address is not resolved against the page | `links/other-schemes-and-disguised-spellings/allowed-relative` | `saysNotAllowed`, `linkAddresses` |
| an empty address is drawn as a link | `links/other-schemes-and-disguised-spellings/empty-and-absent` | `unlinkedWords`, `pageLink` |
| an absent address is said to be not allowed | `links/other-schemes-and-disguised-spellings/empty-and-absent` | `saysNotAllowed` |
| an allowed link does nothing | `links/opening-protected/trail`, `links/opening-protected/page`, `links/opening-protected/same-origin` | `opened` |
| the opened page is handed the page | `links/opening-protected/trail`, `links/opening-protected/page`, `links/opening-protected/same-origin` | `openerAtTarget` |
| the whole address of the page is sent as referrer | `links/opening-protected/trail`, `links/opening-protected/page`, `links/opening-protected/same-origin` | `referrerBeyondOrigin` |
| the part fetches the address before it is followed | `links/opening-protected/not-fetched` | `requestsToAddress` |
| the origin of a trail link is not shown | `links/foreign-address-shown/trail-and-page`, `links/foreign-address-shown/other-port` | `originShown` |
| the origin of the page link is not shown | `links/foreign-address-shown/trail-and-page` | `originShown` |
| only the host is shown, without scheme and port | `links/foreign-address-shown/trail-and-page`, `links/foreign-address-shown/other-port` | `originShown` |

## Not graded

The cases still to come are listed in the backlog item "Detail panel: the conformance cases still to come"
(`x9dp4nl` until it has a number).

A platform's own Back that closes a dialog without moving the history (DP-6), and a screen reader's gesture to dismiss,
need a real device or emulator. Until one has run them, report their cases as not checked; closing the dialog from a
script shows what the implementation does with such a close, not that a device sends it.

**Written, not yet proven.** The cases of DP-2 to DP-9 and RV-6 to RV-8 above (`address/`, `history/`, `closing/`,
`unsaved/`, `loading/`, `content/`, `size/`, `focus/`, `links/`, those with a third part in their name) count only once
a driver has shown that each of their faulty samples fails them. Until then report them apart.

What the browser alone decides is not the part's to answer for, and no case asks for it: which of a key event and a
close request the browser sends, and whether it lets the page stop a second one; and that entries ahead are dropped when
a step is added.

The rules do not decide these, so no case asks for them:

- the words of the question, of loading, of a failed read, of not there and of a missing value;
- in which order the title and the state stand, and where `Close` stands;
- how long a read may take before the words for loading appear, within `shownWithin`;
- what `reload()` does when nothing is unsaved, and whether the part gives up a late read (its signal);
- whether a record that could not be read, or is not there, keeps the row's words as its title;
- how a page marks a missing value inside its own content, and a missing trail or title;
- whether a part holds a move or restores it when the history has already moved;
- whether the region of a status message was in the page before its words were put in it: the rule on status messages
  that DP-9 links to does not say so.

These have no vector here either, so a passing run says nothing about them:

- **DP-1:** where exactly the form changes, the width properties with their defaults and invalid values, what a form
  covers and dims, the height of a sheet, and that the room, not the window, picks the form;
- **DP-2:** the drawer as the form before or after a change of size; where the focus goes when a form that covers takes
  over while it was in the list (only that it does not stay behind);
- **DP-3:** an id that needs encoding in an address, a fragment that names no record of the list's kind, and an address
  whose fragment changes while the page is open without a step of history;
- **DP-4:** whether a Forward opens the record again or takes it out of the address (only that the two agree); where a
  Forward leads after a dropped step; whether opening a shared address adds a step before Close;
- **DP-5:** the path of the address and other words of its query besides the page's filter; a drag that stops short;
  `Esc` in a drawer or a sheet that something else has used, or pressed twice;
- **DP-6:** a platform that moves the history itself on its Back (the `back` step stands for it); a close request that
  arrives while the question about unsaved text is open;
- **DP-7:** the warning when the reader leaves the page: DP-7 gives it to the page ("the page asks the browser to
  warn"), so no part can be graded by it. Also: asking in the drawer form, after `Esc` in a sheet or a drawer, for a
  drag, the panel's own back control, a Forward and the platform's own Back; the focus while the question is open and
  after its answer; other kinds of field than a text field (boxes, lists, files); closing the question without an answer;
- **DP-8:** which element inside the panel has the focus when the record did not have it before it was replaced (the
  focus on any control of the panel counts as the record's); the focus after a closing by the platform's own Back or a
  drag; a list that scrolls sideways;
- **DP-9:** a way to the list from a record that is not there, other than Close; an answer that comes after the panel has
  closed; a record that is opened again while its first read is still out; a missing value in the trail or the title;
  the order of what is inside the page's own content;
- **DP-10:** names, roles and the mark on the open row, except that no row is marked after closing;
- **DP-11:** gestures, the handle and the edges;
- **DP-12:** a wide table, the on-screen keyboard and less motion;
- **links:** of RV-6 to RV-8, how a refused link is drawn, as long as it is no link to a refused address and leads
  nowhere; a trail entry with an empty text; `false` and link objects (the answer's fields take an address as a text);
  the warning for a text that names another address; where beside its link an origin stands; the origin of a link to
  the page's own origin;
- **shared rules:** PP-3 to PP-5 and RV-11;
- **the element:** its attributes, properties, calls, event, pieces and custom properties, and the other ways `load`
  can answer;
- **words:** whether they mean the right thing.

## On another platform

`addressRecord`, `stepsAdded`, `entriesAdded`, `onPageBefore`, `fragment`, `filterInAddress`, `newTab` and `agrees` are read from the
web's address, history and tabs, `currentRow` from a web
attribute, and `form` names the web's three forms. `noElementFromText`, `unsafeLinks`, `linkAddresses`,
`unlinkedWords`, `openerAtTarget`, `referrerBeyondOrigin` and `requestsToAddress` read the web's elements and requests. A driver
elsewhere leaves them out, and its own back stands for `back`. A Close after `follow` on a page of its own is not
graded. A vector with no key left is not graded. A result with keys left out does not say that the part passes the
vector.
