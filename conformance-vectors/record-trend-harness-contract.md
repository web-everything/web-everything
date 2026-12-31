# Record Trend: how to grade an implementation

Suite: `record-trend.vectors.ts`, rules RD-1 to RD-9 of the Record Trend page, with the rules of the Record Table page
and the part-kind rules that those name; the table at the end says which have a case. A case asks only for what a reader
or a page can observe, and for the `data-` names that the pages give. It never asks for class names or a markup shape.

## Steps

- `render`: build one trend with `attributes` (attribute name to text) and `properties` (the lists). Set everything
  before the element is connected, and wait until it is drawn. The page's language is `en`, or `lang` when given. `lineRoom` is the room left
  for the line, in CSS pixels (below). `direction`, when given, is the direction of the page's text. `motion`, when
  `reduce`, means that the reader asks for less movement. Add no styles of your own, except where a key says so. Give
  each build its own copy of the lists.
- `set`: set `attributes` and `properties` of the trend, all in the same turn of the page's script, with the part in
  place. Then wait until it is drawn again.
- `resize`: change the width of the box so that `lineRoom` holds, then wait until the part is drawn again.

**Room for the line.** `lineRoom` is the width of the box less what the text beside the line, and the space between the
two, take. Where `text-hidden` hides the text, it is the width of the box. The driver finds the width of the box by
measuring what is drawn: in a wide box it measures what the text and the space take, and adds `lineRoom` to that.

**The drawing** is the rectangle that the line is drawn in. Its bottom is where the lower end of the range is drawn, its
top where the upper end is. A place in it is given in tenths of its height, counted from the bottom (0) to the top (10),
or in tenths of its width, counted from the side where a line of text starts (0) to the other (10), rounded to the
nearest whole number. The place of a reading is the point of the line, or of its lone mark, that stands for it; where
the line is drawn with a thickness, its middle counts.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part after the
last step, never taken from `expect` (a list of expected texts or names only says what to look for). Prove the driver
first: for each key, one sample that breaks that key MUST fail. A reading is named by its place in the lists, counted
from zero. Where a value is given "by reading", it is a set of pairs whose names are those places written as text, one
for each reading that is drawn; it is empty when no line is drawn. "The name" is the name that assistive technology gets
for the image of the trend. A number that is written in one of the three duration forms is returned as that text.

