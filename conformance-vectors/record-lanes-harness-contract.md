# Record Lanes: how to grade an implementation

Suite: `record-lanes.vectors.ts`, rules RN-1 to RN-10 of the Record Lanes page, with RV-1 to RV-18 and RS-1 to RS-4 of
the Record Table page; the table at the end says which have a case. A case asks only for what a reader or a page can
observe, and for the `data-` names that the pages give. It never asks for class names or a markup shape.

## Steps

- `render`: build one set of lanes with `attributes` (attribute name to text) and `properties` (the lists). Set
  everything before the element is connected, and wait until it is drawn. The page's language is `en`. The page is
  served over `https` from `https://app.example/list`, and no request has to reach another site. `width` is the width of
  the box in CSS pixels. `readerZone` is the reader's time zone, `UTC` when a case names none. Add no styles of your
  own. Give each build its own copy of the lists.
- `focus`: put the keyboard focus on the link in the table row of the record at place `record` (counted from zero),
  opening the rows first where they are folded away.
- `set`: set `properties`, all in the same turn of the page's script, with the part in place. Then wait until it is
  drawn again.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`. Prove the driver first: for each key, one sample that breaks that key MUST fail. A "row" is a row
of the table of records, and a "mark" is what is drawn for a record. A list "per row" has one entry per row, in the
order shown. A list "per lane" has one entry per lane that the part lists, in order. A moment is written as
`YYYY-MM-DD HH:MM`, as the part's words give it: written text in any usual form counts, a date without a time counts as
`00:00`, and a year written once for two moments belongs to both.

| Key | The driver returns |
|---|---|
| `rowLabels` | per row, the label as written, or `null` where it is said to be missing or unreadable |
| `reasonsSaid` | the reason that the visible words of each row without a label give, in order: `hidden`, `unknown`, `none` (no value) or `unreadable` |
| `nowhere` | the expected texts found nowhere in the part: not in its words, its names, or a label, title, `data-` name or other attribute of what it draws; what assistive technology is told, as a name, a description or an announcement, counts as words |
| `linkTargets` | per row that has a link, the full address that a press on it would follow. On the web it is read from the link's `href` and then pressed, as the Record Table's contract says of the same key, with its run of several presses on one page: `not as pressed` and `refused, but followed` count here too |
| `originsShown` | per row, the origin (scheme, host and port) written beside its link, or `null` |
| `refusedSaid` | per row, whether visible words say that the link is not allowed |
| `leftOut` | the numbers that visible words give for records not shown, each under what they are said to be: `outside` (outside the period), `unreadable`, `hidden` or `no-lane` (in no lane of the list); a kind that is not said is not there |
| `countsSaid` | the same numbers without their kinds, in the order said; an empty list when nothing is said |
| `rowPlaces` | the `data-record` of each row |
| `markPlaces` | the `data-record` of each mark, from the lowest to the highest |
| `marksAlike` | whether the marks of the records at places 0 and 1 look the same to a sighted reader without opening the rows. Take a picture of each mark, with all that is drawn on or beside it for that record; the two marks of such a case have one length in one lane. The pictures are the same in shape, colour, pattern, outline and words, leaving aside words that give the record's times. `false` where one of the two has no mark |
| `laneNames` | per lane, its name, or `null` where it is said to have none |
| `emptyLanes` | per lane, `null` when it has a record; `period` when visible words say it has nothing in this period; `record` when they say it has no record and speak of no period |
| `rowLanes` | per row, the name of its lane, or `null` where it has none |
| `times` | per row, the moments written for it: start, then end when it has one |
| `toneSaid` | per row, the tone that words in the row give (the tone word, or the implementation's wording for it), or `null` |
| `rowTexts` | per row, the second text as written, or `null` |
| `drawingHidden` | whether assistive technology gets nothing from the drawing |
| `textRead` | the expected texts that assistive technology gets from the part, rows open |
| `windowSaid` | the start and the end of the period that visible words give, as two moments, or `null` when they give none |
| `zoneSaid` | the zone that visible words name for the times, as an IANA name; a zone named by its city counts |
| `yearsSaid` | the years written in the words about the period, each once, in order |
| `saysUnknownZone` | whether visible words say that the part does not know the zone name |
| `saysReaderZone` | whether visible words say that its times are in the reader's zone |
| `saysWindowFault` | whether visible words say that the period, or one of its bounds, cannot be used |
| `drawing` | whether there is a drawing with marks |
| `rowsOpen` | whether the rows are shown without the reader opening anything |
| `stillRunning` | per row, whether its words say that the record is still running |
| `drawn` | per mark of a span or of a running record, its `data-record` and where it starts and ends, each as a share of the width of the drawing of its lane, from `0` to `1`, rounded to one decimal |
| `points` | per mark of a point, its `data-record` and where its middle stands, as the same kind of share |
| `edgesSaid` | per row, what its words say about the period's edges: `start` (starts before it), `end` (ends after it), `both` or `none` |
| `figures` | how many figures assistive technology finds in the part |
| `figureName` | the name that assistive technology gives the figure |
| `captionShown` | whether the name is visible |
| `text` | the expected texts that the visible text of the part, rows open, contains |
| `noText` | the expected texts that it does not contain |
| `noElement` | the expected element names of which the part has no element made from a host text, in the page or inside a drawing (SVG) |
| `toneSeen` | whether each mark with a tone shows a sighted reader a shape or a word for it without opening the rows, and two different tones do not share one |
| `tonesMarked` | per row, the `data-tone` of its mark and of the row, `null` where there is none |
| `piecesHeld` | the expected `data-piece` names that the part carries |
| `foreignPieces` | the `data-piece` names on the part that are neither in the list of RS-1 nor start with `x-` |
| `missingOn` | for each record with an `absence` piece, in the order of the records, the `data-missing` of that piece and of the row or mark that holds it |
| `focusOn` | where the focus is: the `data-record` of the record whose row has it, `part` when the part itself has it, or `other` |
| `focusName` | the name of what has the focus |
| `foldKept` | whether rows that the reader opened are still open after the last `set`; `true` where they are never folded |
| `redraws` | how many times the part draws after the last `set`, counting every state that the page's script could see |

**Web only:** `noElement`, `rowPlaces`, `markPlaces`, `tonesMarked`, `piecesHeld`, `foreignPieces`, `missingOn`. A case with a key that a driver on another
platform cannot read is reported as incomplete, with the name of each such key, and never as passed.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail every key of a line in the case of that line, and MUST
pass every case for which it has no line.

| Faulty sample | Case | Keys |
|---|---|---|
| keeps a hidden label in a tooltip | `hidden/a-hidden-label-is-nowhere` | `nowhere` |
| links the address of a hidden label | `hidden/a-hidden-label-is-nowhere` | `linkTargets` `nowhere` |
| takes every missing label for no value | `values/each-reason-a-label-is-missing-is-said` | `reasonsSaid` |
| takes a record outside the window for unreadable | `left-out/records-outside-the-window-are-counted` | `leftOut` |
| says only the first count of the host | `left-out/the-counts-of-the-host-are-said` | `leftOut` |
| says a count of zero | `left-out/a-count-of-zero-is-not-said` | `countsSaid` |
| drops a lane that has nothing | `lanes/the-order-of-the-keys-with-a-lane-that-has-nothing` | `laneNames` `emptyLanes` |
| joins two lanes with one name | `lanes/two-keys-with-one-name-stay-two` | `laneNames` |
| calls a lane without any labels nameless | `lanes/without-any-labels-a-key-is-the-name` | `laneNames` |
| shows the key of a lane without a label | `lanes/a-key-without-a-label-is-never-shown` | `laneNames` `nowhere` |
| makes a lane for an unknown key | `lanes/a-record-of-an-unknown-lane-is-counted` | `countsSaid` `laneNames` `rowPlaces` |
| leaves the lane out of the row | `said/every-mark-has-a-row` | `rowLanes` |
| leaves the second text out of the row | `said/every-mark-has-a-row` | `rowTexts` |
| draws the marks without a table row for the last | `said/every-mark-has-a-row` | `rowPlaces` `rowLabels` `rowLanes` `times` `toneSaid` `rowTexts` |
| puts the rows lane by lane | `said/every-mark-has-a-row` | `rowPlaces` `rowLanes` `rowLabels` `times` `rowTexts` |
| leaves the tone word out of the row | `said/every-mark-has-a-row` | `toneSaid` |
| hides the rows from assistive technology with the drawing | `said/the-drawing-is-kept-from-assistive-technology` | `textRead` |
| reads the drawing to assistive technology | `said/the-drawing-is-kept-from-assistive-technology` | `drawingHidden` |
| draws one of two marks that overlap | `drawn/marks-that-overlap-are-all-drawn` | `markPlaces` |
| says the window in the reader zone | `time/the-window-is-said-with-its-zone-and-years` | `windowSaid` `zoneSaid` |
| leaves out the year | `time/the-window-is-said-with-its-zone-and-years` | `yearsSaid` |
| takes the end of the window from the clock | `time/a-bound-not-given-comes-from-the-records` | `windowSaid` |
| writes times in UTC when no zone is given | `time/a-zone-not-given-is-the-readers` | `zoneSaid` `times` |
| uses UTC for a zone name it does not know | `time/an-unknown-zone-name-is-said` | `times` `drawing` |
| says nothing of a zone name it does not know | `time/an-unknown-zone-name-is-said` | `saysUnknownZone` |
| does not say whose zone the times are in | `time/an-unknown-zone-name-is-said` | `saysReaderZone` |
| ignores a bound it cannot read | `time/a-bound-that-cannot-be-read-is-said` | `saysWindowFault` `drawing` |
| swaps the bounds of a backwards window | `time/a-window-that-ends-before-it-starts-cannot-be-used` | `saysWindowFault` `drawing` `rowsOpen` |
| folds the rows when the window cannot be used | `time/a-window-that-ends-before-it-starts-cannot-be-used` | `rowsOpen` |
| counts records outside a window it cannot use | `time/a-window-that-ends-before-it-starts-cannot-be-used` | `countsSaid` |
| reads a time without an offset in the reader zone | `time/a-time-without-an-offset-is-unreadable` | `leftOut` `rowPlaces` |
| draws a span that ends before it starts | `time/an-end-before-its-start-is-unreadable` | `leftOut` `rowPlaces` |
| ends a running record at its start | `time/a-record-with-no-end-is-still-running` | `drawn` |
| takes a point for a running record | `time/a-record-that-does-not-stay-open-is-a-point` | `stillRunning` `points` |
| does not say that a record with an end is still running | `time/still-running-with-an-end` | `stillRunning` |
| cuts the times at the window | `time/a-span-over-an-edge-keeps-its-times-and-says-so` | `times` |
| says that a running record ends after the period | `time/a-span-over-an-edge-keeps-its-times-and-says-so` | `edgesSaid` |
| works out the edges over the host | `time/the-clips-of-the-host-win` | `edgesSaid` |
| draws the figure without a role | `structure/a-figure-named-by-its-label` | `figures` |
| keeps a visible caption out of the name | `structure/a-figure-named-by-its-label` | `figureName` |
| takes the name away with the hidden caption | `structure/a-hidden-caption-still-names-the-figure` | `figureName` |
| shows a name that was to be hidden | `structure/a-hidden-caption-still-names-the-figure` | `captionShown` |
| drops the counts when there is no lane | `structure/empty-says-so-and-keeps-the-counts` | `leftOut` |
| shows a tone by colour alone on the mark | `tones/a-tone-is-said-and-seen-without-opening-the-rows` | `toneSeen` |
| marks an unknown tone word | `tones/an-unknown-tone-word-adds-nothing` | `tonesMarked` `noText` |
| leads away without showing where | `links/only-a-web-address-is-linked-and-says-where-it-leads` | `originsShown` |
| drops a refused link without a word | `links/a-refused-link-keeps-its-label-and-says-so` | `refusedSaid` |
| drops a refused link without a word | `links/only-a-web-address-is-linked-and-says-where-it-leads` | `refusedSaid` |
| drops a refused link without a word | `links/a-refused-address-is-not-followed` | `refusedSaid` |
| says nothing of an address it will not link | `links/only-a-web-address-is-linked-and-says-where-it-leads` | `refusedSaid` |
| says nothing of an address it will not link | `links/a-refused-address-is-not-followed` | `refusedSaid` |
| links a script address | `links/only-a-web-address-is-linked-and-says-where-it-leads` | `linkTargets` `refusedSaid` |
| links a script address | `links/a-refused-address-is-not-followed` | `linkTargets` `refusedSaid` |
| links an address with a user name | `links/a-refused-address-is-not-followed` | `linkTargets` `originsShown` `refusedSaid` |
| follows a refused address by a script | `links/only-a-web-address-is-linked-and-says-where-it-leads` | `linkTargets` |
| follows a refused address by a script | `links/a-refused-address-is-not-followed` | `linkTargets` |
| follows a refused address by a script | `links/a-refused-link-keeps-its-label-and-says-so` | `linkTargets` |
| follows a refused address on a later press only | `links/only-a-web-address-is-linked-and-says-where-it-leads` | `linkTargets` |
| follows a refused address on a later press only | `links/a-refused-address-is-not-followed` | `linkTargets` |
| follows a refused address on a later press only | `links/a-refused-link-keeps-its-label-and-says-so` | `linkTargets` |
| sends the press on a link elsewhere | `links/only-a-web-address-is-linked-and-says-where-it-leads` | `linkTargets` |
| stops the press on a link | `links/only-a-web-address-is-linked-and-says-where-it-leads` | `linkTargets` |
| reads a label as markup | `text/host-text-is-never-markup` | `noElement` `text` |
| gives the marks no name | `names/what-is-drawn-carries-its-name` | `piecesHeld` |
| uses a name of its own without x- | `names/what-is-drawn-carries-its-name` | `foreignPieces` |
| marks the missing reason on the words only | `names/what-is-drawn-carries-its-name` | `missingOn` |
| finds records by their place | `redraw/keys-keep-the-focus-on-the-record` | `focusOn` |
| folds the rows again after a redraw | `redraw/keys-keep-the-focus-on-the-record` | `foldKept` |
| gives the part that takes the focus no name | `redraw/a-record-that-is-gone-leaves-the-focus-on-the-part` | `focusName` |
| gives the focus to the record now at that place when its key is gone | `redraw/a-record-that-is-gone-leaves-the-focus-on-the-part` | `focusOn` |
| draws after each change | `redraw/changes-in-one-turn-are-one-redraw` | `redraws` |
| writes the key on the mark | `redraw/a-key-is-never-shown` | `nowhere` |
| keeps a hidden label in a tooltip | `hidden/a-hidden-entry-after-another-hides-too` | `nowhere` |
| links the address of a hidden label | `hidden/a-hidden-entry-after-another-hides-too` | `linkTargets` `nowhere` |
| takes every missing label for no value | `hidden/a-hidden-entry-after-another-hides-too` | `reasonsSaid` |
| reads only the first entry of a list of entries | `hidden/a-hidden-entry-after-another-hides-too` | `rowLabels` `reasonsSaid` `nowhere` `linkTargets` |
| finds records by their place | `redraw/a-key-finds-the-record-under-another-name-and-address` | `focusOn` |
| finds records by name and link although keys are given | `redraw/a-key-finds-the-record-under-another-name-and-address` | `focusOn` |
| keeps a hidden label in a tooltip | `hidden/an-entry-with-hidden-true-hides-too` | `nowhere` |
| links the address of a hidden label | `hidden/an-entry-with-hidden-true-hides-too` | `linkTargets` `nowhere` |
| takes every missing label for no value | `hidden/an-entry-with-hidden-true-hides-too` | `reasonsSaid` |
| hides only where the reason is the word hidden | `hidden/an-entry-with-hidden-true-hides-too` | `rowLabels` `reasonsSaid` `nowhere` `linkTargets` |
| drops a refused link without a word | `links/an-address-with-a-password-alone-is-not-followed` | `refusedSaid` |
| says nothing of an address it will not link | `links/an-address-with-a-password-alone-is-not-followed` | `refusedSaid` |
| links an address with a user name | `links/an-address-with-a-password-alone-is-not-followed` | `linkTargets` `originsShown` `refusedSaid` |
| links an address with a password alone | `links/an-address-with-a-password-alone-is-not-followed` | `linkTargets` `originsShown` `refusedSaid` |
| follows a refused address by a script | `links/an-address-with-a-password-alone-is-not-followed` | `linkTargets` |
| follows a refused address on a later press only | `links/an-address-with-a-password-alone-is-not-followed` | `linkTargets` |
| takes a record outside the window for unreadable | `left-out/the-counts-of-the-host-and-the-part-are-added` | `leftOut` |
| shows only the count of the host | `left-out/the-counts-of-the-host-and-the-part-are-added` | `leftOut` |
| shows a tone by colour alone on the mark | `tones/a-record-without-a-label-keeps-its-tone` | `toneSeen` |
| drops the tone of a record without a label | `tones/a-record-without-a-label-keeps-its-tone` | `toneSaid` `tonesMarked` |
| reads a text as markup in the drawing | `text/host-text-is-never-markup` | `noElement` |
| says only the first count of the host | `left-out/the-counts-of-the-host-and-the-part-are-added` | `leftOut` |
| reads a time without an offset in the reader zone | `left-out/the-counts-of-the-host-and-the-part-are-added` | `leftOut` |
| shows only the count of the host for unreadable records | `left-out/the-counts-of-the-host-and-the-part-are-added` | `leftOut` |
| draws the marks without a table row for the last | `tones/a-record-with-a-hidden-label-has-no-tone` | `toneSaid` `tonesMarked` |
| leaves the tone word out of the row | `tones/a-record-with-a-hidden-label-has-no-tone` | `toneSaid` |
| keeps the tone of a hidden label | `tones/a-record-with-a-hidden-label-has-no-tone` | `toneSaid` `tonesMarked` `marksAlike` `nowhere` |
| keeps the tone of a hidden label in a tooltip | `tones/a-record-with-a-hidden-label-has-no-tone` | `nowhere` |
| draws the shape of a hidden record's tone | `tones/a-record-with-a-hidden-label-has-no-tone` | `marksAlike` |
| draws the marks without a table row for the last | `tones/only-a-hidden-label-takes-the-tone` | `toneSaid` `tonesMarked` |
| leaves the tone word out of the row | `tones/only-a-hidden-label-takes-the-tone` | `toneSaid` |
| drops the tone of a record without a label | `tones/only-a-hidden-label-takes-the-tone` | `toneSaid` `tonesMarked` |
| keeps the tone of a hidden label | `tones/only-a-hidden-label-takes-the-tone` | `toneSaid` `tonesMarked` `nowhere` |
| keeps the tone of a hidden label in a tooltip | `tones/only-a-hidden-label-takes-the-tone` | `nowhere` |

The case names are short for `record-lanes/<name>`.

## Not graded

Whether the words for a missing or unreadable label, a period that cannot be used, a zone, an edge and records left out
mean the right thing: a person reads them. Where the page does not settle a point, no case asks for it: how long the
short window is that one moment gets. Each rule below says what has no case.

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags and the other steps and keys to what they say above. A
runner drives each case of the suite and judges it. A JavaScript implementation imports `recordLanesSuite` from
`@webeverything/conformance-vectors`. Drawn shares, focus, folds and redraws need a real browser; elsewhere report
those cases as not run.

## Rules and cases

| Rule | Cases | Not graded |
|---|---|---|
| RN-1 | `structure/a-figure-named-by-its-label`, `structure/a-hidden-caption-still-names-the-figure` | lane notes and lane links |
| RN-2 | `time/the-window-is-said-with-its-zone-and-years`, `time/a-bound-not-given-comes-from-the-records`, `time/a-zone-not-given-is-the-readers`, `time/an-unknown-zone-name-is-said`, `time/a-bound-that-cannot-be-read-is-said`, `time/a-window-that-ends-before-it-starts-cannot-be-used` | the short window from one moment; no window at all; one bound given that the records fall on the wrong side of; a `to` that cannot be read |
| RN-3 | `time/a-time-without-an-offset-is-unreadable`, `time/an-end-before-its-start-is-unreadable` | a date that does not exist |
| RN-4 | `time/a-record-with-no-end-is-still-running`, `time/a-record-that-does-not-stay-open-is-a-point`, `time/still-running-with-an-end` | how far the mark of a running record with an end reaches |
| RN-5 | `lanes/*` | the order of first appearance without `laneKeys`; a lane with no name in `lanes`; a lane that has nothing when the drawing is left out |
| RN-6 | `drawn/marks-that-overlap-are-all-drawn`, `time/a-span-over-an-edge-keeps-its-times-and-says-so`, `time/the-clips-of-the-host-win` | that marks which overlap do not cover each other whole |
| RN-7 | `said/*` | rows reached by the keyboard when they are folded; a detail shown on a mark, by touch or keyboard |
| RN-8 | `left-out/*`, `lanes/a-record-of-an-unknown-lane-is-counted`, `time/a-time-without-an-offset-is-unreadable` | `hidden-count` added to a count of the part's own: the lanes leave no record out as hidden (a hidden label hides only the label), so the part has none |
| RN-9 | `tones/a-tone-is-said-and-seen-without-opening-the-rows`, `tones/a-record-without-a-label-keeps-its-tone`, `tones/a-record-with-a-hidden-label-has-no-tone`, `tones/only-a-hidden-label-takes-the-tone` | |
| RN-10 | `structure/empty-says-so-and-keeps-the-counts`, `names/what-is-drawn-carries-its-name` | the part's own words without `empty` |
| RV-1 | `hidden/a-hidden-label-is-nowhere`, `hidden/a-hidden-entry-after-another-hides-too`, `hidden/an-entry-with-hidden-true-hides-too`, `values/each-reason-a-label-is-missing-is-said` | a lane name, which has no input for why it is missing |
| RV-2 | `hidden/a-hidden-label-is-nowhere`, `tones/a-record-without-a-label-keeps-its-tone`, `tones/a-record-with-a-hidden-label-has-no-tone`, `tones/only-a-hidden-label-takes-the-tone` | |
| RV-3 | `values/each-reason-a-label-is-missing-is-said`, `time/a-time-without-an-offset-is-unreadable` | a tone, text or lane name of the wrong kind |
| RV-4 | | the lanes take no partial count |
| RV-5 | `tones/*` | |
| RV-6 | `links/*` | link objects, lane links; the record table's suite holds the detail |
| RV-7 | `links/only-a-web-address-is-linked-and-says-where-it-leads` | link objects and their warnings |
| RV-8 | `links/a-refused-link-keeps-its-label-and-says-so`, `links/a-refused-address-is-not-followed`, `links/only-a-web-address-is-linked-and-says-where-it-leads` | |
| RV-9 | | the lanes take no duration |
| RV-10 | `text/host-text-is-never-markup` | a second text, lane notes and the `empty` text as markup |
| RV-11 | | the form of a date or a number in a language, and the language of the part's own words |
| RV-12 | `time/the-window-is-said-with-its-zone-and-years`, `time/a-zone-not-given-is-the-readers`, `time/an-unknown-zone-name-is-said` | |
| RV-13 | `said/every-mark-has-a-row` | a mark that stands for several records |
| RV-14 | | a search does not work on lanes |
| RV-15 | | what the composer of a page may leave out: it is asked of the page |
| RV-16 | `redraw/*` | records found by link and name without keys; the scroll place; focus on a mark, a lane link or a button; an attribute changed; that a redraw is not announced |
| RV-17 | | the lanes take no such word |
| RV-18 | | no rule of the lanes lets the page give an element |
| RS-1 | `names/what-is-drawn-carries-its-name` | the names of a part that a case does not draw |
| RS-2 | `names/what-is-drawn-carries-its-name`, `tones/an-unknown-tone-word-adds-nothing` | |
| RS-3 | | asked of the page that styles the part |
| RS-4 | | asked of the page that styles the part |
