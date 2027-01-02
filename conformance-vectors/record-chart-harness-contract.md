# Record Chart, split bars and columns and records that open: how to grade an implementation

Suite: `record-chart.vectors.ts`, rules RC-12 to RC-20 of the Record Chart page. What its cases grade of the earlier
rules is under "The rules before RC-12". A case asks only for what a reader or a page can observe, and for the `data-` names that the pages give. It
never asks for class names or a markup shape.

## Steps

- `render`: build one part with `attributes` (attribute name to text) and `properties` (the lists), all set before the
  element is connected, and wait until it is drawn. The page's language is `en`. Give it a box 300 CSS pixels wide and
  no styles of your own. A `render` with a `width` uses that box instead. Give each build its own copy of the lists. A value written NaN or Infinity in a case is
  that JavaScript number, also when the cases are passed on as JSON, which cannot hold it. The height of the plot is
  the implementation's own, and a driver does not set it. For a `form` of `line` or `parts`, or with no `partLabels` or an empty one,
  the values are plain numbers, unless a case tests one that is not, and the chart is not split.
- `resize`: set the width of the box to `width`, with the part in place, and wait until it is drawn again.
- A `render` with `room: "short"` puts the chart in a place of its own that shows its first three records at most and
  scrolls. The driver scrolls nothing.
- A `render` with `beside` also builds, after the chart and on the same page, a second chart with the same attributes and
  lists, except that the lists of `beside` stand in place of those of the same name. `set` and every key but
  `saysOpensBeside` are about the first chart.
- `focus`: open what keeps the values from sight, with the keyboard, and put the keyboard focus on the link of the
  record at place `record`, counted from zero.
- `set`: with the part in place, set these `properties` and `attributes` (attribute name to text; `null` takes the
  attribute away) in one turn of the script, and wait until it is drawn again.
  A control that the reader opened stays open.