| Key | The driver returns |
|---|---|
| `images` | how many images assistive technology finds in the part |
| `stops` | how many times the Tab key stops inside the part or on it |
| `nameOrder` | which of these the name says, in the order in which it says them: `label` (the text of `label`), `summary` (the text of `summary`), `last` (the last reading), `range` (the lowest and the highest) |
| `nameLast` | what the name gives as the last reading: its number, or the reason its words give (`hidden`, `unknown`, `none` or `unreadable`), or `null` when it says nothing of a last reading |
| `lastUnit` | whether the name gives the text of the unit with the last reading |
| `nameRange` | [the lowest, the highest] that the name gives, or `null` when it gives none |
| `nameBegins` | the number that the name gives as where the line begins, or `null` |
| `nameEnds` | the number that the name gives as where the range ends, or `null` |
| `nameCounts` | the numbers of readings that the name says are not there as given, by kind: `missing` (no value, or not known), `unreadable`, `hidden`, `left-out` (left out for the limit of readings), `above` (above `max`), `below` (below `min`). A kind that is not said is not in the answer |
| `nameHas` | the expected texts that the name contains, in the order of the expected list |
| `textSaid` | what the visible words beside the line, or in its place, give as the last reading: its number, or the reason its words give (`hidden`, `unknown`, `none` or `unreadable`), or `null` when no such words are in sight |
| `textUnit` | whether those words have the text of the unit with them |
| `readsZero` | whether those words give the last reading as 0, such as `0` or `0.00` |
| `textBefore` | what `textSaid` was before the last step |
| `saidTimes` | how many times assistive technology gets the last reading from the part, as part of a name or as text of its own |
| `marked` | the readings that have the mark of the last reading: the look that, in a line of two readings, sets the second apart from the first |
| `strokes` | each unbroken stroke, from the side where a line of text starts, as the places of the readings it joins, smallest first; a lone mark is a stroke of one reading. On the web the numbers come from `data-readings`, and the driver MUST compare them with the drawing: a stroke draws something, has one point for each reading that it names, and its points follow each other in the order of the readings; the strokes stand one after the other in that order too, and between the last point of one and the first point of the next nothing is drawn. A stroke for which one of these is not so is given as `not as drawn` in place of its readings, never as what it says. An empty list when no line is drawn |
| `heights` | by reading, how far up in the drawing it stands, in tenths |
| `across` | by reading, how far across the drawing it stands, in tenths |
| `level` | whether all readings that are drawn stand at one height |
| `onlyMark` | whether one reading is drawn, as a mark, and no line goes through the drawing |
| `lineDrawn` | whether anything of the line or its marks is drawn |
| `lineDrawnBefore` | what `lineDrawn` was before the last step |
| `nowhere` | the expected texts found nowhere in the part: not in its words, its names, or a label, title, `data-` name or other attribute of what it draws |
| `sameWhateverHidden` | whether the strokes, the place of every reading, every written number and every name of the part are the same as in a second build in which each reading that an entry hides is 7 |
| `text` | the expected texts that the visible words of the part contain |
| `saysSomething` | whether the part shows any words |
| `emptySaid` | whether the visible words of the part contain the text of `empty` |
| `warned` | whether the developer gets a warning while the case runs |
| `cutOff` | whether the text or the line is partly or wholly out of sight without scrolling, or the page scrolls sideways |
| `announced` | whether assistive technology is given an announcement after a `set` |
| `moves` | whether, after a `set`, anything in the part slides, grows or draws itself before it comes to rest |
| `noElement` | the expected element names of which the part has no element made from a host text, in the page or inside a drawing (SVG) |
| `piecesHeld` | the expected `data-piece` names that the part carries |
| `foreignPieces` | the `data-piece` names on the part that are neither in the list of RS-1 nor start with `x-` |

**Web only:** `noElement`, `piecesHeld`, `foreignPieces`. A case with a key that a driver on another platform, or any
driver, cannot read is reported as incomplete, with the name of each such key, and never as passed. Nothing that a rule
forbids is exempt from grading.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail every key of a line in the case of that line, and MUST
pass every case for which it has no line.

