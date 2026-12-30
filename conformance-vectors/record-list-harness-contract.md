# Record List, note lines and the action of a row: how to grade an implementation

Suite: `record-list.vectors.ts`, rules RL-5 and RL-10 to RL-14 of the Record List page, and of the Record Table page RV-16 for what
is set on a row after it is drawn and RV-18 for the page's own elements. It does not grade the other rules of the
page. A case asks only for what a reader or a page can observe, and for the `data-piece` names that the pages give. It
never asks for class names or a markup shape.

## Steps

- `render`: build one row (`we-record-row`) inside a record list, with `attributes` (attribute name to text) and
  `properties`, all set before the element is connected, and wait until it is drawn. The page's language is `en`, and
  the page is served over `https`; an address that starts with one `/` is on the page's own origin. `width` is the width of the list in CSS pixels. Add no styles of your own.
  A value written NaN or Infinity in a case is that JavaScript number, also when the cases are passed on as JSON, which
  cannot hold it.
- `set`: on the same row, still in the page, set these `attributes` and `properties` in one turn of the script. After a
  refusal or a hidden entry, first read in that same turn, without waiting, what must be gone: `noText`, `notTold`,
  `pressTitle`, `pressAction` and `followed`. Then wait until the row is drawn and read every key, these five again; a key that was
  read twice holds only if both readings do. After anything else wait until it is drawn.
- Where `render` has `elements`, build each one as below and give it to the row in the place that its `slot` names
  (on the web a child of the row with that `slot`), in the order of the list, before the row is connected. Its `id` is
  only how a case and a driver name it. A press on a link of the page is followed as on any page.
- `reword`: the page sets the `words` of the element `element` to these, and waits until the row is drawn.
- `unmark`: the page takes every mark of decoration off the element `element`, and waits until the row is drawn.
- `render-list`: build one `list` with `attributes`, holding this many `records` before it is connected, and wait until it is
  drawn: `list` (`we-record-list`), `tiles` (`we-record-tiles`), `group` (`we-record-group`) or `items` (`we-record-items`).
  A record is a row with a title, or in `tiles` a tile with a label and a value, or in `items` a text. The language and the
  styles are as for `render`.
- `records`: the page takes records away from the end, or adds new ones there, until the list holds this many, and waits
  until it is drawn. It calls nothing of the list. In `items` it sets `items` anew.
- `take-out`: the page takes the element `element` out of the row again, and waits until it is drawn.

An element's `kind` says what the driver builds:

| `kind` | The driver builds |
|---|---|
| `link` | a link of the page to the address `href`, that shows `words` |
| `holder` | a plain element with a link inside it to the address `href`; the link shows `words` |
| `button` | a button that shows `words` |
| `badge` | a plain element that shows `words`, takes no focus and no press, and has `name`, where given, as its name for assistive technology |
| `field` | a text field for one line, whose label for assistive technology is `name` |
| `drawing` | a picture with no text in it, with `name`, where given, as its name for assistive technology; by itself it carries no mark of decoration (on the web no `aria-hidden` and no empty `alt`) |
| `image` | an image with an empty text alternative (on the web `alt=""`), which the page thereby calls decoration |
| `closed` | an element that shows `words` but lets no code outside it read them (on the web, inside a shadow root of its own), with `name`, where given, as its name for assistive technology |

With `decoration`, the page marks the element as decoration (on the web `aria-hidden="true"` on that element).

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built row, never
taken from `expect`. Prove the driver first: for each key, one sample that breaks that key MUST fail.

A browser's measures are not exact. A length in CSS pixels is rounded to a hundredth of a pixel before a limit of this
table is applied. Sizes are read at 100 % zoom: zoomed, a browser can lay out a right side of 24 pixels as 23.991.

