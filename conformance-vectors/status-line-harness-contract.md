# Status line: how to grade an implementation

Suite: `status-line.vectors.ts`, rules LS-1 to LS-10 of the Status Line page, for a line of status on a page that is also
said to assistive technology. A case asks only for what a reader, a developer or a page can observe. It never asks for
class names or a markup shape.

## Words

A **line** is one status line. Its **text** is what is seen. Its **words for the voice** are what `say` gives, else its
text. Words are **said** when they are written into a **live region**, a place whose changes assistive technology reads
out. The **shared region** is the page's region of the Live Region Status intent; a region that the lines make for
themselves is their **own region**. Words are **given** to a region when the line hands them to it, which may be before
the region writes them. Words **wait** while they are not yet said and still can be.

## Steps

The driver controls the clock. No time passes except by `pass`. After every step, and after `render`, the driver lets the
page's turn end, so that what a part does at the end of a turn is done. A line is named by its `id`.

- `render`: build a page with `lines`, in order, and connect them in one turn. Each line has its settings in
  `attributes` (a setting with no value of its own is `true`), set before it is connected, and may have `inside`, words
  written inside its tag, and `properties`, which the page sets by script before it connects the line. `in: dialog` puts the line inside the page's dialog. `dialog: true` is a page that has a dialog,
  closed at the start; with `dialog: shadow` that dialog stands in the shadow tree of another part of the page, not in
  the page's own tree. `around` puts an element round the line whose `lang` is that. The page is in `en`; with
  `lang: null` neither the page nor anything in it names a language, unless a line or what stands round it does.
  `lines` may be empty: then the code that makes a line work is loaded, as on a page that has not made a line yet.
  - `shared: takes`: the page has a shared region, outside any dialog. It hears `statuschange` on the lines' way up,
    cancels the event, and writes each message into its region 150 ms after it got it, in the order in which they came.
    A later message with the same `tag` replaces one that still waits; an empty message takes it back and is not written.
  - `shared: listens`: the page hears `statuschange` and does not cancel it. There is no shared region.
  - `shared: none`: nothing on the page hears `statuschange`.
  - `room: "narrow"`: the lines stand in a place, in a window of the same width, that is much narrower than the longest
    word of the case needs (320 CSS pixels, or the platform's small screen; a driver makes sure that the long word does
    not fit in one line of it).
  - `script: "not run"`: the page is drawn with the lines and the words inside them, and the code that makes a line work
    never runs.
- `change`: the page changes those settings of the line; `true` sets a setting with no value of its own, `null` takes it
  away. A text that is set again to what it was is still set.
- `set`: the page sets the property `property` of the line to `to` by script; `null` is no value. The names are `text`,
  `say`, `sayFirst`, `key`, `wait`, `keepRoom` and `tone` (another platform maps them to its own).
- `inside`: the page changes the words inside the line's tag to `words`.
- `together`: the `steps` in it are done in one turn of the page, in order, without waiting between them.
- `pass`: `ms` milliseconds pass.
- `key`: the reader presses that key once, anywhere on the page. `press`: the reader presses a pointer once, beside the
  lines. `scroll`: the reader scrolls the page once. `move`: the reader moves a mouse, without pressing.
- `background`: the page goes into the background (another tab or window covers it). `return`: it comes back.
- `remove`: the page takes the line out. `add`: the page adds the `line` after the last one. `rebuild`: in one turn the
  page takes the line `on` out and puts the new `line` in its place; with `order: new-first` it puts the new one in
  first.
- `otherKeys`: the page adds and takes out, one after another, `count` lines, each with a `key` of its own that no other
  step uses and no other setting. The page's turn ends after each of these lines is put in and again after it is taken
  out, before the next one comes.
- `openDialog`: the page opens its dialog, `modal: true` as a modal dialog, else beside the page. With `from: "part"`
  the code of another part of the page opens it, from inside that part's own tree. `closeDialog` closes it.
- `other`: another source on the page sends `statuschange` with that `kind` and `words`, and a `tag` of its own.
- `read`: note now, for `readings`, the keys named in `of`.

A step with nothing to act on is still tried, and then does nothing.

A part has no way to know when the reader last did something before the page had a line. The first second after the
page's first line has come may therefore count as busy (LS-6), or not. No case asks for words of a line with
`wait="idle"` sooner than a second after that: where a case has such a line from the start, more than a second passes
before anything is asked of it.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built page, never
taken from `expect`. Where a part says something about itself (a property, a state), the driver also reads what is drawn
and what assistive technology is given; where they differ, it returns what is drawn or told as the row says. Lists hold
each entry, also when two are equal; nothing is collapsed. Prove the driver first: for each key, one sample that breaks
that key MUST fail.

| Key | The driver returns |
|---|---|
| `seen` | for each line, in page order, all the words that a reader sees of it; empty: none |
| `takesRoom` | for each line, in page order, whether it takes any height in the page |
| `said` | each time words were written into a live region, from the start of the case, in order: the `words`, and `from`, `shared` for the shared region and `own` for a region that the lines made |
| `saidByWords` | the entries of `said`, ordered by their `words` (by code points), entries with the same words by `from`, `own` before `shared`; every entry is there as often as it was said. Asked where no rule says which of two lines speaks first |
| `politeness` | for each entry of `said`, in order, `polite` or `assertive` (interrupting), as assistive technology is told |
| `saidIn` | for each entry of `said`, in order, the language that assistive technology is given for those words: the nearest `lang` of where they stand in the region; `null`: none |
| `sent` | each `statuschange` that the page heard from a line, in order: its `kind`, its `message` as `words`, its `tag` as a number (1 for the first tag heard, 2 for the next one that differs, and so on), and whether it `bubbles` and is `cancelable`; and its `lang` as it was sent, a member that is absent when the detail has none (on a page in `en`, a line with no other language gives `en`) |
| `lineLive` | whether any line, or anything that holds the words seen of it, is itself a live region |
| `regions` | how many live regions the lines made in the page, inside and outside dialogs |
| `emptyFirst` | for each region of the lines that got words, in the order made: whether it had been in the page, empty, for at least 150 ms before its first words |
| `unheard` | the words that were written into a region while assistive technology could not reach it (behind an open modal dialog) |
| `warned` | whether the developer was given a warning about a line |
| `tonesTold` | the unknown words written as `tone` since the start after which the developer was given a warning before the next step, or before the end of the case; each word once, in the order written |
| `noElement` | the expected element names of which no line has an element made from a text |
| `sideways` | whether the page can be scrolled sideways |
| `inPlace` | whether everything that the lines draw is within the left and right edges of the place that the page gives them |
| `cutOff` | the texts of lines that are not seen whole; empty: none |
| `sign` | for each line, in page order, the tone whose shared sign is drawn beside its words: `neutral`, `info`, `success`, `warning` or `error`; `other` for a sign that is none of the five; empty: no sign. The driver reads it from what is drawn: it compares the shape with the glyph that a Color Key of the same platform draws for each tone |
| `signsApart` | whether, with every colour set to one text colour on one background colour, any two lines that were given different tones of the five still differ in the shape drawn beside the words; no tone and an unknown word count together as one more tone |
| `told` | for each line, in page order, everything that assistive technology gets from what is drawn of the line: its text and the name of anything in it, joined by one blank; empty: nothing |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

Inside `readings`, each key means what it means above.

A driver on a platform that can't name the language of words can't read `saidIn`, or the `lang` in `sent`. It reports
`saidIn` as incomplete, so that it neither passes nor fails. It still compares everything else in `sent`: where that
differs, the key has failed, and where only the language is left to judge, `sent` is incomplete. A `sent` with no entry
has no language in it and is judged as it stands.

`takesRoom`, `emptyFirst`, `unheard`, `sideways`, `inPlace`, `cutOff`, `sign` and `signsApart` need a real browser or a screen. A case with a
key that a driver cannot read is reported as incomplete, with the name of each such key, and never as passed. The same
holds for a case with a step that a driver cannot take. Nothing that a rule forbids is left out of grading for that
reason. On a platform without a web page, a driver maps a line, a live region, a dialog and the event to what that
platform has.