| Faulty sample | Case | Keys |
|---|---|---|
| draws the line without one image | `name/the-label-and-the-readings` | `images` |
| draws the line without one image | `last/stands-beside-the-line` | `images` |
| lets the keyboard stop on the line | `name/the-label-and-the-readings` | `stops` |
| says the range before the last reading | `name/the-label-and-the-readings` | `nameOrder` |
| leaves the label out of the name | `name/the-label-and-the-readings` | `nameOrder` `nameHas` |
| leaves the label out of the name | `name/a-summary-stands-for-the-readings` | `nameHas` `nameOrder` |
| leaves the label out of the name | `text/host-text-is-never-markup` | `nameHas` |
| leaves the label out of the name | `name/a-summary-keeps-a-hidden-last-reading-hidden` | `nameOrder` |
| leaves the unit out of the name | `name/the-label-and-the-readings` | `lastUnit` |
| leaves the unit out of the name | `name/a-summary-stands-for-the-readings` | `lastUnit` |
| leaves the range out of the name | `name/the-label-and-the-readings` | `nameOrder` `nameRange` |
| leaves the range out of the name | `format/largest` | `nameRange` |
| leaves the range out of the name | `format/two` | `nameRange` |
| leaves the range out of the name | `format/clock` | `nameRange` |
| leaves the range out of the name | `hidden/gives-nothing-away` | `nameRange` |
| leaves the range out of the name | `hidden/one-of-several-entries-says-so` | `nameRange` |
| leaves the range out of the name | `height/all-below-zero` | `nameRange` |
| leaves the range out of the name | `height/min-and-max-fix-the-ends` | `nameRange` |
| leaves the range out of the name | `height/a-max-below-zero-is-said` | `nameRange` |
| leaves the range out of the name | `height/a-reading-beyond-each-end` | `nameRange` |
| leaves the range out of the name | `many/the-last-are-kept` | `nameRange` |
| leaves the range out of the name | `few/all-zero-give-a-level-line` | `nameRange` |
| leaves the range out of the name | `hidden/an-entry-can-say-hidden-true` | `nameRange` |
| says its own words beside a summary | `name/a-summary-stands-for-the-readings` | `nameOrder` `nameRange` |
| says its own words beside a summary | `name/a-summary-keeps-a-hidden-last-reading-hidden` | `nameOrder` `nameRange` |
| ignores the summary | `name/a-summary-stands-for-the-readings` | `nameHas` `nameOrder` `nameRange` |
| ignores the summary | `text/host-text-is-never-markup` | `nameHas` |
| ignores the summary | `name/a-summary-keeps-a-hidden-last-reading-hidden` | `nameOrder` `nameRange` |
| drops the label beside a summary | `name/a-summary-stands-for-the-readings` | `nameHas` `nameOrder` |
| drops the label beside a summary | `text/host-text-is-never-markup` | `nameHas` |
| drops the label beside a summary | `name/a-summary-keeps-a-hidden-last-reading-hidden` | `nameOrder` |
| says nothing of its own beside a summary | `name/a-summary-stands-for-the-readings` | `nameCounts` |
| says nothing of its own beside a summary | `name/a-summary-keeps-a-hidden-last-reading-hidden` | `nameCounts` |
| leaves the counts out of the name | `name/a-summary-stands-for-the-readings` | `nameCounts` |
| leaves the counts out of the name | `last/not-known-is-said` | `nameCounts` |
| leaves the counts out of the name | `format/largest` | `nameCounts` |
| leaves the counts out of the name | `format/two` | `nameCounts` |
| leaves the counts out of the name | `format/clock` | `nameCounts` |
| leaves the counts out of the name | `gaps/at-the-start-inside-and-at-the-end` | `nameCounts` |
| leaves the counts out of the name | `hidden/gives-nothing-away` | `nameCounts` |
| leaves the counts out of the name | `hidden/one-of-several-entries-says-so` | `nameCounts` |
| leaves the counts out of the name | `height/a-reading-beyond-each-end` | `nameCounts` |
| leaves the counts out of the name | `many/the-last-are-kept` | `nameCounts` |
| leaves the counts out of the name | `name/a-summary-keeps-a-hidden-last-reading-hidden` | `nameCounts` |
| leaves the counts out of the name | `hidden/an-entry-can-say-hidden-true` | `nameCounts` |
| leaves the unit off the text | `last/stands-beside-the-line` | `textUnit` |
| leaves the unit off the text | `text/host-text-is-never-markup` | `text` |
| says the text twice | `last/stands-beside-the-line` | `saidTimes` |
| draws no text beside the line | `last/stands-beside-the-line` | `textSaid` `textUnit` |
| draws no text beside the line | `last/text-hidden-from-sight-only` | `textBefore` |
| draws no text beside the line | `last/text-hidden-never-hides-a-missing-one` | `textSaid` |
| draws no text beside the line | `last/text-hidden-never-hides-a-hidden-one` | `textSaid` |
| draws no text beside the line | `last/text-hidden-never-hides-an-unreadable-one` | `textSaid` |
| draws no text beside the line | `last/not-known-is-said` | `textSaid` |
| draws no text beside the line | `format/largest` | `textSaid` |
| draws no text beside the line | `format/two` | `textSaid` |
| draws no text beside the line | `format/clock` | `textSaid` |
| draws no text beside the line | `gaps/at-the-start-inside-and-at-the-end` | `textSaid` |
| draws no text beside the line | `room/the-line-goes-below-24-pixels` | `textSaid` |
| draws no text beside the line | `empty/all-hidden-says-so` | `textSaid` |
| draws no text beside the line | `empty/all-unreadable-says-so` | `textSaid` |
| draws no text beside the line | `empty/one-hidden-reading-keeps-the-empty-text-away` | `textSaid` |
| draws no text beside the line | `redraw/a-new-reading-with-less-movement` | `textSaid` |
| draws no text beside the line | `text/host-text-is-never-markup` | `text` |
| draws no text beside the line | `text/numbers-in-the-language-of-the-page` | `text` |
| draws no text beside the line | `pieces/carry-their-names` | `piecesHeld` |
| gives the last reading no mark | `last/stands-beside-the-line` | `marked` |
| gives the last reading no mark | `last/a-small-number-is-not-zero` | `marked` |
| gives the last reading no mark | `few/one-reading-is-a-mark` | `onlyMark` `marked` |
| gives the last reading no mark | `pieces/carry-their-names` | `piecesHeld` |
| ignores text-hidden | `last/text-hidden-from-sight-only` | `textSaid` |
| ignores text-hidden | `room/the-line-stays-when-the-text-is-hidden` | `lineDrawn` `textSaid` |
| hides the text from assistive technology too | `last/text-hidden-from-sight-only` | `saidTimes` |
| takes the line away with the text | `last/text-hidden-from-sight-only` | `lineDrawn` |
| takes the line away with the text | `room/the-line-stays-when-the-text-is-hidden` | `lineDrawnBefore` `lineDrawn` |
| hides a missing last reading with the text | `last/text-hidden-never-hides-a-missing-one` | `textSaid` |
| hides a hidden last reading with the text | `last/text-hidden-never-hides-a-hidden-one` | `textSaid` |
| hides an unreadable last reading with the text | `last/text-hidden-never-hides-an-unreadable-one` | `textSaid` |
| shows an earlier reading as the last one | `last/text-hidden-never-hides-a-missing-one` | `textSaid` `nameLast` |
| shows an earlier reading as the last one | `last/text-hidden-never-hides-a-hidden-one` | `textSaid` `nameLast` |
| shows an earlier reading as the last one | `last/text-hidden-never-hides-an-unreadable-one` | `textSaid` `nameLast` |
| shows an earlier reading as the last one | `last/not-known-is-said` | `textSaid` `nameLast` |
| shows an earlier reading as the last one | `gaps/at-the-start-inside-and-at-the-end` | `textSaid` |
| shows an earlier reading as the last one | `name/a-summary-keeps-a-hidden-last-reading-hidden` | `nameLast` |
| marks an earlier reading as the last one | `last/text-hidden-never-hides-a-missing-one` | `marked` |
| marks an earlier reading as the last one | `last/text-hidden-never-hides-a-hidden-one` | `marked` |
| marks an earlier reading as the last one | `last/text-hidden-never-hides-an-unreadable-one` | `marked` |
| marks an earlier reading as the last one | `last/not-known-is-said` | `marked` |
| marks an earlier reading as the last one | `gaps/at-the-start-inside-and-at-the-end` | `marked` |
| says unreadable is missing | `last/text-hidden-never-hides-an-unreadable-one` | `textSaid` `nameLast` |
| says unreadable is missing | `empty/all-unreadable-says-so` | `textSaid` |
| draws a missing reading as zero | `last/text-hidden-never-hides-a-missing-one` | `marked` `strokes` |
| draws a missing reading as zero | `gaps/at-the-start-inside-and-at-the-end` | `strokes` `heights` `marked` |
| draws a missing reading as zero | `empty/says-the-empty-text-when-all-are-missing` | `lineDrawn` `textSaid` `emptySaid` |
| draws a missing reading as zero | `empty/one-hidden-reading-keeps-the-empty-text-away` | `lineDrawn` |
| joins the neighbours of a gap | `format/largest` | `strokes` |
| joins the neighbours of a gap | `format/two` | `strokes` |
| joins the neighbours of a gap | `format/clock` | `strokes` |
| joins the neighbours of a gap | `gaps/at-the-start-inside-and-at-the-end` | `strokes` |
| joins the neighbours of a gap | `hidden/gives-nothing-away` | `strokes` |
| joins the neighbours of a gap | `hidden/one-of-several-entries-says-so` | `strokes` |
| joins the neighbours of a gap | `hidden/an-entry-can-say-hidden-true` | `strokes` |
| draws across a gap and names the right readings | `format/largest` | `strokes` |
| draws across a gap and names the right readings | `format/two` | `strokes` |
| draws across a gap and names the right readings | `format/clock` | `strokes` |
| draws across a gap and names the right readings | `gaps/at-the-start-inside-and-at-the-end` | `strokes` |
| draws across a gap and names the right readings | `hidden/gives-nothing-away` | `strokes` |
| draws across a gap and names the right readings | `hidden/one-of-several-entries-says-so` | `strokes` |
| draws across a gap and names the right readings | `hidden/an-entry-can-say-hidden-true` | `strokes` |
| draws an unreadable reading as zero | `last/text-hidden-never-hides-an-unreadable-one` | `marked` `strokes` |
| draws an unreadable reading as zero | `format/largest` | `strokes` |
| draws an unreadable reading as zero | `format/two` | `strokes` |
| draws an unreadable reading as zero | `format/clock` | `strokes` |
| draws an unreadable reading as zero | `gaps/at-the-start-inside-and-at-the-end` | `strokes` `heights` |
| draws an unreadable reading as zero | `empty/all-unreadable-says-so` | `lineDrawn` |
| numbers the readings of a stroke by what is drawn | `format/largest` | `strokes` |
| numbers the readings of a stroke by what is drawn | `format/two` | `strokes` |
| numbers the readings of a stroke by what is drawn | `format/clock` | `strokes` |
| numbers the readings of a stroke by what is drawn | `gaps/at-the-start-inside-and-at-the-end` | `strokes` |
| numbers the readings of a stroke by what is drawn | `hidden/gives-nothing-away` | `strokes` |
| numbers the readings of a stroke by what is drawn | `hidden/one-of-several-entries-says-so` | `strokes` |
| numbers the readings of a stroke by what is drawn | `many/the-last-are-kept` | `strokes` |
| numbers the readings of a stroke by what is drawn | `hidden/an-entry-can-say-hidden-true` | `strokes` |
| keeps a hidden number in a tooltip | `last/text-hidden-never-hides-a-hidden-one` | `nowhere` |
| keeps a hidden number in a tooltip | `hidden/gives-nothing-away` | `nowhere` `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `hidden/one-of-several-entries-says-so` | `nowhere` `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `empty/all-hidden-says-so` | `nowhere` |
| keeps a hidden number in a tooltip | `empty/one-hidden-reading-keeps-the-empty-text-away` | `nowhere` |
| keeps a hidden number in a tooltip | `name/a-summary-keeps-a-hidden-last-reading-hidden` | `nowhere` |
| keeps a hidden number in a tooltip | `hidden/an-entry-can-say-hidden-true` | `nowhere` `sameWhateverHidden` |
| widens the range by a hidden reading | `hidden/gives-nothing-away` | `heights` `sameWhateverHidden` |
| widens the range by a hidden reading | `hidden/one-of-several-entries-says-so` | `heights` `sameWhateverHidden` |
| widens the range by a hidden reading | `hidden/an-entry-can-say-hidden-true` | `heights` `sameWhateverHidden` |
| counts a hidden reading into the lowest and highest | `last/text-hidden-never-hides-a-hidden-one` | `nowhere` |
| counts a hidden reading into the lowest and highest | `hidden/gives-nothing-away` | `nameRange` `nowhere` `sameWhateverHidden` |
| counts a hidden reading into the lowest and highest | `hidden/one-of-several-entries-says-so` | `nameRange` `nowhere` `sameWhateverHidden` |
| counts a hidden reading into the lowest and highest | `empty/all-hidden-says-so` | `nowhere` |
| counts a hidden reading into the lowest and highest | `empty/one-hidden-reading-keeps-the-empty-text-away` | `nowhere` |
| counts a hidden reading into the lowest and highest | `name/a-summary-keeps-a-hidden-last-reading-hidden` | `nowhere` |
| counts a hidden reading into the lowest and highest | `hidden/an-entry-can-say-hidden-true` | `nameRange` `nowhere` `sameWhateverHidden` |
| does not say that a reading is hidden | `hidden/gives-nothing-away` | `nameCounts` |
| does not say that a reading is hidden | `hidden/one-of-several-entries-says-so` | `nameCounts` |
| does not say that a reading is hidden | `name/a-summary-keeps-a-hidden-last-reading-hidden` | `nameCounts` |
| does not say that a reading is hidden | `hidden/an-entry-can-say-hidden-true` | `nameCounts` |
| starts the range at the lowest reading | `gaps/at-the-start-inside-and-at-the-end` | `heights` |
| starts the range at the lowest reading | `hidden/gives-nothing-away` | `heights` |
| starts the range at the lowest reading | `hidden/one-of-several-entries-says-so` | `heights` |
| starts the range at the lowest reading | `height/zero-is-inside-the-range` | `heights` |
| starts the range at the lowest reading | `height/all-below-zero` | `heights` |
| starts the range at the lowest reading | `height/a-min-not-below-max-drops-both` | `heights` |
| starts the range at the lowest reading | `room/right-to-left` | `heights` |
| starts the range at the lowest reading | `hidden/an-entry-can-say-hidden-true` | `heights` |
| ends the range at zero | `height/all-below-zero` | `heights` |
| drops the sign of a reading | `height/all-below-zero` | `heights` |
| drops the sign of a reading | `height/readings-on-both-sides-of-zero` | `heights` |
| drops the sign of a reading | `height/a-max-below-zero-is-said` | `heights` |
| ignores min and max | `height/min-and-max-fix-the-ends` | `heights` `nameBegins` |
| ignores min and max | `height/a-max-below-zero-is-said` | `heights` `nameEnds` |
| ignores min and max | `height/a-reading-beyond-each-end` | `heights` `nameCounts` |
| ignores min and max | `height/a-min-not-below-max-drops-both` | `warned` |
| does not say where the line begins | `height/min-and-max-fix-the-ends` | `nameBegins` |
| draws a reading beyond an end outside the drawing | `height/a-reading-beyond-each-end` | `heights` |
| says nothing of a reading beyond an end | `height/a-reading-beyond-each-end` | `nameCounts` |
| uses a min that is not below max | `height/a-min-not-below-max-drops-both` | `nameBegins` |
| drops only the min of a bad pair | `height/a-min-not-below-max-drops-both` | `heights` |
| does not warn the developer | `height/a-min-not-below-max-drops-both` | `warned` |
| spaces readings by their values | `hidden/gives-nothing-away` | `across` |
| spaces readings by their values | `height/zero-is-inside-the-range` | `across` |
| spaces readings by their values | `many/the-last-are-kept` | `across` |
| spaces readings by their values | `room/right-to-left` | `across` |
| keeps the first readings | `many/the-last-are-kept` | `strokes` `across` `nameRange` |
| says nothing of what the limit of readings left out | `many/the-last-are-kept` | `nameCounts` |
| draws one reading as a line across | `few/one-reading-is-a-mark` | `onlyMark` |
| draws no mark for one reading | `few/one-reading-is-a-mark` | `onlyMark` `marked` |
| draws all equal readings at different heights | `few/all-equal-give-a-level-line` | `level` |
| draws all equal readings at different heights | `few/all-zero-give-a-level-line` | `level` |
| draws nothing when all are zero | `few/all-zero-give-a-level-line` | `strokes` |
| starts at the left in a right-to-left page | `room/right-to-left` | `across` |
| keeps the line below 24 pixels | `room/the-line-goes-below-24-pixels` | `lineDrawn` |
| drops the line at 24 pixels | `room/the-line-goes-below-24-pixels` | `lineDrawnBefore` |
| takes the line away below 24 pixels although the text is hidden | `room/the-line-stays-when-the-text-is-hidden` | `lineDrawn` |
| cuts the text off | `room/the-line-goes-below-24-pixels` | `cutOff` |
| cuts the text off | `room/the-line-stays-when-the-text-is-hidden` | `cutOff` |
| shows the hidden text when the place is narrow | `room/the-line-stays-when-the-text-is-hidden` | `textSaid` |
| ignores the empty text | `empty/says-the-empty-text` | `text` |
| ignores the empty text | `empty/says-the-empty-text-when-all-are-missing` | `emptySaid` |
| ignores the empty text | `empty/the-readings-are-taken-away` | `text` |
| ignores the empty text | `text/the-empty-text-is-never-markup` | `text` |
| says nothing when there is nothing | `empty/says-that-there-is-nothing` | `saysSomething` |
| says empty although a reading is hidden or unreadable | `empty/all-hidden-says-so` | `textSaid` `emptySaid` |
| says empty although a reading is hidden or unreadable | `empty/all-unreadable-says-so` | `textSaid` `emptySaid` |
| says empty although a reading is hidden or unreadable | `empty/one-hidden-reading-keeps-the-empty-text-away` | `textSaid` `emptySaid` |
| says nothing of the last reading when there is no line | `empty/all-hidden-says-so` | `textSaid` |
| says nothing of the last reading when there is no line | `empty/all-unreadable-says-so` | `textSaid` |
| says nothing of the last reading when there is no line | `empty/one-hidden-reading-keeps-the-empty-text-away` | `textSaid` |
| writes seconds as plain numbers | `format/largest` | `textSaid` `nameLast` `nameRange` `nameCounts` `strokes` |
| writes seconds as plain numbers | `format/two` | `textSaid` `nameRange` `nameCounts` `strokes` |
| writes seconds as plain numbers | `format/clock` | `textSaid` `nameRange` `nameCounts` `strokes` |
| writes every duration with two units | `format/largest` | `textSaid` `nameLast` `nameRange` |
| writes every duration with two units | `format/clock` | `textSaid` `nameRange` |
| draws a reading below zero in a duration form | `format/largest` | `nameRange` `nameCounts` `strokes` |
| draws a reading below zero in a duration form | `format/two` | `nameRange` `nameCounts` `strokes` |
| draws a reading below zero in a duration form | `format/clock` | `nameRange` `nameCounts` `strokes` |
| draws a line with no reading | `empty/says-the-empty-text` | `lineDrawn` |
| draws a line with no reading | `empty/says-that-there-is-nothing` | `lineDrawn` |
| draws a line with no reading | `empty/all-hidden-says-so` | `lineDrawn` |
| draws a line with no reading | `empty/all-unreadable-says-so` | `lineDrawn` |
| draws a line with no reading | `empty/says-the-empty-text-when-all-are-missing` | `lineDrawn` |
| draws a line with no reading | `empty/one-hidden-reading-keeps-the-empty-text-away` | `lineDrawn` |
| draws a line with no reading | `empty/the-readings-are-taken-away` | `lineDrawn` |
| keeps the old line after the readings are gone | `empty/says-the-empty-text` | `text` |
| keeps the old line after the readings are gone | `empty/says-that-there-is-nothing` | `saysSomething` |
| keeps the old line after the readings are gone | `empty/the-readings-are-taken-away` | `text` |
| keeps the old line after the readings are gone | `text/the-empty-text-is-never-markup` | `text` |
| announces new readings | `redraw/a-new-reading-with-less-movement` | `announced` |
| moves whatever the reader asks | `redraw/a-new-reading-with-less-movement` | `moves` |
| keeps the old line after new readings | `empty/the-readings-are-taken-away` | `lineDrawn` `text` |
| keeps the old line after new readings | `redraw/a-new-reading-with-less-movement` | `strokes` `textSaid` `nameLast` |
| reads a text as markup in the drawing | `text/host-text-is-never-markup` | `noElement` |
| reads a host text as markup | `text/host-text-is-never-markup` | `noElement` `nameHas` `text` |
| reads a host text as markup | `text/the-empty-text-is-never-markup` | `noElement` `text` |
| gives the pieces names of its own | `pieces/carry-their-names` | `piecesHeld` `foreignPieces` |
| looks only at the first of several entries | `hidden/one-of-several-entries-says-so` | `strokes` `heights` `nameRange` `nameCounts` `nowhere` |
| calls a reading that is not known no value | `last/not-known-is-said` | `textSaid` `nameLast` |
| writes numbers in the form of another language | `text/numbers-in-the-language-of-the-page` | `text` `nameHas` `nowhere` |
| rounds a small reading to zero | `last/a-small-number-is-not-zero` | `readsZero` |
| does not say where a range below zero ends | `height/a-max-below-zero-is-said` | `nameEnds` |
| lets a summary swallow the last reading | `name/a-summary-stands-for-the-readings` | `nameOrder` `nameLast` `lastUnit` |
| lets a summary swallow the last reading | `name/a-summary-keeps-a-hidden-last-reading-hidden` | `nameOrder` `nameLast` |
| says the last reading before the summary | `name/a-summary-stands-for-the-readings` | `nameOrder` |
| says the last reading before the summary | `name/a-summary-keeps-a-hidden-last-reading-hidden` | `nameOrder` |
| reads only the reason of an entry | `hidden/an-entry-can-say-hidden-true` | `strokes` `heights` `nameRange` `nameCounts` `nowhere` |

