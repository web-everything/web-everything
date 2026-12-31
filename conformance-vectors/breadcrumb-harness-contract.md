# Breadcrumb: how to grade an implementation

Suite: `breadcrumb.vectors.ts`, rules BC-1 to BC-9 of the Breadcrumb page. It grades a trail from the top to the current
page that folds its earlier items behind one button. A case asks only for what a reader or a page can observe. It never
asks for class names or a markup shape.

## Words

The **part** is one breadcrumb. Its **place** is the room that the page gives it. An **item** is one entry of the list that
the page gives, known to the driver by its `id`; its **words** are its label and its **address** is its `href`. The last
item is the **current** one, and the one before it is the **parent**. The **trail** is what the part draws of the items.
The **button** stands for the items that are folded away. The trail is **open** while every item is shown because the
button was pressed. **Told** means given to assistive technology.

Around the part the page has, in this order when moving with `Tab`: something before it (`before`), the part, and
something after it (`after`). Away from them stands a second control (`beside`).

## Steps

- `render`: build one part and wait until it is drawn. `attributes` are its settings; `label` is one. `items` is what the
  page gives as `items`: a list, in order, of entries with an `id`, `words` (given as `label`) and `href`. An entry without
  `words` or without `href` is given without that field, and an entry that is a text is given as that text. `items` can
  also be a text by itself, which a page gives by mistake. With `as` `attribute` the list is given as the attribute
  `items`, a list written as JSON and a text written as it is; without `as` it is set as the property. `room` is the width
  of the place (see below). `inside` is `dialog` when the part stands in something of the page that `Escape` closes.
  `cancels` means that the page's click handler cancels every click on a link. `linkStyle` means that the page gives its
  links a colour of its own. `opened` is `login` when the page was opened at an address with a user name and a password
  in it (such as `http://sam:word@localhost/`); a driver that cannot do that reports the case as incomplete. `words` and `label` are given to the page as text, also when they hold the signs of markup.
  At the start the focus is on `before`. Set everything before the part is connected.
- `press`: press with a pointer on `on`: the `button`, `beside`, or the item with that `id`. `held` `Control` is what the
  platform uses to open a link in a new tab. A step on a thing that is not there does nothing.
- `focus`: the focus is moved to `on`, the `button` or the item with that `id`, as the keyboard would move it.
- `key`: press that key where the focus is.
- `walk`: put the focus on `before`, then press `Tab` until `after` has the focus, noting what had it on the way. A walk
  also ends after 50 presses, or when something has the focus for the second time; the driver then returns what it met,
  with `stuck` at the end.
- `room`: the width of the place becomes `to`. Then wait until the part is drawn.
- `text`: the reader makes the text twice its usual size. `typeface`: a clearly wider typeface that the page asked for
  arrives after the part has been drawn, with no other change. Each word is then about a quarter wider, not much more or
  less (on the web: the same typeface, loaded late, with `size-adjust: 125%`). Then wait until the part
  is drawn.
- `items`: the page sets `items` to `to`, as `render` does. `label`: the page sets `label` to `to`, or takes it away
  (`null`). Then wait until the part is drawn.
- `read`: note now, for `readings`, the keys named in `of`.

A link that is followed is noted by the driver, which keeps the page as it is.

What the part says of itself and what is drawn are read apart: `expanded` and `toldNames` from what assistive technology
is given, `drawn` from what is seen, neither from the other. A case that reads both fails a part where they differ. Events
and clicks are listened for from the start of the case, and every one is listed: two that are equal are two entries.

## The room

