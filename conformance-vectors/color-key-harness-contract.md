# Colour key: how to grade an implementation

Suite: `color-key.vectors.ts`, rules CK-1 to CK-11 of the Colour Key page. A case asks only for what a reader, a
developer or a page can observe, and for the `data-` names that the page gives. It never asks for class names or a markup
shape.

## Words

An **entry** is one record as the key lists it: a **sign** and **words**, then perhaps a figure. Entries are counted from
zero, in the order in which they stand. A list "per entry" has one item for each entry. **Told** means given to assistive
technology. The **names** of an entry are the `data-` names by which a page draws a mark like its sign.

The colour names are `neutral`, `info`, `success`, `warning`, `error` and `series-1` to `series-6`. Before the case the
driver gives each of them a colour of its own, in the way the implementation takes colours, and reads back from the
drawing which one a sign is drawn in.

## Steps

- `render`: build one part with `attributes` (attribute name to text; none where it is empty) and `properties` (the
  lists), all set before the element is connected, and wait until it is drawn. The page's language is `en` and its
  address is `https://page.example/reports/`. Give each build its own copy of the lists. `room` is one of the words of
  the next section, and `all` where the step has none. `others` are elements of the page outside the part, each with its
  `id` and its `words`, seen, and there before the part is connected. With `tree: "shadow"` the part stands in a tree of
  its own inside the document (on the web a shadow root): each of the `others` stands in that tree, except one with
  `in: "document"`, which stands in the document outside it.
- `change`: the page sets the `attributes` of the part to these texts, takes away one that is `null`, lets its turn end
  and waits until the part is drawn.
- `put`: the page adds the element `other`, one like those of `others`, outside the part.
- `room`: the width of the place becomes `to`. Wait until the part is drawn.
- `note`: read the keys named in `keys` now, and keep them for `noted`.
- `set`: the page sets the property `property` to `to`, then lets its turn end and waits until the part is drawn.
- `together`: the `steps` in it are done in one turn of the page's script, without waiting between them, also not after
  a `render`.
- `focus`: put the keyboard focus on the link of the entry `entry`.
- `colours`: with `to: "forced"`, turn on the system's forced colours (on the web the `forced-colors` mode), which put a
  small set of the reader's colours in place of the page's. With `scheme: "dark"` the reader's colours are light on a
  dark surface; without it, dark on a light one. Before the step the page is light on a light surface.

A step with nothing to act on is still tried, and then does nothing.

## Room

The driver measures the entries of the case and sets the width of the place from them.