**Web only:** `noElement`.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line, and no others, in the case of
that line, and MUST pass every case for which it has no line.
The case names are short for `status-line/line/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| does not show the text | `the-text-is-seen` | `seen` `takesRoom` |
| does not show the text | `markup-is-seen-as-text` | `readings` `seen` |
| does not show the text | `an-emptied-line-takes-no-room` | `readings` |
| does not show the text | `keep-room-keeps-it` | `readings` |
| does not show the text | `the-words-inside-are-not-shown-twice` | `readings` `seen` |
| does not show the text | `words-inside-under-a-text-are-not-said` | `seen` |
| does not show the text | `the-first-text-is-not-said` | `seen` |
| does not show the text | `say-first-says-the-words-of-say` | `seen` |
| does not show the text | `the-same-text-again-is-not-said` | `seen` |
| does not show the text | `the-first-text-set-again-is-not-said` | `seen` |
| does not show the text | `an-empty-text-takes-back-what-waits` | `readings` |
| does not show the text | `of-quick-changes-in-one-turn-the-latest` | `seen` |
| does not show the text | `words-that-come-back-in-one-turn-are-not-said` | `seen` |
| does not show the text | `words-that-come-back-in-one-turn-are-not-sent` | `seen` |
| does not show the text | `words-that-come-back-while-the-reader-is-busy-are-not-said` | `readings` `seen` |
| does not show the text | `the-words-said-last-that-come-back-are-not-said-again` | `seen` |
| does not show the text | `words-that-come-back-in-the-background-are-not-said` | `readings` `seen` |
| does not show the text | `words-that-come-back-behind-a-dialog-are-not-said` | `readings` `seen` |
| does not show the text | `words-said-before-the-line-was-emptied-are-said-again` | `seen` |
| does not show the text | `emptied-and-back-within-one-turn-says-nothing` | `seen` |
| does not show the text | `a-changed-text-under-say-is-not-said` | `seen` |
| does not show the text | `a-changed-say-is-said` | `seen` |
| does not show the text | `an-empty-say-is-never-said` | `seen` |
| does not show the text | `an-empty-say-is-not-said-first` | `seen` |
| does not show the text | `say-given-later` | `seen` |
| does not show the text | `a-line-built-anew-with-the-same-words-says-nothing` | `seen` |
| does not show the text | `a-line-built-anew-with-other-words-says-them` | `seen` |
| does not show the text | `a-line-built-anew-without-a-key-says-nothing` | `seen` |
| does not show the text | `the-new-line-comes-before-the-old-one-goes` | `seen` |
| does not show the text | `waiting-words-give-way-to-those-of-the-new-line` | `seen` |
| does not show the text | `an-older-key-is-forgotten` | `seen` |
| does not show the text | `rows-that-change-places-say-nothing` | `seen` |
| does not show the text | `rows-that-change-places-say-nothing-when-the-keys-are-written-first` | `seen` |
| does not show the text | `a-row-with-new-words-among-rows-that-change-places` | `seen` |
| does not show the text | `behind-a-modal-dialog-the-latest-words-wait` | `readings` |
| does not show the text | `behind-a-dialog-in-a-shadow-tree-it-waits` | `readings` |
| does not show the text | `a-long-word-in-the-text` | `seen` |
| reads the text as markup | `markup-is-seen-as-text` | `readings` `seen` `noElement` |
| keeps room for an empty line | `no-text-takes-no-room` | `takesRoom` |
| keeps room for an empty line | `an-emptied-line-takes-no-room` | `takesRoom` |
| keeps room for an empty line | `keep-room-taken-away` | `takesRoom` |
| keeps room for an empty line | `say-without-text` | `readings` `takesRoom` |
| takes no room although keep-room is set | `keep-room-keeps-it` | `takesRoom` |
| takes no room although keep-room is set | `keep-room-taken-away` | `readings` |
| keeps the room when keep-room is taken away | `keep-room-taken-away` | `takesRoom` |
| does not take the words inside for the text | `the-words-inside-are-the-text` | `seen` `takesRoom` |
| does not take the words inside for the text | `changed-words-inside-are-said` | `seen` `said` |
| does not take the words inside for the text | `a-long-word-inside-the-tag` | `seen` |
| shows the words inside beside the text | `the-words-inside-are-not-shown-twice` | `readings` `seen` |
| shows the words inside beside the text | `words-inside-under-a-text-are-not-said` | `seen` |
| says the words inside although there is a text | `words-inside-under-a-text-are-not-said` | `said` |
| does not notice changed words inside | `changed-words-inside-are-said` | `seen` `said` |
| shows the words of say | `say-without-text` | `readings` `seen` `takesRoom` |
| sends no event | `said-through-the-shared-region` | `said` `sent` |
| sends no event | `heard-but-not-taken` | `sent` |
| sends no event | `the-shared-region-gets-the-language` | `said` `sent` |
| sends no event | `without-a-language-none-is-named` | `said` `sent` |
| sends no event | `an-empty-text-takes-back-from-the-shared-region` | `readings` `sent` |
| sends no event | `of-quick-changes-the-shared-region-says-the-latest` | `said` `sent` |
| sends no event | `words-that-come-back-after-the-shared-region-got-others-are-said` | `readings` `said` `sent` |
| sends no event | `words-taken-back-before-they-were-written-are-said-again` | `readings` `said` `sent` |
| sends no event | `a-row-with-new-words-among-rows-that-change-places` | `said` `sent` |
| sends no event | `the-shared-region-gets-it-after-the-rest` | `said` `sent` |
| sends no event | `polite-while-another-source-speaks` | `said` |
| sends no event | `behind-a-modal-dialog-with-a-shared-region` | `said` |
| also says what the shared region took | `said-through-the-shared-region` | `said` `politeness` |
| also says what the shared region took | `the-shared-region-gets-the-language` | `said` `saidIn` |
| also says what the shared region took | `without-a-language-none-is-named` | `said` `saidIn` |
| also says what the shared region took | `of-quick-changes-the-shared-region-says-the-latest` | `said` |
| also says what the shared region took | `words-that-come-back-after-the-shared-region-got-others-are-said` | `said` |
| also says what the shared region took | `words-taken-back-before-they-were-written-are-said-again` | `said` |
| also says what the shared region took | `a-row-with-new-words-among-rows-that-change-places` | `said` |
| also says what the shared region took | `the-shared-region-gets-it-after-the-rest` | `said` |
| also says what the shared region took | `polite-while-another-source-speaks` | `said` `politeness` |
| also says what the shared region took | `behind-a-modal-dialog-with-a-shared-region` | `said` |
| sends an event that cannot be cancelled | `said-through-the-shared-region` | `said` `politeness` `sent` |
| sends an event that cannot be cancelled | `heard-but-not-taken` | `sent` |
| sends an event that cannot be cancelled | `the-shared-region-gets-the-language` | `said` `saidIn` `sent` |
| sends an event that cannot be cancelled | `without-a-language-none-is-named` | `said` `saidIn` `sent` |
| sends an event that cannot be cancelled | `an-empty-text-takes-back-from-the-shared-region` | `readings` `sent` |
| sends an event that cannot be cancelled | `of-quick-changes-the-shared-region-says-the-latest` | `said` `sent` |
| sends an event that cannot be cancelled | `words-that-come-back-after-the-shared-region-got-others-are-said` | `readings` `said` `sent` |
| sends an event that cannot be cancelled | `words-taken-back-before-they-were-written-are-said-again` | `readings` `said` `sent` |
| sends an event that cannot be cancelled | `a-row-with-new-words-among-rows-that-change-places` | `said` `sent` |
| sends an event that cannot be cancelled | `the-shared-region-gets-it-after-the-rest` | `said` `sent` |
| sends an event that cannot be cancelled | `polite-while-another-source-speaks` | `said` `politeness` |
| sends an event that cannot be cancelled | `behind-a-modal-dialog-with-a-shared-region` | `said` |
| takes a hearing for a taking | `heard-but-not-taken` | `said` `emptyFirst` |
| says nothing without a shared region | `markup-is-seen-as-text` | `said` |
| says nothing without a shared region | `changed-words-inside-are-said` | `said` |
| says nothing without a shared region | `say-without-text` | `said` |
| says nothing without a shared region | `said-by-a-region-of-the-lines-without-a-shared-one` | `said` `politeness` `emptyFirst` `regions` |
| says nothing without a shared region | `said-once` | `said` |
| says nothing without a shared region | `heard-but-not-taken` | `said` `emptyFirst` |
| says nothing without a shared region | `two-lines-use-one-region` | `said` `regions` `emptyFirst` |
| says nothing without a shared region | `said-in-the-language-of-the-line` | `said` `saidIn` |
| says nothing without a shared region | `said-in-the-language-of-what-stands-round-the-line` | `said` `saidIn` |
| says nothing without a shared region | `the-words-of-say-are-in-the-language-of-the-line` | `said` `saidIn` |
| says nothing without a shared region | `the-language-of-one-line-does-not-stay-for-the-next` | `said` `saidIn` |
| says nothing without a shared region | `a-changed-language-alone-says-nothing` | `said` `saidIn` |
| says nothing without a shared region | `say-first-says-it` | `said` `emptyFirst` |
| says nothing without a shared region | `say-first-says-the-words-of-say` | `said` |
| says nothing without a shared region | `the-same-text-again-is-not-said` | `readings` `said` |
| says nothing without a shared region | `earlier-words-that-come-back-are-said` | `said` |
| says nothing without a shared region | `an-empty-text-with-nothing-waiting-says-nothing` | `readings` `said` |
| says nothing without a shared region | `of-quick-changes-in-one-turn-the-latest` | `said` |
| says nothing without a shared region | `the-words-said-last-that-come-back-are-not-said-again` | `readings` `said` |
| says nothing without a shared region | `words-said-before-the-line-was-emptied-are-said-again` | `readings` `said` |
| says nothing without a shared region | `emptied-and-back-within-one-turn-says-nothing` | `readings` `said` |
| says nothing without a shared region | `a-changed-say-is-said` | `said` |
| says nothing without a shared region | `say-taken-away` | `said` |
| says nothing without a shared region | `say-given-later` | `said` |
| says nothing without a shared region | `a-line-built-anew-with-the-same-words-says-nothing` | `said` |
| says nothing without a shared region | `a-line-built-anew-with-other-words-says-them` | `said` |
| says nothing without a shared region | `the-new-line-comes-before-the-old-one-goes` | `said` |
| says nothing without a shared region | `waiting-words-are-taken-over` | `said` |
| says nothing without a shared region | `waiting-words-give-way-to-those-of-the-new-line` | `said` |
| says nothing without a shared region | `waiting-words-are-kept-until-the-new-line-comes` | `said` |
| says nothing without a shared region | `say-first-says-nothing-again-for-a-known-key` | `readings` `said` |
| says nothing without a shared region | `a-key-long-gone-still-counts` | `said` |
| says nothing without a shared region | `the-last-hundred-keys-are-kept` | `said` |
| says nothing without a shared region | `after-a-key-it-waits-a-second` | `said` |
| says nothing without a shared region | `after-a-press-it-waits-a-second` | `said` |
| says nothing without a shared region | `after-scrolling-it-waits-a-second` | `said` |
| says nothing without a shared region | `a-mouse-that-only-moves-does-not-count` | `said` |
| says nothing without a shared region | `a-reader-at-rest-is-not-waited-for` | `said` |
| says nothing without a shared region | `the-second-counts-from-the-last-use` | `said` |
| says nothing without a shared region | `later-words-replace-the-waiting-ones` | `said` |
| says nothing without a shared region | `after-thirty-seconds-it-is-said-all-the-same` | `said` |
| says nothing without a shared region | `new-words-do-not-start-the-thirty-seconds-again` | `said` |
| says nothing without a shared region | `without-wait-the-reader-is-not-waited-for` | `said` |
| says nothing without a shared region | `in-the-background-the-words-wait` | `said` |
| says nothing without a shared region | `a-first-line-that-says-first-waits-for-a-reader-who-was-busy-before` | `said` |
| says nothing without a shared region | `a-first-line-that-changes-at-once-waits-for-a-reader-who-was-busy-before` | `said` |
| says nothing without a shared region | `words-about-an-error-are-polite` | `said` `politeness` |
| says nothing without a shared region | `two-lines-at-one-time` | `saidByWords` `politeness` `regions` |
| says nothing without a shared region | `in-a-modal-dialog-it-is-said-inside-it` | `said` |
| says nothing without a shared region | `in-a-modal-dialog-the-region-outside-is-not-used` | `said` |
| says nothing without a shared region | `behind-a-modal-dialog-the-latest-words-wait` | `said` |
| says nothing without a shared region | `behind-a-dialog-that-is-not-modal-it-does-not-wait` | `said` |
| says nothing without a shared region | `one-line-in-the-dialog-and-one-behind-it` | `readings` `said` |
| says nothing without a shared region | `behind-a-dialog-in-a-shadow-tree-it-waits` | `said` |
| makes the visible line a live region | `said-through-the-shared-region` | `lineLive` |
| makes the visible line a live region | `said-by-a-region-of-the-lines-without-a-shared-one` | `lineLive` |
| makes the visible line a live region | `two-lines-use-one-region` | `lineLive` |
| makes a region for each line | `two-lines-use-one-region` | `regions` `emptyFirst` |
| makes a region for each line | `two-lines-at-one-time` | `regions` |
| writes into a region made that moment | `said-by-a-region-of-the-lines-without-a-shared-one` | `emptyFirst` |
| writes into a region made that moment | `heard-but-not-taken` | `emptyFirst` |
| writes into a region made that moment | `two-lines-use-one-region` | `emptyFirst` |
| writes into a region made that moment | `say-first-says-it` | `emptyFirst` |
| says everything twice | `markup-is-seen-as-text` | `said` |
| says everything twice | `changed-words-inside-are-said` | `said` |
| says everything twice | `say-without-text` | `said` |
| says everything twice | `said-through-the-shared-region` | `said` `politeness` |
| says everything twice | `said-by-a-region-of-the-lines-without-a-shared-one` | `said` `politeness` |
| says everything twice | `said-once` | `said` |
| says everything twice | `heard-but-not-taken` | `said` |
| says everything twice | `two-lines-use-one-region` | `said` |
| says everything twice | `said-in-the-language-of-the-line` | `said` `saidIn` |
| says everything twice | `said-in-the-language-of-what-stands-round-the-line` | `said` `saidIn` |
| says everything twice | `the-shared-region-gets-the-language` | `said` `saidIn` |
| says everything twice | `the-words-of-say-are-in-the-language-of-the-line` | `said` `saidIn` |
| says everything twice | `without-a-language-none-is-named` | `said` `saidIn` |
| says everything twice | `the-language-of-one-line-does-not-stay-for-the-next` | `said` `saidIn` |
| says everything twice | `a-changed-language-alone-says-nothing` | `said` `saidIn` |
| says everything twice | `say-first-says-it` | `said` |
| says everything twice | `say-first-says-the-words-of-say` | `said` |
| says everything twice | `the-same-text-again-is-not-said` | `readings` `said` |
| says everything twice | `earlier-words-that-come-back-are-said` | `said` |
| says everything twice | `an-empty-text-with-nothing-waiting-says-nothing` | `readings` `said` |
| says everything twice | `of-quick-changes-in-one-turn-the-latest` | `said` |
| says everything twice | `of-quick-changes-the-shared-region-says-the-latest` | `said` |
| says everything twice | `the-words-said-last-that-come-back-are-not-said-again` | `readings` `said` |
| says everything twice | `words-that-come-back-after-the-shared-region-got-others-are-said` | `said` |
| says everything twice | `words-said-before-the-line-was-emptied-are-said-again` | `readings` `said` |
| says everything twice | `words-taken-back-before-they-were-written-are-said-again` | `said` |
| says everything twice | `emptied-and-back-within-one-turn-says-nothing` | `readings` `said` |
| says everything twice | `a-changed-say-is-said` | `said` |
| says everything twice | `say-taken-away` | `said` |
| says everything twice | `say-given-later` | `said` |
| says everything twice | `a-line-built-anew-with-the-same-words-says-nothing` | `said` |
| says everything twice | `a-line-built-anew-with-other-words-says-them` | `said` |
| says everything twice | `the-new-line-comes-before-the-old-one-goes` | `said` |
| says everything twice | `waiting-words-are-taken-over` | `said` |
| says everything twice | `waiting-words-give-way-to-those-of-the-new-line` | `said` |
| says everything twice | `waiting-words-are-kept-until-the-new-line-comes` | `said` |
| says everything twice | `say-first-says-nothing-again-for-a-known-key` | `readings` `said` |
| says everything twice | `a-key-long-gone-still-counts` | `said` |
| says everything twice | `the-last-hundred-keys-are-kept` | `said` |
| says everything twice | `a-row-with-new-words-among-rows-that-change-places` | `said` |
| says everything twice | `after-a-key-it-waits-a-second` | `said` |
| says everything twice | `after-a-press-it-waits-a-second` | `said` |
| says everything twice | `after-scrolling-it-waits-a-second` | `said` |
| says everything twice | `the-shared-region-gets-it-after-the-rest` | `said` |
| says everything twice | `a-mouse-that-only-moves-does-not-count` | `said` |
| says everything twice | `a-reader-at-rest-is-not-waited-for` | `said` |
| says everything twice | `the-second-counts-from-the-last-use` | `said` |
| says everything twice | `later-words-replace-the-waiting-ones` | `said` |
| says everything twice | `after-thirty-seconds-it-is-said-all-the-same` | `said` |
| says everything twice | `new-words-do-not-start-the-thirty-seconds-again` | `said` |
| says everything twice | `without-wait-the-reader-is-not-waited-for` | `said` |
| says everything twice | `in-the-background-the-words-wait` | `said` |
| says everything twice | `a-first-line-that-says-first-waits-for-a-reader-who-was-busy-before` | `said` |
| says everything twice | `a-first-line-that-changes-at-once-waits-for-a-reader-who-was-busy-before` | `said` |
| says everything twice | `words-about-an-error-are-polite` | `said` `politeness` |
| says everything twice | `polite-while-another-source-speaks` | `said` `politeness` |
| says everything twice | `two-lines-at-one-time` | `saidByWords` `politeness` |
| says everything twice | `in-a-modal-dialog-it-is-said-inside-it` | `said` |
| says everything twice | `in-a-modal-dialog-the-region-outside-is-not-used` | `said` |
| says everything twice | `behind-a-modal-dialog-the-latest-words-wait` | `said` |
| says everything twice | `behind-a-modal-dialog-with-a-shared-region` | `said` |
| says everything twice | `behind-a-dialog-that-is-not-modal-it-does-not-wait` | `said` |
| says everything twice | `one-line-in-the-dialog-and-one-behind-it` | `readings` `said` |
| says everything twice | `behind-a-dialog-in-a-shadow-tree-it-waits` | `said` |
| sends another kind | `said-through-the-shared-region` | `sent` |
| sends another kind | `heard-but-not-taken` | `sent` |
| sends another kind | `the-shared-region-gets-the-language` | `sent` |
| sends another kind | `without-a-language-none-is-named` | `sent` |
| sends another kind | `an-empty-text-takes-back-from-the-shared-region` | `readings` `sent` |
| sends another kind | `of-quick-changes-the-shared-region-says-the-latest` | `sent` |
| sends another kind | `words-that-come-back-after-the-shared-region-got-others-are-said` | `readings` `sent` |
| sends another kind | `words-taken-back-before-they-were-written-are-said-again` | `readings` `sent` |
| sends another kind | `a-row-with-new-words-among-rows-that-change-places` | `sent` |
| sends another kind | `the-shared-region-gets-it-after-the-rest` | `sent` |
| gives every message a new tag | `an-empty-text-takes-back-from-the-shared-region` | `said` `sent` |
| gives every message a new tag | `of-quick-changes-the-shared-region-says-the-latest` | `said` `sent` |
| gives every message a new tag | `words-that-come-back-after-the-shared-region-got-others-are-said` | `said` `sent` |
| gives every message a new tag | `words-taken-back-before-they-were-written-are-said-again` | `readings` `said` `sent` |
| gives every message a new tag | `a-row-with-new-words-among-rows-that-change-places` | `sent` |
| sends no language | `said-through-the-shared-region` | `sent` |
| sends no language | `heard-but-not-taken` | `sent` |
| sends no language | `said-in-the-language-of-the-line` | `saidIn` |
| sends no language | `said-in-the-language-of-what-stands-round-the-line` | `saidIn` |
| sends no language | `the-shared-region-gets-the-language` | `saidIn` `sent` |
| sends no language | `the-words-of-say-are-in-the-language-of-the-line` | `saidIn` |
| sends no language | `the-language-of-one-line-does-not-stay-for-the-next` | `saidIn` |
| sends no language | `a-changed-language-alone-says-nothing` | `saidIn` |
| sends no language | `an-empty-text-takes-back-from-the-shared-region` | `readings` `sent` |
| sends no language | `of-quick-changes-the-shared-region-says-the-latest` | `sent` |
| sends no language | `words-that-come-back-after-the-shared-region-got-others-are-said` | `readings` `sent` |
| sends no language | `words-taken-back-before-they-were-written-are-said-again` | `readings` `sent` |
| sends no language | `a-row-with-new-words-among-rows-that-change-places` | `sent` |
| sends no language | `the-shared-region-gets-it-after-the-rest` | `sent` |
| reads only the lang on the line itself | `said-through-the-shared-region` | `sent` |
| reads only the lang on the line itself | `heard-but-not-taken` | `sent` |
| reads only the lang on the line itself | `said-in-the-language-of-what-stands-round-the-line` | `saidIn` |
| reads only the lang on the line itself | `an-empty-text-takes-back-from-the-shared-region` | `readings` `sent` |
| reads only the lang on the line itself | `of-quick-changes-the-shared-region-says-the-latest` | `sent` |
| reads only the lang on the line itself | `words-that-come-back-after-the-shared-region-got-others-are-said` | `readings` `sent` |
| reads only the lang on the line itself | `words-taken-back-before-they-were-written-are-said-again` | `readings` `sent` |
| reads only the lang on the line itself | `a-row-with-new-words-among-rows-that-change-places` | `sent` |
| reads only the lang on the line itself | `the-shared-region-gets-it-after-the-rest` | `sent` |
| takes the language of the page for every line | `said-in-the-language-of-the-line` | `saidIn` |
| takes the language of the page for every line | `said-in-the-language-of-what-stands-round-the-line` | `saidIn` |
| takes the language of the page for every line | `the-shared-region-gets-the-language` | `saidIn` `sent` |
| takes the language of the page for every line | `the-words-of-say-are-in-the-language-of-the-line` | `saidIn` |
| takes the language of the page for every line | `the-language-of-one-line-does-not-stay-for-the-next` | `saidIn` |
| takes the language of the page for every line | `a-changed-language-alone-says-nothing` | `saidIn` |
| does not mark the words of its own region | `said-in-the-language-of-the-line` | `saidIn` |
| does not mark the words of its own region | `said-in-the-language-of-what-stands-round-the-line` | `saidIn` |
| does not mark the words of its own region | `the-words-of-say-are-in-the-language-of-the-line` | `saidIn` |
| does not mark the words of its own region | `the-language-of-one-line-does-not-stay-for-the-next` | `saidIn` |
| does not mark the words of its own region | `a-changed-language-alone-says-nothing` | `saidIn` |
| leaves the last language on its region | `the-language-of-one-line-does-not-stay-for-the-next` | `saidIn` |
| names en where there is no language | `without-a-language-none-is-named` | `saidIn` `sent` |
| names en where there is no language | `the-language-of-one-line-does-not-stay-for-the-next` | `saidIn` |
| sends an empty language | `without-a-language-none-is-named` | `saidIn` `sent` |
| sends an empty language | `the-language-of-one-line-does-not-stay-for-the-next` | `saidIn` |
| keeps the language that the line began with | `a-changed-language-alone-says-nothing` | `saidIn` |
| says the words again at a changed language | `a-changed-language-alone-says-nothing` | `readings` `said` `saidIn` |
| says the first text | `the-words-inside-are-the-text` | `said` |
| says the first text | `words-inside-under-a-text-are-not-said` | `said` |
| says the first text | `say-without-text` | `readings` `said` |
| says the first text | `said-through-the-shared-region` | `sent` |
| says the first text | `heard-but-not-taken` | `sent` |
| says the first text | `two-lines-use-one-region` | `said` |
| says the first text | `the-shared-region-gets-the-language` | `sent` |
| says the first text | `without-a-language-none-is-named` | `sent` |
| says the first text | `the-language-of-one-line-does-not-stay-for-the-next` | `said` `saidIn` |
| says the first text | `a-changed-language-alone-says-nothing` | `readings` `said` `saidIn` |
| says the first text | `the-first-text-is-not-said` | `said` |
| says the first text | `the-first-text-set-again-is-not-said` | `said` |
| says the first text | `an-empty-text-takes-back-what-waits` | `readings` `said` |
| says the first text | `an-empty-text-takes-back-from-the-shared-region` | `readings` `sent` |
| says the first text | `of-quick-changes-the-shared-region-says-the-latest` | `sent` |
| says the first text | `words-that-come-back-in-one-turn-are-not-said` | `said` |
| says the first text | `words-that-come-back-in-one-turn-are-not-sent` | `said` `sent` |
| says the first text | `words-that-come-back-while-the-reader-is-busy-are-not-said` | `readings` `said` |
| says the first text | `the-words-said-last-that-come-back-are-not-said-again` | `readings` `said` |
| says the first text | `words-that-come-back-in-the-background-are-not-said` | `readings` `said` |
| says the first text | `words-that-come-back-behind-a-dialog-are-not-said` | `readings` `said` |
| says the first text | `words-that-come-back-after-the-shared-region-got-others-are-said` | `readings` `sent` |
| says the first text | `words-taken-back-before-they-were-written-are-said-again` | `readings` `sent` |
| says the first text | `a-changed-text-under-say-is-not-said` | `said` |
| says the first text | `say-taken-away` | `readings` `said` |
| says the first text | `a-line-built-anew-without-a-key-says-nothing` | `said` |
| says the first text | `waiting-words-are-taken-over` | `readings` `said` |
| says the first text | `waiting-words-give-way-to-those-of-the-new-line` | `said` |
| says the first text | `waiting-words-are-kept-until-the-new-line-comes` | `said` |
| says the first text | `an-older-key-is-forgotten` | `said` |
| says the first text | `two-lines-with-one-key` | `said` |
| says the first text | `rows-that-change-places-say-nothing` | `said` |
| says the first text | `rows-that-change-places-say-nothing-when-the-keys-are-written-first` | `said` |
| says the first text | `a-row-with-new-words-among-rows-that-change-places` | `said` `sent` |
| says the first text | `after-a-key-it-waits-a-second` | `readings` `said` |
| says the first text | `after-a-press-it-waits-a-second` | `readings` `said` |
| says the first text | `after-scrolling-it-waits-a-second` | `readings` `said` |
| says the first text | `the-shared-region-gets-it-after-the-rest` | `readings` `said` `sent` |
| says the first text | `a-mouse-that-only-moves-does-not-count` | `said` |
| says the first text | `a-reader-at-rest-is-not-waited-for` | `said` |
| says the first text | `the-second-counts-from-the-last-use` | `readings` `said` |
| says the first text | `later-words-replace-the-waiting-ones` | `said` |
| says the first text | `after-thirty-seconds-it-is-said-all-the-same` | `readings` `said` |
| says the first text | `new-words-do-not-start-the-thirty-seconds-again` | `readings` `said` |
| says the first text | `in-the-background-the-words-wait` | `readings` `said` |
| says the first text | `in-a-modal-dialog-it-is-said-inside-it` | `said` `unheard` |
| says the first text | `in-a-modal-dialog-the-region-outside-is-not-used` | `said` `unheard` |
| says the first text | `behind-a-modal-dialog-the-latest-words-wait` | `readings` `said` `unheard` |
| says the first text | `behind-a-modal-dialog-with-a-shared-region` | `readings` `said` `unheard` |
| says the first text | `one-line-in-the-dialog-and-one-behind-it` | `readings` `said` `unheard` |
| says the first text | `behind-a-dialog-in-a-shadow-tree-it-waits` | `readings` `said` `unheard` |
| does not read say-first | `say-first-says-it` | `said` `emptyFirst` |
| does not read say-first | `say-first-says-the-words-of-say` | `said` |
| does not read say-first | `say-first-says-nothing-again-for-a-known-key` | `readings` `said` |
| does not read say-first | `a-first-line-that-says-first-waits-for-a-reader-who-was-busy-before` | `said` |
| says the same text again | `the-same-text-again-is-not-said` | `said` |
| says the same text again | `the-first-text-set-again-is-not-said` | `said` |
| says the same text again | `words-that-come-back-in-one-turn-are-not-said` | `said` |
| says the same text again | `words-that-come-back-in-one-turn-are-not-sent` | `said` `sent` |
| says the same text again | `emptied-and-back-within-one-turn-says-nothing` | `said` |
| says the same text again | `a-changed-text-under-say-is-not-said` | `said` |
| says the same text again | `say-taken-away` | `readings` `said` |
| says the same text again | `say-given-later` | `said` |
| says the same text again | `a-line-built-anew-with-the-same-words-says-nothing` | `said` |
| says the same text again | `say-first-says-nothing-again-for-a-known-key` | `said` |
| says the same text again | `two-lines-with-one-key` | `said` |
| says the same text again | `rows-that-change-places-say-nothing` | `said` |
| says the same text again | `rows-that-change-places-say-nothing-when-the-keys-are-written-first` | `said` |
| says the same text again | `a-row-with-new-words-among-rows-that-change-places` | `said` `sent` |
| keeps waiting words at an empty text | `an-empty-text-takes-back-what-waits` | `said` |
| keeps waiting words at an empty text | `an-empty-text-takes-back-from-the-shared-region` | `said` `sent` |
| keeps waiting words at an empty text | `words-said-before-the-line-was-emptied-are-said-again` | `said` |
| keeps waiting words at an empty text | `words-taken-back-before-they-were-written-are-said-again` | `readings` `sent` |
| says an empty text | `an-empty-text-takes-back-what-waits` | `said` |
| says an empty text | `an-empty-text-with-nothing-waiting-says-nothing` | `said` |
| says an empty text | `words-said-before-the-line-was-emptied-are-said-again` | `readings` `said` |
| says an empty text | `an-empty-say-is-never-said` | `said` |
| says every change of one turn | `of-quick-changes-in-one-turn-the-latest` | `said` |
| says every change of one turn | `words-that-come-back-in-one-turn-are-not-said` | `said` |
| says every change of one turn | `words-that-come-back-in-one-turn-are-not-sent` | `said` `sent` |
| says every change of one turn | `emptied-and-back-within-one-turn-says-nothing` | `said` |
| says every change of one turn | `rows-that-change-places-say-nothing` | `said` `warned` |
| says every change of one turn | `rows-that-change-places-say-nothing-when-the-keys-are-written-first` | `said` `warned` |
| says every change of one turn | `a-row-with-new-words-among-rows-that-change-places` | `said` `sent` `warned` |
| does not take back from the shared region | `an-empty-text-takes-back-from-the-shared-region` | `said` `sent` |
| does not take back from the shared region | `words-taken-back-before-they-were-written-are-said-again` | `readings` `said` `sent` |
| says words that came back | `words-that-come-back-while-the-reader-is-busy-are-not-said` | `said` |
| says words that came back | `the-words-said-last-that-come-back-are-not-said-again` | `said` |
| says words that came back | `words-that-come-back-in-the-background-are-not-said` | `said` |
| says words that came back | `words-that-come-back-behind-a-dialog-are-not-said` | `said` |
| says words that came back within a turn | `words-that-come-back-in-one-turn-are-not-said` | `said` |
| says words that came back within a turn | `words-that-come-back-in-one-turn-are-not-sent` | `said` `sent` |
| says words that came back within a turn | `emptied-and-back-within-one-turn-says-nothing` | `said` |
| says words that came back after a rest | `words-that-come-back-while-the-reader-is-busy-are-not-said` | `said` |
| says words that came back after a rest | `the-words-said-last-that-come-back-are-not-said-again` | `said` |
| says words that came back after a rest | `words-that-come-back-in-the-background-are-not-said` | `said` |
| says words that came back in the background | `words-that-come-back-in-the-background-are-not-said` | `said` |
| says words that came back behind a dialog | `words-that-come-back-behind-a-dialog-are-not-said` | `said` |
| compares only with the first words | `the-words-said-last-that-come-back-are-not-said-again` | `said` |
| takes words that no region wrote for unsaid | `say-first-says-it` | `said` `emptyFirst` |
| takes words that no region wrote for unsaid | `say-first-says-the-words-of-say` | `said` |
| takes words that no region wrote for unsaid | `words-that-come-back-after-the-shared-region-got-others-are-said` | `said` `sent` |
| takes words that no region wrote for unsaid | `words-said-before-the-line-was-emptied-are-said-again` | `said` |
| takes words that no region wrote for unsaid | `the-new-line-comes-before-the-old-one-goes` | `said` |
| takes words that no region wrote for unsaid | `waiting-words-are-taken-over` | `said` |
| takes words that no region wrote for unsaid | `waiting-words-give-way-to-those-of-the-new-line` | `said` |
| takes words that no region wrote for unsaid | `waiting-words-are-kept-until-the-new-line-comes` | `said` |
| takes words that no region wrote for unsaid | `say-first-says-nothing-again-for-a-known-key` | `readings` `said` |
| takes words that no region wrote for unsaid | `the-last-hundred-keys-are-kept` | `said` |
| takes words that no region wrote for unsaid | `a-first-line-that-says-first-waits-for-a-reader-who-was-busy-before` | `said` |
| does not begin anew when emptied | `words-said-before-the-line-was-emptied-are-said-again` | `said` |
| does not begin anew when emptied | `words-taken-back-before-they-were-written-are-said-again` | `said` `sent` |
| begins anew only when the words were written | `words-taken-back-before-they-were-written-are-said-again` | `said` `sent` |
| takes an emptying within a turn for an emptied line | `emptied-and-back-within-one-turn-says-nothing` | `said` |
| says the text although say is set | `say-without-text` | `said` |
| says the text although say is set | `the-words-of-say-are-in-the-language-of-the-line` | `said` `saidIn` |
| says the text although say is set | `say-first-says-the-words-of-say` | `said` |
| says the text although say is set | `a-changed-text-under-say-is-not-said` | `said` |
| says the text although say is set | `a-changed-say-is-said` | `said` |
| says the text although say is set | `an-empty-say-is-never-said` | `said` |
| says the text although say is set | `an-empty-say-is-not-said-first` | `said` |
| says the text although say is set | `say-taken-away` | `readings` |
| says the text although say is set | `say-given-later` | `said` |
| says say again when the text changes | `a-changed-text-under-say-is-not-said` | `said` |
| says say again when the text changes | `say-taken-away` | `readings` `said` |
| says say again when the text changes | `say-given-later` | `said` |
| does not notice a changed say | `say-without-text` | `said` |
| does not notice a changed say | `the-words-of-say-are-in-the-language-of-the-line` | `said` `saidIn` |
| does not notice a changed say | `a-changed-say-is-said` | `said` |
| does not notice a changed say | `say-taken-away` | `said` |
| does not notice a changed say | `say-given-later` | `said` |
| takes an empty say for none | `an-empty-say-is-never-said` | `said` |
| takes an empty say for none | `an-empty-say-is-not-said-first` | `said` |
| keeps say after it is taken away | `say-taken-away` | `said` |
| does not read the key | `a-line-built-anew-with-other-words-says-them` | `said` |
| does not read the key | `the-new-line-comes-before-the-old-one-goes` | `said` |
| does not read the key | `waiting-words-are-taken-over` | `said` |
| does not read the key | `waiting-words-give-way-to-those-of-the-new-line` | `said` |
| does not read the key | `waiting-words-are-kept-until-the-new-line-comes` | `said` |
| does not read the key | `say-first-says-nothing-again-for-a-known-key` | `said` |
| does not read the key | `a-key-long-gone-still-counts` | `said` |
| does not read the key | `the-last-hundred-keys-are-kept` | `said` |
| does not read the key | `two-lines-with-one-key` | `readings` `warned` |
| does not read the key | `rows-that-change-places-say-nothing` | `said` |
| does not read the key | `rows-that-change-places-say-nothing-when-the-keys-are-written-first` | `said` |
| does not read the key | `a-row-with-new-words-among-rows-that-change-places` | `said` `sent` |
| says nothing for a new line with a known key | `a-line-built-anew-with-other-words-says-them` | `said` |
| says nothing for a new line with a known key | `the-new-line-comes-before-the-old-one-goes` | `said` |
| says nothing for a new line with a known key | `waiting-words-give-way-to-those-of-the-new-line` | `said` |
| says nothing for a new line with a known key | `a-key-long-gone-still-counts` | `said` |
| says nothing for a new line with a known key | `the-last-hundred-keys-are-kept` | `said` |
| says nothing for a new line with a known key | `a-row-with-new-words-among-rows-that-change-places` | `said` `sent` |
| takes the waiting words of the old line for said | `waiting-words-are-taken-over` | `said` |
| takes the waiting words of the old line for said | `waiting-words-are-kept-until-the-new-line-comes` | `said` |
| forgets a key after five minutes | `a-key-long-gone-still-counts` | `said` |
| keeps only ten keys | `the-last-hundred-keys-are-kept` | `said` |
| keeps every key | `an-older-key-is-forgotten` | `said` |
| does not tell of two lines with one key | `two-lines-with-one-key` | `readings` `warned` |
| lets the second line of a key count | `two-lines-with-one-key` | `said` |
| tells of two lines while one replaces the other | `the-new-line-comes-before-the-old-one-goes` | `warned` |
| does not read a changed key | `rows-that-change-places-say-nothing` | `said` |
| does not read a changed key | `rows-that-change-places-say-nothing-when-the-keys-are-written-first` | `said` |
| does not read a changed key | `a-row-with-new-words-among-rows-that-change-places` | `said` `sent` |
| takes a changed key one write at a time | `emptied-and-back-within-one-turn-says-nothing` | `said` |
| takes a changed key one write at a time | `rows-that-change-places-say-nothing` | `warned` |
| takes a changed key one write at a time | `rows-that-change-places-say-nothing-when-the-keys-are-written-first` | `warned` |
| takes a changed key one write at a time | `a-row-with-new-words-among-rows-that-change-places` | `said` `sent` `warned` |
| tells of two lines while rows change places | `rows-that-change-places-say-nothing` | `warned` |
| tells of two lines while rows change places | `rows-that-change-places-say-nothing-when-the-keys-are-written-first` | `warned` |
| tells of two lines while rows change places | `a-row-with-new-words-among-rows-that-change-places` | `warned` |
| keeps the tag of the old key | `a-row-with-new-words-among-rows-that-change-places` | `sent` |
| does not wait for rest | `an-empty-text-takes-back-what-waits` | `readings` `said` |
| does not wait for rest | `words-that-come-back-while-the-reader-is-busy-are-not-said` | `said` |
| does not wait for rest | `the-words-said-last-that-come-back-are-not-said-again` | `said` |
| does not wait for rest | `words-that-come-back-in-the-background-are-not-said` | `readings` `said` |
| does not wait for rest | `after-a-key-it-waits-a-second` | `readings` |
| does not wait for rest | `after-a-press-it-waits-a-second` | `readings` |
| does not wait for rest | `after-scrolling-it-waits-a-second` | `readings` |
| does not wait for rest | `the-shared-region-gets-it-after-the-rest` | `readings` |
| does not wait for rest | `the-second-counts-from-the-last-use` | `readings` |
| does not wait for rest | `later-words-replace-the-waiting-ones` | `said` |
| does not wait for rest | `after-thirty-seconds-it-is-said-all-the-same` | `readings` |
| does not wait for rest | `new-words-do-not-start-the-thirty-seconds-again` | `readings` `said` |
| does not wait for rest | `in-the-background-the-words-wait` | `readings` `said` |
| does not wait for rest | `a-first-line-that-says-first-waits-for-a-reader-who-was-busy-before` | `readings` |
| does not wait for rest | `a-first-line-that-changes-at-once-waits-for-a-reader-who-was-busy-before` | `readings` |
| does not count a key | `an-empty-text-takes-back-what-waits` | `readings` `said` |
| does not count a key | `words-that-come-back-while-the-reader-is-busy-are-not-said` | `said` |
| does not count a key | `the-words-said-last-that-come-back-are-not-said-again` | `said` |
| does not count a key | `after-a-key-it-waits-a-second` | `readings` |
| does not count a key | `the-shared-region-gets-it-after-the-rest` | `readings` |
| does not count a key | `the-second-counts-from-the-last-use` | `readings` |
| does not count a key | `later-words-replace-the-waiting-ones` | `said` |
| does not count a key | `after-thirty-seconds-it-is-said-all-the-same` | `readings` |
| does not count a key | `new-words-do-not-start-the-thirty-seconds-again` | `readings` `said` |
| does not count a press | `after-a-press-it-waits-a-second` | `readings` |
| does not count scrolling | `after-scrolling-it-waits-a-second` | `readings` |
| counts a mouse that moves | `a-mouse-that-only-moves-does-not-count` | `said` |
| waits two seconds | `waiting-words-are-taken-over` | `said` |
| waits two seconds | `waiting-words-give-way-to-those-of-the-new-line` | `said` |
| waits two seconds | `after-a-key-it-waits-a-second` | `said` |
| waits two seconds | `after-a-press-it-waits-a-second` | `said` |
| waits two seconds | `after-scrolling-it-waits-a-second` | `said` |
| waits two seconds | `the-shared-region-gets-it-after-the-rest` | `said` `sent` |
| waits two seconds | `a-mouse-that-only-moves-does-not-count` | `said` |
| waits two seconds | `the-second-counts-from-the-last-use` | `said` |
| waits two seconds | `later-words-replace-the-waiting-ones` | `said` |
| waits two seconds | `a-first-line-that-says-first-waits-for-a-reader-who-was-busy-before` | `said` |
| waits two seconds | `a-first-line-that-changes-at-once-waits-for-a-reader-who-was-busy-before` | `said` |
| waits half a second | `after-a-key-it-waits-a-second` | `readings` |
| waits half a second | `after-a-press-it-waits-a-second` | `readings` |
| waits half a second | `after-scrolling-it-waits-a-second` | `readings` |
| waits half a second | `the-shared-region-gets-it-after-the-rest` | `readings` |
| waits half a second | `the-second-counts-from-the-last-use` | `readings` |
| waits half a second | `later-words-replace-the-waiting-ones` | `said` |
| waits half a second | `after-thirty-seconds-it-is-said-all-the-same` | `readings` |
| waits half a second | `new-words-do-not-start-the-thirty-seconds-again` | `readings` `said` |
| keeps the first words that waited | `words-that-come-back-while-the-reader-is-busy-are-not-said` | `said` |
| keeps the first words that waited | `the-words-said-last-that-come-back-are-not-said-again` | `said` |
| keeps the first words that waited | `words-that-come-back-in-the-background-are-not-said` | `said` |
| keeps the first words that waited | `words-that-come-back-behind-a-dialog-are-not-said` | `said` |
| keeps the first words that waited | `waiting-words-give-way-to-those-of-the-new-line` | `said` |
| keeps the first words that waited | `later-words-replace-the-waiting-ones` | `said` |
| keeps the first words that waited | `new-words-do-not-start-the-thirty-seconds-again` | `said` |
| keeps the first words that waited | `in-the-background-the-words-wait` | `said` |
| keeps the first words that waited | `behind-a-modal-dialog-the-latest-words-wait` | `said` |
| keeps the first words that waited | `behind-a-modal-dialog-with-a-shared-region` | `said` |
| says all the words that waited | `words-that-come-back-while-the-reader-is-busy-are-not-said` | `said` |
| says all the words that waited | `the-words-said-last-that-come-back-are-not-said-again` | `said` |
| says all the words that waited | `words-that-come-back-in-the-background-are-not-said` | `said` |
| says all the words that waited | `words-that-come-back-behind-a-dialog-are-not-said` | `said` |
| says all the words that waited | `waiting-words-give-way-to-those-of-the-new-line` | `said` |
| says all the words that waited | `later-words-replace-the-waiting-ones` | `said` |
| says all the words that waited | `new-words-do-not-start-the-thirty-seconds-again` | `said` |
| says all the words that waited | `in-the-background-the-words-wait` | `said` |
| says all the words that waited | `behind-a-modal-dialog-the-latest-words-wait` | `said` |
| waits for ever while the reader is busy | `after-thirty-seconds-it-is-said-all-the-same` | `said` |
| waits for ever while the reader is busy | `new-words-do-not-start-the-thirty-seconds-again` | `said` |
| starts the thirty seconds again at new words | `new-words-do-not-start-the-thirty-seconds-again` | `said` |
| waits for rest without wait | `markup-is-seen-as-text` | `said` |
| waits for rest without wait | `changed-words-inside-are-said` | `said` |
| waits for rest without wait | `say-without-text` | `said` |
| waits for rest without wait | `said-through-the-shared-region` | `said` `politeness` `sent` |
| waits for rest without wait | `said-by-a-region-of-the-lines-without-a-shared-one` | `said` `politeness` `emptyFirst` `regions` |
| waits for rest without wait | `heard-but-not-taken` | `said` `sent` `emptyFirst` |
| waits for rest without wait | `said-in-the-language-of-the-line` | `said` `saidIn` |
| waits for rest without wait | `said-in-the-language-of-what-stands-round-the-line` | `said` `saidIn` |
| waits for rest without wait | `the-shared-region-gets-the-language` | `said` `saidIn` `sent` |
| waits for rest without wait | `the-words-of-say-are-in-the-language-of-the-line` | `said` `saidIn` |
| waits for rest without wait | `without-a-language-none-is-named` | `said` `saidIn` `sent` |
| waits for rest without wait | `a-changed-language-alone-says-nothing` | `said` `saidIn` |
| waits for rest without wait | `say-first-says-it` | `said` `emptyFirst` |
| waits for rest without wait | `say-first-says-the-words-of-say` | `said` |
| waits for rest without wait | `the-same-text-again-is-not-said` | `readings` `said` |
| waits for rest without wait | `earlier-words-that-come-back-are-said` | `said` |
| waits for rest without wait | `an-empty-text-takes-back-from-the-shared-region` | `readings` `sent` |
| waits for rest without wait | `an-empty-text-with-nothing-waiting-says-nothing` | `readings` `said` |
| waits for rest without wait | `of-quick-changes-in-one-turn-the-latest` | `said` |
| waits for rest without wait | `of-quick-changes-the-shared-region-says-the-latest` | `said` `sent` |
| waits for rest without wait | `words-that-come-back-after-the-shared-region-got-others-are-said` | `readings` `said` `sent` |
| waits for rest without wait | `words-said-before-the-line-was-emptied-are-said-again` | `readings` `said` |
| waits for rest without wait | `words-taken-back-before-they-were-written-are-said-again` | `readings` `said` `sent` |
| waits for rest without wait | `emptied-and-back-within-one-turn-says-nothing` | `readings` `said` |
| waits for rest without wait | `a-changed-say-is-said` | `said` |
| waits for rest without wait | `say-taken-away` | `said` |
| waits for rest without wait | `say-given-later` | `said` |
| waits for rest without wait | `a-line-built-anew-with-the-same-words-says-nothing` | `said` |
| waits for rest without wait | `a-line-built-anew-with-other-words-says-them` | `said` |
| waits for rest without wait | `the-new-line-comes-before-the-old-one-goes` | `said` |
| waits for rest without wait | `say-first-says-nothing-again-for-a-known-key` | `readings` `said` |
| waits for rest without wait | `a-key-long-gone-still-counts` | `said` |
| waits for rest without wait | `the-last-hundred-keys-are-kept` | `said` |
| waits for rest without wait | `a-row-with-new-words-among-rows-that-change-places` | `said` |
| waits for rest without wait | `without-wait-the-reader-is-not-waited-for` | `said` |
| waits for rest without wait | `words-about-an-error-are-polite` | `said` `politeness` |
| waits for rest without wait | `polite-while-another-source-speaks` | `said` `politeness` |
| waits for rest without wait | `in-a-modal-dialog-it-is-said-inside-it` | `said` |
| waits for rest without wait | `in-a-modal-dialog-the-region-outside-is-not-used` | `said` |
| waits for rest without wait | `behind-a-dialog-that-is-not-modal-it-does-not-wait` | `said` |
| waits for rest without wait | `one-line-in-the-dialog-and-one-behind-it` | `readings` `said` |
| says in the background | `words-that-come-back-in-the-background-are-not-said` | `readings` `said` |
| says in the background | `in-the-background-the-words-wait` | `readings` `said` |
| drops what waited in the background | `in-the-background-the-words-wait` | `said` |
| takes the reader for at rest when the first line comes | `a-first-line-that-says-first-waits-for-a-reader-who-was-busy-before` | `readings` |
| takes the reader for at rest when the first line comes | `a-first-line-that-changes-at-once-waits-for-a-reader-who-was-busy-before` | `readings` |
| speaks at once | `said-through-the-shared-region` | `politeness` |
| speaks at once | `said-by-a-region-of-the-lines-without-a-shared-one` | `politeness` |
| speaks at once | `words-about-an-error-are-polite` | `politeness` |
| speaks at once | `polite-while-another-source-speaks` | `politeness` |
| speaks at once | `two-lines-at-one-time` | `politeness` |
| speaks at once while something else is said | `polite-while-another-source-speaks` | `politeness` |
| speaks at once while something else is said | `two-lines-at-one-time` | `politeness` |
| lets the words of one line replace another | `two-lines-at-one-time` | `saidByWords` `politeness` |
| hides the words inside without script | `without-script-the-words-inside-are-seen` | `seen` `takesRoom` |
| hides the words inside without script | `without-script-the-words-inside-are-seen-beside-a-text` | `seen` |
| shows the text without script | `without-script-the-words-inside-are-seen-beside-a-text` | `seen` |
| hands the words of a dialog to the region outside | `in-a-modal-dialog-the-region-outside-is-not-used` | `said` `unheard` |
| keeps the region of a dialog outside it | `in-a-modal-dialog-it-is-said-inside-it` | `unheard` |
| keeps the region of a dialog outside it | `in-a-modal-dialog-the-region-outside-is-not-used` | `unheard` |
| keeps the region of a dialog outside it | `one-line-in-the-dialog-and-one-behind-it` | `unheard` |
| says behind a dialog at once | `words-that-come-back-behind-a-dialog-are-not-said` | `readings` `said` |
| says behind a dialog at once | `behind-a-modal-dialog-the-latest-words-wait` | `readings` `said` `unheard` |
| says behind a dialog at once | `behind-a-modal-dialog-with-a-shared-region` | `readings` `said` `unheard` |
| says behind a dialog at once | `one-line-in-the-dialog-and-one-behind-it` | `readings` `said` `unheard` |
| says behind a dialog at once | `behind-a-dialog-in-a-shadow-tree-it-waits` | `readings` `unheard` |
| says all that waited behind a dialog | `words-that-come-back-behind-a-dialog-are-not-said` | `said` |
| says all that waited behind a dialog | `behind-a-modal-dialog-the-latest-words-wait` | `said` |
| drops what waited behind a dialog | `behind-a-modal-dialog-the-latest-words-wait` | `said` |
| drops what waited behind a dialog | `behind-a-modal-dialog-with-a-shared-region` | `said` |
| drops what waited behind a dialog | `one-line-in-the-dialog-and-one-behind-it` | `said` |
| drops what waited behind a dialog | `behind-a-dialog-in-a-shadow-tree-it-waits` | `said` |
| waits behind a dialog that is not modal | `behind-a-dialog-that-is-not-modal-it-does-not-wait` | `said` |
| holds the words of the dialog too | `in-a-modal-dialog-it-is-said-inside-it` | `said` |
| holds the words of the dialog too | `in-a-modal-dialog-the-region-outside-is-not-used` | `said` |
| holds the words of the dialog too | `one-line-in-the-dialog-and-one-behind-it` | `readings` `said` |
| looks for dialogs only in the page itself | `behind-a-dialog-in-a-shadow-tree-it-waits` | `readings` `unheard` |
| lets a long word push the page sideways | `a-long-word-in-the-text` | `sideways` |
| lets a long word push the page sideways | `a-long-word-inside-the-tag` | `sideways` |
| lets a long word leave its place | `a-long-word-in-the-text` | `inPlace` |
| lets a long word leave its place | `a-long-word-inside-the-tag` | `inPlace` |
| cuts a long word off | `a-long-word-in-the-text` | `cutOff` |
| cuts a long word off | `a-long-word-inside-the-tag` | `cutOff` |
| does not show the text | `the-text-set-by-script` | `seen` |
| does not show the text | `the-first-words-are-said-after-the-line-was-emptied` | `seen` |
| does not show the text | `the-key-set-by-script` | `seen` |
| does not show the text | `a-line-given-a-new-key-says-nothing` | `seen` |
| does not show the text | `behind-a-dialog-that-another-part-opens` | `readings` |
| keeps room for an empty line | `an-empty-text-does-not-bring-back-the-words-inside` | `takesRoom` |
| keeps room for an empty line | `keep-room-set-by-script` | `readings` |
| takes no room although keep-room is set | `keep-room-set-by-script` | `takesRoom` |
| does not take the words inside for the text | `a-text-taken-away-gives-the-words-inside` | `seen` `said` |
| shows the words inside beside the text | `an-empty-text-does-not-bring-back-the-words-inside` | `seen` `takesRoom` |
| sends no event | `an-empty-say-takes-back-from-the-shared-region` | `readings` `said` `sent` |
| also says what the shared region took | `an-empty-say-takes-back-from-the-shared-region` | `said` |
| sends an event that cannot be cancelled | `an-empty-say-takes-back-from-the-shared-region` | `readings` `said` `sent` |
| says nothing without a shared region | `a-text-taken-away-gives-the-words-inside` | `said` |
| says nothing without a shared region | `the-text-set-by-script` | `said` |
| says nothing without a shared region | `say-first-set-by-script` | `said` |
| says nothing without a shared region | `the-same-say-again-is-not-said` | `readings` `said` |
| says nothing without a shared region | `the-first-words-are-said-after-the-line-was-emptied` | `said` |
| says nothing without a shared region | `say-set-and-taken-away-by-script` | `readings` `said` |
| says nothing without a shared region | `say-taken-away-over-the-same-words-says-nothing` | `readings` `said` |
| says nothing without a shared region | `the-key-set-by-script` | `said` |
| says nothing without a shared region | `wait-set-by-script` | `said` |
| says nothing without a shared region | `a-later-line-waits-for-a-use-before-it-came` | `said` |
| says nothing without a shared region | `behind-a-dialog-that-another-part-opens` | `said` |
| says everything twice | `a-text-taken-away-gives-the-words-inside` | `said` |
| says everything twice | `the-text-set-by-script` | `said` |
| says everything twice | `say-first-set-by-script` | `said` |
| says everything twice | `the-same-say-again-is-not-said` | `readings` `said` |
| says everything twice | `an-empty-say-takes-back-from-the-shared-region` | `said` |
| says everything twice | `the-first-words-are-said-after-the-line-was-emptied` | `said` |
| says everything twice | `say-set-and-taken-away-by-script` | `readings` `said` |
| says everything twice | `say-taken-away-over-the-same-words-says-nothing` | `readings` `said` |
| says everything twice | `the-key-set-by-script` | `said` |
| says everything twice | `wait-set-by-script` | `said` |
| says everything twice | `a-later-line-waits-for-a-use-before-it-came` | `said` |
| says everything twice | `behind-a-dialog-that-another-part-opens` | `said` |
| sends another kind | `an-empty-say-takes-back-from-the-shared-region` | `readings` `sent` |
| gives every message a new tag | `an-empty-say-takes-back-from-the-shared-region` | `readings` `said` `sent` |
| sends no language | `an-empty-say-takes-back-from-the-shared-region` | `readings` `sent` |
| reads only the lang on the line itself | `an-empty-say-takes-back-from-the-shared-region` | `readings` `sent` |
| says the first text | `an-empty-say-takes-back-what-waits` | `readings` `said` |
| says the first text | `an-empty-say-takes-back-from-the-shared-region` | `readings` `sent` |
| says the first text | `a-line-given-a-new-key-says-nothing` | `said` |
| says the first text | `wait-set-by-script` | `readings` `said` |
| says the first text | `a-later-line-waits-for-a-use-before-it-came` | `readings` `said` |
| says the first text | `behind-a-dialog-that-another-part-opens` | `readings` `said` `unheard` |
| does not read say-first | `say-first-set-by-script` | `said` |
| does not read say-first | `a-later-line-waits-for-a-use-before-it-came` | `said` |
| keeps waiting words at an empty text | `an-empty-say-takes-back-what-waits` | `said` |
| keeps waiting words at an empty text | `an-empty-say-takes-back-from-the-shared-region` | `readings` `sent` |
| keeps waiting words at an empty text | `the-first-words-are-said-after-the-line-was-emptied` | `said` |
| says an empty text | `an-empty-say-takes-back-what-waits` | `said` |
| says an empty text | `the-first-words-are-said-after-the-line-was-emptied` | `said` |
| says every change of one turn | `a-line-given-a-new-key-says-nothing` | `said` |
| does not take back from the shared region | `an-empty-say-takes-back-from-the-shared-region` | `readings` `said` `sent` |
| takes words that no region wrote for unsaid | `say-first-set-by-script` | `said` |
| takes words that no region wrote for unsaid | `the-first-words-are-said-after-the-line-was-emptied` | `said` |
| takes words that no region wrote for unsaid | `a-later-line-waits-for-a-use-before-it-came` | `said` |
| does not begin anew when emptied | `an-empty-say-takes-back-from-the-shared-region` | `said` `sent` |
| does not begin anew when emptied | `the-first-words-are-said-after-the-line-was-emptied` | `said` |
| begins anew only when the words were written | `an-empty-say-takes-back-from-the-shared-region` | `said` `sent` |
| begins anew only when the words were written | `the-first-words-are-said-after-the-line-was-emptied` | `said` |
| says the text although say is set | `the-same-say-again-is-not-said` | `readings` `said` |
| says the text although say is set | `an-empty-say-takes-back-from-the-shared-region` | `readings` `said` `sent` |
| says the text although say is set | `say-set-and-taken-away-by-script` | `readings` `said` |
| says the text although say is set | `say-taken-away-over-the-same-words-says-nothing` | `readings` `said` |
| does not notice a changed say | `the-same-say-again-is-not-said` | `readings` `said` |
| does not notice a changed say | `an-empty-say-takes-back-from-the-shared-region` | `readings` `said` `sent` |
| does not notice a changed say | `say-set-and-taken-away-by-script` | `readings` `said` |
| does not notice a changed say | `say-taken-away-over-the-same-words-says-nothing` | `readings` `said` |
| takes an empty say for none | `an-empty-say-takes-back-what-waits` | `said` |
| takes an empty say for none | `an-empty-say-takes-back-from-the-shared-region` | `readings` `said` `sent` |
| keeps say after it is taken away | `say-set-and-taken-away-by-script` | `said` |
| does not read the key | `the-key-set-by-script` | `said` |
| does not read the key | `a-line-given-a-new-key-says-nothing` | `said` |
| says nothing for a new line with a known key | `the-key-set-by-script` | `said` |
| does not read a changed key | `a-line-given-a-new-key-says-nothing` | `said` |
| takes a changed key one write at a time | `a-line-given-a-new-key-says-nothing` | `said` |
| does not wait for rest | `an-empty-say-takes-back-what-waits` | `readings` `said` |
| does not wait for rest | `wait-set-by-script` | `readings` |
| does not wait for rest | `a-later-line-waits-for-a-use-before-it-came` | `readings` |
| does not count a key | `an-empty-say-takes-back-what-waits` | `readings` `said` |
| does not count a key | `wait-set-by-script` | `readings` |
| does not count a key | `a-later-line-waits-for-a-use-before-it-came` | `readings` |
| waits two seconds | `wait-set-by-script` | `said` |
| waits two seconds | `a-later-line-waits-for-a-use-before-it-came` | `said` |
| waits half a second | `wait-set-by-script` | `readings` |
| waits half a second | `a-later-line-waits-for-a-use-before-it-came` | `readings` |
| waits for rest without wait | `a-text-taken-away-gives-the-words-inside` | `said` |
| waits for rest without wait | `the-text-set-by-script` | `said` |
| waits for rest without wait | `say-first-set-by-script` | `said` |
| waits for rest without wait | `the-same-say-again-is-not-said` | `readings` `said` |
| waits for rest without wait | `an-empty-say-takes-back-from-the-shared-region` | `readings` `said` `sent` |
| waits for rest without wait | `the-first-words-are-said-after-the-line-was-emptied` | `said` |
| waits for rest without wait | `say-set-and-taken-away-by-script` | `readings` `said` |
| waits for rest without wait | `say-taken-away-over-the-same-words-says-nothing` | `readings` `said` |
| waits for rest without wait | `the-key-set-by-script` | `said` |
| says behind a dialog at once | `behind-a-dialog-that-another-part-opens` | `readings` `unheard` |
| drops what waited behind a dialog | `behind-a-dialog-that-another-part-opens` | `said` |
| takes an empty text for none | `an-empty-text-does-not-bring-back-the-words-inside` | `seen` `takesRoom` |
| takes no text that a script sets | `the-text-set-by-script` | `seen` `said` |
| takes no text that a script sets | `the-key-set-by-script` | `seen` `said` |
| takes no say that a script sets | `say-set-and-taken-away-by-script` | `readings` `said` |
| takes no sayFirst that a script sets | `say-first-set-by-script` | `said` |
| takes no key that a script sets | `the-key-set-by-script` | `said` |
| takes no wait that a script sets | `wait-set-by-script` | `readings` |
| takes no keepRoom that a script sets | `keep-room-set-by-script` | `takesRoom` |
| says say again when it is set again | `the-same-say-again-is-not-said` | `said` |
| keeps waiting words at an empty say | `an-empty-say-takes-back-what-waits` | `said` |
| keeps waiting words at an empty say | `an-empty-say-takes-back-from-the-shared-region` | `readings` `sent` |
| does not begin anew when it has said nothing | `the-first-words-are-said-after-the-line-was-emptied` | `said` |
| says the text whenever say is taken away | `say-taken-away-over-the-same-words-says-nothing` | `said` |
| says the new words at a new key | `a-line-given-a-new-key-says-nothing` | `said` |
| counts only the uses since the line came | `a-later-line-waits-for-a-use-before-it-came` | `readings` |
| misses a dialog that another part opened | `behind-a-dialog-that-another-part-opens` | `readings` `unheard` |
| does not show the text | `each-tone-has-its-sign` | `sign` `signsApart` `told` `seen` |
| does not show the text | `a-line-without-a-tone-has-no-sign` | `sign` `signsApart` `told` |
| does not show the text | `a-tone-taken-away-takes-the-sign` | `readings` `told` |
| does not show the text | `a-tone-changed-to-an-unknown-word-gives-none` | `readings` `seen` `told` |
| does not show the text | `an-unknown-tone-from-the-start` | `sign` `signsApart` `told` |
| does not show the text | `the-tone-set-by-script` | `readings` `sign` |
| does not show the text | `an-emptied-line-draws-no-sign` | `readings` |
| does not show the text | `a-changed-tone-alone-says-nothing` | `readings` `sign` |
| does not show the text | `a-changed-tone-alone-sends-nothing` | `sign` |
| does not show the text | `a-change-of-text-and-tone-in-one-turn-says-the-words-once` | `sign` |
| does not show the text | `a-tone-that-comes-after-the-words-says-nothing-more` | `readings` `sign` |
| does not show the text | `words-that-wait-stay-when-only-the-tone-changes` | `readings` |
| does not show the text | `words-at-the-shared-region-stay-when-only-the-tone-changes` | `sign` |
| does not show the text | `a-line-built-anew-with-another-tone-says-nothing` | `readings` `sign` |
| does not show the text | `lost-and-live-again-are-each-said-once` | `readings` `seen` `sign` |
| keeps room for an empty line | `an-emptied-line-draws-no-sign` | `takesRoom` |
| sends no event | `words-at-the-shared-region-stay-when-only-the-tone-changes` | `said` `sent` |
| also says what the shared region took | `words-at-the-shared-region-stay-when-only-the-tone-changes` | `said` |
| sends an event that cannot be cancelled | `words-at-the-shared-region-stay-when-only-the-tone-changes` | `said` `sent` |
| says nothing without a shared region | `a-change-of-text-and-tone-in-one-turn-says-the-words-once` | `said` |
| says nothing without a shared region | `a-tone-that-comes-after-the-words-says-nothing-more` | `readings` `said` |
| says nothing without a shared region | `words-that-wait-stay-when-only-the-tone-changes` | `said` |
| says nothing without a shared region | `lost-and-live-again-are-each-said-once` | `readings` `said` |
| says everything twice | `a-change-of-text-and-tone-in-one-turn-says-the-words-once` | `said` |
| says everything twice | `a-tone-that-comes-after-the-words-says-nothing-more` | `readings` `said` |
| says everything twice | `words-that-wait-stay-when-only-the-tone-changes` | `said` |
| says everything twice | `words-at-the-shared-region-stay-when-only-the-tone-changes` | `said` |
| says everything twice | `lost-and-live-again-are-each-said-once` | `readings` `said` |
| sends another kind | `words-at-the-shared-region-stay-when-only-the-tone-changes` | `sent` |
| sends no language | `words-at-the-shared-region-stay-when-only-the-tone-changes` | `sent` |
| reads only the lang on the line itself | `words-at-the-shared-region-stay-when-only-the-tone-changes` | `sent` |
| says the first text | `a-tone-taken-away-takes-the-sign` | `said` |
| says the first text | `a-tone-changed-to-an-unknown-word-gives-none` | `said` |
| says the first text | `the-tone-set-by-script` | `said` |
| says the first text | `a-changed-tone-alone-says-nothing` | `said` |
| says the first text | `a-changed-tone-alone-sends-nothing` | `said` `sent` |
| says the first text | `words-that-wait-stay-when-only-the-tone-changes` | `readings` `said` |
| says the first text | `words-at-the-shared-region-stay-when-only-the-tone-changes` | `sent` |
| says the first text | `a-line-built-anew-with-another-tone-says-nothing` | `said` |
| says the first text | `lost-and-live-again-are-each-said-once` | `readings` `said` |
| says the same text again | `a-line-built-anew-with-another-tone-says-nothing` | `said` |
| says the same text again | `lost-and-live-again-are-each-said-once` | `said` |
| does not wait for rest | `words-that-wait-stay-when-only-the-tone-changes` | `readings` |
| does not count a key | `words-that-wait-stay-when-only-the-tone-changes` | `readings` |
| waits two seconds | `words-that-wait-stay-when-only-the-tone-changes` | `said` |
| waits for rest without wait | `a-change-of-text-and-tone-in-one-turn-says-the-words-once` | `said` |
| waits for rest without wait | `a-tone-that-comes-after-the-words-says-nothing-more` | `readings` `said` |
| waits for rest without wait | `words-at-the-shared-region-stay-when-only-the-tone-changes` | `said` `sent` |
| marks a tone by colour alone | `each-tone-has-its-sign` | `sign` `signsApart` |
| marks a tone by colour alone | `a-line-without-a-tone-has-no-sign` | `sign` `signsApart` |
| marks a tone by colour alone | `a-tone-taken-away-takes-the-sign` | `readings` |
| marks a tone by colour alone | `a-tone-changed-to-an-unknown-word-gives-none` | `readings` |
| marks a tone by colour alone | `an-unknown-tone-from-the-start` | `sign` `signsApart` |
| marks a tone by colour alone | `the-tone-set-by-script` | `readings` `sign` |
| marks a tone by colour alone | `an-emptied-line-draws-no-sign` | `readings` |
| marks a tone by colour alone | `a-changed-tone-alone-says-nothing` | `readings` `sign` |
| marks a tone by colour alone | `a-changed-tone-alone-sends-nothing` | `sign` |
| marks a tone by colour alone | `a-change-of-text-and-tone-in-one-turn-says-the-words-once` | `sign` |
| marks a tone by colour alone | `a-tone-that-comes-after-the-words-says-nothing-more` | `readings` `sign` |
| marks a tone by colour alone | `words-that-wait-stay-when-only-the-tone-changes` | `readings` |
| marks a tone by colour alone | `words-at-the-shared-region-stay-when-only-the-tone-changes` | `sign` |
| marks a tone by colour alone | `a-line-built-anew-with-another-tone-says-nothing` | `readings` `sign` |
| marks a tone by colour alone | `lost-and-live-again-are-each-said-once` | `readings` `sign` |
| draws the same sign for every tone | `each-tone-has-its-sign` | `sign` `signsApart` |
| draws the same sign for every tone | `a-line-without-a-tone-has-no-sign` | `sign` |
| draws the same sign for every tone | `a-tone-taken-away-takes-the-sign` | `readings` |
| draws the same sign for every tone | `a-tone-changed-to-an-unknown-word-gives-none` | `readings` |
| draws the same sign for every tone | `an-unknown-tone-from-the-start` | `sign` |
| draws the same sign for every tone | `the-tone-set-by-script` | `readings` `sign` |
| draws the same sign for every tone | `an-emptied-line-draws-no-sign` | `readings` |
| draws the same sign for every tone | `a-changed-tone-alone-says-nothing` | `readings` `sign` |
| draws the same sign for every tone | `a-changed-tone-alone-sends-nothing` | `sign` |
| draws the same sign for every tone | `a-change-of-text-and-tone-in-one-turn-says-the-words-once` | `sign` |
| draws the same sign for every tone | `a-tone-that-comes-after-the-words-says-nothing-more` | `readings` `sign` |
| draws the same sign for every tone | `words-that-wait-stay-when-only-the-tone-changes` | `readings` |
| draws the same sign for every tone | `words-at-the-shared-region-stay-when-only-the-tone-changes` | `sign` |
| draws the same sign for every tone | `a-line-built-anew-with-another-tone-says-nothing` | `readings` `sign` |
| draws the same sign for every tone | `lost-and-live-again-are-each-said-once` | `readings` `sign` |
| gives a line without a tone the neutral sign | `a-line-without-a-tone-has-no-sign` | `sign` `signsApart` |
| gives a line without a tone the neutral sign | `a-tone-taken-away-takes-the-sign` | `sign` |
| tells the sign to assistive technology | `each-tone-has-its-sign` | `told` |
| tells the sign to assistive technology | `a-line-without-a-tone-has-no-sign` | `told` |
| tells the sign to assistive technology | `an-unknown-tone-from-the-start` | `told` |
| keeps the sign when the tone is taken away | `a-tone-taken-away-takes-the-sign` | `sign` |
| does not follow a changed tone | `a-tone-taken-away-takes-the-sign` | `sign` |
| does not follow a changed tone | `a-tone-changed-to-an-unknown-word-gives-none` | `sign` |
| does not follow a changed tone | `the-tone-set-by-script` | `sign` |
| does not follow a changed tone | `a-changed-tone-alone-says-nothing` | `sign` |
| does not follow a changed tone | `a-changed-tone-alone-sends-nothing` | `sign` |
| does not follow a changed tone | `a-change-of-text-and-tone-in-one-turn-says-the-words-once` | `sign` |
| does not follow a changed tone | `a-tone-that-comes-after-the-words-says-nothing-more` | `sign` |
| does not follow a changed tone | `words-that-wait-stay-when-only-the-tone-changes` | `readings` |
| does not follow a changed tone | `words-at-the-shared-region-stay-when-only-the-tone-changes` | `sign` |
| does not follow a changed tone | `lost-and-live-again-are-each-said-once` | `readings` `sign` |
| takes an unknown tone for neutral | `a-tone-changed-to-an-unknown-word-gives-none` | `sign` |
| takes an unknown tone for neutral | `an-unknown-tone-from-the-start` | `sign` `signsApart` |
| takes an unknown tone for neutral | `a-second-unknown-word-gives-no-sign-either` | `sign` |
| keeps the sign at an unknown tone | `a-tone-changed-to-an-unknown-word-gives-none` | `sign` |
| does not warn about an unknown tone | `a-tone-changed-to-an-unknown-word-gives-none` | `warned` |
| does not warn about an unknown tone | `an-unknown-tone-from-the-start` | `warned` |
| does not warn about an unknown tone | `a-second-unknown-word-gives-no-sign-either` | `readings` `tonesTold` |
| warns about every tone | `each-tone-has-its-sign` | `warned` |
| warns about every tone | `a-line-without-a-tone-has-no-sign` | `warned` |
| warns about every tone | `a-tone-taken-away-takes-the-sign` | `warned` |
| warns about every tone | `a-tone-changed-to-an-unknown-word-gives-none` | `readings` |
| draws a sign on an empty line | `an-emptied-line-draws-no-sign` | `sign` |
| says the words again at a changed tone | `a-tone-taken-away-takes-the-sign` | `said` |
| says the words again at a changed tone | `a-tone-changed-to-an-unknown-word-gives-none` | `said` |
| says the words again at a changed tone | `the-tone-set-by-script` | `said` |
| says the words again at a changed tone | `a-changed-tone-alone-says-nothing` | `said` |
| says the words again at a changed tone | `a-changed-tone-alone-sends-nothing` | `said` `sent` |
| says the words again at a changed tone | `a-tone-that-comes-after-the-words-says-nothing-more` | `said` |
| says the words again at a changed tone | `words-at-the-shared-region-stay-when-only-the-tone-changes` | `sent` |
| says a changed tone with a second voice | `a-tone-taken-away-takes-the-sign` | `said` |
| says a changed tone with a second voice | `a-tone-changed-to-an-unknown-word-gives-none` | `said` |
| says a changed tone with a second voice | `the-tone-set-by-script` | `said` |
| says a changed tone with a second voice | `a-changed-tone-alone-says-nothing` | `said` |
| says a changed tone with a second voice | `a-changed-tone-alone-sends-nothing` | `said` |
| says a changed tone with a second voice | `a-change-of-text-and-tone-in-one-turn-says-the-words-once` | `said` |
| says a changed tone with a second voice | `a-tone-that-comes-after-the-words-says-nothing-more` | `said` |
| says a changed tone with a second voice | `words-that-wait-stay-when-only-the-tone-changes` | `readings` `said` |
| says a changed tone with a second voice | `words-at-the-shared-region-stay-when-only-the-tone-changes` | `said` |
| says a changed tone with a second voice | `lost-and-live-again-are-each-said-once` | `readings` `said` |
| takes back waiting words at a changed tone | `words-that-wait-stay-when-only-the-tone-changes` | `said` |
| takes back waiting words at a changed tone | `words-at-the-shared-region-stay-when-only-the-tone-changes` | `said` |
| says waiting words at once at a changed tone | `words-that-wait-stay-when-only-the-tone-changes` | `readings` |
| says the words of a new line with another tone | `a-line-built-anew-with-another-tone-says-nothing` | `said` |
| warns about the first unknown tone word only | `a-second-unknown-word-gives-no-sign-either` | `tonesTold` |
| does not show the text | `a-new-line-that-brings-back-what-was-said-drops-what-waits` | `readings` `seen` |
| says the first text | `a-new-line-that-brings-back-what-was-said-drops-what-waits` | `readings` `said` |
| says the same text again | `a-new-line-that-brings-back-what-was-said-drops-what-waits` | `said` |
| takes the waiting words of the old line for said | `a-new-line-that-brings-back-what-was-said-drops-what-waits` | `said` |
| does not wait for rest | `a-new-line-that-brings-back-what-was-said-drops-what-waits` | `said` |
| does not count a key | `a-new-line-that-brings-back-what-was-said-drops-what-waits` | `said` |
| keeps the waiting words when a new line brings back what was said | `a-new-line-that-brings-back-what-was-said-drops-what-waits` | `said` |


## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input and
clock, and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation
imports `statusLineSuite` from `@webeverything/conformance-vectors`.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| LS-1 | `the-text-is-seen` `markup-is-seen-as-text` `no-text-takes-no-room` `an-emptied-line-takes-no-room` `keep-room-keeps-it` `keep-room-taken-away` `the-words-inside-are-the-text` `changed-words-inside-are-said` `the-words-inside-are-not-shown-twice` `words-inside-under-a-text-are-not-said` `say-without-text` `a-text-taken-away-gives-the-words-inside` `an-empty-text-does-not-bring-back-the-words-inside` `the-text-set-by-script` `keep-room-set-by-script` | how much room `keep-room` keeps |
| LS-2 | `said-through-the-shared-region` `said-by-a-region-of-the-lines-without-a-shared-one` `said-once` `heard-but-not-taken` `two-lines-use-one-region` `said-in-the-language-of-the-line` `said-in-the-language-of-what-stands-round-the-line` `the-shared-region-gets-the-language` `the-words-of-say-are-in-the-language-of-the-line` `without-a-language-none-is-named` `the-language-of-one-line-does-not-stay-for-the-next` `a-changed-language-alone-says-nothing` | that a screen reader speaks the words, and in which voice; how a shared region marks them (the driver's own region stands for it); a language changed while words wait |
| LS-3 | `the-first-text-is-not-said` `say-first-says-it` `say-first-says-the-words-of-say` `the-same-text-again-is-not-said` `the-first-text-set-again-is-not-said` `earlier-words-that-come-back-are-said` `an-empty-text-takes-back-what-waits` `an-empty-text-takes-back-from-the-shared-region` `an-empty-text-with-nothing-waiting-says-nothing` `of-quick-changes-in-one-turn-the-latest` `of-quick-changes-the-shared-region-says-the-latest` `words-that-come-back-in-one-turn-are-not-said` `words-that-come-back-in-one-turn-are-not-sent` `words-that-come-back-while-the-reader-is-busy-are-not-said` `the-words-said-last-that-come-back-are-not-said-again` `words-that-come-back-in-the-background-are-not-said` `words-that-come-back-behind-a-dialog-are-not-said` `words-that-come-back-after-the-shared-region-got-others-are-said` `words-said-before-the-line-was-emptied-are-said-again` `words-taken-back-before-they-were-written-are-said-again` `emptied-and-back-within-one-turn-says-nothing` `say-first-set-by-script` `the-same-say-again-is-not-said` `an-empty-say-takes-back-what-waits` `an-empty-say-takes-back-from-the-shared-region` `the-first-words-are-said-after-the-line-was-emptied` | none |
| LS-4 | `a-changed-text-under-say-is-not-said` `a-changed-say-is-said` `an-empty-say-is-never-said` `an-empty-say-is-not-said-first` `say-taken-away` `say-given-later` `say-set-and-taken-away-by-script` `say-taken-away-over-the-same-words-says-nothing` | none |
| LS-5 | `a-line-built-anew-with-the-same-words-says-nothing` `a-line-built-anew-with-other-words-says-them` `a-line-built-anew-without-a-key-says-nothing` `the-new-line-comes-before-the-old-one-goes` `waiting-words-are-taken-over` `waiting-words-give-way-to-those-of-the-new-line` `a-new-line-that-brings-back-what-was-said-drops-what-waits` `waiting-words-are-kept-until-the-new-line-comes` `say-first-says-nothing-again-for-a-known-key` `a-key-long-gone-still-counts` `the-last-hundred-keys-are-kept` `an-older-key-is-forgotten` `two-lines-with-one-key` `rows-that-change-places-say-nothing` `rows-that-change-places-say-nothing-when-the-keys-are-written-first` `a-row-with-new-words-among-rows-that-change-places` `the-key-set-by-script` `a-line-given-a-new-key-says-nothing` | waiting words of a line that goes and is not built anew; what the second of two lines with one key says; a line losing its key: the rule speaks of a key that is changed to another |
| LS-6 | `after-a-key-it-waits-a-second` `after-a-press-it-waits-a-second` `after-scrolling-it-waits-a-second` `the-shared-region-gets-it-after-the-rest` `a-mouse-that-only-moves-does-not-count` `a-reader-at-rest-is-not-waited-for` `the-second-counts-from-the-last-use` `later-words-replace-the-waiting-ones` `after-thirty-seconds-it-is-said-all-the-same` `new-words-do-not-start-the-thirty-seconds-again` `without-wait-the-reader-is-not-waited-for` `in-the-background-the-words-wait` `a-first-line-that-says-first-waits-for-a-reader-who-was-busy-before` `a-first-line-that-changes-at-once-waits-for-a-reader-who-was-busy-before` `wait-set-by-script` `a-later-line-waits-for-a-use-before-it-came` | a line without `wait` in the background; `wait` changed while words wait; input by other means, such as voice or a switch; what a reader did longer than a second before the first line |
| LS-7 | `words-about-an-error-are-polite` `polite-while-another-source-speaks` `two-lines-at-one-time` | that a page takes a notification for what must be heard at once: a person looks |
| LS-8 | `without-script-the-words-inside-are-seen` `without-script-the-words-inside-are-seen-beside-a-text` | none |
| LS-9 | `in-a-modal-dialog-it-is-said-inside-it` `in-a-modal-dialog-the-region-outside-is-not-used` `behind-a-modal-dialog-the-latest-words-wait` `behind-a-modal-dialog-with-a-shared-region` `behind-a-dialog-that-is-not-modal-it-does-not-wait` `one-line-in-the-dialog-and-one-behind-it` `behind-a-dialog-in-a-shadow-tree-it-waits` `behind-a-dialog-that-another-part-opens` | a shared region that stands inside the dialog; a dialog inside a dialog; a line that itself stands in a shadow tree |
| LS-10 | `each-tone-has-its-sign` `a-line-without-a-tone-has-no-sign` `a-tone-taken-away-takes-the-sign` `a-tone-changed-to-an-unknown-word-gives-none` `an-unknown-tone-from-the-start` `a-second-unknown-word-gives-no-sign-either` `the-tone-set-by-script` `an-emptied-line-draws-no-sign` `a-changed-tone-alone-says-nothing` `a-changed-tone-alone-sends-nothing` `a-change-of-text-and-tone-in-one-turn-says-the-words-once` `a-tone-that-comes-after-the-words-says-nothing-more` `words-that-wait-stay-when-only-the-tone-changes` `words-at-the-shared-region-stay-when-only-the-tone-changes` `a-line-built-anew-with-another-tone-says-nothing` `lost-and-live-again-are-each-said-once` | what only the page can do, since the line does not know the connection: waiting some seconds before it writes "lost", keeping that text between the tries, keeping the time out of the text, what it says at the data, and its button |
| PP-3, PP-5 | `a-long-word-in-the-text` `a-long-word-inside-the-tag` | that a page hides no word (PP-3), and colours and dark pages (PP-5): both are asked of the page that styles the part, and a person checks them |
