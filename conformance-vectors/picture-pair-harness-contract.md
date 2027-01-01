# Picture Pair: how to grade an implementation

Suite: `picture-pair.vectors.ts`. The words come from the Picture Pair page. A case asks only for what a reader or a
page can observe. It never asks for class names or for the markup that the part draws.

## Steps

- `render`: open a page whose language is `en`, in a window `width` by `height` CSS pixels, with no styles of your own. Write one
  `we-picture-pair` into it as the page's source would have it: one `figure` per entry of `pictures`, in order, each
  with an `img` (`src`, `alt`, and `width` and `height` from `size`) and a `figcaption` holding `word`, and, when
  `difference` is given, a `p` with `data-piece="difference"` before them. `darkSrc` wraps the image in a `picture`
  with a `source` for `(prefers-color-scheme: dark)`. `heldBack` puts `data-held-back` on the figure and a `p` with
  those words in it; an entry with no `src` has no `img`. `load` says when the file fails: `later` after the part
  started, `early` before it; with `pending` it has not arrived when you observe. `textScale` enlarges text alone by
  that factor. A `size` that is not two numbers above zero is written as given, and the file itself is then 390 by
  320. `colorScheme` and `motion` are the reader's preferences. With `script: false` the part's script does
  not run, and its stylesheet still applies.
- `add`: the page adds the figure of `picture` after the last one, and the `difference` text before them, after the
  part started.
- `press`: work the control of the picture at `picture`, counted from zero, with the keyboard; with `on: picture`,
  press the middle of the picture itself with a pointer instead.
- `switch`: in the large view, work the choice for that picture.
- `hold`: while the large view is open, the page marks the figure of `picture` as held back, with the words of
  `heldBack`, and leaves its image where it is. Start to watch before the mark is made, for `unseenAfterHold`.
- `enlarge`: in the large view, work the control that enlarges or gives back the whole picture.
- `scroll`: move the large picture to `to`, each number a share of how far it can move, across and down.
- `key`: press that key. `close`: work the control that closes the large view.

