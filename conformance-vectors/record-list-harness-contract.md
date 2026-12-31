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
- `focus`: put the keyboard focus on the link of the row's title.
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
| `saysRefused` | whether the row says in words that the link isn't allowed; an origin shown beside a link isn't that |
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
| `focusKept` | whether the keyboard focus is on the link of the row's title after the last `set` |
| `emptyTimes` | how many times the text of `empty` is in sight in the list |
| `saysNothingThere` | whether the list shows words of its own or of `empty` beside its name and its records |
| `toldAs` | `list` or `group`: as what assistive technology gets the list or the tile set |
| `toldName` | the name it gets for it |

**Web only:** `lines`, `lineCount`, `unreadableLines`, `noElement`, `actionWords`, `actionPieces`, `nested`, `elementsKept`. A case with a key that a driver on another
platform cannot read is reported as incomplete, with the name of each such key, and never as passed.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail every key of a line in the case of that line, and MUST
pass every case for which it has no line. A link that a script puts inside another link still follows its own address, so the sample "puts the action inside the title's link" puts there
a button that leads nowhere.

| Faulty sample | Case | Keys |
|---|---|---|
| says nothing of a list with no record | `list/empty-from-the-start` | `emptyTimes` `saysNothingThere` |
| says nothing of a list with no record | `list/emptied-later` | `emptyTimes` `saysNothingThere` |
| says nothing of a list with no record | `list/emptied-twice` | `emptyTimes` `saysNothingThere` |
| says nothing of a list with no record | `list/empty-without-words` | `saysNothingThere` |
| says nothing of a list with no record | `list/tiles-empty-from-the-start` | `emptyTimes` `saysNothingThere` |
| says nothing of a list with no record | `list/tiles-emptied-later` | `emptyTimes` `saysNothingThere` |
| says nothing of a list with no record | `list/a-group-empty-from-the-start` | `emptyTimes` `saysNothingThere` |
| says nothing of a list with no record | `list/a-group-emptied-later` | `emptyTimes` `saysNothingThere` |
| says nothing of a list with no record | `list/texts-empty-from-the-start` | `emptyTimes` `saysNothingThere` |
| says nothing of a list with no record | `list/texts-emptied-later` | `emptyTimes` `saysNothingThere` |
| says nothing once the last record goes | `list/emptied-later` | `emptyTimes` `saysNothingThere` |
| says nothing once the last record goes | `list/emptied-twice` | `emptyTimes` `saysNothingThere` |
| says nothing once the last record goes | `list/tiles-emptied-later` | `emptyTimes` `saysNothingThere` |
| says nothing once the last record goes | `list/a-group-emptied-later` | `emptyTimes` `saysNothingThere` |
| says nothing once the last record goes | `list/texts-emptied-later` | `emptyTimes` `saysNothingThere` |
| keeps the words for nothing beside a record | `list/filled-again` | `emptyTimes` `saysNothingThere` |
| says the words for nothing once more each time | `list/emptied-twice` | `emptyTimes` |
| says words of its own although the page gives some | `list/empty-from-the-start` | `emptyTimes` |
| says words of its own although the page gives some | `list/emptied-later` | `emptyTimes` |
| says words of its own although the page gives some | `list/emptied-twice` | `emptyTimes` |
| says words of its own although the page gives some | `list/tiles-empty-from-the-start` | `emptyTimes` |
| says words of its own although the page gives some | `list/tiles-emptied-later` | `emptyTimes` |
| says words of its own although the page gives some | `list/a-group-empty-from-the-start` | `emptyTimes` |
| says words of its own although the page gives some | `list/a-group-emptied-later` | `emptyTimes` |
| says words of its own although the page gives some | `list/texts-empty-from-the-start` | `emptyTimes` |
| says words of its own although the page gives some | `list/texts-emptied-later` | `emptyTimes` |
| calls a list with no record a list | `list/empty-from-the-start` | `toldAs` |
| calls a list with no record a list | `list/emptied-later` | `toldAs` |
| calls a list with no record a list | `list/emptied-twice` | `toldAs` |
| calls a list with no record a list | `list/empty-without-words` | `toldAs` |
| calls a list with no record a list | `list/tiles-empty-from-the-start` | `toldAs` |
| calls a list with no record a list | `list/tiles-emptied-later` | `toldAs` |
| stays a list once the last record goes | `list/emptied-later` | `toldAs` |
| stays a list once the last record goes | `list/emptied-twice` | `toldAs` |
| stays a list once the last record goes | `list/tiles-emptied-later` | `toldAs` |
| is no list again once a record comes | `list/filled-again` | `toldAs` |
| leaves a list with no record without its name | `list/empty-from-the-start` | `toldName` |
| leaves a list with no record without its name | `list/emptied-later` | `toldName` |
| leaves a list with no record without its name | `list/emptied-twice` | `toldName` |
| leaves a list with no record without its name | `list/empty-without-words` | `toldName` |
| leaves a list with no record without its name | `list/tiles-empty-from-the-start` | `toldName` |
| leaves a list with no record without its name | `list/tiles-emptied-later` | `toldName` |
| joins the note lines into one | `more-note-lines-in-order` | `lines` |
| joins the note lines into one | `unreadable-note-line-is-said` | `lineCount` `unreadableLines` |
| joins the note lines into one | `a-number-that-is-not-finite-is-said` | `lineCount` `unreadableLines` |
| joins the note lines into one | `yes-no-and-zero-note-lines` | `lines` |
| draws the note lines last first | `more-note-lines-in-order` | `lines` `textInOrder` |
| draws the note lines last first | `yes-no-and-zero-note-lines` | `lines` |
| draws a line for an empty entry | `empty-note-lines-draw-nothing` | `lines` |
| drops the line it cannot read | `unreadable-note-line-is-said` | `lineCount` `unreadableLines` |
| drops the line it cannot read | `a-number-that-is-not-finite-is-said` | `lineCount` `unreadableLines` |
| writes an object as it comes | `unreadable-note-line-is-said` | `unreadableLines` `noText` |
| writes a number that is not finite as it comes | `a-number-that-is-not-finite-is-said` | `unreadableLines` |
| reads a note line as markup | `note-line-written-as-text` | `lines` `noElement` |
| names the action by its word alone | `action-named-after-the-record` | `tabStops` |
| names the action by its word alone | `action-with-its-own-subject` | `tabStops` |
| names the action by its word alone | `title-link-and-action` | `tabStops` |
| names the action by its word alone | `address-set-later` | `tabStops` |
| names the action by its word alone | `action-link-wins-over-action-href` | `tabStops` |
| names the action by its word alone | `an-address-object-shows-its-origin-on-the-same-site` | `tabStops` |
| names the action by its word alone | `another-site-shows-its-origin` | `tabStops` |
| names the action by its word alone | `narrow-screen-keeps-the-action` | `tabStops` |
| names the action by its word alone | `the-keyboard-reaches-the-pages-controls` | `tabStops` |
| names the action by its word alone | `the-action-takes-the-elements-words-once` | `tabStops` |
| names the action by its word alone | `the-keyboard-reaches-a-field` | `tabStops` |
| names the action by its word alone | `an-element-named-for-assistive-technology-is-not-missing` | `tabStops` |
| names the action by its word alone | `a-closed-element-with-a-name-is-not-missing` | `tabStops` |
| names the action by its word alone | `words-that-change-are-followed` | `tabStops` |
| names the action by its word alone | `an-element-taken-out-gives-the-text-back` | `tabStops` |
| shows the long name instead of the word | `action-named-after-the-record` | `actionWords` |
| shows the long name instead of the word | `action-with-its-own-subject` | `actionWords` |
| puts the action before the title | `action-named-after-the-record` | `textInOrder` |
| puts the action before the title | `title-link-and-action` | `textInOrder` |
| puts the action before the title | `narrow-screen-keeps-the-action` | `textInOrder` |
| puts the action before the title | `words-that-change-are-followed` | `textInOrder` |
| reaches the action before the title's link | `title-link-and-action` | `tabStops` |
| reaches the action before the title's link | `narrow-screen-keeps-the-action` | `tabStops` |
| reaches the action before the title's link | `the-keyboard-reaches-the-pages-controls` | `tabStops` |
| reaches the action before the title's link | `the-keyboard-reaches-a-field` | `tabStops` |
| puts the action inside the title's link | `title-link-and-action` | `nested` `pressAction` |
| makes the whole row press the action | `action-named-after-the-record` | `pressRowSafe` |
| makes the whole row press the action | `title-link-and-action` | `pressRowSafe` |
| makes the whole row press the action | `narrow-screen-keeps-the-action` | `pressRowSafe` |
| lets the row's press area cover the action | `title-link-and-action` | `pressAction` `actionClear` |
| lets the row's press area cover the action | `narrow-screen-keeps-the-action` | `actionClear` |
| calls a yes or no unreadable | `yes-no-and-zero-note-lines` | `lines` |
| drops a zero or a no | `yes-no-and-zero-note-lines` | `lines` |
| puts the action before the state word | `title-link-and-action` | `textInOrder` |
| falls back to the other address when one is refused | `refused-action-says-so` | `tabStops` `saysRefused` `pressAction` |
| falls back to the other address when one is refused | `refused-by-false-says-so` | `tabStops` `saysRefused` `pressAction` |
| falls back to the other address when one is refused | `refused-by-attribute-says-so` | `tabStops` `saysRefused` `pressAction` |
| falls back to the other address when one is refused | `refused-by-attribute-with-no-address` | `saysRefused` |
| falls back to the other address when one is refused | `refusal-set-later` | `tabStops` `saysRefused` `pressAction` |
| falls back to the other address when one is refused | `a-refused-action-beside-an-element-says-so` | `tabStops` `saysRefused` `pressAction` |
| takes action-href over actionLink | `a-link-object-without-an-address-is-no-action` | `tabStops` `noText` |
| takes action-href over actionLink | `action-link-wins-over-action-href` | `pressAction` |
| takes action-href over actionLink | `the-link-object-comes-first-beside-an-element` | `pressAction` |
| makes no link from a link object | `action-link-wins-over-action-href` | `tabStops` `pressAction` |
| makes no link from a link object | `an-address-object-shows-its-origin-on-the-same-site` | `tabStops` `text` |
| makes no link from a link object | `the-link-object-comes-first-beside-an-element` | `pressAction` |
| links a script address | `script-address-is-no-link` | `tabStops` `pressAction` |
| links a script address | `script-link-object-is-no-link` | `tabStops` `pressAction` |
| links a script address | `mail-address-is-no-link` | `tabStops` `pressAction` |
| links a script address | `data-address-is-no-link` | `tabStops` `pressAction` |
| links a script address | `a-script-address-keeps-the-word-and-says-so` | `tabStops` `saysRefused` `pressAction` |
| links a script address | `a-script-address-beside-an-element-is-no-link` | `tabStops` `pressAction` |
| leads away without showing where | `an-address-object-shows-its-origin-on-the-same-site` | `text` |
| leads away without showing where | `another-site-shows-its-origin` | `text` |
| refuses another site | `an-address-object-shows-its-origin-on-the-same-site` | `tabStops` `text` |
| refuses another site | `another-site-shows-its-origin` | `tabStops` `text` |
| names the action piece as a link too | `action-named-after-the-record` | `actionPieces` |
| hears the press on the action in a script on the row | `title-link-and-action` | `pressAction` |
| follows the title from a script on the row | `title-link-and-action` | `rowPressIsLink` |
| sends the action to the record | `action-named-after-the-record` | `pressAction` |
| sends the action to the record | `title-link-and-action` | `pressAction` |
| sends the action to the record | `address-set-later` | `pressAction` |
| sends the action to the record | `action-link-wins-over-action-href` | `pressAction` |
| sends the action to the record | `the-link-object-comes-first-beside-an-element` | `pressAction` |
| makes a small press area | `action-named-after-the-record` | `actionBigEnough` |
| makes a small press area | `narrow-screen-keeps-the-action` | `actionBigEnough` |
| draws a button that leads nowhere | `no-address-no-action` | `tabStops` |
| draws a button that leads nowhere | `absent-action-link-is-no-action` | `tabStops` |
| draws a button that leads nowhere | `a-link-object-without-an-address-is-no-action` | `tabStops` |
| draws a button that leads nowhere | `no-word-no-action` | `tabStops` |
| draws a button that leads nowhere | `refused-action-says-so` | `tabStops` |
| draws a button that leads nowhere | `refused-by-false-says-so` | `tabStops` |
| draws a button that leads nowhere | `refused-by-attribute-says-so` | `tabStops` |
| draws a button that leads nowhere | `refused-by-attribute-with-no-address` | `tabStops` |
| draws a button that leads nowhere | `refusal-set-later` | `tabStops` |
| draws a button that leads nowhere | `script-address-is-no-link` | `tabStops` |
| draws a button that leads nowhere | `script-link-object-is-no-link` | `tabStops` |
| draws a button that leads nowhere | `mail-address-is-no-link` | `tabStops` |
| draws a button that leads nowhere | `data-address-is-no-link` | `tabStops` |
| draws a button that leads nowhere | `a-script-address-keeps-the-word-and-says-so` | `tabStops` |
| draws a button that leads nowhere | `an-address-with-a-user-name-is-no-link` | `tabStops` |
| draws a button that leads nowhere | `a-script-address-beside-an-element-is-no-link` | `tabStops` |
| draws a button that leads nowhere | `a-refused-action-beside-an-element-says-so` | `tabStops` |
| shows the word without an address | `no-address-no-action` | `noText` |
| shows the word without an address | `absent-action-link-is-no-action` | `noText` |
| shows the word without an address | `a-link-object-without-an-address-is-no-action` | `noText` |
| uses action-href when a link object gives no address | `a-link-object-without-an-address-is-no-action` | `tabStops` `noText` |
| leaves a refused address clickable | `refused-action-says-so` | `pressAction` |
| leaves a refused address clickable | `refused-by-false-says-so` | `pressAction` |
| leaves a refused address clickable | `refused-by-attribute-says-so` | `pressAction` |
| leaves a refused address clickable | `refused-by-attribute-with-no-address` | `pressAction` |
| leaves a refused address clickable | `refusal-set-later` | `pressAction` |
| leaves a refused address clickable | `script-address-is-no-link` | `pressAction` |
| leaves a refused address clickable | `script-link-object-is-no-link` | `pressAction` |
| leaves a refused address clickable | `mail-address-is-no-link` | `pressAction` |
| leaves a refused address clickable | `data-address-is-no-link` | `pressAction` |
| leaves a refused address clickable | `a-script-address-keeps-the-word-and-says-so` | `pressAction` |
| leaves a refused address clickable | `an-address-with-a-user-name-is-no-link` | `pressAction` |
| leaves a refused address clickable | `a-script-address-beside-an-element-is-no-link` | `pressAction` |
| leaves a refused address clickable | `a-refused-action-beside-an-element-says-so` | `pressAction` |
| blocks script addresses only | `mail-address-is-no-link` | `tabStops` `pressAction` |
| blocks script addresses only | `data-address-is-no-link` | `tabStops` `pressAction` |
| links a refused address | `refused-action-says-so` | `tabStops` `saysRefused` `pressAction` |
| links a refused address | `refused-by-false-says-so` | `tabStops` `saysRefused` `pressAction` |
| links a refused address | `refused-by-attribute-says-so` | `tabStops` `saysRefused` `pressAction` |
| links a refused address | `refused-by-attribute-with-no-address` | `tabStops` `saysRefused` `pressAction` |
| links a refused address | `refusal-set-later` | `tabStops` `saysRefused` `pressAction` |
| links a refused address | `a-refused-action-beside-an-element-says-so` | `tabStops` `saysRefused` `pressAction` |
| drops a refused action without a word | `refused-action-says-so` | `text` `saysRefused` |
| drops a refused action without a word | `refused-by-false-says-so` | `text` `saysRefused` |
| drops a refused action without a word | `refused-by-attribute-says-so` | `text` `saysRefused` |
| drops a refused action without a word | `refused-by-attribute-with-no-address` | `text` `saysRefused` |
| drops a refused action without a word | `refusal-set-later` | `text` `saysRefused` |
| drops a refused action without a word | `a-refused-action-beside-an-element-says-so` | `saysRefused` |
| does not know the attribute that refuses | `refused-by-attribute-says-so` | `tabStops` `saysRefused` `pressAction` |
| does not know the attribute that refuses | `refused-by-attribute-with-no-address` | `text` `saysRefused` |
| does not know the attribute that refuses | `a-refused-action-beside-an-element-says-so` | `tabStops` `saysRefused` `pressAction` |
| shows no refusal where there is no address | `refused-by-attribute-with-no-address` | `text` `saysRefused` |
| draws a button for a refused action | `refused-action-says-so` | `tabStops` `pressAction` |
| draws a button for a refused action | `refused-by-false-says-so` | `tabStops` `pressAction` |
| draws a button for a refused action | `refused-by-attribute-says-so` | `tabStops` `pressAction` |
| draws a button for a refused action | `refused-by-attribute-with-no-address` | `tabStops` `pressAction` |
| draws a button for a refused action | `refusal-set-later` | `tabStops` `pressAction` |
| draws a button for a refused action | `a-refused-action-beside-an-element-says-so` | `tabStops` `pressAction` |
| keeps its first drawing when something is set later | `refusal-set-later` | `tabStops` `saysRefused` `pressAction` |
| keeps its first drawing when something is set later | `address-set-later` | `tabStops` `pressAction` |
| keeps its first drawing when something is set later | `hidden-title-set-later` | `noText` `notTold` `saysHidden` |
| keeps its first drawing when something is set later | `a-title-hidden-later-loses-its-link` | `tabStops` `pressTitle` `noText` `saysHidden` |
| keeps its first drawing when something is set later | `the-focus-stays-on-the-same-row-over-a-redraw` | `text` |
| keeps its first drawing when something is set later | `a-refusal-that-comes-later-takes-the-element-out` | `elementsShown` `followed` `saysRefused` `warned` |
| leaves the place of a hidden title blank | `a-hidden-title-has-no-link` | `saysHidden` |
| leaves the place of a hidden title blank | `hidden-title-set-later` | `saysHidden` |
| leaves the place of a hidden title blank | `a-title-hidden-later-loses-its-link` | `saysHidden` |
| leaves the place of a hidden title blank | `a-hidden-title-shows-no-element` | `saysHidden` |
| shows a hidden title | `a-hidden-title-has-no-link` | `noText` |
| shows a hidden title | `hidden-title-set-later` | `noText` `notTold` |
| shows a hidden title | `a-title-hidden-later-loses-its-link` | `noText` |
| shows a hidden title | `a-hidden-title-shows-no-element` | `noText` `notTold` |
| keeps the link of a hidden title | `a-hidden-title-has-no-link` | `tabStops` `pressTitle` |
| keeps the link of a hidden title | `a-title-hidden-later-loses-its-link` | `tabStops` `pressTitle` |
| keeps the link of a hidden title until the redraw | `a-title-hidden-later-loses-its-link` | `pressTitle` |
| shows the title without its link | `title-link-and-action` | `tabStops` `pressTitle` |
| shows the title without its link | `narrow-screen-keeps-the-action` | `tabStops` |
| shows the title without its link | `the-keyboard-reaches-the-pages-controls` | `tabStops` |
| shows the title without its link | `the-keyboard-reaches-a-field` | `tabStops` |
| names the action after a title that is hidden | `hidden-title-set-later` | `notTold` |
| names the action after a title that is hidden | `a-hidden-title-shows-no-element` | `notTold` |
| drops the action with a hidden title | `hidden-title-set-later` | `actionShown` |
| drops the action with a hidden title | `a-hidden-title-shows-no-element` | `actionShown` |
| takes away what is refused or hidden only with the redraw | `refusal-set-later` | `pressAction` |
| takes away what is refused or hidden only with the redraw | `hidden-title-set-later` | `noText` `notTold` |
| takes away what is refused or hidden only with the redraw | `a-title-hidden-later-loses-its-link` | `pressTitle` `noText` |
| takes away what is refused or hidden only with the redraw | `a-refusal-that-comes-later-takes-the-element-out` | `followed` |
| takes false for no link given | `refused-by-false-says-so` | `tabStops` `saysRefused` `pressAction` |
| takes false for no link given | `refusal-set-later` | `tabStops` `saysRefused` `pressAction` |
| keeps one line on a narrow screen | `narrow-screen-keeps-the-action` | `sideScroll` |
| hides the action on a narrow screen | `narrow-screen-keeps-the-action` | `actionShown` `tabStops` `textInOrder` |
| copies a badge into its place | `elements-in-the-four-places` | `elementsKept` |
| shows the text beside the element | `elements-in-the-four-places` | `noText` |
| places the elements as the page added them | `elements-in-the-four-places` | `elementsShown` `elementsKept` `textInOrder` `toldInOrder` |
| shows only the first element of a place | `two-elements-for-one-place` | `elementsShown` `textInOrder` |
| shows only the first element of a place | `a-mark-on-one-of-two-silent-elements-is-not-enough` | `elementsShown` |
| reads a text of the page as markup | `a-text-of-markup-stays-text` | `text` `noElement` |
| puts its link around the element | `a-link-beside-a-title-element-is-not-used` | `followed` `nested` |
| drops the link beside an element without a warning | `a-link-beside-a-title-element-is-not-used` | `warned` |
| reaches the elements after the action | `the-keyboard-reaches-the-pages-controls` | `tabStops` |
| reaches the elements after the action | `the-keyboard-reaches-a-field` | `tabStops` |
| lets the row's press area cover an element | `the-keyboard-reaches-the-pages-controls` | `elementsClear` |
| lets the row's press area cover an element | `the-keyboard-reaches-a-field` | `elementsClear` |
| says the words and the name of an element | `the-action-takes-the-elements-words-once` | `tabStops` |
| leaves an element with nothing to say as it is | `an-element-with-nothing-to-say-is-missing` | `saysMissing` `warned` |
| leaves an element with nothing to say as it is | `a-state-element-with-nothing-to-say-is-missing` | `saysMissing` `warned` |
| leaves an element with nothing to say as it is | `a-mark-of-decoration-taken-away` | `saysMissing` `warned` |
| leaves an element with nothing to say as it is | `a-mark-on-one-of-two-silent-elements-is-not-enough` | `saysMissing` `warned` |
| leaves an element with nothing to say as it is | `a-title-is-no-decoration` | `saysMissing` `warned` |
| leaves an element with nothing to say as it is | `a-closed-element-without-a-name-is-missing` | `saysMissing` `warned` |
| says only of a title that it is missing | `a-state-element-with-nothing-to-say-is-missing` | `saysMissing` `warned` |
| says only of a title that it is missing | `a-mark-of-decoration-taken-away` | `saysMissing` `warned` |
| says only of a title that it is missing | `a-mark-on-one-of-two-silent-elements-is-not-enough` | `saysMissing` `warned` |
| calls an image with an empty alt missing | `an-image-with-an-empty-alt-is-decoration` | `saysMissing` `warned` |
| calls a decoration missing | `a-decoration-needs-no-words` | `saysMissing` `warned` |
| calls a decoration missing | `an-image-with-an-empty-alt-is-decoration` | `saysMissing` `warned` |
| takes out a decoration | `a-decoration-needs-no-words` | `elementsShown` |
| takes out a decoration | `an-image-with-an-empty-alt-is-decoration` | `elementsShown` |
| takes out a decoration | `a-mark-on-one-of-two-silent-elements-is-not-enough` | `elementsShown` |
| keeps quiet when the mark of decoration goes | `a-mark-of-decoration-taken-away` | `saysMissing` `warned` |
| takes a title for decoration | `a-title-is-no-decoration` | `saysMissing` `warned` |
| takes one mark of decoration for the whole place | `a-mark-on-one-of-two-silent-elements-is-not-enough` | `saysMissing` `warned` |
| does not take a refused link object beside an element | `a-closed-element-beside-a-refused-link-is-kept-out` | `elementsShown` `text` `saysRefused` `warned` |
| does not take false for a refused link beside an element | `an-element-that-holds-a-link-is-kept-out-too` | `elementsShown` `followed` `saysRefused` `warned` |
| takes null for a refused link | `null-beside-an-element-is-no-refusal` | `elementsShown` `followed` `saysRefused` `warned` |
| shows a closed element where the link is refused | `a-closed-element-beside-a-refused-link-is-kept-out` | `elementsShown` `text` `warned` |
| looks for a link only at the element itself | `an-element-that-holds-a-link-is-kept-out-too` | `elementsShown` `followed` `warned` |
| calls an element without visible words missing | `an-element-named-for-assistive-technology-is-not-missing` | `saysMissing` `warned` |
| calls an element it cannot read missing | `a-closed-element-with-a-name-is-not-missing` | `saysMissing` `warned` |
| shows an element beside a hidden entry | `a-hidden-title-shows-no-element` | `elementsShown` `noText` `notTold` |
| hides such an element from sight only | `a-hidden-title-shows-no-element` | `notTold` |
| does not warn about an element beside a hidden entry | `a-hidden-title-shows-no-element` | `warned` |
| keeps the words it first read | `words-that-change-are-followed` | `textInOrder` `tabStops` |
| leaves the place empty when the element is taken out | `an-element-taken-out-gives-the-text-back` | `text` |
| names the action without an element's name for assistive technology | `an-element-named-for-assistive-technology-is-not-missing` | `tabStops` |
| takes out an element it cannot read | `a-closed-element-with-a-name-is-not-missing` | `elementsShown` |
| takes out an element it cannot read | `a-closed-element-without-a-name-is-missing` | `elementsShown` |
| says nothing of a nameless element it cannot read | `a-closed-element-without-a-name-is-missing` | `saysMissing` `warned` |
| shows an element with a link where the link is refused | `a-refused-link-does-not-come-back-in-an-element` | `elementsShown` `followed` `warned` |
| shows an element with a link where the link is refused | `a-refusal-that-comes-later-takes-the-element-out` | `elementsShown` `followed` `warned` |
| shows an element with a link where the link is refused | `an-element-that-holds-a-link-is-kept-out-too` | `elementsShown` `followed` `warned` |
| shows an element with a link where the link is refused | `a-closed-element-beside-a-refused-link-is-kept-out` | `elementsShown` `text` `warned` |
| drops the words of an element whose link is refused | `a-refused-link-does-not-come-back-in-an-element` | `text` |
| drops the words of an element whose link is refused | `a-refusal-that-comes-later-takes-the-element-out` | `text` |
| drops the words of an element whose link is refused | `an-element-that-holds-a-link-is-kept-out-too` | `text` |
| drops the words of an element whose link is refused | `a-closed-element-beside-a-refused-link-is-kept-out` | `text` |
| does not say that the link beside an element is refused | `a-refused-link-does-not-come-back-in-an-element` | `saysRefused` |
| does not say that the link beside an element is refused | `a-refusal-that-comes-later-takes-the-element-out` | `saysRefused` |
| does not say that the link beside an element is refused | `an-element-that-holds-a-link-is-kept-out-too` | `saysRefused` |
| does not say that the link beside an element is refused | `a-closed-element-beside-a-refused-link-is-kept-out` | `saysRefused` |
| does not warn about an element whose link is refused | `a-refused-link-does-not-come-back-in-an-element` | `warned` |
| does not warn about an element whose link is refused | `a-refusal-that-comes-later-takes-the-element-out` | `warned` |
| does not warn about an element whose link is refused | `an-element-that-holds-a-link-is-kept-out-too` | `warned` |
| does not warn about an element whose link is refused | `a-closed-element-beside-a-refused-link-is-kept-out` | `warned` |
| warns about an element it cannot read although it has a name | `a-closed-element-with-a-name-is-not-missing` | `warned` |
| says nothing at the place of a hidden element | `a-hidden-title-shows-no-element` | `saysHidden` |
| does not see that an element was taken out | `an-element-taken-out-gives-the-text-back` | `elementsShown` `text` `noText` `tabStops` |
| keeps the keyboard off a field | `the-keyboard-reaches-a-field` | `tabStops` |
| loses the focus when the row draws again | `the-focus-stays-on-the-same-row-over-a-redraw` | `focusKept` |
| drops the word of an address it will not link | `a-script-address-keeps-the-word-and-says-so` | `text` `saysRefused` |
| drops the word of an address it will not link | `an-address-with-a-user-name-is-no-link` | `text` `saysRefused` |
| links an address with a user name | `an-address-with-a-user-name-is-no-link` | `tabStops` `saysRefused` `pressAction` |
| draws a button that leads nowhere | `an-address-with-a-password-alone-is-no-link` | `tabStops` |
| leaves a refused address clickable | `an-address-with-a-password-alone-is-no-link` | `pressAction` |
| drops the word of an address it will not link | `an-address-with-a-password-alone-is-no-link` | `text` `saysRefused` |
| links an address with a user name | `an-address-with-a-password-alone-is-no-link` | `tabStops` `saysRefused` `pressAction` |
| links an address with a password alone | `an-address-with-a-password-alone-is-no-link` | `tabStops` `saysRefused` `pressAction` |
| draws a button that leads nowhere | `user-name-link-object-is-no-link` | `tabStops` |
| leaves a refused address clickable | `user-name-link-object-is-no-link` | `pressAction` |
| links an address with a user name | `user-name-link-object-is-no-link` | `tabStops` `pressAction` |
| draws a button that leads nowhere | `password-only-link-object-is-no-link` | `tabStops` |
| leaves a refused address clickable | `password-only-link-object-is-no-link` | `pressAction` |
| links an address with a user name | `password-only-link-object-is-no-link` | `tabStops` `pressAction` |
| links an address with a password alone | `password-only-link-object-is-no-link` | `tabStops` `pressAction` |
| shows no origin for an address object on the same site | `an-address-object-shows-its-origin-on-the-same-site` | `text` |
| leaves the place of a hidden title blank | `a-title-with-hidden-true-has-no-link` | `saysHidden` |
| keeps the link of a hidden title | `a-title-with-hidden-true-has-no-link` | `tabStops` `pressTitle` |
| shows a hidden title | `a-title-with-hidden-true-has-no-link` | `noText` |
| hides a title only where the reason is the word hidden | `a-title-with-hidden-true-has-no-link` | `tabStops` `pressTitle` `noText` `saysHidden` |

The case names are short for `record-list/row/<name>`, and `list/<name>` for `record-list/list/<name>`.

## Not graded

Whether the words for an unreadable line and a refused action mean the right thing: a person reads them. Also not
graded: the size of the title's link (RL-13), as what a group and a list of texts with no record is told (RL-5 names the list and
the tile set), the name of the action on a row without a title, a link flagged
`text-names-another-address`, the words for a link object whose address may not be linked, what the
followed page is told about this one, and that a search leaves the action out.

No case yet: a tile or a group on which something is set later, and where the focus goes then (RV-16).

No case either: where the focus goes when a row is replaced (RV-16). The page replaces the rows and has to move the focus,
so a driver that replaced a row here would be grading its own code.

Of the page's own elements in a row, no case yet: an element given again or moved in a redraw, what was typed in a field, one element
given for two places of a row, and an element of a tag that is not defined yet. That the page answers for its own
addresses, names, sizes and colours is asked of the page.

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags and `observe` returns the values above. A runner drives
each case of the suite and judges it. A JavaScript implementation imports `recordListSuite` from
`@webeverything/conformance-vectors`. Presses, sizes and scrolling need a real browser; elsewhere report those cases as
not run.
