# Pagination: how to grade an implementation

Suite: `pagination.vectors.ts`, rules PG-1 to PG-8 of the Pagination page. It grades previous and next with the range,
and numbers with shortening. A case asks only for what a reader or a page can observe. It never asks for class names or
a markup shape.

## Words

The **part** is one pagination. Its **place** is the room that the page gives it. Its **controls** are Previous
(`previous`), Next (`next`) and, when it has numbers, one control for each page number drawn (`page-7` is the one for
page 7). The **range** is the words that say which records are shown. The **sign** (`gap`) stands for page numbers that
are left out. **Told** means given to assistive technology. Around the part the page has, in this order when moving with
`Tab`: something before it (`before`), the part, and something after it (`after`). Away from them stands a text field
(`field`).

## Steps

- `render`: build one part and wait until it is drawn. `attributes` are its settings; `true` is a setting that is there.
  `lang` is the language of the page (without it, English). `address` is the present address of the page, as its path,
  query and the part after `#`. `room` is the width of the place (see below). `cancels` names the controls whose click
  the page's click handler cancels. At the start the focus is on `before`. Set everything before the part is connected.
- `set`: the page sets all of `values` in one turn of its script, as attributes (`null` takes one away, `true` puts one
  there), or with `by` `property` as the properties of the same names. Then wait until the part is drawn.
- `press`: press with a pointer on `on`: a control, the sign (`gap`) or `field`.
- `tab-to`: press `Tab` until `on` has the focus, or until `after` has it: then `on` is not there, and the focus stays on `after`. At most 200 times.
- `key`: press that key where the focus is.
- `room`: the width of the place becomes `to`; the window stays as it is. Then wait until the part is drawn.
- `read`: note now, for `readings`, the keys named in `of`.

A step that the platform does not allow is still tried, and then does nothing. A link that is followed is noted by the
driver, which keeps the page as it is. The events and clicks are listened for from the start of the case, and every one
is listed: two that are equal are two entries, never one. What the part says of itself is never believed without being
compared with what is drawn.

## The room

Before the case, the driver builds the part with the settings of `render`, in a place far wider than they need, and
measures the width of what the part draws, from its one end to the other, numbers included. That width, `needed`, holds
for the whole case. Without `room` it is `wide`.

