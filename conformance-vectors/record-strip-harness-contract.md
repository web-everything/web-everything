# Record Strip: how to grade an implementation

Suite: `record-strip.vectors.ts`, rules RP-1 to RP-9 of the Record Strip page, with the rules of the Record Table page
and the part-kind rules that those name; the table at the end says which have a case. A case asks only for what a reader
or a page can observe, and for the `data-` names that the pages give. It never asks for class names or a markup shape.

## Steps

- `render`: build one strip with `attributes` (attribute name to text) and `properties` (the lists). Set everything
  before the element is connected, and wait until the strip is drawn; where it has `said-beside`, then wait one second,
  as after a `change`, so that the part has had the time that MT-13 gives it. The page's language is `en`. `width` is the width
  of the box in CSS pixels. `direction`, when given, is the direction of the page's text. Add no styles of your own,
  except where a key says so. Give each build its own copy of the lists.
- `set`: set `attributes` and `properties` of the strip, all in the same turn of the page's script, with the part in
  place. Then wait until it is drawn again.
- `page`: put an element of the page beside the strip, in the same tree, with this `id`, `text` and `attributes`; with
  `within`, inside a wrapper that has those attributes (an empty `within` still makes the wrapper). With `around`, the
  element instead holds the strip, beside its own text. With `inside`, the element is instead a child of the strip's
  tag. The element is a block of text (on the web a `div`). Where it has `runs` instead of `text`, its text is these runs
  one after another with nothing added, each in an inline element of its own (on the web a `span`) with the run's
  `attributes`. With `dialog`, it stands in the same dialog as the strip. With `box`, it is put into one of these:
  - `fold`: a section that the reader can open and close, under a heading of other words, open or not as `open` says
    (on the web `details` with a `summary`);
  - `tabs` (web only): another part that shows the element in the first of its two tabs, through its own shadow root;
    the element stays a child of that part's tag, and the tabs hide the panel inside the shadow root;
  - `checkbox` (web only): a checkbox stands before the element, with the id `box`, checked as `checked` says, and a
    style rule of the page hides the element while it is checked, such as `#box:checked ~ #words { display: none }`.

  A `page` step MAY come before `render`; where the strip is already built, wait one second.
- `change`: remove that element (`remove`), set its `text` or `attributes`, set the attributes of its wrapper
  (`within`), or open or close its fold (`box` with `open`); then wait one second.
- `tab`: the reader chooses the tab `number` of the tabbed part; then wait one second.
- `press`: the reader presses the element with this `id`, once; then wait one second.
- `style` (web only): add a style sheet to the document that hides the element with this `id` (`display: none`), with no
  change on or around the element; then wait one second.
- `fade`: the element with this `id` fades `out` or `in` (`to`) by a transition of `opacity` that lasts `seconds`,
  to 0 or to 1. Do not wait.
- `wait`: wait `seconds`.
- `dialog`: close the dialog that the strip is in, and open it again as `as` says: `open` (not modal) or `modal`.
  Then wait one second.
