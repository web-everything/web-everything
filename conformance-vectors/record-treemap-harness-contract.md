# Record Treemap: how to grade an implementation

Suite: `record-treemap.vectors.ts`, rules RM-1 to RM-11 of the Record Treemap page, with the rules of the Record Table
page and the part-kind rules that those name; the table at the end says which have a case. A case asks only for what a
reader or a page can observe, and for the `data-` names that the pages give. It never asks for class names or a markup
shape.

## Steps

- `render`: build one tree map with `attributes` (attribute name to text) and `properties` (the lists). Set everything
  before the element is connected, and wait until it is drawn. The page's language is `en`. The page is served over
  `https` from `https://app.example/list`, and no request has to reach another site. `width` is the width of the box in
  CSS pixels. `textSize`, when given, is the text size that the reader has set, in per cent of the usual one.
  `direction`, when given, is the direction of the page's text. `motion`, when `reduce`, means that the reader asks for
  less movement. Add no styles of your own, except where a key says so. Give each build its own copy of the lists.
- `press`: press with a pointer what `on` names, and wait until the part is drawn.
- `focus`: put the keyboard focus on what `on` names.
- `key`: press the key `key` (`Enter`, or a blank) where the focus is, and wait until the part is drawn.
- `set`: set `attributes` and `properties` of the tree map, all in the same turn of the page's script, with the part in
  place. Then wait until it is drawn again.

A record is named by its place in the lists, counted from zero. `on` is `["box", record]` (the box of that record on the
map), `["row", record]` (what opens it in its row), `["other"]` (the box for several records) or `["trail", name]` (that
name in the trail).

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part after the
last step, never taken from `expect` (a list of expected texts or names only says what to look for). Prove the driver
first: for each key, one sample that breaks that key MUST fail. The "map" is the drawing of boxes, and a "box" is a
shape on it that stands for one record or for several. The "rows" are the level shown, given as text. The "level" is
whole, or the record whose inside is shown. Where a value is given "by record", it is a set of pairs whose names are the
record numbers written as text.

