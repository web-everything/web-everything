# Code View: how to grade an implementation

Suite: `code-view.vectors.ts`, rules CV-1 to CV-11 of the Code View page. A case asks only for what a reader or a page
can observe. It never asks for class names or a markup shape.

## Words

A **part** is one Code View. The **source** is the text that it shows. **Coloured** means that some of the source is
drawn in another colour than the rest of it. The **control** is the copy button. The **region** is the box in which
wide source scrolls.

## Steps

A step that acts on a part acts on the last one built, unless `at` gives its place in the order of building, from 0.

- `render`: build one part and wait until it is drawn. Several `render` steps build several parts on the same page, in
  order. `attributes` are its settings (`language`, `label`, `no-copy`). `code` is the `code` property. `content` is
  what stands in the tag: its `text`, as the text of a `code` element inside a `pre` element, with `class` on the `code`
  element where given; with `bare`, the text stands in the tag by itself. The text is written as text, so that `<` and
  `&` are characters of it. With `define: false` the part is not defined yet, so its script has not run.
  `noHighlighting` builds it where the platform cannot highlight. `clipboard` is `refuses` for a clipboard that rejects
  the write and `none` for a platform with no clipboard; else the clipboard works. It starts empty. `width` is the
  width of the space for the part, in CSS pixels. The page's language is `en`.
- `define`: define the part, and wait until it is drawn.
- `set`: the page sets the `code` property; then wait until the part is drawn. A part not yet defined draws nothing,
  so there is nothing to wait for.
- `change`: the page changes those settings; then wait until the part is drawn.
- `content`: the page changes the text of the content; then give the part up to one second to draw again, and read it
  as it stands. A part may rightly not draw again, so never wait longer for a redraw.