| Key | The driver returns |
|---|---|
| `lines` | the visible text of each `note` piece, in order; a yes or no is returned as `Yes` or `No`, whatever its capitals |
| `lineCount` | how many `note` pieces the row shows with words |
| `unreadableLines` | how many `note` pieces say that they cannot be read, whether or not they also show what was given |
| `text` | the expected texts that the visible text of the row contains |
| `textInOrder` | the expected texts that it contains in this order (stop at the first that does not) |
| `noText` | the expected texts that it does not contain |
| `noElement` | the expected tag names that the row holds no element of |
| `tabStops` | the names of what the keyboard stops on in the row, in order |
| `actionWords` | the visible text of the `action` piece |
| `actionPieces` | the `data-piece` names on the action's link |
| `pressTitle` | the one path followed when the middle of the title's words is pressed, or of the words in its place where it is hidden; `null` when the press follows nothing. The address of a link or a script under the press counts as the path, also when the browser goes nowhere with it. Where the words are gone and nothing stands in their place yet, `null` only if the row holds no link to that address |
| `pressAction` | the one path followed, and nothing else, when the middle of the action is pressed, or of its word where it has no link; `null` when the press follows nothing, or the row shows neither; the address of a link or a script under the press counts as the path, also when the browser goes nowhere with it |
| `pressRowSafe` | whether a press on each of these follows the title's link or nothing: the middle of each other piece, each gap between pieces and just inside each of the row's four corners, all away from the title's words and outside the action's own box |
| `rowPressIsLink` | whether, wherever such a press follows the title's link, what lies under it is that link, so that it opens in a new tab too |
| `nested` | whether a link or a button stands inside another |
| `actionClear` | whether every point inside the action's visible shape leads to the action; the corners that a rounded shape leaves out do not count |
| `actionBigEnough` | whether the action's press area is at least 24 by 24 CSS pixels |
| `saysRefused` | whether the row shows words beyond the title and the action word |
| `saysHidden` | whether the row shows words where its title would stand |
| `actionShown` | whether the action is visible |
| `sideScroll` | whether the row or the page needs sideways scrolling |
| `elementsShown` | the `id` of each element of the case that a reader sees in the row, in the order shown |
| `elementsKept` | of those, the `id` of each that is the very element the page gave, not a copy or a rebuilt one, unchanged by the row, and still a direct child of it |
| `toldInOrder` | the expected texts that assistive technology gets from the row in this order (stop at the first that it does not) |
| `notTold` | the expected texts that assistive technology does not get from the row, neither in its text nor in the name of anything in it |
| `followed` | the one address followed when the middle of the page's own link is pressed; `null` when the press follows nothing |
| `elementsClear` | whether every point inside each of the page's links, buttons and fields leads to that element |
| `warned` | whether the developer was given a warning about this row |
| `saysMissing` | whether visible words say, in the place of an element of the page, that a value is missing there |
| `emptyTimes` | how many times the text of `empty` is in sight in the list |
| `saysNothingThere` | whether the list shows words of its own or of `empty` beside its name and its records |
| `toldAs` | `list` or `group`: as what assistive technology gets the list or the tile set |
| `toldName` | the name it gets for it |

**Web only:** `lines`, `lineCount`, `unreadableLines`, `noElement`, `actionWords`, `actionPieces`, `nested`, `elementsKept`. A case with a key that a driver on another
platform cannot read is reported as incomplete, with the name of each such key, and never as passed.

## Faulty samples

Each sample MUST fail the keys of its line that the case asks, in every case of its line. A link that a script puts
inside another link still follows its own address, so the sample "puts the action inside the title's link" puts there
a button that leads nowhere.

