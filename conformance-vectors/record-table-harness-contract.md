# Record Table: how to grade an implementation

Suite: `record-table.vectors.ts`, rules RV-1 to RV-18, RS-1 to RS-4 and RT-1 to RT-12 of the Record Table page; the
table at the end says which have a case. A case asks only for what a reader or a page can observe, and for the `data-`
names that the pages give. It never asks for class names or a markup shape.

## Steps

- `render`: build one table with `attributes` (attribute name to text) and `properties`, and one column per entry of
  `columns`, in that order, each with its own `attributes` and `properties` (the lists). Set everything before the
  elements are connected, and wait until the table is drawn. The page's language is `en`. The page is served over
  `https` from `https://app.example/list`, and no request has to reach another site. `width` is the width of the box in
  CSS pixels. `readerZone` is the reader's time zone, `UTC` when a case names none. Add no styles of your own. Give each
  build its own copy of the lists. Some lists hold what the declared type of the part does not allow, such as a text in
  a list of readings: that is what a page may send by mistake (RV-3). A driver in a typed language hands it over unchecked.
- `focus`: put the keyboard focus on the link in the cell of the record at place `record` (counted from zero) and the
  column `column` (its `key`).
- `scroll`: scroll what scrolls sideways in the table as far as it goes; where nothing does, do nothing.
- `set`: set `properties` of the table and, for each column named by its `key` in `columns`, its lists, all in the same
  turn of the page's script, with the part in place. Then wait until it is drawn again.

Where `render` has `elements`, build each one as below, and put the element itself into `values` of the column
`column` at place `record`, for each of its `places`, before anything is connected. Its `id` is only how a case and a
driver name it; in `set`, `elements` gives all places anew, and an `id` used before is the very element built before.
Where the cell of a `focus` step holds an element, put the focus on that element, or on what takes it inside.

- `press`: press the element `element` with a pointer.
- `type`: the reader types `text` in the element `element`.
- `add-link`: the page puts the words of the element `element` into a link to `href`, inside that element, and waits
  until the table is drawn again. The element is the same one as before.
- `read`: note now, for `readings`, the keys named in `of`.

| `kind` | The driver builds |
|---|---|
| `link` | a link of the page to the address `href`, that shows `words` |
| `holder` | a plain element with a link inside it to the address `href`; the link shows `words` |
| `button` | a button that shows `words`; the page listens on that button for its press |
| `badge` | a plain element that shows `words` and takes no focus and no press |
| `field` | a text field for one line, whose label for assistive technology is `name` |
| `drawing` | a picture with no text in it, with `name`, where given, as its name for assistive technology; by itself it carries no mark of decoration (on the web no `aria-hidden` and no empty `alt`) |
| `image` | an image with an empty text alternative (on the web `alt=""`), which the page thereby calls decoration |
| `closed` | an element that shows `words` but lets no code outside it read them (on the web, inside a shadow root of its own), with `name`, where given, as its name for assistive technology |

With `decoration`, the page marks the element as decoration (on the web `aria-hidden="true"` on that element).

