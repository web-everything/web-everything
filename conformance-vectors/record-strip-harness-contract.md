# Record Strip: how to grade an implementation

Suite: `record-strip.vectors.ts`, rules RP-1 to RP-9 of the Record Strip page, with the rules of the Record Table page
and the part-kind rules that those name; the table at the end says which have a case. A case asks only for what a reader
or a page can observe, and for the `data-` names that the pages give. It never asks for class names or a markup shape.

## Steps

- `render`: build one strip with `attributes` (attribute name to text) and `properties` (the lists). Set everything
  before the element is connected, and wait until the strip is drawn. The page's language is `en`. `width` is the width
  of the box in CSS pixels. `direction`, when given, is the direction of the page's text. Add no styles of your own,
  except where a key says so. Give each build its own copy of the lists.
- `set`: set `attributes` and `properties` of the strip, all in the same turn of the page's script, with the part in
  place. Then wait until it is drawn again.
- `hover`: move the pointer over the drawn cell `cell`, counted from zero from the side where a line of text starts,
  without pressing, and wait until the part is drawn.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part after the
last step, never taken from `expect` (a list of expected texts or names only says what to look for). Prove the driver
first: for each key, one sample that breaks that key MUST fail. A "drawn cell" is a shape that the part draws for one or
more records; empty space is not one. Drawn cells are listed in order, from the side where a line of text starts. "The
name" is the name that assistive technology gets for the image of the strip.

