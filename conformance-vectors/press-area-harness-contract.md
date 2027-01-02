# Press area: how to grade an implementation

Suite: `press-area.vectors.ts`, rules PA-1 to PA-9 of the Press Area page. A case asks only for what a reader, a page
or a developer can observe. It never asks for class names or a markup shape.

## Words

A **thing** is something of the page that a case names: a link, a button, a field, the label of a field, plain text, or
a part with a tree of its own. A **press area** goes round a link or a button of the page. Its **words** are the box in
which the page draws that link or button without the part; the **area** is where a press reaches it. A driver never
takes an area from what a part says about itself: it presses at points, and compares with what is drawn.

A **line of text** is running text with links inside it. A **row** is a list item, a table row or an element that the
page marks as one (web: `data-press-row`). The pointer is **coarse** on a touch screen.

## The page a driver builds

The page is in `en` and reads left to right, unless `direction` is `rtl`. Its window is at least 1000 by 700 CSS pixels,
and longer where the things go on below. The typeface is the platform's own, at a size at which the
box round one line of words is 20 to 24 CSS pixels high. The first thing that
no other value places stands in the middle of the window, with more than twice the size of an area of free room round
it. Add no styles of your own beyond what places the things as the case says. After `render`, and after every step that
changes the page or acts on it, the driver waits for one frame, no longer, before the next step or look; only `move`
waits first for the movement to end. `probe`, `measure`, `measureAll` and `read` change nothing and the driver waits for
no frame after them: what they ask for is read from the page as it is in that first frame. So the keys that are read at
the end of a case are asked one frame after the last step that changed the page or acted on it, however many of these
four steps stand between. A step that the platform does not allow is still tried, and then does nothing.

A thing has a `name` (only the case and the driver use it), a `kind` and `words`:

| `kind` | The driver builds |
|---|---|
| `link` | a link of the page with those words; a press follows it |
| `button` | a button of the page with those words. With `bare` it has no space or border of its own, so it is as large as its words |
| `field` | a text field for one line, whose label for assistive technology is `words`, much wider than a number |
| `label` | the words that label a field; the field itself stands elsewhere, out of reach |
| `text` | plain text that takes no press |
| `own-tree` | a part with a tree of its own (web: a shadow root), about 60 by 30, that shows `words`. With `takesFocus` it takes the focus; with `holdsButton` it holds a small button in its middle; with neither it takes no press |
| `draggable` | a box of about 60 by 30 that shows `words` and can be dragged (web: `draggable="true"`) |
| `layer` | a panel of about 100 by 40 that shows `words`, takes no press of its own and is laid over what stands there, as a layer that the page opens (web: positioned, `z-index: 1`) |
| `badge` | a small picture or word that only stands there and takes no press |

A `link` or a `button` stands in a press area, unless `part` is `false`: then it is an ordinary one. `size` and `row`
are the attributes of its press area (`row` with an empty text is the attribute with no value). A thing with `line`
stands in a line of text. `in` puts it into a table `cell`, the `box` or the `row` of the page. A thing with `disabled` or
`hidden` or `inert` is so from the start. With `inside: "none"` the press area holds the words but no link or button (they take no
press); with `inside: "two"` it holds that link and a second one after it, with `inside: "link and button"` that link and
a button after it, and `words x` and the thing's name stand for the first.

A thing with `when` is there only while something holds: with `hover`, while the pointer is over the row it stands in;
with `focus`, while the focus is in that row; the page does this without telling the part (web: `:hover` and `:focus-within` in its style). Else it is
not shown and takes no room. A link with `holder` stands inside something of the page that is larger than the link and
its area on every side and has words of its own round the link: a `label` of a check box, a `summary`, or a `card`,
which can be dragged; or a `panel`, a box of the page that is taken out of the flow and drawn above it (web:
`position: fixed`), with the link in it and no press of its own. A thing `in: "next row"` stands in the row or item
below the row, at its own height. With `scale` the whole page content stands in a box that is drawn that many times as large (web:
`transform: scale()`); every distance and size of a case is meant before that.

A `badge` with `position: "relative"` stands in its place in the flow (web: `position: relative`); with `position: "corner"`
it is taken out of the flow and drawn in the upper far corner of its row, clear of the link's words (web:
`position: absolute`). With `position: "absolute"` it is taken out of the flow and drawn above the page where `after`
puts it (web: `position: absolute` with a `z-index`). A `layer` with `covers: x` stands in the row, taken out of the flow and drawn above it: it covers the
words of `x` from where they start and reaches well past their far side, beyond the size of an area, and not before
them. With `over: "row end"` it is drawn over the point `row end`: without `in` it is no part of the row and stands
outside it in the page's structure; with `in: "row"` it stands in the row in the page's structure. A `layer` with `by`
is not taken out of the flow. It is drawn there because the page's layout gives it the same place as the row, or as
what stands there in the row, and draws it above (`grid`; web: the same grid cell), because it keeps its place in the
flow elsewhere and is drawn moved from it (`relative`; web: `position: relative` with offsets), or because a transform
that has ended draws it there (`transform`). Without `by` it is taken out of the flow.

Where it stands, by the words of the things, not their areas:

- `after: x`: on the line of `x`, after it, with `gap` CSS pixels between their words, or with `apart` CSS pixels
  between the middles of their words.
- `under: x`: below `x`, its middle below the middle of `x`, with `gap` between their words, or `apart` between their
  middles.
- `diagonal: x`: below and after `x`, with `across` CSS pixels between them sideways and `down` between them downwards.
- `edge`: its words touch that edge of the `box`, or without one of the window.
- `typeface: "huge"`: its words are both wider and higher than 44 CSS pixels.
- `typeface: "small"`: the box round its words is 10 to 16 CSS pixels high.
- `broken`: its words are broken over two lines of the text it stands in: they begin after some plain words, about in the
  middle of one line, and end about in the middle of the next, with plain words after them. The second part lies wholly
  before the place where the first begins. `after: x` and `under: x` of a broken `x` are meant from its second part.

A `box` is a box of the page that `cut`s off what goes over its edge, or `scroll`s; it has at least three times the size
of an area of room round the things in it, unless `high` or `wide` says how high or wide it is. With a box of `scroll`
there is nothing to scroll before the part is at work, unless a step says so.

`rows` names the row of the things `in: "row"`: a `list item` (the default), a `table row`, `marked` (an element the
page marks as a row), `marked inside a list item`, or `none` (an ordinary box of the page). The row is at least three
times as wide as its things need and higher than an area; its text stands before the first thing with room to spare,
and reads `Sold in May`. Another row or item of the same kind stands below it, and for `marked inside a list item` the
list item is wider than the marked element. `pointer` is the device's **main** pointer, `mouse` (the default) or
`touch`. `otherPointer` is a second pointing device that the same device also has; without it there is one.

**A device with a mouse and a touch screen.** The driver sets the device up so that the page reads the main pointer as
`pointer` says and finds the other one beside it. On the web, what the page reads is:

| `pointer`, `otherPointer` | `pointer` | `hover` | `any-pointer` | `any-hover` |
|---|---|---|---|---|
| `mouse`, `touch` | `fine` | `hover` | `fine` and `coarse` | `hover` |
| `touch`, `mouse` | `coarse` | `none` | `fine` and `coarse` | `hover` |

A real device of that kind serves, and so does an emulation that sets all of these. After the setup the driver reads the
four back in the page. A press with `by` comes to the page as that device's own (on the web, the pointer type `mouse`
or `touch`). Where the driver can't set up such a device, or read these values back, or press with each of the two,
the case counts as not run, and the driver names the reason. It never counts as passed.

`many` builds `count` links with the words `7` in press areas, one below the other, the middles of their words `apart`.

## Points

A point is named in words. `x` and `y` are names of things. Words, not areas, are measured.

| Point | Where it is |
|---|---|
| `above x`, `below x`, `left of x`, `right of x` | on the line through the middle of the words of `x`, one CSS pixel inside that edge of a square of the side `size` (44 without, or with one that is no number) centred on the words |
| `words x, line 1`, `words x, line 2` | the middle of that part of broken words |
| `plain before x` | on the plain words of the first line, just before where broken words begin |
| `plain after x` | on the plain words of the second line, just after where they end |
| `over x` | one CSS pixel above the first part of the words, at its middle |
| `past above x`, and so on | one CSS pixel outside that edge |
| `inside x from y` | one CSS pixel inside the edge of `x` that faces `y`, on the line through the middle of `y` |
| `before x from y` | one CSS pixel outside that edge |
| `between x y, by x` | on the straight line between the facing edges of the words of `x` and `y`, a quarter of the way from `x` |
| `between x y, by y` | three quarters of the way from `x` |
| `row end` | in the row, near the far end from where its text starts, at half its height, where no thing stands |
| `row top` | the same, near the upper edge of the row |
| `row corner` | just inside the corner of the row where its text starts, at the top |
| `row text` | on the text of the row |
| `row text start` | on the row, just before the first letter of its text, at half the height of the text |
| `row text end` | on the row, just after the last letter of its text, at half the height of the text, before the first thing |
| `next row` | on the row below, away from its words |
| `outer row end` | in the outer list item, after the end of the marked element |
| `past the box above x`, `past the box below x` | one CSS pixel outside that edge of the box, at the middle of `x` |

For broken words, `inside x from y` and `before x from y` are meant from the part of `x` that faces `y`.
A point is worked out from where the things are drawn at that moment; for a thing that is not shown, from where it
would stand.

## Steps

- `render`: build the page as above and wait until it is drawn. `part` is `press-area`. With `script: "not run"` the
  page is drawn and the code of the part has not run yet.
- `run`: that code runs.
- `probe`: note the points of `at`; `opens` and `offers` are read at them. Probing presses nothing: a driver asks what
  lies on top at the point (web: `document.elementFromPoint`, then what a press on that element would reach). What a
  part does at the press itself (PA-9) is graded by `press` alone.