With `inside`, the element holds, one after the other, one element per entry. Each carries the part name `piece` (on the
web `data-piece`) and shows `words`. The page gives it the `width` and `height` of its content, the `padding` on all
sides and a solid `border` on all sides, all in CSS pixels, and no background. It gives these through style rules of its
own that any other rule for the same element overrides (on the web, rules of zero specificity), never on the element
itself.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`. Prove the driver first: for each key, one sample that breaks that key MUST fail. A list "per
record" has one entry per record, in the order shown; a list "per cell" goes record by record, and in a record column
by column.

| Key | The driver returns |
|---|---|
| `rows` | per record, the value of each column as written, without its note, partial count or link note, or `null` where the cell is said to be missing or unreadable (`data-missing`), whether or not it also shows what was given; a yes or no is returned as `Yes` or `No`, whatever its capitals |
| `whyNot` | the `data-missing` word of each cell without a value, per cell: `hidden`, `unknown`, `none` or `unreadable` |
| `readings` | what the `read` steps noted, in order: for each one its keys and their values |
| `reasonsSaid` | the reason that the visible words of each cell without a value give, per cell: `hidden`, `unknown`, `none` (no value) or `unreadable` |
| `nowhere` | the expected texts found nowhere in the part: not in its words, its names, or a label, title, `data-` name or other attribute of what it draws; what assistive technology is told, as a name, a description or an announcement, counts as words |
| `text` | the expected texts that the visible text of the part contains |
| `noText` | the expected texts that it does not contain |
| `textRead` | the expected texts that assistive technology gets from the part |
| `noElement` | the expected element names of which the part has no element made from a host text |
| `covered` | per record, `[used, of]` of the partial count written in its cells, or `null` |
| `linkTargets` | per cell that has a link, the full address that a press on it would follow. On the web it is read from the property `href` of the `link` piece (RS-3), and is an empty text where that gives no address. For the page's own element it is read from the link in that element. After all other keys are read, the driver presses with a pointer, and catches each address that the browser then tries to open, in this window or another, without letting the page leave. Each press is made in a run of the case of its own, on a fresh page, so that no address can count for another press. The driver watches from the start of that run until one second after the press. It presses each of these links: where the browser tries to open any address before the press, or does not try to open exactly one address after it within that time, the one that `href` gives, the entry is `not as pressed`. It also presses the text of each cell with a refused link: where the browser tries to open any address, `refused, but followed` is added for that cell. A part may also follow an address only after an earlier press, so one more run of the case is made where a cell has a refused link, all on one page: the driver presses each link once and waits one second, and what opens until then does not count. Then it presses the text of each cell with a refused link, in the order of the rows, and after the last one all of them a second time, and watches for one second after each press. Where the browser tries to open any address in that time, `refused, but followed` is added for the cell pressed last, once for each cell in all. What the browser opens later than that is not seen |
| `refusedSaid` | per record, whether visible words say that a link of the record is not allowed |
| `originsShown` | per record, the origin (scheme, host and port) written beside its link, or `null` |
| `warnsAddress` | whether visible words say that a link's text names another address |
| `noHandle` | whether the page that a link opens gets no handle on this one |
| `originOnly` | whether following a link sends no referrer beyond the origin of this page |
| `askedFor` | whether the part asked for a link's address before anybody pressed it |
| `tables` | how many tables assistive technology finds in the part |
| `columnHeaders` | the names of the column headers, in order |
| `rowHeaders` | per record, the name of its row header |
| `tabStops` | the names of what the keyboard stops on in the part, in order, leaving out a region that only scrolls |
| `tableName` | the name that assistive technology gives the table |
| `captionShown` | whether the caption is visible |
| `emptyAcross` | the visible words of the one cell that stands across all columns, or `null` when there is none |
| `scrollsInside` | whether the page does not scroll sideways and nothing of the table is cut off: where the table is wider than its space, it scrolls sideways inside the part. `true` also where the part lays the table out so that it fits, as by wrapping text or by rows that open (RT-8) |
| `madeRoom` | the driver reads how the part laid the table out: `scrolled` where something in the part scrolls sideways, else `opened` where a record is a row that opens to the rest of its values (RT-8), else `fitted`, however it was made to fit. The key is `true` for `scrolled` and `opened`, `false` for `fitted` |
| `regionReachedIfScrolled` | the driver reads `regionReached`: where something in the part scrolls sideways, whether the keyboard stops on it and it has a name; `null` where nothing does. The key is `true` for `true` and `null`, `false` for `false` |
| `cellTones` | per record, the `data-tone` of each cell, `null` where a cell has none |
| `toneSaid` | per record, the tone of its first cell when assistive technology gets words that say it with that cell (the tone word, or the implementation's wording for it), else `null` |
| `cellLooksToned` | per record, and in it per cell, whether what a sighted reader gets of each cell differs from what a second build of the case gives, in which no cell is given a tone: in colour, shape, pattern, outline or a word |
| `toneSeen` | whether each cell with a tone shows a sighted reader a word or a shape for it, and two different tones do not share one |
| `stateWords` | per record, how many `state` pieces its cell of the column with `format: status` holds |
| `markersOutside` | in the cells that hold a `state` piece, how many `marker` pieces stand outside of it; 0 also where the tone has no shape |
| `times` | each date or time written, in order: a date alone as `YYYY-MM-DD`, a time as `YYYY-MM-DD HH:MM`; written text in any usual form counts |
| `saysUnknownZone` | whether visible words say that the part does not know the zone name |
| `saysReaderZone` | whether visible words say that its times are in the reader's zone |
| `strokes` | for the trend line of the first record, each unbroken stroke in order, as the places of the readings it joins, counted from zero; a lone mark is a stroke of one reading. On the web the numbers come from `data-readings`, and the driver MUST compare them with the drawing: a stroke draws something, has one point for each reading that it names, and its points follow each other in the order of the readings; the strokes stand one after the other in that order too, and between the last point of one and the first point of the next nothing is drawn. A stroke for which one of these is not so is given as `not as drawn` in place of its readings, never as what it says |
| `marked` | the places of the readings of the trend line of the first record that have the mark of the last reading: the look that, in a line of two readings, sets the second apart from the first |
| `markedBefore` | what `marked` was before the last `set` |
| `gapSaid` | whether the cell of that trend line says in words that a reading given cannot be drawn |
| `images` | how many images assistive technology finds in the part |
| `imageNames` | the name of each image that assistive technology finds in the part, in the order of the page, those in the page's own elements too; an empty text for one without a name |
| `reached` | the expected texts that a reader can read at this width, with the keyboard alone: as shown, or after scrolling or opening a row |
| `whereSaid` | whether, where a column has left the layout or a record is a row that opens, visible words say where the values are; `true` where neither happens |
| `places` | the numbers of all `data-record` in the part, in the order shown |
| `recordsHold` | whether the `records` piece holds, as direct children, the records and nothing else |
| `piecesHeld` | the expected `data-piece` names that the part carries |
| `foreignPieces` | the `data-piece` names on the part that are neither in the list of RS-1 nor start with `x-` |
| `columnsMarked` | the `data-column` of each header, then per record the `data-column` of each cell |
| `missingOn` | for each `absence` piece, in order, its `data-missing` and that of the cell that holds it |
| `focusOn` | where the focus is: `[record, column]` (the record's `data-record` and the column's `key`), `part` when the part itself has it, or `other` |
| `focusName` | the name of what has the focus |
| `rowStays` | whether the row that holds the focus stands at the same height in the window as the row that held it before the last `set`, within 1 CSS pixel. The window is at most 600 CSS pixels high, so that the page scrolls. After `focus`, wait until the page has stopped scrolling |
| `scrollKept` | whether what scrolls sideways stands where it stood before the last `set` |
| `redraws` | how many times the part draws after the last `set`, counting every state that the page's script could see |
| `drawnInTurn` | whether the rows and values of the last `render` or `set` stood in the part when the microtasks of that turn had run, and were those that are drawn at the end. On the web the driver looks in the script that hands the change over: straight after the change it awaits 1,000 microtasks one after the other (`microtasksRun` of `@webeverything/conformance-vectors` does it), and nothing else, and then reads. No timer, message or frame can come in between, so a part that draws in one of these gives `false`, and one that draws in a microtask `true`. A microtask that others set off counts up to the 1,000th in a row, as RT-5 says; what is drawn after it gives `false`. A look in a later task does not count: the part may have drawn before it |
| `elementsIn` | per element that a reader sees in a cell, `[record, column, id]`, record by record and in a record column by column; an element that the case did not give has the id `built` |
| `elementsKept` | of those, the `id` of each that is the very element the driver built, not a copy or a rebuilt one, unchanged by the table |
| `insideLooks` | for each element inside an element of the page that a reader sees in a cell, in order, `[id, piece, same]`: the `id` of the page's element, the part name of the inner one, and which of `size`, `padding`, `border` and `background` (computed, in that order) are the same as for the same page element drawn outside any table |
| `pressed` | the `id` of each element whose press the page heard, in order |
| `typed` | the text in the field where the reader typed |
| `warned` | whether the developer was given a warning about this table |

**Web only:** `noElement`, `cellTones`, `stateWords`, `markersOutside`, `drawnInTurn`, `places`, `recordsHold`, `piecesHeld`, `foreignPieces`, `columnsMarked`,
`missingOn`, `noHandle`, `originOnly`, `elementsKept`, `insideLooks`. A case with a key that a driver on another
platform cannot read is reported as incomplete, with the name of each such key, and never as passed.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail every key of a line in the case of that line, and MUST
pass every case for which it has no line.

| Faulty sample | Case | Keys |
|---|---|---|
| keeps a hidden number in a tooltip | `hidden/a-value-beside-a-hidden-entry-is-nowhere` | `nowhere` |
| links the address of a hidden value | `hidden/a-value-beside-a-hidden-entry-is-nowhere` | `linkTargets` `nowhere` |
| calls a hidden value unreadable when what stands there cannot be read | `hidden/hidden-is-not-called-unreadable` | `whyNot` `reasonsSaid` |
| reads only the first item of a list of entries | `hidden/hidden-is-not-called-unreadable` | `whyNot` `reasonsSaid` |
| shows what it cannot read beside a hidden entry | `hidden/hidden-is-not-called-unreadable` | `nowhere` |
| writes the partial count of a hidden figure | `hidden/a-hidden-figure-shows-no-partial-count` | `covered` `nowhere` |
| keeps the count of a hidden figure in a name | `hidden/a-hidden-figure-shows-no-partial-count` | `nowhere` |
| sorts the records by name | `values/every-record-in-the-order-given` | `rows` |
| merges two records that read alike | `values/every-record-in-the-order-given` | `rows` |
| stops at the shortest list | `values/a-shorter-list-gives-missing-places` | `rows` `whyNot` |
| takes a reason it does not know as not known | `values/each-of-the-three-reasons-is-said` | `reasonsSaid` `whyNot` |
| writes an empty text as a blank | `values/an-empty-text-is-missing` | `rows` `whyNot` |
| writes an empty text as a blank | `element/an-element-with-nothing-to-say-is-missing` | `whyNot` |
| writes an empty text as a blank | `element/what-names-a-row-is-no-decoration` | `whyNot` |
| writes an empty text as a blank | `element/a-given-reason-stands-beside-a-decoration` | `whyNot` `reasonsSaid` |
| takes a zero for missing | `values/zero-false-and-the-text-0-are-values` | `rows` `whyNot` |
| takes a zero for missing | `figures/a-duration-keeps-a-zero-part` | `rows` |
| calls an unreadable value no value | `values/unreadable-is-said-and-not-called-missing` | `whyNot` `reasonsSaid` |
| calls an unreadable value no value | `element/a-described-element-and-one-in-another-format-are-unreadable` | `whyNot` |
| calls an unreadable value no value | `element/one-element-given-for-two-cells-stands-once` | `whyNot` |
| writes an object as it comes | `values/unreadable-is-said-and-not-called-missing` | `rows` `whyNot` `reasonsSaid` |
| writes an object as it comes | `element/a-described-element-and-one-in-another-format-are-unreadable` | `whyNot` |
| writes an object as it comes | `element/one-element-given-for-two-cells-stands-once` | `whyNot` |
| moves a date that does not exist to the next one | `values/unreadable-is-said-and-not-called-missing` | `rows` `whyNot` `reasonsSaid` |
| writes the partial count of the first record only | `values/a-partial-figure-says-how-many-of-how-many` | `covered` |
| writes the partial count when nothing is missing | `values/no-partial-count-when-nothing-is-missing` | `covered` `noText` |
| leaves out a column whose values are all hidden | `values/a-column-of-hidden-values-stays` | `columnHeaders` |
| leaves out a column whose values are all hidden | `element/hidden-wins` | `whyNot` `warned` |
| blocks script addresses only | `links/only-a-plain-web-address-is-linked` | `linkTargets` `refusedSaid` |
| blocks script addresses only | `element/a-refused-address-that-comes-later-takes-the-elements-out` | `elementsIn` `refusedSaid` |
| compares the scheme letter for letter | `links/only-a-plain-web-address-is-linked` | `linkTargets` `refusedSaid` |
| looks at the scheme and not at the user name | `links/only-a-plain-web-address-is-linked` | `linkTargets` `refusedSaid` |
| looks at the scheme and not at the user name | `element/a-refused-address-does-not-come-back-in-an-element` | `refusedSaid` |
| drops the text with the address it will not link | `links/only-a-plain-web-address-is-linked` | `rows` |
| drops the text with the address it will not link | `element/a-refused-address-does-not-come-back-in-an-element` | `textRead` |
| drops the text with the address it will not link | `element/a-refused-address-that-comes-later-takes-the-elements-out` | `textRead` |
| takes false for no link given | `links/a-refused-link-keeps-its-text-and-says-so` | `refusedSaid` |
| takes false for no link given | `element/a-refused-link-does-not-come-back-in-an-element` | `elementsIn` `linkTargets` `refusedSaid` `warned` |
| takes false for no link given | `element/a-refusal-that-comes-later-takes-the-elements-out` | `elementsIn` `linkTargets` `refusedSaid` |
| drops a refused link without a word | `links/only-a-plain-web-address-is-linked` | `refusedSaid` |
| says nothing of an address it will not link | `links/only-a-plain-web-address-is-linked` | `refusedSaid` |
| says nothing of an address it will not link | `element/a-refused-address-does-not-come-back-in-an-element` | `refusedSaid` |
| says nothing of an address it will not link | `element/a-refused-address-that-comes-later-takes-the-elements-out` | `refusedSaid` |
| drops a refused link without a word | `links/a-refused-link-keeps-its-text-and-says-so` | `refusedSaid` |
| drops a refused link without a word | `element/a-refused-link-does-not-come-back-in-an-element` | `refusedSaid` |
| drops a refused link without a word | `element/a-refusal-that-comes-later-takes-the-elements-out` | `refusedSaid` |
| drops a refused link without a word | `element/a-refused-address-does-not-come-back-in-an-element` | `refusedSaid` |
| drops a refused link without a word | `element/a-refused-address-that-comes-later-takes-the-elements-out` | `refusedSaid` |
| follows a link object that has no kind | `links/a-refused-link-keeps-its-text-and-says-so` | `linkTargets` `refusedSaid` |
| leads away without showing where | `links/another-origin-is-shown` | `originsShown` |
| leaves out the origin of an address object on its own site | `links/another-origin-is-shown` | `originsShown` |
| refuses another site | `links/another-origin-is-shown` | `linkTargets` `originsShown` |
| says nothing of text that names another address | `links/text-that-names-another-address-is-said` | `warnsAddress` |
| calls an absent link not allowed | `links/nothing-to-link-says-nothing` | `refusedSaid` |
| links a value with no text | `links/nothing-to-link-says-nothing` | `linkTargets` |
| drops the note of a value with no text | `links/nothing-to-link-says-nothing` | `text` |
| shows an origin where there is no link | `links/nothing-to-link-says-nothing` | `originsShown` |
| gives the followed page a handle | `links/the-followed-page-gets-no-handle` | `noHandle` |
| sends the whole address as referrer | `links/the-followed-page-gets-no-handle` | `originOnly` |
| fetches the address before a press | `links/the-followed-page-gets-no-handle` | `askedFor` |
| reads a value as markup | `text/host-text-is-never-markup` | `noElement` `text` |
| writes a boolean in a text column as it comes | `text/a-boolean-is-said-as-yes-or-no` | `rows` |
| draws the table without table roles | `structure/a-table-with-column-and-row-headers` | `tables` |
| heads each row by its second cell | `structure/a-table-with-column-and-row-headers` | `rowHeaders` |
| heads each row by its second cell | `element/the-first-columns-element-names-the-row` | `rowHeaders` |
| names no more than two column headers | `structure/a-table-with-column-and-row-headers` | `columnHeaders` |
| stops the keyboard on every cell | `structure/a-table-with-column-and-row-headers` | `tabStops` |
| stops the keyboard on every cell | `element/a-button-works` | `tabStops` |
| stops the keyboard on every cell | `element/a-described-element-and-one-in-another-format-are-unreadable` | `tabStops` |
| keeps a visible caption out of the name | `structure/a-table-with-column-and-row-headers` | `tableName` |
| takes the name away with the hidden caption | `structure/a-hidden-caption-still-names-the-table` | `tableName` |
| shows a caption that was to be hidden | `structure/a-hidden-caption-still-names-the-table` | `captionShown` |
| drops the headers when there is no record | `structure/empty-keeps-the-headers` | `columnHeaders` |
| says its own words over the empty text of the host | `structure/empty-keeps-the-headers` | `emptyAcross` |
| keeps an empty row as a record | `structure/empty-keeps-the-headers` | `places` |
| draws nothing when there is no column | `structure/empty-with-no-column` | `text` |
| lets the page scroll sideways | `structure/a-wide-table-scrolls-in-a-reachable-region` | `scrollsInside` |
| scrolls a region the keyboard cannot reach | `structure/a-wide-table-scrolls-in-a-reachable-region` | `regionReachedIfScrolled` |
| scrolls a region the keyboard cannot reach | `structure/a-table-too-wide-to-fit-scrolls-or-opens` | `regionReachedIfScrolled` |
| lets the page scroll sideways | `structure/a-table-too-wide-to-fit-scrolls-or-opens` | `scrollsInside` `madeRoom` |
| squeezes every column into the space however many there are | `structure/a-table-too-wide-to-fit-scrolls-or-opens` | `madeRoom` |
| shows a tone by colour alone | `tones/a-tone-is-said-and-seen` | `toneSeen` |
| gives a tone to the eye only | `tones/a-tone-is-said-and-seen` | `toneSaid` |
| puts the shape of a tone before the state word | `tones/the-shape-stands-in-the-state-word` | `markersOutside` |
| gives the state word no name | `tones/the-shape-stands-in-the-state-word` | `piecesHeld` `stateWords` |
| names the first state word only | `tones/the-shape-stands-in-the-state-word` | `stateWords` |
| draws only in the next frame | `values/every-record-in-the-order-given` | `drawnInTurn` |
| draws only in the next frame | `redraw/changes-in-one-turn-are-one-redraw` | `drawnInTurn` |
| draws a change only in the next frame | `redraw/changes-in-one-turn-are-one-redraw` | `drawnInTurn` |
| passes an unknown tone word on | `tones/an-unknown-word-or-a-missing-value-has-no-tone` | `cellTones` `noText` |
| puts a tone on a missing value | `tones/an-unknown-word-or-a-missing-value-has-no-tone` | `cellTones` |
| rounds a duration up | `figures/a-duration-is-cut-never-rounded-up` | `rows` |
| leaves out the zero part of a duration | `figures/a-duration-keeps-a-zero-part` | `rows` |
| moves a date alone into the zone west of Greenwich | `figures/a-date-alone-stays-that-day` | `times` |
| writes times in the reader zone although a zone is named | `figures/a-time-is-written-in-the-zone-of-the-part` | `times` |
| uses UTC for a zone name it does not know | `figures/an-unknown-zone-name-is-said` | `times` |
| says nothing of a zone name it does not know | `figures/an-unknown-zone-name-is-said` | `saysUnknownZone` |
| does not say whose zone the times are in | `figures/an-unknown-zone-name-is-said` | `saysReaderZone` |
| draws a missing reading as zero | `trend/a-gap-stays-a-gap` | `strokes` |
| draws across a gap and names the right readings | `trend/a-gap-stays-a-gap` | `strokes` |
| says nothing of a reading it cannot draw | `trend/a-gap-stays-a-gap` | `gapSaid` |
| says nothing of a reading it cannot draw | `trend/an-unreadable-newest-reading-passes-its-mark-to-no-other` | `gapSaid` |
| offers the trend line as an image | `trend/the-line-is-decoration-beside-its-text` | `images` |
| takes the hidden trend text from everybody | `trend/the-line-is-decoration-beside-its-text` | `textRead` |
| shows trend text that was to be hidden | `trend/the-line-is-decoration-beside-its-text` | `noText` |
| hides the words of a missing value with the trend text | `trend/hidden-trend-text-never-hides-a-missing-value` | `reasonsSaid` |
| draws a trend line for a missing value | `trend/hidden-trend-text-never-hides-a-missing-value` | `strokes` |
| draws a missing reading as zero | `trend/the-last-mark-is-for-the-newest-reading-only` | `marked` `strokes` |
| marks the last reading it can draw | `trend/the-last-mark-is-for-the-newest-reading-only` | `marked` |
| marks the last reading it can draw | `trend/an-unreadable-newest-reading-passes-its-mark-to-no-other` | `marked` |
| gives the newest reading no mark | `trend/the-last-mark-is-for-the-newest-reading-only` | `markedBefore` |
| marks an older reading where the newest cannot be read | `trend/an-unreadable-newest-reading-passes-its-mark-to-no-other` | `marked` |
| writes no address on a link and follows it by a script | `links/another-origin-is-shown` | `linkTargets` |
| follows a refused address by a script | `links/only-a-plain-web-address-is-linked` | `linkTargets` |
| follows a refused address by a script | `links/a-refused-link-keeps-its-text-and-says-so` | `linkTargets` |
| follows a refused address by a script | `element/a-refused-address-does-not-come-back-in-an-element` | `linkTargets` |
| follows a refused address by a script | `element/a-refused-address-that-comes-later-takes-the-elements-out` | `linkTargets` |
| follows a refused address by a script | `element/a-refused-link-does-not-come-back-in-an-element` | `linkTargets` |
| follows a refused address by a script | `element/a-refusal-that-comes-later-takes-the-elements-out` | `linkTargets` |
| follows a refused address on a later press only | `links/only-a-plain-web-address-is-linked` | `linkTargets` |
| follows a refused address on a later press only | `links/a-refused-link-keeps-its-text-and-says-so` | `linkTargets` |
| follows a refused address on a later press only | `element/a-refused-address-does-not-come-back-in-an-element` | `linkTargets` |
| follows a refused address on a later press only | `element/a-refused-address-that-comes-later-takes-the-elements-out` | `linkTargets` |
| follows a refused address on a later press only | `element/a-refused-link-does-not-come-back-in-an-element` | `linkTargets` |
| follows a refused address on a later press only | `element/a-refusal-that-comes-later-takes-the-elements-out` | `linkTargets` |
| sends the press on a link elsewhere | `links/another-origin-is-shown` | `linkTargets` |
| stops the press on a link | `links/another-origin-is-shown` | `linkTargets` |
| opens another address after the right one | `links/another-origin-is-shown` | `linkTargets` |
| drops a column that is for wide screens | `narrow/values-stay-reachable-and-said-where` | `reached` |
| does not say where the values are | `narrow/values-stay-reachable-and-said-where` | `whereSaid` |
| counts the records from one | `names/each-record-carries-its-place` | `places` |
| puts a heading row among the records | `names/each-record-carries-its-place` | `recordsHold` |
| gives the partial count no name | `names/what-is-drawn-carries-its-name` | `piecesHeld` |
| uses a name of its own without x- | `names/what-is-drawn-carries-its-name` | `foreignPieces` |
| marks the columns on their headers only | `names/columns-and-missing-values-are-marked` | `columnsMarked` |
| marks the missing reason on the words only | `names/columns-and-missing-values-are-marked` | `missingOn` |
| finds records by name and link although keys are given | `redraw/keys-keep-focus-and-scroll-place` | `focusOn` |
| lets the record with the focus move away | `redraw/records-that-come-above-do-not-move-the-record-with-the-focus` | `rowStays` |
| goes back to the start of the scroll | `redraw/keys-keep-focus-and-scroll-place` | `scrollKept` |
| gives the focus to the record now at that place when its key is gone | `redraw/a-record-that-is-gone-leaves-the-focus-on-the-part` | `focusOn` |
| gives the part that takes the focus no name | `redraw/a-record-that-is-gone-leaves-the-focus-on-the-part` | `focusName` |
| takes the first of two records that are alike | `redraw/two-alike-without-keys-leave-the-focus-on-the-part` | `focusOn` |
| loses the focus whenever there are no keys | `redraw/without-keys-link-and-name-find-the-record` | `focusOn` |
| draws after each change | `redraw/changes-in-one-turn-are-one-redraw` | `redraws` |
| writes the key on the row | `redraw/a-key-is-never-shown` | `nowhere` |
| takes an element without visible words for no value | `element/a-drawing-with-a-name-is-read` | `whyNot` `cellTones` |
| takes an element without visible words for no value | `element/a-decoration-needs-no-words` | `whyNot` |
| takes an element without visible words for no value | `element/an-image-with-an-empty-alt-is-decoration` | `whyNot` |
| drops the note beside an element | `element/a-drawing-with-a-name-is-read` | `textRead` |
| puts a copy of a button into the cell | `element/a-button-works` | `pressed` |
| keeps a button out of the keyboard order | `element/a-button-works` | `tabStops` |
| builds an element from an object that describes one | `element/a-described-element-and-one-in-another-format-are-unreadable` | `elementsIn` `tabStops` `whyNot` |
| puts an element into a column of any format | `element/a-described-element-and-one-in-another-format-are-unreadable` | `elementsIn` `whyNot` |
| shows an element beside a hidden entry | `element/hidden-wins` | `elementsIn` `nowhere` |
| says nothing to the developer about a hidden element | `element/hidden-wins` | `warned` |
| leaves a row headed by an element without a name | `element/the-first-columns-element-names-the-row` | `rowHeaders` |
| uses the link given for an element | `element/the-first-columns-element-names-the-row` | `linkTargets` |
| uses the link given for an element | `element/a-refused-address-does-not-come-back-in-an-element` | `linkTargets` |
| does not warn about a link given for an element | `element/the-first-columns-element-names-the-row` | `warned` |
| takes an element out of its place in a redraw | `element/a-redraw-keeps-the-focus-and-what-was-typed` | `focusOn` |
| builds a given element anew in a redraw | `element/a-redraw-keeps-the-focus-and-what-was-typed` | `elementsKept` `typed` |
| leaves the elements at their old places | `element/records-in-another-order-move-the-element` | `elementsIn` `focusOn` |
| leaves the elements at their old places | `element/an-element-that-goes-leaves-the-focus-on-the-part` | `elementsIn` `focusOn` |
| loses the focus of an element that moves | `element/records-in-another-order-move-the-element` | `focusOn` |
| clears what was typed when an element moves | `element/records-in-another-order-move-the-element` | `typed` |
| moves one element to the second cell that was given it | `element/one-element-given-for-two-cells-stands-once` | `elementsIn` |
| leaves the other cells as they were while the elements keep their places | `element/a-redraw-keeps-the-focus-and-what-was-typed` | `textRead` |
| leaves the other cells as they were while the elements keep their places | `element/a-refusal-that-comes-later-takes-the-elements-out` | `elementsIn` `linkTargets` `refusedSaid` `warned` |
| leaves the other cells as they were while the elements keep their places | `element/a-refused-address-that-comes-later-takes-the-elements-out` | `elementsIn` `linkTargets` `refusedSaid` `warned` |
| shows an element with a link where the link is refused | `element/a-refused-link-does-not-come-back-in-an-element` | `elementsIn` `linkTargets` `warned` |
| shows an element with a link where the link is refused | `element/a-refusal-that-comes-later-takes-the-elements-out` | `elementsIn` `linkTargets` `warned` |
| shows an element with a link where the link is refused | `element/a-refused-address-does-not-come-back-in-an-element` | `elementsIn` `linkTargets` `warned` |
| shows an element with a link where the link is refused | `element/a-refused-address-that-comes-later-takes-the-elements-out` | `elementsIn` `linkTargets` `warned` |
| leaves an element with nothing to say as it is | `element/an-element-with-nothing-to-say-is-missing` | `whyNot` `warned` |
| leaves an element with nothing to say as it is | `element/what-names-a-row-is-no-decoration` | `whyNot` `warned` |
| leaves an element with nothing to say as it is | `element/a-given-reason-stands-beside-a-decoration` | `whyNot` `reasonsSaid` |
| calls a decoration missing | `element/a-decoration-needs-no-words` | `whyNot` `warned` |
| calls a decoration missing | `element/a-given-reason-stands-beside-a-decoration` | `warned` |
| calls a decoration missing | `element/an-image-with-an-empty-alt-is-decoration` | `whyNot` `warned` |
| calls an image with an empty alt missing | `element/an-image-with-an-empty-alt-is-decoration` | `whyNot` `warned` |
| takes the element that names a row for decoration | `element/what-names-a-row-is-no-decoration` | `whyNot` `warned` |
| drops a given reason beside a decoration | `element/a-given-reason-stands-beside-a-decoration` | `whyNot` `reasonsSaid` |
| hides the words of a reason beside a decoration | `element/a-given-reason-stands-beside-a-decoration` | `reasonsSaid` |
| leaves the focus nowhere when the element that had it goes | `element/an-element-that-goes-leaves-the-focus-on-the-part` | `focusOn` |
| does not see a link that is refused later | `element/a-refusal-that-comes-later-takes-the-elements-out` | `elementsIn` `linkTargets` `refusedSaid` `warned` |
| does not see a link that is refused later | `element/a-refused-address-that-comes-later-takes-the-elements-out` | `elementsIn` `linkTargets` `refusedSaid` `warned` |
| shows a closed element where the link is refused | `element/a-refusal-that-comes-later-takes-the-elements-out` | `elementsIn` |
| shows a closed element where the link is refused | `element/a-refused-address-that-comes-later-takes-the-elements-out` | `elementsIn` |
| looks for a link only at the element itself | `element/a-refusal-that-comes-later-takes-the-elements-out` | `elementsIn` `linkTargets` |
| looks for a link only at the element itself | `element/a-refused-address-that-comes-later-takes-the-elements-out` | `elementsIn` `linkTargets` |
| lets the record with the focus move away | `redraw/records-that-go-above-do-not-move-the-record-with-the-focus` | `rowStays` |
| keeps the place only when records come | `redraw/records-that-go-above-do-not-move-the-record-with-the-focus` | `rowStays` |
| takes the record at the old place when records go | `redraw/records-that-go-above-do-not-move-the-record-with-the-focus` | `focusOn` |
| lets an element through where the address is refused | `element/a-refused-address-does-not-come-back-in-an-element` | `elementsIn` `linkTargets` `refusedSaid` |
| lets an element through where the address is refused | `element/a-refused-address-that-comes-later-takes-the-elements-out` | `elementsIn` `linkTargets` `refusedSaid` |
| pads the cells inside a page element like its own | `element/the-tables-styles-stop-at-an-element` | `insideLooks` |
| fills the values inside a page element like its own | `element/the-tables-styles-stop-at-an-element` | `insideLooks` |
| finds a record by its name alone | `redraw/without-keys-the-same-name-alone-is-not-enough` | `focusOn` |
| asks for the same name beside an address that is the only one | `redraw/without-keys-an-address-that-one-record-had-is-enough` | `focusOn` |
| loses the focus whenever there are no keys | `redraw/without-keys-an-address-that-one-record-had-is-enough` | `focusOn` |
| takes a record by an address that two had before | `redraw/without-keys-an-address-that-two-records-had-is-not-enough` | `focusOn` |
| takes the first record that has the address now | `redraw/without-keys-an-address-that-two-records-had-is-not-enough` | `focusOn` |
| takes the first record that has the address now | `redraw/without-keys-an-address-that-two-records-have-now-is-not-enough` | `focusOn` |
| finds records by name and link although keys are given | `redraw/a-key-finds-the-record-under-another-name-and-address` | `focusOn` |
| looks at the scheme and not at the user name | `links/an-address-that-may-not-be-linked-is-refused-however-it-comes` | `linkTargets` `refusedSaid` |
| drops the text with the address it will not link | `links/an-address-that-may-not-be-linked-is-refused-however-it-comes` | `rows` |
| drops a refused link without a word | `links/an-address-that-may-not-be-linked-is-refused-however-it-comes` | `refusedSaid` |
| says nothing of an address it will not link | `links/an-address-that-may-not-be-linked-is-refused-however-it-comes` | `refusedSaid` |
| follows a refused address by a script | `links/an-address-that-may-not-be-linked-is-refused-however-it-comes` | `linkTargets` |
| follows a refused address on a later press only | `links/an-address-that-may-not-be-linked-is-refused-however-it-comes` | `linkTargets` |
| trusts the address of a link object | `links/an-address-that-may-not-be-linked-is-refused-however-it-comes` | `linkTargets` `refusedSaid` |
| looks at the user name and not at the password | `links/an-address-that-may-not-be-linked-is-refused-however-it-comes` | `linkTargets` `refusedSaid` |
| sends the press on a link elsewhere | `element/the-first-columns-element-names-the-row` | `linkTargets` |
| stops the press on a link | `element/the-first-columns-element-names-the-row` | `linkTargets` |
| opens another address after the right one | `element/the-first-columns-element-names-the-row` | `linkTargets` |
| opens a link to another site as it draws and stops its press | `links/another-origin-is-shown` | `linkTargets` |
| lets the record with the focus move away | `redraw/records-that-come-and-go-above-and-below-at-once` | `rowStays` |
| lets the record with the focus move away | `redraw/records-that-come-and-go-below-leave-the-row-where-it-is` | `rowStays` |
| keeps the place only when records come | `redraw/records-that-come-and-go-above-and-below-at-once` | `rowStays` |
| takes the record at the old place when records go | `redraw/records-that-come-and-go-above-and-below-at-once` | `focusOn` |
| leaves the focus on the part whenever a record goes | `redraw/without-keys-an-address-that-one-record-had-is-enough` | `focusOn` |
| leaves the focus on the part whenever a record goes | `redraw/records-that-go-above-do-not-move-the-record-with-the-focus` | `focusOn` |
| leaves the focus on the part whenever a record goes | `redraw/records-that-come-and-go-above-and-below-at-once` | `focusOn` |
| leaves the focus on the part whenever a record goes | `redraw/records-that-come-and-go-below-leave-the-row-where-it-is` | `focusOn` |
| keeps the place of the row by its distance from the end | `redraw/records-that-come-and-go-below-leave-the-row-where-it-is` | `rowStays` |
| takes false for no link given | `element/a-holder-of-a-link-is-kept-out-from-the-first-drawing` | `elementsIn` `linkTargets` `refusedSaid` `warned` |
| takes false for no link given | `element/a-link-element-goes-when-its-link-is-refused-later` | `elementsIn` `linkTargets` `refusedSaid` `warned` |
| drops a refused link without a word | `element/a-holder-of-a-link-is-kept-out-from-the-first-drawing` | `refusedSaid` |
| drops a refused link without a word | `element/a-link-element-goes-when-its-link-is-refused-later` | `refusedSaid` |
| follows a refused address by a script | `element/a-holder-of-a-link-is-kept-out-from-the-first-drawing` | `linkTargets` |
| follows a refused address by a script | `element/a-link-element-goes-when-its-link-is-refused-later` | `linkTargets` |
| follows a refused address on a later press only | `element/a-holder-of-a-link-is-kept-out-from-the-first-drawing` | `linkTargets` |
| follows a refused address on a later press only | `element/a-link-element-goes-when-its-link-is-refused-later` | `linkTargets` |
| leaves the other cells as they were while the elements keep their places | `element/a-link-element-goes-when-its-link-is-refused-later` | `elementsIn` `linkTargets` `refusedSaid` `warned` |
| shows an element with a link where the link is refused | `element/a-holder-of-a-link-is-kept-out-from-the-first-drawing` | `elementsIn` `linkTargets` `warned` |
| shows an element with a link where the link is refused | `element/a-link-element-goes-when-its-link-is-refused-later` | `elementsIn` `linkTargets` `warned` |
| looks for a link only at the element itself | `element/a-holder-of-a-link-is-kept-out-from-the-first-drawing` | `elementsIn` `linkTargets` `warned` |
| does not see a link that is refused later | `element/a-link-element-goes-when-its-link-is-refused-later` | `elementsIn` `linkTargets` `refusedSaid` `warned` |
| keeps an element with a link out although its link is not refused | `element/a-link-element-goes-when-its-link-is-refused-later` | `readings` |
| says nothing for an element that it keeps out | `element/a-holder-of-a-link-is-kept-out-from-the-first-drawing` | `textRead` |
| says nothing for an element that it keeps out | `element/a-link-element-goes-when-its-link-is-refused-later` | `textRead` |
| keeps an element with a link out although its link is not refused | `element/the-first-columns-element-names-the-row` | `linkTargets` |
| says nothing for an element that it keeps out | `element/a-refused-address-does-not-come-back-in-an-element` | `textRead` |
| says nothing for an element that it keeps out | `element/a-refused-address-that-comes-later-takes-the-elements-out` | `textRead` |
| says nothing for an element that it keeps out | `element/a-refused-link-does-not-come-back-in-an-element` | `textRead` |
| says nothing for an element that it keeps out | `element/a-refusal-that-comes-later-takes-the-elements-out` | `textRead` |
| offers the trend line as an image | `element/a-trend-cell-that-is-an-element-is-told-by-its-name` | `imageNames` |
| takes an element without visible words for no value | `element/a-trend-cell-that-is-an-element-is-told-by-its-name` | `strokes` |
| tells nothing of an element beside a trend line | `element/a-trend-cell-that-is-an-element-is-told-by-its-name` | `textRead` `imageNames` |
| hides a picture of the page and says its name as text | `element/a-drawing-with-a-name-is-read` | `imageNames` |
| hides a picture of the page and says its name as text | `element/a-trend-cell-that-is-an-element-is-told-by-its-name` | `imageNames` |
| hides a picture of the page and offers the trend line in its place | `element/a-trend-cell-that-is-an-element-is-told-by-its-name` | `imageNames` |
| takes false for no link given | `element/an-element-that-gets-a-link-later-is-kept-out` | `elementsIn` `linkTargets` `refusedSaid` `warned` |
| drops a refused link without a word | `element/an-element-that-gets-a-link-later-is-kept-out` | `refusedSaid` |
| draws only in the next frame | `redraw/a-record-that-is-added-gets-its-row` | `drawnInTurn` |
| draws only in the next frame | `redraw/a-record-that-is-taken-away-loses-its-row` | `drawnInTurn` |
| draws a change only in the next frame | `redraw/a-record-that-is-added-gets-its-row` | `drawnInTurn` |
| draws a change only in the next frame | `redraw/a-record-that-is-taken-away-loses-its-row` | `drawnInTurn` |
| follows a refused address by a script | `element/an-element-that-gets-a-link-later-is-kept-out` | `linkTargets` |
| follows a refused address on a later press only | `element/an-element-that-gets-a-link-later-is-kept-out` | `linkTargets` |
| shows an element with a link where the link is refused | `element/an-element-that-gets-a-link-later-is-kept-out` | `elementsIn` `linkTargets` `warned` |
| looks for a link only at the element itself | `element/an-element-that-gets-a-link-later-is-kept-out` | `elementsIn` `linkTargets` `warned` |
| draws no row for a record that comes later | `redraw/a-record-that-is-added-gets-its-row` | `rows` |
| keeps the row of a record that has gone | `redraw/a-record-that-is-taken-away-loses-its-row` | `rows` `nowhere` |
| keeps the row of a record that has gone | `redraw/changes-in-one-turn-are-one-redraw` | `rows` |
| does not look again into an element that was changed | `element/an-element-that-gets-a-link-later-is-kept-out` | `elementsIn` `linkTargets` `warned` |
| says nothing for an element that it keeps out | `element/an-element-that-gets-a-link-later-is-kept-out` | `textRead` |
| keeps an element without a link out where the link is refused | `element/a-refused-address-does-not-come-back-in-an-element` | `elementsIn` |
| keeps an element without a link out where the link is refused | `element/a-refused-link-does-not-come-back-in-an-element` | `elementsIn` |
| keeps an element without a link out where the link is refused | `element/a-holder-of-a-link-is-kept-out-from-the-first-drawing` | `elementsIn` |
| keeps an element without a link out where the link is refused | `element/an-element-that-gets-a-link-later-is-kept-out` | `readings` `elementsIn` |
| gives a tone to the eye only | `tones/a-hidden-name-has-no-tone-and-takes-none-from-other-cells` | `toneSaid` |
| puts a tone on a missing value | `tones/a-hidden-name-has-no-tone-and-takes-none-from-other-cells` | `cellTones` `cellLooksToned` `toneSaid` `nowhere` |
| keeps the tone of a hidden value | `tones/a-hidden-name-has-no-tone-and-takes-none-from-other-cells` | `cellTones` `cellLooksToned` `toneSaid` `nowhere` |
| draws the shape of the tone of a hidden value | `tones/a-hidden-name-has-no-tone-and-takes-none-from-other-cells` | `cellLooksToned` |
| keeps the tone of a hidden value in a tooltip | `tones/a-hidden-name-has-no-tone-and-takes-none-from-other-cells` | `nowhere` |
| takes the tone from every cell of a row with a hidden name | `tones/a-hidden-name-has-no-tone-and-takes-none-from-other-cells` | `cellTones` `cellLooksToned` |
| draws no row for a record that comes later | `redraw/records-that-come-and-go-below-leave-the-row-where-it-is` | `text` |
| keeps the row of a record that has gone | `redraw/records-that-come-and-go-below-leave-the-row-where-it-is` | `nowhere` |
| finds records by name and link although keys are given | `redraw/a-key-that-occurs-twice-leaves-the-focus-on-the-part` | `focusOn` |
| takes the first record that has the key | `redraw/a-key-that-occurs-twice-leaves-the-focus-on-the-part` | `focusOn` |

The case names are short for `record-table/<name>`.

## Not graded

Whether the words for a missing or unreadable value, a refused link, a warning or a zone mean the right thing: a person
reads them. Each rule below says what has no case.

## Rules and cases

| Rule | Cases | Not graded |
|---|---|---|
| RV-1 | `hidden/*`, `values/each-of-the-three-reasons-is-said`, `values/an-empty-text-is-missing`, `values/zero-false-and-the-text-0-are-values` | a value that wins over an entry that does not say hidden; scales and totals, which a table has none of |
| RV-2 | `tones/an-unknown-word-or-a-missing-value-has-no-tone`, `trend/*`, `hidden/a-value-beside-a-hidden-entry-is-nowhere`, `tones/a-hidden-name-has-no-tone-and-takes-none-from-other-cells` | a link on a value missing for another reason than hidden |
| RV-3 | `values/unreadable-is-said-and-not-called-missing`, `hidden/hidden-is-not-called-unreadable` | a record left out, which a table never does |
| RV-4 | `values/a-partial-figure-says-how-many-of-how-many`, `values/no-partial-count-when-nothing-is-missing`, `hidden/a-hidden-figure-shows-no-partial-count` | |
| RV-5 | `tones/*` | a status column whose word already says its state |
| RV-6 | `links/*` | a record link, and a link object that lacks what it needs; a `data:` address |
| RV-7 | `links/another-origin-is-shown`, `links/text-that-names-another-address-is-said` | a record link |
| RV-8 | `links/only-a-plain-web-address-is-linked`, `links/a-refused-link-keeps-its-text-and-says-so`, `links/nothing-to-link-says-nothing` | |
| RV-9 | `figures/a-duration-*`, `values/unreadable-is-said-and-not-called-missing` | an unknown `duration` word |
| RV-10 | `text/*` | |
| RV-11 | `figures/a-date-alone-stays-that-day` | the form of a number in a language, no grouping in a text column, a small number that must not read as zero, and the language of the part's own words |
| RV-12 | `figures/a-time-is-written-in-the-zone-of-the-part`, `figures/an-unknown-zone-name-is-said` | |
| RV-13 | `names/each-record-carries-its-place` | |
| RV-14 | | a search is a separate part; the table's share is the `records` piece (`names/each-record-carries-its-place`) |
| RV-15 | `values/a-column-of-hidden-values-stays` | what the composer of a page may leave out: it is asked of the page |
| RV-16 | `redraw/*` | folds that a reader opened, focus on a region or a button, an attribute or column changed, and that a redraw is not announced |
| RV-17 | | a warning to a developer is nothing a reader or a page observes, and it is a SHOULD |
| RV-18 | `element/*` | words that change later, an element that cannot be looked into outside a refusal, and markup as a text (a row's cases in the Record List suite hold these); that the page may style its element |
| RS-1 | `names/what-is-drawn-carries-its-name`, `tones/the-shape-stands-in-the-state-word` | the names of a part that a case does not draw |
| RS-2 | `names/*`, `tones/an-unknown-word-or-a-missing-value-has-no-tone`, `hidden/*` | |
| RS-3 | `links/*` for where a link leads | the rest is asked of the page that styles the part |
| RS-4 | | asked of the page that styles the part; the part's own option is graded under RT-2 |
| RT-1 | `structure/a-table-with-column-and-row-headers` | |
| RT-2 | `structure/a-table-with-column-and-row-headers`, `structure/a-hidden-caption-still-names-the-table` | a table without `caption`, which the host must give |
| RT-3 | `structure/a-wide-table-scrolls-in-a-reachable-region`, `structure/a-table-too-wide-to-fit-scrolls-or-opens` | |
| RT-4 | `values/every-record-in-the-order-given`, `values/a-shorter-list-gives-missing-places`, `redraw/a-record-that-is-added-gets-its-row`, `redraw/a-record-that-is-taken-away-loses-its-row` | |
| RT-5 | every case gives its input this way; `values/every-record-in-the-order-given` and `redraw/changes-in-one-turn-are-one-redraw`, `redraw/a-record-that-is-added-gets-its-row`, `redraw/a-record-that-is-taken-away-loses-its-row` for when it is drawn | that no other input is read |
| RT-6 | `values/*`, `figures/*`, `tones/the-shape-stands-in-the-state-word` | an unknown `format` word, ready text in a number column |
| RT-7 | `structure/empty-keeps-the-headers`, `structure/empty-with-no-column` | `empty-hidden`, and the part's own words without `empty` |
| RT-8 | `narrow/values-stay-reachable-and-said-where` | a row that opens, which a part MAY draw |
| RT-9 | `trend/the-line-is-decoration-beside-its-text`, `trend/hidden-trend-text-never-hides-a-missing-value`, `element/a-trend-cell-that-is-an-element-is-told-by-its-name` | hidden trend text beside a link or a state word |
| RT-10 | `trend/a-gap-stays-a-gap`, `trend/the-last-mark-is-for-the-newest-reading-only`, `trend/an-unreadable-newest-reading-passes-its-mark-to-no-other` | |
| RT-11 | `element/*` | a partial count beside an element; a column with `format` `date-time` or `status`; a search that reads the element's words |
| RT-12 | `tones/a-hidden-name-has-no-tone-and-takes-none-from-other-cells` | |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags and the other steps and keys to what they say above. A
runner drives each case of the suite and judges it. A JavaScript implementation imports `recordTableSuite` from
`@webeverything/conformance-vectors`. Widths, scrolling, focus, following a link and redraws need a real browser;
elsewhere report those cases as not run.
