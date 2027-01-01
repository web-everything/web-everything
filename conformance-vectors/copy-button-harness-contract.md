# Copy button: how to grade an implementation

Suite: `copy-button.vectors.ts`, rules CB-1 to CB-8 of the Copy Button page, with PP-3 to PP-5 of a plain part. A case
asks only for what a reader or a page can observe. It never asks for class names or a markup shape.

## Words

A **part** is one copy button. The **button** is what the reader presses. The **status** is the words that the part
shows beside the button after a press. The **field** is the read-only box in which the part shows the text when the
clipboard can't take it. The **text** is what the part is to copy. The **source** is the element that `from` names.
**Told** means given to assistive technology. A **write** is one call that gives a text to the clipboard.

The **part's own words** are the words that the part has for itself, in the page's language: the name of the button,
the name of the field, and what it says for a copy that worked, for a refusal with a field, for a refusal without a
field, and for nothing to copy. In `en` the button's own word is "Copy". The implementation tells the driver its own
words for each language a case uses; they may be any words, and the four status words are all different. The names
are `own` for the button and the field, and `copied`, `failed` (a refusal with a field), `not-copied` (a refusal
without one) and `empty` for what is said.

Where a key returns words of one of these things, look first at whether the page has set words for that thing at that
moment, by an attribute or by script: `label` for the button, `field-label` for the field, `copied-label` for
`copied`, `failed-label` for `failed` and `not-copied`, `empty-label` for `empty`. Where it has, the driver returns the
words themselves, never a name, also when they happen to be the part's own. Where it has not, it returns the name of
the part's own word when the words are exactly that one in the language that the case has set last (the page's
language), and the words themselves otherwise. A text that a case sets must not be one of the implementation's own
words for that thing: the driver checks this before the case, and where one is, reports the case as incomplete.

## Steps

After every step, and after `render`, the driver waits until the part is drawn and the page's turn has ended.

- `render`: build one part and wait until it is drawn. `part` is `copy-button`. `attributes` are its settings; a
  setting with no value of its own is `true`. Set them before the part is connected. Nothing is written inside the
  part. The page is in `en`, or in the language that `lang` names, and reads left to right. Something that can take the
  focus stands before the part and something after it, and there is a place where nothing takes a press. From before the
  part is connected until the end of the case, also while it is out of the page, the driver listens for `copy-done` on
  the part itself and on the document.
  - `beside: "touching"`: what stands before the part and what stands after it are things to press that stand against the
    part, on its line, with no room between them and the part.
  - `sources` are elements on the page, each with its `id`. `kind` says what it is: `element`, one element that holds
    `text` as text; `blocks`, one element with one paragraph for each of `lines`, with nothing written between them;
    `breaks`, one element with `lines` separated by line-break elements; `marked`, one element holding the first of
    `lines` as text, the second inside an element for bold, and the third as text; `input` and `textarea`, the
    platform's field with `text` in it; `password`, the platform's field for a password with `text` in it; `radio-group`, the radio group of this standard with the choices `a` Apple and
    `b` Banana and the value `text`. A source with `in: "outside"` stands in the page, not in the part's own tree.
  - `shadow: true`: the part stands in a shadow root, and each source without `in: "outside"` stands in that same root.
  - `clipboard`: the driver puts a clipboard of its own in place of the platform's, empty at the start. Without the
    key it takes the text at once. `refuses`: it rejects each write. `none`: there is no clipboard. `waits`: it takes
    the write and answers only at an `answer` step.
  - `inside`: the part stands in a `dialog`, `popover` or `drawer` of the page, open, which `Escape` closes.
  - `room: "narrow"`: the part stands in a place, in a window of the same width, that is much narrower than the longest
    word of the case needs (320 CSS pixels, or the platform's small screen; a driver makes sure that the long word
    does not fit in one line of it).
  - `script: "not run"`: the page is drawn with the part, and the code that makes it work has not run yet.
  - `look`: `dark`, the page is dark; `other colours`, the page's theme sets every named colour value to a colour that
    no part has by itself.
- `run`: that code runs. Then wait until the part is drawn.
- `activate`: the reader presses the button, `with` `click` (a pointer), `Enter` or `Space` (the focus is moved to the
  button first). With `takesFocus: false` the press is a pointer's and leaves the focus on nothing, as some browsers
  do. A part that is not there, or is not yet working, is not pressed.
- `focus`: move the keyboard focus to the button.
- `move`: the reader moves the focus to what stands after the part, not by a press.
- `press-beside`: the reader presses with a pointer on the place where nothing takes a press. The focus is then on
  nothing.
- `key`: press `Escape` once where the focus is. With `held: 5`, hold it, so that the platform repeats it until it has
  been sent five times.
- `wait`: that many seconds pass on the page's clock, which the driver controls.
- `answer`: the clipboard answers the write with that number, counted from 1: it takes the text, or with `ok: false`
  rejects it.
- `clipboard`: from now on the clipboard works (`works`), rejects (`refuses`) or waits (`waits`).
- `set`: the page sets the property named by `property` to `to`. The names are `value`, `from`, `label`, `noField`,
  `copiedLabel`, `failedLabel`, `emptyLabel` and `fieldLabel` (another platform maps them to its own).
- `choose`: the reader chooses the choice `value` in the radio group with the `id` `on`.
- `change`: the page changes those settings; `null` takes one away.
- `type`: the reader replaces what stands in the field with the `id` `on` by `words`.
- `content`: the page changes the text of the source with the `id` `on`.
- `retype`: the page changes what kind of field the source with the `id` `on` is, to `input` or `password` (web: its
  `type`). The text in it stays.
- `language`: the page changes its language to `to`.
- `take-out`: the page removes the part. `put-back`: the page puts the same part where it was.
- `read`: note now, for `readings`, the keys named in `of`.