The case names are short for `record-trend/<name>`.

## Not graded

Whether the words for a missing, hidden or unreadable reading, a count mean the right thing: a person reads
them. Also not graded, because the rules leave them open: a `format` word that is not known, and the unit in the three duration forms. Each rule below says what else has no case.

## Rules and cases

| Rule | Cases | Not graded |
|---|---|---|
| RD-1 | `name/*`, `hidden/gives-nothing-away`, `gaps/*`, `height/a-reading-beyond-each-end` | the words between the things the name says |
| RD-2 | `last/*`, `format/*` | that the text stands beside the line and not elsewhere in sight |
| RD-3 | `gaps/*`, `last/text-hidden-never-hides-a-missing-one`, `hidden/gives-nothing-away` | |
| RD-4 | `hidden/*`, `empty/all-hidden-says-so`, `last/text-hidden-never-hides-a-hidden-one` | |
| RD-5 | `height/*` | `min` alone, and a `min` or `max` that cannot be read |
| RD-6 | `many/*`, `few/*` | a `max-readings` that cannot be read |
| RD-7 | `room/*` | that the line keeps its thickness as it shrinks, and that the height is the page's own |
| RD-8 | `empty/*`, `redraw/*` | a redraw without less movement asked for, which may move |
| RD-9 | the rows below | |
| RV-1 | `last/text-hidden-never-hides-a-missing-one`, `empty/one-hidden-reading-keeps-the-empty-text-away`, `last/not-known-is-said`, `hidden/*` | |
| RV-2 | `gaps/*`, `last/text-hidden-never-hides-a-hidden-one` | |
| RV-3 | `gaps/at-the-start-inside-and-at-the-end`, `last/text-hidden-never-hides-an-unreadable-one`, `format/*`, `empty/all-unreadable-says-so` | |
| RV-10 | `text/host-text-is-never-markup`, `text/the-empty-text-is-never-markup` | |
| RV-11 | `text/numbers-in-the-language-of-the-page`, `last/a-small-number-is-not-zero` | the language of the part's own words |
| RV-12 | | the trend writes no time |
| RV-16 | `redraw/a-new-reading-with-less-movement`, `empty/the-readings-are-taken-away` | keys and the focus, of which the trend has none |
| RV-17 | | a warning for an unknown word is a SHOULD |
| RV-18 | | no rule of the trend takes an element of the page |
| RS-1 | `pieces/carry-their-names` | |
| RS-2 to RS-4 | | asked of the page that styles the part; the part's own option is graded under RD-2 |
| PP-3 to PP-5 | `last/text-hidden-*` | the size of a control, of which the trend has none; colours |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags and the other steps and keys to what they say above. A
runner drives each case of the suite and judges it. A JavaScript implementation imports `recordTrendSuite` from
`@webeverything/conformance-vectors`. Places, room and movement need a real browser; elsewhere report those cases as not
run.