| `room` | Width of the place |
|---|---|
| `all` | enough for every entry to stand side by side on one line |
| `2` | enough for any two entries that follow each other to stand side by side, and not enough for any three |
| `1` | enough for the widest entry, and not enough for any two side by side |
| `word` | narrower than the longest word of the case, at least 320 CSS pixels wide or the platform's small screen; a driver makes sure that the long word does not fit on one line of it |

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`, and never from what the part says about itself without comparing it with what is drawn. Prove the
driver first: for each key, one faulty sample that breaks that key MUST fail. A case with a key that a driver cannot read
is reported as incomplete, naming each such key, and never as passed.

| Key | The driver returns |
|---|---|
| `list` | whether assistive technology gets the entries as a list, also a list with no entry |
| `name` | the name that assistive technology gets for that list, or `null` when it has none |
| `nameSeen` | whether that name is also written where every reader sees it; `false` when there is no name |
| `items` | how many entries the list holds, as told; `0` when the entries are told as no list |
| `words` | per entry, its label as written, or `null` where the label is said to be missing |
| `labelWhy` | per entry, the reason said for a missing label: `hidden`, `unknown` or `none`; `null` where the label is written, and where nothing is said for it |
| `shapes` | per entry, the shape of the sign as drawn: `fill`, `line`, `dashed`, `dotted`, `band`, `point`, `glyph` or `gap`; `null` when no sign is seen |
| `flat` | per entry with a `line`, `dashed` or `dotted` sign, whether its stroke is drawn wider than it is high; `null` for every other entry |
| `alike` | per entry, the place of the first entry whose sign, as drawn and with all colour left out, looks the same as its own; `null` when no sign is seen |
| `numbers` | per entry, the number that its sign shows, or `null`; a sign of the page's own is not a number |
| `own` | per entry, the characters that the page gave as its own sign and that are seen on the entry's sign, as one text, or `null` when none of them are seen there; where they are the entry's own number, the driver also reads whether the entry names an own sign (CK-5) |
| `ground` | per entry with a sign of the page's own seen on its sign, the place of the first such entry whose sign, with all colour and those characters left out, looks the same as its own; `null` for every other entry |
| `readable` | per entry whose sign has a number or a sign of the page's own to show, whether it is seen and its contrast with what it stands on is at least 4.5:1; `null` for an entry with neither. For a sign of the page's own before forced colours, measure on a build of the case in which the driver gave no colours, so that the implementation's own are read |
| `warned` | whether the developer had at least one warning from the part when it was first drawn |
| `surface` | `light` or `dark`: whether what the key stands on, as drawn, is lighter or darker than the words on it |
| `colour` | per entry, the colour name whose colour the sign is drawn in, or `null` when it is drawn in none of them, as under forced colours, or when there is no sign; a sign of a gap returns `null` |
| `names` | per entry, the `data-mark`, `data-series`, `data-pattern`, `data-sign`, `data-tone`, `data-missing` and `data-own-sign` that it carries, each with its value, and no name that it does not carry |
| `together` | per entry with a sign, whether the sign stands before the first word, on the same line; `null` when no sign is seen |
| `records` | per entry, the record number that it carries (`data-record`) |
| `warnings` | how many warnings the part gave the developer when it was first drawn |
| `figures` | per entry, the figure written after the words (a number when it is digits alone or with group signs, else the text), or `null` when none is written |
| `why` | per entry, the reason said for a figure that is not written: `hidden`, `unknown`, `none`, `unreadable` or `unread`; `null` when a figure is written, and when nothing is said |
| `partial` | per entry, `[used, of]` of the partial count beside the figure or in its place, or `null` |
| `links` | per entry, the full address that its words lead to, or `null` when they are no link |
| `origins` | per entry, the origin written beside the words, or `null` |
| `notAllowed` | per entry, whether it says that its link is not allowed |
| `misnamed` | per entry, whether it says that the text names another address |
| `stops` | what the keyboard stops at inside the part, in order: for each stop the place of the entry whose link it is, or `other` |
| `bigEnough` | per link, in order, whether what can be pressed for it is at least 24 by 24 CSS pixels |
| `beyondWords` | how many links hold a sign or a figure, so that pressing it follows the link |
| `noHandle` | per link, in order, whether following it gives the target no handle on the page and no referrer beyond the origin |
| `signsTold` | how many signs assistive technology finds anything of: a picture, a name, a role or a text |
| `wordsTold` | per entry, whether what assistive technology gets for it holds the words that are seen, also the words for a missing label |
| `lines` | the places of the entries that stand on each line of the key, line by line |
| `seen` | whether every word of every entry is seen whole, none cut off or covered |
| `sideways` | whether the part or the page scrolls sideways |
| `inPlace` | whether the list is the one that was there at the first drawing: it was not taken out and put in anew |
| `redraws` | how many times, after the first drawing, what the part shows was drawn anew. Every change that can be observed counts, also one that another replaces in the same turn. The driver does not only look when the turn has ended: it keeps a record of the changes as they are made (on the web, for instance, a `MutationObserver` that keeps what was there before). It reads that record after each step of a `together`, at once and again in a microtask queued behind the step, without waiting, and once more when the part is drawn. Each reading that holds a change to what is shown counts one. Where one reading shows that a word, a figure or a sign was written and then taken away or written over, that earlier drawing counts too |
| `focus` | the place of the entry whose link has the keyboard focus, `part` when the part itself has it, or `null` when the focus is on neither |
| `noElement` | the expected element names of which the part has no element made from a text of the page |
| `nowhere` | the expected texts found nowhere in the part: not in its words, its names, a label, a title, an address or a `data-` attribute, nor in anything that assistive technology is told, as a name, a description or an announcement |
| `noted` | the keys of the `note` step, as they were read then, under their names |

**Web only:** `names`, `records`, `noElement`, `inPlace`.

## Faulty samples

Each sample MUST fail, in every case of its lines, exactly the keys of that line, and MUST pass every case for which it
has no line.

| Faulty sample | Cases | Keys |
|---|---|---|
| draws the entries as loose text | `a-list-with-its-name` | `list` `items` |
| draws the entries as loose text | `without-a-label` | `list` `items` |
| draws the entries as loose text | `no-entry` | `list` |
| draws the entries as loose text | `nine-fills-the-ninth-shows-a-number` | `items` |
| draws the entries as loose text | `figures-after-the-words` | `items` |
| draws the entries as loose text | `a-missing-label` | `items` |
| draws the entries as loose text | `a-list-set-anew` | `noted` `items` |
| gives the list no name | `a-list-with-its-name` | `name` `nameSeen` |
| gives the list no name | `no-entry` | `name` |
| gives the list no name | `markup-is-text` | `name` |
| tells the name without showing it | `a-list-with-its-name` | `nameSeen` |
| makes up a name for a list without one | `without-a-label` | `name` `nameSeen` |
| says nothing to the developer about a missing name | `without-a-label` | `warnings` |
| leaves out a list with no entry | `no-entry` | `list` |
| sorts the entries by their words | `a-list-with-its-name` | `words` |
| sorts the entries by their words | `without-a-label` | `words` |
| sorts the entries by their words | `each-shape` | `shapes` `flat` `colour` `names` |
| sorts the entries by their words | `an-unknown-shape` | `words` `shapes` `colour` `names` `together` |
| sorts the entries by their words | `an-unknown-tone` | `words` `shapes` `colour` `names` `together` |
| sorts the entries by their words | `series-zero` | `words` `shapes` `colour` `names` `together` |
| sorts the entries by their words | `series-one-and-a-half` | `words` `shapes` `colour` `names` `together` |
| sorts the entries by their words | `series-as-a-text` | `words` `shapes` `colour` `names` `together` |
| sorts the entries by their words | `a-glyph-without-a-tone` | `words` `shapes` `colour` `names` `together` |
| sorts the entries by their words | `two-fills-with-two-colours` | `colour` `names` |
| sorts the entries by their words | `two-bands-with-two-colours` | `names` |
| sorts the entries by their words | `one-line-shows-no-number` | `shapes` `names` |
| sorts the entries by their words | `two-lines-show-numbers` | `shapes` `numbers` `names` |
| sorts the entries by their words | `dashed-dotted-and-points-twice` | `numbers` `names` |
| sorts the entries by their words | `one-tone-and-one-shape-twice` | `numbers` `names` |
| sorts the entries by their words | `glyphs-of-two-tones` | `alike` `colour` `names` |
| sorts the entries by their words | `a-tone-gives-the-colour-before-a-series` | `colour` `names` |
| sorts the entries by their words | `the-same-with-colours-taken-away` | `noted` `shapes` `numbers` |
| sorts the entries by their words | `five-gaps-have-five-signs` | `names` |
| sorts the entries by their words | `one-reason-has-one-sign-wherever-it-stands` | `alike` `numbers` `names` |
| sorts the entries by their words | `a-gap-with-no-reason` | `words` `shapes` `names` |
| sorts the entries by their words | `a-gap-whose-reason-cannot-be-read` | `shapes` `names` |
| sorts the entries by their words | `figures-after-the-words` | `words` `figures` `why` |
| sorts the entries by their words | `a-hidden-figure` | `figures` `why` |
| sorts the entries by their words | `unknown-and-unreadable-figures` | `why` |
| sorts the entries by their words | `a-partial-figure` | `figures` `why` `partial` |
| sorts the entries by their words | `the-hosts-wording` | `figures` `why` |
| sorts the entries by their words | `a-gap-figure-not-read` | `figures` `why` |
| sorts the entries by their words | `a-gap-figure-unreadable` | `why` |
| sorts the entries by their words | `a-missing-label` | `words` `labelWhy` |
| sorts the entries by their words | `a-good-link` | `links` `stops` `words` `figures` |
| sorts the entries by their words | `where-a-link-leads` | `links` `origins` `misnamed` |
| sorts the entries by their words | `a-refused-link` | `notAllowed` `words` |
| sorts the entries by their words | `forced-colours-in-the-dark` | `noted` `shapes` `numbers` |
| sorts the entries by their words | `a-list-set-anew` | `noted` |
| sorts the entries by their words | `a-shape-set-anew` | `noted` `numbers` `names` |
| sorts the entries by their words | `several-changes-in-one-turn` | `noted` |
| sorts the entries by their words | `two-changes-in-two-turns` | `noted` |
| sorts the entries by their words | `the-focus-stays-with-its-key` | `words` |
| sorts the entries by their words | `without-keys-the-same-link-and-name` | `focus` |
| sorts the entries by their words | `a-gone-record-leaves-the-focus-on-the-part` | `focus` |
| sorts the entries by their words | `the-same-link-alone-when-one-entry-has-it` | `words` |
| sorts the entries by their words | `a-link-refused-anew` | `noted` `links` `notAllowed` `stops` `focus` |
| puts the sign after the words | `a-list-with-its-name` | `together` |
| puts the sign after the words | `an-unknown-shape` | `together` |
| puts the sign after the words | `an-unknown-tone` | `together` |
| puts the sign after the words | `series-zero` | `together` |
| puts the sign after the words | `series-one-and-a-half` | `together` |
| puts the sign after the words | `series-as-a-text` | `together` |
| puts the sign after the words | `a-glyph-without-a-tone` | `together` |
| puts the sign after the words | `the-same-with-colours-taken-away` | `together` |
| puts the sign after the words | `room-for-all` | `together` |
| puts the sign after the words | `entries-wrap` | `together` |
| puts the sign after the words | `one-entry-a-line` | `together` |
| puts the sign after the words | `a-very-long-word` | `together` |
| draws a fill for every shape | `each-shape` | `shapes` `flat` `names` |
| draws a fill for every shape | `a-glyph-without-a-tone` | `shapes` `colour` `names` `together` `warnings` |
| draws a fill for every shape | `two-bands-with-two-colours` | `shapes` `names` |
| draws a fill for every shape | `one-line-shows-no-number` | `shapes` `names` |
| draws a fill for every shape | `two-lines-show-numbers` | `shapes` `numbers` `names` |
| draws a fill for every shape | `dashed-dotted-and-points-twice` | `numbers` `names` |
| draws a fill for every shape | `one-tone-and-one-shape-twice` | `numbers` `names` |
| draws a fill for every shape | `glyphs-of-two-tones` | `shapes` `alike` `names` |
| draws a fill for every shape | `the-same-with-colours-taken-away` | `noted` `shapes` `numbers` |
| draws a fill for every shape | `five-gaps-have-five-signs` | `shapes` `colour` `names` |
| draws a fill for every shape | `a-gap-reads-the-reason-as-a-value-does` | `names` |
| draws a fill for every shape | `one-reason-has-one-sign-wherever-it-stands` | `alike` `numbers` `names` |
| draws a fill for every shape | `a-gap-with-no-reason` | `shapes` `names` `warnings` |
| draws a fill for every shape | `a-gap-whose-reason-cannot-be-read` | `shapes` `names` `warnings` |
| draws a fill for every shape | `a-gap-figure-not-read` | `why` |
| draws a fill for every shape | `a-gap-figure-unreadable` | `why` |
| draws a fill for every shape | `forced-colours-in-the-dark` | `noted` `shapes` `numbers` `readable` |
| draws a fill for every shape | `a-shape-set-anew` | `noted` `shapes` `numbers` `names` |
| draws a band as a fill | `each-shape` | `shapes` `names` |
| draws a band as a fill | `two-bands-with-two-colours` | `shapes` `names` |
| draws a line upright as the picture has it | `each-shape` | `flat` |
| draws an unknown shape as a fill | `an-unknown-shape` | `shapes` `colour` `names` `together` `warnings` |
| draws an unknown tone as neutral | `an-unknown-tone` | `shapes` `colour` `names` `together` `warnings` |
| rounds a series to a colour | `series-zero` | `shapes` `colour` `names` `together` `warnings` |
| rounds a series to a colour | `series-one-and-a-half` | `shapes` `colour` `names` `together` `warnings` |
| reads a series out of a text | `series-as-a-text` | `shapes` `colour` `names` `together` `warnings` |
| draws a glyph without a tone as neutral | `a-glyph-without-a-tone` | `shapes` `colour` `names` `together` `warnings` |
| warns about nothing | `without-a-label` | `warnings` |
| warns about nothing | `an-unknown-shape` | `warnings` |
| warns about nothing | `an-unknown-tone` | `warnings` |
| warns about nothing | `series-zero` | `warnings` |
| warns about nothing | `series-one-and-a-half` | `warnings` |
| warns about nothing | `series-as-a-text` | `warnings` |
| warns about nothing | `a-glyph-without-a-tone` | `warnings` |
| warns about nothing | `a-gap-with-no-reason` | `warnings` |
| warns about nothing | `a-gap-whose-reason-cannot-be-read` | `warnings` |
| warns twice for one entry | `without-a-label` | `warnings` |
| warns twice for one entry | `an-unknown-shape` | `warnings` |
| warns twice for one entry | `an-unknown-tone` | `warnings` |
| warns twice for one entry | `series-zero` | `warnings` |
| warns twice for one entry | `series-one-and-a-half` | `warnings` |
| warns twice for one entry | `series-as-a-text` | `warnings` |
| warns twice for one entry | `a-glyph-without-a-tone` | `warnings` |
| warns twice for one entry | `a-gap-with-no-reason` | `warnings` |
| warns twice for one entry | `a-gap-whose-reason-cannot-be-read` | `warnings` |
| counts series from zero | `series-zero` | `shapes` `colour` `names` `together` `warnings` |
| counts series from zero | `series-one-and-a-half` | `colour` `names` |
| counts series from zero | `series-as-a-text` | `colour` `names` |
| counts series from zero | `series-counts-from-one` | `colour` `names` |
| counts series from zero | `series-above-six-starts-again` | `colour` `names` |
| counts series from zero | `a-tone-gives-the-colour-before-a-series` | `colour` `names` |
| refuses a series above six | `series-above-six-starts-again` | `colour` `names` `warnings` |
| goes on counting colours above six | `series-above-six-starts-again` | `colour` |
| goes on counting colours above six | `eight-fills-show-no-number` | `colour` |
| goes on counting colours above six | `nine-fills-the-ninth-shows-a-number` | `colour` |
| tells two fills apart by colour alone | `each-shape` | `names` |
| tells two fills apart by colour alone | `an-unknown-shape` | `names` |
| tells two fills apart by colour alone | `an-unknown-tone` | `names` |
| tells two fills apart by colour alone | `series-zero` | `names` |
| tells two fills apart by colour alone | `series-one-and-a-half` | `names` |
| tells two fills apart by colour alone | `series-as-a-text` | `names` |
| tells two fills apart by colour alone | `a-glyph-without-a-tone` | `names` |
| tells two fills apart by colour alone | `series-counts-from-one` | `names` |
| tells two fills apart by colour alone | `series-above-six-starts-again` | `names` |
| tells two fills apart by colour alone | `two-fills-with-two-colours` | `alike` `names` |
| tells two fills apart by colour alone | `eight-fills-show-no-number` | `alike` |
| tells two fills apart by colour alone | `nine-fills-the-ninth-shows-a-number` | `alike` `numbers` `names` |
| tells two fills apart by colour alone | `one-line-shows-no-number` | `names` |
| tells two fills apart by colour alone | `two-lines-show-numbers` | `names` |
| tells two fills apart by colour alone | `one-tone-and-one-shape-twice` | `alike` `names` |
| tells two fills apart by colour alone | `a-tone-gives-the-colour-before-a-series` | `names` |
| tells two fills apart by colour alone | `the-same-with-colours-taken-away` | `noted` `alike` |
| tells two fills apart by colour alone | `one-reason-has-one-sign-wherever-it-stands` | `alike` `numbers` `names` |
| tells two fills apart by colour alone | `a-gap-with-no-reason` | `names` |
| tells two fills apart by colour alone | `a-gap-whose-reason-cannot-be-read` | `names` |
| leaves the pattern out of the names | `each-shape` | `names` |
| leaves the pattern out of the names | `an-unknown-shape` | `names` |
| leaves the pattern out of the names | `an-unknown-tone` | `names` |
| leaves the pattern out of the names | `series-zero` | `names` |
| leaves the pattern out of the names | `series-one-and-a-half` | `names` |
| leaves the pattern out of the names | `series-as-a-text` | `names` |
| leaves the pattern out of the names | `a-glyph-without-a-tone` | `names` |
| leaves the pattern out of the names | `series-counts-from-one` | `names` |
| leaves the pattern out of the names | `series-above-six-starts-again` | `names` |
| leaves the pattern out of the names | `two-fills-with-two-colours` | `names` |
| leaves the pattern out of the names | `two-bands-with-two-colours` | `names` |
| leaves the pattern out of the names | `nine-fills-the-ninth-shows-a-number` | `names` |
| leaves the pattern out of the names | `one-line-shows-no-number` | `names` |
| leaves the pattern out of the names | `two-lines-show-numbers` | `names` |
| leaves the pattern out of the names | `one-tone-and-one-shape-twice` | `names` |
| leaves the pattern out of the names | `a-tone-gives-the-colour-before-a-series` | `names` |
| leaves the pattern out of the names | `one-reason-has-one-sign-wherever-it-stands` | `names` |
| leaves the pattern out of the names | `a-gap-with-no-reason` | `names` |
| leaves the pattern out of the names | `a-gap-whose-reason-cannot-be-read` | `names` |
| tells two bands apart by colour alone | `each-shape` | `names` |
| tells two bands apart by colour alone | `two-bands-with-two-colours` | `alike` `names` |
| starts the patterns again after the eighth | `nine-fills-the-ninth-shows-a-number` | `alike` `numbers` `names` |
| starts the patterns again after the eighth | `one-reason-has-one-sign-wherever-it-stands` | `alike` `numbers` `names` |
| numbers every fill | `each-shape` | `names` `numbers` |
| numbers every fill | `an-unknown-shape` | `names` |
| numbers every fill | `an-unknown-tone` | `names` |
| numbers every fill | `series-zero` | `names` |
| numbers every fill | `series-one-and-a-half` | `names` |
| numbers every fill | `series-as-a-text` | `names` |
| numbers every fill | `a-glyph-without-a-tone` | `names` |
| numbers every fill | `series-counts-from-one` | `names` |
| numbers every fill | `series-above-six-starts-again` | `names` |
| numbers every fill | `two-fills-with-two-colours` | `numbers` `names` |
| numbers every fill | `two-bands-with-two-colours` | `numbers` `names` |
| numbers every fill | `eight-fills-show-no-number` | `numbers` |
| numbers every fill | `nine-fills-the-ninth-shows-a-number` | `numbers` `names` |
| numbers every fill | `one-line-shows-no-number` | `numbers` `names` |
| numbers every fill | `two-lines-show-numbers` | `numbers` `names` |
| numbers every fill | `one-tone-and-one-shape-twice` | `numbers` `names` |
| numbers every fill | `a-tone-gives-the-colour-before-a-series` | `names` |
| numbers every fill | `the-same-with-colours-taken-away` | `numbers` |
| numbers every fill | `one-reason-has-one-sign-wherever-it-stands` | `numbers` `names` |
| numbers every fill | `a-gap-with-no-reason` | `names` |
| numbers every fill | `a-gap-whose-reason-cannot-be-read` | `names` |
| numbers every fill | `a-shape-set-anew` | `noted` |
| numbers a single line | `each-shape` | `names` `numbers` |
| numbers a single line | `one-line-shows-no-number` | `numbers` `names` |
| numbers a single line | `a-shape-set-anew` | `noted` |
| tells two lines apart by colour alone | `two-lines-show-numbers` | `numbers` `alike` `names` |
| tells two lines apart by colour alone | `one-tone-and-one-shape-twice` | `alike` `numbers` `names` |
| tells two lines apart by colour alone | `the-same-with-colours-taken-away` | `noted` `alike` `numbers` |
| tells two lines apart by colour alone | `forced-colours-in-the-dark` | `noted` `numbers` `readable` `alike` |
| tells two lines apart by colour alone | `a-shape-set-anew` | `numbers` `names` |
| numbers no points, dashes or dots | `dashed-dotted-and-points-twice` | `numbers` `alike` `names` |
| numbers no points, dashes or dots | `forced-colours-in-the-dark` | `noted` `numbers` `readable` `alike` |
| gives two entries of one tone one sign | `one-tone-and-one-shape-twice` | `alike` `numbers` `names` |
| numbers glyphs | `each-shape` | `names` `numbers` |
| numbers glyphs | `glyphs-of-two-tones` | `alike` `numbers` `names` |
| numbers glyphs | `the-same-with-colours-taken-away` | `numbers` |
| draws one glyph for every tone | `glyphs-of-two-tones` | `alike` |
| lets the series win over the tone | `a-tone-gives-the-colour-before-a-series` | `colour` |
| takes the colour from the place and not the tone | `two-fills-with-two-colours` | `colour` |
| takes the colour from the place and not the tone | `one-tone-and-one-shape-twice` | `colour` |
| takes the colour from the place and not the tone | `a-tone-gives-the-colour-before-a-series` | `colour` |
| keeps its own colours when others are forced | `the-same-with-colours-taken-away` | `colour` |
| keeps its own colours when others are forced | `forced-colours-in-the-dark` | `colour` |
| loses its fills when colours are forced | `the-same-with-colours-taken-away` | `shapes` `alike` `together` |
| loses its patterns when colours are forced | `the-same-with-colours-taken-away` | `alike` |
| loses its patterns when colours are forced | `forced-colours-in-the-dark` | `alike` |
| draws one sign for every gap | `five-gaps-have-five-signs` | `alike` |
| draws one sign for every gap | `a-gap-reads-the-reason-as-a-value-does` | `alike` |
| draws what was not read as no value | `five-gaps-have-five-signs` | `alike` `names` |
| draws what is unreadable as no value | `five-gaps-have-five-signs` | `alike` `names` |
| reads only the word hidden | `a-gap-reads-the-reason-as-a-value-does` | `names` |
| takes any word as a reason | `a-gap-reads-the-reason-as-a-value-does` | `names` |
| numbers a gap by its place | `the-same-with-colours-taken-away` | `numbers` |
| numbers a gap by its place | `five-gaps-have-five-signs` | `numbers` `names` |
| numbers a gap by its place | `a-gap-reads-the-reason-as-a-value-does` | `names` |
| numbers a gap by its place | `one-reason-has-one-sign-wherever-it-stands` | `alike` `numbers` `names` |
| draws a gap with no reason as no value | `a-gap-with-no-reason` | `shapes` `names` `warnings` |
| draws a gap with no reason as no value | `a-gap-whose-reason-cannot-be-read` | `shapes` `names` `warnings` |
| reads a text as a reason | `a-gap-whose-reason-cannot-be-read` | `shapes` `names` `warnings` |
| takes a missing figure for zero | `figures-after-the-words` | `figures` `why` |
| takes a missing figure for zero | `unknown-and-unreadable-figures` | `figures` `why` |
| takes a missing figure for zero | `a-partial-figure` | `figures` `why` |
| takes a missing figure for zero | `a-gap-figure-not-read` | `figures` `why` |
| takes a missing figure for zero | `a-gap-figure-unreadable` | `figures` `why` |
| takes a missing figure for zero | `a-figure-of-no-gap-keeps-the-usual-reasons` | `figures` `why` |
| drops an entry whose figure is zero or missing | `figures-after-the-words` | `words` `figures` `why` `partial` `shapes` `items` |
| drops an entry whose figure is zero or missing | `a-hidden-figure` | `figures` `why` `partial` |
| drops an entry whose figure is zero or missing | `unknown-and-unreadable-figures` | `figures` `why` |
| drops an entry whose figure is zero or missing | `a-partial-figure` | `figures` `why` `partial` |
| drops an entry whose figure is zero or missing | `the-hosts-wording` | `figures` `why` |
| drops an entry whose figure is zero or missing | `a-gap-figure-not-read` | `figures` `why` |
| drops an entry whose figure is zero or missing | `a-gap-figure-unreadable` | `figures` `why` |
| drops an entry whose figure is zero or missing | `a-figure-of-no-gap-keeps-the-usual-reasons` | `figures` `why` |
| shows a hidden figure | `a-hidden-figure` | `figures` `why` `nowhere` |
| shows a hidden figure | `unknown-and-unreadable-figures` | `why` |
| shows a hidden figure | `the-hosts-wording` | `figures` `why` `nowhere` |
| shows a hidden figure | `a-gap-figure-unreadable` | `why` |
| shows the count of a hidden figure | `a-hidden-figure` | `partial` `nowhere` |
| calls every missing figure no value | `a-hidden-figure` | `why` |
| calls every missing figure no value | `unknown-and-unreadable-figures` | `why` |
| calls every missing figure no value | `the-hosts-wording` | `why` |
| calls every missing figure no value | `a-gap-figure-not-read` | `why` |
| calls every missing figure no value | `a-gap-figure-unreadable` | `why` |
| shows no partial count | `a-partial-figure` | `partial` |
| shows a count when nothing is missing | `a-partial-figure` | `partial` |
| drops the host's wording | `the-hosts-wording` | `figures` `nowhere` |
| writes the host's wording beside a hidden figure | `the-hosts-wording` | `figures` `nowhere` |
| calls a figure missing where no values were given | `no-values-no-figures` | `why` |
| leaves a missing label blank | `a-missing-label` | `labelWhy` |
| calls every missing label no value | `a-missing-label` | `labelWhy` |
| draws no sign beside a missing label | `a-missing-label` | `shapes` |
| puts the sign inside the link | `a-good-link` | `beyondWords` |
| draws no link | `a-good-link` | `links` `stops` `bigEnough` `noHandle` |
| draws no link | `where-a-link-leads` | `links` `stops` |
| draws no link | `the-focus-stays-with-its-key` | `noted` `focus` |
| draws no link | `without-keys-the-same-link-and-name` | `noted` `focus` |
| draws no link | `a-gone-record-leaves-the-focus-on-the-part` | `noted` `focus` |
| draws no link | `the-same-link-alone-when-one-entry-has-it` | `noted` `focus` |
| draws no link | `a-link-refused-anew` | `noted` `links` `stops` `focus` |
| shows no origin | `where-a-link-leads` | `origins` |
| shows an origin beside every link | `a-good-link` | `origins` |
| shows an origin beside every link | `where-a-link-leads` | `origins` |
| keeps quiet about a text that names another address | `where-a-link-leads` | `misnamed` |
| links a script address | `a-refused-link` | `links` `notAllowed` `stops` |
| says nothing of a refused link | `a-refused-link` | `notAllowed` |
| says nothing of a refused link | `a-link-refused-anew` | `notAllowed` |
| calls an absent link not allowed | `a-refused-link` | `notAllowed` |
| links the words of a missing label | `no-link-on-a-hidden-label` | `links` `origins` `notAllowed` `stops` `nowhere` |
| draws a link 16 pixels high | `a-good-link` | `bigEnough` |
| lets the keyboard stop on every entry | `a-list-with-its-name` | `stops` |
| lets the keyboard stop on every entry | `a-good-link` | `stops` |
| lets the keyboard stop on every entry | `a-refused-link` | `stops` |
| lets the keyboard stop on every entry | `no-link-on-a-hidden-label` | `stops` |
| lets the keyboard stop on every entry | `a-link-refused-anew` | `stops` |
| gives the target a handle on the page | `a-good-link` | `noHandle` |
| tells the signs to assistive technology | `nine-fills-the-ninth-shows-a-number` | `signsTold` |
| hides the words from assistive technology | `nine-fills-the-ninth-shows-a-number` | `wordsTold` |
| never wraps | `entries-wrap` | `lines` `sideways` |
| never wraps | `one-entry-a-line` | `lines` `sideways` |
| never wraps | `a-very-long-word` | `lines` `sideways` |
| always stands one entry a line | `room-for-all` | `lines` |
| always stands one entry a line | `entries-wrap` | `noted` `lines` |
| breaks an entry between sign and words | `entries-wrap` | `together` |
| breaks an entry between sign and words | `one-entry-a-line` | `together` |
| breaks an entry between sign and words | `a-very-long-word` | `together` |
| cuts off a long word | `a-very-long-word` | `seen` |
| lets a long word push the page sideways | `a-very-long-word` | `sideways` |
| does not follow a list set anew | `a-list-set-anew` | `words` `items` `redraws` |
| does not follow a list set anew | `a-shape-set-anew` | `shapes` `numbers` `names` |
| does not follow a list set anew | `several-changes-in-one-turn` | `words` `figures` `redraws` |
| does not follow a list set anew | `two-changes-in-two-turns` | `words` `figures` `redraws` |
| does not follow a list set anew | `the-focus-stays-with-its-key` | `focus` `words` |
| does not follow a list set anew | `without-keys-the-same-link-and-name` | `focus` `words` |
| does not follow a list set anew | `a-gone-record-leaves-the-focus-on-the-part` | `focus` `words` |
| does not follow a list set anew | `the-same-link-alone-when-one-entry-has-it` | `words` |
| does not follow a list set anew | `a-link-refused-anew` | `links` `notAllowed` `stops` `focus` |
| puts a new list in place of the old one | `a-list-set-anew` | `inPlace` |
| draws at every change | `several-changes-in-one-turn` | `redraws` |
| draws only the first change of a turn | `several-changes-in-one-turn` | `figures` |
| draws only the first change of a turn | `the-focus-stays-with-its-key` | `focus` |
| draws only the first change of a turn | `without-keys-the-same-link-and-name` | `focus` |
| draws only the first change of a turn | `a-gone-record-leaves-the-focus-on-the-part` | `focus` |
| finds the record of the focus by its place | `the-focus-stays-with-its-key` | `focus` |
| finds the record of the focus by its place | `without-keys-the-same-link-and-name` | `focus` |
| finds the record of the focus by its place | `a-gone-record-leaves-the-focus-on-the-part` | `focus` |
| finds the record of the focus by its name alone | `a-gone-record-leaves-the-focus-on-the-part` | `focus` |
| finds the record of the focus by its name alone | `the-same-link-alone-when-one-entry-has-it` | `focus` |
| ignores the keys | `the-focus-stays-with-its-key` | `focus` |
| loses the focus when it draws again | `the-focus-stays-with-its-key` | `focus` |
| loses the focus when it draws again | `without-keys-the-same-link-and-name` | `focus` |
| loses the focus when it draws again | `the-same-link-alone-when-one-entry-has-it` | `focus` |
| finds a record by its name and address only | `the-same-link-alone-when-one-entry-has-it` | `focus` |
| keeps a link that is refused anew | `a-link-refused-anew` | `links` `notAllowed` `stops` `focus` |
| writes the keys into the page | `the-focus-stays-with-its-key` | `nowhere` |
| reads a label as markup | `markup-is-text` | `words` `noElement` |
| reads a value as markup | `markup-is-text` | `figures` `noElement` |
| reads the name as markup | `markup-is-text` | `name` `noElement` |
| counts the records from one | `a-list-with-its-name` | `records` |
| leaves the number in the pattern name | `nine-fills-the-ninth-shows-a-number` | `names` |
| leaves the number in the pattern name | `two-lines-show-numbers` | `names` |
| leaves the number in the pattern name | `dashed-dotted-and-points-twice` | `names` |
| leaves the number in the pattern name | `one-tone-and-one-shape-twice` | `names` |
| leaves the number in the pattern name | `one-reason-has-one-sign-wherever-it-stands` | `names` |
| leaves the number in the pattern name | `a-shape-set-anew` | `names` |
| writes both a pattern and a number | `nine-fills-the-ninth-shows-a-number` | `names` |
| writes both a pattern and a number | `two-lines-show-numbers` | `names` |
| writes both a pattern and a number | `dashed-dotted-and-points-twice` | `names` |
| writes both a pattern and a number | `one-tone-and-one-shape-twice` | `names` |
| writes both a pattern and a number | `one-reason-has-one-sign-wherever-it-stands` | `names` |
| writes both a pattern and a number | `a-shape-set-anew` | `names` |
| writes the number one too low | `nine-fills-the-ninth-shows-a-number` | `names` |
| writes the number one too low | `two-lines-show-numbers` | `names` |
| writes the number one too low | `dashed-dotted-and-points-twice` | `names` |
| writes the number one too low | `one-tone-and-one-shape-twice` | `names` |
| writes the number one too low | `one-reason-has-one-sign-wherever-it-stands` | `names` |
| writes the number one too low | `a-shape-set-anew` | `names` |
| leaves the shape out of the names | `each-shape` | `names` |
| leaves the shape out of the names | `an-unknown-shape` | `names` |
| leaves the shape out of the names | `an-unknown-tone` | `names` |
| leaves the shape out of the names | `series-zero` | `names` |
| leaves the shape out of the names | `series-one-and-a-half` | `names` |
| leaves the shape out of the names | `series-as-a-text` | `names` |
| leaves the shape out of the names | `a-glyph-without-a-tone` | `names` |
| leaves the shape out of the names | `series-counts-from-one` | `names` |
| leaves the shape out of the names | `series-above-six-starts-again` | `names` |
| leaves the shape out of the names | `two-fills-with-two-colours` | `names` |
| leaves the shape out of the names | `two-bands-with-two-colours` | `names` |
| leaves the shape out of the names | `nine-fills-the-ninth-shows-a-number` | `names` |
| leaves the shape out of the names | `one-line-shows-no-number` | `names` |
| leaves the shape out of the names | `two-lines-show-numbers` | `names` |
| leaves the shape out of the names | `dashed-dotted-and-points-twice` | `names` |
| leaves the shape out of the names | `one-tone-and-one-shape-twice` | `names` |
| leaves the shape out of the names | `glyphs-of-two-tones` | `names` |
| leaves the shape out of the names | `a-tone-gives-the-colour-before-a-series` | `names` |
| leaves the shape out of the names | `five-gaps-have-five-signs` | `names` |
| leaves the shape out of the names | `a-gap-reads-the-reason-as-a-value-does` | `names` |
| leaves the shape out of the names | `one-reason-has-one-sign-wherever-it-stands` | `names` |
| leaves the shape out of the names | `a-gap-with-no-reason` | `names` |
| leaves the shape out of the names | `a-gap-whose-reason-cannot-be-read` | `names` |
| leaves the shape out of the names | `a-shape-set-anew` | `names` |
| loses its numbers in the dark scheme only | `forced-colours-in-the-dark` | `numbers` `readable` `alike` |
| stays light when the colours are forced dark | `forced-colours-in-the-dark` | `surface` |
| calls the figure of a gap not read no value | `a-gap-figure-not-read` | `why` |
| calls the figure of an unreadable gap no value | `a-gap-figure-unreadable` | `why` |
| takes the reason of a figure from an entry that is no gap | `a-figure-of-no-gap-keeps-the-usual-reasons` | `why` |
| reads only the word hidden | `unknown-and-unreadable-figures` | `why` |
| reads only the word hidden | `a-hidden-label-that-was-given` | `words` `labelWhy` `links` `stops` `nowhere` |
| leaves a missing label blank | `a-hidden-label-that-was-given` | `labelWhy` |
| calls every missing label no value | `a-hidden-label-that-was-given` | `labelWhy` |
| links the words of a missing label | `a-hidden-label-that-was-given` | `links` `origins` `stops` `nowhere` |
| lets the keyboard stop on every entry | `a-hidden-label-that-was-given` | `stops` |
| reads no absence for a label that is there | `a-hidden-label-that-was-given` | `words` `labelWhy` `links` `origins` `stops` `nowhere` |
| reads no absence for a label that is there | `a-hidden-label-takes-the-tone-of-a-glyph` | `words` `shapes` `colour` `names` `nowhere` |
| reads no absence for a label that is there | `a-hidden-label-takes-the-tone-of-a-fill` | `words` `labelWhy` `colour` `names` `nowhere` |
| sorts the entries by their words | `a-hidden-label-takes-the-tone-of-a-glyph` | `words` `shapes` `colour` `names` |
| draws a fill for every shape | `a-hidden-label-takes-the-tone-of-a-glyph` | `shapes` `colour` `names` |
| draws a glyph without a tone as neutral | `a-hidden-label-takes-the-tone-of-a-glyph` | `shapes` `colour` `names` |
| numbers glyphs | `a-hidden-label-takes-the-tone-of-a-glyph` | `names` |
| draws no sign beside a missing label | `a-hidden-label-takes-the-tone-of-a-glyph` | `shapes` `colour` `names` |
| leaves the shape out of the names | `a-hidden-label-takes-the-tone-of-a-glyph` | `names` |
| keeps the tone of a hidden label | `a-hidden-label-takes-the-tone-of-a-glyph` | `shapes` `colour` `names` `nowhere` |
| keeps the tone of a hidden label in a tooltip | `a-hidden-label-takes-the-tone-of-a-glyph` | `nowhere` |
| drops the tone of a missing label | `a-hidden-label-takes-the-tone-of-a-glyph` | `shapes` `colour` `names` |
| sorts the entries by their words | `a-hidden-label-takes-the-tone-of-a-fill` | `words` `labelWhy` `colour` `names` |
| counts series from zero | `a-hidden-label-takes-the-tone-of-a-fill` | `colour` `names` |
| tells two fills apart by colour alone | `a-hidden-label-takes-the-tone-of-a-fill` | `names` |
| leaves the pattern out of the names | `a-hidden-label-takes-the-tone-of-a-fill` | `names` |
| numbers every fill | `a-hidden-label-takes-the-tone-of-a-fill` | `names` |
| takes the colour from the place and not the tone | `a-hidden-label-takes-the-tone-of-a-fill` | `colour` |
| leaves a missing label blank | `a-hidden-label-takes-the-tone-of-a-fill` | `labelWhy` |
| calls every missing label no value | `a-hidden-label-takes-the-tone-of-a-fill` | `labelWhy` |
| draws no sign beside a missing label | `a-hidden-label-takes-the-tone-of-a-fill` | `shapes` `colour` `names` |
| leaves the shape out of the names | `a-hidden-label-takes-the-tone-of-a-fill` | `names` |
| keeps the tone of a hidden label | `a-hidden-label-takes-the-tone-of-a-fill` | `colour` `names` `nowhere` |
| keeps the tone of a hidden label in a tooltip | `a-hidden-label-takes-the-tone-of-a-fill` | `nowhere` |
| colours a hidden entry by its tone | `a-hidden-label-takes-the-tone-of-a-fill` | `colour` |
| drops the tone of a missing label | `a-hidden-label-takes-the-tone-of-a-fill` | `colour` `names` |
| counts only the entries without a tone | `a-hidden-label-takes-the-tone-of-a-fill` | `colour` |
| draws the entries as loose text | `a-name-by-reference` | `list` `items` |
| gives the list no name | `a-name-by-reference` | `name` `nameSeen` |
| gives the list no name | `the-label-wins-over-a-reference` | `name` `nameSeen` |
| gives the list no name | `a-reference-to-several-elements` | `name` |
| gives the list no name | `a-reference-in-the-parts-own-tree` | `name` |
| gives the list no name | `a-reference-in-a-shadow-tree-alone` | `name` |
| gives the list no name | `a-heading-that-comes-in-the-same-turn` | `name` |
| gives the list no name | `a-reference-that-changes` | `noted` `name` |
| gives the list no name | `a-reference-that-comes-later` | `name` |
| gives the list no name | `a-reference-taken-away` | `noted` |
| gives the list no name | `a-reference-that-comes-to-lead-nowhere` | `noted` |
| gives the list no name | `a-label-taken-away-leaves-the-reference` | `noted` `name` |
| gives the list no name | `a-label-that-comes-later-wins` | `noted` `name` `nameSeen` |
| tells the name without showing it | `the-label-wins-over-a-reference` | `nameSeen` |
| tells the name without showing it | `a-label-that-comes-later-wins` | `nameSeen` |
| makes up a name for a list without one | `a-reference-to-no-element` | `name` `nameSeen` |
| makes up a name for a list without one | `a-reference-to-an-element-without-words` | `name` |
| makes up a name for a list without one | `a-reference-into-another-tree` | `name` |
| makes up a name for a list without one | `a-reference-that-comes-later` | `noted` |
| makes up a name for a list without one | `a-reference-taken-away` | `name` |
| makes up a name for a list without one | `a-reference-that-comes-to-lead-nowhere` | `name` |
| says nothing to the developer about a missing name | `a-reference-to-no-element` | `warnings` |
| says nothing to the developer about a missing name | `a-reference-to-an-element-without-words` | `warnings` |
| says nothing to the developer about a missing name | `a-reference-into-another-tree` | `warnings` |
| sorts the entries by their words | `own-signs-stand-for-the-patterns` | `own` `ground` `names` |
| sorts the entries by their words | `the-other-entries-keep-their-place` | `own` `numbers` `names` |
| sorts the entries by their words | `two-entries-with-one-own-sign` | `own` `names` |
| sorts the entries by their words | `two-entries-with-one-own-sign-keep-their-numbers` | `numbers` `names` |
| sorts the entries by their words | `an-empty-own-sign` | `own` `names` |
| sorts the entries by their words | `an-own-sign-of-blanks` | `own` `names` |
| sorts the entries by their words | `an-own-sign-of-three-characters` | `own` `names` |
| sorts the entries by their words | `one-or-two-characters-as-a-reader-sees-them` | `own` |
| sorts the entries by their words | `an-own-sign-on-another-shape-is-ignored` | `shapes` `names` |
| sorts the entries by their words | `an-ignored-sign-is-no-second-sign` | `own` `names` |
| sorts the entries by their words | `own-signs-can-be-read` | `own` |
| sorts the entries by their words | `own-signs-in-forced-colours` | `noted` `own` |
| sorts the entries by their words | `own-signs-in-forced-colours-in-the-dark` | `noted` `own` |
| sorts the entries by their words | `own-signs-that-come` | `noted` `own` `names` |
| sorts the entries by their words | `own-signs-taken-away` | `noted` `names` |
| puts the sign after the words | `own-signs-stand-for-the-patterns` | `together` |
| draws a fill for every shape | `own-signs-stand-for-the-patterns` | `ground` `names` |
| draws a fill for every shape | `two-entries-with-one-own-sign` | `names` |
| draws a fill for every shape | `an-own-sign-on-another-shape-is-ignored` | `own` `shapes` `names` `warnings` |
| draws a fill for every shape | `an-ignored-sign-is-no-second-sign` | `own` `names` `warnings` |
| draws a band as a fill | `own-signs-stand-for-the-patterns` | `ground` `names` |
| draws a band as a fill | `two-entries-with-one-own-sign` | `names` |
| warns about nothing | `two-entries-with-one-own-sign` | `warned` |
| warns about nothing | `two-entries-with-one-own-sign-keep-their-numbers` | `warned` |
| warns about nothing | `an-empty-own-sign` | `warnings` |
| warns about nothing | `an-own-sign-of-blanks` | `warnings` |
| warns about nothing | `an-own-sign-of-three-characters` | `warnings` |
| warns about nothing | `an-own-sign-on-another-shape-is-ignored` | `warnings` |
| warns about nothing | `an-ignored-sign-is-no-second-sign` | `warnings` |
| warns about nothing | `a-reference-to-no-element` | `warnings` |
| warns about nothing | `a-reference-to-an-element-without-words` | `warnings` |
| warns about nothing | `a-reference-into-another-tree` | `warnings` |
| warns twice for one entry | `an-empty-own-sign` | `warnings` |
| warns twice for one entry | `an-own-sign-of-blanks` | `warnings` |
| warns twice for one entry | `an-own-sign-of-three-characters` | `warnings` |
| warns twice for one entry | `an-own-sign-on-another-shape-is-ignored` | `warnings` |
| warns twice for one entry | `an-ignored-sign-is-no-second-sign` | `warnings` |
| warns twice for one entry | `a-reference-to-no-element` | `warnings` |
| warns twice for one entry | `a-reference-to-an-element-without-words` | `warnings` |
| warns twice for one entry | `a-reference-into-another-tree` | `warnings` |
| tells two fills apart by colour alone | `no-own-sign-is-no-fault` | `alike` `names` |
| tells two fills apart by colour alone | `the-other-entries-keep-their-place` | `numbers` `alike` `names` |
| tells two fills apart by colour alone | `two-entries-with-one-own-sign` | `names` |
| tells two fills apart by colour alone | `two-entries-with-one-own-sign-keep-their-numbers` | `numbers` `names` |
| tells two fills apart by colour alone | `an-empty-own-sign` | `names` |
| tells two fills apart by colour alone | `an-own-sign-of-blanks` | `names` |
| tells two fills apart by colour alone | `an-own-sign-of-three-characters` | `names` |
| tells two fills apart by colour alone | `own-signs-that-come` | `noted` |
| tells two fills apart by colour alone | `own-signs-taken-away` | `names` |
| leaves the pattern out of the names | `no-own-sign-is-no-fault` | `names` |
| leaves the pattern out of the names | `the-other-entries-keep-their-place` | `names` |
| leaves the pattern out of the names | `two-entries-with-one-own-sign` | `names` |
| leaves the pattern out of the names | `two-entries-with-one-own-sign-keep-their-numbers` | `names` |
| leaves the pattern out of the names | `an-empty-own-sign` | `names` |
| leaves the pattern out of the names | `an-own-sign-of-blanks` | `names` |
| leaves the pattern out of the names | `an-own-sign-of-three-characters` | `names` |
| leaves the pattern out of the names | `own-signs-that-come` | `noted` |
| leaves the pattern out of the names | `own-signs-taken-away` | `names` |
| tells two bands apart by colour alone | `two-entries-with-one-own-sign` | `names` |
| starts the patterns again after the eighth | `the-other-entries-keep-their-place` | `numbers` `names` |
| starts the patterns again after the eighth | `two-entries-with-one-own-sign-keep-their-numbers` | `numbers` `names` |
| numbers every fill | `no-own-sign-is-no-fault` | `numbers` `names` |
| numbers every fill | `the-other-entries-keep-their-place` | `numbers` `names` |
| numbers every fill | `two-entries-with-one-own-sign` | `numbers` `names` |
| numbers every fill | `two-entries-with-one-own-sign-keep-their-numbers` | `numbers` `names` |
| numbers every fill | `an-empty-own-sign` | `numbers` `names` |
| numbers every fill | `an-own-sign-of-blanks` | `numbers` `names` |
| numbers every fill | `an-own-sign-of-three-characters` | `numbers` `names` |
| numbers every fill | `own-signs-that-come` | `noted` |
| numbers every fill | `own-signs-taken-away` | `names` |
| numbers a single line | `an-own-sign-on-another-shape-is-ignored` | `numbers` `names` |
| numbers a single line | `an-ignored-sign-is-no-second-sign` | `names` |
| numbers glyphs | `an-own-sign-on-another-shape-is-ignored` | `numbers` `names` |
| keeps its own colours when others are forced | `own-signs-in-forced-colours` | `colour` |
| loses its fills when colours are forced | `own-signs-in-forced-colours` | `alike` |
| loses its fills when colours are forced | `own-signs-in-forced-colours-in-the-dark` | `alike` |
| numbers a gap by its place | `an-own-sign-on-another-shape-is-ignored` | `numbers` `names` |
| tells the signs to assistive technology | `own-signs-stand-for-the-patterns` | `signsTold` |
| hides the words from assistive technology | `own-signs-stand-for-the-patterns` | `wordsTold` |
| does not follow a list set anew | `own-signs-that-come` | `own` `names` `redraws` |
| does not follow a list set anew | `own-signs-taken-away` | `own` `names` `redraws` |
| does not follow a list set anew | `a-reference-that-changes` | `name` |
| does not follow a list set anew | `a-reference-that-comes-later` | `name` |
| does not follow a list set anew | `a-reference-taken-away` | `name` |
| does not follow a list set anew | `a-reference-that-comes-to-lead-nowhere` | `name` |
| does not follow a list set anew | `a-label-taken-away-leaves-the-reference` | `name` |
| does not follow a list set anew | `a-label-that-comes-later-wins` | `name` |
| puts a new list in place of the old one | `own-signs-that-come` | `inPlace` |
| leaves the number in the pattern name | `the-other-entries-keep-their-place` | `names` |
| leaves the number in the pattern name | `two-entries-with-one-own-sign-keep-their-numbers` | `names` |
| writes both a pattern and a number | `the-other-entries-keep-their-place` | `names` |
| writes both a pattern and a number | `two-entries-with-one-own-sign-keep-their-numbers` | `names` |
| writes the number one too low | `the-other-entries-keep-their-place` | `names` |
| writes the number one too low | `two-entries-with-one-own-sign-keep-their-numbers` | `names` |
| leaves the shape out of the names | `own-signs-stand-for-the-patterns` | `names` |
| leaves the shape out of the names | `no-own-sign-is-no-fault` | `names` |
| leaves the shape out of the names | `the-other-entries-keep-their-place` | `names` |
| leaves the shape out of the names | `two-entries-with-one-own-sign` | `names` |
| leaves the shape out of the names | `two-entries-with-one-own-sign-keep-their-numbers` | `names` |
| leaves the shape out of the names | `an-empty-own-sign` | `names` |
| leaves the shape out of the names | `an-own-sign-of-blanks` | `names` |
| leaves the shape out of the names | `an-own-sign-of-three-characters` | `names` |
| leaves the shape out of the names | `an-own-sign-on-another-shape-is-ignored` | `names` |
| leaves the shape out of the names | `an-ignored-sign-is-no-second-sign` | `names` |
| leaves the shape out of the names | `own-signs-that-come` | `noted` `names` |
| leaves the shape out of the names | `own-signs-taken-away` | `names` |
| stays light when the colours are forced dark | `own-signs-in-forced-colours-in-the-dark` | `surface` |
| draws no sign of the page | `own-signs-stand-for-the-patterns` | `own` `ground` `names` |
| draws no sign of the page | `no-own-sign-is-no-fault` | `own` `names` |
| draws no sign of the page | `the-other-entries-keep-their-place` | `own` `numbers` `names` |
| draws no sign of the page | `two-entries-with-one-own-sign` | `own` `names` `warned` |
| draws no sign of the page | `two-entries-with-one-own-sign-keep-their-numbers` | `warned` |
| draws no sign of the page | `an-empty-own-sign` | `own` `names` `warnings` |
| draws no sign of the page | `an-own-sign-of-blanks` | `own` `names` `warnings` |
| draws no sign of the page | `an-own-sign-of-three-characters` | `own` `names` `warnings` |
| draws no sign of the page | `one-or-two-characters-as-a-reader-sees-them` | `own` |
| draws no sign of the page | `an-own-sign-on-another-shape-is-ignored` | `warnings` |
| draws no sign of the page | `an-ignored-sign-is-no-second-sign` | `own` `names` `warnings` |
| draws no sign of the page | `own-signs-can-be-read` | `own` `numbers` `readable` |
| draws no sign of the page | `own-signs-in-forced-colours` | `noted` `own` `readable` |
| draws no sign of the page | `own-signs-in-forced-colours-in-the-dark` | `noted` `own` `readable` |
| draws no sign of the page | `own-signs-that-come` | `own` `names` `redraws` |
| draws no sign of the page | `own-signs-taken-away` | `noted` `redraws` |
| keeps the pattern under an own sign | `own-signs-stand-for-the-patterns` | `ground` |
| writes the pattern beside an own sign | `own-signs-stand-for-the-patterns` | `names` |
| writes the pattern beside an own sign | `no-own-sign-is-no-fault` | `names` |
| writes the pattern beside an own sign | `the-other-entries-keep-their-place` | `names` |
| writes the pattern beside an own sign | `two-entries-with-one-own-sign` | `names` |
| writes the pattern beside an own sign | `an-empty-own-sign` | `names` |
| writes the pattern beside an own sign | `an-own-sign-of-blanks` | `names` |
| writes the pattern beside an own sign | `an-own-sign-of-three-characters` | `names` |
| writes the pattern beside an own sign | `an-ignored-sign-is-no-second-sign` | `names` |
| writes the pattern beside an own sign | `own-signs-that-come` | `names` |
| keeps the number beside an own sign | `own-signs-stand-for-the-patterns` | `ground` `names` |
| keeps the number beside an own sign | `no-own-sign-is-no-fault` | `names` |
| keeps the number beside an own sign | `the-other-entries-keep-their-place` | `numbers` `names` |
| keeps the number beside an own sign | `two-entries-with-one-own-sign` | `names` |
| keeps the number beside an own sign | `an-empty-own-sign` | `names` |
| keeps the number beside an own sign | `an-own-sign-of-blanks` | `names` |
| keeps the number beside an own sign | `an-own-sign-of-three-characters` | `names` |
| keeps the number beside an own sign | `an-ignored-sign-is-no-second-sign` | `names` |
| keeps the number beside an own sign | `own-signs-can-be-read` | `numbers` |
| keeps the number beside an own sign | `own-signs-that-come` | `names` |
| counts only the patterned entries | `no-own-sign-is-no-fault` | `names` |
| counts only the patterned entries | `the-other-entries-keep-their-place` | `numbers` `names` |
| counts only the patterned entries | `an-empty-own-sign` | `names` |
| counts only the patterned entries | `an-own-sign-of-blanks` | `names` |
| counts only the patterned entries | `an-own-sign-of-three-characters` | `names` |
| leaves the own sign out of the names | `own-signs-stand-for-the-patterns` | `names` |
| leaves the own sign out of the names | `no-own-sign-is-no-fault` | `names` |
| leaves the own sign out of the names | `the-other-entries-keep-their-place` | `names` |
| leaves the own sign out of the names | `two-entries-with-one-own-sign` | `names` |
| leaves the own sign out of the names | `an-empty-own-sign` | `names` |
| leaves the own sign out of the names | `an-own-sign-of-blanks` | `names` |
| leaves the own sign out of the names | `an-own-sign-of-three-characters` | `names` |
| leaves the own sign out of the names | `an-ignored-sign-is-no-second-sign` | `names` |
| leaves the own sign out of the names | `own-signs-that-come` | `names` |
| takes no own sign on a band | `own-signs-stand-for-the-patterns` | `own` `ground` `names` `warned` |
| takes no own sign on a band | `two-entries-with-one-own-sign` | `own` `names` |
| warns where no own sign is given | `no-own-sign-is-no-fault` | `warned` |
| warns where no own sign is given | `the-other-entries-keep-their-place` | `warned` |
| keeps two same own signs | `two-entries-with-one-own-sign` | `own` `names` `warned` |
| keeps two same own signs | `two-entries-with-one-own-sign-keep-their-numbers` | `own` `numbers` `names` `warned` |
| leaves out only the second of two same signs | `two-entries-with-one-own-sign` | `own` `names` |
| leaves out only the second of two same signs | `two-entries-with-one-own-sign-keep-their-numbers` | `own` `numbers` `names` |
| says nothing about two same signs | `two-entries-with-one-own-sign` | `warned` |
| says nothing about two same signs | `two-entries-with-one-own-sign-keep-their-numbers` | `warned` |
| takes an empty own sign | `an-empty-own-sign` | `names` `warnings` |
| takes blanks for a sign | `an-own-sign-of-blanks` | `names` `warnings` |
| takes three characters for a sign | `an-own-sign-of-three-characters` | `own` `names` `warnings` |
| cuts a long sign to two characters | `an-own-sign-of-three-characters` | `own` `names` `warnings` |
| counts code points | `one-or-two-characters-as-a-reader-sees-them` | `own` `warnings` |
| counts code units | `one-or-two-characters-as-a-reader-sees-them` | `own` `warnings` |
| takes an own sign on a line | `an-own-sign-on-another-shape-is-ignored` | `own` `names` `warnings` |
| takes an own sign on a line | `an-ignored-sign-is-no-second-sign` | `own` `names` `warnings` |
| takes an own sign on a glyph | `an-own-sign-on-another-shape-is-ignored` | `own` `names` `warnings` |
| takes an own sign on a gap | `an-own-sign-on-another-shape-is-ignored` | `own` `names` `warnings` |
| says nothing about an ignored sign | `an-own-sign-on-another-shape-is-ignored` | `warnings` |
| says nothing about an ignored sign | `an-ignored-sign-is-no-second-sign` | `warnings` |
| counts an ignored sign against a fill | `an-ignored-sign-is-no-second-sign` | `own` `names` `warnings` |
| draws an own sign faintly | `own-signs-can-be-read` | `readable` |
| draws an own sign faintly | `own-signs-in-forced-colours` | `readable` |
| draws an own sign faintly | `own-signs-in-forced-colours-in-the-dark` | `readable` |
| loses own signs when colours are forced | `own-signs-in-forced-colours` | `own` `readable` `alike` |
| loses own signs when colours are forced | `own-signs-in-forced-colours-in-the-dark` | `own` `readable` `alike` |
| loses own signs in the dark scheme only | `own-signs-in-forced-colours-in-the-dark` | `own` `readable` `alike` |
| keeps own signs that were taken away | `own-signs-taken-away` | `own` `names` `redraws` |
| does not read a reference | `a-name-by-reference` | `name` `nameSeen` `warnings` |
| does not read a reference | `a-reference-to-several-elements` | `name` `warnings` |
| does not read a reference | `a-reference-in-the-parts-own-tree` | `name` `warnings` |
| does not read a reference | `a-reference-in-a-shadow-tree-alone` | `name` `warnings` |
| does not read a reference | `a-heading-that-comes-in-the-same-turn` | `name` `warnings` |
| does not read a reference | `a-reference-that-changes` | `noted` `name` |
| does not read a reference | `a-reference-that-comes-later` | `name` |
| does not read a reference | `a-reference-taken-away` | `noted` |
| does not read a reference | `a-reference-that-comes-to-lead-nowhere` | `noted` |
| does not read a reference | `a-label-taken-away-leaves-the-reference` | `name` |
| does not read a reference | `a-label-that-comes-later-wins` | `noted` |
| lets the reference win over the label | `the-label-wins-over-a-reference` | `name` |
| lets the reference win over the label | `a-label-taken-away-leaves-the-reference` | `noted` |
| lets the reference win over the label | `a-label-that-comes-later-wins` | `name` |
| takes any reference for a name | `a-name-by-reference` | `name` |
| takes any reference for a name | `a-reference-to-no-element` | `name` `nameSeen` `warnings` |
| takes any reference for a name | `a-reference-to-an-element-without-words` | `name` `warnings` |
| takes any reference for a name | `a-reference-to-several-elements` | `name` |
| takes any reference for a name | `a-reference-in-the-parts-own-tree` | `name` |
| takes any reference for a name | `a-reference-in-a-shadow-tree-alone` | `name` |
| takes any reference for a name | `a-reference-into-another-tree` | `name` `warnings` |
| takes any reference for a name | `a-heading-that-comes-in-the-same-turn` | `name` |
| takes any reference for a name | `a-reference-that-changes` | `noted` `name` |
| takes any reference for a name | `a-reference-that-comes-later` | `name` |
| takes any reference for a name | `a-reference-taken-away` | `noted` |
| takes any reference for a name | `a-reference-that-comes-to-lead-nowhere` | `noted` `name` |
| takes any reference for a name | `a-label-taken-away-leaves-the-reference` | `name` |
| takes any reference for a name | `a-label-that-comes-later-wins` | `noted` |
| takes an element without words for a name | `a-reference-to-an-element-without-words` | `warnings` |
| takes an element without words for a name | `a-reference-to-several-elements` | `name` |
| reads only the first id of a reference | `a-reference-to-several-elements` | `name` |
| names by several ids in the order of the page | `a-reference-to-several-elements` | `name` |
| looks for a reference in the document only | `a-reference-in-the-parts-own-tree` | `name` |
| looks for a reference in the document only | `a-reference-in-a-shadow-tree-alone` | `name` `warnings` |
| looks for a reference in the document only | `a-reference-into-another-tree` | `name` `warnings` |
| looks for a reference in every tree | `a-reference-into-another-tree` | `name` `warnings` |
| reads a reference before the turn has ended | `a-heading-that-comes-in-the-same-turn` | `name` `warnings` |
| never reads a reference again | `a-reference-that-changes` | `name` |
| never reads a reference again | `a-reference-that-comes-later` | `name` |
| never reads a reference again | `a-reference-taken-away` | `name` |
| never reads a reference again | `a-reference-that-comes-to-lead-nowhere` | `name` |
| keeps the old name when a reference leads nowhere | `a-reference-taken-away` | `name` |
| keeps the old name when a reference leads nowhere | `a-reference-that-comes-to-lead-nowhere` | `name` |
| reads a reference only where there never was a label | `a-label-taken-away-leaves-the-reference` | `name` |
| sorts the entries by their words | `a-hidden-ninth-entry-keeps-its-number` | `numbers` `names` |
| sorts the entries by their words | `a-label-hidden-later-takes-the-own-sign` | `noted` `own` `names` |
| sorts the entries by their words | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `numbers` `names` |
| sorts the entries by their words | `a-number-that-comes-with-a-sign-not-used-counts` | `numbers` `names` |
| draws a fill for every shape | `an-own-sign-that-a-fill-shows-as-its-number` | `names` |
| draws a fill for every shape | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `own` `numbers` `names` `warned` |
| draws a fill for every shape | `a-number-that-no-entry-shows-is-an-own-sign` | `names` |
| draws a band as a fill | `an-own-sign-that-a-fill-shows-as-its-number` | `names` |
| draws a band as a fill | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `names` |
| warns about nothing | `an-own-sign-that-a-fill-shows-as-its-number` | `warned` |
| warns about nothing | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `warned` |
| warns about nothing | `a-number-that-comes-with-a-sign-not-used-counts` | `warned` |
| tells two fills apart by colour alone | `a-hidden-label-has-no-own-sign` | `names` |
| tells two fills apart by colour alone | `a-hidden-ninth-entry-keeps-its-number` | `numbers` `names` |
| tells two fills apart by colour alone | `a-label-hidden-later-takes-the-own-sign` | `names` |
| tells two fills apart by colour alone | `an-own-sign-that-a-fill-shows-as-its-number` | `numbers` `names` |
| tells two fills apart by colour alone | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `names` |
| tells two fills apart by colour alone | `an-entry-may-give-its-own-number-as-its-sign` | `names` |
| tells two fills apart by colour alone | `a-number-that-comes-with-a-sign-not-used-counts` | `numbers` `names` |
| leaves the pattern out of the names | `a-hidden-label-has-no-own-sign` | `names` |
| leaves the pattern out of the names | `a-hidden-ninth-entry-keeps-its-number` | `names` |
| leaves the pattern out of the names | `a-label-hidden-later-takes-the-own-sign` | `names` |
| leaves the pattern out of the names | `an-own-sign-that-a-fill-shows-as-its-number` | `names` |
| leaves the pattern out of the names | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `names` |
| leaves the pattern out of the names | `an-entry-may-give-its-own-number-as-its-sign` | `names` |
| leaves the pattern out of the names | `a-number-that-comes-with-a-sign-not-used-counts` | `names` |
| tells two bands apart by colour alone | `an-own-sign-that-a-fill-shows-as-its-number` | `names` |
| tells two bands apart by colour alone | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `names` |
| starts the patterns again after the eighth | `a-hidden-ninth-entry-keeps-its-number` | `numbers` `names` |
| starts the patterns again after the eighth | `an-own-sign-that-a-fill-shows-as-its-number` | `numbers` `names` |
| starts the patterns again after the eighth | `a-number-that-comes-with-a-sign-not-used-counts` | `numbers` `names` |
| numbers every fill | `a-hidden-label-has-no-own-sign` | `numbers` `names` |
| numbers every fill | `a-hidden-ninth-entry-keeps-its-number` | `numbers` `names` |
| numbers every fill | `a-label-hidden-later-takes-the-own-sign` | `names` |
| numbers every fill | `an-own-sign-that-a-fill-shows-as-its-number` | `numbers` `names` |
| numbers every fill | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `numbers` `names` |
| numbers every fill | `an-entry-may-give-its-own-number-as-its-sign` | `names` |
| numbers every fill | `a-number-that-comes-with-a-sign-not-used-counts` | `numbers` `names` |
| numbers a single line | `a-number-that-no-entry-shows-is-an-own-sign` | `names` |
| tells two lines apart by colour alone | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `numbers` `names` |
| numbers no points, dashes or dots | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `numbers` `names` |
| reads only the word hidden | `a-hidden-label-has-no-own-sign` | `own` `names` `nowhere` |
| draws no sign beside a missing label | `a-hidden-label-has-no-own-sign` | `own` `names` |
| draws no sign beside a missing label | `a-hidden-ninth-entry-keeps-its-number` | `numbers` `names` |
| draws no sign beside a missing label | `a-label-hidden-later-takes-the-own-sign` | `names` |
| does not follow a list set anew | `a-label-hidden-later-takes-the-own-sign` | `own` `names` `nowhere` `redraws` |
| leaves the number in the pattern name | `a-hidden-ninth-entry-keeps-its-number` | `names` |
| leaves the number in the pattern name | `an-own-sign-that-a-fill-shows-as-its-number` | `names` |
| leaves the number in the pattern name | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `names` |
| leaves the number in the pattern name | `a-number-that-comes-with-a-sign-not-used-counts` | `names` |
| writes both a pattern and a number | `a-hidden-ninth-entry-keeps-its-number` | `names` |
| writes both a pattern and a number | `an-own-sign-that-a-fill-shows-as-its-number` | `names` |
| writes both a pattern and a number | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `names` |
| writes both a pattern and a number | `a-number-that-comes-with-a-sign-not-used-counts` | `names` |
| writes the number one too low | `a-hidden-ninth-entry-keeps-its-number` | `names` |
| writes the number one too low | `an-own-sign-that-a-fill-shows-as-its-number` | `names` |
| writes the number one too low | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `names` |
| writes the number one too low | `a-number-that-comes-with-a-sign-not-used-counts` | `names` |
| leaves the shape out of the names | `a-hidden-label-has-no-own-sign` | `names` |
| leaves the shape out of the names | `a-hidden-ninth-entry-keeps-its-number` | `names` |
| leaves the shape out of the names | `a-label-hidden-later-takes-the-own-sign` | `noted` `names` |
| leaves the shape out of the names | `an-own-sign-that-a-fill-shows-as-its-number` | `names` |
| leaves the shape out of the names | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `names` |
| leaves the shape out of the names | `a-number-that-no-entry-shows-is-an-own-sign` | `names` |
| leaves the shape out of the names | `an-entry-may-give-its-own-number-as-its-sign` | `names` |
| leaves the shape out of the names | `a-number-that-comes-with-a-sign-not-used-counts` | `names` |
| reads no absence for a label that is there | `a-hidden-label-has-no-own-sign` | `own` `names` `warned` `warnings` `nowhere` |
| reads no absence for a label that is there | `a-hidden-ninth-entry-keeps-its-number` | `own` `numbers` `names` `nowhere` |
| reads no absence for a label that is there | `a-label-hidden-later-takes-the-own-sign` | `own` `names` `nowhere` `redraws` |
| draws no sign of the page | `a-hidden-label-has-no-own-sign` | `own` `names` |
| draws no sign of the page | `a-label-hidden-later-takes-the-own-sign` | `noted` `own` `names` |
| draws no sign of the page | `an-own-sign-that-a-fill-shows-as-its-number` | `own` `names` `warned` |
| draws no sign of the page | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `warned` |
| draws no sign of the page | `a-number-that-no-entry-shows-is-an-own-sign` | `own` `names` |
| draws no sign of the page | `an-entry-may-give-its-own-number-as-its-sign` | `own` `names` |
| draws no sign of the page | `a-number-that-comes-with-a-sign-not-used-counts` | `warned` |
| writes the pattern beside an own sign | `a-hidden-label-has-no-own-sign` | `names` |
| writes the pattern beside an own sign | `a-label-hidden-later-takes-the-own-sign` | `noted` `names` |
| writes the pattern beside an own sign | `an-own-sign-that-a-fill-shows-as-its-number` | `names` |
| writes the pattern beside an own sign | `a-number-that-no-entry-shows-is-an-own-sign` | `names` |
| writes the pattern beside an own sign | `an-entry-may-give-its-own-number-as-its-sign` | `names` |
| keeps the number beside an own sign | `a-hidden-label-has-no-own-sign` | `names` |
| keeps the number beside an own sign | `a-label-hidden-later-takes-the-own-sign` | `noted` `names` |
| keeps the number beside an own sign | `an-own-sign-that-a-fill-shows-as-its-number` | `names` |
| keeps the number beside an own sign | `a-number-that-no-entry-shows-is-an-own-sign` | `names` |
| keeps the number beside an own sign | `an-entry-may-give-its-own-number-as-its-sign` | `names` |
| counts only the patterned entries | `an-own-sign-that-a-fill-shows-as-its-number` | `numbers` `names` |
| leaves the own sign out of the names | `a-hidden-label-has-no-own-sign` | `names` |
| leaves the own sign out of the names | `a-label-hidden-later-takes-the-own-sign` | `noted` `names` |
| leaves the own sign out of the names | `an-own-sign-that-a-fill-shows-as-its-number` | `names` |
| leaves the own sign out of the names | `a-number-that-no-entry-shows-is-an-own-sign` | `names` |
| leaves the own sign out of the names | `an-entry-may-give-its-own-number-as-its-sign` | `names` |
| warns where no own sign is given | `a-hidden-ninth-entry-keeps-its-number` | `warned` |
| warns where no own sign is given | `a-number-that-no-entry-shows-is-an-own-sign` | `warned` |
| warns where no own sign is given | `an-entry-may-give-its-own-number-as-its-sign` | `warned` |
| counts an ignored sign against a fill | `a-hidden-label-has-no-own-sign` | `own` `names` `warned` `warnings` |
| keeps the own sign of a hidden label | `a-hidden-label-has-no-own-sign` | `own` `names` `warned` `warnings` `nowhere` |
| keeps the own sign of a hidden label | `a-hidden-ninth-entry-keeps-its-number` | `own` `numbers` `names` `nowhere` |
| keeps the own sign of a hidden label | `a-label-hidden-later-takes-the-own-sign` | `own` `names` `nowhere` |
| keeps a hidden own sign in a tooltip | `a-hidden-label-has-no-own-sign` | `nowhere` |
| keeps a hidden own sign in a tooltip | `a-hidden-ninth-entry-keeps-its-number` | `nowhere` |
| keeps a hidden own sign in a tooltip | `a-label-hidden-later-takes-the-own-sign` | `nowhere` |
| takes the own sign from every missing label | `a-hidden-label-has-no-own-sign` | `own` `names` |
| warns about a hidden own sign | `a-hidden-label-has-no-own-sign` | `warned` `warnings` |
| warns about a hidden own sign | `a-hidden-ninth-entry-keeps-its-number` | `warned` |
| counts a hidden own sign against another | `a-hidden-label-has-no-own-sign` | `own` `names` `warned` `warnings` |
| keeps the own sign of a label hidden later | `a-label-hidden-later-takes-the-own-sign` | `own` `names` `nowhere` |
| takes an own sign away one drawing late | `a-label-hidden-later-takes-the-own-sign` | `redraws` |
| keeps an own sign that is a shown number | `an-own-sign-that-a-fill-shows-as-its-number` | `own` `names` `warned` |
| keeps an own sign that is a shown number | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `own` `names` `warned` |
| keeps an own sign that is a shown number | `a-number-that-comes-with-a-sign-not-used-counts` | `own` `numbers` `names` `warned` |
| takes the number from the other entry | `an-own-sign-that-a-fill-shows-as-its-number` | `own` `numbers` `names` |
| takes the number from the other entry | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `own` `numbers` `names` |
| takes the number from the other entry | `a-number-that-comes-with-a-sign-not-used-counts` | `own` `numbers` `names` |
| looks for shown numbers on fills and bands only | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `own` `names` `warned` |
| refuses every own sign of digits | `a-number-that-no-entry-shows-is-an-own-sign` | `own` `names` `warned` |
| refuses every own sign of digits | `an-entry-may-give-its-own-number-as-its-sign` | `own` `names` `warned` |
| counts the number of the entry itself | `an-entry-may-give-its-own-number-as-its-sign` | `own` `names` `warned` |
| compares with the shown numbers only once | `a-number-that-comes-with-a-sign-not-used-counts` | `own` `names` |
| says nothing about an own sign that is a shown number | `an-own-sign-that-a-fill-shows-as-its-number` | `warned` |
| says nothing about an own sign that is a shown number | `an-own-sign-that-a-line-or-point-shows-as-its-number` | `warned` |
| says nothing about an own sign that is a shown number | `a-number-that-comes-with-a-sign-not-used-counts` | `warned` |

## Not graded

| What | Why |
|---|---|
| beside a record chart the key is not used (CK-1), an entry with no sign is written as a sentence and not as an entry (CK-1), and the page says in its picture what the picture alone shows | asked of the page's author, and a case builds one key |
| the page's picture draws its marks with the same colours and signs, and writes the words into the picture where it cannot (CK-2, CK-5) | asked of the page; a case reads the names it would use |
| an upright line of a picture has the colour and the kind of line of its entry (CK-2) | the page's own drawing; a case builds no picture |
| bands that must be told apart are drawn high enough for one whole repeat of the pattern, else the words stand in the picture, and no number takes the pattern's place (CK-3) | the page's duty; a case builds no picture |
| that a figure that cannot be read also shows what was given (MAY, RV-3) | a choice of the implementation |
| the page's language for numbers and the part's own words (RV-11) | the rules of all record parts, graded with them |
| two entries with one key, or two alike without keys, leave the focus on the part (RV-16) | the rule of all record parts, graded with them; no case builds two alike |
| two drawings made one after the other after the page's script has ended, that write no word, figure or sign twice (CK-11) | a record of changes can't tell them from one drawing |
| the data names of the pieces for styling | the names are the web's; `names` reads only the six that key and picture share |
| a page that puts a key beside a chart in parts gives `series` with the chart's numbers (CK-2) | asked of the page's author, and a case builds one key |
| the picture shows the same own sign on or beside its mark, and where a part is too narrow for it still says without colour which part is which (CK-3) | the page's duty; a case builds no picture |
| what else a mark of the page's own needs, a class or a style sheet, is named in the documentation (CK-5) | a person reads the documentation |
| an own sign that is no text, and which signs written with other code points count as the same one (CK-3) | the rules do not say |
| an own sign that is a number written another way, with a leading zero or other digits (CK-3) | the rules do not say |
| whether the part itself also writes the words of a name by reference (CK-1) | the rules do not say; the page's element shows them |
| that words which change later in the element of a reference need not be followed, and an element that comes in a later turn without a change of the attribute (CK-1) | not asked of the part |
| whether the developer is told when the name goes after the first drawing (CK-1) | `warnings` and `warned` read the first drawing only |

## Rules, their cases

| Rule | What it asks | Cases |
|---|---|---|
| CK-1 | a named list, one entry per record, in order, sign and words | `a-list-with-its-name` `without-a-label` `no-entry` `a-missing-label` `markup-is-text` `a-name-by-reference` `the-label-wins-over-a-reference` `a-reference-to-no-element` `a-reference-to-an-element-without-words` `a-reference-to-several-elements` `a-reference-in-the-parts-own-tree` `a-reference-in-a-shadow-tree-alone` `a-reference-into-another-tree` `a-heading-that-comes-in-the-same-turn` `a-reference-that-changes` `a-reference-that-comes-later` `a-reference-taken-away` `a-reference-that-comes-to-lead-nowhere` `a-label-taken-away-leaves-the-reference` `a-label-that-comes-later-wins` |
| CK-2 | the shape and the colour of the sign | `each-shape` `series-counts-from-one` `series-above-six-starts-again` `a-tone-gives-the-colour-before-a-series` `a-hidden-label-takes-the-tone-of-a-fill` `a-hidden-label-takes-the-tone-of-a-glyph` `a-hidden-label-has-no-own-sign` `a-hidden-ninth-entry-keeps-its-number` `a-label-hidden-later-takes-the-own-sign` |
| CK-3 | no two entries differ by colour alone, and nothing is guessed | `two-fills-with-two-colours` `two-bands-with-two-colours` `eight-fills-show-no-number` `nine-fills-the-ninth-shows-a-number` `one-line-shows-no-number` `two-lines-show-numbers` `dashed-dotted-and-points-twice` `one-tone-and-one-shape-twice` `glyphs-of-two-tones` `an-unknown-shape` `an-unknown-tone` `series-zero` `series-one-and-a-half` `series-as-a-text` `a-glyph-without-a-tone` `own-signs-stand-for-the-patterns` `no-own-sign-is-no-fault` `the-other-entries-keep-their-place` `two-entries-with-one-own-sign` `two-entries-with-one-own-sign-keep-their-numbers` `an-empty-own-sign` `an-own-sign-of-blanks` `an-own-sign-of-three-characters` `one-or-two-characters-as-a-reader-sees-them` `an-own-sign-on-another-shape-is-ignored` `an-ignored-sign-is-no-second-sign` `an-own-sign-that-a-fill-shows-as-its-number` `an-own-sign-that-a-line-or-point-shows-as-its-number` `a-number-that-no-entry-shows-is-an-own-sign` `an-entry-may-give-its-own-number-as-its-sign` `a-number-that-comes-with-a-sign-not-used-counts` |
| CK-4 | the sign of a gap | `five-gaps-have-five-signs` `a-gap-reads-the-reason-as-a-value-does` `one-reason-has-one-sign-wherever-it-stands` `a-gap-with-no-reason` `a-gap-whose-reason-cannot-be-read` |
| CK-5 | the names that key and picture share | `the-same-with-colours-taken-away` `a-shape-set-anew` `own-signs-stand-for-the-patterns` `no-own-sign-is-no-fault` |
| CK-6 | figures after the words | `figures-after-the-words` `a-hidden-figure` `unknown-and-unreadable-figures` `a-partial-figure` `the-hosts-wording` `no-values-no-figures` `a-gap-figure-not-read` `a-gap-figure-unreadable` `a-figure-of-no-gap-keeps-the-usual-reasons` |
| CK-7 | an entry that opens | `a-good-link` `where-a-link-leads` `a-refused-link` `no-link-on-a-hidden-label` `a-hidden-label-that-was-given` |
| CK-8 | an entry that is not in the picture stays | `figures-after-the-words` |
| CK-9 | the words are told and the sign is not | `nine-fills-the-ninth-shows-a-number` `a-list-with-its-name` `own-signs-stand-for-the-patterns` |
| CK-10 | room, forced colours and contrast | `room-for-all` `entries-wrap` `one-entry-a-line` `a-very-long-word` `the-same-with-colours-taken-away` `forced-colours-in-the-dark` `own-signs-can-be-read` `own-signs-in-forced-colours` `own-signs-in-forced-colours-in-the-dark` |
| CK-11 | lists set anew | `a-list-set-anew` `a-shape-set-anew` `several-changes-in-one-turn` `two-changes-in-two-turns` `the-focus-stays-with-its-key` `without-keys-the-same-link-and-name` `a-gone-record-leaves-the-focus-on-the-part` `the-same-link-alone-when-one-entry-has-it` `a-link-refused-anew` `own-signs-that-come` `own-signs-taken-away` |

The case names are short for `color-key/key/<name>`.

## Running them against an implementation

The implementation writes one binding: `render` maps to its tag or factory and `observe` returns the values above. A
runner drives each case of the suite and judges it. A JavaScript implementation imports `colorKeySuite` from
`@webeverything/conformance-vectors`. Grade `alike`, `colour`, `together`, `lines`, `seen`, `sideways`, `bigEnough`, `readable`,
`own`, `ground` and `surface` in a real browser.