- `read`: note now, for `readings`, the keys named in `of`.

  A `render` step with `dialog` builds the strip inside a dialog that is open, `modal` or not (`open`); on the web a
  `dialog` shown with `showModal()` or `show()`. A case whose setup a driver cannot make is reported as incomplete, naming
  the step, never as passed.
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
| `wordsHeard` | whether the element of the `page` step is still seen and still reaches assistive technology |
| `reach` | whom all the text of the element of the `page` step reaches, read from the page as it stands and never from what the part says: `both`, `seen` (a reader who sees it, not assistive technology), `heard` (the other way round) or `neither`. Only runs with a letter or a digit count; every such run must reach a reader for it to count. Text behind a modal dialog is seen and not heard; text at `opacity` 0 is heard and not seen; text in a closed section, on a tab that is not chosen, or hidden by a style is neither |
| `shownAndTold` | the expected texts that the visible words of the part contain and that assistive technology also gets from the part, outside any image |
| `leftOutTold` | the number of cells left out that assistive technology gets from the words of the part, outside any image, written as a digit or as a word, or `null` when it gets none |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then; `warned` there means up to then |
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
| draws the cells without one image | `said-beside/without-the-attribute-the-picture-stays` | `images` |
| draws the cells without one image | `said-beside/words-that-come-later` | `readings` |
| draws the cells without one image | `said-beside/nothing-there` | `images` |
| draws the cells without one image | `said-beside/an-element-with-another-id` | `images` |
| draws the cells without one image | `said-beside/words-that-are-empty` | `images` |
| draws the cells without one image | `said-beside/words-hidden-from-sight` | `images` |
| draws the cells without one image | `said-beside/words-not-displayed` | `images` |
| draws the cells without one image | `said-beside/words-inside-something-not-displayed` | `images` |
| draws the cells without one image | `said-beside/words-hidden-from-assistive-technology` | `images` |
| draws the cells without one image | `said-beside/words-inside-something-hidden-from-assistive-technology` | `images` |
| draws the cells without one image | `said-beside/words-around-the-strip` | `images` |
| draws the cells without one image | `said-beside/words-inside-the-strip` | `images` |
| draws the cells without one image | `said-beside/words-that-go` | `images` |
| draws the cells without one image | `said-beside/words-emptied` | `images` |
| draws the cells without one image | `said-beside/words-hidden-from-sight-later` | `images` |
| draws the cells without one image | `said-beside/words-hidden-from-assistive-technology-later` | `images` |
| draws the cells without one image | `said-beside/words-hidden-around-later` | `images` |
| leaves the label out of the name | `name/the-label-then-each-cell` | `nameStart` |
| leaves the label out of the name | `name/a-summary-stands-for-the-list` | `nameStart` |
| leaves the label out of the name | `text/host-text-is-never-markup` | `nameHas` |
| leaves the label out of the name | `said-beside/without-the-attribute-the-picture-stays` | `nameStart` |
| leaves the label out of the name | `said-beside/nothing-there` | `nameStart` |
| leaves the label out of the name | `said-beside/an-element-with-another-id` | `nameStart` |
| leaves the label out of the name | `said-beside/words-that-are-empty` | `nameStart` |
| leaves the label out of the name | `said-beside/words-hidden-from-sight` | `nameStart` |
| leaves the label out of the name | `said-beside/words-not-displayed` | `nameStart` |
| leaves the label out of the name | `said-beside/words-inside-something-not-displayed` | `nameStart` |
| leaves the label out of the name | `said-beside/words-hidden-from-assistive-technology` | `nameStart` |
| leaves the label out of the name | `said-beside/words-inside-something-hidden-from-assistive-technology` | `nameStart` |
| leaves the label out of the name | `said-beside/words-around-the-strip` | `nameStart` |
| leaves the label out of the name | `said-beside/words-inside-the-strip` | `nameStart` |
| leaves the label out of the name | `said-beside/words-that-go` | `nameStart` |
| leaves the label out of the name | `said-beside/words-emptied` | `nameStart` |
| leaves the label out of the name | `said-beside/words-hidden-from-sight-later` | `nameStart` |
| leaves the label out of the name | `said-beside/words-hidden-from-assistive-technology-later` | `nameStart` |
| leaves the label out of the name | `said-beside/words-hidden-around-later` | `nameStart` |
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
| does not warn the developer | `said-beside/nothing-there` | `warned` |
| does not warn the developer | `said-beside/an-element-with-another-id` | `warned` |
| does not warn the developer | `said-beside/words-that-are-empty` | `warned` |
| does not warn the developer | `said-beside/words-hidden-from-sight` | `warned` |
| does not warn the developer | `said-beside/words-not-displayed` | `warned` |
| does not warn the developer | `said-beside/words-inside-something-not-displayed` | `warned` |
| does not warn the developer | `said-beside/words-hidden-from-assistive-technology` | `warned` |
| does not warn the developer | `said-beside/words-inside-something-hidden-from-assistive-technology` | `warned` |
| does not warn the developer | `said-beside/words-around-the-strip` | `warned` |
| does not warn the developer | `said-beside/words-inside-the-strip` | `warned` |
| does not warn the developer | `said-beside/words-that-go` | `warned` |
| does not warn the developer | `said-beside/words-emptied` | `warned` |
| does not warn the developer | `said-beside/words-hidden-from-sight-later` | `warned` |
| does not warn the developer | `said-beside/words-hidden-from-assistive-technology-later` | `warned` |
| does not warn the developer | `said-beside/words-hidden-around-later` | `warned` |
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
| ignores the empty text | `said-beside/the-empty-text-is-still-told` | `shownAndTold` |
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
| ignores max-cells | `said-beside/what-the-strip-shows-is-still-told` | `leftOutSaid` `leftOutTold` |
| takes a max-cells that cannot be read as no limit | `equal/a-max-cells-of-zero-counts-as-not-given` | `places` `leftOutSaid` |
| takes a max-cells that cannot be read as no limit | `equal/a-max-cells-below-zero-counts-as-not-given` | `places` `leftOutSaid` |
| says the left-out count in the name only | `equal/shape-equal-set-by-the-page` | `leftOutSaid` |
| says the left-out count in the name only | `equal/a-max-cells-of-zero-counts-as-not-given` | `leftOutSaid` |
| says the left-out count in the name only | `equal/a-max-cells-below-zero-counts-as-not-given` | `leftOutSaid` |
| says the left-out count in the name only | `said-beside/what-the-strip-shows-is-still-told` | `leftOutSaid` `leftOutTold` |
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
| ignores said-beside | `said-beside/words-beside-hide-the-picture` | `images` `warned` |
| ignores said-beside | `said-beside/words-that-come-later` | `images` |
| ignores said-beside | `said-beside/words-that-go` | `readings` |
| ignores said-beside | `said-beside/words-emptied` | `readings` |
| ignores said-beside | `said-beside/words-hidden-from-sight-later` | `readings` |
| ignores said-beside | `said-beside/words-hidden-from-assistive-technology-later` | `readings` |
| ignores said-beside | `said-beside/words-hidden-around-later` | `readings` |
| ignores said-beside | `said-beside/what-the-strip-shows-is-still-told` | `images` |
| hides the words it was pointed at | `said-beside/words-beside-hide-the-picture` | `wordsHeard` |
| hides the picture without looking | `said-beside/words-that-come-later` | `readings` |
| hides the picture without looking | `said-beside/nothing-there` | `images` `warned` |
| hides the picture without looking | `said-beside/an-element-with-another-id` | `images` `warned` |
| hides the picture without looking | `said-beside/words-that-are-empty` | `images` `warned` |
| hides the picture without looking | `said-beside/words-hidden-from-sight` | `images` `warned` |
| hides the picture without looking | `said-beside/words-not-displayed` | `images` `warned` |
| hides the picture without looking | `said-beside/words-inside-something-not-displayed` | `images` `warned` |
| hides the picture without looking | `said-beside/words-hidden-from-assistive-technology` | `images` `warned` |
| hides the picture without looking | `said-beside/words-inside-something-hidden-from-assistive-technology` | `images` `warned` |
| hides the picture without looking | `said-beside/words-around-the-strip` | `images` `warned` |
| hides the picture without looking | `said-beside/words-inside-the-strip` | `images` `warned` |
| hides the picture without looking | `said-beside/words-that-go` | `images` `warned` |
| hides the picture without looking | `said-beside/words-emptied` | `images` `warned` |
| hides the picture without looking | `said-beside/words-hidden-from-sight-later` | `images` `warned` |
| hides the picture without looking | `said-beside/words-hidden-from-assistive-technology-later` | `images` `warned` |
| hides the picture without looking | `said-beside/words-hidden-around-later` | `images` `warned` |
| does not look again | `said-beside/words-that-come-later` | `images` |
| does not look again | `said-beside/words-that-go` | `images` `warned` |
| does not look again | `said-beside/words-emptied` | `images` `warned` |
| does not look again | `said-beside/words-hidden-from-sight-later` | `images` `warned` |
| does not look again | `said-beside/words-hidden-from-assistive-technology-later` | `images` `warned` |
| does not look again | `said-beside/words-hidden-around-later` | `images` `warned` |
| does not look whether the words are empty | `said-beside/words-that-are-empty` | `images` `warned` |
| does not look whether the words are empty | `said-beside/words-emptied` | `images` `warned` |
| does not look whether the words are hidden from assistive technology | `said-beside/words-hidden-from-assistive-technology` | `images` `warned` |
| does not look whether the words are hidden from assistive technology | `said-beside/words-inside-something-hidden-from-assistive-technology` | `images` `warned` |
| does not look whether the words are hidden from assistive technology | `said-beside/words-hidden-from-assistive-technology-later` | `images` `warned` |
| does not look whether the words are hidden from assistive technology | `said-beside/words-hidden-around-later` | `images` `warned` |
| looks at the element and not around it | `said-beside/words-inside-something-not-displayed` | `images` `warned` |
| looks at the element and not around it | `said-beside/words-inside-something-hidden-from-assistive-technology` | `images` `warned` |
| looks at the element and not around it | `said-beside/words-hidden-around-later` | `images` `warned` |
| does not look whether the words are seen | `said-beside/words-hidden-from-sight` | `images` `warned` |
| does not look whether the words are displayed | `said-beside/words-not-displayed` | `images` `warned` |
| does not look whether the words are displayed | `said-beside/words-inside-something-not-displayed` | `images` `warned` |
| does not look whether the words are displayed | `said-beside/words-hidden-from-sight-later` | `images` `warned` |
| takes an element that holds the part | `said-beside/words-around-the-strip` | `images` `warned` |
| takes an element inside the part | `said-beside/words-inside-the-strip` | `images` |
| watches only the element for changes | `said-beside/words-hidden-around-later` | `images` `warned` |
| takes an element with another id | `said-beside/an-element-with-another-id` | `images` `warned` |
| does not warn of words that are not there | `said-beside/nothing-there` | `warned` |
| does not warn of words that are not there | `said-beside/an-element-with-another-id` | `warned` |
| does not warn of words that are not there | `said-beside/words-that-are-empty` | `warned` |
| does not warn of words that are not there | `said-beside/words-hidden-from-sight` | `warned` |
| does not warn of words that are not there | `said-beside/words-not-displayed` | `warned` |
| does not warn of words that are not there | `said-beside/words-inside-something-not-displayed` | `warned` |
| does not warn of words that are not there | `said-beside/words-hidden-from-assistive-technology` | `warned` |
| does not warn of words that are not there | `said-beside/words-inside-something-hidden-from-assistive-technology` | `warned` |
| does not warn of words that are not there | `said-beside/words-around-the-strip` | `warned` |
| does not warn of words that are not there | `said-beside/words-inside-the-strip` | `warned` |
| does not warn of words that are not there | `said-beside/words-that-go` | `warned` |
| does not warn of words that are not there | `said-beside/words-emptied` | `warned` |
| does not warn of words that are not there | `said-beside/words-hidden-from-sight-later` | `warned` |
| does not warn of words that are not there | `said-beside/words-hidden-from-assistive-technology-later` | `warned` |
| does not warn of words that are not there | `said-beside/words-hidden-around-later` | `warned` |
| warns although the words are there | `said-beside/words-beside-hide-the-picture` | `warned` |
| warns without said-beside | `share/a-hidden-size-beside-a-small-whole-gives-no-warning` | `warned` |
| warns without said-beside | `said-beside/without-the-attribute-the-picture-stays` | `warned` |
| drops the name of the picture that it keeps | `said-beside/nothing-there` | `nameStart` |
| drops the name of the picture that it keeps | `said-beside/an-element-with-another-id` | `nameStart` |
| drops the name of the picture that it keeps | `said-beside/words-that-are-empty` | `nameStart` |
| drops the name of the picture that it keeps | `said-beside/words-hidden-from-sight` | `nameStart` |
| drops the name of the picture that it keeps | `said-beside/words-not-displayed` | `nameStart` |
| drops the name of the picture that it keeps | `said-beside/words-inside-something-not-displayed` | `nameStart` |
| drops the name of the picture that it keeps | `said-beside/words-hidden-from-assistive-technology` | `nameStart` |
| drops the name of the picture that it keeps | `said-beside/words-inside-something-hidden-from-assistive-technology` | `nameStart` |
| drops the name of the picture that it keeps | `said-beside/words-around-the-strip` | `nameStart` |
| drops the name of the picture that it keeps | `said-beside/words-inside-the-strip` | `nameStart` |
| drops the name of the picture that it keeps | `said-beside/words-that-go` | `nameStart` |
| drops the name of the picture that it keeps | `said-beside/words-emptied` | `nameStart` |
| drops the name of the picture that it keeps | `said-beside/words-hidden-from-sight-later` | `nameStart` |
| drops the name of the picture that it keeps | `said-beside/words-hidden-from-assistive-technology-later` | `nameStart` |
| drops the name of the picture that it keeps | `said-beside/words-hidden-around-later` | `nameStart` |
| hides the whole part under said-beside | `said-beside/what-the-strip-shows-is-still-told` | `leftOutTold` |
| hides the whole part under said-beside | `said-beside/the-empty-text-is-still-told` | `shownAndTold` |
| draws no strip under said-beside | `said-beside/words-beside-hide-the-picture` | `cellsDrawn` |
| draws no strip under said-beside | `said-beside/words-that-come-later` | `cellsDrawn` |
| draws the cells without one image | `said-beside/words-in-a-closed-fold` | `images` |
| draws the cells without one image | `said-beside/words-in-a-fold-closed-later` | `images` |
| draws the cells without one image | `said-beside/words-in-a-fold-opened-later` | `readings` |
| draws the cells without one image | `said-beside/words-hidden-until-found` | `images` |
| draws the cells without one image | `said-beside/words-under-content-visibility-hidden` | `images` |
| draws the cells without one image | `said-beside/words-that-fade-out` | `images` |
| draws the cells without one image | `said-beside/words-that-fade-in` | `readings` |
| draws the cells without one image | `said-beside/words-with-a-piece-hidden-from-at` | `images` |
| draws the cells without one image | `said-beside/words-with-a-piece-made-invisible` | `images` |
| draws the cells without one image | `said-beside/words-with-a-bare-number-hidden` | `images` |
| draws the cells without one image | `said-beside/words-with-a-number-written-twice` | `images` |
| draws the cells without one image | `said-beside/words-on-a-tab-that-is-left` | `images` |
| draws the cells without one image | `said-beside/words-hidden-by-a-checked-box` | `images` |
| draws the cells without one image | `said-beside/words-shown-by-an-unchecked-box` | `readings` |
| draws the cells without one image | `said-beside/words-hidden-by-a-later-style-sheet` | `images` |
| draws the cells without one image | `said-beside/words-behind-a-modal-dialog` | `images` |
| draws the cells without one image | `said-beside/words-behind-a-dialog-made-modal` | `images` |
| draws the cells without one image | `said-beside/words-after-the-modal-dialog-is-closed` | `readings` |
| does not warn the developer | `said-beside/words-in-a-closed-fold` | `warned` |
| does not warn the developer | `said-beside/words-hidden-until-found` | `warned` |
| does not warn the developer | `said-beside/words-under-content-visibility-hidden` | `warned` |
| does not warn the developer | `said-beside/words-with-a-piece-hidden-from-at` | `warned` |
| does not warn the developer | `said-beside/words-with-a-piece-made-invisible` | `warned` |
| does not warn the developer | `said-beside/words-with-a-bare-number-hidden` | `warned` |
| does not warn the developer | `said-beside/words-with-a-number-written-twice` | `warned` |
| does not warn the developer | `said-beside/words-behind-a-modal-dialog` | `warned` |
| ignores said-beside | `said-beside/words-in-a-fold-closed-later` | `readings` |
| ignores said-beside | `said-beside/words-in-a-fold-opened-later` | `images` |
| ignores said-beside | `said-beside/words-under-content-visibility-auto` | `images` `warned` |
| ignores said-beside | `said-beside/words-that-fade-out` | `readings` |
| ignores said-beside | `said-beside/words-that-fade-in` | `images` |
| ignores said-beside | `said-beside/words-with-hidden-signs-alone` | `images` `warned` |
| ignores said-beside | `said-beside/words-on-a-tab-that-is-left` | `readings` |
| ignores said-beside | `said-beside/words-hidden-by-a-checked-box` | `readings` |
| ignores said-beside | `said-beside/words-shown-by-an-unchecked-box` | `images` |
| ignores said-beside | `said-beside/words-hidden-by-a-later-style-sheet` | `readings` |
| ignores said-beside | `said-beside/words-behind-a-dialog-made-modal` | `readings` |
| ignores said-beside | `said-beside/words-after-the-modal-dialog-is-closed` | `images` |
| ignores said-beside | `said-beside/words-and-part-in-one-modal-dialog` | `images` `warned` |
| hides the words it was pointed at | `said-beside/words-in-a-fold-closed-later` | `readings` |
| hides the words it was pointed at | `said-beside/words-in-a-fold-opened-later` | `reach` |
| hides the words it was pointed at | `said-beside/words-under-content-visibility-auto` | `reach` |
| hides the words it was pointed at | `said-beside/words-that-fade-out` | `readings` `reach` |
| hides the words it was pointed at | `said-beside/words-that-fade-in` | `readings` `reach` |
| hides the words it was pointed at | `said-beside/words-with-hidden-signs-alone` | `reach` |
| hides the words it was pointed at | `said-beside/words-on-a-tab-that-is-left` | `readings` |
| hides the words it was pointed at | `said-beside/words-hidden-by-a-checked-box` | `readings` |
| hides the words it was pointed at | `said-beside/words-shown-by-an-unchecked-box` | `reach` |
| hides the words it was pointed at | `said-beside/words-hidden-by-a-later-style-sheet` | `readings` |
| hides the words it was pointed at | `said-beside/words-behind-a-dialog-made-modal` | `readings` |
| hides the words it was pointed at | `said-beside/words-after-the-modal-dialog-is-closed` | `reach` |
| hides the words it was pointed at | `said-beside/words-and-part-in-one-modal-dialog` | `reach` |
| hides the picture without looking | `said-beside/words-in-a-closed-fold` | `images` `warned` |
| hides the picture without looking | `said-beside/words-in-a-fold-closed-later` | `images` |
| hides the picture without looking | `said-beside/words-in-a-fold-opened-later` | `readings` |
| hides the picture without looking | `said-beside/words-hidden-until-found` | `images` `warned` |
| hides the picture without looking | `said-beside/words-under-content-visibility-hidden` | `images` `warned` |
| hides the picture without looking | `said-beside/words-that-fade-out` | `images` |
| hides the picture without looking | `said-beside/words-that-fade-in` | `readings` |
| hides the picture without looking | `said-beside/words-with-a-piece-hidden-from-at` | `images` `warned` |
| hides the picture without looking | `said-beside/words-with-a-piece-made-invisible` | `images` `warned` |
| hides the picture without looking | `said-beside/words-with-a-bare-number-hidden` | `images` `warned` |
| hides the picture without looking | `said-beside/words-with-a-number-written-twice` | `images` `warned` |
| hides the picture without looking | `said-beside/words-on-a-tab-that-is-left` | `images` |
| hides the picture without looking | `said-beside/words-hidden-by-a-checked-box` | `images` |
| hides the picture without looking | `said-beside/words-shown-by-an-unchecked-box` | `readings` |
| hides the picture without looking | `said-beside/words-hidden-by-a-later-style-sheet` | `images` |
| hides the picture without looking | `said-beside/words-behind-a-modal-dialog` | `images` `warned` |
| hides the picture without looking | `said-beside/words-behind-a-dialog-made-modal` | `images` |
| hides the picture without looking | `said-beside/words-after-the-modal-dialog-is-closed` | `readings` |
| does not look again | `said-beside/words-in-a-fold-closed-later` | `images` |
| does not look again | `said-beside/words-in-a-fold-opened-later` | `images` |
| does not look again | `said-beside/words-that-fade-out` | `images` |
| does not look again | `said-beside/words-that-fade-in` | `images` |
| does not look again | `said-beside/words-on-a-tab-that-is-left` | `images` |
| does not look again | `said-beside/words-hidden-by-a-checked-box` | `images` |
| does not look again | `said-beside/words-shown-by-an-unchecked-box` | `images` |
| does not look again | `said-beside/words-hidden-by-a-later-style-sheet` | `images` |
| does not look again | `said-beside/words-behind-a-dialog-made-modal` | `images` |
| does not look again | `said-beside/words-after-the-modal-dialog-is-closed` | `images` |
| does not look whether the words are hidden from assistive technology | `said-beside/words-with-a-piece-hidden-from-at` | `images` `warned` |
| does not look whether the words are hidden from assistive technology | `said-beside/words-with-a-bare-number-hidden` | `images` `warned` |
| looks at the element and not around it | `said-beside/words-in-a-closed-fold` | `images` `warned` |
| looks at the element and not around it | `said-beside/words-in-a-fold-closed-later` | `images` |
| looks at the element and not around it | `said-beside/words-in-a-fold-opened-later` | `readings` |
| looks at the element and not around it | `said-beside/words-under-content-visibility-hidden` | `images` `warned` |
| does not look whether the words are seen | `said-beside/words-that-fade-out` | `images` |
| does not look whether the words are seen | `said-beside/words-that-fade-in` | `readings` |
| does not look whether the words are displayed | `said-beside/words-hidden-by-a-checked-box` | `images` |
| does not look whether the words are displayed | `said-beside/words-shown-by-an-unchecked-box` | `readings` |
| does not look whether the words are displayed | `said-beside/words-hidden-by-a-later-style-sheet` | `images` |
| watches only the element for changes | `said-beside/words-in-a-fold-closed-later` | `images` |
| watches only the element for changes | `said-beside/words-in-a-fold-opened-later` | `images` |
| watches only the element for changes | `said-beside/words-on-a-tab-that-is-left` | `images` |
| watches only the element for changes | `said-beside/words-hidden-by-a-checked-box` | `images` |
| watches only the element for changes | `said-beside/words-shown-by-an-unchecked-box` | `images` |
| watches only the element for changes | `said-beside/words-hidden-by-a-later-style-sheet` | `images` |
| watches only the element for changes | `said-beside/words-behind-a-dialog-made-modal` | `images` |
| watches only the element for changes | `said-beside/words-after-the-modal-dialog-is-closed` | `images` |
| does not warn of words that are not there | `said-beside/words-in-a-closed-fold` | `warned` |
| does not warn of words that are not there | `said-beside/words-hidden-until-found` | `warned` |
| does not warn of words that are not there | `said-beside/words-under-content-visibility-hidden` | `warned` |
| does not warn of words that are not there | `said-beside/words-with-a-piece-hidden-from-at` | `warned` |
| does not warn of words that are not there | `said-beside/words-with-a-piece-made-invisible` | `warned` |
| does not warn of words that are not there | `said-beside/words-with-a-bare-number-hidden` | `warned` |
| does not warn of words that are not there | `said-beside/words-with-a-number-written-twice` | `warned` |
| does not warn of words that are not there | `said-beside/words-behind-a-modal-dialog` | `warned` |
| warns although the words are there | `said-beside/words-under-content-visibility-auto` | `warned` |
| warns although the words are there | `said-beside/words-with-hidden-signs-alone` | `warned` |
| warns although the words are there | `said-beside/words-and-part-in-one-modal-dialog` | `warned` |
| does not look into a closed fold | `said-beside/words-in-a-closed-fold` | `images` `warned` |
| does not look into a closed fold | `said-beside/words-in-a-fold-closed-later` | `images` |
| does not look into a closed fold | `said-beside/words-in-a-fold-opened-later` | `readings` |
| takes words that are hidden until found | `said-beside/words-hidden-until-found` | `images` `warned` |
| does not look at content-visibility | `said-beside/words-under-content-visibility-hidden` | `images` `warned` |
| takes content-visibility auto as hidden | `said-beside/words-under-content-visibility-auto` | `images` `warned` |
| does not look whether the words are faded out | `said-beside/words-that-fade-out` | `images` |
| does not look whether the words are faded out | `said-beside/words-that-fade-in` | `readings` |
| takes a fading element as gone at once | `said-beside/words-that-fade-out` | `readings` |
| does not look at the end of a transition | `said-beside/words-that-fade-out` | `images` |
| does not look at the end of a transition | `said-beside/words-that-fade-in` | `images` |
| looks at the words as a whole and not at what is in them | `said-beside/words-with-a-piece-hidden-from-at` | `images` `warned` |
| looks at the words as a whole and not at what is in them | `said-beside/words-with-a-piece-made-invisible` | `images` `warned` |
| looks at the words as a whole and not at what is in them | `said-beside/words-with-a-bare-number-hidden` | `images` `warned` |
| looks at the words as a whole and not at what is in them | `said-beside/words-with-a-number-written-twice` | `images` `warned` |
| needs the signs too | `said-beside/words-with-hidden-signs-alone` | `images` `warned` |
| takes only what has a letter as words | `said-beside/words-with-a-bare-number-hidden` | `images` `warned` |
| takes only what has a digit as words | `said-beside/words-with-a-piece-hidden-from-at` | `images` `warned` |
| takes only what has a digit as words | `said-beside/words-with-a-piece-made-invisible` | `images` `warned` |
| takes either reader for both | `said-beside/words-hidden-from-sight` | `images` `warned` |
| takes either reader for both | `said-beside/words-hidden-from-assistive-technology` | `images` `warned` |
| takes either reader for both | `said-beside/words-inside-something-hidden-from-assistive-technology` | `images` `warned` |
| takes either reader for both | `said-beside/words-hidden-from-assistive-technology-later` | `images` `warned` |
| takes either reader for both | `said-beside/words-hidden-around-later` | `images` `warned` |
| takes either reader for both | `said-beside/words-that-fade-out` | `images` |
| takes either reader for both | `said-beside/words-that-fade-in` | `readings` |
| takes either reader for both | `said-beside/words-with-a-piece-hidden-from-at` | `images` `warned` |
| takes either reader for both | `said-beside/words-with-a-bare-number-hidden` | `images` `warned` |
| takes either reader for both | `said-beside/words-with-a-number-written-twice` | `images` `warned` |
| takes either reader for both | `said-beside/words-behind-a-modal-dialog` | `images` `warned` |
| takes either reader for both | `said-beside/words-behind-a-dialog-made-modal` | `images` |
| takes either reader for both | `said-beside/words-after-the-modal-dialog-is-closed` | `readings` |
| does not look whether a piece is visible | `said-beside/words-with-a-piece-made-invisible` | `images` `warned` |
| misses another tab in a shadow root | `said-beside/words-on-a-tab-that-is-left` | `images` |
| misses a box that is checked | `said-beside/words-hidden-by-a-checked-box` | `images` |
| misses a box that is checked | `said-beside/words-shown-by-an-unchecked-box` | `images` |
| misses a style sheet added later | `said-beside/words-hidden-by-a-later-style-sheet` | `images` |
| does not look behind a modal dialog | `said-beside/words-behind-a-modal-dialog` | `images` `warned` |
| does not look behind a modal dialog | `said-beside/words-behind-a-dialog-made-modal` | `images` |
| does not look behind a modal dialog | `said-beside/words-after-the-modal-dialog-is-closed` | `readings` |
| takes any open dialog as modal | `said-beside/words-behind-a-dialog-made-modal` | `readings` |
| takes any open dialog as modal | `said-beside/words-after-the-modal-dialog-is-closed` | `images` |
| takes the words in its own dialog as behind it | `said-beside/words-and-part-in-one-modal-dialog` | `images` `warned` |
| does not look again when a dialog changes | `said-beside/words-behind-a-dialog-made-modal` | `images` |
| does not look again when a dialog changes | `said-beside/words-after-the-modal-dialog-is-closed` | `images` |
| never goes silent again | `said-beside/words-that-come-later` | `images` |
| never goes silent again | `said-beside/words-in-a-fold-opened-later` | `images` |
| never goes silent again | `said-beside/words-that-fade-in` | `images` |
| never goes silent again | `said-beside/words-shown-by-an-unchecked-box` | `images` |
| never goes silent again | `said-beside/words-after-the-modal-dialog-is-closed` | `images` |
| forces the words it was pointed at to be shown | `said-beside/words-that-are-empty` | `images` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-hidden-from-sight` | `images` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-not-displayed` | `images` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-inside-something-not-displayed` | `images` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-hidden-from-assistive-technology` | `images` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-inside-something-hidden-from-assistive-technology` | `images` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-around-the-strip` | `images` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-inside-the-strip` | `images` |
| forces the words it was pointed at to be shown | `said-beside/words-emptied` | `images` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-hidden-from-sight-later` | `images` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-hidden-from-assistive-technology-later` | `images` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-hidden-around-later` | `images` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-in-a-closed-fold` | `images` `reach` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-in-a-fold-closed-later` | `images` `reach` |
| forces the words it was pointed at to be shown | `said-beside/words-in-a-fold-opened-later` | `readings` |
| forces the words it was pointed at to be shown | `said-beside/words-hidden-until-found` | `images` `reach` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-under-content-visibility-hidden` | `images` `reach` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-that-fade-out` | `images` `reach` |
| forces the words it was pointed at to be shown | `said-beside/words-that-fade-in` | `readings` |
| forces the words it was pointed at to be shown | `said-beside/words-with-a-piece-hidden-from-at` | `images` `reach` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-with-a-piece-made-invisible` | `images` `reach` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-with-a-bare-number-hidden` | `images` `reach` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-with-a-number-written-twice` | `images` `reach` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-on-a-tab-that-is-left` | `images` `reach` |
| forces the words it was pointed at to be shown | `said-beside/words-hidden-by-a-checked-box` | `images` `reach` |
| forces the words it was pointed at to be shown | `said-beside/words-shown-by-an-unchecked-box` | `readings` |
| forces the words it was pointed at to be shown | `said-beside/words-hidden-by-a-later-style-sheet` | `images` `reach` |
| forces the words it was pointed at to be shown | `said-beside/words-behind-a-modal-dialog` | `images` `reach` `warned` |
| forces the words it was pointed at to be shown | `said-beside/words-behind-a-dialog-made-modal` | `images` `reach` |
| forces the words it was pointed at to be shown | `said-beside/words-after-the-modal-dialog-is-closed` | `readings` |
| takes equal cells together across other cells | `said-beside/nothing-there` | `nameItems` |
| takes equal cells together across other cells | `said-beside/an-element-with-another-id` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-that-are-empty` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-hidden-from-sight` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-not-displayed` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-inside-something-not-displayed` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-hidden-from-assistive-technology` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-inside-something-hidden-from-assistive-technology` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-around-the-strip` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-inside-the-strip` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-that-go` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-emptied` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-hidden-from-sight-later` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-hidden-from-assistive-technology-later` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-hidden-around-later` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-in-a-closed-fold` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-in-a-fold-closed-later` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-hidden-until-found` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-under-content-visibility-hidden` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-that-fade-out` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-with-a-piece-hidden-from-at` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-with-a-piece-made-invisible` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-with-a-bare-number-hidden` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-with-a-number-written-twice` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-on-a-tab-that-is-left` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-hidden-by-a-checked-box` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-hidden-by-a-later-style-sheet` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-behind-a-modal-dialog` | `nameItems` |
| takes equal cells together across other cells | `said-beside/words-behind-a-dialog-made-modal` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/nothing-there` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/an-element-with-another-id` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-that-are-empty` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-hidden-from-sight` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-not-displayed` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-inside-something-not-displayed` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-hidden-from-assistive-technology` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-inside-something-hidden-from-assistive-technology` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-around-the-strip` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-inside-the-strip` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-that-go` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-emptied` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-hidden-from-sight-later` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-hidden-from-assistive-technology-later` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-hidden-around-later` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-in-a-closed-fold` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-in-a-fold-closed-later` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-hidden-until-found` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-under-content-visibility-hidden` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-that-fade-out` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-with-a-piece-hidden-from-at` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-with-a-piece-made-invisible` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-with-a-bare-number-hidden` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-with-a-number-written-twice` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-on-a-tab-that-is-left` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-hidden-by-a-checked-box` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-hidden-by-a-later-style-sheet` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-behind-a-modal-dialog` | `nameItems` |
| keeps only the label in the name of the picture that it keeps | `said-beside/words-behind-a-dialog-made-modal` | `nameItems` |
| hides the count that it shows under said-beside | `said-beside/what-the-strip-shows-is-still-told` | `leftOutTold` |

The case names are short for `record-strip/<name>`.

## Not graded

Whether the words for a missing or unreadable value and for cells left out mean the right thing: a person reads them.
For `said-beside`: whether the words of the element say all that the strip says (the page's duty), an element in a
shadow root other than the strip's, ways to hide that no case uses, a change of width or zoom, and how soon within the
one second a strip is right.
Each rule below says what has no case.

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags and the other steps and keys to what they say above. A
runner drives each case of the suite and judges it. A JavaScript implementation imports `recordStripSuite` from
`@webeverything/conformance-vectors`. Widths, lines, looks, shades, focus and redraws need a real browser; elsewhere
report those cases as incomplete.

## Rules and cases

| Rule | Cases | Not graded |
|---|---|---|
| RP-1 | `name/*`, `share/more-cells-than-the-place-can-hold`, `said-beside/*` | that a page with more groups gives `summary` |
| MT-12 | `said-beside/words-beside-hide-the-picture`, `said-beside/words-inside-the-strip`, `said-beside/words-around-the-strip` | what the words say, which is the page's duty |
| MT-13 | `said-beside/*` | an element in another document or shadow root; a change of width or zoom; ways to hide that no case uses |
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
