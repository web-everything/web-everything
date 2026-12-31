# Record Chart, split bars and columns: how to grade an implementation

Suite: `record-chart.vectors.ts`, rules RC-12 to RC-19 of the Record Chart page. It does not grade the other rules of
the page. A case asks only for what a reader or a page can observe, and for the `data-` names that the pages give. It
never asks for class names or a markup shape.

## Steps

- `render`: build one part with `attributes` (attribute name to text) and `properties` (the lists), all set before the
  element is connected, and wait until it is drawn. The page's language is `en`. Give it a box 300 CSS pixels wide and
  no styles of your own. A `render` with a `width` uses that box instead. Give each build its own copy of the lists. A value written NaN or Infinity in a case is
  that JavaScript number, also when the cases are passed on as JSON, which cannot hold it. The height of the plot is
  the implementation's own, and a driver does not set it. For a `form` of `line` or `parts`, or an empty `partLabels`,
  the values are plain numbers, unless a case tests one that is not, and the chart is not split.
- `resize`: set the width of the box to `width`, with the part in place, and wait until it is drawn again.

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
| `lengths` | per record, the length of its stack divided by that of the longest, rounded to two decimals; a length within 0.015 of the expected one, or less than one CSS pixel from it (the difference of the two shares times the length of the plot), is returned as that one |
| `scaleKept` | whether the longest stack is as long, to within one CSS pixel, as in a second build of the case where each value that an entry hides is `null`; where the page gives no layout, so that the plot itself has no size, the driver cannot tell: it reports the case as not run, never as passed, and a case that fails a key that needs no layout has failed; in a plot that has a size, a longest stack of nothing in either build, where there is a number to draw, gives `false` |
| `signsMatch` | whether every mark shows the pattern, shape or number that the key shows for its part, or is named beside the drawing as RC-16 asks (with its record and part, or once for a part too small in more than three records), and no two parts have the same sign; a sign counts as shown only when it is whole, inside its mark and inside the box at its present width, and not shrunk with the drawing. Of a pattern, one whole repeat is enough. A sign that the reader reaches by scrolling a region of the chart's own is inside the box. A sign is shrunk when it is too small to be told from the other signs |
| `coloursMatch` | whether every mark has the colour that the key shows for its part |
| `firstColourAgain` | whether the marks of the seventh part have the same colour as those of the first |
| `partLengths` | per record, the length of each of its marks divided by that of the longest stack, from the baseline outward, rounded to two decimals; a gap of up to 2 CSS pixels between two marks counts half with each of them, and of a wider gap 2 pixels are counted so; a length off the expected one by no more than 0.005 and one CSS pixel together is returned as that one |
| `signOrName` | whether RC-16 holds for small marks, sign or name: every mark shows its sign whole, as `signsMatch` counts it, or is named beside the drawing with its record and part; a part with such marks in more than three records is named once instead, with their number and where their numbers are read; and no words name a mark that is not there |
| `noElement` | the expected element names of which the chart has no element made from a host text, in the page or inside a drawing (SVG) |
| `images` | how many images assistive technology finds in the chart |
| `nowhere` | the expected texts found nowhere in the chart: not in its words, its names, or a label, title or `data-` name of what it draws |
| `whyNot` | the `data-missing` word of each part without a number, in record and part order: `hidden`, `unknown`, `none` or `unreadable`; on a chart that is not split, of each value without one |
| `marksSeen` | whether every mark is at least 2 CSS pixels long |
| `markTones` | per part, the `data-tone` of its marks |
| `rows` | per record, its name and the value of each part as written (a number when it is digits alone or with group signs), or `null` where the part is said to be missing or unreadable (`data-missing`) |
| `totals` | per record, the written total, or `null` when none is given |
| `partial` | per record, `[used, of]` of the count of parts beside the total (RC-17), or `null`; always `null` for a record with no total, whether or not a count of parts is written there |
| `covered` | per record, `[used, of]` of the host's partial count (`coverage`) beside the total, or in its place when there is none, or `null` |
| `countsToldApart` | whether, in each record with both counts, each count is written with words of its own that differ from those of the other |
| `namedBeside` | the pairs of record and part named in the visible words beside the drawing, without the sentence of RC-19 and without the words that a record is drawn longer than its total or that only name a mark shorter, from the baseline outward, than its sign (RC-16), in order; a record named as a whole stands alone; a part named once for several records comes last, as their number and the part |
| `patternsClear` | whether the two shades of each pattern are at least 3:1 to each other, each pattern repeats within its column, and no two differ only by the width of stripes; one plain part passes, as it has no two shades |
| `drawnLonger` | the records that the visible words say are drawn longer than their total |
| `longerSaid` | whether every record whose stack, as measured, is more than one CSS pixel longer than its total on the scale of the others is named in words that say so, and no record whose stack is not longer is; a record longer by one pixel or less may be named or not; `true` when no stack is longer |
| `leftOutCount` | the number of values that the visible words say are left out, written as a digit or as a word; `0` when they say none |
| `summaryNames` | the part names in the sentence of RC-19, in order, read without opening anything |
| `summarySums` | the number that sentence gives for each part, in the order of the key |
| `summaryPartial` | per part, `[used, of]` that the sentence gives, or `null` |
| `summaryOwnPartial` | each statement in that sentence of how many records are partial by the host's own count, as `[partial, counted]`; an empty list when it has none |
| `toneSaid` | per part, its tone when assistive technology gets words that say it with that part (the tone word, or the implementation's wording for it), else `null` |
| `foldKeyboard` | whether the values table opens with the keyboard from a closed control |

A case on `line` or `parts`, or with an empty `partLabels`, reads `rows` as each record's name and its one value, or
`null` where that value is said to be missing or unreadable, and `keys` as for any chart.

**Web only:** `keys`, `marks`, `markTones`, `noElement`. A case with a key that a driver on another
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
| hides the count only when the whole record is hidden | `a-hidden-part-hides-the-count-of-its-record` | `covered` `nowhere` |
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
| draws no stack beside a hidden record | `an-entry-for-the-record-hides-every-part` `a-hidden-record-drops-the-host-total` | `lengths` `marks` `scaleKept` |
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

The case names are short for `record-chart/split/<name>`. The sample "adds length for the smallest mark" adds, for each
small mark, 2% of the longest stack. The sample "keeps the wide drawing after a resize" leaves signs cut off or shrunk at
the new width. The sample "keeps room on the scale for a hidden number" draws every stack a fifth
shorter where a hidden number is given, and works out every total and share as a right part does. It is drawn on a plot
of 30 CSS pixels or more, so its longest stack comes out several pixels short, well past the one pixel that `scaleKept`
allows. The sample "draws marks to scale however small" is drawn on a plot of under 900 CSS pixels, so that its smallest
mark comes out under 2 pixels.

## Not graded

Whether the words of the sentence, of the notices and beside each count mean the right thing: a person reads them. The
rules of the page that hold for all charts. The table below says which statements of RC-12 to RC-19 have a case and
which have none, and why.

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
| RC-12 | a hidden record shows no partial count of the host, and one with a missing part is named once on columns | `a-hidden-record-shows-no-count` `a-hidden-part-hides-the-count-of-its-record` `columns-give-no-count-of-a-hidden-record` `a-count-stays-when-a-figure-is-absent-for-another-reason` `columns-name-a-record-once-for-both-counts` `a-hidden-null-shows-no-count` |
| RC-12 | a record hidden as a whole tells nothing of its list | `a-hidden-record-tells-nothing-of-its-list` `columns-hidden-record-tells-nothing-of-its-list` |
| RC-12 | what was given is not shown where an entry says hidden, on `line` and `parts` too (RV-3, MUST NOT) | `a-line-shows-nothing-given-where-hidden` `parts-show-nothing-given-where-hidden` |
| RC-12 | a wording of the wrong kind is as none (RC-11) | `a-wording-that-is-not-a-list-is-none` `a-list-of-wordings-is-none-on-a-line` |
| RC-12 | where the chart is not split, a hidden item in the entry hides a number that could be read, and a list without one is as none | `a-hidden-item-hides-a-readable-value` `a-hidden-item-hides-a-readable-value-on-columns` `a-hidden-item-hides-a-readable-value-on-a-line` `a-hidden-item-hides-a-readable-value-on-parts` `a-list-without-a-hidden-item-gives-no-reason` |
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
| RC-17 | a part without a number has no mark, counts in no total and is said so | `columns-missing-part-is-not-zero` `bars-missing-part-is-not-zero` `unknown-part-says-so` `unreadable-part-is-not-zero` `hidden-part-counts-nowhere` `hidden-true-counts-nowhere` `below-zero-part-keeps-its-number` |
| RC-17 | no host total beside a hidden part or where there is no total (MUST NOT) | `a-hidden-part-drops-the-host-total` `a-hidden-record-drops-the-host-total` `a-record-with-no-total-drops-the-host-total` `a-hidden-record-gives-no-total-of-its-own` |
| RC-17 | columns name what is missing without opening anything (MUST) | `columns-missing-part-is-not-zero` `whole-record-missing` |
| RC-17 | a number that is not finite counts nowhere | `a-number-that-is-not-finite-counts-nowhere` |
| RC-18 | each record's name, part values and total as text | `bars-say-every-part-and-total` `columns-one-order-one-key` |
| RC-18 | bars give a list and columns a table | Not graded: the suite asks for no markup shape |
| RC-19 | each part's name and sum, reached without opening anything (MUST) | `columns-one-sentence` `bars-one-sentence` `a-part-with-nothing-to-add-has-no-sum` |
| RC-19 | it is one sentence | Not graded: where a sentence ends depends on the language and the wording |
| RC-19 | a sum with a partial record does not look whole (MUST NOT) | `sentence-says-a-record-is-partial` `coverage-beside-a-missing-part` |
| RC-19 | it says nothing of partial records when none is | `sentence-says-nothing-when-no-record-is-partial` |
| Styling | the names `x-total` and `x-summary` | Not graded yet: the pages give the names, and no case reads them |
| Styling | `data-series` on each part's value or cell, not on the row | Not graded yet: no case reads it from a value or a cell, only from marks |
| Styling | two charts that share a part give it one place or one tone | Not graded: it is asked of the page's author, and a case draws one chart |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tag or factory and `observe` returns the values above. A
runner drives each case of the suite and judges it. A JavaScript implementation imports `recordChartSuite` from
`@webeverything/conformance-vectors`. Grade `lengths`, `partLengths`, `scaleKept`, `signsMatch`, `signOrName` and
`longerSaid` in a real browser.