- `pointTo`: the pointer comes to the point `at` and presses nothing.
- `holdMove`: a movement (an animation of a transform) takes the things of `moved` to where their new values say and
  has not ended: the driver holds it there, for the rest of the case (web: an animation paused just before its end).
- `press`: the reader presses at the point `at` with the main button, or `with: "control"` (the `Control` key held, or
  the platform's key for a new tab) or `with: "middle"`. With `by: "mouse"` or `by: "touch"` it is made with that one of
  the device's two pointing devices; without `by` with the main one.
- `drag`: with the mouse, press at `from`, move to `to` and let go.
- `tabThrough`: the reader goes with `Tab` from before the first thing to after the last one. `tabTo`: with `Tab` to the
  link of `name`.
- `measure`: note the things of `of`; `area` is read for them. `measureAll`: `sizes` is read for every press area.
- `change`: the page changes those attributes of the press area of `name`; `null` takes one away.
- `disable`, `enable`, `hide`, `show`, `makeInert`: the page makes the thing `name` disabled, enabled again, not shown,
  shown again, or inert.
- `set`: the page sets the property `property` (`size` or `row`) of the press area of `name` to `to`; a `row` of `null`
  is no row (another platform maps them to its own).
- `add`: the page adds `thing`. `takeAway`: it takes the thing `name` away. `reword`: it changes its words.
- `resizeWindow`, `changeTypeface`, `scrollBox`, `move`: by that means, and no other, the things of `moved` come to stand
  as their new values say: the page's own layout answers to the size of the window; the reader or the page makes the
  typeface twice as large; the box is scrolled; a movement (an animation of a transform) moves the thing, and the driver
  waits until it has ended. `move` uses no change of layout.
- `spaceLines`: the page sets the lines of `many` so that the middles of their words are `apart`.
- `scrollUnderHead`: the page is scrolled so that the upper part of the row lies under a head that stays at the top of
  the window (web: `position: sticky`), and the middle of the row does not.
- `giveLink`: the page puts a link into the press area of `name`, which had none. `addSecondLink`: a second one.
- `read`: note now, for `readings`, the keys named in `of`.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built page, never
taken from `expect`. Prove the driver first: for each key, one sample that breaks that key MUST fail. A case with a key
that a driver cannot read is reported as incomplete, with the name of the key, and never as passed. The same holds for
a step that a driver cannot do.

| Key | The driver returns |
|---|---|
| `followed` | each time a link was followed, in order: its thing's name, followed by ` in a new tab` where it opened one |
| `clicks` | each `click` that the page's own links and buttons received, in order, by name |
| `linkClicks` | of those, the ones that a link received |
| `passedOn` | each thing that received a press or a click that no pointer or key of the reader made (web: `isTrusted` is false), by name, in order |
| `openedByScript` | each time a script opened a window or changed the page's address, in order, by the name of the thing pressed |
| `opens` | for each point of the last `probe`, the name of the thing that a press there reaches (follows the link, presses the button, focuses or names the field, takes hold of what can be dragged); `null`: nothing |
| `offers` | for each point of the last `probe`, the name of the link that the browser itself offers there, as in its menu of the right button or for dragging; `null`: none |
| `told` | every link and button that assistive technology is given, in order, as its kind and its name |
| `tabOrder` | the names of what `Tab` stops on, in order; a stop that is no thing of the case is listed by its own words |
| `focusMark` | `words` when the focus mark is drawn round the words, `area` when round the larger area, `none` when there is none |
| `area` | for each thing of the last `measure`, the `wide` and `high` of its area: found by asking, as `probe` does and without pressing, outwards from the middle of its words until the link is no longer what lies on top there, rounded to whole CSS pixels; `words` for a side that is no larger than the words |
| `sizes` | the different sizes of all press areas, as `wide`, `high` and `count`, the most frequent first |
| `moved` | what stands elsewhere or has another size than on the same page without the part, of: `line height`, `column width`, `text beside`, `words`, `things apart` |
| `free` | the names of the ordinary things that can be pressed now of which the middle and every corner and edge, one CSS pixel inside, reach that thing |
| `reports` | each message to the developer that too little room is left, in order: `as` (`warning` or `note`) and the `names` of both things, sorted; where two neighbours leave equally little, the one that comes first on the page is named |
| `warned` | whether the developer has been given a warning since the page was built |
| `newScroll` | of `page` and `box`, those that can be scrolled now and could not on the same page without the part |
| `selected` | the text that is selected on the page; empty: none |
| `placed` | for each thing on the page, by name: its visible words, then `hidden`, or where it is drawn: `in the middle` or `at the <edge> edge` for the first thing, and for another `beside <first>` or `below <first>` when nearer than 44 CSS pixels to it, else `far`; then `off` when disabled, `inert` when inert, `large` when the typeface is the larger one, `on two lines` when its words are broken, `in a label`, `in a summary`, `in a card` or `in a panel` when it has a `holder`, `scaled` for a thing after the first on a page with `scale`, then `relative`, `absolute` or `in a corner` for a `position`, `over <name>` for `covers` and `over the row end` for `over`, then, for `by`, `by the grid`, `moved from its place` or `moved by a transform`, each after a comma; the distance of 44 is meant before the scale |
| `readings` | for each `read` step in order, its keys and their values then |

## Faulty samples

Each sample MUST fail exactly the keys of its line, in the case of that line, and passes every case for which it has no
line.

| Faulty sample | Case | Keys |
|---|---|---|
| passes presses on by a script | `press-outside-the-words-follows-once` | `openedByScript` |
| passes presses on by a script | `every-side-is-the-link-itself` | `offers` |
| passes presses on by a script | `control-press-is-a-new-tab` | `followed` `openedByScript` |
| passes presses on by a script | `middle-press-is-a-new-tab` | `followed` `openedByScript` |
| passes presses on by a script | `press-in-the-row-follows-once` | `openedByScript` |
| passes presses on by a script | `the-row-is-the-link-itself` | `offers` `followed` `openedByScript` |
| passes presses on by a script | `shown-on-hover-takes-the-press` | `passedOn` |
| passes presses on by a script | `shown-on-focus-takes-the-press` | `passedOn` |
| passes presses on by a script | `still-moving-under-the-finger` | `passedOn` |
| passes presses on by a script | `something-laid-over-the-area` | `passedOn` |
| passes presses on by a script | `under-a-scaled-box` | `passedOn` |
| passes presses on by a script | `row-with-a-thing-shown-on-hover` | `passedOn` |
| passes presses on by a script | `row-with-a-thing-still-moving` | `passedOn` |
| passes presses on by a script | `a-turned-off-button-in-the-row` | `passedOn` |
| passes presses on by a script | `a-turned-off-button-within-a-small-area` | `passedOn` |
| passes presses on by a script | `where-a-hidden-button-would-stand` | `passedOn` |
| passes presses on by a script | `on-an-inert-button` | `passedOn` |
| passes presses on by a script | `a-badge-that-only-stands-in-the-row` | `passedOn` |
| passes presses on by a script | `a-badge-in-a-corner-of-the-row` | `passedOn` |
| passes presses on by a script | `a-badge-out-of-the-flow-beside-a-small-link` | `passedOn` |
| passes presses on by a script | `something-in-the-row-over-the-words` | `passedOn` |
| passes presses on by a script | `something-from-outside-over-the-row` | `passedOn` |
| clicks the link a second time | `press-in-the-row-follows-once` | `clicks` |
| clicks the link a second time | `row-with-a-thing-shown-on-hover` | `linkClicks` |
| clicks the link a second time | `row-with-a-thing-still-moving` | `linkClicks` |
| clicks the link a second time | `something-in-the-row-over-the-words` | `linkClicks` |
| clicks the link a second time | `something-from-outside-over-the-row` | `linkClicks` |
| follows with a script on every press | `press-outside-the-words-follows-once` | `openedByScript` |
| follows with a script on every press | `control-press-is-a-new-tab` | `followed` `openedByScript` |
| follows with a script on every press | `middle-press-is-a-new-tab` | `followed` `openedByScript` |
| follows with a script on every press | `press-in-the-row-follows-once` | `openedByScript` |
| follows with a script on every press | `the-row-is-the-link-itself` | `followed` `openedByScript` |
| puts a button of its own round the link | `name-and-tab-order-stay` | `told` |
| puts a button of its own round the link | `button-pressed-once` | `told` |
| adds a stop of its own to the Tab order | `name-and-tab-order-stay` | `tabOrder` |
| draws the focus mark round the area | `focus-mark-round-the-words` | `focusMark` |
| gives a button no larger area | `button-pressed-once` | `clicks` |
| gives a button no larger area | `disabled-button` | `readings` `clicks` |
| gives a button no larger area | `a-button-in-a-line-is-a-warning` | `reports` |
| gives a button no larger area | `neighbour-disabled-and-followed` | `readings` |
| keeps a disabled button pressable | `disabled-button` | `clicks` |
| keeps a disabled button pressable | `neighbour-disabled-and-followed` | `opens` |
| makes the area 24 by default | `press-outside-the-words-follows-once` | `followed` `clicks` |
| makes the area 24 by default | `every-side-is-the-link-itself` | `opens` `offers` |
| makes the area 24 by default | `control-press-is-a-new-tab` | `followed` `clicks` |
| makes the area 24 by default | `middle-press-is-a-new-tab` | `followed` |
| makes the area 24 by default | `two-presses-are-two` | `followed` `clicks` |
| makes the area 24 by default | `button-pressed-once` | `clicks` |
| makes the area 24 by default | `disabled-button` | `readings` `clicks` |
| makes the area 24 by default | `forty-four-by-default` | `area` `opens` |
| makes the area 24 by default | `a-size-that-is-no-number` | `area` |
| makes the area 24 by default | `size-changed` | `readings` |
| makes the area 24 by default | `nothing-moves-in-a-sentence` | `area` |
| makes the area 24 by default | `nothing-moves-in-a-table-cell` | `area` |
| makes the area 24 by default | `words-wider-than-the-size` | `area` |
| makes the area 24 by default | `a-broken-link-is-an-ordinary-neighbour` | `opens` |
| makes the area 24 by default | `other-sides-are-kept` | `opens` |
| makes the area 24 by default | `diagonal-neighbour-off-to-the-side` | `opens` |
| makes the area 24 by default | `diagonal-neighbour-mostly-below` | `opens` |
| makes the area 24 by default | `beside-an-ordinary-link` | `opens` |
| makes the area 24 by default | `beside-a-field` | `opens` |
| makes the area 24 by default | `beside-the-label-of-a-field` | `opens` |
| makes the area 24 by default | `under-an-ordinary-link` | `opens` |
| makes the area 24 by default | `neighbour-disabled` | `opens` |
| makes the area 24 by default | `neighbour-disabled-from-the-start` | `opens` |
| makes the area 24 by default | `neighbour-hidden` | `opens` |
| makes the area 24 by default | `neighbour-inert` | `opens` |
| makes the area 24 by default | `own-tree-that-holds-a-button` | `opens` |
| makes the area 24 by default | `own-tree-with-neither` | `opens` |
| makes the area 24 by default | `something-draggable-beside` | `opens` |
| makes the area 24 by default | `a-draggable-card-holds-the-link` | `opens` `area` `followed` `linkClicks` |
| makes the area 24 by default | `the-middle-of-three-numbers-is-a-note` | `reports` |
| makes the area 24 by default | `exactly-twenty-four-is-enough` | `area` |
| makes the area 24 by default | `left-edge-of-the-window` | `area` `opens` |
| makes the area 24 by default | `right-edge-of-the-window` | `area` `opens` |
| makes the area 24 by default | `top-edge-of-the-window` | `area` `opens` |
| makes the area 24 by default | `bottom-edge-of-the-window` | `area` `opens` |
| makes the area 24 by default | `left-edge-of-a-box-that-scrolls` | `area` `opens` |
| makes the area 24 by default | `right-edge-of-a-box-that-scrolls` | `area` `opens` |
| makes the area 24 by default | `top-edge-of-a-box-that-scrolls` | `area` `opens` |
| makes the area 24 by default | `bottom-edge-of-a-box-that-scrolls` | `area` `opens` |
| makes the area 24 by default | `left-edge-of-a-box-that-cuts-off` | `area` `opens` |
| makes the area 24 by default | `right-edge-of-a-box-that-cuts-off` | `area` `opens` |
| makes the area 24 by default | `top-edge-of-a-box-that-cuts-off` | `area` `opens` |
| makes the area 24 by default | `bottom-edge-of-a-box-that-cuts-off` | `area` `opens` |
| makes the area 24 by default | `start-edge-from-right-to-left` | `area` |
| makes the area 24 by default | `end-edge-from-right-to-left` | `area` |
| makes the area 24 by default | `box-lower-than-the-size` | `area` |
| makes the area 24 by default | `box-narrower-than-the-size` | `area` |
| makes the area 24 by default | `mouse-keeps-the-ordinary-area` | `area` |
| makes the area 24 by default | `another-press-area-in-the-row-stays-free` | `opens` |
| makes the area 24 by default | `two-rows-in-one-row` | `opens` `area` |
| makes the area 24 by default | `no-row-to-cover` | `area` |
| makes the area 24 by default | `a-value-of-row-that-is-not-known` | `area` |
| makes the area 24 by default | `words-change` | `opens` |
| makes the area 24 by default | `window-made-narrower` | `readings` |
| makes the area 24 by default | `typeface-made-larger` | `readings` `opens` |
| makes the area 24 by default | `broken-then-on-one-line` | `opens` `area` |
| makes the area 24 by default | `neighbour-added` | `readings` |
| makes the area 24 by default | `neighbour-taken-away` | `opens` |
| makes the area 24 by default | `neighbour-disabled-and-followed` | `readings` |
| makes the area 24 by default | `neighbour-shown` | `readings` |
| makes the area 24 by default | `box-scrolled` | `opens` `area` |
| makes the area 24 by default | `after-a-movement` | `readings` |
| makes the area 24 by default | `many-after-one-change` | `readings` `sizes` |
| makes the area 24 by default | `shown-on-hover-takes-the-press` | `followed` `linkClicks` |
| makes the area 24 by default | `shown-on-focus-takes-the-press` | `followed` `linkClicks` |
| makes the area 24 by default | `still-moving-under-the-finger` | `followed` `linkClicks` |
| makes the area 24 by default | `something-laid-over-the-area` | `followed` `linkClicks` |
| makes the area 24 by default | `under-a-scaled-box` | `followed` `linkClicks` |
| makes the area 24 by default | `a-turned-off-button-within-a-small-area` | `area` `followed` `linkClicks` |
| makes the area 24 by default | `where-a-hidden-button-would-stand` | `followed` `linkClicks` |
| makes the area 24 by default | `on-an-inert-button` | `followed` `linkClicks` |
| makes the area 24 by default | `a-badge-out-of-the-flow-beside-a-small-link` | `followed` `linkClicks` |
| makes the area 24 by default | `works-without-script` | `opens` |
| makes the area 24 by default | `a-second-link-comes` | `readings` |
| makes the area 24 by default | `link-given-later` | `opens` `area` |
| takes no size from the page | `another-size` | `area` |
| takes no size from the page | `a-smaller-size` | `area` |
| takes no size from the page | `size-changed` | `area` |
| takes a size that is no number as nothing | `a-size-that-is-no-number` | `area` |
| does not warn about a size that is no number | `a-size-that-is-no-number` | `warned` |
| keeps the size it first had | `size-changed` | `area` |
| makes room with space round the words | `nothing-moves-in-a-sentence` | `moved` |
| makes room with space round the words | `nothing-moves-in-a-table-cell` | `moved` |
| makes room with space round the words | `words-wider-than-the-size` | `moved` |
| makes room with space round the words | `numbers-in-a-line-are-a-note` | `moved` |
| makes room with space round the words | `the-middle-of-three-numbers-is-a-note` | `moved` |
| makes room with space round the words | `left-edge-of-the-window` | `moved` |
| makes room with space round the words | `right-edge-of-the-window` | `moved` |
| makes the area no higher than the words | `press-outside-the-words-follows-once` | `followed` `clicks` |
| makes the area no higher than the words | `every-side-is-the-link-itself` | `opens` `offers` |
| makes the area no higher than the words | `two-presses-are-two` | `followed` `clicks` |
| makes the area no higher than the words | `button-pressed-once` | `clicks` |
| makes the area no higher than the words | `disabled-button` | `readings` `clicks` |
| makes the area no higher than the words | `forty-four-by-default` | `area` `opens` |
| makes the area no higher than the words | `another-size` | `area` |
| makes the area no higher than the words | `a-smaller-size` | `area` |
| makes the area no higher than the words | `a-size-that-is-no-number` | `area` |
| makes the area no higher than the words | `size-changed` | `readings` `area` |
| makes the area no higher than the words | `nothing-moves-in-a-sentence` | `area` |
| makes the area no higher than the words | `nothing-moves-in-a-table-cell` | `area` |
| makes the area no higher than the words | `words-wider-than-the-size` | `area` |
| makes the area no higher than the words | `a-broken-link-is-an-ordinary-neighbour` | `opens` |
| makes the area no higher than the words | `two-lines-of-text` | `opens` |
| makes the area no higher than the words | `other-sides-are-kept` | `opens` |
| makes the area no higher than the words | `diagonal-neighbour-off-to-the-side` | `opens` |
| makes the area no higher than the words | `diagonal-neighbour-mostly-below` | `opens` |
| makes the area no higher than the words | `under-an-ordinary-link` | `opens` |
| makes the area no higher than the words | `a-draggable-card-holds-the-link` | `opens` `area` |
| makes the area no higher than the words | `the-middle-of-three-numbers-is-a-note` | `reports` |
| makes the area no higher than the words | `exactly-twenty-four-is-enough` | `area` `reports` |
| makes the area no higher than the words | `left-edge-of-the-window` | `area` |
| makes the area no higher than the words | `right-edge-of-the-window` | `area` |
| makes the area no higher than the words | `top-edge-of-the-window` | `area` `opens` |
| makes the area no higher than the words | `bottom-edge-of-the-window` | `area` `opens` |
| makes the area no higher than the words | `left-edge-of-a-box-that-scrolls` | `area` |
| makes the area no higher than the words | `right-edge-of-a-box-that-scrolls` | `area` |
| makes the area no higher than the words | `top-edge-of-a-box-that-scrolls` | `area` `opens` |
| makes the area no higher than the words | `bottom-edge-of-a-box-that-scrolls` | `area` `opens` |
| makes the area no higher than the words | `left-edge-of-a-box-that-cuts-off` | `area` |
| makes the area no higher than the words | `right-edge-of-a-box-that-cuts-off` | `area` |
| makes the area no higher than the words | `top-edge-of-a-box-that-cuts-off` | `area` `opens` |
| makes the area no higher than the words | `bottom-edge-of-a-box-that-cuts-off` | `area` `opens` |
| makes the area no higher than the words | `start-edge-from-right-to-left` | `area` |
| makes the area no higher than the words | `end-edge-from-right-to-left` | `area` |
| makes the area no higher than the words | `box-lower-than-the-size` | `area` |
| makes the area no higher than the words | `box-narrower-than-the-size` | `area` |
| makes the area no higher than the words | `mouse-keeps-the-ordinary-area` | `area` |
| makes the area no higher than the words | `another-press-area-in-the-row-stays-free` | `opens` |
| makes the area no higher than the words | `two-rows-in-one-row` | `opens` `area` |
| makes the area no higher than the words | `no-row-to-cover` | `area` |
| makes the area no higher than the words | `a-value-of-row-that-is-not-known` | `area` |
| makes the area no higher than the words | `window-made-narrower` | `readings` |
| makes the area no higher than the words | `typeface-made-larger` | `readings` `opens` |
| makes the area no higher than the words | `broken-then-on-one-line` | `opens` `area` |
| makes the area no higher than the words | `box-scrolled` | `opens` `area` |
| makes the area no higher than the words | `many-after-one-change` | `readings` `sizes` |
| makes the area no higher than the words | `a-turned-off-button-within-a-small-area` | `area` |
| makes the area no higher than the words | `works-without-script` | `opens` |
| makes the area no higher than the words | `a-second-link-comes` | `readings` |
| makes the area no higher than the words | `link-given-later` | `opens` `area` |
| makes the area a square of the longer side | `words-wider-than-the-size` | `area` |
| makes the area a square of the longer side | `words-higher-than-the-size` | `area` |
| makes the area a square of the longer side | `broken-then-on-one-line` | `area` |
| lays one box round all the lines of a broken link | `broken-over-two-lines` | `opens` |
| lays one box round all the lines of a broken link | `broken-then-on-one-line` | `readings` |
| gives no area back to a link that is on one line again | `broken-then-on-one-line` | `opens` `area` |
| lets a later area lie over an earlier one | `two-side-by-side` | `opens` |
| lets a later area lie over an earlier one | `long-words-beside-short-ones` | `opens` |
| lets a later area lie over an earlier one | `two-lines-of-text` | `opens` |
| lets a later area lie over an earlier one | `three-close-together` | `opens` |
| lets a later area lie over an earlier one | `other-sides-are-kept` | `opens` |
| lets a later area lie over an earlier one | `diagonal-neighbour-off-to-the-side` | `opens` |
| lets a later area lie over an earlier one | `less-than-twenty-four-wide` | `reports` |
| lets a later area lie over an earlier one | `less-than-twenty-four-high` | `reports` |
| lets a later area lie over an earlier one | `numbers-in-a-line-are-a-note` | `reports` |
| lets a later area lie over an earlier one | `the-middle-of-three-numbers-is-a-note` | `reports` |
| lets a later area lie over an earlier one | `a-button-in-a-line-is-a-warning` | `reports` |
| lets a later area lie over an earlier one | `told-once-after-changes` | `readings` `reports` |
| lets a later area lie over an earlier one | `many-after-one-change` | `sizes` |
| halves between the middles of the words | `long-words-beside-short-ones` | `opens` |
| halves between the middles of the words | `neighbour-disabled-and-followed` | `readings` |
| gives way to a neighbour altogether | `two-side-by-side` | `opens` |
| gives way to a neighbour altogether | `long-words-beside-short-ones` | `opens` |
| gives way to a neighbour altogether | `two-lines-of-text` | `opens` |
| gives way to a neighbour altogether | `three-close-together` | `opens` |
| gives way to a neighbour altogether | `diagonal-neighbour-off-to-the-side` | `opens` |
| gives way to a neighbour altogether | `diagonal-neighbour-mostly-below` | `opens` |
| gives way to a neighbour altogether | `exactly-twenty-four-is-enough` | `area` `reports` |
| gives way to a neighbour altogether | `neighbour-disabled-and-followed` | `readings` |
| gives way to a neighbour altogether | `many-after-one-change` | `sizes` |
| cuts both sides for a diagonal neighbour | `diagonal-neighbour-off-to-the-side` | `opens` |
| cuts both sides for a diagonal neighbour | `diagonal-neighbour-mostly-below` | `opens` |
| always cuts across for a diagonal neighbour | `diagonal-neighbour-mostly-below` | `opens` |
| lies over ordinary links | `a-broken-link-is-an-ordinary-neighbour` | `opens` |
| lies over ordinary links | `beside-an-ordinary-link` | `free` |
| lies over ordinary links | `under-an-ordinary-link` | `free` |
| lies over ordinary links | `ordinary-link-that-touches-the-words` | `opens` `free` |
| lies over ordinary links | `neighbour-hidden` | `readings` |
| lies over ordinary links | `neighbour-inert` | `readings` |
| lies over fields and labels | `beside-a-field` | `free` |
| lies over fields and labels | `beside-the-label-of-a-field` | `free` |
| ends halfway beside anything else | `a-broken-link-is-an-ordinary-neighbour` | `opens` |
| ends halfway beside anything else | `beside-an-ordinary-link` | `opens` |
| ends halfway beside anything else | `beside-a-field` | `opens` |
| ends halfway beside anything else | `beside-the-label-of-a-field` | `opens` |
| ends halfway beside anything else | `under-an-ordinary-link` | `opens` |
| ends halfway beside anything else | `own-tree-that-holds-a-button` | `opens` |
| ends halfway beside anything else | `something-draggable-beside` | `opens` |
| counts what is disabled as a neighbour | `neighbour-disabled` | `opens` |
| counts what is disabled as a neighbour | `neighbour-disabled-from-the-start` | `opens` |
| counts what is disabled as a neighbour | `neighbour-disabled-and-followed` | `opens` |
| counts what is disabled as a neighbour | `a-turned-off-button-within-a-small-area` | `area` |
| counts what is hidden as a neighbour | `neighbour-hidden` | `opens` |
| counts what is hidden as a neighbour | `neighbour-shown` | `readings` |
| counts what is hidden as a neighbour | `where-a-hidden-button-would-stand` | `followed` `linkClicks` |
| counts what is inert as a neighbour | `neighbour-inert` | `opens` |
| counts what is inert as a neighbour | `on-an-inert-button` | `followed` `linkClicks` |
| does not see into a part with a tree of its own | `own-tree-that-holds-a-button` | `opens` |
| counts every part with a tree of its own | `own-tree-with-neither` | `opens` |
| does not count a part with a tree of its own that only takes the focus | `own-tree-that-takes-the-focus` | `opens` |
| ends halfway beside a broken link | `a-broken-link-is-an-ordinary-neighbour` | `opens` |
| tells nothing when too little is left | `less-than-twenty-four-wide` | `reports` |
| tells nothing when too little is left | `less-than-twenty-four-high` | `reports` |
| tells nothing when too little is left | `numbers-in-a-line-are-a-note` | `reports` |
| tells nothing when too little is left | `the-middle-of-three-numbers-is-a-note` | `reports` |
| tells nothing when too little is left | `a-button-in-a-line-is-a-warning` | `reports` |
| tells nothing when too little is left | `told-once-after-changes` | `readings` `reports` |
| tells at every change | `told-once-after-changes` | `reports` |
| names only the one that is too small | `less-than-twenty-four-wide` | `reports` |
| names only the one that is too small | `less-than-twenty-four-high` | `reports` |
| names only the one that is too small | `numbers-in-a-line-are-a-note` | `reports` |
| names only the one that is too small | `the-middle-of-three-numbers-is-a-note` | `reports` |
| names only the one that is too small | `a-button-in-a-line-is-a-warning` | `reports` |
| names only the one that is too small | `told-once-after-changes` | `readings` `reports` |
| always warns, also in a line of text | `numbers-in-a-line-are-a-note` | `reports` |
| always warns, also in a line of text | `the-middle-of-three-numbers-is-a-note` | `reports` |
| calls every link a note | `less-than-twenty-four-wide` | `reports` |
| calls every link a note | `less-than-twenty-four-high` | `reports` |
| calls every link a note | `told-once-after-changes` | `readings` `reports` |
| calls a button in a line a note | `a-button-in-a-line-is-a-warning` | `reports` |
| tells at exactly 24 | `exactly-twenty-four-is-enough` | `reports` |
| moves things apart when they are too close | `numbers-in-a-line-are-a-note` | `moved` |
| moves things apart when they are too close | `the-middle-of-three-numbers-is-a-note` | `moved` |
| moves things apart when they are too close | `told-once-after-changes` | `placed` |
| names the neighbour that comes after | `the-middle-of-three-numbers-is-a-note` | `reports` |
| lets an edge cut the area | `left-edge-of-the-window` | `area` `opens` |
| lets an edge cut the area | `right-edge-of-the-window` | `area` `opens` |
| lets an edge cut the area | `top-edge-of-the-window` | `area` `opens` |
| lets an edge cut the area | `bottom-edge-of-the-window` | `area` `opens` |
| lets an edge cut the area | `left-edge-of-a-box-that-scrolls` | `area` `opens` |
| lets an edge cut the area | `right-edge-of-a-box-that-scrolls` | `area` `opens` |
| lets an edge cut the area | `top-edge-of-a-box-that-scrolls` | `area` `opens` |
| lets an edge cut the area | `bottom-edge-of-a-box-that-scrolls` | `area` `opens` |
| lets an edge cut the area | `left-edge-of-a-box-that-cuts-off` | `area` `opens` |
| lets an edge cut the area | `right-edge-of-a-box-that-cuts-off` | `area` `opens` |
| lets an edge cut the area | `top-edge-of-a-box-that-cuts-off` | `area` `opens` |
| lets an edge cut the area | `bottom-edge-of-a-box-that-cuts-off` | `area` `opens` |
| lets an edge cut the area | `start-edge-from-right-to-left` | `area` |
| lets an edge cut the area | `end-edge-from-right-to-left` | `area` |
| lets an edge cut the area | `box-scrolled` | `opens` `area` |
| lets the area give something to scroll | `less-than-twenty-four-wide` | `reports` |
| lets the area give something to scroll | `less-than-twenty-four-high` | `reports` |
| lets the area give something to scroll | `numbers-in-a-line-are-a-note` | `reports` |
| lets the area give something to scroll | `a-button-in-a-line-is-a-warning` | `reports` |
| lets the area give something to scroll | `told-once-after-changes` | `readings` `reports` |
| lets the area give something to scroll | `left-edge-of-the-window` | `opens` `newScroll` |
| lets the area give something to scroll | `right-edge-of-the-window` | `opens` `newScroll` |
| lets the area give something to scroll | `top-edge-of-the-window` | `opens` `newScroll` |
| lets the area give something to scroll | `bottom-edge-of-the-window` | `opens` `newScroll` |
| lets the area give something to scroll | `left-edge-of-a-box-that-scrolls` | `opens` `newScroll` |
| lets the area give something to scroll | `right-edge-of-a-box-that-scrolls` | `opens` `newScroll` |
| lets the area give something to scroll | `top-edge-of-a-box-that-scrolls` | `opens` `newScroll` |
| lets the area give something to scroll | `bottom-edge-of-a-box-that-scrolls` | `opens` `newScroll` |
| lets the area give something to scroll | `left-edge-of-a-box-that-cuts-off` | `opens` `newScroll` |
| lets the area give something to scroll | `right-edge-of-a-box-that-cuts-off` | `opens` `newScroll` |
| lets the area give something to scroll | `top-edge-of-a-box-that-cuts-off` | `opens` `newScroll` |
| lets the area give something to scroll | `bottom-edge-of-a-box-that-cuts-off` | `opens` `newScroll` |
| lets the area give something to scroll | `start-edge-from-right-to-left` | `newScroll` |
| lets the area give something to scroll | `end-edge-from-right-to-left` | `newScroll` |
| lets the area give something to scroll | `box-lower-than-the-size` | `area` `opens` `newScroll` |
| lets the area give something to scroll | `box-narrower-than-the-size` | `area` `newScroll` |
| lets the area give something to scroll | `box-scrolled` | `opens` |
| moves the words away from an edge | `numbers-in-a-line-are-a-note` | `moved` |
| moves the words away from an edge | `left-edge-of-the-window` | `moved` |
| moves the words away from an edge | `right-edge-of-the-window` | `moved` |
| reaches out of a box that cuts off | `less-than-twenty-four-wide` | `reports` |
| reaches out of a box that cuts off | `less-than-twenty-four-high` | `reports` |
| reaches out of a box that cuts off | `numbers-in-a-line-are-a-note` | `reports` |
| reaches out of a box that cuts off | `a-button-in-a-line-is-a-warning` | `reports` |
| reaches out of a box that cuts off | `told-once-after-changes` | `readings` `reports` |
| reaches out of a box that cuts off | `left-edge-of-a-box-that-scrolls` | `opens` |
| reaches out of a box that cuts off | `right-edge-of-a-box-that-scrolls` | `opens` |
| reaches out of a box that cuts off | `top-edge-of-a-box-that-scrolls` | `opens` |
| reaches out of a box that cuts off | `bottom-edge-of-a-box-that-scrolls` | `opens` |
| reaches out of a box that cuts off | `left-edge-of-a-box-that-cuts-off` | `opens` |
| reaches out of a box that cuts off | `right-edge-of-a-box-that-cuts-off` | `opens` |
| reaches out of a box that cuts off | `top-edge-of-a-box-that-cuts-off` | `opens` |
| reaches out of a box that cuts off | `bottom-edge-of-a-box-that-cuts-off` | `opens` |
| reaches out of a box that cuts off | `box-lower-than-the-size` | `area` `opens` |
| reaches out of a box that cuts off | `box-narrower-than-the-size` | `area` |
| reaches out of a box that cuts off | `box-scrolled` | `opens` |
| keeps its full size where there is no room | `box-lower-than-the-size` | `area` `opens` |
| keeps its full size where there is no room | `box-narrower-than-the-size` | `area` |
| covers the row with a mouse too | `mouse-keeps-the-ordinary-area` | `opens` |
| covers the row with a mouse too | `mouse-selects-the-text-of-the-row` | `selected` |
| covers the row with a mouse too | `a-value-of-row-that-is-not-known` | `opens` |
| never covers the row | `touch-covers-a-list-item` | `opens` |
| never covers the row | `touch-covers-a-table-row` | `opens` |
| never covers the row | `touch-covers-a-marked-row` | `opens` |
| never covers the row | `the-closest-row` | `opens` |
| never covers the row | `press-in-the-row-follows-once` | `followed` `clicks` |
| never covers the row | `the-row-is-the-link-itself` | `offers` `followed` |
| never covers the row | `always-covers-with-a-mouse` | `opens` |
| never covers the row | `another-link-in-the-row-stays-free` | `opens` |
| never covers the row | `another-link-stays-free-with-always` | `opens` |
| never covers the row | `another-press-area-in-the-row-stays-free` | `opens` |
| never covers the row | `two-rows-in-one-row` | `opens` |
| never covers the row | `under-a-head-that-stays` | `readings` `opens` |
| never covers the row | `row-taken-off` | `readings` |
| never covers the row | `row-with-a-thing-shown-on-hover` | `followed` `linkClicks` |
| never covers the row | `row-with-a-thing-still-moving` | `followed` `linkClicks` |
| never covers the row | `a-turned-off-button-in-the-row` | `followed` `linkClicks` |
| never covers the row | `a-badge-that-only-stands-in-the-row` | `followed` `linkClicks` |
| never covers the row | `a-badge-in-a-corner-of-the-row` | `followed` `linkClicks` |
| never covers the row | `something-in-the-row-over-the-words` | `followed` `linkClicks` |
| never covers the row | `something-from-outside-over-the-row` | `followed` `linkClicks` |
| covers no table row | `touch-covers-a-table-row` | `opens` |
| covers no table row | `words-on-two-lines-cover-the-row` | `opens` |
| covers no marked row | `touch-covers-a-marked-row` | `opens` |
| takes the outermost row | `the-closest-row` | `opens` |
| lays the row over what else can be pressed | `another-link-in-the-row-stays-free` | `opens` `free` |
| lays the row over what else can be pressed | `another-link-stays-free-with-always` | `opens` `free` |
| lays the row over what else can be pressed | `a-badge-in-a-corner-of-the-row` | `followed` `linkClicks` |
| lays the row over another press area | `another-press-area-in-the-row-stays-free` | `opens` |
| lays the row over another press area | `two-rows-in-one-row` | `opens` `area` |
| gives each of two rows the whole row | `two-rows-in-one-row` | `opens` |
| says nothing of a second row | `two-rows-in-one-row` | `warned` |
| says nothing when there is no row | `no-row-to-cover` | `warned` |
| takes an unknown value of row as always | `a-value-of-row-that-is-not-known` | `opens` |
| does not warn about an unknown value of row | `a-value-of-row-that-is-not-known` | `warned` |
| follows the link when text is dragged over | `mouse-selects-the-text-of-the-row` | `followed` |
| follows the link when text is dragged over | `dragging-with-always-follows-nothing` | `followed` `clicks` |
| keeps the text from being selected | `mouse-selects-the-text-of-the-row` | `selected` |
| lifts the row over what stays in place | `under-a-head-that-stays` | `opens` |
| keeps the row when row is taken off | `row-taken-off` | `opens` |
| follows the row by a script | `press-in-the-row-follows-once` | `openedByScript` |
| follows the row by a script | `the-row-is-the-link-itself` | `offers` `followed` `openedByScript` |
| follows the row by a script | `row-with-a-thing-shown-on-hover` | `passedOn` |
| follows the row by a script | `row-with-a-thing-still-moving` | `passedOn` |
| follows the row by a script | `a-turned-off-button-in-the-row` | `passedOn` |
| follows the row by a script | `a-badge-that-only-stands-in-the-row` | `passedOn` |
| follows the row by a script | `a-badge-in-a-corner-of-the-row` | `passedOn` |
| follows the row by a script | `something-in-the-row-over-the-words` | `passedOn` |
| follows the row by a script | `something-from-outside-over-the-row` | `passedOn` |
| is right only a frame later | `size-changed` | `area` |
| is right only a frame later | `neighbour-disabled` | `opens` |
| is right only a frame later | `neighbour-hidden` | `opens` |
| is right only a frame later | `neighbour-inert` | `opens` |
| is right only a frame later | `row-taken-off` | `opens` |
| is right only a frame later | `words-change` | `opens` |
| is right only a frame later | `window-made-narrower` | `opens` |
| is right only a frame later | `typeface-made-larger` | `opens` |
| is right only a frame later | `broken-then-on-one-line` | `opens` `area` |
| is right only a frame later | `neighbour-added` | `opens` |
| is right only a frame later | `neighbour-taken-away` | `opens` |
| is right only a frame later | `neighbour-disabled-and-followed` | `opens` |
| is right only a frame later | `neighbour-shown` | `opens` |
| is right only a frame later | `box-scrolled` | `opens` `area` |
| is right only a frame later | `after-a-movement` | `opens` |
| is right only a frame later | `many-after-one-change` | `sizes` |
| is right only a frame later | `works-without-script` | `opens` |
| is right only a frame later | `a-second-link-comes` | `area` |
| is right only a frame later | `link-given-later` | `opens` `area` |
| does not follow new words | `words-change` | `opens` |
| does not follow the size of the window | `window-made-narrower` | `opens` |
| does not follow the size of the window | `broken-then-on-one-line` | `opens` `area` |
| does not follow the typeface | `typeface-made-larger` | `opens` |
| does not follow a neighbour that is added | `neighbour-added` | `opens` |
| does not follow a neighbour that is taken away | `neighbour-taken-away` | `opens` |
| does not follow a neighbour that is disabled | `neighbour-disabled` | `opens` |
| does not follow a neighbour that is disabled | `neighbour-disabled-and-followed` | `opens` |
| does not follow a neighbour that is shown | `neighbour-shown` | `opens` |
| does not follow a box that is scrolled | `box-scrolled` | `opens` `area` |
| does not follow after a movement | `after-a-movement` | `opens` |
| follows only the first 100 areas | `many-after-one-change` | `sizes` |
| draws the area only with a script and the link with it | `works-without-script` | `followed` |
| widens what has no link | `no-link-inside` | `opens` |
| widens what has no link | `link-given-later` | `readings` |
| widens the first of two links | `two-links-inside` | `opens` `area` |
| widens the first of two links | `a-second-link-comes` | `area` |
| says nothing of a wrong number of links | `no-link-inside` | `warned` |
| says nothing of a wrong number of links | `two-links-inside` | `warned` |
| says nothing of a wrong number of links | `a-second-link-comes` | `warned` |
| does not notice a link that comes later | `link-given-later` | `opens` `area` |
| does not notice a second link that comes | `a-second-link-comes` | `area` `warned` |
| takes a label round the link for no neighbour | `a-label-round-the-link` | `readings` `opens` `area` `followed` `linkClicks` |
| takes a summary round the link for no neighbour | `a-summary-round-the-link` | `readings` `opens` `area` `followed` `linkClicks` |
| takes what can be dragged for no neighbour | `something-draggable-beside` | `opens` `free` |
| takes a card that holds the link for a neighbour | `a-draggable-card-holds-the-link` | `opens` `area` `followed` `linkClicks` |
| does not look at the press | `shown-on-hover-takes-the-press` | `readings` `followed` `linkClicks` |
| does not look at the press | `shown-on-focus-takes-the-press` | `readings` `followed` `linkClicks` |
| does not look at the press | `still-moving-under-the-finger` | `readings` `followed` `linkClicks` |
| does not look at the press | `something-laid-over-the-area` | `readings` `followed` `linkClicks` |
| does not look at the press | `under-a-scaled-box` | `readings` `followed` `linkClicks` |
| does not look at the press | `row-with-a-thing-shown-on-hover` | `readings` `followed` `linkClicks` |
| does not look at the press | `row-with-a-thing-still-moving` | `readings` `followed` `linkClicks` |
| does not look at the press | `a-turned-off-button-in-the-row` | `readings` `followed` `linkClicks` |
| does not look at the press | `a-turned-off-button-within-a-small-area` | `readings` `followed` `linkClicks` |
| does not look at the press | `a-badge-out-of-the-flow-beside-a-small-link` | `readings` `followed` `linkClicks` |
| does not look at the press | `something-in-the-row-over-the-words` | `readings` `followed` `linkClicks` |
| does not look at the press | `something-from-outside-over-the-row` | `readings` `followed` `linkClicks` |
| looks only for buttons and links at the press | `still-moving-under-the-finger` | `readings` `followed` `linkClicks` |
| looks only for buttons and links at the press | `something-laid-over-the-area` | `readings` `followed` `linkClicks` |
| looks only for buttons and links at the press | `row-with-a-thing-still-moving` | `readings` `followed` `linkClicks` |
| looks only for buttons and links at the press | `a-badge-out-of-the-flow-beside-a-small-link` | `readings` `followed` `linkClicks` |
| looks only for buttons and links at the press | `something-in-the-row-over-the-words` | `readings` `followed` `linkClicks` |
| looks only for buttons and links at the press | `something-from-outside-over-the-row` | `readings` `followed` `linkClicks` |
| lets its area beat what is laid over it | `something-laid-over-the-area` | `readings` `followed` `linkClicks` |
| lets its area beat what is laid over it | `something-in-the-row-over-the-words` | `readings` `followed` `linkClicks` |
| lets its area beat what is laid over it | `something-from-outside-over-the-row` | `readings` `followed` `linkClicks` |
| does not look at a press on a row area | `row-with-a-thing-shown-on-hover` | `readings` `followed` `linkClicks` |
| does not look at a press on a row area | `row-with-a-thing-still-moving` | `readings` `followed` `linkClicks` |
| does not look at a press on a row area | `a-turned-off-button-in-the-row` | `readings` `followed` `linkClicks` |
| does not look at a press on a row area | `something-from-outside-over-the-row` | `readings` `followed` `linkClicks` |
| passes a press on by a script where it gives way | `shown-on-hover-takes-the-press` | `passedOn` |
| passes a press on by a script where it gives way | `shown-on-focus-takes-the-press` | `passedOn` |
| passes a press on by a script where it gives way | `still-moving-under-the-finger` | `passedOn` |
| passes a press on by a script where it gives way | `something-laid-over-the-area` | `passedOn` |
| passes a press on by a script where it gives way | `under-a-scaled-box` | `passedOn` |
| passes a press on by a script where it gives way | `row-with-a-thing-shown-on-hover` | `passedOn` |
| passes a press on by a script where it gives way | `row-with-a-thing-still-moving` | `passedOn` |
| passes a press on by a script where it gives way | `a-badge-out-of-the-flow-beside-a-small-link` | `passedOn` |
| passes a press on by a script where it gives way | `something-in-the-row-over-the-words` | `passedOn` |
| passes a press on by a script where it gives way | `something-from-outside-over-the-row` | `passedOn` |
| stays without its area after it gave way | `shown-on-hover-takes-the-press` | `followed` `linkClicks` |
| stays without its area after it gave way | `shown-on-focus-takes-the-press` | `followed` `linkClicks` |
| stays without its area after it gave way | `still-moving-under-the-finger` | `followed` `linkClicks` |
| stays without its area after it gave way | `something-laid-over-the-area` | `followed` `linkClicks` |
| stays without its area after it gave way | `under-a-scaled-box` | `followed` `linkClicks` |
| stays without its area after it gave way | `row-with-a-thing-shown-on-hover` | `followed` `linkClicks` |
| stays without its area after it gave way | `row-with-a-thing-still-moving` | `followed` `linkClicks` |
| stays without its area after it gave way | `a-turned-off-button-in-the-row` | `followed` `linkClicks` |
| stays without its area after it gave way | `a-turned-off-button-within-a-small-area` | `area` `followed` `linkClicks` |
| stays without its area after it gave way | `a-badge-out-of-the-flow-beside-a-small-link` | `followed` `linkClicks` |
| stays without its area after it gave way | `something-in-the-row-over-the-words` | `followed` `linkClicks` |
| stays without its area after it gave way | `something-from-outside-over-the-row` | `followed` `linkClicks` |
| gives way at a press on the words too | `a-label-round-the-link` | `followed` `linkClicks` |
| gives way at a press on the words too | `a-summary-round-the-link` | `followed` `linkClicks` |
| opens the link from a button that is turned off | `a-turned-off-button-in-the-row` | `readings` `followed` `linkClicks` |
| opens the link from a button that is turned off | `a-turned-off-button-within-a-small-area` | `readings` `followed` `linkClicks` |
| holds back a press where something hidden or inert stands | `where-a-hidden-button-would-stand` | `followed` `linkClicks` |
| holds back a press where something hidden or inert stands | `on-an-inert-button` | `followed` `linkClicks` |
| counts a badge in the row as laid over | `a-badge-that-only-stands-in-the-row` | `followed` `linkClicks` |
| counts a badge in the row as laid over | `a-badge-in-a-corner-of-the-row` | `followed` `linkClicks` |
| misses what lies over the words inside the row | `something-in-the-row-over-the-words` | `readings` `followed` `linkClicks` |
| counts only what covers the words as laid over | `something-laid-over-the-area` | `readings` `followed` `linkClicks` |
| counts only what covers the words as laid over | `a-badge-out-of-the-flow-beside-a-small-link` | `readings` `followed` `linkClicks` |
| counts only what covers the words as laid over | `something-from-outside-over-the-row` | `readings` `followed` `linkClicks` |
| lets a badge that covers no words through at a small link too | `a-badge-out-of-the-flow-beside-a-small-link` | `readings` `followed` `linkClicks` |
| passes presses on by a script | `a-button-press-is-not-passed-on` | `passedOn` |
| passes presses on by a script | `a-hidden-button-in-the-row` | `passedOn` |
| passes presses on by a script | `an-inert-button-in-the-row` | `passedOn` |
| gives a button no larger area | `a-button-press-is-not-passed-on` | `clicks` |
| makes the area 24 by default | `a-button-press-is-not-passed-on` | `clicks` |
| makes the area 24 by default | `size-set-by-script` | `readings` |
| makes the area 24 by default | `after-an-ordinary-link` | `opens` |
| makes the area 24 by default | `below-an-ordinary-link` | `opens` |
| makes the area 24 by default | `neighbour-enabled` | `readings` |
| makes the area 24 by default | `a-link-in-a-laid-over-box` | `opens` `followed` `linkClicks` |
| takes no size from the page | `size-set-by-script` | `area` |
| keeps the size it first had | `size-set-by-script` | `area` |
| makes the area no higher than the words | `a-button-press-is-not-passed-on` | `clicks` |
| makes the area no higher than the words | `size-set-by-script` | `readings` `area` |
| makes the area no higher than the words | `below-an-ordinary-link` | `opens` |
| makes the area no higher than the words | `a-link-in-a-laid-over-box` | `opens` |
| lets a later area lie over an earlier one | `told-when-a-neighbour-comes` | `reports` |
| lies over ordinary links | `after-an-ordinary-link` | `opens` `free` |
| lies over ordinary links | `below-an-ordinary-link` | `opens` `free` |
| ends halfway beside anything else | `after-an-ordinary-link` | `opens` |
| ends halfway beside anything else | `below-an-ordinary-link` | `opens` |
| counts what is disabled as a neighbour | `neighbour-enabled` | `readings` |
| tells nothing when too little is left | `told-when-a-neighbour-comes` | `reports` |
| names only the one that is too small | `told-when-a-neighbour-comes` | `reports` |
| calls every link a note | `told-when-a-neighbour-comes` | `reports` |
| lets the area give something to scroll | `told-when-a-neighbour-comes` | `reports` |
| reaches out of a box that cuts off | `told-when-a-neighbour-comes` | `reports` |
| never covers the row | `always-covers-with-touch` | `opens` |
| never covers the row | `a-button-and-a-field-in-the-row-stay-free` | `opens` |
| never covers the row | `each-row-has-its-area` | `opens` |
| never covers the row | `row-set-by-script` | `opens` |
| never covers the row | `row-always-set-by-script` | `opens` |
| never covers the row | `row-taken-off-by-script` | `readings` |
| never covers the row | `a-hidden-button-in-the-row` | `followed` `linkClicks` |
| never covers the row | `an-inert-button-in-the-row` | `followed` `linkClicks` |
| lays the row over what else can be pressed | `a-button-and-a-field-in-the-row-stay-free` | `opens` `free` |
| keeps the row when row is taken off | `row-taken-off-by-script` | `opens` |
| follows the row by a script | `a-hidden-button-in-the-row` | `passedOn` |
| follows the row by a script | `an-inert-button-in-the-row` | `passedOn` |
| is right only a frame later | `size-set-by-script` | `area` |
| is right only a frame later | `neighbour-enabled` | `opens` |
| is right only a frame later | `told-when-a-neighbour-comes` | `reports` |
| is right only a frame later | `row-set-by-script` | `opens` |
| is right only a frame later | `row-always-set-by-script` | `opens` |
| is right only a frame later | `row-taken-off-by-script` | `opens` |
| does not follow a neighbour that is added | `told-when-a-neighbour-comes` | `reports` |
| widens the first of two links | `a-link-and-a-button-inside` | `opens` `area` |
| says nothing of a wrong number of links | `a-link-and-a-button-inside` | `warned` |
| holds back a press where something hidden or inert stands | `a-hidden-button-in-the-row` | `followed` `linkClicks` |
| holds back a press where something hidden or inert stands | `an-inert-button-in-the-row` | `followed` `linkClicks` |
| counts only the links inside | `a-link-and-a-button-inside` | `opens` `area` `warned` |
| passes a button press on by a script | `a-button-press-is-not-passed-on` | `passedOn` |
| takes no size that a script sets | `size-set-by-script` | `area` |
| takes no row that a script sets | `row-set-by-script` | `opens` |
| takes no row that a script sets | `row-always-set-by-script` | `opens` |
| takes no row that a script sets | `row-taken-off-by-script` | `opens` |
| takes an empty row that a script sets for no row | `row-set-by-script` | `opens` |
| does not see an ordinary neighbour before the link | `after-an-ordinary-link` | `opens` `free` |
| does not see an ordinary neighbour before the link | `below-an-ordinary-link` | `opens` `free` |
| does not follow a neighbour that is enabled | `neighbour-enabled` | `opens` |
| tells only when the page is built | `told-when-a-neighbour-comes` | `reports` |
| takes always for the mouse only | `always-covers-with-touch` | `opens` |
| lays the row over buttons and fields | `a-button-and-a-field-in-the-row-stay-free` | `opens` `free` |
| gives only one row of the page its area | `each-row-has-its-area` | `opens` |
| holds back a row press where something hidden or inert stands | `a-hidden-button-in-the-row` | `followed` `linkClicks` |
| holds back a row press where something hidden or inert stands | `an-inert-button-in-the-row` | `followed` `linkClicks` |
| takes a laid-over box that holds the link for one laid over it | `a-link-in-a-laid-over-box` | `followed` `linkClicks` |
| never covers the row | `an-unknown-value-of-row-on-touch` | `opens` |
| does not warn about an unknown value of row | `an-unknown-value-of-row-on-touch` | `warned` |
| takes an unknown row value as no row | `an-unknown-value-of-row-on-touch` | `opens` |
| passes presses on by a script | `a-panel-in-the-row-beside-the-words` | `passedOn` |
| never covers the row | `a-panel-in-the-row-beside-the-words` | `followed` `linkClicks` |
| lays the row over what else can be pressed | `a-panel-in-the-row-beside-the-words` | `followed` `linkClicks` |
| follows the row by a script | `a-panel-in-the-row-beside-the-words` | `passedOn` |
| counts a badge in the row as laid over | `a-panel-in-the-row-beside-the-words` | `followed` `linkClicks` |
| counts a panel in the row as laid over wherever it stands | `a-panel-in-the-row-beside-the-words` | `followed` `linkClicks` |
| passes presses on by a script | `something-from-outside-in-the-same-grid-place` | `passedOn` |
| passes presses on by a script | `something-in-the-row-in-the-same-grid-place` | `passedOn` |
| passes presses on by a script | `something-from-outside-moved-from-its-place` | `passedOn` |
| passes presses on by a script | `something-in-the-row-moved-from-its-place` | `passedOn` |
| passes presses on by a script | `something-from-outside-moved-by-a-transform` | `passedOn` |
| passes presses on by a script | `something-in-the-row-moved-by-a-transform` | `passedOn` |
| passes presses on by a script | `something-in-the-row-out-of-the-flow-at-the-row-end` | `passedOn` |
| clicks the link a second time | `something-from-outside-in-the-same-grid-place` | `linkClicks` |
| clicks the link a second time | `something-in-the-row-in-the-same-grid-place` | `linkClicks` |
| clicks the link a second time | `something-from-outside-moved-from-its-place` | `linkClicks` |
| clicks the link a second time | `something-in-the-row-moved-from-its-place` | `linkClicks` |
| clicks the link a second time | `something-from-outside-moved-by-a-transform` | `linkClicks` |
| clicks the link a second time | `something-in-the-row-moved-by-a-transform` | `linkClicks` |
| clicks the link a second time | `something-in-the-row-out-of-the-flow-at-the-row-end` | `linkClicks` |
| never covers the row | `something-from-outside-in-the-same-grid-place` | `followed` `linkClicks` |
| never covers the row | `something-in-the-row-in-the-same-grid-place` | `followed` `linkClicks` |
| never covers the row | `something-from-outside-moved-from-its-place` | `followed` `linkClicks` |
| never covers the row | `something-in-the-row-moved-from-its-place` | `followed` `linkClicks` |
| never covers the row | `something-from-outside-moved-by-a-transform` | `followed` `linkClicks` |
| never covers the row | `something-in-the-row-moved-by-a-transform` | `followed` `linkClicks` |
| never covers the row | `something-in-the-row-out-of-the-flow-at-the-row-end` | `followed` `linkClicks` |
| lays the row over what else can be pressed | `something-in-the-row-in-the-same-grid-place` | `followed` `linkClicks` |
| lays the row over what else can be pressed | `something-in-the-row-moved-from-its-place` | `followed` `linkClicks` |
| lays the row over what else can be pressed | `something-in-the-row-moved-by-a-transform` | `followed` `linkClicks` |
| lays the row over what else can be pressed | `something-in-the-row-out-of-the-flow-at-the-row-end` | `followed` `linkClicks` |
| follows the row by a script | `something-from-outside-in-the-same-grid-place` | `passedOn` |
| follows the row by a script | `something-in-the-row-in-the-same-grid-place` | `passedOn` |
| follows the row by a script | `something-from-outside-moved-from-its-place` | `passedOn` |
| follows the row by a script | `something-in-the-row-moved-from-its-place` | `passedOn` |
| follows the row by a script | `something-from-outside-moved-by-a-transform` | `passedOn` |
| follows the row by a script | `something-in-the-row-moved-by-a-transform` | `passedOn` |
| follows the row by a script | `something-in-the-row-out-of-the-flow-at-the-row-end` | `passedOn` |
| does not look at the press | `something-from-outside-in-the-same-grid-place` | `readings` `followed` `linkClicks` |
| does not look at the press | `something-from-outside-moved-from-its-place` | `readings` `followed` `linkClicks` |
| does not look at the press | `something-from-outside-moved-by-a-transform` | `readings` `followed` `linkClicks` |
| looks only for buttons and links at the press | `something-from-outside-in-the-same-grid-place` | `readings` `followed` `linkClicks` |
| looks only for buttons and links at the press | `something-from-outside-moved-from-its-place` | `readings` `followed` `linkClicks` |
| looks only for buttons and links at the press | `something-from-outside-moved-by-a-transform` | `readings` `followed` `linkClicks` |
| lets its area beat what is laid over it | `something-from-outside-in-the-same-grid-place` | `readings` `followed` `linkClicks` |
| lets its area beat what is laid over it | `something-from-outside-moved-from-its-place` | `readings` `followed` `linkClicks` |
| lets its area beat what is laid over it | `something-from-outside-moved-by-a-transform` | `readings` `followed` `linkClicks` |
| does not look at a press on a row area | `something-from-outside-in-the-same-grid-place` | `readings` `followed` `linkClicks` |
| does not look at a press on a row area | `something-from-outside-moved-from-its-place` | `readings` `followed` `linkClicks` |
| does not look at a press on a row area | `something-from-outside-moved-by-a-transform` | `readings` `followed` `linkClicks` |
| passes a press on by a script where it gives way | `something-from-outside-in-the-same-grid-place` | `passedOn` |
| passes a press on by a script where it gives way | `something-from-outside-moved-from-its-place` | `passedOn` |
| passes a press on by a script where it gives way | `something-from-outside-moved-by-a-transform` | `passedOn` |
| stays without its area after it gave way | `something-from-outside-in-the-same-grid-place` | `followed` `linkClicks` |
| stays without its area after it gave way | `something-from-outside-moved-from-its-place` | `followed` `linkClicks` |
| stays without its area after it gave way | `something-from-outside-moved-by-a-transform` | `followed` `linkClicks` |
| counts a badge in the row as laid over | `something-in-the-row-in-the-same-grid-place` | `followed` `linkClicks` |
| counts a badge in the row as laid over | `something-in-the-row-moved-from-its-place` | `followed` `linkClicks` |
| counts a badge in the row as laid over | `something-in-the-row-moved-by-a-transform` | `followed` `linkClicks` |
| counts a badge in the row as laid over | `something-in-the-row-out-of-the-flow-at-the-row-end` | `followed` `linkClicks` |
| counts only what covers the words as laid over | `something-from-outside-in-the-same-grid-place` | `readings` `followed` `linkClicks` |
| counts only what covers the words as laid over | `something-from-outside-moved-from-its-place` | `readings` `followed` `linkClicks` |
| counts only what covers the words as laid over | `something-from-outside-moved-by-a-transform` | `readings` `followed` `linkClicks` |
| counts a panel in the row as laid over wherever it stands | `something-in-the-row-in-the-same-grid-place` | `followed` `linkClicks` |
| counts a panel in the row as laid over wherever it stands | `something-in-the-row-moved-from-its-place` | `followed` `linkClicks` |
| counts a panel in the row as laid over wherever it stands | `something-in-the-row-moved-by-a-transform` | `followed` `linkClicks` |
| counts a panel in the row as laid over wherever it stands | `something-in-the-row-out-of-the-flow-at-the-row-end` | `followed` `linkClicks` |
| counts from outside the row only what is taken out of the flow | `something-from-outside-in-the-same-grid-place` | `readings` `followed` `linkClicks` |
| counts from outside the row only what is taken out of the flow | `something-from-outside-moved-from-its-place` | `readings` `followed` `linkClicks` |
| counts from outside the row only what is taken out of the flow | `something-from-outside-moved-by-a-transform` | `readings` `followed` `linkClicks` |
| does not see what a grid puts in the same place | `something-from-outside-in-the-same-grid-place` | `readings` `followed` `linkClicks` |
| does not see what is moved from its own place | `something-from-outside-moved-from-its-place` | `readings` `followed` `linkClicks` |
| does not see what a transform brought there | `something-from-outside-moved-by-a-transform` | `readings` `followed` `linkClicks` |
| counts what a grid puts over it inside the row too | `something-in-the-row-in-the-same-grid-place` | `followed` `linkClicks` |
| counts what is moved from its place inside the row too | `something-in-the-row-moved-from-its-place` | `followed` `linkClicks` |
| counts what a transform moved inside the row too | `something-in-the-row-moved-by-a-transform` | `followed` `linkClicks` |
| clicks the link a second time | `a-touch-device-with-a-mouse-keeps-the-row` | `clicks` |
| covers the row with a mouse too | `a-mouse-device-with-touch-keeps-the-mouse-area` | `readings` `opens` `followed` `clicks` |
| covers the row with a mouse too | `words-on-two-lines-with-a-mouse` | `opens` |
| never covers the row | `a-touch-device-with-a-mouse-keeps-the-row` | `readings` `opens` `followed` `clicks` |
| never covers the row | `words-on-two-lines-cover-the-row` | `opens` |
| never covers the row | `words-on-two-lines-with-a-mouse-and-always` | `opens` |
| follows the pointer in use | `a-mouse-device-with-touch-keeps-the-mouse-area` | `opens` `followed` `clicks` |
| follows the pointer in use | `a-touch-device-with-a-mouse-keeps-the-row` | `opens` `followed` `clicks` |
| grows as soon as any touch pointer is there | `a-mouse-device-with-touch-keeps-the-mouse-area` | `readings` `opens` `followed` `clicks` |
| makes the area 24 by default | `a-mouse-device-with-touch-keeps-the-mouse-area` | `area` `followed` `clicks` |
| makes the area no higher than the words | `a-mouse-device-with-touch-keeps-the-mouse-area` | `area` `followed` `clicks` |
| gives no larger area for an empty row where a mouse is the main one of two pointers | `a-mouse-device-with-touch-keeps-the-mouse-area` | `area` `followed` `clicks` |
| covers no row where the words are on two lines | `words-on-two-lines-cover-the-row` | `opens` |
| covers no row where the words are on two lines | `words-on-two-lines-with-a-mouse-and-always` | `opens` |
| covers no row for words on two lines where the pointer is a mouse | `words-on-two-lines-with-a-mouse-and-always` | `opens` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags, the other steps to the page's own input, and
`observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`pressAreaSuite` from `@webeverything/conformance-vectors`. Every case needs a real browser; elsewhere report it as not
run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| PA-1 | `press-outside-the-words-follows-once` `every-side-is-the-link-itself` `control-press-is-a-new-tab` `middle-press-is-a-new-tab` `two-presses-are-two` `name-and-tab-order-stay` `focus-mark-round-the-words` `button-pressed-once` `disabled-button` `a-button-press-is-not-passed-on` | a long press and dragging the link as such (`offers` asks what lies under the point): a driver cannot do them alike everywhere |
| PA-2 | `forty-four-by-default` `another-size` `a-smaller-size` `a-size-that-is-no-number` `size-changed` `nothing-moves-in-a-sentence` `nothing-moves-in-a-table-cell` `words-wider-than-the-size` `words-higher-than-the-size` `broken-over-two-lines` `size-set-by-script` | a `size` of zero or less: the rule says nothing of it |
| PA-3 | `two-side-by-side` `long-words-beside-short-ones` `two-lines-of-text` `three-close-together` `other-sides-are-kept` `diagonal-neighbour-off-to-the-side` `diagonal-neighbour-mostly-below` `beside-an-ordinary-link` `beside-a-field` `beside-the-label-of-a-field` `under-an-ordinary-link` `ordinary-link-that-touches-the-words` `neighbour-disabled` `neighbour-disabled-from-the-start` `neighbour-hidden` `neighbour-inert` `own-tree-that-takes-the-focus` `own-tree-that-holds-a-button` `own-tree-with-neither` `a-broken-link-is-an-ordinary-neighbour` `a-label-round-the-link` `a-summary-round-the-link` `something-draggable-beside` `a-draggable-card-holds-the-link` `after-an-ordinary-link` `below-an-ordinary-link` `neighbour-enabled` | a neighbour that lies over the words; a button whose words are broken over lines: the rule speaks of a link; no drag is made from beside the words: `probe` asks what lies there |
| PA-4 | `less-than-twenty-four-wide` `less-than-twenty-four-high` `numbers-in-a-line-are-a-note` `a-button-in-a-line-is-a-warning` `the-middle-of-three-numbers-is-a-note` `told-once-after-changes` `exactly-twenty-four-is-enough` `told-when-a-neighbour-comes` | the words of the message |
| PA-5 | `left-edge-of-the-window` `right-edge-of-the-window` `top-edge-of-the-window` `bottom-edge-of-the-window` `left-edge-of-a-box-that-scrolls` `right-edge-of-a-box-that-scrolls` `top-edge-of-a-box-that-scrolls` `bottom-edge-of-a-box-that-scrolls` `left-edge-of-a-box-that-cuts-off` `right-edge-of-a-box-that-cuts-off` `top-edge-of-a-box-that-cuts-off` `bottom-edge-of-a-box-that-cuts-off` `start-edge-from-right-to-left` `end-edge-from-right-to-left` `box-lower-than-the-size` `box-narrower-than-the-size` | a box inside a box |
| PA-6 | `touch-covers-a-list-item` `touch-covers-a-table-row` `touch-covers-a-marked-row` `the-closest-row` `words-on-two-lines-cover-the-row` `words-on-two-lines-with-a-mouse` `words-on-two-lines-with-a-mouse-and-always` `press-in-the-row-follows-once` `the-row-is-the-link-itself` `mouse-keeps-the-ordinary-area` `mouse-selects-the-text-of-the-row` `always-covers-with-a-mouse` `dragging-with-always-follows-nothing` `another-link-in-the-row-stays-free` `another-link-stays-free-with-always` `another-press-area-in-the-row-stays-free` `two-rows-in-one-row` `no-row-to-cover` `a-value-of-row-that-is-not-known` `under-a-head-that-stays` `row-taken-off` `always-covers-with-touch` `a-button-and-a-field-in-the-row-stay-free` `each-row-has-its-area` `row-set-by-script` `row-always-set-by-script` `row-taken-off-by-script` `an-unknown-value-of-row-on-touch` `a-mouse-device-with-touch-keeps-the-mouse-area` `a-touch-device-with-a-mouse-keeps-the-row` | a sticky column; selecting by a long press on a touch screen; a pointer that changes while the page is open |
| PA-7 | `words-change` `window-made-narrower` `typeface-made-larger` `neighbour-added` `neighbour-taken-away` `neighbour-disabled-and-followed` `neighbour-shown` `box-scrolled` `after-a-movement` `many-after-one-change` `broken-then-on-one-line` | what the areas are while a movement is going on: the rule asks nothing then |
| PA-8 | `works-without-script` `no-link-inside` `two-links-inside` `a-second-link-comes` `link-given-later` `a-link-and-a-button-inside` | |
| PA-9 | `shown-on-hover-takes-the-press` `shown-on-focus-takes-the-press` `still-moving-under-the-finger` `something-laid-over-the-area` `under-a-scaled-box` `row-with-a-thing-shown-on-hover` `row-with-a-thing-still-moving` `a-turned-off-button-in-the-row` `a-turned-off-button-within-a-small-area` `where-a-hidden-button-would-stand` `on-an-inert-button` `a-badge-that-only-stands-in-the-row` `a-badge-in-a-corner-of-the-row` `a-badge-out-of-the-flow-beside-a-small-link` `a-panel-in-the-row-beside-the-words` `something-in-the-row-over-the-words` `something-from-outside-over-the-row` `a-hidden-button-in-the-row` `an-inert-button-in-the-row` `a-link-in-a-laid-over-box` `something-from-outside-in-the-same-grid-place` `something-in-the-row-in-the-same-grid-place` `something-from-outside-moved-from-its-place` `something-in-the-row-moved-from-its-place` `something-from-outside-moved-by-a-transform` `something-in-the-row-moved-by-a-transform` `something-in-the-row-out-of-the-flow-at-the-row-end` | a thing that the press itself brings up, between down and up, and a long press: a driver cannot place the moment alike everywhere; whether the thing got the press or nothing happened: both are right; a press with the middle button or a key held; `fixed` and `sticky` apart from the head of PA-6: the same words cover them |

Also not graded: PP-3 (the page's duty), colours and their contrast (PP-5): a person looks.
