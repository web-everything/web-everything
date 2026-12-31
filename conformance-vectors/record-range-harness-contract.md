# Record Range: how to grade an implementation

Suite: `record-range.vectors.ts`, rules RA-1 to RA-9 of the Record Range page, with RV-1 to RV-18 and RS-1 to RS-4 of
the Record Table page; the table at the end says which have a case. A case asks only for what a reader or a page can
observe, and for the `data-` names that the pages give. It never asks for class names or a markup shape.

## Steps

- `render`: set the device's clock to `now` and the reader's zone to `readerZone`, then build one figure with
  `attributes` (attribute name to text) and `properties` (the lists), all set before the element is connected, and wait
  until it is drawn. The page's language is `en`. The page is served over `https` from `https://app.example/list`, and
  no request has to reach another site. `width` is the width of the box in CSS pixels, and of the window when it is 320.
  Add no styles of your own. Give each build its own copy of the lists. The present moment is always the one the step
  gives, never the machine's.
- `read`: read the built part now, for the keys named in `of`, and keep what you read for the key `before`.
- `focus`: put the keyboard focus on the link in the row of the record at place `record` (counted from zero).
- `set`: set `properties`, all in the same turn of the page's script, with the part in place. Then wait until it is drawn
  again.
- `clock`: move the device's clock to `now`, set nothing on the part, and wait long enough for a part that watches the
  clock to have looked at it.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`. Prove the driver first: for each key, one sample that breaks that key MUST fail. A driver never
believes what a part says about itself, such as a `data-` name, without comparing it with what is drawn and written: a
`data-record` counts when the row or mark that has it shows that record, and a written end of the scale counts when a
value equal to it stands at that edge.

A "row" is what the part writes for one record, and a "mark" is what it draws for one. A list "per row" has one entry per
record, in order. The "values of a row" are its low, its middle and its high, in that order; a row speaks of those that
it writes or says are missing. Where one statement stands for the whole row, the row speaks of one value. A "place" is a
horizontal position on the scale, as a share of the width of the drawing area of the row: `0` at its start, `1` at its
end. The expected places are the exact ones, not rounded ones (a third, not 0.33): a place within 0.01 of the expected
one is returned as that one, else rounded to two decimals. A record is named in
a drawing list by its `data-record`, and such a list is in the order of the records. A value is written as: a number; for
a duration, the text such as `1h 30m`, or `1:30:00` in the clock form; for a date, `YYYY-MM-DD`; for a time, `YYYY-MM-DD HH:MM`, from whatever usual
written form the part uses. A time that the part writes with its seconds has them: `YYYY-MM-DD HH:MM:SS`. A time
written with its offset from UTC has it after a blank, `+HH:MM` or `-HH:MM`, from whatever usual form the part uses (a
short zone name that stands for one offset counts). A number has the digits that are written.

| Key | The driver returns |
|---|---|
| `rows` | per row, its name (or `null` where it is said to be missing or hidden), then each value the row speaks of, or `null` where it is said to be missing or unreadable |
| `namedAs` | per row, for each value it speaks of, what the words name it: the page's label as written, or else `low`, `middle` or `high` for the part's own words for it; an empty list for a row with one statement for the whole row |
| `unitsSaid` | per row, the unit written with each value it speaks of, or `null` |
| `rowNotes` | per row, its note as written, or `null` |
| `nameReasons` | for each row without a name, in order, the reason its words give: `hidden`, `unknown`, `none` or `unreadable` |
| `figures` | how many figures assistive technology finds in the part |
| `figureName` | the name that assistive technology gives the figure, or `null` |
| `captionShown` | whether the name is visible |
| `endsSaid` | the values written as ends of the scale, start first; one when one value is written; an empty list when none |
| `saysUnknownZone` | whether visible words say that the part does not know the zone name |
| `saysReaderZone` | whether visible words say that its dates and times are in the reader's zone |
| `drawing` | whether there is a drawing with marks |
| `drawingHidden` | whether assistive technology gets nothing from the drawing |
| `textRead` | the expected texts that assistive technology gets from the part |
| `text` | the expected texts that the visible text of the part contains |
| `noText` | the expected texts that it does not contain |
| `noElement` | the expected element names of which the part has no element made from a host text, in the page or inside a drawing (SVG) |
| `nowhere` | the expected texts found nowhere in the part: not in its words, its names, or a label, title, `data-` name or other attribute of what it draws; what assistive technology is told, as a name, a description or an announcement, counts as words |
| `whyNot` | the `data-missing` word of each value that a row speaks of without giving it, in record and value order: `hidden`, `unknown`, `none` or `unreadable` |
| `absenceTexts` | per row, the words of the page (`text` of an entry) that it shows, in value order |
| `covered` | per row, `[used, of]` of the partial count, or `null` |
| `drawn` | per band, `[record, place of its start, place of its end]` |
| `points` | per mark that stands alone for a range (one end without the other, or two ends that, cut to the scale, fall on one place: a low equal to its high, or a range wholly outside the scale), `[record, place of its middle]` |
| `openEnds` | per mark with an open end, `[record, "low" or "high"]`: the side that is open |
| `middles` | per middle mark, `[record, place]` |
| `cutEnds` | per sign that something lies outside the scale, `[record, "start" or "end"]`: the edge it stands at |
| `outsideSaid` | per row, which values (`low`, `middle`, `high`) its words say lie outside the scale |
| `middleOutsideSaid` | per row, whether its words say that the middle lies below the low or above the high |
| `notDrawnSaid` | per row, which values its words say are not drawn |
| `marksSeen` | whether every band and point is at least 2 CSS pixels wide |
| `middleByShape` | whether a middle mark differs from the band and from a point by its shape, with colours taken away |
| `ticksAt` | of the expected `[value, place]`, those where that value is written at that place of the scale |
| `unevenSaid` | how many times visible words say that the scale is not even |
| `scaleKept` | whether the written ends and the places of every band, point, middle and open end are those of a second build of the case where each value that an entry hides is `null` |
| `saysScaleFault` | whether visible words say that the scale, or one of its ends, cannot be used |
| `markSaid` | the name written for the mark for all, or `null` where it has none, and its value; `null` when no mark is written |
| `markAt` | the place of the line for all, or `null` when none is drawn |
| `markRows` | the records whose drawing area the line crosses; an empty list when none is drawn |
| `saysMarkOutside` | whether visible words say that the mark lies outside the scale |
| `saysMarkFault` | whether visible words say that the mark is not shown |
| `saysMarkNotDrawn` | whether visible words say that the mark, read and written with its value, is not drawn because no row can be drawn |
| `differSaid` | where visible words say that two things differ although they read the same: the record of a row, `mark` for the mark and an end, `ends` for the two ends; rows first, each once; an empty list when nothing of the kind is said |
| `clock` | the moment that the page's own clock gives after the last step, written as in the step |
| `toneSaid` | per row, the tone that words in the row give (the tone word, or the implementation's wording for it), or `null` |
| `looksToned` | per row, whether what a sighted reader gets of the row differs from what a second build of the case gives, in which no record is given a tone: in colour, shape, pattern, outline or a word |
| `toneSeen` | whether each mark with a tone shows a sighted reader a shape or a word for it, and two different tones do not share one |
| `tonesMarked` | per row, the `data-tone` of its mark and of the row, `null` where there is none |
| `sideways` | whether the part, or the page because of it, scrolls sideways |
| `wordsWhole` | whether every word of every row is shown whole: none cut off, shortened or covered |
| `wordsOver` | whether the words of each row stand above its drawing area and not beside it |
| `linkTargets` | per row that has a link, the full address that a press on it would follow. On the web it is read from the link's `href` and then pressed, as the Record Table's contract says of the same key |
| `linkNames` | per row that has a link, the visible words that the link covers |
| `originsShown` | per row, the origin (scheme, host and port) written beside its link, or `null` |
| `refusedSaid` | per row, whether visible words say that the link is not allowed |
| `rowPlaces` | the `data-record` of each row |
| `markPlaces` | the `data-record` of each record that has a mark |
| `piecesHeld` | the expected `data-piece` names that the part carries |
| `foreignPieces` | the `data-piece` names on the part that are neither in the list of RS-1 nor start with `x-` |
| `missingOn` | for each record with an `absence` piece, in the order of the records, the `data-missing` of that piece and of the row or mark that holds it |
| `before` | what was read at the `read` step: an object with one entry for each key named there |
| `focusOn` | where the focus is: the `data-record` of the record whose row has it, `part` when the part itself has it, or `other` |
| `focusName` | the name of what has the focus, or `null` when the part does not have it |
| `redraws` | how many times the part draws after the last `set`, counting every state that the page's script could see |

**Web only:** `noElement`, `rowPlaces`, `markPlaces`, `tonesMarked`, `piecesHeld`, `foreignPieces`, `missingOn`,
`linkTargets`, `sideways`. A case with a key that a driver on another platform cannot read is reported as incomplete,
with the name of each such key, and never as passed.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail every key of a line in the case of that line, and MUST
pass every case for which it has no line.

| Faulty sample | Case | Keys |
|---|---|---|
| gives the figure no name | `text/each-row-says-name-low-middle-and-high` | `figureName` |
| gives the figure no name | `text/a-hidden-caption-still-names-the-figure` | `figureName` |
| makes two figures of one | `text/each-row-says-name-low-middle-and-high` | `figures` |
| makes two figures of one | `text/without-a-label-the-rows-stay` | `figures` |
| shows a name that was to be hidden | `text/a-hidden-caption-still-names-the-figure` | `captionShown` |
| keeps the name from sight always | `text/each-row-says-name-low-middle-and-high` | `captionShown` |
| calls the values by its own words over the page's | `text/the-page-names-the-values` | `namedAs` |
| calls the values by its own words over the page's | `text/the-drawing-is-kept-from-assistive-technology` | `textRead` |
| calls the values by its own words over the page's | `text/host-text-is-never-markup` | `text` |
| calls the values by its own words over the page's | `narrow/whole-words-over-the-band` | `text` |
| leaves the middle out of the text | `text/each-row-says-name-low-middle-and-high` | `rows` `namedAs` `unitsSaid` |
| leaves the middle out of the text | `text/the-page-names-the-values` | `namedAs` `rows` |
| leaves the middle out of the text | `scale/a-value-outside-is-said-and-drawn-to-the-edge` | `rows` |
| leaves the middle out of the text | `scale/a-hidden-row-changes-nothing` | `rows` |
| leaves the middle out of the text | `scale/one-hidden-end-keeps-the-rest` | `rows` |
| leaves the middle out of the text | `band/a-low-above-its-high-is-not-turned-round` | `rows` |
| leaves the middle out of the text | `missing/neither-end` | `rows` |
| leaves the middle out of the text | `missing/no-middle` | `rows` `whyNot` |
| leaves the middle out of the text | `missing/three-entries-for-one-row` | `rows` |
| leaves out the unit | `text/each-row-says-name-low-middle-and-high` | `unitsSaid` |
| writes durations as seconds | `text/durations` | `rows` `endsSaid` |
| writes durations as seconds | `text/a-duration-below-zero-is-unreadable` | `rows` |
| writes durations as seconds | `text/values-of-a-row-that-differ-are-written-finer` | `rows` `endsSaid` |
| writes durations as seconds | `text/ends-that-differ-are-written-finer` | `rows` `endsSaid` |
| writes durations as seconds | `text/a-value-past-an-end-is-written-finer` | `rows` `endsSaid` |
| writes durations as seconds | `text/a-value-past-the-start-is-written-finer` | `rows` `endsSaid` |
| writes durations as seconds | `text/a-value-past-the-mark-is-written-finer` | `rows` `markSaid` |
| writes durations as seconds | `text/a-mark-past-an-end-is-written-finer` | `rows` `endsSaid` `markSaid` |
| writes durations as seconds | `text/finer-again-until-they-differ` | `rows` `endsSaid` |
| writes durations as seconds | `text/closer-than-the-finest-step-is-said-in-words` | `rows` `endsSaid` `differSaid` |
| writes durations as seconds | `text/equal-values-stay-short` | `rows` `endsSaid` `markSaid` |
| writes durations as seconds | `text/a-hidden-value-makes-nothing-finer` | `rows` `endsSaid` |
| writes durations as seconds | `log/durations-write-the-round-values` | `rows` |
| writes a date in the zone of the reader | `text/a-date-is-the-same-day-everywhere` | `rows` `endsSaid` |
| writes times in the zone of the reader | `text/times-in-the-zone-of-the-part` | `rows` `endsSaid` |
| writes times in the zone of the reader | `text/a-time-in-an-hour-that-comes-twice-has-its-offset` | `rows` `endsSaid` |
| says nothing of a zone name it does not know | `text/an-unknown-zone-name-is-said` | `saysUnknownZone` |
| does not say whose zone the times are in | `text/an-unknown-zone-name-is-said` | `saysReaderZone` |
| says the times are the reader's in every zone | `text/times-in-the-zone-of-the-part` | `saysReaderZone` |
| says no empty text | `text/no-record-says-the-empty-text` | `text` |
| draws a scale with nothing on it | `text/no-record-says-the-empty-text` | `drawing` |
| leaves out the notes | `text/notes-and-partial-counts-stand-in-the-row` | `rowNotes` |
| leaves out the notes | `text/host-text-is-never-markup` | `text` |
| reads the drawing to assistive technology | `text/the-drawing-is-kept-from-assistive-technology` | `drawingHidden` |
| hides the rows from assistive technology | `text/the-drawing-is-kept-from-assistive-technology` | `textRead` |
| reads host text as markup | `text/host-text-is-never-markup` | `noElement` `text` |
| takes what it cannot read for zero | `text/what-cannot-be-read-is-said` | `rows` `points` `openEnds` `endsSaid` |
| takes what it cannot read for zero | `text/a-date-that-does-not-exist-is-unreadable` | `rows` `endsSaid` |
| takes what it cannot read for zero | `text/a-duration-below-zero-is-unreadable` | `rows` `whyNot` `points` `drawn` |
| takes what it cannot read for zero | `text/a-time-without-an-offset-is-unreadable` | `rows` `whyNot` |
| calls an unreadable value missing | `text/what-cannot-be-read-is-said` | `whyNot` |
| calls an unreadable value missing | `text/a-date-that-does-not-exist-is-unreadable` | `whyNot` |
| calls an unreadable value missing | `text/a-duration-below-zero-is-unreadable` | `whyNot` |
| calls an unreadable value missing | `text/a-time-without-an-offset-is-unreadable` | `whyNot` |
| takes a duration below zero | `text/a-duration-below-zero-is-unreadable` | `rows` `whyNot` `points` `drawn` |
| rolls a date that does not exist over | `text/a-date-that-does-not-exist-is-unreadable` | `rows` `whyNot` |
| begins the scale at zero | `text/durations` | `endsSaid` |
| begins the scale at zero | `text/what-cannot-be-read-is-said` | `points` `endsSaid` |
| begins the scale at zero | `text/a-duration-below-zero-is-unreadable` | `points` `drawn` |
| begins the scale at zero | `text/values-of-a-row-that-differ-are-written-finer` | `endsSaid` |
| begins the scale at zero | `text/ends-that-differ-are-written-finer` | `rows` `endsSaid` |
| begins the scale at zero | `text/a-value-past-an-end-is-written-finer` | `endsSaid` |
| begins the scale at zero | `text/a-mark-past-an-end-is-written-finer` | `endsSaid` |
| begins the scale at zero | `text/finer-again-until-they-differ` | `endsSaid` |
| begins the scale at zero | `text/closer-than-the-finest-step-is-said-in-words` | `endsSaid` `differSaid` |
| begins the scale at zero | `text/numbers-that-differ-get-more-digits` | `endsSaid` |
| begins the scale at zero | `text/equal-values-stay-short` | `endsSaid` |
| begins the scale at zero | `text/a-hidden-value-makes-nothing-finer` | `endsSaid` |
| begins the scale at zero | `scale/the-ends-come-from-the-values` | `endsSaid` `drawn` |
| begins the scale at zero | `scale/max-alone` | `endsSaid` `drawn` |
| begins the scale at zero | `scale/all-in-one-point` | `points` `endsSaid` |
| begins the scale at zero | `scale/middles-count-for-the-ends` | `endsSaid` `drawn` |
| begins the scale at zero | `scale/an-end-it-cannot-read-is-said` | `endsSaid` |
| begins the scale at zero | `scale/an-unknown-kind-is-a-number` | `drawn` |
| begins the scale at zero | `scale/a-hidden-row-changes-nothing` | `endsSaid` `drawn` |
| begins the scale at zero | `scale/one-hidden-end-keeps-the-rest` | `drawn` `points` `middles` `endsSaid` |
| begins the scale at zero | `band/a-low-equal-to-its-high-is-seen` | `points` `drawn` |
| begins the scale at zero | `band/a-low-above-its-high-is-not-turned-round` | `drawn` `middles` `endsSaid` |
| begins the scale at zero | `band/a-middle-outside-is-said-and-drawn-where-it-is` | `drawn` `middles` |
| begins the scale at zero | `missing/no-low` | `drawn` `endsSaid` |
| begins the scale at zero | `missing/no-high` | `points` `drawn` `endsSaid` |
| begins the scale at zero | `missing/neither-end` | `drawn` `middles` `endsSaid` |
| begins the scale at zero | `missing/no-middle` | `drawn` |
| begins the scale at zero | `missing/an-open-end-says-why-in-the-words-of-the-page` | `points` |
| begins the scale at zero | `missing/three-entries-for-one-row` | `drawn` |
| begins the scale at zero | `missing/one-hidden-entry-hides-the-row` | `drawn` `endsSaid` |
| begins the scale at zero | `missing/a-row-with-no-range-on-purpose` | `drawn` |
| begins the scale at zero | `mark/a-number` | `markAt` |
| begins the scale at zero | `mark/outside-is-said-and-not-drawn` | `endsSaid` `drawn` |
| begins the scale at zero | `mark/without-a-name` | `markAt` |
| begins the scale at zero | `mark/now-is-no-number` | `endsSaid` |
| begins the scale at zero | `redraw/keys-keep-the-focus-on-the-record` | `before` `drawn` |
| begins the scale at zero | `redraw/a-value-that-becomes-hidden-leaves` | `before` `drawn` `endsSaid` |
| gives each row a scale of its own | `text/what-cannot-be-read-is-said` | `points` |
| gives each row a scale of its own | `text/a-time-in-an-hour-that-comes-twice-has-its-offset` | `drawn` `points` |
| gives each row a scale of its own | `scale/the-ends-come-from-the-values` | `drawn` |
| gives each row a scale of its own | `scale/min-and-max-set-it` | `drawn` |
| gives each row a scale of its own | `scale/min-alone` | `drawn` |
| gives each row a scale of its own | `scale/max-alone` | `drawn` |
| gives each row a scale of its own | `scale/max-now-puts-today-at-the-edge` | `drawn` |
| gives each row a scale of its own | `scale/min-now` | `drawn` |
| gives each row a scale of its own | `scale/a-value-outside-is-said-and-drawn-to-the-edge` | `middles` |
| gives each row a scale of its own | `scale/a-range-wholly-outside-and-one-at-the-ends` | `points` `drawn` `cutEnds` |
| gives each row a scale of its own | `scale/an-unknown-scale-word-is-even` | `drawn` |
| gives each row a scale of its own | `scale/one-hidden-end-keeps-the-rest` | `points` `middles` |
| gives each row a scale of its own | `log/ten-times-as-large-stands-the-same-step-further` | `drawn` |
| gives each row a scale of its own | `log/durations-write-the-round-values` | `drawn` |
| gives each row a scale of its own | `log/dates-have-no-such-scale` | `drawn` |
| gives each row a scale of its own | `band/a-middle-outside-is-said-and-drawn-where-it-is` | `drawn` `middles` |
| gives each row a scale of its own | `missing/no-low` | `points` `drawn` |
| gives each row a scale of its own | `missing/no-high` | `points` |
| gives each row a scale of its own | `missing/an-open-end-says-why-in-the-words-of-the-page` | `points` |
| gives each row a scale of its own | `redraw/keys-keep-the-focus-on-the-record` | `before` `drawn` |
| gives each row a scale of its own | `redraw/a-value-that-becomes-hidden-leaves` | `before` |
| writes no ends | `text/durations` | `endsSaid` |
| writes no ends | `text/a-date-is-the-same-day-everywhere` | `endsSaid` |
| writes no ends | `text/times-in-the-zone-of-the-part` | `endsSaid` |
| writes no ends | `text/what-cannot-be-read-is-said` | `endsSaid` |
| writes no ends | `text/a-date-that-does-not-exist-is-unreadable` | `endsSaid` |
| writes no ends | `text/values-of-a-row-that-differ-are-written-finer` | `endsSaid` |
| writes no ends | `text/ends-that-differ-are-written-finer` | `endsSaid` |
| writes no ends | `text/a-value-past-an-end-is-written-finer` | `endsSaid` |
| writes no ends | `text/a-value-past-the-start-is-written-finer` | `endsSaid` |
| writes no ends | `text/a-mark-past-an-end-is-written-finer` | `endsSaid` |
| writes no ends | `text/finer-again-until-they-differ` | `endsSaid` |
| writes no ends | `text/closer-than-the-finest-step-is-said-in-words` | `endsSaid` |
| writes no ends | `text/numbers-that-differ-get-more-digits` | `endsSaid` |
| writes no ends | `text/times-that-differ-get-seconds` | `endsSaid` |
| writes no ends | `text/equal-values-stay-short` | `endsSaid` |
| writes no ends | `text/a-hidden-value-makes-nothing-finer` | `endsSaid` |
| writes no ends | `text/a-time-in-an-hour-that-comes-twice-has-its-offset` | `endsSaid` |
| writes no ends | `scale/the-ends-come-from-the-values` | `endsSaid` |
| writes no ends | `scale/min-and-max-set-it` | `endsSaid` |
| writes no ends | `scale/min-alone` | `endsSaid` |
| writes no ends | `scale/max-alone` | `endsSaid` |
| writes no ends | `scale/max-now-puts-today-at-the-edge` | `endsSaid` |
| writes no ends | `scale/min-now` | `endsSaid` |
| writes no ends | `scale/a-value-outside-is-said-and-drawn-to-the-edge` | `endsSaid` |
| writes no ends | `scale/all-in-one-point` | `endsSaid` |
| writes no ends | `scale/middles-count-for-the-ends` | `endsSaid` |
| writes no ends | `scale/an-end-it-cannot-read-is-said` | `endsSaid` |
| writes no ends | `scale/a-hidden-row-changes-nothing` | `endsSaid` |
| writes no ends | `scale/one-hidden-end-keeps-the-rest` | `endsSaid` |
| writes no ends | `log/ten-times-as-large-stands-the-same-step-further` | `endsSaid` |
| writes no ends | `log/zero-and-below-are-said-and-not-drawn` | `endsSaid` |
| writes no ends | `log/an-end-at-zero-cannot-be-used` | `endsSaid` |
| writes no ends | `band/a-low-above-its-high-is-not-turned-round` | `endsSaid` |
| writes no ends | `missing/no-low` | `endsSaid` |
| writes no ends | `missing/no-high` | `endsSaid` |
| writes no ends | `missing/neither-end` | `endsSaid` |
| writes no ends | `missing/one-hidden-entry-hides-the-row` | `endsSaid` |
| writes no ends | `mark/outside-is-said-and-not-drawn` | `endsSaid` |
| writes no ends | `mark/now-is-no-number` | `endsSaid` |
| writes no ends | `redraw/a-value-that-becomes-hidden-leaves` | `before` `endsSaid` |
| ignores min | `text/a-value-past-the-start-is-written-finer` | `rows` `endsSaid` `outsideSaid` |
| ignores min | `scale/min-and-max-set-it` | `endsSaid` `drawn` |
| ignores min | `scale/min-alone` | `endsSaid` `drawn` |
| ignores min | `scale/min-now` | `endsSaid` `drawn` |
| ignores min | `scale/a-value-outside-is-said-and-drawn-to-the-edge` | `endsSaid` `middles` `cutEnds` `outsideSaid` |
| ignores min | `scale/a-range-wholly-outside-and-one-at-the-ends` | `points` `drawn` `cutEnds` `outsideSaid` |
| ignores min | `scale/min-above-max` | `saysScaleFault` `drawing` `endsSaid` |
| ignores min | `scale/min-equal-to-max` | `saysScaleFault` `drawing` |
| ignores min | `scale/one-end-beyond-every-value` | `saysScaleFault` `drawing` |
| ignores max | `text/a-value-past-an-end-is-written-finer` | `rows` `endsSaid` `outsideSaid` |
| ignores max | `text/a-mark-past-an-end-is-written-finer` | `rows` `endsSaid` `markSaid` |
| ignores max | `scale/min-and-max-set-it` | `endsSaid` `drawn` |
| ignores max | `scale/max-alone` | `endsSaid` `drawn` |
| ignores max | `scale/max-now-puts-today-at-the-edge` | `endsSaid` `drawn` `markAt` `saysMarkOutside` |
| ignores max | `scale/a-value-outside-is-said-and-drawn-to-the-edge` | `endsSaid` `middles` `cutEnds` `outsideSaid` |
| ignores max | `scale/min-above-max` | `saysScaleFault` `drawing` `endsSaid` |
| ignores max | `scale/min-equal-to-max` | `saysScaleFault` `drawing` |
| cannot read now as an end | `scale/max-now-puts-today-at-the-edge` | `endsSaid` `drawn` `markAt` `saysMarkOutside` `saysScaleFault` |
| cannot read now as an end | `scale/min-now` | `endsSaid` `drawn` `saysScaleFault` |
| stretches the scale past a given end | `text/a-value-past-an-end-is-written-finer` | `rows` `endsSaid` `outsideSaid` |
| stretches the scale past a given end | `text/a-value-past-the-start-is-written-finer` | `rows` `endsSaid` `outsideSaid` |
| stretches the scale past a given end | `scale/a-value-outside-is-said-and-drawn-to-the-edge` | `endsSaid` `middles` `cutEnds` `outsideSaid` |
| stretches the scale past a given end | `scale/a-range-wholly-outside-and-one-at-the-ends` | `points` `drawn` `cutEnds` `outsideSaid` |
| stretches the scale past a given end | `scale/min-above-max` | `saysScaleFault` `drawing` `endsSaid` |
| stretches the scale past a given end | `scale/min-equal-to-max` | `saysScaleFault` `drawing` |
| stretches the scale past a given end | `scale/one-end-beyond-every-value` | `saysScaleFault` `drawing` |
| says nothing of a value outside | `text/a-value-past-an-end-is-written-finer` | `outsideSaid` |
| says nothing of a value outside | `text/a-value-past-the-start-is-written-finer` | `outsideSaid` |
| says nothing of a value outside | `scale/a-value-outside-is-said-and-drawn-to-the-edge` | `outsideSaid` |
| says nothing of a value outside | `scale/a-range-wholly-outside-and-one-at-the-ends` | `outsideSaid` |
| draws no sign at the edge | `scale/a-value-outside-is-said-and-drawn-to-the-edge` | `cutEnds` |
| draws no sign at the edge | `scale/a-range-wholly-outside-and-one-at-the-ends` | `cutEnds` |
| leaves out a row with a value outside | `text/a-value-past-an-end-is-written-finer` | `rows` `endsSaid` |
| leaves out a row with a value outside | `text/a-value-past-the-start-is-written-finer` | `rows` `endsSaid` |
| leaves out a row with a value outside | `scale/a-value-outside-is-said-and-drawn-to-the-edge` | `endsSaid` `drawn` `middles` `cutEnds` |
| leaves out a row with a value outside | `scale/a-range-wholly-outside-and-one-at-the-ends` | `points` `cutEnds` |
| leaves out a row with a value outside | `log/zero-and-below-are-said-and-not-drawn` | `points` `openEnds` |
| takes a value at an end for outside | `text/a-value-past-an-end-is-written-finer` | `outsideSaid` |
| takes a value at an end for outside | `text/a-value-past-the-start-is-written-finer` | `outsideSaid` |
| takes a value at an end for outside | `scale/the-ends-come-from-the-values` | `cutEnds` |
| takes a value at an end for outside | `scale/a-range-wholly-outside-and-one-at-the-ends` | `cutEnds` `outsideSaid` |
| puts a lone point at the start | `scale/all-in-one-point` | `points` |
| writes both ends of one point | `text/equal-values-stay-short` | `endsSaid` |
| writes both ends of one point | `scale/all-in-one-point` | `endsSaid` |
| leaves middles out of the scale | `scale/middles-count-for-the-ends` | `endsSaid` `drawn` |
| leaves middles out of the scale | `band/a-middle-outside-is-said-and-drawn-where-it-is` | `drawn` `middles` |
| turns a backwards scale round | `scale/min-above-max` | `saysScaleFault` `drawing` `endsSaid` |
| turns a backwards scale round | `scale/min-equal-to-max` | `saysScaleFault` `drawing` |
| turns a backwards scale round | `scale/one-end-beyond-every-value` | `saysScaleFault` `drawing` |
| leaves a backwards scale without a word | `scale/min-above-max` | `saysScaleFault` |
| leaves a backwards scale without a word | `scale/min-equal-to-max` | `saysScaleFault` |
| leaves a backwards scale without a word | `scale/one-end-beyond-every-value` | `saysScaleFault` |
| takes an end it cannot read without a word | `scale/an-end-it-cannot-read-is-said` | `saysScaleFault` |
| takes an end it cannot read without a word | `log/an-end-at-zero-cannot-be-used` | `saysScaleFault` |
| takes an end it cannot read without a word | `mark/now-is-no-number` | `saysScaleFault` |
| draws an unknown scale word as log | `scale/an-unknown-scale-word-is-even` | `drawn` `unevenSaid` |
| draws nothing for an unknown kind | `scale/an-unknown-kind-is-a-number` | `drawn` `drawing` |
| counts a hidden value in the scale | `scale/a-hidden-row-changes-nothing` | `endsSaid` `drawn` `scaleKept` |
| counts a hidden value in the scale | `scale/one-hidden-end-keeps-the-rest` | `drawn` `points` `middles` `endsSaid` `scaleKept` |
| counts a hidden value in the scale | `missing/one-hidden-entry-hides-the-row` | `scaleKept` `drawn` `endsSaid` |
| counts a hidden value in the scale | `redraw/a-value-that-becomes-hidden-leaves` | `drawn` `endsSaid` |
| keeps a hidden value in a tooltip | `scale/a-hidden-row-changes-nothing` | `nowhere` |
| keeps a hidden value in a tooltip | `scale/one-hidden-end-keeps-the-rest` | `nowhere` |
| keeps a hidden value in a tooltip | `missing/one-hidden-entry-hides-the-row` | `nowhere` |
| keeps a hidden value in a tooltip | `missing/a-hidden-entry-says-no-words-of-the-page` | `nowhere` |
| keeps a hidden value in a tooltip | `links/a-hidden-name-has-no-link` | `nowhere` |
| keeps a hidden value in a tooltip | `redraw/a-value-that-becomes-hidden-leaves` | `nowhere` |
| draws a log scale evenly | `log/ten-times-as-large-stands-the-same-step-further` | `drawn` `ticksAt` `unevenSaid` |
| draws a log scale evenly | `log/durations-write-the-round-values` | `drawn` `ticksAt` `unevenSaid` |
| draws a log scale evenly | `log/zero-and-below-are-said-and-not-drawn` | `points` |
| does not say that the scale is not even | `log/ten-times-as-large-stands-the-same-step-further` | `unevenSaid` |
| does not say that the scale is not even | `log/durations-write-the-round-values` | `unevenSaid` |
| says in every row that the scale is not even | `log/ten-times-as-large-stands-the-same-step-further` | `unevenSaid` |
| says in every row that the scale is not even | `log/durations-write-the-round-values` | `unevenSaid` |
| writes no round values | `log/ten-times-as-large-stands-the-same-step-further` | `ticksAt` |
| writes no round values | `log/durations-write-the-round-values` | `ticksAt` |
| draws zero at the start of a log scale | `log/zero-and-below-are-said-and-not-drawn` | `points` `openEnds` `drawn` `endsSaid` |
| says nothing of a value it cannot draw | `log/zero-and-below-are-said-and-not-drawn` | `notDrawnSaid` |
| takes an end of zero on a log scale | `log/an-end-at-zero-cannot-be-used` | `saysScaleFault` `endsSaid` `drawn` |
| draws dates on a log scale | `log/dates-have-no-such-scale` | `unevenSaid` |
| lets a range of one point vanish | `text/a-time-in-an-hour-that-comes-twice-has-its-offset` | `points` |
| lets a range of one point vanish | `scale/all-in-one-point` | `points` `marksSeen` |
| lets a range of one point vanish | `band/a-low-equal-to-its-high-is-seen` | `points` `marksSeen` |
| turns a low above its high round | `band/a-low-above-its-high-is-not-turned-round` | `rows` `whyNot` `drawn` `middles` `endsSaid` |
| draws the middle in the shape of the band | `band/the-middle-differs-by-shape` | `middleByShape` |
| says nothing of a middle outside | `scale/middles-count-for-the-ends` | `middleOutsideSaid` |
| says nothing of a middle outside | `band/a-middle-outside-is-said-and-drawn-where-it-is` | `middleOutsideSaid` |
| moves a middle into its range | `scale/middles-count-for-the-ends` | `middles` |
| moves a middle into its range | `band/a-middle-outside-is-said-and-drawn-where-it-is` | `middles` |
| takes a missing end for zero | `text/a-shorter-list-is-missing` | `rows` `whyNot` `openEnds` |
| takes a missing end for zero | `missing/no-low` | `rows` `points` `openEnds` `drawn` `whyNot` `endsSaid` |
| takes a missing end for zero | `missing/no-high` | `rows` `points` `openEnds` `whyNot` |
| takes a missing end for zero | `missing/neither-end` | `rows` `points` `drawn` `middles` `markPlaces` `whyNot` `endsSaid` |
| takes a missing end for zero | `missing/an-open-end-says-why-in-the-words-of-the-page` | `rows` `absenceTexts` `openEnds` `points` `whyNot` |
| takes a missing end for zero | `missing/three-entries-for-one-row` | `rows` `whyNot` `absenceTexts` `drawn` |
| takes a missing end for zero | `missing/a-row-with-no-range-on-purpose` | `rows` `absenceTexts` `whyNot` `drawn` `points` `markPlaces` |
| takes a missing end for zero | `mark/a-number` | `markAt` |
| takes a missing end for zero | `mark/no-row-to-draw-between-given-ends` | `saysMarkNotDrawn` `markAt` `markRows` `drawing` |
| takes a missing end for zero | `mark/no-row-to-draw-and-no-end-given` | `saysMarkNotDrawn` `drawing` |
| takes a missing end for zero | `tones/a-row-with-a-missing-or-unreadable-value-keeps-its-tone` | `tonesMarked` |
| draws a missing end to the edge | `text/what-cannot-be-read-is-said` | `points` `openEnds` |
| draws a missing end to the edge | `text/a-duration-below-zero-is-unreadable` | `points` `drawn` |
| draws a missing end to the edge | `text/a-shorter-list-is-missing` | `openEnds` |
| draws a missing end to the edge | `scale/one-hidden-end-keeps-the-rest` | `drawn` `points` `openEnds` |
| draws a missing end to the edge | `log/zero-and-below-are-said-and-not-drawn` | `points` `openEnds` `drawn` |
| draws a missing end to the edge | `missing/no-low` | `points` `openEnds` `drawn` |
| draws a missing end to the edge | `missing/no-high` | `points` `openEnds` `drawn` |
| draws a missing end to the edge | `missing/an-open-end-says-why-in-the-words-of-the-page` | `openEnds` `points` |
| draws no open end | `text/what-cannot-be-read-is-said` | `openEnds` |
| draws no open end | `text/a-shorter-list-is-missing` | `openEnds` |
| draws no open end | `scale/one-hidden-end-keeps-the-rest` | `openEnds` |
| draws no open end | `log/zero-and-below-are-said-and-not-drawn` | `openEnds` |
| draws no open end | `missing/no-low` | `openEnds` |
| draws no open end | `missing/no-high` | `openEnds` |
| draws no open end | `missing/an-open-end-says-why-in-the-words-of-the-page` | `openEnds` |
| draws a middle with neither end | `band/a-low-above-its-high-is-not-turned-round` | `drawn` `middles` `endsSaid` |
| draws a middle with neither end | `missing/neither-end` | `middles` `markPlaces` |
| drops a row with one end | `text/what-cannot-be-read-is-said` | `points` `openEnds` `endsSaid` |
| drops a row with one end | `text/a-date-that-does-not-exist-is-unreadable` | `endsSaid` |
| drops a row with one end | `text/a-duration-below-zero-is-unreadable` | `points` |
| drops a row with one end | `text/a-shorter-list-is-missing` | `openEnds` |
| drops a row with one end | `text/a-hidden-value-makes-nothing-finer` | `endsSaid` |
| drops a row with one end | `scale/one-hidden-end-keeps-the-rest` | `points` `openEnds` `middles` |
| drops a row with one end | `log/zero-and-below-are-said-and-not-drawn` | `points` `openEnds` |
| drops a row with one end | `missing/no-low` | `points` `openEnds` `drawn` `endsSaid` |
| drops a row with one end | `missing/no-high` | `points` `openEnds` |
| drops a row with one end | `missing/an-open-end-says-why-in-the-words-of-the-page` | `openEnds` `points` |
| drops a row with one end | `tones/a-row-with-a-missing-or-unreadable-value-keeps-its-tone` | `tonesMarked` |
| leaves out the page's words | `missing/an-open-end-says-why-in-the-words-of-the-page` | `absenceTexts` |
| leaves out the page's words | `missing/three-entries-for-one-row` | `absenceTexts` |
| leaves out the page's words | `missing/a-row-with-no-range-on-purpose` | `absenceTexts` |
| says the page's words beside a hidden entry | `missing/three-entries-for-one-row` | `absenceTexts` `nowhere` |
| says the page's words beside a hidden entry | `missing/a-hidden-entry-says-no-words-of-the-page` | `absenceTexts` `nowhere` |
| reads only a list of absences | `scale/a-hidden-row-changes-nothing` | `endsSaid` `drawn` `scaleKept` `rows` `nowhere` |
| reads only a list of absences | `missing/one-hidden-entry-hides-the-row` | `rows` `whyNot` `nowhere` `scaleKept` `drawn` `endsSaid` |
| reads only a list of absences | `missing/a-hidden-entry-says-no-words-of-the-page` | `nowhere` `whyNot` `rows` |
| reads only a list of absences | `missing/a-row-with-no-range-on-purpose` | `rows` `absenceTexts` `whyNot` |
| reads only a list of absences | `links/a-hidden-row-has-no-link` | `rows` |
| reads only a list of absences | `names/what-is-drawn-carries-its-name` | `missingOn` `markPlaces` |
| reads only a list of absences | `redraw/a-value-that-becomes-hidden-leaves` | `rows` `drawn` `endsSaid` `nowhere` |
| reads only one spelling of hidden | `text/a-hidden-value-makes-nothing-finer` | `rows` `endsSaid` |
| reads only one spelling of hidden | `scale/one-hidden-end-keeps-the-rest` | `rows` `drawn` `points` `openEnds` `middles` `endsSaid` `scaleKept` `whyNot` `covered` `nowhere` |
| reads only one spelling of hidden | `missing/one-hidden-entry-hides-the-row` | `rows` `whyNot` `covered` `nowhere` `scaleKept` `drawn` `endsSaid` |
| reads only one spelling of hidden | `tones/a-hidden-row-has-no-tone` | `toneSaid` `tonesMarked` `noText` |
| reads only one spelling of hidden | `tones/a-row-with-a-hidden-value-has-no-tone` | `toneSaid` `tonesMarked` `noText` |
| reads only one spelling of hidden | `tones/a-row-hidden-value-by-value-has-no-tone-and-no-link` | `toneSaid` `tonesMarked` `linkTargets` `nowhere` |
| reads only one spelling of hidden | `links/a-hidden-name-has-no-link` | `rows` `linkTargets` `nowhere` `nameReasons` |
| reads only one spelling of hidden | `links/a-hidden-row-has-no-link` | `rows` `linkTargets` `nowhere` |
| reads only one spelling of hidden | `names/what-is-drawn-carries-its-name` | `missingOn` `markPlaces` |
| reads only one spelling of hidden | `redraw/a-value-that-becomes-hidden-leaves` | `rows` `drawn` `endsSaid` `nowhere` |
| says one entry once for each value | `scale/a-hidden-row-changes-nothing` | `rows` |
| says one entry once for each value | `missing/one-hidden-entry-hides-the-row` | `rows` `whyNot` |
| says one entry once for each value | `missing/a-hidden-entry-says-no-words-of-the-page` | `whyNot` `rows` |
| says one entry once for each value | `missing/a-row-with-no-range-on-purpose` | `rows` `absenceTexts` `whyNot` |
| says one entry once for each value | `links/a-hidden-row-has-no-link` | `rows` |
| says one entry once for each value | `redraw/a-value-that-becomes-hidden-leaves` | `rows` |
| hides the whole row for one hidden end | `text/a-hidden-value-makes-nothing-finer` | `rows` `endsSaid` |
| hides the whole row for one hidden end | `scale/one-hidden-end-keeps-the-rest` | `rows` `points` `openEnds` `middles` `whyNot` `linkTargets` |
| hides the whole row for one hidden end | `missing/three-entries-for-one-row` | `rows` `whyNot` `absenceTexts` |
| drops the partial count | `text/notes-and-partial-counts-stand-in-the-row` | `covered` |
| writes the count of a hidden row | `scale/one-hidden-end-keeps-the-rest` | `covered` `nowhere` |
| writes the count of a hidden row | `missing/one-hidden-entry-hides-the-row` | `covered` `nowhere` |
| shows a count when nothing is missing | `text/notes-and-partial-counts-stand-in-the-row` | `covered` |
| stretches the scale to the mark | `mark/outside-is-said-and-not-drawn` | `saysMarkOutside` `markAt` `endsSaid` `drawn` |
| draws a mark outside at the edge | `mark/outside-is-said-and-not-drawn` | `markAt` |
| says nothing of a mark outside | `text/a-mark-past-an-end-is-written-finer` | `saysMarkOutside` |
| says nothing of a mark outside | `mark/outside-is-said-and-not-drawn` | `saysMarkOutside` |
| takes a mark at an end for outside | `scale/max-now-puts-today-at-the-edge` | `markAt` `saysMarkOutside` |
| takes a mark at an end for outside | `mark/at-the-end-of-the-scale` | `markAt` `saysMarkOutside` |
| writes the mark without its name | `scale/max-now-puts-today-at-the-edge` | `markSaid` |
| writes the mark without its name | `mark/a-number` | `markSaid` |
| writes the mark without its name | `mark/a-date` | `markSaid` |
| writes the mark without its name | `mark/today-is-the-day-of-the-zone` | `markSaid` |
| writes the mark without its name | `mark/now-in-times` | `markSaid` |
| writes the mark without its name | `mark/outside-is-said-and-not-drawn` | `markSaid` |
| writes the mark without its name | `mark/today-does-not-move-by-itself` | `before` `markSaid` |
| writes the mark without its name | `mark/no-row-to-draw-between-given-ends` | `markSaid` |
| draws the line only through rows with a band | `mark/a-number` | `markRows` |
| takes today in the zone of the reader | `mark/today-is-the-day-of-the-zone` | `markSaid` `markAt` |
| drops a mark it cannot read without a word | `mark/a-mark-it-cannot-read` | `saysMarkFault` |
| drops a mark it cannot read without a word | `mark/now-is-no-number` | `saysMarkFault` |
| moves the mark with the clock | `mark/today-does-not-move-by-itself` | `markSaid` `markAt` |
| holds the page's clock still | `mark/today-does-not-move-by-itself` | `clock` |
| gives a row a tone for the mark | `mark/a-number` | `toneSaid` `tonesMarked` |
| shows a tone by colour alone | `tones/a-tone-is-said-and-seen` | `toneSeen` |
| says no tone | `tones/a-tone-is-said-and-seen` | `toneSaid` |
| says no tone | `tones/a-hidden-row-has-no-tone` | `toneSaid` |
| says no tone | `tones/a-row-with-a-hidden-value-has-no-tone` | `toneSaid` |
| says no tone | `tones/a-row-with-a-missing-or-unreadable-value-keeps-its-tone` | `toneSaid` |
| says no tone | `tones/a-row-hidden-value-by-value-has-no-tone-and-no-link` | `toneSaid` |
| keeps an unknown tone word | `tones/an-unknown-tone-word-adds-nothing` | `toneSaid` `tonesMarked` `noText` |
| scrolls sideways in a narrow box | `narrow/whole-words-over-the-band` | `sideways` |
| cuts long words short | `narrow/whole-words-over-the-band` | `wordsWhole` |
| keeps the words beside the band | `narrow/whole-words-over-the-band` | `wordsOver` |
| links the values too | `links/the-name-carries-the-link` | `linkNames` |
| writes no origin | `links/the-name-carries-the-link` | `originsShown` |
| follows any address | `links/a-refused-link-keeps-its-name-and-says-so` | `linkTargets` `refusedSaid` `linkNames` |
| says nothing of a refused link | `links/a-refused-link-keeps-its-name-and-says-so` | `refusedSaid` |
| links a hidden name | `links/a-hidden-name-has-no-link` | `linkTargets` `nowhere` |
| links a hidden row | `tones/a-row-hidden-value-by-value-has-no-tone-and-no-link` | `linkTargets` `nowhere` |
| links a hidden row | `links/a-hidden-row-has-no-link` | `linkTargets` `nowhere` |
| drops the link of a row with a hidden end | `scale/one-hidden-end-keeps-the-rest` | `linkTargets` |
| finds the focused record by its place | `redraw/keys-keep-the-focus-on-the-record` | `focusOn` |
| finds the focused record by its place | `redraw/a-record-that-is-gone-leaves-the-focus-on-the-part` | `focusOn` `focusName` |
| leaves the focus on the page | `redraw/keys-keep-the-focus-on-the-record` | `focusOn` |
| leaves the focus on the page | `redraw/a-record-that-is-gone-leaves-the-focus-on-the-part` | `focusOn` `focusName` |
| draws once for each list | `redraw/keys-keep-the-focus-on-the-record` | `redraws` |
| draws once for each list | `redraw/changes-in-one-turn-are-one-redraw` | `redraws` |
| does not draw again | `redraw/keys-keep-the-focus-on-the-record` | `rows` `drawn` `redraws` |
| does not draw again | `redraw/a-record-that-is-gone-leaves-the-focus-on-the-part` | `rows` |
| does not draw again | `redraw/changes-in-one-turn-are-one-redraw` | `rows` `redraws` |
| does not draw again | `redraw/a-value-that-becomes-hidden-leaves` | `rows` `drawn` `endsSaid` `nowhere` |
| draws only after a change | `text/each-row-says-name-low-middle-and-high` | `rows` `namedAs` `unitsSaid` `rowNotes` |
| draws only after a change | `text/the-page-names-the-values` | `namedAs` `rows` |
| draws only after a change | `text/durations` | `rows` `namedAs` `endsSaid` |
| draws only after a change | `text/a-date-is-the-same-day-everywhere` | `rows` `endsSaid` |
| draws only after a change | `text/times-in-the-zone-of-the-part` | `rows` `endsSaid` |
| draws only after a change | `text/an-unknown-zone-name-is-said` | `rows` |
| draws only after a change | `text/without-a-label-the-rows-stay` | `rows` `drawing` |
| draws only after a change | `text/notes-and-partial-counts-stand-in-the-row` | `rowNotes` `covered` |
| draws only after a change | `text/the-drawing-is-kept-from-assistive-technology` | `textRead` `drawing` |
| draws only after a change | `text/host-text-is-never-markup` | `text` |
| draws only after a change | `text/what-cannot-be-read-is-said` | `rows` `whyNot` `points` `openEnds` `endsSaid` |
| draws only after a change | `text/a-date-that-does-not-exist-is-unreadable` | `rows` `whyNot` `endsSaid` |
| draws only after a change | `text/a-duration-below-zero-is-unreadable` | `rows` `whyNot` `points` `drawn` |
| draws only after a change | `text/a-time-without-an-offset-is-unreadable` | `rows` `whyNot` |
| draws only after a change | `text/a-shorter-list-is-missing` | `rows` `whyNot` `openEnds` |
| draws only after a change | `text/values-of-a-row-that-differ-are-written-finer` | `rows` `endsSaid` |
| draws only after a change | `text/ends-that-differ-are-written-finer` | `rows` `endsSaid` |
| draws only after a change | `text/a-value-past-an-end-is-written-finer` | `rows` `endsSaid` `outsideSaid` |
| draws only after a change | `text/a-value-past-the-start-is-written-finer` | `rows` `endsSaid` `outsideSaid` |
| draws only after a change | `text/a-value-past-the-mark-is-written-finer` | `rows` `markSaid` |
| draws only after a change | `text/a-mark-past-an-end-is-written-finer` | `rows` `endsSaid` `markSaid` `saysMarkOutside` |
| draws only after a change | `text/finer-again-until-they-differ` | `rows` `endsSaid` |
| draws only after a change | `text/closer-than-the-finest-step-is-said-in-words` | `rows` `endsSaid` `differSaid` |
| draws only after a change | `text/numbers-that-differ-get-more-digits` | `rows` `endsSaid` |
| draws only after a change | `text/times-that-differ-get-seconds` | `rows` `endsSaid` |
| draws only after a change | `text/equal-values-stay-short` | `rows` `endsSaid` |
| draws only after a change | `text/a-hidden-value-makes-nothing-finer` | `rows` `endsSaid` |
| draws only after a change | `text/a-time-in-an-hour-that-comes-twice-has-its-offset` | `rows` `endsSaid` `drawn` `points` |
| draws only after a change | `scale/the-ends-come-from-the-values` | `endsSaid` `drawn` `rowPlaces` `markPlaces` |
| draws only after a change | `scale/min-and-max-set-it` | `endsSaid` `drawn` |
| draws only after a change | `scale/min-alone` | `endsSaid` `drawn` |
| draws only after a change | `scale/max-alone` | `endsSaid` `drawn` |
| draws only after a change | `scale/max-now-puts-today-at-the-edge` | `endsSaid` `drawn` `markAt` |
| draws only after a change | `scale/min-now` | `endsSaid` `drawn` |
| draws only after a change | `scale/a-value-outside-is-said-and-drawn-to-the-edge` | `endsSaid` `drawn` `middles` `cutEnds` `outsideSaid` `rows` |
| draws only after a change | `scale/a-range-wholly-outside-and-one-at-the-ends` | `points` `drawn` `cutEnds` `outsideSaid` |
| draws only after a change | `scale/all-in-one-point` | `points` `endsSaid` |
| draws only after a change | `scale/middles-count-for-the-ends` | `endsSaid` `drawn` `middles` `middleOutsideSaid` |
| draws only after a change | `scale/min-above-max` | `rows` |
| draws only after a change | `scale/one-end-beyond-every-value` | `saysScaleFault` `rows` |
| draws only after a change | `scale/an-end-it-cannot-read-is-said` | `drawing` `endsSaid` |
| draws only after a change | `scale/an-unknown-scale-word-is-even` | `drawn` |
| draws only after a change | `scale/an-unknown-kind-is-a-number` | `rows` `drawn` `drawing` |
| draws only after a change | `scale/a-hidden-row-changes-nothing` | `endsSaid` `drawn` `scaleKept` `rows` |
| draws only after a change | `scale/one-hidden-end-keeps-the-rest` | `rows` `drawn` `points` `openEnds` `middles` `endsSaid` `scaleKept` `whyNot` `covered` `linkTargets` |
| draws only after a change | `log/ten-times-as-large-stands-the-same-step-further` | `drawn` `endsSaid` `ticksAt` `unevenSaid` |
| draws only after a change | `log/durations-write-the-round-values` | `rows` `drawn` `ticksAt` `unevenSaid` |
| draws only after a change | `log/zero-and-below-are-said-and-not-drawn` | `points` `openEnds` `drawn` `endsSaid` `notDrawnSaid` `rows` |
| draws only after a change | `log/an-end-at-zero-cannot-be-used` | `endsSaid` `drawn` |
| draws only after a change | `log/dates-have-no-such-scale` | `drawn` `drawing` |
| draws only after a change | `band/a-low-equal-to-its-high-is-seen` | `points` `drawn` |
| draws only after a change | `band/a-low-above-its-high-is-not-turned-round` | `rows` `whyNot` `drawn` `middles` `endsSaid` |
| draws only after a change | `band/the-middle-differs-by-shape` | `middles` `drawn` `middleOutsideSaid` |
| draws only after a change | `band/a-middle-outside-is-said-and-drawn-where-it-is` | `drawn` `middles` `middleOutsideSaid` |
| draws only after a change | `missing/no-low` | `rows` `points` `openEnds` `drawn` `whyNot` `endsSaid` |
| draws only after a change | `missing/no-high` | `rows` `points` `openEnds` `drawn` `whyNot` `endsSaid` |
| draws only after a change | `missing/neither-end` | `rows` `drawn` `middles` `markPlaces` `whyNot` `endsSaid` |
| draws only after a change | `missing/no-middle` | `rows` `whyNot` `drawn` |
| draws only after a change | `missing/an-open-end-says-why-in-the-words-of-the-page` | `rows` `absenceTexts` `openEnds` `points` `whyNot` |
| draws only after a change | `missing/three-entries-for-one-row` | `rows` `whyNot` `absenceTexts` `drawn` |
| draws only after a change | `missing/one-hidden-entry-hides-the-row` | `rows` `whyNot` `covered` `scaleKept` `drawn` `endsSaid` |
| draws only after a change | `missing/a-hidden-entry-says-no-words-of-the-page` | `absenceTexts` `whyNot` `rows` |
| draws only after a change | `missing/a-row-with-no-range-on-purpose` | `rows` `absenceTexts` `whyNot` `drawn` `markPlaces` |
| draws only after a change | `mark/a-number` | `markAt` `markRows` `toneSaid` `tonesMarked` |
| draws only after a change | `mark/a-date` | `markAt` `markRows` |
| draws only after a change | `mark/today-is-the-day-of-the-zone` | `markAt` |
| draws only after a change | `mark/now-in-times` | `markAt` |
| draws only after a change | `mark/at-the-end-of-the-scale` | `markAt` |
| draws only after a change | `mark/outside-is-said-and-not-drawn` | `saysMarkOutside` `endsSaid` `drawn` |
| draws only after a change | `mark/without-a-name` | `markAt` |
| draws only after a change | `mark/a-mark-it-cannot-read` | `drawing` |
| draws only after a change | `mark/now-is-no-number` | `endsSaid` |
| draws only after a change | `mark/today-does-not-move-by-itself` | `before` |
| draws only after a change | `mark/no-row-to-draw-between-given-ends` | `saysMarkNotDrawn` |
| draws only after a change | `mark/no-row-to-draw-and-no-end-given` | `saysMarkNotDrawn` |
| draws only after a change | `tones/a-tone-is-said-and-seen` | `toneSaid` `tonesMarked` |
| draws only after a change | `tones/an-unknown-tone-word-adds-nothing` | `toneSaid` `tonesMarked` |
| draws only after a change | `tones/a-hidden-row-has-no-tone` | `toneSaid` `tonesMarked` |
| draws only after a change | `tones/a-row-with-a-hidden-value-has-no-tone` | `toneSaid` `tonesMarked` |
| draws only after a change | `tones/a-row-with-a-missing-or-unreadable-value-keeps-its-tone` | `toneSaid` `tonesMarked` |
| draws only after a change | `tones/a-row-hidden-value-by-value-has-no-tone-and-no-link` | `toneSaid` `tonesMarked` `linkTargets` |
| draws only after a change | `narrow/whole-words-over-the-band` | `drawing` `text` |
| draws only after a change | `links/the-name-carries-the-link` | `linkTargets` `linkNames` `originsShown` `refusedSaid` |
| draws only after a change | `links/a-refused-link-keeps-its-name-and-says-so` | `refusedSaid` `rows` |
| draws only after a change | `links/a-hidden-name-has-no-link` | `rows` `linkTargets` `nameReasons` |
| draws only after a change | `links/a-row-without-a-name-has-no-link` | `rows` `linkTargets` `nameReasons` |
| draws only after a change | `links/a-hidden-row-has-no-link` | `rows` `linkTargets` |
| draws only after a change | `names/what-is-drawn-carries-its-name` | `missingOn` `rowPlaces` `markPlaces` |
| draws only after a change | `redraw/keys-keep-the-focus-on-the-record` | `before` |
| draws only after a change | `redraw/a-record-that-is-gone-leaves-the-focus-on-the-part` | `before` |
| draws only after a change | `redraw/changes-in-one-turn-are-one-redraw` | `before` |
| draws only after a change | `redraw/a-value-that-becomes-hidden-leaves` | `before` |
| shows a key | `redraw/a-key-is-never-shown` | `nowhere` |
| gives no places | `scale/the-ends-come-from-the-values` | `rowPlaces` `markPlaces` |
| gives no places | `missing/neither-end` | `markPlaces` |
| gives no places | `missing/a-row-with-no-range-on-purpose` | `markPlaces` |
| gives no places | `names/what-is-drawn-carries-its-name` | `rowPlaces` `markPlaces` |
| names a piece of its own without x- | `names/what-is-drawn-carries-its-name` | `foreignPieces` |
| carries no names for styling | `names/what-is-drawn-carries-its-name` | `piecesHeld` |
| leaves the reason off what it draws | `names/what-is-drawn-carries-its-name` | `missingOn` |
| counts the rows by the shortest list | `text/a-shorter-list-is-missing` | `rows` `whyNot` `openEnds` |
| reads a time without an offset | `text/a-time-without-an-offset-is-unreadable` | `rows` `whyNot` |
| links a row without a name | `links/a-row-without-a-name-has-no-link` | `linkTargets` |
| writes the count of a row with a hidden end | `scale/one-hidden-end-keeps-the-rest` | `covered` `nowhere` |
| says nothing of why a name is missing | `links/a-hidden-name-has-no-link` | `nameReasons` |
| says nothing of why a name is missing | `links/a-row-without-a-name-has-no-link` | `nameReasons` |
| writes values that differ the same | `text/values-of-a-row-that-differ-are-written-finer` | `rows` `endsSaid` |
| writes values that differ the same | `text/ends-that-differ-are-written-finer` | `rows` `endsSaid` |
| writes values that differ the same | `text/a-value-past-an-end-is-written-finer` | `rows` `endsSaid` |
| writes values that differ the same | `text/a-value-past-the-start-is-written-finer` | `rows` `endsSaid` |
| writes values that differ the same | `text/a-value-past-the-mark-is-written-finer` | `rows` `markSaid` |
| writes values that differ the same | `text/a-mark-past-an-end-is-written-finer` | `rows` `endsSaid` `markSaid` |
| writes values that differ the same | `text/finer-again-until-they-differ` | `rows` `endsSaid` |
| writes values that differ the same | `text/closer-than-the-finest-step-is-said-in-words` | `rows` `endsSaid` `differSaid` |
| writes values that differ the same | `text/times-that-differ-get-seconds` | `rows` `endsSaid` |
| writes finer only what would read the same | `text/values-of-a-row-that-differ-are-written-finer` | `rows` `endsSaid` |
| writes finer only what would read the same | `text/a-value-past-an-end-is-written-finer` | `rows` `endsSaid` |
| writes finer only what would read the same | `text/a-value-past-the-start-is-written-finer` | `rows` `endsSaid` |
| writes finer only what would read the same | `text/a-value-past-the-mark-is-written-finer` | `rows` |
| writes finer only what would read the same | `text/a-mark-past-an-end-is-written-finer` | `rows` `endsSaid` |
| stops at one step finer | `text/finer-again-until-they-differ` | `rows` `endsSaid` `differSaid` |
| stops at one step finer | `text/closer-than-the-finest-step-is-said-in-words` | `rows` `endsSaid` |
| writes equal values finer | `text/a-time-without-an-offset-is-unreadable` | `rows` |
| writes equal values finer | `text/ends-that-differ-are-written-finer` | `rows` `endsSaid` |
| writes equal values finer | `text/equal-values-stay-short` | `rows` `endsSaid` `markSaid` |
| writes equal values finer | `text/a-hidden-value-makes-nothing-finer` | `rows` `endsSaid` |
| writes equal values finer | `text/a-time-in-an-hour-that-comes-twice-has-its-offset` | `rows` `endsSaid` |
| never says in words that values differ | `text/closer-than-the-finest-step-is-said-in-words` | `differSaid` |
| does not compare the two ends | `text/ends-that-differ-are-written-finer` | `rows` `endsSaid` |
| does not compare the two ends | `text/closer-than-the-finest-step-is-said-in-words` | `differSaid` |
| does not compare a value with an end it passes | `text/a-value-past-an-end-is-written-finer` | `rows` `endsSaid` |
| does not compare a value with an end it passes | `text/a-value-past-the-start-is-written-finer` | `rows` `endsSaid` |
| does not compare a value with the start it passes | `text/a-value-past-the-start-is-written-finer` | `rows` `endsSaid` |
| does not compare a value with the mark | `text/a-value-past-the-mark-is-written-finer` | `rows` `markSaid` |
| does not compare the mark with an end it passes | `text/a-mark-past-an-end-is-written-finer` | `rows` `endsSaid` `markSaid` |
| writes finer for a hidden value | `text/a-hidden-value-makes-nothing-finer` | `rows` `endsSaid` |
| rounds numbers to three digits | `text/numbers-that-differ-get-more-digits` | `rows` `endsSaid` `differSaid` |
| leaves the offset out | `text/a-time-in-an-hour-that-comes-twice-has-its-offset` | `rows` `endsSaid` |
| writes the offset on every time | `text/times-in-the-zone-of-the-part` | `rows` `endsSaid` |
| writes the offset on every time | `text/an-unknown-zone-name-is-said` | `rows` |
| writes the offset on every time | `text/a-time-without-an-offset-is-unreadable` | `rows` |
| writes the offset on every time | `text/times-that-differ-get-seconds` | `rows` `endsSaid` |
| writes the offset on every time | `text/a-time-in-an-hour-that-comes-twice-has-its-offset` | `rows` `endsSaid` |
| writes the offset on every time | `scale/min-now` | `endsSaid` |
| writes the offset on every time | `mark/now-in-times` | `markSaid` |
| keeps the tone of a hidden row | `tones/a-hidden-row-has-no-tone` | `toneSaid` `tonesMarked` `noText` |
| keeps the tone of a hidden row | `tones/a-row-hidden-value-by-value-has-no-tone-and-no-link` | `toneSaid` `tonesMarked` |
| keeps the tone of a row with a hidden value | `tones/a-hidden-row-has-no-tone` | `toneSaid` `tonesMarked` `noText` |
| keeps the tone of a row with a hidden value | `tones/a-row-with-a-hidden-value-has-no-tone` | `toneSaid` `tonesMarked` `noText` |
| looks only at the ends to drop a tone | `tones/a-row-with-a-hidden-value-has-no-tone` | `toneSaid` `tonesMarked` `noText` |
| drops the tone of a row with a missing value | `tones/a-row-with-a-missing-or-unreadable-value-keeps-its-tone` | `toneSaid` `tonesMarked` |
| drops the tone of a row with an unreadable value | `tones/a-row-with-a-missing-or-unreadable-value-keeps-its-tone` | `toneSaid` `tonesMarked` |
| takes only one entry to hide a row | `tones/a-row-hidden-value-by-value-has-no-tone-and-no-link` | `linkTargets` `nowhere` |
| says nothing of a mark with no row to draw | `mark/no-row-to-draw-between-given-ends` | `saysMarkNotDrawn` |
| says nothing of a mark with no row to draw | `mark/no-row-to-draw-and-no-end-given` | `saysMarkNotDrawn` |
| drops a mark with no row to draw | `mark/no-row-to-draw-between-given-ends` | `markSaid` `saysMarkNotDrawn` |
| drops a mark with no row to draw | `mark/no-row-to-draw-and-no-end-given` | `markSaid` `saysMarkNotDrawn` |
| says of every mark it is not drawn | `mark/a-number` | `saysMarkNotDrawn` |
| says a mark is not drawn only with both ends given | `mark/no-row-to-draw-and-no-end-given` | `saysMarkNotDrawn` |
| draws no point for a range outside the scale | `scale/a-range-wholly-outside-and-one-at-the-ends` | `points` |
| keeps a hidden value in a tooltip | `tones/only-a-hidden-name-takes-the-tone` | `nowhere` |
| reads only one spelling of hidden | `tones/only-a-hidden-name-takes-the-tone` | `toneSaid` `tonesMarked` `looksToned` `nowhere` |
| says no tone | `tones/only-a-hidden-name-takes-the-tone` | `toneSaid` |
| draws only after a change | `tones/only-a-hidden-name-takes-the-tone` | `toneSaid` `tonesMarked` `looksToned` |
| keeps the tone of a row with a hidden name | `tones/only-a-hidden-name-takes-the-tone` | `toneSaid` `tonesMarked` `looksToned` `nowhere` |
| draws the shape of the tone of a row with a hidden name | `tones/only-a-hidden-name-takes-the-tone` | `looksToned` |
| keeps the tone of a hidden name in a tooltip | `tones/only-a-hidden-name-takes-the-tone` | `nowhere` |
| drops the tone of a row with a missing name | `tones/only-a-hidden-name-takes-the-tone` | `toneSaid` `tonesMarked` `looksToned` |

## Not graded

| What | Why |
|---|---|
| that the developer is warned of an unknown `kind` or `scale` word (RA-1, RA-3, SHOULD) | a warning to a developer is nothing a reader or a page observes |
| that the words of a notice mean the right thing, and the part's own words for low, middle and high | a person reads them |
| marks written between the ends of an even scale (RA-3, MAY) | a part may write none |
| the round values that do not fit (RA-3) | how many fit depends on the typeface |
| a low above its high: whether what was given is shown (RV-3, MAY) | a part may show it or not |
| a middle drawn when the row has no drawable end | RA-5 gives no drawing for such a row; no case sets a scale where that could look otherwise |
| `keys` without one, and two records alike (RV-16) | the Record Table's cases grade that for all record parts |
| the custom properties and the `x-` names | the pages give the names, and no case reads them |
| times closer than one second, numbers that only more than 15 digits tell apart (RA-2) | the cases grade the words for durations, where RV-9 ends the steps |
| a clock change of other than one hour, and `saysMarkNotDrawn` beside an end that cannot be used | no case has such a zone or such a scale |

## Rules and cases

| Rule | What it asks | Cases |
|---|---|---|
| RA-1 | the figure's name, hidden from sight only when asked | `text/each-row-says-name-low-middle-and-high` `text/a-hidden-caption-still-names-the-figure` `text/without-a-label-the-rows-stay` |
| RA-1 | the kinds of value, units, durations, dates, times and zones | `text/durations` `text/a-date-is-the-same-day-everywhere` `text/times-in-the-zone-of-the-part` `text/an-unknown-zone-name-is-said` `scale/an-unknown-kind-is-a-number` |
| RA-1 | what cannot be read, and the longest list counts | `text/what-cannot-be-read-is-said` `text/a-date-that-does-not-exist-is-unreadable` `text/a-duration-below-zero-is-unreadable` `text/a-time-without-an-offset-is-unreadable` `text/a-shorter-list-is-missing` |
| RA-1 | no record | `text/no-record-says-the-empty-text` |
| RA-2 | name, low, middle and high in words that name them | `text/each-row-says-name-low-middle-and-high` `text/the-page-names-the-values` |
| RA-2 | values that differ never read the same: a row, the ends, a value or the mark past an end, a value and the mark | `text/values-of-a-row-that-differ-are-written-finer` `text/ends-that-differ-are-written-finer` `text/a-value-past-an-end-is-written-finer` `text/a-value-past-the-start-is-written-finer` `text/a-value-past-the-mark-is-written-finer` `text/a-mark-past-an-end-is-written-finer` |
| RA-2 | step by step, in words at the end, equal and hidden values | `text/finer-again-until-they-differ` `text/closer-than-the-finest-step-is-said-in-words` `text/numbers-that-differ-get-more-digits` `text/times-that-differ-get-seconds` `text/equal-values-stay-short` `text/a-hidden-value-makes-nothing-finer` |
| RA-2 | the offset in an hour that comes twice, and only there | `text/a-time-in-an-hour-that-comes-twice-has-its-offset` `text/times-in-the-zone-of-the-part` |
| RA-2 | notes, partial counts, the drawing told to nobody, text as text | `text/notes-and-partial-counts-stand-in-the-row` `text/the-drawing-is-kept-from-assistive-technology` `text/host-text-is-never-markup` |
| RA-3 | one scale, its ends from the values and from `min` and `max`, each alone too | `scale/the-ends-come-from-the-values` `scale/min-and-max-set-it` `scale/min-alone` `scale/max-alone` `scale/middles-count-for-the-ends` |
| RA-3 | `now` as an end | `scale/max-now-puts-today-at-the-edge` `scale/min-now` `mark/now-is-no-number` |
| RA-3 | outside, at an end, and one point | `scale/a-value-outside-is-said-and-drawn-to-the-edge` `scale/a-range-wholly-outside-and-one-at-the-ends` `scale/all-in-one-point` |
| RA-3 | a scale or an end that cannot be used, and unknown words | `scale/min-above-max` `scale/min-equal-to-max` `scale/one-end-beyond-every-value` `scale/an-end-it-cannot-read-is-said` `scale/an-unknown-scale-word-is-even` |
| RA-3 | what is hidden changes nothing | `scale/a-hidden-row-changes-nothing` `scale/one-hidden-end-keeps-the-rest` |
| RA-3 | the scale that is not even | `log/ten-times-as-large-stands-the-same-step-further` `log/durations-write-the-round-values` `log/zero-and-below-are-said-and-not-drawn` `log/an-end-at-zero-cannot-be-used` `log/dates-have-no-such-scale` |
| RA-4 | the band, a low equal to its high, a low above it, the middle's shape | `band/a-low-equal-to-its-high-is-seen` `band/a-low-above-its-high-is-not-turned-round` `band/the-middle-differs-by-shape` |
| RA-5 | one end, neither, the middle missing or outside | `missing/no-low` `missing/no-high` `missing/neither-end` `missing/no-middle` `band/a-middle-outside-is-said-and-drawn-where-it-is` |
| RA-5 | entries for a row or for three values, the page's words, and hidden | `missing/an-open-end-says-why-in-the-words-of-the-page` `missing/three-entries-for-one-row` `missing/one-hidden-entry-hides-the-row` `missing/a-hidden-entry-says-no-words-of-the-page` `missing/a-row-with-no-range-on-purpose` |
| RA-6 | a number, a date, `now` in dates and times | `mark/a-number` `mark/a-date` `mark/today-is-the-day-of-the-zone` `mark/now-in-times` |
| RA-6 | at an end, outside, unnamed, unreadable, taken once | `mark/at-the-end-of-the-scale` `mark/outside-is-said-and-not-drawn` `mark/without-a-name` `mark/a-mark-it-cannot-read` `mark/today-does-not-move-by-itself` |
| RA-6 | no row to draw: said, and said to be not drawn | `mark/no-row-to-draw-between-given-ends` `mark/no-row-to-draw-and-no-end-given` `mark/a-number` |
| RA-7 | tones | `tones/a-tone-is-said-and-seen` `tones/an-unknown-tone-word-adds-nothing` |
| RA-7 | a hidden value, or a hidden row, leaves no tone; a missing or unreadable value keeps it | `tones/a-hidden-row-has-no-tone` `tones/a-row-hidden-value-by-value-has-no-tone-and-no-link` `tones/a-row-with-a-hidden-value-has-no-tone` `tones/a-row-with-a-missing-or-unreadable-value-keeps-its-tone` |
| RA-7 | a hidden name leaves no tone (RV-2); a name missing for another reason keeps it | `tones/only-a-hidden-name-takes-the-tone` |
| RA-8 | a box 320 CSS pixels wide | `narrow/whole-words-over-the-band` |
| RA-9 | the name carries the link; refused, hidden, no name, a hidden row | `links/the-name-carries-the-link` `links/a-refused-link-keeps-its-name-and-says-so` `links/a-hidden-name-has-no-link` `links/a-row-without-a-name-has-no-link` `links/a-hidden-row-has-no-link` |
| RS-1, RS-2, RV-13 | the names for styling and the places | `names/what-is-drawn-carries-its-name` |
| RV-16 | redraw in place, focus by key, one redraw for one turn, a key never shown | `redraw/keys-keep-the-focus-on-the-record` `redraw/a-record-that-is-gone-leaves-the-focus-on-the-part` `redraw/changes-in-one-turn-are-one-redraw` `redraw/a-value-that-becomes-hidden-leaves` `redraw/a-key-is-never-shown` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tag or factory and `observe` returns the values above. A
runner drives each case of the suite and judges it. A JavaScript implementation imports `recordRangeSuite` from
`@webeverything/conformance-vectors`. Grade the places, `marksSeen`, `middleByShape`, `sideways`, `wordsWhole` and
`wordsOver` in a real browser.