- `remove`: the page removes the part.
- `select`: the reader selects that text in the source.
- `focus`: move the keyboard focus there.
- `activate`: press the copy button, `with` `click`, `Enter` or `Space`; then wait until the part has said how it went.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`; for `noElement` it gets the list of tag names to look for. A key is read on the last part built,
except where its line says otherwise. The implementation tells the driver which words it uses to say that a copy
worked, that it failed, and that there is nothing to show; they may be any words. Prove the driver first: for each key,
one sample that breaks that key MUST fail.

| Key | The driver returns |
|---|---|
| `source` | the text that is seen as the source, character for character, with its line breaks and spaces; `null`: none |
| `selectedCopy` | what the reader gets who selects all of the shown source and copies it |
| `noElement` | the given tag names of which the part contains no element |
| `coloured` | whether the source is coloured |
| `sameColours` | whether the source of the last part is coloured, and each of its characters has the colour that the same character has in the first part |
| `sourceWhole` | whether assistive technology gets the source as one run of text, and no part of the source is an element that it or a selection notices |
| `colouredEach` | a list for the moment before the first `set`, `change` or `remove` step, and one after each of those steps: for each part then on the page, in order, whether it is coloured |
| `hasButton` | whether the part has a copy button |
| `buttonWords` | whether the copy button has words that are seen |
| `named` | whether the accessible name of the copy button is not empty |
| `clipboard` | the text on the clipboard at the end; `null`: nothing was written |
| `saidSeen` | `copied`, `failed` or `empty` when the seen text of the part says so in the implementation's words, else `null` |
| `saidToAt` | the same, for what assistive technology is told without the focus moving |
| `focused` | `control` when the focus is on the copy button, else `null` |
| `events` | one `{ ok, text }` from the detail of each `code-copy` that reached the document, in order, from the start of the case |
| `eventBubbles` | whether `code-copy` reaches a listener on the document |
| `atEvent` | what held while the first `code-copy` was being handled: `clipboard` |
| `scrolls` | whether the source is wider than its region and can be scrolled inside it |
| `pageScrolls` | whether the page scrolls sideways |
| `sourceStop` | whether the Tab key stops on the region of the source |
| `regionName` | the accessible name of that region |
| `regionNamed` | whether that name is not empty |

`source`, `coloured`, `sameColours`, `colouredEach`, `scrolls`, `pageScrolls` and `buttonWords` need a real browser or
a screen. The cases that expect colours need a language that the part knows (`html` and `js` here); a part or a platform
that colours nothing reports them as not run. **Web only:** `noElement`, `eventBubbles`, `pageScrolls`. On another
platform a driver maps `code`, the content and `code-copy` to the inputs and the event of its own part, and a
case with a key that it cannot read is reported as incomplete, with the name of each such key, and never as passed. A case with a `define` step or `define: false`
is for a platform where a part is defined after its content is there.

The reporting model in [`__tests__/code-view.fixture.ts`](./__tests__/code-view.fixture.ts) is exercised by
[`__tests__/code-view.vectors.test.ts`](./__tests__/code-view.vectors.test.ts): **reports a case as incomplete,
never passed, and names each missing observation** (also undefined and inherited observations), and **reports
readable failures alongside every unreadable key**. In this model a driver omits keys that it cannot read;
the report names all of them in `incomplete` and sets `passed` to false even if the driver supplies `passed: true`.
[`__tests__/incomplete-results.test.ts`](./__tests__/incomplete-results.test.ts) asks the same for every suite whose
harness contract says that such a case is never reported as passed. These tests
prove the reporting model; each implementation still has to prove its own driver.

## Faulty samples

Each sample MUST fail the keys of its line in the case of its line, and MUST pass every other case. The case names are
short for `code-view/block/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| reads the source as markup | `source-as-text` | `source` `noElement` |
| leaves out the indent of code | `source-as-text` | `source` |
| adds line numbers to what a selection takes | `select-all-and-copy` | `selectedCopy` |
| shows the content in place of code | `code-wins-over-content` | `source` |
| loses code set before it was defined | `code-set-before-defined` | `source` |
| keeps the indent of the page | `page-layout-of-content-left-out` | `source` |
| takes away the whole indent of each line | `page-layout-of-content-left-out` | `source` |
| reads the content once | `content-changed-later` | `source` |
| follows the content after code was set | `content-changed-after-code-set` | `source` |
| hides the source until the script has run | `readable-before-upgrade` | `source` |
| ignores the class on code | `language-from-the-class` | `sameColours` |
| takes the class over language | `language-wins-over-the-class` | `sameColours` |
| guesses a language for an unknown word | `unknown-language-is-plain` | `coloured` |
| shows nothing where it cannot highlight | `no-highlighting-is-plain` | `source` |
| makes an element for each part of the source | `no-elements-from-the-source` | `sourceWhole` |
| loses other colours when one is drawn again | `several-on-one-page` | `colouredEach` |
| loses other colours when one is removed | `several-on-one-page` | `colouredEach` |
| copies what is selected | `copy-button` | `clipboard` |
| copies without the last line break | `copy-button` | `clipboard` |
| draws a button with a mark only | `copy-button` | `buttonWords` |
| gives the button no name | `copy-button` | `named` |
| draws no button where it cannot highlight | `no-highlighting-is-plain` | `hasButton` |
| ignores no-copy | `no-copy` | `hasButton` |
| says the success to assistive technology only | `copied` | `saidSeen` |
| says the success to sight only | `copied` | `saidToAt` |
| moves the focus after a copy | `copied` | `focused` |
| says copied when the clipboard refuses | `copy-refused` | `saidSeen` `saidToAt` |
| says copied where there is no clipboard | `no-clipboard` | `saidSeen` `saidToAt` |
| drops the focus where there is no clipboard | `no-clipboard` | `focused` |
| sends the event before the attempt | `event-after-a-copy` | `atEvent` |
| sends an event that does not bubble after a copy | `event-after-a-copy` | `eventBubbles` |
| leaves the text out of the event after a copy | `event-after-a-copy` | `events` |
| says ok when the copy failed | `event-after-a-failure` | `events` |
| wraps long lines | `wide-source-scrolls` | `scrolls` |
| lets the page scroll sideways | `wide-source-scrolls` | `pageScrolls` |
| gives the region no stop | `wide-source-scrolls` | `sourceStop` |
| ignores label | `wide-source-scrolls` | `regionName` |
| gives the region no name without a label | `wide-source-without-a-label` | `regionNamed` |
| makes a stop of source that fits | `source-that-fits` | `sourceStop` |
| loses the focus when code is set | `code-set-later` | `focused` |
| keeps copying the first source | `copy-after-code-set-later` | `clipboard` |
| ignores a language set later | `language-set-later` | `coloured` `sameColours` |
| builds the button anew when language is set | `language-set-later` | `focused` |
| leaves a blank box for no source | `empty` | `saidSeen` |
| keeps the button with no source | `empty` | `hasButton` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input,
and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`codeViewSuite` from `@webeverything/conformance-vectors`. Keys, focus, the clipboard and what is seen need a real
browser; elsewhere report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| CV-1 | `source-as-text` `select-all-and-copy` | tab characters; very long sources |
| CV-2 | `code-wins-over-content` `code-set-before-defined` `page-layout-of-content-left-out` `content-changed-later` `content-changed-after-code-set` | an empty line between lines with words, when the shared indent is worked out; indents that mix tabs and spaces; loading a file, which is the page's work |
| CV-3 | `readable-before-upgrade` `language-from-the-class` `language-wins-over-the-class` | |
| CV-4 | `unknown-language-is-plain` `no-highlighting-is-plain` `no-elements-from-the-source` | whether colours carry a meaning that the text lacks: a person looks; the colouring where no language is given |
| CV-5 | `several-on-one-page` | a part added after another was changed |
| CV-6 | `copy-button` `no-copy` | what the words of the button say |
| CV-7 | `copied` `copy-refused` `no-clipboard` | what the words mean; how long they stay; a second press |
| CV-8 | `event-after-a-copy` `event-after-a-failure` | |
| CV-9 | `wide-source-scrolls` `wide-source-without-a-label` `source-that-fits` | scrolling with the keys; a width that changes later |
| CV-10 | `code-set-later` `copy-after-code-set-later` `language-set-later` | whether the same elements stay on the page; where the focus goes when the button goes |
| CV-11 | `empty` | content with only empty lines |
| PP-4, PP-5 | | the size of the button, and the contrast of text and highlight colours, light and dark |
| No rule yet | | line numbers, marked lines, line focus, the morph between two sources, a live editor, the choice of highlighter |