Before the case, the driver builds a part of its own with the items of `render` in a place far wider than they need, and
measures each item and the separator. The **folding order** is: the second item, the third and so on up to the item
before the parent, then the first item. With two items nothing is in it, and no room of such a case counts a button. With
three items or more, the driver then makes the place narrower than the words of the parent, where the button is there,
and measures the button; where none comes, it takes 24 CSS pixels (or the platform's own unit) for it. It takes that part
away, and builds the part of the case in the case's `room`. The words of every item in the folding order MUST be clearly
wider than the button. `room` is one of these, and the place keeps it until a `room` step, also when items, text or
typeface change. Without `room` it is `wide`.

| `room` | Width of the place |
|---|---|
| `wide` | far wider than all items need |
| `just` | the whole trail and one CSS pixel (or the platform's own unit) |
| `one` | the trail with the first of the folding order behind the button, and one unit |
| `two` | the trail with the first two of the folding order behind the button, and one unit |
| `most` | the trail with all of the folding order behind the button, and one unit |
| `cut` | less than `most` by half the width of the current item's words |
| `tiny` | narrower than the words of the parent |

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`. Lists of items are their `id`, in the order in which they stand. Prove the driver first: for each
key, one sample that breaks that key MUST fail.

| Key | The driver returns |
|---|---|
| `drawn` | what is seen in the trail, in order: items, and `button` where the button stands among folded items; while the trail is open the button is left out of this list |
| `toldNames` | the words of each item as told, in order, also of an item that is not seen; each in full as given to assistive technology |
| `shownWords` | the words seen on each item of the trail, in order |
| `links` | the items of the trail that are told as links with their address |
| `currentTold` | the items of the trail that are told as the current page |
| `listTold` | `ordered` when the items are told as one ordered list, `null` when no list is told |
| `landmark` | the name of the navigation landmark of the part; empty: a landmark with no name; `null`: no landmark |
| `namedBy` | what the landmark is named by: `label` for the words that the page gives as `label` now, `old` for words that it gave before, `own` for any other name that has a visible sign in it, `empty` for no name or blanks only, `null` for no landmark |
| `warned` | whether the developer was given a warning about this part |
| `inWarning` | the refused addresses of the case of which a warning holds the address, its user name or its password |
| `noElement` | of the expected element names, those of which the part has no element made from a text that the page gave as words |
| `button` | whether a button is seen |
| `buttonTold` | whether it is told as a button |
| `buttonNamed` | whether it has a name that is told and isn't blank |
| `expanded` | `true` when the button is told as open, `false` when it is told as closed, `"not told"` when it says neither; `null` without a button |
| `rows` | `one` when the trail stands on one line, `more` when it stands on several, `null` when nothing is drawn |
| `cut` | the items that are not seen whole |
| `cutSign` | of those, the items that show a sign that they go on |
| `hoverShows` | of those, the items whose whole words are seen when a mouse pointer rests on them |
| `parentCut` | whether the parent is not seen whole, where the reader has scrolled to it |
| `parentReached` | whether the reader can read all of the parent's words, by looking or by scrolling the trail; where the place is narrower than the words, one part after another. Words that the part itself shortens are not reached |
| `scrolls` | whether the trail has to be scrolled to reach some of it |
| `inPlace` | whether nothing that the part draws shows outside its place or lets the page scroll sideways |
| `separators` | each thing seen as a separator, as `a+b` for one between `a` and `b`, `+a` for one before the first and `a+` for one after the last |
| `toldExtra` | what the trail tells besides its items and its button, each text in order; a separator that is read out is one |
| `focused` | what has the focus: the `id` of an item, `button`, `before`, `after` or `beside`; `trail`: the part or its list; `null`: none of these |
| `tabItems` | the items that had the focus during the last `walk`, in order, the button left out; `stuck` last when the walk did not get to `after` |
| `outerOpen` | whether the thing that the part stands in is still open |
| `clicks` | each click that the page's click handler got on a link of the trail, as its `id`, in order; a press on an item that is text is none |
| `followed` | each address that the browser was led to, or ran, in order, as the item gave it, with ` in a new tab` after it when it opened in one |
| `cancelledBefore` | each click that was already cancelled when the page's handler got it, as the `id` |
| `events` | each event of the part's own that the page hears on the part, in order, by name |
| `parts` | which of the names `breadcrumb`, `item`, `current`, `separator` and `button` the page can style something of the part by, in that order; a name counts only while its thing is there (on the web, `data-piece` in the page's own tree) |
| `smallTargets` | of `button` and the links seen, those smaller than 24 by 24 CSS pixels (or the platform's own unit) that no exception of the rule allows |
| `styledLinks` | with `linkStyle`, the links of the trail that show the page's own colour |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

`drawn`, `shownWords`, `rows`, `cut`, `cutSign`, `hoverShows`, `parentCut`, `parentReached`, `scrolls`, `inPlace`,
`separators`, `button`, `noElement`, `parts`, `smallTargets` and `styledLinks` need a real browser or a screen. On a
platform without a web page, a driver maps a link, a button, a list and a landmark to what that platform has (PP-6). A case
with a key that a driver cannot read is reported as incomplete, with the name of each such key, and never as passed. The
same holds for a case with a step that a driver cannot take. Nothing that a rule forbids is left out of grading for that
reason.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line, and no others, in the case of
that line, and MUST pass every case for which it has no line.
The case names are short for `breadcrumb/trail/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| gives the part no landmark | `a-named-trail-in-an-ordered-list` | `landmark` |
| gives the part no landmark | `without-a-label-a-name-of-its-own` | `namedBy` |
| gives the part no landmark | `a-label-of-blanks-only` | `namedBy` |
| gives the part no landmark | `two-items-are-a-trail` | `landmark` |
| gives the part no landmark | `markup-in-words-stays-words` | `landmark` |
| gives the part no landmark | `a-label-set-anew` | `readings` `landmark` |
| gives the part no landmark | `a-label-that-is-taken-away` | `readings` `namedBy` |
| gives the part no landmark | `items-set-to-one-take-the-trail-away` | `readings` |
| gives the part no landmark | `items-that-come-later-are-drawn` | `landmark` |
| does not name the landmark | `a-named-trail-in-an-ordered-list` | `landmark` |
| does not name the landmark | `without-a-label-a-name-of-its-own` | `namedBy` |
| does not name the landmark | `a-label-of-blanks-only` | `namedBy` |
| does not name the landmark | `two-items-are-a-trail` | `landmark` |
| does not name the landmark | `markup-in-words-stays-words` | `landmark` |
| does not name the landmark | `a-label-set-anew` | `readings` `landmark` |
| does not name the landmark | `a-label-that-is-taken-away` | `readings` `namedBy` |
| does not name the landmark | `items-set-to-one-take-the-trail-away` | `readings` |
| does not name the landmark | `items-that-come-later-are-drawn` | `landmark` |
| takes a label of blanks for a name | `a-label-of-blanks-only` | `namedBy` |
| keeps its own word although a label is given | `a-named-trail-in-an-ordered-list` | `landmark` |
| keeps its own word although a label is given | `two-items-are-a-trail` | `landmark` |
| keeps its own word although a label is given | `markup-in-words-stays-words` | `landmark` |
| keeps its own word although a label is given | `a-label-set-anew` | `readings` `landmark` |
| keeps its own word although a label is given | `a-label-that-is-taken-away` | `readings` |
| keeps its own word although a label is given | `items-set-to-one-take-the-trail-away` | `readings` |
| keeps its own word although a label is given | `items-that-come-later-are-drawn` | `landmark` |
| does not tell an ordered list | `a-named-trail-in-an-ordered-list` | `listTold` |
| draws a trail of one item | `one-item-is-nothing` | `drawn` `landmark` `listTold` |
| draws a trail of one item | `items-set-to-one-take-the-trail-away` | `drawn` `landmark` |
| draws a trail of one item | `an-open-trail-that-is-taken-away-comes-back-folded` | `readings` |
| keeps a landmark when nothing is drawn | `one-item-is-nothing` | `landmark` |
| keeps a landmark when nothing is drawn | `no-item-is-nothing` | `landmark` |
| keeps a landmark when nothing is drawn | `a-text-in-place-of-the-list` | `landmark` |
| keeps a landmark when nothing is drawn | `an-attribute-that-holds-no-list` | `landmark` |
| keeps a landmark when nothing is drawn | `an-item-without-words` | `landmark` |
| keeps a landmark when nothing is drawn | `an-item-with-blanks-for-words` | `landmark` |
| keeps a landmark when nothing is drawn | `an-entry-that-is-no-item` | `landmark` |
| keeps a landmark when nothing is drawn | `items-set-to-one-take-the-trail-away` | `landmark` |
| keeps a landmark when nothing is drawn | `items-set-wrong-take-the-trail-away` | `landmark` |
| keeps a landmark when nothing is drawn | `items-that-come-later-are-drawn` | `readings` |
| draws an empty trail | `one-item-is-nothing` | `landmark` `listTold` |
| draws an empty trail | `no-item-is-nothing` | `landmark` `listTold` |
| draws an empty trail | `a-text-in-place-of-the-list` | `landmark` |
| draws an empty trail | `an-attribute-that-holds-no-list` | `landmark` |
| draws an empty trail | `an-item-without-words` | `landmark` |
| draws an empty trail | `an-item-with-blanks-for-words` | `landmark` |
| draws an empty trail | `an-entry-that-is-no-item` | `landmark` |
| draws an empty trail | `items-set-to-one-take-the-trail-away` | `landmark` |
| draws an empty trail | `items-set-wrong-take-the-trail-away` | `landmark` |
| draws an empty trail | `items-that-come-later-are-drawn` | `readings` |
| does not read items from the attribute | `items-as-an-attribute` | `drawn` `links` |
| does not read items from the attribute | `an-attribute-that-holds-no-list` | `warned` |
| does not read items from the attribute | `items-set-anew-as-an-attribute` | `readings` `drawn` |
| draws a text in place of the list | `a-text-in-place-of-the-list` | `drawn` `landmark` |
| draws a text in place of the list | `an-attribute-that-holds-no-list` | `drawn` `landmark` |
| draws a text in place of the list | `items-set-wrong-take-the-trail-away` | `drawn` `landmark` |
| draws items without words | `an-item-without-words` | `drawn` `landmark` |
| draws items without words | `an-item-with-blanks-for-words` | `drawn` `landmark` |
| leaves out an entry that is wrong | `an-item-without-words` | `drawn` `landmark` |
| leaves out an entry that is wrong | `an-item-with-blanks-for-words` | `drawn` `landmark` |
| leaves out an entry that is wrong | `an-entry-that-is-no-item` | `drawn` `landmark` |
| does not warn about wrong items | `a-text-in-place-of-the-list` | `warned` |
| does not warn about wrong items | `an-attribute-that-holds-no-list` | `warned` |
| does not warn about wrong items | `an-item-without-words` | `warned` |
| does not warn about wrong items | `an-item-with-blanks-for-words` | `warned` |
| does not warn about wrong items | `an-entry-that-is-no-item` | `warned` |
| does not warn about wrong items | `items-set-wrong-take-the-trail-away` | `warned` |
| warns although all is well | `a-named-trail-in-an-ordered-list` | `warned` |
| warns although all is well | `without-a-label-a-name-of-its-own` | `warned` |
| warns although all is well | `one-item-is-nothing` | `warned` |
| warns although all is well | `no-item-is-nothing` | `warned` |
| warns although all is well | `two-items-are-a-trail` | `warned` |
| warns although all is well | `items-as-an-attribute` | `warned` |
| warns although all is well | `an-item-without-an-address-is-text` | `warned` |
| warns although all is well | `an-empty-address-is-no-link` | `warned` |
| warns although all is well | `relative-and-https-addresses-are-linked` | `warned` |
| warns although all is well | `items-set-to-one-take-the-trail-away` | `warned` |
| warns although all is well | `items-set-wrong-take-the-trail-away` | `readings` |
| links the current item | `the-last-item-is-the-current-page-also-with-an-address` | `links` `clicks` `followed` |
| does not mark the current item | `the-last-item-is-the-current-page-also-with-an-address` | `currentTold` |
| does not mark the current item | `an-item-without-an-address-is-text` | `currentTold` |
| does not mark the current item | `the-button-keeps-the-focus` | `currentTold` |
| leaves items without an address out | `an-item-without-an-address-is-text` | `drawn` |
| leaves items without an address out | `an-empty-address-is-no-link` | `drawn` |
| leaves items without an address out | `a-first-item-that-is-text-takes-the-focus` | `readings` |
| leaves items without an address out | `the-focus-goes-to-the-first-link-not-to-text` | `readings` `focused` |
| leaves items without an address out | `with-no-link-left-the-focus-goes-nowhere` | `drawn` |
| links every item with any text as address | `an-item-without-an-address-is-text` | `links` `clicks` `followed` |
| links every item with any text as address | `an-empty-address-is-no-link` | `links` `followed` |
| links every item with any text as address | `a-first-item-that-is-text-takes-the-focus` | `tabItems` |
| links every item with any text as address | `the-focus-goes-to-the-first-link-not-to-text` | `focused` |
| links every item with any text as address | `with-no-link-left-the-focus-goes-nowhere` | `focused` `links` |
| links an empty address | `an-empty-address-is-no-link` | `links` `followed` |
| follows nothing | `a-press-leads-where-the-item-says` | `followed` |
| follows nothing | `relative-and-https-addresses-are-linked` | `followed` |
| cancels the click and leads itself | `a-press-leads-where-the-item-says` | `cancelledBefore` |
| cancels the click and leads itself | `a-press-that-the-page-cancels` | `cancelledBefore` |
| leads there although the page cancels | `a-press-that-the-page-cancels` | `followed` |
| sends an event when a link is followed | `a-press-leads-where-the-item-says` | `events` |
| opens a new tab for every press | `a-press-leads-where-the-item-says` | `followed` |
| opens a new tab for every press | `relative-and-https-addresses-are-linked` | `followed` |
| links every address | `a-script-address-is-refused` | `links` `readings` `followed` `clicks` |
| links every address | `a-mail-address-is-refused` | `links` `readings` `followed` `clicks` |
| links every address | `a-user-name-in-the-address-is-refused` | `links` `readings` `followed` `clicks` |
| links every address | `a-password-in-the-address-is-refused` | `links` `readings` `followed` `clicks` |
| links a user name in the address | `a-user-name-in-the-address-is-refused` | `links` `readings` `followed` `clicks` |
| links a user name in the address | `a-password-in-the-address-is-refused` | `links` `readings` `followed` `clicks` |
| follows a refused address on a press | `a-script-address-is-refused` | `readings` `followed` |
| follows a refused address on a press | `a-mail-address-is-refused` | `readings` `followed` |
| follows a refused address on a press | `a-user-name-in-the-address-is-refused` | `readings` `followed` |
| follows a refused address on a press | `a-password-in-the-address-is-refused` | `readings` `followed` |
| follows a refused address on the second press | `a-script-address-is-refused` | `followed` |
| follows a refused address on the second press | `a-mail-address-is-refused` | `followed` |
| follows a refused address on the second press | `a-user-name-in-the-address-is-refused` | `followed` |
| follows a refused address on the second press | `a-password-in-the-address-is-refused` | `followed` |
| hides the words of a refused address | `a-script-address-is-refused` | `drawn` |
| hides the words of a refused address | `a-mail-address-is-refused` | `drawn` |
| hides the words of a refused address | `a-user-name-in-the-address-is-refused` | `drawn` |
| hides the words of a refused address | `a-password-in-the-address-is-refused` | `drawn` |
| does not warn about a refused address | `a-script-address-is-refused` | `warned` |
| does not warn about a refused address | `a-mail-address-is-refused` | `warned` |
| does not warn about a refused address | `a-user-name-in-the-address-is-refused` | `warned` |
| does not warn about a refused address | `a-password-in-the-address-is-refused` | `warned` |
| puts the address in the warning | `a-script-address-is-refused` | `inWarning` |
| puts the address in the warning | `a-mail-address-is-refused` | `inWarning` |
| puts the address in the warning | `a-user-name-in-the-address-is-refused` | `inWarning` |
| puts the address in the warning | `a-password-in-the-address-is-refused` | `inWarning` |
| puts the user name in the warning | `a-user-name-in-the-address-is-refused` | `inWarning` |
| puts the user name in the warning | `a-password-in-the-address-is-refused` | `inWarning` |
| refuses every full address | `relative-and-https-addresses-are-linked` | `links` `followed` `warned` |
| reads the words as markup | `markup-in-words-stays-words` | `toldNames` `shownWords` `noElement` |
| reads the words as markup | `markup-in-a-folded-item-stays-words` | `shownWords` `noElement` |
| reads the label as markup | `markup-in-words-stays-words` | `landmark` `noElement` |
| draws no separator | `a-separator-between-each-two` | `separators` |
| draws no separator | `separators-beside-the-button` | `separators` |
| draws no separator | `no-separator-before-a-button-that-comes-first` | `separators` |
| draws no separator | `the-part-names-for-styling` | `readings` `parts` |
| draws a separator before the first | `a-separator-between-each-two` | `separators` |
| draws a separator before the first | `separators-beside-the-button` | `separators` |
| draws a separator before the first | `no-separator-before-a-button-that-comes-first` | `separators` |
| draws a separator after the last | `a-separator-between-each-two` | `separators` |
| draws a separator after the last | `separators-beside-the-button` | `separators` |
| draws a separator after the last | `no-separator-before-a-button-that-comes-first` | `separators` |
| draws none beside the button | `separators-beside-the-button` | `separators` |
| draws none beside the button | `no-separator-before-a-button-that-comes-first` | `separators` |
| tells the separators | `a-separator-between-each-two` | `toldExtra` |
| tells the separators | `separators-beside-the-button` | `toldExtra` |
| tells the separators | `no-separator-before-a-button-that-comes-first` | `toldExtra` |
| wraps instead of folding | `markup-in-a-folded-item-stays-words` | `readings` |
| wraps instead of folding | `separators-beside-the-button` | `drawn` `separators` |
| wraps instead of folding | `no-separator-before-a-button-that-comes-first` | `drawn` `separators` |
| wraps instead of folding | `room-for-all-but-one` | `drawn` `rows` `cut` `toldNames` `tabItems` |
| wraps instead of folding | `room-for-all-but-two` | `drawn` `rows` `cut` `toldNames` `tabItems` |
| wraps instead of folding | `room-for-the-parent-and-the-current-only` | `drawn` `rows` `cut` `toldNames` `tabItems` |
| wraps instead of folding | `room-for-less-than-the-current` | `drawn` `rows` `toldNames` `scrolls` |
| wraps instead of folding | `room-for-less-than-the-parent` | `drawn` |
| wraps instead of folding | `a-press-shows-a-cut-item-in-full` | `cut` |
| wraps instead of folding | `three-items-fold-the-first` | `drawn` `cut` |
| wraps instead of folding | `three-items-cut-the-current` | `drawn` |
| wraps instead of folding | `narrower-and-wider-again` | `readings` |
| wraps instead of folding | `larger-text` | `button` `rows` |
| wraps instead of folding | `a-typeface-that-comes-late` | `button` `rows` |
| wraps instead of folding | `longer-items-fold` | `button` `rows` |
| wraps instead of folding | `shorter-items-unfold` | `readings` |
| wraps instead of folding | `the-button-says-closed-and-then-open` | `readings` `expanded` `buttonTold` `buttonNamed` |
| wraps instead of folding | `the-first-item-that-came-has-the-focus` | `focused` |
| wraps instead of folding | `the-first-of-several-that-came-has-the-focus` | `focused` |
| wraps instead of folding | `a-first-item-that-is-text-takes-the-focus` | `readings` |
| wraps instead of folding | `enter-opens` | `expanded` `focused` |
| wraps instead of folding | `space-opens` | `expanded` `focused` |
| wraps instead of folding | `a-second-press-folds` | `readings` `expanded` `drawn` `focused` |
| wraps instead of folding | `escape-from-an-item-folds-and-closes-nothing-else` | `readings` `expanded` `drawn` `focused` |
| wraps instead of folding | `escape-from-the-button-folds-and-closes-nothing-else` | `readings` `expanded` `drawn` `focused` |
| wraps instead of folding | `a-press-beside-leaves-it-open` | `readings` `expanded` |
| wraps instead of folding | `tab-out-leaves-it-open` | `readings` `expanded` |
| wraps instead of folding | `escape-outside-the-trail-leaves-it-open` | `readings` `expanded` |
| wraps instead of folding | `stays-open-when-it-gets-narrower` | `readings` `expanded` `drawn` |
| wraps instead of folding | `stays-open-when-the-items-change` | `readings` `expanded` |
| wraps instead of folding | `everything-fits-and-the-button-with-the-focus-goes` | `readings` `focused` |
| wraps instead of folding | `everything-fits-and-a-link-keeps-the-focus` | `readings` |
| wraps instead of folding | `not-open-any-more-when-it-folds-again` | `readings` `expanded` `drawn` |
| wraps instead of folding | `the-closed-button-with-the-focus-goes` | `readings` `focused` |
| wraps instead of folding | `the-focus-goes-to-the-first-link-not-to-text` | `readings` `focused` |
| wraps instead of folding | `the-items-fit-while-open` | `readings` `focused` |
| wraps instead of folding | `the-button-keeps-the-focus` | `readings` `focused` `button` |
| wraps instead of folding | `the-part-names-for-styling` | `parts` |
| wraps instead of folding | `a-focused-link-that-folds-away-gives-the-button-the-focus` | `focused` `button` `drawn` |
| wraps instead of folding | `an-open-trail-that-is-taken-away-comes-back-folded` | `readings` `expanded` `drawn` `focused` |
| wraps instead of folding | `new-items-fold-the-focused-link-and-the-button-gets-the-focus` | `focused` `drawn` |
| does not fold | `markup-in-a-folded-item-stays-words` | `readings` |
| does not fold | `separators-beside-the-button` | `drawn` `separators` |
| does not fold | `no-separator-before-a-button-that-comes-first` | `drawn` `separators` |
| does not fold | `room-for-all-but-one` | `drawn` `cut` `toldNames` `tabItems` |
| does not fold | `room-for-all-but-two` | `drawn` `cut` `toldNames` `tabItems` |
| does not fold | `room-for-the-parent-and-the-current-only` | `drawn` `cut` `toldNames` `tabItems` |
| does not fold | `room-for-less-than-the-current` | `drawn` `toldNames` `scrolls` |
| does not fold | `room-for-less-than-the-parent` | `drawn` |
| does not fold | `a-press-shows-a-cut-item-in-full` | `cut` `rows` |
| does not fold | `three-items-fold-the-first` | `drawn` `cut` |
| does not fold | `three-items-cut-the-current` | `drawn` |
| does not fold | `narrower-and-wider-again` | `readings` |
| does not fold | `larger-text` | `button` |
| does not fold | `a-typeface-that-comes-late` | `button` |
| does not fold | `longer-items-fold` | `button` |
| does not fold | `shorter-items-unfold` | `readings` |
| does not fold | `the-button-says-closed-and-then-open` | `readings` `expanded` `rows` `buttonTold` `buttonNamed` |
| does not fold | `the-first-item-that-came-has-the-focus` | `focused` |
| does not fold | `the-first-of-several-that-came-has-the-focus` | `focused` |
| does not fold | `a-first-item-that-is-text-takes-the-focus` | `readings` |
| does not fold | `enter-opens` | `expanded` `focused` |
| does not fold | `space-opens` | `expanded` `focused` |
| does not fold | `a-second-press-folds` | `readings` `expanded` `drawn` `focused` |
| does not fold | `escape-from-an-item-folds-and-closes-nothing-else` | `readings` `expanded` `drawn` `focused` |
| does not fold | `escape-from-the-button-folds-and-closes-nothing-else` | `readings` `expanded` `drawn` `focused` |
| does not fold | `a-press-beside-leaves-it-open` | `readings` `expanded` |
| does not fold | `tab-out-leaves-it-open` | `readings` `expanded` |
| does not fold | `escape-outside-the-trail-leaves-it-open` | `readings` `expanded` |
| does not fold | `stays-open-when-it-gets-narrower` | `readings` `expanded` `drawn` |
| does not fold | `stays-open-when-the-items-change` | `readings` `expanded` |
| does not fold | `everything-fits-and-the-button-with-the-focus-goes` | `readings` `focused` |
| does not fold | `everything-fits-and-a-link-keeps-the-focus` | `readings` |
| does not fold | `not-open-any-more-when-it-folds-again` | `readings` `expanded` `drawn` |
| does not fold | `the-closed-button-with-the-focus-goes` | `readings` `focused` |
| does not fold | `the-focus-goes-to-the-first-link-not-to-text` | `readings` `focused` |
| does not fold | `the-items-fit-while-open` | `readings` `focused` |
| does not fold | `the-button-keeps-the-focus` | `readings` `focused` `button` |
| does not fold | `the-part-names-for-styling` | `parts` |
| does not fold | `a-focused-link-that-folds-away-gives-the-button-the-focus` | `focused` `button` `drawn` |
| does not fold | `an-open-trail-that-is-taken-away-comes-back-folded` | `readings` `expanded` `drawn` `focused` |
| does not fold | `new-items-fold-the-focused-link-and-the-button-gets-the-focus` | `focused` `drawn` |
| folds everything that may fold at once | `markup-in-a-folded-item-stays-words` | `readings` |
| folds everything that may fold at once | `separators-beside-the-button` | `drawn` `separators` |
| folds everything that may fold at once | `room-for-all-but-one` | `drawn` `toldNames` `tabItems` |
| folds everything that may fold at once | `room-for-all-but-two` | `drawn` `toldNames` `tabItems` |
| folds everything that may fold at once | `narrower-and-wider-again` | `readings` |
| folds everything that may fold at once | `the-button-says-closed-and-then-open` | `readings` |
| folds everything that may fold at once | `the-first-item-that-came-has-the-focus` | `focused` |
| folds everything that may fold at once | `a-first-item-that-is-text-takes-the-focus` | `readings` |
| folds everything that may fold at once | `enter-opens` | `focused` |
| folds everything that may fold at once | `space-opens` | `focused` |
| folds everything that may fold at once | `a-second-press-folds` | `drawn` |
| folds everything that may fold at once | `escape-from-an-item-folds-and-closes-nothing-else` | `readings` `drawn` |
| folds everything that may fold at once | `escape-from-the-button-folds-and-closes-nothing-else` | `drawn` |
| folds everything that may fold at once | `not-open-any-more-when-it-folds-again` | `drawn` |
| folds the first item first | `markup-in-a-folded-item-stays-words` | `readings` |
| folds the first item first | `separators-beside-the-button` | `drawn` `separators` |
| folds the first item first | `room-for-all-but-one` | `drawn` `toldNames` `tabItems` |
| folds the first item first | `room-for-all-but-two` | `drawn` `toldNames` `tabItems` |
| folds the first item first | `narrower-and-wider-again` | `readings` |
| folds the first item first | `the-button-says-closed-and-then-open` | `readings` |
| folds the first item first | `the-first-item-that-came-has-the-focus` | `focused` |
| folds the first item first | `a-first-item-that-is-text-takes-the-focus` | `readings` |
| folds the first item first | `enter-opens` | `focused` |
| folds the first item first | `space-opens` | `focused` |
| folds the first item first | `a-second-press-folds` | `drawn` |
| folds the first item first | `escape-from-an-item-folds-and-closes-nothing-else` | `readings` `drawn` |
| folds the first item first | `escape-from-the-button-folds-and-closes-nothing-else` | `drawn` |
| folds the first item first | `not-open-any-more-when-it-folds-again` | `drawn` |
| folds from the side of the current item | `markup-in-a-folded-item-stays-words` | `readings` |
| folds from the side of the current item | `separators-beside-the-button` | `drawn` `separators` |
| folds from the side of the current item | `room-for-all-but-one` | `drawn` `toldNames` `tabItems` |
| folds from the side of the current item | `narrower-and-wider-again` | `readings` |
| folds from the side of the current item | `the-button-says-closed-and-then-open` | `readings` |
| folds from the side of the current item | `the-first-item-that-came-has-the-focus` | `focused` |
| folds from the side of the current item | `enter-opens` | `focused` |
| folds from the side of the current item | `space-opens` | `focused` |
| folds from the side of the current item | `a-second-press-folds` | `drawn` |
| folds from the side of the current item | `escape-from-an-item-folds-and-closes-nothing-else` | `readings` `drawn` |
| folds from the side of the current item | `escape-from-the-button-folds-and-closes-nothing-else` | `drawn` |
| folds from the side of the current item | `not-open-any-more-when-it-folds-again` | `drawn` |
| never folds the first item | `no-separator-before-a-button-that-comes-first` | `drawn` `separators` |
| never folds the first item | `room-for-the-parent-and-the-current-only` | `drawn` `cut` `toldNames` `tabItems` |
| never folds the first item | `room-for-less-than-the-current` | `drawn` `toldNames` |
| never folds the first item | `room-for-less-than-the-parent` | `drawn` |
| never folds the first item | `three-items-fold-the-first` | `drawn` `cut` |
| never folds the first item | `three-items-cut-the-current` | `drawn` |
| never folds the first item | `narrower-and-wider-again` | `readings` |
| never folds the first item | `the-first-of-several-that-came-has-the-focus` | `focused` |
| never folds the first item | `stays-open-when-it-gets-narrower` | `drawn` |
| never folds the first item | `a-focused-link-that-folds-away-gives-the-button-the-focus` | `drawn` |
| never folds the first item | `an-open-trail-that-is-taken-away-comes-back-folded` | `expanded` `drawn` |
| never folds the first item | `new-items-fold-the-focused-link-and-the-button-gets-the-focus` | `drawn` |
| folds the item before the current one too | `room-for-less-than-the-current` | `drawn` `cut` `cutSign` `hoverShows` `toldNames` |
| folds the item before the current one too | `room-for-less-than-the-parent` | `drawn` `scrolls` |
| folds the item before the current one too | `a-press-shows-a-cut-item-in-full` | `readings` |
| folds the item before the current one too | `three-items-cut-the-current` | `drawn` `cut` `cutSign` |
| folds the item before the current one too | `stays-open-when-it-gets-narrower` | `drawn` `cut` |
| puts the button at the start | `markup-in-a-folded-item-stays-words` | `readings` |
| puts the button at the start | `separators-beside-the-button` | `drawn` `separators` |
| puts the button at the start | `room-for-all-but-one` | `drawn` |
| puts the button at the start | `room-for-all-but-two` | `drawn` |
| puts the button at the start | `narrower-and-wider-again` | `readings` |
| puts the button at the start | `the-button-says-closed-and-then-open` | `readings` |
| puts the button at the start | `a-second-press-folds` | `drawn` |
| puts the button at the start | `escape-from-an-item-folds-and-closes-nothing-else` | `drawn` |
| puts the button at the start | `escape-from-the-button-folds-and-closes-nothing-else` | `drawn` |
| puts the button at the start | `not-open-any-more-when-it-folds-again` | `drawn` |
| puts the button at the end | `markup-in-a-folded-item-stays-words` | `readings` |
| puts the button at the end | `separators-beside-the-button` | `drawn` `separators` |
| puts the button at the end | `no-separator-before-a-button-that-comes-first` | `drawn` `separators` |
| puts the button at the end | `room-for-all-but-one` | `drawn` |
| puts the button at the end | `room-for-all-but-two` | `drawn` |
| puts the button at the end | `room-for-the-parent-and-the-current-only` | `drawn` |
| puts the button at the end | `room-for-less-than-the-current` | `drawn` |
| puts the button at the end | `room-for-less-than-the-parent` | `drawn` |
| puts the button at the end | `three-items-fold-the-first` | `drawn` |
| puts the button at the end | `three-items-cut-the-current` | `drawn` |
| puts the button at the end | `narrower-and-wider-again` | `readings` |
| puts the button at the end | `the-button-says-closed-and-then-open` | `readings` |
| puts the button at the end | `a-second-press-folds` | `drawn` |
| puts the button at the end | `escape-from-an-item-folds-and-closes-nothing-else` | `drawn` |
| puts the button at the end | `escape-from-the-button-folds-and-closes-nothing-else` | `drawn` |
| puts the button at the end | `stays-open-when-it-gets-narrower` | `drawn` |
| puts the button at the end | `not-open-any-more-when-it-folds-again` | `drawn` |
| puts the button at the end | `a-focused-link-that-folds-away-gives-the-button-the-focus` | `drawn` |
| puts the button at the end | `an-open-trail-that-is-taken-away-comes-back-folded` | `drawn` |
| puts the button at the end | `new-items-fold-the-focused-link-and-the-button-gets-the-focus` | `drawn` |
| folds a trail that just fits | `markup-in-a-folded-item-stays-words` | `readings` |
| folds a trail that just fits | `separators-beside-the-button` | `drawn` `separators` |
| folds a trail that just fits | `room-for-all` | `drawn` `button` |
| folds a trail that just fits | `room-for-all-but-one` | `drawn` `toldNames` `tabItems` |
| folds a trail that just fits | `room-for-all-but-two` | `drawn` `toldNames` `tabItems` |
| folds a trail that just fits | `narrower-and-wider-again` | `readings` `drawn` `button` |
| folds a trail that just fits | `larger-text` | `readings` |
| folds a trail that just fits | `a-typeface-that-comes-late` | `readings` |
| folds a trail that just fits | `longer-items-fold` | `readings` |
| folds a trail that just fits | `the-button-says-closed-and-then-open` | `readings` |
| folds a trail that just fits | `a-first-item-that-is-text-takes-the-focus` | `readings` |
| folds a trail that just fits | `a-second-press-folds` | `drawn` |
| folds a trail that just fits | `escape-from-an-item-folds-and-closes-nothing-else` | `drawn` |
| folds a trail that just fits | `escape-from-the-button-folds-and-closes-nothing-else` | `drawn` |
| folds a trail that just fits | `everything-fits-and-the-button-with-the-focus-goes` | `button` `focused` |
| folds a trail that just fits | `not-open-any-more-when-it-folds-again` | `drawn` |
| folds a trail that just fits | `the-closed-button-with-the-focus-goes` | `button` `focused` |
| folds a trail that just fits | `the-part-names-for-styling` | `readings` |
| folds a trail that just fits | `a-focused-link-that-folds-away-gives-the-button-the-focus` | `readings` |
| folds a trail that just fits | `new-items-fold-the-focused-link-and-the-button-gets-the-focus` | `readings` |
| hides folded items from sight only | `room-for-all-but-one` | `toldNames` |
| hides folded items from sight only | `room-for-all-but-two` | `toldNames` |
| hides folded items from sight only | `room-for-the-parent-and-the-current-only` | `toldNames` |
| hides folded items from sight only | `room-for-less-than-the-current` | `toldNames` |
| leaves folded items in the Tab order | `room-for-all-but-one` | `tabItems` |
| leaves folded items in the Tab order | `room-for-all-but-two` | `tabItems` |
| leaves folded items in the Tab order | `room-for-the-parent-and-the-current-only` | `tabItems` |
| leaves the links out of the Tab order | `room-for-all-but-one` | `tabItems` |
| leaves the links out of the Tab order | `room-for-all-but-two` | `tabItems` |
| leaves the links out of the Tab order | `room-for-the-parent-and-the-current-only` | `tabItems` |
| leaves the links out of the Tab order | `the-items-that-came-are-reached-with-tab` | `tabItems` |
| leaves the links out of the Tab order | `a-first-item-that-is-text-takes-the-focus` | `tabItems` |
| does not cut the current item | `room-for-less-than-the-current` | `cut` `cutSign` `hoverShows` |
| does not cut the current item | `a-press-shows-a-cut-item-in-full` | `readings` |
| does not cut the current item | `three-items-cut-the-current` | `cut` `cutSign` |
| does not cut the current item | `two-items-never-fold` | `cut` `cutSign` `hoverShows` |
| does not cut the current item | `the-cut-goes-when-there-is-room` | `readings` |
| does not cut the current item | `stays-open-when-it-gets-narrower` | `cut` |
| lets the trail scroll instead of cutting | `room-for-less-than-the-current` | `cut` `cutSign` `hoverShows` `scrolls` |
| lets the trail scroll instead of cutting | `a-press-shows-a-cut-item-in-full` | `readings` |
| lets the trail scroll instead of cutting | `three-items-cut-the-current` | `cut` `cutSign` |
| lets the trail scroll instead of cutting | `two-items-never-fold` | `cut` `cutSign` `hoverShows` |
| lets the trail scroll instead of cutting | `the-cut-goes-when-there-is-room` | `readings` |
| lets the trail scroll instead of cutting | `stays-open-when-it-gets-narrower` | `cut` |
| cuts the item before the current one | `room-for-less-than-the-current` | `cut` `cutSign` `hoverShows` `parentCut` |
| cuts the item before the current one | `room-for-less-than-the-parent` | `parentCut` |
| cuts the item before the current one | `a-press-shows-a-cut-item-in-full` | `readings` |
| cuts the item before the current one | `three-items-cut-the-current` | `cut` `cutSign` `parentCut` |
| cuts the item before the current one | `two-items-never-fold` | `cut` `cutSign` `hoverShows` |
| cuts the item before the current one | `two-items-in-less-than-the-first` | `parentCut` |
| cuts the item before the current one | `the-cut-goes-when-there-is-room` | `readings` |
| cuts the item before the current one | `stays-open-when-it-gets-narrower` | `cut` |
| cuts without a sign | `room-for-less-than-the-current` | `cutSign` |
| cuts without a sign | `three-items-cut-the-current` | `cutSign` |
| cuts without a sign | `two-items-never-fold` | `cutSign` |
| tells only what is seen of a cut item | `room-for-less-than-the-current` | `toldNames` |
| tells only what is seen of a cut item | `two-items-never-fold` | `toldNames` |
| shows nothing on hover | `room-for-less-than-the-current` | `hoverShows` |
| shows nothing on hover | `two-items-never-fold` | `hoverShows` |
| does not let the trail be scrolled | `room-for-less-than-the-parent` | `parentReached` `scrolls` |
| does not let the trail be scrolled | `two-items-in-less-than-the-first` | `parentReached` `scrolls` |
| lets the trail widen the page | `room-for-less-than-the-current` | `inPlace` |
| lets the trail widen the page | `room-for-less-than-the-parent` | `inPlace` |
| lets the trail widen the page | `a-press-shows-a-cut-item-in-full` | `inPlace` |
| does not measure anew when the room changes | `narrower-and-wider-again` | `readings` |
| does not measure anew when the room changes | `the-cut-goes-when-there-is-room` | `cut` `cutSign` |
| does not measure anew when the room changes | `stays-open-when-it-gets-narrower` | `drawn` `cut` |
| does not measure anew when the room changes | `everything-fits-and-the-button-with-the-focus-goes` | `button` `focused` |
| does not measure anew when the room changes | `everything-fits-and-a-link-keeps-the-focus` | `button` |
| does not measure anew when the room changes | `not-open-any-more-when-it-folds-again` | `readings` `expanded` `drawn` |
| does not measure anew when the room changes | `the-closed-button-with-the-focus-goes` | `button` `focused` |
| does not measure anew when the room changes | `the-focus-goes-to-the-first-link-not-to-text` | `button` `focused` |
| does not measure anew when the room changes | `the-part-names-for-styling` | `parts` |
| does not measure anew when the room changes | `a-focused-link-that-folds-away-gives-the-button-the-focus` | `focused` `button` `drawn` |
| does not measure anew when the text grows | `larger-text` | `button` |
| does not measure anew when the typeface changes | `a-typeface-that-comes-late` | `button` |
| does not measure anew when the items change | `longer-items-fold` | `button` |
| does not measure anew when the items change | `shorter-items-unfold` | `button` `drawn` |
| does not measure anew when the items change | `the-items-fit-while-open` | `button` `focused` |
| does not measure anew when the items change | `an-open-trail-that-is-taken-away-comes-back-folded` | `expanded` `drawn` |
| does not measure anew when the items change | `new-items-fold-the-focused-link-and-the-button-gets-the-focus` | `focused` `drawn` |
| does not tell the button as a button | `the-button-says-closed-and-then-open` | `buttonTold` |
| gives the button no name | `the-button-says-closed-and-then-open` | `buttonNamed` |
| does not say that it is open | `the-button-says-closed-and-then-open` | `expanded` |
| does not say that it is open | `enter-opens` | `expanded` |
| does not say that it is open | `space-opens` | `expanded` |
| does not say that it is open | `a-second-press-folds` | `readings` |
| does not say that it is open | `escape-from-an-item-folds-and-closes-nothing-else` | `readings` |
| does not say that it is open | `escape-from-the-button-folds-and-closes-nothing-else` | `readings` |
| does not say that it is open | `a-press-beside-leaves-it-open` | `readings` `expanded` |
| does not say that it is open | `tab-out-leaves-it-open` | `readings` `expanded` |
| does not say that it is open | `escape-outside-the-trail-leaves-it-open` | `readings` `expanded` |
| does not say that it is open | `stays-open-when-it-gets-narrower` | `readings` |
| does not say that it is open | `stays-open-when-the-items-change` | `readings` `expanded` |
| does not say that it is open | `everything-fits-and-the-button-with-the-focus-goes` | `readings` |
| does not say that it is open | `everything-fits-and-a-link-keeps-the-focus` | `readings` |
| does not say that it is open | `not-open-any-more-when-it-folds-again` | `readings` |
| does not say that it is open | `the-items-fit-while-open` | `readings` |
| does not say that it is open | `an-open-trail-that-is-taken-away-comes-back-folded` | `readings` |
| keeps saying open after it has folded | `a-second-press-folds` | `expanded` |
| keeps saying open after it has folded | `escape-from-an-item-folds-and-closes-nothing-else` | `expanded` |
| keeps saying open after it has folded | `escape-from-the-button-folds-and-closes-nothing-else` | `expanded` |
| keeps saying open after it has folded | `stays-open-when-it-gets-narrower` | `expanded` |
| keeps saying open after it has folded | `not-open-any-more-when-it-folds-again` | `expanded` |
| keeps saying open after it has folded | `an-open-trail-that-is-taken-away-comes-back-folded` | `expanded` |
| does not open on a press | `markup-in-a-folded-item-stays-words` | `shownWords` |
| does not open on a press | `a-press-shows-a-cut-item-in-full` | `drawn` `cut` `rows` |
| does not open on a press | `the-button-says-closed-and-then-open` | `expanded` `drawn` `rows` |
| does not open on a press | `the-items-that-came-are-reached-with-tab` | `drawn` `tabItems` |
| does not open on a press | `the-first-item-that-came-has-the-focus` | `focused` `drawn` |
| does not open on a press | `the-first-of-several-that-came-has-the-focus` | `focused` `drawn` |
| does not open on a press | `a-first-item-that-is-text-takes-the-focus` | `readings` `tabItems` |
| does not open on a press | `a-second-press-folds` | `readings` |
| does not open on a press | `escape-from-an-item-folds-and-closes-nothing-else` | `readings` |
| does not open on a press | `escape-from-the-button-folds-and-closes-nothing-else` | `readings` |
| does not open on a press | `a-press-beside-leaves-it-open` | `readings` `expanded` `drawn` |
| does not open on a press | `tab-out-leaves-it-open` | `readings` `expanded` `drawn` |
| does not open on a press | `escape-outside-the-trail-leaves-it-open` | `readings` `expanded` `drawn` |
| does not open on a press | `stays-open-when-it-gets-narrower` | `readings` |
| does not open on a press | `stays-open-when-the-items-change` | `readings` `expanded` `drawn` |
| does not open on a press | `everything-fits-and-the-button-with-the-focus-goes` | `readings` |
| does not open on a press | `everything-fits-and-a-link-keeps-the-focus` | `readings` |
| does not open on a press | `not-open-any-more-when-it-folds-again` | `readings` |
| does not open on a press | `the-items-fit-while-open` | `readings` |
| does not open on a press | `the-size-of-a-control` | `drawn` |
| does not open on a press | `the-link-styles-of-the-page-reach-the-links` | `drawn` `styledLinks` |
| does not open on a press | `an-open-trail-that-is-taken-away-comes-back-folded` | `readings` |
| does not open on Enter | `enter-opens` | `expanded` `drawn` `focused` |
| does not open on Space | `space-opens` | `expanded` `drawn` `focused` |
| leaves the focus on the button when it opens | `the-first-item-that-came-has-the-focus` | `focused` |
| leaves the focus on the button when it opens | `the-first-of-several-that-came-has-the-focus` | `focused` |
| leaves the focus on the button when it opens | `a-first-item-that-is-text-takes-the-focus` | `readings` |
| leaves the focus on the button when it opens | `enter-opens` | `focused` |
| leaves the focus on the button when it opens | `space-opens` | `focused` |
| leaves the focus on the button when it opens | `escape-from-an-item-folds-and-closes-nothing-else` | `readings` |
| moves the focus to the last item that came | `the-first-of-several-that-came-has-the-focus` | `focused` |
| moves the focus to the last item that came | `a-first-item-that-is-text-takes-the-focus` | `readings` |
| moves the focus to the first link that came | `a-first-item-that-is-text-takes-the-focus` | `readings` |
| makes the first item that came a Tab stop | `a-first-item-that-is-text-takes-the-focus` | `tabItems` |
| does not fold on a second press | `a-second-press-folds` | `expanded` `drawn` |
| does not fold on a second press | `stays-open-when-it-gets-narrower` | `expanded` `drawn` `cut` |
| loses the focus on a second press | `a-second-press-folds` | `focused` |
| does not fold on Escape | `escape-from-an-item-folds-and-closes-nothing-else` | `expanded` `drawn` `focused` |
| does not fold on Escape | `escape-from-the-button-folds-and-closes-nothing-else` | `expanded` `drawn` |
| does not fold on Escape from the button | `escape-from-the-button-folds-and-closes-nothing-else` | `expanded` `drawn` |
| loses the focus on Escape | `escape-from-an-item-folds-and-closes-nothing-else` | `focused` |
| loses the focus on Escape | `escape-from-the-button-folds-and-closes-nothing-else` | `focused` |
| lets Escape close what the part stands in | `escape-from-an-item-folds-and-closes-nothing-else` | `outerOpen` |
| lets Escape close what the part stands in | `escape-from-the-button-folds-and-closes-nothing-else` | `outerOpen` |
| folds on Escape from anywhere | `escape-outside-the-trail-leaves-it-open` | `expanded` `drawn` |
| folds on a press beside it | `a-press-beside-leaves-it-open` | `expanded` `drawn` |
| folds on a press beside it | `escape-outside-the-trail-leaves-it-open` | `readings` `expanded` `drawn` |
| folds when the focus leaves | `the-items-that-came-are-reached-with-tab` | `drawn` |
| folds when the focus leaves | `tab-out-leaves-it-open` | `expanded` `drawn` |
| folds when the room changes | `stays-open-when-it-gets-narrower` | `readings` `expanded` `drawn` `cut` |
| folds when the items change | `stays-open-when-the-items-change` | `expanded` `drawn` |
| keeps the item cut when it is open | `a-press-shows-a-cut-item-in-full` | `cut` |
| keeps the item cut when it is open | `stays-open-when-it-gets-narrower` | `readings` |
| keeps the items on one line when it is open | `a-press-shows-a-cut-item-in-full` | `rows` |
| keeps the items on one line when it is open | `the-button-says-closed-and-then-open` | `rows` |
| keeps the items on one line when it is open | `stays-open-when-it-gets-narrower` | `readings` |
| keeps the button when everything fits | `narrower-and-wider-again` | `drawn` `button` |
| keeps the button when everything fits | `shorter-items-unfold` | `button` `drawn` |
| keeps the button when everything fits | `everything-fits-and-the-button-with-the-focus-goes` | `button` `focused` |
| keeps the button when everything fits | `everything-fits-and-a-link-keeps-the-focus` | `button` |
| keeps the button when everything fits | `not-open-any-more-when-it-folds-again` | `readings` `expanded` `drawn` |
| keeps the button when everything fits | `the-closed-button-with-the-focus-goes` | `button` `focused` |
| keeps the button when everything fits | `the-focus-goes-to-the-first-link-not-to-text` | `button` `focused` |
| keeps the button when everything fits | `the-items-fit-while-open` | `button` `focused` |
| remembers that it was open | `not-open-any-more-when-it-folds-again` | `expanded` `drawn` |
| remembers that it was open | `an-open-trail-that-is-taken-away-comes-back-folded` | `expanded` `drawn` |
| loses the focus when the button goes | `everything-fits-and-the-button-with-the-focus-goes` | `focused` |
| loses the focus when the button goes | `the-closed-button-with-the-focus-goes` | `focused` |
| loses the focus when the button goes | `the-focus-goes-to-the-first-link-not-to-text` | `focused` |
| loses the focus when the button goes | `the-items-fit-while-open` | `focused` |
| gives the focus to the first item when the button goes | `the-focus-goes-to-the-first-link-not-to-text` | `focused` |
| takes the focus from a link when the button goes | `everything-fits-and-a-link-keeps-the-focus` | `focused` |
| loses the focus of a link on any change of the items | `the-focused-link-that-is-still-there-keeps-the-focus` | `focused` |
| loses the focus of a link on any change of the items | `without-the-focused-link-the-last-link-gets-it` | `focused` |
| loses the focus of a link on any change of the items | `the-same-words-with-another-address-are-not-the-same-item` | `focused` |
| loses the focus of a link on any change of the items | `the-same-address-with-other-words-is-not-the-same-item` | `focused` |
| loses the focus of a link on any change of the items | `new-items-fold-the-focused-link-and-the-button-gets-the-focus` | `focused` |
| keeps the focus by place | `the-focused-link-that-is-still-there-keeps-the-focus` | `focused` |
| takes the same words for the same item | `the-same-words-with-another-address-are-not-the-same-item` | `focused` |
| takes the same address for the same item | `the-same-address-with-other-words-is-not-the-same-item` | `focused` |
| gives the focus to the first link when a link goes | `without-the-focused-link-the-last-link-gets-it` | `focused` |
| gives the focus to the first link when a link goes | `the-same-words-with-another-address-are-not-the-same-item` | `focused` |
| gives the focus to the first link when a link goes | `the-same-address-with-other-words-is-not-the-same-item` | `focused` |
| takes the focus from the button when the items change | `the-button-keeps-the-focus` | `focused` |
| sends the focus to the trail when no link is left | `with-no-link-left-the-focus-goes-nowhere` | `focused` |
| takes the focus when the items change | `the-focus-elsewhere-stays` | `focused` |
| takes the focus when the items change | `an-open-trail-that-is-taken-away-comes-back-folded` | `focused` |
| does not draw items set anew | `longer-items-fold` | `button` |
| does not draw items set anew | `shorter-items-unfold` | `button` `drawn` |
| does not draw items set anew | `stays-open-when-the-items-change` | `drawn` |
| does not draw items set anew | `the-items-fit-while-open` | `button` `focused` `drawn` |
| does not draw items set anew | `the-focused-link-that-is-still-there-keeps-the-focus` | `drawn` |
| does not draw items set anew | `without-the-focused-link-the-last-link-gets-it` | `focused` `drawn` |
| does not draw items set anew | `the-same-words-with-another-address-are-not-the-same-item` | `focused` `drawn` |
| does not draw items set anew | `the-same-address-with-other-words-is-not-the-same-item` | `focused` `drawn` |
| does not draw items set anew | `the-button-keeps-the-focus` | `currentTold` |
| does not draw items set anew | `with-no-link-left-the-focus-goes-nowhere` | `focused` `links` `drawn` |
| does not draw items set anew | `the-focus-elsewhere-stays` | `drawn` |
| does not draw items set anew | `items-set-anew-are-drawn` | `drawn` `toldNames` |
| does not draw items set anew | `items-set-anew-as-an-attribute` | `drawn` |
| does not draw items set anew | `items-set-to-one-take-the-trail-away` | `drawn` `landmark` |
| does not draw items set anew | `items-set-wrong-take-the-trail-away` | `drawn` `landmark` `warned` |
| does not draw items set anew | `items-that-come-later-are-drawn` | `drawn` `landmark` |
| does not draw items set anew | `an-open-trail-that-is-taken-away-comes-back-folded` | `readings` `expanded` `drawn` `focused` |
| does not draw items set anew | `new-items-fold-the-focused-link-and-the-button-gets-the-focus` | `focused` `drawn` |
| does not read the attribute set anew | `items-set-anew-as-an-attribute` | `drawn` |
| does not take up a new label | `a-label-set-anew` | `landmark` |
| keeps the old name when the label is taken away | `a-label-that-is-taken-away` | `namedBy` |
| does not take the trail away | `items-set-to-one-take-the-trail-away` | `drawn` `landmark` |
| does not take the trail away | `items-set-wrong-take-the-trail-away` | `drawn` `landmark` |
| does not take the trail away | `an-open-trail-that-is-taken-away-comes-back-folded` | `readings` `expanded` `drawn` `focused` |
| draws what is pressed smaller than a control | `the-size-of-a-control` | `readings` `smallTargets` |
| gives the trail no part name | `the-part-names-for-styling` | `readings` `parts` |
| names the current item as an item | `the-part-names-for-styling` | `readings` `parts` |
| gives the separator no part name | `the-part-names-for-styling` | `readings` `parts` |
| gives the button no part name | `the-part-names-for-styling` | `parts` |
| keeps the link styles of the page out | `the-link-styles-of-the-page-reach-the-links` | `styledLinks` |
| refuses relative addresses | `a-named-trail-in-an-ordered-list` | `warned` |
| refuses relative addresses | `without-a-label-a-name-of-its-own` | `warned` |
| refuses relative addresses | `two-items-are-a-trail` | `warned` |
| refuses relative addresses | `items-as-an-attribute` | `links` `warned` |
| refuses relative addresses | `the-last-item-is-the-current-page-also-with-an-address` | `links` |
| refuses relative addresses | `an-item-without-an-address-is-text` | `links` `warned` |
| refuses relative addresses | `an-empty-address-is-no-link` | `links` `warned` |
| refuses relative addresses | `a-press-leads-where-the-item-says` | `clicks` `followed` |
| refuses relative addresses | `a-press-that-the-page-cancels` | `clicks` |
| refuses relative addresses | `a-script-address-is-refused` | `links` |
| refuses relative addresses | `a-mail-address-is-refused` | `links` |
| refuses relative addresses | `a-user-name-in-the-address-is-refused` | `links` |
| refuses relative addresses | `a-password-in-the-address-is-refused` | `links` |
| refuses relative addresses | `relative-and-https-addresses-are-linked` | `links` `warned` |
| refuses relative addresses | `room-for-all-but-one` | `tabItems` |
| refuses relative addresses | `room-for-all-but-two` | `tabItems` |
| refuses relative addresses | `room-for-the-parent-and-the-current-only` | `tabItems` |
| refuses relative addresses | `the-items-that-came-are-reached-with-tab` | `tabItems` |
| refuses relative addresses | `a-first-item-that-is-text-takes-the-focus` | `tabItems` |
| refuses relative addresses | `everything-fits-and-the-button-with-the-focus-goes` | `focused` |
| refuses relative addresses | `the-closed-button-with-the-focus-goes` | `focused` |
| refuses relative addresses | `the-focus-goes-to-the-first-link-not-to-text` | `focused` |
| refuses relative addresses | `the-items-fit-while-open` | `focused` |
| refuses relative addresses | `the-focused-link-that-is-still-there-keeps-the-focus` | `focused` |
| refuses relative addresses | `without-the-focused-link-the-last-link-gets-it` | `focused` |
| refuses relative addresses | `the-same-words-with-another-address-are-not-the-same-item` | `focused` |
| refuses relative addresses | `the-same-address-with-other-words-is-not-the-same-item` | `focused` |
| refuses relative addresses | `items-set-to-one-take-the-trail-away` | `warned` |
| refuses relative addresses | `items-set-wrong-take-the-trail-away` | `readings` |
| refuses relative addresses | `the-link-styles-of-the-page-reach-the-links` | `styledLinks` |
| links every address | `a-user-name-in-an-address-without-a-scheme-is-refused` | `links` `readings` `followed` `clicks` |
| links a user name in the address | `a-user-name-in-an-address-without-a-scheme-is-refused` | `links` `readings` `followed` `clicks` |
| follows a refused address on a press | `a-user-name-in-an-address-without-a-scheme-is-refused` | `readings` `followed` |
| follows a refused address on the second press | `a-user-name-in-an-address-without-a-scheme-is-refused` | `followed` |
| hides the words of a refused address | `a-user-name-in-an-address-without-a-scheme-is-refused` | `drawn` |
| does not warn about a refused address | `a-user-name-in-an-address-without-a-scheme-is-refused` | `warned` |
| puts the address in the warning | `a-user-name-in-an-address-without-a-scheme-is-refused` | `inWarning` |
| puts the user name in the warning | `a-user-name-in-an-address-without-a-scheme-is-refused` | `inWarning` |
| refuses relative addresses | `a-user-name-in-an-address-without-a-scheme-is-refused` | `links` |
| looks only at how the text of an address begins | `a-user-name-in-an-address-without-a-scheme-is-refused` | `links` `readings` `followed` `clicks` `warned` |
| links every address | `a-script-address-after-a-space-is-refused` | `links` `readings` `followed` `clicks` |
| follows a refused address on a press | `a-script-address-after-a-space-is-refused` | `readings` `followed` |
| follows a refused address on the second press | `a-script-address-after-a-space-is-refused` | `followed` |
| hides the words of a refused address | `a-script-address-after-a-space-is-refused` | `drawn` |
| does not warn about a refused address | `a-script-address-after-a-space-is-refused` | `warned` |
| puts the address in the warning | `a-script-address-after-a-space-is-refused` | `inWarning` |
| refuses relative addresses | `a-script-address-after-a-space-is-refused` | `links` |
| looks only at how the text of an address begins | `a-script-address-after-a-space-is-refused` | `links` `readings` `followed` `clicks` `warned` |
| links every address | `a-script-address-with-a-tab-in-it-is-refused` | `links` `readings` `followed` `clicks` |
| follows a refused address on a press | `a-script-address-with-a-tab-in-it-is-refused` | `readings` `followed` |
| follows a refused address on the second press | `a-script-address-with-a-tab-in-it-is-refused` | `followed` |
| hides the words of a refused address | `a-script-address-with-a-tab-in-it-is-refused` | `drawn` |
| does not warn about a refused address | `a-script-address-with-a-tab-in-it-is-refused` | `warned` |
| puts the address in the warning | `a-script-address-with-a-tab-in-it-is-refused` | `inWarning` |
| refuses relative addresses | `a-script-address-with-a-tab-in-it-is-refused` | `links` |
| looks only at how the text of an address begins | `a-script-address-with-a-tab-in-it-is-refused` | `links` `readings` `followed` `clicks` `warned` |
| warns although all is well | `the-login-of-the-page-refuses-no-link` | `warned` |
| refuses relative addresses | `the-login-of-the-page-refuses-no-link` | `links` `warned` |
| takes the login of the page for one of the link | `the-login-of-the-page-refuses-no-link` | `links` `warned` |
| links every address | `the-login-of-the-page-allows-no-login` | `links` `followed` |
| links a user name in the address | `the-login-of-the-page-allows-no-login` | `links` `followed` |
| follows a refused address on a press | `the-login-of-the-page-allows-no-login` | `followed` |
| hides the words of a refused address | `the-login-of-the-page-allows-no-login` | `drawn` |
| does not warn about a refused address | `the-login-of-the-page-allows-no-login` | `warned` |
| puts the address in the warning | `the-login-of-the-page-allows-no-login` | `inWarning` |
| puts the user name in the warning | `the-login-of-the-page-allows-no-login` | `inWarning` |
| refuses relative addresses | `the-login-of-the-page-allows-no-login` | `links` |
| refuses relative addresses | `new-items-fold-the-focused-link-and-the-button-gets-the-focus` | `focused` |
| takes the login of the page for one of the link | `the-login-of-the-page-allows-no-login` | `links` |
| lets every login through on a page with a login | `the-login-of-the-page-allows-no-login` | `links` `followed` |
| stays open when the items are taken away | `an-open-trail-that-is-taken-away-comes-back-folded` | `readings` `expanded` `drawn` `focused` |
| loses the focus of a link that folds away | `a-focused-link-that-folds-away-gives-the-button-the-focus` | `focused` |
| loses the focus of a link that folds away | `new-items-fold-the-focused-link-and-the-button-gets-the-focus` | `focused` |
| says nothing about being closed | `the-button-says-closed-and-then-open` | `readings` |
| says nothing about being closed | `a-second-press-folds` | `expanded` |
| says nothing about being closed | `escape-from-an-item-folds-and-closes-nothing-else` | `expanded` |
| says nothing about being closed | `escape-from-the-button-folds-and-closes-nothing-else` | `expanded` |
| says nothing about being closed | `stays-open-when-it-gets-narrower` | `expanded` |
| says nothing about being closed | `not-open-any-more-when-it-folds-again` | `expanded` |
| says nothing about being closed | `an-open-trail-that-is-taken-away-comes-back-folded` | `expanded` |
| gives the focus to the last link on every change | `the-focused-link-that-is-still-there-keeps-the-focus` | `focused` |
| gives the focus to the last link on every change | `new-items-fold-the-focused-link-and-the-button-gets-the-focus` | `focused` |
| holds the focus when Tab is pressed | `room-for-all-but-one` | `tabItems` |
| holds the focus when Tab is pressed | `room-for-all-but-two` | `tabItems` |
| holds the focus when Tab is pressed | `room-for-the-parent-and-the-current-only` | `tabItems` |
| holds the focus when Tab is pressed | `the-items-that-came-are-reached-with-tab` | `tabItems` |
| holds the focus when Tab is pressed | `a-first-item-that-is-text-takes-the-focus` | `tabItems` |
| holds the focus when Tab is pressed | `tab-out-leaves-it-open` | `focused` |
| leaves items without an address out | `the-last-link-is-folded-and-the-button-gets-the-focus` | `focused` `drawn` |
| links every item with any text as address | `the-last-link-is-folded-and-the-button-gets-the-focus` | `focused` |
| wraps instead of folding | `a-focused-link-that-larger-text-folds-away-gives-the-button-the-focus` | `focused` `button` |
| wraps instead of folding | `a-focused-link-that-a-late-typeface-folds-away-gives-the-button-the-focus` | `focused` `button` |
| wraps instead of folding | `a-focused-link-that-folds-into-a-button-already-there` | `readings` `focused` `drawn` |
| wraps instead of folding | `the-last-link-is-folded-and-the-button-gets-the-focus` | `focused` `drawn` |
| does not fold | `a-focused-link-that-larger-text-folds-away-gives-the-button-the-focus` | `focused` `button` |
| does not fold | `a-focused-link-that-a-late-typeface-folds-away-gives-the-button-the-focus` | `focused` `button` |
| does not fold | `a-focused-link-that-folds-into-a-button-already-there` | `readings` `focused` `drawn` |
| does not fold | `the-last-link-is-folded-and-the-button-gets-the-focus` | `focused` `drawn` |
| folds everything that may fold at once | `a-focused-link-that-folds-into-a-button-already-there` | `readings` `focused` |
| folds the first item first | `a-focused-link-that-a-late-typeface-folds-away-gives-the-button-the-focus` | `focused` |
| folds the first item first | `new-items-fold-the-focused-link-and-the-button-gets-the-focus` | `focused` `drawn` |
| folds from the side of the current item | `a-focused-link-that-folds-into-a-button-already-there` | `readings` `focused` |
| never folds the first item | `a-focused-link-that-folds-into-a-button-already-there` | `drawn` |
| never folds the first item | `the-last-link-is-folded-and-the-button-gets-the-focus` | `drawn` |
| puts the button at the end | `a-focused-link-that-folds-into-a-button-already-there` | `drawn` |
| puts the button at the end | `the-last-link-is-folded-and-the-button-gets-the-focus` | `drawn` |
| folds a trail that just fits | `a-focused-link-that-larger-text-folds-away-gives-the-button-the-focus` | `readings` |
| folds a trail that just fits | `a-focused-link-that-a-late-typeface-folds-away-gives-the-button-the-focus` | `readings` |
| folds a trail that just fits | `a-focused-link-that-folds-into-a-button-already-there` | `readings` `focused` |
| does not measure anew when the room changes | `a-focused-link-that-folds-into-a-button-already-there` | `focused` `drawn` |
| does not measure anew when the text grows | `a-focused-link-that-larger-text-folds-away-gives-the-button-the-focus` | `focused` `button` |
| does not measure anew when the typeface changes | `a-focused-link-that-a-late-typeface-folds-away-gives-the-button-the-focus` | `focused` `button` |
| does not measure anew when the items change | `the-last-link-is-folded-and-the-button-gets-the-focus` | `focused` |
| loses the focus of a link on any change of the items | `the-last-link-is-folded-and-the-button-gets-the-focus` | `focused` |
| keeps the focus by place | `the-last-link-is-folded-and-the-button-gets-the-focus` | `focused` |
| does not draw items set anew | `the-last-link-is-folded-and-the-button-gets-the-focus` | `focused` |
| refuses relative addresses | `the-last-link-is-folded-and-the-button-gets-the-focus` | `focused` |
| loses the focus of a link that folds away | `a-focused-link-that-larger-text-folds-away-gives-the-button-the-focus` | `focused` |
| loses the focus of a link that folds away | `a-focused-link-that-a-late-typeface-folds-away-gives-the-button-the-focus` | `focused` |
| loses the focus of a link that folds away | `a-focused-link-that-folds-into-a-button-already-there` | `focused` |
| loses the focus of a link that folds away | `the-last-link-is-folded-and-the-button-gets-the-focus` | `focused` |
| keeps the focus on a link that larger text folds away | `a-focused-link-that-larger-text-folds-away-gives-the-button-the-focus` | `focused` |
| keeps the focus on a link that a typeface folds away | `a-focused-link-that-a-late-typeface-folds-away-gives-the-button-the-focus` | `focused` |
| moves the focus to the button only when the button is new | `a-focused-link-that-folds-into-a-button-already-there` | `focused` |
| moves the focus to the button only when the button is new | `the-last-link-is-folded-and-the-button-gets-the-focus` | `focused` |
| leaves the focus on a last link that is folded | `the-last-link-is-folded-and-the-button-gets-the-focus` | `focused` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input,
and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`breadcrumbSuite` from `@webeverything/conformance-vectors`. Presses, keys, focus, widths and what is seen need a real
browser; elsewhere report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| BC-1 | `a-named-trail-in-an-ordered-list` `without-a-label-a-name-of-its-own` `a-label-of-blanks-only` `one-item-is-nothing` `no-item-is-nothing` `two-items-are-a-trail` `items-as-an-attribute` `a-text-in-place-of-the-list` `an-attribute-that-holds-no-list` `an-item-without-words` `an-item-with-blanks-for-words` `an-entry-that-is-no-item` | what a warning says; the word of its own, and its language; a change of `label` to blanks |
| BC-2 | `the-last-item-is-the-current-page-also-with-an-address` `an-item-without-an-address-is-text` `an-empty-address-is-no-link` `a-press-leads-where-the-item-says` `a-press-that-the-page-cancels` | Back; the middle button of a pointer; `Enter` on a link; an event when the button is used |
| BC-3 | `a-script-address-is-refused` `a-mail-address-is-refused` `a-user-name-in-the-address-is-refused` `a-password-in-the-address-is-refused` `a-user-name-in-an-address-without-a-scheme-is-refused` `a-script-address-after-a-space-is-refused` `a-script-address-with-a-tab-in-it-is-refused` `relative-and-https-addresses-are-linked` `the-login-of-the-page-refuses-no-link` `the-login-of-the-page-allows-no-login` | other schemes than the two of the cases; an address that the browser cannot read; a link object in place of a text |
| BC-4 | `markup-in-words-stays-words` `markup-in-a-folded-item-stays-words` | markup in the words of an item when it is cut or shown on hover |
| BC-5 | `a-separator-between-each-two` `separators-beside-the-button` `no-separator-before-a-button-that-comes-first` | how a separator looks; separators at the end of a line while the trail is open |
| BC-6 | `room-for-all` `room-for-all-but-one` `room-for-all-but-two` `room-for-the-parent-and-the-current-only` `room-for-less-than-the-current` `room-for-less-than-the-parent` `a-press-shows-a-cut-item-in-full` `three-items-fold-the-first` `three-items-cut-the-current` `two-items-never-fold` `two-items-in-less-than-the-first` `narrower-and-wider-again` `the-cut-goes-when-there-is-room` `larger-text` `a-typeface-that-comes-late` `longer-items-fold` `shorter-items-unfold` `a-focused-link-that-folds-away-gives-the-button-the-focus` `a-focused-link-that-larger-text-folds-away-gives-the-button-the-focus` `a-focused-link-that-a-late-typeface-folds-away-gives-the-button-the-focus` `a-focused-link-that-folds-into-a-button-already-there` | a width within one unit of a step; how much of the current item is seen when it is cut; whether it is cut while the parent is wider than the place; touch; turns between two forms |
| BC-7 | `the-button-says-closed-and-then-open` `the-items-that-came-are-reached-with-tab` `the-first-item-that-came-has-the-focus` `the-first-of-several-that-came-has-the-focus` `a-first-item-that-is-text-takes-the-focus` `enter-opens` `space-opens` `a-second-press-folds` `escape-from-an-item-folds-and-closes-nothing-else` `escape-from-the-button-folds-and-closes-nothing-else` `a-press-beside-leaves-it-open` `tab-out-leaves-it-open` `escape-outside-the-trail-leaves-it-open` `stays-open-when-it-gets-narrower` `stays-open-when-the-items-change` `everything-fits-and-the-button-with-the-focus-goes` `everything-fits-and-a-link-keeps-the-focus` `not-open-any-more-when-it-folds-again` `the-closed-button-with-the-focus-goes` `the-focus-goes-to-the-first-link-not-to-text` `the-items-fit-while-open` `an-open-trail-that-is-taken-away-comes-back-folded` | the words of the button's name; that the button is the platform's own element; where the button stands while the trail is open; `Escape` while nothing is open |
| BC-8 | `the-focused-link-that-is-still-there-keeps-the-focus` `new-items-fold-the-focused-link-and-the-button-gets-the-focus` `the-last-link-is-folded-and-the-button-gets-the-focus` `without-the-focused-link-the-last-link-gets-it` `the-same-words-with-another-address-are-not-the-same-item` `the-same-address-with-other-words-is-not-the-same-item` `the-button-keeps-the-focus` `with-no-link-left-the-focus-goes-nowhere` `the-focus-elsewhere-stays` `items-set-anew-are-drawn` `items-set-anew-as-an-attribute` `a-label-set-anew` `a-label-that-is-taken-away` `items-set-to-one-take-the-trail-away` `items-set-wrong-take-the-trail-away` `items-that-come-later-are-drawn` | several changes at once; a change of `items` that keeps a focus on a plain item; where the focus is after the trail is taken away |
| BC-9 | `the-size-of-a-control` `the-part-names-for-styling` `the-link-styles-of-the-page-reach-the-links` | that nothing is hidden by the page (PP-3), and colours and dark pages (PP-5): both are asked of the page that styles the part, and need the page's theme |
