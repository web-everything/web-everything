# Record Treemap: how to grade an implementation

Suite: `record-treemap.vectors.ts`, rules RM-1 to RM-13 of the Record Treemap page, with the rules of the Record Table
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
- `none`: one line high and narrower than the name, but wide enough for the amount or the share alone;
- `nothing`: one line high and narrower than the name, than the amount as the box would draw it (its short form where
  `number` is `compact`) and than the share.

Where `number` is `compact`, "the amount" in these widths is the short form.

**Amounts that are written.** Some expected values name an amount as `[number, form]`, where the form is `full`,
`short` or `short, cut down`. A case holds no words for a number. The driver makes the text with the platform's own
number forms, in the page's language (on the web `Intl.NumberFormat`):

- `full`: the number as the language writes it, not rounded (`maximumSignificantDigits: 21`); leading fractional
  zeroes do not count toward that limit, so even the smallest nonzero JavaScript number stays nonzero;
- `short` and `short, cut down`: `notation: 'compact'` with `maximumSignificantDigits: 3`, rounded to the nearest
  (`roundingMode: 'halfExpand'`) or cut down (`'trunc'`). Where the form cut down has no part of the type `compact`,
  the language writes the number in full, and all three forms are the `full` one.

The driver compares that text with what is written, taking every run of blanks as one blank. Where they are the same it
returns the expected pair; otherwise it returns the text that is written. The expected value only says what to look
for. The unit is not part of the text.

**The sum** is what the part writes above the map for the level that is shown. A row that holds the sum in the part's
table is no row of a record: no key about rows counts it.

The driver may choose the part's room and may give boxes a size through the names for styling that the page gives. It
changes no input of the case. A record that `fit` does not name has whatever room the part gives it.