| `room` | Width of the place |
|---|---|
| `wide` | far wider than the part needs; the window is wider still |
| `just` | `needed` and one CSS pixel (or the platform's own unit) |
| `short` | `needed` less one |

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`. Prove the driver first: for each key, one sample that breaks that key MUST fail.

| Key | The driver returns |
|---|---|
| `form` | what is seen: `controls` (the range, Previous and Next), `range` (the range and no control), `none` (nothing of either); any other mixture is `other` |
| `range` | the words of the range as they are seen, with each run of white space as one space; `null` when no range is seen |
| `rangeNumbers` | the numbers in the range, in order, each as it is written, with its grouping signs |
| `landmark` | the accessible name of the navigation landmark of the part; empty: a landmark with no name; `null`: no landmark |
| `roles` | for `previous` and for `next`: what the control is told as, `button` or `link`; `null` when it is not there |
| `unavailable` | of `previous` and `next`, those that are there and are told as not available, in that order |
| `stops` | after the last step, the driver puts the focus on `before` and presses `Tab` until `after` has it: what of the part had the focus, in order, by name (`gap` for the sign). A walk also ends after 50 presses, or when something has the focus for the second time; the driver then returns what it met, with `stuck` at the end |
| `goes` | for `previous` and for `next`: the address that the control leads to, written as its path, then `?` and its query pairs sorted by name (pairs of one name keep their order), each name and value as the platform reads it out of the address (decoded; on the web, as `URLSearchParams` gives it), but with `%`, `&` and `#` in a name or a value, and `=` in a name, written as `%25`, `%26`, `%23` and `%3D`, so that one pair never reads as two; then `#` and what follows it if there is any; an address on another origin than the page's is written in full, with its scheme, host and port before the path; `null` when it has no address |
| `numberGoes` | for each number control drawn, in order, its address, written as for `goes`; `null` for one that has none |
| `places` | what is seen of the numbers, in order: each page number as a number, and `gap` for each sign; empty: no numbers |
| `numberNames` | the accessible names of the number controls, in order |
| `current` | the page numbers of the number controls that are told as the current page |
| `gapsTold` | how many of the signs are told, as an item or a name of their own |
| `events` | each event that the part itself sends and that the page hears on the part, in order, each one listed: a `page-change` as an object with its `page`, `{ "page": 4 }` (on the web, from `detail`), any other by name; events that the platform sends for a plain navigation are not the part's own |
| `aroundEvents` | the events `page-change` that a listener of the page on something around the part heard, in order, each as an object with its `page` |
| `clicks` | each click that the page's click handler got on a control, in order, by name |
| `followed` | each address that was followed, in order, written as for `goes` |
| `cancelledBefore` | for each click that was already cancelled when the page's handler got it, the control, in order |
| `said` | each text that the part gave to be read politely (on the web, each new text of a polite live region), in order; one given to be read at once, breaking in, has `assertive: ` before it |
| `saidNumbers` | for each entry of `said`, the numbers in it, in order, each as it is written |
| `warned` | whether the developer was given a warning about this part since the start of the case |
| `focused` | what has the focus: `previous`, `next`, a number control, `before`, `after` or `field`; `null`: none of these |
| `same` | for `previous` and for `next`: whether the control is still the very element that stood there when the part was first drawn |
| `drawnBetween` | for each value that a `set` step sets, in order: whether what the part draws had changed right after that value was set, before the page's script gave up its turn |
| `smallTargets` | of the controls seen, those smaller than 24 by 24 CSS pixels (or the platform's own unit) that no exception of the rule allows |
| `noElement` | of the expected element names, those of which the part has no element made from a text that the page gave as words (`label`) |
| `pieces` | which of the names `pagination`, `range`, `previous`, `next`, `page`, `gap` the things that are seen carry for styling (on the web, `data-piece`, on the thing of that name), in that order; a name counts only while its thing is there |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

`range`, `form`, `places`, `stops`, `drawnBetween`, `smallTargets`, `focused` and `noElement` need a real browser or a
screen. On a platform without a web page, a driver maps a link, a button and a landmark to what that platform has, and
the names for styling to that platform's own way of styling a part (PP-6). A case with a key that a driver cannot read is
reported as incomplete, with the name of each such key, and never as passed. The same holds for a case with a step that a
driver cannot take.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line, and no others, in the case of
that line, and MUST pass every case for which it has no line.
The case names are short for `pagination/pages/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| draws although a number cannot be read | `a-page-that-cannot-be-read` | `form` `landmark` |
| draws although a number cannot be read | `a-page-size-that-cannot-be-read` | `form` |
| draws although a number cannot be read | `a-page-size-of-0` | `form` |
| draws although a number cannot be read | `a-total-that-cannot-be-read` | `form` |
| draws although a number cannot be read | `page-0` | `form` |
| does not warn about a number it cannot read | `a-page-that-cannot-be-read` | `warned` |
| does not warn about a number it cannot read | `a-page-size-that-cannot-be-read` | `warned` |
| does not warn about a number it cannot read | `a-page-size-of-0` | `warned` |
| does not warn about a number it cannot read | `a-total-that-cannot-be-read` | `warned` |
| does not warn about a number it cannot read | `page-0` | `warned` |
| reads a page of 0 as the first page | `page-0` | `form` `warned` |
| reads the number at the start of a text | `a-page-that-cannot-be-read` | `form` `landmark` `warned` |
| reads the number at the start of a text | `a-page-size-that-cannot-be-read` | `form` `warned` |
| reads the number at the start of a text | `a-page-size-of-0` | `form` `warned` |
| reads the number at the start of a text | `page-0` | `form` `warned` |
| takes a missing total as 0 | `without-a-total` | `form` `range` `landmark` |
| takes a missing total as 0 | `the-last-page-without-a-total` | `readings` `unavailable` `range` |
| takes a missing total as 0 | `a-page-without-a-total` | `range` |
| takes a missing total as 0 | `the-last-page-without-a-total-says-from` | `range` |
| takes a missing total as 0 | `one-page-without-a-total` | `readings` `form` `range` |
| takes a missing total as 0 | `a-change-without-a-total-is-said` | `range` `saidNumbers` |
| takes a missing total as 0 | `numbered-without-a-total` | `form` `warned` `events` |
| does not count a page past the end as the last one | `a-page-past-the-end` | `range` `current` |
| does not warn about a page past the end | `a-page-past-the-end` | `warned` |
| warns although all is well | `with-a-total` | `warned` |
| warns although all is well | `without-a-total` | `warned` |
| warns although all is well | `a-page-that-cannot-be-read` | `readings` |
| warns although all is well | `a-page-size-that-cannot-be-read` | `readings` |
| warns although all is well | `a-page-size-of-0` | `readings` |
| warns although all is well | `a-total-that-cannot-be-read` | `readings` |
| warns although all is well | `page-0` | `readings` |
| warns although all is well | `page-and-total-set-in-one-turn` | `readings` `warned` |
| warns although all is well | `total-and-page-set-in-one-turn` | `readings` `warned` |
| warns although all is well | `the-first-page` | `warned` |
| warns although all is well | `a-total-of-0` | `readings` `warned` |
| warns although all is well | `a-press-asks-and-changes-nothing` | `warned` |
| warns although all is well | `the-same-value-says-nothing` | `warned` |
| warns although all is well | `a-very-large-total` | `warned` |
| draws after every value that is set | `page-and-total-set-in-one-turn` | `drawnBetween` `warned` |
| draws after every value that is set | `total-and-page-set-in-one-turn` | `drawnBetween` `said` `warned` |
| warns about what stood in between | `page-and-total-set-in-one-turn` | `warned` |
| warns about what stood in between | `total-and-page-set-in-one-turn` | `warned` |
| gives the part no landmark | `with-a-total` | `landmark` |
| gives the part no landmark | `without-a-total` | `landmark` |
| gives the part no landmark | `one-page` | `readings` |
| gives the part no landmark | `a-total-of-0` | `readings` |
| gives the part no landmark | `no-label` | `landmark` |
| gives the part no landmark | `a-label-with-markup-stays-words` | `landmark` |
| does not name the landmark | `with-a-total` | `landmark` |
| does not name the landmark | `without-a-total` | `landmark` |
| does not name the landmark | `one-page` | `readings` |
| does not name the landmark | `a-total-of-0` | `readings` |
| does not name the landmark | `a-label-with-markup-stays-words` | `landmark` |
| does not warn about a missing label | `no-label` | `warned` |
| keeps a landmark when there is one page | `one-page` | `landmark` |
| shows the controls when there is one page | `one-page` | `form` `landmark` |
| shows the controls when there is one page | `the-controls-that-go-take-the-focus-with-them` | `form` `focused` |
| shows the controls when there is one page | `one-page-without-a-total` | `form` |
| shows the controls when there is one page | `one-page-has-no-numbers` | `form` |
| shows the controls when there is one page | `the-names-for-styling` | `pieces` |
| shows a range for a total of 0 | `a-total-of-0` | `form` `range` |
| shows a range for a total of 0 | `a-total-of-0-takes-the-focus-with-it` | `form` |
| leaves out a control that is not available | `a-page-past-the-end` | `unavailable` |
| leaves out a control that is not available | `the-first-page` | `unavailable` |
| leaves out a control that is not available | `the-last-page` | `unavailable` |
| leaves out a control that is not available | `the-focus-on-next-when-it-turns-unavailable` | `unavailable` `focused` |
| leaves out a control that is not available | `the-focus-on-previous-when-it-turns-unavailable` | `unavailable` `focused` |
| leaves out a control that is not available | `the-last-page-without-a-total` | `unavailable` |
| leaves out a control that is not available | `last-counts-for-nothing-with-a-total` | `unavailable` |
| leaves out a control that is not available | `a-link-that-is-not-available` | `unavailable` |
| leaves out a control that is not available | `the-focus-on-a-link-that-turns-unavailable` | `unavailable` `focused` |
| leaves out a control that is not available | `the-focus-stays-on-next-to-the-last-page` | `readings` `focused` `unavailable` |
| does not tell that a control is not available | `a-page-past-the-end` | `unavailable` |
| does not tell that a control is not available | `the-first-page` | `unavailable` |
| does not tell that a control is not available | `the-last-page` | `unavailable` |
| does not tell that a control is not available | `the-focus-on-next-when-it-turns-unavailable` | `unavailable` |
| does not tell that a control is not available | `the-focus-on-previous-when-it-turns-unavailable` | `unavailable` |
| does not tell that a control is not available | `the-last-page-without-a-total` | `unavailable` |
| does not tell that a control is not available | `last-counts-for-nothing-with-a-total` | `unavailable` |
| does not tell that a control is not available | `a-link-that-is-not-available` | `unavailable` |
| does not tell that a control is not available | `the-focus-on-a-link-that-turns-unavailable` | `unavailable` |
| does not tell that a control is not available | `the-focus-stays-on-next-to-the-last-page` | `unavailable` |
| tells a control that is available as not available | `a-page-past-the-end` | `unavailable` |
| tells a control that is available as not available | `the-first-page` | `unavailable` |
| tells a control that is available as not available | `a-middle-page` | `unavailable` |
| tells a control that is available as not available | `the-last-page` | `unavailable` |
| tells a control that is available as not available | `the-focus-on-next-when-it-turns-unavailable` | `readings` `unavailable` |
| tells a control that is available as not available | `the-focus-on-previous-when-it-turns-unavailable` | `readings` `unavailable` |
| tells a control that is available as not available | `the-last-page-without-a-total` | `readings` `unavailable` |
| tells a control that is available as not available | `last-counts-for-nothing-with-a-total` | `unavailable` |
| tells a control that is available as not available | `a-link-that-is-not-available` | `unavailable` |
| tells a control that is available as not available | `the-focus-on-a-link-that-turns-unavailable` | `unavailable` |
| tells a control that is available as not available | `the-focus-stays-on-next-to-the-last-page` | `unavailable` |
| keeps a control that is not available in the Tab order | `the-first-page` | `stops` |
| keeps a control that is not available in the Tab order | `the-last-page` | `stops` |
| keeps a control that is not available in the Tab order | `a-link-that-is-not-available` | `stops` |
| acts on a press although the control is not available | `the-first-page` | `events` |
| acts on a press although the control is not available | `the-last-page` | `events` |
| acts on a press although the control is not available | `the-focus-on-next-when-it-turns-unavailable` | `events` |
| acts on a press although the control is not available | `the-focus-on-previous-when-it-turns-unavailable` | `events` |
| acts on a press although the control is not available | `the-last-page-without-a-total` | `events` |
| acts on a press although the control is not available | `a-link-that-is-not-available` | `followed` |
| acts on a press although the control is not available | `the-focus-stays-on-next-to-the-last-page` | `events` |
| loses the focus when a control turns unavailable | `the-focus-on-next-when-it-turns-unavailable` | `focused` |
| loses the focus when a control turns unavailable | `the-focus-on-previous-when-it-turns-unavailable` | `focused` |
| loses the focus when a control turns unavailable | `the-focus-stays-on-next-to-the-last-page` | `readings` `focused` |
| moves the focus elsewhere when the controls go | `the-controls-that-go-take-the-focus-with-them` | `focused` |
| moves the focus elsewhere when the controls go | `a-total-of-0-takes-the-focus-with-it` | `focused` |
| ignores last | `the-last-page-without-a-total` | `unavailable` `range` `events` |
| ignores last | `the-last-page-without-a-total-says-from` | `range` |
| ignores last | `one-page-without-a-total` | `form` `range` |
| lets last count although there is a total | `last-counts-for-nothing-with-a-total` | `unavailable` |
| ends the range beyond the total | `one-page` | `range` |
| ends the range beyond the total | `a-short-last-page` | `range` |
| ends the range beyond the total | `one-record-on-the-last-page` | `range` |
| writes a page of one record as a span | `one-record-on-the-last-page` | `range` |
| writes a page of one record as a span | `a-very-large-total` | `range` |
| counts the records without a total | `without-a-total` | `range` |
| counts the records without a total | `the-last-page-without-a-total` | `readings` `range` |
| counts the records without a total | `a-page-without-a-total` | `range` |
| counts the records without a total | `the-last-page-without-a-total-says-from` | `range` |
| counts the records without a total | `one-page-without-a-total` | `range` |
| counts the records without a total | `a-change-without-a-total-is-said` | `range` `saidNumbers` |
| writes an end on the last page without a total | `the-last-page-without-a-total` | `range` |
| writes an end on the last page without a total | `the-last-page-without-a-total-says-from` | `range` |
| writes an end on the last page without a total | `one-page-without-a-total` | `range` |
| writes numbers in English whatever the page language | `thousands-in-german` | `rangeNumbers` |
| writes numbers without grouping | `thousands-in-english` | `range` |
| writes numbers without grouping | `thousands-in-german` | `rangeNumbers` |
| writes numbers without grouping | `a-number-asks-for-its-page` | `range` |
| writes numbers without grouping | `a-row-of-numbers-that-just-fits` | `range` |
| writes numbers without grouping | `no-room-for-the-numbers` | `range` |
| writes numbers without grouping | `a-very-large-total` | `range` |
| leaves the total off the range | `with-a-total` | `range` |
| leaves the total off the range | `a-page-past-the-end` | `range` |
| leaves the total off the range | `page-and-total-set-in-one-turn` | `range` `said` |
| leaves the total off the range | `total-and-page-set-in-one-turn` | `range` `said` |
| leaves the total off the range | `one-page` | `range` |
| leaves the total off the range | `last-counts-for-nothing-with-a-total` | `range` |
| leaves the total off the range | `a-full-page` | `range` |
| leaves the total off the range | `a-short-last-page` | `range` |
| leaves the total off the range | `one-record-on-the-last-page` | `range` |
| leaves the total off the range | `thousands-in-english` | `range` |
| leaves the total off the range | `thousands-in-german` | `rangeNumbers` |
| leaves the total off the range | `a-press-asks-and-changes-nothing` | `range` |
| leaves the total off the range | `previous-asks-for-the-page-before` | `range` |
| leaves the total off the range | `two-presses-before-the-host-answers` | `range` |
| leaves the total off the range | `the-host-sets-the-page` | `readings` `range` |
| leaves the total off the range | `following-a-link-sends-no-event` | `range` |
| leaves the total off the range | `the-first-drawing-says-nothing` | `range` |
| leaves the total off the range | `a-change-is-said-once` | `range` `said` |
| leaves the total off the range | `the-same-value-says-nothing` | `range` |
| leaves the total off the range | `a-new-page-size-is-said` | `range` `said` |
| leaves the total off the range | `a-new-total-is-said` | `range` `said` |
| leaves the total off the range | `the-focus-elsewhere-stays` | `range` |
| leaves the total off the range | `a-number-asks-for-its-page` | `range` |
| leaves the total off the range | `a-row-of-numbers-that-just-fits` | `range` |
| leaves the total off the range | `no-room-for-the-numbers` | `range` |
| leaves the total off the range | `a-very-large-total` | `range` |
| changes the page by itself on a press | `a-press-asks-and-changes-nothing` | `range` `said` |
| changes the page by itself on a press | `previous-asks-for-the-page-before` | `range` |
| changes the page by itself on a press | `two-presses-before-the-host-answers` | `events` `range` |
| changes the page by itself on a press | `the-host-sets-the-page` | `readings` |
| changes the page by itself on a press | `a-number-asks-for-its-page` | `range` `current` |
| asks for the page shown | `a-press-asks-and-changes-nothing` | `events` |
| asks for the page shown | `previous-asks-for-the-page-before` | `events` |
| asks for the page shown | `two-presses-before-the-host-answers` | `events` |
| asks for the page shown | `the-host-sets-the-page` | `events` |
| asks for the page shown | `the-event-bubbles` | `events` `aroundEvents` |
| asks for the page shown | `following-a-link-sends-no-event` | `followed` |
| asks for the page shown | `the-focus-stays-on-next-to-the-last-page` | `events` |
| asks for the page shown | `a-number-asks-for-its-page` | `events` |
| asks for the page shown | `numbered-without-a-total` | `events` |
| counts a second press from the page asked for | `two-presses-before-the-host-answers` | `events` |
| sends no event for a press | `a-press-asks-and-changes-nothing` | `events` |
| sends no event for a press | `previous-asks-for-the-page-before` | `events` |
| sends no event for a press | `two-presses-before-the-host-answers` | `events` |
| sends no event for a press | `the-host-sets-the-page` | `events` |
| sends no event for a press | `the-event-bubbles` | `events` `aroundEvents` |
| sends no event for a press | `the-focus-stays-on-next-to-the-last-page` | `events` |
| sends no event for a press | `a-number-asks-for-its-page` | `events` |
| sends no event for a press | `numbered-without-a-total` | `events` |
| sends each event twice | `a-press-asks-and-changes-nothing` | `events` |
| sends each event twice | `previous-asks-for-the-page-before` | `events` |
| sends each event twice | `two-presses-before-the-host-answers` | `events` |
| sends each event twice | `the-host-sets-the-page` | `events` |
| sends each event twice | `the-event-bubbles` | `events` `aroundEvents` |
| sends each event twice | `the-focus-stays-on-next-to-the-last-page` | `events` |
| sends each event twice | `a-number-asks-for-its-page` | `events` |
| sends each event twice | `numbered-without-a-total` | `events` |
| keeps the event from bubbling | `the-event-bubbles` | `aroundEvents` |
| makes links without a param | `a-press-asks-and-changes-nothing` | `roles` `events` |
| makes links without a param | `previous-asks-for-the-page-before` | `events` |
| makes links without a param | `two-presses-before-the-host-answers` | `events` |
| makes links without a param | `the-host-sets-the-page` | `events` |
| makes links without a param | `the-event-bubbles` | `events` `aroundEvents` |
| makes links without a param | `the-focus-stays-on-next-to-the-last-page` | `events` |
| makes links without a param | `a-number-asks-for-its-page` | `events` |
| makes links without a param | `no-room-for-the-numbers` | `roles` |
| makes links without a param | `numbered-without-a-total` | `events` |
| does not take up the property page | `the-host-sets-the-page` | `range` |
| makes buttons although there is a param | `the-controls-are-links` | `roles` `goes` |
| makes buttons although there is a param | `a-link-without-a-query` | `goes` |
| makes buttons although there is a param | `a-parameter-of-another-name` | `goes` |
| makes buttons although there is a param | `following-a-link-sends-no-event` | `followed` `events` |
| makes buttons although there is a param | `the-page-cancels-the-click` | `events` |
| makes buttons although there is a param | `a-link-that-is-not-available` | `goes` |
| makes buttons although there is a param | `the-focus-on-a-link-that-turns-unavailable` | `readings` `goes` |
| makes buttons although there is a param | `the-numbers-are-links` | `numberGoes` |
| drops the rest of the query | `the-controls-are-links` | `goes` |
| drops the rest of the query | `a-parameter-of-another-name` | `goes` |
| drops the rest of the query | `following-a-link-sends-no-event` | `followed` |
| drops the rest of the query | `a-link-that-is-not-available` | `goes` |
| drops the rest of the query | `the-focus-on-a-link-that-turns-unavailable` | `readings` `goes` |
| keeps the part after the number sign | `the-controls-are-links` | `goes` |
| keeps the part after the number sign | `following-a-link-sends-no-event` | `followed` |
| keeps the part after the number sign | `a-link-that-is-not-available` | `goes` |
| keeps the part after the number sign | `the-focus-on-a-link-that-turns-unavailable` | `readings` `goes` |
| adds the parameter beside the old one | `the-controls-are-links` | `goes` |
| adds the parameter beside the old one | `following-a-link-sends-no-event` | `followed` |
| adds the parameter beside the old one | `a-link-that-is-not-available` | `goes` |
| adds the parameter beside the old one | `the-focus-on-a-link-that-turns-unavailable` | `readings` `goes` |
| calls the parameter page whatever param says | `a-parameter-of-another-name` | `goes` |
| sends an event when a link is pressed | `following-a-link-sends-no-event` | `events` |
| sends an event when a link is pressed | `the-page-cancels-the-click` | `events` |
| follows a link that the page cancelled | `the-page-cancels-the-click` | `followed` |
| cancels the click itself | `following-a-link-sends-no-event` | `followed` `cancelledBefore` |
| keeps the click from the page | `following-a-link-sends-no-event` | `clicks` |
| keeps the click from the page | `the-page-cancels-the-click` | `clicks` `followed` |
| keeps an address on a control that is not available | `a-link-that-is-not-available` | `goes` |
| keeps an address on a control that is not available | `the-focus-on-a-link-that-turns-unavailable` | `goes` |
| takes the focus from a link that turns unavailable | `the-focus-on-a-link-that-turns-unavailable` | `focused` |
| says the place at the first drawing | `page-and-total-set-in-one-turn` | `readings` `said` |
| says the place at the first drawing | `total-and-page-set-in-one-turn` | `readings` `said` |
| says the place at the first drawing | `a-press-asks-and-changes-nothing` | `said` |
| says the place at the first drawing | `the-first-drawing-says-nothing` | `said` |
| says the place at the first drawing | `a-change-is-said-once` | `readings` `said` |
| says the place at the first drawing | `the-same-value-says-nothing` | `said` |
| says the place at the first drawing | `a-new-page-size-is-said` | `readings` `said` |
| says the place at the first drawing | `a-new-total-is-said` | `readings` `said` |
| says the place at the first drawing | `a-change-without-a-total-is-said` | `readings` `saidNumbers` |
| says nothing after a change | `page-and-total-set-in-one-turn` | `said` |
| says nothing after a change | `total-and-page-set-in-one-turn` | `said` |
| says nothing after a change | `a-change-is-said-once` | `said` |
| says nothing after a change | `a-new-page-size-is-said` | `said` |
| says nothing after a change | `a-new-total-is-said` | `said` |
| says nothing after a change | `a-change-without-a-total-is-said` | `saidNumbers` |
| says a change twice | `page-and-total-set-in-one-turn` | `said` |
| says a change twice | `total-and-page-set-in-one-turn` | `said` |
| says a change twice | `a-change-is-said-once` | `said` |
| says a change twice | `a-new-page-size-is-said` | `said` |
| says a change twice | `a-new-total-is-said` | `said` |
| says a change twice | `a-change-without-a-total-is-said` | `saidNumbers` |
| says something when nothing changed | `the-same-value-says-nothing` | `said` |
| says it assertively | `page-and-total-set-in-one-turn` | `said` |
| says it assertively | `total-and-page-set-in-one-turn` | `said` |
| says it assertively | `a-change-is-said-once` | `said` |
| says it assertively | `a-new-page-size-is-said` | `said` |
| says it assertively | `a-new-total-is-said` | `said` |
| leaves the range off what it says | `page-and-total-set-in-one-turn` | `said` |
| leaves the range off what it says | `total-and-page-set-in-one-turn` | `said` |
| leaves the range off what it says | `a-change-is-said-once` | `said` |
| leaves the range off what it says | `a-new-page-size-is-said` | `said` |
| leaves the range off what it says | `a-new-total-is-said` | `said` |
| leaves the range off what it says | `a-change-without-a-total-is-said` | `saidNumbers` |
| says nothing about a new page size or total | `a-new-page-size-is-said` | `said` |
| says nothing about a new page size or total | `a-new-total-is-said` | `said` |
| takes the focus from elsewhere after a change | `the-focus-on-previous-when-it-turns-unavailable` | `focused` `events` |
| takes the focus from elsewhere after a change | `the-focus-elsewhere-stays` | `focused` |
| takes the focus from elsewhere after a change | `the-focus-on-a-number-that-stays` | `focused` |
| takes the focus from elsewhere after a change | `the-focus-on-a-number-that-goes` | `focused` |
| moves the focus to the current number after a change | `the-focus-on-a-number-that-stays` | `focused` |
| loses the focus after a change | `the-focus-on-next-when-it-turns-unavailable` | `focused` |
| loses the focus after a change | `the-focus-on-previous-when-it-turns-unavailable` | `focused` |
| loses the focus after a change | `the-focus-on-a-link-that-turns-unavailable` | `focused` |
| loses the focus after a change | `the-focus-stays-on-next-to-the-last-page` | `readings` `events` `focused` |
| loses the focus after a change | `the-focus-elsewhere-stays` | `focused` |
| loses the focus after a change | `the-focus-on-a-number-that-stays` | `focused` |
| loses the focus after a change | `the-focus-on-a-number-that-goes` | `focused` |
| loses the focus when its number goes | `the-focus-on-a-number-that-goes` | `focused` |
| goes to the first number when the focused one goes | `the-focus-on-a-number-that-goes` | `focused` |
| draws previous and next anew | `the-focus-on-next-when-it-turns-unavailable` | `focused` |
| draws previous and next anew | `the-focus-on-previous-when-it-turns-unavailable` | `focused` |
| draws previous and next anew | `the-focus-on-a-link-that-turns-unavailable` | `focused` `same` |
| draws previous and next anew | `the-focus-stays-on-next-to-the-last-page` | `readings` `events` `focused` `same` |
| shows every page | `the-focus-on-a-number-that-stays` | `places` |
| shows every page | `the-focus-on-a-number-that-goes` | `places` `focused` |
| shows every page | `eight-pages-at-the-start` | `places` |
| shows every page | `eight-pages-past-the-middle` | `places` |
| shows every page | `a-hundred-pages-at-the-start` | `places` `numberNames` |
| shows every page | `a-hundred-pages-near-the-start` | `places` |
| shows every page | `a-hundred-pages-in-the-middle` | `places` `numberNames` |
| shows every page | `a-hundred-pages-near-the-end` | `places` |
| shows every page | `a-hundred-pages-at-the-end` | `places` |
| shows every page | `as-many-places-on-every-page` | `readings` `places` |
| shows every page | `a-press-on-the-current-number-and-on-the-sign` | `stops` |
| shows every page | `a-row-of-numbers-that-just-fits` | `places` |
| shows every page | `no-room-for-the-numbers` | `readings` |
| shows every page | `room-again` | `places` |
| shows every page | `the-focus-when-the-numbers-go` | `readings` |
| shows every page | `the-size-of-the-controls` | `places` |
| shows every page | `the-names-for-styling` | `readings` |
| shows every page | `a-very-large-total` | `form` `range` `places` |
| does not fill up to seven places | `eight-pages-at-the-start` | `places` |
| does not fill up to seven places | `a-hundred-pages-at-the-start` | `places` `numberNames` |
| does not fill up to seven places | `a-hundred-pages-at-the-end` | `places` |
| does not fill up to seven places | `as-many-places-on-every-page` | `readings` |
| puts a sign for a single page | `eight-pages-past-the-middle` | `places` |
| puts a sign for a single page | `a-hundred-pages-near-the-start` | `places` |
| puts a sign for a single page | `a-hundred-pages-near-the-end` | `places` |
| puts a sign for a single page | `as-many-places-on-every-page` | `readings` `places` |
| shows no sign | `the-focus-on-a-number-that-stays` | `places` |
| shows no sign | `the-focus-on-a-number-that-goes` | `places` |
| shows no sign | `eight-pages-at-the-start` | `places` |
| shows no sign | `eight-pages-past-the-middle` | `places` |
| shows no sign | `a-hundred-pages-at-the-start` | `places` |
| shows no sign | `a-hundred-pages-near-the-start` | `places` |
| shows no sign | `a-hundred-pages-in-the-middle` | `places` |
| shows no sign | `a-hundred-pages-near-the-end` | `places` |
| shows no sign | `a-hundred-pages-at-the-end` | `places` |
| shows no sign | `as-many-places-on-every-page` | `readings` `places` |
| shows no sign | `a-row-of-numbers-that-just-fits` | `places` |
| shows no sign | `no-room-for-the-numbers` | `readings` |
| shows no sign | `room-again` | `places` |
| shows no sign | `the-focus-when-the-numbers-go` | `readings` |
| shows no sign | `the-size-of-the-controls` | `places` |
| shows no sign | `the-names-for-styling` | `readings` |
| shows no sign | `a-very-large-total` | `places` |
| shows two pages on each side of the current one | `the-focus-on-a-number-that-stays` | `places` |
| shows two pages on each side of the current one | `the-focus-on-a-number-that-goes` | `places` |
| shows two pages on each side of the current one | `eight-pages-at-the-start` | `places` |
| shows two pages on each side of the current one | `eight-pages-past-the-middle` | `places` |
| shows two pages on each side of the current one | `a-hundred-pages-at-the-start` | `places` `numberNames` |
| shows two pages on each side of the current one | `a-hundred-pages-near-the-start` | `places` |
| shows two pages on each side of the current one | `a-hundred-pages-in-the-middle` | `places` `numberNames` |
| shows two pages on each side of the current one | `a-hundred-pages-near-the-end` | `places` |
| shows two pages on each side of the current one | `a-hundred-pages-at-the-end` | `places` |
| shows two pages on each side of the current one | `as-many-places-on-every-page` | `readings` `places` |
| shows two pages on each side of the current one | `a-press-on-the-current-number-and-on-the-sign` | `stops` |
| shows two pages on each side of the current one | `a-row-of-numbers-that-just-fits` | `places` |
| shows two pages on each side of the current one | `no-room-for-the-numbers` | `readings` |
| shows two pages on each side of the current one | `room-again` | `places` |
| shows two pages on each side of the current one | `the-focus-when-the-numbers-go` | `readings` |
| shows two pages on each side of the current one | `the-size-of-the-controls` | `places` |
| shows two pages on each side of the current one | `a-very-large-total` | `places` |
| shows numbers for a single page | `one-page-has-no-numbers` | `places` |
| shows numbers for a single page | `the-names-for-styling` | `pieces` |
| tells the sign | `a-hundred-pages-at-the-start` | `gapsTold` |
| tells the sign | `a-hundred-pages-in-the-middle` | `gapsTold` |
| lets the sign be pressed | `a-press-on-the-current-number-and-on-the-sign` | `events` `stops` |
| does not name the numbers | `two-pages` | `numberNames` |
| does not name the numbers | `a-hundred-pages-at-the-start` | `numberNames` |
| does not name the numbers | `a-hundred-pages-in-the-middle` | `numberNames` |
| does not mark the current number | `a-page-past-the-end` | `current` |
| does not mark the current number | `two-pages` | `current` |
| does not mark the current number | `seven-pages-at-the-start` | `current` |
| does not mark the current number | `seven-pages-at-the-end` | `current` |
| does not mark the current number | `eight-pages-at-the-start` | `current` |
| does not mark the current number | `eight-pages-past-the-middle` | `current` |
| does not mark the current number | `a-hundred-pages-at-the-start` | `current` |
| does not mark the current number | `a-hundred-pages-near-the-start` | `current` |
| does not mark the current number | `a-hundred-pages-in-the-middle` | `current` |
| does not mark the current number | `a-hundred-pages-near-the-end` | `current` |
| does not mark the current number | `a-hundred-pages-at-the-end` | `current` |
| does not mark the current number | `a-number-asks-for-its-page` | `current` |
| does not mark the current number | `the-numbers-are-links` | `current` |
| marks every number as current | `a-page-past-the-end` | `current` |
| marks every number as current | `two-pages` | `current` |
| marks every number as current | `seven-pages-at-the-start` | `current` |
| marks every number as current | `seven-pages-at-the-end` | `current` |
| marks every number as current | `eight-pages-at-the-start` | `current` |
| marks every number as current | `eight-pages-past-the-middle` | `current` |
| marks every number as current | `a-hundred-pages-at-the-start` | `current` |
| marks every number as current | `a-hundred-pages-near-the-start` | `current` |
| marks every number as current | `a-hundred-pages-in-the-middle` | `current` |
| marks every number as current | `a-hundred-pages-near-the-end` | `current` |
| marks every number as current | `a-hundred-pages-at-the-end` | `current` |
| marks every number as current | `a-number-asks-for-its-page` | `current` |
| marks every number as current | `the-numbers-are-links` | `current` |
| sends an event for a press on the current number | `a-press-on-the-current-number-and-on-the-sign` | `events` |
| keeps the numbers when the row does not fit | `no-room-for-the-numbers` | `places` |
| keeps the numbers when the row does not fit | `room-again` | `readings` |
| keeps the numbers when the row does not fit | `the-focus-when-the-numbers-go` | `places` `focused` |
| keeps the numbers when the row does not fit | `the-focus-when-the-numbers-go-on-the-last-page` | `places` `focused` |
| drops the numbers when the row just fits | `a-row-of-numbers-that-just-fits` | `places` |
| does not bring the numbers back | `room-again` | `places` |
| loses the focus when the numbers go | `the-focus-when-the-numbers-go` | `focused` |
| loses the focus when the numbers go | `the-focus-when-the-numbers-go-on-the-last-page` | `focused` |
| gives the focus to Previous when the numbers go | `the-focus-when-the-numbers-go` | `focused` |
| gives the focus to Next when the numbers go on the last page | `the-focus-when-the-numbers-go-on-the-last-page` | `focused` |
| does not warn about numbers without a total | `numbered-without-a-total` | `warned` |
| shows numbers without a total | `numbered-without-a-total` | `places` |
| never shows numbers | `a-page-past-the-end` | `current` |
| never shows numbers | `the-focus-on-a-number-that-stays` | `readings` `places` `focused` |
| never shows numbers | `the-focus-on-a-number-that-goes` | `readings` `places` `focused` |
| never shows numbers | `two-pages` | `places` `numberNames` `current` |
| never shows numbers | `seven-pages-at-the-start` | `places` `current` |
| never shows numbers | `seven-pages-at-the-end` | `places` `current` |
| never shows numbers | `eight-pages-at-the-start` | `places` `current` |
| never shows numbers | `eight-pages-past-the-middle` | `places` `current` |
| never shows numbers | `a-hundred-pages-at-the-start` | `places` `numberNames` `current` |
| never shows numbers | `a-hundred-pages-near-the-start` | `places` `current` |
| never shows numbers | `a-hundred-pages-in-the-middle` | `places` `numberNames` `current` |
| never shows numbers | `a-hundred-pages-near-the-end` | `places` `current` |
| never shows numbers | `a-hundred-pages-at-the-end` | `places` `current` |
| never shows numbers | `as-many-places-on-every-page` | `readings` `places` |
| never shows numbers | `one-page-has-no-numbers` | `readings` |
| never shows numbers | `a-number-asks-for-its-page` | `events` `current` |
| never shows numbers | `a-press-on-the-current-number-and-on-the-sign` | `stops` |
| never shows numbers | `the-numbers-are-links` | `numberGoes` `current` |
| never shows numbers | `a-row-of-numbers-that-just-fits` | `places` |
| never shows numbers | `no-room-for-the-numbers` | `readings` |
| never shows numbers | `room-again` | `places` |
| never shows numbers | `the-focus-when-the-numbers-go` | `readings` `focused` |
| never shows numbers | `the-focus-when-the-numbers-go-on-the-last-page` | `readings` `focused` |
| never shows numbers | `numbered-without-a-total` | `warned` |
| never shows numbers | `the-size-of-the-controls` | `places` |
| never shows numbers | `the-names-for-styling` | `readings` |
| never shows numbers | `a-very-large-total` | `places` |
| reads the label as markup | `a-label-with-markup-stays-words` | `landmark` `noElement` |
| draws what is pressed smaller than a control | `the-size-of-the-controls` | `smallTargets` |
| gives the part no name for styling | `the-names-for-styling` | `readings` `pieces` |
| gives the range no name for styling | `the-names-for-styling` | `readings` `pieces` |
| gives previous no name for styling | `the-names-for-styling` | `readings` |
| gives next no name for styling | `the-names-for-styling` | `readings` |
| gives the numbers no name for styling | `the-names-for-styling` | `readings` |
| gives the sign no name for styling | `the-names-for-styling` | `readings` |
| makes buttons although there is a param | `a-query-with-signs-in-a-value` | `goes` |
| makes buttons although there is a param | `the-old-parameter-in-another-spelling` | `goes` |
| drops the rest of the query | `a-query-with-signs-in-a-value` | `goes` |
| drops the rest of the query | `the-old-parameter-in-another-spelling` | `goes` |
| adds the parameter beside the old one | `a-query-with-signs-in-a-value` | `goes` |
| adds the parameter beside the old one | `the-old-parameter-in-another-spelling` | `goes` |
| ends the query at a second question mark | `a-query-with-signs-in-a-value` | `goes` |
| knows the old parameter only by its plain spelling | `the-old-parameter-in-another-spelling` | `goes` |
| draws nothing for a very large total | `a-very-large-total` | `form` `range` `places` |
| makes links that lead to another site | `the-controls-are-links` | `goes` |
| makes links that lead to another site | `a-link-without-a-query` | `goes` |
| makes links that lead to another site | `a-parameter-of-another-name` | `goes` |
| makes links that lead to another site | `a-query-with-signs-in-a-value` | `goes` |
| makes links that lead to another site | `the-old-parameter-in-another-spelling` | `goes` |
| makes links that lead to another site | `following-a-link-sends-no-event` | `followed` |
| makes links that lead to another site | `a-link-that-is-not-available` | `goes` |
| makes links that lead to another site | `the-focus-on-a-link-that-turns-unavailable` | `readings` `goes` |
| makes links that lead to another site | `the-numbers-are-links` | `numberGoes` |
| holds the focus when Tab is pressed | `the-first-page` | `stops` |
| holds the focus when Tab is pressed | `a-middle-page` | `stops` |
| holds the focus when Tab is pressed | `the-last-page` | `stops` |
| holds the focus when Tab is pressed | `a-link-that-is-not-available` | `stops` |
| holds the focus when Tab is pressed | `a-press-on-the-current-number-and-on-the-sign` | `stops` |
| makes buttons although there is a param | `a-query-with-an-ampersand-in-a-value` | `goes` |
| drops the rest of the query | `a-query-with-an-ampersand-in-a-value` | `goes` |
| adds the parameter beside the old one | `a-query-with-an-ampersand-in-a-value` | `goes` |
| writes a value back without its encoding | `a-query-with-an-ampersand-in-a-value` | `goes` |
| makes links that lead to another site | `a-query-with-an-ampersand-in-a-value` | `goes` |
| makes buttons although there is a param | `a-query-with-a-number-sign-and-a-percent-sign` | `goes` |
| drops the rest of the query | `a-query-with-a-number-sign-and-a-percent-sign` | `goes` |
| adds the parameter beside the old one | `a-query-with-a-number-sign-and-a-percent-sign` | `goes` |
| writes a value back without its encoding | `a-query-with-a-number-sign-and-a-percent-sign` | `goes` |
| writes a number sign back without its encoding | `a-query-with-a-number-sign-and-a-percent-sign` | `goes` |
| makes links that lead to another site | `a-query-with-a-number-sign-and-a-percent-sign` | `goes` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input,
and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`paginationSuite` from `@webeverything/conformance-vectors`. Presses, keys, focus, widths and what is seen need a real
browser; elsewhere report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| PG-1 | `with-a-total` `without-a-total` `a-page-that-cannot-be-read` `a-page-size-that-cannot-be-read` `a-page-size-of-0` `a-total-that-cannot-be-read` `page-0` `a-page-past-the-end` `page-and-total-set-in-one-turn` `total-and-page-set-in-one-turn` `numbered-without-a-total` | what a warning says; a `total` or a `page-size` below 0; no `page` or no `page-size` at all, which the rules do not settle |
| PG-2 | `the-first-page` `a-middle-page` `the-last-page` `one-page` `a-total-of-0` `no-label` `the-focus-on-next-when-it-turns-unavailable` `the-focus-on-previous-when-it-turns-unavailable` `the-controls-that-go-take-the-focus-with-them` `a-total-of-0-takes-the-focus-with-it` `the-last-page-without-a-total` `last-counts-for-nothing-with-a-total` `the-size-of-the-controls` | where the parts stand among one another; a part that was never drawn because its total was 0 and gets one later; a one-page part without `label`; that several on one page have a `label` each: the page's duty |
| PG-3 | `a-full-page` `a-short-last-page` `one-record-on-the-last-page` `a-page-without-a-total` `the-last-page-without-a-total-says-from` `one-page-without-a-total` `thousands-in-english` `thousands-in-german` | the words for "of" and "from" in other languages; which dash another language writes |
| PG-4 | `a-press-asks-and-changes-nothing` `previous-asks-for-the-page-before` `two-presses-before-the-host-answers` `the-host-sets-the-page` `the-event-bubbles` | `Space` on a button; a press on the number control of the page asked for and not yet shown |
| PG-5 | `the-controls-are-links` `a-link-without-a-query` `a-parameter-of-another-name` `a-query-with-signs-in-a-value` `a-query-with-an-ampersand-in-a-value` `a-query-with-a-number-sign-and-a-percent-sign` `the-old-parameter-in-another-spelling` `following-a-link-sends-no-event` `the-page-cancels-the-click` `a-link-that-is-not-available` `the-focus-on-a-link-that-turns-unavailable` | a modifier key, a new tab and the middle button, which are the platform's; a router that follows a link in place; a press on the current number in link form |
| PG-6 | `the-first-drawing-says-nothing` `a-change-is-said-once` `the-same-value-says-nothing` `a-new-page-size-is-said` `a-new-total-is-said` `a-change-without-a-total-is-said` `the-focus-stays-on-next-to-the-last-page` `the-focus-elsewhere-stays` `the-focus-on-a-number-that-stays` `the-focus-on-a-number-that-goes` | the words of what is said without a total, beyond its numbers; what is said when a change leaves only the range or nothing, or when only `last` changes |
| PG-7 | `two-pages` `seven-pages-at-the-start` `seven-pages-at-the-end` `eight-pages-at-the-start` `eight-pages-past-the-middle` `a-hundred-pages-at-the-start` `a-hundred-pages-near-the-start` `a-hundred-pages-in-the-middle` `a-hundred-pages-near-the-end` `a-hundred-pages-at-the-end` `as-many-places-on-every-page` `one-page-has-no-numbers` `a-number-asks-for-its-page` `a-press-on-the-current-number-and-on-the-sign` `the-numbers-are-links` `a-row-of-numbers-that-just-fits` `no-room-for-the-numbers` `room-again` `the-focus-when-the-numbers-go` `the-focus-when-the-numbers-go-on-the-last-page` `numbered-without-a-total` `a-very-large-total` | the order of the controls with `Tab` beyond Previous, the numbers, Next; a place that changes while the text size or the typeface changes; a width within one unit of `needed`; how the sign looks |
| PG-8 | `a-label-with-markup-stays-words` `the-size-of-the-controls` `the-names-for-styling` `a-hundred-pages-in-the-middle` | that nothing is hidden by the page (PP-3), and colours and dark pages (PP-5): both are asked of the page that styles the part, and need the page's theme |
