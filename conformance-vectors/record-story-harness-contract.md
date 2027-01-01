# Record Story: how to grade an implementation

Suite: `record-story.vectors.ts`, rules RO-1 to RO-10 of the Record Story page. It grades a list of entries that have a
time. A case asks only for what a reader or a page can observe, and for the `data-piece` names that the pages give. It
never asks for class names or a markup shape.

## Words

The **part** is one story. An **entry** is one row of it (`we-record-row`), known by its `id`, which is only how a case
and a driver name it. **Told** means given to assistive technology. **Seen** means visible to a reader.

## Steps

- `render`: build the story with its `attributes` and, in the order of `rows`, one row for each, with its `attributes`
  (attribute name to text) and `properties`, all set before the part is connected, and wait until it is drawn. The
  page's language is `en`. `width` is the width of the window and of the part in CSS pixels. `readerZone` is the time
  zone of the reader's device. Add no styles of your own.
- `read`: note now, for `readings`, the keys named in `of`.
- `set`: set these `attributes` on the story (`null` takes one away) and these `properties` on the rows named in `rows`,
  in one turn of the script. After a hidden entry read in that same turn, without waiting; after anything else wait until
  it is drawn.
- `wait`: move the device's clock on by `seconds`, then wait until the part is drawn.
- `focus`: make the page long enough, above and below the part, to scroll in both directions; scroll the entry `row` to
  the middle of the window; then move the focus to the link of its title.
- `add`: the page adds these rows after the last one (`at` is `end`) or before the first (`at` is `start`), all in one
  turn of the script, and waits until they are drawn. Where the step has `attributes`, the page sets them on the story
  in that same turn (`null` takes one away). Where it has `focus`, the page then, still in that turn, makes that row
  able to take the focus and moves the focus to it, as RL-9 of the Record List asks of it.

