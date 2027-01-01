# Record Treemap: how to grade an implementation

Suite: `record-treemap.vectors.ts`, rules RM-1 to RM-11 of the Record Treemap page, with the rules of the Record Table
page and the part-kind rules that those name; the table at the end says which have a case. A case asks only for what a
reader or a page can observe, and for the `data-` names that the pages give. It never asks for class names or a markup
shape.

## Steps

- `render`: build one tree map with `attributes` (attribute name to text) and `properties` (the lists). Set everything
  before the element is connected, and wait until it is drawn. The page's language is `en`, or `lang` when given. The page is served over
  `https` from `https://app.example/list`, and no request has to reach another site. `width` is the width of the box in
  CSS pixels: the room that the part itself has. `window`, when given, is the width of the window; without it the window
  is as wide as that room. `fit`, when given, says by record how much room the box of that record has for words (below).
  `size`, when given, says by record how wide and how high, in CSS pixels, the driver makes the box of that record, in
  the way it makes room for words.
  `textSize`, when given, is the text size that the reader has set, in per cent of the usual one.
  `direction`, when given, is the direction of the page's text. `motion`, when `reduce`, means that the reader asks for
  less movement. Add no styles of your own, except where a key says so. Give each build its own copy of the lists.
- `press`: press with a pointer what `on` names, and wait until the part is drawn.
- `hover`: move the pointer over what `on` names without pressing, and wait until the part is drawn.
- `focus`: put the keyboard focus on what `on` names.
- `key`: press the key `key` (`Enter`, or a blank) where the focus is, and wait until the part is drawn.
- `set`: set `attributes` and `properties` of the tree map, all in the same turn of the page's script, with the part in
  place. An attribute given as `null` is taken away from the part. `width`, when given, becomes the width of the part's
  room; the window stays as it is. Then wait until it is drawn again.

**Room for words.** The width of a text is its width measured on one line, in the type that the box uses for it. The room
of a box is the space inside its edge where words can stand. `fit` names for a record which room the driver makes:

- `all`: wider than name, amount and share one after the other with a blank between, and three lines of text high;
- `name-and-share`: one line high, wide enough for name and share one after the other, too narrow for the amount as well;
- `name`: one line high, wide enough for the name, too narrow for the share as well;
- `none`: one line high and narrower than the name, but wide enough for the amount or the share alone.

The driver may choose the part's room and may give boxes a size through the names for styling that the page gives. It
changes no input of the case. A record that `fit` does not name has whatever room the part gives it.

A record is named by its place in the lists, counted from zero. `on` is `["box", record]` (the box of that record on the
map), `["row", record]` (what opens it in its row), `["other"]` (the box for several records) or `["trail", name]` (that
name in the trail).

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part after the
last step, never taken from `expect` (a list of expected texts or names only says what to look for). Prove the driver
first: for each key, one sample that breaks that key MUST fail. The "map" is the drawing of boxes, and a "box" is a
shape on it that stands for one record or for several. The "rows" are the level shown, given as text. The "level" is
whole, or the record whose inside is shown. A row of the part's own table is there also when only sight, or only
assistive technology, gets it. Where a value is given "by record", it is a set of pairs whose names are the
record numbers written as text.

| Key | The driver returns |
|---|---|
| `boxes` | the record of each box, in the order in which the part holds them, and the word `other` for a box for several records; the box for what the open record has itself counts as that record |
| `areas` | for each box, its area divided by the area of all boxes together, in tenths, rounded to the nearest whole number; gaps between boxes are not counted |
| `boxesBefore` | what `boxes` was before the last step |
| `boxNames` | for each box but `other`, in the order of `boxes`, the name that its row gives |
| `boxWords` | by record, for each box but `other`, which of `name`, `amount` and `share` are seen whole in it, in that order; an empty list for a box with none |
| `boxWordsBefore` | what `boxWords` was before the last step |
| `boxPartWords` | the records of the boxes that show a part of a name, an amount or a share: cut off, or ended with dots |
| `boxSays` | by record, for each box but `other`, which of `name`, `amount`, `share`, `note`, `origin` and `warning`, in that order, the name that assistive technology gives the box holds in full; for a box that is a link, the name and the description of that link itself, taken together, and nothing that stands only around it; whether or not the pointer or the focus is on it. `origin` and `warning` are what they are for `tip` |
| `tip` | by record, which of `name`, `amount`, `share`, `note`, `origin` and `warning`, in that order, are seen in full because the pointer is over that box or the focus is on it, beyond what the box and the rows show without either. A name or a note is in full only as the page gave it, signs of markup included. `origin` is the origin (scheme, host and port) of the link that the box is, and `warning` the words that say that its text names another address. A record with none is not in the answer |
| `tipBefore` | what `tip` was before the last step |
| `unassignedBeside` | by record, for each record of what belongs to nothing that the words beside the map name because it is in the box for several records, the share written there in whole per cent, a share written as less than one counting as 0; `null` where no share is written |
| `opens` | the records of the boxes that answer to a press by showing what is in them |
| `rowOrder` | the record of each row, in the order shown |
| `rowNames` | the name written in each row, in the order shown, as the reader and assistive technology get it in full |
| `amounts` | by record, the number written as the amount in its row, or `null` where the row says that the amount is missing |
| `unitWritten` | whether every amount written in the rows has the text of the unit with it |
| `shares` | by record, the share of the level written in its row, in whole per cent; a row without one is not in the answer |
| `notes` | by record, the note written in its row; a row without one is not in the answer |
| `linkTargets` | by record, the full address that a press on the link of its row would follow; a row without a link is not in the answer. On the web it is read from the link's `href` and then pressed, as the Record Table's contract says of the same key, with its run of several presses on one page: `not as pressed` and `refused, but followed` count here too, so a row with a refused link that is followed is in the answer |
| `rowOrigins` | by record, the origin (scheme, host and port) written beside the link of its row; a row with none written is not in the answer |
| `rowWarnings` | the records whose row says that the text of its link names another address, smallest number first |
| `rowRefused` | the records whose row says that its link is not allowed, smallest number first |
| `readsZero` | the records whose row gives the amount as 0, such as `0` or `0.00`, smallest number first |
| `announced` | whether assistive technology is given an announcement after a `set` |
| `rowsBefore` | what `rowOrder` was before the last `set` |
| `boxStops` | the boxes of the map that the keyboard stops on, in the order in which the part holds them, each as in `boxes` |
| `boxLinks` | by record, the full address that a press with a pointer on its box would follow; a box that follows none is not in the answer |
| `boxKeyLinks` | by record, the full address that `Enter` would follow with the focus on its box; a box where it would follow none is not in the answer |
| `boxLinkNames` | by record, for each box that assistive technology finds as a link, the name that it gives that link |
| `boxOrigins` | by record, for each box that is a link, the origin (scheme, host and port) written with its name; a box with none written is not in the answer |
| `boxWarnings` | the records of the boxes that are links and say that their text names another address, smallest number first |
| `noHandle` | whether the page that the link of a box or row opens gets no handle on this one |
| `originOnly` | whether following such a link sends no referrer beyond the origin of this page |
| `askedFor` | whether the part asked for a link's address before anybody pressed it |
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
| `focusOn` | where the focus is: `["box", record]` (the record is the word `other` for the box for several records), `drawing` (the map as a whole), `rows` (anything in the rows), `part` or `other` |
| `focusName` | the name of the map when the focus is on the map as a whole, else empty text |
| `warned` | whether the developer gets a warning while the case runs |
| `nowhere` | the expected texts found nowhere in the part, what it shows on hover or focus at the end of the case included: not in its words, its names, or a label, title, `data-` name or other attribute of what it draws; the attributes that the page itself set on the part do not count |
| `sameWhateverHidden` | whether the boxes, their areas, every written number, also in what it shows on hover or focus, and every name of the part are the same as in a second build, taken through the same steps, in which each amount that an entry hides is 7 |
| `noElement` | the expected element names of which the part has no element made from a host text, in the page or inside a drawing (SVG), what it shows on hover or focus at the end of the case included |
| `spills` | whether any word drawn for a box stands partly or wholly outside that box |
| `edgesSeen` | whether between every two boxes that touch an edge is seen, in a second build in which the driver sets every `--tone-*` and `--series-*` colour, and the colour of each box for several records, to one colour |
| `cutOff` | whether a box, a row or a name of the trail is partly or wholly out of sight without scrolling, or the page scrolls sideways |
| `stacked` | whether the boxes stand one below the other, no two side by side |
| `stackedBefore` | what `stacked` was before the last `set` |
| `wholeWidth` | whether every box is as wide as the room that the map has |
| `topDown` | the boxes from the top down, each as in `boxes` |
| `lowBoxes` | the boxes that are lower than 44 CSS pixels, each as in `boxes` |
| `heightsInOrder` | whether no box is lower than a box with a smaller amount; the amount of `other` is the sum of what is in it |
| `higherForMore` | whether the box of the largest amount is higher than the box of the smallest, with no limit on the height of the part |
| `trailStart` | the side of the part, `left` or `right`, at which the first name of the trail stands |
| `moves` | whether, after the last step, anything in the part slides, grows or shrinks before it comes to rest |
| `text` | the expected texts that the visible words of the part contain |
| `saysSomething` | whether visible words, other than the part's name, the trail and the rows, say that there is nothing to show or to draw |
| `partName` | the name that assistive technology gives the part |
| `captionShown` | whether that name is also visible |
| `piecesHeld` | the expected `data-piece` names that the part carries |
| `foreignPieces` | the `data-piece` names on the part that are neither in the list of RS-1 nor start with `x-` |
| `redraws` | how many times the part draws after the last `set`, counting every state that the page's script could see |
| `smallBoxes` | of the records that `size` names, those whose box on the level shown, as measured, is less than 24 CSS pixels wide or less than 24 high, smallest number first |
| `smallBoxesBefore` | what `smallBoxes` was before the last step |
| `rowControlsTooSmall` | the records whose way to open them in their row, as measured, is less than 24 CSS pixels wide or high and falls under none of the exceptions of PP-4, smallest number first |

