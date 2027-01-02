# Plain parts: how to grade an implementation

Suites: `badge.vectors.ts`, `card.vectors.ts`, `progress.vectors.ts`, `meter.vectors.ts`, `disclosure.vectors.ts`.
The words come from the block pages. A vector asks only for what a reader or a page can observe, and for the
`data-piece` and `data-missing` names that the pages give. It never asks for class names or a markup shape.

Not graded: what a host has to do. Where no rule makes the part draw the reading in words, the host has them
beside the part (PG-3). The vectors build one part alone, so they say nothing about those words. The same holds
for PG-6, MT-6 and the page duties of the rules for plain parts. Also not graded: whether a meter's `limit-text` names
the effect and the limit (MT-7). Also, for a meter's limit:

- whether the words that `said-beside` names are the right ones (MT-12, the page's duty);
- a second bar that is no meter, another colour of the empty part, the colour where the value equals the limit, and
  dark colours;
- the width of the line;
- ways to hide that no case uses, a change of width or zoom, and an element in another document or shadow root than
  the part's (no case can name it by id);
- how soon within the one second a part is right;
- marks on the bar that are not the piece `limit`, such as a tick;
- in a right-to-left page anything but where the line and the fill stand, and the warning to the developer.

## Steps

- `render`: build one part (`part` names it where one suite covers two, as `card` and `section-card`) with
  `attributes` (attribute name to text), and as content `text` or `children` (a list of `{ element, text }`, or
  `{ text }` alone). Set everything before the element is connected. Build it the way a host would (the tag, or a
  factory), and wait until it is drawn. The page's language is `en`, so that numbers are written with the digits 0 to 9; a part
  that writes them otherwise in another language is not at fault. Several `render` steps build several parts in the same tree, in order.
  In a meter's limit cases and in the cases of the filled part (`meter/fill/`, `progress/fill/`), `barWidth` is the
  width that the driver gives the part's bar, in CSS pixels, with no other styles of its own. `direction`, when given,
  is the direction of the page's text. With `dialog`, the part is built inside a dialog that is open, `modal` or not
  (`open`); on the web a `dialog` shown with `showModal()` or `show()`. With `scheme: 'dark'`, the page is dark and
  sets no colours of its own (on the web `color-scheme: dark` on the root element). A step with
  `forcedColors: true` is drawn and read with forced colours on; a runner that cannot do that reports the vector as
  not run. Draw at 4 or more device pixels per CSS pixel to read `limitPast` and `limitContrast`.
- `page`: put an element of the page beside the parts, in the same tree, with this `id`, `text` and `attributes`; with
  `within`, inside a wrapper that has those attributes (an empty `within` still makes the wrapper). It is not part of
  any part. With `around`, the element instead holds the parts, beside its own text. The element is a block of text (on
  the web a `div`). Where it has `runs` instead of `text`, its text is these runs one after another with nothing added,
  each in an inline element of its own (on the web a `span`) with the run's `attributes`. With `dialog`, it stands in
  the same dialog as the parts. With `box`, it is put into one of these:
  - `fold`: a section that the reader can open and close, under a heading of other words, open or not as `open` says
    (on the web `details` with a `summary`);
  - `tabs` (web only): another part that shows the element in the first of its two tabs, through its own shadow root;
    the element stays a child of that part's tag, and the tabs hide the panel inside the shadow root;
  - `checkbox` (web only): a checkbox stands before the element, with the id `box`, checked as `checked` says, and a
    style rule of the page hides the element while it is checked, such as `#box:checked ~ #words { display: none }`.

  Where parts are already built, then wait one second, as after `change`.
- `change`: remove that element (`remove`), set its `text` or `attributes`, set the attributes of its wrapper
  (`within`), or open or close its fold (`box` with `open`); then wait one second.
- `tab`: the reader chooses the tab `number` of the tabbed part; then wait one second.
- `press`: the reader presses the element with this `id`, once; then wait one second.
- `style` (web only): add a style sheet to the document that hides the element with this `id` (`display: none`), with no
  change on or around the element; then wait one second.
- `fade`: the element with this `id` fades `out` or `in` (`to`) by a transition of `opacity` that lasts `seconds`,
  to 0 or to 1. Do not wait.
- `wait`: wait `seconds`.
- `dialog`: close the dialog that the parts are in, and open it again as `as` says: `open` (not modal) or `modal`.
  Then wait one second.
- `read`: note now, for `readings`, the keys named in `of`.

  A case whose setup a driver cannot make is reported as incomplete, naming the step, never as passed.
- A child MAY have `id` (only how a case and a driver name it).
- For a disclosure, a child MAY also have `slot` (on the web the attribute `slot`), `name` (a picture with no text in it, with this name for assistive technology) and `decoration` (the page marks it
  as decoration, on the web with `aria-hidden="true"` on that element).
- `set`: the page sets `attributes` (`null` takes one away) or `properties` on the tag of the last part built, or of the
  part `at`, counted from 0 in the order of building; with `piece`, on that piece of the part instead of on the tag.
- `reword`: the page sets the text of its element `element` to `words`. `take-out`: it takes that element out of the
  document. `give`: it adds the element described in `element` to the tag as its last child.
  After each of these steps wait until the part has drawn again.
- `activate`: act on the control of the last part built. `with` is `click`, `Enter` or `Space`.
- `key`: the reader presses the key `key` once, wherever the focus is; then wait until the part has drawn again.
  `Tab` moves the focus on to the next thing that takes it. Before the first such step nothing has the focus, and
  reading starts at the start of the page.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, and the judge compares that
value with the expected one (`exact`, or `deep-equal` for the heading and the lists). The driver gets the vector, so it knows which entries,
role or texts to look for. It returns one of them only after reading the part, and for every other key it returns what it read, never a value from `expect`. Prove the driver before its results are used: for each key, one sample that breaks that key MUST fail. Every key is read on the last part built. "The part" is the element that was built
and all that is in it. For a key that was not asked for, or before a part is built, the driver returns nothing.

**Lists.** The driver returns the expected entries that hold, in the expected list's order.

| Key | An entry holds when |
|---|---|
| `text` | the visible text of the part contains it |
| `textInOrder` | the visible text contains it after the entry before (stop at the first that does not) |
| `noText` | the visible text does not contain it |
| `nameHas` | the accessible name contains it |
| `nameInOrder` | the accessible name contains it after the entry before (stop at the first that does not) |
| `nameLacks` | the accessible name does not contain it |
| `valueTextHas` | the text that assistive technology gets for the value contains it |
| `pieces` | the part has a piece of this `data-piece` name; for the piece named after the part itself (`badge`, `card` and so on), only when the outermost element that the part draws carries it |
| `pieceWords` | that piece has visible text |
| `hiddenFromAt` | that piece is hidden from assistive technology |
| `noElement` | the part contains no element of this tag name |
| `exposedToAt` | the part has that piece and it is not hidden from assistive technology |
| `valueTextLacks` | the text that assistive technology gets for the value does not contain it |
| `descriptionLacks` | the accessible description of the element with the role does not contain it |
| `saidOnce` | assistive technology gets it exactly once from the part, counting text in reading order, names, value texts and descriptions. Where an element is named by the part's `label`, and that label stands as text inside it, the name and that text count once. This holds for the label only: the limit's sentence (MT-11) or the reading in a name and in text counts twice. A name on an element that takes none, such as a plain `div` or `span`, does not count |
| `nextAfterMeter` | the first thing read after the meter, in reading order, contains it |
| `notSaid` | assistive technology gets it nowhere from the part: not as text, and not in a name, value text or description |
| `elementsKept` | the page's element with this `id` is seen in the part and is the very one that the driver built, not a copy or a rebuilt one, and unchanged by the part (the entry is the `id`) |
| `piecesInOrder` | the part has that piece, and it comes in reading order after the entry before (stop at the first that does not) |
| `noPieces` | the part has no piece of this `data-piece` name |

Words that are hidden from sight only are not visible text. They can still be part of the accessible name.

**Two lists of their own.** `expandedEach` returns, for every part built and in order, whether it is open.
`missingWords` returns the given texts when the piece with `data-missing` says something in words other than
them, and an empty list when it does not. The piece need not show the given texts: for a part that says only that the
value is not readable, the driver returns them too.

**Single values.**

| Key | The driver returns |
|---|---|
| `role` | the expected role when an element of the part has it (given or implicit), else `null` |
| `noRole` | the expected role when no element of the part has it, else `null` |
| `anyRole` | the first role in the part, given or implicit, other than `generic`, `none` and `presentation`; `null`: none |
| `name` | the accessible name of the element with the role (of the control for a disclosure) |
| `named` | whether that name is not empty |
| `controlWords` | whether the control of a disclosure shows words that can be seen |
| `valueNow`, `valueMax` | the value and the maximum reported to assistive technology; `null`: none |
| `noNativeValue` | whether the native bar has no `value` attribute |
| `valueText` | the text that assistive technology gets for the value |
| `partWords` | whether the visible text says something besides the `label` given to the part |
| `contentText` | the visible text of the part outside its control, without spaces at the ends |
| `drawn` | whether anything of the part is seen |
| `heading` | `{ level, text }` of the first heading in the part, or `null` |
| `noHeading` | whether the part has no heading |
| `noTooltip` | whether neither the part's own tag nor any element in it has a `title` attribute |
| `expanded` | whether the content is open |
| `expandedState` | what assistive technology gets as expanded, for the control of a disclosure or the native element of a button: `true` or `false`; `null`: nothing |
| `openSaid` | two values: whether the tag has the attribute `open`, and what its property `open` gives |
| `warned` | whether the developer was given a warning about this part |
| `focused` | `control` when the focus is on the control, else `null` |
| `tone` | the `data-tone` of the outermost piece |
| `missing` | the `data-missing` of the piece that carries one, or `null` |
| `meters` | how many elements of the part have the role `meter` or `progressbar` |
| `limitLines` | how many pieces `limit` the part draws |
| `wordsHeard` | whether the element of the `page` step is still seen and still reaches assistive technology |
| `reach` | whom all the text of the element of the `page` step reaches, read from the page as it stands and never from what the part says: `both`, `seen` (a reader who sees it, not assistive technology), `heard` (the other way round) or `neither`. Only runs with a letter or a digit count; every such run must reach a reader for it to count. Text behind a modal dialog is seen and not heard; text at `opacity` 0 is heard and not seen; text in a closed section, on a tab that is not chosen, or hidden by a style is neither |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |
| `emptyUnlikeFull` | whether the bar built with `value` 0 and the same bar built with `value` at `max`, both 300 CSS pixels wide on the same page, have colours in the middle of the bar with a contrast of 3:1 or more. Read drawn pixels |
| `metersHeard` | how many of the elements that `meters` counts reach assistive technology |
| `limitAt` | where the middle of the line (piece `limit`) stands across the bar, from 0 at the end where the fill starts to 1; `null`: no line is seen. Where the fill shows no side (see `fillSide`), 0 is at the end where reading starts. A place within 1 CSS pixel of the expected one, on the drawn bar, is returned as that one; so is a line at 0 or 1 that is moved inwards by half its width. The distance is rounded to a hundredth of a pixel before it is compared, as a browser's measures are not exact |
| `limitPast` | whether the line reaches past what is drawn of the bar, above and below, by 1.75 CSS pixels or more. MT-9 asks 2; the quarter pixel is for rounding of the measurement |
| `limitPastSides` | the sides, of `above` and `below`, in this order, on which the line reaches past what is drawn of the bar by 1.75 CSS pixels or more |
| `limitContrast` | whether, left and right of the line at the middle of the bar, and past the bar, the line or its edge has a contrast of 3:1 or more against the colour next to it. Read drawn pixels, not the edge pixels that smoothing mixes |
| `limitSilent` | whether the line has no role, name or text of its own |
| `sameFill` | whether the filled part of the bar has the same colour in the last part as in the first; `null` where either of the two, built with `value` at half of `max`, shows one colour along the middle of its bar, so that there is no colour of a filled part to read |
| `noNativeZones` | whether the native bar has no `low`, `high` or `optimum` attribute |
| `filled` | how long the stretch of the bar is that is drawn in the colour of the filled part, along the middle of the bar (on a ring or gauge, along the arc): `none` for 0.25 CSS pixels or less, `seen` for 1.75 or more, else `thin`. The driver reads the colour of the filled part and of the empty part from the same part built with `value` at half of `max`, 300 CSS pixels wide. Draw at 4 or more device pixels per CSS pixel. Where the middle of the half-full bar shows one colour only, there is no colour of a filled part: `filled` is `null`, and that one colour counts as the colour of the empty part |
| `unfilled` | the same for the stretch that is drawn in the colour of the empty part |
| `fillSide` | the side of the bar, `left` or `right`, where the filled stretch starts; `null` where there is no edge between the two colours to read it from: `filled` is `null` or `none`, or `unfilled` is `none` |

A `null` from `filled`, `fillSide` or `sameFill` is what was read, not a key that the driver could not read: a case that
expects a value there fails.

**The browser's own look.** Where the part leaves the bar to the browser's native look, `filled`, `unfilled` and
`fillSide` and `emptyUnlikeFull` are not graded, since PG-7 holds only for a bar that the part draws or styles; the case is reported as
incomplete with those keys named. `valueNow` and `valueText` are graded as always. A driver that cannot read drawn
pixels reports these keys the same way, never as passed.

**Not graded.** Whether the part's own words mean the right thing (`partWords`, `missingWords`, `pieceWords`): they depend
on the page's language, so a person has to read them. A result of these suites does not say that they were read.

Ask for the role of each element by itself. A query on an element that the accessibility tree ignores can return
nothing, although an element inside it has a role.

A runner with a simulated DOM MAY not be able to see a role set through `ElementInternals`, or the native
behaviour of `details`. Grade those vectors in a real browser and report them as not run elsewhere. The same holds
for `limitAt`, `limitPast`, `limitPastSides`, `limitContrast` and `sameFill`, which need drawn pixels.

## On another platform

The keys below are read from the web's tags, attributes, roles and `data-` names. **Only the web can grade them:**
`role`, `noRole`, `anyRole`, `noElement`, `noNativeValue`, `noTooltip`, `pieces`, `pieceWords`, `hiddenFromAt`,
`tone`, `missing`, `missingWords`, `exposedToAt`, `openSaid`, `elementsKept`, `noNativeZones`, `meters`, `metersHeard`, `limitSilent` and
`piecesInOrder`, `noPieces`, `limitLines`, `noRoles`.

A driver on another platform grades the other keys from what its reader gets and maps `attributes` to the inputs
of its own part. Where a key speaks of "the element with the role", it means the element that a screen reader
stops on for the part.

Some things a platform may not have:

- A key that it does not report is not graded either, for example `valueNow` where a value is only text, or
  `heading` where a heading has no level.
- A vector with an `Enter`, `Space` or `key` step needs a keyboard, and `focused` needs a focus. Without them such a
  vector MAY be reported as not run.

The runner takes the keys that are not graded out of `observeVia` and `expect` before it judges, and reports them.
A result with keys not graded does not say that the part passes the vector. A vector with no key left is not graded.
On another platform these are at least `card/heading/no-tooltip`, `disclosure/count/unreadable`,
`disclosure/count/negative`, `disclosure/count/fraction`, `disclosure/count/with-a-unit`, `disclosure/empty/says-so` and
`disclosure/empty/spaces-say-so`; a person checks what the disclosure ones ask. The rules on the block pages still hold for
what is not graded.

## Faulty samples for a disclosure's summary and later changes

Each sample MUST fail the keys of its line, in every case of its line. The cases are those under `disclosure/`.

| Faulty sample | Cases | Keys |
|---|---|---|
| shows the summary text beside the element | `summary/element-instead-of-the-text` `later/element-given` | `noText` `nameLacks` |
| puts a copy of the element into the summary | `summary/element-instead-of-the-text` `later/element-given` | `elementsKept` |
| warns about every element | `summary/element-instead-of-the-text` `summary/a-drawing-with-a-name` | `warned` |
| puts the count before the element | `summary/element-instead-of-the-text` `summary/two-in-their-order` | `textInOrder` `nameInOrder` |
| shows only the first element | `summary/two-in-their-order` | `textInOrder` `nameInOrder` |
| copies only the words of the element | `summary/a-heading-stays-one` | `heading` |
| hides a drawing from assistive technology | `summary/a-drawing-with-a-name` | `nameHas` |
| leaves the control without a name | `name/no-summary-still-named` `summary/nothing-to-say` `summary/a-decoration-alone-says-nothing` | `named` `controlWords` |
| names an empty summary for assistive technology only | `name/no-summary-still-named` `summary/nothing-to-say` `summary/a-decoration-alone-says-nothing` | `controlWords` |
| needs no words beside a decoration in the summary | `summary/a-decoration-alone-says-nothing` | `controlWords` `warned` |
| says nothing to the developer | `summary/nothing-to-say` `summary/a-decoration-alone-says-nothing` `summary/a-button-in-it-warns` | `warned` |
| takes the element in the summary for content | `summary/is-no-content` | `pieces` `pieceWords` |
| names the control once and never again | `later/words-of-the-element` `later/element-taken-out` `later/name-and-count-while-open` | `nameInOrder` `nameLacks` |
| leaves the summary empty when the element is gone | `later/element-taken-out` | `textInOrder` `nameInOrder` |
| puts an element that comes later into the content | `later/element-given` | `textInOrder` `noText` `nameLacks` |
| changes the control's accessible name and not its words | `later/words-of-the-element` | `textInOrder` |
| empties the content at a change | `later/name-and-count-while-open` | `contentText` |
| draws itself anew at a change | `later/name-and-count-while-open` | `expanded` `focused` |
| keeps the old shown number | `later/name-and-count-while-open` | `nameLacks` |
| puts the two numbers side by side when none is shown | `count/shown-none` | `nameHas` `nameLacks` |
| puts another word than `of` between the shown number and the count | `count/shown-of` `count/shown-none` | `nameHas` |
| does not look at a later count | `later/count-turns-unreadable` | `missing` `missingWords` |
| reads the attribute open only at the start | `later/open-attribute-set` `later/open-attribute-taken-away` | `expanded` `openSaid` |
| has no property open | `later/open-property-set` `later/opened-again-after-the-reader` | `expanded` `openSaid` |
| does not see a change on the piece | `later/open-set-on-the-piece` | `openSaid` |
| undoes a change of open that did not come through the tag | `later/open-set-on-the-piece` `later/open-follows-the-reader` | `expanded` |
| opens the first of a group and leaves the other open | `later/open-follows-the-group` | `expandedEach` `openSaid` |
| says how it started, not how it is | `later/open-follows-the-reader` `later/open-follows-the-group` | `openSaid` |
| ignores a value that it believes it has already | `later/opened-again-after-the-reader` | `expanded` |
| reads its group only at the start | `later/joins-a-group` | `expandedEach` |

Not graded there: how many `toggle` events a change gives, a framework that adds or removes the element itself, content that
is added to the tag later, and a section that the browser opens for its own search in the page.

## Faulty samples for the filled part of a bar

Each sample MUST fail the keys of each of its lines, and no others, in the case of that line, and MUST pass every
`meter/limit/` and `fill/` case for which it has no line.

| Faulty sample | Case | Keys |
|---|---|---|
| draws a small share to scale | `meter/fill/small-on-a-very-narrow-bar` | `filled` |
| draws a small share to scale | `meter/fill/almost-full-on-a-very-narrow-bar` | `filled` |
| draws a small share to scale | `progress/fill/small-on-a-very-narrow-bar` | `filled` |
| draws a small share to scale | `progress/fill/almost-full-on-a-very-narrow-bar` | `filled` |
| draws a small share to scale | `meter/fill/far-below-one-percent-is-seen` | `filled` `fillSide` |
| draws a small share to scale | `meter/fill/small-from-the-right` | `filled` `fillSide` |
| draws a small share to scale | `progress/fill/far-below-one-percent-is-seen` | `filled` `fillSide` |
| draws a small share to scale | `progress/fill/small-from-the-right` | `filled` `fillSide` |
| gives a small share one pixel | `meter/fill/far-below-one-percent-is-seen` | `filled` |
| gives a small share one pixel | `meter/fill/small-from-the-right` | `filled` |
| gives a small share one pixel | `meter/fill/small-on-a-very-narrow-bar` | `filled` |
| gives a small share one pixel | `meter/fill/almost-full-on-a-very-narrow-bar` | `filled` |
| gives a small share one pixel | `progress/fill/far-below-one-percent-is-seen` | `filled` |
| gives a small share one pixel | `progress/fill/small-from-the-right` | `filled` |
| gives a small share one pixel | `progress/fill/small-on-a-very-narrow-bar` | `filled` |
| gives a small share one pixel | `progress/fill/almost-full-on-a-very-narrow-bar` | `filled` |
| draws an almost full bar to scale | `meter/fill/just-below-max-is-not-full` | `unfilled` |
| draws an almost full bar to scale | `progress/fill/just-below-max-is-not-full` | `unfilled` |
| draws an almost full bar to scale | `meter/fill/almost-full-from-the-right` | `unfilled` `fillSide` |
| draws an almost full bar to scale | `progress/fill/almost-full-from-the-right` | `unfilled` `fillSide` |
| leaves one pixel at an almost full bar | `meter/fill/just-below-max-is-not-full` | `unfilled` |
| leaves one pixel at an almost full bar | `meter/fill/almost-full-from-the-right` | `unfilled` |
| leaves one pixel at an almost full bar | `progress/fill/just-below-max-is-not-full` | `unfilled` |
| leaves one pixel at an almost full bar | `progress/fill/almost-full-from-the-right` | `unfilled` |
| rounds the fill to whole pixels | `meter/fill/just-below-max-is-not-full` | `unfilled` |
| rounds the fill to whole pixels | `meter/fill/small-on-a-very-narrow-bar` | `filled` |
| rounds the fill to whole pixels | `progress/fill/just-below-max-is-not-full` | `unfilled` |
| rounds the fill to whole pixels | `progress/fill/small-on-a-very-narrow-bar` | `filled` |
| rounds the fill to whole pixels | `meter/fill/far-below-one-percent-is-seen` | `filled` `fillSide` |
| rounds the fill to whole pixels | `meter/fill/small-from-the-right` | `filled` `fillSide` |
| rounds the fill to whole pixels | `meter/fill/almost-full-from-the-right` | `unfilled` `fillSide` |
| rounds the fill to whole pixels | `progress/fill/far-below-one-percent-is-seen` | `filled` `fillSide` |
| rounds the fill to whole pixels | `progress/fill/small-from-the-right` | `filled` `fillSide` |
| rounds the fill to whole pixels | `progress/fill/almost-full-from-the-right` | `unfilled` `fillSide` |
| widens a value of 0 | `meter/fill/zero-draws-none` | `filled` |
| widens a value of 0 | `progress/fill/zero-draws-none` | `filled` |
| leaves a gap at max | `meter/fill/max-is-full` | `unfilled` |
| leaves a gap at max | `progress/fill/max-is-full` | `unfilled` |
| keeps both ends when the bar is too narrow for both | `meter/fill/small-on-a-very-narrow-bar` | `filled` |
| keeps both ends when the bar is too narrow for both | `meter/fill/almost-full-on-a-very-narrow-bar` | `filled` |
| keeps both ends when the bar is too narrow for both | `progress/fill/small-on-a-very-narrow-bar` | `filled` |
| keeps both ends when the bar is too narrow for both | `progress/fill/almost-full-on-a-very-narrow-bar` | `filled` |
| draws nothing on a bar too narrow for both | `meter/fill/small-on-a-very-narrow-bar` | `filled` |
| draws nothing on a bar too narrow for both | `meter/fill/almost-full-on-a-very-narrow-bar` | `filled` |
| draws nothing on a bar too narrow for both | `progress/fill/small-on-a-very-narrow-bar` | `filled` |
| draws nothing on a bar too narrow for both | `progress/fill/almost-full-on-a-very-narrow-bar` | `filled` |
| starts the fill at the left in a right-to-left page | `meter/fill/small-from-the-right` | `fillSide` |
| starts the fill at the left in a right-to-left page | `meter/fill/almost-full-from-the-right` | `fillSide` |
| starts the fill at the left in a right-to-left page | `progress/fill/small-from-the-right` | `fillSide` |
| starts the fill at the left in a right-to-left page | `progress/fill/almost-full-from-the-right` | `fillSide` |
| starts the fill at the right in a left-to-right page | `meter/fill/far-below-one-percent-is-seen` | `fillSide` |
| starts the fill at the right in a left-to-right page | `progress/fill/far-below-one-percent-is-seen` | `fillSide` |
| reports the widened value | `meter/fill/far-below-one-percent-is-seen` | `valueNow` |
| reports the widened value | `meter/fill/just-below-max-is-not-full` | `valueNow` |
| reports the widened value | `progress/fill/far-below-one-percent-is-seen` | `valueNow` |
| reports the widened value | `progress/fill/just-below-max-is-not-full` | `valueNow` |
| writes the widened value in the words | `meter/fill/far-below-one-percent-is-seen` | `valueText` |
| writes the widened value in the words | `meter/fill/just-below-max-is-not-full` | `valueText` |
| writes the widened value in the words | `progress/fill/far-below-one-percent-is-seen` | `valueText` |
| writes the widened value in the words | `progress/fill/just-below-max-is-not-full` | `valueText` |
| keeps the rule for the meter alone | `progress/fill/just-below-max-is-not-full` | `unfilled` |
| keeps the rule for the meter alone | `progress/fill/small-on-a-very-narrow-bar` | `filled` |
| keeps the rule for the meter alone | `progress/fill/far-below-one-percent-is-seen` | `filled` `fillSide` |
| keeps the rule for the meter alone | `progress/fill/small-from-the-right` | `filled` `fillSide` |
| keeps the rule for the meter alone | `progress/fill/almost-full-from-the-right` | `unfilled` `fillSide` |
| keeps the rule for progress alone | `meter/fill/just-below-max-is-not-full` | `unfilled` |
| keeps the rule for progress alone | `meter/fill/small-on-a-very-narrow-bar` | `filled` |
| keeps the rule for progress alone | `meter/fill/far-below-one-percent-is-seen` | `filled` `fillSide` |
| keeps the rule for progress alone | `meter/fill/small-from-the-right` | `filled` `fillSide` |
| keeps the rule for progress alone | `meter/fill/almost-full-from-the-right` | `unfilled` `fillSide` |
| fills the whole bar at a small value or 0 | `meter/fill/zero-draws-none` | `filled` `unfilled` |
| fills the whole bar at a small value or 0 | `progress/fill/zero-draws-none` | `filled` `unfilled` |
| draws no fill at all | `meter/fill/just-below-max-is-not-full` | `filled` |
| draws no fill at all | `meter/fill/max-is-full` | `filled` `unfilled` |
| draws no fill at all | `meter/fill/small-on-a-very-narrow-bar` | `filled` |
| draws no fill at all | `meter/fill/almost-full-on-a-very-narrow-bar` | `filled` |
| draws no fill at all | `progress/fill/just-below-max-is-not-full` | `filled` |
| draws no fill at all | `progress/fill/max-is-full` | `filled` `unfilled` |
| draws no fill at all | `progress/fill/small-on-a-very-narrow-bar` | `filled` |
| draws no fill at all | `progress/fill/almost-full-on-a-very-narrow-bar` | `filled` |
| widens a value of 0 | `meter/fill/empty-on-a-dark-page` | `filled` |
| widens a value of 0 | `progress/fill/empty-on-a-dark-page` | `filled` |
| fills the whole bar at a small value or 0 | `meter/fill/empty-on-a-dark-page` | `filled` `unfilled` `emptyUnlikeFull` |
| fills the whole bar at a small value or 0 | `progress/fill/empty-on-a-dark-page` | `filled` `unfilled` `emptyUnlikeFull` |
| fills the whole bar at a small value or 0 | `meter/fill/far-below-one-percent-is-seen` | `unfilled` `fillSide` |
| fills the whole bar at a small value or 0 | `progress/fill/far-below-one-percent-is-seen` | `unfilled` `fillSide` |
| fills the whole bar at a small value or 0 | `meter/fill/small-from-the-right` | `fillSide` |
| fills the whole bar at a small value or 0 | `progress/fill/small-from-the-right` | `fillSide` |
| draws no fill at all | `meter/fill/far-below-one-percent-is-seen` | `filled` `fillSide` |
| draws no fill at all | `meter/fill/small-from-the-right` | `filled` `fillSide` |
| draws no fill at all | `progress/fill/far-below-one-percent-is-seen` | `filled` `fillSide` |
| draws no fill at all | `progress/fill/small-from-the-right` | `filled` `fillSide` |
| draws no fill at all | `meter/fill/empty-on-a-dark-page` | `emptyUnlikeFull` `filled` |
| draws no fill at all | `progress/fill/empty-on-a-dark-page` | `emptyUnlikeFull` `filled` |
| draws no fill at all | `meter/limit/no-colour-below-it` | `sameFill` |
| draws no fill at all | `meter/limit/no-colour-above-it` | `sameFill` |
| draws no fill at all | `meter/fill/zero-draws-none` | `filled` |
| draws no fill at all | `meter/fill/almost-full-from-the-right` | `fillSide` |
| draws no fill at all | `progress/fill/zero-draws-none` | `filled` |
| draws no fill at all | `progress/fill/almost-full-from-the-right` | `fillSide` |
| fills the whole bar at 0 on a dark page | `meter/fill/empty-on-a-dark-page` | `filled` `unfilled` `emptyUnlikeFull` |
| fills the whole bar at 0 on a dark page | `progress/fill/empty-on-a-dark-page` | `filled` `unfilled` `emptyUnlikeFull` |
| leaves the track in the colour of the fill on a dark page | `meter/fill/empty-on-a-dark-page` | `filled` `emptyUnlikeFull` |
| leaves the track in the colour of the fill on a dark page | `progress/fill/empty-on-a-dark-page` | `filled` `emptyUnlikeFull` |
| draws the track of a dark page almost as light as the fill | `meter/fill/empty-on-a-dark-page` | `emptyUnlikeFull` |
| draws the track of a dark page almost as light as the fill | `progress/fill/empty-on-a-dark-page` | `emptyUnlikeFull` |
| starts the fill at the left in a right-to-left page | `meter/limit/from-the-right` | `fillSide` |
| draws no fill at all | `meter/limit/from-the-right` | `fillSide` |

## Rules and cases

The rules are on the block pages of the badge, the button, the card, the disclosure, the meter and the progress bar.
A PG rule here is one of the progress bar, not of the pagination; a meter keeps PG-3, PG-4 and PG-7 too. In the third column, "no case yet" marks what a driver could grade and no
case does.

| Rule | Cases | Not graded |
|---|---|---|
| PP-1 | `badge/label/words-and-tone`, `card/heading/level-and-article`, `disclosure/state/starts-closed`, `meter/value/named-with-words` | when the elements are defined, and that the host replaces a part to change it: the page's duty; a change the page makes to the body of a card or a disclosure after it is drawn: no case yet |
| PP-2 | `badge/label/words-and-tone`, `badge/icon/mark-before-the-words`, `card/heading/level-and-article`, `card/section/named-is-a-region`, `disclosure/state/starts-closed`, `disclosure/empty/says-so`, `disclosure/count/unreadable`, `meter/value/named-with-words`, `meter/limit/floor-is-drawn-and-said` | which piece carries `data-missing` (the key `missing` takes any piece): no case yet; a class of the page on the tag: the page's duty; that class names and inner elements stay private: not seen by a driver |
| PP-3 | `meter/name/hidden-from-sight`, `meter/missing/name-hidden-from-sight`, `meter/unreadable/name-hidden-from-sight`, `meter/limit/said-beside-keeps-the-note`, `progress/name/hidden-from-sight` | what a page hides, and whether visible words name the same thing: the page's duty; a badge's label or a disclosure's words kept from assistive technology by the part itself: no case yet |
| PP-4 | | the size of a button or of a disclosure's control: no case yet |
| PP-5 | `meter/fill/empty-on-a-dark-page`, `progress/fill/empty-on-a-dark-page` | that a part takes its colours from the named values, and the contrast of text and tones on a light or a dark page: no case yet; a second set of colours given by a theme: the page's duty |
| PP-6 | `badge/icon/mark-before-the-words`, `card/heading/level-and-article`, `disclosure/count/shown-of`, `meter/range/above-max-keeps-the-words` | another platform: only the keys it can report (see "On another platform"); number forms in another language: no case yet |
| BG-1 | `badge/label/words-and-tone`, `badge/tone/*`, `badge/icon/mark-before-the-words` | the tag's name: the driver's choice |
| BG-2 | `badge/icon/mark-before-the-words` | whether the words say what the tone says: a person judges it |
| BG-3 | `badge/icon/written-as-text` | |
| BG-4 | `badge/label/empty-draws-nothing`, `badge/label/spaces-draw-nothing` | no text at all: no case yet; that the host says a value is missing: the page's duty |
| BG-5 | `badge/label/words-and-tone` | a name of its own, and a label kept from assistive technology: no case yet; announcing a change: another intent's |
| BG-6 | | what the words say: the page's duty |
| BT-1 | `button/kind/*` | the tag's name: the driver's choice |
| BT-2 | `button/name/*`, `button/icon/variant-shows-the-icon-alone` | `label` before the tag's content where both are given; `aria-label` before `label` on an icon that stands alone: no case yet |
| BT-3 | `button/empty/*` | an `aria-label` of spaces only; words that come later as content and not as `label`: no case yet |
| BT-4 | `button/icon/*`, `button/empty/icon-alone-draws-nothing`, `button/empty/drawing-alone-draws-nothing` | |
| BT-5 | `button/switch/*`, `button/state/pressed-set-by-the-page` | |
| BT-6 | `button/controls/*`, `button/state/open-*`, `button/state/closed-from-the-start` | |
| BT-7 | `button/switch/press-turns-it-over`, `button/switch/press-turns-it-off`, `button/switch/second-press-turns-it-off`, `button/controls/*`, `button/state/*`, `button/press/enter-counts-once` | |
| BT-8 | `button/address/*`, `button/kind/address-makes-a-link` | an `http` address: no case yet; what the words of the refusal say: a person judges it; an address from a record: the page's duty |
| BT-9 | `button/press/*`, `button/switch/press-turns-it-over` | a click counted once on a link: no case yet; a key held down: the platform's own |
| BT-10 | `button/native/*`, `button/kind/own-type-is-kept` | that a form is sent; an attribute such as `disabled` that the page sets after the part is drawn: no case yet |
| CD-1 | `card/heading/level-and-article`, `card/heading/broken-level-is-3`, `card/body/children-in-order-and-kept`, `card/section/named-is-a-region`, `card/section/named-by-another-element` | level 3 when none is given; 1 and 7 as levels: no case yet |
| CD-2 | `card/heading/level-and-article`, `card/heading/broken-level-is-3`, `card/heading/empty-title-gives-none`, `card/heading/no-title-gives-none` | an empty box without a `data-piece` name: no driver can name it |
| CD-3 | `card/heading/no-tooltip` | |
| CD-4 | `card/heading/level-and-article`, `card/heading/no-title-gives-none` | that the heading names the article (a SHOULD): no case yet |
| CD-5 | `card/section/*` | |
| DC-1 | `disclosure/state/*`, `disclosure/group/*`, `disclosure/later/open-follows-the-group`, `disclosure/later/joins-a-group` | sections in another shadow root stay as they are: no case yet; `open` on at most one of a group: the page's duty |
| DC-2 | `disclosure/state/starts-closed`, `disclosure/name/no-summary-still-named`, `disclosure/summary/element-instead-of-the-text`, `disclosure/summary/nothing-to-say` | which words the part uses of its own: a person judges it |
| DC-3 | `disclosure/count/*`, `disclosure/later/count-turns-unreadable`, `disclosure/later/name-and-count-while-open` | the warning for an unreadable `shown` (a SHOULD); spaces around a number, or spaces only: no case yet |
| DC-4 | `disclosure/empty/*`, `disclosure/summary/is-no-content` | |
| DC-5 | `disclosure/activate/*`, `disclosure/later/name-and-count-while-open`, `disclosure/keyboard/*`, `disclosure/state/starts-closed`, `disclosure/state/open-attribute` | content that takes no focus after the section is closed again; the part does not move the focus when it is drawn; the focus after a click; a visible focus mark: no case yet |
| DC-6 | `disclosure/state/*`, `disclosure/later/open-*`, `disclosure/later/opened-again-after-the-reader` | |
| DC-7 | | no event of the part's own, and a `toggle` that does not bubble: no case yet |
| DC-8 | `disclosure/summary/*`, `disclosure/later/element-given` | what the page puts in the summary: the page's duty; a warning for something other than a button that takes the focus, such as a link: no case yet |
| DC-9 | `disclosure/later/*` | a `name` taken away; a `shown` given later; focus that is elsewhere stays there; the content's elements kept and not rebuilt: no case yet |
| PG-1 | `progress/value/named-with-words`, `progress/value/none-is-under-way`, `progress/value/empty-is-under-way` | that `max` is 1 when it is not given: no case yet; when the element is defined |
| PG-2 | `progress/value/named-with-words`, `progress/name/*`, `progress/unreadable/name-hidden-from-sight` | a bar with no label is still drawn, makes up no name and warns the developer: no case yet; that words in sight name the same thing at every width, and a part the page hides from assistive technology: the page's duty |
| PG-3 | `progress/value/named-with-words` | the words that every reader sees beside the bar: the page's duty |
| PG-4 | `progress/range/*`, `progress/name/hidden-from-sight` | a value out of range that comes with a `valuetext`: no case yet |
| PG-5 | `progress/unreadable/*` | a value with a unit or without an end, and a `max` that is no number or is below 0: no case yet for this part |
| PG-6 | | the page's duty: the part cannot know what the page doesn't tell it |
| PG-7 | `meter/fill/*`, `progress/fill/*` | the browser's own look, where the part draws or styles nothing; a ring or a gauge, which no case draws; a bar narrower than 2 CSS pixels; whether the filled and the empty colour are far enough apart on a light page or on a page that sets colours of its own (only the dark-page cases ask the 3:1) |
| MT-1 | `meter/value/named-with-words`, `meter/name/hidden-from-sight`, `meter/limit/max-is-one-by-default` | the tag's name: the driver's choice |
| MT-2 | `meter/value/named-with-words`, `meter/name/hidden-from-sight`, `meter/name/none-is-still-drawn`, `meter/missing/name-hidden-from-sight`, `meter/unreadable/name-hidden-from-sight` | other widths and zooms: no case yet; when a page may set `label-hidden`: the page's duty |
| MT-3 | `meter/value/named-with-words`, `meter/range/above-max-keeps-the-words`, `meter/range/below-zero-keeps-the-words`, `meter/limit/said-beside-keeps-out-of-range`, `meter/fill/*` | what the drawn words say where `valuetext` is given: no case yet; the words beside the part: the page's duty; for PG-7, see its row |
| MT-4 | `meter/missing/*`, `meter/limit/no-value-keeps-the-words`, `meter/limit/said-beside-keeps-no-value` | what the words say: a person judges it |
| MT-5 | `meter/unreadable/*`, `meter/limit/unreadable-max-has-no-line`, `meter/limit/unreadable-value-keeps-the-words` | |
| MT-6 | | no case yet: that a part which colours or patterns a high or low reading by itself says so in words; for a colour that the page's own styles add, the words are the page's duty |
| MT-7 | `meter/limit/floor-is-drawn-and-said`, `meter/limit/ceiling-is-drawn`, `meter/limit/words-written-as-text`, `meter/limit/no-words-no-line`, `meter/limit/blank-words-no-line`, `meter/limit/no-limit-no-line`, `meter/limit/empty-is-no-limit`, `meter/limit/blank-is-no-limit` | the warning for a `limit` with no words: no case yet; whether the sentence names the effect and the limit: a person judges it |
| MT-8 | `meter/limit/above-max-is-not-drawn`, `meter/limit/below-zero-is-not-drawn`, `meter/limit/zero-is-drawn`, `meter/limit/max-is-drawn`, `meter/limit/unreadable-is-said`, `meter/limit/infinite-is-unreadable`, `meter/limit/number-with-unit-is-unreadable`, `meter/limit/unreadable-is-said-with-no-value`, `meter/limit/unreadable-max-has-no-line`, `meter/limit/no-value-keeps-the-words` | what the words for an unreadable limit say: a person judges it |
| MT-9 | `meter/limit/floor-is-drawn-and-said`, `meter/limit/ceiling-is-drawn`, `meter/limit/seen-*`, `meter/limit/zero-is-drawn`, `meter/limit/max-is-drawn`, `meter/limit/from-the-right` | dark colours: no case yet; the width of the line: the part's choice |
| MT-10 | `meter/limit/no-colour-below-it`, `meter/limit/no-colour-above-it`, `meter/limit/no-limit-no-line`, `meter/limit/floor-is-drawn-and-said` | a second bar that is no meter; another colour of the empty part, where the value equals the limit, or on a dark page: no case yet |
| MT-11 | `meter/limit/floor-is-drawn-and-said`, `meter/limit/no-value-keeps-the-words`, `meter/limit/unreadable-is-said`, `meter/limit/said-beside-keeps-the-sentence`, `meter/limit/unreadable-value-keeps-the-words`, `meter/limit/unreadable-max-has-no-line` | |
| MT-12 | `meter/limit/said-beside-hides-the-bar`, `meter/limit/said-beside-words-around-the-part` | what the words say, which is the page's duty |
| MT-13 | `meter/limit/said-beside-*` | a change of width or zoom; an element in another document or shadow root; ways to hide that no case uses; the warning to the developer: no case yet; how soon within the one second |

## Faulty samples for a meter's limit

Each sample MUST fail the keys of its line, in every case of its line. The names of the cases are those under
`meter/limit/`.

| Faulty sample | Cases | Keys |
|---|---|---|
| draws a second meter for the limit | `floor-is-drawn-and-said` `no-colour-below-it` `no-limit-no-line` | `meters` |
| draws a second meter for the limit | `no-value-keeps-the-words` `unreadable-max-has-no-line` | `noRole` |
| draws a second meter for the limit | `said-beside-hides-the-bar` `said-beside-keeps-the-sentence` `said-beside-keeps-out-of-range` `said-beside-nothing-there` `said-beside-another-id` `said-beside-words-empty` `said-beside-words-hidden-from-at` `said-beside-words-inside-hidden` `said-beside-words-not-seen` `said-beside-words-arrive-later` `said-beside-words-removed-later` `said-beside-words-hidden-later` `said-beside-words-emptied-later` `said-beside-words-not-displayed` `said-beside-words-inside-not-displayed` `said-beside-words-around-the-part` `said-beside-words-hidden-around-later` `said-beside-line-goes-with-the-words` `said-beside-keeps-the-note` `said-beside-words-in-a-closed-fold` `said-beside-words-hidden-until-found` `said-beside-words-under-content-visibility-hidden` `said-beside-words-under-content-visibility-auto` `said-beside-words-with-a-piece-hidden-from-at` `said-beside-words-with-a-piece-made-invisible` `said-beside-words-with-a-bare-number-hidden` `said-beside-words-with-hidden-signs-alone` `said-beside-words-with-a-number-written-twice` `said-beside-words-behind-a-modal-dialog` `said-beside-words-and-part-in-one-modal-dialog` | `metersHeard` |
| draws a second meter for the limit | `said-beside-words-in-a-fold-closed-later` `said-beside-words-in-a-fold-opened-later` `said-beside-words-that-fade-out` `said-beside-words-that-fade-in` `said-beside-words-on-a-tab-that-is-left` `said-beside-words-hidden-by-a-checked-box` `said-beside-words-shown-by-an-unchecked-box` `said-beside-words-hidden-by-a-later-style-sheet` `said-beside-words-behind-a-dialog-made-modal` `said-beside-words-after-the-modal-dialog-is-closed` | `readings` `metersHeard` |
| reports the limit as the value | `floor-is-drawn-and-said` `ceiling-is-drawn` `unreadable-is-said` `no-words-no-line` | `valueNow` |
| writes the sentence over the value text | `floor-is-drawn-and-said` | `valueText` `saidOnce` `valueTextLacks` |
| puts the sentence in the name | `floor-is-drawn-and-said` | `saidOnce` `nameLacks` |
| puts the sentence in the name | `said-beside-words-empty` `said-beside-words-hidden-from-at` `said-beside-words-inside-hidden` `said-beside-words-not-seen` `said-beside-words-removed-later` `said-beside-words-hidden-later` `said-beside-words-emptied-later` `said-beside-words-not-displayed` `said-beside-words-inside-not-displayed` `said-beside-words-around-the-part` `said-beside-words-hidden-around-later` `said-beside-words-in-a-closed-fold` `said-beside-words-in-a-fold-closed-later` `said-beside-words-hidden-until-found` `said-beside-words-under-content-visibility-hidden` `said-beside-words-that-fade-out` `said-beside-words-with-a-piece-hidden-from-at` `said-beside-words-with-a-piece-made-invisible` `said-beside-words-with-a-bare-number-hidden` `said-beside-words-with-a-number-written-twice` `said-beside-words-on-a-tab-that-is-left` `said-beside-words-hidden-by-a-checked-box` `said-beside-words-hidden-by-a-later-style-sheet` `said-beside-words-behind-a-modal-dialog` `said-beside-words-behind-a-dialog-made-modal` | `name` |
| puts the sentence in the name | `said-beside-words-in-a-fold-opened-later` `said-beside-words-that-fade-in` `said-beside-words-shown-by-an-unchecked-box` `said-beside-words-after-the-modal-dialog-is-closed` | `readings` |
| says the sentence twice | `floor-is-drawn-and-said` | `saidOnce` `descriptionLacks` |
| says the sentence twice | `said-beside-keeps-the-sentence` | `saidOnce` |
| names a group around the meter with the sentence | `floor-is-drawn-and-said` `said-beside-keeps-the-sentence` | `saidOnce` |
| keeps a second copy of the reading in hidden words | `floor-is-drawn-and-said` | `saidOnce` |
| keeps a second copy of the reading in hidden words | `said-beside-hides-the-bar` `said-beside-keeps-the-sentence` | `notSaid` |
| says another thing before the sentence | `floor-is-drawn-and-said` | `nextAfterMeter` |
| gives the line a name of its own | `floor-is-drawn-and-said` | `limitSilent` |
| draws a second line | `floor-is-drawn-and-said` | `limitLines` |
| gives the pieces other names | `floor-is-drawn-and-said` | `pieces` `exposedToAt` |
| gives the pieces other names | `unreadable-is-said` | `pieceWords` `piecesInOrder` |
| gives the pieces other names | `no-value-keeps-the-words` | `piecesInOrder` |
| gives the pieces other names | `unreadable-is-said-with-no-value` | `pieceWords` |
| gives the pieces other names | `said-beside-keeps-the-sentence` `said-beside-keeps-the-note` | `exposedToAt` |
| writes no sentence | `floor-is-drawn-and-said` | `text` `pieces` `saidOnce` `nextAfterMeter` `exposedToAt` |
| writes no sentence | `ceiling-is-drawn` `above-max-is-not-drawn` `below-zero-is-not-drawn` `empty-is-no-limit` `unreadable-is-said-with-no-value` `words-written-as-text` | `text` |
| writes no sentence | `unreadable-is-said` `no-value-keeps-the-words` `unreadable-max-has-no-line` | `text` `piecesInOrder` |
| writes no sentence | `no-words-no-line` `blank-words-no-line` `said-beside-nothing-there` `said-beside-another-id` `said-beside-line-goes-with-the-words` | `limitAt` |
| writes no sentence | `said-beside-keeps-the-sentence` | `exposedToAt` `text` `saidOnce` |
| draws the line 2 pixels off, outwards at 0 and at max | `floor-is-drawn-and-said` `ceiling-is-drawn` `seen-at-the-end-of-the-fill` `seen-in-forced-colours` `zero-is-drawn` `max-is-drawn` `max-is-one-by-default` `said-beside-hides-the-bar` `said-beside-keeps-the-sentence` `said-beside-words-empty` `said-beside-words-hidden-from-at` `said-beside-words-inside-hidden` `said-beside-words-not-seen` `said-beside-words-removed-later` `said-beside-words-hidden-later` `said-beside-words-emptied-later` `said-beside-words-not-displayed` `said-beside-words-inside-not-displayed` `said-beside-words-around-the-part` `said-beside-words-hidden-around-later` | `limitAt` |
| draws the line 1.5 pixels past the bar | `floor-is-drawn-and-said` | `limitPast` `limitPastSides` |
| draws the line 1.5 pixels past the bar | `seen-on-the-filled-part` `seen-on-the-empty-part` `seen-at-the-end-of-the-fill` `seen-in-forced-colours` | `limitPast` |
| draws the line past the top of the bar only | `floor-is-drawn-and-said` | `limitPast` `limitPastSides` |
| draws the line past the top of the bar only | `seen-on-the-filled-part` `seen-on-the-empty-part` `seen-at-the-end-of-the-fill` `seen-in-forced-colours` | `limitPast` |
| draws a pale line with no edge | `seen-on-the-filled-part` `seen-on-the-empty-part` `seen-at-the-end-of-the-fill` | `limitContrast` |
| draws the line with a background that forced colours remove | `seen-in-forced-colours` | `limitAt` `limitContrast` |
| colours the bar below the limit | `no-colour-below-it` | `sameFill` |
| colours the bar above the limit | `no-colour-above-it` | `sameFill` |
| passes the limit to the native bar as low | `no-colour-below-it` `no-colour-above-it` | `noNativeZones` |
| draws a limit outside the range at the nearest end | `above-max-is-not-drawn` `below-zero-is-not-drawn` | `limitAt` |
| draws an unreadable limit at zero | `unreadable-is-said` `infinite-is-unreadable` `number-with-unit-is-unreadable` | `limitAt` |
| says nothing about an unreadable limit | `unreadable-is-said` | `missing` `pieceWords` `piecesInOrder` |
| says nothing about an unreadable limit | `infinite-is-unreadable` `number-with-unit-is-unreadable` | `missing` |
| says nothing about an unreadable limit | `unreadable-is-said-with-no-value` | `pieceWords` |
| says nothing about an unreadable limit | `said-beside-keeps-the-note` | `exposedToAt` |
| leaves the note empty | `unreadable-is-said` `unreadable-is-said-with-no-value` | `pieceWords` |
| reads a number from the start of the text | `number-with-unit-is-unreadable` | `limitAt` `missing` |
| draws an infinite limit at the end of the bar | `infinite-is-unreadable` | `limitAt` `missing` |
| draws a bar when max cannot be read | `unreadable-max-has-no-line` | `noRole` `limitAt` |
| takes a max of 100 when none is given | `max-is-one-by-default` | `limitAt` |
| reads an empty limit as zero | `empty-is-no-limit` `blank-is-no-limit` | `limitAt` |
| draws a line at zero with no limit | `empty-is-no-limit` `no-limit-no-line` `blank-is-no-limit` | `limitAt` |
| says unreadable where there is no limit | `empty-is-no-limit` `no-limit-no-line` `no-words-no-line` | `missing` |
| draws a line without words | `no-words-no-line` `blank-words-no-line` `said-beside-nothing-there` `said-beside-another-id` `said-beside-line-goes-with-the-words` | `limitAt` |
| calls a limit below 0 unreadable | `below-zero-is-not-drawn` | `missing` |
| makes up words for the limit | `no-words-no-line` | `noText` |
| draws an empty bar with the line when there is no value | `no-value-keeps-the-words` | `noRole` `limitAt` `missing` |
| draws an empty bar with the line when there is no value | `said-beside-keeps-no-value` | `saidOnce` |
| writes the sentence as markup | `words-written-as-text` | `text` `noElement` |
| ignores said-beside | `said-beside-hides-the-bar` | `metersHeard` `notSaid` `hiddenFromAt` |
| ignores said-beside | `said-beside-keeps-the-sentence` | `metersHeard` `notSaid` |
| ignores said-beside | `said-beside-keeps-out-of-range` `said-beside-words-arrive-later` `said-beside-keeps-the-note` `said-beside-words-in-a-fold-opened-later` `said-beside-words-under-content-visibility-auto` `said-beside-words-that-fade-in` `said-beside-words-with-hidden-signs-alone` `said-beside-words-shown-by-an-unchecked-box` `said-beside-words-after-the-modal-dialog-is-closed` `said-beside-words-and-part-in-one-modal-dialog` | `metersHeard` |
| ignores said-beside | `said-beside-words-in-a-fold-closed-later` `said-beside-words-that-fade-out` `said-beside-words-on-a-tab-that-is-left` `said-beside-words-hidden-by-a-checked-box` `said-beside-words-hidden-by-a-later-style-sheet` `said-beside-words-behind-a-dialog-made-modal` | `readings` |
| hides the words it was pointed at | `said-beside-hides-the-bar` | `wordsHeard` |
| hides the words it was pointed at | `said-beside-words-in-a-fold-closed-later` `said-beside-words-on-a-tab-that-is-left` `said-beside-words-hidden-by-a-checked-box` `said-beside-words-hidden-by-a-later-style-sheet` `said-beside-words-behind-a-dialog-made-modal` | `readings` |
| hides the words it was pointed at | `said-beside-words-in-a-fold-opened-later` `said-beside-words-under-content-visibility-auto` `said-beside-words-with-hidden-signs-alone` `said-beside-words-shown-by-an-unchecked-box` `said-beside-words-after-the-modal-dialog-is-closed` `said-beside-words-and-part-in-one-modal-dialog` | `reach` |
| hides the words it was pointed at | `said-beside-words-that-fade-out` `said-beside-words-that-fade-in` | `readings` `reach` |
| hides the bar without looking | `said-beside-nothing-there` `said-beside-another-id` | `metersHeard` `limitAt` |
| hides the bar without looking | `said-beside-words-empty` `said-beside-words-hidden-from-at` `said-beside-words-inside-hidden` `said-beside-words-not-seen` `said-beside-words-removed-later` `said-beside-words-hidden-later` `said-beside-words-emptied-later` `said-beside-words-not-displayed` `said-beside-words-inside-not-displayed` `said-beside-words-around-the-part` `said-beside-words-hidden-around-later` `said-beside-words-in-a-closed-fold` `said-beside-words-in-a-fold-closed-later` `said-beside-words-hidden-until-found` `said-beside-words-under-content-visibility-hidden` `said-beside-words-that-fade-out` `said-beside-words-with-a-piece-hidden-from-at` `said-beside-words-with-a-piece-made-invisible` `said-beside-words-with-a-bare-number-hidden` `said-beside-words-with-a-number-written-twice` `said-beside-words-on-a-tab-that-is-left` `said-beside-words-hidden-by-a-checked-box` `said-beside-words-hidden-by-a-later-style-sheet` `said-beside-words-behind-a-modal-dialog` `said-beside-words-behind-a-dialog-made-modal` | `metersHeard` |
| hides the bar without looking | `said-beside-line-goes-with-the-words` | `limitAt` `metersHeard` |
| hides the bar without looking | `said-beside-words-in-a-fold-opened-later` `said-beside-words-that-fade-in` `said-beside-words-shown-by-an-unchecked-box` `said-beside-words-after-the-modal-dialog-is-closed` | `readings` |
| does not look again | `said-beside-words-arrive-later` `said-beside-words-removed-later` `said-beside-words-hidden-later` `said-beside-words-emptied-later` `said-beside-words-hidden-around-later` `said-beside-words-in-a-fold-closed-later` `said-beside-words-in-a-fold-opened-later` `said-beside-words-that-fade-out` `said-beside-words-that-fade-in` `said-beside-words-on-a-tab-that-is-left` `said-beside-words-hidden-by-a-checked-box` `said-beside-words-shown-by-an-unchecked-box` `said-beside-words-hidden-by-a-later-style-sheet` `said-beside-words-behind-a-dialog-made-modal` `said-beside-words-after-the-modal-dialog-is-closed` | `metersHeard` |
| does not look again | `said-beside-line-goes-with-the-words` | `limitAt` `metersHeard` |
| does not look whether the words are empty | `said-beside-words-empty` `said-beside-words-emptied-later` | `metersHeard` |
| does not look whether the words are hidden from assistive technology | `said-beside-words-hidden-from-at` `said-beside-words-inside-hidden` `said-beside-words-hidden-later` `said-beside-words-hidden-around-later` `said-beside-words-with-a-piece-hidden-from-at` `said-beside-words-with-a-bare-number-hidden` | `metersHeard` |
| looks at the element and not around it | `said-beside-words-inside-hidden` `said-beside-words-inside-not-displayed` `said-beside-words-hidden-around-later` `said-beside-words-in-a-closed-fold` `said-beside-words-in-a-fold-closed-later` `said-beside-words-under-content-visibility-hidden` | `metersHeard` |
| looks at the element and not around it | `said-beside-words-in-a-fold-opened-later` | `readings` |
| watches only the element for changes | `said-beside-words-hidden-around-later` `said-beside-words-in-a-fold-closed-later` `said-beside-words-in-a-fold-opened-later` `said-beside-words-on-a-tab-that-is-left` `said-beside-words-hidden-by-a-checked-box` `said-beside-words-shown-by-an-unchecked-box` `said-beside-words-hidden-by-a-later-style-sheet` `said-beside-words-behind-a-dialog-made-modal` `said-beside-words-after-the-modal-dialog-is-closed` | `metersHeard` |
| does not look whether the words are seen | `said-beside-words-not-seen` `said-beside-words-that-fade-out` | `metersHeard` |
| does not look whether the words are seen | `said-beside-words-that-fade-in` | `readings` |
| does not look whether the words are displayed | `said-beside-words-not-displayed` `said-beside-words-inside-not-displayed` `said-beside-words-hidden-by-a-checked-box` `said-beside-words-hidden-by-a-later-style-sheet` | `metersHeard` |
| does not look whether the words are displayed | `said-beside-words-shown-by-an-unchecked-box` | `readings` |
| takes an element that holds the part | `said-beside-words-around-the-part` | `metersHeard` |
| keeps the line after the words are gone | `said-beside-nothing-there` `said-beside-another-id` `said-beside-line-goes-with-the-words` | `limitAt` |
| drops the line although the sentence is there | `said-beside-words-empty` `said-beside-words-hidden-from-at` `said-beside-words-inside-hidden` `said-beside-words-not-seen` `said-beside-words-removed-later` `said-beside-words-hidden-later` `said-beside-words-emptied-later` `said-beside-words-not-displayed` `said-beside-words-inside-not-displayed` `said-beside-words-around-the-part` `said-beside-words-hidden-around-later` | `limitAt` |
| keeps the bar but drops its name | `said-beside-nothing-there` `said-beside-another-id` `said-beside-words-empty` `said-beside-words-hidden-from-at` `said-beside-words-inside-hidden` `said-beside-words-not-seen` `said-beside-words-removed-later` `said-beside-words-hidden-later` `said-beside-words-emptied-later` `said-beside-words-not-displayed` `said-beside-words-inside-not-displayed` `said-beside-words-around-the-part` `said-beside-words-hidden-around-later` `said-beside-line-goes-with-the-words` `said-beside-words-in-a-closed-fold` `said-beside-words-in-a-fold-closed-later` `said-beside-words-hidden-until-found` `said-beside-words-under-content-visibility-hidden` `said-beside-words-that-fade-out` `said-beside-words-with-a-piece-hidden-from-at` `said-beside-words-with-a-piece-made-invisible` `said-beside-words-with-a-bare-number-hidden` `said-beside-words-with-a-number-written-twice` `said-beside-words-on-a-tab-that-is-left` `said-beside-words-hidden-by-a-checked-box` `said-beside-words-hidden-by-a-later-style-sheet` `said-beside-words-behind-a-modal-dialog` `said-beside-words-behind-a-dialog-made-modal` | `name` |
| keeps the bar but drops its name | `said-beside-words-in-a-fold-opened-later` `said-beside-words-that-fade-in` `said-beside-words-shown-by-an-unchecked-box` `said-beside-words-after-the-modal-dialog-is-closed` | `readings` |
| takes an element with another id | `said-beside-another-id` | `metersHeard` `limitAt` |
| hides the note under said-beside | `said-beside-keeps-the-note` | `exposedToAt` |
| says nothing about an unreadable limit where there is no bar | `unreadable-is-said-with-no-value` | `pieceWords` |
| hides the bar piece and keeps the meter around it | `said-beside-hides-the-bar` `said-beside-keeps-the-sentence` | `metersHeard` `notSaid` |
| hides the bar piece and keeps the meter around it | `said-beside-keeps-out-of-range` `said-beside-words-arrive-later` `said-beside-keeps-the-note` `said-beside-words-in-a-fold-opened-later` `said-beside-words-under-content-visibility-auto` `said-beside-words-that-fade-in` `said-beside-words-with-hidden-signs-alone` `said-beside-words-shown-by-an-unchecked-box` `said-beside-words-after-the-modal-dialog-is-closed` `said-beside-words-and-part-in-one-modal-dialog` | `metersHeard` |
| hides the bar piece and keeps the meter around it | `said-beside-words-in-a-fold-closed-later` `said-beside-words-that-fade-out` `said-beside-words-on-a-tab-that-is-left` `said-beside-words-hidden-by-a-checked-box` `said-beside-words-hidden-by-a-later-style-sheet` `said-beside-words-behind-a-dialog-made-modal` | `readings` |
| keeps the reading in words hidden from sight | `said-beside-hides-the-bar` `said-beside-keeps-the-sentence` | `notSaid` |
| hides its words about the value under said-beside | `said-beside-keeps-no-value` `said-beside-keeps-out-of-range` | `exposedToAt` |
| hides the name where there is no bar | `said-beside-keeps-no-value` | `saidOnce` |
| writes the note in place of the sentence | `unreadable-is-said` | `text` `piecesInOrder` |
| writes the note in place of the sentence | `unreadable-is-said-with-no-value` | `text` |
| puts the sentence before the words about the value | `unreadable-is-said` `no-value-keeps-the-words` | `piecesInOrder` |
| hides the whole part | `floor-is-drawn-and-said` | `saidOnce` `exposedToAt` |
| hides the whole part | `said-beside-hides-the-bar` `said-beside-keeps-out-of-range` `said-beside-keeps-the-note` | `exposedToAt` |
| hides the whole part | `said-beside-keeps-the-sentence` `said-beside-keeps-no-value` | `exposedToAt` `saidOnce` |
| hides the whole part | `said-beside-nothing-there` `said-beside-another-id` `said-beside-words-empty` `said-beside-words-hidden-from-at` `said-beside-words-inside-hidden` `said-beside-words-not-seen` `said-beside-words-removed-later` `said-beside-words-hidden-later` `said-beside-words-emptied-later` `said-beside-words-not-displayed` `said-beside-words-inside-not-displayed` `said-beside-words-around-the-part` `said-beside-words-hidden-around-later` `said-beside-line-goes-with-the-words` `said-beside-words-in-a-closed-fold` `said-beside-words-in-a-fold-closed-later` `said-beside-words-hidden-until-found` `said-beside-words-under-content-visibility-hidden` `said-beside-words-that-fade-out` `said-beside-words-with-a-piece-hidden-from-at` `said-beside-words-with-a-piece-made-invisible` `said-beside-words-with-a-bare-number-hidden` `said-beside-words-with-a-number-written-twice` `said-beside-words-on-a-tab-that-is-left` `said-beside-words-hidden-by-a-checked-box` `said-beside-words-hidden-by-a-later-style-sheet` `said-beside-words-behind-a-modal-dialog` `said-beside-words-behind-a-dialog-made-modal` | `metersHeard` |
| hides the whole part | `said-beside-words-in-a-fold-opened-later` `said-beside-words-that-fade-in` `said-beside-words-shown-by-an-unchecked-box` `said-beside-words-after-the-modal-dialog-is-closed` | `readings` |
| does not look into a closed fold | `said-beside-words-in-a-closed-fold` `said-beside-words-in-a-fold-closed-later` | `metersHeard` |
| does not look into a closed fold | `said-beside-words-in-a-fold-opened-later` | `readings` |
| takes words that are hidden until found | `said-beside-words-hidden-until-found` | `metersHeard` |
| does not look at content-visibility | `said-beside-words-under-content-visibility-hidden` | `metersHeard` |
| takes content-visibility auto as hidden | `said-beside-words-under-content-visibility-auto` | `metersHeard` |
| does not look whether the words are faded out | `said-beside-words-that-fade-out` | `metersHeard` |
| does not look whether the words are faded out | `said-beside-words-that-fade-in` | `readings` |
| takes a fading element as gone at once | `said-beside-words-that-fade-out` | `readings` |
| does not look at the end of a transition | `said-beside-words-that-fade-out` `said-beside-words-that-fade-in` | `metersHeard` |
| looks at the words as a whole and not at what is in them | `said-beside-words-with-a-piece-hidden-from-at` `said-beside-words-with-a-piece-made-invisible` `said-beside-words-with-a-bare-number-hidden` `said-beside-words-with-a-number-written-twice` | `metersHeard` |
| needs the signs too | `said-beside-words-with-hidden-signs-alone` | `metersHeard` |
| takes only what has a letter as words | `said-beside-words-with-a-bare-number-hidden` | `metersHeard` |
| takes only what has a digit as words | `said-beside-words-with-a-piece-hidden-from-at` | `metersHeard` |
| takes either reader for both | `said-beside-words-hidden-from-at` `said-beside-words-inside-hidden` `said-beside-words-not-seen` `said-beside-words-hidden-later` `said-beside-words-hidden-around-later` `said-beside-words-that-fade-out` `said-beside-words-with-a-piece-hidden-from-at` `said-beside-words-with-a-bare-number-hidden` `said-beside-words-with-a-number-written-twice` `said-beside-words-behind-a-modal-dialog` `said-beside-words-behind-a-dialog-made-modal` | `metersHeard` |
| takes either reader for both | `said-beside-words-that-fade-in` `said-beside-words-after-the-modal-dialog-is-closed` | `readings` |
| does not look whether a piece is visible | `said-beside-words-with-a-piece-made-invisible` | `metersHeard` |
| misses another tab in a shadow root | `said-beside-words-on-a-tab-that-is-left` | `metersHeard` |
| misses a box that is checked | `said-beside-words-hidden-by-a-checked-box` `said-beside-words-shown-by-an-unchecked-box` | `metersHeard` |
| misses a style sheet added later | `said-beside-words-hidden-by-a-later-style-sheet` | `metersHeard` |
| does not look behind a modal dialog | `said-beside-words-behind-a-modal-dialog` `said-beside-words-behind-a-dialog-made-modal` | `metersHeard` |
| does not look behind a modal dialog | `said-beside-words-after-the-modal-dialog-is-closed` | `readings` |
| takes any open dialog as modal | `said-beside-words-behind-a-dialog-made-modal` | `readings` |
| takes any open dialog as modal | `said-beside-words-after-the-modal-dialog-is-closed` | `metersHeard` |
| takes the words in its own dialog as behind it | `said-beside-words-and-part-in-one-modal-dialog` | `metersHeard` |
| does not look again when a dialog changes | `said-beside-words-behind-a-dialog-made-modal` `said-beside-words-after-the-modal-dialog-is-closed` | `metersHeard` |
| never goes silent again | `said-beside-words-arrive-later` `said-beside-words-in-a-fold-opened-later` `said-beside-words-that-fade-in` `said-beside-words-shown-by-an-unchecked-box` `said-beside-words-after-the-modal-dialog-is-closed` | `metersHeard` |
| forces the words it was pointed at to be shown | `said-beside-words-empty` `said-beside-words-hidden-from-at` `said-beside-words-inside-hidden` `said-beside-words-not-seen` `said-beside-words-hidden-later` `said-beside-words-emptied-later` `said-beside-words-not-displayed` `said-beside-words-inside-not-displayed` `said-beside-words-around-the-part` `said-beside-words-hidden-around-later` | `metersHeard` |
| forces the words it was pointed at to be shown | `said-beside-words-in-a-closed-fold` `said-beside-words-in-a-fold-closed-later` `said-beside-words-hidden-until-found` `said-beside-words-under-content-visibility-hidden` `said-beside-words-that-fade-out` `said-beside-words-with-a-piece-hidden-from-at` `said-beside-words-with-a-piece-made-invisible` `said-beside-words-with-a-bare-number-hidden` `said-beside-words-with-a-number-written-twice` `said-beside-words-on-a-tab-that-is-left` `said-beside-words-hidden-by-a-checked-box` `said-beside-words-hidden-by-a-later-style-sheet` `said-beside-words-behind-a-modal-dialog` `said-beside-words-behind-a-dialog-made-modal` | `metersHeard` `reach` |
| forces the words it was pointed at to be shown | `said-beside-words-in-a-fold-opened-later` `said-beside-words-that-fade-in` `said-beside-words-shown-by-an-unchecked-box` `said-beside-words-after-the-modal-dialog-is-closed` | `readings` |
| draws a second meter for the limit | `unreadable-value-keeps-the-words` | `noRole` |
| gives the pieces other names | `unreadable-max-has-no-line` | `piecesInOrder` |
| gives the pieces other names | `unreadable-value-keeps-the-words` | `piecesInOrder` |
| writes no sentence | `unreadable-value-keeps-the-words` | `text` `piecesInOrder` |
| draws the line 2 pixels off, outwards at 0 and at max | `from-the-right` | `limitAt` |
| puts the sentence before the words about the value | `unreadable-max-has-no-line` | `piecesInOrder` |
| puts the sentence before the words about the value | `unreadable-value-keeps-the-words` | `piecesInOrder` |
| takes an unreadable value as zero | `unreadable-value-keeps-the-words` | `noRole` `limitAt` `missing` `piecesInOrder` |
| measures the line from the left in a right-to-left page | `from-the-right` | `limitAt` |
| draws the bar left to right under a line placed from the right | `from-the-right` | `fillSide` `limitAt` |

## Running them against an implementation

The implementation writes one binding: `dispatch` maps `render` to its tag or factory and `activate` to the
input, and `observe` returns the values above. A runner then drives each vector of the five suites and judges
it. A JavaScript implementation imports the suites from `@webeverything/conformance-vectors`. Any other language
reads `plain-parts.vectors.json`, which holds the same five suites as plain data. The TypeScript files are the
source: after a change there, run `pnpm run gen:plain-parts-vectors`. A test fails when the file is out of date.

## Button

Suite: `button.vectors.ts`; the rules are on the button's block page. It is not one of the five suites above, and
`plain-parts.vectors.json` does not hold it. The steps and keys above hold, with these. `name` is the accessible name
of the native `button` or `a`. "The native element" is that element. A case with a key that a driver cannot read is
reported as incomplete, with the name of each such key, and never as passed.

| Step | What the driver does |
|---|---|
| `set` | set these `attributes` on the last part built, after it is drawn, as a page does (on the tag, or through what the factory returns), then wait until it has drawn again. With `properties`, set these properties of the tag instead. No step of the reader takes place |

`activate` acts as a reader's input does, also on a disabled button, and stops a link from leaving the page. It keeps
for `followed` each address that a press tries to open.
Where the part draws nothing, `click` sends a native `click` to the tag itself. Where it draws words and no native
element, `click` presses those words. In `children`, an entry with the element `svg` is an SVG element given by the page.

| Key | The driver returns |
|---|---|
| `nativeType` | the `type` in effect on the native `button`; `null`: there is none |
| `linkTo` | where the native link leads; `null`: there is no link. The driver resolves the link's `href` and the expected address against the same base, that of the page. Where both give the same address it returns the expected one as written, else the address that the `href` resolves to |
| `followed` | the addresses that the presses of the case tried to open, in order, equal ones too, each resolved against the page's base; it counts whether the link or a script tried it; `[]`: none |
| `noRoles` | the roles of the expected list that no element of the part has, given or implicit, in the expected order |
| `pressedState` | what assistive technology gets as pressed: `true` or `false`; `null`: the part is no switch |
| `pressedProperty` | the `pressed` property of the tag, read after the last step |
| `controlsId` | the id that the native element names with `aria-controls`; `null`: none |
| `told` | the `detail` of each `button-change` that reached a listener on the document, in order; `cancelable: true` is added to one that can be cancelled |
| `stateWhenTold` | for each of those events, `pressedState` or `expandedState` as read inside the listener |
| `propertyWhenTold` | for each of those events, the `pressed` property of the tag as read inside the listener |
| `openWhenTold` | for each of those events, the `open` property of the tag as read inside the listener |
| `clicks` | how many native `click` events reached a listener on the document |
| `pageUntouched` | whether the element of the `page` step has the same attributes and text as before, and is shown as before |
| `drawingHidden` | whether the part holds the drawing given by the page and it is hidden from assistive technology |
| `nativeAttributes` | for each name in the expected object, that attribute of the native element; `null`: not there |

### Faulty samples for the button

A sample that fails several cases has a line for each. It MUST fail every key of a line in the case of that line, and MUST
pass every case for which it has no line. The names of the cases are those under `button/`.

| Faulty sample | Case | Keys |
|---|---|---|
| gives a plain button no type | `kind/plain-is-a-button` | `nativeType` |
| writes button over the type the page gave | `kind/own-type-is-kept` | `nativeType` |
| keeps only the origin of a web address | `kind/address-makes-a-link` | `linkTo` |
| puts a button inside the link | `kind/address-makes-a-link` | `noRole` |
| makes a link with pressed a switch | `kind/link-is-no-switch` | `pressedState` |
| takes no name from the content | `name/from-the-content` | `name` `text` |
| ignores aria-label where words show | `name/longer-aria-label-is-kept` | `name` |
| takes any aria-label | `name/other-aria-label-is-not-used` | `name` |
| draws a button named by spaces | `empty/no-words-draws-nothing` | `drawn` `anyRole` |
| never draws a button that began with no words | `empty/words-that-come-later-are-drawn` | `drawn` `role` `name` |
| keeps the last words when they go | `empty/words-that-go-take-the-button` | `drawn` `anyRole` |
| keeps the last words when they go | `empty/nothing-to-press-when-the-name-goes` | `drawn` `told` |
| reads the icon as markup | `icon/markup-is-shown-as-text` | `text` `noElement` |
| puts a text icon in the name | `icon/markup-is-shown-as-text` | `nameLacks` |
| leaves a drawing open to assistive technology | `icon/drawing-is-hidden` | `drawingHidden` |
| shows the label beside an icon that stands alone | `icon/variant-shows-the-icon-alone` | `noText` |
| renames a switch when it is pressed | `switch/press-turns-it-over` | `name` |
| tells the page of a switch before turning it over | `switch/press-turns-it-over` | `stateWhenTold` `propertyWhenTold` |
| tells the page of a switch before turning it over | `switch/second-press-turns-it-off` | `stateWhenTold` `propertyWhenTold` |
| tells the page of a switch before turning it over | `switch/press-turns-it-off` | `stateWhenTold` `propertyWhenTold` |
| reads false where it is no switch | `switch/plain-button-reads-null` | `pressedProperty` |
| reads false where it is no switch | `switch/null-ends-the-switch` | `pressedProperty` |
| reads false where it is no switch | `switch/open-makes-no-switch` | `pressedProperty` |
| reads false where it is no switch | `switch/open-true-makes-no-switch` | `pressedProperty` |
| stays a switch when the page sets null | `switch/null-ends-the-switch` | `pressedState` `pressedProperty` |
| takes no pressed that is set as a property | `switch/property-makes-a-switch` | `pressedState` `pressedProperty` |
| takes no pressed that is set as a property | `switch/false-as-a-property-keeps-the-switch` | `pressedState` `pressedProperty` |
| adds aria-pressed to a control that shows and hides | `controls/press-shows-and-hides` | `pressedState` |
| adds aria-pressed to a control that shows and hides | `controls/pressed-is-not-used` | `pressedState` |
| sends an event that can be cancelled when it shows or hides | `controls/press-shows-and-hides` | `told` |
| sends an event that can be cancelled when it shows or hides | `controls/second-press-closes` | `told` |
| sends an event that can be cancelled when it shows or hides | `controls/pressed-is-not-used` | `told` |
| hides the element it names | `controls/press-shows-and-hides` | `pageUntouched` |
| names no element with aria-controls | `controls/press-shows-and-hides` | `controlsId` |
| tells the page when it sets pressed | `state/pressed-set-by-the-page` | `told` |
| tells the page when it sets open | `state/open-set-by-the-page` | `told` |
| stays closed when the page sets open | `state/open-set-by-the-page` | `expandedState` |
| allows a javascript address | `address/javascript-is-refused` | `noRoles` `partWords` `followed` |
| allows a javascript address | `address/set-later-is-checked-too` | `noRoles` `partWords` `followed` |
| finds javascript only where it is written plainly | `address/disguised-javascript-is-refused` | `noRoles` `partWords` `followed` |
| allows a data address | `address/data-is-refused` | `noRoles` `partWords` `followed` |
| refuses a mailto address | `address/mailto-is-allowed` | `role` `linkTo` |
| counts Enter twice on a button | `press/enter-counts-once` | `clicks` |
| does not turn a switch over with Space | `press/space-counts-once` | `pressedState` `told` |
| counts Space on a link | `press/link-takes-enter-only` | `clicks` `followed` |
| keeps name, value and form on the tag | `native/attributes-reach-the-element` | `nativeAttributes` |
| tells the page of a press on a disabled button | `native/disabled-tells-nothing` | `told` |
| lets a link with open show and hide | `kind/link-shows-and-hides-nothing` | `expandedState` `told` |
| tells the page of a press while it draws nothing | `empty/nothing-to-press-without-a-name` | `told` |
| tells the page of a press while it draws nothing | `empty/nothing-to-press-when-the-name-goes` | `told` |
| turns a switch on but never off | `switch/second-press-turns-it-off` | `pressedState` `told` `stateWhenTold` `pressedProperty` `propertyWhenTold` |
| turns a switch on but never off | `switch/press-turns-it-off` | `pressedState` `pressedProperty` `told` `stateWhenTold` `propertyWhenTold` |
| ends the switch when the page sets false | `switch/false-as-a-property-keeps-the-switch` | `pressedState` `pressedProperty` |
| makes a switch of a button that gets open | `switch/open-makes-no-switch` | `pressedState` `pressedProperty` `told` |
| makes a switch of a button that gets open | `switch/open-true-makes-no-switch` | `pressedState` `pressedProperty` `told` |
| opens but never closes | `controls/second-press-closes` | `expandedState` `told` `stateWhenTold` `openWhenTold` |
| takes pressed before controls | `controls/pressed-is-not-used` | `pressedState` `expandedState` `told` |
| takes no open that is set as a property | `state/open-as-a-property` | `expandedState` |
| takes no open that is set as a property | `state/open-false-as-a-property` | `expandedState` |
| takes false for open as true when it is set as a property | `state/open-false-as-a-property` | `expandedState` |
| refuses only javascript and data | `address/vbscript-is-refused` | `noRoles` `partWords` `followed` |
| refuses only javascript and data | `address/unknown-scheme-is-refused` | `noRoles` `partWords` `followed` |
| checks only the first address | `address/set-later-is-checked-too` | `noRoles` `partWords` `followed` |
| refuses a tel address | `address/tel-is-allowed` | `role` `linkTo` |
| refuses a relative address | `address/relative-is-allowed` | `role` `linkTo` |
| keeps a handler that opens a refused address | `address/javascript-is-refused` | `followed` |
| keeps a handler that opens a refused address | `address/disguised-javascript-is-refused` | `followed` |
| keeps a handler that opens a refused address | `address/data-is-refused` | `followed` |
| keeps a handler that opens a refused address | `address/vbscript-is-refused` | `followed` |
| keeps a handler that opens a refused address | `address/unknown-scheme-is-refused` | `followed` |
| keeps a handler that opens a refused address | `address/set-later-is-checked-too` | `followed` |
| draws a button where the address is refused | `address/javascript-is-refused` | `noRoles` |
| draws a button where the address is refused | `address/disguised-javascript-is-refused` | `noRoles` |
| draws a button where the address is refused | `address/data-is-refused` | `noRoles` |
| draws a button where the address is refused | `address/vbscript-is-refused` | `noRoles` |
| draws a button where the address is refused | `address/unknown-scheme-is-refused` | `noRoles` |
| draws a button where the address is refused | `address/set-later-is-checked-too` | `noRoles` |
| makes a switch of a button that gets open true | `switch/open-true-makes-no-switch` | `pressedState` `pressedProperty` `told` |
| gives a refused address the role menuitem | `address/javascript-is-refused` | `noRoles` |
| gives a refused address the role menuitem | `address/disguised-javascript-is-refused` | `noRoles` |
| gives a refused address the role menuitem | `address/data-is-refused` | `noRoles` |
| gives a refused address the role menuitem | `address/vbscript-is-refused` | `noRoles` |
| gives a refused address the role menuitem | `address/unknown-scheme-is-refused` | `noRoles` |
| gives a refused address the role menuitem | `address/set-later-is-checked-too` | `noRoles` |
| gives a refused address the role switch | `address/javascript-is-refused` | `noRoles` |
| gives a refused address the role switch | `address/disguised-javascript-is-refused` | `noRoles` |
| gives a refused address the role switch | `address/data-is-refused` | `noRoles` |
| gives a refused address the role switch | `address/vbscript-is-refused` | `noRoles` |
| gives a refused address the role switch | `address/unknown-scheme-is-refused` | `noRoles` |
| gives a refused address the role switch | `address/set-later-is-checked-too` | `noRoles` |
| gives a refused address the role tab | `address/javascript-is-refused` | `noRoles` |
| gives a refused address the role tab | `address/disguised-javascript-is-refused` | `noRoles` |
| gives a refused address the role tab | `address/data-is-refused` | `noRoles` |
| gives a refused address the role tab | `address/vbscript-is-refused` | `noRoles` |
| gives a refused address the role tab | `address/unknown-scheme-is-refused` | `noRoles` |
| gives a refused address the role tab | `address/set-later-is-checked-too` | `noRoles` |
| gives a refused address the role checkbox | `address/javascript-is-refused` | `noRoles` |
| gives a refused address the role checkbox | `address/disguised-javascript-is-refused` | `noRoles` |
| gives a refused address the role checkbox | `address/data-is-refused` | `noRoles` |
| gives a refused address the role checkbox | `address/vbscript-is-refused` | `noRoles` |
| gives a refused address the role checkbox | `address/unknown-scheme-is-refused` | `noRoles` |
| gives a refused address the role checkbox | `address/set-later-is-checked-too` | `noRoles` |
| gives a refused address the role radio | `address/javascript-is-refused` | `noRoles` |
| gives a refused address the role radio | `address/disguised-javascript-is-refused` | `noRoles` |
| gives a refused address the role radio | `address/data-is-refused` | `noRoles` |
| gives a refused address the role radio | `address/vbscript-is-refused` | `noRoles` |
| gives a refused address the role radio | `address/unknown-scheme-is-refused` | `noRoles` |
| gives a refused address the role radio | `address/set-later-is-checked-too` | `noRoles` |
| gives a refused address the role option | `address/javascript-is-refused` | `noRoles` |
| gives a refused address the role option | `address/disguised-javascript-is-refused` | `noRoles` |
| gives a refused address the role option | `address/data-is-refused` | `noRoles` |
| gives a refused address the role option | `address/vbscript-is-refused` | `noRoles` |
| gives a refused address the role option | `address/unknown-scheme-is-refused` | `noRoles` |
| gives a refused address the role option | `address/set-later-is-checked-too` | `noRoles` |
| takes any aria-label | `name/aria-label-that-only-holds-the-words-is-not-used` | `name` |
| renames a switch when it is pressed | `switch/on-from-the-start` | `name` |
| adds aria-pressed to a control that shows and hides | `state/open-from-the-start` | `pressedState` |
| names no element with aria-controls | `state/open-from-the-start` | `controlsId` |
| takes an aria-label that only holds the words | `name/aria-label-that-only-holds-the-words-is-not-used` | `name` |
| draws a button for an icon with no name | `empty/icon-alone-draws-nothing` | `drawn` `anyRole` |
| draws a button for a drawing with no name | `empty/drawing-alone-draws-nothing` | `drawn` `anyRole` |
| starts every switch off | `switch/on-from-the-start` | `pressedState` `pressedProperty` |
| starts every switch off | `switch/press-turns-it-off` | `pressedState` `pressedProperty` `told` `stateWhenTold` `propertyWhenTold` |
| starts every control closed | `state/open-from-the-start` | `expandedState` |
| says nothing of a closed control until it is pressed | `state/closed-from-the-start` | `expandedState` |
| says nothing of a closed control until it is pressed | `state/open-false-as-a-property` | `expandedState` |
| counts a click twice on a plain button | `press/click-counts-once` | `clicks` |
| keeps the property pressed as the page set it | `switch/press-turns-it-over` | `pressedProperty` `propertyWhenTold` |
| keeps the property pressed as the page set it | `switch/press-turns-it-off` | `pressedProperty` `propertyWhenTold` |
| keeps the property pressed as the page set it | `switch/second-press-turns-it-off` | `propertyWhenTold` |
| sets the property pressed only after it has told the page | `switch/press-turns-it-over` | `propertyWhenTold` |
| sets the property pressed only after it has told the page | `switch/press-turns-it-off` | `propertyWhenTold` |
| sets the property pressed only after it has told the page | `switch/second-press-turns-it-off` | `propertyWhenTold` |
| sets the property open only after it has told the page | `controls/press-shows-and-hides` | `openWhenTold` |
| sets the property open only after it has told the page | `controls/second-press-closes` | `openWhenTold` |