A record is named by its place in the lists, counted from zero. `on` is `["box", record]` (the box of that record on the
map), `["row", record]` (what opens it in its row), `["other"]` (the box for several records) or `["trail", name]` (that
name in the trail).

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part after the
last step, never taken from `expect` (a list of expected texts or names only says what to look for), with one
exception: a key whose name ends in `IfAny` asks about something that the rules leave to the part, and says at its own
row what the driver returns where that is not there. Prove the driver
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
| `linkTargetsBefore` | by record, the full address that the link of its row led to before the last step, read without a press (on the web, the link's `href` resolved); a row without a link is not in the answer |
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
| `unplaced` | what the list of records that could not be placed holds, smallest record first, each as [the record, the amount written for it]; null for an amount that is hidden or otherwise absent; an empty list when there is no such list |
| `otherSays` | [how many records, their amount together] that the box for several records gives in its words or its name, or `null` when there is no such box |
| `otherSaysAtLeast` | whether the texts of the box for several records that give its amount, as for `otherSays`, say that it is at least that: `true` where every one does, `false` where none does, the word `some` otherwise; `null` when there is no such box |
| `otherAmountIfAny` | the amount written in the box for several records (above, **Amounts that are written**); where that box shows no amount, which the rules leave to the part, the expected one. A driver that put the expected amount there says so beside its result, naming the key as not looked at; `null` when there is no such box |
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
| `boxAmounts` | by record, for each box but `other` that shows an amount whole, that amount as written in it (above, **Amounts that are written**) |
| `boxAmountsBefore` | what `boxAmounts` was before the last step |
| `boxNameAmounts` | by record, for each box but `other` whose name, as in `boxSays`, holds an amount, that amount |
| `tipAmounts` | by record, the amount in the text that `tip` is read from; a record whose text holds none is not in the answer |
| `sumSeen` | the amount of the sum that is seen above the map, or `null` where none is seen there |
| `sumSeenBefore` | what `sumSeen` was before the last step |
| `sumSeenSays` | which of `at-least` and `hidden`, in that order, are seen with the sum above the map: the words that say that it is at least what is written, and that something hidden is not in it; an empty list where no sum is seen |
| `sumSeenSaysBefore` | what `sumSeenSays` was before the last step |
| `sumTold` | the amount that assistive technology gets as the sum above the map, whether or not it is seen, or `null` where it gets none; where it gets more than one text for it, the texts together |
| `sumToldSays` | as `sumSeenSays`, for what assistive technology gets with that sum |
| `sumInTable` | the amount of the sum that is seen in the part's own table, in its name or in its last row, without hover; `null` where there is none |
| `sumInTableIfAny` | as `sumInTable`, where the sum above the map is not drawn short or not in sight, so that the rules don't ask for a sum in the table; where there is none, the expected one. A driver that put the expected amount there says so beside its result, naming the key as not looked at |
| `leftOutAmounts` | by record, the amount written for each record in the list of those that could not be placed |
| `sumUnit` | whether the sum that is seen above the map has the text of the unit after it; the amount in a box may stand with the unit or without it |
| `boxColours` | by record (and `other`), which of the colours `--series-1` to `--series-6` the box is drawn in, as the number 1 to 6, or `neutral` where it is drawn in none of them; read in a second build in which the driver sets the six to six colours that differ from each other and from every other colour of the page |
| `boxColoursBefore` | what `boxColours` was before the last step |
| `boxSeries` | by record, for each box that carries `data-series`, the number that it says; without `other`; the box of what belongs to nothing says its number too, although its colour is none of the six |
| `rowSeries` | by record, for each row that carries `data-series`, the number that it says |
| `looksAsWithoutSeries` | whether every box has the same colour, and on the web also the same `data-series` or none, as in a second build, taken through the same steps, that is given no `series` |
| `warnings` | how many warnings the developer gets while the case runs |

**Web only:** `noElement`, `piecesHeld`, `foreignPieces`, `level`, `noHandle`, `originOnly`, `boxSeries`, `rowSeries`. A case with a key that a driver on another platform, or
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
| counts the hidden amount in the sums | `hidden/the-box-itself` | `nowhere` `sameWhateverHidden` |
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
| gives a linked box to the pointer only | `short/the-text-on-focus-is-full` | `tip` `tipAmounts` |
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
| gives a hidden amount in the text on hover and focus | `short/the-text-on-hover-gives-no-hidden-number` | `nowhere` `sameWhateverHidden` |
| gives a hidden amount in the text on hover and focus | `short/the-text-on-focus-gives-no-hidden-number` | `nowhere` `sameWhateverHidden` |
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
| shows only what a box has itself | `colour/stays-when-a-level-opens` | `boxes` `boxColours` `boxSeries` |
| shows only what a box has itself | `colour/zero-is-no-number` | `boxes` `boxColours` `boxSeries` |
| shows only what a box has itself | `colour/a-fraction-is-no-number` | `boxes` `boxColours` `boxSeries` |
| shows only what a box has itself | `colour/a-text-is-no-number` | `boxes` `boxColours` `boxSeries` |
| shows only what a box has itself | `colour/below-zero-is-no-number` | `boxes` `boxColours` `boxSeries` |
| shows only what a box has itself | `sum/stands-above-the-map` | `sumSeen` `sumTold` |
| shows only what a box has itself | `sum/of-an-opened-level` | `sumSeen` `sumTold` |
| shows only what a box has itself | `sum/counts-what-is-in-other` | `sumSeen` |
| shows only what a box has itself | `sum/set-out-of-sight` | `sumSeenBefore` `sumTold` |
| shows only what a box has itself | `sum/taken-away-comes-back-into-sight` | `sumSeen` |
| shows only what a box has itself | `sum/out-of-sight-on-an-opened-level-too` | `boxes` `sumTold` |
| shows only what a box has itself | `sum/and-still-out-of-sight-back-at-the-whole` | `sumTold` |
| shows only what a box has itself | `sum/something-missing-keeps-it-in-sight` | `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` |
| shows only what a box has itself | `sum/coverage-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| shows only what a box has itself | `sum/something-hidden-keeps-it-in-sight` | `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` |
| shows only what a box has itself | `sum/missing-on-an-opened-level-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| shows only what a box has itself | `sum/a-whole-level-beside-a-missing-amount` | `sumTold` |
| gives an open box no box for itself | `colour/stays-when-a-level-opens` | `boxes` `boxColours` `boxSeries` |
| gives an open box no box for itself | `colour/zero-is-no-number` | `boxes` `boxColours` `boxSeries` |
| gives an open box no box for itself | `colour/a-fraction-is-no-number` | `boxes` `boxColours` `boxSeries` |
| gives an open box no box for itself | `colour/a-text-is-no-number` | `boxes` `boxColours` `boxSeries` |
| gives an open box no box for itself | `colour/below-zero-is-no-number` | `boxes` `boxColours` `boxSeries` |
| gives an open box no box for itself | `sum/out-of-sight-on-an-opened-level-too` | `boxes` |
| gives an open box no box for itself | `colour/its-own-number-before-the-one-above` | `boxes` `boxColours` `boxSeries` `rowSeries` |
| gives an open box no box for itself | `sum/of-opened-other-with-what-the-open-record-has-itself` | `boxes` `sumSeen` `sumTold` |
| counts nothing itself as a gap | `colour/from-the-record-above-two-levels` | `rowSeries` |
| counts nothing itself as a gap | `sum/stands-above-the-map` | `sumSeenSays` `sumToldSays` |
| counts nothing itself as a gap | `sum/set-out-of-sight` | `sumSeen` |
| counts nothing itself as a gap | `sum/taken-away-comes-back-into-sight` | `sumSeenBefore` |
| counts nothing itself as a gap | `sum/out-of-sight-on-an-opened-level-too` | `sumSeenBefore` `sumSeen` |
| counts nothing itself as a gap | `sum/and-still-out-of-sight-back-at-the-whole` | `sumSeenBefore` `sumSeen` |
| counts nothing itself as a gap | `sum/something-hidden-keeps-it-in-sight` | `sumSeenSays` `sumToldSays` |
| lists a zero as missing | `short/zero-and-a-small-fraction` | `readsZero` |
| says no sum is partial | `short/beside-at-least-it-is-cut-down` | `sumSeenSays` `sumToldSays` |
| says no sum is partial | `sum/something-missing-keeps-it-in-sight` | `sumSeenSays` `sumToldSays` |
| says no sum is partial | `sum/coverage-keeps-it-in-sight` | `sumSeenSays` |
| says no sum is partial | `sum/missing-on-an-opened-level-keeps-it-in-sight` | `sumSeenSays` |
| says no sum is partial | `sum/short-and-incomplete-stays-in-sight` | `sumSeenSays` |
| says no sum is partial | `sum/something-missing-and-something-hidden` | `atLeast` `sumSeenSays` `sumToldSays` |
| ignores coverage | `sum/coverage-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| says nothing above of what is hidden | `sum/something-hidden-keeps-it-in-sight` | `sumSeenSays` `sumToldSays` |
| counts the hidden amount in the sums | `sum/something-hidden-keeps-it-in-sight` | `sumSeen` `sumTold` `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `sum/something-hidden-keeps-it-in-sight` | `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `sum/something-hidden-keeps-it-in-sight` | `nowhere` `sameWhateverHidden` |
| keeps the order given | `colour/stays-when-the-order-changes` | `boxes` |
| keeps the order given | `colour/stays-when-a-level-opens` | `boxes` |
| keeps the order given | `colour/zero-is-no-number` | `boxes` |
| keeps the order given | `colour/a-fraction-is-no-number` | `boxes` |
| keeps the order given | `colour/a-text-is-no-number` | `boxes` |
| keeps the order given | `colour/below-zero-is-no-number` | `boxes` |
| keeps the order given | `colour/other-and-the-unassigned-stay-neutral` | `boxes` |
| keeps the order given | `sum/out-of-sight-on-an-opened-level-too` | `boxes` |
| keeps the order given | `colour/its-own-number-before-the-one-above` | `boxes` |
| keeps the order given | `sum/of-opened-other-with-what-the-open-record-has-itself` | `boxes` `sumSeen` `sumTold` |
| ignores max-boxes | `colour/other-and-the-unassigned-stay-neutral` | `boxes` `boxColours` `boxSeries` |
| ignores max-boxes | `sum/counts-what-is-in-other` | `boxes` |
| puts the unassigned by its size | `colour/other-and-the-unassigned-stay-neutral` | `boxes` |
| drops a box whose parent is not there | `short/what-is-left-out-is-full` | `leftOutAmounts` |
| does not warn the developer | `short/an-unknown-word-writes-in-full` | `warned` `warnings` |
| does not warn the developer | `short/what-is-left-out-is-full` | `warned` |
| does not warn the developer | `colour/zero-is-no-number` | `warnings` |
| does not warn the developer | `colour/a-fraction-is-no-number` | `warnings` |
| does not warn the developer | `colour/a-text-is-no-number` | `warnings` |
| does not warn the developer | `colour/below-zero-is-no-number` | `warnings` |
| does not open by a press | `colour/stays-when-a-level-opens` | `trail` `boxes` `events` `boxColours` `boxSeries` |
| does not open by a press | `sum/out-of-sight-on-an-opened-level-too` | `trail` `boxes` `events` `sumTold` |
| does not open by a press | `sum/and-still-out-of-sight-back-at-the-whole` | `events` |
| sends the event twice | `colour/stays-when-a-level-opens` | `events` |
| sends the event twice | `sum/out-of-sight-on-an-opened-level-too` | `events` |
| sends the event twice | `sum/and-still-out-of-sight-back-at-the-whole` | `events` |
| tells the new level as the one left | `colour/stays-when-a-level-opens` | `events` |
| tells the new level as the one left | `sum/out-of-sight-on-an-opened-level-too` | `events` |
| tells the new level as the one left | `sum/and-still-out-of-sight-back-at-the-whole` | `events` |
| does not lead back from the trail | `sum/and-still-out-of-sight-back-at-the-whole` | `events` `sumTold` |
| ignores root-label | `colour/stays-when-a-level-opens` | `trail` |
| ignores root-label | `sum/set-out-of-sight` | `trail` |
| ignores root-label | `sum/out-of-sight-on-an-opened-level-too` | `trail` |
| writes no unit | `short/without-number-everything-is-full` | `sumUnit` |
| writes no unit | `short/boxes-and-sum-are-short` | `sumUnit` |
| writes no unit | `sum/stands-above-the-map` | `sumUnit` |
| tells boxes apart by colour alone | `colour/above-six-begins-again` | `edgesSeen` |
| tells boxes apart by colour alone | `colour/neighbours-of-one-colour-have-an-edge` | `edgesSeen` |
| ignores table-hidden | `short/with-the-table-left-out` | `rowOrder` |
| gives a linked box no name | `short/the-name-of-a-link-is-full` | `boxNameAmounts` |
| leaves the amount out though everything fits | `short/without-number-everything-is-full` | `boxAmounts` |
| leaves the amount out though everything fits | `short/boxes-and-sum-are-short` | `boxAmounts` |
| leaves the amount out though everything fits | `short/a-german-page` | `boxAmounts` |
| leaves the amount out though everything fits | `short/a-japanese-page` | `boxAmounts` |
| leaves the amount out though everything fits | `short/what-german-writes-in-full-stays` | `boxAmounts` |
| leaves the amount out though everything fits | `short/what-japanese-writes-in-full-stays` | `boxAmounts` |
| leaves the amount out though everything fits | `short/a-fraction-below-a-thousand-stays` | `boxAmounts` |
| leaves the amount out though everything fits | `short/zero-and-a-small-fraction` | `boxAmounts` |
| leaves the amount out though everything fits | `short/an-unknown-word-writes-in-full` | `boxAmounts` |
| leaves the amount out though everything fits | `short/beside-at-least-it-is-cut-down` | `boxAmounts` |
| leaves the amount out though everything fits | `short/what-is-left-out-is-full` | `boxAmounts` |
| leaves the amount out though everything fits | `short/the-name-of-a-box-and-the-rows-are-full` | `boxAmounts` |
| leaves the amount out though everything fits | `short/the-name-of-a-link-is-full` | `boxAmounts` |
| leaves the amount out though everything fits | `short/the-text-on-hover-is-full` | `boxAmounts` |
| leaves the amount out though everything fits | `short/the-text-on-focus-is-full` | `boxAmounts` |
| leaves the amount out though everything fits | `short/room-for-the-name-alone` | `boxWords` `boxAmounts` |
| leaves the amount out though everything fits | `short/no-room-even-for-the-short-form` | `boxWords` `boxAmounts` |
| leaves the amount out though everything fits | `short/with-the-table-left-out` | `boxAmounts` |
| leaves the amount out though everything fits | `short/set-later` | `boxAmountsBefore` `boxAmounts` |
| leaves the amount out though everything fits | `short/taken-away-later` | `boxAmountsBefore` `boxAmounts` |
| leaves the amount out though everything fits | `sum/short-and-out-of-sight` | `boxAmounts` |
| leaves the name out before the amount | `short/room-for-the-name-alone` | `boxWords` `boxAmounts` |
| leaves every word out when not all fit | `short/room-for-the-name-alone` | `boxWords` |
| keeps the amount where only the name fits | `short/room-for-the-name-alone` | `boxWords` `boxAmounts` |
| keeps the amount where the name does not fit | `short/no-room-even-for-the-short-form` | `boxWords` `boxAmounts` |
| keeps the share where the name does not fit | `short/no-room-even-for-the-short-form` | `boxWords` |
| cuts off the amount that does not fit | `short/room-for-the-name-alone` | `boxPartWords` |
| cuts off the amount that does not fit | `short/no-room-even-for-the-short-form` | `boxPartWords` |
| ends a name with dots in its box | `short/no-room-even-for-the-short-form` | `boxPartWords` |
| gives a box only the words it shows as its name | `short/room-for-the-name-alone` | `boxNameAmounts` |
| gives a box only the words it shows as its name | `short/no-room-even-for-the-short-form` | `boxSays` `boxNameAmounts` |
| shows the full text unasked | `short/the-text-on-hover-is-full` | `tipBefore` `tip` `tipAmounts` |
| shows the full text unasked | `short/the-text-on-focus-is-full` | `tipBefore` `tip` `tipAmounts` |
| shows the full text unasked | `short/the-text-on-hover-gives-no-hidden-number` | `tipBefore` `tip` `tipAmounts` |
| shows the full text unasked | `short/the-text-on-focus-gives-no-hidden-number` | `tipBefore` `tip` `tipAmounts` |
| shows nothing more on hover | `short/the-text-on-hover-is-full` | `tip` `tipAmounts` |
| shows nothing more on hover | `short/the-text-on-hover-gives-no-hidden-number` | `tip` `tipAmounts` |
| shows nothing more on focus | `short/the-text-on-focus-is-full` | `tip` `tipAmounts` |
| shows nothing more on focus | `short/the-text-on-focus-gives-no-hidden-number` | `tip` `tipAmounts` |
| puts the unassigned into other before what is smaller | `colour/other-and-the-unassigned-stay-neutral` | `boxes` `boxColours` `boxSeries` |
| puts other after the unassigned | `colour/other-and-the-unassigned-stay-neutral` | `boxes` |
| writes numbers in the form of another language | `short/a-german-page` | `boxAmounts` `sumSeen` |
| writes numbers in the form of another language | `short/a-japanese-page` | `boxAmounts` `sumSeen` |
| writes numbers in the form of another language | `short/what-german-writes-in-full-stays` | `boxAmounts` `sumSeen` |
| writes numbers in the form of another language | `short/what-japanese-writes-in-full-stays` | `boxAmounts` `sumSeen` |
| rounds a small amount to zero | `short/zero-and-a-small-fraction` | `boxAmounts` `sumSeen` `readsZero` |
| shows the full text only when something is left out of the box | `short/the-text-on-hover-is-full` | `tip` `tipAmounts` |
| shows the full text only when something is left out of the box | `short/the-text-on-focus-is-full` | `tip` `tipAmounts` |
| shows the full text only when something is left out of the box | `short/the-text-on-hover-gives-no-hidden-number` | `tip` `tipAmounts` |
| shows the full text only when something is left out of the box | `short/the-text-on-focus-gives-no-hidden-number` | `tip` `tipAmounts` |
| gives a link only the name of its record | `short/the-name-of-a-link-is-full` | `boxNameAmounts` |
| ignores number | `short/boxes-and-sum-are-short` | `boxAmounts` `sumSeen` `sumInTable` |
| ignores number | `short/a-german-page` | `boxAmounts` `sumSeen` |
| ignores number | `short/a-japanese-page` | `boxAmounts` `sumSeen` |
| ignores number | `short/what-german-writes-in-full-stays` | `sumSeen` |
| ignores number | `short/what-japanese-writes-in-full-stays` | `sumSeen` |
| ignores number | `short/a-fraction-below-a-thousand-stays` | `sumSeen` |
| ignores number | `short/beside-at-least-it-is-cut-down` | `boxAmounts` `sumSeen` `sumInTable` |
| ignores number | `short/what-is-left-out-is-full` | `boxAmounts` |
| ignores number | `short/the-name-of-a-box-and-the-rows-are-full` | `boxAmounts` |
| ignores number | `short/the-name-of-a-link-is-full` | `boxAmounts` |
| ignores number | `short/the-text-on-hover-is-full` | `boxAmounts` |
| ignores number | `short/the-text-on-focus-is-full` | `boxAmounts` |
| ignores number | `short/room-for-the-name-alone` | `boxAmounts` |
| ignores number | `short/no-room-even-for-the-short-form` | `boxAmounts` |
| ignores number | `short/with-the-table-left-out` | `boxAmounts` `sumSeen` |
| ignores number | `short/set-later` | `boxAmounts` `sumSeen` |
| ignores number | `short/taken-away-later` | `boxAmountsBefore` `sumSeenBefore` |
| ignores number | `sum/short-and-out-of-sight` | `boxAmounts` |
| ignores number | `sum/short-and-incomplete-stays-in-sight` | `sumSeen` `sumInTable` |
| ignores number | `sum/follows-new-amounts` | `sumSeenBefore` `sumSeen` `sumInTable` |
| ignores number | `sum/short-over-a-tree-with-something-hidden` | `sumSeen` `sumInTable` |
| writes short numbers unasked | `short/without-number-everything-is-full` | `boxAmounts` `sumSeen` |
| writes short numbers unasked | `short/set-later` | `boxAmountsBefore` `sumSeenBefore` |
| writes short numbers unasked | `short/taken-away-later` | `boxAmounts` `sumSeen` |
| writes short numbers unasked | `hidden/said-in-the-other-way` | `sumSeen` |
| ignores a number that the page sets later | `short/set-later` | `boxAmounts` `sumSeen` |
| ignores a number that the page sets later | `short/taken-away-later` | `boxAmounts` `sumSeen` |
| keeps the short form once it was | `short/taken-away-later` | `boxAmounts` `sumSeen` |
| takes an unknown number word for compact | `short/an-unknown-word-writes-in-full` | `boxAmounts` `sumSeen` |
| says nothing of an unknown number word | `short/an-unknown-word-writes-in-full` | `warned` `warnings` |
| writes the boxes in full and only the sum short | `short/boxes-and-sum-are-short` | `boxAmounts` |
| writes the boxes in full and only the sum short | `short/a-german-page` | `boxAmounts` |
| writes the boxes in full and only the sum short | `short/a-japanese-page` | `boxAmounts` |
| writes the boxes in full and only the sum short | `short/beside-at-least-it-is-cut-down` | `boxAmounts` |
| writes the boxes in full and only the sum short | `short/what-is-left-out-is-full` | `boxAmounts` |
| writes the boxes in full and only the sum short | `short/the-name-of-a-box-and-the-rows-are-full` | `boxAmounts` |
| writes the boxes in full and only the sum short | `short/the-name-of-a-link-is-full` | `boxAmounts` |
| writes the boxes in full and only the sum short | `short/the-text-on-hover-is-full` | `boxAmounts` |
| writes the boxes in full and only the sum short | `short/the-text-on-focus-is-full` | `boxAmounts` |
| writes the boxes in full and only the sum short | `short/room-for-the-name-alone` | `boxAmounts` |
| writes the boxes in full and only the sum short | `short/no-room-even-for-the-short-form` | `boxAmounts` |
| writes the boxes in full and only the sum short | `short/with-the-table-left-out` | `boxAmounts` |
| writes the boxes in full and only the sum short | `short/set-later` | `boxAmounts` |
| writes the boxes in full and only the sum short | `short/taken-away-later` | `boxAmountsBefore` |
| writes the boxes in full and only the sum short | `sum/short-and-out-of-sight` | `boxAmounts` |
| writes the sum in full and only the boxes short | `short/boxes-and-sum-are-short` | `sumSeen` |
| writes the sum in full and only the boxes short | `short/a-german-page` | `sumSeen` |
| writes the sum in full and only the boxes short | `short/a-japanese-page` | `sumSeen` |
| writes the sum in full and only the boxes short | `short/what-german-writes-in-full-stays` | `sumSeen` |
| writes the sum in full and only the boxes short | `short/what-japanese-writes-in-full-stays` | `sumSeen` |
| writes the sum in full and only the boxes short | `short/a-fraction-below-a-thousand-stays` | `sumSeen` |
| writes the sum in full and only the boxes short | `short/beside-at-least-it-is-cut-down` | `sumSeen` |
| writes the sum in full and only the boxes short | `short/with-the-table-left-out` | `sumSeen` |
| writes the sum in full and only the boxes short | `short/set-later` | `sumSeen` |
| writes the sum in full and only the boxes short | `short/taken-away-later` | `sumSeenBefore` |
| writes the sum in full and only the boxes short | `sum/short-and-incomplete-stays-in-sight` | `sumSeen` |
| writes the sum in full and only the boxes short | `sum/follows-new-amounts` | `sumSeenBefore` `sumSeen` |
| writes the sum in full and only the boxes short | `sum/short-over-a-tree-with-something-hidden` | `sumSeen` |
| rounds to two figures | `short/boxes-and-sum-are-short` | `boxAmounts` `sumSeen` |
| rounds to two figures | `short/a-german-page` | `boxAmounts` `sumSeen` |
| rounds to two figures | `short/a-japanese-page` | `boxAmounts` `sumSeen` |
| rounds to two figures | `short/what-japanese-writes-in-full-stays` | `sumSeen` |
| rounds to two figures | `short/a-fraction-below-a-thousand-stays` | `sumSeen` |
| rounds to two figures | `short/beside-at-least-it-is-cut-down` | `sumSeen` |
| rounds to two figures | `short/what-is-left-out-is-full` | `boxAmounts` |
| rounds to two figures | `short/the-name-of-a-box-and-the-rows-are-full` | `boxAmounts` |
| rounds to two figures | `short/the-name-of-a-link-is-full` | `boxAmounts` |
| rounds to two figures | `short/the-text-on-hover-is-full` | `boxAmounts` |
| rounds to two figures | `short/the-text-on-focus-is-full` | `boxAmounts` |
| rounds to two figures | `short/room-for-the-name-alone` | `boxAmounts` |
| rounds to two figures | `short/no-room-even-for-the-short-form` | `boxAmounts` |
| rounds to two figures | `short/with-the-table-left-out` | `boxAmounts` `sumSeen` |
| rounds to two figures | `short/set-later` | `boxAmounts` `sumSeen` |
| rounds to two figures | `short/taken-away-later` | `boxAmountsBefore` `sumSeenBefore` |
| rounds to two figures | `sum/short-and-out-of-sight` | `boxAmounts` |
| rounds to two figures | `sum/short-and-incomplete-stays-in-sight` | `sumSeen` |
| rounds to two figures | `short/what-german-writes-in-full-stays` | `sumSeen` |
| rounds to two figures | `sum/follows-new-amounts` | `sumSeenBefore` `sumSeen` |
| writes the short forms of English on every page | `short/a-german-page` | `boxAmounts` `sumSeen` |
| writes the short forms of English on every page | `short/a-japanese-page` | `boxAmounts` `sumSeen` |
| writes the short forms of English on every page | `short/what-german-writes-in-full-stays` | `boxAmounts` `sumSeen` |
| writes the short forms of English on every page | `short/what-japanese-writes-in-full-stays` | `boxAmounts` `sumSeen` |
| shortens a number that the language writes in full | `short/what-german-writes-in-full-stays` | `boxAmounts` |
| shortens a number that the language writes in full | `short/what-japanese-writes-in-full-stays` | `boxAmounts` |
| shortens a number that the language writes in full | `short/a-fraction-below-a-thousand-stays` | `boxAmounts` |
| rounds a number that it writes in full | `short/what-german-writes-in-full-stays` | `boxAmounts` |
| rounds a number that it writes in full | `short/what-japanese-writes-in-full-stays` | `boxAmounts` |
| rounds a number that it writes in full | `short/a-fraction-below-a-thousand-stays` | `boxAmounts` |
| rounds up beside at least | `short/beside-at-least-it-is-cut-down` | `sumSeen` |
| rounds up beside at least | `sum/short-and-incomplete-stays-in-sight` | `sumSeen` |
| cuts every short number down | `short/boxes-and-sum-are-short` | `sumSeen` |
| cuts every short number down | `short/a-german-page` | `sumSeen` |
| cuts every short number down | `short/a-japanese-page` | `sumSeen` |
| cuts every short number down | `short/beside-at-least-it-is-cut-down` | `boxAmounts` |
| cuts every short number down | `short/with-the-table-left-out` | `sumSeen` |
| cuts every short number down | `short/set-later` | `sumSeen` |
| cuts every short number down | `short/taken-away-later` | `sumSeenBefore` |
| cuts every short number down | `sum/follows-new-amounts` | `sumSeenBefore` `sumSeen` |
| leaves the unit off a short number | `short/boxes-and-sum-are-short` | `sumUnit` |
| shows the short amount however narrow the box is | `short/no-room-even-for-the-short-form` | `boxWords` `boxAmounts` |
| writes the short form in the name of a box | `short/the-name-of-a-box-and-the-rows-are-full` | `boxNameAmounts` |
| writes the short form in the name of a box | `short/the-name-of-a-link-is-full` | `boxNameAmounts` |
| writes the short form in the name of a box | `short/room-for-the-name-alone` | `boxNameAmounts` |
| writes the short form in the name of a box | `short/no-room-even-for-the-short-form` | `boxNameAmounts` |
| writes the short form in the text on hover and focus | `short/the-text-on-hover-is-full` | `tipAmounts` |
| writes the short form in the text on hover and focus | `short/the-text-on-focus-is-full` | `tipAmounts` |
| writes the short form in the rows | `short/the-name-of-a-box-and-the-rows-are-full` | `amounts` |
| writes the short form beside the map | `short/what-is-left-out-is-full` | `leftOutAmounts` |
| gives assistive technology the short sum | `short/boxes-and-sum-are-short` | `sumTold` |
| gives assistive technology the short sum | `short/beside-at-least-it-is-cut-down` | `sumTold` |
| gives assistive technology the short sum | `short/with-the-table-left-out` | `sumTold` |
| gives assistive technology the short sum | `sum/short-and-out-of-sight` | `sumTold` |
| gives assistive technology the short sum | `sum/short-and-incomplete-stays-in-sight` | `sumTold` |
| gives assistive technology the short sum | `sum/follows-new-amounts` | `sumTold` |
| gives assistive technology the short sum | `sum/short-over-a-tree-with-something-hidden` | `sumTold` |
| gives assistive technology the short sum beside the full one | `short/boxes-and-sum-are-short` | `sumTold` |
| gives assistive technology the short sum beside the full one | `short/beside-at-least-it-is-cut-down` | `sumTold` |
| gives assistive technology the short sum beside the full one | `short/with-the-table-left-out` | `sumTold` |
| gives assistive technology the short sum beside the full one | `sum/short-and-out-of-sight` | `sumTold` |
| gives assistive technology the short sum beside the full one | `sum/short-and-incomplete-stays-in-sight` | `sumTold` |
| puts no full sum in its table | `short/boxes-and-sum-are-short` | `sumInTable` |
| puts no full sum in its table | `short/beside-at-least-it-is-cut-down` | `sumInTable` |
| puts no full sum in its table | `sum/follows-new-amounts` | `sumInTable` |
| puts no full sum in its table | `sum/short-and-incomplete-stays-in-sight` | `sumInTable` |
| puts no full sum in its table | `sum/short-over-a-tree-with-something-hidden` | `sumInTable` |
| writes the short sum in its table | `short/boxes-and-sum-are-short` | `sumInTable` |
| writes the short sum in its table | `short/beside-at-least-it-is-cut-down` | `sumInTable` |
| writes the short sum in its table | `sum/follows-new-amounts` | `sumInTable` |
| writes the short sum in its table | `sum/short-and-out-of-sight` | `sumInTableIfAny` |
| writes the short sum in its table | `sum/short-and-incomplete-stays-in-sight` | `sumInTable` |
| writes the short sum in its table | `sum/short-over-a-tree-with-something-hidden` | `sumInTable` |
| ignores series | `colour/one-number-each` | `boxColours` `boxSeries` `rowSeries` `looksAsWithoutSeries` |
| ignores series | `colour/stays-when-the-order-changes` | `boxColoursBefore` `boxColours` `boxSeries` |
| ignores series | `colour/from-the-record-above-two-levels` | `boxColours` `boxSeries` `rowSeries` |
| ignores series | `colour/from-the-nearest-record-above` | `boxColours` `boxSeries` |
| ignores series | `colour/stays-when-a-level-opens` | `boxColoursBefore` `boxColours` `boxSeries` |
| ignores series | `colour/above-six-begins-again` | `boxColours` `boxSeries` `rowSeries` |
| ignores series | `colour/neighbours-of-one-colour-have-an-edge` | `boxColours` |
| ignores series | `colour/zero-is-no-number` | `boxColours` `boxSeries` `warnings` |
| ignores series | `colour/a-fraction-is-no-number` | `boxColours` `boxSeries` `warnings` |
| ignores series | `colour/a-text-is-no-number` | `boxColours` `boxSeries` `warnings` |
| ignores series | `colour/below-zero-is-no-number` | `boxColours` `boxSeries` `warnings` |
| ignores series | `colour/set-later` | `boxColours` `boxSeries` |
| ignores series | `colour/taken-away-later` | `boxColoursBefore` |
| gives what is below a numbered record no number | `colour/from-the-record-above-two-levels` | `boxColours` `boxSeries` `rowSeries` |
| gives what is below a numbered record no number | `colour/from-the-nearest-record-above` | `boxColours` `boxSeries` |
| gives what is below a numbered record no number | `colour/stays-when-a-level-opens` | `boxColours` `boxSeries` |
| gives what is below a numbered record no number | `colour/zero-is-no-number` | `boxColours` `boxSeries` |
| gives what is below a numbered record no number | `colour/a-fraction-is-no-number` | `boxColours` `boxSeries` |
| gives what is below a numbered record no number | `colour/a-text-is-no-number` | `boxColours` `boxSeries` |
| gives what is below a numbered record no number | `colour/below-zero-is-no-number` | `boxColours` `boxSeries` |
| gives what is below a numbered record no number | `colour/its-own-number-before-the-one-above` | `boxColours` `boxSeries` `rowSeries` |
| takes the number of the top record rather than the nearest | `colour/from-the-nearest-record-above` | `boxColours` `boxSeries` |
| takes the number of the top record rather than the nearest | `colour/its-own-number-before-the-one-above` | `boxColours` `boxSeries` `rowSeries` |
| counts data-series from one | `colour/one-number-each` | `boxSeries` `rowSeries` |
| counts data-series from one | `colour/stays-when-the-order-changes` | `boxSeries` |
| counts data-series from one | `colour/from-the-record-above-two-levels` | `boxSeries` `rowSeries` |
| counts data-series from one | `colour/from-the-nearest-record-above` | `boxSeries` |
| counts data-series from one | `colour/stays-when-a-level-opens` | `boxSeries` |
| counts data-series from one | `colour/above-six-begins-again` | `boxSeries` `rowSeries` |
| counts data-series from one | `colour/zero-is-no-number` | `boxSeries` |
| counts data-series from one | `colour/a-fraction-is-no-number` | `boxSeries` |
| counts data-series from one | `colour/a-text-is-no-number` | `boxSeries` |
| counts data-series from one | `colour/below-zero-is-no-number` | `boxSeries` |
| counts data-series from one | `colour/set-later` | `boxSeries` |
| counts data-series from one | `colour/its-own-number-before-the-one-above` | `boxSeries` `rowSeries` |
| begins data-series again above six | `colour/above-six-begins-again` | `boxSeries` `rowSeries` |
| has no colour above six | `colour/above-six-begins-again` | `boxColours` |
| takes zero for the first colour | `colour/zero-is-no-number` | `boxColours` `boxSeries` `warnings` |
| takes a fraction for a number | `colour/a-fraction-is-no-number` | `warnings` |
| takes a fraction for a number | `colour/two-bad-series-entries-warn-once-each` | `warnings` |
| takes a text for a number | `colour/a-text-is-no-number` | `boxColours` `boxSeries` `warnings` |
| takes a number below zero by its size | `colour/below-zero-is-no-number` | `boxColours` `boxSeries` `warnings` |
| says nothing of a series entry that is no number | `colour/zero-is-no-number` | `warnings` |
| says nothing of a series entry that is no number | `colour/a-fraction-is-no-number` | `warnings` |
| says nothing of a series entry that is no number | `colour/a-text-is-no-number` | `warnings` |
| says nothing of a series entry that is no number | `colour/below-zero-is-no-number` | `warnings` |
| warns for every record without a number | `short/without-number-everything-is-full` | `warnings` |
| warns for every record without a number | `short/boxes-and-sum-are-short` | `warnings` |
| warns for every record without a number | `short/an-unknown-word-writes-in-full` | `warnings` |
| warns for every record without a number | `colour/zero-is-no-number` | `warnings` |
| warns for every record without a number | `colour/a-fraction-is-no-number` | `warnings` |
| warns for every record without a number | `colour/a-text-is-no-number` | `warnings` |
| warns for every record without a number | `colour/below-zero-is-no-number` | `warnings` |
| warns for every record without a number | `colour/no-number-anywhere` | `warnings` |
| colours by place though a record has a number | `colour/one-number-each` | `boxColours` |
| colours by place though a record has a number | `colour/stays-when-the-order-changes` | `boxColoursBefore` `boxColours` |
| colours by place though a record has a number | `colour/from-the-record-above-two-levels` | `boxColours` |
| colours by place though a record has a number | `colour/from-the-nearest-record-above` | `boxColours` |
| colours by place though a record has a number | `colour/stays-when-a-level-opens` | `boxColoursBefore` `boxColours` |
| colours by place though a record has a number | `colour/above-six-begins-again` | `boxColours` |
| colours by place though a record has a number | `colour/neighbours-of-one-colour-have-an-edge` | `boxColours` |
| colours by place though a record has a number | `colour/zero-is-no-number` | `boxColours` |
| colours by place though a record has a number | `colour/a-fraction-is-no-number` | `boxColours` |
| colours by place though a record has a number | `colour/a-text-is-no-number` | `boxColours` |
| colours by place though a record has a number | `colour/below-zero-is-no-number` | `boxColours` |
| colours by place though a record has a number | `colour/other-and-the-unassigned-stay-neutral` | `boxColours` |
| colours by place though a record has a number | `colour/set-later` | `boxColours` |
| colours by place though a record has a number | `colour/taken-away-later` | `boxColoursBefore` |
| colours the box for others by a number in it | `colour/other-and-the-unassigned-stay-neutral` | `boxColours` |
| keeps a colour with its place when the order changes | `colour/stays-when-the-order-changes` | `boxColours` `boxSeries` |
| keeps a colour with its place when the order changes | `colour/set-later` | `boxColours` `boxSeries` |
| keeps a colour with its place when the order changes | `colour/taken-away-later` | `looksAsWithoutSeries` |
| leaves data-series off the rows | `colour/one-number-each` | `rowSeries` |
| leaves data-series off the rows | `colour/from-the-record-above-two-levels` | `rowSeries` |
| leaves data-series off the rows | `colour/its-own-number-before-the-one-above` | `rowSeries` |
| gives a record without a number the first colour | `colour/no-number-anywhere` | `looksAsWithoutSeries` |
| gives a record without a number the first colour | `colour/taken-away-later` | `looksAsWithoutSeries` |
| draws no edge between two boxes of one colour | `colour/above-six-begins-again` | `edgesSeen` |
| draws no edge between two boxes of one colour | `colour/neighbours-of-one-colour-have-an-edge` | `edgesSeen` |
| ignores series that the page sets later | `colour/set-later` | `boxColours` `boxSeries` |
| ignores series that the page sets later | `colour/taken-away-later` | `looksAsWithoutSeries` |
| keeps the colours of a series that is gone | `colour/taken-away-later` | `looksAsWithoutSeries` |
| writes no sum above the map | `short/without-number-everything-is-full` | `sumSeen` |
| writes no sum above the map | `short/boxes-and-sum-are-short` | `sumSeen` `sumTold` `sumInTable` |
| writes no sum above the map | `short/a-german-page` | `sumSeen` |
| writes no sum above the map | `short/a-japanese-page` | `sumSeen` |
| writes no sum above the map | `short/what-german-writes-in-full-stays` | `sumSeen` |
| writes no sum above the map | `short/what-japanese-writes-in-full-stays` | `sumSeen` |
| writes no sum above the map | `short/a-fraction-below-a-thousand-stays` | `sumSeen` |
| writes no sum above the map | `short/zero-and-a-small-fraction` | `sumSeen` |
| writes no sum above the map | `short/an-unknown-word-writes-in-full` | `sumSeen` |
| writes no sum above the map | `short/beside-at-least-it-is-cut-down` | `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` `sumInTable` |
| writes no sum above the map | `short/with-the-table-left-out` | `sumSeen` `sumTold` |
| writes no sum above the map | `short/set-later` | `sumSeenBefore` `sumSeen` |
| writes no sum above the map | `short/taken-away-later` | `sumSeenBefore` `sumSeen` |
| writes no sum above the map | `sum/stands-above-the-map` | `sumSeen` `sumTold` |
| writes no sum above the map | `sum/of-an-opened-level` | `sumSeen` `sumTold` |
| writes no sum above the map | `sum/counts-what-is-in-other` | `sumSeen` |
| writes no sum above the map | `sum/set-out-of-sight` | `sumSeenBefore` `sumTold` |
| writes no sum above the map | `sum/taken-away-comes-back-into-sight` | `sumSeen` |
| writes no sum above the map | `sum/out-of-sight-on-an-opened-level-too` | `sumTold` |
| writes no sum above the map | `sum/and-still-out-of-sight-back-at-the-whole` | `sumTold` |
| writes no sum above the map | `sum/something-missing-keeps-it-in-sight` | `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` |
| writes no sum above the map | `sum/coverage-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| writes no sum above the map | `sum/something-hidden-keeps-it-in-sight` | `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` |
| writes no sum above the map | `sum/missing-on-an-opened-level-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| writes no sum above the map | `sum/a-whole-level-beside-a-missing-amount` | `sumTold` |
| writes no sum above the map | `sum/short-and-out-of-sight` | `sumTold` |
| writes no sum above the map | `sum/short-and-incomplete-stays-in-sight` | `sumSeen` `sumSeenSays` `sumTold` `sumInTable` |
| adds up only the boxes that have a place of their own | `sum/counts-what-is-in-other` | `sumSeen` |
| keeps the sum of the whole on an opened level | `sum/of-an-opened-level` | `sumSeen` `sumTold` |
| keeps the sum of the whole on an opened level | `sum/out-of-sight-on-an-opened-level-too` | `sumTold` |
| keeps the sum of the whole on an opened level | `sum/missing-on-an-opened-level-keeps-it-in-sight` | `sumSeen` |
| keeps the sum of the whole on an opened level | `sum/a-whole-level-beside-a-missing-amount` | `sumSeen` `sumTold` `sumToldSays` |
| ignores sum-hidden | `sum/set-out-of-sight` | `sumSeen` |
| ignores sum-hidden | `sum/taken-away-comes-back-into-sight` | `sumSeenBefore` |
| ignores sum-hidden | `sum/out-of-sight-on-an-opened-level-too` | `sumSeenBefore` `sumSeen` |
| ignores sum-hidden | `sum/and-still-out-of-sight-back-at-the-whole` | `sumSeenBefore` `sumSeen` |
| ignores sum-hidden | `sum/a-whole-level-beside-a-missing-amount` | `sumSeen` |
| ignores sum-hidden | `sum/short-and-out-of-sight` | `sumSeen` |
| ignores a sum-hidden that the page sets later | `sum/set-out-of-sight` | `sumSeen` |
| ignores a sum-hidden that the page sets later | `sum/taken-away-comes-back-into-sight` | `sumSeen` |
| keeps the sum out of sight once it was | `sum/taken-away-comes-back-into-sight` | `sumSeen` |
| hides the sum from assistive technology too | `sum/set-out-of-sight` | `sumTold` |
| hides the sum from assistive technology too | `sum/out-of-sight-on-an-opened-level-too` | `sumTold` |
| hides the sum from assistive technology too | `sum/and-still-out-of-sight-back-at-the-whole` | `sumTold` |
| hides the sum from assistive technology too | `sum/something-missing-keeps-it-in-sight` | `sumTold` `sumToldSays` |
| hides the sum from assistive technology too | `sum/something-hidden-keeps-it-in-sight` | `sumTold` `sumToldSays` |
| hides the sum from assistive technology too | `sum/a-whole-level-beside-a-missing-amount` | `sumTold` |
| hides the sum from assistive technology too | `sum/short-and-out-of-sight` | `sumTold` |
| hides the sum from assistive technology too | `sum/short-and-incomplete-stays-in-sight` | `sumTold` |
| hides the sum that lacks something too | `sum/something-missing-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| hides the sum that lacks something too | `sum/coverage-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| hides the sum that lacks something too | `sum/something-hidden-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| hides the sum that lacks something too | `sum/missing-on-an-opened-level-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| hides the sum that lacks something too | `sum/short-and-incomplete-stays-in-sight` | `sumSeen` `sumSeenSays` |
| keeps the sum in sight only where something is missing | `sum/something-hidden-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| keeps the sum in sight only where something is hidden | `sum/something-missing-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| keeps the sum in sight only where something is hidden | `sum/coverage-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| keeps the sum in sight only where something is hidden | `sum/missing-on-an-opened-level-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| keeps the sum in sight only where something is hidden | `sum/short-and-incomplete-stays-in-sight` | `sumSeen` `sumSeenSays` |
| keeps the words of an incomplete sum without its number | `sum/something-missing-keeps-it-in-sight` | `sumSeen` |
| keeps the words of an incomplete sum without its number | `sum/coverage-keeps-it-in-sight` | `sumSeen` |
| keeps the words of an incomplete sum without its number | `sum/something-hidden-keeps-it-in-sight` | `sumSeen` |
| keeps the words of an incomplete sum without its number | `sum/missing-on-an-opened-level-keeps-it-in-sight` | `sumSeen` |
| keeps the words of an incomplete sum without its number | `sum/short-and-incomplete-stays-in-sight` | `sumSeen` |
| keeps the number of an incomplete sum without its words | `sum/something-missing-keeps-it-in-sight` | `sumSeenSays` |
| keeps the number of an incomplete sum without its words | `sum/coverage-keeps-it-in-sight` | `sumSeenSays` |
| keeps the number of an incomplete sum without its words | `sum/something-hidden-keeps-it-in-sight` | `sumSeenSays` |
| keeps the number of an incomplete sum without its words | `sum/missing-on-an-opened-level-keeps-it-in-sight` | `sumSeenSays` |
| keeps the number of an incomplete sum without its words | `sum/short-and-incomplete-stays-in-sight` | `sumSeenSays` |
| shows the sum again on an opened level | `sum/out-of-sight-on-an-opened-level-too` | `sumSeen` |
| shows the sum again on an opened level | `sum/and-still-out-of-sight-back-at-the-whole` | `sumSeenBefore` |
| shows the sum again on an opened level | `sum/a-whole-level-beside-a-missing-amount` | `sumSeen` |
| hides an incomplete sum on an opened level | `sum/missing-on-an-opened-level-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| keeps the sum in sight where anything in the tree is missing | `sum/a-whole-level-beside-a-missing-amount` | `sumSeen` |
| hides the trail with the sum | `sum/set-out-of-sight` | `trail` |
| hides the trail with the sum | `sum/out-of-sight-on-an-opened-level-too` | `trail` |
| shows only what a box has itself | `short/a-hidden-amount-stays-out` | `boxAmounts` `sumSeen` `sumTold` `sumInTableIfAny` |
| shows only what a box has itself | `sum/something-hidden-on-an-opened-level-keeps-it-in-sight` | `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` |
| shows only what a box has itself | `short/the-text-on-hover-gives-no-hidden-number` | `tipAmounts` |
| shows only what a box has itself | `short/the-text-on-focus-gives-no-hidden-number` | `tipAmounts` |
| shows only what a box has itself | `colour/its-own-number-before-the-one-above` | `boxes` `boxColours` `boxSeries` |
| shows only what a box has itself | `sum/something-missing-and-something-hidden` | `atLeast` `hiddenSaid` `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` |
| shows only what a box has itself | `sum/short-over-a-tree-with-something-hidden` | `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` `sumInTable` |
| counts nothing itself as a gap | `sum/something-hidden-on-an-opened-level-keeps-it-in-sight` | `sumSeenSays` `sumToldSays` |
| counts nothing itself as a gap | `sum/short-over-a-tree-with-something-hidden` | `sumSeenSays` `sumToldSays` |
| says nothing above of what is hidden | `sum/something-hidden-on-an-opened-level-keeps-it-in-sight` | `sumSeenSays` `sumToldSays` |
| says nothing above of what is hidden | `hidden/said-in-the-other-way` | `sumSeenSays` |
| says nothing above of what is hidden | `sum/something-missing-and-something-hidden` | `hiddenSaid` `sumSeenSays` `sumToldSays` |
| says nothing above of what is hidden | `sum/short-over-a-tree-with-something-hidden` | `sumSeenSays` `sumToldSays` |
| counts the hidden amount in the sums | `short/a-hidden-amount-stays-out` | `boxAmounts` `sumSeen` `sumTold` `sumInTableIfAny` `sameWhateverHidden` |
| counts the hidden amount in the sums | `sum/something-hidden-on-an-opened-level-keeps-it-in-sight` | `sumSeen` `sumTold` `nowhere` `sameWhateverHidden` |
| counts the hidden amount in the sums | `hidden/said-in-the-other-way` | `sameWhateverHidden` |
| counts the hidden amount in the sums | `short/the-text-on-hover-gives-no-hidden-number` | `tipAmounts` `sameWhateverHidden` |
| counts the hidden amount in the sums | `short/the-text-on-focus-gives-no-hidden-number` | `tipAmounts` `sameWhateverHidden` |
| counts the hidden amount in the sums | `sum/something-missing-and-something-hidden` | `sumSeen` `sumTold` `sameWhateverHidden` |
| counts the hidden amount in the sums | `sum/short-over-a-tree-with-something-hidden` | `sumSeen` `sumTold` `sumInTable` `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `short/a-hidden-amount-stays-out` | `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `sum/something-hidden-on-an-opened-level-keeps-it-in-sight` | `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `hidden/said-in-the-other-way` | `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `short/the-text-on-hover-gives-no-hidden-number` | `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `short/the-text-on-focus-gives-no-hidden-number` | `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `sum/something-missing-and-something-hidden` | `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `sum/short-over-a-tree-with-something-hidden` | `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `hidden/a-record-that-could-not-be-placed-keeps-its-amount-out` | `nowhere` |
| keeps a hidden number in a tooltip | `short/a-hidden-amount-stays-out` | `nowhere` `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `sum/something-hidden-on-an-opened-level-keeps-it-in-sight` | `nowhere` `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `hidden/said-in-the-other-way` | `nowhere` `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `short/the-text-on-hover-gives-no-hidden-number` | `nowhere` `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `short/the-text-on-focus-gives-no-hidden-number` | `nowhere` `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `sum/something-missing-and-something-hidden` | `nowhere` `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `sum/short-over-a-tree-with-something-hidden` | `nowhere` `sameWhateverHidden` |
| ignores max-boxes | `sum/of-opened-other` | `sumSeen` `sumTold` |
| ignores max-boxes | `sum/of-opened-other-with-what-the-open-record-has-itself` | `boxes` `sumSeen` `sumTold` |
| does not open other | `sum/of-opened-other` | `sumSeen` `sumTold` |
| does not open other | `sum/of-opened-other-with-what-the-open-record-has-itself` | `boxes` `sumSeen` `sumTold` |
| drops a box whose parent is not there | `hidden/a-record-that-could-not-be-placed-keeps-its-amount-out` | `unplaced` |
| does not warn the developer | `short/an-unknown-word-warns-once-across-redraws` | `warnings` |
| does not warn the developer | `colour/a-bad-series-entry-warns-once-across-redraws` | `warnings` |
| does not warn the developer | `colour/two-bad-series-entries-warn-once-each` | `warnings` |
| does not open by a press | `sum/of-opened-other` | `sumSeen` `sumTold` |
| does not open by a press | `sum/of-opened-other-with-what-the-open-record-has-itself` | `boxes` `sumSeen` `sumTold` |
| leaves the amount out though everything fits | `short/a-hidden-amount-stays-out` | `boxAmounts` |
| leaves the amount out though everything fits | `short/a-sub-1e-20-value-stays-nonzero` | `boxAmounts` |
| rounds a small amount to zero | `short/a-sub-1e-20-value-stays-nonzero` | `boxAmounts` `sumSeen` |
| keeps the total of the level when other is opened | `sum/of-opened-other` | `sumSeen` `sumTold` |
| keeps the total of the level when other is opened | `sum/of-opened-other-with-what-the-open-record-has-itself` | `sumSeen` `sumTold` |
| counts the hidden amount in short numbers only | `short/a-hidden-amount-stays-out` | `boxAmounts` `sumSeen` `sumTold` `sumInTableIfAny` `sameWhateverHidden` |
| counts the hidden amount in short numbers only | `short/the-text-on-hover-gives-no-hidden-number` | `sameWhateverHidden` |
| counts the hidden amount in short numbers only | `short/the-text-on-focus-gives-no-hidden-number` | `sameWhateverHidden` |
| counts the hidden amount in short numbers only | `sum/short-over-a-tree-with-something-hidden` | `sumSeen` `sumTold` `sumInTable` `nowhere` `sameWhateverHidden` |
| warns again for an unknown number word on redraw | `short/an-unknown-word-warns-once-across-redraws` | `warnings` |
| says nothing of an unknown number word | `short/an-unknown-word-warns-once-across-redraws` | `warnings` |
| gives assistive technology the short sum beside the full one | `short/a-hidden-amount-stays-out` | `sumTold` |
| gives assistive technology the short sum beside the full one | `short/a-sub-1e-20-value-stays-nonzero` | `sumTold` |
| gives assistive technology the short sum beside the full one | `sum/follows-new-amounts` | `sumTold` |
| gives assistive technology the short sum beside the full one | `sum/short-over-a-tree-with-something-hidden` | `sumTold` |
| gives only mixed unnumbered records the first colour | `colour/mixed-records-use-positional-fallback` | `boxColours` |
| gives only mixed unnumbered records the first colour | `colour/two-bad-series-entries-warn-once-each` | `boxColours` |
| warns again for a bad series entry on redraw | `colour/a-bad-series-entry-warns-once-across-redraws` | `warnings` |
| warns again for a bad series entry on redraw | `colour/two-bad-series-entries-warn-once-each` | `warnings` |
| ignores series | `colour/mixed-records-use-positional-fallback` | `boxColours` |
| ignores series | `colour/a-bad-series-entry-warns-once-across-redraws` | `warnings` |
| ignores series | `colour/its-own-number-before-the-one-above` | `boxColours` `boxSeries` `rowSeries` |
| ignores series | `colour/two-bad-series-entries-warn-once-each` | `boxColours` `warnings` |
| takes zero for the first colour | `colour/a-bad-series-entry-warns-once-across-redraws` | `warnings` |
| takes zero for the first colour | `colour/two-bad-series-entries-warn-once-each` | `warnings` |
| says nothing of a series entry that is no number | `colour/a-bad-series-entry-warns-once-across-redraws` | `warnings` |
| says nothing of a series entry that is no number | `colour/two-bad-series-entries-warn-once-each` | `warnings` |
| warns for every record without a number | `short/an-unknown-word-warns-once-across-redraws` | `warnings` |
| warns for every record without a number | `colour/a-bad-series-entry-warns-once-across-redraws` | `warnings` |
| colours by place though a record has a number | `colour/mixed-records-use-positional-fallback` | `boxColours` |
| colours by place though a record has a number | `colour/its-own-number-before-the-one-above` | `boxColours` |
| colours by place though a record has a number | `colour/two-bad-series-entries-warn-once-each` | `boxColours` |
| gives a record without a number the first colour | `colour/mixed-records-use-positional-fallback` | `boxColours` |
| gives a record without a number the first colour | `colour/two-bad-series-entries-warn-once-each` | `boxColours` |
| hides a sum with something hidden only on an opened level | `sum/something-hidden-on-an-opened-level-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| writes a hidden amount in the unplaced list | `hidden/a-record-that-could-not-be-placed-keeps-its-amount-out` | `unplaced` `leftOutAmounts` `nowhere` `sameWhateverHidden` |
| writes no sum above the map | `short/a-hidden-amount-stays-out` | `sumSeen` `sumTold` |
| writes no sum above the map | `short/a-sub-1e-20-value-stays-nonzero` | `sumSeen` `sumTold` |
| writes no sum above the map | `sum/of-opened-other` | `sumSeen` `sumTold` |
| writes no sum above the map | `sum/something-hidden-on-an-opened-level-keeps-it-in-sight` | `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` |
| writes no sum above the map | `hidden/said-in-the-other-way` | `sumSeen` `sumSeenSays` |
| writes no sum above the map | `sum/of-opened-other-with-what-the-open-record-has-itself` | `sumSeen` `sumTold` |
| writes no sum above the map | `sum/follows-new-amounts` | `sumSeenBefore` `sumSeen` `sumTold` `sumInTable` |
| writes no sum above the map | `sum/something-missing-and-something-hidden` | `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` |
| writes no sum above the map | `sum/short-over-a-tree-with-something-hidden` | `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` `sumInTable` |
| keeps the sum of the whole on an opened level | `sum/something-hidden-on-an-opened-level-keeps-it-in-sight` | `sumSeen` `sumTold` |
| hides the sum from assistive technology too | `sum/something-hidden-on-an-opened-level-keeps-it-in-sight` | `sumTold` `sumToldSays` |
| hides the sum that lacks something too | `sum/something-hidden-on-an-opened-level-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| keeps the sum in sight only where something is missing | `sum/something-hidden-on-an-opened-level-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| keeps the words of an incomplete sum without its number | `sum/something-hidden-on-an-opened-level-keeps-it-in-sight` | `sumSeen` |
| keeps the number of an incomplete sum without its words | `sum/something-hidden-on-an-opened-level-keeps-it-in-sight` | `sumSeenSays` |
| hides an incomplete sum on an opened level | `sum/something-hidden-on-an-opened-level-keeps-it-in-sight` | `sumSeen` `sumSeenSays` |
| hides only what is given the reason hidden | `hidden/said-in-the-other-way` | `boxes` `areas` `aside` `sumSeen` `sumSeenSays` `nowhere` `sameWhateverHidden` |
| gives a hidden amount in the text on hover and focus beside short numbers only | `short/the-text-on-hover-gives-no-hidden-number` | `nowhere` `sameWhateverHidden` |
| gives a hidden amount in the text on hover and focus beside short numbers only | `short/the-text-on-focus-gives-no-hidden-number` | `nowhere` `sameWhateverHidden` |
| counts all that is below the open record again in opened other | `sum/of-opened-other-with-what-the-open-record-has-itself` | `sumSeen` `sumTold` |
| keeps the sum that it had when only the lists change | `sum/follows-new-amounts` | `sumSeen` `sumTold` `sumInTable` |
| says only at least where something is hidden too | `sum/something-missing-and-something-hidden` | `hiddenSaid` `sumSeenSays` `sumToldSays` |
| warns of one bad series entry only | `colour/two-bad-series-entries-warn-once-each` | `warnings` |
| takes the number above before its own | `colour/its-own-number-before-the-one-above` | `boxColours` `boxSeries` `rowSeries` |
| writes a tiny sum in its table as zero | `short/a-sub-1e-20-value-stays-nonzero` | `sumInTableIfAny` |
| puts no sum in its table where it is out of sight | `sum/short-and-incomplete-stays-in-sight` | `sumInTable` |
| leaves the number off beside something unassigned | `colour/other-and-the-unassigned-stay-neutral` | `boxSeries` |
| counts the number of something unassigned from one | `colour/other-and-the-unassigned-stay-neutral` | `boxSeries` |
| numbers something unassigned by its place | `colour/other-and-the-unassigned-stay-neutral` | `boxSeries` |
| gives an open box no box for itself | `sum/of-opened-other-with-the-open-record-partly-known` | `boxes` `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` |
| says no sum is partial | `short/the-amount-of-other-is-short` | `atLeast` |
| says no sum is partial | `short/the-amount-of-other-is-cut-down-when-partly-known` | `atLeast` `otherSaysAtLeast` |
| says no sum is partial | `sum/of-opened-other-with-the-open-record-partly-known` | `sumSeenSays` `sumToldSays` |
| ignores coverage | `short/the-amount-of-other-is-short` | `atLeast` |
| ignores coverage | `short/the-amount-of-other-is-cut-down-when-partly-known` | `atLeast` `otherSaysAtLeast` `otherAmountIfAny` |
| ignores coverage | `sum/of-opened-other-with-the-open-record-partly-known` | `sumSeenSays` `sumToldSays` |
| keeps the order given | `sum/of-opened-other-with-the-open-record-partly-known` | `boxes` `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` |
| ignores max-boxes | `short/the-amount-of-other-is-short` | `boxes` `otherSays` `otherSaysAtLeast` `otherAmountIfAny` |
| ignores max-boxes | `short/the-amount-of-other-is-cut-down-when-partly-known` | `boxes` `otherSays` `otherSaysAtLeast` `otherAmountIfAny` |
| ignores max-boxes | `sum/of-opened-other-with-the-open-record-partly-known` | `boxes` `sumSeen` `sumTold` |
| says how many are in other and not how much | `short/the-amount-of-other-is-short` | `otherSays` |
| says how many are in other and not how much | `short/the-amount-of-other-is-cut-down-when-partly-known` | `otherSays` |
| does not open other | `sum/of-opened-other-with-the-open-record-partly-known` | `boxes` `sumSeen` `sumTold` |
| does not open by a press | `sum/of-opened-other-with-the-open-record-partly-known` | `boxes` `sumSeen` `sumTold` |
| keeps the total of the level when other is opened | `sum/of-opened-other-with-the-open-record-partly-known` | `sumSeen` `sumTold` |
| counts all that is below the open record again in opened other | `sum/of-opened-other-with-the-open-record-partly-known` | `sumSeen` `sumTold` |
| says no at least in opened other for what the open record itself lacks | `sum/of-opened-other-with-the-open-record-partly-known` | `sumSeenSays` `sumToldSays` |
| ignores number | `short/the-amount-of-other-is-short` | `otherAmountIfAny` |
| ignores number | `short/the-amount-of-other-is-cut-down-when-partly-known` | `otherAmountIfAny` |
| writes the boxes in full and only the sum short | `short/the-amount-of-other-is-short` | `otherAmountIfAny` |
| writes the boxes in full and only the sum short | `short/the-amount-of-other-is-cut-down-when-partly-known` | `otherAmountIfAny` |
| rounds to two figures | `short/the-amount-of-other-is-cut-down-when-partly-known` | `otherAmountIfAny` |
| rounds up beside at least | `short/the-amount-of-other-is-cut-down-when-partly-known` | `otherAmountIfAny` |
| cuts every short number down | `short/the-amount-of-other-is-short` | `otherAmountIfAny` |
| writes the amount of the box for others in full | `short/the-amount-of-other-is-short` | `otherAmountIfAny` |
| writes the amount of the box for others in full | `short/the-amount-of-other-is-cut-down-when-partly-known` | `otherAmountIfAny` |
| rounds up in the box for others beside at least | `short/the-amount-of-other-is-cut-down-when-partly-known` | `otherAmountIfAny` |
| cuts the amount of the box for others down where only another box lacks something | `short/the-amount-of-other-is-short` | `otherAmountIfAny` |
| writes no sum above the map | `sum/of-opened-other-with-the-open-record-partly-known` | `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` |
| says nothing above of what is hidden | `hidden/an-amount-that-is-hidden-later` | `sumSeenSays` `sumToldSays` |
| counts the hidden amount in the sums | `hidden/an-amount-that-is-hidden-later` | `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `hidden/an-amount-that-is-hidden-later` | `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `hidden/an-amount-that-is-hidden-later` | `nowhere` `sameWhateverHidden` |
| keeps the order given | `hidden/an-amount-that-is-hidden-later` | `boxesBefore` |
| keeps the sum that it had when only the lists change | `hidden/an-amount-that-is-hidden-later` | `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` `nowhere` |
| writes short numbers unasked | `hidden/an-amount-that-is-hidden-later` | `sumSeenBefore` `sumSeen` |
| writes no sum above the map | `hidden/an-amount-that-is-hidden-later` | `sumSeenBefore` `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` |
| keeps hidden only what was hidden when first drawn | `hidden/an-amount-that-is-hidden-later` | `boxes` `aside` `amounts` `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` `nowhere` `sameWhateverHidden` |
| shows only what a box has itself | `amounts/the-open-box-says-its-partial-count` | `boxes` |
| gives an open box no box for itself | `amounts/the-open-box-says-its-partial-count` | `boxes` `atLeast` `covered` |
| counts nothing itself as a gap | `amounts/the-open-box-says-its-partial-count` | `atLeast` |
| says no sum is partial | `amounts/the-open-box-says-its-partial-count` | `atLeast` |
| ignores coverage | `amounts/the-open-box-says-its-partial-count` | `atLeast` `covered` |
| keeps the order given | `amounts/the-open-box-says-its-partial-count` | `boxes` |
| leaves the partial count off what an open record has itself | `amounts/the-open-box-says-its-partial-count` | `covered` |
| counts the hidden amount in the sums | `links/a-record-hidden-in-the-other-way-gives-no-link` | `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `links/a-record-hidden-in-the-other-way-gives-no-link` | `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `links/a-record-hidden-in-the-other-way-gives-no-link` | `nowhere` `sameWhateverHidden` |
| makes no link in the row | `links/a-record-hidden-in-the-other-way-gives-no-link` | `linkTargets` |
| makes no link of a box | `links/a-record-hidden-in-the-other-way-gives-no-link` | `boxLinks` |
| gives a linked box to the keyboard only | `links/a-record-hidden-in-the-other-way-gives-no-link` | `boxLinks` |
| sends the press on a link elsewhere | `links/a-record-hidden-in-the-other-way-gives-no-link` | `linkTargets` |
| stops the press on a link | `links/a-record-hidden-in-the-other-way-gives-no-link` | `linkTargets` |
| gives away the link of a hidden record | `links/a-record-hidden-in-the-other-way-gives-no-link` | `nowhere` `linkTargets` |
| hides only what is given the reason hidden | `links/a-record-hidden-in-the-other-way-gives-no-link` | `aside` `nowhere` `boxLinks` `linkTargets` `sameWhateverHidden` |
| gives away the link of a record hidden in the other way | `links/a-record-hidden-in-the-other-way-gives-no-link` | `nowhere` `linkTargets` |
| says at least on the box for others where only another box lacks something | `short/the-amount-of-other-is-short` | `otherSaysAtLeast` |
| leaves at least off the box for others | `short/the-amount-of-other-is-cut-down-when-partly-known` | `otherSaysAtLeast` |
| shows only what a box has itself | `short/what-is-missing-below-cuts-the-box-down` | `atLeast` `boxAmounts` `sumSeen` `sumSeenSays` |
| says no sum is partial | `short/what-is-missing-below-cuts-the-box-down` | `atLeast` `sumSeenSays` |
| leaves the amount out though everything fits | `short/what-is-missing-below-cuts-the-box-down` | `boxAmounts` |
| ignores number | `short/what-is-missing-below-cuts-the-box-down` | `boxAmounts` `sumSeen` |
| writes the boxes in full and only the sum short | `short/what-is-missing-below-cuts-the-box-down` | `boxAmounts` |
| writes the sum in full and only the boxes short | `short/what-is-missing-below-cuts-the-box-down` | `sumSeen` |
| rounds to two figures | `short/what-is-missing-below-cuts-the-box-down` | `boxAmounts` `sumSeen` |
| rounds up beside at least | `short/what-is-missing-below-cuts-the-box-down` | `boxAmounts` `sumSeen` |
| writes no sum above the map | `short/what-is-missing-below-cuts-the-box-down` | `sumSeen` `sumSeenSays` |
| rounds up in a box that lacks something only below it | `short/what-is-missing-below-cuts-the-box-down` | `boxAmounts` |
| shows only what a box has itself | `short/what-is-missing-below-cuts-the-box-for-others-down` | `atLeast` `otherSaysAtLeast` `otherAmountIfAny` |
| says no sum is partial | `short/what-is-missing-below-cuts-the-box-for-others-down` | `atLeast` `otherSaysAtLeast` |
| ignores max-boxes | `short/what-is-missing-below-cuts-the-box-for-others-down` | `boxes` `otherSays` `otherSaysAtLeast` `otherAmountIfAny` |
| says how many are in other and not how much | `short/what-is-missing-below-cuts-the-box-for-others-down` | `otherSays` |
| ignores number | `short/what-is-missing-below-cuts-the-box-for-others-down` | `otherAmountIfAny` |
| writes the boxes in full and only the sum short | `short/what-is-missing-below-cuts-the-box-for-others-down` | `otherAmountIfAny` |
| rounds to two figures | `short/what-is-missing-below-cuts-the-box-for-others-down` | `otherAmountIfAny` |
| rounds up beside at least | `short/what-is-missing-below-cuts-the-box-for-others-down` | `otherAmountIfAny` |
| writes the amount of the box for others in full | `short/what-is-missing-below-cuts-the-box-for-others-down` | `otherAmountIfAny` |
| rounds up in the box for others beside at least | `short/what-is-missing-below-cuts-the-box-for-others-down` | `otherAmountIfAny` |
| leaves at least off the box for others | `short/what-is-missing-below-cuts-the-box-for-others-down` | `otherSaysAtLeast` |
| rounds up in a box that lacks something only below it | `short/what-is-missing-below-cuts-the-box-for-others-down` | `otherAmountIfAny` |
| leaves data-series off the rows | `colour/above-six-begins-again` | `rowSeries` |
| begins data-series again above six in the rows only | `colour/above-six-begins-again` | `rowSeries` |
| does not warn the developer | `colour/one-bad-value-on-two-records-warns-for-each` | `warnings` |
| gives only mixed unnumbered records the first colour | `colour/one-bad-value-on-two-records-warns-for-each` | `boxColours` |
| warns again for a bad series entry on redraw | `colour/one-bad-value-on-two-records-warns-for-each` | `warnings` |
| warns of one bad series entry only | `colour/one-bad-value-on-two-records-warns-for-each` | `warnings` |
| ignores series | `colour/one-bad-value-on-two-records-warns-for-each` | `boxColours` `warnings` |
| takes zero for the first colour | `colour/one-bad-value-on-two-records-warns-for-each` | `boxColours` `warnings` |
| says nothing of a series entry that is no number | `colour/one-bad-value-on-two-records-warns-for-each` | `warnings` |
| colours by place though a record has a number | `colour/one-bad-value-on-two-records-warns-for-each` | `boxColours` |
| gives a record without a number the first colour | `colour/one-bad-value-on-two-records-warns-for-each` | `boxColours` |
| warns once for each value that is no number | `colour/one-bad-value-on-two-records-warns-for-each` | `warnings` |
| shows only what a box has itself | `sum/of-opened-other-leaves-out-what-is-missing-outside-it` | `sumSeenSaysBefore` |
| says no sum is partial | `sum/of-opened-other-leaves-out-what-is-missing-outside-it` | `sumSeenSaysBefore` |
| ignores coverage | `sum/of-opened-other-leaves-out-what-is-missing-outside-it` | `sumSeenSaysBefore` |
| ignores max-boxes | `sum/of-opened-other-leaves-out-what-is-missing-outside-it` | `boxes` `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` |
| does not open other | `sum/of-opened-other-leaves-out-what-is-missing-outside-it` | `boxes` `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` |
| does not open by a press | `sum/of-opened-other-leaves-out-what-is-missing-outside-it` | `boxes` `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` |
| keeps the total of the level when other is opened | `sum/of-opened-other-leaves-out-what-is-missing-outside-it` | `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` |
| writes no sum above the map | `sum/of-opened-other-leaves-out-what-is-missing-outside-it` | `sumSeenSaysBefore` `sumSeen` `sumTold` |
| keeps at least of the level in opened other | `sum/of-opened-other-leaves-out-what-is-missing-outside-it` | `sumSeenSays` `sumToldSays` |
| shows only what a box has itself | `sum/of-opened-other-with-something-missing-stays-in-sight` | `sumSeenSaysBefore` |
| says no sum is partial | `sum/of-opened-other-with-something-missing-stays-in-sight` | `sumSeenSaysBefore` `sumSeenSays` `sumToldSays` |
| ignores coverage | `sum/of-opened-other-with-something-missing-stays-in-sight` | `sumSeenSaysBefore` `sumSeen` `sumSeenSays` `sumToldSays` |
| ignores max-boxes | `sum/of-opened-other-with-something-missing-stays-in-sight` | `boxes` `sumSeen` `sumTold` |
| does not open other | `sum/of-opened-other-with-something-missing-stays-in-sight` | `boxes` `sumSeen` `sumTold` |
| does not open by a press | `sum/of-opened-other-with-something-missing-stays-in-sight` | `boxes` `sumSeen` `sumTold` |
| keeps the total of the level when other is opened | `sum/of-opened-other-with-something-missing-stays-in-sight` | `sumSeen` `sumTold` |
| writes no sum above the map | `sum/of-opened-other-with-something-missing-stays-in-sight` | `sumSeenSaysBefore` `sumSeen` `sumSeenSays` `sumTold` `sumToldSays` |
| hides the sum from assistive technology too | `sum/of-opened-other-with-something-missing-stays-in-sight` | `sumTold` `sumToldSays` |
| hides the sum that lacks something too | `sum/of-opened-other-with-something-missing-stays-in-sight` | `sumSeenSaysBefore` `sumSeen` `sumSeenSays` |
| keeps the sum in sight only where something is hidden | `sum/of-opened-other-with-something-missing-stays-in-sight` | `sumSeenSaysBefore` `sumSeen` `sumSeenSays` |
| keeps the words of an incomplete sum without its number | `sum/of-opened-other-with-something-missing-stays-in-sight` | `sumSeen` |
| keeps the number of an incomplete sum without its words | `sum/of-opened-other-with-something-missing-stays-in-sight` | `sumSeenSaysBefore` `sumSeenSays` |
| hides an incomplete sum on an opened level | `sum/of-opened-other-with-something-missing-stays-in-sight` | `sumSeenSaysBefore` `sumSeen` `sumSeenSays` |
| hides the sum in opened other where it is out of sight | `sum/of-opened-other-with-something-missing-stays-in-sight` | `sumSeen` `sumSeenSays` |
| says nothing hidden to assistive technology beside short numbers | `sum/short-over-a-tree-with-something-hidden` | `sumToldSays` |
| counts the hidden amount in the sums | `hidden/a-link-goes-with-an-amount-hidden-later` | `sameWhateverHidden` |
| shares the level as if the hidden amount counted | `hidden/a-link-goes-with-an-amount-hidden-later` | `sameWhateverHidden` |
| keeps a hidden number in a tooltip | `hidden/a-link-goes-with-an-amount-hidden-later` | `nowhere` `sameWhateverHidden` |
| spreads the unassigned over the others | `colour/other-and-the-unassigned-stay-neutral` | `boxes` `boxColours` `boxSeries` `rowSeries` |
| makes no link in the row | `hidden/a-link-goes-with-an-amount-hidden-later` | `linkTargetsBefore` `linkTargets` |
| sends the press on a link elsewhere | `hidden/a-link-goes-with-an-amount-hidden-later` | `linkTargets` |
| stops the press on a link | `hidden/a-link-goes-with-an-amount-hidden-later` | `linkTargets` |
| gives away the link of a hidden record | `hidden/a-link-goes-with-an-amount-hidden-later` | `linkTargets` `nowhere` |
| ignores series | `colour/other-and-the-unassigned-stay-neutral` | `boxColours` `boxSeries` `rowSeries` |
| counts data-series from one | `colour/other-and-the-unassigned-stay-neutral` | `boxSeries` `rowSeries` |
| colours the unassigned by its number | `colour/other-and-the-unassigned-stay-neutral` | `boxColours` |
| leaves data-series off the rows | `colour/other-and-the-unassigned-stay-neutral` | `rowSeries` |
| keeps hidden only what was hidden when first drawn | `hidden/a-link-goes-with-an-amount-hidden-later` | `linkTargets` `aside` `nowhere` `sameWhateverHidden` |
| keeps the link of an amount that is hidden later | `hidden/a-link-goes-with-an-amount-hidden-later` | `linkTargets` `nowhere` |

The case names are short for `record-treemap/<name>`.

## Not graded

Whether the part's own words (for itself, for what belongs to nothing, for nothing to show, for "at least" and for what
is hidden) mean the right thing: a person reads them. Each rule below says what has no case.

Where the rules leave a choice, no case asks: which `data-series` a box without a number has among
boxes that have one; whether the amount in the box for several records is drawn; and whether a part also puts the sum in
its table where the sum above the map is not drawn short, or is out of sight.

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags and the other steps and keys to what they say above. A
runner drives each case of the suite and judges it. A JavaScript implementation imports `recordTreemapSuite` from
`@webeverything/conformance-vectors`. Areas, widths, looks, focus, movement and redraws need a real browser; elsewhere
report those cases as incomplete.

## Rules and cases

| Rule | Cases | Not graded |
|---|---|---|
| RM-1 | `amounts/a-box-shows-its-own-and-all-below`, `amounts/an-open-box-shows-itself`, `amounts/nothing-itself-is-no-gap`, `amounts/the-open-box-says-what-it-lacks` | |
| RM-2 | `areas/*`, `short/the-amount-of-other-is-short`, `short/the-amount-of-other-is-cut-down-when-partly-known`, `short/what-is-missing-below-cuts-the-box-for-others-down` | where "too small to be seen or pressed" begins; the order of equal amounts; the focus and the trail while the box for several records is open |
| RM-3 | `amounts/*`, `hidden/*`, `unassigned/the-share-beside-the-map-leaves-out-what-is-hidden`, `short/what-is-missing-below-cuts-the-box-down`, `short/what-is-missing-below-cuts-the-box-for-others-down` | the words for a number below zero; how the words beside the map stop after five names; a partial count beside a sum with something hidden |
| RM-4 | `unassigned/*` | that the box looks neutral, beyond unlike the others; the part's own words for it |
| RM-5 | `wrong/*` | what stands below a record that could not be placed |
| RM-6 | `open/*`, `back/*`, `links/*` | the box for what an open record has itself, when that record has a link |
| RM-7 | `open/*`, `back/*`, `redraw/new-amounts-keep-level-and-focus` | which row has the focus after a step in the rows; the focus and the event when the open box goes away |
| RM-8 | `rows/*`, `open/a-press-in-a-row`, `open/enter-in-a-row`, `open/a-blank-in-a-row`, `table/*` | where the rows stand; what the page owes with `table-hidden`, which is asked of the page; where a sum is then said to be partial or to leave out something hidden; the focus when the table is left out while it has the focus |
| RM-9 | `words/*`, `look/edges-are-seen-without-colour`, `short/room-for-the-name-alone`, `short/no-room-even-for-the-short-form`, `colour/neighbours-of-one-colour-have-an-edge` | that colour means nothing; the words of the box for several records; a box that the keyboard does not stop on has no focus to show it on; how the text shown on hover or focus is put away |
| RM-10 | `redraw/new-amounts-keep-level-and-focus`, `room/*` | how far the height grows where the room is short; how the boxes stand from 480 on, beyond that they are not all one below the other; focus and level when only the room changes |
| RM-11 | `empty/*` | the part's own words |
| RM-12 | `colour/*` | that a chart on the page gives the same numbers, which is asked of the page; the number of the box for what an open record has itself apart from its record's |
| RM-13 | `sum/*`, `short/boxes-and-sum-are-short` | that the page then shows the sum, which is asked of the page; the sum of a level with nothing to draw; in opened "other", an amount that the open record itself hides or does not know, and one that it knows partly while its box is not among those shown |
| RV-1 | `amounts/a-leaf-without-an-amount-and-a-zero`, `hidden/*`, `unassigned/the-share-beside-the-map-leaves-out-what-is-hidden` | |
| RV-2 | `links/the-link-of-a-hidden-record-is-given-nowhere`, `links/a-hidden-record-that-opens-gives-no-link`, `links/a-record-hidden-in-the-other-way-gives-no-link`, `links/an-amount-that-is-not-known-keeps-the-link` | |
| RV-3 | `amounts/unreadable-has-no-area`, `hidden/one-of-several-entries-says-so` | |
| RV-4 | `amounts/coverage-says-at-least`, `amounts/the-open-box-says-its-partial-count`, `hidden/a-hidden-amount-shows-no-partial-count` | the partial count of a sum that shows the rest beside something hidden |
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
| RV-19 | `short/*`, `sum/short-and-out-of-sight`, `sum/short-and-incomplete-stays-in-sight`, `sum/short-over-a-tree-with-something-hidden` | that the page gives the full sum where the part leaves out its table; a number that the part writes in words beside the drawing other than the list of records not placed |
| RS-1 | `pieces/carry-their-names` | the pieces that no case asks for |
| PP-3 | | asked of the page that styles the part |
| PP-4 | `rows/a-tiny-box-is-opened-from-its-row`, `rows/the-way-in-from-a-row-is-large-enough` | the size of the other controls |
| PP-5 | | colours and contrast, which need the page's theme |