| Key | The driver returns |
|---|---|
| `boxes` | the record of each box, in the order in which the part holds them, and the word `other` for a box for several records; the box for what the open record has itself counts as that record |
| `areas` | for each box, its area divided by the area of all boxes together, in tenths, rounded to the nearest whole number; gaps between boxes are not counted |
| `boxNames` | for each box but `other`, in the order of `boxes`, the name that its row gives |
| `opens` | the records of the boxes that answer to a press by showing what is in them |
| `rowOrder` | the record of each row, in the order shown |
| `rowNames` | the name written in each row, in the order shown, as the reader and assistive technology get it in full |
| `amounts` | by record, the number written as the amount in its row, or `null` where the row says that the amount is missing |
| `unitWritten` | whether every amount written in the rows has the text of the unit with it |
| `shares` | by record, the share of the level written in its row, in whole per cent; a row without one is not in the answer |
| `notes` | by record, the note written in its row; a row without one is not in the answer |
| `linkTargets` | by record, the full address that a press on the link of its row would follow; a row without a link is not in the answer |
| `rowOpens` | the records whose rows offer a way to open them, smallest number first |
| `rowsReached` | the records whose rows a reader can read at this width with the keyboard alone, as shown or after scrolling, smallest number first |
| `aside` | by record, for each record that the words beside the map list as having no area for want of an amount, its `data-missing` word |
| `asideRecords` | the records so listed, smallest number first |
| `atLeast` | the records whose row says that the amount is at least what is written, smallest number first |
| `hiddenSaid` | the records whose row shows an amount and says that something hidden is not in it, smallest number first |
| `covered` | by record, `[used, of]` of the partial count written in its row; a row without one is not in the answer |
| `unplaced` | what the list of records that could not be placed holds, smallest record first, each as [the record, the amount written for it]; an empty list when there is no such list |
| `otherSays` | [how many records, their amount together] that the box for several records gives in its words or its name, or `null` when there is no such box |
| `neutralApart` | whether the box of what belongs to nothing looks different from every other box of the level |
| `trail` | the names of the trail, from the whole to the level shown |
| `events` | every `level-change` event heard since the `render`, in order, each as `[from, to]` of its `detail`: the key of the level left and of the level shown, `null` for the whole; equal events are not taken together |
| `eventsAfterChange` | whether, at the moment each of these events is heard, the trail and the boxes already show the new level |
| `level` | what a page reads as the `level` attribute of the part, or `null` |
| `focusOn` | where the focus is: `["box", record]`, `drawing` (the map as a whole), `rows` (anything in the rows), `part` or `other` |
| `focusName` | the name of the map when the focus is on the map as a whole, else empty text |
| `warned` | whether the developer gets a warning while the case runs |
| `nowhere` | the expected texts found nowhere in the part: not in its words, its names, or a label, title, `data-` name or other attribute of what it draws; the attributes that the page itself set on the part do not count |
| `sameWhateverHidden` | whether the boxes, their areas, every written number and every name of the part are the same as in a second build in which each amount that an entry hides is 7 |
| `noElement` | the expected element names of which the part has no element made from a host text |
| `spills` | whether any word drawn for a box stands partly or wholly outside that box |
| `edgesSeen` | whether between every two boxes that touch an edge is seen, in a second build in which the driver sets every `--tone-*` and `--series-*` colour, and the colour of each box for several records, to one colour |
| `cutOff` | whether a box, a row or a name of the trail is partly or wholly out of sight without scrolling, or the page scrolls sideways |
| `stacked` | whether no two boxes stand side by side, or the rows stand before the map |
| `trailStart` | the side of the part, `left` or `right`, at which the first name of the trail stands |
| `moves` | whether, after the last step, anything in the part slides, grows or shrinks before it comes to rest |
| `text` | the expected texts that the visible words of the part contain |
| `saysSomething` | whether visible words, other than the part's name, the trail and the rows, say that there is nothing to show or to draw |
| `partName` | the name that assistive technology gives the part |
| `captionShown` | whether that name is also visible |
| `piecesHeld` | the expected `data-piece` names that the part carries |
| `foreignPieces` | the `data-piece` names on the part that are neither in the list of RS-1 nor start with `x-` |
| `redraws` | how many times the part draws after the last `set`, counting every state that the page's script could see |

**Web only:** `noElement`, `piecesHeld`, `foreignPieces`, `level`. A case with a key that a driver on another platform, or
any driver, cannot read is reported as incomplete, with the name of each such key, and never as passed.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail every key of a line in the case of that line, and MUST
pass every case for which it has no line.