**Web only:** `noElement`, `piecesHeld`, `foreignPieces`, `level`, `noHandle`, `originOnly`. A case with a key that a driver on another platform, or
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
| shows only what a box has itself | `open/where-no-box-opens` | `boxes` `events` `focusOn` `focusName` |
| shows only what a box has itself | `open/the-page-sets-the-level` | `boxes` |
| shows only what a box has itself | `open/an-unknown-level-shows-the-whole` | `boxes` |
| shows only what a box has itself | `open/a-box-with-nothing-in-it-does-nothing` | `boxes` |
| shows only what a box has itself | `back/to-the-box-one-came-from` | `boxes` |
| shows only what a box has itself | `back/two-levels-at-once` | `boxes` `events` |
| shows only what a box has itself | `back/and-in-again` | `boxes` |
| shows only what a box has itself | `rows/what-a-row-says` | `rowOrder` `rowNames` `amounts` `shares` |
| shows only what a box has itself | `rows/a-box-just-under-24-is-opened-from-its-row` | `boxes` |
| shows only what a box has itself | `words/a-box-without-words-still-opens` | `boxes` |
| shows only what a box has itself | `room/at-480-the-boxes-share-the-width` | `boxes` |
| shows only what a box has itself | `room/below-480-one-below-the-other` | `topDown` |
| shows only what a box has itself | `room/right-to-left` | `boxes` |
| shows only what a box has itself | `room/less-movement` | `boxes` |
| shows only what a box has itself | `redraw/new-amounts-keep-level-and-focus` | `boxes` `areas` `focusOn` |
| shows only what a box has itself | `text/keys-are-never-shown` | `boxes` |
| shows only what a box has itself | `table/set-leaves-it-out` | `rowsBefore` `boxes` |
| shows only what a box has itself | `table/taken-away-brings-it-back` | `rowOrder` `amounts` `boxes` |
| shows only what a box has itself | `table/a-box-too-small-to-press-gets-no-row` | `boxes` `otherSays` |
| shows only what a box has itself | `links/a-box-that-opens-stays-what-it-is` | `boxes` |
| shows only what a box has itself | `links/a-hidden-record-that-opens-gives-no-link` | `opens` |
| shows only what a box has itself | `open/the-part-writes-no-level` | `boxes` `events` |
| shows only what a box has itself | `hidden/the-text-on-hover-gives-no-hidden-number` | `hiddenSaid` |
| shows only what a box has itself | `hidden/the-text-on-focus-gives-no-hidden-number` | `hiddenSaid` |
| gives an open box no box for itself | `amounts/an-open-box-shows-itself` | `boxes` `areas` `boxNames` |
| gives an open box no box for itself | `hidden/the-level-between` | `boxes` `areas` `amounts` `shares` |
| gives an open box no box for itself | `amounts/the-open-box-says-what-it-lacks` | `aside` `asideRecords` `amounts` |
| gives an open box no box for itself | `unassigned/inside-a-box` | `boxes` `areas` |
| gives an open box no box for itself | `open/a-press-on-a-box` | `boxes` |
| gives an open box no box for itself | `open/enter-on-a-box` | `boxes` |
| gives an open box no box for itself | `open/a-blank-on-a-box` | `boxes` |
| gives an open box no box for itself | `open/a-press-in-a-row` | `boxes` |
| gives an open box no box for itself | `open/enter-in-a-row` | `boxes` |
| gives an open box no box for itself | `open/a-blank-in-a-row` | `boxes` |
| gives an open box no box for itself | `open/the-page-sets-the-level` | `boxes` |
| gives an open box no box for itself | `open/a-box-with-nothing-in-it-does-nothing` | `boxes` |
| gives an open box no box for itself | `back/and-in-again` | `boxes` |
| gives an open box no box for itself | `rows/a-box-just-under-24-is-opened-from-its-row` | `boxes` |
| gives an open box no box for itself | `rows/a-box-of-24-is-opened-by-a-press` | `boxes` |
| gives an open box no box for itself | `words/a-box-without-words-still-opens` | `boxes` |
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
| counts nothing itself as a gap | `areas/the-way-back-from-other` | `rowOrder` |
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
| ignores coverage | `hidden/a-hidden-amount-shows-no-partial-count` | `covered` |
| says nothing above of what is hidden | `hidden/every-sum-above-says-so` | `hiddenSaid` |
| says nothing above of what is hidden | `hidden/the-level-between` | `hiddenSaid` |
| says nothing above of what is hidden | `hidden/the-text-on-hover-gives-no-hidden-number` | `hiddenSaid` |
| says nothing above of what is hidden | `hidden/the-text-on-focus-gives-no-hidden-number` | `hiddenSaid` |
| counts the hidden amount in the sums | `hidden/every-sum-above-says-so` | `amounts` `sameWhateverHidden` |
| counts the hidden amount in the sums | `hidden/the-level-between` | `boxes` `areas` `amounts` `shares` `nowhere` `sameWhateverHidden` |
| counts the hidden amount in the sums | `hidden/the-box-itself` | `sameWhateverHidden` |
| counts the hidden amount in the sums | `links/the-link-of-a-hidden-record-is-given-nowhere` | `sameWhateverHidden` |
| counts the hidden amount in the sums | `hidden/one-of-several-entries-says-so` | `sameWhateverHidden` |
| counts the hidden amount in the sums | `unassigned/the-share-beside-the-map-leaves-out-what-is-hidden` | `sameWhateverHidden` |
| counts the hidden amount in the sums | `hidden/the-text-on-hover-gives-no-hidden-number` | `sameWhateverHidden` |
| counts the hidden amount in the sums | `hidden/the-text-on-focus-gives-no-hidden-number` | `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `hidden/every-sum-above-says-so` | `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `hidden/the-level-between` | `shares` `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `hidden/the-box-itself` | `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `links/the-link-of-a-hidden-record-is-given-nowhere` | `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `hidden/one-of-several-entries-says-so` | `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `unassigned/the-share-beside-the-map-leaves-out-what-is-hidden` | `unassignedBeside` `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `hidden/the-text-on-hover-gives-no-hidden-number` | `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `hidden/the-text-on-focus-gives-no-hidden-number` | `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `hidden/every-sum-above-says-so` | `nowhere` `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `hidden/the-level-between` | `nowhere` `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `hidden/the-box-itself` | `nowhere` `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `table/the-words-beside-the-map-stay` | `nowhere` |
| keeps a hidden number in a tooltip | `links/the-link-of-a-hidden-record-is-given-nowhere` | `nowhere` `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `hidden/one-of-several-entries-says-so` | `nowhere` `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `unassigned/the-share-beside-the-map-leaves-out-what-is-hidden` | `nowhere` `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `hidden/the-text-on-hover-gives-no-hidden-number` | `nowhere` `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `hidden/the-text-on-focus-gives-no-hidden-number` | `nowhere` `sameWhateverHidden` |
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
| gives every box the same area | `unassigned/large-stands-by-itself-after-other` | `areas` |
| gives every box the same area | `unassigned/small-goes-into-other-and-is-named` | `areas` |
| gives every box the same area | `unassigned/inside-a-box` | `areas` |
| gives every box the same area | `redraw/new-amounts-keep-level-and-focus` | `areas` |
| gives every box the same area | `redraw/the-open-box-is-gone` | `areas` |
| gives every box the same area | `areas/the-way-back-from-other` | `areas` |
| keeps the order given | `amounts/an-open-box-shows-itself` | `boxes` `areas` `boxNames` |
| keeps the order given | `hidden/the-level-between` | `boxes` `areas` |
| keeps the order given | `areas/largest-first` | `boxes` `areas` `rowOrder` |
| keeps the order given | `unassigned/comes-last-and-looks-neutral` | `boxes` `areas` `rowOrder` |
| keeps the order given | `unassigned/large-stands-by-itself-after-other` | `boxes` `areas` `rowOrder` |
| keeps the order given | `open/a-press-on-a-box` | `boxes` |
| keeps the order given | `open/enter-on-a-box` | `boxes` |
| keeps the order given | `open/a-blank-on-a-box` | `boxes` |
| keeps the order given | `open/a-press-in-a-row` | `boxes` |
| keeps the order given | `open/enter-in-a-row` | `boxes` |
| keeps the order given | `open/a-blank-in-a-row` | `boxes` |
| keeps the order given | `open/the-page-sets-the-level` | `boxes` |
| keeps the order given | `open/a-box-with-nothing-in-it-does-nothing` | `boxes` |
| keeps the order given | `back/and-in-again` | `boxes` |
| keeps the order given | `rows/a-box-just-under-24-is-opened-from-its-row` | `boxes` |
| keeps the order given | `rows/a-box-of-24-is-opened-by-a-press` | `boxes` |
| keeps the order given | `words/a-box-without-words-still-opens` | `boxes` |
| keeps the order given | `room/right-to-left` | `boxes` |
| keeps the order given | `room/less-movement` | `boxes` |
| keeps the order given | `redraw/new-amounts-keep-level-and-focus` | `boxes` `areas` |
| keeps the order given | `redraw/the-open-box-is-gone` | `boxes` `areas` |
| keeps the order given | `text/keys-are-never-shown` | `boxes` |
| draws what is too small on its own | `areas/what-is-too-small-goes-into-other` | `boxes` `otherSays` |
| draws what is too small on its own | `unassigned/too-small-is-alone-in-other` | `boxes` `otherSays` `unassignedBeside` |
| draws what is too small on its own | `table/a-box-too-small-to-press-gets-no-row` | `boxes` `otherSays` |
| ignores max-boxes | `areas/max-boxes-does-the-same-by-count` | `boxes` `areas` `otherSays` |
| ignores max-boxes | `areas/other-is-opened-and-the-level-stays` | `boxes` `areas` `rowOrder` `shares` |
| ignores max-boxes | `unassigned/large-stands-by-itself-after-other` | `boxes` `areas` `boxNames` `otherSays` |
| ignores max-boxes | `unassigned/small-goes-into-other-and-is-named` | `boxes` `areas` `otherSays` `unassignedBeside` |
| ignores max-boxes | `room/other-is-as-high-as-its-amount-asks` | `topDown` |
| ignores max-boxes | `unassigned/the-share-beside-the-map-leaves-out-what-is-hidden` | `boxes` `otherSays` `unassignedBeside` |
| ignores max-boxes | `areas/the-way-back-from-other` | `boxesBefore` `boxes` `areas` `focusOn` |
| takes a max-boxes that cannot be read as one | `areas/a-max-boxes-that-cannot-be-read-counts-as-not-given` | `boxes` |
| says how many are in other and not how much | `areas/what-is-too-small-goes-into-other` | `otherSays` |
| says how many are in other and not how much | `areas/max-boxes-does-the-same-by-count` | `otherSays` |
| says how many are in other and not how much | `unassigned/large-stands-by-itself-after-other` | `otherSays` |
| says how many are in other and not how much | `unassigned/small-goes-into-other-and-is-named` | `otherSays` |
| says how many are in other and not how much | `unassigned/too-small-is-alone-in-other` | `otherSays` |
| says how many are in other and not how much | `table/a-box-too-small-to-press-gets-no-row` | `otherSays` |
| says how many are in other and not how much | `unassigned/the-share-beside-the-map-leaves-out-what-is-hidden` | `otherSays` |
| sends an event when other is opened | `areas/other-is-opened-and-the-level-stays` | `events` |
| sends an event when other is opened | `areas/the-way-back-from-other` | `events` |
| does not open other | `areas/other-is-opened-and-the-level-stays` | `boxes` `areas` `rowOrder` `shares` |
| does not open other | `areas/the-way-back-from-other` | `boxesBefore` |
| spreads the unassigned over the others | `unassigned/comes-last-and-looks-neutral` | `boxes` `areas` `rowOrder` |
| spreads the unassigned over the others | `unassigned/large-stands-by-itself-after-other` | `boxes` `areas` `boxNames` `otherSays` `rowOrder` |
| spreads the unassigned over the others | `unassigned/small-goes-into-other-and-is-named` | `boxes` `areas` `otherSays` `unassignedBeside` |
| spreads the unassigned over the others | `unassigned/too-small-is-alone-in-other` | `boxes` `otherSays` `unassignedBeside` |
| spreads the unassigned over the others | `unassigned/inside-a-box` | `boxes` `areas` |
| spreads the unassigned over the others | `unassigned/the-share-beside-the-map-leaves-out-what-is-hidden` | `boxes` `otherSays` `unassignedBeside` |
| puts the unassigned by its size | `unassigned/comes-last-and-looks-neutral` | `boxes` `areas` `rowOrder` |
| puts the unassigned by its size | `unassigned/large-stands-by-itself-after-other` | `boxes` `areas` `boxNames` `rowOrder` |
| puts the unassigned by its size | `unassigned/inside-a-box` | `boxes` `areas` |
| colours the unassigned like any box | `unassigned/comes-last-and-looks-neutral` | `neutralApart` |
| colours the unassigned like any box | `unassigned/inside-a-box` | `neutralApart` |
| drops a box whose parent is not there | `wrong/no-parent-there` | `unplaced` |
| drops a box whose parent is not there | `wrong/a-circle-and-an-own-parent` | `unplaced` |
| drops a box whose parent is not there | `wrong/a-key-twice` | `unplaced` |
| drops a box whose parent is not there | `pieces/carry-their-names` | `piecesHeld` |
| drops a box whose parent is not there | `table/the-words-beside-the-map-stay` | `unplaced` |
| draws a circle in the top level | `wrong/a-circle-and-an-own-parent` | `boxes` `unplaced` `warned` |
| lets the second of two equal keys count | `wrong/a-key-twice` | `boxes` `unplaced` `amounts` `warned` |
| does not warn the developer | `wrong/no-parent-there` | `warned` |
| does not warn the developer | `wrong/a-circle-and-an-own-parent` | `warned` |
| does not warn the developer | `wrong/a-key-twice` | `warned` |
| does not warn the developer | `open/an-unknown-level-shows-the-whole` | `warned` |
| does not warn the developer | `table/the-words-beside-the-map-stay` | `warned` |
| does not open by a press | `areas/other-is-opened-and-the-level-stays` | `boxes` `areas` `rowOrder` `shares` |
| does not open by a press | `open/a-press-on-a-box` | `trail` `boxes` `events` `focusOn` |
| does not open by a press | `open/a-press-in-a-row` | `trail` `boxes` `events` `focusOn` |
| does not open by a press | `open/where-no-box-opens` | `boxes` `events` `focusOn` `focusName` |
| does not open by a press | `open/a-box-with-nothing-in-it-does-nothing` | `trail` `boxes` `events` |
| does not open by a press | `back/to-the-box-one-came-from` | `events` `focusOn` |
| does not open by a press | `back/two-levels-at-once` | `events` `focusOn` |
| does not open by a press | `back/and-in-again` | `trail` `boxes` `events` |
| does not open by a press | `rows/a-tiny-box-is-opened-from-its-row` | `trail` `boxes` `events` `focusOn` |
| does not open by a press | `rows/a-box-just-under-24-is-opened-from-its-row` | `trail` `boxes` `events` |
| does not open by a press | `rows/a-box-of-24-is-opened-by-a-press` | `trail` `boxes` `events` |
| does not open by a press | `words/a-box-without-words-still-opens` | `trail` `boxes` `events` |
| does not open by a press | `room/less-movement` | `trail` `boxes` `events` |
| does not open by a press | `redraw/new-amounts-keep-level-and-focus` | `trail` `boxes` `areas` `events` `focusOn` |
| does not open by a press | `redraw/the-open-box-is-gone` | `trail` `boxes` `areas` |
| does not open by a press | `text/keys-are-never-shown` | `trail` `boxes` `events` |
| does not open by a press | `links/a-box-that-opens-stays-what-it-is` | `events` |
| does not open by a press | `areas/the-way-back-from-other` | `boxesBefore` `focusOn` |
| does not open by a press | `open/the-part-writes-no-level` | `boxes` `events` |
| does not open by Enter | `open/enter-on-a-box` | `trail` `boxes` `events` `focusOn` |
| does not open by Enter | `open/enter-in-a-row` | `trail` `boxes` `events` |
| does not open by a blank | `open/a-blank-on-a-box` | `trail` `boxes` `events` `focusOn` |
| does not open by a blank | `open/a-blank-in-a-row` | `trail` `boxes` `events` |
| does not open from a row | `open/a-press-in-a-row` | `trail` `boxes` `events` `focusOn` |
| does not open from a row | `open/enter-in-a-row` | `trail` `boxes` `events` |
| does not open from a row | `open/a-blank-in-a-row` | `trail` `boxes` `events` |
| does not open from a row | `rows/a-tiny-box-is-opened-from-its-row` | `trail` `boxes` `events` `focusOn` |
| does not open from a row | `rows/a-box-just-under-24-is-opened-from-its-row` | `trail` `boxes` `events` |
| sends the event twice | `open/a-press-on-a-box` | `events` |
| sends the event twice | `open/enter-on-a-box` | `events` |
| sends the event twice | `open/a-blank-on-a-box` | `events` |
| sends the event twice | `open/a-press-in-a-row` | `events` |
| sends the event twice | `open/enter-in-a-row` | `events` |
| sends the event twice | `open/a-blank-in-a-row` | `events` |
| sends the event twice | `open/where-no-box-opens` | `events` |
| sends the event twice | `open/a-box-with-nothing-in-it-does-nothing` | `events` |
| sends the event twice | `back/to-the-box-one-came-from` | `events` |
| sends the event twice | `back/two-levels-at-once` | `events` |
| sends the event twice | `back/and-in-again` | `events` |
| sends the event twice | `rows/a-tiny-box-is-opened-from-its-row` | `events` |
| sends the event twice | `rows/a-box-just-under-24-is-opened-from-its-row` | `events` |
| sends the event twice | `rows/a-box-of-24-is-opened-by-a-press` | `events` |
| sends the event twice | `words/a-box-without-words-still-opens` | `events` |
| sends the event twice | `room/less-movement` | `events` |
| sends the event twice | `redraw/new-amounts-keep-level-and-focus` | `events` |
| sends the event twice | `text/keys-are-never-shown` | `events` |
| sends the event twice | `links/a-box-that-opens-stays-what-it-is` | `events` |
| sends the event twice | `open/the-part-writes-no-level` | `events` |
| tells the new level as the one left | `open/a-press-on-a-box` | `events` |
| tells the new level as the one left | `open/enter-on-a-box` | `events` |
| tells the new level as the one left | `open/a-blank-on-a-box` | `events` |
| tells the new level as the one left | `open/a-press-in-a-row` | `events` |
| tells the new level as the one left | `open/enter-in-a-row` | `events` |
| tells the new level as the one left | `open/a-blank-in-a-row` | `events` |
| tells the new level as the one left | `open/where-no-box-opens` | `events` |
| tells the new level as the one left | `open/a-box-with-nothing-in-it-does-nothing` | `events` |
| tells the new level as the one left | `back/to-the-box-one-came-from` | `events` |
| tells the new level as the one left | `back/two-levels-at-once` | `events` |
| tells the new level as the one left | `back/and-in-again` | `events` |
| tells the new level as the one left | `rows/a-tiny-box-is-opened-from-its-row` | `events` |
| tells the new level as the one left | `rows/a-box-just-under-24-is-opened-from-its-row` | `events` |
| tells the new level as the one left | `rows/a-box-of-24-is-opened-by-a-press` | `events` |
| tells the new level as the one left | `words/a-box-without-words-still-opens` | `events` |
| tells the new level as the one left | `room/less-movement` | `events` |
| tells the new level as the one left | `redraw/new-amounts-keep-level-and-focus` | `events` |
| tells the new level as the one left | `text/keys-are-never-shown` | `events` |
| tells the new level as the one left | `links/a-box-that-opens-stays-what-it-is` | `events` |
| tells the new level as the one left | `open/the-part-writes-no-level` | `events` |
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
| focuses the first box after going back | `areas/the-way-back-from-other` | `focusOn` |
| does not lead back from the trail | `back/to-the-box-one-came-from` | `boxes` `events` `focusOn` |
| does not lead back from the trail | `back/two-levels-at-once` | `boxes` `events` `focusOn` |
| does not lead back from the trail | `back/and-in-again` | `events` |
| does not lead back from the trail | `links/a-box-that-opens-stays-what-it-is` | `events` `boxes` `opens` `boxStops` `boxLinks` `boxKeyLinks` `boxLinkNames` |
| does not lead back from the trail | `areas/the-way-back-from-other` | `boxes` `areas` `rowOrder` `focusOn` |
| steps back one level only | `back/two-levels-at-once` | `boxes` `events` `focusOn` |
| steps back one level only | `areas/the-way-back-from-other` | `boxes` `areas` `rowOrder` `events` `focusOn` |
| ignores root-label | `amounts/an-open-box-shows-itself` | `trail` |
| ignores root-label | `open/a-press-on-a-box` | `trail` |
| ignores root-label | `open/enter-on-a-box` | `trail` |
| ignores root-label | `open/a-blank-on-a-box` | `trail` |
| ignores root-label | `open/a-press-in-a-row` | `trail` |
| ignores root-label | `open/enter-in-a-row` | `trail` |
| ignores root-label | `open/a-blank-in-a-row` | `trail` |
| ignores root-label | `open/the-page-sets-the-level` | `trail` |
| ignores root-label | `open/a-box-with-nothing-in-it-does-nothing` | `trail` |
| ignores root-label | `back/and-in-again` | `trail` |
| ignores root-label | `rows/a-tiny-box-is-opened-from-its-row` | `trail` |
| ignores root-label | `rows/a-box-just-under-24-is-opened-from-its-row` | `trail` |
| ignores root-label | `rows/a-box-of-24-is-opened-by-a-press` | `trail` |
| ignores root-label | `words/a-box-without-words-still-opens` | `trail` |
| ignores root-label | `room/less-movement` | `trail` |
| ignores root-label | `redraw/new-amounts-keep-level-and-focus` | `trail` |
| ignores root-label | `redraw/the-open-box-is-gone` | `trail` |
| ignores root-label | `text/host-text-is-never-markup` | `text` |
| ignores root-label | `text/keys-are-never-shown` | `trail` |
| writes no unit | `rows/what-a-row-says` | `unitWritten` |
| writes no unit | `text/host-text-is-never-markup` | `text` |
| leaves the note out of the row | `rows/what-a-row-says` | `notes` |
| leaves the note out of the row | `words/the-name-is-left-out-last` | `notes` |
| leaves the note out of the row | `pieces/carry-their-names` | `piecesHeld` |
| leaves the note out of the row | `text/host-text-is-never-markup` | `text` |
| makes no link in the row | `rows/what-a-row-says` | `linkTargets` |
| makes no link in the row | `pieces/carry-their-names` | `piecesHeld` |
| makes no link in the row | `table/taken-away-brings-it-back` | `linkTargets` |
| makes no link in the row | `links/a-box-that-opens-nothing-is-its-link` | `rowOrigins` |
| makes no link in the row | `links/a-refused-address-leaves-a-plain-box` | `linkTargets` |
| makes no link in the row | `links/a-password-or-another-scheme-is-refused` | `linkTargets` |
| makes no link in the row | `links/nothing-to-link-leaves-a-plain-box` | `linkTargets` |
| makes no link in the row | `links/an-object-says-where-it-leads` | `rowOrigins` `rowWarnings` |
| makes no link in the row | `links/an-object-of-another-form-is-no-link` | `linkTargets` |
| makes no link in the row | `links/a-box-that-opens-stays-what-it-is` | `linkTargets` |
| makes no link in the row | `links/the-link-of-a-hidden-record-is-given-nowhere` | `linkTargets` |
| makes no link in the row | `links/an-amount-that-is-not-known-keeps-the-link` | `linkTargets` |
| gives no way in from a row | `open/a-press-in-a-row` | `trail` `boxes` `events` `focusOn` |
| gives no way in from a row | `open/enter-in-a-row` | `trail` `boxes` `events` |
| gives no way in from a row | `open/a-blank-in-a-row` | `trail` `boxes` `events` |
| gives no way in from a row | `rows/what-a-row-says` | `rowOpens` |
| gives no way in from a row | `rows/a-tiny-box-is-opened-from-its-row` | `trail` `boxes` `events` `focusOn` |
| gives no way in from a row | `rows/the-way-in-from-a-row-is-large-enough` | `rowOpens` |
| gives no way in from a row | `rows/a-box-just-under-24-is-opened-from-its-row` | `trail` `boxes` `events` |
| gives no way in from a row | `room/a-window-of-320-reaches-everything` | `rowOpens` |
| gives no way in from a row | `table/taken-away-brings-it-back` | `rowOpens` |
| cuts the name in the row too | `words/a-long-name-of-one-word-is-never-broken` | `rowNames` |
| cuts the name in the row too | `words/a-long-name-of-several-words-is-never-cut` | `rowNames` |
| lets a long name run out of its box | `words/a-long-name-of-one-word-is-never-broken` | `spills` |
| lets a long name run out of its box | `words/a-long-name-of-several-words-is-never-cut` | `spills` |
| tells boxes apart by colour alone | `words/the-name-is-left-out-last` | `edgesSeen` |
| tells boxes apart by colour alone | `look/edges-are-seen-without-colour` | `edgesSeen` |
| cuts boxes off in a narrow place | `room/a-narrow-window` | `cutOff` |
| cuts boxes off in a narrow place | `room/a-window-of-320-reaches-everything` | `cutOff` |
| cuts boxes off in a narrow place | `room/large-text` | `cutOff` |
| keeps boxes side by side in a narrow place | `room/a-narrow-window` | `stacked` |
| keeps boxes side by side in a narrow place | `room/below-480-one-below-the-other` | `stacked` `wholeWidth` |
| keeps boxes side by side in a narrow place | `room/a-narrow-part-in-a-wide-window` | `stacked` `wholeWidth` |
| keeps boxes side by side in a narrow place | `room/a-window-of-320-reaches-everything` | `stacked` |
| keeps boxes side by side in a narrow place | `room/side-by-side-again-when-it-grows` | `stackedBefore` |
| cuts large text off | `room/large-text` | `cutOff` |
| starts the trail at the left in a right-to-left page | `room/right-to-left` | `trailStart` |
| slides whatever the reader asks | `room/less-movement` | `moves` |
| shows the whole again after new amounts | `redraw/new-amounts-keep-level-and-focus` | `trail` `boxes` `areas` |
| shows the whole again after new amounts | `redraw/the-open-box-is-gone` | `trail` `boxes` `areas` |
| loses the focus on new amounts | `redraw/new-amounts-keep-level-and-focus` | `focusOn` |
| draws after each change | `redraw/new-amounts-keep-level-and-focus` | `redraws` |
| shows the whole when the open box is gone | `redraw/the-open-box-is-gone` | `trail` `boxes` `areas` |
| ignores the empty text | `empty/says-the-empty-text` | `text` |
| ignores the empty text | `text/the-empty-text-is-never-markup` | `text` |
| says nothing when there is no record and no empty text | `empty/says-that-there-is-nothing` | `saysSomething` |
| draws boxes for a sum of zero | `empty/a-sum-of-zero` | `saysSomething` `boxes` |
| ignores caption-hidden | `name/hidden-from-sight-only` | `captionShown` |
| hides the name from assistive technology too | `name/hidden-from-sight-only` | `partName` |
| gives the pieces names of its own | `pieces/carry-their-names` | `piecesHeld` `foreignPieces` |
| reads a text as markup in the drawing | `text/host-text-is-never-markup` | `noElement` |
| reads a label as markup | `text/host-text-is-never-markup` | `noElement` `text` |
| reads a label as markup | `text/the-empty-text-is-never-markup` | `noElement` `text` |
| reads a label as markup | `words/the-text-on-hover-is-never-markup` | `tip` `noElement` |
| reads a label as markup | `words/the-text-on-focus-is-never-markup` | `tip` `noElement` |
| writes the key on the box | `text/keys-are-never-shown` | `nowhere` |
| writes the key on the box | `words/the-text-on-hover-is-never-markup` | `nowhere` |
| writes the key on the box | `words/the-text-on-focus-is-never-markup` | `nowhere` |
| forgets the level when other is opened | `areas/other-is-opened-and-the-level-stays` | `level` |
| lets the keyboard reach only the first row | `room/a-window-of-320-reaches-everything` | `rowsReached` |
| lets the keyboard reach only the first row | `room/large-text` | `rowsReached` |
| lets the keyboard reach only the first row | `table/taken-away-brings-it-back` | `rowsReached` |
| hides the name from sight unasked | `name/the-label-is-seen-and-is-the-name` | `captionShown` |
| ignores table-hidden | `table/set-leaves-it-out` | `rowOrder` `rowsReached` `rowOpens` `amounts` `linkTargets` |
| ignores table-hidden | `table/taken-away-brings-it-back` | `rowsBefore` |
| ignores table-hidden | `table/the-words-beside-the-map-stay` | `rowOrder` |
| ignores table-hidden | `table/a-box-too-small-to-press-gets-no-row` | `rowOrder` `rowOpens` |
| ignores a table-hidden that the page sets later | `table/set-leaves-it-out` | `rowOrder` `rowsReached` `rowOpens` `amounts` `linkTargets` |
| ignores a table-hidden that the page sets later | `table/taken-away-brings-it-back` | `rowOrder` `rowsReached` `rowOpens` `amounts` `linkTargets` |
| keeps the table left out once it was | `table/taken-away-brings-it-back` | `rowOrder` `rowsReached` `rowOpens` `amounts` `linkTargets` |
| leaves out the words beside the map with the table | `table/the-words-beside-the-map-stay` | `aside` `asideRecords` `unplaced` |
| keeps a row for what is too small to press | `table/a-box-too-small-to-press-gets-no-row` | `rowOrder` `rowOpens` |
| makes no link of a box | `words/a-box-without-words-still-leads` | `boxStops` `boxLinks` `boxKeyLinks` |
| makes no link of a box | `links/a-box-that-opens-nothing-is-its-link` | `boxLinks` `boxLinkNames` `boxSays` `boxOrigins` `boxStops` |
| makes no link of a box | `links/the-keyboard-follows-the-link-of-a-box` | `boxStops` `boxKeyLinks` `boxLinkNames` |
| makes no link of a box | `links/a-refused-address-leaves-a-plain-box` | `boxStops` `boxLinks` `boxKeyLinks` `boxLinkNames` |
| makes no link of a box | `links/a-password-or-another-scheme-is-refused` | `boxStops` `boxLinks` `boxKeyLinks` |
| makes no link of a box | `links/nothing-to-link-leaves-a-plain-box` | `boxStops` `boxLinks` `boxKeyLinks` |
| makes no link of a box | `links/an-object-says-where-it-leads` | `boxLinks` `boxOrigins` `boxWarnings` |
| makes no link of a box | `links/an-object-of-another-form-is-no-link` | `boxStops` `boxLinks` `boxKeyLinks` |
| makes no link of a box | `links/the-link-of-a-hidden-record-is-given-nowhere` | `boxLinks` |
| makes no link of a box | `words/where-a-box-without-words-leads-on-hover` | `boxSays` `boxOrigins` `boxWarnings` `tip` `boxLinkNames` |
| makes no link of a box | `words/where-a-box-without-words-leads-on-focus` | `boxSays` `boxOrigins` `boxWarnings` `tip` `boxLinkNames` |
| makes no link of a box | `words/another-site-and-no-warning` | `boxSays` `boxOrigins` `tip` `boxLinkNames` |
| makes no link of a box | `words/a-warning-and-no-other-site` | `boxSays` `boxWarnings` `tip` `boxLinkNames` |
| gives a linked box to the pointer only | `words/a-box-without-words-still-leads` | `boxStops` `boxKeyLinks` |
| gives a linked box to the pointer only | `links/a-box-that-opens-nothing-is-its-link` | `boxStops` |
| gives a linked box to the pointer only | `links/the-keyboard-follows-the-link-of-a-box` | `focusOn` `boxStops` `boxKeyLinks` |
| gives a linked box to the pointer only | `links/a-refused-address-leaves-a-plain-box` | `boxStops` `boxKeyLinks` |
| gives a linked box to the pointer only | `links/a-password-or-another-scheme-is-refused` | `boxStops` `boxKeyLinks` |
| gives a linked box to the pointer only | `links/nothing-to-link-leaves-a-plain-box` | `boxStops` `boxKeyLinks` |
| gives a linked box to the pointer only | `links/an-object-of-another-form-is-no-link` | `boxStops` `boxKeyLinks` |
| gives a linked box to the pointer only | `words/where-a-box-without-words-leads-on-focus` | `tip` `focusOn` |
| gives a linked box to the pointer only | `words/a-warning-and-no-other-site` | `tip` |
| gives a linked box to the keyboard only | `words/a-box-without-words-still-leads` | `boxLinks` |
| gives a linked box to the keyboard only | `links/a-box-that-opens-nothing-is-its-link` | `boxLinks` |
| gives a linked box to the keyboard only | `links/a-refused-address-leaves-a-plain-box` | `boxLinks` |
| gives a linked box to the keyboard only | `links/a-password-or-another-scheme-is-refused` | `boxLinks` |
| gives a linked box to the keyboard only | `links/nothing-to-link-leaves-a-plain-box` | `boxLinks` |
| gives a linked box to the keyboard only | `links/an-object-says-where-it-leads` | `boxLinks` |
| gives a linked box to the keyboard only | `links/an-object-of-another-form-is-no-link` | `boxLinks` |
| gives a linked box to the keyboard only | `links/the-link-of-a-hidden-record-is-given-nowhere` | `boxLinks` |
| gives a linked box no name | `links/a-box-that-opens-nothing-is-its-link` | `boxLinkNames` `boxSays` |
| gives a linked box no name | `links/the-keyboard-follows-the-link-of-a-box` | `boxLinkNames` |
| gives a linked box no name | `links/a-refused-address-leaves-a-plain-box` | `boxLinkNames` |
| gives a linked box no name | `words/where-a-box-without-words-leads-on-hover` | `boxSays` `boxLinkNames` |
| gives a linked box no name | `words/where-a-box-without-words-leads-on-focus` | `boxSays` `boxLinkNames` |
| gives a linked box no name | `words/another-site-and-no-warning` | `boxSays` `boxLinkNames` |
| gives a linked box no name | `words/a-warning-and-no-other-site` | `boxSays` `boxLinkNames` |
| does not say where a box leads | `links/a-box-that-opens-nothing-is-its-link` | `boxSays` `boxOrigins` |
| does not say where a box leads | `links/an-object-says-where-it-leads` | `boxOrigins` |
| does not say where a box leads | `words/where-a-box-without-words-leads-on-hover` | `boxSays` `boxOrigins` `tip` |
| does not say where a box leads | `words/where-a-box-without-words-leads-on-focus` | `boxSays` `boxOrigins` `tip` |
| does not say where a box leads | `words/another-site-and-no-warning` | `boxSays` `boxOrigins` `tip` |
| gives the followed page a handle | `links/a-box-that-opens-nothing-is-its-link` | `noHandle` |
| sends the whole address as referrer | `links/a-box-that-opens-nothing-is-its-link` | `originOnly` |
| asks for an address before it is pressed | `links/a-box-that-opens-nothing-is-its-link` | `askedFor` |
| links a refused address | `links/a-refused-address-leaves-a-plain-box` | `boxStops` `boxLinks` `boxKeyLinks` `boxLinkNames` `linkTargets` `rowRefused` |
| links a refused address | `links/a-password-or-another-scheme-is-refused` | `boxStops` `boxLinks` `boxKeyLinks` `linkTargets` `rowRefused` |
| links a refused address | `links/an-object-of-another-form-is-no-link` | `boxStops` `boxLinks` `boxKeyLinks` `linkTargets` `rowRefused` |
| follows a refused address by a script | `links/a-refused-address-leaves-a-plain-box` | `linkTargets` |
| follows a refused address by a script | `links/a-password-or-another-scheme-is-refused` | `linkTargets` |
| follows a refused address by a script | `links/an-object-of-another-form-is-no-link` | `linkTargets` |
| follows a refused address on a later press only | `links/a-refused-address-leaves-a-plain-box` | `linkTargets` |
| follows a refused address on a later press only | `links/a-password-or-another-scheme-is-refused` | `linkTargets` |
| follows a refused address on a later press only | `links/an-object-of-another-form-is-no-link` | `linkTargets` |
| sends the press on a link elsewhere | `rows/what-a-row-says` | `linkTargets` |
| sends the press on a link elsewhere | `table/taken-away-brings-it-back` | `linkTargets` |
| sends the press on a link elsewhere | `links/a-refused-address-leaves-a-plain-box` | `linkTargets` |
| sends the press on a link elsewhere | `links/a-password-or-another-scheme-is-refused` | `linkTargets` |
| sends the press on a link elsewhere | `links/nothing-to-link-leaves-a-plain-box` | `linkTargets` |
| sends the press on a link elsewhere | `links/an-object-of-another-form-is-no-link` | `linkTargets` |
| sends the press on a link elsewhere | `links/a-box-that-opens-stays-what-it-is` | `linkTargets` |
| sends the press on a link elsewhere | `links/the-link-of-a-hidden-record-is-given-nowhere` | `linkTargets` |
| sends the press on a link elsewhere | `links/an-amount-that-is-not-known-keeps-the-link` | `linkTargets` |
| stops the press on a link | `rows/what-a-row-says` | `linkTargets` |
| stops the press on a link | `table/taken-away-brings-it-back` | `linkTargets` |
| stops the press on a link | `links/a-refused-address-leaves-a-plain-box` | `linkTargets` |
| stops the press on a link | `links/a-password-or-another-scheme-is-refused` | `linkTargets` |
| stops the press on a link | `links/nothing-to-link-leaves-a-plain-box` | `linkTargets` |
| stops the press on a link | `links/an-object-of-another-form-is-no-link` | `linkTargets` |
| stops the press on a link | `links/a-box-that-opens-stays-what-it-is` | `linkTargets` |
| stops the press on a link | `links/the-link-of-a-hidden-record-is-given-nowhere` | `linkTargets` |
| stops the press on a link | `links/an-amount-that-is-not-known-keeps-the-link` | `linkTargets` |
| stops on a box without a link | `words/a-box-without-words-still-leads` | `boxStops` |
| stops on a box without a link | `room/a-window-of-320-reaches-everything` | `boxStops` |
| stops on a box without a link | `links/a-box-that-opens-nothing-is-its-link` | `boxStops` |
| stops on a box without a link | `links/the-keyboard-follows-the-link-of-a-box` | `boxStops` |
| stops on a box without a link | `links/a-refused-address-leaves-a-plain-box` | `boxStops` |
| stops on a box without a link | `links/a-password-or-another-scheme-is-refused` | `boxStops` |
| stops on a box without a link | `links/nothing-to-link-leaves-a-plain-box` | `boxStops` |
| stops on a box without a link | `links/an-object-that-lacks-something-is-no-link` | `boxStops` |
| stops on a box without a link | `links/an-object-of-another-form-is-no-link` | `boxStops` |
| stops on a box without a link | `links/a-box-that-opens-stays-what-it-is` | `boxStops` |
| links a box without a name | `links/nothing-to-link-leaves-a-plain-box` | `boxStops` `boxLinks` `boxKeyLinks` `linkTargets` |
| makes a box that opens a link instead | `links/a-box-that-opens-stays-what-it-is` | `events` `opens` `boxLinks` `boxKeyLinks` `boxLinkNames` |
| leaves out the row link of a box that opens | `rows/what-a-row-says` | `linkTargets` |
| leaves out the row link of a box that opens | `pieces/carry-their-names` | `piecesHeld` |
| leaves out the row link of a box that opens | `table/taken-away-brings-it-back` | `linkTargets` |
| leaves out the row link of a box that opens | `links/a-box-that-opens-stays-what-it-is` | `linkTargets` |
| gives away the link of a hidden record | `links/the-link-of-a-hidden-record-is-given-nowhere` | `nowhere` `linkTargets` |
| gives away the link of a hidden record | `links/a-hidden-record-that-opens-gives-no-link` | `linkTargets` `nowhere` |
| links an object that lacks what it needs | `links/an-object-that-lacks-something-is-no-link` | `boxStops` `boxLinks` `boxKeyLinks` `linkTargets` |
| links an object of an unknown kind or state | `links/an-object-that-lacks-something-is-no-link` | `boxStops` `boxLinks` `boxKeyLinks` `linkTargets` |
| links an object of an unknown kind or state | `links/an-object-of-another-form-is-no-link` | `boxStops` `boxLinks` `boxKeyLinks` `linkTargets` `rowRefused` |
| leaves out the origin of an address object on the page's own site | `links/an-object-says-where-it-leads` | `boxOrigins` `rowOrigins` |
| says nothing of a text that names another address | `links/an-object-says-where-it-leads` | `boxWarnings` |
| says nothing of a text that names another address | `words/where-a-box-without-words-leads-on-hover` | `boxSays` `boxWarnings` `tip` |
| says nothing of a text that names another address | `words/where-a-box-without-words-leads-on-focus` | `boxSays` `boxWarnings` `tip` |
| says nothing of a text that names another address | `words/a-warning-and-no-other-site` | `boxSays` `boxWarnings` `tip` |
| leaves the amount out though everything fits | `words/all-fit` | `boxWords` |
| leaves the amount out though everything fits | `words/the-amount-is-left-out-first` | `boxWords` |
| leaves the amount out though everything fits | `words/then-the-share` | `boxWords` |
| leaves the amount out though everything fits | `words/a-long-name-of-one-word-is-never-broken` | `boxWords` |
| leaves the amount out though everything fits | `words/a-long-name-of-several-words-is-never-cut` | `boxWords` |
| leaves the amount out though everything fits | `words/the-full-text-on-hover-when-all-words-fit` | `boxWords` |
| leaves the amount out though everything fits | `words/the-full-text-on-focus-when-all-words-fit` | `boxWords` |
| leaves the share out before the amount | `words/the-amount-is-left-out-first` | `boxWords` |
| leaves the name out before the amount | `words/the-amount-is-left-out-first` | `boxWords` |
| leaves the name out before the amount | `words/then-the-share` | `boxWords` |
| leaves every word out when not all fit | `words/the-amount-is-left-out-first` | `boxWords` |
| leaves every word out when not all fit | `words/then-the-share` | `boxWords` |
| keeps the amount where only the name fits | `words/then-the-share` | `boxWords` |
| keeps the amount where the name does not fit | `words/the-name-is-left-out-last` | `boxWords` |
| keeps the amount where the name does not fit | `words/a-long-name-of-one-word-is-never-broken` | `boxWords` |
| keeps the amount where the name does not fit | `words/a-box-without-words-still-opens` | `boxWordsBefore` |
| keeps the amount where the name does not fit | `words/a-box-without-words-still-leads` | `boxWords` |
| keeps the amount where the name does not fit | `words/a-long-name-of-several-words-is-never-cut` | `boxWords` |
| keeps the amount where the name does not fit | `words/where-a-box-without-words-leads-on-hover` | `boxWords` |
| keeps the amount where the name does not fit | `words/where-a-box-without-words-leads-on-focus` | `boxWords` |
| keeps the share where the name does not fit | `words/the-name-is-left-out-last` | `boxWords` |
| keeps the share where the name does not fit | `words/a-long-name-of-one-word-is-never-broken` | `boxWords` |
| keeps the share where the name does not fit | `words/a-box-without-words-still-opens` | `boxWordsBefore` |
| keeps the share where the name does not fit | `words/a-box-without-words-still-leads` | `boxWords` |
| keeps the share where the name does not fit | `words/a-long-name-of-several-words-is-never-cut` | `boxWords` |
| keeps the share where the name does not fit | `words/where-a-box-without-words-leads-on-hover` | `boxWords` |
| keeps the share where the name does not fit | `words/where-a-box-without-words-leads-on-focus` | `boxWords` |
| cuts off the amount that does not fit | `words/the-amount-is-left-out-first` | `boxPartWords` |
| cuts off the amount that does not fit | `words/then-the-share` | `boxPartWords` |
| ends a name with dots in its box | `words/the-name-is-left-out-last` | `boxPartWords` |
| ends a name with dots in its box | `words/a-long-name-of-one-word-is-never-broken` | `boxPartWords` |
| ends a name with dots in its box | `words/a-long-name-of-several-words-is-never-cut` | `boxPartWords` |
| leaves out of the row what does not fit in the box | `words/the-name-is-left-out-last` | `rowNames` `amounts` `shares` |
| leaves out of the row what does not fit in the box | `words/a-long-name-of-one-word-is-never-broken` | `rowNames` |
| leaves out of the row what does not fit in the box | `words/a-long-name-of-several-words-is-never-cut` | `rowNames` |
| takes the edge from a box without words | `words/the-name-is-left-out-last` | `edgesSeen` |
| gives a box only the words it shows as its name | `words/all-fit` | `boxSays` |
| gives a box only the words it shows as its name | `words/the-name-is-left-out-last` | `boxSays` |
| gives a box only the words it shows as its name | `words/where-a-box-without-words-leads-on-hover` | `boxSays` |
| gives a box only the words it shows as its name | `words/where-a-box-without-words-leads-on-focus` | `boxSays` |
| gives a box only the words it shows as its name | `words/another-site-and-no-warning` | `boxSays` |
| gives a box only the words it shows as its name | `words/a-warning-and-no-other-site` | `boxSays` |
| gives a box only the words it shows as its name | `links/a-box-that-opens-nothing-is-its-link` | `boxSays` |
| leaves the note out of the name of a box | `words/all-fit` | `boxSays` |
| leaves the note out of the name of a box | `words/the-name-is-left-out-last` | `boxSays` |
| shows the full text unasked | `words/the-full-text-on-hover` | `tipBefore` `tip` |
| shows the full text unasked | `words/the-full-text-on-focus` | `tipBefore` `tip` |
| shows the full text unasked | `words/the-full-text-on-hover-when-all-words-fit` | `tipBefore` `tip` |
| shows the full text unasked | `words/the-full-text-on-focus-when-all-words-fit` | `tipBefore` `tip` |
| shows the full text unasked | `words/where-a-box-without-words-leads-on-hover` | `tipBefore` `tip` |
| shows the full text unasked | `words/where-a-box-without-words-leads-on-focus` | `tipBefore` `tip` |
| shows the full text unasked | `words/another-site-and-no-warning` | `tip` |
| shows the full text unasked | `words/a-warning-and-no-other-site` | `tip` |
| shows the full text unasked | `words/the-text-on-hover-is-never-markup` | `tip` |
| shows the full text unasked | `words/the-text-on-focus-is-never-markup` | `tip` |
| shows the full text unasked | `hidden/the-text-on-hover-gives-no-hidden-number` | `tipBefore` `tip` |
| shows the full text unasked | `hidden/the-text-on-focus-gives-no-hidden-number` | `tipBefore` `tip` |
| shows nothing more on hover | `words/the-full-text-on-hover` | `tip` |
| shows nothing more on hover | `words/the-full-text-on-hover-when-all-words-fit` | `tip` |
| shows nothing more on hover | `words/where-a-box-without-words-leads-on-hover` | `tip` |
| shows nothing more on hover | `words/another-site-and-no-warning` | `tip` |
| shows nothing more on hover | `words/the-text-on-hover-is-never-markup` | `tip` |
| shows nothing more on hover | `hidden/the-text-on-hover-gives-no-hidden-number` | `tip` |
| shows nothing more on focus | `words/the-full-text-on-focus` | `tip` |
| shows nothing more on focus | `words/the-full-text-on-focus-when-all-words-fit` | `tip` |
| shows nothing more on focus | `words/where-a-box-without-words-leads-on-focus` | `tip` |
| shows nothing more on focus | `words/a-warning-and-no-other-site` | `tip` |
| shows nothing more on focus | `words/the-text-on-focus-is-never-markup` | `tip` |
| shows nothing more on focus | `hidden/the-text-on-focus-gives-no-hidden-number` | `tip` |
| does not open a box without words | `words/a-box-without-words-still-opens` | `trail` `boxes` `events` |
| takes the link from a box without words | `words/a-box-without-words-still-leads` | `boxStops` `boxLinks` `boxKeyLinks` |
| takes the link from a box without words | `words/where-a-box-without-words-leads-on-hover` | `boxSays` `boxOrigins` `boxWarnings` `tip` `boxLinkNames` |
| takes the link from a box without words | `words/where-a-box-without-words-leads-on-focus` | `boxSays` `boxOrigins` `boxWarnings` `tip` `boxLinkNames` |
| takes the link from a box without words | `words/another-site-and-no-warning` | `boxSays` `boxOrigins` `tip` `boxLinkNames` |
| takes the link from a box without words | `words/a-warning-and-no-other-site` | `boxSays` `boxWarnings` `tip` `boxLinkNames` |
| puts the unassigned into other before what is smaller | `unassigned/large-stands-by-itself-after-other` | `boxes` `areas` `boxNames` `otherSays` `unassignedBeside` |
| never puts the unassigned into other | `unassigned/small-goes-into-other-and-is-named` | `boxes` `areas` `otherSays` `unassignedBeside` |
| never puts the unassigned into other | `unassigned/too-small-is-alone-in-other` | `boxes` `otherSays` `unassignedBeside` |
| never puts the unassigned into other | `unassigned/the-share-beside-the-map-leaves-out-what-is-hidden` | `boxes` `otherSays` `unassignedBeside` |
| puts other after the unassigned | `unassigned/large-stands-by-itself-after-other` | `boxes` `areas` |
| does not name the unassigned that is in other | `unassigned/small-goes-into-other-and-is-named` | `unassignedBeside` |
| does not name the unassigned that is in other | `unassigned/too-small-is-alone-in-other` | `unassignedBeside` |
| does not name the unassigned that is in other | `unassigned/the-share-beside-the-map-leaves-out-what-is-hidden` | `unassignedBeside` |
| names the unassigned in other without its share | `unassigned/small-goes-into-other-and-is-named` | `unassignedBeside` |
| names the unassigned in other without its share | `unassigned/too-small-is-alone-in-other` | `unassignedBeside` |
| names the unassigned in other without its share | `unassigned/the-share-beside-the-map-leaves-out-what-is-hidden` | `unassignedBeside` |
| names the unassigned beside the map though it has its box | `unassigned/large-stands-by-itself-after-other` | `unassignedBeside` |
| turns to one column already at 480 | `room/at-480-the-boxes-share-the-width` | `stacked` |
| turns to one column only far below 480 | `room/below-480-one-below-the-other` | `stacked` `wholeWidth` |
| turns to one column only far below 480 | `room/a-narrow-part-in-a-wide-window` | `stacked` `wholeWidth` |
| turns to one column only far below 480 | `room/side-by-side-again-when-it-grows` | `stackedBefore` |
| measures the window and not its own room | `room/a-narrow-part-in-a-wide-window` | `stacked` `wholeWidth` |
| measures the window and not its own room | `room/side-by-side-again-when-it-grows` | `stacked` |
| stays in one column once it was narrow | `room/side-by-side-again-when-it-grows` | `stacked` |
| sends an event when the room changes | `room/side-by-side-again-when-it-grows` | `events` |
| makes a box of a column only as wide as its words | `room/below-480-one-below-the-other` | `wholeWidth` |
| makes a box of a column only as wide as its words | `room/a-narrow-part-in-a-wide-window` | `wholeWidth` |
| puts the boxes of a column smallest first | `room/below-480-one-below-the-other` | `topDown` |
| puts the boxes of a column smallest first | `room/a-low-amount-is-still-44-high` | `topDown` |
| puts the boxes of a column smallest first | `room/other-is-as-high-as-its-amount-asks` | `topDown` |
| makes a box of a column as low as its share | `room/a-low-amount-is-still-44-high` | `lowBoxes` |
| gives every box of a column the same height | `room/a-low-amount-is-still-44-high` | `higherForMore` |
| makes the box for others the lowest of a column | `room/other-is-as-high-as-its-amount-asks` | `heightsInOrder` |
| writes the partial count of a hidden amount | `hidden/a-hidden-amount-shows-no-partial-count` | `covered` `nowhere` |
| keeps the partial count of a hidden amount in a tooltip | `hidden/a-hidden-amount-shows-no-partial-count` | `nowhere` |
| does not say what the open box lacks | `amounts/the-open-box-says-what-it-lacks` | `aside` `asideRecords` |
| opens a box with nothing in it | `open/a-box-with-nothing-in-it-does-nothing` | `trail` `boxes` `events` |
| sends an event for a box with nothing in it | `open/a-box-with-nothing-in-it-does-nothing` | `events` |
| makes the way in from a row too small to press | `rows/the-way-in-from-a-row-is-large-enough` | `rowControlsTooSmall` |
| draws a box smaller than the room it is given | `rows/the-way-in-from-a-row-is-large-enough` | `smallBoxes` |
| draws a box smaller than the room it is given | `rows/a-box-of-24-is-opened-by-a-press` | `smallBoxesBefore` |
| says nothing of a refused link in the row | `links/a-refused-address-leaves-a-plain-box` | `rowRefused` |
| says nothing of a refused link in the row | `links/a-password-or-another-scheme-is-refused` | `rowRefused` |
| says nothing of a refused link in the row | `links/an-object-of-another-form-is-no-link` | `rowRefused` |
| does not say where the link of a row leads | `links/a-box-that-opens-nothing-is-its-link` | `rowOrigins` |
| does not say where the link of a row leads | `links/an-object-says-where-it-leads` | `rowOrigins` |
| says nothing in the row of a text that names another address | `links/an-object-says-where-it-leads` | `rowWarnings` |
| drops the link with an amount that is not known | `links/an-amount-that-is-not-known-keeps-the-link` | `linkTargets` |
| looks only at the first of several entries | `hidden/one-of-several-entries-says-so` | `boxes` `areas` `aside` `nowhere` |
| announces new amounts | `redraw/new-amounts-keep-level-and-focus` | `announced` |
| writes numbers in the form of another language | `text/numbers-in-the-language-of-the-page` | `text` `nowhere` |
| rounds a small amount to zero | `text/a-small-number-is-not-zero` | `readsZero` |
| shows only the first words of a long name | `words/a-long-name-of-several-words-is-never-cut` | `boxPartWords` |
| shows the full text only when something is left out of the box | `words/the-full-text-on-hover-when-all-words-fit` | `tip` |
| shows the full text only when something is left out of the box | `words/the-full-text-on-focus-when-all-words-fit` | `tip` |
| does not say where a box without words leads | `words/where-a-box-without-words-leads-on-hover` | `boxSays` `boxOrigins` |
| does not say where a box without words leads | `words/where-a-box-without-words-leads-on-focus` | `boxSays` `boxOrigins` |
| does not say where a box without words leads | `words/another-site-and-no-warning` | `boxSays` `boxOrigins` |
| leaves the origin out of the text on hover and focus | `words/where-a-box-without-words-leads-on-hover` | `tip` |
| leaves the origin out of the text on hover and focus | `words/where-a-box-without-words-leads-on-focus` | `tip` |
| leaves the origin out of the text on hover and focus | `words/another-site-and-no-warning` | `tip` |
| leaves the warning out of the text on hover and focus | `words/where-a-box-without-words-leads-on-hover` | `tip` |
| leaves the warning out of the text on hover and focus | `words/where-a-box-without-words-leads-on-focus` | `tip` |
| leaves the warning out of the text on hover and focus | `words/a-warning-and-no-other-site` | `tip` |
| gives the origin of a linked box only on hover and focus | `words/where-a-box-without-words-leads-on-hover` | `boxSays` |
| gives the origin of a linked box only on hover and focus | `words/where-a-box-without-words-leads-on-focus` | `boxSays` |
| gives the origin of a linked box only on hover and focus | `words/another-site-and-no-warning` | `boxSays` |
| gives the origin of a linked box only on hover and focus | `links/a-box-that-opens-nothing-is-its-link` | `boxSays` |
| gives the warning of a linked box only on hover and focus | `words/where-a-box-without-words-leads-on-hover` | `boxSays` |
| gives the warning of a linked box only on hover and focus | `words/where-a-box-without-words-leads-on-focus` | `boxSays` |
| gives the warning of a linked box only on hover and focus | `words/a-warning-and-no-other-site` | `boxSays` |
| gives a link only the name of its record | `words/where-a-box-without-words-leads-on-hover` | `boxSays` |
| gives a link only the name of its record | `words/where-a-box-without-words-leads-on-focus` | `boxSays` |
| gives a link only the name of its record | `words/another-site-and-no-warning` | `boxSays` |
| gives a link only the name of its record | `words/a-warning-and-no-other-site` | `boxSays` |
| gives a link only the name of its record | `links/a-box-that-opens-nothing-is-its-link` | `boxSays` |
| gives a hidden amount in the text on hover and focus | `hidden/the-text-on-hover-gives-no-hidden-number` | `nowhere` `sameWhateverHidden` |
| gives a hidden amount in the text on hover and focus | `hidden/the-text-on-focus-gives-no-hidden-number` | `nowhere` `sameWhateverHidden` |
| reads the text on hover as markup | `words/the-text-on-hover-is-never-markup` | `tip` `noElement` |
| reads the text on focus as markup | `words/the-text-on-focus-is-never-markup` | `tip` `noElement` |
| shows the key in the text on hover and focus | `words/the-text-on-hover-is-never-markup` | `nowhere` |
| shows the key in the text on hover and focus | `words/the-text-on-focus-is-never-markup` | `nowhere` |
| shows the key in the text on hover and focus | `text/keys-are-never-shown` | `nowhere` |
| works out the share beside the map with the hidden amount | `unassigned/the-share-beside-the-map-leaves-out-what-is-hidden` | `unassignedBeside` `sameWhateverHidden` |
| writes the key into level | `open/the-part-writes-no-level` | `level` |
| writes the key into level | `text/keys-are-never-shown` | `nowhere` |
| keeps all the rows when other is opened | `areas/other-is-opened-and-the-level-stays` | `rowOrder` `shares` |
| keeps the total of the level when other is opened | `areas/other-is-opened-and-the-level-stays` | `shares` |
| does not lead back from other | `areas/the-way-back-from-other` | `boxes` `areas` `rowOrder` `focusOn` |
| sends an event on the way back from other | `areas/the-way-back-from-other` | `events` |
| gives a link the whole text as its name where not all words fit | `words/where-a-box-without-words-leads-on-hover` | `boxLinkNames` |
| gives a link the whole text as its name where not all words fit | `words/where-a-box-without-words-leads-on-focus` | `boxLinkNames` |
| gives a link the whole text as its name where not all words fit | `words/another-site-and-no-warning` | `boxLinkNames` |
| gives a link the whole text as its name where not all words fit | `words/a-warning-and-no-other-site` | `boxLinkNames` |
| makes no link of a box | `words/a-partially-fitting-linked-box-keeps-only-the-record-name` | `boxLinkNames` |
| gives a linked box no name | `words/a-partially-fitting-linked-box-keeps-only-the-record-name` | `boxLinkNames` `boxSays` |
| leaves the share out before the amount | `words/a-partially-fitting-linked-box-keeps-only-the-record-name` | `boxWords` |
| leaves the name out before the amount | `words/a-partially-fitting-linked-box-keeps-only-the-record-name` | `boxWords` |
| leaves every word out when not all fit | `words/a-partially-fitting-linked-box-keeps-only-the-record-name` | `boxWords` |
| keeps the amount where only the name fits | `words/a-partially-fitting-linked-box-keeps-only-the-record-name` | `boxWords` |
| gives a link the whole text as its name where not all words fit | `words/a-partially-fitting-linked-box-keeps-only-the-record-name` | `boxLinkNames` |
| gives a link the whole text as its name where only some words fit | `words/a-partially-fitting-linked-box-keeps-only-the-record-name` | `boxLinkNames` |
| gives a box only the words it shows as its name | `words/a-partially-fitting-linked-box-keeps-only-the-record-name` | `boxSays` |
| gives a link only the name of its record | `words/a-partially-fitting-linked-box-keeps-only-the-record-name` | `boxSays` |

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
| RM-1 | `amounts/a-box-shows-its-own-and-all-below`, `amounts/an-open-box-shows-itself`, `amounts/nothing-itself-is-no-gap`, `amounts/the-open-box-says-what-it-lacks` | |
| RM-2 | `areas/*` | where "too small to be seen or pressed" begins; the order of equal amounts; the focus and the trail while the box for several records is open |
| RM-3 | `amounts/*`, `hidden/*`, `unassigned/the-share-beside-the-map-leaves-out-what-is-hidden` | the words for a number below zero; how the words beside the map stop after five names; a partial count beside a sum with something hidden |
| RM-4 | `unassigned/*` | that the box looks neutral, beyond unlike the others; the part's own words for it |
| RM-5 | `wrong/*` | what stands below a record that could not be placed |
| RM-6 | `open/*`, `back/*`, `links/*` | the box for what an open record has itself, when that record has a link |
| RM-7 | `open/*`, `back/*`, `redraw/new-amounts-keep-level-and-focus` | which row has the focus after a step in the rows; the focus and the event when the open box goes away |
| RM-8 | `rows/*`, `open/a-press-in-a-row`, `open/enter-in-a-row`, `open/a-blank-in-a-row`, `table/*` | where the rows stand; what the page owes with `table-hidden`, which is asked of the page; where a sum is then said to be partial or to leave out something hidden; the focus when the table is left out while it has the focus |
| RM-9 | `words/*`, `look/edges-are-seen-without-colour` | that colour means nothing; the words of the box for several records; a box that the keyboard does not stop on has no focus to show it on; how the text shown on hover or focus is put away |
| RM-10 | `redraw/new-amounts-keep-level-and-focus`, `room/*` | how far the height grows where the room is short; how the boxes stand from 480 on, beyond that they are not all one below the other; focus and level when only the room changes |
| RM-11 | `empty/*` | the part's own words |
| RV-1 | `amounts/a-leaf-without-an-amount-and-a-zero`, `hidden/*`, `unassigned/the-share-beside-the-map-leaves-out-what-is-hidden` | |
| RV-2 | `links/the-link-of-a-hidden-record-is-given-nowhere`, `links/a-hidden-record-that-opens-gives-no-link`, `links/an-amount-that-is-not-known-keeps-the-link` | |
| RV-3 | `amounts/unreadable-has-no-area`, `hidden/one-of-several-entries-says-so` | |
| RV-4 | `amounts/coverage-says-at-least`, `hidden/a-hidden-amount-shows-no-partial-count` | the partial count of a sum that shows the rest beside something hidden |
| RV-5 | `look/edges-are-seen-without-colour` | tones, which the tree map takes no word for |
| RV-6 | `links/*` | |
| RV-7 | `links/a-box-that-opens-nothing-is-its-link`, `links/an-object-says-where-it-leads`, `words/where-a-box-without-words-leads-on-hover`, `words/where-a-box-without-words-leads-on-focus`, `words/another-site-and-no-warning`, `words/a-warning-and-no-other-site` | |
| RV-8 | `links/a-refused-address-leaves-a-plain-box`, `links/nothing-to-link-leaves-a-plain-box`, `links/a-password-or-another-scheme-is-refused`, `links/an-object-that-lacks-something-is-no-link`, `links/an-object-of-another-form-is-no-link` | |
| RV-9 | | the tree map takes no `duration` |
| RV-10 | `text/host-text-is-never-markup`, `text/the-empty-text-is-never-markup`, `words/the-text-on-hover-is-never-markup`, `words/the-text-on-focus-is-never-markup` | |
| RV-11 | `text/numbers-in-the-language-of-the-page`, `text/a-small-number-is-not-zero` | the language of the part's own words; the tree map writes no date |
| RV-12 | | the tree map writes no time |
| RV-13 | `areas/*` | |
| RV-14 | | a search is a separate part; no case asks for a `records` piece |
| RV-15 | | what the composer of a page may leave out is asked of the page |
| RV-16 | `redraw/*` | the scroll place; keys that are missing |
| RV-17 | | the tree map takes no such word |
| RV-18 | | no rule of the tree map lets the page give an element |
| RS-1 | `pieces/carry-their-names` | the pieces that no case asks for |
| PP-3 | | asked of the page that styles the part |
| PP-4 | `rows/a-tiny-box-is-opened-from-its-row`, `rows/the-way-in-from-a-row-is-large-enough` | the size of the other controls |
| PP-5 | | colours and contrast, which need the page's theme |
