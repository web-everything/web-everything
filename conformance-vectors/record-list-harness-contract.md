# Record List, note lines and the action of a row: how to grade an implementation

Suite: `record-list.vectors.ts`, rules RL-10 to RL-13 of the Record List page, and RV-16 of the Record Table page for what is
set on a row after it is drawn. It does not grade the other rules of the
page. A case asks only for what a reader or a page can observe, and for the `data-piece` names that the pages give. It
never asks for class names or a markup shape.

## Steps

- `render`: build one row (`we-record-row`) inside a record list, with `attributes` (attribute name to text) and
  `properties`, all set before the element is connected, and wait until it is drawn. The page's language is `en`, and
  the page is served over `https`; an address that starts with one `/` is on the page's own origin. `width` is the width of the list in CSS pixels. Add no styles of your own.
  A value written NaN or Infinity in a case is that JavaScript number, also when the cases are passed on as JSON, which
  cannot hold it.
- `set`: on the same row, still in the page, set these `attributes` and `properties` in one turn of the script. After a
  refusal or a hidden entry read the row in that same turn, without waiting; after anything else wait until it is drawn.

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

**Web only:** `lines`, `lineCount`, `unreadableLines`, `noElement`, `actionWords`, `actionPieces`, `nested`. A driver on another platform takes them out
and reports them.

## Faulty samples

Each sample MUST fail the keys of its line that the case asks, in every case of its line. A link that a script puts
inside another link still follows its own address, so the sample "puts the action inside the title's link" puts there
a button that leads nowhere.

| Faulty sample | Cases | Keys |
|---|---|---|
| joins the note lines into one | `more-note-lines-in-order` | `lines` |
| draws the note lines last first | `more-note-lines-in-order` | `lines` `textInOrder` |
| draws a line for an empty entry | `empty-note-lines-draw-nothing` | `lines` |
| drops the line it cannot read | `unreadable-note-line-is-said` `a-number-that-is-not-finite-is-said` | `lineCount` `unreadableLines` |
| writes an object as it comes | `unreadable-note-line-is-said` | `noText` `unreadableLines` |
| writes a number that is not finite as it comes | `a-number-that-is-not-finite-is-said` | `unreadableLines` |
| reads a note line as markup | `note-line-written-as-text` | `lines` `noElement` |
| names the action by its word alone | `action-named-after-the-record` `action-with-its-own-subject` `title-link-and-action` | `tabStops` |
| shows the long name instead of the word | `action-named-after-the-record` `action-with-its-own-subject` | `actionWords` |
| puts the action before the title | `action-named-after-the-record` `title-link-and-action` `narrow-screen-keeps-the-action` | `textInOrder` |
| reaches the action before the title's link | `title-link-and-action` `narrow-screen-keeps-the-action` | `tabStops` |
| puts the action inside the title's link | `title-link-and-action` | `nested` `pressAction` |
| makes the whole row press the action | `action-named-after-the-record` `title-link-and-action` `narrow-screen-keeps-the-action` | `pressRowSafe` |
| lets the row's press area cover the action | `title-link-and-action` `narrow-screen-keeps-the-action` | `actionClear` `pressAction` |
| calls a yes or no unreadable | `yes-no-and-zero-note-lines` | `lines` |
| drops a zero or a no | `yes-no-and-zero-note-lines` | `lines` |
| puts the action before the state word | `title-link-and-action` | `textInOrder` |
| falls back to the other address when one is refused | `refused-action-says-so` | `tabStops` `saysRefused` |
| takes action-href over actionLink | `action-link-wins-over-action-href` | `pressAction` |
| makes no link from a link object | `action-link-wins-over-action-href` | `tabStops` |
| links a script address | `script-address-is-no-link` `script-link-object-is-no-link` | `tabStops` |
| leads away without showing where | `another-site-shows-its-origin` | `text` |
| refuses another site | `another-site-shows-its-origin` | `tabStops` `text` |
| names the action piece as a link too | `action-named-after-the-record` | `actionPieces` |
| hears the press on the action in a script on the row | `title-link-and-action` | `pressAction` |
| follows the title from a script on the row | `title-link-and-action` | `rowPressIsLink` |
| sends the action to the record | `action-named-after-the-record` | `pressAction` |
| makes a small press area | `action-named-after-the-record` `narrow-screen-keeps-the-action` | `actionBigEnough` |
| draws a button that leads nowhere | `no-address-no-action` `no-word-no-action` `absent-action-link-is-no-action` `a-link-object-without-an-address-is-no-action` | `tabStops` |
| shows the word without an address | `no-address-no-action` `absent-action-link-is-no-action` `a-link-object-without-an-address-is-no-action` | `noText` |
| uses action-href when a link object gives no address | `a-link-object-without-an-address-is-no-action` | `tabStops` `noText` |
| leaves a refused address clickable | `refused-action-says-so` `refused-by-false-says-so` `refused-by-attribute-says-so` `refusal-set-later` `script-address-is-no-link` `script-link-object-is-no-link` `mail-address-is-no-link` `data-address-is-no-link` | `pressAction` |
| blocks script addresses only | `mail-address-is-no-link` `data-address-is-no-link` | `tabStops` |
| links a refused address | `refused-action-says-so` | `tabStops` |
| drops a refused action without a word | `refused-action-says-so` `refused-by-false-says-so` `refused-by-attribute-says-so` `refused-by-attribute-with-no-address` `refusal-set-later` | `text` `saysRefused` |
| does not know the attribute that refuses | `refused-by-attribute-says-so` | `tabStops` `saysRefused` `pressAction` |
| shows no refusal where there is no address | `refused-by-attribute-with-no-address` | `text` `saysRefused` |
| draws a button for a refused action | `refused-by-attribute-with-no-address` | `tabStops` `pressAction` |
| keeps its first drawing when something is set later | `refusal-set-later` `address-set-later` `hidden-title-set-later` | `tabStops` `saysRefused` `pressAction` `noText` `saysHidden` |
| leaves the place of a hidden title blank | `hidden-title-set-later` | `saysHidden` |
| takes false for no link given | `refused-by-false-says-so` | `tabStops` `saysRefused` |
| keeps one line on a narrow screen | `narrow-screen-keeps-the-action` | `sideScroll` |
| hides the action on a narrow screen | `narrow-screen-keeps-the-action` | `actionShown` `tabStops` |

The case names are short for `record-list/row/<name>`.

## Not graded

Whether the words for an unreadable line and a refused action mean the right thing: a person reads them. Also not
graded: the size of the title's link (RL-13), the name of the action on a row without a title, a link flagged
`text-names-another-address`, the origin beside a link object of kind `address` on the page's own site, an address with
a user name or a password, what the followed page is told about this one, and that a search leaves the action out.

No case yet: a tile or a group on which something is set later, and where the focus goes then (RV-16).

No case either: where the focus goes when a row is replaced (RV-16). The page replaces the rows and has to move the focus,
so a driver that replaced a row here would be grading its own code.

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags and `observe` returns the values above. A runner drives
each case of the suite and judges it. A JavaScript implementation imports `recordListSuite` from
`@webeverything/conformance-vectors`. Presses, sizes and scrolling need a real browser; elsewhere report those cases as
not run.
