# Layout roles: how to grade an implementation

Suite: `arrange.vectors.ts`, rules LA-1 to LA-9 of the Arrange page. A case asks only for what can be measured or read
on the drawn page. It never asks for class names, a markup shape or how the arranging is done.

## Words

The **element** is a plain element of the page; the **children** are what is directly in it. A **role** is one of
`stack`, `cluster`, `grid`, `switcher` and `sidebar`. A **setting** is a named value beside the role (web: the role is
`data-arrange`, each setting `data-` and its name). The **room** is the width that the element has. A child is **seen**
when it is drawn where a reader can see it; its **box** is the rectangle in which it is drawn, without outer margins.
A **line** is the seen children whose boxes lie beside each other (their heights overlap). The **start** side is the
left one, and the right one from right to left. The **distance** between two neighbours is the free space between their
boxes: sideways within a line, and from the lowest box of a line to the highest of the next between lines. Every
measurement has 1 CSS pixel of tolerance.

## The page a driver builds

One page with a window of `window` CSS pixels, at least 700 high, that reads left to right, or right to left where
`direction` is `rtl`. Each room of `rooms` is one element in a box of `width` CSS pixels (and `height`, where given: the
element has that height), at the start side of the window, one below the other with free room between them. `settings`
are the settings of the element, `arrange` being the role. `element` says what the element is: a list, a dialog (closed)
or a popover (closed); without it a plain box. `children` are built in that order, each with its `id`, as its `kind`:
`box` (a plain box), `paragraph`, `button`, `picture` (an image whose name is its `id`), `item` (a list item), `dialog` and `popover` (both closed).
A list keeps the room that the browser leaves for its marks, so its children have less than its `width`. The words of a child, and so its name, are its `id`. `width` and `height` are the size that the child needs: it is not drawn narrower unless its role makes it so, and what it
holds does not wrap narrower. A paragraph's and a button's words are one line; a paragraph's words stand at its top, a
button's in its middle. `hidden` is the platform's way of hiding a child, or the role-bearing element when it is on a
room. A child with `holds` is a plain box that holds
those `children` and carries those `settings`. Add no styles beyond what builds this. After `render` and every step that
changes something, the driver waits for one frame.

**The theme of the grading page** is the implementation's own, with these conditions, which a driver checks before it
grades: each step of a list is at least 1 px larger than the one before; every step of `gap` but `none` is under
40 px; a step of `min-cell` is over 60 and under 400 px; one of `threshold` over 100 and under 1200 px; one of
`side-width` over 40 and under 500 px. A theme whose sizes lie outside these, or with a step that grows by less than 1 px,
is graded with one that meets them. One in which a larger step is smaller than the one before isn't replaced: that
breaks LA-2, and the implementation fails. No case names the size of a step. The swept rooms must also be able to tell
the steps of `min-cell` and of `threshold` apart: for any two steps of a list there is a swept width at which the
first line holds another number of children with the one than with the other. A theme for which that is not so (say,
sizes that change with the room so that every step changes the lines at the same width) is graded with one for which it
is. And for at least one step of `threshold` there is a swept width equal to the theme's size of the step for that
width, so that a switch that begins only above the size can be seen. A theme with none (say, sizes that are never a
whole number of pixels) is graded with one that has.

A step may depend on the room (LA-2), including a share of its width with an upper limit. The driver establishes the
theme's minimum cell size separately at each swept width, using the grading theme's definition resolved in a measurement
probe with that room width. It compares this independent size with the drawn grid, rather than deriving it from the
tested grid's column count or carrying a size from one width to another. A driver that cannot establish that size reports
`fitsAsMany` and `neverNarrower` as incomplete. The model's grading theme provides the same calibration as a number or a
function of room width. The sizes of `gap`, `threshold` and `side-width` for a room are established in the same way,
with the probe and not from the implementation's drawing of the case; a key that needs a size the driver can't establish
is reported as incomplete.

## Steps

- `render`: build the page. `script: "off"`: the page runs no script at all.
- `resize-room`: the room takes this `width`; the window stays.
- `change`: the page sets these settings on the element of `room`; `null` takes one away; the word `huge` is one that no
  list has, as are `4px` and the role `pile`.
- `hide`, `remove`: the page hides the child, or takes it out of the page.
- `add`: the page puts this child after the last one.
- `open`: the page opens the dialog or popover that is the element, as the platform does it.
- `page-style`: a rule of the page's own. `value: "distance"`: the distance between the children of the element is
  `amount`, set by a class of the page (`of: "element"`) or by a rule for every element of the page
  (`of: "every element"`). `value: "child-margin"`: the page's class gives `child` that margin before it, in the
  direction in which its neighbours stand. `value: "child-width"`: the page's class gives `child` that width. The page
  writes these rules as pages do; with cascade layers, the layer of the roles comes first.
- `sweep`: the room takes every width from `from` to `to`, in whole pixels, and the driver notes at each what is drawn.
  A driver may take larger steps where nothing changes, as long as it finds every change of the lines to the pixel. With
  two rooms both take each width. Afterwards the room has its own `width` again.
- `keep`: note an amount of the first room to compare with later. `of: "distance"`: the distance between the first two
  neighbours. `of: "side-width"`: the width of the fixed part. `of: "first-lines"`: at each swept width, how many
  children stand in the first line.
- `read`: note now, for `readings`, the keys named in `of`.

No threshold is an amount in a case. The **switching room** is the narrowest swept width at which the children stand
beside each other; a driver finds it with `sweep`.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built page, never
taken from `expect`, and never from what a part says about itself without comparing it with what is drawn. A case with a
key that a driver can't read is reported as incomplete, naming the key, never as passed. With two rooms a key that
is read in one room comes back as one value for `first` and one for `second`. Lists of children are their ids, in the
order in which the page gave them, unless the row says otherwise.