A case named `link/...` is on records that open. In it the text of the chart is read with every control open. The page
is served over `https` from `https://app.example/list`, and no request has to reach another site; an address that
starts with one `/` is on the page's own origin. A record is named by its place in the lists as they are after the last
step, counted from zero. An answer "by record" is an object with one entry for each record that has one, and no entry
for the others.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`. Prove the driver first: for each key, one sample that breaks that key MUST fail. A list "per
record" has one entry per record, in order. A part is named by its place in `partLabels`, counted from zero.

A browser's measures and the arithmetic on them are not exact. Round once, last: what is compared with a limit of this
table is rounded, not the lengths it is made of. A length or a difference of lengths in CSS pixels is rounded to a
hundredth of a pixel, and a difference of shares to a millionth; for the pixel of `partLengths` it is what is left in
pixels after 0.005 is taken off. Sizes are read at 100 % zoom: zoomed, a browser can lay out a right mark of 2 pixels as
1.989.

| Key | The driver returns |
|---|---|
| `keys` | how many keys (`data-piece="key"`) the chart has |
| `key` | the part names in the key, in order |
| `partOrder` | the part names in the order of the headings of the values table, or of each list item when all items agree |
| `marks` | per record, the `data-series` of its marks, from the baseline outward |
| `lengths` | per record, the length of its stack, or of its mark where the chart is not split, divided by that of the longest, rounded to two decimals; `0` where it has none; a length within 0.015 of the expected one, or less than one CSS pixel from it (the difference of the two shares times the length of the plot), is returned as that one |
| `scaleKept` | whether the longest stack (or single mark on unsplit bars or columns) is as long, to within one CSS pixel, as in a fresh build from the final inputs where each value that an entry hides is `null`; keep the same plot dimensions, attributes and other inputs. On a line, compare in place of it the vertical distance between its highest and its lowest point; where the line has no two points at different heights no case asks it. Measure actual lengths before dividing by the longest mark. After a `set`, compare the updated drawing with that fresh build, so an old scale is checked too. Where the page gives no layout, so that the plot itself has no size, the driver cannot tell: it reports the case as not run, never as passed, and a case that fails a key that needs no layout has failed; in a plot that has a size, a longest stack of nothing in either build, where there is a number to draw, gives `false` |
| `wholeKept` | on `parts`, whether the sum of the lengths occupied by visible parts is the same, to within one CSS pixel, as in a fresh build from the final inputs where each hidden value is `null`. Keep the same dimensions, attributes and other inputs, including after a `set`. On a round drawing measure angles as arc lengths at the same radius in both builds. Measure before normalizing by the visible parts: ordinary gaps may remain, but a gap reserved for a hidden number must change this observation. If positive visible values occupy no length in either build, return `false`. A driver unable to measure either drawing reports the case as incomplete, naming this key; no layout means not run, never passed |
| `signsMatch` | whether every mark shows the pattern, shape or number that the key shows for its part, or is named beside the drawing as RC-16 asks (with its record and part, or once for a part too small in more than three records), and no two parts have the same sign; a sign counts as shown only when it is whole, inside its mark and inside the box at its present width, and not shrunk with the drawing. Of a pattern, one whole repeat is enough. A sign that the reader reaches by scrolling a region of the chart's own is inside the box. A sign is shrunk when it is too small to be told from the other signs |
| `coloursMatch` | whether every mark has the colour that the key shows for its part |
| `firstColourAgain` | whether the marks of the seventh part have the same colour as those of the first |
| `partLengths` | per record, the length of each of its marks divided by that of the longest stack, from the baseline outward, rounded to two decimals; a gap of up to 2 CSS pixels between two marks counts half with each of them, and of a wider gap 2 pixels are counted so; a length off the expected one by no more than 0.005 and one CSS pixel together is returned as that one |
| `signOrName` | whether RC-16 holds for small marks, sign or name: every mark shows its sign whole, as `signsMatch` counts it, or is named beside the drawing with its record and part; a part with such marks in more than three records is named once instead, with their number and where their numbers are read; and no words name a mark that is not there |
| `noElement` | the expected element names of which the chart has no element made from a host text, in the page or inside a drawing (SVG) |
| `images` | how many images assistive technology finds in the chart |
| `nowhere` | the expected texts found nowhere in the chart: not in its words, its names, or a label, title, `data-` name or other attribute of what it draws, nor where one of its links goes (the full address that a press would follow); what assistive technology is told, as a name, a description or an announcement, counts as words; a text that ends in `%` or `percent`, or that begins with `0.`, counts only where it isn't the end of a longer number: no digit stands before it, and no decimal sign that follows a digit. A right chart may hold any number in a coordinate, a length, a path or an identifier that the part makes up itself. So where an expected text that is only a number (digits, with signs, separators or `%`) is found only in one of these, the driver builds the same chart once more, on a new page that never held a build with the hidden input and with nothing left in script state or storage, with `null` in the place of each hidden value, part and partial count and of every entry in `texts`, whatever it holds: what stands at the same place there too doesn't count, and what is gone or changed does. An identifier that also differs between two builds with the same input, each made on a new page of its own with nothing left in script state or storage, is partly drawn at random: it is excused only where the expected text doesn't stand at that place again in the second of these. Where it stands there again, it counts. Any other text, such as a name, an address, a wording or `40K`, counts in these places as everywhere else |
| `whyNot` | the `data-missing` word of each part without a number, in record and part order: `hidden`, `unknown`, `none` or `unreadable`; on a chart that is not split, of each value without one |
| `marksSeen` | whether every mark is at least 2 CSS pixels long |
| `markTones` | per part, the `data-tone` of its marks |
| `rows` | per record, its name and the value of each part, or its one value where the chart is not split, as written (a number when it is digits alone, or digits with group signs or a minus sign as the page's language writes them), or `null` where the value or the name is said to be missing or unreadable (`data-missing`) |
| `totals` | per record, the written total, or `null` when none is given |
| `partial` | per record, `[used, of]` of the count of parts beside the total (RC-17), or `null`; always `null` for a record with no total, whether or not a count of parts is written there |
| `covered` | per record, `[used, of]` of the host's partial count (`coverage`) beside the total, or beside the value where the chart is not split, or in its place when there is none, or `null` |
| `countsToldApart` | whether, in each record with both counts, each count is written with words of its own that differ from those of the other |
| `namedBeside` | the pairs of record and part named in the visible words beside the drawing, without the sentence of RC-19, without the latest value of a line and the name written with it, and without the words that a record is drawn longer than its total or that only name a mark shorter, from the baseline outward, than its sign (RC-16), in the order of the records, whatever order the words name the records in (no rule asks one), and among the pairs of one record in the order of the words; where a record is said without a name, all in the order of the words; a record named as a whole stands alone, and so does every record of a chart that is not split; a record that is said without a name, as one with a hidden name is, stands as `null`; a part named once for several records comes last, as their number and the part |
| `patternsClear` | whether the two shades of each pattern are at least 3:1 to each other, each pattern repeats within its column, and no two differ only by the width of stripes; one plain part passes, as it has no two shades |
| `drawnLonger` | the records that the visible words say are drawn longer than their total |
| `longerSaid` | whether every record whose stack, as measured, is more than one CSS pixel longer than its total on the scale of the others is named in words that say so, and no record whose stack is not longer is; a record longer by one pixel or less may be named or not; `true` when no stack is longer |
| `leftOutCount` | the number of values that the visible words say are left out, written as a digit or as a word; `0` when they say none |
| `summaryNames` | the part names in the sentence of RC-19, in order, read without opening anything |
| `summarySums` | the number that sentence gives for each part, in the order of the key |
| `summaryPartial` | per part, `[used, of]` that the sentence gives, or `null` |
| `summaryOwnPartial` | each statement in that sentence of how many records are partial by the host's own count, as `[partial, counted]`; an empty list when it has none |
| `toneSaid` | per part, its tone when assistive technology gets words that say it with that part (the tone word, or the implementation's wording for it), else `null` |
| `recordTonesMarked` | per record, the `data-tone` of its mark and of its item in the list or its row in the table, `null` where there is none |
| `recordToneSaid` | per record, its tone when assistive technology gets words that say it with that record, as a name, a description or an announcement (the tone word, or the implementation's wording for it), else `null` |
| `recordLooksToned` | per record, whether what a sighted reader gets of the record, its mark and its item or row, differs from what a second build of the case gives, in which no record is given a tone: in colour, shape, pattern, outline or a word |
| `foldKeyboard` | whether the values table opens with the keyboard from a closed control |
| `foldCloses` | whether, once the table was opened so, the keyboard alone can put it out of sight again, by that control or by one that the chart then gives in its place; `false` where `foldKeyboard` is `false` |
| `recordMarks` | per record, how many marks are drawn for it, whatever their length; on a line, its points |
| `saidNotDrawn` | of the records that have a number, the names of those that the chart's words say are not drawn, with every control open, in record order; `null` for one that is said without a name |
| `strokes` | on a line, for each unbroken stroke, in record order, the places of the records it joins; a lone mark is a stroke of one record |
| `latestValue` | the number that a line writes as its latest value, read without opening anything, or `null` |
| `latestName` | the record name written with that latest value, or `null` where none is |
| `chartName` | the name that assistive technology gets for the chart as one figure, or `null` |
| `captionSeen` | whether the name that `label` gives is in sight as the chart's caption: drawn larger than one CSS pixel each way, not clipped away, not off the screen and not transparent. Other words that repeat the name, those of a control say, don't count. It is judged by what is drawn, not by what the chart says of itself |
| `captionSeenBefore` | `captionSeen` as read before the last `set` |
| `saidMissing` | the records that words in sight, with nothing opened, say have no value or only a partial count, by name, in record order, each once; a list item that says so counts, and so does a line beside the drawing; `null` for one that is said without a name. That a value is said to be hidden does not make its record one of them, also where the lists hold a partial count for it; it is one where such words say besides that the record has a partial count or that a part of it is missing |
| `itemSeries` | per record, the `data-series` of its list item, `null` where it has none |
| `partSigns` | in the form `parts`, whether each part drawn and the list item of its record show one and the same sign (a pattern, a shape or a number, not colour alone), seen whole with nothing opened, and no two records have the same sign. Where a part is drawn too narrow for its sign, so that a line beside the drawing explains it, the case is reported as incomplete, naming this key |
| `heightsBefore` | on a line, per record, how high its point stood before the last `set`, with zero where the point of the record to which that `set` gives the value 0 stands afterwards: one less the distance of its point below the highest point before the `set`, divided by the distance of that zero point below the highest point after it; distances are vertical, between the middles of the points. Where the room that the part has for its points, from the lowest place that a point can have to the highest, has another height after the `set`, the distance of the zero point is first multiplied by the height of that room before the `set` and divided by its height after it. The driver reads the two heights from the part, for example from the box of the plot less its padding or from the axis line, and never works them out from where the points stand or from the expected heights; where the scale ends at another value after the `set`, for example at 150 in place of 110, the distance is also multiplied by that value and divided by the one before; where it can't read them, the case is reported as incomplete, naming this key. Where zero isn't below the highest point after the `set`, every record gives `null`; rounded to two decimals; `null` where the record had no point; a height within 0.015 of the expected one, or less than one CSS pixel from it (the difference times the distance of zero below the highest point, as worked out for the drawing before the `set`), is returned as that one. Where the page gives no layout, the case is reported as not run |
| `shares` | per record, the length of its part along the drawing, or its angle on a round one, divided by that of all parts together, gaps not counted, rounded to two decimals; `0` where it has no part; a share within 0.015 of the expected one, or less than one CSS pixel from it along the drawing, is returned as that one. A driver that can't read the drawing's lengths or angles reports the case as incomplete, naming the key. Where the page gives no layout, the case is reported as not run |
| `nameWhy` | for each record whose text says that it has no name, in record order, the reason given: `hidden`, `unknown` or `none` |
| `targetDrawn` | whether a target is drawn |
| `targetWritten` | the name and the number that the chart's words give for the target, with every control open, as `[name, number]`, or `null`; a name it lacks is `null` |
| `targetRefused` | whether the words say that the target is not shown |
| `restTakesNoToned` | whether every record with a tone has an item of its own in the list and a part of its own in the drawing |
| `restAfterSix` | whether each of the first six records without a tone has an item and a part of its own |
| `restNamed` | whether each part drawn for several records is named as the rest (*Other*, or the implementation's wording for it) with a number equal to the number of records that have no part of their own in the drawing; `true` when no part is drawn so |
| `restCounted` | where one part of the drawing stands for several records (the rest) and one of these has no value, whether that part gives its partial count, with the numbers that those records give; `true` where the drawing has no such part, or each of its records has a value |
| `toneWithoutColour` | per record, its tone when it can be told, without opening anything and without colour, from what is visible (the tone word or the implementation's wording for it, or a shape or pattern that stands for that tone alone), else `null` |
| `text` | the expected texts that the visible words of the chart contain |
| `linkNames` | by record, the name that assistive technology gets for the record's link in the list or the table, the same in both; `null` where the name is the words that say, in the place of the name, that the record has none; a tone word that the part writes before the record's name is left out |
| `linkTargets` | by record, the full address that a press on the record's link in the text follows; a record without a link is not in the answer |
| `linksReached` | the records whose link the keyboard reaches, smallest number first |
| `valueRead` | the records with a link whose list item or table row also gives assistive technology the value, or says that it is missing or unreadable, outside the link |
| `listLinks` | the records whose list item holds their link |
| `tableLinks` | the records whose table row holds their link |
| `unlinked` | the records that the list or the table names without a link there |
| `otherLinked` | whether the part drawn as the rest has a link, as an item of the list or as a press on its mark |
| `rowRefused` | the records whose item or row says that its link is not allowed, smallest number first |
| `rowOrigins` | by record, the origin (scheme, host and port) written beside its link; where several stand there, all of them, in order, with a space between. Only beside a link that leads to the page's own origin and isn't a link object of kind `address` is that origin left out of the answer, since RV-7 permits it there |
| `rowWarnings` | the records whose item or row says that the link's text names another address |
| `marksDrawn` | how many marks the chart draws for records, or for their parts where they are split |
| `markPressSafe` | whether a press on the middle of each mark, one after another in the order of the records, follows the link of that same record as it is in the text, or nothing |
| `drawingStops` | how many places inside the drawing the keyboard stops on |
| `drawingTold` | whether assistive technology gets anything from inside the drawing |
| `linksInItem` | by record, the number of links in its list item or table row |
| `noHandle` | whether no page opened by a press on a record's link, in the text or on a mark, gets a handle on this one |
| `originOnly` | whether following a record's link, from the text or from a mark, sends no referrer beyond the origin of this page |
| `askedFor` | whether the chart asked for a link's address, in a request of any kind, before anybody pressed it |
| `saysOpens` | whether the words of the control that keeps the table tell a reader that a record behind it can be opened; `false` where there is no control. A person judges it, as said below |
| `saysOpensBeside` | `saysOpens` of the second chart of the page |
| `saysOpensBefore` | `saysOpens` as read before the last `set` |
| `linkNamesBefore` | `linkNames` as read before the last `set` |
| `focusBefore` | `focusOn` as read after `focus` and before the next step |
| `focusInSight` | whether the link that has the keyboard focus is wholly in sight; `false` when no link has it |
| `focusOn` | where the keyboard focus is after the last step: `["link", n]` on the link of the record at place n; `"part"` on the chart, or on its list or table, which then has the chart's name; `"page"` on neither, such as the top of the page |

**Judged by a person:** `saysOpens`, and so `saysOpensBeside` and `saysOpensBefore`. Setup: build the case, and a
second build of it, as it stands after the last step, without `links`. Steps: read the words of the control that keeps
the table in both. Judged: whether the words in the first tell a reader that a record behind the control can be opened.
Other words that come with the links, such as a count or a note of refused addresses, do not count, and a change of the
words alone proves nothing. A driver that can't have this judged reports the case as incomplete, naming the key, and
never as passed.

A case on `line` or `parts`, or with an empty `partLabels`, reads `rows` as each record's name and its one value, or
`null` where that value is said to be missing or unreadable, and `keys` as for any chart.

**Web only:** `keys`, `marks`, `itemSeries`, `markTones`, `recordTonesMarked`, `noElement`, `drawingStops`, `noHandle`, `originOnly`. A case with a key that a driver on another
platform cannot read is reported as incomplete, with the name of each such key, and never as passed.

## Faulty samples

Each sample MUST fail the keys of its line that the case asks, in every case of its line.

| Faulty sample | Cases | Keys |
|---|---|---|
| draws a key for each record | `columns-one-order-one-key` `bars-say-every-part-and-total` | `keys` |
| makes each mark an image | `columns-one-order-one-key` | `images` |
| takes the longest record from the raw lists | `hidden-part-counts-nowhere` `a-hidden-record-drops-the-host-total` `an-entry-for-the-record-hides-every-part` | `drawnLonger` `scaleKept` |
| calls every missing part no value | `hidden-part-counts-nowhere` `hidden-true-counts-nowhere` `unknown-part-says-so` `unreadable-part-is-not-zero` `a-number-that-is-not-finite-counts-nowhere` `a-number-is-not-a-list` | `whyNot` |
| calls a missing part unreadable | `columns-missing-part-is-not-zero` `bars-missing-part-is-not-zero` `a-shorter-list-is-missing` `whole-record-missing` | `whyNot` |
| draws marks to scale however small | `a-very-small-part-is-seen-and-signed-or-named` `a-record-too-short-for-its-marks` | `marksSeen` |
| names a part once already at three records | `a-part-small-in-three-records-is-signed-or-named` | `signOrName` |
| shows a hidden value in a label | `hidden-part-counts-nowhere` `hidden-true-counts-nowhere` `a-hidden-part-drops-the-host-total` `a-hidden-record-drops-the-host-total` `a-hidden-record-tells-nothing-of-its-list` `columns-hidden-record-tells-nothing-of-its-list` | `nowhere` |
| takes a number that is not finite as a value | `a-number-that-is-not-finite-counts-nowhere` | `marks` `rows` `totals` |
| lists the parts in another order | `columns-one-order-one-key` `bars-say-every-part-and-total` `order-kept-when-the-first-part-is-zero` | `key` `marks` |
| heads the text in another order | `columns-one-order-one-key` `bars-say-every-part-and-total` `order-kept-when-the-first-part-is-zero` | `partOrder` `rows` |
| drops a part that is zero everywhere from the key | `a-part-zero-everywhere-stays-in-the-key` `a-part-with-nothing-to-add-has-no-sum` | `key` |
| swaps two colours in the key | `columns-one-order-one-key` `order-kept-when-the-first-part-is-zero` `toned-parts` `a-seventh-part-is-drawn` | `coloursMatch` |
| gives two parts of one tone the same sign | `two-parts-of-one-tone` | `signsMatch` |
| repeats a sign after the sixth part | `a-seventh-part-is-drawn` | `signsMatch` |
| groups the parts after the sixth | `a-seventh-part-is-drawn` | `key` `marks` |
| merges two parts of one name | `two-parts-of-one-name` | `key` `marks` |
| writes its own total over the host's | `host-wording` | `totals` |
| does not say that a record is drawn longer | `a-record-too-short-for-its-marks` | `longerSaid` |
| names narrow marks instead of using a pattern | `a-month-of-narrow-columns` | `namedBeside` |
| calls a zero part missing beside the drawing | `columns-missing-part-is-not-zero` | `namedBeside` |
| gives a sum of zero for a part with nothing to add | `a-part-with-nothing-to-add-has-no-sum` | `summarySums` |
| drops a value past the last part without a word | `a-longer-list-is-counted` | `leftOutCount` |
| reads a single number as the first part | `a-number-is-not-a-list` | `marks` `rows` `totals` |
| drops the partial count of the host | `coverage-stands-with-the-total` `coverage-beside-a-missing-part` `coverage-on-columns-names-the-record` `a-hidden-part-hides-the-count-of-its-record` `a-count-stays-when-a-figure-is-absent-for-another-reason` `columns-name-a-record-once-for-both-counts` | `covered` |
| writes the count of a hidden figure | `a-hidden-record-shows-no-count` `a-hidden-part-hides-the-count-of-its-record` | `covered` `nowhere` |
| counts a withheld record as partial | `a-hidden-record-shows-no-count` `a-hidden-part-hides-the-count-of-its-record` `columns-give-no-count-of-a-hidden-record` | `summaryOwnPartial` |
| hides the count of any absent figure | `a-count-stays-when-a-figure-is-absent-for-another-reason` | `covered` |
| names a record twice for its two counts | `columns-name-a-record-once-for-both-counts` | `namedBeside` |
| writes the count of a hidden figure on columns only | `columns-give-no-count-of-a-hidden-record` | `covered` `nowhere` |
| names a record again for a withheld count | `columns-give-no-count-of-a-hidden-record` | `namedBeside` |
| reads only one spelling of hidden for the count | `columns-give-no-count-of-a-hidden-record` | `covered` `summaryOwnPartial` `nowhere` |
| drops the host's count where there is no total | `coverage-beside-a-missing-part` | `covered` |
| shows the host's count when nothing is missing | `coverage-beside-a-missing-part` | `covered` |
| gives the host's count as the count of parts | `coverage-stands-with-the-total` `coverage-beside-a-missing-part` `a-hidden-part-hides-the-count-of-its-record` `columns-name-a-record-once-for-both-counts` | `partial` |
| writes two bare counts | `coverage-beside-a-missing-part` `columns-name-a-record-once-for-both-counts` | `countsToldApart` |
| names no record for the host's count | `coverage-on-columns-names-the-record` | `namedBeside` |
| reads only a list of absences | `an-entry-for-the-record-hides-every-part` `a-hidden-record-drops-the-host-total` `a-hidden-record-gives-no-total-of-its-own` | `marks` `rows` `totals` `nowhere` `whyNot` |
| keeps the wide drawing after a resize | `the-key-follows-a-narrower-width` | `signsMatch` |
| lets a sum with a partial record look whole | `coverage-beside-a-missing-part` `sentence-says-a-record-is-partial` `coverage-on-columns-names-the-record` `a-hidden-part-hides-the-count-of-its-record` `a-count-stays-when-a-figure-is-absent-for-another-reason` | `summaryOwnPartial` |
| says it once for each part | `coverage-beside-a-missing-part` `sentence-says-a-record-is-partial` `coverage-on-columns-names-the-record` | `summaryOwnPartial` |
| counts a partial record that adds nothing | `coverage-beside-a-missing-part` | `summaryOwnPartial` |
| says a record is partial when none is | `sentence-says-nothing-when-no-record-is-partial` | `summaryOwnPartial` |
| gives a tone by colour alone | `a-part-tone-is-said-in-words` | `toneSaid` |
| writes an unknown tone word | `a-part-tone-is-said-in-words` | `toneSaid` `markTones` `nowhere` |
| reads an entry for the whole record only when it says hidden | `an-unknown-entry-for-the-record-is-unknown-for-every-part` | `whyNot` |
| draws a mark for a part of zero | `columns-one-order-one-key` `a-part-zero-everywhere-stays-in-the-key` | `marks` |
| numbers the marks by what is drawn | `order-kept-when-the-first-part-is-zero` | `marks` |
| tells the parts apart by colour alone | `columns-one-order-one-key` `bars-say-every-part-and-total` `order-kept-when-the-first-part-is-zero` `toned-parts` `two-parts-of-one-tone` `a-seventh-part-is-drawn` `a-month-of-narrow-columns` `a-part-small-in-many-records-is-signed-or-named` | `signsMatch` |
| scales each record to the full length | `columns-one-order-one-key` `bars-say-every-part-and-total` `a-very-small-part-is-seen-and-signed-or-named` `an-entry-for-the-record-hides-every-part` `a-hidden-record-drops-the-host-total` | `lengths` |
| gives no total | `columns-one-order-one-key` `bars-say-every-part-and-total` `a-part-zero-everywhere-stays-in-the-key` `columns-missing-part-is-not-zero` `bars-missing-part-is-not-zero` `whole-record-missing` `a-shorter-list-is-missing` `hidden-part-counts-nowhere` `unreadable-part-is-not-zero` `below-zero-part-keeps-its-number` `a-longer-list-is-counted` `a-number-is-not-a-list` `coverage-beside-a-missing-part` | `totals` |
| shows the values table without a control | `columns-one-order-one-key` | `foldKeyboard` |
| lets a very small part vanish | `a-very-small-part-is-seen-and-signed-or-named` `a-record-too-short-for-its-marks` | `marks` |
| adds length for the smallest mark | `a-very-small-part-is-seen-and-signed-or-named` | `lengths` |
| does not name a part too small for its sign | `a-very-small-part-is-seen-and-signed-or-named` `a-part-small-in-many-records-is-signed-or-named` | `signOrName` |
| names every small mark of many records | `a-part-small-in-many-records-is-signed-or-named` | `signOrName` |
| does not say where the small marks are read | `a-part-small-in-many-records-is-signed-or-named` | `signOrName` |
| draws patterns that differ only in the width of stripes | `a-month-of-narrow-columns` | `patternsClear` |
| keeps the old key when the marks change to patterns | `the-key-follows-a-narrower-width` | `signsMatch` |
| takes a missing part for zero | `columns-missing-part-is-not-zero` `bars-missing-part-is-not-zero` `a-shorter-list-is-missing` `hidden-part-counts-nowhere` `unreadable-part-is-not-zero` `unknown-part-says-so` `a-hidden-part-drops-the-host-total` | `rows` `partial` |
| draws a mark for a missing part | `columns-missing-part-is-not-zero` `bars-missing-part-is-not-zero` `hidden-part-counts-nowhere` `hidden-true-counts-nowhere` `unreadable-part-is-not-zero` `below-zero-part-keeps-its-number` | `marks` |
| takes a missing record for zeros | `whole-record-missing` | `rows` `totals` `summaryPartial` |
| draws a mark for a missing record | `whole-record-missing` | `marks` |
| says what is missing only behind the control | `columns-missing-part-is-not-zero` `whole-record-missing` `below-zero-part-keeps-its-number` `hidden-part-counts-nowhere` | `namedBeside` |
| counts a hidden value in the sum | `hidden-part-counts-nowhere` `hidden-true-counts-nowhere` `a-hidden-part-drops-the-host-total` | `totals` `summarySums` `rows` `lengths` |
| drops the number of a value below zero | `below-zero-part-keeps-its-number` | `rows` |
| takes a value below zero from the total | `below-zero-part-keeps-its-number` | `totals` `partial` |
| says no sentence | `columns-one-sentence` `bars-one-sentence` `columns-missing-part-is-not-zero` `hidden-part-counts-nowhere` | `summaryNames` `summarySums` |
| gives a partial sum as if complete | `columns-missing-part-is-not-zero` `whole-record-missing` | `summaryPartial` |
| says values are missing when none is | `columns-one-sentence` `bars-one-sentence` | `summaryPartial` |
| writes its own number over the host's wording | `host-wording` | `rows` |
| takes the tone of the record | `toned-parts` `two-parts-of-one-tone` `record-tones-give-parts-no-tone` | `markTones` `toneSaid` |
| writes the host total beside a hidden part | `a-hidden-part-drops-the-host-total` `hidden-part-counts-nowhere` | `totals` `nowhere` |
| writes the host total where there is no total | `a-hidden-record-drops-the-host-total` `a-record-with-no-total-drops-the-host-total` `an-entry-for-the-record-hides-every-part` `a-hidden-record-gives-no-total-of-its-own` | `totals` `nowhere` |
| counts a wholly hidden record in the sums and scale | `an-entry-for-the-record-hides-every-part` `a-hidden-record-drops-the-host-total` | `scaleKept` `summarySums` `summaryPartial` |
| hides the count only where a hidden number is given | `a-hidden-null-shows-no-count` | `covered` `summaryOwnPartial` `nowhere` |
| takes a reason from a list on a chart that is not split | `a-list-without-a-hidden-item-gives-no-reason` | `whyNot` |
| keeps room on the scale for a hidden number | `hidden-part-counts-nowhere` `a-hidden-record-drops-the-host-total` `an-entry-for-the-record-hides-every-part` | `scaleKept` |
| keeps room on the scale for a hidden number | `hidden-true-counts-nowhere` `a-hidden-part-drops-the-host-total` `a-hidden-record-gives-no-total-of-its-own` `a-hidden-record-shows-no-count` `a-hidden-part-hides-the-count-of-its-record` `a-hidden-first-part-hides-the-count-of-its-record` `a-hidden-middle-part-hides-the-count-of-its-record` `a-part-hidden-later-takes-the-count-along` `columns-give-no-count-of-a-hidden-record` `a-hidden-record-tells-nothing-of-its-list` `columns-hidden-record-tells-nothing-of-its-list` `a-hidden-number-keeps-its-partial-count-back-bars` `a-hidden-number-keeps-its-partial-count-back-columns` `a-hidden-item-keeps-the-partial-count-back-bars` `a-hidden-item-keeps-the-partial-count-back-columns` `a-value-hidden-later-takes-its-partial-count-along-bars` `a-value-hidden-later-takes-its-partial-count-along-columns` `a-hidden-caption-still-names-the-chart-bars` `a-hidden-caption-still-names-the-chart-columns` `a-hidden-item-hides-a-readable-value` `a-hidden-item-hides-a-readable-value-on-columns` | `scaleKept` |
| keeps room on the scale for a hidden number | `a-hidden-number-keeps-its-partial-count-back-parts` `a-hidden-item-keeps-the-partial-count-back-parts` `a-value-hidden-later-takes-its-partial-count-along-parts` `a-hidden-caption-still-names-the-chart-parts` `a-hidden-item-hides-a-readable-value-on-parts` | `wholeKept` |
| keeps room on the scale for a hidden number | `link/a-hidden-value-has-no-link-bars` | `scaleKept` |
| keeps room on the scale for a hidden number | `link/a-hidden-value-has-no-link-columns` | `scaleKept` |
| keeps room on the scale for a hidden number | `link/a-hidden-value-has-no-link-parts` | `wholeKept` |
| keeps room on the scale for a hidden number | `link/a-link-of-a-hidden-value-changes-no-control-columns` | `scaleKept` |
| keeps room on the scale for a hidden number | `link/a-split-record-hidden-as-a-whole-has-no-link-bars` | `scaleKept` |
| keeps room on the scale for a hidden number | `link/a-split-record-hidden-as-a-whole-has-no-link-columns` | `scaleKept` |
| keeps room on the scale for a hidden number | `link/a-split-record-with-one-hidden-part-keeps-the-link-bars` | `scaleKept` |
| keeps room on the scale for a hidden number | `link/a-split-record-with-one-hidden-part-keeps-the-link-columns` | `scaleKept` |
| keeps room on the scale for a hidden number | `link/a-split-record-with-all-parts-hidden-has-no-link-bars` | `scaleKept` |
| keeps room on the scale for a hidden number | `link/a-split-record-with-all-parts-hidden-has-no-link-columns` | `scaleKept` |
| draws no stack beside a hidden record | `an-entry-for-the-record-hides-every-part` `a-hidden-record-drops-the-host-total` | `lengths` `marks` `scaleKept` |
| draws no stack beside a hidden record | `link/a-split-record-hidden-as-a-whole-has-no-link-bars` | `scaleKept` |
| draws no stack beside a hidden record | `link/a-split-record-hidden-as-a-whole-has-no-link-columns` | `scaleKept` |
| splits a line or parts by the part names | `link/a-hidden-value-has-no-link-parts` | `wholeKept` |
| draws the parts of a record all the same length | `columns-one-order-one-key` `bars-say-every-part-and-total` | `partLengths` |
| gives a seventh part a colour of its own | `a-seventh-part-is-drawn` | `firstColourAgain` |
| reads an empty list of part names as split | `an-empty-list-of-part-names-is-none` | `keys` `rows` |
| splits a line or parts by the part names | `a-line-ignores-part-names` `parts-ignore-part-names` | `rows` `nowhere` |
| falls back to the tone of the record | `record-tones-give-parts-no-tone` | `markTones` `toneSaid` |
| reads a part name as markup | `markup-in-host-text-is-text` | `key` `partOrder` `noElement` |
| reads a text as markup in the drawing | `markup-in-host-text-is-text` | `noElement` |
| reads a host wording as markup | `markup-in-host-text-is-text` | `rows` `noElement` |
| counts the values left out of a hidden record | `a-hidden-record-tells-nothing-of-its-list` `columns-hidden-record-tells-nothing-of-its-list` | `leftOutCount` |
| says an entry of a hidden record is unreadable | `a-hidden-record-tells-nothing-of-its-list` `columns-hidden-record-tells-nothing-of-its-list` | `whyNot` |
| says a hidden part is unreadable | `a-hidden-record-tells-nothing-of-its-list` | `whyNot` |
| shows what was given beside a hidden entry | `a-line-shows-nothing-given-where-hidden` `parts-show-nothing-given-where-hidden` | `rows` `nowhere` |
| shows a number beside a hidden item | `a-hidden-item-hides-a-readable-value` `a-hidden-item-hides-a-readable-value-on-columns` `a-hidden-item-hides-a-readable-value-on-a-line` `a-hidden-item-hides-a-readable-value-on-parts` | `rows` `whyNot` `nowhere` |
| takes any list in absences as hidden | `a-hidden-item-hides-a-readable-value` `a-hidden-item-hides-a-readable-value-on-columns` `a-hidden-item-hides-a-readable-value-on-a-line` `a-hidden-item-hides-a-readable-value-on-parts` | `rows` `whyNot` |
| reads a wording that is not a list on a split chart | `a-wording-that-is-not-a-list-is-none` `columns-hidden-record-tells-nothing-of-its-list` | `rows` `totals` `nowhere` |
| reads a list of wordings where the chart is not split | `a-list-of-wordings-is-none-on-a-line` | `rows` `nowhere` |
| names a mark that is not there | `a-very-small-part-is-seen-and-signed-or-named` | `signOrName` |

### Charts that are not split

One line for each case that a sample fails, with exactly the keys that it fails there. A sample passes every case that
this section names and for which it has no line here.

| Faulty sample | Case | Keys |
|---|---|---|
| scales each record to the full length | `bars-not-split-say-what-is-not-drawn` | `lengths` |
| scales each record to the full length | `columns-not-split-with-a-missing-value-and-a-partial-count` | `lengths` |
| scales each record to the full length | `columns-not-split-with-a-value-below-zero` | `lengths` |
| takes a missing record for zeros | `bars-not-split-say-what-is-not-drawn` | `rows` `whyNot` |
| takes a missing record for zeros | `columns-not-split-with-a-missing-value-and-a-partial-count` | `rows` `namedBeside` |
| takes a missing record for zeros | `a-line-breaks-at-a-gap` | `strokes` `latestValue` `latestName` |
| draws a mark for a missing record | `bars-not-split-say-what-is-not-drawn` | `recordMarks` |
| draws a mark for a missing record | `columns-not-split-with-a-missing-value-and-a-partial-count` | `recordMarks` |
| draws a mark for a missing record | `a-line-breaks-at-a-gap` | `strokes` `latestValue` `latestName` |
| says what is missing only behind the control | `columns-not-split-with-a-missing-value-and-a-partial-count` | `namedBeside` |
| drops the number of a value below zero | `bars-not-split-say-what-is-not-drawn` | `rows` `whyNot` |
| drops the number of a value below zero | `columns-not-split-with-a-value-below-zero` | `rows` |
| drops the partial count of the host | `bars-not-split-say-what-is-not-drawn` | `covered` |
| drops the partial count of the host | `columns-not-split-with-a-missing-value-and-a-partial-count` | `covered` |
| calls a missing part unreadable | `bars-not-split-say-what-is-not-drawn` | `whyNot` |
| shows the host's count when nothing is missing | `bars-not-split-say-what-is-not-drawn` | `covered` |
| shows the host's count when nothing is missing | `columns-not-split-with-a-missing-value-and-a-partial-count` | `covered` |
| names no record for the host's count | `columns-not-split-with-a-missing-value-and-a-partial-count` | `namedBeside` |
| takes a missing record for zeros | `a-line-says-which-records-have-missing-values` | `namedBeside` |
| says what is missing only behind the control | `a-line-says-which-records-have-missing-values` | `namedBeside` |
| drops the partial count of the host | `a-line-says-which-records-have-missing-values` | `covered` |
| shows the host's count when nothing is missing | `a-line-says-which-records-have-missing-values` | `covered` |
| names no record for the host's count | `a-line-says-which-records-have-missing-values` | `namedBeside` |
| starts the scale at the lowest value | `columns-one-order-one-key` | `lengths` |
| starts the scale at the lowest value | `bars-say-every-part-and-total` | `lengths` |
| starts the scale at the lowest value | `a-very-small-part-is-seen-and-signed-or-named` | `lengths` |
| starts the scale at the lowest value | `hidden-part-counts-nowhere` | `lengths` |
| starts the scale at the lowest value | `an-entry-for-the-record-hides-every-part` | `lengths` |
| starts the scale at the lowest value | `a-hidden-part-drops-the-host-total` | `lengths` |
| starts the scale at the lowest value | `a-hidden-record-drops-the-host-total` | `lengths` |
| starts the scale at the lowest value | `bars-not-split-say-what-is-not-drawn` | `lengths` |
| starts the scale at the lowest value | `columns-not-split-with-a-missing-value-and-a-partial-count` | `lengths` |
| starts the scale at the lowest value | `columns-not-split-with-a-value-below-zero` | `lengths` |
| draws a value below zero like one above it | `below-zero-part-keeps-its-number` | `marks` |
| draws a value below zero like one above it | `bars-not-split-say-what-is-not-drawn` | `recordMarks` `lengths` `saidNotDrawn` |
| draws a value below zero like one above it | `columns-not-split-with-a-value-below-zero` | `recordMarks` `lengths` `saidNotDrawn` |
| draws a value below zero like one above it | `a-line-breaks-at-a-gap` | `strokes` |
| does not say which records are not drawn | `bars-not-split-say-what-is-not-drawn` | `saidNotDrawn` |
| does not say which records are not drawn | `columns-not-split-with-a-value-below-zero` | `saidNotDrawn` |
| names no record whose value is missing | `columns-not-split-with-a-missing-value-and-a-partial-count` | `namedBeside` |
| names no record whose value is missing | `a-line-says-which-records-have-missing-values` | `namedBeside` |
| joins a line across a gap | `a-line-breaks-at-a-gap` | `strokes` |
| does not mark a value alone between two gaps | `a-line-breaks-at-a-gap` | `strokes` |
| writes no latest value | `a-line-breaks-at-a-gap` | `latestValue` `latestName` |
| writes no latest value | `a-line-says-which-records-have-missing-values` | `latestValue` |
| takes the last record for the latest | `a-line-breaks-at-a-gap` | `latestValue` `latestName` |
| leaves the name off the latest value | `a-line-breaks-at-a-gap` | `latestName` |
| gives the chart no name | `a-missing-name-is-said-with-its-reason` | `chartName` |
| gives the chart no name | `no-record-says-the-name-and-the-empty-text-bars` | `chartName` |
| gives the chart no name | `no-record-says-the-name-and-the-empty-text-line` | `chartName` |
| gives no reason for a missing name | `a-missing-name-is-said-with-its-reason` | `nameWhy` |
| drops a record without a name | `a-missing-name-is-said-with-its-reason` | `rows` `nameWhy` |
| takes a missing record for zeros | `a-hidden-name-is-not-said-beside-the-latest-value` | `rows` `latestValue` `namedBeside` |
| takes a missing record for zeros | `a-hidden-name-is-not-said-among-those-with-a-missing-value` | `rows` `namedBeside` |
| draws a mark for a missing record | `a-hidden-name-is-not-said-beside-the-latest-value` | `latestValue` |
| says what is missing only behind the control | `a-hidden-name-is-not-said-beside-the-latest-value` | `namedBeside` |
| says what is missing only behind the control | `a-hidden-name-is-not-said-among-those-with-a-missing-value` | `namedBeside` |
| drops the number of a value below zero | `a-hidden-name-is-not-said-among-those-not-drawn` | `rows` |
| draws a value below zero like one above it | `a-hidden-name-is-not-said-among-those-not-drawn` | `saidNotDrawn` |
| does not say which records are not drawn | `a-hidden-name-is-not-said-among-those-not-drawn` | `saidNotDrawn` |
| names no record whose value is missing | `a-hidden-name-is-not-said-beside-the-latest-value` | `namedBeside` |
| names no record whose value is missing | `a-hidden-name-is-not-said-among-those-with-a-missing-value` | `namedBeside` |
| writes no latest value | `a-hidden-name-is-not-said-beside-the-latest-value` | `latestValue` |
| takes the last record for the latest | `a-hidden-name-is-not-said-beside-the-latest-value` | `latestValue` |
| drops a record without a name | `a-hidden-name-is-not-said-among-those-not-drawn` | `rows` |
| drops a record without a name | `a-hidden-name-is-not-said-beside-the-latest-value` | `rows` |
| drops a record without a name | `a-hidden-name-is-not-said-among-those-with-a-missing-value` | `rows` |
| writes a hidden name into an attribute | `a-hidden-name-is-not-said-among-those-not-drawn` | `nowhere` |
| writes a hidden name into an attribute | `a-hidden-name-is-not-said-beside-the-latest-value` | `nowhere` |
| writes a hidden name into an attribute | `a-hidden-name-is-not-said-among-those-with-a-missing-value` | `nowhere` |
| knows a hidden name by its reason alone | `a-hidden-name-is-not-said-among-those-with-a-missing-value` | `rows` `namedBeside` `nowhere` |
| names a record with a hidden name among those not drawn | `a-hidden-name-is-not-said-among-those-not-drawn` | `saidNotDrawn` `nowhere` |
| names a record with a hidden name beside its latest value | `a-hidden-name-is-not-said-beside-the-latest-value` | `latestName` `nowhere` |
| names a record with a hidden name among those with a missing value | `a-hidden-name-is-not-said-among-those-with-a-missing-value` | `namedBeside` `nowhere` |
| draws no target | `a-target-is-drawn-and-written-columns` | `targetDrawn` |
| draws no target | `a-target-is-drawn-and-written-line` | `targetDrawn` |
| does not write the target | `a-target-is-drawn-and-written-columns` | `targetWritten` |
| does not write the target | `a-target-is-drawn-and-written-line` | `targetWritten` |
| writes the target without its name | `a-target-is-drawn-and-written-columns` | `targetWritten` |
| writes the target without its name | `a-target-is-drawn-and-written-line` | `targetWritten` |
| draws a target it cannot use | `a-target-that-cannot-be-used-is-said` | `targetDrawn` |
| drops a target it cannot use without a word | `a-target-that-cannot-be-used-is-said` | `targetRefused` |
| takes a toned record into the rest | `the-rest-takes-no-toned-record` | `restTakesNoToned` |
| groups the rest after the third record | `the-rest-takes-no-toned-record` | `restAfterSix` |
| names the rest without its number | `the-rest-takes-no-toned-record` | `restNamed` |
| gives the rest no partial count | `the-rest-takes-no-toned-record` | `restCounted` |
| tells the tone of a record by colour alone | `a-tone-is-told-without-colour-bars` | `toneWithoutColour` |
| tells the tone of a record by colour alone | `a-tone-is-told-without-colour-parts` | `toneWithoutColour` |
| tells the tone of a record by colour alone | `a-tone-is-told-without-colour-columns` | `toneWithoutColour` |
| tells the tone of a record by colour alone | `a-tone-is-told-without-colour-line` | `toneWithoutColour` |
| says nothing when there is no record | `no-record-says-the-name-and-the-empty-text-bars` | `text` |
| says nothing when there is no record | `no-record-says-the-name-and-the-empty-text-line` | `text` |
| writes a hidden name into an attribute | `a-missing-name-is-said-with-its-reason` | `nowhere` |
| calls every missing part no value | `a-hidden-value-keeps-its-partial-count-back-bars` | `whyNot` |
| calls every missing part no value | `a-hidden-value-keeps-its-partial-count-back-columns` | `whyNot` |
| calls a missing part unreadable | `a-hidden-value-keeps-its-partial-count-back-bars` | `whyNot` |
| calls a missing part unreadable | `a-hidden-value-keeps-its-partial-count-back-columns` | `whyNot` |
| gives the partial count of a hidden value | `a-hidden-value-keeps-its-partial-count-back-bars` | `covered` `nowhere` |
| gives the partial count of a hidden value | `a-hidden-value-keeps-its-partial-count-back-columns` | `covered` `nowhere` |
| gives the chart no name | `a-hidden-caption-still-names-the-chart-bars` | `chartName` |
| shows the name of a chart whose caption is hidden | `a-hidden-caption-still-names-the-chart-bars` | `captionSeen` |
| takes the name from assistive technology with the caption | `a-hidden-caption-still-names-the-chart-bars` | `chartName` |
| gives the chart no name | `a-hidden-caption-still-names-the-chart-parts` | `chartName` |
| shows the name of a chart whose caption is hidden | `a-hidden-caption-still-names-the-chart-parts` | `captionSeen` |
| takes the name from assistive technology with the caption | `a-hidden-caption-still-names-the-chart-parts` | `chartName` |
| gives the chart no name | `a-hidden-caption-still-names-the-chart-columns` | `chartName` |
| shows the name of a chart whose caption is hidden | `a-hidden-caption-still-names-the-chart-columns` | `captionSeen` |
| takes the name from assistive technology with the caption | `a-hidden-caption-still-names-the-chart-columns` | `chartName` |
| gives the chart no name | `a-hidden-caption-still-names-the-chart-line` | `chartName` |
| shows the name of a chart whose caption is hidden | `a-hidden-caption-still-names-the-chart-line` | `captionSeen` |
| takes the name from assistive technology with the caption | `a-hidden-caption-still-names-the-chart-line` | `chartName` |
| gives the chart no name | `a-caption-hidden-later-still-names-the-chart` | `chartName` |
| shows the name of a chart whose caption is hidden | `a-caption-hidden-later-still-names-the-chart` | `captionSeen` |
| takes the name from assistive technology with the caption | `a-caption-hidden-later-still-names-the-chart` | `chartName` |
| reads the caption setting only at the first drawing | `a-caption-hidden-later-still-names-the-chart` | `captionSeen` |
| never shows the caption | `a-caption-hidden-later-still-names-the-chart` | `captionSeenBefore` |
| gives the chart no name | `a-caption-shown-again-is-seen` | `chartName` |
| shows the name of a chart whose caption is hidden | `a-caption-shown-again-is-seen` | `captionSeenBefore` |
| reads the caption setting only at the first drawing | `a-caption-shown-again-is-seen` | `captionSeen` |
| never shows the caption | `a-caption-shown-again-is-seen` | `captionSeen` |
| gives the chart no name | `a-hidden-caption-still-names-a-chart-with-no-record` | `chartName` |
| says nothing when there is no record | `a-hidden-caption-still-names-a-chart-with-no-record` | `text` |
| shows the name of a chart whose caption is hidden | `a-hidden-caption-still-names-a-chart-with-no-record` | `captionSeen` |
| takes the name from assistive technology with the caption | `a-hidden-caption-still-names-a-chart-with-no-record` | `chartName` |
| takes a missing record for zeros | `parts-say-which-record-has-no-value` | `saidMissing` `rows` |
| draws a mark for a missing record | `parts-say-which-record-has-no-value` | `recordMarks` |
| says what is missing only behind the control | `parts-say-which-record-has-no-value` | `saidMissing` |
| names no record whose value is missing | `parts-say-which-record-has-no-value` | `saidMissing` |
| takes a missing record for zeros | `parts-say-which-records-have-missing-values` | `saidMissing` |
| draws a mark for a missing record | `parts-say-which-records-have-missing-values` | `recordMarks` |
| says what is missing only behind the control | `parts-say-which-records-have-missing-values` | `saidMissing` |
| drops the partial count of the host | `parts-say-which-records-have-missing-values` | `covered` |
| shows the host's count when nothing is missing | `parts-say-which-records-have-missing-values` | `covered` |
| names no record for the host's count | `parts-say-which-records-have-missing-values` | `saidMissing` |
| names no record whose value is missing | `parts-say-which-records-have-missing-values` | `saidMissing` |
| names only the first record whose value is missing | `parts-say-which-records-have-missing-values` | `saidMissing` |
| takes a missing record for zeros | `parts-with-no-value-at-all-say-every-record` | `saidMissing` `rows` |
| draws a mark for a missing record | `parts-with-no-value-at-all-say-every-record` | `recordMarks` |
| says what is missing only behind the control | `parts-with-no-value-at-all-say-every-record` | `saidMissing` |
| names no record whose value is missing | `parts-with-no-value-at-all-say-every-record` | `saidMissing` |
| names only the first record whose value is missing | `parts-with-no-value-at-all-say-every-record` | `saidMissing` |
| takes a missing record for zeros | `parts-name-a-record-of-the-rest-that-has-no-value` | `saidMissing` |
| says what is missing only behind the control | `parts-name-a-record-of-the-rest-that-has-no-value` | `saidMissing` |
| names no record whose value is missing | `parts-name-a-record-of-the-rest-that-has-no-value` | `saidMissing` |
| leaves a record of the rest that has no value unsaid | `parts-name-a-record-of-the-rest-that-has-no-value` | `saidMissing` |
| tells the parts apart by colour alone | `parts-carry-one-place-and-a-sign` | `partSigns` |
| gives two parts of one tone the same sign | `parts-carry-one-place-and-a-sign` | `partSigns` |
| counts no toned part in the place of a part | `parts-carry-one-place-and-a-sign` | `marks` `itemSeries` |
| gives the list items another place than their parts | `parts-carry-one-place-and-a-sign` | `itemSeries` |
| puts the sign on the part and not on its list item | `parts-carry-one-place-and-a-sign` | `partSigns` |
| tells the parts apart by colour alone | `parts-past-the-sixth-keep-a-place-and-a-sign-of-their-own` | `partSigns` |
| repeats a sign after the sixth part | `parts-past-the-sixth-keep-a-place-and-a-sign-of-their-own` | `partSigns` |
| takes a toned record into the rest | `parts-past-the-sixth-keep-a-place-and-a-sign-of-their-own` | `marks` `itemSeries` |
| groups the rest after the third record | `parts-past-the-sixth-keep-a-place-and-a-sign-of-their-own` | `marks` `itemSeries` |
| counts no toned part in the place of a part | `parts-past-the-sixth-keep-a-place-and-a-sign-of-their-own` | `marks` `itemSeries` |
| starts the places again after the sixth part | `parts-past-the-sixth-keep-a-place-and-a-sign-of-their-own` | `marks` `itemSeries` |
| gives the list items another place than their parts | `parts-past-the-sixth-keep-a-place-and-a-sign-of-their-own` | `itemSeries` |
| puts the sign on the part and not on its list item | `parts-past-the-sixth-keep-a-place-and-a-sign-of-their-own` | `partSigns` |
| shows the values table without a control | `a-line-keeps-its-table-behind-a-keyboard-control` | `foldKeyboard` `foldCloses` |
| takes a missing record for zeros | `a-line-keeps-its-table-behind-a-keyboard-control` | `rows` |
| cannot close the values table again | `a-line-keeps-its-table-behind-a-keyboard-control` | `foldCloses` |
| scales each record to the full length | `a-line-is-drawn-from-zero` | `heightsBefore` |
| takes a missing record for zeros | `a-line-is-drawn-from-zero` | `heightsBefore` `recordMarks` `rows` |
| draws a mark for a missing record | `a-line-is-drawn-from-zero` | `heightsBefore` `recordMarks` |
| starts the scale at the lowest value | `a-line-is-drawn-from-zero` | `heightsBefore` |
| keeps its first drawing when a value is set later | `a-line-is-drawn-from-zero` | `heightsBefore` |
| scales each record to the full length | `parts-show-shares-of-the-whole` | `shares` |
| draws a mark for a missing record | `parts-show-shares-of-the-whole` | `recordMarks` |
| starts the scale at the lowest value | `parts-show-shares-of-the-whole` | `shares` |

### Records that open

One line for each case that a sample fails, with exactly the keys that it fails there. A sample passes every case on
records that open for which it has no line here.

| Faulty sample | Case | Keys |
|---|---|---|
| takes a missing record for zeros | `link/a-missing-or-unreadable-value-keeps-the-link-bars` | `rows` |
| takes a missing record for zeros | `link/a-missing-or-unreadable-value-keeps-the-link-columns` | `rows` |
| reads an empty list of part names as split | `link/a-missing-or-unreadable-value-keeps-the-link-bars` | `rows` |
| reads an empty list of part names as split | `link/a-missing-or-unreadable-value-keeps-the-link-columns` | `rows` |
| reads an empty list of part names as split | `link/two-alike-records-are-told-apart-by-their-keys-bars` | `rows` |
| reads an empty list of part names as split | `link/two-alike-records-are-told-apart-by-their-keys-columns` | `rows` |
| shows a number beside a hidden item | `link/a-hidden-value-has-no-link-bars` | `nowhere` |
| shows a number beside a hidden item | `link/a-hidden-value-has-no-link-parts` | `nowhere` |
| shows a number beside a hidden item | `link/a-hidden-value-has-no-link-columns` | `nowhere` |
| shows a number beside a hidden item | `link/a-hidden-value-has-no-link-line` | `nowhere` |
| makes no link on a record | `link/the-name-is-the-link-bars` | `linkNames` `linkTargets` `linksReached` `valueRead` `listLinks` |
| makes no link on a record | `link/the-name-is-the-link-parts` | `linkNames` `linkTargets` `linksReached` `valueRead` `listLinks` |
| makes no link on a record | `link/the-name-is-the-link-columns` | `linkNames` `linkTargets` `linksReached` `valueRead` `tableLinks` |
| makes no link on a record | `link/the-name-is-the-link-line` | `linkNames` `linkTargets` `linksReached` `valueRead` `tableLinks` |
| makes no link on a record | `link/a-note-gives-a-table-too-parts` | `listLinks` `tableLinks` |
| makes no link on a record | `link/a-record-in-the-rest-is-linked-in-the-table-parts` | `tableLinks` `unlinked` |
| makes no link on a record | `link/a-link-object-opens-bars` | `linkNames` `linkTargets` `rowOrigins` |
| makes no link on a record | `link/a-link-object-opens-columns` | `linkNames` `linkTargets` `rowOrigins` |
| makes no link on a record | `link/fewer-addresses-than-records-bars` | `linkNames` |
| makes no link on a record | `link/fewer-addresses-than-records-columns` | `linkNames` |
| makes no link on a record | `link/more-addresses-than-records-bars` | `linkNames` |
| makes no link on a record | `link/more-addresses-than-records-columns` | `linkNames` |
| makes no link on a record | `link/refused-absent-and-another-origin-bars` | `linkNames` `rowOrigins` |
| makes no link on a record | `link/refused-absent-and-another-origin-columns` | `linkNames` `rowOrigins` |
| makes no link on a record | `link/a-flagged-link-says-so-bars` | `linkNames` `rowOrigins` `rowWarnings` |
| makes no link on a record | `link/a-flagged-link-says-so-columns` | `linkNames` `rowOrigins` `rowWarnings` |
| makes no link on a record | `link/a-missing-or-unreadable-value-keeps-the-link-bars` | `linkNames` `linkTargets` |
| makes no link on a record | `link/a-missing-or-unreadable-value-keeps-the-link-columns` | `linkNames` `linkTargets` |
| makes no link on a record | `link/a-hidden-value-has-no-link-bars` | `linkNames` `linkTargets` |
| makes no link on a record | `link/a-hidden-value-has-no-link-parts` | `linkNames` `linkTargets` |
| makes no link on a record | `link/a-hidden-value-has-no-link-columns` | `linkNames` `linkTargets` |
| makes no link on a record | `link/a-hidden-value-has-no-link-line` | `linkNames` `linkTargets` |
| makes no link on a record | `link/a-hidden-name-has-no-link-bars` | `linkNames` `linkTargets` |
| makes no link on a record | `link/a-hidden-name-has-no-link-columns` | `linkNames` `linkTargets` |
| makes no link on a record | `link/a-missing-name-has-no-link-bars` | `linkNames` `linkTargets` |
| makes no link on a record | `link/a-missing-name-has-no-link-columns` | `linkNames` `linkTargets` |
| makes no link on a record | `link/a-tone-word-is-no-part-of-the-record-name-bars` | `linkNames` `linkTargets` |
| makes no link on a record | `link/markup-in-a-name-stays-text-bars` | `linkNames` |
| makes no link on a record | `link/markup-in-a-name-stays-text-columns` | `linkNames` |
| makes no link on a record | `link/the-control-says-that-records-open-columns` | `saysOpens` |
| makes no link on a record | `link/the-control-says-that-records-open-line` | `saysOpens` |
| makes no link on a record | `link/the-control-says-that-records-open-parts` | `saysOpens` |
| makes no link on a record | `link/links-taken-away-later-columns` | `saysOpensBefore` `saysOpensBeside` `linkNamesBefore` |
| makes no link on a record | `link/links-set-later-bars` | `linkNames` `linkTargets` |
| makes no link on a record | `link/links-set-later-columns` | `linkNames` `linkTargets` `saysOpens` `saysOpensBeside` |
| makes no link on a record | `link/a-link-refused-later-bars` | `linkNamesBefore` `linkNames` `linkTargets` |
| makes no link on a record | `link/a-link-refused-later-columns` | `linkNamesBefore` `linkNames` `linkTargets` |
| makes no link on a record | `link/the-focus-stays-on-the-record-when-the-order-changes-bars` | `focusBefore` `focusOn` `linkNames` `linkTargets` |
| makes no link on a record | `link/the-focus-stays-on-the-record-when-the-order-changes-columns` | `focusBefore` `focusOn` `linkNames` `linkTargets` |
| makes no link on a record | `link/two-alike-records-are-told-apart-by-their-keys-bars` | `focusBefore` `focusOn` |
| makes no link on a record | `link/two-alike-records-are-told-apart-by-their-keys-columns` | `focusBefore` `focusOn` |
| makes no link on a record | `link/the-focus-leaves-a-link-that-goes-bars` | `focusBefore` `linkNames` |
| makes no link on a record | `link/the-focus-leaves-a-link-that-goes-columns` | `focusBefore` `linkNames` |
| makes no link on a record | `link/a-split-record-has-one-link-bars` | `linkNames` `linkTargets` `linksInItem` |
| makes no link on a record | `link/a-split-record-has-one-link-columns` | `linkNames` `linkTargets` `linksInItem` |
| makes no link on a record | `link/a-split-record-with-a-missing-part-keeps-the-link-bars` | `linkNames` `linksInItem` |
| makes no link on a record | `link/a-split-record-with-a-missing-part-keeps-the-link-columns` | `linkNames` `linksInItem` |
| makes no link on a record | `link/a-split-record-hidden-as-a-whole-has-no-link-bars` | `linkNames` `linkTargets` |
| makes no link on a record | `link/a-split-record-hidden-as-a-whole-has-no-link-columns` | `linkNames` `linkTargets` |
| puts the link on the value of a record | `link/the-name-is-the-link-bars` | `linkNames` |
| puts the link on the value of a record | `link/the-name-is-the-link-parts` | `linkNames` |
| puts the link on the value of a record | `link/the-name-is-the-link-columns` | `linkNames` |
| puts the link on the value of a record | `link/the-name-is-the-link-line` | `linkNames` |
| puts the link on the value of a record | `link/a-link-object-opens-bars` | `linkNames` |
| puts the link on the value of a record | `link/a-link-object-opens-columns` | `linkNames` |
| puts the link on the value of a record | `link/fewer-addresses-than-records-bars` | `linkNames` |
| puts the link on the value of a record | `link/fewer-addresses-than-records-columns` | `linkNames` |
| puts the link on the value of a record | `link/more-addresses-than-records-bars` | `linkNames` |
| puts the link on the value of a record | `link/more-addresses-than-records-columns` | `linkNames` |
| puts the link on the value of a record | `link/refused-absent-and-another-origin-bars` | `linkNames` |
| puts the link on the value of a record | `link/refused-absent-and-another-origin-columns` | `linkNames` |
| puts the link on the value of a record | `link/a-flagged-link-says-so-bars` | `linkNames` |
| puts the link on the value of a record | `link/a-flagged-link-says-so-columns` | `linkNames` |
| puts the link on the value of a record | `link/a-missing-or-unreadable-value-keeps-the-link-bars` | `linkNames` |
| puts the link on the value of a record | `link/a-missing-or-unreadable-value-keeps-the-link-columns` | `linkNames` |
| puts the link on the value of a record | `link/a-hidden-value-has-no-link-bars` | `linkNames` |
| puts the link on the value of a record | `link/a-hidden-value-has-no-link-parts` | `linkNames` |
| puts the link on the value of a record | `link/a-hidden-value-has-no-link-columns` | `linkNames` |
| puts the link on the value of a record | `link/a-hidden-value-has-no-link-line` | `linkNames` |
| puts the link on the value of a record | `link/a-hidden-name-has-no-link-bars` | `linkNames` |
| puts the link on the value of a record | `link/a-hidden-name-has-no-link-columns` | `linkNames` |
| puts the link on the value of a record | `link/a-missing-name-has-no-link-bars` | `linkNames` |
| puts the link on the value of a record | `link/a-missing-name-has-no-link-columns` | `linkNames` |
| puts the link on the value of a record | `link/a-tone-word-is-no-part-of-the-record-name-bars` | `linkNames` |
| puts the link on the value of a record | `link/markup-in-a-name-stays-text-bars` | `linkNames` |
| puts the link on the value of a record | `link/markup-in-a-name-stays-text-columns` | `linkNames` |
| puts the link on the value of a record | `link/links-taken-away-later-columns` | `linkNamesBefore` |
| puts the link on the value of a record | `link/links-set-later-bars` | `linkNames` |
| puts the link on the value of a record | `link/links-set-later-columns` | `linkNames` |
| puts the link on the value of a record | `link/a-link-refused-later-bars` | `linkNamesBefore` `linkNames` |
| puts the link on the value of a record | `link/a-link-refused-later-columns` | `linkNamesBefore` `linkNames` |
| puts the link on the value of a record | `link/the-focus-stays-on-the-record-when-the-order-changes-bars` | `linkNames` |
| puts the link on the value of a record | `link/the-focus-stays-on-the-record-when-the-order-changes-columns` | `linkNames` |
| puts the link on the value of a record | `link/the-focus-leaves-a-link-that-goes-bars` | `linkNames` |
| puts the link on the value of a record | `link/the-focus-leaves-a-link-that-goes-columns` | `linkNames` |
| puts the link on the value of a record | `link/a-split-record-has-one-link-bars` | `linkNames` |
| puts the link on the value of a record | `link/a-split-record-has-one-link-columns` | `linkNames` |
| puts the link on the value of a record | `link/a-split-record-with-a-missing-part-keeps-the-link-bars` | `linkNames` |
| puts the link on the value of a record | `link/a-split-record-with-a-missing-part-keeps-the-link-columns` | `linkNames` |
| puts the link on the value of a record | `link/a-split-record-hidden-as-a-whole-has-no-link-bars` | `linkNames` |
| puts the link on the value of a record | `link/a-split-record-hidden-as-a-whole-has-no-link-columns` | `linkNames` |
| takes the value into the name of a link | `link/the-name-is-the-link-bars` | `linkNames` |
| takes the value into the name of a link | `link/the-name-is-the-link-parts` | `linkNames` |
| takes the value into the name of a link | `link/the-name-is-the-link-columns` | `linkNames` |
| takes the value into the name of a link | `link/the-name-is-the-link-line` | `linkNames` |
| takes the value into the name of a link | `link/a-link-object-opens-bars` | `linkNames` |
| takes the value into the name of a link | `link/a-link-object-opens-columns` | `linkNames` |
| takes the value into the name of a link | `link/fewer-addresses-than-records-bars` | `linkNames` |
| takes the value into the name of a link | `link/fewer-addresses-than-records-columns` | `linkNames` |
| takes the value into the name of a link | `link/more-addresses-than-records-bars` | `linkNames` |
| takes the value into the name of a link | `link/more-addresses-than-records-columns` | `linkNames` |
| takes the value into the name of a link | `link/refused-absent-and-another-origin-bars` | `linkNames` |
| takes the value into the name of a link | `link/refused-absent-and-another-origin-columns` | `linkNames` |
| takes the value into the name of a link | `link/a-flagged-link-says-so-bars` | `linkNames` |
| takes the value into the name of a link | `link/a-flagged-link-says-so-columns` | `linkNames` |
| takes the value into the name of a link | `link/a-missing-or-unreadable-value-keeps-the-link-bars` | `linkNames` |
| takes the value into the name of a link | `link/a-missing-or-unreadable-value-keeps-the-link-columns` | `linkNames` |
| takes the value into the name of a link | `link/a-hidden-value-has-no-link-bars` | `linkNames` |
| takes the value into the name of a link | `link/a-hidden-value-has-no-link-parts` | `linkNames` |
| takes the value into the name of a link | `link/a-hidden-value-has-no-link-columns` | `linkNames` |
| takes the value into the name of a link | `link/a-hidden-value-has-no-link-line` | `linkNames` |
| takes the value into the name of a link | `link/a-hidden-name-has-no-link-bars` | `linkNames` |
| takes the value into the name of a link | `link/a-hidden-name-has-no-link-columns` | `linkNames` |
| takes the value into the name of a link | `link/a-missing-name-has-no-link-bars` | `linkNames` |
| takes the value into the name of a link | `link/a-missing-name-has-no-link-columns` | `linkNames` |
| takes the value into the name of a link | `link/a-tone-word-is-no-part-of-the-record-name-bars` | `linkNames` |
| takes the value into the name of a link | `link/markup-in-a-name-stays-text-bars` | `linkNames` |
| takes the value into the name of a link | `link/markup-in-a-name-stays-text-columns` | `linkNames` |
| takes the value into the name of a link | `link/links-taken-away-later-columns` | `linkNamesBefore` |
| takes the value into the name of a link | `link/links-set-later-bars` | `linkNames` |
| takes the value into the name of a link | `link/links-set-later-columns` | `linkNames` |
| takes the value into the name of a link | `link/a-link-refused-later-bars` | `linkNamesBefore` `linkNames` |
| takes the value into the name of a link | `link/a-link-refused-later-columns` | `linkNamesBefore` `linkNames` |
| takes the value into the name of a link | `link/the-focus-stays-on-the-record-when-the-order-changes-bars` | `linkNames` |
| takes the value into the name of a link | `link/the-focus-stays-on-the-record-when-the-order-changes-columns` | `linkNames` |
| takes the value into the name of a link | `link/the-focus-leaves-a-link-that-goes-bars` | `linkNames` |
| takes the value into the name of a link | `link/the-focus-leaves-a-link-that-goes-columns` | `linkNames` |
| takes the value into the name of a link | `link/a-split-record-has-one-link-bars` | `linkNames` |
| takes the value into the name of a link | `link/a-split-record-has-one-link-columns` | `linkNames` |
| takes the value into the name of a link | `link/a-split-record-with-a-missing-part-keeps-the-link-bars` | `linkNames` |
| takes the value into the name of a link | `link/a-split-record-with-a-missing-part-keeps-the-link-columns` | `linkNames` |
| takes the value into the name of a link | `link/a-split-record-hidden-as-a-whole-has-no-link-bars` | `linkNames` |
| takes the value into the name of a link | `link/a-split-record-hidden-as-a-whole-has-no-link-columns` | `linkNames` |
| says the value away from its link | `link/the-name-is-the-link-bars` | `valueRead` |
| says the value away from its link | `link/the-name-is-the-link-parts` | `valueRead` |
| says the value away from its link | `link/the-name-is-the-link-columns` | `valueRead` |
| says the value away from its link | `link/the-name-is-the-link-line` | `valueRead` |
| gives each record the address of the next | `link/the-name-is-the-link-bars` | `linkTargets` |
| gives each record the address of the next | `link/the-name-is-the-link-parts` | `linkTargets` |
| gives each record the address of the next | `link/the-name-is-the-link-columns` | `linkTargets` |
| gives each record the address of the next | `link/the-name-is-the-link-line` | `linkTargets` |
| gives each record the address of the next | `link/a-link-object-opens-bars` | `linkNames` `linkTargets` `rowOrigins` |
| gives each record the address of the next | `link/a-link-object-opens-columns` | `linkNames` `linkTargets` `rowOrigins` |
| gives each record the address of the next | `link/fewer-addresses-than-records-bars` | `linkNames` |
| gives each record the address of the next | `link/fewer-addresses-than-records-columns` | `linkNames` |
| gives each record the address of the next | `link/refused-absent-and-another-origin-bars` | `linkNames` `rowRefused` `rowOrigins` |
| gives each record the address of the next | `link/refused-absent-and-another-origin-columns` | `linkNames` `rowRefused` `rowOrigins` |
| gives each record the address of the next | `link/a-flagged-link-says-so-bars` | `linkNames` `rowOrigins` `rowWarnings` |
| gives each record the address of the next | `link/a-flagged-link-says-so-columns` | `linkNames` `rowOrigins` `rowWarnings` |
| gives each record the address of the next | `link/a-missing-or-unreadable-value-keeps-the-link-bars` | `linkTargets` |
| gives each record the address of the next | `link/a-missing-or-unreadable-value-keeps-the-link-columns` | `linkTargets` |
| gives each record the address of the next | `link/a-hidden-value-has-no-link-bars` | `linkTargets` |
| gives each record the address of the next | `link/a-hidden-value-has-no-link-parts` | `linkTargets` |
| gives each record the address of the next | `link/a-hidden-value-has-no-link-columns` | `linkTargets` |
| gives each record the address of the next | `link/a-hidden-value-has-no-link-line` | `linkTargets` |
| gives each record the address of the next | `link/a-hidden-name-has-no-link-bars` | `linkTargets` |
| gives each record the address of the next | `link/a-hidden-name-has-no-link-columns` | `linkTargets` |
| gives each record the address of the next | `link/a-missing-name-has-no-link-bars` | `linkTargets` |
| gives each record the address of the next | `link/a-missing-name-has-no-link-columns` | `linkTargets` |
| gives each record the address of the next | `link/a-tone-word-is-no-part-of-the-record-name-bars` | `linkTargets` |
| gives each record the address of the next | `link/a-link-of-a-hidden-value-changes-no-control-columns` | `saysOpens` |
| gives each record the address of the next | `link/links-set-later-bars` | `linkTargets` |
| gives each record the address of the next | `link/links-set-later-columns` | `linkTargets` |
| gives each record the address of the next | `link/a-link-refused-later-bars` | `linkNames` `rowRefused` `linkTargets` |
| gives each record the address of the next | `link/a-link-refused-later-columns` | `linkNames` `rowRefused` `linkTargets` |
| gives each record the address of the next | `link/the-focus-leaves-a-link-that-goes-bars` | `focusOn` `linkNames` |
| gives each record the address of the next | `link/the-focus-leaves-a-link-that-goes-columns` | `focusOn` `linkNames` |
| gives each record the address of the next | `link/a-split-record-has-one-link-bars` | `linkTargets` |
| gives each record the address of the next | `link/a-split-record-has-one-link-columns` | `linkTargets` |
| gives each record the address of the next | `link/a-split-record-hidden-as-a-whole-has-no-link-bars` | `linkTargets` |
| gives each record the address of the next | `link/a-split-record-hidden-as-a-whole-has-no-link-columns` | `linkTargets` |
| repeats the last address for the records past the list | `link/a-link-object-opens-bars` | `linkNames` `linkTargets` `rowOrigins` |
| repeats the last address for the records past the list | `link/a-link-object-opens-columns` | `linkNames` `linkTargets` `rowOrigins` |
| repeats the last address for the records past the list | `link/fewer-addresses-than-records-bars` | `linkNames` |
| repeats the last address for the records past the list | `link/fewer-addresses-than-records-columns` | `linkNames` |
| repeats the last address for the records past the list | `link/a-flagged-link-says-so-bars` | `linkNames` `rowOrigins` `rowWarnings` |
| repeats the last address for the records past the list | `link/a-flagged-link-says-so-columns` | `linkNames` `rowOrigins` `rowWarnings` |
| writes the addresses past the records into the chart | `link/more-addresses-than-records-bars` | `nowhere` |
| writes the addresses past the records into the chart | `link/more-addresses-than-records-columns` | `nowhere` |
| drops the link of a refused address without a word | `link/refused-absent-and-another-origin-bars` | `rowRefused` |
| drops the link of a refused address without a word | `link/refused-absent-and-another-origin-columns` | `rowRefused` |
| drops the link of a refused address without a word | `link/addresses-that-may-not-be-linked-bars` | `rowRefused` |
| drops the link of a refused address without a word | `link/addresses-that-may-not-be-linked-columns` | `rowRefused` |
| drops the link of a refused address without a word | `link/a-link-refused-later-bars` | `rowRefused` |
| drops the link of a refused address without a word | `link/a-link-refused-later-columns` | `rowRefused` |
| links a refused address | `link/refused-absent-and-another-origin-bars` | `linkNames` `rowRefused` |
| links a refused address | `link/refused-absent-and-another-origin-columns` | `linkNames` `rowRefused` |
| links a refused address | `link/with-only-refused-links-the-control-keeps-its-words-columns` | `saysOpens` |
| links a refused address | `link/a-link-refused-later-bars` | `linkNames` `rowRefused` `linkTargets` |
| links a refused address | `link/a-link-refused-later-columns` | `linkNames` `rowRefused` `linkTargets` |
| links a refused address | `link/the-focus-leaves-a-link-that-goes-bars` | `linkNames` |
| links a refused address | `link/the-focus-leaves-a-link-that-goes-columns` | `linkNames` |
| links a script address | `link/addresses-that-may-not-be-linked-bars` | `linkNames` `rowRefused` |
| links a script address | `link/addresses-that-may-not-be-linked-columns` | `linkNames` `rowRefused` |
| links an address with a user name | `link/addresses-that-may-not-be-linked-bars` | `linkNames` `rowRefused` |
| links an address with a user name | `link/addresses-that-may-not-be-linked-columns` | `linkNames` `rowRefused` |
| takes an absent link for a refused one | `link/refused-absent-and-another-origin-bars` | `rowRefused` |
| takes an absent link for a refused one | `link/refused-absent-and-another-origin-columns` | `rowRefused` |
| leaves out where the link of a record leads | `link/a-link-object-opens-bars` | `rowOrigins` |
| leaves out where the link of a record leads | `link/a-link-object-opens-columns` | `rowOrigins` |
| leaves out where the link of a record leads | `link/refused-absent-and-another-origin-bars` | `rowOrigins` |
| leaves out where the link of a record leads | `link/refused-absent-and-another-origin-columns` | `rowOrigins` |
| leaves out where the link of a record leads | `link/a-flagged-link-says-so-bars` | `rowOrigins` |
| leaves out where the link of a record leads | `link/a-flagged-link-says-so-columns` | `rowOrigins` |
| writes this page's origin as well beside a link to another site | `link/refused-absent-and-another-origin-bars` | `rowOrigins` |
| writes this page's origin as well beside a link to another site | `link/refused-absent-and-another-origin-columns` | `rowOrigins` |
| writes this page's origin as well beside a link to another site | `link/a-flagged-link-says-so-bars` | `rowOrigins` |
| writes this page's origin as well beside a link to another site | `link/a-flagged-link-says-so-columns` | `rowOrigins` |
| does not warn that the link of a record names another address | `link/a-flagged-link-says-so-bars` | `rowWarnings` |
| does not warn that the link of a record names another address | `link/a-flagged-link-says-so-columns` | `rowWarnings` |
| drops the link of a missing value | `link/a-missing-or-unreadable-value-keeps-the-link-bars` | `linkNames` `linkTargets` |
| drops the link of a missing value | `link/a-missing-or-unreadable-value-keeps-the-link-columns` | `linkNames` `linkTargets` |
| drops the link of an unreadable value | `link/a-missing-or-unreadable-value-keeps-the-link-bars` | `linkNames` `linkTargets` |
| drops the link of an unreadable value | `link/a-missing-or-unreadable-value-keeps-the-link-columns` | `linkNames` `linkTargets` |
| keeps the link of a hidden value | `link/a-hidden-value-has-no-link-bars` | `linkNames` `linkTargets` `nowhere` |
| keeps the link of a hidden value | `link/a-hidden-value-has-no-link-parts` | `linkNames` `linkTargets` `nowhere` |
| keeps the link of a hidden value | `link/a-hidden-value-has-no-link-columns` | `linkNames` `linkTargets` `nowhere` |
| keeps the link of a hidden value | `link/a-hidden-value-has-no-link-line` | `linkNames` `linkTargets` `nowhere` |
| keeps the link of a hidden value | `link/a-link-of-a-hidden-value-changes-no-control-columns` | `saysOpens` |
| keeps the link of a hidden value | `link/a-split-record-hidden-as-a-whole-has-no-link-bars` | `linkNames` `linkTargets` `nowhere` |
| keeps the link of a hidden value | `link/a-split-record-hidden-as-a-whole-has-no-link-columns` | `linkNames` `linkTargets` `nowhere` |
| writes the address of a record with no link into the chart | `link/more-addresses-than-records-bars` | `nowhere` |
| writes the address of a record with no link into the chart | `link/more-addresses-than-records-columns` | `nowhere` |
| writes the address of a record with no link into the chart | `link/a-hidden-value-has-no-link-bars` | `nowhere` |
| writes the address of a record with no link into the chart | `link/a-hidden-value-has-no-link-parts` | `nowhere` |
| writes the address of a record with no link into the chart | `link/a-hidden-value-has-no-link-columns` | `nowhere` |
| writes the address of a record with no link into the chart | `link/a-hidden-value-has-no-link-line` | `nowhere` |
| writes the address of a record with no link into the chart | `link/a-split-record-hidden-as-a-whole-has-no-link-bars` | `nowhere` |
| writes the address of a record with no link into the chart | `link/a-split-record-hidden-as-a-whole-has-no-link-columns` | `nowhere` |
| keeps the link of a hidden name | `link/a-hidden-name-has-no-link-bars` | `linkNames` `linkTargets` `nowhere` |
| keeps the link of a hidden name | `link/a-hidden-name-has-no-link-columns` | `linkNames` `linkTargets` `nowhere` |
| keeps the link of a record with no name | `link/a-missing-name-has-no-link-bars` | `linkNames` `linkTargets` |
| keeps the link of a record with no name | `link/a-missing-name-has-no-link-columns` | `linkNames` `linkTargets` |
| puts the link in the list only | `link/a-note-gives-a-table-too-parts` | `tableLinks` |
| puts the link in the list only | `link/a-record-in-the-rest-is-linked-in-the-table-parts` | `tableLinks` `unlinked` |
| puts the link in the list only | `link/the-control-says-that-records-open-parts` | `saysOpens` |
| puts the link in the table only | `link/a-note-gives-a-table-too-parts` | `listLinks` |
| puts the link in the table only | `link/a-record-in-the-rest-is-linked-in-the-table-parts` | `unlinked` |
| links the part drawn as the rest | `link/a-record-in-the-rest-is-linked-in-the-table-parts` | `otherLinked` |
| drops the link of a record drawn in the rest | `link/a-record-in-the-rest-is-linked-in-the-table-parts` | `tableLinks` `unlinked` |
| gives each part of a split record a link of its own | `link/a-split-record-has-one-link-bars` | `linksInItem` |
| gives each part of a split record a link of its own | `link/a-split-record-has-one-link-columns` | `linksInItem` |
| gives each part of a split record a link of its own | `link/a-split-record-with-a-missing-part-keeps-the-link-bars` | `linksInItem` |
| gives each part of a split record a link of its own | `link/a-split-record-with-a-missing-part-keeps-the-link-columns` | `linksInItem` |
| drops the link of a split record with a missing part | `link/a-split-record-with-a-missing-part-keeps-the-link-bars` | `linkNames` `linksInItem` |
| drops the link of a split record with a missing part | `link/a-split-record-with-a-missing-part-keeps-the-link-columns` | `linkNames` `linksInItem` |
| says that records open where no link is drawn | `link/with-only-refused-links-the-control-keeps-its-words-columns` | `saysOpens` |
| says that records open where no link is drawn | `link/a-link-of-a-hidden-value-changes-no-control-columns` | `saysOpens` |
| keeps the words at the control once the links go | `link/links-taken-away-later-columns` | `saysOpens` |
| keeps its first links when something is set later | `link/links-taken-away-later-columns` | `saysOpens` `linkNames` |
| keeps its first links when something is set later | `link/links-set-later-bars` | `linkNames` `linkTargets` |
| keeps its first links when something is set later | `link/links-set-later-columns` | `linkNames` `linkTargets` `saysOpens` |
| keeps its first links when something is set later | `link/a-link-refused-later-bars` | `linkNames` `rowRefused` `linkTargets` |
| keeps its first links when something is set later | `link/a-link-refused-later-columns` | `linkNames` `rowRefused` `linkTargets` |
| keeps its first links when something is set later | `link/the-focus-stays-on-the-record-when-the-order-changes-bars` | `focusOn` `linkNames` `linkTargets` |
| keeps its first links when something is set later | `link/the-focus-stays-on-the-record-when-the-order-changes-columns` | `focusOn` `linkNames` `linkTargets` |
| keeps its first links when something is set later | `link/two-alike-records-are-told-apart-by-their-keys-bars` | `focusOn` |
| keeps its first links when something is set later | `link/two-alike-records-are-told-apart-by-their-keys-columns` | `focusOn` |
| keeps its first links when something is set later | `link/the-focus-leaves-a-link-that-goes-bars` | `focusOn` `linkNames` |
| keeps its first links when something is set later | `link/the-focus-leaves-a-link-that-goes-columns` | `focusOn` `linkNames` |
| sends a press on a mark to the next record | `link/the-name-is-the-link-bars` | `markPressSafe` |
| sends a press on a mark to the next record | `link/the-name-is-the-link-parts` | `markPressSafe` |
| sends a press on a mark to the next record | `link/the-name-is-the-link-columns` | `markPressSafe` |
| sends a press on a mark to the next record | `link/the-name-is-the-link-line` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-record-in-the-rest-is-linked-in-the-table-parts` | `markPressSafe` |
| sends a press on a mark to the next record | `link/fewer-addresses-than-records-bars` | `markPressSafe` |
| sends a press on a mark to the next record | `link/fewer-addresses-than-records-columns` | `markPressSafe` |
| sends a press on a mark to the next record | `link/refused-absent-and-another-origin-bars` | `markPressSafe` |
| sends a press on a mark to the next record | `link/refused-absent-and-another-origin-columns` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-hidden-value-has-no-link-bars` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-hidden-value-has-no-link-parts` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-hidden-value-has-no-link-columns` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-hidden-value-has-no-link-line` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-hidden-name-has-no-link-bars` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-hidden-name-has-no-link-columns` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-missing-name-has-no-link-bars` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-missing-name-has-no-link-columns` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-link-refused-later-bars` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-link-refused-later-columns` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-split-record-has-one-link-bars` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-split-record-has-one-link-columns` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-split-record-hidden-as-a-whole-has-no-link-bars` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-split-record-hidden-as-a-whole-has-no-link-columns` | `markPressSafe` |
| follows a refused address from a mark | `link/refused-absent-and-another-origin-bars` | `markPressSafe` |
| follows a refused address from a mark | `link/refused-absent-and-another-origin-columns` | `markPressSafe` |
| follows a refused address from a mark | `link/addresses-that-may-not-be-linked-bars` | `markPressSafe` |
| follows a refused address from a mark | `link/addresses-that-may-not-be-linked-columns` | `markPressSafe` |
| follows a refused address from a mark | `link/a-link-refused-later-bars` | `markPressSafe` |
| follows a refused address from a mark | `link/a-link-refused-later-columns` | `markPressSafe` |
| draws no mark for a record with a link | `link/the-name-is-the-link-bars` | `marksDrawn` |
| draws no mark for a record with a link | `link/the-name-is-the-link-parts` | `marksDrawn` |
| draws no mark for a record with a link | `link/the-name-is-the-link-columns` | `marksDrawn` |
| draws no mark for a record with a link | `link/the-name-is-the-link-line` | `marksDrawn` |
| draws no mark for a record with a link | `link/a-split-record-has-one-link-bars` | `marksDrawn` |
| draws no mark for a record with a link | `link/a-split-record-has-one-link-columns` | `marksDrawn` |
| stops the keyboard on a mark | `link/the-name-is-the-link-bars` | `drawingStops` |
| stops the keyboard on a mark | `link/the-name-is-the-link-parts` | `drawingStops` |
| stops the keyboard on a mark | `link/the-name-is-the-link-columns` | `drawingStops` |
| stops the keyboard on a mark | `link/the-name-is-the-link-line` | `drawingStops` |
| tells the marks to assistive technology | `link/the-name-is-the-link-bars` | `drawingTold` |
| tells the marks to assistive technology | `link/the-name-is-the-link-parts` | `drawingTold` |
| tells the marks to assistive technology | `link/the-name-is-the-link-columns` | `drawingTold` |
| tells the marks to assistive technology | `link/the-name-is-the-link-line` | `drawingTold` |
| keeps the keyboard off the links of the table | `link/the-name-is-the-link-columns` | `linksReached` |
| keeps the keyboard off the links of the table | `link/the-name-is-the-link-line` | `linksReached` |
| finds the record by its place | `link/the-focus-stays-on-the-record-when-the-order-changes-bars` | `focusOn` |
| finds the record by its place | `link/the-focus-stays-on-the-record-when-the-order-changes-columns` | `focusOn` |
| finds the record by its place | `link/two-alike-records-are-told-apart-by-their-keys-bars` | `focusOn` |
| finds the record by its place | `link/two-alike-records-are-told-apart-by-their-keys-columns` | `focusOn` |
| loses the focus when the chart draws again | `link/the-focus-stays-on-the-record-when-the-order-changes-bars` | `focusOn` |
| loses the focus when the chart draws again | `link/the-focus-stays-on-the-record-when-the-order-changes-columns` | `focusOn` |
| loses the focus when the chart draws again | `link/two-alike-records-are-told-apart-by-their-keys-bars` | `focusOn` |
| loses the focus when the chart draws again | `link/two-alike-records-are-told-apart-by-their-keys-columns` | `focusOn` |
| loses the focus to the top of the page when a link goes | `link/the-focus-leaves-a-link-that-goes-bars` | `focusOn` |
| loses the focus to the top of the page when a link goes | `link/the-focus-leaves-a-link-that-goes-columns` | `focusOn` |
| moves the focus to another link when a link goes | `link/the-focus-leaves-a-link-that-goes-bars` | `focusOn` |
| moves the focus to another link when a link goes | `link/the-focus-leaves-a-link-that-goes-columns` | `focusOn` |
| reads a record name as markup | `link/markup-in-a-name-stays-text-bars` | `linkNames` `noElement` |
| reads a record name as markup | `link/markup-in-a-name-stays-text-columns` | `linkNames` `noElement` |
| makes a link where no address is given | `link/a-link-object-opens-bars` | `linkNames` `linkTargets` |
| makes a link where no address is given | `link/a-link-object-opens-columns` | `linkNames` `linkTargets` |
| makes a link where no address is given | `link/fewer-addresses-than-records-bars` | `linkNames` |
| makes a link where no address is given | `link/fewer-addresses-than-records-columns` | `linkNames` |
| makes a link where no address is given | `link/a-flagged-link-says-so-bars` | `linkNames` |
| makes a link where no address is given | `link/a-flagged-link-says-so-columns` | `linkNames` |
| makes a link where no address is given | `link/without-links-the-control-keeps-its-words-columns` | `saysOpens` |
| makes a link where no address is given | `link/without-links-the-control-keeps-its-words-line` | `saysOpens` |
| makes a link where no address is given | `link/a-link-of-a-hidden-value-changes-no-control-columns` | `saysOpens` |
| makes a link where no address is given | `link/links-taken-away-later-columns` | `saysOpens` `linkNames` |
| makes a link where no address is given | `link/links-set-later-bars` | `linkNamesBefore` |
| makes a link where no address is given | `link/links-set-later-columns` | `linkNamesBefore` `saysOpensBefore` |
| makes no link on a record | `link/without-links-the-control-keeps-its-words-columns` | `saysOpensBeside` |
| makes no link on a record | `link/without-links-the-control-keeps-its-words-line` | `saysOpensBeside` |
| makes no link on a record | `link/with-only-refused-links-the-control-keeps-its-words-columns` | `saysOpensBeside` |
| makes no link on a record | `link/a-link-of-a-hidden-value-changes-no-control-columns` | `saysOpensBeside` |
| makes no link on a record | `link/the-focused-link-stays-in-sight-when-records-come-in-above-bars` | `focusBefore` `focusOn` `focusInSight` |
| makes no link on a record | `link/a-split-record-with-one-hidden-part-keeps-the-link-bars` | `linkNames` `linkTargets` `linksInItem` |
| makes no link on a record | `link/a-split-record-with-one-hidden-part-keeps-the-link-columns` | `linkNames` `linkTargets` `linksInItem` |
| makes no link on a record | `link/a-split-record-with-all-parts-hidden-has-no-link-bars` | `linkNames` `linkTargets` |
| makes no link on a record | `link/a-split-record-with-all-parts-hidden-has-no-link-columns` | `linkNames` `linkTargets` |
| puts the link on the value of a record | `link/a-split-record-with-one-hidden-part-keeps-the-link-bars` | `linkNames` |
| puts the link on the value of a record | `link/a-split-record-with-one-hidden-part-keeps-the-link-columns` | `linkNames` |
| puts the link on the value of a record | `link/a-split-record-with-all-parts-hidden-has-no-link-bars` | `linkNames` |
| puts the link on the value of a record | `link/a-split-record-with-all-parts-hidden-has-no-link-columns` | `linkNames` |
| takes the value into the name of a link | `link/a-split-record-with-one-hidden-part-keeps-the-link-bars` | `linkNames` |
| takes the value into the name of a link | `link/a-split-record-with-one-hidden-part-keeps-the-link-columns` | `linkNames` |
| takes the value into the name of a link | `link/a-split-record-with-all-parts-hidden-has-no-link-bars` | `linkNames` |
| takes the value into the name of a link | `link/a-split-record-with-all-parts-hidden-has-no-link-columns` | `linkNames` |
| gives each record the address of the next | `link/a-split-record-with-one-hidden-part-keeps-the-link-bars` | `linkTargets` |
| gives each record the address of the next | `link/a-split-record-with-one-hidden-part-keeps-the-link-columns` | `linkTargets` |
| gives each record the address of the next | `link/a-split-record-with-all-parts-hidden-has-no-link-bars` | `linkTargets` |
| gives each record the address of the next | `link/a-split-record-with-all-parts-hidden-has-no-link-columns` | `linkTargets` |
| keeps the link of a hidden value | `link/a-split-record-with-all-parts-hidden-has-no-link-bars` | `linkNames` `linkTargets` `nowhere` |
| keeps the link of a hidden value | `link/a-split-record-with-all-parts-hidden-has-no-link-columns` | `linkNames` `linkTargets` `nowhere` |
| writes the address of a record with no link into the chart | `link/a-split-record-with-all-parts-hidden-has-no-link-bars` | `nowhere` |
| writes the address of a record with no link into the chart | `link/a-split-record-with-all-parts-hidden-has-no-link-columns` | `nowhere` |
| gives each part of a split record a link of its own | `link/a-split-record-with-one-hidden-part-keeps-the-link-bars` | `linksInItem` |
| gives each part of a split record a link of its own | `link/a-split-record-with-one-hidden-part-keeps-the-link-columns` | `linksInItem` |
| drops the link of a split record with one hidden part | `link/a-split-record-with-one-hidden-part-keeps-the-link-bars` | `linkNames` `linkTargets` `linksInItem` |
| drops the link of a split record with one hidden part | `link/a-split-record-with-one-hidden-part-keeps-the-link-columns` | `linkNames` `linkTargets` `linksInItem` |
| keeps the link of a split record whose parts are all hidden | `link/a-split-record-with-all-parts-hidden-has-no-link-bars` | `linkNames` `linkTargets` `nowhere` |
| keeps the link of a split record whose parts are all hidden | `link/a-split-record-with-all-parts-hidden-has-no-link-columns` | `linkNames` `linkTargets` `nowhere` |
| says nothing of opening, whatever words it adds for records with links | `link/the-control-says-that-records-open-columns` | `saysOpens` |
| says nothing of opening, whatever words it adds for records with links | `link/the-control-says-that-records-open-line` | `saysOpens` |
| says nothing of opening, whatever words it adds for records with links | `link/the-control-says-that-records-open-parts` | `saysOpens` |
| says nothing of opening, whatever words it adds for records with links | `link/without-links-the-control-keeps-its-words-columns` | `saysOpensBeside` |
| says nothing of opening, whatever words it adds for records with links | `link/without-links-the-control-keeps-its-words-line` | `saysOpensBeside` |
| says nothing of opening, whatever words it adds for records with links | `link/with-only-refused-links-the-control-keeps-its-words-columns` | `saysOpensBeside` |
| says nothing of opening, whatever words it adds for records with links | `link/a-link-of-a-hidden-value-changes-no-control-columns` | `saysOpensBeside` |
| says nothing of opening, whatever words it adds for records with links | `link/links-taken-away-later-columns` | `saysOpensBefore` `saysOpensBeside` |
| says nothing of opening, whatever words it adds for records with links | `link/links-set-later-columns` | `saysOpens` `saysOpensBeside` |
| says that records open at every control once one chart of the page has links | `link/without-links-the-control-keeps-its-words-columns` | `saysOpens` |
| says that records open at every control once one chart of the page has links | `link/without-links-the-control-keeps-its-words-line` | `saysOpens` |
| says that records open at every control once one chart of the page has links | `link/with-only-refused-links-the-control-keeps-its-words-columns` | `saysOpens` |
| says that records open at every control once one chart of the page has links | `link/a-link-of-a-hidden-value-changes-no-control-columns` | `saysOpens` |
| says that records open at every control once one chart of the page has links | `link/links-taken-away-later-columns` | `saysOpens` |
| says that records open at every control once one chart of the page has links | `link/links-set-later-columns` | `saysOpensBefore` |
| keeps its first links when something is set later | `link/the-focused-link-stays-in-sight-when-records-come-in-above-bars` | `focusOn` |
| sends a press on a mark to the next record | `link/a-split-record-with-one-hidden-part-keeps-the-link-bars` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-split-record-with-one-hidden-part-keeps-the-link-columns` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-split-record-with-all-parts-hidden-has-no-link-bars` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-split-record-with-all-parts-hidden-has-no-link-columns` | `markPressSafe` |
| finds the record by its place | `link/the-focused-link-stays-in-sight-when-records-come-in-above-bars` | `focusOn` |
| loses the focus when the chart draws again | `link/the-focused-link-stays-in-sight-when-records-come-in-above-bars` | `focusOn` `focusInSight` |
| leaves the focused link out of sight when records come in above it | `link/the-focused-link-stays-in-sight-when-records-come-in-above-bars` | `focusInSight` |
| keeps the tone of a record with a hidden name | `only-a-hidden-name-takes-the-record-tone-bars` | `recordTonesMarked` `recordToneSaid` `recordLooksToned` `nowhere` |
| keeps the tone of a record with a hidden name | `only-a-hidden-name-takes-the-record-tone-parts` | `recordTonesMarked` `recordToneSaid` `recordLooksToned` `nowhere` |
| says the tone of a hidden name to assistive technology | `only-a-hidden-name-takes-the-record-tone-bars` | `recordToneSaid` `nowhere` |
| says the tone of a hidden name to assistive technology | `only-a-hidden-name-takes-the-record-tone-parts` | `recordToneSaid` `nowhere` |
| draws the shape of the tone of a record with a hidden name | `only-a-hidden-name-takes-the-record-tone-bars` | `recordLooksToned` |
| draws the shape of the tone of a record with a hidden name | `only-a-hidden-name-takes-the-record-tone-parts` | `recordLooksToned` |
| keeps the tone of a hidden name in a tooltip | `only-a-hidden-name-takes-the-record-tone-bars` | `nowhere` |
| keeps the tone of a hidden name in a tooltip | `only-a-hidden-name-takes-the-record-tone-parts` | `nowhere` |
| drops the tone of a record with a missing name | `only-a-hidden-name-takes-the-record-tone-bars` | `recordTonesMarked` `recordToneSaid` `recordLooksToned` |
| drops the tone of a record with a missing name | `only-a-hidden-name-takes-the-record-tone-parts` | `recordTonesMarked` `recordToneSaid` `recordLooksToned` |
| makes no link on a record | `link/a-partial-count-gives-a-table-too-parts` | `listLinks` `tableLinks` `saysOpens` |
| makes no link on a record | `link/the-focus-stays-on-the-record-without-keys-bars` | `focusBefore` `focusOn` `linkNames` `linkTargets` |
| makes no link on a record | `link/the-focus-stays-on-the-record-without-keys-columns` | `focusBefore` `focusOn` `linkNames` `linkTargets` |
| makes no link on a record | `link/two-records-of-one-name-are-told-apart-by-their-addresses-bars` | `focusBefore` `focusOn` `linkTargets` |
| makes no link on a record | `link/two-records-of-one-name-are-told-apart-by-their-addresses-columns` | `focusBefore` `focusOn` `linkTargets` |
| makes no link on a record | `link/two-records-of-one-address-are-told-apart-by-their-names-bars` | `focusBefore` `focusOn` `linkNames` |
| makes no link on a record | `link/two-records-of-one-address-are-told-apart-by-their-names-columns` | `focusBefore` `focusOn` `linkNames` |
| puts the link on the value of a record | `link/the-focus-stays-on-the-record-without-keys-bars` | `linkNames` |
| puts the link on the value of a record | `link/the-focus-stays-on-the-record-without-keys-columns` | `linkNames` |
| puts the link on the value of a record | `link/two-records-of-one-address-are-told-apart-by-their-names-bars` | `linkNames` |
| puts the link on the value of a record | `link/two-records-of-one-address-are-told-apart-by-their-names-columns` | `linkNames` |
| takes the value into the name of a link | `link/the-focus-stays-on-the-record-without-keys-bars` | `linkNames` |
| takes the value into the name of a link | `link/the-focus-stays-on-the-record-without-keys-columns` | `linkNames` |
| takes the value into the name of a link | `link/two-records-of-one-address-are-told-apart-by-their-names-bars` | `linkNames` |
| takes the value into the name of a link | `link/two-records-of-one-address-are-told-apart-by-their-names-columns` | `linkNames` |
| gives each record the address of the next | `link/two-records-of-one-name-are-told-apart-by-their-addresses-bars` | `linkTargets` |
| gives each record the address of the next | `link/two-records-of-one-name-are-told-apart-by-their-addresses-columns` | `linkTargets` |
| writes the address of a record with no link into the chart | `link/a-hidden-name-has-no-link-bars` | `nowhere` |
| writes the address of a record with no link into the chart | `link/a-hidden-name-has-no-link-columns` | `nowhere` |
| puts the link in the list only | `link/a-partial-count-gives-a-table-too-parts` | `tableLinks` `saysOpens` |
| puts the link in the table only | `link/a-partial-count-gives-a-table-too-parts` | `listLinks` |
| says nothing of opening, whatever words it adds for records with links | `link/a-partial-count-gives-a-table-too-parts` | `saysOpens` |
| keeps its first links when something is set later | `link/the-focus-stays-on-the-record-without-keys-bars` | `focusOn` `linkNames` `linkTargets` |
| keeps its first links when something is set later | `link/the-focus-stays-on-the-record-without-keys-columns` | `focusOn` `linkNames` `linkTargets` |
| keeps its first links when something is set later | `link/two-records-of-one-name-are-told-apart-by-their-addresses-bars` | `focusOn` `linkTargets` |
| keeps its first links when something is set later | `link/two-records-of-one-name-are-told-apart-by-their-addresses-columns` | `focusOn` `linkTargets` |
| keeps its first links when something is set later | `link/two-records-of-one-address-are-told-apart-by-their-names-bars` | `focusOn` `linkNames` |
| keeps its first links when something is set later | `link/two-records-of-one-address-are-told-apart-by-their-names-columns` | `focusOn` `linkNames` |
| finds the record by its place | `link/the-focus-stays-on-the-record-without-keys-bars` | `focusOn` |
| finds the record by its place | `link/the-focus-stays-on-the-record-without-keys-columns` | `focusOn` |
| finds the record by its place | `link/two-records-of-one-name-are-told-apart-by-their-addresses-bars` | `focusOn` |
| finds the record by its place | `link/two-records-of-one-name-are-told-apart-by-their-addresses-columns` | `focusOn` |
| finds the record by its place | `link/two-records-of-one-address-are-told-apart-by-their-names-bars` | `focusOn` |
| finds the record by its place | `link/two-records-of-one-address-are-told-apart-by-their-names-columns` | `focusOn` |
| loses the focus when the chart draws again | `link/the-focus-stays-on-the-record-without-keys-bars` | `focusOn` |
| loses the focus when the chart draws again | `link/the-focus-stays-on-the-record-without-keys-columns` | `focusOn` |
| loses the focus when the chart draws again | `link/two-records-of-one-name-are-told-apart-by-their-addresses-bars` | `focusOn` |
| loses the focus when the chart draws again | `link/two-records-of-one-name-are-told-apart-by-their-addresses-columns` | `focusOn` |
| loses the focus when the chart draws again | `link/two-records-of-one-address-are-told-apart-by-their-names-bars` | `focusOn` |
| loses the focus when the chart draws again | `link/two-records-of-one-address-are-told-apart-by-their-names-columns` | `focusOn` |
| keeps the tone of a record with a hidden name | `only-a-hidden-name-takes-the-record-tone-columns` | `recordTonesMarked` `recordToneSaid` `recordLooksToned` `nowhere` |
| keeps the tone of a record with a hidden name | `only-a-hidden-name-takes-the-record-tone-line` | `recordTonesMarked` `recordToneSaid` `recordLooksToned` `nowhere` |
| says the tone of a hidden name to assistive technology | `only-a-hidden-name-takes-the-record-tone-columns` | `recordToneSaid` `nowhere` |
| says the tone of a hidden name to assistive technology | `only-a-hidden-name-takes-the-record-tone-line` | `recordToneSaid` `nowhere` |
| draws the shape of the tone of a record with a hidden name | `only-a-hidden-name-takes-the-record-tone-columns` | `recordLooksToned` |
| draws the shape of the tone of a record with a hidden name | `only-a-hidden-name-takes-the-record-tone-line` | `recordLooksToned` |
| keeps the tone of a hidden name in a tooltip | `only-a-hidden-name-takes-the-record-tone-columns` | `nowhere` |
| keeps the tone of a hidden name in a tooltip | `only-a-hidden-name-takes-the-record-tone-line` | `nowhere` |
| drops the tone of a record with a missing name | `only-a-hidden-name-takes-the-record-tone-columns` | `recordTonesMarked` `recordToneSaid` `recordLooksToned` |
| drops the tone of a record with a missing name | `only-a-hidden-name-takes-the-record-tone-line` | `recordTonesMarked` `recordToneSaid` `recordLooksToned` |
| keeps the tone of a hidden name on the table row | `only-a-hidden-name-takes-the-record-tone-columns` | `recordTonesMarked` `nowhere` |
| keeps the tone of a hidden name on the table row | `only-a-hidden-name-takes-the-record-tone-line` | `recordTonesMarked` `nowhere` |
| writes a hidden name into an attribute | `link/a-hidden-name-has-no-link-bars` | `nowhere` |
| writes a hidden name into an attribute | `link/a-hidden-name-has-no-link-columns` | `nowhere` |
| writes a hidden name into an attribute | `only-a-hidden-name-takes-the-record-tone-bars` | `nowhere` |
| writes a hidden name into an attribute | `only-a-hidden-name-takes-the-record-tone-parts` | `nowhere` |
| writes a hidden name into an attribute | `only-a-hidden-name-takes-the-record-tone-columns` | `nowhere` |
| writes a hidden name into an attribute | `only-a-hidden-name-takes-the-record-tone-line` | `nowhere` |
| writes the address of a record with a hidden name into an attribute | `link/a-hidden-name-has-no-link-bars` | `nowhere` |
| writes the address of a record with a hidden name into an attribute | `link/a-hidden-name-has-no-link-columns` | `nowhere` |
| finds a record without a key by its place | `link/the-focus-stays-on-the-record-without-keys-bars` | `focusOn` |
| finds a record without a key by its place | `link/the-focus-stays-on-the-record-without-keys-columns` | `focusOn` |
| finds a record without a key by its place | `link/two-records-of-one-name-are-told-apart-by-their-addresses-bars` | `focusOn` |
| finds a record without a key by its place | `link/two-records-of-one-name-are-told-apart-by-their-addresses-columns` | `focusOn` |
| finds a record without a key by its place | `link/two-records-of-one-address-are-told-apart-by-their-names-bars` | `focusOn` |
| finds a record without a key by its place | `link/two-records-of-one-address-are-told-apart-by-their-names-columns` | `focusOn` |
| finds a record without a key by its name alone | `link/two-records-of-one-name-are-told-apart-by-their-addresses-bars` | `focusOn` |
| finds a record without a key by its name alone | `link/two-records-of-one-name-are-told-apart-by-their-addresses-columns` | `focusOn` |
| finds a record without a key by its address alone | `link/two-records-of-one-address-are-told-apart-by-their-names-bars` | `focusOn` |
| finds a record without a key by its address alone | `link/two-records-of-one-address-are-told-apart-by-their-names-columns` | `focusOn` |
| gives no table for a partial count | `link/a-partial-count-gives-a-table-too-parts` | `tableLinks` `saysOpens` |
| makes no link on a record | `link/a-name-flagged-hidden-takes-its-tone-and-link-bars` | `linkNames` `linkTargets` |
| makes no link on a record | `link/a-name-flagged-hidden-takes-its-tone-and-link-columns` | `linkNames` `linkTargets` |
| puts the link on the value of a record | `link/a-name-flagged-hidden-takes-its-tone-and-link-bars` | `linkNames` |
| puts the link on the value of a record | `link/a-name-flagged-hidden-takes-its-tone-and-link-columns` | `linkNames` |
| takes the value into the name of a link | `link/a-name-flagged-hidden-takes-its-tone-and-link-bars` | `linkNames` |
| takes the value into the name of a link | `link/a-name-flagged-hidden-takes-its-tone-and-link-columns` | `linkNames` |
| gives each record the address of the next | `link/a-name-flagged-hidden-takes-its-tone-and-link-bars` | `linkTargets` |
| gives each record the address of the next | `link/a-name-flagged-hidden-takes-its-tone-and-link-columns` | `linkTargets` |
| gives each record the address of the next | `link/the-focus-stays-on-the-record-when-the-order-changes-bars` | `linkTargets` |
| gives each record the address of the next | `link/the-focus-stays-on-the-record-when-the-order-changes-columns` | `linkTargets` |
| gives each record the address of the next | `link/the-focus-stays-on-the-record-without-keys-bars` | `linkTargets` |
| gives each record the address of the next | `link/the-focus-stays-on-the-record-without-keys-columns` | `linkTargets` |
| drops the link of a refused address without a word | `link/link-objects-with-addresses-that-may-not-be-linked-bars` | `rowRefused` |
| drops the link of a refused address without a word | `link/link-objects-with-addresses-that-may-not-be-linked-columns` | `rowRefused` |
| links a script address | `link/link-objects-with-addresses-that-may-not-be-linked-bars` | `linkNames` `linkTargets` `rowRefused` |
| links a script address | `link/link-objects-with-addresses-that-may-not-be-linked-columns` | `linkNames` `linkTargets` `rowRefused` |
| links an address with a user name | `link/link-objects-with-addresses-that-may-not-be-linked-bars` | `linkNames` `linkTargets` `rowRefused` |
| links an address with a user name | `link/link-objects-with-addresses-that-may-not-be-linked-columns` | `linkNames` `linkTargets` `rowRefused` |
| writes the address of a record with no link into the chart | `link/a-name-flagged-hidden-takes-its-tone-and-link-bars` | `nowhere` |
| writes the address of a record with no link into the chart | `link/a-name-flagged-hidden-takes-its-tone-and-link-columns` | `nowhere` |
| keeps the link of a hidden name | `link/a-name-flagged-hidden-takes-its-tone-and-link-bars` | `linkNames` `linkTargets` `nowhere` |
| keeps the link of a hidden name | `link/a-name-flagged-hidden-takes-its-tone-and-link-columns` | `linkNames` `linkTargets` `nowhere` |
| sends a press on a mark to the next record | `link/a-name-flagged-hidden-takes-its-tone-and-link-bars` | `markPressSafe` |
| sends a press on a mark to the next record | `link/a-name-flagged-hidden-takes-its-tone-and-link-columns` | `markPressSafe` |
| follows a refused address from a mark | `link/link-objects-with-addresses-that-may-not-be-linked-bars` | `markPressSafe` |
| follows a refused address from a mark | `link/link-objects-with-addresses-that-may-not-be-linked-columns` | `markPressSafe` |
| keeps the tone of a record with a hidden name | `link/a-name-flagged-hidden-takes-its-tone-and-link-bars` | `recordTonesMarked` `recordToneSaid` `recordLooksToned` `nowhere` |
| keeps the tone of a record with a hidden name | `link/a-name-flagged-hidden-takes-its-tone-and-link-columns` | `recordTonesMarked` `recordToneSaid` `recordLooksToned` `nowhere` |
| says the tone of a hidden name to assistive technology | `link/a-name-flagged-hidden-takes-its-tone-and-link-bars` | `recordToneSaid` `nowhere` |
| says the tone of a hidden name to assistive technology | `link/a-name-flagged-hidden-takes-its-tone-and-link-columns` | `recordToneSaid` `nowhere` |
| draws the shape of the tone of a record with a hidden name | `link/a-name-flagged-hidden-takes-its-tone-and-link-bars` | `recordLooksToned` |
| draws the shape of the tone of a record with a hidden name | `link/a-name-flagged-hidden-takes-its-tone-and-link-columns` | `recordLooksToned` |
| keeps the tone of a hidden name in a tooltip | `link/a-name-flagged-hidden-takes-its-tone-and-link-bars` | `nowhere` |
| keeps the tone of a hidden name in a tooltip | `link/a-name-flagged-hidden-takes-its-tone-and-link-columns` | `nowhere` |
| keeps the tone of a hidden name on the table row | `link/a-name-flagged-hidden-takes-its-tone-and-link-columns` | `recordTonesMarked` `nowhere` |
| writes a hidden name into an attribute | `link/a-name-flagged-hidden-takes-its-tone-and-link-bars` | `nowhere` |
| writes a hidden name into an attribute | `link/a-name-flagged-hidden-takes-its-tone-and-link-columns` | `nowhere` |
| writes the address of a record with a hidden name into an attribute | `link/a-name-flagged-hidden-takes-its-tone-and-link-bars` | `nowhere` |
| writes the address of a record with a hidden name into an attribute | `link/a-name-flagged-hidden-takes-its-tone-and-link-columns` | `nowhere` |
| trusts the address of a link object | `link/link-objects-with-addresses-that-may-not-be-linked-bars` | `linkNames` `linkTargets` `rowRefused` |
| trusts the address of a link object | `link/link-objects-with-addresses-that-may-not-be-linked-columns` | `linkNames` `linkTargets` `rowRefused` |
| gives the opened page a handle on this one | `link/the-name-is-the-link-bars` | `noHandle` |
| gives the opened page a handle on this one | `link/the-name-is-the-link-parts` | `noHandle` |
| gives the opened page a handle on this one | `link/the-name-is-the-link-columns` | `noHandle` |
| gives the opened page a handle on this one | `link/the-name-is-the-link-line` | `noHandle` |
| sends the whole address of this page along | `link/the-name-is-the-link-bars` | `originOnly` |
| sends the whole address of this page along | `link/the-name-is-the-link-parts` | `originOnly` |
| sends the whole address of this page along | `link/the-name-is-the-link-columns` | `originOnly` |
| sends the whole address of this page along | `link/the-name-is-the-link-line` | `originOnly` |
| opens a press on a mark with nothing held back | `link/the-name-is-the-link-bars` | `noHandle` `originOnly` |
| opens a press on a mark with nothing held back | `link/the-name-is-the-link-parts` | `noHandle` `originOnly` |
| opens a press on a mark with nothing held back | `link/the-name-is-the-link-columns` | `noHandle` `originOnly` |
| opens a press on a mark with nothing held back | `link/the-name-is-the-link-line` | `noHandle` `originOnly` |
| asks for a linked address before any press | `link/the-name-is-the-link-bars` | `askedFor` |
| asks for a linked address before any press | `link/the-name-is-the-link-parts` | `askedFor` |
| asks for a linked address before any press | `link/the-name-is-the-link-columns` | `askedFor` |
| asks for a linked address before any press | `link/the-name-is-the-link-line` | `askedFor` |
| writes the key of a record into an attribute | `link/the-focus-stays-on-the-record-when-the-order-changes-bars` | `nowhere` |
| writes the key of a record into an attribute | `link/the-focus-stays-on-the-record-when-the-order-changes-columns` | `nowhere` |
| writes the key of a record into an attribute | `link/two-alike-records-are-told-apart-by-their-keys-bars` | `nowhere` |
| writes the key of a record into an attribute | `link/two-alike-records-are-told-apart-by-their-keys-columns` | `nowhere` |
| writes the key of a record into an attribute | `link/the-focused-link-stays-in-sight-when-records-come-in-above-bars` | `nowhere` |
| keeps the old address of a link that stays | `link/a-link-refused-later-bars` | `linkTargets` |
| keeps the old address of a link that stays | `link/a-link-refused-later-columns` | `linkTargets` |
| keeps the old address of a link that stays | `link/the-focus-stays-on-the-record-when-the-order-changes-bars` | `linkTargets` |
| keeps the old address of a link that stays | `link/the-focus-stays-on-the-record-when-the-order-changes-columns` | `linkTargets` |
| keeps the old address of a link that stays | `link/the-focus-stays-on-the-record-without-keys-bars` | `linkTargets` |
| keeps the old address of a link that stays | `link/the-focus-stays-on-the-record-without-keys-columns` | `linkTargets` |
| keeps the old address of a link that stays | `link/two-records-of-one-name-are-told-apart-by-their-addresses-bars` | `linkTargets` |
| keeps the old address of a link that stays | `link/two-records-of-one-name-are-told-apart-by-their-addresses-columns` | `linkTargets` |
| knows a hidden name by its reason alone | `link/a-name-flagged-hidden-takes-its-tone-and-link-bars` | `linkNames` `linkTargets` `recordTonesMarked` `recordToneSaid` `recordLooksToned` `nowhere` |
| knows a hidden name by its reason alone | `link/a-name-flagged-hidden-takes-its-tone-and-link-columns` | `linkNames` `linkTargets` `recordTonesMarked` `recordToneSaid` `recordLooksToned` `nowhere` |
| reads an empty list of part names as split | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-bars` | `rows` |
| reads an empty list of part names as split | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-columns` | `rows` |
| reads an empty list of part names as split | `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-bars` | `rows` |
| reads an empty list of part names as split | `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-columns` | `rows` |
| makes no link on a record | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-bars` | `focusBefore` `linkNames` |
| makes no link on a record | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-columns` | `focusBefore` `linkNames` |
| makes no link on a record | `link/a-renamed-record-keeps-the-focus-by-its-address-bars` | `focusBefore` `focusOn` `linkNames` `linkTargets` |
| makes no link on a record | `link/a-renamed-record-keeps-the-focus-by-its-address-columns` | `focusBefore` `focusOn` `linkNames` `linkTargets` |
| makes no link on a record | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-bars` | `focusBefore` |
| makes no link on a record | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-columns` | `focusBefore` |
| makes no link on a record | `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-bars` | `focusBefore` |
| makes no link on a record | `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-columns` | `focusBefore` |
| makes no link on a record | `link/an-address-that-two-records-had-finds-none-bars` | `focusBefore` `linkNames` |
| makes no link on a record | `link/an-address-that-two-records-had-finds-none-columns` | `focusBefore` `linkNames` |
| makes no link on a record | `link/an-address-that-two-records-have-now-finds-none-bars` | `focusBefore` `linkNames` |
| makes no link on a record | `link/an-address-that-two-records-have-now-finds-none-columns` | `focusBefore` `linkNames` |
| puts the link on the value of a record | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-bars` | `linkNames` |
| puts the link on the value of a record | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-columns` | `linkNames` |
| puts the link on the value of a record | `link/a-renamed-record-keeps-the-focus-by-its-address-bars` | `linkNames` |
| puts the link on the value of a record | `link/a-renamed-record-keeps-the-focus-by-its-address-columns` | `linkNames` |
| puts the link on the value of a record | `link/an-address-that-two-records-had-finds-none-bars` | `linkNames` |
| puts the link on the value of a record | `link/an-address-that-two-records-had-finds-none-columns` | `linkNames` |
| puts the link on the value of a record | `link/an-address-that-two-records-have-now-finds-none-bars` | `linkNames` |
| puts the link on the value of a record | `link/an-address-that-two-records-have-now-finds-none-columns` | `linkNames` |
| takes the value into the name of a link | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-bars` | `linkNames` |
| takes the value into the name of a link | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-columns` | `linkNames` |
| takes the value into the name of a link | `link/a-renamed-record-keeps-the-focus-by-its-address-bars` | `linkNames` |
| takes the value into the name of a link | `link/a-renamed-record-keeps-the-focus-by-its-address-columns` | `linkNames` |
| takes the value into the name of a link | `link/an-address-that-two-records-had-finds-none-bars` | `linkNames` |
| takes the value into the name of a link | `link/an-address-that-two-records-had-finds-none-columns` | `linkNames` |
| takes the value into the name of a link | `link/an-address-that-two-records-have-now-finds-none-bars` | `linkNames` |
| takes the value into the name of a link | `link/an-address-that-two-records-have-now-finds-none-columns` | `linkNames` |
| gives each record the address of the next | `link/a-renamed-record-keeps-the-focus-by-its-address-bars` | `linkTargets` |
| gives each record the address of the next | `link/a-renamed-record-keeps-the-focus-by-its-address-columns` | `linkTargets` |
| keeps its first links when something is set later | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-bars` | `linkNames` |
| keeps its first links when something is set later | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-columns` | `linkNames` |
| keeps its first links when something is set later | `link/a-renamed-record-keeps-the-focus-by-its-address-bars` | `focusOn` `linkNames` `linkTargets` |
| keeps its first links when something is set later | `link/a-renamed-record-keeps-the-focus-by-its-address-columns` | `focusOn` `linkNames` `linkTargets` |
| keeps its first links when something is set later | `link/an-address-that-two-records-had-finds-none-bars` | `focusOn` `linkNames` |
| keeps its first links when something is set later | `link/an-address-that-two-records-had-finds-none-columns` | `focusOn` `linkNames` |
| keeps its first links when something is set later | `link/an-address-that-two-records-have-now-finds-none-bars` | `focusOn` `linkNames` |
| keeps its first links when something is set later | `link/an-address-that-two-records-have-now-finds-none-columns` | `focusOn` `linkNames` |
| finds the record by its place | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-bars` | `focusOn` |
| finds the record by its place | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-columns` | `focusOn` |
| finds the record by its place | `link/a-renamed-record-keeps-the-focus-by-its-address-bars` | `focusOn` |
| finds the record by its place | `link/a-renamed-record-keeps-the-focus-by-its-address-columns` | `focusOn` |
| finds the record by its place | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-bars` | `focusOn` |
| finds the record by its place | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-columns` | `focusOn` |
| finds the record by its place | `link/an-address-that-two-records-have-now-finds-none-bars` | `focusOn` |
| finds the record by its place | `link/an-address-that-two-records-have-now-finds-none-columns` | `focusOn` |
| loses the focus when the chart draws again | `link/a-renamed-record-keeps-the-focus-by-its-address-bars` | `focusOn` |
| loses the focus when the chart draws again | `link/a-renamed-record-keeps-the-focus-by-its-address-columns` | `focusOn` |
| loses the focus to the top of the page when a link goes | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-bars` | `focusOn` |
| loses the focus to the top of the page when a link goes | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-columns` | `focusOn` |
| loses the focus to the top of the page when a link goes | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-bars` | `focusOn` |
| loses the focus to the top of the page when a link goes | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-columns` | `focusOn` |
| loses the focus to the top of the page when a link goes | `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-bars` | `focusOn` |
| loses the focus to the top of the page when a link goes | `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-columns` | `focusOn` |
| loses the focus to the top of the page when a link goes | `link/an-address-that-two-records-had-finds-none-bars` | `focusOn` |
| loses the focus to the top of the page when a link goes | `link/an-address-that-two-records-had-finds-none-columns` | `focusOn` |
| loses the focus to the top of the page when a link goes | `link/an-address-that-two-records-have-now-finds-none-bars` | `focusOn` |
| loses the focus to the top of the page when a link goes | `link/an-address-that-two-records-have-now-finds-none-columns` | `focusOn` |
| moves the focus to another link when a link goes | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-bars` | `focusOn` |
| moves the focus to another link when a link goes | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-columns` | `focusOn` |
| moves the focus to another link when a link goes | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-bars` | `focusOn` |
| moves the focus to another link when a link goes | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-columns` | `focusOn` |
| moves the focus to another link when a link goes | `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-bars` | `focusOn` |
| moves the focus to another link when a link goes | `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-columns` | `focusOn` |
| moves the focus to another link when a link goes | `link/an-address-that-two-records-had-finds-none-bars` | `focusOn` |
| moves the focus to another link when a link goes | `link/an-address-that-two-records-had-finds-none-columns` | `focusOn` |
| moves the focus to another link when a link goes | `link/an-address-that-two-records-have-now-finds-none-bars` | `focusOn` |
| moves the focus to another link when a link goes | `link/an-address-that-two-records-have-now-finds-none-columns` | `focusOn` |
| finds a record without a key by its place | `link/a-renamed-record-keeps-the-focus-by-its-address-bars` | `focusOn` |
| finds a record without a key by its place | `link/a-renamed-record-keeps-the-focus-by-its-address-columns` | `focusOn` |
| finds a record without a key by its place | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-bars` | `focusOn` |
| finds a record without a key by its place | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-columns` | `focusOn` |
| finds a record without a key by its place | `link/an-address-that-two-records-have-now-finds-none-bars` | `focusOn` |
| finds a record without a key by its place | `link/an-address-that-two-records-have-now-finds-none-columns` | `focusOn` |
| finds a record without a key by its name alone | `link/a-renamed-record-keeps-the-focus-by-its-address-bars` | `focusOn` |
| finds a record without a key by its name alone | `link/a-renamed-record-keeps-the-focus-by-its-address-columns` | `focusOn` |
| finds a record without a key by its name alone | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-bars` | `focusOn` |
| finds a record without a key by its name alone | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-columns` | `focusOn` |
| finds a record without a key by its name alone | `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-bars` | `focusOn` |
| finds a record without a key by its name alone | `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-columns` | `focusOn` |
| finds a record without a key by its address alone | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-bars` | `focusOn` |
| finds a record without a key by its address alone | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-columns` | `focusOn` |
| finds a record without a key by its address alone | `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-bars` | `focusOn` |
| finds a record without a key by its address alone | `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-columns` | `focusOn` |
| finds a record without a key by its address alone | `link/an-address-that-two-records-had-finds-none-bars` | `focusOn` |
| finds a record without a key by its address alone | `link/an-address-that-two-records-had-finds-none-columns` | `focusOn` |
| finds a record without a key by its address alone | `link/an-address-that-two-records-have-now-finds-none-bars` | `focusOn` |
| finds a record without a key by its address alone | `link/an-address-that-two-records-have-now-finds-none-columns` | `focusOn` |
| loses a renamed record | `link/a-renamed-record-keeps-the-focus-by-its-address-bars` | `focusOn` |
| loses a renamed record | `link/a-renamed-record-keeps-the-focus-by-its-address-columns` | `focusOn` |
| takes the first of two alike records | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-bars` | `focusOn` |
| takes the first of two alike records | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-columns` | `focusOn` |
| takes the first of two alike records | `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-bars` | `focusOn` |
| takes the first of two alike records | `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-columns` | `focusOn` |
| counts alike records only as they are now | `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-bars` | `focusOn` |
| counts alike records only as they are now | `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-columns` | `focusOn` |
| takes an address that two records had | `link/an-address-that-two-records-had-finds-none-bars` | `focusOn` |
| takes an address that two records had | `link/an-address-that-two-records-had-finds-none-columns` | `focusOn` |
| takes an address that two records have now | `link/an-address-that-two-records-have-now-finds-none-bars` | `focusOn` |
| takes an address that two records have now | `link/an-address-that-two-records-have-now-finds-none-columns` | `focusOn` |
| takes the first record of a key that occurs twice | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-bars` | `focusOn` |
| takes the first record of a key that occurs twice | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-columns` | `focusOn` |
| writes the key of a record into an attribute | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-bars` | `nowhere` |
| writes the key of a record into an attribute | `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-columns` | `nowhere` |
| keeps the old address of a link that stays | `link/a-renamed-record-keeps-the-focus-by-its-address-bars` | `linkTargets` |
| keeps the old address of a link that stays | `link/a-renamed-record-keeps-the-focus-by-its-address-columns` | `linkTargets` |
| takes a missing part for zero | `a-hidden-first-part-hides-the-count-of-its-record` | `partial` |
| takes a missing record for zeros | `parts-do-not-say-a-hidden-name-among-those-with-a-missing-value` | `saidMissing` `rows` |
| takes a missing record for zeros | `parts-do-not-say-that-a-hidden-value-is-partial` | `saidMissing` |
| says what is missing only behind the control | `parts-do-not-say-a-hidden-name-among-those-with-a-missing-value` | `saidMissing` |
| says what is missing only behind the control | `parts-do-not-say-that-a-hidden-value-is-partial` | `saidMissing` |
| counts a hidden value in the sum | `a-hidden-first-part-hides-the-count-of-its-record` | `partial` |
| drops the partial count of the host | `a-value-absent-for-another-reason-keeps-its-partial-count-bars` | `covered` |
| drops the partial count of the host | `a-value-absent-for-another-reason-keeps-its-partial-count-parts` | `covered` |
| drops the partial count of the host | `a-value-absent-for-another-reason-keeps-its-partial-count-columns` | `covered` |
| drops the partial count of the host | `a-value-absent-for-another-reason-keeps-its-partial-count-line` | `covered` |
| gives the partial count of a hidden value | `a-hidden-number-keeps-its-partial-count-back-bars` | `covered` `nowhere` |
| gives the partial count of a hidden value | `a-hidden-value-keeps-its-partial-count-back-parts` | `covered` `nowhere` |
| gives the partial count of a hidden value | `a-hidden-number-keeps-its-partial-count-back-parts` | `covered` `nowhere` |
| gives the partial count of a hidden value | `a-hidden-number-keeps-its-partial-count-back-columns` | `covered` `nowhere` |
| gives the partial count of a hidden value | `a-hidden-value-keeps-its-partial-count-back-line` | `covered` `nowhere` |
| gives the partial count of a hidden value | `a-hidden-number-keeps-its-partial-count-back-line` | `covered` `nowhere` |
| gives the partial count of a hidden value | `parts-do-not-say-that-a-hidden-value-is-partial` | `covered` `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-record-shows-no-count` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-part-hides-the-count-of-its-record` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-first-part-hides-the-count-of-its-record` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-null-shows-no-count` | `nowhere` |
| writes the count of a hidden figure in short | `columns-give-no-count-of-a-hidden-record` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-value-keeps-its-partial-count-back-bars` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-number-keeps-its-partial-count-back-bars` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-value-keeps-its-partial-count-back-parts` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-number-keeps-its-partial-count-back-parts` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-value-keeps-its-partial-count-back-columns` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-number-keeps-its-partial-count-back-columns` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-value-keeps-its-partial-count-back-line` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-number-keeps-its-partial-count-back-line` | `nowhere` |
| writes the count of a hidden figure in short | `parts-do-not-say-that-a-hidden-value-is-partial` | `nowhere` |
| gives the partial count of a hidden value where a number is given | `a-hidden-number-keeps-its-partial-count-back-bars` | `covered` `nowhere` |
| gives the partial count of a hidden value where a number is given | `a-hidden-number-keeps-its-partial-count-back-parts` | `covered` `nowhere` |
| gives the partial count of a hidden value where a number is given | `a-hidden-number-keeps-its-partial-count-back-columns` | `covered` `nowhere` |
| gives the partial count of a hidden value where a number is given | `a-hidden-number-keeps-its-partial-count-back-line` | `covered` `nowhere` |
| gives the partial count of a hidden value in a line and parts | `a-hidden-value-keeps-its-partial-count-back-parts` | `covered` `nowhere` |
| gives the partial count of a hidden value in a line and parts | `a-hidden-number-keeps-its-partial-count-back-parts` | `covered` `nowhere` |
| gives the partial count of a hidden value in a line and parts | `a-hidden-value-keeps-its-partial-count-back-line` | `covered` `nowhere` |
| gives the partial count of a hidden value in a line and parts | `a-hidden-number-keeps-its-partial-count-back-line` | `covered` `nowhere` |
| gives the partial count of a hidden value in a line and parts | `parts-do-not-say-that-a-hidden-value-is-partial` | `covered` `nowhere` |
| drops the partial count beside every missing value | `a-value-absent-for-another-reason-keeps-its-partial-count-bars` | `covered` |
| drops the partial count beside every missing value | `a-value-absent-for-another-reason-keeps-its-partial-count-parts` | `covered` |
| drops the partial count beside every missing value | `a-value-absent-for-another-reason-keeps-its-partial-count-columns` | `covered` |
| drops the partial count beside every missing value | `a-value-absent-for-another-reason-keeps-its-partial-count-line` | `covered` |
| hides the count only where the last part is hidden | `a-hidden-first-part-hides-the-count-of-its-record` | `covered` `summaryOwnPartial` `nowhere` |
| says of a hidden value that a part of it is missing | `parts-do-not-say-that-a-hidden-value-is-partial` | `saidMissing` |
| calls every missing part no value | `a-hidden-number-keeps-its-partial-count-back-bars` | `whyNot` |
| calls every missing part no value | `a-hidden-value-keeps-its-partial-count-back-parts` | `whyNot` |
| calls every missing part no value | `a-hidden-number-keeps-its-partial-count-back-parts` | `whyNot` |
| calls every missing part no value | `a-hidden-number-keeps-its-partial-count-back-columns` | `whyNot` |
| calls every missing part no value | `a-hidden-value-keeps-its-partial-count-back-line` | `whyNot` |
| calls every missing part no value | `a-hidden-number-keeps-its-partial-count-back-line` | `whyNot` |
| calls a missing part unreadable | `a-hidden-number-keeps-its-partial-count-back-bars` | `whyNot` |
| calls a missing part unreadable | `a-hidden-value-keeps-its-partial-count-back-parts` | `whyNot` |
| calls a missing part unreadable | `a-hidden-number-keeps-its-partial-count-back-parts` | `whyNot` |
| calls a missing part unreadable | `a-hidden-number-keeps-its-partial-count-back-columns` | `whyNot` |
| calls a missing part unreadable | `a-hidden-value-keeps-its-partial-count-back-line` | `whyNot` |
| calls a missing part unreadable | `a-hidden-number-keeps-its-partial-count-back-line` | `whyNot` |
| says a record is partial when none is | `a-hidden-first-part-hides-the-count-of-its-record` | `summaryOwnPartial` |
| writes the count of a hidden figure | `a-hidden-first-part-hides-the-count-of-its-record` | `covered` `nowhere` |
| hides the count only when the whole record is hidden | `a-hidden-first-part-hides-the-count-of-its-record` | `covered` `summaryOwnPartial` `nowhere` |
| counts a withheld record as partial | `a-hidden-first-part-hides-the-count-of-its-record` | `summaryOwnPartial` |
| shows a number beside a hidden item | `a-hidden-number-keeps-its-partial-count-back-bars` | `whyNot` `nowhere` |
| shows a number beside a hidden item | `a-hidden-number-keeps-its-partial-count-back-parts` | `whyNot` `nowhere` |
| shows a number beside a hidden item | `a-hidden-number-keeps-its-partial-count-back-columns` | `whyNot` `nowhere` |
| shows a number beside a hidden item | `a-hidden-number-keeps-its-partial-count-back-line` | `whyNot` `nowhere` |
| names no record whose value is missing | `parts-do-not-say-a-hidden-name-among-those-with-a-missing-value` | `saidMissing` |
| names no record whose value is missing | `parts-do-not-say-that-a-hidden-value-is-partial` | `saidMissing` |
| drops a record without a name | `parts-do-not-say-a-hidden-name-among-those-with-a-missing-value` | `rows` |
| writes a hidden name into an attribute | `parts-do-not-say-a-hidden-name-among-those-with-a-missing-value` | `nowhere` |
| knows a hidden name by its reason alone | `parts-do-not-say-a-hidden-name-among-those-with-a-missing-value` | `saidMissing` `rows` `nowhere` |
| names a record with a hidden name among those with a missing value | `parts-do-not-say-a-hidden-name-among-those-with-a-missing-value` | `saidMissing` |
| says of a hidden value that a part of it is missing | `a-hidden-value-keeps-its-partial-count-back-bars` | `saidMissing` |
| says of a hidden value that a part of it is missing | `a-hidden-number-keeps-its-partial-count-back-bars` | `saidMissing` |
| says of a hidden value that a part of it is missing | `a-hidden-value-keeps-its-partial-count-back-parts` | `saidMissing` |
| says of a hidden value that a part of it is missing | `a-hidden-number-keeps-its-partial-count-back-parts` | `saidMissing` |
| says of a hidden value that a part of it is missing | `a-hidden-value-keeps-its-partial-count-back-columns` | `saidMissing` |
| says of a hidden value that a part of it is missing | `a-hidden-number-keeps-its-partial-count-back-columns` | `saidMissing` |
| says of a hidden value that a part of it is missing | `a-hidden-value-keeps-its-partial-count-back-line` | `saidMissing` |
| says of a hidden value that a part of it is missing | `a-hidden-number-keeps-its-partial-count-back-line` | `saidMissing` |
| writes the count of a hidden figure as a share | `a-hidden-record-shows-no-count` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-part-hides-the-count-of-its-record` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-first-part-hides-the-count-of-its-record` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-null-shows-no-count` | `nowhere` |
| writes the count of a hidden figure as a share | `columns-give-no-count-of-a-hidden-record` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-value-keeps-its-partial-count-back-bars` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-number-keeps-its-partial-count-back-bars` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-value-keeps-its-partial-count-back-parts` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-number-keeps-its-partial-count-back-parts` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-value-keeps-its-partial-count-back-columns` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-number-keeps-its-partial-count-back-columns` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-value-keeps-its-partial-count-back-line` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-number-keeps-its-partial-count-back-line` | `nowhere` |
| writes the count of a hidden figure as a share | `parts-do-not-say-that-a-hidden-value-is-partial` | `nowhere` |
| scales each record to the full length | `a-hidden-number-keeps-its-partial-count-back-bars` | `lengths` |
| scales each record to the full length | `a-hidden-number-keeps-its-partial-count-back-parts` | `shares` |
| scales each record to the full length | `a-hidden-number-keeps-its-partial-count-back-columns` | `lengths` |
| takes a missing part for zero | `a-hidden-middle-part-hides-the-count-of-its-record` | `partial` |
| counts a hidden value in the sum | `a-hidden-middle-part-hides-the-count-of-its-record` | `partial` |
| gives the partial count of a hidden value | `a-hidden-item-keeps-the-partial-count-back-bars` | `covered` `nowhere` |
| gives the partial count of a hidden value | `a-value-hidden-later-takes-its-partial-count-along-bars` | `covered` `nowhere` |
| gives the partial count of a hidden value | `a-hidden-item-keeps-the-partial-count-back-parts` | `covered` `nowhere` |
| gives the partial count of a hidden value | `a-value-hidden-later-takes-its-partial-count-along-parts` | `covered` `nowhere` |
| gives the partial count of a hidden value | `a-hidden-item-keeps-the-partial-count-back-columns` | `covered` `nowhere` |
| gives the partial count of a hidden value | `a-value-hidden-later-takes-its-partial-count-along-columns` | `covered` `nowhere` |
| gives the partial count of a hidden value | `a-hidden-item-keeps-the-partial-count-back-line` | `covered` `nowhere` |
| gives the partial count of a hidden value | `a-value-hidden-later-takes-its-partial-count-along-line` | `covered` `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-middle-part-hides-the-count-of-its-record` | `nowhere` |
| writes the count of a hidden figure in short | `a-part-hidden-later-takes-the-count-along` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-item-keeps-the-partial-count-back-bars` | `nowhere` |
| writes the count of a hidden figure in short | `a-value-hidden-later-takes-its-partial-count-along-bars` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-item-keeps-the-partial-count-back-parts` | `nowhere` |
| writes the count of a hidden figure in short | `a-value-hidden-later-takes-its-partial-count-along-parts` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-item-keeps-the-partial-count-back-columns` | `nowhere` |
| writes the count of a hidden figure in short | `a-value-hidden-later-takes-its-partial-count-along-columns` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-item-keeps-the-partial-count-back-line` | `nowhere` |
| writes the count of a hidden figure in short | `a-value-hidden-later-takes-its-partial-count-along-line` | `nowhere` |
| gives the partial count of a hidden value where a number is given | `a-hidden-item-keeps-the-partial-count-back-bars` | `covered` `nowhere` |
| gives the partial count of a hidden value where a number is given | `a-value-hidden-later-takes-its-partial-count-along-bars` | `covered` `nowhere` |
| gives the partial count of a hidden value where a number is given | `a-hidden-item-keeps-the-partial-count-back-parts` | `covered` `nowhere` |
| gives the partial count of a hidden value where a number is given | `a-value-hidden-later-takes-its-partial-count-along-parts` | `covered` `nowhere` |
| gives the partial count of a hidden value where a number is given | `a-hidden-item-keeps-the-partial-count-back-columns` | `covered` `nowhere` |
| gives the partial count of a hidden value where a number is given | `a-value-hidden-later-takes-its-partial-count-along-columns` | `covered` `nowhere` |
| gives the partial count of a hidden value where a number is given | `a-hidden-item-keeps-the-partial-count-back-line` | `covered` `nowhere` |
| gives the partial count of a hidden value where a number is given | `a-value-hidden-later-takes-its-partial-count-along-line` | `covered` `nowhere` |
| gives the partial count of a hidden value in a line and parts | `a-hidden-item-keeps-the-partial-count-back-parts` | `covered` `nowhere` |
| gives the partial count of a hidden value in a line and parts | `a-value-hidden-later-takes-its-partial-count-along-parts` | `covered` `nowhere` |
| gives the partial count of a hidden value in a line and parts | `a-hidden-item-keeps-the-partial-count-back-line` | `covered` `nowhere` |
| gives the partial count of a hidden value in a line and parts | `a-value-hidden-later-takes-its-partial-count-along-line` | `covered` `nowhere` |
| hides the count only where the last part is hidden | `a-hidden-middle-part-hides-the-count-of-its-record` | `covered` `summaryOwnPartial` `nowhere` |
| says of a hidden value that a part of it is missing | `a-hidden-item-keeps-the-partial-count-back-bars` | `saidMissing` |
| says of a hidden value that a part of it is missing | `a-value-hidden-later-takes-its-partial-count-along-bars` | `saidMissing` |
| says of a hidden value that a part of it is missing | `a-hidden-item-keeps-the-partial-count-back-parts` | `saidMissing` |
| says of a hidden value that a part of it is missing | `a-value-hidden-later-takes-its-partial-count-along-parts` | `saidMissing` |
| says of a hidden value that a part of it is missing | `a-hidden-item-keeps-the-partial-count-back-columns` | `saidMissing` |
| says of a hidden value that a part of it is missing | `a-value-hidden-later-takes-its-partial-count-along-columns` | `saidMissing` |
| says of a hidden value that a part of it is missing | `a-hidden-item-keeps-the-partial-count-back-line` | `saidMissing` |
| says of a hidden value that a part of it is missing | `a-value-hidden-later-takes-its-partial-count-along-line` | `saidMissing` |
| writes the count of a hidden figure as a share | `a-hidden-middle-part-hides-the-count-of-its-record` | `nowhere` |
| writes the count of a hidden figure as a share | `a-part-hidden-later-takes-the-count-along` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-item-keeps-the-partial-count-back-bars` | `nowhere` |
| writes the count of a hidden figure as a share | `a-value-hidden-later-takes-its-partial-count-along-bars` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-item-keeps-the-partial-count-back-parts` | `nowhere` |
| writes the count of a hidden figure as a share | `a-value-hidden-later-takes-its-partial-count-along-parts` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-item-keeps-the-partial-count-back-columns` | `nowhere` |
| writes the count of a hidden figure as a share | `a-value-hidden-later-takes-its-partial-count-along-columns` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-item-keeps-the-partial-count-back-line` | `nowhere` |
| writes the count of a hidden figure as a share | `a-value-hidden-later-takes-its-partial-count-along-line` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-record-shows-no-count` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-part-hides-the-count-of-its-record` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-first-part-hides-the-count-of-its-record` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-middle-part-hides-the-count-of-its-record` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-part-hidden-later-takes-the-count-along` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-null-shows-no-count` | `nowhere` |
| writes the count of a hidden figure with two decimals | `columns-give-no-count-of-a-hidden-record` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-value-keeps-its-partial-count-back-bars` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-number-keeps-its-partial-count-back-bars` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-item-keeps-the-partial-count-back-bars` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-value-hidden-later-takes-its-partial-count-along-bars` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-value-keeps-its-partial-count-back-parts` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-number-keeps-its-partial-count-back-parts` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-item-keeps-the-partial-count-back-parts` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-value-hidden-later-takes-its-partial-count-along-parts` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-value-keeps-its-partial-count-back-columns` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-number-keeps-its-partial-count-back-columns` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-item-keeps-the-partial-count-back-columns` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-value-hidden-later-takes-its-partial-count-along-columns` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-value-keeps-its-partial-count-back-line` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-number-keeps-its-partial-count-back-line` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-item-keeps-the-partial-count-back-line` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-value-hidden-later-takes-its-partial-count-along-line` | `nowhere` |
| writes the count of a hidden figure with two decimals | `parts-do-not-say-that-a-hidden-value-is-partial` | `nowhere` |
| draws a hidden number | `a-hidden-number-keeps-its-partial-count-back-bars` | `recordMarks` `lengths` |
| draws a hidden number | `a-hidden-item-keeps-the-partial-count-back-bars` | `recordMarks` |
| draws a hidden number | `a-value-hidden-later-takes-its-partial-count-along-bars` | `recordMarks` |
| draws a hidden number | `a-hidden-number-keeps-its-partial-count-back-parts` | `recordMarks` `shares` |
| draws a hidden number | `a-hidden-item-keeps-the-partial-count-back-parts` | `recordMarks` |
| draws a hidden number | `a-value-hidden-later-takes-its-partial-count-along-parts` | `recordMarks` |
| draws a hidden number | `a-hidden-number-keeps-its-partial-count-back-columns` | `recordMarks` `lengths` |
| draws a hidden number | `a-hidden-item-keeps-the-partial-count-back-columns` | `recordMarks` |
| draws a hidden number | `a-value-hidden-later-takes-its-partial-count-along-columns` | `recordMarks` |
| draws a hidden number | `a-hidden-number-keeps-its-partial-count-back-line` | `recordMarks` `scaleKept` `strokes` |
| draws a hidden number | `a-hidden-item-keeps-the-partial-count-back-line` | `recordMarks` `scaleKept` `strokes` |
| draws a hidden number | `a-value-hidden-later-takes-its-partial-count-along-line` | `recordMarks` `scaleKept` `strokes` |
| reads a list of absences for the value and not for its partial count | `a-hidden-item-keeps-the-partial-count-back-bars` | `covered` `nowhere` |
| reads a list of absences for the value and not for its partial count | `a-hidden-item-keeps-the-partial-count-back-parts` | `covered` `nowhere` |
| reads a list of absences for the value and not for its partial count | `a-hidden-item-keeps-the-partial-count-back-columns` | `covered` `nowhere` |
| reads a list of absences for the value and not for its partial count | `a-hidden-item-keeps-the-partial-count-back-line` | `covered` `nowhere` |
| hides the count only where the first or the last part is hidden | `a-hidden-middle-part-hides-the-count-of-its-record` | `covered` `summaryOwnPartial` `nowhere` |
| keeps the count of a figure that is hidden later | `a-part-hidden-later-takes-the-count-along` | `nowhere` |
| keeps the count of a figure that is hidden later | `a-value-hidden-later-takes-its-partial-count-along-bars` | `nowhere` |
| keeps the count of a figure that is hidden later | `a-value-hidden-later-takes-its-partial-count-along-parts` | `nowhere` |
| keeps the count of a figure that is hidden later | `a-value-hidden-later-takes-its-partial-count-along-columns` | `nowhere` |
| keeps the count of a figure that is hidden later | `a-value-hidden-later-takes-its-partial-count-along-line` | `nowhere` |
| calls every missing part no value | `a-hidden-item-keeps-the-partial-count-back-bars` | `whyNot` |
| calls every missing part no value | `a-value-hidden-later-takes-its-partial-count-along-bars` | `whyNot` |
| calls every missing part no value | `a-hidden-item-keeps-the-partial-count-back-parts` | `whyNot` |
| calls every missing part no value | `a-value-hidden-later-takes-its-partial-count-along-parts` | `whyNot` |
| calls every missing part no value | `a-hidden-item-keeps-the-partial-count-back-columns` | `whyNot` |
| calls every missing part no value | `a-value-hidden-later-takes-its-partial-count-along-columns` | `whyNot` |
| calls every missing part no value | `a-hidden-item-keeps-the-partial-count-back-line` | `whyNot` |
| calls every missing part no value | `a-value-hidden-later-takes-its-partial-count-along-line` | `whyNot` |
| calls a missing part unreadable | `a-hidden-item-keeps-the-partial-count-back-bars` | `whyNot` |
| calls a missing part unreadable | `a-value-hidden-later-takes-its-partial-count-along-bars` | `whyNot` |
| calls a missing part unreadable | `a-hidden-item-keeps-the-partial-count-back-parts` | `whyNot` |
| calls a missing part unreadable | `a-value-hidden-later-takes-its-partial-count-along-parts` | `whyNot` |
| calls a missing part unreadable | `a-hidden-item-keeps-the-partial-count-back-columns` | `whyNot` |
| calls a missing part unreadable | `a-value-hidden-later-takes-its-partial-count-along-columns` | `whyNot` |
| calls a missing part unreadable | `a-hidden-item-keeps-the-partial-count-back-line` | `whyNot` |
| calls a missing part unreadable | `a-value-hidden-later-takes-its-partial-count-along-line` | `whyNot` |
| says a record is partial when none is | `a-hidden-middle-part-hides-the-count-of-its-record` | `summaryOwnPartial` |
| says a record is partial when none is | `a-part-hidden-later-takes-the-count-along` | `summaryOwnPartial` |
| writes the count of a hidden figure | `a-hidden-middle-part-hides-the-count-of-its-record` | `covered` `nowhere` |
| writes the count of a hidden figure | `a-part-hidden-later-takes-the-count-along` | `covered` `nowhere` |
| hides the count only when the whole record is hidden | `a-hidden-middle-part-hides-the-count-of-its-record` | `covered` `summaryOwnPartial` `nowhere` |
| hides the count only when the whole record is hidden | `a-part-hidden-later-takes-the-count-along` | `covered` `summaryOwnPartial` `nowhere` |
| counts a withheld record as partial | `a-hidden-middle-part-hides-the-count-of-its-record` | `summaryOwnPartial` |
| counts a withheld record as partial | `a-part-hidden-later-takes-the-count-along` | `summaryOwnPartial` |
| reads only one spelling of hidden for the count | `a-hidden-middle-part-hides-the-count-of-its-record` | `covered` `summaryOwnPartial` `nowhere` |
| shows a number beside a hidden item | `a-hidden-item-keeps-the-partial-count-back-bars` | `whyNot` `nowhere` |
| shows a number beside a hidden item | `a-value-hidden-later-takes-its-partial-count-along-bars` | `whyNot` `nowhere` |
| shows a number beside a hidden item | `a-hidden-item-keeps-the-partial-count-back-parts` | `whyNot` `nowhere` |
| shows a number beside a hidden item | `a-value-hidden-later-takes-its-partial-count-along-parts` | `whyNot` `nowhere` |
| shows a number beside a hidden item | `a-hidden-item-keeps-the-partial-count-back-columns` | `whyNot` `nowhere` |
| shows a number beside a hidden item | `a-value-hidden-later-takes-its-partial-count-along-columns` | `whyNot` `nowhere` |
| shows a number beside a hidden item | `a-hidden-item-keeps-the-partial-count-back-line` | `whyNot` `nowhere` |
| shows a number beside a hidden item | `a-value-hidden-later-takes-its-partial-count-along-line` | `whyNot` `nowhere` |
| starts the scale at the lowest value | `a-hidden-number-keeps-its-partial-count-back-bars` | `lengths` |
| starts the scale at the lowest value | `a-hidden-number-keeps-its-partial-count-back-parts` | `shares` |
| starts the scale at the lowest value | `a-hidden-number-keeps-its-partial-count-back-columns` | `lengths` |
| draws a hidden number | `a-hidden-item-hides-a-readable-value-on-a-line` | `scaleKept` |
| draws a hidden number | `link/a-hidden-value-has-no-link-line` | `scaleKept` |
| keeps room on the scale for a hidden number | `a-hidden-item-hides-a-readable-value-on-a-line` | `scaleKept` |
| keeps room on the scale for a hidden number | `link/a-hidden-value-has-no-link-line` | `scaleKept` |
| keeps room on the scale for a hidden number | `a-hidden-number-keeps-its-partial-count-back-line` | `scaleKept` |
| keeps room on the scale for a hidden number | `a-hidden-item-keeps-the-partial-count-back-line` | `scaleKept` |
| keeps room on the scale for a hidden number | `a-value-hidden-later-takes-its-partial-count-along-line` | `scaleKept` |
| keeps room on the scale for a hidden number | `a-hidden-caption-still-names-the-chart-line` | `scaleKept` |
| lists the parts in another order | `a-part-hidden-later-takes-the-count-along` | `marks` |
| heads the text in another order | `columns-say-a-hidden-and-a-missing-part-apart` | `rows` |
| draws a mark for a part of zero | `a-part-hidden-later-takes-the-count-along` | `marks` |
| scales each record to the full length | `a-part-hidden-later-takes-the-count-along` | `lengths` |
| gives no total | `columns-say-a-hidden-and-a-missing-part-apart` | `totals` |
| gives no total | `a-part-hidden-later-takes-the-count-along` | `totals` |
| takes a missing part for zero | `columns-say-a-hidden-and-a-missing-part-apart` | `rows` `whyNot` `partial` `namedBeside` |
| draws a mark for a missing part | `a-part-hidden-later-takes-the-count-along` | `marks` |
| says what is missing only behind the control | `columns-say-a-hidden-and-a-missing-part-apart` | `namedBeside` |
| says what is missing only behind the control | `a-hidden-number-keeps-its-partial-count-back-parts` | `saidMissing` |
| says what is missing only behind the control | `a-hidden-number-keeps-its-partial-count-back-columns` | `saidMissing` |
| says what is missing only behind the control | `a-hidden-number-keeps-its-partial-count-back-line` | `saidMissing` |
| calls a zero part missing beside the drawing | `columns-say-a-hidden-and-a-missing-part-apart` | `namedBeside` |
| counts a hidden value in the sum | `columns-say-a-hidden-and-a-missing-part-apart` | `rows` `whyNot` `totals` `partial` `namedBeside` `nowhere` |
| drops the partial count of the host | `a-hidden-number-keeps-its-partial-count-back-bars` | `covered` |
| drops the partial count of the host | `a-hidden-number-keeps-its-partial-count-back-parts` | `covered` |
| drops the partial count of the host | `a-hidden-number-keeps-its-partial-count-back-columns` | `covered` |
| drops the partial count of the host | `a-hidden-number-keeps-its-partial-count-back-line` | `covered` |
| leaves the stack of a part that is hidden later | `a-part-hidden-later-takes-the-count-along` | `marks` `lengths` |
| joins a line across a hidden value | `a-hidden-number-keeps-its-partial-count-back-line` | `strokes` |
| joins a line across a hidden value | `a-hidden-item-keeps-the-partial-count-back-line` | `strokes` |
| joins a line across a hidden value | `a-value-hidden-later-takes-its-partial-count-along-line` | `strokes` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-record-shows-no-count` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-part-hides-the-count-of-its-record` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-first-part-hides-the-count-of-its-record` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-middle-part-hides-the-count-of-its-record` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-part-hidden-later-takes-the-count-along` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-null-shows-no-count` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `columns-give-no-count-of-a-hidden-record` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-value-keeps-its-partial-count-back-bars` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-number-keeps-its-partial-count-back-bars` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-item-keeps-the-partial-count-back-bars` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-value-hidden-later-takes-its-partial-count-along-bars` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-value-keeps-its-partial-count-back-parts` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-number-keeps-its-partial-count-back-parts` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-item-keeps-the-partial-count-back-parts` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-value-hidden-later-takes-its-partial-count-along-parts` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-value-keeps-its-partial-count-back-columns` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-number-keeps-its-partial-count-back-columns` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-item-keeps-the-partial-count-back-columns` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-value-hidden-later-takes-its-partial-count-along-columns` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-value-keeps-its-partial-count-back-line` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-number-keeps-its-partial-count-back-line` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-item-keeps-the-partial-count-back-line` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-value-hidden-later-takes-its-partial-count-along-line` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `parts-do-not-say-that-a-hidden-value-is-partial` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-record-shows-no-count` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-part-hides-the-count-of-its-record` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-first-part-hides-the-count-of-its-record` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-middle-part-hides-the-count-of-its-record` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-part-hidden-later-takes-the-count-along` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-null-shows-no-count` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `columns-give-no-count-of-a-hidden-record` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-value-keeps-its-partial-count-back-bars` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-number-keeps-its-partial-count-back-bars` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-item-keeps-the-partial-count-back-bars` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-value-hidden-later-takes-its-partial-count-along-bars` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-value-keeps-its-partial-count-back-parts` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-number-keeps-its-partial-count-back-parts` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-item-keeps-the-partial-count-back-parts` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-value-hidden-later-takes-its-partial-count-along-parts` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-value-keeps-its-partial-count-back-columns` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-number-keeps-its-partial-count-back-columns` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-item-keeps-the-partial-count-back-columns` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-value-hidden-later-takes-its-partial-count-along-columns` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-value-keeps-its-partial-count-back-line` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-number-keeps-its-partial-count-back-line` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-item-keeps-the-partial-count-back-line` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-value-hidden-later-takes-its-partial-count-along-line` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `parts-do-not-say-that-a-hidden-value-is-partial` | `nowhere` |
| keeps back every partial count beside a hidden value | `a-hidden-number-keeps-its-partial-count-back-bars` | `covered` |
| keeps back every partial count beside a hidden value | `a-hidden-number-keeps-its-partial-count-back-parts` | `covered` |
| keeps back every partial count beside a hidden value | `a-hidden-number-keeps-its-partial-count-back-columns` | `covered` |
| keeps back every partial count beside a hidden value | `a-hidden-number-keeps-its-partial-count-back-line` | `covered` |
| reads only the last entry of a list of absences for hidden | `a-hidden-item-keeps-the-partial-count-back-bars` | `saidMissing` `covered` `whyNot` `recordMarks` `nowhere` |
| reads only the last entry of a list of absences for hidden | `a-hidden-item-keeps-the-partial-count-back-parts` | `saidMissing` `covered` `whyNot` `recordMarks` `nowhere` |
| reads only the last entry of a list of absences for hidden | `a-hidden-item-keeps-the-partial-count-back-columns` | `saidMissing` `covered` `whyNot` `recordMarks` `nowhere` |
| reads only the last entry of a list of absences for hidden | `a-hidden-item-keeps-the-partial-count-back-line` | `saidMissing` `covered` `whyNot` `recordMarks` `nowhere` `strokes` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-record-shows-no-count` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-part-hides-the-count-of-its-record` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-first-part-hides-the-count-of-its-record` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-middle-part-hides-the-count-of-its-record` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-part-hidden-later-takes-the-count-along` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-null-shows-no-count` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `columns-give-no-count-of-a-hidden-record` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-value-keeps-its-partial-count-back-bars` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-number-keeps-its-partial-count-back-bars` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-item-keeps-the-partial-count-back-bars` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-value-hidden-later-takes-its-partial-count-along-bars` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-value-keeps-its-partial-count-back-parts` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-number-keeps-its-partial-count-back-parts` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-item-keeps-the-partial-count-back-parts` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-value-hidden-later-takes-its-partial-count-along-parts` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-value-keeps-its-partial-count-back-columns` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-number-keeps-its-partial-count-back-columns` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-item-keeps-the-partial-count-back-columns` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-value-hidden-later-takes-its-partial-count-along-columns` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-value-keeps-its-partial-count-back-line` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-number-keeps-its-partial-count-back-line` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-item-keeps-the-partial-count-back-line` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-value-hidden-later-takes-its-partial-count-along-line` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `parts-do-not-say-that-a-hidden-value-is-partial` | `nowhere` |
| shows a hidden value in a label | `columns-say-a-hidden-and-a-missing-part-apart` | `nowhere` |
| takes the longest record from the raw lists | `columns-say-a-hidden-and-a-missing-part-apart` | `scaleKept` |
| calls every missing part no value | `columns-say-a-hidden-and-a-missing-part-apart` | `whyNot` |
| calls a missing part unreadable | `columns-say-a-hidden-and-a-missing-part-apart` | `whyNot` |
| names no record for the host's count | `a-hidden-number-keeps-its-partial-count-back-bars` | `saidMissing` |
| names no record for the host's count | `a-hidden-number-keeps-its-partial-count-back-parts` | `saidMissing` |
| names no record for the host's count | `a-hidden-number-keeps-its-partial-count-back-columns` | `saidMissing` |
| names no record for the host's count | `a-hidden-number-keeps-its-partial-count-back-line` | `saidMissing` |
| keeps room on the scale for a hidden number | `columns-say-a-hidden-and-a-missing-part-apart` | `scaleKept` |
| starts the scale at the lowest value | `a-part-hidden-later-takes-the-count-along` | `lengths` |
| joins a line across a gap | `a-hidden-number-keeps-its-partial-count-back-line` | `strokes` |
| joins a line across a gap | `a-hidden-item-keeps-the-partial-count-back-line` | `strokes` |
| joins a line across a gap | `a-value-hidden-later-takes-its-partial-count-along-line` | `strokes` |
| does not mark a value alone between two gaps | `a-hidden-number-keeps-its-partial-count-back-line` | `strokes` |
| does not mark a value alone between two gaps | `a-hidden-item-keeps-the-partial-count-back-line` | `strokes` |
| does not mark a value alone between two gaps | `a-value-hidden-later-takes-its-partial-count-along-line` | `strokes` |
| puts a hidden name into an identifier of its own | `link/a-hidden-name-has-no-link-bars` | `nowhere` |
| puts a hidden name into an identifier of its own | `link/a-hidden-name-has-no-link-columns` | `nowhere` |
| puts a hidden name into an identifier of its own | `link/a-name-flagged-hidden-takes-its-tone-and-link-bars` | `nowhere` |
| puts a hidden name into an identifier of its own | `link/a-name-flagged-hidden-takes-its-tone-and-link-columns` | `nowhere` |
| puts a hidden name into an identifier of its own | `a-missing-name-is-said-with-its-reason` | `nowhere` |
| puts a hidden name into an identifier of its own | `a-hidden-name-is-not-said-among-those-not-drawn` | `nowhere` |
| puts a hidden name into an identifier of its own | `a-hidden-name-is-not-said-beside-the-latest-value` | `nowhere` |
| puts a hidden name into an identifier of its own | `a-hidden-name-is-not-said-among-those-with-a-missing-value` | `nowhere` |
| puts a hidden name into an identifier of its own | `parts-do-not-say-a-hidden-name-among-those-with-a-missing-value` | `nowhere` |
| puts a hidden name into an identifier of its own | `only-a-hidden-name-takes-the-record-tone-bars` | `nowhere` |
| puts a hidden name into an identifier of its own | `only-a-hidden-name-takes-the-record-tone-parts` | `nowhere` |
| puts a hidden name into an identifier of its own | `only-a-hidden-name-takes-the-record-tone-columns` | `nowhere` |
| puts a hidden name into an identifier of its own | `only-a-hidden-name-takes-the-record-tone-line` | `nowhere` |
| tells the parts apart by colour alone | `parts-without-a-tone-carry-a-sign` | `partSigns` |
| scales each record to the full length | `a-line-with-every-value-is-drawn-from-zero` | `heightsBefore` |
| joins the hidden partial count to an end that changes | `a-hidden-record-shows-no-count` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-part-hides-the-count-of-its-record` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-first-part-hides-the-count-of-its-record` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-middle-part-hides-the-count-of-its-record` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-part-hidden-later-takes-the-count-along` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-null-shows-no-count` | `nowhere` |
| joins the hidden partial count to an end that changes | `columns-give-no-count-of-a-hidden-record` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-value-keeps-its-partial-count-back-bars` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-number-keeps-its-partial-count-back-bars` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-item-keeps-the-partial-count-back-bars` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-value-hidden-later-takes-its-partial-count-along-bars` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-value-keeps-its-partial-count-back-parts` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-number-keeps-its-partial-count-back-parts` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-item-keeps-the-partial-count-back-parts` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-value-hidden-later-takes-its-partial-count-along-parts` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-value-keeps-its-partial-count-back-columns` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-number-keeps-its-partial-count-back-columns` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-item-keeps-the-partial-count-back-columns` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-value-hidden-later-takes-its-partial-count-along-columns` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-value-keeps-its-partial-count-back-line` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-number-keeps-its-partial-count-back-line` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-item-keeps-the-partial-count-back-line` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-value-hidden-later-takes-its-partial-count-along-line` | `nowhere` |
| joins the hidden partial count to an end that changes | `parts-do-not-say-that-a-hidden-value-is-partial` | `nowhere` |
| does not hear of a caption-hidden set later without a value | `a-caption-hidden-later-still-names-the-chart` | `captionSeen` |
| starts the scale at the lowest value | `a-line-with-every-value-is-drawn-from-zero` | `heightsBefore` |
| takes a missing value for zero when it looks for the lowest | `a-line-with-every-value-is-drawn-from-zero` | `heightsBefore` |
| gives a part a sign only where a tone is given | `parts-without-a-tone-carry-a-sign` | `partSigns` |
| takes caption-hidden only where it has no value | `a-caption-hidden-later-with-a-value-still-names-the-chart` | `captionSeen` |
| gives the chart no name | `a-caption-hidden-later-with-a-value-still-names-the-chart` | `chartName` |
| shows the name of a chart whose caption is hidden | `a-caption-hidden-later-with-a-value-still-names-the-chart` | `captionSeen` |
| takes the name from assistive technology with the caption | `a-caption-hidden-later-with-a-value-still-names-the-chart` | `chartName` |
| reads the caption setting only at the first drawing | `a-caption-hidden-later-with-a-value-still-names-the-chart` | `captionSeen` |
| never shows the caption | `a-caption-hidden-later-with-a-value-still-names-the-chart` | `captionSeenBefore` |
| puts the sign on the part and not on its list item | `parts-without-a-tone-carry-a-sign` | `partSigns` |
| keeps its first drawing when a value is set later | `a-line-with-every-value-is-drawn-from-zero` | `heightsBefore` |
| gives a place only where a tone is given | `parts-without-a-tone-carry-a-sign` | `marks` `itemSeries` |
| heads the text in another order | `a-part-hidden-later-takes-the-count-along` | `rows` |
| takes a missing part for zero | `a-hidden-part-hides-the-count-of-its-record` | `partial` |
| takes a missing part for zero | `a-part-hidden-later-takes-the-count-along` | `partial` `rows` `whyNot` `summaryPartial` |
| takes a missing part for zero | `columns-give-no-count-of-a-hidden-record` | `namedBeside` |
| says what is missing only behind the control | `columns-give-no-count-of-a-hidden-record` | `namedBeside` |
| calls a zero part missing beside the drawing | `columns-give-no-count-of-a-hidden-record` | `namedBeside` |
| counts a hidden value in the sum | `a-hidden-part-hides-the-count-of-its-record` | `partial` |
| counts a hidden value in the sum | `a-part-hidden-later-takes-the-count-along` | `partial` `marks` `lengths` `totals` `rows` `whyNot` `summarySums` `summaryPartial` |
| counts a hidden value in the sum | `columns-give-no-count-of-a-hidden-record` | `namedBeside` |
| says no sentence | `a-hidden-part-hides-the-count-of-its-record` | `summaryOwnPartial` |
| says no sentence | `a-part-hidden-later-takes-the-count-along` | `summarySums` |
| gives a partial sum as if complete | `a-part-hidden-later-takes-the-count-along` | `summaryPartial` |
| says values are missing when none is | `a-part-hidden-later-takes-the-count-along` | `summaryPartial` |
| gives the partial count of a hidden value | `a-hidden-item-behind-another-reason-hides-the-value` | `covered` `nowhere` |
| gives the partial count of a hidden value | `a-hidden-item-behind-another-reason-hides-the-value-on-columns` | `covered` `nowhere` |
| gives the partial count of a hidden value | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `covered` `nowhere` |
| gives the partial count of a hidden value | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `covered` `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-item-behind-another-reason-hides-the-value` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-item-behind-another-reason-hides-the-value-on-columns` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `nowhere` |
| writes the count of a hidden figure in short | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `nowhere` |
| gives the partial count of a hidden value where a number is given | `a-hidden-item-behind-another-reason-hides-the-value` | `covered` `nowhere` |
| gives the partial count of a hidden value where a number is given | `a-hidden-item-behind-another-reason-hides-the-value-on-columns` | `covered` `nowhere` |
| gives the partial count of a hidden value where a number is given | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `covered` `nowhere` |
| gives the partial count of a hidden value where a number is given | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `covered` `nowhere` |
| gives the partial count of a hidden value in a line and parts | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `covered` `nowhere` |
| gives the partial count of a hidden value in a line and parts | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `covered` `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-item-behind-another-reason-hides-the-value` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-item-behind-another-reason-hides-the-value-on-columns` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `nowhere` |
| writes the count of a hidden figure as a share | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-item-behind-another-reason-hides-the-value` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-item-behind-another-reason-hides-the-value-on-columns` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `nowhere` |
| writes the count of a hidden figure with two decimals | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `nowhere` |
| draws a hidden number | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `scaleKept` |
| draws a hidden number | `link/the-link-goes-when-its-value-is-hidden-later-line` | `scaleKept` |
| reads a list of absences for the value and not for its partial count | `a-hidden-item-behind-another-reason-hides-the-value` | `covered` `nowhere` |
| reads a list of absences for the value and not for its partial count | `a-hidden-item-behind-another-reason-hides-the-value-on-columns` | `covered` `nowhere` |
| reads a list of absences for the value and not for its partial count | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `covered` `nowhere` |
| reads a list of absences for the value and not for its partial count | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `covered` `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-item-behind-another-reason-hides-the-value` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-item-behind-another-reason-hides-the-value-on-columns` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `nowhere` |
| draws a length of as many pixels as the hidden partial count | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-item-behind-another-reason-hides-the-value` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-item-behind-another-reason-hides-the-value-on-columns` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `nowhere` |
| puts the hidden partial count into an identifier of its own | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-item-behind-another-reason-hides-the-value` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-item-behind-another-reason-hides-the-value-on-columns` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `nowhere` |
| joins the hidden partial count to an end that changes | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-item-behind-another-reason-hides-the-value` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-item-behind-another-reason-hides-the-value-on-columns` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `nowhere` |
| writes the count of a hidden figure as a share with three decimals | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `nowhere` |
| takes the longest record from the raw lists | `columns-give-no-count-of-a-hidden-record` | `scaleKept` |
| calls every missing part no value | `a-part-hidden-later-takes-the-count-along` | `whyNot` |
| calls every missing part no value | `a-hidden-item-behind-another-reason-hides-the-value` | `whyNot` |
| calls every missing part no value | `a-hidden-item-behind-another-reason-hides-the-value-on-columns` | `whyNot` |
| calls every missing part no value | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `whyNot` |
| calls every missing part no value | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `whyNot` |
| calls a missing part unreadable | `a-part-hidden-later-takes-the-count-along` | `whyNot` |
| calls a missing part unreadable | `a-hidden-item-behind-another-reason-hides-the-value` | `whyNot` |
| calls a missing part unreadable | `a-hidden-item-behind-another-reason-hides-the-value-on-columns` | `whyNot` |
| calls a missing part unreadable | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `whyNot` |
| calls a missing part unreadable | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `whyNot` |
| says it once for each part | `a-hidden-part-hides-the-count-of-its-record` | `summaryOwnPartial` |
| says a record is partial when none is | `a-hidden-record-shows-no-count` | `summaryOwnPartial` |
| says a record is partial when none is | `a-hidden-null-shows-no-count` | `summaryOwnPartial` |
| says a record is partial when none is | `columns-give-no-count-of-a-hidden-record` | `summaryOwnPartial` |
| reads only the first item of a list of absences for hidden | `a-hidden-item-behind-another-reason-hides-the-value` | `rows` `whyNot` `covered` `nowhere` |
| reads only the first item of a list of absences for hidden | `a-hidden-item-behind-another-reason-hides-the-value-on-columns` | `rows` `whyNot` `covered` `nowhere` |
| reads only the first item of a list of absences for hidden | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `rows` `whyNot` `covered` `nowhere` |
| reads only the first item of a list of absences for hidden | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `rows` `whyNot` `covered` `nowhere` |
| keeps the link of a record whose value is hidden later | `link/the-link-goes-when-its-value-is-hidden-later-bars` | `focusOn` `linkNames` `linkTargets` `nowhere` |
| keeps the link of a record whose value is hidden later | `link/the-link-goes-when-its-value-is-hidden-later-parts` | `focusOn` `linkNames` `linkTargets` `nowhere` |
| keeps the link of a record whose value is hidden later | `link/the-link-goes-when-its-value-is-hidden-later-columns` | `focusOn` `linkNames` `linkTargets` `nowhere` |
| keeps the link of a record whose value is hidden later | `link/the-link-goes-when-its-value-is-hidden-later-line` | `focusOn` `linkNames` `linkTargets` `nowhere` |
| keeps its sentence until the values are set again | `a-part-hidden-later-takes-the-count-along` | `summarySums` `summaryPartial` |
| keeps the text of a part that is hidden later | `a-part-hidden-later-takes-the-count-along` | `rows` `whyNot` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-record-shows-no-count` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-part-hides-the-count-of-its-record` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-first-part-hides-the-count-of-its-record` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-middle-part-hides-the-count-of-its-record` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-part-hidden-later-takes-the-count-along` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-null-shows-no-count` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `columns-give-no-count-of-a-hidden-record` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-item-behind-another-reason-hides-the-value` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-item-behind-another-reason-hides-the-value-on-columns` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-value-keeps-its-partial-count-back-bars` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-number-keeps-its-partial-count-back-bars` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-item-keeps-the-partial-count-back-bars` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-value-hidden-later-takes-its-partial-count-along-bars` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-value-keeps-its-partial-count-back-parts` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-number-keeps-its-partial-count-back-parts` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-item-keeps-the-partial-count-back-parts` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-value-hidden-later-takes-its-partial-count-along-parts` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-value-keeps-its-partial-count-back-columns` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-number-keeps-its-partial-count-back-columns` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-item-keeps-the-partial-count-back-columns` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-value-hidden-later-takes-its-partial-count-along-columns` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-value-keeps-its-partial-count-back-line` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-number-keeps-its-partial-count-back-line` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-hidden-item-keeps-the-partial-count-back-line` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `a-value-hidden-later-takes-its-partial-count-along-line` | `nowhere` |
| writes the count of a hidden figure as a decimal fraction | `parts-do-not-say-that-a-hidden-value-is-partial` | `nowhere` |
| counts a wholly hidden record in the sums and scale | `columns-give-no-count-of-a-hidden-record` | `scaleKept` |
| reads an empty list of part names as split | `a-hidden-item-behind-another-reason-hides-the-value` | `rows` `whyNot` |
| reads an empty list of part names as split | `a-hidden-item-behind-another-reason-hides-the-value-on-columns` | `rows` `whyNot` |
| splits a line or parts by the part names | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `rows` `whyNot` |
| splits a line or parts by the part names | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `rows` `whyNot` `wholeKept` |
| splits a line or parts by the part names | `link/the-link-goes-when-its-value-is-hidden-later-parts` | `wholeKept` |
| writes the count of a hidden figure | `a-hidden-null-shows-no-count` | `covered` `nowhere` |
| writes the count of a hidden figure | `columns-give-no-count-of-a-hidden-record` | `covered` `nowhere` |
| hides the count only when the whole record is hidden | `a-hidden-part-hides-the-count-of-its-record` | `covered` `summaryOwnPartial` `nowhere` |
| hides the count only when the whole record is hidden | `a-hidden-null-shows-no-count` | `covered` `summaryOwnPartial` `nowhere` |
| hides the count only when the whole record is hidden | `columns-give-no-count-of-a-hidden-record` | `covered` `summaryOwnPartial` `nowhere` |
| counts a withheld record as partial | `a-hidden-null-shows-no-count` | `summaryOwnPartial` |
| reads only one spelling of hidden for the count | `a-hidden-null-shows-no-count` | `covered` `summaryOwnPartial` `nowhere` |
| shows a number beside a hidden item | `a-hidden-item-behind-another-reason-hides-the-value` | `rows` `whyNot` `nowhere` |
| shows a number beside a hidden item | `a-hidden-item-behind-another-reason-hides-the-value-on-columns` | `rows` `whyNot` `nowhere` |
| shows a number beside a hidden item | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `rows` `whyNot` `nowhere` |
| shows a number beside a hidden item | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `rows` `whyNot` `nowhere` |
| keeps room on the scale for a hidden number | `a-hidden-item-behind-another-reason-hides-the-value` | `scaleKept` |
| keeps room on the scale for a hidden number | `a-hidden-item-behind-another-reason-hides-the-value-on-columns` | `scaleKept` |
| keeps room on the scale for a hidden number | `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` | `scaleKept` |
| keeps room on the scale for a hidden number | `a-hidden-item-behind-another-reason-hides-the-value-on-parts` | `wholeKept` |
| keeps room on the scale for a hidden number | `link/the-link-goes-when-its-value-is-hidden-later-bars` | `scaleKept` |
| keeps room on the scale for a hidden number | `link/the-link-goes-when-its-value-is-hidden-later-parts` | `wholeKept` |
| keeps room on the scale for a hidden number | `link/the-link-goes-when-its-value-is-hidden-later-columns` | `scaleKept` |
| keeps room on the scale for a hidden number | `link/the-link-goes-when-its-value-is-hidden-later-line` | `scaleKept` |
| draws no stack beside a hidden record | `a-hidden-record-shows-no-count` | `scaleKept` |
| draws no stack beside a hidden record | `columns-give-no-count-of-a-hidden-record` | `scaleKept` |
| makes no link on a record | `link/the-link-goes-when-its-value-is-hidden-later-bars` | `linkNamesBefore` `focusBefore` `linkNames` `linkTargets` |
| makes no link on a record | `link/the-link-goes-when-its-value-is-hidden-later-parts` | `linkNamesBefore` `focusBefore` `linkNames` `linkTargets` |
| makes no link on a record | `link/the-link-goes-when-its-value-is-hidden-later-columns` | `linkNamesBefore` `focusBefore` `linkNames` `linkTargets` |
| makes no link on a record | `link/the-link-goes-when-its-value-is-hidden-later-line` | `linkNamesBefore` `focusBefore` `linkNames` `linkTargets` |
| puts the link on the value of a record | `link/the-link-goes-when-its-value-is-hidden-later-bars` | `linkNamesBefore` `linkNames` |
| puts the link on the value of a record | `link/the-link-goes-when-its-value-is-hidden-later-parts` | `linkNamesBefore` `linkNames` |
| puts the link on the value of a record | `link/the-link-goes-when-its-value-is-hidden-later-columns` | `linkNamesBefore` `linkNames` |
| puts the link on the value of a record | `link/the-link-goes-when-its-value-is-hidden-later-line` | `linkNamesBefore` `linkNames` |
| takes the value into the name of a link | `link/the-link-goes-when-its-value-is-hidden-later-bars` | `linkNamesBefore` `linkNames` |
| takes the value into the name of a link | `link/the-link-goes-when-its-value-is-hidden-later-parts` | `linkNamesBefore` `linkNames` |
| takes the value into the name of a link | `link/the-link-goes-when-its-value-is-hidden-later-columns` | `linkNamesBefore` `linkNames` |
| takes the value into the name of a link | `link/the-link-goes-when-its-value-is-hidden-later-line` | `linkNamesBefore` `linkNames` |
| gives each record the address of the next | `link/the-link-goes-when-its-value-is-hidden-later-bars` | `linkTargets` |
| gives each record the address of the next | `link/the-link-goes-when-its-value-is-hidden-later-parts` | `linkTargets` |
| gives each record the address of the next | `link/the-link-goes-when-its-value-is-hidden-later-columns` | `linkTargets` |
| gives each record the address of the next | `link/the-link-goes-when-its-value-is-hidden-later-line` | `linkTargets` |
| keeps the link of a hidden value | `link/the-link-goes-when-its-value-is-hidden-later-bars` | `focusOn` `linkNames` `linkTargets` `nowhere` |
| keeps the link of a hidden value | `link/the-link-goes-when-its-value-is-hidden-later-parts` | `focusOn` `linkNames` `linkTargets` `nowhere` |
| keeps the link of a hidden value | `link/the-link-goes-when-its-value-is-hidden-later-columns` | `focusOn` `linkNames` `linkTargets` `nowhere` |
| keeps the link of a hidden value | `link/the-link-goes-when-its-value-is-hidden-later-line` | `focusOn` `linkNames` `linkTargets` `nowhere` |
| writes the address of a record with no link into the chart | `link/the-link-goes-when-its-value-is-hidden-later-bars` | `nowhere` |
| writes the address of a record with no link into the chart | `link/the-link-goes-when-its-value-is-hidden-later-parts` | `nowhere` |
| writes the address of a record with no link into the chart | `link/the-link-goes-when-its-value-is-hidden-later-columns` | `nowhere` |
| writes the address of a record with no link into the chart | `link/the-link-goes-when-its-value-is-hidden-later-line` | `nowhere` |
| keeps its first links when something is set later | `link/the-link-goes-when-its-value-is-hidden-later-bars` | `focusOn` `linkNames` `linkTargets` `nowhere` |
| keeps its first links when something is set later | `link/the-link-goes-when-its-value-is-hidden-later-parts` | `focusOn` `linkNames` `linkTargets` `nowhere` |
| keeps its first links when something is set later | `link/the-link-goes-when-its-value-is-hidden-later-columns` | `focusOn` `linkNames` `linkTargets` `nowhere` |
| keeps its first links when something is set later | `link/the-link-goes-when-its-value-is-hidden-later-line` | `focusOn` `linkNames` `linkTargets` `nowhere` |
| loses the focus to the top of the page when a link goes | `link/the-link-goes-when-its-value-is-hidden-later-bars` | `focusOn` |
| loses the focus to the top of the page when a link goes | `link/the-link-goes-when-its-value-is-hidden-later-parts` | `focusOn` |
| loses the focus to the top of the page when a link goes | `link/the-link-goes-when-its-value-is-hidden-later-columns` | `focusOn` |
| loses the focus to the top of the page when a link goes | `link/the-link-goes-when-its-value-is-hidden-later-line` | `focusOn` |
| moves the focus to another link when a link goes | `link/the-link-goes-when-its-value-is-hidden-later-bars` | `focusOn` |
| moves the focus to another link when a link goes | `link/the-link-goes-when-its-value-is-hidden-later-parts` | `focusOn` |
| moves the focus to another link when a link goes | `link/the-link-goes-when-its-value-is-hidden-later-columns` | `focusOn` |
| moves the focus to another link when a link goes | `link/the-link-goes-when-its-value-is-hidden-later-line` | `focusOn` |

A case name that starts with `link/` is short for `record-chart/<name>`; every other one is short for
`record-chart/split/<name>`. The sample "says nothing of opening, whatever words it adds for records with links" may,
say, count the records at a control with links, so a driver that only compares words passes it wrongly. The sample "adds length for the smallest mark" adds, for each
small mark, 2% of the longest stack. The sample "keeps the wide drawing after a resize" leaves signs cut off or shrunk at
the new width. The sample "keeps room on the scale for a hidden number" draws every split stack a fifth
shorter where a hidden number is given. On unsplit bars and columns and on a line it scales to the largest hidden number,
reserving at least a fifth of the plot even when that number is small. On parts it reserves an empty sector
proportional to the hidden numbers' sum. Normalized lengths and shares still look right. `scaleKept` and `wholeKept`
compare the actual drawing with a fresh one whose hidden numbers are null, including after a value is hidden by a `set`.
The sample is drawn on a plot
of 30 CSS pixels or more, so its longest stack comes out several pixels short, well past the one pixel that `scaleKept`
allows. The sample "draws marks to scale however small" is drawn on a plot of under 900 CSS pixels, so that its smallest
mark comes out under 2 pixels.

## Not graded

Whether the words of the sentence, of the notices and beside each count mean the right thing: a person reads them. The
rules of the page that hold for all charts. The table under "Rules and cases" says which statements of RC-12 to RC-20
have a case and which have none, and why.

## The rules before RC-12

The suite was not written for these rules. The table says what its cases grade of them all the same. Case names
stand after `record-chart/split/`, or begin with `link/`.

| Rule | What it asks | Cases, or why it is not graded |
|---|---|---|
| RC-1 | the lists are matched by position | `an-empty-list-of-part-names-is-none` |
| RC-1 | a figure named by `label` | `a-missing-name-is-said-with-its-reason` `no-record-says-the-name-and-the-empty-text-bars` `no-record-says-the-name-and-the-empty-text-line` |
| RC-1 | `caption-hidden` hides the name from sight only | `a-hidden-caption-still-names-the-chart-bars` `a-hidden-caption-still-names-the-chart-parts` `a-hidden-caption-still-names-the-chart-columns` `a-hidden-caption-still-names-the-chart-line` `a-caption-hidden-later-still-names-the-chart` `a-caption-hidden-later-with-a-value-still-names-the-chart` `a-caption-shown-again-is-seen` `a-hidden-caption-still-names-a-chart-with-no-record` |
| RC-1 | a missing label is said to be missing, with its reason | `a-missing-name-is-said-with-its-reason` |
| RC-2 | the drawing is hidden from assistive technology | `columns-one-order-one-key` `link/the-name-is-the-link-bars` `link/the-name-is-the-link-parts` `link/the-name-is-the-link-columns` `link/the-name-is-the-link-line` |
| RC-2 | label and value of every record as text, in order; columns behind a keyboard control | `columns-one-order-one-key` `bars-say-every-part-and-total` `a-line-ignores-part-names` `parts-ignore-part-names` |
| RC-2 | parts with over six records, a note or a partial count have a table too | `link/a-record-in-the-rest-is-linked-in-the-table-parts` `link/a-note-gives-a-table-too-parts` `link/a-partial-count-gives-a-table-too-parts` |
| RC-2 | the table of a line is behind a keyboard control | `a-line-keeps-its-table-behind-a-keyboard-control` |
| RC-2 | a line writes its latest value, with its label when it is not the last record, and no label that is hidden | `a-line-breaks-at-a-gap` `a-line-says-which-records-have-missing-values` `a-hidden-name-is-not-said-beside-the-latest-value` |
| RC-3 | split bars and columns are drawn from zero on one scale | `columns-one-order-one-key` `bars-say-every-part-and-total` `a-very-small-part-is-seen-and-signed-or-named` |
| RC-3 | bars and columns that are not split are drawn from zero on one scale | `bars-not-split-say-what-is-not-drawn` `columns-not-split-with-a-missing-value-and-a-partial-count` `columns-not-split-with-a-value-below-zero` |
| RC-3 | a line is drawn from zero | `a-line-is-drawn-from-zero` `a-line-with-every-value-is-drawn-from-zero` |
| RC-3 | parts show shares of the whole | `parts-show-shares-of-the-whole` |
| RC-3 | the target is drawn from zero, on the scale of the records | Not graded: the pages give no data name for the target's mark, so a driver can't tell in every browser which drawn line it is and read its height |
| RC-3 | a very small value may get a smallest size | Not graded: it permits |
| RC-4 | a missing part or record of a split chart has no mark, and the text tells it from zero | `columns-missing-part-is-not-zero` `bars-missing-part-is-not-zero` `whole-record-missing` |
| RC-4 | where the chart is not split, a missing value is said to be missing | `link/a-missing-or-unreadable-value-keeps-the-link-bars` `a-list-without-a-hidden-item-gives-no-reason` |
| RC-4 | where the chart is not split, a missing value has no mark | `bars-not-split-say-what-is-not-drawn` `columns-not-split-with-a-missing-value-and-a-partial-count` |
| RC-4 | where the chart is not split, a hidden number has no mark and takes no part in the scale or the whole (RV-1), checked against a fresh build with hidden numbers replaced by null | `a-hidden-number-keeps-its-partial-count-back-bars` `a-hidden-number-keeps-its-partial-count-back-parts` `a-hidden-number-keeps-its-partial-count-back-columns` `a-hidden-number-keeps-its-partial-count-back-line` |
| RC-4 | a line breaks at a gap, and a value between two gaps is still marked | `a-line-breaks-at-a-gap` |
| RC-4 | a line breaks at a hidden value too (RV-2) | `a-hidden-number-keeps-its-partial-count-back-line` `a-hidden-item-keeps-the-partial-count-back-line` `a-value-hidden-later-takes-its-partial-count-along-line` |
| RC-5 | a part below zero keeps its number and is named as not drawn | `below-zero-part-keeps-its-number` |
| RC-5 | the same where the chart is not split; a hidden name is not said there | `bars-not-split-say-what-is-not-drawn` `columns-not-split-with-a-value-below-zero` `a-hidden-name-is-not-said-among-those-not-drawn` |
| RC-6 | split columns say which records have missing values without opening the table | `columns-missing-part-is-not-zero` `coverage-on-columns-names-the-record` |
| RC-6 | the partial count stands with the value where the chart is not split | `bars-not-split-say-what-is-not-drawn` `columns-not-split-with-a-missing-value-and-a-partial-count` `a-line-says-which-records-have-missing-values` |
| RC-6 | line and columns that are not split say which records have missing values; a hidden name is not said there | `columns-not-split-with-a-missing-value-and-a-partial-count` `a-line-says-which-records-have-missing-values` `a-hidden-name-is-not-said-among-those-with-a-missing-value` |
| RC-6 | the partial count of a hidden value is withheld with it (RV-4) | `a-hidden-value-keeps-its-partial-count-back-bars` `a-hidden-value-keeps-its-partial-count-back-parts` `a-hidden-value-keeps-its-partial-count-back-columns` `a-hidden-value-keeps-its-partial-count-back-line` `a-hidden-number-keeps-its-partial-count-back-bars` `a-hidden-number-keeps-its-partial-count-back-parts` `a-hidden-number-keeps-its-partial-count-back-columns` `a-hidden-number-keeps-its-partial-count-back-line` `a-hidden-item-keeps-the-partial-count-back-bars` `a-hidden-item-keeps-the-partial-count-back-parts` `a-hidden-item-keeps-the-partial-count-back-columns` `a-hidden-item-keeps-the-partial-count-back-line` `a-value-hidden-later-takes-its-partial-count-along-bars` `a-value-hidden-later-takes-its-partial-count-along-parts` `a-value-hidden-later-takes-its-partial-count-along-columns` `a-value-hidden-later-takes-its-partial-count-along-line` |
| RC-6 | a value absent for another reason keeps its partial count (RV-4) | `a-value-absent-for-another-reason-keeps-its-partial-count-bars` `a-value-absent-for-another-reason-keeps-its-partial-count-parts` `a-value-absent-for-another-reason-keeps-its-partial-count-columns` `a-value-absent-for-another-reason-keeps-its-partial-count-line` |
| RC-6 | parts say which records have missing values, with no name that is hidden and no partial count of a hidden value | `parts-do-not-say-a-hidden-name-among-those-with-a-missing-value` `parts-do-not-say-that-a-hidden-value-is-partial` `parts-say-which-record-has-no-value` `parts-say-which-records-have-missing-values` `parts-with-no-value-at-all-say-every-record` `parts-name-a-record-of-the-rest-that-has-no-value` |
| RC-7 | the rest takes in no toned record and none of the first six without a tone, is named Other with its number, and gives its partial count | `the-rest-takes-no-toned-record` |
| RC-7 | records after the sixth may be drawn as one part | Not graded: it permits |
| RC-8 | columns and line draw the target of `mark` and write it with `mark-label` | `a-target-is-drawn-and-written-columns` `a-target-is-drawn-and-written-line` |
| RC-8 | a mark it cannot use is said to be not shown | `a-target-that-cannot-be-used-is-said` |
| RC-8 | which marks cannot be used besides a text that is no number | Not graded: the rule does not say |
| RC-9 | each part is told apart without colour, and a mark too narrow for its sign is explained beside (split charts) | `toned-parts` `two-parts-of-one-tone` `a-very-small-part-is-seen-and-signed-or-named` `a-part-small-in-three-records-is-signed-or-named` |
| RC-9 | in the form `parts`, each part and its list item carry one `data-series` and a visible sign | `parts-carry-one-place-and-a-sign` `parts-without-a-tone-carry-a-sign` `parts-past-the-sixth-keep-a-place-and-a-sign-of-their-own` |
| RC-9 | in the form `parts`, a line beside the drawing explains a mark too narrow for its sign | Not graded: the rule does not say what that line has to name or say |
| RC-9 | what the colour of a record’s tone says is visible in words or a shape | `a-tone-is-told-without-colour-bars` `a-tone-is-told-without-colour-parts` `a-tone-is-told-without-colour-columns` `a-tone-is-told-without-colour-line` |
| RC-10 | marks, items, rows and points of a line carry `data-record` | Not graded: no case yet; no key reads it |
| RC-11 | a host wording replaces the written number | `host-wording` |
| RC-11 | with no record the chart says its name and the empty text | `no-record-says-the-name-and-the-empty-text-bars` `no-record-says-the-name-and-the-empty-text-line` |
| RC-11 | a host wording never changes the drawing | Not graded: no case yet |
| RC-11 | a host wording states the same number | Not graded: the page’s duty |
| RC-11 | the developer is warned of a wording of the wrong kind, without what stands in it | Not graded: no case yet; no key of this suite reads a warning. The wording itself is in an RC-12 row below |

## Rules and cases

| Rule | What it asks | Cases, or why it is not graded |
|---|---|---|
| RC-12 | a tone of a part is given to assistive technology in words (MUST) | `a-part-tone-is-said-in-words` |
| RC-12 | a short list, a long list, a single number and an entry for the whole record | `a-shorter-list-is-missing` `a-longer-list-is-counted` `a-number-is-not-a-list` `an-entry-for-the-record-hides-every-part` `an-unknown-entry-for-the-record-is-unknown-for-every-part` |
| RC-12 | `tones` is not read | `toned-parts` `record-tones-give-parts-no-tone` |
| RC-12 | the host's partial count stands with the total | `coverage-stands-with-the-total` `coverage-beside-a-missing-part` |
| RC-12 | `line` and `parts` ignore the part names, and an empty list is as none | `a-line-ignores-part-names` `parts-ignore-part-names` `an-empty-list-of-part-names-is-none` |
| RC-12 | the host's own wording is written | `host-wording` |
| RC-12 | where both counts stand, each says what it counts | `coverage-beside-a-missing-part` |
| RC-12 | on columns, a record with a partial count of the host is named | `coverage-on-columns-names-the-record` |
| RC-12 | host text is written as text, never read as markup (RV-10) | `markup-in-host-text-is-text` |
| RC-12 | `line` and `parts` warn the developer (SHOULD) | Not graded: a warning to a developer is nothing a reader or a page observes |
| RC-12 | a hidden record shows no partial count of the host, and one with a missing part is named once on columns | `a-hidden-record-shows-no-count` `a-hidden-part-hides-the-count-of-its-record` `a-hidden-first-part-hides-the-count-of-its-record` `a-hidden-middle-part-hides-the-count-of-its-record` `a-part-hidden-later-takes-the-count-along` `columns-give-no-count-of-a-hidden-record` `a-count-stays-when-a-figure-is-absent-for-another-reason` `columns-name-a-record-once-for-both-counts` `a-hidden-null-shows-no-count` |
| RC-12 | a record hidden as a whole tells nothing of its list | `a-hidden-record-tells-nothing-of-its-list` `columns-hidden-record-tells-nothing-of-its-list` |
| RC-12 | what was given is not shown where an entry says hidden, on `line` and `parts` too (RV-3, MUST NOT) | `a-line-shows-nothing-given-where-hidden` `parts-show-nothing-given-where-hidden` |
| RC-12 | a wording of the wrong kind is as none (RC-11) | `a-wording-that-is-not-a-list-is-none` `a-list-of-wordings-is-none-on-a-line` |
| RC-12 | where the chart is not split, a hidden item in the entry hides a number that could be read, and a list without one is as none | `a-hidden-item-hides-a-readable-value` `a-hidden-item-hides-a-readable-value-on-columns` `a-hidden-item-hides-a-readable-value-on-a-line` `a-hidden-item-hides-a-readable-value-on-parts` `a-list-without-a-hidden-item-gives-no-reason` `a-hidden-item-behind-another-reason-hides-the-value` `a-hidden-item-behind-another-reason-hides-the-value-on-columns` `a-hidden-item-behind-another-reason-hides-the-value-on-a-line` `a-hidden-item-behind-another-reason-hides-the-value-on-parts` |
| RC-13 | the order of `partLabels` in the drawing, the key and the text (MUST) | `columns-one-order-one-key` `bars-say-every-part-and-total` `order-kept-when-the-first-part-is-zero` |
| RC-13 | every part in the key, two parts of one name stay two, no part drawn as the rest | `a-part-zero-everywhere-stays-in-the-key` `two-parts-of-one-name` `a-seventh-part-is-drawn` |
| RC-13 | a part with no name is said so | Not graded: the pages give no data name for it |
| RC-14 | the sum is written as the total (MUST) | `columns-one-order-one-key` `bars-say-every-part-and-total` |
| RC-14 | parts and stacks on one scale, and no mark for a zero | `columns-one-order-one-key` `bars-say-every-part-and-total` `a-part-zero-everywhere-stays-in-the-key` |
| RC-15 | every mark carries the sign and the colour of the key (MUST), no two parts one sign | `columns-one-order-one-key` `toned-parts` `two-parts-of-one-tone` `a-month-of-narrow-columns` |
| RC-15 | after six parts the colours start again | `a-seventh-part-is-drawn` |
| RC-16 | a part above zero has a mark that is seen (MUST) | `a-very-small-part-is-seen-and-signed-or-named` `a-record-too-short-for-its-marks` |
| RC-16 | a stack drawn longer than its total is said so (MUST) | `a-record-too-short-for-its-marks` |
| RC-16 | a mark too small for its sign is named, or its part once (MUST) | `a-very-small-part-is-seen-and-signed-or-named` `a-part-small-in-three-records-is-signed-or-named` `a-part-small-in-many-records-is-signed-or-named` |
| RC-16 | patterns in narrow columns, and a key that follows the width | `a-month-of-narrow-columns` `the-key-follows-a-narrower-width` |
| RC-17 | a part without a number has no mark, counts in no total and is said so | `columns-missing-part-is-not-zero` `bars-missing-part-is-not-zero` `unknown-part-says-so` `unreadable-part-is-not-zero` `hidden-part-counts-nowhere` `hidden-true-counts-nowhere` `below-zero-part-keeps-its-number` `a-part-hidden-later-takes-the-count-along` |
| RC-17 | no host total beside a hidden part or where there is no total (MUST NOT) | `a-hidden-part-drops-the-host-total` `a-hidden-record-drops-the-host-total` `a-record-with-no-total-drops-the-host-total` `a-hidden-record-gives-no-total-of-its-own` |
| RC-17 | columns name what is missing without opening anything (MUST) | `columns-say-a-hidden-and-a-missing-part-apart` `columns-missing-part-is-not-zero` `whole-record-missing` |
| RC-17 | a number that is not finite counts nowhere | `a-number-that-is-not-finite-counts-nowhere` |
| RC-18 | each record's name, part values and total as text | `bars-say-every-part-and-total` `columns-one-order-one-key` |
| RC-18 | bars give a list and columns a table | Not graded: the suite asks for no markup shape |
| RC-19 | each part's name and sum, reached without opening anything (MUST) | `columns-one-sentence` `bars-one-sentence` `a-part-with-nothing-to-add-has-no-sum` `a-part-hidden-later-takes-the-count-along` |
| RC-19 | it is one sentence | Not graded: where a sentence ends depends on the language and the wording |
| RC-19 | a sum with a partial record does not look whole (MUST NOT) | `sentence-says-a-record-is-partial` `coverage-beside-a-missing-part` |
| RC-19 | it says nothing of partial records when none is | `sentence-says-nothing-when-no-record-is-partial` |
| RC-20 | the link is on the record's name in the list or the table, its name is that name, and the value is read with it | `link/the-name-is-the-link-bars` `link/the-name-is-the-link-parts` `link/the-name-is-the-link-columns` `link/the-name-is-the-link-line` `link/markup-in-a-name-stays-text-bars` `link/markup-in-a-name-stays-text-columns` `link/a-tone-word-is-no-part-of-the-record-name-bars` |
| RC-20 | a list and a table both hold the link, and a record drawn in the rest has it in the table | `link/a-note-gives-a-table-too-parts` `link/a-partial-count-gives-a-table-too-parts` `link/a-record-in-the-rest-is-linked-in-the-table-parts` |
| RC-20 | one address for each record by its place, a shorter and a longer list | `link/a-link-object-opens-bars` `link/a-link-object-opens-columns` `link/fewer-addresses-than-records-bars` `link/fewer-addresses-than-records-columns` `link/more-addresses-than-records-bars` `link/more-addresses-than-records-columns` |
| RC-20 | refused, absent and foreign addresses (RV-6 to RV-8) | `link/refused-absent-and-another-origin-bars` `link/refused-absent-and-another-origin-columns` `link/addresses-that-may-not-be-linked-bars` `link/addresses-that-may-not-be-linked-columns` `link/link-objects-with-addresses-that-may-not-be-linked-bars` `link/link-objects-with-addresses-that-may-not-be-linked-columns` `link/a-flagged-link-says-so-bars` `link/a-flagged-link-says-so-columns` |
| RC-20 | following a link gives no handle on the page and no referrer beyond the origin, and no address is asked for before a press (RV-6) | `link/the-name-is-the-link-bars` `link/the-name-is-the-link-parts` `link/the-name-is-the-link-columns` `link/the-name-is-the-link-line` |
| RC-20 | a missing or unreadable value keeps the link, a hidden one drops it | `link/a-missing-or-unreadable-value-keeps-the-link-bars` `link/a-missing-or-unreadable-value-keeps-the-link-columns` `link/a-hidden-value-has-no-link-bars` `link/a-hidden-value-has-no-link-parts` `link/a-hidden-value-has-no-link-columns` `link/a-hidden-value-has-no-link-line` `link/the-link-goes-when-its-value-is-hidden-later-bars` `link/the-link-goes-when-its-value-is-hidden-later-parts` `link/the-link-goes-when-its-value-is-hidden-later-columns` `link/the-link-goes-when-its-value-is-hidden-later-line` |
| RC-20 | a hidden or missing name has no link | `link/a-hidden-name-has-no-link-bars` `link/a-hidden-name-has-no-link-columns` `link/a-missing-name-has-no-link-bars` `link/a-missing-name-has-no-link-columns` `link/a-name-flagged-hidden-takes-its-tone-and-link-bars` `link/a-name-flagged-hidden-takes-its-tone-and-link-columns` |
| RC-20 | a press on a mark follows the same record's link or nothing, and the drawing is no way in for a keyboard | `link/the-name-is-the-link-bars` `link/the-name-is-the-link-parts` `link/the-name-is-the-link-columns` `link/the-name-is-the-link-line` |
| RC-20 | the control says that records can be opened, only when one behind it has a link | `link/the-control-says-that-records-open-columns` `link/the-control-says-that-records-open-line` `link/the-control-says-that-records-open-parts` `link/without-links-the-control-keeps-its-words-columns` `link/without-links-the-control-keeps-its-words-line` `link/with-only-refused-links-the-control-keeps-its-words-columns` `link/a-link-of-a-hidden-value-changes-no-control-columns` `link/links-taken-away-later-columns` |
| RC-20 | set, taken away or refused later, in place | `link/links-set-later-bars` `link/links-set-later-columns` `link/a-link-refused-later-bars` `link/a-link-refused-later-columns` |
| RC-20 | the focus stays on the same record, and goes to the part when its link goes (RV-16) | `link/the-focus-stays-on-the-record-when-the-order-changes-bars` `link/the-focus-stays-on-the-record-when-the-order-changes-columns` `link/two-alike-records-are-told-apart-by-their-keys-bars` `link/two-alike-records-are-told-apart-by-their-keys-columns` `link/the-focus-leaves-a-link-that-goes-bars` `link/the-focus-leaves-a-link-that-goes-columns` `link/the-focused-link-stays-in-sight-when-records-come-in-above-bars` `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-bars` `link/a-key-that-occurs-twice-sends-the-focus-to-the-part-columns` |
| RC-20 | without `keys` the focus follows the record by its address and its name, or by its address alone when only one record had it before and only one has it now, never by its place (RV-16) | `link/the-focus-stays-on-the-record-without-keys-bars` `link/the-focus-stays-on-the-record-without-keys-columns` `link/two-records-of-one-name-are-told-apart-by-their-addresses-bars` `link/two-records-of-one-name-are-told-apart-by-their-addresses-columns` `link/two-records-of-one-address-are-told-apart-by-their-names-bars` `link/two-records-of-one-address-are-told-apart-by-their-names-columns` `link/a-renamed-record-keeps-the-focus-by-its-address-bars` `link/a-renamed-record-keeps-the-focus-by-its-address-columns` |
| RC-20 | without `keys`, where it is not certain which record had the focus, it goes to the part: two of one name and address, or an address that two had or two have (RV-16) | `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-bars` `link/two-records-of-one-name-and-address-send-the-focus-to-the-part-columns` `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-bars` `link/one-of-two-alike-records-goes-and-the-focus-goes-to-the-part-columns` `link/an-address-that-two-records-had-finds-none-bars` `link/an-address-that-two-records-had-finds-none-columns` `link/an-address-that-two-records-have-now-finds-none-bars` `link/an-address-that-two-records-have-now-finds-none-columns` |
| RC-20 | with split bars the link is the whole record's, never one part's | `link/a-split-record-has-one-link-bars` `link/a-split-record-has-one-link-columns` `link/a-split-record-with-a-missing-part-keeps-the-link-bars` `link/a-split-record-with-a-missing-part-keeps-the-link-columns` `link/a-split-record-hidden-as-a-whole-has-no-link-bars` `link/a-split-record-hidden-as-a-whole-has-no-link-columns` `link/a-split-record-with-one-hidden-part-keeps-the-link-bars` `link/a-split-record-with-one-hidden-part-keeps-the-link-columns` `link/a-split-record-with-all-parts-hidden-has-no-link-bars` `link/a-split-record-with-all-parts-hidden-has-no-link-columns` |
| RC-20 | a mark below 24 by 24 CSS pixels needs no link | Not graded: it permits, and a press on a mark may follow nothing |
| RC-20 | the page's own code listens for the press, and the part sends no event | Not graded: that no event is sent under any name cannot be observed |
| Styling | the names `x-total` and `x-summary` | Not graded yet: the pages give the names, and no case reads them |
| Styling | `data-series` on each part's value or cell, not on the row | Not graded yet: no case reads it from a value or a cell, only from marks |
| Styling | two charts that share a part give it one place or one tone | Not graded: it is asked of the page's author, and a case draws one chart |
| RV-2 | a record whose name is hidden has no tone; one whose name is missing for another reason keeps it | `only-a-hidden-name-takes-the-record-tone-bars` `only-a-hidden-name-takes-the-record-tone-parts` `only-a-hidden-name-takes-the-record-tone-columns` `only-a-hidden-name-takes-the-record-tone-line` |
| RV-2 | a record whose name is hidden may be drawn into the rest (RC-7) | Not graded: a choice of the implementation (MAY) |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tag or factory and `observe` returns the values above. A
runner drives each case of the suite and judges it. A JavaScript implementation imports `recordChartSuite` from
`@webeverything/conformance-vectors`. Grade `lengths`, `partLengths`, `scaleKept`, `wholeKept`, `signsMatch`, `signOrName`,
`longerSaid`, `captionSeen`, `captionSeenBefore`, `partSigns`, `heightsBefore`, `shares`, `foldKeyboard` and `foldCloses` in a real browser.