A step that a driver cannot take makes the case incomplete.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`. Lists of entries are their `id`, in the order in which they stand. An entry with nothing to report
is left out of a key that is a table by `id` or a list of `id`s, except where the table below says otherwise. Prove the
driver first: for each key, one sample that breaks that key MUST fail.

A day is written `year-month-day` (`2026-03-02`) and a time of day `hour:minute` on a clock of 24 hours (`16:00`). The
driver reads them out of the words the part wrote, in whatever form the words have.

| Key | The driver returns |
|---|---|
| `lists` | the lists told, in order; for each list its items in order, each the `id` of the entry that it is, or `other` for an item that is no entry. No list: an empty list |
| `listNames` | the accessible name of each of those lists, in order; a name that is a day is returned as that day |
| `ordered` | whether every one of those lists is told as ordered |
| `groupName` | the accessible name of the group that holds the lists; `null`: no such group |
| `headings` | each day heading, in order: its `day` and its heading `level` |
| `when` | for every entry, by `id`: what the words of its time say. The day and time of day that they name, with a space between; only the one that they name; an empty text when they name neither and say nothing about the time; or `hidden`, `unknown`, `none` or `unreadable` when they say that the time is hidden, not known, that there is no value, or that it cannot be read |
| `machine` | by `id`, what the machine-readable form of the time of `at` gives (on the web the `datetime` of a `time` element): the moment as UTC (`2026-03-02T07:00Z`), or a date alone as that date |
| `timeFirst` | the entries whose time words come before all other words of the entry, the words of a gap apart |
| `took` | by `id`, the number of seconds that the words about how long the entry took say |
| `ends` | by `id`, `hidden` or `unreadable` where words about the end of the entry say that it is so |
| `goesOn` | the entries that say that they still go on |
| `changed` | whether any word that is seen or told in the part changed during a `wait` |
| `zoneSaid` | `unknown`: whether the part says that it does not know the name of the zone; `readers`: whether it says that its times are in the reader's zone |
| `nowhere` | the expected texts that stand nowhere in what the part drew: not in a word that is seen or told, not in a name or a tooltip, not in an attribute that the part wrote. What the page itself set is not looked at; what assistive technology is told, as a name, a description or an announcement, counts as words |
| `gaps` | each stretch without an entry that is said, in the order shown: `before`, the entry that comes next after the words, and `seconds`, the length said (`unknown` when the words give none). Only words that say a stretch without an entry count, whatever they are |
| `gapsToldFirst` | the entries whose first words told are those of a gap |
| `gapsBetween` | the entries whose gap words are seen between them and the entry before them in the story, also where that one stands in the list of another day |
| `cuts` | each statement that entries are left out, from top to bottom: `place`, `above` all entries or `below` them; `end`, whether it speaks of `older` or `newer` entries; `count`, the number it says, or `unknown` |
| `who` | by `id`, the name said as whose entry it is, or `hidden` when the part says that the name is hidden |
| `whoBeforeTitle` | the entries where that stands before the title |
| `states` | by `id`, the state word that is both seen and told |
| `tonesMarked` | by `id`, the tone word that the entry carries as a name for styling (`data-tone`); an entry that carries none has no member |
| `toneSaid` | by `id`, the tone when assistive technology gets words of the part that say it with that entry, as a name, a description or an announcement (the tone word, or the implementation's wording for it); an entry without such words has no member, and one whose state word says its state needs none: where the words say that entry's own tone all the same, it is left out of the answer, since RV-5 does not forbid it; another tone said with it stays in the answer |
| `looksToned` | the `id`s of the entries of which what a sighted reader gets differs from what a second build of the case gives, in which no entry is given a tone: in colour, shape, pattern, outline or a word |
| `textInOrder` | the expected texts that the seen text of the part contains in this order (stop at the first that it does not) |
| `text` | the expected texts that the seen text contains |
| `noText` | the expected texts that it does not contain |
| `tabStops` | the names of what the keyboard stops on in the part, in order |
| `saysRefused` | the entries that say that a link is not allowed |
| `hiddenTitles` | the entries that say in the place of the title that it is hidden |
| `warned` | whether the developer was given a warning about this part |
| `emptySaid` | what says that there is no entry: the words of `empty` when they are seen, `own` for other words that say that nothing is recorded, `null` when nothing says so |
| `focused` | the entry whose title link has the focus; `null`: none |
| `entryFocused` | the entry that has the focus itself, not on its title link or anything else in it; `null`: none |
| `placeKept` | whether the entry that was given the focus is, after the last step, within one CSS pixel of where it was in the window |
| `announced` | what was announced to assistive technology after the part was first drawn, each announcement listed, in order, equal ones too |
| `pieces` | for each of `day`, `gap` and `time`, how many things the page can reach by that name |
| `timeAbove` | the entries whose time stands above the line of the title |
| `sideScroll` | whether the part or the page needs sideways scrolling |
| `cutOff` | whether any word of the part is cut off |
| `noElement` | of the expected element names, those of which the part has no element made from a text that the page gave as words (`label`, `empty`, a row's `title` or `who`) |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

`timeFirst`, `gapsBetween`, `placeKept`, `timeAbove`, `sideScroll`, `cutOff`, `cuts` and `noElement` need a real browser or a screen.
`machine` and `pieces` need a way for a page to reach those things; on the web they are as said above (PP-6). A case with
a key that a driver cannot read is reported as incomplete, with the name of each such key, and never as passed. Nothing
that a rule forbids is left out of grading for that reason.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line, and no others, in the case of
that line, and MUST pass every case for which it has no line.
The case names are short for `record-story/entries/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| gives the list no name | `a-named-ordered-list` | `listNames` |
| gives the list no name | `two-days-stand-under-their-headings` | `groupName` |
| gives the list no name | `one-day-has-no-heading` | `listNames` |
| gives the list no name | `days-off-takes-the-headings-away` | `listNames` |
| gives the list no name | `words-with-markup-in-them-stay-words` | `listNames` |
| draws no list | `a-named-ordered-list` | `lists` `listNames` |
| draws no list | `a-missing-label-is-warned` | `lists` |
| draws no list | `a-time-without-an-offset-is-unreadable` | `lists` |
| draws no list | `a-missing-time-keeps-its-place` | `lists` |
| draws no list | `an-unknown-time-says-why` | `lists` |
| draws no list | `a-hidden-time-is-given-away-nowhere` | `lists` |
| draws no list | `an-unreadable-time-keeps-its-place` | `lists` |
| draws no list | `oldest-first-when-no-order-is-given` | `lists` |
| draws no list | `newest-first-as-the-page-gives-it` | `lists` |
| draws no list | `an-entry-against-the-order-stays` | `lists` |
| draws no list | `two-entries-at-one-time` | `lists` |
| draws no list | `two-days-stand-under-their-headings` | `lists` `listNames` |
| draws no list | `one-day-has-no-heading` | `lists` `listNames` |
| draws no list | `days-off-takes-the-headings-away` | `lists` `listNames` |
| draws no list | `midnight-of-the-parts-zone-divides-the-days` | `lists` |
| draws no list | `an-entry-without-a-time-stays-under-the-day-before-it` | `lists` |
| draws no list | `a-date-alone-under-its-day` | `lists` |
| draws no list | `days-newest-first` | `lists` |
| draws no list | `a-stretch-of-exactly-gap-over-is-not-said` | `lists` |
| draws no list | `a-gap-over-a-change-of-day` | `lists` |
| draws no list | `earlier-entries-left-out` | `lists` |
| draws no list | `newer-entries-left-out` | `lists` |
| draws no list | `both-ends-left-out-newest-first` | `lists` |
| draws no list | `entries-added-keep-the-focus-and-the-place` | `lists` |
| draws no list | `entries-added-above-the-focus` | `lists` |
| draws no list | `a-first-entry-without-a-readable-time-stands-under-the-first-day` | `lists` |
| draws no list | `words-with-markup-in-them-stay-words` | `listNames` |
| draws a list that is not ordered | `a-named-ordered-list` | `ordered` |
| draws a list that is not ordered | `two-days-stand-under-their-headings` | `ordered` |
| does not warn without a label | `a-missing-label-is-warned` | `warned` |
| warns about every part | `a-named-ordered-list` | `warned` |
| warns about every part | `a-missing-time-keeps-its-place` | `warned` |
| warns about every part | `oldest-first-when-no-order-is-given` | `warned` |
| warns about every part | `newest-first-as-the-page-gives-it` | `warned` |
| warns about every part | `two-entries-at-one-time` | `warned` |
| warns about every part | `days-newest-first` | `warned` |
| warns about every part | `without-gap-over-no-gap-is-said` | `warned` |
| warns about every part | `an-unreadable-gap-over-counts-as-not-given` | `readings` |
| drops the note | `a-row-reads-as-in-a-list` | `textInOrder` |
| drops the extra note lines | `a-row-reads-as-in-a-list` | `textInOrder` |
| leaves out the state word | `a-row-reads-as-in-a-list` | `textInOrder` |
| leaves out the state word | `the-state-is-said-in-a-word` | `states` |
| drops the link of the title | `a-row-reads-as-in-a-list` | `tabStops` |
| drops the action | `a-row-reads-as-in-a-list` | `textInOrder` `tabStops` |
| drops the action | `a-hidden-title-is-given-away-nowhere` | `text` |
| links a refused link | `a-refused-link-and-a-hidden-title-as-in-a-list` | `tabStops` `saysRefused` |
| drops the words of a refused link | `a-refused-link-and-a-hidden-title-as-in-a-list` | `text` |
| drops a refused link without a word | `a-refused-link-and-a-hidden-title-as-in-a-list` | `saysRefused` |
| leaves a hidden title blank | `a-refused-link-and-a-hidden-title-as-in-a-list` | `hiddenTitles` |
| leaves a hidden title blank | `hidden-said-by-a-flag-hides-too` | `hiddenTitles` |
| leaves a hidden title blank | `a-hidden-title-is-given-away-nowhere` | `hiddenTitles` |
| shows a hidden title | `a-refused-link-and-a-hidden-title-as-in-a-list` | `noText` `hiddenTitles` |
| shows a hidden title | `hidden-said-by-a-flag-hides-too` | `hiddenTitles` `noText` |
| shows a hidden title | `a-hidden-title-is-given-away-nowhere` | `hiddenTitles` `noText` `nowhere` |
| takes the title's reason for the time | `a-refused-link-and-a-hidden-title-as-in-a-list` | `when` |
| takes the title's reason for the time | `hidden-said-by-a-flag-hides-too` | `when` |
| puts the time after the title | `a-row-reads-as-in-a-list` | `timeFirst` |
| puts the time after the title | `a-time-with-an-offset-is-written-in-the-parts-zone` | `timeFirst` |
| puts the time after the title | `a-stretch-of-exactly-gap-over-is-not-said` | `timeFirst` |
| puts the time after the title | `who-stands-before-the-title-each-time` | `timeFirst` |
| writes the time in the reader's zone | `a-time-with-an-offset-is-written-in-the-parts-zone` | `when` |
| writes the time in the reader's zone | `midnight-of-the-parts-zone-divides-the-days` | `headings` `lists` `when` |
| writes the time as it was given | `a-time-with-an-offset-is-written-in-the-parts-zone` | `when` |
| writes the time as it was given | `an-unknown-zone-is-said` | `when` |
| writes the time as it was given | `until-says-how-long` | `when` |
| does not say that the zone is unknown | `an-unknown-zone-is-said` | `zoneSaid` |
| uses UTC for an unknown zone | `an-unknown-zone-is-said` | `when` `zoneSaid` |
| reads a time without an offset as UTC | `a-time-without-an-offset-is-unreadable` | `when` `machine` |
| reads a date that does not exist as the next one | `a-time-without-an-offset-is-unreadable` | `when` `machine` |
| moves a date alone into the zone | `a-date-alone-stays-a-date` | `when` `machine` |
| writes midnight after a date alone | `a-date-alone-stays-a-date` | `when` |
| writes midnight after a date alone | `a-date-alone-under-its-day` | `when` |
| gives machines no time | `a-time-with-an-offset-is-written-in-the-parts-zone` | `machine` |
| gives machines no time | `a-time-without-an-offset-is-unreadable` | `machine` |
| gives machines no time | `a-date-alone-stays-a-date` | `machine` |
| gives machines no time | `a-hidden-time-is-given-away-nowhere` | `machine` |
| gives machines no time | `a-time-hidden-later-is-taken-away` | `machine` |
| gives machines no time | `a-date-alone-under-its-day` | `machine` |
| gives machines the words that are seen | `a-time-with-an-offset-is-written-in-the-parts-zone` | `machine` |
| gives machines the words that are seen | `a-time-without-an-offset-is-unreadable` | `machine` |
| gives machines the words that are seen | `a-hidden-time-is-given-away-nowhere` | `machine` |
| gives machines the words that are seen | `a-time-hidden-later-is-taken-away` | `machine` |
| gives machines the words that are seen | `a-date-alone-under-its-day` | `machine` |
| says no length | `until-says-how-long` | `took` |
| says no length | `an-end-and-ongoing-both-given` | `took` |
| says no length | `a-gap-after-an-entry-inside-a-longer-one` | `took` |
| takes the clock times for the length | `until-says-how-long` | `took` |
| takes an early end as it is | `an-end-before-its-start-is-unreadable` | `took` `ends` |
| drops an unreadable end without a word | `an-end-before-its-start-is-unreadable` | `ends` |
| drops an unreadable end without a word | `an-unreadable-time-keeps-its-place` | `ends` |
| drops an unreadable end without a word | `no-gap-after-an-end-that-cannot-be-read` | `ends` |
| does not say that it goes on | `ongoing-says-that-it-goes-on` | `goesOn` |
| does not say that it goes on | `no-gap-after-the-start-of-an-ongoing-entry` | `goesOn` |
| counts an ongoing entry along | `ongoing-says-that-it-goes-on` | `took` `changed` |
| lets ongoing win over an end | `an-end-and-ongoing-both-given` | `took` `goesOn` |
| says that an ended entry goes on | `until-says-how-long` | `goesOn` |
| says that an ended entry goes on | `an-end-and-ongoing-both-given` | `goesOn` |
| gives a length up to an end it cannot read | `an-end-before-its-start-is-unreadable` | `took` |
| gives a length up to an end it cannot read | `an-unreadable-time-keeps-its-place` | `took` |
| writes the time of a hidden end | `a-hidden-end-gives-no-length` | `nowhere` |
| writes the time of a hidden end | `hidden-said-by-a-flag-hides-too` | `nowhere` |
| leaves the place of a missing time blank | `a-missing-time-keeps-its-place` | `when` |
| leaves the place of a missing time blank | `an-entry-without-a-time-stays-under-the-day-before-it` | `when` |
| drops an entry without a time | `a-missing-time-keeps-its-place` | `lists` `when` |
| drops an entry without a time | `an-entry-without-a-time-stays-under-the-day-before-it` | `lists` `when` |
| drops an entry without a time | `no-gap-beside-a-missing-time` | `gaps` |
| drops an entry without a time | `an-end-counts-though-its-start-is-missing` | `gaps` |
| moves an entry without a time to the end | `a-missing-time-keeps-its-place` | `lists` |
| moves an entry without a time to the end | `an-entry-without-a-time-stays-under-the-day-before-it` | `lists` |
| moves an entry without a time to the end | `no-gap-beside-a-missing-time` | `gaps` |
| moves an entry without a time to the end | `an-end-counts-though-its-start-is-missing` | `gaps` |
| calls an unknown time no value | `an-unknown-time-says-why` | `when` |
| calls an unreadable time missing | `a-time-without-an-offset-is-unreadable` | `when` |
| calls an unreadable time missing | `an-unreadable-time-keeps-its-place` | `when` |
| calls an unreadable time missing | `a-first-entry-without-a-readable-time-stands-under-the-first-day` | `when` |
| shows a hidden time | `a-hidden-time-is-given-away-nowhere` | `lists` `when` `machine` `took` `gaps` `headings` `nowhere` |
| shows a hidden time | `a-time-hidden-later-is-taken-away` | `when` `headings` `machine` `nowhere` |
| shows a hidden time | `hidden-said-by-a-flag-hides-too` | `when` `headings` `nowhere` |
| keeps a hidden time for machines | `a-hidden-time-is-given-away-nowhere` | `machine` `nowhere` |
| keeps a hidden time for machines | `a-time-hidden-later-is-taken-away` | `machine` `nowhere` |
| keeps a hidden time for machines | `hidden-said-by-a-flag-hides-too` | `nowhere` |
| keeps a hidden time in an attribute | `a-hidden-time-is-given-away-nowhere` | `nowhere` |
| keeps a hidden time in an attribute | `a-time-hidden-later-is-taken-away` | `nowhere` |
| keeps a hidden time in an attribute | `hidden-said-by-a-flag-hides-too` | `nowhere` |
| says the length beside a hidden time | `a-hidden-time-is-given-away-nowhere` | `took` |
| keeps the day of a hidden time | `a-hidden-time-is-given-away-nowhere` | `lists` `when` `headings` `nowhere` |
| keeps the day of a hidden time | `a-time-hidden-later-is-taken-away` | `when` `headings` `nowhere` |
| keeps the day of a hidden time | `hidden-said-by-a-flag-hides-too` | `when` `headings` `nowhere` |
| measures a gap from a hidden time | `a-hidden-time-is-given-away-nowhere` | `gaps` |
| hides a time only at the next redraw | `a-time-hidden-later-is-taken-away` | `when` `headings` `machine` `nowhere` |
| shows a hidden end | `a-hidden-end-gives-no-length` | `ends` `took` `gaps` |
| shows a hidden end | `hidden-said-by-a-flag-hides-too` | `ends` `took` |
| drops a hidden end without a word | `a-hidden-end-gives-no-length` | `ends` |
| drops a hidden end without a word | `hidden-said-by-a-flag-hides-too` | `ends` |
| reads only the reason of an entry | `hidden-said-by-a-flag-hides-too` | `hiddenTitles` `noText` `when` `ends` `took` `who` `headings` `nowhere` |
| sorts the entries oldest first | `a-time-without-an-offset-is-unreadable` | `lists` |
| sorts the entries oldest first | `a-missing-time-keeps-its-place` | `lists` |
| sorts the entries oldest first | `an-unknown-time-says-why` | `lists` |
| sorts the entries oldest first | `a-hidden-time-is-given-away-nowhere` | `lists` |
| sorts the entries oldest first | `an-unreadable-time-keeps-its-place` | `lists` |
| sorts the entries oldest first | `newest-first-as-the-page-gives-it` | `lists` `warned` |
| sorts the entries oldest first | `an-entry-against-the-order-stays` | `lists` `gaps` `warned` |
| sorts the entries oldest first | `an-entry-without-a-time-stays-under-the-day-before-it` | `lists` |
| sorts the entries oldest first | `days-newest-first` | `headings` `lists` `warned` |
| sorts the entries oldest first | `a-gap-newest-first` | `gaps` `gapsToldFirst` `gapsBetween` |
| sorts the entries oldest first | `no-gap-beside-a-missing-time` | `gaps` |
| sorts the entries oldest first | `no-gap-beside-a-date-alone` | `gaps` |
| sorts the entries oldest first | `both-ends-left-out-newest-first` | `gaps` `lists` |
| sorts the entries oldest first | `entries-added-above-the-focus` | `lists` `headings` |
| sorts the entries oldest first | `an-end-counts-though-its-start-is-missing` | `gaps` |
| turns the entries round for newest first | `newest-first-as-the-page-gives-it` | `lists` `warned` |
| turns the entries round for newest first | `days-newest-first` | `headings` `lists` `warned` |
| turns the entries round for newest first | `a-gap-newest-first` | `gaps` `gapsToldFirst` `gapsBetween` |
| turns the entries round for newest first | `both-ends-left-out-newest-first` | `gaps` `lists` |
| turns the entries round for newest first | `entries-added-above-the-focus` | `lists` `headings` |
| takes newest first when no order is given | `a-named-ordered-list` | `warned` |
| takes newest first when no order is given | `a-missing-time-keeps-its-place` | `warned` |
| takes newest first when no order is given | `oldest-first-when-no-order-is-given` | `warned` |
| takes newest first when no order is given | `an-entry-against-the-order-stays` | `gaps` |
| takes newest first when no order is given | `a-stretch-of-exactly-gap-over-is-not-said` | `gaps` `gapsToldFirst` `gapsBetween` |
| takes newest first when no order is given | `a-stretch-just-over-gap-over-is-said` | `gaps` |
| takes newest first when no order is given | `without-gap-over-no-gap-is-said` | `readings` `warned` |
| takes newest first when no order is given | `an-unreadable-gap-over-counts-as-not-given` | `readings` |
| takes newest first when no order is given | `a-gap-over-a-change-of-day` | `gaps` `gapsToldFirst` `gapsBetween` |
| takes newest first when no order is given | `a-gap-after-an-entry-inside-a-longer-one` | `gaps` |
| takes newest first when no order is given | `no-gap-beside-a-missing-time` | `gaps` |
| takes newest first when no order is given | `no-gap-beside-a-date-alone` | `gaps` |
| takes newest first when no order is given | `no-gap-after-the-start-of-an-ongoing-entry` | `gaps` |
| takes newest first when no order is given | `earlier-entries-left-out` | `cuts` `gaps` |
| takes newest first when no order is given | `newer-entries-left-out` | `cuts` |
| takes newest first when no order is given | `a-count-that-cannot-be-read` | `cuts` |
| takes newest first when no order is given | `a-narrow-window` | `gaps` |
| takes newest first when no order is given | `names-for-styling` | `pieces` |
| takes newest first when no order is given | `no-gap-after-an-end-that-cannot-be-read` | `gaps` |
| takes newest first when no order is given | `no-gap-until-the-day-of-an-end-is-over` | `gaps` |
| takes newest first when no order is given | `an-end-counts-though-its-start-is-missing` | `gaps` |
| moves an entry against the order to its time | `an-entry-against-the-order-stays` | `lists` `gaps` |
| does not warn about an entry against the order | `an-entry-against-the-order-stays` | `warned` |
| says a gap beside an entry against the order | `an-entry-against-the-order-stays` | `gaps` |
| warns about two entries at one time | `two-entries-at-one-time` | `warned` |
| merges two entries at one time | `two-entries-at-one-time` | `lists` `when` |
| draws no day headings | `a-time-hidden-later-is-taken-away` | `readings` |
| draws no day headings | `two-days-stand-under-their-headings` | `headings` `lists` `listNames` `groupName` `when` |
| draws no day headings | `days-off-takes-the-headings-away` | `readings` |
| draws no day headings | `the-level-of-the-day-headings` | `headings` |
| draws no day headings | `midnight-of-the-parts-zone-divides-the-days` | `headings` `lists` `when` |
| draws no day headings | `an-entry-without-a-time-stays-under-the-day-before-it` | `headings` `lists` `when` |
| draws no day headings | `a-date-alone-under-its-day` | `headings` `lists` `when` |
| draws no day headings | `days-newest-first` | `headings` `lists` |
| draws no day headings | `a-gap-over-a-change-of-day` | `lists` |
| draws no day headings | `entries-added-above-the-focus` | `lists` `headings` |
| draws no day headings | `names-for-styling` | `pieces` |
| draws no day headings | `a-first-entry-without-a-readable-time-stands-under-the-first-day` | `headings` `lists` `when` |
| draws a heading for one day | `a-named-ordered-list` | `listNames` `groupName` |
| draws a heading for one day | `a-refused-link-and-a-hidden-title-as-in-a-list` | `when` |
| draws a heading for one day | `a-time-with-an-offset-is-written-in-the-parts-zone` | `when` `headings` |
| draws a heading for one day | `an-unknown-zone-is-said` | `when` |
| draws a heading for one day | `a-time-without-an-offset-is-unreadable` | `when` |
| draws a heading for one day | `a-date-alone-stays-a-date` | `when` |
| draws a heading for one day | `until-says-how-long` | `when` |
| draws a heading for one day | `an-end-before-its-start-is-unreadable` | `when` |
| draws a heading for one day | `a-missing-time-keeps-its-place` | `when` |
| draws a heading for one day | `an-unknown-time-says-why` | `when` |
| draws a heading for one day | `a-hidden-time-is-given-away-nowhere` | `when` `headings` |
| draws a heading for one day | `a-time-hidden-later-is-taken-away` | `when` `headings` |
| draws a heading for one day | `a-hidden-end-gives-no-length` | `when` |
| draws a heading for one day | `an-unreadable-time-keeps-its-place` | `when` |
| draws a heading for one day | `two-entries-at-one-time` | `when` |
| draws a heading for one day | `one-day-has-no-heading` | `headings` `listNames` `groupName` `when` |
| draws a heading for one day | `a-hidden-who-is-said-to-be-hidden` | `when` |
| draws a heading for one day | `hidden-said-by-a-flag-hides-too` | `when` `headings` |
| draws a heading for one day | `words-with-markup-in-them-stay-words` | `listNames` |
| does not know days off | `days-off-takes-the-headings-away` | `headings` `lists` `listNames` `groupName` `when` |
| draws one list under the headings | `two-days-stand-under-their-headings` | `lists` `listNames` |
| draws one list under the headings | `midnight-of-the-parts-zone-divides-the-days` | `lists` |
| draws one list under the headings | `an-entry-without-a-time-stays-under-the-day-before-it` | `lists` |
| draws one list under the headings | `a-date-alone-under-its-day` | `lists` |
| draws one list under the headings | `days-newest-first` | `lists` |
| draws one list under the headings | `a-gap-over-a-change-of-day` | `lists` |
| draws one list under the headings | `entries-added-above-the-focus` | `lists` |
| draws one list under the headings | `a-first-entry-without-a-readable-time-stands-under-the-first-day` | `lists` |
| gives the group of lists no name | `two-days-stand-under-their-headings` | `groupName` |
| names each day list by the label | `two-days-stand-under-their-headings` | `listNames` |
| uses heading level 2 by default | `a-time-hidden-later-is-taken-away` | `readings` |
| uses heading level 2 by default | `two-days-stand-under-their-headings` | `headings` |
| uses heading level 2 by default | `days-off-takes-the-headings-away` | `readings` |
| uses heading level 2 by default | `midnight-of-the-parts-zone-divides-the-days` | `headings` |
| uses heading level 2 by default | `an-entry-without-a-time-stays-under-the-day-before-it` | `headings` |
| uses heading level 2 by default | `a-date-alone-under-its-day` | `headings` |
| uses heading level 2 by default | `days-newest-first` | `headings` |
| uses heading level 2 by default | `entries-added-above-the-focus` | `headings` |
| uses heading level 2 by default | `a-first-entry-without-a-readable-time-stands-under-the-first-day` | `headings` |
| ignores the heading level | `the-level-of-the-day-headings` | `headings` |
| takes the day in the reader's zone | `midnight-of-the-parts-zone-divides-the-days` | `headings` `lists` `when` |
| repeats the date under a heading | `a-time-hidden-later-is-taken-away` | `readings` |
| repeats the date under a heading | `two-days-stand-under-their-headings` | `when` |
| repeats the date under a heading | `midnight-of-the-parts-zone-divides-the-days` | `when` |
| repeats the date under a heading | `an-entry-without-a-time-stays-under-the-day-before-it` | `when` |
| repeats the date under a heading | `a-date-alone-under-its-day` | `when` |
| repeats the date under a heading | `a-first-entry-without-a-readable-time-stands-under-the-first-day` | `when` |
| puts an entry without a time under the next day | `an-entry-without-a-time-stays-under-the-day-before-it` | `lists` |
| writes no date without a heading | `a-refused-link-and-a-hidden-title-as-in-a-list` | `when` |
| writes no date without a heading | `a-time-with-an-offset-is-written-in-the-parts-zone` | `when` |
| writes no date without a heading | `an-unknown-zone-is-said` | `when` |
| writes no date without a heading | `a-time-without-an-offset-is-unreadable` | `when` |
| writes no date without a heading | `until-says-how-long` | `when` |
| writes no date without a heading | `an-end-before-its-start-is-unreadable` | `when` |
| writes no date without a heading | `a-missing-time-keeps-its-place` | `when` |
| writes no date without a heading | `an-unknown-time-says-why` | `when` |
| writes no date without a heading | `a-hidden-time-is-given-away-nowhere` | `when` |
| writes no date without a heading | `a-time-hidden-later-is-taken-away` | `when` |
| writes no date without a heading | `a-hidden-end-gives-no-length` | `when` |
| writes no date without a heading | `an-unreadable-time-keeps-its-place` | `when` |
| writes no date without a heading | `two-entries-at-one-time` | `when` |
| writes no date without a heading | `one-day-has-no-heading` | `when` |
| writes no date without a heading | `days-off-takes-the-headings-away` | `when` |
| writes no date without a heading | `a-hidden-who-is-said-to-be-hidden` | `when` |
| writes no date without a heading | `hidden-said-by-a-flag-hides-too` | `when` |
| says a stretch of exactly gap-over | `a-stretch-of-exactly-gap-over-is-not-said` | `gaps` `gapsToldFirst` `gapsBetween` |
| says a stretch of exactly gap-over | `a-gap-newest-first` | `gaps` `gapsToldFirst` `gapsBetween` |
| wants a stretch a minute longer than gap-over | `a-stretch-just-over-gap-over-is-said` | `gaps` |
| says gaps without gap-over | `without-gap-over-no-gap-is-said` | `gaps` |
| keeps the gap-over that it first read | `without-gap-over-no-gap-is-said` | `gaps` |
| keeps the gap-over that it first read | `an-unreadable-gap-over-counts-as-not-given` | `gaps` `warned` |
| takes an unreadable gap-over for none at all | `an-unreadable-gap-over-counts-as-not-given` | `gaps` |
| does not warn about an unreadable gap-over | `an-unreadable-gap-over-counts-as-not-given` | `warned` |
| says the gap as an entry of its own | `an-entry-against-the-order-stays` | `lists` |
| says the gap as an entry of its own | `a-stretch-of-exactly-gap-over-is-not-said` | `lists` |
| says the gap as an entry of its own | `a-gap-over-a-change-of-day` | `lists` |
| says the gap as an entry of its own | `earlier-entries-left-out` | `lists` |
| says the gap as an entry of its own | `both-ends-left-out-newest-first` | `lists` |
| says the gap after the entry | `a-stretch-of-exactly-gap-over-is-not-said` | `gapsToldFirst` `gapsBetween` |
| says the gap after the entry | `a-gap-over-a-change-of-day` | `gapsToldFirst` `gapsBetween` |
| says the gap after the entry | `a-gap-newest-first` | `gapsToldFirst` `gapsBetween` |
| draws the gap below the time of its entry | `a-stretch-of-exactly-gap-over-is-not-said` | `gapsBetween` |
| draws the gap below the time of its entry | `a-gap-over-a-change-of-day` | `gapsBetween` |
| draws the gap below the time of its entry | `a-gap-newest-first` | `gapsBetween` |
| measures from the start of the earlier | `a-hidden-end-gives-no-length` | `gaps` |
| measures from the start of the earlier | `a-gap-after-an-entry-inside-a-longer-one` | `gaps` |
| measures from the start of the earlier | `no-gap-after-an-end-that-cannot-be-read` | `gaps` |
| measures from the start of the earlier | `no-gap-until-the-day-of-an-end-is-over` | `gaps` |
| measures from the start of the earlier | `an-end-counts-though-its-start-is-missing` | `gaps` |
| measures from the end of the entry just before | `a-gap-after-an-entry-inside-a-longer-one` | `gaps` |
| measures from the end of the entry just before | `an-end-counts-though-its-start-is-missing` | `gaps` |
| says no gap over a change of day | `a-gap-over-a-change-of-day` | `gaps` `gapsToldFirst` `gapsBetween` |
| says no gap over a change of day | `names-for-styling` | `pieces` |
| says no gap over a change of day | `an-end-counts-though-its-start-is-missing` | `gaps` |
| puts the gap before the newer entry | `a-gap-newest-first` | `gaps` `gapsToldFirst` `gapsBetween` |
| puts the gap before the newer entry | `both-ends-left-out-newest-first` | `gaps` |
| says no gap newest first | `a-gap-newest-first` | `gaps` `gapsToldFirst` `gapsBetween` |
| says no gap newest first | `both-ends-left-out-newest-first` | `gaps` |
| measures across an entry without a time | `no-gap-beside-a-missing-time` | `gaps` |
| measures across an entry without a time | `no-gap-beside-a-date-alone` | `gaps` |
| takes a date alone for its midnight | `no-gap-beside-a-date-alone` | `gaps` |
| says gaps after an ongoing entry | `no-gap-after-the-start-of-an-ongoing-entry` | `gaps` |
| says nothing of entries left out | `earlier-entries-left-out` | `cuts` |
| says nothing of entries left out | `newer-entries-left-out` | `cuts` |
| says nothing of entries left out | `both-ends-left-out-newest-first` | `cuts` |
| says nothing of entries left out | `a-count-that-cannot-be-read` | `cuts` |
| swaps the two ends | `earlier-entries-left-out` | `cuts` |
| swaps the two ends | `newer-entries-left-out` | `cuts` |
| swaps the two ends | `both-ends-left-out-newest-first` | `cuts` |
| swaps the two ends | `a-count-that-cannot-be-read` | `cuts` |
| puts the older end above when newest comes first | `both-ends-left-out-newest-first` | `cuts` |
| says none for a count it cannot read | `a-count-that-cannot-be-read` | `cuts` |
| counts the words about a cut as an entry | `earlier-entries-left-out` | `lists` |
| counts the words about a cut as an entry | `newer-entries-left-out` | `lists` |
| counts the words about a cut as an entry | `both-ends-left-out-newest-first` | `lists` |
| says a stretch where entries are left out | `earlier-entries-left-out` | `gaps` |
| says a stretch where entries are left out | `both-ends-left-out-newest-first` | `gaps` |
| leaves out who | `who-stands-before-the-title-each-time` | `who` `whoBeforeTitle` |
| leaves out who | `a-hidden-who-is-said-to-be-hidden` | `who` `whoBeforeTitle` |
| leaves out who | `hidden-said-by-a-flag-hides-too` | `who` |
| leaves out who | `words-with-markup-in-them-stay-words` | `who` `text` |
| says who after the title | `who-stands-before-the-title-each-time` | `whoBeforeTitle` |
| says who after the title | `a-hidden-who-is-said-to-be-hidden` | `whoBeforeTitle` |
| shows a hidden name | `a-hidden-who-is-said-to-be-hidden` | `who` `nowhere` |
| shows a hidden name | `hidden-said-by-a-flag-hides-too` | `who` `nowhere` |
| drops a hidden who without a word | `a-hidden-who-is-said-to-be-hidden` | `who` `whoBeforeTitle` |
| drops a hidden who without a word | `hidden-said-by-a-flag-hides-too` | `who` |
| says a name once for entries after each other | `who-stands-before-the-title-each-time` | `who` `whoBeforeTitle` |
| says nothing when there is no entry | `empty-says-the-pages-words` | `emptySaid` |
| says nothing when there is no entry | `empty-without-words-says-that-nothing-is-recorded` | `emptySaid` |
| says nothing when there is no entry | `the-words-for-empty-with-markup-stay-words` | `emptySaid` |
| ignores the words for empty | `empty-says-the-pages-words` | `emptySaid` |
| ignores the words for empty | `the-words-for-empty-with-markup-stay-words` | `emptySaid` |
| says empty beside entries | `entries-added-keep-the-focus-and-the-place` | `emptySaid` |
| keeps an empty list when there is no entry | `empty-says-the-pages-words` | `lists` |
| keeps an empty list when there is no entry | `empty-without-words-says-that-nothing-is-recorded` | `lists` |
| does not draw entries added later | `entries-added-keep-the-focus-and-the-place` | `lists` |
| does not draw entries added later | `entries-added-above-the-focus` | `lists` `headings` |
| draws anew and loses the focus | `entries-added-keep-the-focus-and-the-place` | `focused` |
| draws anew and loses the focus | `entries-added-above-the-focus` | `focused` |
| lets the page move under the reader | `entries-added-keep-the-focus-and-the-place` | `placeKept` |
| lets the page move under the reader | `entries-added-above-the-focus` | `placeKept` |
| announces new entries | `entries-added-keep-the-focus-and-the-place` | `announced` |
| announces new entries | `entries-added-above-the-focus` | `announced` |
| keeps the time beside the line on a narrow window | `a-narrow-window` | `timeAbove` |
| needs sideways scrolling | `a-narrow-window` | `sideScroll` |
| cuts off a long word | `a-narrow-window` | `cutOff` |
| names nothing day | `names-for-styling` | `pieces` |
| names nothing gap | `names-for-styling` | `pieces` |
| names nothing time | `names-for-styling` | `pieces` |
| says the state by colour alone | `the-state-is-said-in-a-word` | `states` |
| keeps the link of a hidden title | `a-hidden-title-is-given-away-nowhere` | `nowhere` |
| keeps a hidden title in an attribute | `a-hidden-title-is-given-away-nowhere` | `nowhere` |
| says a hidden title in the action's name | `a-hidden-title-is-given-away-nowhere` | `nowhere` |
| puts a first entry without a time under the last day | `a-first-entry-without-a-readable-time-stands-under-the-first-day` | `headings` `lists` |
| says a gap after an end that it cannot read | `no-gap-after-an-end-that-cannot-be-read` | `gaps` |
| measures from the start of an entry whose end is a date alone | `no-gap-until-the-day-of-an-end-is-over` | `gaps` |
| forgets an end that is a date alone after the next entry | `no-gap-until-the-day-of-an-end-is-over` | `gaps` |
| says no gap any more after an end that is a date alone | `no-gap-until-the-day-of-an-end-is-over` | `gaps` |
| forgets the end of an entry without a start | `an-end-counts-though-its-start-is-missing` | `gaps` |
| reads the label as markup | `words-with-markup-in-them-stay-words` | `listNames` `noElement` |
| reads a row's name as markup | `words-with-markup-in-them-stay-words` | `who` `text` `noElement` |
| reads a title as markup | `words-with-markup-in-them-stay-words` | `text` `noElement` |
| reads the words for empty as markup | `the-words-for-empty-with-markup-stay-words` | `emptySaid` `noElement` |
| draws no list | `earlier-entries-shown-stand-above-in-their-order` | `readings` `lists` |
| draws no list | `earlier-entries-shown-stand-below-in-their-order-newest-first` | `readings` `lists` |
| warns about every part | `earlier-entries-shown-stand-above-in-their-order` | `warned` |
| warns about every part | `earlier-entries-shown-stand-below-in-their-order-newest-first` | `warned` |
| sorts the entries oldest first | `earlier-entries-shown-stand-below-in-their-order-newest-first` | `readings` `lists` `warned` |
| turns the entries round for newest first | `earlier-entries-shown-stand-below-in-their-order-newest-first` | `readings` `lists` `warned` |
| takes newest first when no order is given | `earlier-entries-shown-stand-above-in-their-order` | `readings` `warned` |
| says nothing of entries left out | `earlier-entries-shown-stand-above-in-their-order` | `readings` |
| says nothing of entries left out | `earlier-entries-shown-stand-below-in-their-order-newest-first` | `readings` `cuts` |
| swaps the two ends | `earlier-entries-shown-stand-above-in-their-order` | `readings` |
| swaps the two ends | `earlier-entries-shown-stand-below-in-their-order-newest-first` | `readings` `cuts` |
| puts the older end above when newest comes first | `earlier-entries-shown-stand-below-in-their-order-newest-first` | `readings` `cuts` |
| counts the words about a cut as an entry | `earlier-entries-shown-stand-above-in-their-order` | `readings` |
| counts the words about a cut as an entry | `earlier-entries-shown-stand-below-in-their-order-newest-first` | `readings` `lists` |
| does not draw entries added later | `earlier-entries-shown-stand-above-in-their-order` | `lists` `cuts` `entryFocused` |
| does not draw entries added later | `earlier-entries-shown-stand-below-in-their-order-newest-first` | `lists` `cuts` `entryFocused` |
| draws anew and loses the focus | `earlier-entries-shown-stand-above-in-their-order` | `entryFocused` |
| draws anew and loses the focus | `earlier-entries-shown-stand-below-in-their-order-newest-first` | `entryFocused` |
| draws entries added later after those shown | `entries-added-above-the-focus` | `lists` `headings` |
| draws entries added later after those shown | `earlier-entries-shown-stand-above-in-their-order` | `lists` `warned` |
| turns the entries added at once round | `earlier-entries-shown-stand-above-in-their-order` | `lists` `warned` |
| turns the entries added at once round | `earlier-entries-shown-stand-below-in-their-order-newest-first` | `lists` `warned` |
| keeps the count of a cut that the page has changed | `earlier-entries-shown-stand-above-in-their-order` | `cuts` |
| keeps the count of a cut that the page has changed | `earlier-entries-shown-stand-below-in-their-order-newest-first` | `cuts` |
| warns about entries added later | `earlier-entries-shown-stand-above-in-their-order` | `warned` |
| warns about entries added later | `earlier-entries-shown-stand-below-in-their-order-newest-first` | `warned` |
| keeps the tone of an entry with a hidden title | `only-a-hidden-title-takes-the-tone` | `tonesMarked` `toneSaid` `looksToned` `nowhere` |
| says the tone of a hidden title to assistive technology | `only-a-hidden-title-takes-the-tone` | `toneSaid` `nowhere` |
| draws the shape of the tone of an entry with a hidden title | `only-a-hidden-title-takes-the-tone` | `looksToned` |
| keeps the tone of a hidden title in a tooltip | `only-a-hidden-title-takes-the-tone` | `nowhere` |
| drops the tone of an entry with a missing title | `only-a-hidden-title-takes-the-tone` | `tonesMarked` `toneSaid` `looksToned` |
| drops the tone of a state word beside a hidden title | `only-a-hidden-title-takes-the-tone` | `tonesMarked` `looksToned` |