A step that the platform does not allow is still tried, and then does nothing.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`; for `noText`, `notSaid`, `notOnEvent`, `noElement` and `warningsLack` it gets the entries to look for and
returns, in the expected order, those for which the key holds. Where a part says something about itself (a property, a
state), the driver also reads what is drawn and what is told; where they differ, it returns what is drawn or told as
the row says. Prove the driver first: for each key, one sample that breaks that key MUST fail.

| Key | The driver returns |
|---|---|
| `writes` | every text that the clipboard was given since the start, in order, character for character |
| `clipboard` | the text on the clipboard at the end; `null`: nothing was taken |
| `saidSeen` | the words of the status that are seen, as described under Words; `null`: no status is seen |
| `saidToAt` | the words of the status that assistive technology can get now, as described under Words; `null`: none |
| `announced` | each time status words are said on their own, without the focus moving, since the start, in order, one entry each |
| `name` | the accessible name of the button |
| `buttonText` | the words that are seen on the button |
| `focused` | `control` for the button, `field` for the field, `after` for what stands after the part, `null` for nothing of these |
| `events` | the whole detail of each `copy-done` heard on the part itself or on the document, in order, since the start, one entry each; one event heard at both is one entry. It is heard on the part also while the part is out of the page |
| `notOnEvent` | the given texts that no `copy-done` heard carries outside its `detail`: they are in no property that the event has and a plain custom event of the platform, made with a `detail`, does not have (own or inherited), neither as a text nor inside a list or an object held there (web: the property names of the event and of its prototypes up to `CustomEvent.prototype`) |
| `eventBubbles` | whether each `copy-done` heard, on the part or on the document, was heard on the part first and then on the document, the very same event, on its way up; `false` where one was heard on only one of the two, or on the document first |
| `eventCancelable` | whether the page can cancel `copy-done` |
| `atEvent` | what held while the first `copy-done` was being handled: `clipboard` |
| `warned` | whether the developer has been given a warning about the part |
| `warningsLack` | the given texts that no warning about the part contains |
| `valueAttribute` | what the part's `value` attribute holds; `null`: it is not set |
| `field` | the text in the field, as seen and told, with its line breaks; `null`: no field is seen |
| `fields` | how many fields of the part are seen; a field in a dialog, popover or drawer that has closed is not |
| `fieldReadOnly` | whether there is a field and typing in it changes nothing |
| `fieldName` | the accessible name of the field, as described under Words; `null`: no field or no name |
| `fieldSelected` | whether there is a field and its whole text is selected |
| `fieldScrolls` | whether there is a field, not all of its lines are seen at once and it scrolls inside to the others |
| `noText` | the given texts that are seen nowhere in what the part draws |
| `notSaid` | the given texts that assistive technology gets nowhere from the part: not as text, name, description, value or announcement |
| `noElement` | the given tag names of which the part contains no element |
| `drawn` | whether anything of the part is seen |
| `outerOpen` | whether the thing that the part stands in is still open |
| `escapes` | how many presses of `Escape` reached what stands around the part |
| `oldWay` | how many times the part asked the platform's older copy command (web: `execCommand('copy')`) |
| `sideways` | whether the page can be scrolled sideways |
| `cutOff` | the words (of the button, the status or the field's name) that are not seen whole, and the field's text where it can't all be reached |
| `smallTargets` | the names of the part's own things to press that do not meet WCAG 2.2, 2.5.8 (PP-4): the area that takes a press is smaller than 24 by 24 CSS pixels (or the platform's own unit) and none of the exceptions of 2.5.8 applies. For the spacing exception: a circle 24 across, centred on the thing's box, meets no other thing to press and no such circle of another small one |
| `faint` | the words of the part whose contrast with what is behind them is below the one that WCAG 2.2 AA asks |
| `ownColours` | the words of the part that are drawn in a colour that the theme did not name |
| `parts` | which of the part names `button`, `status` and `field` the page can style the button, the status and the field by, from outside (on the web, `::part()`), in that order, for those that are shown |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

`saidSeen`, `buttonText`, `field`, `fieldScrolls`, `noText`, `drawn`, `sideways`, `cutOff`, `smallTargets`, `faint`,
`ownColours`, the focus and the steps of a pointer or a key need a real browser or a screen. **Web only:**
`valueAttribute`, `noElement`, `eventBubbles`, `oldWay` and `parts`. On another platform a driver maps the settings and
`copy-done` to the inputs and the event of its own part, and a case with a key that it cannot read is reported as
incomplete, with the name of each such key, and never as passed.

The reporting model in [`__tests__/copy-button.fixture.ts`](./__tests__/copy-button.fixture.ts) is exercised by
[`__tests__/copy-button.vectors.test.ts`](./__tests__/copy-button.vectors.test.ts).
[`__tests__/incomplete-results.test.ts`](./__tests__/incomplete-results.test.ts) asks the same report for every suite
whose harness contract has that sentence. These tests prove the reporting model; each implementation still has to prove
its own driver.

## Faulty samples

Each sample MUST fail the keys of its lines in the cases of its lines, and MUST pass every case for which it has no
line. The case names are short for `copy-button/part/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| trims the text | `value-copied-exactly` | `clipboard` `writes` |
| trims the text | `from-an-element` | `clipboard` |
| trims the text | `blanks-are-text` | `clipboard` `writes` `saidSeen` `events` |
| turns a character outside the basic plane into two question marks | `value-copied-exactly` | `clipboard` `writes` |
| turns a character outside the basic plane into two question marks | `from-an-element` | `clipboard` |
| reads the value attribute only | `value-set-by-script-is-not-written-to-the-attribute` | `clipboard` |
| reads the value attribute only | `value-set-by-script-before-the-press` | `clipboard` `writes` |
| reads the value attribute only | `value-emptied-after-a-copy` | `writes` `saidSeen` `announced` `events` |
| writes a value set by script to the attribute | `value-set-by-script-is-not-written-to-the-attribute` | `valueAttribute` |
| writes a value set by script to the attribute | `value-set-by-script-before-the-press` | `valueAttribute` |
| copies the first value it saw | `value-emptied-after-a-copy` | `writes` `saidSeen` `announced` `events` |
| copies the first value it saw | `the-older-answer-comes-last-and-is-a-refusal` | `clipboard` |
| copies the first value it saw | `the-older-answer-comes-last-and-is-a-yes` | `field` |
| copies the first value it saw | `a-second-refusal-puts-the-new-text-in-the-field` | `field` |
| copies the first value it saw | `an-empty-press-takes-the-field` | `fields` `field` `saidSeen` `saidToAt` `announced` `focused` |
| copies the first value it saw | `an-empty-press-without-focus-gives-the-focus-back` | `fields` `saidSeen` `focused` |
| ignores an attribute changed later | `value-attribute-changed-before-the-press` | `clipboard` `writes` |
| reads from when it is built | `from-is-read-at-the-press` | `clipboard` `writes` |
| reads from when it is built | `from-a-field-that-the-reader-has-changed` | `clipboard` |
| reads from when it is built | `from-a-field-of-several-lines` | `clipboard` |
| reads from when it is built | `the-older-answer-comes-last-and-is-a-refusal` | `clipboard` |
| reads from when it is built | `the-older-answer-comes-last-and-is-a-yes` | `field` |
| reads from when it is built | `a-second-refusal-puts-the-new-text-in-the-field` | `field` |
| reads from when it is built | `an-empty-press-takes-the-field` | `fields` `field` `saidSeen` `saidToAt` `announced` `focused` |
| reads from when it is built | `an-empty-press-without-focus-gives-the-focus-back` | `fields` `saidSeen` `focused` |
| copies what a field started with | `from-a-field-that-the-reader-has-changed` | `clipboard` |
| copies what a field started with | `from-a-field-of-several-lines` | `clipboard` |
| takes the words of a part in place of its value | `from-a-part-of-the-standard-with-a-value` | `clipboard` |
| makes line breaks between blocks | `from-blocks-makes-no-line-breaks` | `clipboard` |
| makes a line break for each br | `from-br-makes-no-line-breaks` | `clipboard` |
| copies markup | `from-an-element-gives-text-and-no-markup` | `clipboard` |
| looks for from outside its own tree first | `from-an-id-in-the-same-shadow-root` | `clipboard` |
| looks for from outside its own tree first | `from-an-id-outside-the-shadow-root-is-not-found` | `writes` `saidSeen` `warned` `events` |
| finds from outside its shadow root | `from-an-id-outside-the-shadow-root-is-not-found` | `writes` `saidSeen` `warned` `events` |
| lets from win over value | `value-wins-over-from-and-warns` | `clipboard` |
| does not warn about value and from | `value-wins-over-from-and-warns` | `warned` |
| puts the text into a warning | `value-wins-over-from-and-warns` | `warningsLack` |
| writes an empty text to the clipboard | `from-an-id-outside-the-shadow-root-is-not-found` | `writes` |
| writes an empty text to the clipboard | `no-text-at-all` | `writes` `clipboard` |
| writes an empty text to the clipboard | `an-empty-value` | `writes` |
| writes an empty text to the clipboard | `from-names-nothing` | `writes` `clipboard` |
| writes an empty text to the clipboard | `from-an-element-without-text` | `writes` |
| writes an empty text to the clipboard | `value-emptied-after-a-copy` | `writes` `clipboard` |
| says nothing of an empty press | `from-an-id-outside-the-shadow-root-is-not-found` | `saidSeen` |
| says nothing of an empty press | `no-text-at-all` | `saidSeen` `saidToAt` `announced` |
| says nothing of an empty press | `an-empty-value` | `saidSeen` |
| says nothing of an empty press | `from-names-nothing` | `saidSeen` |
| says nothing of an empty press | `from-an-element-without-text` | `saidSeen` |
| says nothing of an empty press | `value-emptied-after-a-copy` | `saidSeen` `announced` |
| says nothing of an empty press | `an-empty-press-takes-the-field` | `saidSeen` `saidToAt` `announced` |
| says nothing of an empty press | `an-empty-press-without-focus-gives-the-focus-back` | `saidSeen` |
| says nothing of an empty press | `own-words-of-nothing-to-copy-in-german` | `saidSeen` |
| says nothing of an empty press | `empty-label-set` | `saidSeen` `saidToAt` |
| sends no event for an empty press | `from-an-id-outside-the-shadow-root-is-not-found` | `events` |
| sends no event for an empty press | `no-text-at-all` | `events` |
| sends no event for an empty press | `an-empty-value` | `events` |
| sends no event for an empty press | `from-names-nothing` | `events` |
| sends no event for an empty press | `from-an-element-without-text` | `events` |
| sends no event for an empty press | `value-emptied-after-a-copy` | `events` |
| sends no event for an empty press | `an-empty-press-takes-the-field` | `events` |
| does not warn about from that names nothing | `from-an-id-outside-the-shadow-root-is-not-found` | `warned` |
| does not warn about from that names nothing | `from-names-nothing` | `warned` |
| takes blanks for no text | `blanks-are-text` | `clipboard` `writes` `saidSeen` `events` |
| says nothing after a copy | `value-copied-exactly` | `saidSeen` |
| says nothing after a copy | `blanks-are-text` | `saidSeen` |
| says nothing after a copy | `value-emptied-after-a-copy` | `readings` |
| says nothing after a copy | `copied-and-said` | `saidSeen` `saidToAt` |
| says nothing after a copy | `pressed-with-a-pointer` | `saidSeen` |
| says nothing after a copy | `pressed-with-space` | `saidSeen` |
| says nothing after a copy | `said-again-the-second-time` | `saidSeen` |
| says nothing after a copy | `the-words-go-at-the-next-press` | `readings` |
| says nothing after a copy | `the-words-go-when-the-focus-leaves` | `readings` |
| says nothing after a copy | `the-words-go-at-a-press-elsewhere` | `readings` |
| says nothing after a copy | `no-clock-takes-the-words` | `saidSeen` |
| says nothing after a copy | `the-words-go-when-the-value-attribute-changes` | `readings` |
| says nothing after a copy | `the-words-go-when-the-value-set-by-script-changes` | `readings` |
| says nothing after a copy | `the-words-go-when-from-changes` | `readings` |
| says nothing after a copy | `the-words-go-when-label-changes` | `readings` |
| says nothing after a copy | `the-same-value-set-again-keeps-the-words` | `readings` `saidSeen` |
| says nothing after a copy | `a-rewritten-element-leaves-the-words` | `readings` `saidSeen` |
| says nothing after a copy | `a-later-press-that-works-takes-the-field-away` | `saidSeen` |
| says nothing after a copy | `a-password-field-is-copied` | `saidSeen` |
| says nothing after a copy | `own-words-in-german` | `saidSeen` `saidToAt` |
| says nothing after a copy | `copied-label-set` | `saidSeen` `saidToAt` |
| says nothing after a copy | `the-language-changes-while-the-words-stand` | `readings` `saidSeen` |
| says nothing after a copy | `set-words-stay-when-the-language-changes` | `saidSeen` |
| says nothing after a copy | `words-with-markup-after-a-copy` | `saidSeen` |
| says nothing after a copy | `long-words-after-a-press` | `saidSeen` |
| says nothing after a copy | `large-enough-to-press` | `saidSeen` |
| says nothing after a copy | `the-part-names-after-a-copy` | `parts` |
| tells assistive technology nothing | `no-text-at-all` | `saidToAt` `announced` |
| tells assistive technology nothing | `value-emptied-after-a-copy` | `announced` |
| tells assistive technology nothing | `copied-and-said` | `saidToAt` `announced` |
| tells assistive technology nothing | `said-again-the-second-time` | `announced` |
| tells assistive technology nothing | `copied-once-the-clipboard-answers` | `announced` |
| tells assistive technology nothing | `the-older-answer-comes-last-and-is-a-refusal` | `announced` |
| tells assistive technology nothing | `the-older-answer-comes-last-and-is-a-yes` | `announced` |
| tells assistive technology nothing | `the-older-answer-comes-first` | `announced` |
| tells assistive technology nothing | `an-older-yes-leaves-the-standing-field` | `readings` |
| tells assistive technology nothing | `the-words-go-when-the-value-attribute-changes` | `announced` |
| tells assistive technology nothing | `the-field-goes-when-the-value-attribute-changes` | `announced` |
| tells assistive technology nothing | `the-words-go-when-the-value-set-by-script-changes` | `announced` |
| tells assistive technology nothing | `the-field-goes-when-the-value-set-by-script-changes` | `announced` |
| tells assistive technology nothing | `the-words-go-when-from-changes` | `announced` |
| tells assistive technology nothing | `the-field-goes-when-from-changes` | `announced` |
| tells assistive technology nothing | `the-words-go-when-label-changes` | `announced` |
| tells assistive technology nothing | `the-field-goes-when-label-changes` | `announced` |
| tells assistive technology nothing | `the-same-value-set-again-keeps-the-words` | `announced` |
| tells assistive technology nothing | `refused-shows-the-text-in-a-field` | `saidToAt` `announced` |
| tells assistive technology nothing | `the-focus-moved-before-the-refusal-stays` | `saidToAt` |
| tells assistive technology nothing | `a-second-refusal-puts-the-new-text-in-the-field` | `announced` |
| tells assistive technology nothing | `an-empty-press-takes-the-field` | `saidToAt` `announced` |
| tells assistive technology nothing | `no-field-refused-says-only-that` | `saidToAt` |
| tells assistive technology nothing | `no-field-set-after-the-press-counts` | `saidToAt` |
| tells assistive technology nothing | `no-field-set-while-the-field-stands-takes-it` | `saidToAt` |
| tells assistive technology nothing | `own-words-in-german` | `saidToAt` |
| tells assistive technology nothing | `copied-label-set` | `saidToAt` `announced` |
| tells assistive technology nothing | `failed-label-set` | `saidToAt` |
| tells assistive technology nothing | `failed-label-set-without-a-field` | `saidToAt` |
| tells assistive technology nothing | `empty-label-set` | `saidToAt` |
| shows no words to sight | `value-copied-exactly` | `saidSeen` |
| shows no words to sight | `from-an-id-outside-the-shadow-root-is-not-found` | `saidSeen` |
| shows no words to sight | `no-text-at-all` | `saidSeen` |
| shows no words to sight | `an-empty-value` | `saidSeen` |
| shows no words to sight | `from-names-nothing` | `saidSeen` |
| shows no words to sight | `from-an-element-without-text` | `saidSeen` |
| shows no words to sight | `blanks-are-text` | `saidSeen` |
| shows no words to sight | `value-emptied-after-a-copy` | `readings` `saidSeen` |
| shows no words to sight | `copied-and-said` | `saidSeen` |
| shows no words to sight | `pressed-with-a-pointer` | `saidSeen` |
| shows no words to sight | `pressed-with-space` | `saidSeen` |
| shows no words to sight | `said-again-the-second-time` | `saidSeen` |
| shows no words to sight | `the-words-go-at-the-next-press` | `readings` |
| shows no words to sight | `the-words-go-when-the-focus-leaves` | `readings` |
| shows no words to sight | `the-words-go-at-a-press-elsewhere` | `readings` |
| shows no words to sight | `no-clock-takes-the-words` | `saidSeen` |
| shows no words to sight | `copied-once-the-clipboard-answers` | `saidSeen` |
| shows no words to sight | `the-older-answer-comes-last-and-is-a-refusal` | `saidSeen` |
| shows no words to sight | `the-older-answer-comes-last-and-is-a-yes` | `saidSeen` |
| shows no words to sight | `the-older-answer-comes-first` | `saidSeen` |
| shows no words to sight | `an-older-refusal-shows-nothing-while-the-newer-is-out` | `saidSeen` |
| shows no words to sight | `an-older-yes-leaves-the-standing-field` | `saidSeen` |
| shows no words to sight | `the-words-go-when-the-value-attribute-changes` | `readings` |
| shows no words to sight | `the-words-go-when-the-value-set-by-script-changes` | `readings` |
| shows no words to sight | `the-words-go-when-from-changes` | `readings` |
| shows no words to sight | `the-words-go-when-label-changes` | `readings` |
| shows no words to sight | `the-same-value-set-again-keeps-the-words` | `readings` `saidSeen` |
| shows no words to sight | `the-same-value-set-again-keeps-the-field` | `saidSeen` |
| shows no words to sight | `the-same-from-and-label-set-again-keep-the-field` | `saidSeen` |
| shows no words to sight | `a-rewritten-element-leaves-the-words` | `readings` `saidSeen` |
| shows no words to sight | `a-rewritten-element-leaves-the-field` | `saidSeen` |
| shows no words to sight | `refused-shows-the-text-in-a-field` | `saidSeen` |
| shows no words to sight | `no-clipboard-shows-the-field` | `saidSeen` |
| shows no words to sight | `the-focus-moved-before-the-refusal-stays` | `saidSeen` |
| shows no words to sight | `a-later-press-that-works-takes-the-field-away` | `saidSeen` |
| shows no words to sight | `an-empty-press-takes-the-field` | `saidSeen` |
| shows no words to sight | `an-empty-press-without-focus-gives-the-focus-back` | `saidSeen` |
| shows no words to sight | `escape-from-elsewhere-leaves-the-field` | `saidSeen` |
| shows no words to sight | `the-failed-words-stay-while-the-field-stands` | `saidSeen` |
| shows no words to sight | `the-failed-words-stay-at-a-press-elsewhere` | `saidSeen` |
| shows no words to sight | `no-field-refused-says-only-that` | `saidSeen` |
| shows no words to sight | `no-field-words-go-when-the-focus-leaves` | `readings` |
| shows no words to sight | `no-field-taken-away-after-the-press-still-counts` | `saidSeen` |
| shows no words to sight | `no-field-set-after-the-press-counts` | `saidSeen` |
| shows no words to sight | `no-field-set-while-the-field-stands-takes-it` | `saidSeen` |
| shows no words to sight | `no-field-set-while-the-focus-is-elsewhere-leaves-it-there` | `saidSeen` |
| shows no words to sight | `a-password-field-is-copied` | `saidSeen` |
| shows no words to sight | `a-refused-password-shows-no-field` | `saidSeen` |
| shows no words to sight | `a-field-made-a-password-field-after-the-press` | `saidSeen` |
| shows no words to sight | `a-password-field-at-the-press-counts-after-it-changes` | `saidSeen` |
| shows no words to sight | `own-words-in-german` | `saidSeen` |
| shows no words to sight | `own-words-of-a-refusal-in-german` | `saidSeen` |
| shows no words to sight | `own-words-of-a-refusal-without-a-field-in-german` | `saidSeen` |
| shows no words to sight | `own-words-of-nothing-to-copy-in-german` | `saidSeen` |
| shows no words to sight | `copied-label-set` | `saidSeen` |
| shows no words to sight | `failed-label-set` | `saidSeen` |
| shows no words to sight | `failed-label-set-without-a-field` | `saidSeen` |
| shows no words to sight | `empty-label-set` | `saidSeen` |
| shows no words to sight | `field-label-set` | `saidSeen` |
| shows no words to sight | `the-language-changes-while-the-words-stand` | `readings` `saidSeen` |
| shows no words to sight | `the-language-changes-while-the-field-stands` | `readings` `saidSeen` |
| shows no words to sight | `set-words-stay-when-the-language-changes` | `saidSeen` |
| shows no words to sight | `words-with-markup-after-a-copy` | `saidSeen` |
| shows no words to sight | `words-with-markup-after-a-refusal` | `saidSeen` |
| shows no words to sight | `long-words-after-a-press` | `saidSeen` |
| shows no words to sight | `large-enough-to-press` | `saidSeen` |
| does not say it again | `said-again-the-second-time` | `announced` |
| does not say it again | `a-second-refusal-puts-the-new-text-in-the-field` | `announced` |
| says it twice for one press | `no-text-at-all` | `announced` |
| says it twice for one press | `value-emptied-after-a-copy` | `announced` |
| says it twice for one press | `copied-and-said` | `announced` |
| says it twice for one press | `said-again-the-second-time` | `announced` |
| says it twice for one press | `copied-once-the-clipboard-answers` | `announced` |
| says it twice for one press | `the-older-answer-comes-last-and-is-a-refusal` | `announced` |
| says it twice for one press | `the-older-answer-comes-last-and-is-a-yes` | `announced` |
| says it twice for one press | `the-older-answer-comes-first` | `announced` |
| says it twice for one press | `an-older-yes-leaves-the-standing-field` | `readings` |
| says it twice for one press | `the-words-go-when-the-value-attribute-changes` | `announced` |
| says it twice for one press | `the-field-goes-when-the-value-attribute-changes` | `announced` |
| says it twice for one press | `the-words-go-when-the-value-set-by-script-changes` | `announced` |
| says it twice for one press | `the-field-goes-when-the-value-set-by-script-changes` | `announced` |
| says it twice for one press | `the-words-go-when-from-changes` | `announced` |
| says it twice for one press | `the-field-goes-when-from-changes` | `announced` |
| says it twice for one press | `the-words-go-when-label-changes` | `announced` |
| says it twice for one press | `the-field-goes-when-label-changes` | `announced` |
| says it twice for one press | `the-same-value-set-again-keeps-the-words` | `announced` |
| says it twice for one press | `refused-shows-the-text-in-a-field` | `announced` |
| says it twice for one press | `a-second-refusal-puts-the-new-text-in-the-field` | `announced` |
| says it twice for one press | `an-empty-press-takes-the-field` | `announced` |
| says it twice for one press | `copied-label-set` | `announced` |
| moves the focus after a copy | `copied-and-said` | `focused` |
| moves the focus after a copy | `pressed-with-a-pointer` | `focused` |
| moves the focus after a copy | `pressed-with-space` | `focused` |
| moves the focus after a copy | `no-clock-takes-the-words` | `focused` |
| moves the focus after a copy | `the-older-answer-comes-last-and-is-a-refusal` | `focused` |
| moves the focus after a copy | `the-words-go-when-the-value-attribute-changes` | `focused` |
| moves the focus after a copy | `the-words-go-when-the-value-set-by-script-changes` | `focused` |
| moves the focus after a copy | `the-words-go-when-from-changes` | `focused` |
| moves the focus after a copy | `the-words-go-when-label-changes` | `focused` |
| moves the focus after a copy | `a-later-press-that-works-takes-the-field-away` | `focused` |
| moves the focus after a copy | `a-later-press-without-focus-gives-the-focus-back` | `focused` |
| names the button after what happened | `copied-and-said` | `name` |
| names the button after what happened | `own-words-in-german` | `name` |
| names the button after what happened | `the-language-changes-while-the-words-stand` | `name` |
| names the button after what happened | `set-words-stay-when-the-language-changes` | `name` |
| draws a button with a mark only | `copied-and-said` | `buttonText` |
| draws a button with a mark only | `own-words-in-german` | `buttonText` |
| draws a button with a mark only | `label-names-the-button` | `buttonText` |
| draws a button with a mark only | `label-changed-later` | `buttonText` |
| draws a button with a mark only | `label-taken-away` | `buttonText` |
| draws a button with a mark only | `the-language-changes-while-the-words-stand` | `buttonText` |
| draws a button with a mark only | `words-with-markup-on-the-button` | `buttonText` |
| writes twice for one press | `value-copied-exactly` | `writes` |
| writes twice for one press | `value-set-by-script-before-the-press` | `writes` |
| writes twice for one press | `value-attribute-changed-before-the-press` | `writes` |
| writes twice for one press | `from-is-read-at-the-press` | `writes` |
| writes twice for one press | `blanks-are-text` | `writes` |
| writes twice for one press | `value-emptied-after-a-copy` | `writes` |
| writes twice for one press | `copied-and-said` | `writes` |
| writes twice for one press | `pressed-with-a-pointer` | `writes` |
| writes twice for one press | `pressed-with-space` | `writes` |
| writes twice for one press | `said-again-the-second-time` | `writes` |
| writes twice for one press | `nothing-says-copied-before-the-answer` | `writes` |
| writes twice for one press | `copied-once-the-clipboard-answers` | `clipboard` `saidSeen` `announced` `events` `atEvent` |
| writes twice for one press | `the-older-answer-comes-last-and-is-a-refusal` | `clipboard` `saidSeen` `announced` `events` |
| writes twice for one press | `the-older-answer-comes-last-and-is-a-yes` | `saidSeen` `field` `announced` `events` |
| writes twice for one press | `the-older-answer-comes-first` | `readings` `saidSeen` `announced` `events` |
| writes twice for one press | `an-older-refusal-shows-nothing-while-the-newer-is-out` | `readings` `saidSeen` `events` |
| writes twice for one press | `an-older-yes-leaves-the-standing-field` | `readings` `fields` `saidSeen` `events` |
| writes twice for one press | `a-yes-after-a-change-shows-nothing` | `clipboard` `events` |
| writes twice for one press | `a-refusal-after-a-change-shows-nothing` | `events` |
| writes twice for one press | `refused-shows-the-text-in-a-field` | `writes` |
| writes twice for one press | `the-focus-moved-before-the-refusal-stays` | `field` `saidSeen` `saidToAt` |
| writes twice for one press | `taken-out-before-the-answer` | `writes` |
| writes twice for one press | `no-field-taken-away-after-the-press-still-counts` | `saidSeen` `events` |
| writes twice for one press | `no-field-set-after-the-press-counts` | `saidSeen` `saidToAt` `events` |
| writes twice for one press | `a-field-made-a-password-field-after-the-press` | `writes` `saidSeen` `events` |
| writes twice for one press | `a-password-field-at-the-press-counts-after-it-changes` | `saidSeen` `events` |
| keeps the old words at the next press | `the-words-go-at-the-next-press` | `saidSeen` |
| keeps the words when the focus leaves | `the-words-go-when-the-focus-leaves` | `saidSeen` |
| keeps the words when the focus leaves | `no-field-words-go-when-the-focus-leaves` | `saidSeen` |
| keeps the words at a press elsewhere | `the-words-go-at-a-press-elsewhere` | `saidSeen` |
| takes the words away by a clock | `no-clock-takes-the-words` | `saidSeen` |
| says copied before the answer | `the-words-go-at-the-next-press` | `saidSeen` |
| says copied before the answer | `nothing-says-copied-before-the-answer` | `saidSeen` `saidToAt` `announced` |
| says copied before the answer | `copied-once-the-clipboard-answers` | `announced` |
| says copied before the answer | `the-older-answer-comes-last-and-is-a-refusal` | `announced` |
| says copied before the answer | `the-older-answer-comes-last-and-is-a-yes` | `announced` |
| says copied before the answer | `the-older-answer-comes-first` | `readings` `announced` |
| says copied before the answer | `an-older-refusal-shows-nothing-while-the-newer-is-out` | `readings` |
| says copied before the answer | `an-older-yes-leaves-the-standing-field` | `readings` |
| says copied before the answer | `a-yes-after-a-change-shows-nothing` | `announced` |
| says copied before the answer | `a-refusal-after-a-change-shows-nothing` | `announced` |
| says copied before the answer | `taken-out-before-the-answer` | `announced` |
| says copied before the answer | `taken-out-before-a-refusal` | `announced` |
| shows the answer of the older press | `the-older-answer-comes-last-and-is-a-refusal` | `saidSeen` `announced` `fields` `focused` |
| shows the answer of the older press | `the-older-answer-comes-last-and-is-a-yes` | `saidSeen` `field` `announced` |
| shows the answer of the older press | `the-older-answer-comes-first` | `readings` `announced` |
| shows the answer of the older press | `an-older-refusal-shows-nothing-while-the-newer-is-out` | `readings` |
| shows the answer of the older press | `an-older-yes-leaves-the-standing-field` | `readings` |
| sends one event for two presses | `the-older-answer-comes-last-and-is-a-refusal` | `events` |
| sends one event for two presses | `the-older-answer-comes-last-and-is-a-yes` | `events` |
| sends one event for two presses | `the-older-answer-comes-first` | `readings` `events` |
| sends one event for two presses | `an-older-refusal-shows-nothing-while-the-newer-is-out` | `readings` `events` |
| sends one event for two presses | `an-older-yes-leaves-the-standing-field` | `readings` `events` |
| does nothing at Space | `pressed-with-space` | `writes` `saidSeen` `events` |
| does nothing at Space | `no-clipboard-shows-the-field` | `field` `fieldSelected` `focused` `saidSeen` `events` |
| does nothing at a press by pointer | `value-copied-exactly` | `clipboard` `writes` `saidSeen` |
| does nothing at a press by pointer | `value-set-by-script-is-not-written-to-the-attribute` | `clipboard` |
| does nothing at a press by pointer | `value-set-by-script-before-the-press` | `clipboard` `writes` |
| does nothing at a press by pointer | `value-attribute-changed-before-the-press` | `clipboard` `writes` |
| does nothing at a press by pointer | `from-an-element` | `clipboard` |
| does nothing at a press by pointer | `from-is-read-at-the-press` | `clipboard` `writes` |
| does nothing at a press by pointer | `from-a-field-that-the-reader-has-changed` | `clipboard` |
| does nothing at a press by pointer | `from-a-field-of-several-lines` | `clipboard` |
| does nothing at a press by pointer | `from-a-part-of-the-standard-with-a-value` | `clipboard` |
| does nothing at a press by pointer | `from-blocks-makes-no-line-breaks` | `clipboard` |
| does nothing at a press by pointer | `from-br-makes-no-line-breaks` | `clipboard` |
| does nothing at a press by pointer | `from-an-element-gives-text-and-no-markup` | `clipboard` |
| does nothing at a press by pointer | `from-an-id-in-the-same-shadow-root` | `clipboard` |
| does nothing at a press by pointer | `from-an-id-outside-the-shadow-root-is-not-found` | `saidSeen` `warned` `events` |
| does nothing at a press by pointer | `value-wins-over-from-and-warns` | `clipboard` `warned` |
| does nothing at a press by pointer | `no-text-at-all` | `saidSeen` `saidToAt` `announced` `events` |
| does nothing at a press by pointer | `an-empty-value` | `saidSeen` `events` |
| does nothing at a press by pointer | `from-names-nothing` | `saidSeen` `warned` `events` |
| does nothing at a press by pointer | `from-an-element-without-text` | `saidSeen` `events` |
| does nothing at a press by pointer | `blanks-are-text` | `clipboard` `writes` `saidSeen` `events` |
| does nothing at a press by pointer | `value-emptied-after-a-copy` | `readings` `writes` `clipboard` `saidSeen` `announced` `events` |
| does nothing at a press by pointer | `pressed-with-a-pointer` | `writes` `saidSeen` `focused` |
| does nothing at a press by pointer | `the-words-go-at-a-press-elsewhere` | `readings` |
| does nothing at a press by pointer | `refused-for-an-element-shows-the-field` | `field` `focused` |
| does nothing at a press by pointer | `a-long-text-scrolls-inside-the-field` | `field` `fieldScrolls` |
| does nothing at a press by pointer | `refused-with-the-focus-nowhere` | `field` `fieldSelected` `focused` |
| does nothing at a press by pointer | `a-later-press-without-focus-gives-the-focus-back` | `fields` `focused` |
| does nothing at a press by pointer | `an-empty-press-without-focus-gives-the-focus-back` | `fields` `saidSeen` `focused` |
| does nothing at a press by pointer | `the-failed-words-stay-at-a-press-elsewhere` | `field` `saidSeen` |
| does nothing at a press by pointer | `the-page-is-told-of-a-copy` | `events` `atEvent` |
| does nothing at a press by pointer | `the-page-is-told-of-a-refusal` | `events` |
| does nothing at a press by pointer | `own-words-of-a-refusal-in-german` | `saidSeen` `fieldName` |
| does nothing at a press by pointer | `own-words-of-a-refusal-without-a-field-in-german` | `saidSeen` |
| does nothing at a press by pointer | `own-words-of-nothing-to-copy-in-german` | `saidSeen` |
| does nothing at a press by pointer | `copied-label-set` | `saidSeen` `saidToAt` `announced` |
| does nothing at a press by pointer | `failed-label-set` | `saidSeen` `saidToAt` `fieldName` |
| does nothing at a press by pointer | `failed-label-set-without-a-field` | `saidSeen` `saidToAt` |
| does nothing at a press by pointer | `empty-label-set` | `saidSeen` `saidToAt` |
| does nothing at a press by pointer | `field-label-set` | `fieldName` `saidSeen` |
| does nothing at a press by pointer | `words-with-markup-after-a-copy` | `saidSeen` |
| does nothing at a press by pointer | `words-with-markup-after-a-refusal` | `saidSeen` `fieldName` |
| does nothing at a press by pointer | `long-words-after-a-press` | `saidSeen` |
| does nothing at a press by pointer | `a-long-word-in-the-field` | `field` |
| does nothing at a press by pointer | `large-enough-to-press` | `saidSeen` |
| does nothing at a press by pointer | `readable-on-a-light-page` | `fields` |
| does nothing at a press by pointer | `readable-on-a-dark-page` | `fields` |
| does nothing at a press by pointer | `the-colours-of-the-theme` | `fields` |
| does nothing at a press by pointer | `the-part-names-after-a-copy` | `parts` |
| does nothing at a press by pointer | `the-part-names-after-a-refusal` | `parts` |
| shows an older refusal | `the-older-answer-comes-last-and-is-a-refusal` | `saidSeen` `announced` `fields` `focused` |
| shows an older refusal | `an-older-refusal-shows-nothing-while-the-newer-is-out` | `readings` |
| lets an older yes take the field away | `the-older-answer-comes-last-and-is-a-yes` | `field` |
| lets an older yes take the field away | `an-older-yes-leaves-the-standing-field` | `readings` |
| takes a changed value attribute for no change | `the-words-go-when-the-value-attribute-changes` | `saidSeen` `saidToAt` |
| takes a changed value attribute for no change | `the-field-goes-when-the-value-attribute-changes` | `fields` `field` `saidSeen` `focused` |
| takes a changed value attribute for no change | `the-focus-stays-elsewhere-when-the-value-attribute-changes` | `fields` `saidSeen` |
| takes a changed value attribute for no change | `a-yes-after-a-change-shows-nothing` | `saidSeen` `saidToAt` `announced` |
| takes a value set by script for no change | `the-words-go-when-the-value-set-by-script-changes` | `saidSeen` `saidToAt` |
| takes a value set by script for no change | `the-field-goes-when-the-value-set-by-script-changes` | `fields` `field` `saidSeen` `focused` |
| takes a value set by script for no change | `the-focus-stays-elsewhere-when-the-value-set-by-script-changes` | `fields` `saidSeen` |
| takes a changed from for no change | `the-words-go-when-from-changes` | `saidSeen` `saidToAt` |
| takes a changed from for no change | `the-field-goes-when-from-changes` | `fields` `field` `saidSeen` `focused` |
| takes a changed from for no change | `the-focus-stays-elsewhere-when-from-changes` | `fields` `saidSeen` |
| takes a changed label for no change | `the-words-go-when-label-changes` | `saidSeen` `saidToAt` |
| takes a changed label for no change | `the-field-goes-when-label-changes` | `fields` `field` `saidSeen` `focused` |
| takes a changed label for no change | `the-focus-stays-elsewhere-when-label-changes` | `fields` `saidSeen` |
| takes a changed label for no change | `a-refusal-after-a-change-shows-nothing` | `fields` `saidSeen` `announced` `focused` |
| keeps the words after a change | `the-words-go-when-the-value-attribute-changes` | `saidSeen` `saidToAt` |
| keeps the words after a change | `the-field-goes-when-the-value-attribute-changes` | `saidSeen` |
| keeps the words after a change | `the-focus-stays-elsewhere-when-the-value-attribute-changes` | `saidSeen` |
| keeps the words after a change | `the-words-go-when-the-value-set-by-script-changes` | `saidSeen` `saidToAt` |
| keeps the words after a change | `the-field-goes-when-the-value-set-by-script-changes` | `saidSeen` |
| keeps the words after a change | `the-focus-stays-elsewhere-when-the-value-set-by-script-changes` | `saidSeen` |
| keeps the words after a change | `the-words-go-when-from-changes` | `saidSeen` `saidToAt` |
| keeps the words after a change | `the-field-goes-when-from-changes` | `saidSeen` |
| keeps the words after a change | `the-focus-stays-elsewhere-when-from-changes` | `saidSeen` |
| keeps the words after a change | `the-words-go-when-label-changes` | `saidSeen` `saidToAt` |
| keeps the words after a change | `the-field-goes-when-label-changes` | `saidSeen` |
| keeps the words after a change | `the-focus-stays-elsewhere-when-label-changes` | `saidSeen` |
| keeps the field after a change | `the-field-goes-when-the-value-attribute-changes` | `fields` `field` `focused` |
| keeps the field after a change | `the-focus-stays-elsewhere-when-the-value-attribute-changes` | `fields` |
| keeps the field after a change | `the-field-goes-when-the-value-set-by-script-changes` | `fields` `field` `focused` |
| keeps the field after a change | `the-focus-stays-elsewhere-when-the-value-set-by-script-changes` | `fields` |
| keeps the field after a change | `the-field-goes-when-from-changes` | `fields` `field` `focused` |
| keeps the field after a change | `the-focus-stays-elsewhere-when-from-changes` | `fields` |
| keeps the field after a change | `the-field-goes-when-label-changes` | `fields` `field` `focused` |
| keeps the field after a change | `the-focus-stays-elsewhere-when-label-changes` | `fields` |
| leaves the focus nowhere when a change takes the field | `the-field-goes-when-the-value-attribute-changes` | `focused` |
| leaves the focus nowhere when a change takes the field | `the-field-goes-when-the-value-set-by-script-changes` | `focused` |
| leaves the focus nowhere when a change takes the field | `the-field-goes-when-from-changes` | `focused` |
| leaves the focus nowhere when a change takes the field | `the-field-goes-when-label-changes` | `focused` |
| takes the focus from elsewhere at a change | `the-focus-stays-elsewhere-when-the-value-attribute-changes` | `focused` |
| takes the focus from elsewhere at a change | `the-focus-stays-elsewhere-when-the-value-set-by-script-changes` | `focused` |
| takes the focus from elsewhere at a change | `the-focus-stays-elsewhere-when-from-changes` | `focused` |
| takes the focus from elsewhere at a change | `the-focus-stays-elsewhere-when-label-changes` | `focused` |
| says something at a change | `value-emptied-after-a-copy` | `announced` |
| says something at a change | `the-words-go-when-the-value-attribute-changes` | `announced` |
| says something at a change | `the-field-goes-when-the-value-attribute-changes` | `announced` |
| says something at a change | `the-words-go-when-the-value-set-by-script-changes` | `announced` |
| says something at a change | `the-field-goes-when-the-value-set-by-script-changes` | `announced` |
| says something at a change | `the-words-go-when-from-changes` | `announced` |
| says something at a change | `the-field-goes-when-from-changes` | `announced` |
| says something at a change | `the-words-go-when-label-changes` | `announced` |
| says something at a change | `the-field-goes-when-label-changes` | `announced` |
| says something at a change | `a-yes-after-a-change-shows-nothing` | `announced` |
| says something at a change | `a-refusal-after-a-change-shows-nothing` | `announced` |
| takes a value set again for a change | `the-same-value-set-again-keeps-the-words` | `saidSeen` |
| takes a value set again for a change | `the-same-value-set-again-keeps-the-field` | `fields` `saidSeen` `focused` |
| takes a from or a label set again for a change | `the-same-from-and-label-set-again-keep-the-field` | `fields` `field` `saidSeen` `focused` |
| shows a yes that comes after a change | `a-yes-after-a-change-shows-nothing` | `saidSeen` `saidToAt` `announced` |
| shows a refusal that comes after a change | `a-refusal-after-a-change-shows-nothing` | `fields` `saidSeen` `announced` `focused` |
| sends no event for an answer after a change | `a-yes-after-a-change-shows-nothing` | `events` |
| sends no event for an answer after a change | `a-refusal-after-a-change-shows-nothing` | `events` |
| follows the text of the from element | `an-older-yes-leaves-the-standing-field` | `readings` |
| follows the text of the from element | `a-rewritten-element-leaves-the-words` | `saidSeen` |
| follows the text of the from element | `a-rewritten-element-leaves-the-field` | `fields` `field` `saidSeen` `focused` |
| follows the text of the from element | `an-empty-press-without-focus-gives-the-focus-back` | `focused` |
| takes no-field only as it is at the refusal | `no-field-taken-away-after-the-press-still-counts` | `saidSeen` `fields` `noText` `notSaid` |
| takes no-field only as it was at the press | `no-field-set-after-the-press-counts` | `saidSeen` `saidToAt` `fields` `noText` `notSaid` |
| keeps the field when no-field is set | `no-field-set-while-the-field-stands-takes-it` | `fields` `saidSeen` `saidToAt` `noText` `notSaid` `focused` |
| keeps the field when no-field is set | `no-field-set-while-the-focus-is-elsewhere-leaves-it-there` | `fields` `saidSeen` |
| keeps the field words when no-field takes the field | `no-field-set-while-the-field-stands-takes-it` | `saidSeen` `saidToAt` |
| keeps the field words when no-field takes the field | `no-field-set-while-the-focus-is-elsewhere-leaves-it-there` | `saidSeen` |
| leaves the focus nowhere when no-field takes the field | `no-field-set-while-the-field-stands-takes-it` | `focused` |
| takes the focus from elsewhere when no-field takes the field | `no-field-set-while-the-focus-is-elsewhere-leaves-it-there` | `focused` |
| does not copy a password | `a-password-field-is-copied` | `clipboard` |
| does not copy a password | `a-password-field-made-another-field-and-then-copied` | `clipboard` |
| takes a password field for any field | `a-refused-password-shows-no-field` | `saidSeen` `fields` `noText` `notSaid` |
| takes a password field for any field | `a-field-made-a-password-field-after-the-press` | `saidSeen` `fields` `noText` `notSaid` |
| takes a password field for any field | `a-password-field-at-the-press-counts-after-it-changes` | `saidSeen` `fields` `noText` `notSaid` |
| takes a password field only as it is at the refusal | `a-password-field-at-the-press-counts-after-it-changes` | `saidSeen` `fields` `noText` `notSaid` |
| takes a password field only as it was at the press | `a-field-made-a-password-field-after-the-press` | `saidSeen` `fields` `noText` `notSaid` |
| warns about a password field | `a-password-field-is-copied` | `warned` |
| keeps the field at an empty press | `an-empty-press-takes-the-field` | `fields` `field` |
| keeps the field at an empty press | `an-empty-press-without-focus-gives-the-focus-back` | `fields` `focused` |
| leaves the focus nowhere at an empty press | `an-empty-press-without-focus-gives-the-focus-back` | `focused` |
| takes the field at Escape from elsewhere | `escape-from-elsewhere-leaves-the-field` | `fields` `field` `saidSeen` |
| shows no field | `the-older-answer-comes-last-and-is-a-yes` | `field` |
| shows no field | `an-older-yes-leaves-the-standing-field` | `readings` |
| shows no field | `the-field-goes-when-the-value-attribute-changes` | `readings` |
| shows no field | `the-focus-stays-elsewhere-when-the-value-attribute-changes` | `readings` |
| shows no field | `the-field-goes-when-the-value-set-by-script-changes` | `readings` |
| shows no field | `the-focus-stays-elsewhere-when-the-value-set-by-script-changes` | `readings` |
| shows no field | `the-field-goes-when-from-changes` | `readings` |
| shows no field | `the-focus-stays-elsewhere-when-from-changes` | `readings` |
| shows no field | `the-field-goes-when-label-changes` | `readings` |
| shows no field | `the-focus-stays-elsewhere-when-label-changes` | `readings` |
| shows no field | `the-same-value-set-again-keeps-the-field` | `readings` `fields` `focused` |
| shows no field | `the-same-from-and-label-set-again-keep-the-field` | `readings` `fields` `field` `focused` |
| shows no field | `a-rewritten-element-leaves-the-field` | `readings` `fields` `field` `focused` |
| shows no field | `refused-shows-the-text-in-a-field` | `field` `fields` `fieldReadOnly` `fieldName` `fieldSelected` `focused` |
| shows no field | `no-clipboard-shows-the-field` | `field` `fieldSelected` `focused` |
| shows no field | `refused-for-an-element-shows-the-field` | `field` `focused` |
| shows no field | `a-long-text-scrolls-inside-the-field` | `field` `fieldScrolls` |
| shows no field | `refused-with-the-focus-nowhere` | `field` `fieldSelected` `focused` |
| shows no field | `the-focus-moved-before-the-refusal-stays` | `field` |
| shows no field | `a-second-refusal-puts-the-new-text-in-the-field` | `readings` `field` `fields` `fieldSelected` `focused` |
| shows no field | `a-later-press-that-works-takes-the-field-away` | `readings` |
| shows no field | `a-later-press-without-focus-gives-the-focus-back` | `readings` `focused` |
| shows no field | `an-empty-press-takes-the-field` | `readings` |
| shows no field | `an-empty-press-without-focus-gives-the-focus-back` | `readings` `focused` |
| shows no field | `escape-from-elsewhere-leaves-the-field` | `readings` `fields` `field` `saidSeen` |
| shows no field | `the-failed-words-stay-while-the-field-stands` | `field` `saidSeen` |
| shows no field | `the-failed-words-stay-at-a-press-elsewhere` | `field` `saidSeen` |
| shows no field | `escape-takes-the-field` | `readings` `saidSeen` |
| shows no field | `escape-on-the-button-takes-the-field` | `readings` |
| shows no field | `a-dialog-does-not-hear-escape` | `readings` `outerOpen` `escapes` |
| shows no field | `a-popover-does-not-hear-escape` | `readings` `outerOpen` `escapes` |
| shows no field | `a-drawer-does-not-hear-escape` | `readings` `outerOpen` `escapes` |
| shows no field | `a-held-escape-counts-once` | `readings` `outerOpen` `escapes` |
| shows no field | `a-second-escape-closes-the-dialog` | `readings` |
| shows no field | `no-field-set-while-the-field-stands-takes-it` | `readings` `saidSeen` `saidToAt` |
| shows no field | `no-field-set-while-the-focus-is-elsewhere-leaves-it-there` | `readings` `saidSeen` |
| shows no field | `own-words-of-a-refusal-in-german` | `fieldName` |
| shows no field | `failed-label-set` | `fieldName` |
| shows no field | `field-label-set` | `fieldName` |
| shows no field | `the-language-changes-while-the-field-stands` | `readings` `fieldName` `field` |
| shows no field | `words-with-markup-after-a-refusal` | `fieldName` |
| shows no field | `a-long-word-in-the-field` | `field` |
| shows no field | `readable-on-a-light-page` | `fields` |
| shows no field | `readable-on-a-dark-page` | `fields` |
| shows no field | `the-colours-of-the-theme` | `fields` |
| shows no field | `the-part-names-after-a-refusal` | `parts` |
| says copied when the clipboard refuses | `the-older-answer-comes-last-and-is-a-yes` | `saidSeen` `field` `announced` |
| says copied when the clipboard refuses | `an-older-yes-leaves-the-standing-field` | `readings` |
| says copied when the clipboard refuses | `the-field-goes-when-the-value-attribute-changes` | `readings` `announced` |
| says copied when the clipboard refuses | `the-focus-stays-elsewhere-when-the-value-attribute-changes` | `readings` |
| says copied when the clipboard refuses | `the-field-goes-when-the-value-set-by-script-changes` | `readings` `announced` |
| says copied when the clipboard refuses | `the-focus-stays-elsewhere-when-the-value-set-by-script-changes` | `readings` |
| says copied when the clipboard refuses | `the-field-goes-when-from-changes` | `readings` `announced` |
| says copied when the clipboard refuses | `the-focus-stays-elsewhere-when-from-changes` | `readings` |
| says copied when the clipboard refuses | `the-field-goes-when-label-changes` | `readings` `announced` |
| says copied when the clipboard refuses | `the-focus-stays-elsewhere-when-label-changes` | `readings` |
| says copied when the clipboard refuses | `the-same-value-set-again-keeps-the-field` | `readings` `fields` `saidSeen` `focused` |
| says copied when the clipboard refuses | `the-same-from-and-label-set-again-keep-the-field` | `readings` `fields` `field` `saidSeen` `focused` |
| says copied when the clipboard refuses | `a-rewritten-element-leaves-the-field` | `readings` `fields` `field` `saidSeen` `focused` |
| says copied when the clipboard refuses | `refused-shows-the-text-in-a-field` | `field` `fields` `fieldReadOnly` `fieldName` `fieldSelected` `focused` `saidSeen` `saidToAt` `announced` |
| says copied when the clipboard refuses | `refused-for-an-element-shows-the-field` | `field` `focused` |
| says copied when the clipboard refuses | `a-long-text-scrolls-inside-the-field` | `field` `fieldScrolls` |
| says copied when the clipboard refuses | `refused-with-the-focus-nowhere` | `field` `fieldSelected` `focused` |
| says copied when the clipboard refuses | `the-focus-moved-before-the-refusal-stays` | `field` `saidSeen` `saidToAt` |
| says copied when the clipboard refuses | `a-second-refusal-puts-the-new-text-in-the-field` | `readings` `field` `fields` `fieldSelected` `focused` `announced` |
| says copied when the clipboard refuses | `a-later-press-that-works-takes-the-field-away` | `readings` |
| says copied when the clipboard refuses | `a-later-press-without-focus-gives-the-focus-back` | `readings` `focused` |
| says copied when the clipboard refuses | `an-empty-press-takes-the-field` | `readings` `announced` |
| says copied when the clipboard refuses | `an-empty-press-without-focus-gives-the-focus-back` | `readings` `focused` |
| says copied when the clipboard refuses | `escape-from-elsewhere-leaves-the-field` | `readings` `fields` `field` `saidSeen` |
| says copied when the clipboard refuses | `the-failed-words-stay-while-the-field-stands` | `field` `saidSeen` |
| says copied when the clipboard refuses | `the-failed-words-stay-at-a-press-elsewhere` | `field` `saidSeen` |
| says copied when the clipboard refuses | `escape-takes-the-field` | `readings` `saidSeen` |
| says copied when the clipboard refuses | `escape-on-the-button-takes-the-field` | `readings` |
| says copied when the clipboard refuses | `a-dialog-does-not-hear-escape` | `readings` `outerOpen` `escapes` |
| says copied when the clipboard refuses | `a-popover-does-not-hear-escape` | `readings` `outerOpen` `escapes` |
| says copied when the clipboard refuses | `a-drawer-does-not-hear-escape` | `readings` `outerOpen` `escapes` |
| says copied when the clipboard refuses | `a-held-escape-counts-once` | `readings` `outerOpen` `escapes` |
| says copied when the clipboard refuses | `a-second-escape-closes-the-dialog` | `readings` |
| says copied when the clipboard refuses | `no-field-refused-says-only-that` | `saidSeen` `saidToAt` |
| says copied when the clipboard refuses | `no-field-words-go-when-the-focus-leaves` | `readings` |
| says copied when the clipboard refuses | `no-field-taken-away-after-the-press-still-counts` | `saidSeen` |
| says copied when the clipboard refuses | `no-field-set-after-the-press-counts` | `saidSeen` `saidToAt` |
| says copied when the clipboard refuses | `no-field-set-while-the-field-stands-takes-it` | `readings` `saidSeen` `saidToAt` |
| says copied when the clipboard refuses | `no-field-set-while-the-focus-is-elsewhere-leaves-it-there` | `readings` `saidSeen` |
| says copied when the clipboard refuses | `a-refused-password-shows-no-field` | `saidSeen` |
| says copied when the clipboard refuses | `a-field-made-a-password-field-after-the-press` | `saidSeen` |
| says copied when the clipboard refuses | `a-password-field-at-the-press-counts-after-it-changes` | `saidSeen` |
| says copied when the clipboard refuses | `own-words-of-a-refusal-in-german` | `saidSeen` `fieldName` |
| says copied when the clipboard refuses | `own-words-of-a-refusal-without-a-field-in-german` | `saidSeen` |
| says copied when the clipboard refuses | `failed-label-set` | `saidSeen` `saidToAt` `fieldName` |
| says copied when the clipboard refuses | `failed-label-set-without-a-field` | `saidSeen` `saidToAt` |
| says copied when the clipboard refuses | `field-label-set` | `fieldName` `saidSeen` |
| says copied when the clipboard refuses | `the-language-changes-while-the-field-stands` | `readings` `saidSeen` `fieldName` `field` |
| says copied when the clipboard refuses | `words-with-markup-after-a-refusal` | `saidSeen` `fieldName` |
| says copied when the clipboard refuses | `a-long-word-in-the-field` | `field` |
| says copied when the clipboard refuses | `readable-on-a-light-page` | `fields` |
| says copied when the clipboard refuses | `readable-on-a-dark-page` | `fields` |
| says copied when the clipboard refuses | `the-colours-of-the-theme` | `fields` |
| says copied when the clipboard refuses | `the-part-names-after-a-refusal` | `parts` |
| says copied where there is no clipboard | `no-clipboard-shows-the-field` | `field` `fieldSelected` `focused` `saidSeen` |
| shows no field where there is no clipboard | `no-clipboard-shows-the-field` | `field` `fieldSelected` `focused` |
| shows the field for value only | `the-older-answer-comes-last-and-is-a-yes` | `field` |
| shows the field for value only | `an-older-yes-leaves-the-standing-field` | `readings` |
| shows the field for value only | `the-field-goes-when-from-changes` | `readings` |
| shows the field for value only | `the-focus-stays-elsewhere-when-from-changes` | `readings` |
| shows the field for value only | `the-same-from-and-label-set-again-keep-the-field` | `readings` `fields` `field` `focused` |
| shows the field for value only | `a-rewritten-element-leaves-the-field` | `readings` `fields` `field` `focused` |
| shows the field for value only | `refused-for-an-element-shows-the-field` | `field` `focused` |
| shows the field for value only | `a-second-refusal-puts-the-new-text-in-the-field` | `readings` `field` `fields` `fieldSelected` `focused` |
| shows the field for value only | `an-empty-press-takes-the-field` | `readings` |
| shows the field for value only | `an-empty-press-without-focus-gives-the-focus-back` | `readings` `focused` |
| shows the field on one line | `refused-shows-the-text-in-a-field` | `field` |
| shows the field on one line | `a-long-text-scrolls-inside-the-field` | `field` `fieldScrolls` |
| lets the field grow | `a-long-text-scrolls-inside-the-field` | `fieldScrolls` |
| lets the reader write in the field | `refused-shows-the-text-in-a-field` | `fieldReadOnly` |
| gives the field no name | `refused-shows-the-text-in-a-field` | `fieldName` |
| gives the field no name | `own-words-of-a-refusal-in-german` | `fieldName` |
| gives the field no name | `failed-label-set` | `fieldName` |
| gives the field no name | `field-label-set` | `fieldName` |
| gives the field no name | `the-language-changes-while-the-field-stands` | `readings` `fieldName` |
| gives the field no name | `words-with-markup-after-a-refusal` | `fieldName` |
| selects nothing in the field | `refused-shows-the-text-in-a-field` | `fieldSelected` |
| selects nothing in the field | `no-clipboard-shows-the-field` | `fieldSelected` |
| selects nothing in the field | `refused-with-the-focus-nowhere` | `fieldSelected` |
| selects nothing in the field | `a-second-refusal-puts-the-new-text-in-the-field` | `fieldSelected` |
| leaves the focus on the button | `the-field-goes-when-the-value-attribute-changes` | `readings` |
| leaves the focus on the button | `the-field-goes-when-the-value-set-by-script-changes` | `readings` |
| leaves the focus on the button | `the-field-goes-when-from-changes` | `readings` |
| leaves the focus on the button | `the-field-goes-when-label-changes` | `readings` |
| leaves the focus on the button | `the-same-value-set-again-keeps-the-field` | `focused` |
| leaves the focus on the button | `the-same-from-and-label-set-again-keep-the-field` | `focused` |
| leaves the focus on the button | `a-rewritten-element-leaves-the-field` | `focused` |
| leaves the focus on the button | `refused-shows-the-text-in-a-field` | `focused` |
| leaves the focus on the button | `no-clipboard-shows-the-field` | `focused` |
| leaves the focus on the button | `refused-for-an-element-shows-the-field` | `focused` |
| leaves the focus on the button | `refused-with-the-focus-nowhere` | `focused` |
| leaves the focus on the button | `a-second-refusal-puts-the-new-text-in-the-field` | `focused` |
| leaves the focus on the button | `a-later-press-without-focus-gives-the-focus-back` | `readings` |
| leaves the focus on the button | `an-empty-press-without-focus-gives-the-focus-back` | `readings` `focused` |
| leaves the focus on the button | `no-field-set-while-the-field-stands-takes-it` | `readings` |
| takes the focus back from elsewhere | `the-focus-moved-before-the-refusal-stays` | `focused` |
| does nothing where the focus is nowhere | `refused-with-the-focus-nowhere` | `focused` |
| adds a second field | `a-second-refusal-puts-the-new-text-in-the-field` | `fields` |
| keeps the old text in the field | `a-second-refusal-puts-the-new-text-in-the-field` | `field` |
| keeps the field after a press that works | `an-older-yes-leaves-the-standing-field` | `fields` |
| keeps the field after a press that works | `a-later-press-that-works-takes-the-field-away` | `fields` `field` |
| keeps the field after a press that works | `a-later-press-without-focus-gives-the-focus-back` | `fields` `focused` |
| leaves the focus nowhere when the field goes | `a-later-press-without-focus-gives-the-focus-back` | `focused` |
| takes the field away when the focus leaves | `the-focus-stays-elsewhere-when-the-value-attribute-changes` | `readings` |
| takes the field away when the focus leaves | `the-focus-stays-elsewhere-when-the-value-set-by-script-changes` | `readings` |
| takes the field away when the focus leaves | `the-focus-stays-elsewhere-when-from-changes` | `readings` |
| takes the field away when the focus leaves | `the-focus-stays-elsewhere-when-label-changes` | `readings` |
| takes the field away when the focus leaves | `escape-from-elsewhere-leaves-the-field` | `readings` `fields` `field` |
| takes the field away when the focus leaves | `the-failed-words-stay-while-the-field-stands` | `field` |
| takes the field away when the focus leaves | `no-field-set-while-the-focus-is-elsewhere-leaves-it-there` | `readings` `saidSeen` |
| takes the failed words when the focus leaves | `escape-from-elsewhere-leaves-the-field` | `saidSeen` |
| takes the failed words when the focus leaves | `the-failed-words-stay-while-the-field-stands` | `saidSeen` |
| takes the failed words at a press elsewhere | `the-failed-words-stay-at-a-press-elsewhere` | `saidSeen` |
| ignores Escape | `escape-takes-the-field` | `fields` `saidSeen` `focused` |
| ignores Escape | `escape-on-the-button-takes-the-field` | `fields` |
| ignores Escape | `a-dialog-does-not-hear-escape` | `outerOpen` `escapes` `focused` |
| ignores Escape | `a-popover-does-not-hear-escape` | `outerOpen` `escapes` |
| ignores Escape | `a-drawer-does-not-hear-escape` | `outerOpen` `escapes` |
| ignores Escape | `a-held-escape-counts-once` | `outerOpen` `escapes` |
| ignores Escape | `a-second-escape-closes-the-dialog` | `readings` |
| closes on Escape from the field only | `escape-on-the-button-takes-the-field` | `fields` |
| lets the dialog hear Escape | `a-dialog-does-not-hear-escape` | `outerOpen` `escapes` |
| lets the dialog hear Escape | `a-held-escape-counts-once` | `outerOpen` `escapes` |
| lets the dialog hear Escape | `a-second-escape-closes-the-dialog` | `readings` |
| lets a popover hear Escape | `a-popover-does-not-hear-escape` | `outerOpen` `escapes` |
| lets a drawer hear Escape | `a-drawer-does-not-hear-escape` | `outerOpen` `escapes` |
| passes on a held Escape | `a-held-escape-counts-once` | `outerOpen` `escapes` |
| swallows every Escape | `a-second-escape-closes-the-dialog` | `outerOpen` `escapes` |
| swallows every Escape | `escape-without-a-field-is-left-alone` | `outerOpen` `escapes` |
| leaves the focus behind at Escape | `escape-takes-the-field` | `focused` |
| leaves the focus behind at Escape | `escape-on-the-button-takes-the-field` | `focused` |
| leaves the focus behind at Escape | `a-dialog-does-not-hear-escape` | `focused` |
| keeps the failed words after Escape | `escape-takes-the-field` | `saidSeen` |
| tries the old way first | `refused-shows-the-text-in-a-field` | `oldWay` |
| tries the old way first | `no-clipboard-shows-the-field` | `oldWay` |
| reads the text of the field as markup | `refused-shows-the-text-in-a-field` | `field` `noElement` |
| sends the event before the attempt | `nothing-says-copied-before-the-answer` | `events` |
| sends the event before the attempt | `copied-once-the-clipboard-answers` | `atEvent` |
| sends the event before the attempt | `the-older-answer-comes-last-and-is-a-refusal` | `events` |
| sends the event before the attempt | `the-older-answer-comes-last-and-is-a-yes` | `events` |
| sends the event before the attempt | `the-older-answer-comes-first` | `readings` |
| sends the event before the attempt | `an-older-refusal-shows-nothing-while-the-newer-is-out` | `readings` `events` |
| sends the event before the attempt | `an-older-yes-leaves-the-standing-field` | `readings` |
| sends the event before the attempt | `a-refusal-after-a-change-shows-nothing` | `events` |
| sends the event before the attempt | `the-page-is-told-of-a-copy` | `atEvent` |
| sends the event before the attempt | `taken-out-before-the-answer` | `events` |
| sends the event before the attempt | `taken-out-before-a-refusal` | `events` |
| sends the event before the attempt | `no-field-taken-away-after-the-press-still-counts` | `events` |
| sends an event that does not bubble | `the-page-is-told-of-a-copy` | `eventBubbles` |
| sends an event that does not bubble | `the-page-is-told-of-a-refusal` | `eventBubbles` |
| sends an event that can be cancelled | `the-page-is-told-of-a-copy` | `eventCancelable` |
| sends an event that can be cancelled | `the-page-is-told-of-a-refusal` | `eventCancelable` |
| puts the text into the event | `from-an-id-outside-the-shadow-root-is-not-found` | `events` |
| puts the text into the event | `no-text-at-all` | `events` |
| puts the text into the event | `an-empty-value` | `events` |
| puts the text into the event | `from-names-nothing` | `events` |
| puts the text into the event | `from-an-element-without-text` | `events` |
| puts the text into the event | `blanks-are-text` | `events` |
| puts the text into the event | `value-emptied-after-a-copy` | `events` |
| puts the text into the event | `copied-and-said` | `events` |
| puts the text into the event | `pressed-with-space` | `events` |
| puts the text into the event | `said-again-the-second-time` | `events` |
| puts the text into the event | `copied-once-the-clipboard-answers` | `events` |
| puts the text into the event | `the-older-answer-comes-last-and-is-a-refusal` | `events` |
| puts the text into the event | `the-older-answer-comes-last-and-is-a-yes` | `events` |
| puts the text into the event | `the-older-answer-comes-first` | `readings` `events` |
| puts the text into the event | `an-older-refusal-shows-nothing-while-the-newer-is-out` | `readings` `events` |
| puts the text into the event | `an-older-yes-leaves-the-standing-field` | `readings` `events` |
| puts the text into the event | `the-words-go-when-the-value-attribute-changes` | `events` |
| puts the text into the event | `the-words-go-when-the-value-set-by-script-changes` | `events` |
| puts the text into the event | `the-words-go-when-from-changes` | `events` |
| puts the text into the event | `the-words-go-when-label-changes` | `events` |
| puts the text into the event | `a-yes-after-a-change-shows-nothing` | `events` |
| puts the text into the event | `a-refusal-after-a-change-shows-nothing` | `events` |
| puts the text into the event | `refused-shows-the-text-in-a-field` | `events` |
| puts the text into the event | `no-clipboard-shows-the-field` | `events` |
| puts the text into the event | `a-second-refusal-puts-the-new-text-in-the-field` | `events` |
| puts the text into the event | `an-empty-press-takes-the-field` | `events` |
| puts the text into the event | `the-page-is-told-of-a-copy` | `events` |
| puts the text into the event | `the-page-is-told-of-a-refusal` | `events` |
| puts the text into the event | `no-field-refused-says-only-that` | `events` |
| puts the text into the event | `no-field-taken-away-after-the-press-still-counts` | `events` |
| puts the text into the event | `a-refused-password-shows-no-field` | `events` |
| says ok when the copy failed | `from-an-id-outside-the-shadow-root-is-not-found` | `events` |
| says ok when the copy failed | `no-text-at-all` | `events` |
| says ok when the copy failed | `an-empty-value` | `events` |
| says ok when the copy failed | `from-names-nothing` | `events` |
| says ok when the copy failed | `from-an-element-without-text` | `events` |
| says ok when the copy failed | `value-emptied-after-a-copy` | `events` |
| says ok when the copy failed | `the-older-answer-comes-last-and-is-a-refusal` | `events` |
| says ok when the copy failed | `the-older-answer-comes-last-and-is-a-yes` | `events` |
| says ok when the copy failed | `an-older-refusal-shows-nothing-while-the-newer-is-out` | `readings` `events` |
| says ok when the copy failed | `an-older-yes-leaves-the-standing-field` | `readings` `events` |
| says ok when the copy failed | `a-refusal-after-a-change-shows-nothing` | `events` |
| says ok when the copy failed | `refused-shows-the-text-in-a-field` | `events` |
| says ok when the copy failed | `no-clipboard-shows-the-field` | `events` |
| says ok when the copy failed | `a-second-refusal-puts-the-new-text-in-the-field` | `events` |
| says ok when the copy failed | `an-empty-press-takes-the-field` | `events` |
| says ok when the copy failed | `the-page-is-told-of-a-refusal` | `events` |
| says ok when the copy failed | `no-field-refused-says-only-that` | `events` |
| says ok when the copy failed | `no-field-taken-away-after-the-press-still-counts` | `events` |
| says ok when the copy failed | `a-refused-password-shows-no-field` | `events` |
| sends events after it is taken out | `taken-out-before-the-answer` | `events` |
| sends events after it is taken out | `taken-out-before-a-refusal` | `events` |
| draws the answer after it is put back | `taken-out-before-the-answer` | `saidSeen` |
| draws the answer after it is put back | `taken-out-before-a-refusal` | `saidSeen` |
| shows a field in spite of no-field | `no-field-refused-says-only-that` | `saidSeen` `saidToAt` `fields` `noText` `notSaid` `focused` |
| shows a field in spite of no-field | `no-field-words-go-when-the-focus-leaves` | `readings` `saidSeen` |
| shows a field in spite of no-field | `no-field-taken-away-after-the-press-still-counts` | `saidSeen` `fields` `noText` `notSaid` |
| shows a field in spite of no-field | `no-field-set-after-the-press-counts` | `saidSeen` `saidToAt` `fields` `noText` `notSaid` |
| shows a field in spite of no-field | `own-words-of-a-refusal-without-a-field-in-german` | `saidSeen` |
| shows a field in spite of no-field | `failed-label-set-without-a-field` | `fields` |
| says the field words with no-field | `no-field-refused-says-only-that` | `saidSeen` `saidToAt` |
| says the field words with no-field | `no-field-words-go-when-the-focus-leaves` | `readings` |
| says the field words with no-field | `no-field-taken-away-after-the-press-still-counts` | `saidSeen` |
| says the field words with no-field | `no-field-set-after-the-press-counts` | `saidSeen` `saidToAt` |
| says the field words with no-field | `a-refused-password-shows-no-field` | `saidSeen` |
| says the field words with no-field | `a-field-made-a-password-field-after-the-press` | `saidSeen` |
| says the field words with no-field | `a-password-field-at-the-press-counts-after-it-changes` | `saidSeen` |
| says the field words with no-field | `own-words-of-a-refusal-without-a-field-in-german` | `saidSeen` |
| keeps the no-field words when the focus leaves | `no-field-words-go-when-the-focus-leaves` | `saidSeen` |
| shows the text beside the button | `no-field-refused-says-only-that` | `noText` |
| shows the text beside the button | `the-text-is-nowhere-before-a-press` | `noText` |
| shows the text beside the button | `the-text-is-nowhere-after-a-copy` | `noText` |
| shows the text beside the button | `the-text-is-nowhere-while-the-answer-is-out` | `noText` |
| shows the text beside the button | `no-field-taken-away-after-the-press-still-counts` | `noText` |
| shows the text beside the button | `no-field-set-after-the-press-counts` | `noText` |
| shows the text beside the button | `no-field-set-while-the-field-stands-takes-it` | `noText` |
| gives the text to the button as a description | `no-field-refused-says-only-that` | `notSaid` |
| gives the text to the button as a description | `the-text-is-nowhere-before-a-press` | `notSaid` |
| gives the text to the button as a description | `the-text-is-nowhere-after-a-copy` | `notSaid` |
| gives the text to the button as a description | `the-text-is-nowhere-while-the-answer-is-out` | `notSaid` |
| gives the text to the button as a description | `no-field-taken-away-after-the-press-still-counts` | `notSaid` |
| gives the text to the button as a description | `no-field-set-after-the-press-counts` | `notSaid` |
| gives the text to the button as a description | `no-field-set-while-the-field-stands-takes-it` | `notSaid` |
| says its words in English on every page | `own-words-in-german` | `saidSeen` `saidToAt` |
| says its words in English on every page | `own-words-of-a-refusal-in-german` | `saidSeen` `fieldName` |
| says its words in English on every page | `own-words-of-a-refusal-without-a-field-in-german` | `saidSeen` |
| says its words in English on every page | `own-words-of-nothing-to-copy-in-german` | `saidSeen` |
| says its words in English on every page | `the-language-changes-while-the-words-stand` | `saidSeen` |
| says its words in English on every page | `the-language-changes-while-the-field-stands` | `saidSeen` `fieldName` |
| names the button in English on every page | `own-words-in-german` | `name` `buttonText` |
| names the button in English on every page | `the-language-changes-while-the-words-stand` | `name` `buttonText` |
| keeps the words of the old language | `the-language-changes-while-the-words-stand` | `saidSeen` |
| keeps the words of the old language | `the-language-changes-while-the-field-stands` | `saidSeen` |
| ignores copied-label | `copied-label-set` | `saidSeen` `saidToAt` `announced` |
| ignores copied-label | `set-words-stay-when-the-language-changes` | `saidSeen` |
| ignores copied-label | `words-with-markup-after-a-copy` | `saidSeen` |
| ignores copied-label | `long-words-after-a-press` | `saidSeen` |
| ignores failed-label | `failed-label-set` | `saidSeen` `saidToAt` |
| ignores failed-label | `words-with-markup-after-a-refusal` | `saidSeen` |
| ignores failed-label with no-field | `failed-label-set-without-a-field` | `saidSeen` `saidToAt` |
| ignores empty-label | `empty-label-set` | `saidSeen` `saidToAt` |
| ignores field-label | `field-label-set` | `fieldName` |
| ignores field-label | `words-with-markup-after-a-refusal` | `fieldName` |
| ignores label | `label-names-the-button` | `name` `buttonText` |
| ignores label | `label-changed-later` | `readings` `name` `buttonText` |
| ignores label | `label-taken-away` | `readings` |
| ignores label | `set-words-stay-when-the-language-changes` | `name` |
| ignores label | `words-with-markup-on-the-button` | `name` `buttonText` |
| ignores label | `long-words-on-the-button` | `name` |
| ignores a label changed later | `label-changed-later` | `name` `buttonText` |
| ignores a label changed later | `label-taken-away` | `name` `buttonText` |
| keeps a label that was taken away | `label-taken-away` | `name` `buttonText` |
| reads label as markup | `words-with-markup-on-the-button` | `name` `buttonText` `noElement` |
| reads copied-label as markup | `words-with-markup-after-a-copy` | `saidSeen` `noElement` |
| reads failed-label as markup | `words-with-markup-after-a-refusal` | `saidSeen` `fieldName` `noElement` |
| draws the button before its script has run | `without-script-nothing-is-drawn` | `readings` |
| draws nothing once its script has run | `taken-out-before-the-answer` | `drawn` |
| draws nothing once its script has run | `without-script-nothing-is-drawn` | `drawn` |
| lets a long word push the page sideways | `long-words-on-the-button` | `sideways` |
| lets a long word push the page sideways | `long-words-after-a-press` | `sideways` |
| lets a long word push the page sideways | `a-long-word-in-the-field` | `sideways` |
| cuts long words off | `long-words-on-the-button` | `cutOff` |
| cuts long words off | `long-words-after-a-press` | `cutOff` |
| cuts long words off | `a-long-word-in-the-field` | `cutOff` |
| makes the button small | `large-enough-to-press` | `smallTargets` |
| draws faint words on a light page | `readable-on-a-light-page` | `faint` |
| keeps the light colours on a dark page | `readable-on-a-dark-page` | `faint` |
| draws its own colours | `the-colours-of-the-theme` | `ownColours` |
| gives the button no part name | `the-part-names-after-a-copy` | `parts` |
| gives the button no part name | `the-part-names-after-a-refusal` | `parts` |
| gives the words no part name | `the-part-names-after-a-copy` | `parts` |
| gives the words no part name | `the-part-names-after-a-refusal` | `parts` |
| gives the field no part name | `the-part-names-after-a-refusal` | `parts` |
| reads the value attribute only | `value-set-by-script-wins-over-from` | `clipboard` `warned` |
| copies the first value it saw | `from-set-by-script` | `clipboard` |
| reads from when it is built | `from-a-part-whose-choice-the-reader-has-changed` | `clipboard` |
| takes the words of a part in place of its value | `from-a-part-whose-choice-the-reader-has-changed` | `clipboard` |
| lets from win over value | `value-set-by-script-wins-over-from` | `clipboard` |
| lets from win over value | `an-empty-value-wins-over-from` | `writes` `saidSeen` `events` |
| does not warn about value and from | `value-set-by-script-wins-over-from` | `warned` |
| writes an empty text to the clipboard | `an-empty-value-wins-over-from` | `writes` |
| says nothing of an empty press | `an-empty-value-wins-over-from` | `saidSeen` |
| says nothing of an empty press | `the-button-keeps-its-name-after-an-empty-press` | `saidSeen` |
| says nothing of an empty press | `empty-label-set-by-script` | `saidSeen` |
| says nothing of an empty press | `words-with-markup-of-nothing-to-copy` | `saidSeen` |
| sends no event for an empty press | `an-empty-value-wins-over-from` | `events` |
| says nothing after a copy | `from-set-by-script` | `readings` |
| says nothing after a copy | `label-set-by-script` | `readings` |
| says nothing after a copy | `copied-label-set-by-script` | `saidSeen` |
| says nothing after a copy | `the-words-told-follow-the-language` | `readings` `saidSeen` `saidToAt` |
| tells assistive technology nothing | `the-words-told-follow-the-language` | `readings` `saidToAt` |
| shows no words to sight | `an-empty-value-wins-over-from` | `saidSeen` |
| shows no words to sight | `from-set-by-script` | `readings` |
| shows no words to sight | `label-set-by-script` | `readings` |
| shows no words to sight | `the-button-keeps-its-name-after-a-refusal` | `saidSeen` |
| shows no words to sight | `the-button-keeps-its-name-after-an-empty-press` | `saidSeen` |
| shows no words to sight | `no-clock-takes-the-field-or-its-words` | `readings` `saidSeen` |
| shows no words to sight | `no-field-set-by-script` | `saidSeen` |
| shows no words to sight | `copied-label-set-by-script` | `saidSeen` |
| shows no words to sight | `failed-label-and-field-label-set-by-script` | `saidSeen` |
| shows no words to sight | `empty-label-set-by-script` | `saidSeen` |
| shows no words to sight | `the-words-told-follow-the-language` | `saidSeen` |
| shows no words to sight | `words-with-markup-of-nothing-to-copy` | `saidSeen` |
| shows no words to sight | `words-with-markup-after-a-refusal-without-a-field` | `saidSeen` |
| shows no words to sight | `a-field-made-a-password-field-and-then-copied` | `saidSeen` |
| shows no words to sight | `a-password-field-made-another-field-and-then-copied` | `saidSeen` |
| names the button after what happened | `the-button-keeps-its-name-after-a-refusal` | `name` |
| names the button after what happened | `the-button-keeps-its-name-after-an-empty-press` | `name` |
| draws a button with a mark only | `label-set-by-script` | `buttonText` |
| draws a button with a mark only | `the-button-keeps-its-name-after-a-refusal` | `buttonText` |
| draws a button with a mark only | `the-button-keeps-its-name-after-an-empty-press` | `buttonText` |
| writes twice for one press | `a-yes-after-a-value-set-by-script-shows-nothing` | `events` |
| writes twice for one press | `a-refusal-after-from-changes-shows-nothing` | `events` |
| says copied before the answer | `a-yes-after-a-value-set-by-script-shows-nothing` | `announced` |
| says copied before the answer | `a-refusal-after-from-changes-shows-nothing` | `announced` |
| does nothing at a press by pointer | `value-set-by-script-wins-over-from` | `clipboard` `warned` |
| does nothing at a press by pointer | `an-empty-value-wins-over-from` | `saidSeen` `events` |
| does nothing at a press by pointer | `from-a-part-whose-choice-the-reader-has-changed` | `clipboard` |
| does nothing at a press by pointer | `copied-label-set-by-script` | `saidSeen` |
| does nothing at a press by pointer | `failed-label-and-field-label-set-by-script` | `saidSeen` `fieldName` |
| does nothing at a press by pointer | `empty-label-set-by-script` | `saidSeen` |
| does nothing at a press by pointer | `words-with-markup-of-nothing-to-copy` | `saidSeen` |
| does nothing at a press by pointer | `words-with-markup-after-a-refusal-without-a-field` | `saidSeen` |
| takes a value set by script for no change | `a-yes-after-a-value-set-by-script-shows-nothing` | `saidSeen` `announced` |
| takes a changed from for no change | `a-refusal-after-from-changes-shows-nothing` | `fields` `saidSeen` `announced` `focused` |
| takes a changed from for no change | `from-set-by-script` | `readings` |
| takes a changed label for no change | `label-set-by-script` | `saidSeen` |
| keeps the words after a change | `from-set-by-script` | `readings` |
| keeps the words after a change | `label-set-by-script` | `saidSeen` |
| says something at a change | `a-yes-after-a-value-set-by-script-shows-nothing` | `announced` |
| says something at a change | `a-refusal-after-from-changes-shows-nothing` | `announced` |
| shows a yes that comes after a change | `a-yes-after-a-value-set-by-script-shows-nothing` | `saidSeen` `announced` |
| shows a refusal that comes after a change | `a-refusal-after-from-changes-shows-nothing` | `fields` `saidSeen` `announced` `focused` |
| sends no event for an answer after a change | `a-yes-after-a-value-set-by-script-shows-nothing` | `events` |
| sends no event for an answer after a change | `a-refusal-after-from-changes-shows-nothing` | `events` |
| keeps the field when no-field is set | `no-field-set-by-script` | `fields` `saidSeen` `noText` `notSaid` |
| keeps the field words when no-field takes the field | `no-field-set-by-script` | `saidSeen` |
| shows no field | `no-clock-takes-the-field-or-its-words` | `readings` `fields` `field` |
| shows no field | `no-field-set-by-script` | `readings` `saidSeen` |
| shows no field | `failed-label-and-field-label-set-by-script` | `fieldName` |
| says copied when the clipboard refuses | `the-button-keeps-its-name-after-a-refusal` | `saidSeen` |
| says copied when the clipboard refuses | `no-clock-takes-the-field-or-its-words` | `readings` `fields` `field` `saidSeen` |
| says copied when the clipboard refuses | `no-field-set-by-script` | `readings` `saidSeen` |
| says copied when the clipboard refuses | `failed-label-and-field-label-set-by-script` | `saidSeen` `fieldName` |
| says copied when the clipboard refuses | `words-with-markup-after-a-refusal-without-a-field` | `saidSeen` |
| gives the field no name | `failed-label-and-field-label-set-by-script` | `fieldName` |
| sends the event before the attempt | `a-refusal-after-from-changes-shows-nothing` | `events` |
| puts the text into the event | `an-empty-value-wins-over-from` | `events` |
| puts the text into the event | `a-yes-after-a-value-set-by-script-shows-nothing` | `events` |
| puts the text into the event | `a-refusal-after-from-changes-shows-nothing` | `events` |
| says ok when the copy failed | `an-empty-value-wins-over-from` | `events` |
| says ok when the copy failed | `a-refusal-after-from-changes-shows-nothing` | `events` |
| shows a field in spite of no-field | `words-with-markup-after-a-refusal-without-a-field` | `fields` |
| shows the text beside the button | `no-field-set-by-script` | `noText` |
| gives the text to the button as a description | `no-field-set-by-script` | `notSaid` |
| says its words in English on every page | `the-words-told-follow-the-language` | `saidSeen` `saidToAt` |
| keeps the words of the old language | `the-words-told-follow-the-language` | `saidSeen` `saidToAt` |
| ignores copied-label | `copied-label-set-by-script` | `saidSeen` |
| ignores failed-label | `failed-label-and-field-label-set-by-script` | `saidSeen` |
| ignores failed-label with no-field | `words-with-markup-after-a-refusal-without-a-field` | `saidSeen` |
| ignores empty-label | `empty-label-set-by-script` | `saidSeen` |
| ignores empty-label | `words-with-markup-of-nothing-to-copy` | `saidSeen` |
| ignores field-label | `failed-label-and-field-label-set-by-script` | `fieldName` |
| ignores label | `label-set-by-script` | `name` `buttonText` |
| ignores a label changed later | `label-set-by-script` | `name` `buttonText` |
| reads failed-label as markup | `words-with-markup-after-a-refusal-without-a-field` | `saidSeen` `noElement` |
| takes the choice a part started with | `from-a-part-whose-choice-the-reader-has-changed` | `clipboard` |
| lets from win over a value set by script | `value-set-by-script-wins-over-from` | `clipboard` |
| takes an empty value for no value | `an-empty-value-wins-over-from` | `writes` `saidSeen` `events` |
| takes no from that a script sets | `from-set-by-script` | `readings` `clipboard` |
| takes no label that a script sets | `label-set-by-script` | `saidSeen` `name` `buttonText` |
| takes no noField that a script sets | `no-field-set-by-script` | `fields` `saidSeen` `noText` `notSaid` |
| takes no copiedLabel that a script sets | `copied-label-set-by-script` | `saidSeen` |
| takes no failedLabel that a script sets | `failed-label-and-field-label-set-by-script` | `saidSeen` |
| takes no fieldLabel that a script sets | `failed-label-and-field-label-set-by-script` | `fieldName` |
| takes no emptyLabel that a script sets | `empty-label-set-by-script` | `saidSeen` |
| takes a from or a label set by script for no change | `from-set-by-script` | `readings` |
| takes a from or a label set by script for no change | `label-set-by-script` | `saidSeen` |
| names the button after a refusal | `the-button-keeps-its-name-after-a-refusal` | `name` `buttonText` |
| names the button after an empty press | `the-button-keeps-its-name-after-an-empty-press` | `name` `buttonText` |
| takes the failed words and the field away by a clock | `no-clock-takes-the-field-or-its-words` | `fields` `field` `saidSeen` |
| shows the answer that comes after a value set by script | `a-yes-after-a-value-set-by-script-shows-nothing` | `saidSeen` `announced` |
| shows the answer that comes after a changed from | `a-refusal-after-from-changes-shows-nothing` | `fields` `saidSeen` `announced` `focused` |
| tells the old words after the language changes | `the-words-told-follow-the-language` | `saidToAt` |
| reads empty-label as markup | `words-with-markup-of-nothing-to-copy` | `saidSeen` `noElement` |
| reads failed-label as markup without a field | `words-with-markup-after-a-refusal-without-a-field` | `saidSeen` `noElement` |
| puts the text into the event | `a-password-field-is-copied` | `events` |
| puts a password into the event of a copy that worked | `a-password-field-is-copied` | `events` |
| puts a password into the event of a copy that worked | `a-password-field-made-another-field-and-then-copied` | `events` |
| sends the event before the attempt | `a-field-made-a-password-field-after-the-press` | `events` |
| sends the event before the attempt | `a-password-field-at-the-press-counts-after-it-changes` | `events` |
| puts the text into the event | `a-field-made-a-password-field-after-the-press` | `events` |
| puts the text into the event | `a-password-field-at-the-press-counts-after-it-changes` | `events` |
| puts the text into the event | `a-field-made-a-password-field-and-then-copied` | `events` |
| puts the text into the event | `a-password-field-made-another-field-and-then-copied` | `events` |
| says ok when the copy failed | `a-field-made-a-password-field-after-the-press` | `events` |
| says ok when the copy failed | `a-password-field-at-the-press-counts-after-it-changes` | `events` |
| sends the event on the document itself, also once the part is out of the page | `the-page-is-told-of-a-copy` | `eventBubbles` |
| sends the event on the document itself, also once the part is out of the page | `the-page-is-told-of-a-refusal` | `eventBubbles` |
| sends the event on the document itself, also once the part is out of the page | `taken-out-before-the-answer` | `events` |
| sends the event on the document itself, also once the part is out of the page | `taken-out-before-a-refusal` | `events` |
| puts the text into the event after the field changed its kind | `a-field-made-a-password-field-after-the-press` | `events` |
| puts the text into the event after the field changed its kind | `a-password-field-at-the-press-counts-after-it-changes` | `events` |
| puts the text into the event after the field changed its kind | `a-field-made-a-password-field-and-then-copied` | `events` |
| puts the text into the event after the field changed its kind | `a-password-field-made-another-field-and-then-copied` | `events` |
| writes twice for one press | `put-back-before-the-answer` | `writes` `clipboard` |
| writes twice for one press | `put-back-before-a-refusal` | `writes` |
| writes twice for one press | `a-field-made-a-password-field-and-then-copied` | `clipboard` `saidSeen` `events` |
| writes twice for one press | `a-password-field-made-another-field-and-then-copied` | `clipboard` `saidSeen` `events` |
| says copied before the answer | `put-back-before-the-answer` | `announced` |
| says copied before the answer | `put-back-before-a-refusal` | `announced` |
| sends the event before the attempt | `put-back-before-the-answer` | `events` |
| sends the event before the attempt | `put-back-before-a-refusal` | `events` |
| sends events after it is taken out | `put-back-before-the-answer` | `events` |
| sends events after it is taken out | `put-back-before-a-refusal` | `events` |
| draws the answer after it is put back | `put-back-before-the-answer` | `saidSeen` |
| draws the answer after it is put back | `put-back-before-a-refusal` | `saidSeen` |
| sends the event on the document itself, also once the part is out of the page | `put-back-before-the-answer` | `events` |
| sends the event on the document itself, also once the part is out of the page | `put-back-before-a-refusal` | `events` |
| draws nothing once its script has run | `put-back-before-the-answer` | `drawn` |
| draws nothing once its script has run | `put-back-before-a-refusal` | `drawn` |
| looks only whether it is in the page when the answer comes | `put-back-before-the-answer` | `events` `announced` `saidSeen` |
| looks only whether it is in the page when the answer comes | `put-back-before-a-refusal` | `events` `announced` `saidSeen` `fields` |
| puts the text into a property of the event | `the-page-is-told-of-a-copy` | `notOnEvent` |
| puts the text into a property of the event | `the-page-is-told-of-a-refusal` | `notOnEvent` |
| puts the text into a property of the event | `a-password-field-is-copied` | `notOnEvent` |
| puts the text into a property of the event | `a-refused-password-shows-no-field` | `notOnEvent` |
| puts the text into a property of the event | `a-field-made-a-password-field-after-the-press` | `notOnEvent` |
| puts the text into a property of the event | `a-password-field-at-the-press-counts-after-it-changes` | `notOnEvent` |
| puts the text into a property of the event | `a-field-made-a-password-field-and-then-copied` | `notOnEvent` |
| puts the text into a property of the event | `a-password-field-made-another-field-and-then-copied` | `notOnEvent` |
| puts the text into the event of a copy that worked after the field changed its kind | `a-field-made-a-password-field-and-then-copied` | `events` |
| puts the text into the event of a copy that worked after the field changed its kind | `a-password-field-made-another-field-and-then-copied` | `events` |
| says nothing after a copy | `no-field-copy-that-works-tells-no-text` | `saidSeen` |
| shows no words to sight | `no-field-copy-that-works-tells-no-text` | `saidSeen` |
| sends the event before the attempt | `no-field-set-after-the-press-counts` | `events` |
| puts the text into the event | `no-field-set-after-the-press-counts` | `events` |
| puts the text into the event | `no-field-copy-that-works-tells-no-text` | `events` |
| says ok when the copy failed | `no-field-set-after-the-press-counts` | `events` |
| puts the text into a property of the event | `no-field-refused-says-only-that` | `notOnEvent` |
| puts the text into a property of the event | `no-field-taken-away-after-the-press-still-counts` | `notOnEvent` |
| puts the text into a property of the event | `no-field-set-after-the-press-counts` | `notOnEvent` |
| puts the text into a property of the event | `no-field-copy-that-works-tells-no-text` | `notOnEvent` |
| puts the text into a property of the event only where no-field is set | `no-field-refused-says-only-that` | `notOnEvent` |
| puts the text into a property of the event only where no-field is set | `no-field-taken-away-after-the-press-still-counts` | `notOnEvent` |
| puts the text into a property of the event only where no-field is set | `no-field-set-after-the-press-counts` | `notOnEvent` |
| puts the text into a property of the event only where no-field is set | `no-field-copy-that-works-tells-no-text` | `notOnEvent` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tag or factory, the other steps to the page's own input and
to the driver's clipboard and clock, and `observe` returns the values above. A runner drives each case and judges it. A
JavaScript implementation imports `copyButtonSuite` from `@webeverything/conformance-vectors`. The focus, keys, the
clipboard and what is seen need a real browser; elsewhere report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| CB-1 | `value-copied-exactly` `value-set-by-script-is-not-written-to-the-attribute` `value-set-by-script-before-the-press` `value-attribute-changed-before-the-press` `from-an-element` `from-is-read-at-the-press` `from-a-field-that-the-reader-has-changed` `from-a-field-of-several-lines` `from-a-part-of-the-standard-with-a-value` `from-blocks-makes-no-line-breaks` `from-br-makes-no-line-breaks` `from-an-element-gives-text-and-no-markup` `from-an-id-in-the-same-shadow-root` `from-an-id-outside-the-shadow-root-is-not-found` `value-wins-over-from-and-warns` `value-set-by-script-wins-over-from` `an-empty-value-wins-over-from` `from-a-part-whose-choice-the-reader-has-changed` | what a warning says; other parts with a `value` than the radio group, as each has cases of its own for its value |
| CB-2 | `no-text-at-all` `an-empty-value` `from-names-nothing` `from-an-element-without-text` `blanks-are-text` `value-emptied-after-a-copy` | |
| CB-3 | `copied-and-said` `pressed-with-a-pointer` `pressed-with-space` `said-again-the-second-time` `the-words-go-at-the-next-press` `the-words-go-when-the-focus-leaves` `the-words-go-at-a-press-elsewhere` `no-clock-takes-the-words` `nothing-says-copied-before-the-answer` `copied-once-the-clipboard-answers` `the-older-answer-comes-last-and-is-a-refusal` `the-older-answer-comes-last-and-is-a-yes` `the-older-answer-comes-first` `an-older-refusal-shows-nothing-while-the-newer-is-out` `an-older-yes-leaves-the-standing-field` `the-words-go-when-the-value-attribute-changes` `the-field-goes-when-the-value-attribute-changes` `the-focus-stays-elsewhere-when-the-value-attribute-changes` `the-words-go-when-the-value-set-by-script-changes` `the-field-goes-when-the-value-set-by-script-changes` `the-focus-stays-elsewhere-when-the-value-set-by-script-changes` `the-words-go-when-from-changes` `the-field-goes-when-from-changes` `the-focus-stays-elsewhere-when-from-changes` `the-words-go-when-label-changes` `the-field-goes-when-label-changes` `the-focus-stays-elsewhere-when-label-changes` `the-same-value-set-again-keeps-the-words` `the-same-value-set-again-keeps-the-field` `the-same-from-and-label-set-again-keep-the-field` `a-yes-after-a-change-shows-nothing` `a-refusal-after-a-change-shows-nothing` `a-rewritten-element-leaves-the-words` `a-rewritten-element-leaves-the-field` `a-yes-after-a-value-set-by-script-shows-nothing` `a-refusal-after-from-changes-shows-nothing` `from-set-by-script` `label-set-by-script` `the-button-keeps-its-name-after-a-refusal` `the-button-keeps-its-name-after-an-empty-press` `no-clock-takes-the-field-or-its-words` | what the words mean; how urgently the words are said; a `value` attribute changed while a value set by script holds |
| CB-4 | `refused-shows-the-text-in-a-field` `no-clipboard-shows-the-field` `refused-for-an-element-shows-the-field` `a-long-text-scrolls-inside-the-field` `refused-with-the-focus-nowhere` `the-focus-moved-before-the-refusal-stays` `a-second-refusal-puts-the-new-text-in-the-field` `a-later-press-that-works-takes-the-field-away` `a-later-press-without-focus-gives-the-focus-back` `the-failed-words-stay-while-the-field-stands` `the-failed-words-stay-at-a-press-elsewhere` `escape-takes-the-field` `escape-on-the-button-takes-the-field` `a-dialog-does-not-hear-escape` `a-popover-does-not-hear-escape` `a-drawer-does-not-hear-escape` `a-held-escape-counts-once` `a-second-escape-closes-the-dialog` `escape-without-a-field-is-left-alone` `an-empty-press-takes-the-field` `an-empty-press-without-focus-gives-the-focus-back` `escape-from-elsewhere-leaves-the-field` | a lone carriage return in the field, which may become a line break |
| CB-5 | `the-page-is-told-of-a-copy` `the-page-is-told-of-a-refusal` `taken-out-before-the-answer` `taken-out-before-a-refusal` `put-back-before-the-answer` `put-back-before-a-refusal` | text that the event gives only when one of its methods is called, or through an element that it points to: no key follows those |
| CB-6 | `no-field-refused-says-only-that` `no-field-words-go-when-the-focus-leaves` `the-text-is-nowhere-before-a-press` `the-text-is-nowhere-after-a-copy` `the-text-is-nowhere-while-the-answer-is-out` `no-field-taken-away-after-the-press-still-counts` `no-field-set-after-the-press-counts` `no-field-copy-that-works-tells-no-text` `no-field-set-while-the-field-stands-takes-it` `no-field-set-while-the-focus-is-elsewhere-leaves-it-there` `a-password-field-is-copied` `a-refused-password-shows-no-field` `a-field-made-a-password-field-after-the-press` `a-password-field-at-the-press-counts-after-it-changes` `no-field-set-by-script` `a-field-made-a-password-field-and-then-copied` `a-password-field-made-another-field-and-then-copied` | that the page does not call `no-field` protection: it is a text of the page, and a person reads it; whether the words are said again when `no-field` takes a standing field; a field made a password field while the part's field stands; `value` together with a `from` that names a password field |
| CB-7 | `own-words-in-german` `own-words-of-a-refusal-in-german` `own-words-of-a-refusal-without-a-field-in-german` `own-words-of-nothing-to-copy-in-german` `copied-label-set` `failed-label-set` `failed-label-set-without-a-field` `empty-label-set` `field-label-set` `label-names-the-button` `label-changed-later` `label-taken-away` `the-language-changes-while-the-words-stand` `the-language-changes-while-the-field-stands` `set-words-stay-when-the-language-changes` `words-with-markup-on-the-button` `words-with-markup-after-a-copy` `words-with-markup-after-a-refusal` `copied-label-set-by-script` `failed-label-and-field-label-set-by-script` `empty-label-set-by-script` `the-words-told-follow-the-language` `words-with-markup-of-nothing-to-copy` `words-with-markup-after-a-refusal-without-a-field` | other languages than `en` and `de` |
| CB-8 | `without-script-nothing-is-drawn` | that the text the page shows is still there to select: it is the page's own element |
| PP-3 | `long-words-on-the-button` `long-words-after-a-press` `a-long-word-in-the-field` | that a page hides no word of the part: it is asked of the page |
| PP-4 | `large-enough-to-press` | |
| PP-5 | `readable-on-a-light-page` `readable-on-a-dark-page` `the-colours-of-the-theme` `the-part-names-after-a-copy` `the-part-names-after-a-refusal` | contrast under a theme's own colours, which are the theme's |