| Faulty sample | Case | Keys |
|---|---|---|
| shows only what a box has itself | `amounts/a-box-shows-its-own-and-all-below` | `boxes` `areas` `amounts` `shares` |
| shows only what a box has itself | `amounts/an-open-box-shows-itself` | `boxes` `areas` `boxNames` `opens` |
| shows only what a box has itself | `amounts/something-missing-below-says-at-least` | `atLeast` `amounts` |
| shows only what a box has itself | `amounts/coverage-says-at-least` | `atLeast` |
| shows only what a box has itself | `hidden/every-sum-above-says-so` | `hiddenSaid` `amounts` |
| shows only what a box has itself | `hidden/the-level-between` | `hiddenSaid` `boxes` `areas` `amounts` `shares` |
| shows only what a box has itself | `open/a-press-on-a-box` | `boxes` `focusOn` |
| shows only what a box has itself | `open/enter-on-a-box` | `boxes` `focusOn` |
| shows only what a box has itself | `open/a-blank-on-a-box` | `boxes` `focusOn` |
| shows only what a box has itself | `open/a-press-in-a-row` | `boxes` |
| shows only what a box has itself | `open/enter-in-a-row` | `boxes` |
| shows only what a box has itself | `open/a-blank-in-a-row` | `boxes` |
| shows only what a box has itself | `open/the-page-sets-the-level` | `boxes` |
| shows only what a box has itself | `open/an-unknown-level-shows-the-whole` | `boxes` |
| shows only what a box has itself | `back/to-the-box-one-came-from` | `boxes` |
| shows only what a box has itself | `back/two-levels-at-once` | `boxes` |
| shows only what a box has itself | `back/and-in-again` | `boxes` |
| shows only what a box has itself | `rows/what-a-row-says` | `rowOrder` `rowNames` `amounts` `shares` |
| shows only what a box has itself | `room/right-to-left` | `boxes` |
| shows only what a box has itself | `room/less-movement` | `boxes` |
| shows only what a box has itself | `redraw/new-amounts-keep-level-and-focus` | `boxes` `areas` `focusOn` |
| shows only what a box has itself | `text/keys-are-never-shown` | `boxes` |
| gives an open box no box for itself | `amounts/an-open-box-shows-itself` | `boxes` `areas` `boxNames` |
| gives an open box no box for itself | `hidden/the-level-between` | `boxes` `areas` `amounts` `shares` |
| gives an open box no box for itself | `unassigned/inside-a-box` | `boxes` `areas` |
| gives an open box no box for itself | `open/a-press-on-a-box` | `boxes` |
| gives an open box no box for itself | `open/enter-on-a-box` | `boxes` |
| gives an open box no box for itself | `open/a-blank-on-a-box` | `boxes` |
| gives an open box no box for itself | `open/a-press-in-a-row` | `boxes` |
| gives an open box no box for itself | `open/enter-in-a-row` | `boxes` |
| gives an open box no box for itself | `open/a-blank-in-a-row` | `boxes` |
| gives an open box no box for itself | `open/the-page-sets-the-level` | `boxes` |
| gives an open box no box for itself | `back/and-in-again` | `boxes` |
| gives an open box no box for itself | `room/right-to-left` | `boxes` |
| gives an open box no box for itself | `room/less-movement` | `boxes` |
| gives an open box no box for itself | `redraw/new-amounts-keep-level-and-focus` | `boxes` `areas` |
| gives an open box no box for itself | `redraw/the-open-box-is-gone` | `boxes` `areas` |
| gives an open box no box for itself | `text/host-text-is-never-markup` | `text` |
| gives an open box no box for itself | `text/keys-are-never-shown` | `boxes` |
| ignores own-label | `amounts/an-open-box-shows-itself` | `boxNames` |
| ignores own-label | `text/host-text-is-never-markup` | `text` |
| counts nothing itself as a gap | `amounts/nothing-itself-is-no-gap` | `aside` |
| counts nothing itself as a gap | `amounts/coverage-says-at-least` | `atLeast` |
| counts nothing itself as a gap | `hidden/the-box-itself` | `aside` `amounts` |
| takes a leaf without an amount as zero | `amounts/a-leaf-without-an-amount-and-a-zero` | `aside` `amounts` |
| takes a leaf without an amount as zero | `pieces/carry-their-names` | `piecesHeld` |
| draws an amount below zero by its size | `amounts/below-zero-has-no-area` | `boxes` `areas` `asideRecords` |
| drops an unreadable amount without a word | `amounts/below-zero-has-no-area` | `asideRecords` |
| drops an unreadable amount without a word | `amounts/unreadable-has-no-area` | `aside` |
| lists a zero as missing | `amounts/a-leaf-without-an-amount-and-a-zero` | `aside` `amounts` |
| lists a zero as missing | `empty/a-sum-of-zero` | `amounts` |
| says no sum is partial | `amounts/something-missing-below-says-at-least` | `atLeast` |
| says no sum is partial | `amounts/coverage-says-at-least` | `atLeast` |
| ignores coverage | `amounts/coverage-says-at-least` | `atLeast` `covered` |
| says nothing above of what is hidden | `hidden/every-sum-above-says-so` | `hiddenSaid` |
| says nothing above of what is hidden | `hidden/the-level-between` | `hiddenSaid` |
| counts the hidden amount in the sums | `hidden/every-sum-above-says-so` | `amounts` `sameWhateverHidden` |
| counts the hidden amount in the sums | `hidden/the-level-between` | `boxes` `areas` `amounts` `shares` `nowhere` `sameWhateverHidden` |
| counts the hidden amount in the sums | `hidden/the-box-itself` | `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `hidden/every-sum-above-says-so` | `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `hidden/the-level-between` | `shares` `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `hidden/the-box-itself` | `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `hidden/every-sum-above-says-so` | `nowhere` `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `hidden/the-level-between` | `nowhere` `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `hidden/the-box-itself` | `nowhere` `sameWhateverHidden` |
| gives every box the same area | `amounts/a-box-shows-its-own-and-all-below` | `areas` |
| gives every box the same area | `amounts/an-open-box-shows-itself` | `areas` |
| gives every box the same area | `amounts/nothing-itself-is-no-gap` | `areas` |
| gives every box the same area | `amounts/a-leaf-without-an-amount-and-a-zero` | `areas` |
| gives every box the same area | `amounts/below-zero-has-no-area` | `areas` |
| gives every box the same area | `amounts/unreadable-has-no-area` | `areas` |
| gives every box the same area | `hidden/the-level-between` | `areas` |
| gives every box the same area | `areas/largest-first` | `areas` |
| gives every box the same area | `areas/max-boxes-does-the-same-by-count` | `areas` |
| gives every box the same area | `areas/other-is-opened-and-the-level-stays` | `areas` |
| gives every box the same area | `unassigned/comes-last-and-looks-neutral` | `areas` |
| gives every box the same area | `unassigned/inside-a-box` | `areas` |
| gives every box the same area | `redraw/new-amounts-keep-level-and-focus` | `areas` |
| gives every box the same area | `redraw/the-open-box-is-gone` | `areas` |
| keeps the order given | `amounts/an-open-box-shows-itself` | `boxes` `areas` `boxNames` |
| keeps the order given | `hidden/the-level-between` | `boxes` `areas` |
| keeps the order given | `areas/largest-first` | `boxes` `areas` `rowOrder` |
| keeps the order given | `unassigned/comes-last-and-looks-neutral` | `boxes` `areas` `rowOrder` |
| keeps the order given | `open/a-press-on-a-box` | `boxes` |
| keeps the order given | `open/enter-on-a-box` | `boxes` |
| keeps the order given | `open/a-blank-on-a-box` | `boxes` |
| keeps the order given | `open/a-press-in-a-row` | `boxes` |
| keeps the order given | `open/enter-in-a-row` | `boxes` |
| keeps the order given | `open/a-blank-in-a-row` | `boxes` |
| keeps the order given | `open/the-page-sets-the-level` | `boxes` |
| keeps the order given | `back/and-in-again` | `boxes` |
| keeps the order given | `room/right-to-left` | `boxes` |
| keeps the order given | `room/less-movement` | `boxes` |
| keeps the order given | `redraw/new-amounts-keep-level-and-focus` | `boxes` `areas` |
| keeps the order given | `redraw/the-open-box-is-gone` | `boxes` `areas` |
| keeps the order given | `text/keys-are-never-shown` | `boxes` |
| draws what is too small on its own | `areas/what-is-too-small-goes-into-other` | `boxes` `otherSays` |
| ignores max-boxes | `areas/max-boxes-does-the-same-by-count` | `boxes` `areas` `otherSays` |
| ignores max-boxes | `areas/other-is-opened-and-the-level-stays` | `boxes` `areas` |
| takes a max-boxes that cannot be read as one | `areas/a-max-boxes-that-cannot-be-read-counts-as-not-given` | `boxes` |
| says how many are in other and not how much | `areas/what-is-too-small-goes-into-other` | `otherSays` |
| says how many are in other and not how much | `areas/max-boxes-does-the-same-by-count` | `otherSays` |
| sends an event when other is opened | `areas/other-is-opened-and-the-level-stays` | `events` |
| does not open other | `areas/other-is-opened-and-the-level-stays` | `boxes` `areas` |
| spreads the unassigned over the others | `unassigned/comes-last-and-looks-neutral` | `boxes` `areas` `rowOrder` |
| spreads the unassigned over the others | `unassigned/inside-a-box` | `boxes` `areas` |
| puts the unassigned by its size | `unassigned/comes-last-and-looks-neutral` | `boxes` `areas` `rowOrder` |
| puts the unassigned by its size | `unassigned/inside-a-box` | `boxes` `areas` |
| colours the unassigned like any box | `unassigned/comes-last-and-looks-neutral` | `neutralApart` |
| colours the unassigned like any box | `unassigned/inside-a-box` | `neutralApart` |
| drops a box whose parent is not there | `wrong/no-parent-there` | `unplaced` |
| drops a box whose parent is not there | `wrong/a-circle-and-an-own-parent` | `unplaced` |
| drops a box whose parent is not there | `wrong/a-key-twice` | `unplaced` |
| drops a box whose parent is not there | `pieces/carry-their-names` | `piecesHeld` |
| draws a circle in the top level | `wrong/a-circle-and-an-own-parent` | `boxes` `unplaced` `warned` |
| lets the second of two equal keys count | `wrong/a-key-twice` | `boxes` `unplaced` `amounts` `warned` |
| does not warn the developer | `wrong/no-parent-there` | `warned` |
| does not warn the developer | `wrong/a-circle-and-an-own-parent` | `warned` |
| does not warn the developer | `wrong/a-key-twice` | `warned` |
| does not warn the developer | `open/an-unknown-level-shows-the-whole` | `warned` |
| does not open by a press | `areas/other-is-opened-and-the-level-stays` | `boxes` `areas` |
| does not open by a press | `open/a-press-on-a-box` | `trail` `boxes` `events` `focusOn` |
| does not open by a press | `open/a-press-in-a-row` | `trail` `boxes` `events` `focusOn` |
| does not open by a press | `open/where-no-box-opens` | `boxes` `events` `focusOn` `focusName` |
| does not open by a press | `back/to-the-box-one-came-from` | `events` `focusOn` |
| does not open by a press | `back/two-levels-at-once` | `events` `focusOn` |
| does not open by a press | `back/and-in-again` | `trail` `boxes` `events` |
| does not open by a press | `rows/a-tiny-box-is-opened-from-its-row` | `trail` `boxes` `events` `focusOn` |
| does not open by a press | `room/less-movement` | `trail` `boxes` `events` |
| does not open by a press | `redraw/new-amounts-keep-level-and-focus` | `trail` `boxes` `areas` `events` `focusOn` |
| does not open by a press | `redraw/the-open-box-is-gone` | `trail` `boxes` `areas` |
| does not open by a press | `text/keys-are-never-shown` | `trail` `boxes` `events` |
| does not open by Enter | `open/enter-on-a-box` | `trail` `boxes` `events` `focusOn` |
| does not open by Enter | `open/enter-in-a-row` | `trail` `boxes` `events` |
| does not open by a blank | `open/a-blank-on-a-box` | `trail` `boxes` `events` `focusOn` |
| does not open by a blank | `open/a-blank-in-a-row` | `trail` `boxes` `events` |
| does not open from a row | `open/a-press-in-a-row` | `trail` `boxes` `events` `focusOn` |
| does not open from a row | `open/enter-in-a-row` | `trail` `boxes` `events` |
| does not open from a row | `open/a-blank-in-a-row` | `trail` `boxes` `events` |
| does not open from a row | `rows/a-tiny-box-is-opened-from-its-row` | `trail` `boxes` `events` `focusOn` |
| sends the event twice | `open/a-press-on-a-box` | `events` |
| sends the event twice | `open/enter-on-a-box` | `events` |
| sends the event twice | `open/a-blank-on-a-box` | `events` |
| sends the event twice | `open/a-press-in-a-row` | `events` |
| sends the event twice | `open/enter-in-a-row` | `events` |
| sends the event twice | `open/a-blank-in-a-row` | `events` |
| sends the event twice | `open/where-no-box-opens` | `events` |
| sends the event twice | `back/to-the-box-one-came-from` | `events` |
| sends the event twice | `back/two-levels-at-once` | `events` |
| sends the event twice | `back/and-in-again` | `events` |
| sends the event twice | `rows/a-tiny-box-is-opened-from-its-row` | `events` |
| sends the event twice | `room/less-movement` | `events` |
| sends the event twice | `redraw/new-amounts-keep-level-and-focus` | `events` |
| sends the event twice | `text/keys-are-never-shown` | `events` |
| tells the new level as the one left | `open/a-press-on-a-box` | `events` |
| tells the new level as the one left | `open/enter-on-a-box` | `events` |
| tells the new level as the one left | `open/a-blank-on-a-box` | `events` |
| tells the new level as the one left | `open/a-press-in-a-row` | `events` |
| tells the new level as the one left | `open/enter-in-a-row` | `events` |
| tells the new level as the one left | `open/a-blank-in-a-row` | `events` |
| tells the new level as the one left | `open/where-no-box-opens` | `events` |
| tells the new level as the one left | `back/to-the-box-one-came-from` | `events` |
| tells the new level as the one left | `back/two-levels-at-once` | `events` |
| tells the new level as the one left | `back/and-in-again` | `events` |
| tells the new level as the one left | `rows/a-tiny-box-is-opened-from-its-row` | `events` |
| tells the new level as the one left | `room/less-movement` | `events` |
| tells the new level as the one left | `redraw/new-amounts-keep-level-and-focus` | `events` |
| tells the new level as the one left | `text/keys-are-never-shown` | `events` |
| sends the event before it draws | `open/a-press-on-a-box` | `eventsAfterChange` |
| sends an event when the page sets the level | `open/the-page-sets-the-level` | `events` |
| ignores a level that the page sets later | `open/the-page-sets-the-level` | `trail` `boxes` |
| shows nothing for an unknown level | `open/an-unknown-level-shows-the-whole` | `boxes` |
| leaves the focus behind after opening | `open/a-press-on-a-box` | `focusOn` |
| leaves the focus behind after opening | `open/enter-on-a-box` | `focusOn` |
| leaves the focus behind after opening | `open/a-blank-on-a-box` | `focusOn` |
| leaves the focus behind after opening | `open/a-press-in-a-row` | `focusOn` |
| leaves the focus behind after opening | `open/enter-in-a-row` | `focusOn` |
| leaves the focus behind after opening | `open/a-blank-in-a-row` | `focusOn` |
| leaves the focus behind after opening | `open/where-no-box-opens` | `focusOn` `focusName` |
| leaves the focus behind after opening | `rows/a-tiny-box-is-opened-from-its-row` | `focusOn` |
| leaves the focus behind after opening | `redraw/new-amounts-keep-level-and-focus` | `focusOn` |
| moves the focus out of the rows | `open/a-press-in-a-row` | `focusOn` |
| moves the focus out of the rows | `open/enter-in-a-row` | `focusOn` |
| moves the focus out of the rows | `open/a-blank-in-a-row` | `focusOn` |
| moves the focus out of the rows | `rows/a-tiny-box-is-opened-from-its-row` | `focusOn` |
| gives the drawing no name | `open/where-no-box-opens` | `focusName` |
| focuses the first box after going back | `back/to-the-box-one-came-from` | `focusOn` |
| does not lead back from the trail | `back/to-the-box-one-came-from` | `boxes` `events` `focusOn` |
| does not lead back from the trail | `back/two-levels-at-once` | `boxes` `events` `focusOn` |
| does not lead back from the trail | `back/and-in-again` | `events` |
| steps back one level only | `back/two-levels-at-once` | `boxes` `events` `focusOn` |
| ignores root-label | `amounts/an-open-box-shows-itself` | `trail` |
| ignores root-label | `open/a-press-on-a-box` | `trail` |
| ignores root-label | `open/enter-on-a-box` | `trail` |
| ignores root-label | `open/a-blank-on-a-box` | `trail` |
| ignores root-label | `open/a-press-in-a-row` | `trail` |
| ignores root-label | `open/enter-in-a-row` | `trail` |
| ignores root-label | `open/a-blank-in-a-row` | `trail` |
| ignores root-label | `open/the-page-sets-the-level` | `trail` |
| ignores root-label | `back/and-in-again` | `trail` |
| ignores root-label | `rows/a-tiny-box-is-opened-from-its-row` | `trail` |
| ignores root-label | `room/less-movement` | `trail` |
| ignores root-label | `redraw/new-amounts-keep-level-and-focus` | `trail` |
| ignores root-label | `redraw/the-open-box-is-gone` | `trail` |
| ignores root-label | `text/host-text-is-never-markup` | `text` |
| ignores root-label | `text/keys-are-never-shown` | `trail` |
| writes no unit | `rows/what-a-row-says` | `unitWritten` |
| writes no unit | `text/host-text-is-never-markup` | `text` |
| leaves the note out of the row | `rows/what-a-row-says` | `notes` |
| leaves the note out of the row | `pieces/carry-their-names` | `piecesHeld` |
| leaves the note out of the row | `text/host-text-is-never-markup` | `text` |
| makes no link in the row | `rows/what-a-row-says` | `linkTargets` |
| makes no link in the row | `pieces/carry-their-names` | `piecesHeld` |
| gives no way in from a row | `open/a-press-in-a-row` | `trail` `boxes` `events` `focusOn` |
| gives no way in from a row | `open/enter-in-a-row` | `trail` `boxes` `events` |
| gives no way in from a row | `open/a-blank-in-a-row` | `trail` `boxes` `events` |
| gives no way in from a row | `rows/what-a-row-says` | `rowOpens` |
| gives no way in from a row | `rows/a-tiny-box-is-opened-from-its-row` | `trail` `boxes` `events` `focusOn` |
| cuts the name in the row too | `rows/a-long-name-is-cut-in-its-box-only` | `rowNames` |
| lets a long name run out of its box | `rows/a-long-name-is-cut-in-its-box-only` | `spills` |
| tells boxes apart by colour alone | `look/edges-are-seen-without-colour` | `edgesSeen` |
| cuts boxes off in a narrow place | `room/a-narrow-window` | `cutOff` |
| cuts boxes off in a narrow place | `room/large-text` | `cutOff` |
| keeps boxes side by side in a narrow place | `room/a-narrow-window` | `stacked` |
| cuts large text off | `room/large-text` | `cutOff` |
| starts the trail at the left in a right-to-left page | `room/right-to-left` | `trailStart` |
| slides whatever the reader asks | `room/less-movement` | `moves` |
| shows the whole again after new amounts | `redraw/new-amounts-keep-level-and-focus` | `trail` `boxes` `areas` |
| shows the whole again after new amounts | `redraw/the-open-box-is-gone` | `trail` `boxes` `areas` |
| loses the focus on new amounts | `redraw/new-amounts-keep-level-and-focus` | `focusOn` |
| draws after each change | `redraw/new-amounts-keep-level-and-focus` | `redraws` |
| shows the whole when the open box is gone | `redraw/the-open-box-is-gone` | `trail` `boxes` `areas` |
| ignores the empty text | `empty/says-the-empty-text` | `text` |
| says nothing when there is no record and no empty text | `empty/says-that-there-is-nothing` | `saysSomething` |
| draws boxes for a sum of zero | `empty/a-sum-of-zero` | `saysSomething` `boxes` |
| ignores caption-hidden | `name/hidden-from-sight-only` | `captionShown` |
| hides the name from assistive technology too | `name/hidden-from-sight-only` | `partName` |
| gives the pieces names of its own | `pieces/carry-their-names` | `piecesHeld` `foreignPieces` |
| reads a label as markup | `text/host-text-is-never-markup` | `noElement` `text` |
| writes the key on the box | `text/keys-are-never-shown` | `nowhere` |
| forgets the level when other is opened | `areas/other-is-opened-and-the-level-stays` | `level` |
| lets the keyboard reach only the first row | `room/large-text` | `rowsReached` |
| hides the name from sight unasked | `name/the-label-is-seen-and-is-the-name` | `captionShown` |