## Rules and their cases

| Rule | Cases | Not graded |
|---|---|---|
| RO-1 | `a-named-ordered-list` `a-missing-label-is-warned` `a-row-reads-as-in-a-list` `a-refused-link-and-a-hidden-title-as-in-a-list` `a-hidden-title-is-given-away-nowhere` | The rest of RL-10 to RL-14 for a row: the Record List suite grades it on a row |
| RO-2 | `a-time-with-an-offset-is-written-in-the-parts-zone` `a-time-without-an-offset-is-unreadable` `a-date-alone-stays-a-date` `until-says-how-long` `an-end-before-its-start-is-unreadable` `ongoing-says-that-it-goes-on` `an-end-and-ongoing-both-given` | Whether the end itself is written as a time; which of the three forms of RV-9 a length has; a length where `at` or `until` is a date alone; `ongoing` set as anything but the attribute |
| RO-3 | `a-missing-time-keeps-its-place` `an-unknown-time-says-why` `a-hidden-time-is-given-away-nowhere` `a-time-hidden-later-is-taken-away` `a-hidden-end-gives-no-length` `an-unreadable-time-keeps-its-place` `hidden-said-by-a-flag-hides-too` | Whether what was given is shown beside *unreadable* |
| RO-4 | `oldest-first-when-no-order-is-given` `newest-first-as-the-page-gives-it` `an-entry-against-the-order-stays` `two-entries-at-one-time` | Which entry is against the order where more than one reading is possible; the order of dates alone |
| RO-5 | `two-days-stand-under-their-headings` `one-day-has-no-heading` `days-off-takes-the-headings-away` `the-level-of-the-day-headings` `midnight-of-the-parts-zone-divides-the-days` `an-entry-without-a-time-stays-under-the-day-before-it` `a-date-alone-under-its-day` `days-newest-first` `a-first-entry-without-a-readable-time-stands-under-the-first-day` | A day that comes twice because an entry is against the order; an unreadable `heading-level` |
| RO-6 | `a-stretch-of-exactly-gap-over-is-not-said` `a-stretch-just-over-gap-over-is-said` `without-gap-over-no-gap-is-said` `an-unreadable-gap-over-counts-as-not-given` `a-gap-over-a-change-of-day` `a-gap-newest-first` `a-gap-after-an-entry-inside-a-longer-one` `no-gap-beside-a-missing-time` `an-end-counts-though-its-start-is-missing` `no-gap-beside-a-date-alone` `no-gap-after-the-start-of-an-ongoing-entry` `no-gap-after-an-end-that-cannot-be-read` `no-gap-until-the-day-of-an-end-is-over` | That the part says nothing about completeness: a person reads its words |
| RO-7 | `earlier-entries-left-out` `newer-entries-left-out` `both-ends-left-out-newest-first` `a-count-that-cannot-be-read` `earlier-entries-shown-stand-above-in-their-order` `earlier-entries-shown-stand-below-in-their-order-newest-first` | The control for more: it is Record List's (RL-8, RL-9), and the page places it outside the part. The move of the focus to the first one added is the page's (RL-9): the cases ask only that the part leaves it there |
| RO-8 | `who-stands-before-the-title-each-time` `a-hidden-who-is-said-to-be-hidden` | |
| RO-9 | `empty-says-the-pages-words` `empty-without-words-says-that-nothing-is-recorded` `entries-added-keep-the-focus-and-the-place` `entries-added-above-the-focus` `the-words-for-empty-with-markup-stay-words` | Entries taken away or changed (RV-16 says where the focus goes) |
| RO-10 | `a-narrow-window` `names-for-styling` `the-state-is-said-in-a-word` `an-unknown-zone-is-said` `words-with-markup-in-them-stay-words` | PP-3 to PP-5 and the custom properties; the other shared rules where no case above meets them |
| RV-2 | `only-a-hidden-title-takes-the-tone` | |

Also not graded: whether words for a missing, hidden or unreadable time mean the right thing beyond what the keys ask,
and elements of the page's own in a row (RL-14).

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags and `observe` returns the values above. A runner drives
each case of the suite and judges it. A JavaScript implementation imports `recordStorySuite` from
`@webeverything/conformance-vectors`.