`switch`, `enlarge` and `close` work their control with the keyboard.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`. Prove the driver first: for each key, one sample that breaks that key MUST fail. A "place" is
the space of one picture, counted from zero. `controls`, `drawn` and the other keys about the page are read as if no
large view lay over it and nothing was blocked by it, without closing it.

| Key | The driver returns |
|---|---|
| `arranged` | `row` when the two places stand side by side with their tops level and their widths within 2 px, else `column` |
| `words` | the visible caption of each place, in the order seen |
| `files` | for each place, the name of the file drawn in it, or `null` |
| `drawn` | for each place, whether a picture is visible in it |
| `signs` | for each place, whether a visible sign or word says that its picture opens |
| `differenceFirst` | whether the text of the difference comes before the pictures in reading order |
| `places` | the number of places that take room |
| `controls` | the number of things in the part that the keyboard can reach, outside the large view; the part itself counts when the `Tab` key reaches it |
| `names` | for each such control, which of the words and descriptions of all the pictures its accessible name holds, its own first |
| `text` | the expected texts that the visible text of the part contains |
| `sideways` | whether the page, or the large view outside the area of its picture, scrolls sideways |
| `cut` | whether any word of the part is cut off or covered |
| `shapes` | for each picture's box as far as it is seen, width divided by height, rounded to one decimal; `0` when it takes no room |
| `open` | whether the large view is open |
| `views` | the number of large views, dialogs or layers that the part has open |
| `largePictures` | the number of pictures that the large view draws |
| `unseen` | the expected texts and file names that are found nowhere a reader can see or hear, and in nothing that the part added to the page |
| `unseenAfterHold` | as `unseen`, but for the whole time from the mark of `hold` until you observe; what counts as found stands under [A held picture](#a-held-picture) |
| `modal` | whether the page behind it cannot be reached |
| `shown` | the number of the picture whose file the large view draws, read from the file and not from the mark, else `null` |
| `whole` | whether all of that picture is in view without moving it, with nothing cut off, also inside its box |
| `largeText` | the expected texts that are visible, or are the description of the shown picture, in the large view; the marked choice of the switch counts as the word |
| `largeLacks` | the expected texts that are neither visible nor a description in the large view |
| `choices` | the visible words of the choices of the switch, in order; `[]` without a switch or without words |
| `chosen` | the name of the choice marked to assistive technology as chosen, else `null` |
| `focus` | `picture:` and a number when the focus is on that picture's control, `part` when it is on the `we-picture-pair` element itself and on nothing inside it, looked up through a shadow tree too, else `large` or `page` |
| `focusRole` | the role that assistive technology gets for the element that has the focus; on another platform, `group` when it is that platform's own role for a group, whatever its name there |
| `focusName` | the name that assistive technology gets for that element |
| `enlargeControl` | whether the large view has a control for enlarging, or for giving the whole picture back, that can be reached or pressed, whatever pressing it does; a hidden or disabled one does not count |
| `enlargeTurns` | whether one and the same control turns, at one press, the whole picture into the enlarged one and, at another, back; find out by working it, after the other keys are read |
| `enlarged` | whether the picture is drawn at least twice as wide as when it is whole, less 2 px at most |
| `ownSize` | whether the enlarged picture is at least as wide as its `width`, within 2 px |
| `atTop` | whether the top edge of the enlarged picture is in view |
| `drawnLarger` | whether the large view draws the whole picture wider than its `width`, by more than 1 px |
| `movable` | whether the enlarged picture is moved by the platform's own scrolling, in an area that the keyboard can reach |
| `pinch` | whether the browser's own zoom by two fingers still works over the large view |
| `at` | how far the picture is moved, as in `scroll`; a share within 0.02 of the expected one is returned as that one |
| `failed` | for each place, whether it says in visible words that its picture could not be loaded |
| `largeFailed` | whether the large view says so for the picture it shows |
| `file` | the name of the file that the large view draws |
| `filtered` | whether a filter, blend or see-through changes the pictures |
| `moves` | whether anything changed its place or size over time, in any step |

**Web only:** `pinch`, `modal`. A case with a key that a driver on another
platform cannot read is reported as incomplete, with the name of each such key, and never as passed.

**Closed shadow trees.** For `unseen`, look into a closed shadow tree only through a root that you kept from the start (on
the web: wrap `attachShadow` before the part's script runs). Without that root, report that you cannot see into the tree;
the case has not passed.

## A held picture

For `unseenAfterHold`, a text or file name counts as found when any frame painted from the mark until you observe draws it, reads it out or has it in what the part added, and also when it is written as the first probe says, painted or not. Look with both probes.

- **What is written.** It is found when it is in something added, or in an attribute or text value written after the
  mark, also one taken out again at once, in the document or in any shadow tree. For this probe, what stood there before does not count.
  Whatever else was in the document at any moment after the mark counts, however it was taken out again.
  Nor does the page's own image or text while it is in its own figure, as things were at that moment. On the web: watch the whole subtree with a
  `MutationObserver` (child lists, attributes and text) that also asks for `attributeOldValue` and
  `characterDataOldValue`. The browser tells of changes only afterwards, and several at once. So undo them from the last
  back to the first, and read what every write leaves and what every addition brings in as it was at that moment. A node
  put back after it was taken out is an addition. What only stood there, or was only taken away, is never read. Wrap
  `attachShadow` before the part's script runs, and watch each tree from the moment it is made, closed ones too.
  Elsewhere, use the platform's own notice of changes to its views. `__tests__/picture-pair.write-probe.ts` is a reference
  for this probe. It also reports a held address written or added on something that is out of the page by then: that is
  strict on purpose.
- **What each frame holds.** Observe no sooner than half a second after the mark, and no sooner than its second frame.
  At the very end of every frame from the mark until you observe, read what is drawn, what is read out and what the part
  added to the page, hidden or not. These reads are an approximate look. On the web a `ResizeObserver` on an element of
  the driver's own, resized in every frame, usually reads late enough, where a plain frame callback is too early and a
  task after the frame too late; but the part's own resize callbacks can run after it, and something can still be drawn.
- **Not settled.** A hit that two reads in a row have is found. Each other hit, one that neither the read before nor the
  read after has (read once more after the last frame), is taken alone, also when a later frame has it again: with no
  such write, it may have been taken away before the frame was painted. It is not settled. A picture of each painted
  frame after the mark then decides what is drawn: in any of them, found. Only when there is a picture of every frame
  painted from the mark until you observe, and none shows it, is it not found. With a frame missing it stays not settled.
  A hit that was hidden or only read out is not one that a picture can show, so no picture clears it.
- **What the key returns.** When any of its texts and file names is found for sure, the key has failed, also when
  another is not settled: return the value without the found ones. When none is found for sure and one is not settled,
  return `not settled` for the key. A case with a key that is not settled has not passed: the run is not green, and it
  reports the case by name.
- **What both probes can miss:** what comes and goes between two reads with no such write, as through a stylesheet or a canvas, or in a
  shadow tree that the page's HTML declares as closed. The first probe also gets no record of a value set only as a
  property (as in a form field), of what a frame inside the page holds, of a closed tree attached before it was installed,
  of a clonable shadow tree copied by cloning its host (closed, or open and emptied in the same go), or of a value
  written in an open declared tree and taken back in the same go as the tree arrives. It also does not put together a
  text split over two text nodes. When a frame paints one of these, it still counts as found; a driver that cannot see it
  reports that.

## Faulty samples

Each sample MUST fail the keys of its line that the case asks, in every case of its line.

| Faulty sample | Cases | Keys |
|---|---|---|
| reads out the description of a held picture | `held/marked-but-sent` `held/in-the-large-view` `held/marked-while-open` | `unseen` |
| keeps the address of a held picture in what it adds | `held/marked-but-sent` `held/in-the-large-view` `held/marked-while-open` | `unseen` |
| gives a picture two controls | `look/two-side-by-side` `look/one-picture` | `controls` |
| names each control with both pictures | `press/names` | `names` |
| draws a third picture | `look/two-side-by-side` | `places` |
| opens a second view on top | `press/opens-the-one-pressed` `press/switch` | `views` |
| draws both pictures in the large view | `press/opens-the-one-pressed` `press/switch` | `largePictures` |
| gives both descriptions in the large view | `press/opens-the-one-pressed` `press/switch` | `largeLacks` |
| marks the choices without words | `press/opens-the-one-pressed` `held/in-the-large-view` `loading/second-picture-comes-later` | `choices` |
| drops a picture whose size it cannot read | `zoom/size-not-readable` | `drawn` `controls` `enlarged` |
| stretches a picture whose size it cannot read | `zoom/size-not-readable` | `shapes` |
| offers to enlarge a held picture | `held/in-the-large-view` `held/marked-while-open` | `enlargeControl` |
| offers a one-way enlarge control on a held picture | `held/in-the-large-view` `held/marked-while-open` | `enlargeControl` |
| gives one picture the wider column | `look/two-side-by-side` `look/narrow-screen` | `arranged` |
| stays enlarged after closing | `zoom/opens-whole-again` | `whole` `enlarged` |
| filters the pictures | `press/opens-the-one-pressed` | `filtered` |
| moves the pictures on a switch | `motion/reduced` | `moves` |
| does not enlarge without a readable width | `zoom/size-not-readable` | `enlarged` |
| stacks the pictures | `look/two-side-by-side` `look/narrow-screen` `look/different-sizes` | `arranged` |
| swaps the pictures under their words | `look/two-side-by-side` `look/words-and-order-as-written` `held/marked-but-sent` | `files` |
| shows no sign that a picture opens | `look/two-side-by-side` `fail/one-cannot-load` | `signs` |
| puts the difference after the pictures | `look/two-side-by-side` | `differenceFirst` |
| reads its figures only once | `loading/second-picture-comes-later` | `controls` `open` `choices` |
| writes no words | `look/two-side-by-side` `look/large-text` | `words` |
| writes Before and After by place | `look/one-picture` `look/words-and-order-as-written` | `words` |
| puts Before first by its word | `look/words-and-order-as-written` | `words` |
| leaves a picture out | `look/two-side-by-side` | `drawn` |
| offers no press | `look/two-side-by-side` `look/one-picture` | `controls` |
| hides the difference text | `look/two-side-by-side` `plain/without-script` | `text` |
| is wider than the screen | `look/two-side-by-side` `look/narrow-screen` `look/large-text` | `sideways` |
| cuts words off at large text | `look/large-text` | `cut` |
| crops the pictures to one shape | `look/different-sizes` | `shapes` |
| keeps an empty second place | `look/one-picture` | `places` |
| takes no room until a picture arrives | `loading/room-is-kept` | `shapes` |
| names a control by the word alone | `press/names` | `names` |
| names a control by the description alone | `press/names` | `names` |
| does not open | `press/small-picture-stays-small` `press/opens-the-one-pressed` `press/one-picture-has-no-switch` `fail/the-other-still-opens` `motion/reduced` | `open` `shown` |
| leaves the page usable behind the large view | `press/opens-the-one-pressed` | `modal` |
| always opens the first picture | `press/opens-the-one-pressed` | `shown` `chosen` `largeText` |
| opens already enlarged | `press/opens-the-one-pressed` | `whole` |
| leaves the words out of the large view | `press/opens-the-one-pressed` `press/switch` `press/one-picture-has-no-switch` `fail/switch-to-the-failed-one` | `largeText` |
| has no switch | `press/opens-the-one-pressed` `held/in-the-large-view` `loading/second-picture-comes-later` | `choices` `chosen` |
| crops the picture in the large view | `press/opens-the-one-pressed` `zoom/back-to-whole` | `whole` |
| closes on a switch | `press/switch` `fail/switch-to-the-failed-one` | `open` |
| moves the mark but keeps the picture | `press/switch` `zoom/switch-keeps-size-and-place` | `shown` |
| keeps the old mark | `press/switch` | `chosen` |
| keeps the old words | `press/switch` `fail/switch-to-the-failed-one` | `largeText` |
| offers a switch with one picture | `press/one-picture-has-no-switch` | `choices` |
| ignores Escape | `close/escape-back-to-the-pressed` | `open` |
| has no close control | `close/control` `held/close-goes-to-the-other` `held/close-goes-to-the-part` | `open` |
| lets the focus fall back to the page after a hold | `held/close-goes-to-the-other` `held/close-goes-to-the-part` | `focus` |
| makes the part a stop of the Tab key to give it the focus | `held/close-goes-to-the-part` | `controls` |
| gives the part that takes the focus no role | `held/close-goes-to-the-part` | `focusRole` |
| gives the part that takes the focus no name | `held/close-goes-to-the-part` | `focusName` |
| has an enlarge control that does not turn back | `zoom/enlarge` | `enlargeTurns` |
| sends the focus to the picture last shown | `close/escape-back-to-the-pressed` | `focus` |
| loses the focus | `close/escape-back-to-the-pressed` `close/control` | `focus` |
| has no control to enlarge | `zoom/enlarge` `motion/reduced` | `enlargeControl` `enlargeTurns` `enlarged` |
| enlarges too little | `zoom/enlarge` `zoom/switch-keeps-size-and-place` `zoom/tall-page` `motion/reduced` | `enlarged` `ownSize` |
| enlarges to 195% of the whole width | `zoom/enlarge` `motion/reduced` | `enlarged` |
| stops at twice the width of the whole picture | `zoom/tall-page` | `ownSize` |
| starts the enlarged picture in its middle | `zoom/tall-page` | `atTop` |
| draws a small picture larger than it is | `press/small-picture-stays-small` | `drawnLarger` |
| keeps a picture that is marked as held back while open | `held/marked-while-open` | `file` `drawn` `controls` `enlargeControl` `largeText` `unseen` `unseenAfterHold` |
| keeps a held picture for at least two frames after the mark | `held/marked-while-open` | `unseenAfterHold` |
| puts a held picture back and takes it out again within one frame | `held/marked-while-open` | `unseenAfterHold` |
| hides a held picture and takes it away at least two frames later | `held/marked-while-open` | `unseenAfterHold` |
| writes a held address on an image that is there and takes it back at once | `held/marked-while-open` | `unseenAfterHold` |
| reports a held picture as not settled and calls the case passed | `held/marked-while-open` | `unseenAfterHold` |
| cannot go back to the whole picture | `zoom/back-to-whole` | `enlarged` `whole` |
| moves the picture by dragging only | `zoom/enlarge` | `movable` |
| lets the whole large view scroll sideways | `zoom/enlarge` | `sideways` |
| blocks pinch zoom | `zoom/enlarge` | `pinch` |
| shows the next picture whole again | `zoom/switch-keeps-size-and-place` | `enlarged` `at` |
| goes to the top corner on a switch | `zoom/switch-keeps-size-and-place` | `at` |
| leaves a failed picture without words | `fail/one-cannot-load` | `failed` |
| says that both failed | `fail/one-cannot-load` `fail/failed-before-the-part-started` | `failed` |
| takes the word away with the picture | `fail/one-cannot-load` | `words` |
| offers a press on a failed picture | `fail/one-cannot-load` `fail/failed-before-the-part-started` | `controls` |
| takes both away when one fails | `fail/one-cannot-load` `fail/the-other-still-opens` | `controls` `open` `shown` |
| notices only failures after it started | `fail/failed-before-the-part-started` | `failed` `controls` |
| says nothing in the large view | `fail/switch-to-the-failed-one` | `largeFailed` |
| drops the place of a held picture | `held/held-back` | `words` `text` |
| hides the held-back words | `held/held-back` `held/in-the-large-view` | `text` `largeText` |
| shows the held picture after a switch | `held/in-the-large-view` | `file` |
| shows a held picture before it has started | `held/without-script` | `drawn` `unseen` |
| gives the description of a held picture | `held/in-the-large-view` `held/marked-while-open` | `unseen` |
| opens only by a small button beside the picture | `press/one-picture-has-no-switch` | `open` `shown` |
| sets the pictures side by side only once it has started | `plain/without-script` | `arranged` |
| draws an empty picture for a held one | `held/held-back` `held/marked-but-sent` | `drawn` |
| offers a press on a held picture | `held/held-back` `held/marked-but-sent` | `controls` |
| shows a picture marked held back | `held/marked-but-sent` | `drawn` `controls` |
| opens the light file in dark | `theme/dark-file` | `file` |
| dims the pictures in dark | `theme/dark-file` | `filtered` |
| opens and enlarges with a movement | `motion/reduced` | `moves` |
| hides the page until it has drawn | `plain/without-script` | `words` `drawn` `text` |
| writes the words only by script | `plain/without-script` | `words` |

## Not graded

A passing run says nothing about what the table below marks as not graded. Also not graded: marks that are not
pictures or words, such as an arrow or a badge, and words added beside the part's rules.

## Rules and cases

Case names stand after `picture-pair/`.

| Rule | What it asks | Cases, or why it is not graded |
|---|---|---|
| BA-1 | one or two figures; words and files as written, in the order written; no second place for one picture | `look/two-side-by-side` `look/one-picture` `look/words-and-order-as-written` |
| BA-1 | figures are read again when they change | `loading/second-picture-comes-later` |
| BA-1 | `data-held-back` takes effect at once, also with the large view open | `held/marked-while-open` |
| BA-1 | another change made while the large view is open is read when it closes | Not graded: no case yet |
| BA-1 | three or more figures are left as written | Not graded: no case yet |
| BA-1 | the developer is warned (SHOULD) | Not graded: no case yet; no key of this suite reads a warning |
| BA-2 | without script the pictures, words and difference are readable | `plain/without-script` |
| BA-2 | a held image stays hidden without script | `held/without-script` |
| BA-3 | two equal columns side by side, also without script; nothing cropped, stretched or scrolling sideways; no word cut at 200% text | `look/two-side-by-side` `look/narrow-screen` `look/large-text` `look/different-sizes` `plain/without-script` |
| BA-3 | each word stands directly with its picture | Not graded: no case yet; the words are read in order, not by where they stand |
| BA-3 | widths other than 320 and 390 | Not graded: no case yet |
| BA-4 | the box has its proportions before the file arrives; a size that is no number above zero counts as not given | `loading/room-is-kept` `zoom/size-not-readable` |
| BA-4 | a size not written at all, or below zero | Not graded: no case yet |
| BA-5 | each shown picture is one keyboard control, named by its word and description, with a visible sign that it opens | `look/two-side-by-side` `look/one-picture` `press/names` `fail/one-cannot-load` |
| BA-5 | the image is not read beside its control; the size of the controls | Not graded: no case yet |
| BA-5 | the sign stands clear of the picture’s detail | Not graded: a matter for a person who looks |
| BA-6 | a modal that opens on the pressed picture, all of it in view, never drawn larger than it is | `press/opens-the-one-pressed` `press/small-picture-stays-small` `zoom/back-to-whole` `zoom/opens-whole-again` |
| BA-6 | word, description and difference; a switch with two named choices and the shown one marked; none with one picture; one view and one picture | `press/opens-the-one-pressed` `press/switch` `press/one-picture-has-no-switch` `held/in-the-large-view` `loading/second-picture-comes-later` `fail/switch-to-the-failed-one` |
| BA-6 | the name of the large view; the description once, not as text and words both; that it fills the screen | Not graded: no case yet |
| BA-6 | the description follows the choice in reading order and nothing else is announced | Not graded: no case yet |
| BA-6 | what a screen reader says, and whether the part’s own words mean the right thing | Not graded: a person with a screen reader judges it |
| BA-7 | the focus goes back to the pressed picture, also after a switch | `close/escape-back-to-the-pressed` `close/control` |
| BA-7 | a picture held back meanwhile: to the other control, else to the part, which is a named group and no `Tab` stop | `held/close-goes-to-the-other` `held/close-goes-to-the-part` |
| BA-7 | the same when the pressed picture fails to load or is taken away while the view is open | Not graded: no case yet; no step makes either happen |
| BA-7 | with two pictures the part that takes the focus is named by the difference | Not graded: no case yet |
| BA-8 | one control enlarges to twice the width and no less than its own, and back; the top first; moved by the platform’s scrolling; only the picture scrolls sideways; zoom not blocked | `zoom/enlarge` `zoom/back-to-whole` `zoom/tall-page` |
| BA-8 | a switch keeps the size and the place | `zoom/switch-keeps-size-and-place` |
| BA-9 | a picture that cannot load says so, keeps its word and has nothing to press; the other works; also before the start and after a switch | `fail/one-cannot-load` `fail/failed-before-the-part-started` `fail/the-other-still-opens` `fail/switch-to-the-failed-one` |
| BA-9 | a failed picture keeps its description on the page | Not graded: no case yet |
| BA-9 | a file that loads later takes the words away | Not graded: no case yet |
| BA-9 | a picture that has not arrived can be pressed | Not graded: no case yet |
| BA-10 | the held words and no picture, no alt, no copy of image or address, nothing to press, in the large view and without script too | `held/held-back` `held/marked-but-sent` `held/in-the-large-view` `held/marked-while-open` `held/without-script` |
| BA-10 | the browser does not fetch a held file that the page wrote by mistake | Not graded: the page’s HTML asks for it |
| BA-11 | the large view shows the file the page chose, and no filter or dimming | `theme/dark-file` `press/opens-the-one-pressed` |
| BA-12 | with reduced motion, opening, switching and enlarging move nothing over time | `motion/reduced` |
| BA-12 | closing moves nothing over time | Not graded: no case yet |
| BA-13 | the part leaves the text of the difference before the pictures | `look/two-side-by-side` |
| BA-13 | alt text, sizes, words that fit, one full file, no held address anywhere, dark files for both | Not graded: the page’s duty; a person checks it |

## Running them against an implementation

The implementation writes one binding: `render` writes the source for its tag and `observe` returns the values above.
A runner drives each case of the suite and judges it with `judgePicturePair` of `picture-pair.vectors.ts`, never by a word of the driver's own: a
case passes only when every key in `observeVia` is as expected (the web-only keys aside, where they are taken out),
and a run is green only when every case passed. The judge reads each key once and copies it before the next. A value that is no plain data (a function, a date, an object or a list of a class, a list with an empty place, one that holds itself, one that throws when it is read) is wrong, and so is one of more than 100,000 values or with more than 100 levels, and one whose objects have more than 100,000 keys of their own in all, those that are not enumerable and those named by a symbol included. An object that stands in several places under one key is read once. A JavaScript implementation imports `picturePairSuite` from
`@webeverything/conformance-vectors`. A runner with a simulated DOM cannot measure sizes or load files; grade these
cases in a real browser.
