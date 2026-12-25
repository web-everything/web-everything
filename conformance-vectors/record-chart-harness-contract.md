# Record Chart, split bars and columns: how to grade an implementation

Suite: `record-chart.vectors.ts`, rules RC-12 to RC-19 of the Record Chart page. It does not grade the other rules of
the page. A case asks only for what a reader or a page can observe, and for the `data-` names that the pages give. It
never asks for class names or a markup shape.

## Steps

- `render`: build one part with `attributes` (attribute name to text) and `properties` (the lists), all set before the
  element is connected, and wait until it is drawn. The page's language is `en`. Give it a box 300 CSS pixels wide and
  no styles of your own. A `render` with a `width` uses that box instead. A value written NaN or Infinity in a case is
  that JavaScript number, also when the cases are passed on as JSON, which cannot hold it.
- `resize`: set the width of the box to `width`, with the part in place, and wait until it is drawn again.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`. Prove the driver first: for each key, one sample that breaks that key MUST fail. A list "per
record" has one entry per record, in order. A part is named by its place in `partLabels`, counted from zero.

| Key | The driver returns |
|---|---|
| `keys` | how many keys (`data-piece="key"`) the chart has |
| `key` | the part names in the key, in order |
| `partOrder` | the part names in the order of the headings of the values table, or of each list item when all items agree |
| `marks` | per record, the `data-series` of its marks, from the baseline outward |
| `lengths` | per record, the length of its stack divided by that of the longest, rounded to two decimals; a length within 0.015 of the expected one is returned as that one |
| `signsMatch` | whether every mark shows the pattern, shape or number that the key shows for its part, or is named beside the drawing as RC-16 asks (with its record and part, or once for a part too small in more than three records), and no two parts have the same sign; a sign counts as shown only when it is whole, inside its mark and inside the box at its present width, and not shrunk with the drawing. Of a pattern, one whole repeat is enough. A sign that the reader reaches by scrolling a region of the chart's own is inside the box. A sign is shrunk when it is too small to be told from the other signs |
| `coloursMatch` | whether every mark has the colour that the key shows for its part |
| `images` | how many images assistive technology finds in the chart |
| `nowhere` | the expected texts found nowhere in the chart: not in its words, its names, or a label, title or `data-` name of what it draws |
| `whyNot` | the `data-missing` word of each part without a number, in record and part order: `hidden`, `unknown`, `none` or `unreadable` |
| `marksSeen` | whether every mark is at least 2 CSS pixels long |
| `markTones` | per part, the `data-tone` of its marks |
| `rows` | per record, its name and the value of each part as written (a number when it is digits alone or with group signs), or `null` where the part is said to be missing or unreadable (`data-missing`) |
| `totals` | per record, the written total, or `null` when none is given |
| `partial` | per record, `[used, of]` of the count of parts beside the total (RC-17), or `null`; always `null` for a record with no total, whether or not a count of parts is written there |
| `covered` | per record, `[used, of]` of the host's partial count (`coverage`) beside the total, or in its place when there is none, or `null` |
| `countsToldApart` | whether, in each record with both counts, each count is written with words of its own that differ from those of the other |
| `namedBeside` | the pairs of record and part named in the visible words beside the drawing, without the sentence of RC-19 and without the words that a record is drawn longer than its total, in order; a record named as a whole stands alone; a part named once for several records comes last, as their number and the part |
| `saysWhere` | whether the words that name a part once say where the numbers of those records are read |
| `patternsClear` | whether the two shades of each pattern are at least 3:1 to each other, each pattern repeats within its column, and no two differ only by the width of stripes; one plain part passes, as it has no two shades |
| `drawnLonger` | the records that the visible words say are drawn longer than their total |
| `leftOutCount` | the number of values that the visible words say are left out, written as a digit or as a word; `0` when they say none |
| `summaryNames` | the part names in the sentence of RC-19, in order, read without opening anything |
| `summarySums` | the number that sentence gives for each part, in the order of the key |
| `summaryPartial` | per part, `[used, of]` that the sentence gives, or `null` |
| `summaryOwnPartial` | each statement in that sentence of how many records are partial by the host's own count, as `[partial, counted]`; an empty list when it has none |
| `toneSaid` | per part, its tone when assistive technology gets words that say it with that part (the tone word, or the implementation's wording for it), else `null` |
| `foldKeyboard` | whether the values table opens with the keyboard from a closed control |

**Web only:** `keys`, `marks`, `markTones`. A driver on another platform takes them out and reports them.

## Faulty samples

Each sample MUST fail the keys of its line that the case asks, in every case of its line.

| Faulty sample | Cases | Keys |
|---|---|---|
| draws a key for each record | `columns-one-order-one-key` `bars-say-every-part-and-total` | `keys` |
| makes each mark an image | `columns-one-order-one-key` | `images` |
| takes the longest record from the raw lists | `hidden-part-counts-nowhere` | `lengths` `drawnLonger` `namedBeside` |
| calls every missing part no value | `hidden-part-counts-nowhere` `hidden-true-counts-nowhere` `unknown-part-says-so` `unreadable-part-is-not-zero` `a-number-that-is-not-finite-counts-nowhere` `a-number-is-not-a-list` | `whyNot` |
| calls a missing part unreadable | `columns-missing-part-is-not-zero` `bars-missing-part-is-not-zero` `a-shorter-list-is-missing` `whole-record-missing` | `whyNot` |
| draws marks to scale however small | `a-very-small-part-is-seen-and-named` `a-record-too-short-for-its-marks` | `marksSeen` |
| names a part once already at three records | `a-part-small-in-three-records-is-named-in-each` | `namedBeside` |
| shows a hidden value in a label | `hidden-part-counts-nowhere` `hidden-true-counts-nowhere` | `nowhere` |
| takes a number that is not finite as a value | `a-number-that-is-not-finite-counts-nowhere` | `marks` `rows` `totals` |
| lists the parts in another order | `columns-one-order-one-key` `bars-say-every-part-and-total` `order-kept-when-the-first-part-is-zero` | `key` `marks` |
| heads the text in another order | `columns-one-order-one-key` `bars-say-every-part-and-total` `order-kept-when-the-first-part-is-zero` | `partOrder` `rows` |
| drops a part that is zero everywhere from the key | `a-part-zero-everywhere-stays-in-the-key` `a-part-with-nothing-to-add-has-no-sum` | `key` |
| swaps two colours in the key | `columns-one-order-one-key` `order-kept-when-the-first-part-is-zero` `toned-parts` | `coloursMatch` |
| gives two parts of one tone the same sign | `two-parts-of-one-tone` | `signsMatch` |
| repeats a sign after the sixth part | `a-seventh-part-is-drawn` | `signsMatch` |
| groups the parts after the sixth | `a-seventh-part-is-drawn` | `key` `marks` |
| merges two parts of one name | `two-parts-of-one-name` | `key` `marks` |
| writes its own total over the host's | `host-wording` | `totals` |
| does not say that a record is drawn longer | `a-record-too-short-for-its-marks` | `drawnLonger` |
| names narrow marks instead of using a pattern | `a-month-of-narrow-columns` | `namedBeside` |
| calls a zero part missing beside the drawing | `columns-missing-part-is-not-zero` | `namedBeside` |
| gives a sum of zero for a part with nothing to add | `a-part-with-nothing-to-add-has-no-sum` | `summarySums` |
| drops a value past the last part without a word | `a-longer-list-is-counted` | `leftOutCount` |
| reads a single number as the first part | `a-number-is-not-a-list` | `marks` `rows` `totals` |
| drops the partial count of the host | `coverage-stands-with-the-total` `coverage-beside-a-missing-part` `coverage-on-columns-names-the-record` | `covered` |
| drops the host's count where there is no total | `coverage-beside-a-missing-part` | `covered` |
| shows the host's count when nothing is missing | `coverage-beside-a-missing-part` | `covered` |
| gives the host's count as the count of parts | `coverage-stands-with-the-total` `coverage-beside-a-missing-part` | `partial` |
| writes two bare counts | `coverage-beside-a-missing-part` | `countsToldApart` |
| names no record for the host's count | `coverage-on-columns-names-the-record` | `namedBeside` |
| reads only a list of absences | `an-entry-for-the-record-hides-every-part` | `marks` `rows` `totals` `nowhere` `whyNot` |
| keeps the wide drawing after a resize | `the-key-follows-a-narrower-width` | `signsMatch` |
| lets a sum with a partial record look whole | `coverage-beside-a-missing-part` `sentence-says-a-record-is-partial` `coverage-on-columns-names-the-record` | `summaryOwnPartial` |
| says it once for each part | `coverage-beside-a-missing-part` `sentence-says-a-record-is-partial` `coverage-on-columns-names-the-record` | `summaryOwnPartial` |
| counts a partial record that adds nothing | `coverage-beside-a-missing-part` | `summaryOwnPartial` |
| says a record is partial when none is | `sentence-says-nothing-when-no-record-is-partial` | `summaryOwnPartial` |
| gives a tone by colour alone | `a-part-tone-is-said-in-words` | `toneSaid` |
| writes an unknown tone word | `a-part-tone-is-said-in-words` | `toneSaid` `markTones` `nowhere` |
| reads an entry for the whole record only when it says hidden | `an-unknown-entry-for-the-record-is-unknown-for-every-part` | `whyNot` |
| draws a mark for a part of zero | `columns-one-order-one-key` `a-part-zero-everywhere-stays-in-the-key` | `marks` |
| numbers the marks by what is drawn | `order-kept-when-the-first-part-is-zero` | `marks` |
| tells the parts apart by colour alone | `columns-one-order-one-key` `bars-say-every-part-and-total` `order-kept-when-the-first-part-is-zero` `toned-parts` `two-parts-of-one-tone` `a-seventh-part-is-drawn` `a-month-of-narrow-columns` `a-part-small-in-many-records-is-named-once` | `signsMatch` |
| scales each record to the full length | `columns-one-order-one-key` `bars-say-every-part-and-total` `a-very-small-part-is-seen-and-named` | `lengths` |
| gives no total | `columns-one-order-one-key` `bars-say-every-part-and-total` `a-part-zero-everywhere-stays-in-the-key` `columns-missing-part-is-not-zero` `bars-missing-part-is-not-zero` `whole-record-missing` `a-shorter-list-is-missing` `hidden-part-counts-nowhere` `unreadable-part-is-not-zero` `below-zero-part-keeps-its-number` `a-longer-list-is-counted` `a-number-is-not-a-list` `coverage-beside-a-missing-part` | `totals` |
| shows the values table without a control | `columns-one-order-one-key` | `foldKeyboard` |
| lets a very small part vanish | `a-very-small-part-is-seen-and-named` `a-record-too-short-for-its-marks` | `marks` |
| adds length for the smallest mark | `a-very-small-part-is-seen-and-named` | `lengths` |
| does not name a part too small for its sign | `a-very-small-part-is-seen-and-named` `a-part-small-in-many-records-is-named-once` | `namedBeside` |
| names every small mark of many records | `a-part-small-in-many-records-is-named-once` | `namedBeside` `saysWhere` |
| does not say where the small marks are read | `a-part-small-in-many-records-is-named-once` | `saysWhere` |
| draws patterns that differ only in the width of stripes | `a-month-of-narrow-columns` | `patternsClear` |
| keeps the old key when the marks change to patterns | `the-key-follows-a-narrower-width` | `signsMatch` |
| takes a missing part for zero | `columns-missing-part-is-not-zero` `bars-missing-part-is-not-zero` `a-shorter-list-is-missing` `hidden-part-counts-nowhere` `unreadable-part-is-not-zero` `unknown-part-says-so` | `rows` `partial` |
| draws a mark for a missing part | `columns-missing-part-is-not-zero` `bars-missing-part-is-not-zero` `hidden-part-counts-nowhere` `hidden-true-counts-nowhere` `unreadable-part-is-not-zero` `below-zero-part-keeps-its-number` | `marks` |
| takes a missing record for zeros | `whole-record-missing` | `rows` `totals` `summaryPartial` |
| draws a mark for a missing record | `whole-record-missing` | `marks` |
| says what is missing only behind the control | `columns-missing-part-is-not-zero` `whole-record-missing` `below-zero-part-keeps-its-number` | `namedBeside` |
| counts a hidden value in the sum | `hidden-part-counts-nowhere` `hidden-true-counts-nowhere` | `totals` `summarySums` `rows` |
| drops the number of a value below zero | `below-zero-part-keeps-its-number` | `rows` |
| takes a value below zero from the total | `below-zero-part-keeps-its-number` | `totals` `partial` |
| says no sentence | `columns-one-sentence` `bars-one-sentence` `columns-missing-part-is-not-zero` `hidden-part-counts-nowhere` | `summaryNames` `summarySums` |
| gives a partial sum as if complete | `columns-missing-part-is-not-zero` `whole-record-missing` | `summaryPartial` |
| says values are missing when none is | `columns-one-sentence` `bars-one-sentence` | `summaryPartial` |
| writes its own number over the host's wording | `host-wording` | `rows` |
| takes the tone of the record | `toned-parts` `two-parts-of-one-tone` | `markTones` |

The case names are short for `record-chart/split/<name>`. The sample "adds length for the smallest mark" adds, for each
small mark, 2% of the longest stack. The sample "keeps the wide drawing after a resize" leaves signs cut off or shrunk at
the new width.

## Not graded

Whether the words of the sentence, of the notices and beside each count mean the right thing: a person reads them. A part with no name,
what `line` and `parts` do with `partLabels`, how many sentences RC-19 takes, the names `x-total` and `x-summary`, and
the rules of the page that hold for all charts.

## Running them against an implementation

The implementation writes one binding: `render` maps to its tag or factory and `observe` returns the values above. A
runner drives each case of the suite and judges it. A JavaScript implementation imports `recordChartSuite` from
`@webeverything/conformance-vectors`. Grade `lengths` and `signsMatch` in a real browser.