| Faulty sample | Cases | Keys |
|---|---|---|
| says nothing of a list with no record | `list/empty-from-the-start` `list/emptied-later` `list/emptied-twice` `list/empty-without-words` `list/tiles-empty-from-the-start` `list/tiles-emptied-later` `list/a-group-empty-from-the-start` `list/a-group-emptied-later` `list/texts-empty-from-the-start` `list/texts-emptied-later` | `emptyTimes` `saysNothingThere` |
| says nothing once the last record goes | `list/emptied-later` `list/emptied-twice` `list/tiles-emptied-later` `list/a-group-emptied-later` `list/texts-emptied-later` | `emptyTimes` `saysNothingThere` |
| keeps the words for nothing beside a record | `list/filled-again` | `emptyTimes` `saysNothingThere` |
| says the words for nothing once more each time | `list/emptied-twice` | `emptyTimes` |
| says words of its own although the page gives some | `list/empty-from-the-start` `list/emptied-later` `list/emptied-twice` `list/tiles-empty-from-the-start` `list/tiles-emptied-later` `list/a-group-empty-from-the-start` `list/a-group-emptied-later` `list/texts-empty-from-the-start` `list/texts-emptied-later` | `emptyTimes` |
| calls a list with no record a list | `list/empty-from-the-start` `list/emptied-later` `list/emptied-twice` `list/empty-without-words` `list/tiles-empty-from-the-start` `list/tiles-emptied-later` | `toldAs` |
| stays a list once the last record goes | `list/emptied-later` `list/emptied-twice` `list/tiles-emptied-later` | `toldAs` |
| is no list again once a record comes | `list/filled-again` | `toldAs` |
| leaves a list with no record without its name | `list/empty-from-the-start` `list/emptied-later` `list/emptied-twice` `list/empty-without-words` `list/tiles-empty-from-the-start` `list/tiles-emptied-later` | `toldName` |
| joins the note lines into one | `more-note-lines-in-order` | `lines` |
| draws the note lines last first | `more-note-lines-in-order` | `lines` `textInOrder` |
| draws a line for an empty entry | `empty-note-lines-draw-nothing` | `lines` |
| drops the line it cannot read | `unreadable-note-line-is-said` `a-number-that-is-not-finite-is-said` | `lineCount` `unreadableLines` |
| writes an object as it comes | `unreadable-note-line-is-said` | `noText` `unreadableLines` |
| writes a number that is not finite as it comes | `a-number-that-is-not-finite-is-said` | `unreadableLines` |
| reads a note line as markup | `note-line-written-as-text` | `lines` `noElement` |
| names the action by its word alone | `action-named-after-the-record` `action-with-its-own-subject` `title-link-and-action` `the-keyboard-reaches-the-pages-controls` `the-action-takes-the-elements-words-once` `an-element-named-for-assistive-technology-is-not-missing` `a-closed-element-with-a-name-is-not-missing` `words-that-change-are-followed` `an-element-taken-out-gives-the-text-back` | `tabStops` |
| shows the long name instead of the word | `action-named-after-the-record` `action-with-its-own-subject` | `actionWords` |
| puts the action before the title | `action-named-after-the-record` `title-link-and-action` `narrow-screen-keeps-the-action` `words-that-change-are-followed` | `textInOrder` |
| reaches the action before the title's link | `title-link-and-action` `narrow-screen-keeps-the-action` `the-keyboard-reaches-the-pages-controls` | `tabStops` |
| puts the action inside the title's link | `title-link-and-action` | `nested` `pressAction` |
| makes the whole row press the action | `action-named-after-the-record` `title-link-and-action` `narrow-screen-keeps-the-action` | `pressRowSafe` |
| lets the row's press area cover the action | `title-link-and-action` `narrow-screen-keeps-the-action` | `actionClear` `pressAction` |
| calls a yes or no unreadable | `yes-no-and-zero-note-lines` | `lines` |
| drops a zero or a no | `yes-no-and-zero-note-lines` | `lines` |
| puts the action before the state word | `title-link-and-action` | `textInOrder` |
| falls back to the other address when one is refused | `refused-action-says-so` `a-refused-action-beside-an-element-says-so` | `tabStops` `saysRefused` |
| takes action-href over actionLink | `action-link-wins-over-action-href` `the-link-object-comes-first-beside-an-element` | `pressAction` |
| makes no link from a link object | `action-link-wins-over-action-href` | `tabStops` |
| links a script address | `script-address-is-no-link` `script-link-object-is-no-link` `a-script-address-beside-an-element-is-no-link` | `tabStops` |
| leads away without showing where | `another-site-shows-its-origin` | `text` |
| refuses another site | `another-site-shows-its-origin` | `tabStops` `text` |
| names the action piece as a link too | `action-named-after-the-record` | `actionPieces` |
| hears the press on the action in a script on the row | `title-link-and-action` | `pressAction` |
| follows the title from a script on the row | `title-link-and-action` | `rowPressIsLink` |
| sends the action to the record | `action-named-after-the-record` `the-link-object-comes-first-beside-an-element` | `pressAction` |
| makes a small press area | `action-named-after-the-record` `narrow-screen-keeps-the-action` | `actionBigEnough` |
| draws a button that leads nowhere | `no-address-no-action` `no-word-no-action` `absent-action-link-is-no-action` `a-link-object-without-an-address-is-no-action` `a-script-address-beside-an-element-is-no-link` `a-refused-action-beside-an-element-says-so` | `tabStops` |
| shows the word without an address | `no-address-no-action` `absent-action-link-is-no-action` `a-link-object-without-an-address-is-no-action` | `noText` |
| uses action-href when a link object gives no address | `a-link-object-without-an-address-is-no-action` | `tabStops` `noText` |
| leaves a refused address clickable | `refused-action-says-so` `refused-by-false-says-so` `refused-by-attribute-says-so` `refusal-set-later` `script-address-is-no-link` `script-link-object-is-no-link` `mail-address-is-no-link` `data-address-is-no-link` `a-script-address-beside-an-element-is-no-link` `a-refused-action-beside-an-element-says-so` | `pressAction` |
| blocks script addresses only | `mail-address-is-no-link` `data-address-is-no-link` | `tabStops` |
| links a refused address | `refused-action-says-so` `a-refused-action-beside-an-element-says-so` | `tabStops` |
| drops a refused action without a word | `refused-action-says-so` `refused-by-false-says-so` `refused-by-attribute-says-so` `refused-by-attribute-with-no-address` `refusal-set-later` `a-refused-action-beside-an-element-says-so` | `text` `saysRefused` |
| does not know the attribute that refuses | `refused-by-attribute-says-so` `a-refused-action-beside-an-element-says-so` | `tabStops` `saysRefused` `pressAction` |
| shows no refusal where there is no address | `refused-by-attribute-with-no-address` | `text` `saysRefused` |
| draws a button for a refused action | `refused-by-attribute-with-no-address` `a-refused-action-beside-an-element-says-so` | `tabStops` `pressAction` |
| keeps its first drawing when something is set later | `refusal-set-later` `address-set-later` `hidden-title-set-later` `a-title-hidden-later-loses-its-link` `a-refusal-that-comes-later-takes-the-element-out` | `tabStops` `saysRefused` `pressTitle` `pressAction` `noText` `notTold` `saysHidden` |
| leaves the place of a hidden title blank | `a-hidden-title-has-no-link` `hidden-title-set-later` `a-title-hidden-later-loses-its-link` `a-hidden-title-shows-no-element` | `saysHidden` |
| shows a hidden title | `a-hidden-title-has-no-link` `hidden-title-set-later` `a-title-hidden-later-loses-its-link` `a-hidden-title-shows-no-element` | `noText` `notTold` |
| keeps the link of a hidden title | `a-hidden-title-has-no-link` `a-title-hidden-later-loses-its-link` | `tabStops` `pressTitle` |
| keeps the link of a hidden title until the redraw | `a-title-hidden-later-loses-its-link` | `pressTitle` |
| shows the title without its link | `title-link-and-action` `narrow-screen-keeps-the-action` `the-keyboard-reaches-the-pages-controls` | `tabStops` `pressTitle` |
| names the action after a title that is hidden | `hidden-title-set-later` `a-hidden-title-shows-no-element` | `notTold` |
| drops the action with a hidden title | `hidden-title-set-later` `a-hidden-title-shows-no-element` | `actionShown` |
| takes away what is refused or hidden only with the redraw | `refusal-set-later` `hidden-title-set-later` `a-title-hidden-later-loses-its-link` `a-refusal-that-comes-later-takes-the-element-out` | `noText` `notTold` `pressTitle` `pressAction` `followed` |
| takes false for no link given | `refused-by-false-says-so` | `tabStops` `saysRefused` |
| keeps one line on a narrow screen | `narrow-screen-keeps-the-action` | `sideScroll` |
| hides the action on a narrow screen | `narrow-screen-keeps-the-action` | `actionShown` `tabStops` |
| copies a badge into its place | `elements-in-the-four-places` | `elementsKept` |
| shows the text beside the element | `elements-in-the-four-places` | `noText` |
| places the elements as the page added them | `elements-in-the-four-places` | `elementsShown` `textInOrder` `toldInOrder` |
| shows only the first element of a place | `two-elements-for-one-place` `a-mark-on-one-of-two-silent-elements-is-not-enough` | `elementsShown` `textInOrder` |
| reads a text of the page as markup | `a-text-of-markup-stays-text` | `text` `noElement` |
| puts its link around the element | `a-link-beside-a-title-element-is-not-used` | `followed` `nested` |
| drops the link beside an element without a warning | `a-link-beside-a-title-element-is-not-used` | `warned` |
| reaches the elements after the action | `the-keyboard-reaches-the-pages-controls` | `tabStops` |
| lets the row's press area cover an element | `the-keyboard-reaches-the-pages-controls` | `elementsClear` |
| says the words and the name of an element | `the-action-takes-the-elements-words-once` | `tabStops` |
| leaves an element with nothing to say as it is | `an-element-with-nothing-to-say-is-missing` `a-closed-element-without-a-name-is-missing` `a-state-element-with-nothing-to-say-is-missing` `a-mark-of-decoration-taken-away` `a-title-is-no-decoration` `a-mark-on-one-of-two-silent-elements-is-not-enough` | `saysMissing` `warned` |
| says only of a title that it is missing | `a-state-element-with-nothing-to-say-is-missing` `a-mark-of-decoration-taken-away` `a-mark-on-one-of-two-silent-elements-is-not-enough` | `saysMissing` `warned` |
| calls an image with an empty alt missing | `an-image-with-an-empty-alt-is-decoration` | `saysMissing` `warned` |
| calls a decoration missing | `a-decoration-needs-no-words` `an-image-with-an-empty-alt-is-decoration` | `saysMissing` `warned` |
| takes out a decoration | `a-decoration-needs-no-words` `a-mark-on-one-of-two-silent-elements-is-not-enough` `an-image-with-an-empty-alt-is-decoration` | `elementsShown` |
| keeps quiet when the mark of decoration goes | `a-mark-of-decoration-taken-away` | `saysMissing` `warned` |
| takes a title for decoration | `a-title-is-no-decoration` | `saysMissing` `warned` |
| takes one mark of decoration for the whole place | `a-mark-on-one-of-two-silent-elements-is-not-enough` | `saysMissing` `warned` |
| does not take a refused link object beside an element | `a-closed-element-beside-a-refused-link-is-kept-out` | `elementsShown` `text` `saysRefused` `warned` |
| does not take false for a refused link beside an element | `an-element-that-holds-a-link-is-kept-out-too` | `elementsShown` `followed` `saysRefused` `warned` |
| takes null for a refused link | `null-beside-an-element-is-no-refusal` | `elementsShown` `followed` `saysRefused` `warned` |
| shows a closed element where the link is refused | `a-closed-element-beside-a-refused-link-is-kept-out` | `elementsShown` `text` `warned` |
| looks for a link only at the element itself | `an-element-that-holds-a-link-is-kept-out-too` | `elementsShown` `followed` `warned` |
| calls an element without visible words missing | `an-element-named-for-assistive-technology-is-not-missing` | `saysMissing` `warned` |
| calls an element it cannot read missing | `a-closed-element-with-a-name-is-not-missing` | `saysMissing` |
| shows an element beside a hidden entry | `a-hidden-title-shows-no-element` | `elementsShown` `noText` `notTold` |
| hides such an element from sight only | `a-hidden-title-shows-no-element` | `notTold` |
| does not warn about an element beside a hidden entry | `a-hidden-title-shows-no-element` | `warned` |
| keeps the words it first read | `words-that-change-are-followed` | `tabStops` `textInOrder` |
| leaves the place empty when the element is taken out | `an-element-taken-out-gives-the-text-back` | `text` |
| names the action without an element's name for assistive technology | `an-element-named-for-assistive-technology-is-not-missing` | `tabStops` |
| takes out an element it cannot read | `a-closed-element-with-a-name-is-not-missing` `a-closed-element-without-a-name-is-missing` | `elementsShown` |
| says nothing of a nameless element it cannot read | `a-closed-element-without-a-name-is-missing` | `saysMissing` `warned` |
| shows an element with a link where the link is refused | `a-refused-link-does-not-come-back-in-an-element` `a-refusal-that-comes-later-takes-the-element-out` `an-element-that-holds-a-link-is-kept-out-too` `a-closed-element-beside-a-refused-link-is-kept-out` | `elementsShown` `followed` |
| drops the words of an element whose link is refused | `a-refused-link-does-not-come-back-in-an-element` `a-refusal-that-comes-later-takes-the-element-out` `an-element-that-holds-a-link-is-kept-out-too` `a-closed-element-beside-a-refused-link-is-kept-out` | `text` |
| does not say that the link beside an element is refused | `a-refused-link-does-not-come-back-in-an-element` `a-refusal-that-comes-later-takes-the-element-out` `an-element-that-holds-a-link-is-kept-out-too` `a-closed-element-beside-a-refused-link-is-kept-out` | `saysRefused` |
| does not warn about an element whose link is refused | `a-refused-link-does-not-come-back-in-an-element` `a-refusal-that-comes-later-takes-the-element-out` `an-element-that-holds-a-link-is-kept-out-too` `a-closed-element-beside-a-refused-link-is-kept-out` | `warned` |
| warns about an element it cannot read although it has a name | `a-closed-element-with-a-name-is-not-missing` | `warned` |
| says nothing at the place of a hidden element | `a-hidden-title-shows-no-element` | `saysHidden` |
| does not see that an element was taken out | `an-element-taken-out-gives-the-text-back` | `elementsShown` `noText` `tabStops` |

