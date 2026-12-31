# Record Heat: how to grade an implementation

Suite: `record-heat.vectors.ts`, rules RH-1 to RH-6 of the Record Heat page, with RV-1 to RV-18 and RS-1 to RS-4 of
the Record Table page; the table at the end says which have a case. A case asks only for what a reader or a page can
observe, and for the `data-` names that the pages give. It never asks for class names or a markup shape.

## Steps

- `render`: build one grid with `attributes` (attribute name to text) and `properties` (the lists). Set everything
  before the element is connected, and wait until the grid is drawn. The page's language is `en`. `width` is the width
  of the box in CSS pixels. Add no styles of your own. Give each build its own copy of the lists.
- `focus`: put the keyboard focus on what scrolls sideways in the grid (`on` is `region`). Where nothing does, as with
  a grid that fits by wrapping, put it on the named region that RH-1 asks for, which the keyboard stops on.
- `scroll`: scroll what scrolls sideways in the grid as far as it goes; where nothing does, do nothing.
- `set`: set `properties` of the grid, all in the same turn of the page's script, with the part in place. Then wait
  until it is drawn again.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`. Prove the driver first: for each key, one sample that breaks that key MUST fail. "The cells" are
the places of the grid where a row and a column meet, with or without a record. A list "per cell" goes row by row, and
in a row column by column, in the order shown.

| Key | The driver returns |
|---|---|
| `cells` | per row, per cell, the value as written, or `null` where the cell is said to be missing or unreadable (`data-missing`), whether or not it also shows what was given |
| `whyNot` | the `data-missing` word of each cell without a value, per cell: `hidden`, `unknown`, `none` or `unreadable` |
| `reasonsSaid` | the reason that the visible words of each cell without a value give, per cell: `hidden`, `unknown`, `none` (no value or no record) or `unreadable` |
| `nowhere` | the expected texts found nowhere in the part: not in its words, its names, or a label, title, `data-` name or other attribute of what it draws |
| `text` | the expected texts that the visible text of the part contains |
| `textRead` | the expected texts that assistive technology gets from the part |
| `noElement` | the expected element names of which the part has no element made from a host text |
| `fills` | per row, per cell, the strength of its fill: `0` for none, then `1` for the lightest fill in this grid, `2` for the next, and so on; equal fills have the same number |
| `sameFillsWithout` | whether every cell has the same fill as in a second build where each record with a hidden entry has no value and no wording |
| `darkestSaid` | the value that the visible words say the darkest shade stands for, as written, or `null` when they say none |
| `readable` | whether every value written has the contrast against what is behind it that WCAG 2.2 1.4.3 asks for its size and weight: at least 4.5 to 1, or 3 to 1 for large text (at least 24 CSS pixels, or about 18.7 in bold) |
| `zeroRead` | per cell with a value, whether what is written reads as the number zero |
| `countsSaid` | the numbers in the visible words about records that are not shown, in the order said; an empty list when nothing is said |
| `tables` | how many tables assistive technology finds in the part |
| `rowHeaders` | the names of the row headers, in order |
| `columnHeaders` | the names of the headers over the columns of cells, in order, without a header over the row headers |
| `tableName` | the name that assistive technology gives the table |
| `captionShown` | whether the caption is visible |
| `scrollsInside` | whether the page does not scroll sideways and nothing of the grid is cut off: where the grid is wider than its space, it scrolls sideways inside the part. `true` also where the grid fits, as by wrapping text |
| `regionReached` | where something in the part scrolls sideways, whether the keyboard stops on it and it has a name; `null` where nothing does |
| `regionStop` | whether the keyboard stops on the grid's region and the region has a name, also where nothing scrolls (RH-1) |
| `places` | the numbers of all `data-record` in the part, in the order shown |
| `piecesHeld` | the expected `data-piece` names that the part carries |
| `foreignPieces` | the `data-piece` names on the part that are neither in the list of RS-1 nor start with `x-` |
| `missingOn` | for each `absence` piece, in order, its `data-missing` and that of the cell that holds it |
| `focusOn` | where the focus is: `region` for what a `focus` step would put it on now, `part` when the part itself has it, or `other` |
| `scrollKept` | whether what scrolls sideways stands where it stood before the last `set`; `true` where nothing scrolls |
| `redraws` | how many times the part draws after the last `set`, counting every state that the page's script could see |

**Web only:** `noElement`, `places`, `piecesHeld`, `foreignPieces`, `missingOn`. A case with a key that a driver on another
platform cannot read is reported as incomplete, with the name of each such key, and never as passed.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line in the case of that line, and MUST
NOT fail any case for which it has no line.

| Faulty sample | Case | Keys |
|---|---|---|
| keeps a hidden number in a tooltip | `hidden/a-hidden-value-is-nowhere` | `nowhere` |
| shows the wording beside a hidden entry | `hidden/a-hidden-value-is-nowhere` | `nowhere` |
| shades the others as if the hidden value counted | `hidden/a-hidden-value-sets-no-shade` | `sameFillsWithout` |
| calls a hidden value unreadable when what stands there cannot be read | `hidden/hidden-is-not-called-unreadable` | `whyNot` `reasonsSaid` |
| reads only the first item of a list of entries | `hidden/hidden-is-not-called-unreadable` | `whyNot` `reasonsSaid` |
| writes a number once when two cells hold it | `values/every-value-is-written` | `cells` |
| writes the number over the wording of the host | `values/a-wording-of-the-host-is-written` | `cells` |
| rounds a small number to zero | `values/a-number-that-is-not-zero-never-reads-as-zero` | `zeroRead` |
| gives zero a fill | `shade/runs-from-none-at-zero-to-the-largest` | `fills` |
| names the first value as the darkest shade | `shade/the-darkest-shade-is-said` | `darkestSaid` |
| keeps one text colour on every shade | `shade/every-number-stays-readable` | `readable` |
| leaves an empty cell blank | `gaps/a-cell-with-no-record-says-so` | `reasonsSaid` |
| fills an empty cell as if it held the largest | `gaps/a-cell-with-no-record-says-so` | `fills` |
| takes a reason it does not know as not known | `gaps/each-of-the-three-reasons-is-said` | `reasonsSaid` `whyNot` |
| draws an unreadable value as zero | `gaps/a-value-below-zero-or-no-number-is-unreadable` | `cells` `whyNot` `reasonsSaid` |
| drops a record with an empty name without a word | `places/a-record-without-a-name-is-counted` | `countsSaid` |
| takes an empty name for a name | `places/a-record-without-a-name-is-counted` | `countsSaid` `columnHeaders` |
| sums the records of one cell | `places/the-first-record-of-a-cell-is-shown` | `cells` |
| shows the last record of a cell | `places/the-first-record-of-a-cell-is-shown` | `cells` |
| drops a repeat without a word | `places/repeats-are-counted` | `countsSaid` |
| sorts the headers by name | `structure/a-table-with-headers-in-order-of-appearance` | `rowHeaders` `columnHeaders` |
| draws the grid without table roles | `structure/a-table-with-headers-in-order-of-appearance` | `tables` |
| keeps a visible caption out of the name | `structure/a-table-with-headers-in-order-of-appearance` | `tableName` |
| leaves out what the headers are | `structure/the-headers-are-said-to-be-what-they-are` | `textRead` |
| takes the name away with the hidden caption | `structure/a-hidden-caption-keeps-the-name-and-the-unit` | `tableName` |
| shows a caption that was to be hidden | `structure/a-hidden-caption-keeps-the-name-and-the-unit` | `captionShown` |
| hides the unit with the caption | `structure/a-hidden-caption-keeps-the-name-and-the-unit` | `text` |
| lets the page scroll sideways | `structure/a-wide-grid-scrolls-in-a-reachable-region` | `scrollsInside` |
| scrolls a region the keyboard cannot reach | `structure/a-wide-grid-scrolls-in-a-reachable-region` | `regionStop` |
| scrolls a region the keyboard cannot reach | `structure/a-grid-too-wide-to-fit-scrolls-inside` | `regionReached` |
| lets the page scroll sideways | `structure/a-grid-too-wide-to-fit-scrolls-inside` | `scrollsInside` `regionReached` |
| squeezes every column into the space however many there are | `structure/a-grid-too-wide-to-fit-scrolls-inside` | `regionReached` |
| says nothing when there is no cell | `structure/empty-says-so` | `text` |
| says only the empty text when records are left out | `structure/empty-still-counts-what-was-left-out` | `countsSaid` |
| reads a name as markup | `text/host-text-is-never-markup` | `noElement` `text` |
| counts the records from one | `names/each-cell-carries-its-record` | `places` |
| gives the count of records left out no name | `names/what-is-drawn-carries-its-name` | `piecesHeld` |
| uses a name of its own without x- | `names/what-is-drawn-carries-its-name` | `foreignPieces` |
| marks the missing reason on the words only | `names/what-is-drawn-carries-its-name` | `missingOn` |
| loses the focus of the region | `redraw/the-region-keeps-focus-and-scroll-place` | `focusOn` |
| goes back to the start of the scroll | `redraw/the-region-keeps-focus-and-scroll-place` | `scrollKept` |
| draws after each change | `redraw/changes-in-one-turn-are-one-redraw` | `redraws` |
| writes the key on the cell | `redraw/a-key-is-never-shown` | `nowhere` |
| gives every cell the darkest shade when no value is above zero | `shade/no-darkest-shade-without-a-value-above-zero` | `fills` |
| gives zero a fill | `shade/no-darkest-shade-without-a-value-above-zero` | `fills` |
| sorts the headers by name | `redraw/the-region-keeps-focus-and-scroll-place` | `cells` |

The case names are short for `record-heat/<name>`.

## Not graded

Whether the words for a missing or unreadable value and for records left out mean the right thing: a person reads them.
What the darkest shade is said to stand for when no value is above zero: the page does not say. Each rule below says
what has no case.

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags and the other steps and keys to what they say above. A
runner drives each case of the suite and judges it. A JavaScript implementation imports `recordHeatSuite` from
`@webeverything/conformance-vectors`. Widths, scrolling, focus, fills, contrast and redraws need a real browser;
elsewhere report those cases as not run.

## Rules and cases

| Rule | Cases | Not graded |
|---|---|---|
| RH-1 | `structure/a-table-with-headers-in-order-of-appearance`, `structure/the-headers-are-said-to-be-what-they-are`, `structure/a-hidden-caption-keeps-the-name-and-the-unit`, `structure/a-wide-grid-scrolls-in-a-reachable-region`, `structure/a-grid-too-wide-to-fit-scrolls-inside` | a grid without `caption`, which the host must give |
| RH-2 | `structure/a-table-with-headers-in-order-of-appearance`, `places/the-first-record-of-a-cell-is-shown` | lists of different lengths; an average, which no case can tell from every other value |
| RH-3 | `values/every-value-is-written`, `values/a-wording-of-the-host-is-written`, `shade/*` | how much fill a value between zero and the largest gets; that a wording states the same number, which is asked of the host |
| RH-4 | `gaps/*` | |
| RH-5 | `places/*`, `gaps/a-value-below-zero-or-no-number-is-unreadable` | one total for both kinds of record not shown |
| RH-6 | `structure/empty-says-so`, `structure/empty-still-counts-what-was-left-out`, `names/each-cell-carries-its-record` | the part's own words without `empty` |
| RV-1 | `hidden/*`, `gaps/*` | a value that wins over an entry that does not say hidden |
| RV-2 | `gaps/*`, `hidden/a-hidden-value-sets-no-shade` | trend lines, tones and links, which the grid has none of |
| RV-3 | `gaps/a-value-below-zero-or-no-number-is-unreadable`, `hidden/hidden-is-not-called-unreadable`, `places/a-record-without-a-name-is-counted` | |
| RV-4 | | the grid takes no partial count |
| RV-5 | | the grid takes no tone |
| RV-6 | | the grid takes no link |
| RV-7 | | the grid takes no link |
| RV-8 | | the grid takes no link |
| RV-9 | | the grid takes no duration |
| RV-10 | `text/host-text-is-never-markup` | the unit, the two labels and a wording of the host as markup |
| RV-11 | `values/a-number-that-is-not-zero-never-reads-as-zero` | the form of a number in a language, and the language of the part's own words |
| RV-12 | | the grid writes no time |
| RV-13 | `names/each-cell-carries-its-record` | |
| RV-14 | | a search does not work on a grid |
| RV-15 | `hidden/a-hidden-value-is-nowhere` | what the composer of a page may leave out: it is asked of the page |
| RV-16 | `redraw/*` | focus that stays on a record, which does not apply: no cell takes the focus (RH-2); a region that is gone after a redraw; an attribute changed; that a redraw is not announced |
| RV-17 | | the grid takes no such word |
| RV-18 | | no rule of the grid lets the page give an element |
| RS-1 | `names/what-is-drawn-carries-its-name` | the names of a part that a case does not draw |
| RS-2 | `names/*` | |
| RS-3 | | asked of the page that styles the part |
| RS-4 | | asked of the page that styles the part |