| Key | What it is |
|---|---|
| `readings` | what the `read` steps noted, one entry for each, in order |
| `lines` | the seen children line by line from the top, each line from the start side |
| `linesInside` | the same for the children of the child that has `holds` |
| `oneWidth` | whether all seen children are equally wide |
| `fill` | the children that are as wide as the room |
| `ownWidth` | the children that are as wide as they need |
| `ownHeight` | the children that are as high as they need |
| `narrowest` | the seen child that is the narrowest |
| `sameHeight` | whether in every line all children are equally high |
| `aligned` | for each line of two or more, which of these hold for all its children: `tops` level, `middles` level, `bottoms` level, `words` (the first lines of their words stand on one line; asked only of children with words) |
| `where` | for each line, where the free space beside it is: `whole` none at either side, `start` the line stands at the start side, `end` at the other, `center` the same at both, `elsewhere` |
| `gaps` | the distances between neighbours, compared with each other: `none` each is less than half a pixel (the one place without the 1 px of tolerance, since a step may be 1 px); `even` all are the same and not `none`; `uneven`; nothing where there are no neighbours |
| `distancesAgree` | whether each room has neighbours and every distance in both rooms is the same |
| `larger` | whether the amount that `keep` named is now larger than the one kept, by half a pixel or more. For `first-lines`, which compares each swept width with itself: whether at no width the first line now holds more children than it did, and at one width or more it holds fewer |
| `sameAsKept` | whether it is now the same as the one kept |
| `outer` | whether there is free space in the element above the highest seen child (`top`) and below the lowest (`bottom`): `none` or `some` |
| `extraBefore` | for each child that has a neighbour before it in the order: by how much that distance is more than the smallest such distance, where it is more (the amount is what is measured, wherever it comes from) |
| `pageDistance` | whether every distance is the amount of the page's `distance` rule; nothing before there is one |
| `pageWidths` | the children that have the width that the page's rule gave them |
| `notSeen` | the children in the page that are not seen |
| `hostHidden` | whether the role-bearing element itself is not drawn (no rendered box), independently of its children |
| `outside` | the seen children that reach beyond the room at a side although they need no more than the room |
| `cutOff` | the children of which a part is not drawn because something cuts it off |
| `sideways` | whether the page can be scrolled sideways |
| `untouched` | whether every child is drawn where and as large as in the same page with the element without role and settings |
| `alike` | whether the children of both rooms are drawn alike, taken in order, each by its place in the element and its size; after a `sweep`, at every swept width |
| `sideAsStep` | the seen children that are as wide as the theme's size of the element's `side-width` step (its default where none is set), established for that room |
| `placedByBrowser` | whether the open element stands where and as large as the browser puts the same element without role and settings; both are compared with their children taken out, since a role makes the children, and with them the element, larger or smaller |
| `readOut` | the children in the order in which assistive technology reads them |
| `toldAs` | for each child the role and the name that assistive technology is given, as one text with a blank between; the role is `button`, `paragraph`, `image`, `group` or `listitem`. The name is the accessible name where the role takes one (a button, an image); a paragraph takes none, so for it the words it holds, as they are read |
| `list` | whether the element is still told as a list |
| `marks` | the list items that have their mark drawn |
| `forms` | over the swept widths from narrow to wide, without repeats: `below` (each child in a line of its own), `beside` (all in one line), `mixed`. For a switcher the widths under the theme's size of the `threshold` step for that width are taken first and the others after them, each from narrow to wide: where the size is the same at every width, that is the order from narrow to wide |
| `atTheEdge` | the form one pixel below the switching room, at it, and one pixel above. Switcher, one exception: where the theme's size of the `threshold` step is not more than the switching room at that width, but is more than the width one pixel above at that width, the third is the form at the narrowest swept width above the switching room that is at least the theme's size for that width, and nothing where there is none |
| `oneWidthAlways` | whether at every swept width at which not every child is in a line of its own, all children are equally wide |
| `fitsAsMany` | grid: at each swept width use the theme's minimum cell size resolved for that room width. Whether the first line, holding fewer than all children, has no room for one more such cell and its distance |
| `neverNarrower` | grid: at each swept width use that room's minimum cell size. Whether no cell is narrower than that minimum when the room is at least that wide, and otherwise each cell is as wide as the room |
| `halfAlways` | sidebar: whether at every swept width with the two beside each other the part that is not fixed is at least half of the room |
| `halfAtEdge` | sidebar: at the switching room, about the part that is not fixed. `less`: it is under half of the room. `half`: the two did not stand below each other too long (in a room 2 px narrower, the theme's side width and gap for that room would have left it under half), and it is as wide as the room less the theme's side width and gap for the switching room (within 2 px). `more`: anything else. The fixed part is the first child that is seen, or the second with `side` `end` |
| `besideFromThreshold` | switcher: whether at every swept width the children are `beside` each other exactly when the width is at least the theme's size of the `threshold` step for that width. No tolerance: a threshold between two whole pixels counts from the next one |

## Where the rules leave a choice

- The sizes of the steps are the theme's and may change with the room. So is how many cells a grid puts in a line:
  a case asks only that it is as many as fit with the minimum that the grading theme gives at that room width.
- Where a switcher's children stand below each other, their widths are not asked.
- A `space-between` line with one child is not asked.
- Whether a child that alone needs more than the room reaches beyond it, and whether the page then scrolls sideways, is
  not asked; only that nothing of it is cut off and the other children stay in the room.
- A closed dialog or popover among the children, which has no `hidden`, is not counted for `limit` or for a sidebar's two
  children by any case: LA-9 names `hidden` only.

## Faulty samples

On the model, with the model's own theme, each sample fails exactly the keys of its line, in the case of that line, and
passes every case for which it has no line. In a browser a sample is an implementation with that fault: it MUST fail every
case of its lines, except those that the driver names, each with its reason: with this theme, or in this browser, the fault
changes nothing that the case reads. A sample that fails none of its cases proves nothing and is an error. For each key that
a driver returns, also one returned only in `readings`, at least one sample MUST be seen to fail that key itself in the
browser; a key for which none does is reported as incomplete. Which keys fail depends on the theme and on what the browser
adds.

| Faulty sample | Case | Keys |
|---|---|---|
| arranges an unknown role as a stack | `an-unknown-role-changes-nothing` | `untouched` |
| arranges by the settings without a role | `the-settings-without-a-role-change-nothing` | `untouched` |
| arranges what is inside a child | `what-is-inside-a-child-is-not-arranged` | `linesInside` |
| ignores a role on an element inside | `a-second-role-is-for-an-element-inside` | `linesInside` |
| takes another step where gap is missing | `gap-missing` | `alike` |
| takes another step where gap is missing | `without-a-script` | `gaps` |
| takes another step where gap is missing | `cluster-over-more-than-one-line` | `gaps` |
| takes another step where gap is missing | `cluster-over-more-than-one-line-right-to-left` | `gaps` |
| takes another step where gap is missing | `stack-without-a-script` | `gaps` |
| takes another step where gap is missing | `grid-without-a-script` | `gaps` |
| takes another step where gap is missing | `switcher-without-a-script` | `gaps` |
| takes another step where gap is missing | `sidebar-without-a-script` | `gaps` |
| takes another step where gap is missing | `sidebar-the-other-keeps-half-side-start` | `halfAtEdge` |
| takes another step where gap is missing | `sidebar-the-other-keeps-half-side-end` | `halfAtEdge` |
| takes another step where gap is missing | `sidebar-the-other-keeps-half-side-end-right-to-left` | `halfAtEdge` |
| takes another step where justify is missing | `justify-missing` | `alike` |
| takes another step where align is missing | `align-missing` | `alike` |
| takes another step where min-cell is missing | `min-cell-missing` | `alike` |
| takes another step where equal-height is missing | `equal-height-missing` | `alike` |
| takes another step where equal-height is missing | `grid-cells-of-their-own-height` | `readings` |
| takes another step where equal-height is missing | `grid-cells-of-their-own-height-right-to-left` | `readings` |
| takes another step where threshold is missing | `threshold-missing` | `alike` |
| takes another step where limit is missing | `limit-missing` | `alike` |
| takes another step where side is missing | `side-missing` | `alike` |
| takes another step where side is missing | `sidebar-width-xs-the-same-in-two-rooms` | `sideAsStep` |
| takes another step where side is missing | `sidebar-width-sm-the-same-in-two-rooms` | `sideAsStep` |
| takes another step where side is missing | `sidebar-width-md-the-same-in-two-rooms` | `sideAsStep` |
| takes another step where side is missing | `sidebar-width-lg-the-same-in-two-rooms` | `sideAsStep` |
| takes another step where side is missing | `sidebar-width-xl-the-same-in-two-rooms` | `sideAsStep` |
| takes another step where side is missing | `sidebar-larger-width-never-narrower` | `readings` |
| takes another step where side is missing | `sidebar-width-md-the-same-in-two-rooms-right-to-left` | `sideAsStep` |
| takes another step where side-width is missing | `side-width-missing` | `alike` |
| takes another step where side-width is missing | `sidebar-first-of-three-hidden` | `sideAsStep` |
| takes another step where side-width is missing | `sidebar-last-of-three-hidden-side-end` | `sideAsStep` |
| takes another step where side-width is missing | `sidebar-the-other-keeps-half-side-start` | `halfAtEdge` |
| takes another step where side-width is missing | `sidebar-the-other-keeps-half-side-end` | `halfAtEdge` |
| takes another step where side-width is missing | `sidebar-the-other-keeps-half-side-end-right-to-left` | `halfAtEdge` |
| takes another step where gap is not known | `gap-unknown` | `alike` |
| takes another step where justify is not known | `justify-unknown` | `alike` |
| takes another step where align is not known | `align-unknown` | `alike` |
| takes another step where min-cell is not known | `min-cell-unknown` | `alike` |
| takes another step where equal-height is not known | `equal-height-unknown` | `alike` |
| takes another step where threshold is not known | `threshold-unknown` | `alike` |
| takes another step where limit is not known | `limit-unknown` | `alike` |
| takes another step where limit is not known | `limit-unknown-that-starts-as-a-number` | `alike` |
| takes another step where side is not known | `side-unknown` | `alike` |
| takes another step where side-width is not known | `side-width-unknown` | `alike` |
| ignores the gap | `gap-none` | `gaps` |
| ignores the gap | `gap-steps-never-get-smaller` | `readings` |
| ignores the gap | `stack-gap-taken-away` | `gaps` |
| ignores the gap | `cluster-gap-taken-away` | `gaps` |
| ignores the gap | `grid-gap-taken-away` | `gaps` |
| ignores the gap | `switcher-gap-taken-away` | `gaps` |
| ignores the gap | `sidebar-gap-taken-away` | `gaps` |
| ignores the gap | `gap-missing` | `readings` |
| ignores the gap | `gap-unknown` | `readings` |
| ignores the gap | `stack-paragraphs-with-no-gap` | `gaps` |
| ignores the gap | `cluster-paragraphs-with-no-gap` | `gaps` |
| ignores the gap | `grid-paragraphs-with-no-gap` | `gaps` |
| ignores the gap | `switcher-paragraphs-with-no-gap` | `gaps` |
| ignores the gap | `sidebar-paragraphs-with-no-gap` | `gaps` |
| ignores the gap | `a-width-that-the-page-gives-a-child` | `gaps` |
| draws none as a small gap | `gap-none` | `gaps` |
| draws none as a small gap | `gap-steps-never-get-smaller` | `readings` |
| draws none as a small gap | `stack-gap-taken-away` | `gaps` |
| draws none as a small gap | `cluster-gap-taken-away` | `gaps` |
| draws none as a small gap | `grid-gap-taken-away` | `gaps` |
| draws none as a small gap | `switcher-gap-taken-away` | `gaps` |
| draws none as a small gap | `sidebar-gap-taken-away` | `gaps` |
| draws none as a small gap | `stack-paragraphs-with-no-gap` | `gaps` |
| draws none as a small gap | `cluster-paragraphs-with-no-gap` | `gaps` |
| draws none as a small gap | `grid-paragraphs-with-no-gap` | `gaps` |
| draws none as a small gap | `switcher-paragraphs-with-no-gap` | `gaps` |
| draws none as a small gap | `sidebar-paragraphs-with-no-gap` | `gaps` |
| draws none as a small gap | `a-width-that-the-page-gives-a-child` | `gaps` |
| makes one step of the gap smaller than the one before | `gap-steps-never-get-smaller` | `readings` |
| gives the same gap another size in a stack | `gap-same-step-same-distance` | `distancesAgree` |
| gives the same gap another size in a stack | `stack-gap-steps-as-in-a-cluster` | `readings` |
| lays the gap between lines only | `gap-none` | `readings` |
| lays the gap between lines only | `gap-xs` | `gaps` |
| lays the gap between lines only | `gap-sm` | `gaps` |
| lays the gap between lines only | `gap-md` | `gaps` |
| lays the gap between lines only | `gap-lg` | `gaps` |
| lays the gap between lines only | `gap-xl` | `gaps` |
| lays the gap between lines only | `gap-steps-never-get-smaller` | `readings` `gaps` |
| lays the gap between lines only | `gap-same-step-same-distance` | `distancesAgree` |
| lays the gap between lines only | `cluster-gap-taken-away` | `readings` |
| lays the gap between lines only | `grid-gap-taken-away` | `readings` |
| lays the gap between lines only | `switcher-gap-taken-away` | `readings` |
| lays the gap between lines only | `sidebar-gap-taken-away` | `readings` |
| lays the gap between lines only | `a-value-of-the-page-goes-first` | `pageDistance` |
| lays the gap between lines only | `without-a-script` | `gaps` |
| lays the gap between lines only | `cluster-over-more-than-one-line` | `gaps` |
| lays the gap between lines only | `grid-min-cell-xs` | `fitsAsMany` |
| lays the gap between lines only | `grid-min-cell-sm` | `fitsAsMany` |
| lays the gap between lines only | `grid-min-cell-md` | `fitsAsMany` |
| lays the gap between lines only | `grid-min-cell-lg` | `fitsAsMany` |
| lays the gap between lines only | `grid-min-cell-xl` | `fitsAsMany` |
| lays the gap between lines only | `sidebar-the-other-keeps-half-side-start` | `halfAtEdge` |
| lays the gap between lines only | `sidebar-the-other-keeps-half-side-end` | `halfAtEdge` |
| lays the gap between lines only | `cluster-over-more-than-one-line-right-to-left` | `gaps` |
| lays the gap between lines only | `sidebar-the-other-keeps-half-side-end-right-to-left` | `halfAtEdge` |
| lays the gap between lines only | `grid-without-a-script` | `gaps` |
| lays the gap between lines only | `switcher-without-a-script` | `gaps` |
| lays the gap between lines only | `sidebar-without-a-script` | `gaps` |
| lays the gap between lines only | `stack-gap-steps-as-in-a-cluster` | `readings` |
| keeps a gap at none | `gap-none` | `gaps` |
| keeps a gap at none | `gap-steps-never-get-smaller` | `readings` |
| keeps a gap at none | `stack-gap-taken-away` | `gaps` |
| keeps a gap at none | `cluster-gap-taken-away` | `gaps` |
| keeps a gap at none | `grid-gap-taken-away` | `gaps` |
| keeps a gap at none | `switcher-gap-taken-away` | `gaps` |
| keeps a gap at none | `sidebar-gap-taken-away` | `gaps` |
| keeps a gap at none | `gap-missing` | `readings` |
| keeps a gap at none | `gap-unknown` | `readings` |
| keeps a gap at none | `stack-paragraphs-with-no-gap` | `gaps` |
| keeps a gap at none | `cluster-paragraphs-with-no-gap` | `gaps` |
| keeps a gap at none | `grid-paragraphs-with-no-gap` | `gaps` |
| keeps a gap at none | `switcher-paragraphs-with-no-gap` | `gaps` |
| keeps a gap at none | `sidebar-paragraphs-with-no-gap` | `gaps` |
| keeps a gap at none | `a-width-that-the-page-gives-a-child` | `gaps` |
| leaves a hole for a hidden child | `stack-hidden-in-the-middle` | `sameAsKept` |
| leaves a hole for a hidden child | `stack-hidden-at-the-end` | `outer` |
| leaves a hole for a hidden child | `cluster-hidden-in-the-middle` | `sameAsKept` |
| leaves a hole for a hidden child | `grid-hidden-in-the-middle` | `sameAsKept` |
| leaves a hole for a hidden child | `grid-hidden-at-the-end` | `where` |
| leaves a hole for a hidden child | `switcher-hidden-in-the-middle` | `sameAsKept` |
| leaves a hole for a hidden child | `sidebar-one-of-two-hidden` | `fill` |
| leaves a hole for a hidden child | `sidebar-hidden-between-the-two` | `lines` `where` |
| leaves a hole for a hidden child | `switcher-limit-2` | `lines` |
| leaves a hole for a hidden child | `switcher-limit-3` | `lines` |
| leaves a hole for a hidden child | `switcher-limit-4` | `lines` |
| leaves a hole for a hidden child | `switcher-limit-5` | `lines` |
| leaves a hole for a hidden child | `switcher-limit-3-right-to-left` | `lines` |
| leaves a hole for a hidden child | `sidebar-one-of-two-hidden-right-to-left` | `fill` |
| leaves a hole for a hidden child | `switcher-over-the-limit-and-the-first-is-hidden` | `lines` |
| leaves a hole for a hidden child | `sidebar-first-of-three-hidden` | `lines` `sideAsStep` `where` |
| leaves a hole for a hidden child | `sidebar-last-of-three-hidden-side-end` | `lines` `sideAsStep` `where` |
| leaves a hole for a hidden child | `switcher-over-the-limit-without-a-script` | `lines` |
| keeps the place of a removed child | `stack-removed` | `sameAsKept` |
| keeps the place of a removed child | `cluster-removed` | `sameAsKept` |
| keeps the place of a removed child | `grid-removed` | `sameAsKept` |
| keeps the place of a removed child | `switcher-removed` | `sameAsKept` |
| keeps the place of a removed child | `sidebar-one-of-two-removed` | `fill` |
| keeps the place of a removed child | `switcher-with-one-child-more-taken-away` | `lines` |
| keeps the place of a removed child | `switcher-one-taken-from-the-middle-and-one-added` | `readings` |
| shows a hidden child | `stack-hidden-in-the-middle` | `lines` `notSeen` |
| shows a hidden child | `stack-hidden-at-the-end` | `lines` `notSeen` |
| shows a hidden child | `cluster-hidden-in-the-middle` | `lines` `notSeen` |
| shows a hidden child | `cluster-hidden-at-the-end` | `lines` `notSeen` |
| shows a hidden child | `grid-hidden-in-the-middle` | `lines` `notSeen` |
| shows a hidden child | `grid-hidden-at-the-end` | `lines` `notSeen` |
| shows a hidden child | `switcher-hidden-in-the-middle` | `lines` `notSeen` |
| shows a hidden child | `switcher-hidden-at-the-end` | `lines` `notSeen` |
| shows a hidden child | `sidebar-one-of-two-hidden` | `lines` `fill` `notSeen` |
| shows a hidden child | `sidebar-hidden-between-the-two` | `lines` `where` `notSeen` |
| shows a hidden child | `switcher-limit-2` | `lines` |
| shows a hidden child | `switcher-limit-3` | `lines` |
| shows a hidden child | `switcher-limit-4` | `lines` |
| shows a hidden child | `switcher-limit-5` | `lines` |
| shows a hidden child | `switcher-limit-3-right-to-left` | `lines` |
| shows a hidden child | `sidebar-one-of-two-hidden-right-to-left` | `lines` `fill` |
| shows a hidden child | `switcher-over-the-limit-and-the-first-is-hidden` | `lines` |
| shows a hidden child | `sidebar-first-of-three-hidden` | `lines` `sideAsStep` `where` `notSeen` |
| shows a hidden child | `sidebar-last-of-three-hidden-side-end` | `lines` `sideAsStep` `where` `notSeen` |
| shows a hidden child | `switcher-over-the-limit-without-a-script` | `lines` |
| keeps the margins that the browser gives | `stack-paragraphs-stand-as-boxes-do` | `alike` `outer` |
| keeps the margins that the browser gives | `stack-paragraphs-with-no-gap` | `gaps` `outer` |
| keeps the margins that the browser gives | `cluster-paragraphs-stand-as-boxes-do` | `alike` |
| keeps the margins that the browser gives | `cluster-paragraphs-with-no-gap` | `gaps` |
| keeps the margins that the browser gives | `grid-paragraphs-stand-as-boxes-do` | `alike` `outer` |
| keeps the margins that the browser gives | `grid-paragraphs-with-no-gap` | `gaps` `outer` |
| keeps the margins that the browser gives | `switcher-paragraphs-stand-as-boxes-do` | `alike` `outer` |
| keeps the margins that the browser gives | `switcher-paragraphs-with-no-gap` | `gaps` `outer` |
| keeps the margins that the browser gives | `sidebar-paragraphs-stand-as-boxes-do` | `alike` `outer` |
| keeps the margins that the browser gives | `sidebar-paragraphs-with-no-gap` | `gaps` `outer` |
| drops the margins of the page | `a-margin-of-the-page-counts` | `extraBefore` |
| spreads the children over a higher room | `stack-in-a-higher-room` | `alike` `outer` |
| spreads the children over a higher room | `cluster-in-a-higher-room` | `alike` `outer` |
| spreads the children over a higher room | `grid-in-a-higher-room` | `alike` `outer` |
| reads the children out backwards | `a-list-stays-a-list` | `readOut` |
| reads the children out backwards | `order-and-names-stay` | `readings` `readOut` |
| reads the children out backwards | `a-list-stays-a-list-in-a-grid` | `readOut` |
| loses the list | `a-list-stays-a-list` | `list` |
| loses the list | `a-list-stays-a-list-in-a-grid` | `list` |
| loses the marks of the list | `a-list-stays-a-list` | `marks` |
| loses the marks of the list | `a-list-stays-a-list-in-a-grid` | `marks` |
| tells every child as a group | `order-and-names-stay` | `toldAs` |
| takes the names of the children | `order-and-names-stay` | `toldAs` |
| shows a closed dialog or popover with a role | `stack-closed-dialog-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed dialog or popover with a role | `cluster-closed-dialog-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed dialog or popover with a role | `grid-closed-dialog-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed dialog or popover with a role | `switcher-closed-dialog-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed dialog or popover with a role | `sidebar-closed-dialog-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed dialog or popover with a role | `an-open-dialog-stays-where-the-browser-puts-it` | `readings` |
| shows a closed dialog or popover with a role | `stack-closed-popover-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed dialog or popover with a role | `cluster-closed-popover-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed dialog or popover with a role | `grid-closed-popover-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed dialog or popover with a role | `switcher-closed-popover-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed dialog or popover with a role | `sidebar-closed-popover-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed dialog or popover with a role | `an-open-popover-stays-where-the-browser-puts-it` | `readings` |
| shows a hidden host with stack | `stack-hidden-host-stays-hidden` | `hostHidden` `notSeen` `lines` |
| shows a hidden host with cluster | `cluster-hidden-host-stays-hidden` | `hostHidden` `notSeen` `lines` |
| shows a hidden host with grid | `grid-hidden-host-stays-hidden` | `hostHidden` `notSeen` `lines` |
| shows a hidden host with switcher | `switcher-hidden-host-stays-hidden` | `hostHidden` `notSeen` `lines` |
| shows a hidden host with sidebar | `sidebar-hidden-host-stays-hidden` | `hostHidden` `notSeen` `lines` |
| shows a closed dialog with stack | `stack-closed-dialog-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed dialog with cluster | `cluster-closed-dialog-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed dialog with cluster | `an-open-dialog-stays-where-the-browser-puts-it` | `readings` |
| shows a closed dialog with grid | `grid-closed-dialog-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed dialog with switcher | `switcher-closed-dialog-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed dialog with sidebar | `sidebar-closed-dialog-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed popover with stack | `stack-closed-popover-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed popover with cluster | `cluster-closed-popover-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed popover with cluster | `an-open-popover-stays-where-the-browser-puts-it` | `readings` |
| shows a closed popover with grid | `grid-closed-popover-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed popover with switcher | `switcher-closed-popover-stays-closed` | `hostHidden` `notSeen` `lines` |
| shows a closed popover with sidebar | `sidebar-closed-popover-stays-closed` | `hostHidden` `notSeen` `lines` |
| puts an open dialog or popover in the flow of the page | `an-open-dialog-stays-where-the-browser-puts-it` | `placedByBrowser` |
| puts an open dialog or popover in the flow of the page | `an-open-popover-stays-where-the-browser-puts-it` | `placedByBrowser` |
| shows a closed dialog among the children | `a-closed-dialog-among-the-children` | `lines` `notSeen` |
| shows a closed dialog among the children | `a-closed-popover-among-the-children` | `lines` `notSeen` |
| shows a closed dialog among the children | `a-closed-dialog-before-the-children` | `lines` `notSeen` |
| shows a closed dialog among the children | `a-closed-dialog-among-grid-children` | `lines` `notSeen` |
| shows a closed dialog among the children | `a-closed-popover-before-the-children` | `lines` `notSeen` |
| shows a closed dialog among the children | `a-closed-popover-among-grid-children` | `lines` `notSeen` |
| takes the window for the room | `stack-wide-then-narrow` | `readings` `fill` `outside` |
| takes the window for the room | `cluster-wide-then-narrow` | `lines` |
| takes the window for the room | `grid-wide-then-narrow` | `readings` `lines` `fill` `outside` |
| takes the window for the room | `switcher-wide-then-narrow` | `lines` `outside` |
| takes the window for the room | `sidebar-wide-then-narrow` | `readings` `lines` `fill` `outside` |
| takes the window for the room | `stack-in-two-rooms` | `fill` |
| takes the window for the room | `cluster-in-two-rooms` | `lines` |
| takes the window for the room | `grid-in-two-rooms` | `lines` |
| takes the window for the room | `switcher-in-two-rooms` | `lines` |
| takes the window for the room | `sidebar-in-two-rooms` | `lines` |
| takes the window for the room | `grid-hidden-in-the-middle` | `where` |
| takes the window for the room | `grid-hidden-at-the-end` | `where` |
| takes the window for the room | `grid-removed` | `where` |
| takes the window for the room | `sidebar-one-of-two-hidden` | `fill` |
| takes the window for the room | `sidebar-one-of-two-removed` | `fill` |
| takes the window for the room | `sidebar-hidden-between-the-two` | `where` |
| takes the window for the room | `gap-none` | `lines` |
| takes the window for the room | `gap-xs` | `lines` |
| takes the window for the room | `gap-sm` | `lines` |
| takes the window for the room | `gap-md` | `lines` |
| takes the window for the room | `gap-lg` | `lines` |
| takes the window for the room | `gap-xl` | `lines` |
| takes the window for the room | `threshold-missing` | `readings` |
| takes the window for the room | `threshold-unknown` | `readings` |
| takes the window for the room | `a-list-stays-a-list` | `lines` |
| takes the window for the room | `order-and-names-stay` | `lines` |
| takes the window for the room | `the-room-decides-not-the-window` | `lines` |
| takes the window for the room | `a-value-of-the-page-goes-first` | `readings` `where` |
| takes the window for the room | `a-rule-for-every-element-goes-first` | `fill` |
| takes the window for the room | `a-width-that-the-page-gives-a-child` | `readings` `fill` |
| takes the window for the room | `without-a-script` | `lines` `where` |
| takes the window for the room | `cluster-justify-start` | `lines` `where` |
| takes the window for the room | `cluster-justify-center` | `lines` `where` |
| takes the window for the room | `cluster-justify-end` | `lines` `where` |
| takes the window for the room | `cluster-justify-space-between` | `lines` `where` |
| takes the window for the room | `cluster-over-more-than-one-line` | `lines` `aligned` |
| takes the window for the room | `grid-min-cell-xs` | `neverNarrower` |
| takes the window for the room | `grid-min-cell-sm` | `neverNarrower` |
| takes the window for the room | `grid-min-cell-md` | `neverNarrower` |
| takes the window for the room | `grid-min-cell-lg` | `neverNarrower` |
| takes the window for the room | `grid-min-cell-xl` | `neverNarrower` |
| takes the window for the room | `grid-larger-min-cell-never-narrower` | `readings` |
| takes the window for the room | `grid-with-fewer-children-than-fit` | `where` |
| takes the window for the room | `grid-in-a-room-narrower-than-a-cell` | `lines` `fill` `outside` |
| takes the window for the room | `switcher-threshold-xs` | `forms` `atTheEdge` `besideFromThreshold` |
| takes the window for the room | `switcher-threshold-sm` | `forms` `atTheEdge` `besideFromThreshold` |
| takes the window for the room | `switcher-threshold-md` | `forms` `atTheEdge` `besideFromThreshold` |
| takes the window for the room | `switcher-threshold-lg` | `forms` `atTheEdge` `besideFromThreshold` |
| takes the window for the room | `switcher-threshold-xl` | `forms` `atTheEdge` `besideFromThreshold` |
| takes the window for the room | `switcher-larger-threshold-never-narrower` | `readings` |
| takes the window for the room | `sidebar-side-start` | `where` |
| takes the window for the room | `sidebar-side-end` | `where` |
| takes the window for the room | `sidebar-width-xs-the-same-in-two-rooms` | `where` |
| takes the window for the room | `sidebar-width-sm-the-same-in-two-rooms` | `where` |
| takes the window for the room | `sidebar-width-md-the-same-in-two-rooms` | `where` |
| takes the window for the room | `sidebar-width-lg-the-same-in-two-rooms` | `where` |
| takes the window for the room | `sidebar-width-xl-the-same-in-two-rooms` | `where` |
| takes the window for the room | `sidebar-the-other-keeps-half-side-start` | `forms` `atTheEdge` `halfAtEdge` |
| takes the window for the room | `sidebar-the-other-keeps-half-side-end` | `forms` `atTheEdge` `halfAtEdge` |
| takes the window for the room | `sidebar-with-one-child` | `fill` |
| takes the window for the room | `cluster-justify-end-right-to-left` | `lines` `where` |
| takes the window for the room | `cluster-over-more-than-one-line-right-to-left` | `lines` `aligned` |
| takes the window for the room | `grid-with-fewer-children-than-fit-right-to-left` | `where` |
| takes the window for the room | `grid-in-a-room-narrower-than-a-cell-right-to-left` | `lines` `fill` `outside` |
| takes the window for the room | `switcher-threshold-md-right-to-left` | `forms` `atTheEdge` `besideFromThreshold` |
| takes the window for the room | `sidebar-side-start-right-to-left` | `where` |
| takes the window for the room | `sidebar-width-md-the-same-in-two-rooms-right-to-left` | `where` |
| takes the window for the room | `sidebar-the-other-keeps-half-side-end-right-to-left` | `forms` `atTheEdge` `halfAtEdge` |
| takes the window for the room | `sidebar-with-one-child-right-to-left` | `fill` |
| takes the window for the room | `sidebar-one-of-two-hidden-right-to-left` | `fill` |
| takes the window for the room | `stack-without-a-script` | `fill` |
| takes the window for the room | `grid-without-a-script` | `lines` |
| takes the window for the room | `switcher-without-a-script` | `lines` |
| takes the window for the room | `sidebar-without-a-script` | `lines` |
| takes the window for the room | `sidebar-first-of-three-hidden` | `where` |
| takes the window for the room | `sidebar-last-of-three-hidden-side-end` | `where` |
| takes the window for the room | `a-closed-dialog-among-grid-children` | `where` |
| takes the window for the room | `a-closed-popover-among-grid-children` | `where` |
| cuts off a child that is too wide | `stack-with-a-child-too-wide` | `cutOff` |
| cuts off a child that is too wide | `cluster-with-a-child-too-wide` | `cutOff` |
| cuts off a child that is too wide | `grid-with-a-child-too-wide` | `cutOff` |
| cuts off a child that is too wide | `switcher-with-a-child-too-wide` | `cutOff` |
| cuts off a child that is too wide | `sidebar-with-a-child-too-wide` | `cutOff` |
| lets the widest child widen the others | `stack-with-a-child-too-wide` | `outside` |
| lets the widest child widen the others | `grid-with-a-child-too-wide` | `outside` |
| lets the widest child widen the others | `switcher-with-a-child-too-wide` | `outside` |
| lets the widest child widen the others | `sidebar-with-a-child-too-wide` | `outside` |
| stops narrowing at 400 pixels | `stack-wide-then-narrow` | `fill` `outside` |
| stops narrowing at 400 pixels | `grid-wide-then-narrow` | `fill` `outside` |
| stops narrowing at 400 pixels | `switcher-wide-then-narrow` | `outside` |
| stops narrowing at 400 pixels | `sidebar-wide-then-narrow` | `fill` `outside` |
| stops narrowing at 400 pixels | `stack-in-two-rooms` | `fill` |
| stops narrowing at 400 pixels | `gap-none` | `lines` |
| stops narrowing at 400 pixels | `a-list-stays-a-list` | `lines` |
| stops narrowing at 400 pixels | `order-and-names-stay` | `lines` |
| stops narrowing at 400 pixels | `stack-in-a-window-of-320` | `outside` `sideways` |
| stops narrowing at 400 pixels | `grid-in-a-window-of-320` | `outside` `sideways` |
| stops narrowing at 400 pixels | `switcher-in-a-window-of-320` | `outside` `sideways` |
| stops narrowing at 400 pixels | `sidebar-in-a-window-of-320` | `outside` `sideways` |
| stops narrowing at 400 pixels | `stack-with-a-child-too-wide` | `outside` |
| stops narrowing at 400 pixels | `grid-with-a-child-too-wide` | `outside` |
| stops narrowing at 400 pixels | `switcher-with-a-child-too-wide` | `outside` |
| stops narrowing at 400 pixels | `sidebar-with-a-child-too-wide` | `outside` |
| stops narrowing at 400 pixels | `without-a-script` | `where` |
| stops narrowing at 400 pixels | `cluster-justify-center` | `where` |
| stops narrowing at 400 pixels | `cluster-justify-end` | `where` |
| stops narrowing at 400 pixels | `cluster-justify-space-between` | `where` |
| stops narrowing at 400 pixels | `cluster-over-more-than-one-line` | `lines` `aligned` |
| stops narrowing at 400 pixels | `grid-min-cell-xs` | `neverNarrower` |
| stops narrowing at 400 pixels | `grid-min-cell-sm` | `neverNarrower` |
| stops narrowing at 400 pixels | `grid-min-cell-md` | `neverNarrower` |
| stops narrowing at 400 pixels | `grid-min-cell-lg` | `neverNarrower` |
| stops narrowing at 400 pixels | `grid-min-cell-xl` | `neverNarrower` |
| stops narrowing at 400 pixels | `grid-in-a-room-narrower-than-a-cell` | `lines` `fill` `outside` |
| stops narrowing at 400 pixels | `switcher-threshold-xs` | `forms` `atTheEdge` `besideFromThreshold` |
| stops narrowing at 400 pixels | `switcher-threshold-sm` | `forms` `atTheEdge` `besideFromThreshold` |
| stops narrowing at 400 pixels | `switcher-larger-threshold-never-narrower` | `readings` |
| stops narrowing at 400 pixels | `cluster-justify-end-right-to-left` | `where` |
| stops narrowing at 400 pixels | `cluster-over-more-than-one-line-right-to-left` | `lines` `aligned` |
| stops narrowing at 400 pixels | `grid-in-a-room-narrower-than-a-cell-right-to-left` | `lines` `fill` `outside` |
| stops narrowing at 400 pixels | `a-value-of-the-page-goes-first` | `readings` `where` |
| keeps a cell wider than the room | `grid-wide-then-narrow` | `fill` `outside` |
| keeps a cell wider than the room | `grid-min-cell-xs` | `neverNarrower` |
| keeps a cell wider than the room | `grid-min-cell-sm` | `neverNarrower` |
| keeps a cell wider than the room | `grid-min-cell-md` | `neverNarrower` |
| keeps a cell wider than the room | `grid-min-cell-lg` | `neverNarrower` |
| keeps a cell wider than the room | `grid-min-cell-xl` | `neverNarrower` |
| keeps a cell wider than the room | `grid-in-a-room-narrower-than-a-cell` | `fill` `outside` |
| keeps a cell wider than the room | `grid-in-a-room-narrower-than-a-cell-right-to-left` | `fill` `outside` |
| arranges only with a script | `without-a-script` | `lines` `where` `gaps` |
| arranges only with a script | `stack-without-a-script` | `gaps` |
| arranges only with a script | `grid-without-a-script` | `lines` `gaps` |
| arranges only with a script | `switcher-without-a-script` | `lines` `gaps` |
| arranges only with a script | `sidebar-without-a-script` | `lines` `gaps` |
| arranges only with a script | `switcher-over-the-limit-without-a-script` | `lines` |
| arranges only with a script | `switcher-other-limits-without-a-script` | `lines` |
| keeps its own value over the page | `a-margin-of-the-page-counts` | `extraBefore` |
| keeps its own value over the page | `a-value-of-the-page-goes-first` | `pageDistance` |
| keeps its own value over the page | `a-rule-for-every-element-goes-first` | `pageDistance` |
| keeps its own value over the page | `a-width-that-the-page-gives-a-child` | `pageWidths` `fill` |
| drops all its values where the page sets one | `a-value-of-the-page-goes-first` | `where` |
| drops all its values where the page sets one | `a-width-that-the-page-gives-a-child` | `gaps` |
| ignores the width of a child | `a-width-that-the-page-gives-a-child` | `pageWidths` `fill` |
| yields only to a page rule with more weight | `a-rule-for-every-element-goes-first` | `pageDistance` |
| does not widen the children of a stack | `stack-wide-then-narrow` | `readings` `fill` `ownWidth` |
| does not widen the children of a stack | `stack-in-two-rooms` | `fill` |
| does not widen the children of a stack | `a-rule-for-every-element-goes-first` | `fill` |
| does not widen the children of a stack | `a-width-that-the-page-gives-a-child` | `readings` `fill` |
| does not widen the children of a stack | `stack-without-a-script` | `fill` |
| widens a picture in a stack | `stack-wide-then-narrow` | `readings` `fill` `ownWidth` |
| widens the children of a cluster | `cluster-wide-then-narrow` | `readings` `ownWidth` |
| widens the children of a cluster | `justify-missing` | `readings` |
| widens the children of a cluster | `justify-unknown` | `readings` |
| widens the children of a cluster | `a-value-of-the-page-goes-first` | `readings` `where` |
| widens the children of a cluster | `without-a-script` | `where` |
| widens the children of a cluster | `cluster-justify-start` | `where` `ownWidth` |
| widens the children of a cluster | `cluster-justify-center` | `where` `ownWidth` |
| widens the children of a cluster | `cluster-justify-end` | `where` `ownWidth` |
| widens the children of a cluster | `cluster-justify-space-between` | `ownWidth` |
| widens the children of a cluster | `cluster-justify-end-right-to-left` | `where` `ownWidth` |
| does not go on to the next line | `cluster-wide-then-narrow` | `lines` |
| does not go on to the next line | `cluster-in-two-rooms` | `lines` |
| does not go on to the next line | `gap-none` | `lines` |
| does not go on to the next line | `gap-xs` | `lines` |
| does not go on to the next line | `gap-sm` | `lines` |
| does not go on to the next line | `gap-md` | `lines` |
| does not go on to the next line | `gap-lg` | `lines` |
| does not go on to the next line | `gap-xl` | `lines` |
| does not go on to the next line | `justify-missing` | `readings` |
| does not go on to the next line | `justify-unknown` | `readings` |
| does not go on to the next line | `a-list-stays-a-list` | `lines` |
| does not go on to the next line | `order-and-names-stay` | `lines` |
| does not go on to the next line | `cluster-in-a-window-of-320` | `outside` `sideways` |
| does not go on to the next line | `cluster-with-a-child-too-wide` | `outside` |
| does not go on to the next line | `a-value-of-the-page-goes-first` | `readings` `where` |
| does not go on to the next line | `without-a-script` | `lines` `where` |
| does not go on to the next line | `cluster-justify-start` | `lines` `where` |
| does not go on to the next line | `cluster-justify-center` | `lines` `where` |
| does not go on to the next line | `cluster-justify-end` | `lines` `where` |
| does not go on to the next line | `cluster-justify-space-between` | `lines` `where` |
| does not go on to the next line | `cluster-over-more-than-one-line` | `lines` `aligned` |
| does not go on to the next line | `cluster-justify-end-right-to-left` | `lines` `where` |
| does not go on to the next line | `cluster-over-more-than-one-line-right-to-left` | `lines` `aligned` |
| ignores justify | `justify-missing` | `readings` |
| ignores justify | `justify-unknown` | `readings` |
| ignores justify | `a-value-of-the-page-goes-first` | `readings` `where` |
| ignores justify | `without-a-script` | `where` |
| ignores justify | `cluster-justify-center` | `where` |
| ignores justify | `cluster-justify-end` | `where` |
| ignores justify | `cluster-justify-space-between` | `where` |
| ignores justify | `cluster-justify-end-right-to-left` | `where` |
| ignores align | `align-missing` | `readings` |
| ignores align | `align-unknown` | `readings` |
| ignores align | `cluster-align-start` | `aligned` |
| ignores align | `cluster-align-end` | `aligned` |
| ignores align | `cluster-align-baseline` | `aligned` |
| ignores align | `cluster-over-more-than-one-line` | `aligned` |
| ignores align | `cluster-align-start-right-to-left` | `aligned` |
| ignores align | `cluster-over-more-than-one-line-right-to-left` | `aligned` |
| aligns every line to the start | `align-missing` | `readings` |
| aligns every line to the start | `align-unknown` | `readings` |
| aligns every line to the start | `cluster-align-center` | `aligned` |
| aligns every line to the start | `cluster-align-end` | `aligned` |
| aligns every line to the start | `cluster-align-baseline` | `aligned` |
| aligns every line to the start | `cluster-over-more-than-one-line` | `aligned` |
| aligns every line to the start | `cluster-over-more-than-one-line-right-to-left` | `aligned` |
| ignores min-cell | `min-cell-missing` | `readings` |
| ignores min-cell | `min-cell-unknown` | `readings` |
| ignores min-cell | `grid-larger-min-cell-never-narrower` | `readings` |
| ignores min-cell | `grid-min-cell-xs` | `fitsAsMany` |
| ignores min-cell | `grid-min-cell-sm` | `fitsAsMany` |
| ignores min-cell | `grid-min-cell-lg` | `neverNarrower` |
| ignores min-cell | `grid-min-cell-xl` | `neverNarrower` |
| fits one cell fewer than fit | `grid-min-cell-xs` | `fitsAsMany` |
| fits one cell fewer than fit | `grid-min-cell-sm` | `fitsAsMany` |
| fits one cell fewer than fit | `grid-min-cell-md` | `fitsAsMany` |
| fits one cell fewer than fit | `grid-min-cell-lg` | `fitsAsMany` |
| fits one cell fewer than fit | `grid-min-cell-xl` | `fitsAsMany` |
| fits one cell more than fit | `grid-min-cell-xs` | `neverNarrower` |
| fits one cell more than fit | `grid-min-cell-sm` | `neverNarrower` |
| fits one cell more than fit | `grid-min-cell-md` | `neverNarrower` |
| fits one cell more than fit | `grid-min-cell-lg` | `neverNarrower` |
| fits one cell more than fit | `grid-min-cell-xl` | `neverNarrower` |
| widens the cells of the last row | `grid-min-cell-xs` | `oneWidthAlways` |
| widens the cells of the last row | `grid-min-cell-sm` | `oneWidthAlways` |
| widens the cells of the last row | `grid-min-cell-md` | `oneWidthAlways` |
| widens the cells of the last row | `grid-min-cell-lg` | `oneWidthAlways` |
| widens the cells of the last row | `grid-min-cell-xl` | `oneWidthAlways` |
| leaves room beside a few cells | `grid-wide-then-narrow` | `readings` |
| leaves room beside a few cells | `grid-hidden-in-the-middle` | `where` |
| leaves room beside a few cells | `grid-hidden-at-the-end` | `where` |
| leaves room beside a few cells | `grid-removed` | `where` |
| leaves room beside a few cells | `grid-with-fewer-children-than-fit` | `where` |
| leaves room beside a few cells | `grid-with-fewer-children-than-fit-right-to-left` | `where` |
| leaves room beside a few cells | `a-closed-dialog-among-grid-children` | `where` |
| leaves room beside a few cells | `a-closed-popover-among-grid-children` | `where` |
| ignores equal-height | `equal-height-missing` | `readings` |
| ignores equal-height | `equal-height-unknown` | `readings` |
| ignores equal-height | `grid-cells-of-their-own-height` | `sameHeight` `ownHeight` |
| ignores equal-height | `grid-cells-of-their-own-height-right-to-left` | `sameHeight` `ownHeight` |
| leaves the cells at their own height | `equal-height-missing` | `readings` |
| leaves the cells at their own height | `equal-height-unknown` | `readings` |
| leaves the cells at their own height | `grid-cells-equally-high` | `sameHeight` |
| leaves the cells at their own height | `grid-cells-of-their-own-height` | `readings` |
| leaves the cells at their own height | `grid-cells-of-their-own-height-right-to-left` | `readings` |
| takes a larger min-cell for a smaller one | `grid-larger-min-cell-never-narrower` | `readings` |
| takes a larger min-cell for a smaller one | `grid-min-cell-md` | `fitsAsMany` |
| takes a larger min-cell for a smaller one | `grid-min-cell-lg` | `neverNarrower` |
| puts some of the children below near the threshold | `switcher-threshold-xs` | `forms` `atTheEdge` `oneWidthAlways` |
| puts some of the children below near the threshold | `switcher-threshold-sm` | `forms` `atTheEdge` `oneWidthAlways` |
| puts some of the children below near the threshold | `switcher-threshold-md` | `forms` `atTheEdge` `oneWidthAlways` |
| puts some of the children below near the threshold | `switcher-threshold-lg` | `forms` `atTheEdge` `oneWidthAlways` |
| puts some of the children below near the threshold | `switcher-threshold-xl` | `forms` `atTheEdge` `oneWidthAlways` |
| puts some of the children below near the threshold | `switcher-threshold-md-right-to-left` | `forms` `atTheEdge` `oneWidthAlways` |
| makes the widths of a switcher their own | `switcher-wide-then-narrow` | `readings` |
| makes the widths of a switcher their own | `switcher-threshold-xs` | `oneWidthAlways` |
| makes the widths of a switcher their own | `switcher-threshold-sm` | `oneWidthAlways` |
| makes the widths of a switcher their own | `switcher-threshold-md` | `oneWidthAlways` |
| makes the widths of a switcher their own | `switcher-threshold-lg` | `oneWidthAlways` |
| makes the widths of a switcher their own | `switcher-threshold-xl` | `oneWidthAlways` |
| makes the widths of a switcher their own | `switcher-limit-2` | `oneWidth` |
| makes the widths of a switcher their own | `switcher-limit-3` | `oneWidth` |
| makes the widths of a switcher their own | `switcher-limit-4` | `oneWidth` |
| makes the widths of a switcher their own | `switcher-limit-5` | `oneWidth` |
| makes the widths of a switcher their own | `switcher-threshold-md-right-to-left` | `oneWidthAlways` |
| makes the widths of a switcher their own | `switcher-limit-3-right-to-left` | `oneWidth` |
| makes the widths of a switcher their own | `switcher-over-the-limit-and-the-first-is-hidden` | `oneWidth` |
| ignores threshold | `threshold-missing` | `readings` |
| ignores threshold | `threshold-unknown` | `readings` |
| ignores threshold | `switcher-larger-threshold-never-narrower` | `readings` |
| ignores threshold | `switcher-threshold-xs` | `besideFromThreshold` |
| ignores threshold | `switcher-threshold-sm` | `besideFromThreshold` |
| ignores threshold | `switcher-threshold-lg` | `besideFromThreshold` |
| ignores threshold | `switcher-threshold-xl` | `besideFromThreshold` |
| ignores the limit | `limit-missing` | `readings` |
| ignores the limit | `limit-unknown` | `readings` |
| ignores the limit | `switcher-limit-2` | `readings` |
| ignores the limit | `switcher-limit-3` | `readings` |
| ignores the limit | `switcher-limit-4` | `readings` |
| ignores the limit | `switcher-limit-5` | `readings` |
| ignores the limit | `switcher-with-two-children-more-than-the-limit` | `lines` |
| ignores the limit | `switcher-with-one-child-more-taken-away` | `readings` |
| ignores the limit | `switcher-limit-3-right-to-left` | `readings` |
| ignores the limit | `switcher-over-the-limit-and-the-first-is-hidden` | `readings` |
| ignores the limit | `switcher-one-taken-from-the-middle-and-one-added` | `readings` `lines` |
| ignores the limit | `limit-unknown-that-starts-as-a-number` | `readings` |
| ignores the limit | `switcher-over-the-limit-without-a-script` | `lines` |
| ignores the limit | `switcher-other-limits-without-a-script` | `lines` |
| lets one child more than the limit stand beside | `limit-missing` | `readings` |
| lets one child more than the limit stand beside | `limit-unknown` | `readings` |
| lets one child more than the limit stand beside | `switcher-limit-2` | `readings` |
| lets one child more than the limit stand beside | `switcher-limit-3` | `readings` |
| lets one child more than the limit stand beside | `switcher-limit-4` | `readings` |
| lets one child more than the limit stand beside | `switcher-limit-5` | `readings` |
| lets one child more than the limit stand beside | `switcher-with-one-child-more-taken-away` | `readings` |
| lets one child more than the limit stand beside | `switcher-limit-3-right-to-left` | `readings` |
| lets one child more than the limit stand beside | `switcher-over-the-limit-and-the-first-is-hidden` | `readings` |
| lets one child more than the limit stand beside | `switcher-one-taken-from-the-middle-and-one-added` | `readings` `lines` |
| lets one child more than the limit stand beside | `limit-unknown-that-starts-as-a-number` | `readings` |
| lets one child more than the limit stand beside | `switcher-over-the-limit-without-a-script` | `lines` |
| lets one child more than the limit stand beside | `switcher-other-limits-without-a-script` | `lines` |
| counts hidden children | `switcher-limit-2` | `lines` |
| counts hidden children | `switcher-limit-3` | `lines` |
| counts hidden children | `switcher-limit-4` | `lines` |
| counts hidden children | `switcher-limit-5` | `lines` |
| counts hidden children | `switcher-limit-3-right-to-left` | `lines` |
| counts hidden children | `switcher-over-the-limit-and-the-first-is-hidden` | `lines` |
| counts hidden children | `switcher-over-the-limit-without-a-script` | `lines` |
| takes a larger threshold for a smaller one | `switcher-larger-threshold-never-narrower` | `readings` |
| takes a larger threshold for a smaller one | `switcher-threshold-md` | `besideFromThreshold` |
| takes a larger threshold for a smaller one | `switcher-threshold-lg` | `besideFromThreshold` |
| takes a larger threshold for a smaller one | `switcher-threshold-md-right-to-left` | `besideFromThreshold` |
| ignores the side | `side-missing` | `readings` |
| ignores the side | `side-unknown` | `readings` |
| ignores the side | `sidebar-side-end` | `narrowest` |
| ignores the side | `sidebar-the-other-keeps-half-side-end` | `halfAlways` `halfAtEdge` |
| ignores the side | `sidebar-the-other-keeps-half-side-end-right-to-left` | `halfAlways` `halfAtEdge` |
| ignores the side | `sidebar-last-of-three-hidden-side-end` | `sideAsStep` |
| ignores side-width | `side-width-missing` | `readings` |
| ignores side-width | `side-width-unknown` | `readings` |
| ignores side-width | `sidebar-larger-width-never-narrower` | `readings` |
| ignores side-width | `sidebar-width-xs-the-same-in-two-rooms` | `sideAsStep` |
| ignores side-width | `sidebar-width-sm-the-same-in-two-rooms` | `sideAsStep` |
| ignores side-width | `sidebar-width-lg-the-same-in-two-rooms` | `sideAsStep` |
| ignores side-width | `sidebar-width-xl-the-same-in-two-rooms` | `sideAsStep` |
| gives the fixed part a share of the room | `sidebar-width-lg-the-same-in-two-rooms` | `sideAsStep` |
| gives the fixed part a share of the room | `sidebar-width-xl-the-same-in-two-rooms` | `sideAsStep` |
| gives the fixed part a share of the room | `sidebar-the-other-keeps-half-side-start` | `halfAtEdge` |
| gives the fixed part a share of the room | `sidebar-the-other-keeps-half-side-end` | `halfAtEdge` |
| gives the fixed part a share of the room | `sidebar-the-other-keeps-half-side-end-right-to-left` | `halfAtEdge` |
| takes a larger side width for a smaller one | `sidebar-larger-width-never-narrower` | `readings` |
| takes a larger side width for a smaller one | `sidebar-first-of-three-hidden` | `sideAsStep` |
| takes a larger side width for a smaller one | `sidebar-last-of-three-hidden-side-end` | `sideAsStep` |
| takes a larger side width for a smaller one | `sidebar-width-md-the-same-in-two-rooms` | `sideAsStep` |
| takes a larger side width for a smaller one | `sidebar-width-lg-the-same-in-two-rooms` | `sideAsStep` |
| takes a larger side width for a smaller one | `sidebar-the-other-keeps-half-side-start` | `halfAtEdge` |
| takes a larger side width for a smaller one | `sidebar-the-other-keeps-half-side-end` | `halfAtEdge` |
| takes a larger side width for a smaller one | `sidebar-width-md-the-same-in-two-rooms-right-to-left` | `sideAsStep` |
| takes a larger side width for a smaller one | `sidebar-the-other-keeps-half-side-end-right-to-left` | `halfAtEdge` |
| lets the other part shrink below half | `sidebar-the-other-keeps-half-side-start` | `halfAlways` `halfAtEdge` |
| lets the other part shrink below half | `sidebar-the-other-keeps-half-side-end` | `halfAlways` `halfAtEdge` |
| lets the other part shrink below half | `sidebar-the-other-keeps-half-side-end-right-to-left` | `halfAlways` `halfAtEdge` |
| stacks before the other part is at half | `sidebar-the-other-keeps-half-side-start` | `halfAtEdge` |
| stacks before the other part is at half | `sidebar-the-other-keeps-half-side-end` | `halfAtEdge` |
| stacks before the other part is at half | `sidebar-the-other-keeps-half-side-end-right-to-left` | `halfAtEdge` |
| leaves the rest of the room empty | `sidebar-wide-then-narrow` | `readings` |
| leaves the rest of the room empty | `sidebar-hidden-between-the-two` | `where` |
| leaves the rest of the room empty | `sidebar-side-start` | `where` |
| leaves the rest of the room empty | `sidebar-side-end` | `where` |
| leaves the rest of the room empty | `sidebar-side-start-right-to-left` | `where` |
| leaves the rest of the room empty | `sidebar-first-of-three-hidden` | `where` |
| leaves the rest of the room empty | `sidebar-last-of-three-hidden-side-end` | `where` |
| leaves the rest of the room empty | `sidebar-width-xs-the-same-in-two-rooms` | `where` |
| leaves the rest of the room empty | `sidebar-width-sm-the-same-in-two-rooms` | `where` |
| leaves the rest of the room empty | `sidebar-width-md-the-same-in-two-rooms` | `where` |
| leaves the rest of the room empty | `sidebar-width-lg-the-same-in-two-rooms` | `where` |
| leaves the rest of the room empty | `sidebar-width-xl-the-same-in-two-rooms` | `where` |
| leaves the rest of the room empty | `sidebar-width-md-the-same-in-two-rooms-right-to-left` | `where` |
| keeps a lone child at the width of the side | `sidebar-one-of-two-hidden` | `fill` |
| keeps a lone child at the width of the side | `sidebar-one-of-two-removed` | `fill` |
| keeps a lone child at the width of the side | `sidebar-with-one-child` | `fill` |
| keeps a lone child at the width of the side | `sidebar-with-one-child-right-to-left` | `fill` |
| keeps a lone child at the width of the side | `sidebar-one-of-two-hidden-right-to-left` | `fill` |
| stacks the two at their own widths | `sidebar-wide-then-narrow` | `fill` |
| ignores the direction | `cluster-justify-end-right-to-left` | `lines` `where` |
| ignores the direction | `cluster-align-start-right-to-left` | `lines` |
| ignores the direction | `cluster-over-more-than-one-line-right-to-left` | `lines` |
| ignores the direction | `grid-with-fewer-children-than-fit-right-to-left` | `lines` |
| ignores the direction | `switcher-limit-3-right-to-left` | `lines` |
| ignores the direction | `sidebar-side-start-right-to-left` | `lines` |
| ignores the direction | `sidebar-width-md-the-same-in-two-rooms-right-to-left` | `lines` |
| ignores the direction | `sidebar-one-of-two-hidden-right-to-left` | `readings` |
| counts a hidden child that is not the last | `switcher-over-the-limit-and-the-first-is-hidden` | `lines` |
| counts a child that was taken away | `switcher-one-taken-from-the-middle-and-one-added` | `readings` |
| counts a child that was taken away | `switcher-with-one-child-more-taken-away` | `lines` |
| arranges only a cluster without a script | `stack-without-a-script` | `gaps` |
| arranges only a cluster without a script | `grid-without-a-script` | `lines` `gaps` |
| arranges only a cluster without a script | `switcher-without-a-script` | `lines` `gaps` |
| arranges only a cluster without a script | `sidebar-without-a-script` | `lines` `gaps` |
| arranges only a cluster without a script | `switcher-over-the-limit-without-a-script` | `lines` |
| arranges only a cluster without a script | `switcher-other-limits-without-a-script` | `lines` |
| leaves a hole for a closed dialog or popover | `a-closed-dialog-among-the-children` | `extraBefore` |
| leaves a hole for a closed dialog or popover | `a-closed-popover-among-the-children` | `extraBefore` |
| leaves a hole for a closed dialog or popover | `a-closed-dialog-before-the-children` | `outer` |
| leaves a hole for a closed dialog or popover | `a-closed-dialog-among-grid-children` | `extraBefore` |
| leaves a hole for a closed dialog or popover | `a-closed-popover-before-the-children` | `outer` |
| leaves a hole for a closed dialog or popover | `a-closed-popover-among-grid-children` | `extraBefore` |
| takes the first and the last child in the page for the two of a sidebar | `sidebar-first-of-three-hidden` | `sideAsStep` |
| takes the first and the last child in the page for the two of a sidebar | `sidebar-last-of-three-hidden-side-end` | `sideAsStep` |
| gives every step of the gap the size of md in a grid | `grid-gap-steps-as-in-a-cluster` | `readings` |
| gives every step of the gap the size of md in a switcher | `switcher-gap-steps-as-in-a-cluster` | `readings` |
| gives every step of the gap the size of md in a sidebar | `sidebar-gap-steps-as-in-a-cluster` | `readings` |
| leaves a gap above where a closed dialog or popover comes first | `a-closed-dialog-before-the-children` | `outer` |
| leaves a gap above where a closed dialog or popover comes first | `a-closed-popover-before-the-children` | `outer` |
| shows a closed dialog or popover among the children of a grid | `a-closed-dialog-among-grid-children` | `lines` `notSeen` |
| shows a closed dialog or popover among the children of a grid | `a-closed-popover-among-grid-children` | `lines` `notSeen` |
| loses the marks of a list in a grid | `a-list-stays-a-list-in-a-grid` | `marks` |
| switches only above the threshold | `switcher-threshold-xs` | `besideFromThreshold` |
| switches only above the threshold | `switcher-threshold-sm` | `besideFromThreshold` |
| switches only above the threshold | `switcher-threshold-md` | `besideFromThreshold` |
| switches only above the threshold | `switcher-threshold-lg` | `besideFromThreshold` |
| switches only above the threshold | `switcher-threshold-xl` | `besideFromThreshold` |
| switches only above the threshold | `switcher-threshold-md-right-to-left` | `besideFromThreshold` |
| keeps the limit only with a script | `switcher-over-the-limit-without-a-script` | `lines` |
| keeps the limit only with a script | `switcher-other-limits-without-a-script` | `lines` |
| reads a limit by the number it starts with | `limit-unknown-that-starts-as-a-number` | `alike` |
| keeps a limit of three without a script | `switcher-other-limits-without-a-script` | `lines` |

## Running them

A browser gives a paragraph margins above and below only. The model's sample "keeps the margins that the browser gives"
gives them at every side, so that it shows within a line too; in a browser such a fault shows in `outer` there. "reads the
children out backwards", "tells every child as a group" and "keeps the place of a removed child" are faults of a script;
a driver whose implementation is a style sheet leaves these three samples out.

The model in `__tests__/arrange.fixture.ts` draws nothing: it works out the boxes from the case. Its sizes of the steps
are one theme among those that are allowed. An implementation is graded by a driver in a browser that keeps the words
above.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| LA-1 | `the-settings-without-a-role-change-nothing` `a-second-role-is-for-an-element-inside` `what-is-inside-a-child-is-not-arranged` | what a part does with a role on its own element: nothing is promised |
| LA-2 | `gap-none` `gap-xs` `gap-sm` `gap-md` `gap-lg` `gap-xl` `gap-steps-never-get-smaller` `gap-same-step-same-distance` `grid-min-cell-xs` `grid-min-cell-sm` `grid-min-cell-md` `grid-min-cell-lg` `grid-min-cell-xl` `grid-larger-min-cell-never-narrower` `switcher-threshold-xs` `switcher-threshold-sm` `switcher-threshold-md` `switcher-threshold-lg` `switcher-threshold-xl` `switcher-larger-threshold-never-narrower` `sidebar-width-xs-the-same-in-two-rooms` `sidebar-width-sm-the-same-in-two-rooms` `sidebar-width-md-the-same-in-two-rooms` `sidebar-width-lg-the-same-in-two-rooms` `sidebar-width-xl-the-same-in-two-rooms` `sidebar-larger-width-never-narrower` `switcher-threshold-md-right-to-left` `sidebar-width-md-the-same-in-two-rooms-right-to-left` `stack-gap-steps-as-in-a-cluster` `grid-gap-steps-as-in-a-cluster` `switcher-gap-steps-as-in-a-cluster` `sidebar-gap-steps-as-in-a-cluster` | the size of a step, which is the theme's |
| LA-3 | `gap-missing` `justify-missing` `align-missing` `min-cell-missing` `equal-height-missing` `threshold-missing` `limit-missing` `side-missing` `side-width-missing` `gap-unknown` `justify-unknown` `align-unknown` `min-cell-unknown` `equal-height-unknown` `threshold-unknown` `limit-unknown` `side-unknown` `side-width-unknown` `an-unknown-role-changes-nothing` `limit-unknown-that-starts-as-a-number` |  |
| LA-4 | `stack-hidden-in-the-middle` `stack-hidden-at-the-end` `stack-removed` `cluster-hidden-in-the-middle` `cluster-hidden-at-the-end` `cluster-removed` `grid-hidden-in-the-middle` `grid-hidden-at-the-end` `grid-removed` `switcher-hidden-in-the-middle` `switcher-hidden-at-the-end` `switcher-removed` `sidebar-one-of-two-hidden` `sidebar-one-of-two-removed` `sidebar-hidden-between-the-two` `gap-none` `gap-xs` `gap-sm` `gap-md` `gap-lg` `gap-xl` `gap-steps-never-get-smaller` `gap-same-step-same-distance` `stack-gap-taken-away` `cluster-gap-taken-away` `grid-gap-taken-away` `switcher-gap-taken-away` `sidebar-gap-taken-away` `gap-missing` `gap-unknown` `stack-paragraphs-stand-as-boxes-do` `stack-paragraphs-with-no-gap` `cluster-paragraphs-stand-as-boxes-do` `cluster-paragraphs-with-no-gap` `grid-paragraphs-stand-as-boxes-do` `grid-paragraphs-with-no-gap` `switcher-paragraphs-stand-as-boxes-do` `switcher-paragraphs-with-no-gap` `sidebar-paragraphs-stand-as-boxes-do` `sidebar-paragraphs-with-no-gap` `stack-in-a-higher-room` `cluster-in-a-higher-room` `grid-in-a-higher-room` `a-margin-of-the-page-counts` `switcher-over-the-limit-and-the-first-is-hidden` `switcher-one-taken-from-the-middle-and-one-added` `switcher-with-one-child-more-taken-away` `sidebar-one-of-two-hidden-right-to-left` `sidebar-first-of-three-hidden` `sidebar-last-of-three-hidden-side-end` `stack-gap-steps-as-in-a-cluster` `grid-gap-steps-as-in-a-cluster` `switcher-gap-steps-as-in-a-cluster` `sidebar-gap-steps-as-in-a-cluster` `a-closed-dialog-before-the-children` `a-closed-popover-before-the-children` `a-closed-dialog-among-grid-children` `a-closed-popover-among-grid-children` | a child that a class of the page hides, for limit and for a sidebar |
| LA-5 | `a-list-stays-a-list` `order-and-names-stay` `stack-hidden-host-stays-hidden` `cluster-hidden-host-stays-hidden` `grid-hidden-host-stays-hidden` `switcher-hidden-host-stays-hidden` `sidebar-hidden-host-stays-hidden` `stack-closed-dialog-stays-closed` `cluster-closed-dialog-stays-closed` `grid-closed-dialog-stays-closed` `switcher-closed-dialog-stays-closed` `sidebar-closed-dialog-stays-closed` `stack-closed-popover-stays-closed` `cluster-closed-popover-stays-closed` `grid-closed-popover-stays-closed` `switcher-closed-popover-stays-closed` `sidebar-closed-popover-stays-closed` `an-open-dialog-stays-where-the-browser-puts-it` `an-open-popover-stays-where-the-browser-puts-it` `a-closed-dialog-among-the-children` `a-closed-popover-among-the-children` `a-list-stays-a-list-in-a-grid` `a-closed-dialog-before-the-children` `a-closed-popover-before-the-children` `a-closed-dialog-among-grid-children` `a-closed-popover-among-grid-children` | a closed dialog or popover among the children of a cluster, switcher or sidebar: no case yet |
| LA-6 | `stack-wide-then-narrow` `cluster-wide-then-narrow` `grid-wide-then-narrow` `switcher-wide-then-narrow` `sidebar-wide-then-narrow` `stack-in-two-rooms` `cluster-in-two-rooms` `grid-in-two-rooms` `switcher-in-two-rooms` `sidebar-in-two-rooms` `stack-in-a-window-of-320` `cluster-in-a-window-of-320` `grid-in-a-window-of-320` `switcher-in-a-window-of-320` `sidebar-in-a-window-of-320` `stack-with-a-child-too-wide` `cluster-with-a-child-too-wide` `grid-with-a-child-too-wide` `switcher-with-a-child-too-wide` `sidebar-with-a-child-too-wide` `the-room-decides-not-the-window` `sidebar-width-xs-the-same-in-two-rooms` `sidebar-width-sm-the-same-in-two-rooms` `sidebar-width-md-the-same-in-two-rooms` `sidebar-width-lg-the-same-in-two-rooms` `sidebar-width-xl-the-same-in-two-rooms` `sidebar-width-md-the-same-in-two-rooms-right-to-left` |  |
| LA-7 | `a-value-of-the-page-goes-first` `a-rule-for-every-element-goes-first` `a-width-that-the-page-gives-a-child` | a cascade layer of the page that stands before the layer of the roles |
| LA-8 | `without-a-script` `stack-without-a-script` `grid-without-a-script` `switcher-without-a-script` `sidebar-without-a-script` `switcher-over-the-limit-without-a-script` `switcher-other-limits-without-a-script` |  |
| LA-9 | `stack-wide-then-narrow` `cluster-wide-then-narrow` `grid-wide-then-narrow` `switcher-wide-then-narrow` `sidebar-wide-then-narrow` `stack-in-two-rooms` `cluster-in-two-rooms` `grid-in-two-rooms` `switcher-in-two-rooms` `sidebar-in-two-rooms` `stack-hidden-in-the-middle` `stack-hidden-at-the-end` `stack-removed` `cluster-hidden-in-the-middle` `cluster-hidden-at-the-end` `cluster-removed` `grid-hidden-in-the-middle` `grid-hidden-at-the-end` `grid-removed` `switcher-hidden-in-the-middle` `switcher-hidden-at-the-end` `switcher-removed` `sidebar-one-of-two-hidden` `sidebar-one-of-two-removed` `sidebar-hidden-between-the-two` `grid-gap-taken-away` `switcher-gap-taken-away` `sidebar-gap-taken-away` `grid-paragraphs-stand-as-boxes-do` `grid-paragraphs-with-no-gap` `switcher-paragraphs-stand-as-boxes-do` `switcher-paragraphs-with-no-gap` `sidebar-paragraphs-stand-as-boxes-do` `sidebar-paragraphs-with-no-gap` `grid-in-a-higher-room` `grid-in-a-window-of-320` `switcher-in-a-window-of-320` `sidebar-in-a-window-of-320` `stack-with-a-child-too-wide` `cluster-with-a-child-too-wide` `grid-with-a-child-too-wide` `switcher-with-a-child-too-wide` `sidebar-with-a-child-too-wide` `cluster-justify-start` `cluster-justify-center` `cluster-justify-end` `cluster-justify-space-between` `cluster-align-start` `cluster-align-center` `cluster-align-end` `cluster-align-baseline` `cluster-over-more-than-one-line` `grid-min-cell-xs` `grid-min-cell-sm` `grid-min-cell-md` `grid-min-cell-lg` `grid-min-cell-xl` `grid-larger-min-cell-never-narrower` `grid-with-fewer-children-than-fit` `grid-in-a-room-narrower-than-a-cell` `grid-cells-equally-high` `grid-cells-of-their-own-height` `switcher-threshold-xs` `switcher-threshold-sm` `switcher-threshold-md` `switcher-threshold-lg` `switcher-threshold-xl` `switcher-larger-threshold-never-narrower` `switcher-limit-2` `switcher-limit-3` `switcher-limit-4` `switcher-limit-5` `switcher-with-two-children-more-than-the-limit` `switcher-over-the-limit-and-the-first-is-hidden` `switcher-one-taken-from-the-middle-and-one-added` `switcher-with-one-child-more-taken-away` `sidebar-side-start` `sidebar-side-end` `sidebar-width-xs-the-same-in-two-rooms` `sidebar-width-sm-the-same-in-two-rooms` `sidebar-width-md-the-same-in-two-rooms` `sidebar-width-lg-the-same-in-two-rooms` `sidebar-width-xl-the-same-in-two-rooms` `sidebar-larger-width-never-narrower` `sidebar-the-other-keeps-half-side-start` `sidebar-the-other-keeps-half-side-end` `sidebar-with-one-child` `cluster-justify-end-right-to-left` `cluster-align-start-right-to-left` `cluster-over-more-than-one-line-right-to-left` `grid-with-fewer-children-than-fit-right-to-left` `grid-in-a-room-narrower-than-a-cell-right-to-left` `grid-cells-of-their-own-height-right-to-left` `switcher-threshold-md-right-to-left` `switcher-limit-3-right-to-left` `sidebar-side-start-right-to-left` `sidebar-width-md-the-same-in-two-rooms-right-to-left` `sidebar-the-other-keeps-half-side-end-right-to-left` `sidebar-with-one-child-right-to-left` `sidebar-one-of-two-hidden-right-to-left` `sidebar-first-of-three-hidden` `sidebar-last-of-three-hidden-side-end` `stack-gap-steps-as-in-a-cluster` `grid-gap-steps-as-in-a-cluster` `switcher-gap-steps-as-in-a-cluster` `sidebar-gap-steps-as-in-a-cluster` `a-closed-dialog-among-grid-children` `a-closed-popover-among-grid-children` `switcher-over-the-limit-without-a-script` `switcher-other-limits-without-a-script` | a grid or switcher inside a cluster, which gets only the width it needs; a sidebar with more than two children |