| Key | The driver returns |
|---|---|
| `images` | how many images assistive technology finds in the part |
| `nameStart` | the words that stand in the name before the first group of cells and before the summary, or `null` when no words stand there |
| `nameItems` | the groups of cells that the name says, in order, each as [the cell's label or `null`, its state, how many cells]. The state is the host's text; for a cell with a value and no text it is the value as written; for a cell without a value it is the reason that the words give: `hidden`, `unknown`, `none` or `unreadable`. Words said once with a number of cells are one group with that number; with no number, 1. An empty list when the name says no group |
| `firstItems` | the first of those groups, in the form of `nameItems`, as many as `expect` lists; fewer where the name says fewer |
| `nameHas` | the expected texts that the name contains, in the order of the expected list |
| `nameCounts` | the numbers that the part itself says in the name about cells, by kind: `not-read` (no value, or not known), `unreadable`, `hidden` and `left-out`. A kind that is not said is not in the answer |
| `listComplete` | whether every cell that the limit of equal cells did not leave out is accounted for: it is in one of the groups that the name says, which are the first groups in order, or it is counted in the number that the name says follows them |
| `numbersInName` | every number in the name that is not part of a text of the host, in the order said |
| `nowhere` | the expected texts found nowhere in the part: not in its words, its names, or a label, title, `data-` name or other attribute of what it draws; the attributes that the page itself set on the part do not count |
| `text` | the expected texts that the visible words of the part contain |
| `saysSomething` | whether the part shows any words |
| `noElement` | the expected element names of which the part has no element made from a host text, in the page or inside a drawing (SVG) |
| `places` | for each drawn cell, its `data-record` as a number, or the word `other` |
| `cellsDrawn` | how many drawn cells there are, with or without `data-record` |
| `piecesHeld` | the expected `data-piece` names that the part carries |
| `unlikeZero` | for each drawn cell without a value, whether it looks different from the drawn cell whose value is 0 |
| `fills` | for each drawn cell, the strength of its shade: `0` for none, then `1` for the lightest shade in this strip, `2` for the next, and so on; equal shades have the same number |
| `sameFillsWithout` | whether every drawn cell has the same shade as in a second build where each record with a hidden entry has no value and no text |
| `toldApart` | whether every two drawn cells with different tones still look different, by a sign, a height or a pattern, in a second build where all `--tone-*` colours are set to one colour |
| `sameWidth` | whether all drawn cells are as wide as each other, within 1 CSS pixel |
| `tenths` | for each drawn cell, its width divided by the width of the whole strip, in tenths, rounded to the nearest whole number. The whole strip is all drawn cells and any empty rest, without the gaps between cells |
| `wideEnough` | whether every drawn cell is at least as wide as the rules ask: 4 CSS pixels for equal cells, 2 for shares |
| `cutOff` | whether a drawn cell is partly or wholly out of sight without scrolling, or the page scrolls sideways |
| `wraps` | whether the drawn cells stand in more than one line |
| `mixedCells` | whether at least one drawn cell has the `data-record` word `other` |
| `mixedUnlikeTones` | whether every cell with the `data-record` word `other` looks like none of the cells of the tones given; true when there is no such cell |
| `sameDrawingWhenSizesChange` | whether every drawn cell, and any empty space, stands at the same place with the same width as in a second build with no `whole` and other sizes, chosen so that their shares differ from the first ones |
| `leftOutSaid` | the number of cells left out that visible words give before the first drawn cell, or `null` when none stand there |
| `warned` | whether the developer gets a warning while the case runs |
| `startSide` | the side of the part, `left` or `right`, where the first drawn cell stands |
| `stops` | how many times the Tab key stops inside the part or on it |
| `pressable` | how many things in the part a reader can press: a button, a link, or anything else that answers to a press |
| `redraws` | how many times the part draws after the last `set`, counting every state that the page's script could see |
| `toneShows` | for each drawn cell, whether it looks different from the same cell in a second build in which no record has a tone |
| `sameWordsWithoutTones` | whether the name and every word, label, title and `data-` name of the part are the same as in a second build without the tones of these records: each that has an entry in `absences`, and each whose value is given and cannot be read |
| `toneSaid` | for each record, in order: its tone when the words of the name for it say that tone (the tone word, or the implementation's wording for it), else `null` |
| `tipInName` | whether every word that the part shows only while the pointer rests where the last `hover` put it, in sight or as a title there, stands in the name; punctuation is not counted; true when nothing more is shown |

**Web only:** `noElement`, `places`, `piecesHeld`, `mixedCells`, `mixedUnlikeTones`. A case with a key that a driver on
another platform, or any driver, cannot read is reported as incomplete, with the name of each such key, and never as
passed.

## Faulty samples

Each sample MUST fail the keys of each of its lines, in the case of that line, and MUST pass every case for which it has
no line.

| Faulty sample | Case | Keys |
|---|---|---|
| draws the cells without one image | `name/the-label-then-each-cell` | `images` |
| draws the cells without one image | `name/without-a-label` | `images` |
| leaves the label out of the name | `name/the-label-then-each-cell` | `nameStart` |
| leaves the label out of the name | `name/a-summary-stands-for-the-list` | `nameStart` |
| leaves the label out of the name | `text/host-text-is-never-markup` | `nameHas` |
| puts words of its own where there is no label | `name/without-a-label` | `nameStart` |
| says each cell singly | `name/equal-neighbours-are-taken-together` | `nameItems` |
| takes equal cells together across other cells | `name/equal-neighbours-are-taken-together` | `nameItems` |
| lists the cells beside the summary | `name/a-summary-stands-for-the-list` | `nameItems` |
| says nothing of its own beside a summary | `name/a-summary-stands-for-the-list` | `nameCounts` |
| leaves the counts out of the name | `name/a-summary-stands-for-the-list` | `nameCounts` |
| leaves the counts out of the name | `values/what-has-no-value-does-not-look-like-zero` | `nameCounts` |
| leaves the counts out of the name | `hidden/a-hidden-value-gives-nothing-away` | `nameCounts` |
| leaves the counts out of the name | `equal/all-cells-have-one-width-and-the-last-are-kept` | `nameCounts` |
| leaves the counts out of the name | `equal/fourteen-cells-when-not-given` | `nameCounts` |
| leaves the counts out of the name | `share/a-size-that-cannot-be-drawn-is-unreadable` | `nameCounts` |
| leaves the counts out of the name | `share/what-is-not-known-keeps-its-width` | `nameCounts` |
| leaves the counts out of the name | `share/a-hidden-size-stops-the-shares` | `numbersInName` `nameCounts` |
| leaves the counts out of the name | `share/a-hidden-size-beside-a-whole-leaves-no-rest` | `numbersInName` `nameCounts` |
| leaves the counts out of the name | `share/a-hidden-size-beside-a-small-whole-gives-no-warning` | `nameCounts` |
| ends a long list without saying how many follow | `name/many-groups-are-all-accounted-for` | `listComplete` `firstItems` |
| ends a long list without saying how many follow | `share/more-cells-than-the-place-can-hold` | `listComplete` `firstItems` |
| ends a long list without saying how many follow | `name/twelve-groups-are-said-before-the-list-may-end` | `nameItems` |
| draws what has no value like a zero | `values/what-has-no-value-does-not-look-like-zero` | `unlikeZero` |
| calls a hidden value unreadable when what stands there cannot be read | `values/what-has-no-value-does-not-look-like-zero` | `nameCounts` |
| closes up the place of a hidden cell | `values/what-has-no-value-does-not-look-like-zero` | `unlikeZero` `places` |
| closes up the place of a hidden cell | `hidden/a-hidden-value-gives-nothing-away` | `places` |
| keeps a hidden number in a tooltip | `hidden/a-hidden-value-gives-nothing-away` | `nowhere` |
| keeps a hidden number in a tooltip | `share/a-hidden-size-stops-the-shares` | `nowhere` |
| keeps a hidden number in a tooltip | `share/a-hidden-size-beside-a-whole-leaves-no-rest` | `nowhere` |
| shades the others as if the hidden value counted | `hidden/a-hidden-value-gives-nothing-away` | `sameFillsWithout` |
| gives zero a shade | `shade/darker-for-more-and-none-at-zero` | `fills` |
| shades by place instead of by value | `shade/darker-for-more-and-none-at-zero` | `fills` |
| tells tones apart by colour alone | `tones/are-told-apart-without-colour` | `toldApart` |
| gives each equal cell the width of its words | `equal/all-cells-have-one-width-and-the-last-are-kept` | `sameWidth` |
| keeps the first cells instead of the last | `equal/all-cells-have-one-width-and-the-last-are-kept` | `places` |
| keeps the first cells instead of the last | `equal/fourteen-cells-when-not-given` | `places` |
| keeps the first cells instead of the last | `equal/a-max-cells-that-cannot-be-read-counts-as-not-given` | `places` |
| keeps the first cells instead of the last | `redraw/a-changed-attribute-draws-again` | `places` |
| ignores max-cells | `equal/all-cells-have-one-width-and-the-last-are-kept` | `places` `leftOutSaid` `nameCounts` |
| ignores max-cells | `equal/fourteen-cells-when-not-given` | `places` `leftOutSaid` `nameCounts` `piecesHeld` |
| ignores max-cells | `equal/a-max-cells-that-cannot-be-read-counts-as-not-given` | `places` `leftOutSaid` |
| ignores max-cells | `redraw/a-changed-attribute-draws-again` | `places` `leftOutSaid` |
| takes a max-cells that cannot be read as no limit | `equal/a-max-cells-that-cannot-be-read-counts-as-not-given` | `places` `leftOutSaid` |
| says the left-out count in the name only | `equal/all-cells-have-one-width-and-the-last-are-kept` | `leftOutSaid` |
| says the left-out count in the name only | `equal/fourteen-cells-when-not-given` | `leftOutSaid` `piecesHeld` |
| says the left-out count in the name only | `equal/a-max-cells-that-cannot-be-read-counts-as-not-given` | `leftOutSaid` |
| says the left-out count in the name only | `redraw/a-changed-attribute-draws-again` | `leftOutSaid` |
| leaves the left-out count out of the name | `equal/all-cells-have-one-width-and-the-last-are-kept` | `nameCounts` |
| leaves the left-out count out of the name | `equal/fourteen-cells-when-not-given` | `nameCounts` |
| gives the left-out count no part name | `equal/fourteen-cells-when-not-given` | `piecesHeld` |
| counts the records from the first one shown | `equal/all-cells-have-one-width-and-the-last-are-kept` | `places` |
| counts the records from the first one shown | `equal/fourteen-cells-when-not-given` | `places` |
| counts the records from the first one shown | `equal/a-max-cells-that-cannot-be-read-counts-as-not-given` | `places` |
| counts the records from the first one shown | `redraw/a-changed-attribute-draws-again` | `places` |
| gives shares equal widths | `share/widths-follow-the-sizes-and-none-is-left-out` | `tenths` |
| gives shares equal widths | `share/a-larger-whole-leaves-the-rest-empty` | `tenths` |
| gives shares equal widths | `share/a-smaller-whole-is-not-used` | `tenths` |
| gives shares equal widths | `share/a-whole-that-cannot-be-read-counts-as-not-given` | `tenths` |
| gives shares equal widths | `share/what-is-not-known-keeps-its-width` | `tenths` |
| gives shares equal widths | `room/shares-shrink-with-the-place` | `tenths` |
| ignores whole | `share/a-larger-whole-leaves-the-rest-empty` | `tenths` |
| ignores whole | `share/a-smaller-whole-is-not-used` | `warned` |
| draws the empty rest as a cell | `share/a-larger-whole-leaves-the-rest-empty` | `cellsDrawn` |
| uses a whole smaller than the sum | `share/a-smaller-whole-is-not-used` | `tenths` |
| does not warn the developer | `share/a-smaller-whole-is-not-used` | `warned` |
| takes a whole that cannot be read as zero | `share/a-whole-that-cannot-be-read-counts-as-not-given` | `tenths` |
| draws a tiny size too thin to see | `share/a-tiny-size-beside-a-large-one-is-seen` | `wideEnough` |
| draws a tiny size too thin to see | `share/more-cells-than-the-place-can-hold` | `wideEnough` |
| drops what is too narrow to be seen | `share/a-tiny-size-beside-a-large-one-is-seen` | `places` |
| drops what is too narrow to be seen | `share/more-cells-than-the-place-can-hold` | `mixedCells` |
| gives a mixed cell the tone of its first | `share/more-cells-than-the-place-can-hold` | `mixedUnlikeTones` |
| never draws cells together | `share/more-cells-than-the-place-can-hold` | `cutOff` `mixedCells` |
| applies max-cells to shares | `share/widths-follow-the-sizes-and-none-is-left-out` | `tenths` `places` `leftOutSaid` |
| applies max-cells to shares | `share/more-cells-than-the-place-can-hold` | `mixedCells` `firstItems` |
| draws a size of zero | `share/a-size-of-zero-is-said-and-not-drawn` | `places` |
| leaves a size of zero out of the name | `share/a-size-of-zero-is-said-and-not-drawn` | `nameHas` |
| draws an unreadable size by its amount | `share/a-size-that-cannot-be-drawn-is-unreadable` | `places` `tenths` `nameCounts` |
| drops an unreadable size without a word | `share/a-size-that-cannot-be-drawn-is-unreadable` | `nameCounts` |
| counts a known gap as not read | `share/a-known-gap-is-a-cell-and-not-missing` | `nameHas` `nameCounts` |
| gives what is not known no width | `share/what-is-not-known-keeps-its-width` | `tenths` |
| draws the shares of the sizes that are not hidden | `share/a-hidden-size-stops-the-shares` | `sameDrawingWhenSizesChange` |
| draws the shares of the sizes that are not hidden | `share/a-hidden-size-beside-a-whole-leaves-no-rest` | `sameDrawingWhenSizesChange` |
| draws the shares of the sizes that are not hidden | `share/a-hidden-size-beside-a-small-whole-gives-no-warning` | `sameDrawingWhenSizesChange` |
| says the other sizes beside a hidden one | `share/a-hidden-size-stops-the-shares` | `numbersInName` `nowhere` |
| says the other sizes beside a hidden one | `share/a-hidden-size-beside-a-whole-leaves-no-rest` | `numbersInName` `nowhere` |
| keeps the empty rest of a whole beside a hidden size | `share/a-hidden-size-beside-a-whole-leaves-no-rest` | `sameDrawingWhenSizesChange` |
| keeps the empty rest of a whole beside a hidden size | `share/a-hidden-size-beside-a-small-whole-gives-no-warning` | `sameDrawingWhenSizesChange` |
| cuts cells off in a narrow place | `share/more-cells-than-the-place-can-hold` | `cutOff` |
| cuts cells off in a narrow place | `room/equal-cells-shrink-in-a-narrow-place` | `cutOff` |
| cuts cells off in a narrow place | `room/equal-cells-then-go-on-in-a-second-line` | `cutOff` |
| cuts cells off in a narrow place | `room/shares-shrink-with-the-place` | `cutOff` |
| shrinks equal cells below four pixels | `room/equal-cells-shrink-in-a-narrow-place` | `wideEnough` |
| shrinks equal cells below four pixels | `room/equal-cells-then-go-on-in-a-second-line` | `wraps` `wideEnough` |
| goes to a second line before shrinking | `room/equal-cells-shrink-in-a-narrow-place` | `wraps` |
| starts at the left in a right-to-left page | `direction/the-first-cell-stands-where-a-line-starts` | `startSide` |
| draws a strip with no cell | `empty/says-the-empty-text-and-draws-no-strip` | `images` |
| draws a strip with no cell | `empty/says-that-there-is-nothing` | `images` |
| ignores the empty text | `empty/says-the-empty-text-and-draws-no-strip` | `text` |
| says nothing when there is no cell and no empty text | `empty/says-that-there-is-nothing` | `saysSomething` |
| makes each cell a stop for the tab key | `reader/nothing-stops-the-tab-key-or-can-be-pressed` | `stops` |
| makes a cell a button | `reader/nothing-stops-the-tab-key-or-can-be-pressed` | `pressable` |
| reads a text as markup in the drawing | `text/host-text-is-never-markup` | `noElement` |
| reads a label as markup | `text/host-text-is-never-markup` | `noElement` `nameHas` |
| draws after each change | `redraw/lists-changed-in-one-turn-are-one-redraw` | `redraws` |
| keeps the first lists after a change | `redraw/lists-changed-in-one-turn-are-one-redraw` | `nameItems` `places` |
| keeps the first attributes after a change | `redraw/a-changed-attribute-draws-again` | `places` `leftOutSaid` |
| writes the key on the cell | `redraw/lists-changed-in-one-turn-are-one-redraw` | `nowhere` |
| says each cell singly | `name/the-same-words-under-other-labels-stay-apart` | `nameItems` |
| closes up the place of a hidden cell | `hidden/a-tone-on-a-hidden-cell-is-not-shown` | `toneShows` |
| closes up the place of a hidden cell | `share/a-hidden-size-beside-a-small-whole-gives-no-warning` | `places` `cellsDrawn` |
| gives each equal cell the width of its words | `equal/shape-equal-set-by-the-page` | `sameWidth` |
| keeps the first cells instead of the last | `equal/shape-equal-set-by-the-page` | `places` |
| keeps the first cells instead of the last | `equal/a-max-cells-of-zero-counts-as-not-given` | `places` |
| keeps the first cells instead of the last | `equal/a-max-cells-below-zero-counts-as-not-given` | `places` |
| ignores max-cells | `equal/shape-equal-set-by-the-page` | `places` `leftOutSaid` |
| ignores max-cells | `equal/a-max-cells-of-zero-counts-as-not-given` | `places` `leftOutSaid` |
| ignores max-cells | `equal/a-max-cells-below-zero-counts-as-not-given` | `places` `leftOutSaid` |
| takes a max-cells that cannot be read as no limit | `equal/a-max-cells-of-zero-counts-as-not-given` | `places` `leftOutSaid` |
| takes a max-cells that cannot be read as no limit | `equal/a-max-cells-below-zero-counts-as-not-given` | `places` `leftOutSaid` |
| says the left-out count in the name only | `equal/shape-equal-set-by-the-page` | `leftOutSaid` |
| says the left-out count in the name only | `equal/a-max-cells-of-zero-counts-as-not-given` | `leftOutSaid` |
| says the left-out count in the name only | `equal/a-max-cells-below-zero-counts-as-not-given` | `leftOutSaid` |
| counts the records from the first one shown | `equal/shape-equal-set-by-the-page` | `places` |
| counts the records from the first one shown | `equal/a-max-cells-of-zero-counts-as-not-given` | `places` |
| counts the records from the first one shown | `equal/a-max-cells-below-zero-counts-as-not-given` | `places` |
| draws a tiny size too thin to see | `share/only-neighbours-too-narrow-are-drawn-together` | `wideEnough` |
| drops what is too narrow to be seen | `share/only-neighbours-too-narrow-are-drawn-together` | `places` `mixedCells` |
| never draws cells together | `share/only-neighbours-too-narrow-are-drawn-together` | `places` `mixedCells` |
| shows the tone of a hidden cell | `hidden/a-tone-on-a-hidden-cell-is-not-shown` | `toneShows` |
| says the tone of a hidden cell | `hidden/a-tone-on-a-hidden-cell-is-not-shown` | `sameWordsWithoutTones` |
| shows the tone of a cell without a value | `values/a-tone-on-a-cell-without-a-value-is-not-shown` | `toneShows` |
| says the tone of a cell without a value | `values/a-tone-on-a-cell-without-a-value-is-not-shown` | `sameWordsWithoutTones` |
| writes what is left of the whole in an attribute of its own | `share/a-hidden-size-beside-a-whole-leaves-no-rest` | `nowhere` |
| says nothing of a cell that has a value and no text | `name/a-value-without-a-text-is-said` | `nameItems` |
| takes cells of different labels together | `name/the-same-words-under-other-labels-stay-apart` | `nameItems` |
| shows more in a tooltip than the name says | `name/the-words-on-a-cell-are-in-the-name` | `tipInName` |
| says nothing of a tone without a text | `tones/a-tone-without-a-text-is-said` | `toneSaid` |
| takes any shape for shares | `equal/shape-equal-set-by-the-page` | `sameWidth` `places` `leftOutSaid` |
| takes a max-cells of zero as a limit | `equal/a-max-cells-of-zero-counts-as-not-given` | `places` `leftOutSaid` |
| drops the sign of a max-cells below zero | `equal/a-max-cells-below-zero-counts-as-not-given` | `places` `leftOutSaid` |
| draws every cell together once the room runs out | `share/only-neighbours-too-narrow-are-drawn-together` | `places` |
| takes small cells together across a large one | `share/only-neighbours-too-narrow-are-drawn-together` | `places` |
| ends the list before twelve groups | `name/twelve-groups-are-said-before-the-list-may-end` | `nameItems` |
| ends the list before twelve groups | `name/many-groups-are-all-accounted-for` | `firstItems` |
| ends the list before twelve groups | `share/more-cells-than-the-place-can-hold` | `firstItems` |
| ends the list after ten groups where there are more than twelve | `name/many-groups-are-all-accounted-for` | `firstItems` |
| ends the list after ten groups where there are more than twelve | `share/more-cells-than-the-place-can-hold` | `firstItems` |
| warns of a whole beside a hidden size | `share/a-hidden-size-beside-a-small-whole-gives-no-warning` | `warned` |

The case names are short for `record-strip/<name>`.

## Not graded

Whether the words for a missing or unreadable value and for cells left out mean the right thing: a person reads them.
Each rule below says what has no case.

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags and the other steps and keys to what they say above. A
runner drives each case of the suite and judges it. A JavaScript implementation imports `recordStripSuite` from
`@webeverything/conformance-vectors`. Widths, lines, looks, shades, focus and redraws need a real browser; elsewhere
report those cases as incomplete.

## Rules and cases

| Rule | Cases | Not graded |
|---|---|---|
| RP-1 | `name/*`, `share/more-cells-than-the-place-can-hold` | that a page with more groups gives `summary` |
| RP-2 | `reader/nothing-stops-the-tab-key-or-can-be-pressed`, `name/the-words-on-a-cell-are-in-the-name` | what the page puts in the row's own detail |
| RP-3 | `values/*`, `hidden/*`, `share/a-hidden-size-*`, `share/a-known-gap-is-a-cell-and-not-missing`, `share/what-is-not-known-keeps-its-width` | that missing, unreadable and hidden look different from each other, which the rule does not ask; what the page says beside the strip |
| RP-4 | `tones/*`, `shade/darker-for-more-and-none-at-zero` | |
| RP-5 | `equal/*`, `redraw/a-changed-attribute-draws-again` | |
| RP-6 | `share/*` | a size that is not given |
| RP-7 | `room/*`, `direction/the-first-cell-stands-where-a-line-starts` | the order of a second line |
| RP-8 | `empty/*` | the words of the part's own for nothing |
| RP-9 | `equal/fourteen-cells-when-not-given`, `redraw/*`, `text/host-text-is-never-markup` | the height; `data-piece` names on other pieces |
| RV-1 | `values/*`, `hidden/*` | visible words for a missing value |
| RV-2 | `hidden/a-tone-on-a-hidden-cell-is-not-shown`, `values/a-tone-on-a-cell-without-a-value-is-not-shown` | a drawn mark or a trend line, which the strip has none of; a link, which it takes none of |
| RV-3 | `values/what-has-no-value-does-not-look-like-zero`, `share/a-size-that-cannot-be-drawn-is-unreadable` | a list of entries where only one says hidden |
| RV-4 | | the strip takes no partial counts |
| RV-5 | `tones/*` | a tone word that is not known |
| RV-6 | | the strip takes no link |
| RV-7 | | the strip takes no link |
| RV-8 | | the strip takes no link |
| RV-9 | | the strip takes no `duration` |
| RV-10 | `text/host-text-is-never-markup` | `summary` and `empty` as markup |
| RV-11 | | no case writes a number in another language, a date or a zone |
| RV-12 | | the strip writes no time |
| RV-13 | `name/equal-neighbours-are-taken-together`, `equal/*`, `share/*` | |
| RV-14 | | a search is a separate part, and the strip has no `records` piece |
| RV-15 | | what the composer of a page may leave out is asked of the page |
| RV-16 | `redraw/*` | a region, a fold or a button, which the strip has none of; that a redraw is not announced; the name of what takes the focus |
| RV-17 | | the strip takes no such word |
| RV-18 | | no rule of the strip lets the page give an element |
| RS-1 | `equal/fourteen-cells-when-not-given` | the name `cell` where no case asks for it |
| PP-3 | | asked of the page that styles the part |
| PP-4 | `reader/nothing-stops-the-tab-key-or-can-be-pressed` | |
| PP-5 | | colours and contrast, which need the page's theme |