The case names are short for `record-treemap/<name>`.

## Not graded

Whether the part's own words (for itself, for what belongs to nothing, for nothing to show, for "at least" and for what
is hidden) mean the right thing: a person reads them. Each rule below says what has no case.

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags and the other steps and keys to what they say above. A
runner drives each case of the suite and judges it. A JavaScript implementation imports `recordTreemapSuite` from
`@webeverything/conformance-vectors`. Areas, widths, looks, focus, movement and redraws need a real browser; elsewhere
report those cases as incomplete.

## Rules and cases

| Rule | Cases | Not graded |
|---|---|---|
| RM-1 | `amounts/a-box-shows-its-own-and-all-below`, `amounts/an-open-box-shows-itself`, `amounts/nothing-itself-is-no-gap` | an open box that has a gap of its own |
| RM-2 | `areas/*` | where "too small to be seen or pressed" begins; the order of equal amounts; how one leaves the box for several records; whether `max-boxes` counts the box of what belongs to nothing |
| RM-3 | `amounts/*`, `hidden/*` | the words for a number below zero; how the words beside the map stop after five names; a partial count beside a sum with something hidden |
| RM-4 | `unassigned/*` | that the box looks neutral, beyond unlike the others; the part's own words for it |
| RM-5 | `wrong/*` | what stands below a record that could not be placed |
| RM-6 | `open/*`, `back/*` | a box without anything in it that is pressed |
| RM-7 | `open/*`, `back/*`, `redraw/new-amounts-keep-level-and-focus` | which row has the focus after a step in the rows; the focus and the event when the open box goes away |
| RM-8 | `rows/*`, `open/a-press-in-a-row`, `open/enter-in-a-row`, `open/a-blank-in-a-row` | the 24 CSS pixels themselves; where the rows stand |
| RM-9 | `rows/a-long-name-is-cut-in-its-box-only`, `look/edges-are-seen-without-colour` | that colour means nothing |
| RM-10 | `redraw/new-amounts-keep-level-and-focus`, `room/*` | |
| RM-11 | `empty/*` | the part's own words |
| RV-1 | `amounts/a-leaf-without-an-amount-and-a-zero`, `hidden/*` | |
| RV-3 | `amounts/unreadable-has-no-area` | a list of entries where only one says hidden |
| RV-5 | `look/edges-are-seen-without-colour` | tones, which the tree map takes no word for |
| RV-10 | `text/host-text-is-never-markup` | `empty` as markup |
| RV-11 | | no case writes a number in another language, a date or a zone |
| RV-12 | | the tree map writes no time |
| RV-13 | `areas/*` | |
| RV-16 | `redraw/*` | the scroll place; that a redraw is not announced; keys that are missing |
| RV-17 | | the tree map takes no such word |
| RV-18 | | no rule of the tree map lets the page give an element |
| RS-1 | `pieces/carry-their-names` | the pieces that no case asks for |
| PP-3 | | asked of the page that styles the part |
| PP-4 | `rows/a-tiny-box-is-opened-from-its-row` | the size of each control |
| PP-5 | | colours and contrast, which need the page's theme |