The case names are short for `record-list/row/<name>`, and `list/<name>` for `record-list/list/<name>`.

## Not graded

Whether the words for an unreadable line and a refused action mean the right thing: a person reads them. Also not
graded: the size of the title's link (RL-13), as what a group and a list of texts with no record is told (RL-5 names the list and
the tile set), the name of the action on a row without a title, a link flagged
`text-names-another-address`, the origin beside a link object of kind `address` on the page's own site, an address with
a user name or a password, what the followed page is told about this one, and that a search leaves the action out.

No case yet: a tile or a group on which something is set later, and where the focus goes then (RV-16).

No case either: where the focus goes when a row is replaced (RV-16). The page replaces the rows and has to move the focus,
so a driver that replaced a row here would be grading its own code.

Of the page's own elements in a row, no case yet: a `field`, an element given again or moved in a redraw, one element
given for two places of a row, and an element of a tag that is not defined yet. That the page answers for its own
addresses, names, sizes and colours is asked of the page. Each faulty sample of an element fails the cases of its line and no other.

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags and `observe` returns the values above. A runner drives
each case of the suite and judges it. A JavaScript implementation imports `recordListSuite` from
`@webeverything/conformance-vectors`. Presses, sizes and scrolling need a real browser; elsewhere report those cases as
not run.
