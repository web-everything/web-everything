# Empty page or panel: how to grade an implementation

Suite: `empty-state.vectors.ts`, rules EP-1 to EP-8 of the Empty State page, with PP-3 to PP-5 and RV-10. A case asks
only for what a reader, a developer or a page can observe. It never asks for class names or a markup shape.

## Words

A **part** is one empty page or panel. The **title** is the words of `label`. The **reason's words** are what the part
says for the reason. The **sentence** is the words of `text`. The **elements** are what the page puts inside the part: a
button, a link, or an element that holds words. **Bare words** are words written directly inside the part, in no
element; blanks alone are not bare words. The **unseen characters** are U+200B, U+200C, U+200D, U+2060, U+FEFF and
U+00AD (the soft hyphen). **Told** means given to assistive technology. **Said** means told on its own, without the reader going there.

The **part's own words** are the words that the part has for each reason, in the page's language. The implementation
tells the driver its own words for each language a case uses; they may be any words. In a language that the part has no
words in, its own words are those of the language that it uses in place of it.

Where a key returns the words of a part, it returns them as a list of pieces, in the order in which they stand. What only
joins two pieces (punctuation and blanks) is left out. A piece is one of:

- `{ own: reason }`: exactly the part's own words for that reason, in the page's language as the case set it last.
- `{ child: id }`: an element that the page put inside the part, with that `id`, as a whole.
- `{ page: words }`: any other words, character for character: the title, the sentence, bare words, words the page gave
  for a reason, and own words of another language or another reason.

## Steps

The page is in `en` unless `render` names another language. After each step that stands on its own, the driver lets
the page's turn end and the tasks that are then due run. A `together` is one such step: the driver does not wait after a
step inside it, also not after a `render`.

- `render`: build a page with `parts`, in order, and connect them in one turn. Each part has its settings in
  `attributes`, set before it is connected, and may have `content`, what stands inside it, in order. A `content` entry
  has a `kind`: `button` (a button of the page), `link` (a link of the page), `element` (an element that holds words and
  takes no press), or `text` (bare words). All but `text` have an `id`; each has `words`. `lang` is the page's language;
  the driver makes sure that the implementation has words for `en` and `de` and none for `tlh`.
  - `room: "narrow"`: the parts stand in a place, in a window of the same width, that is much narrower than the longest
    word of the case needs (320 CSS pixels, or the platform's small screen; a driver makes sure that the long word does
    not fit in one line of it).
  - `script: "not run"`: the page is drawn with the parts and what stands inside them, and the code that makes a part
    work has not run.
  - `others` are elements of the page outside the parts, each with its `id` and its `words`, seen, and there before the
    parts are connected. With `tree: "shadow"` the parts stand in a tree of their own inside the document (on the web a
    shadow root): each of the `others` stands in that tree, except one with `in: "document"`, which stands in the
    document outside it.
- `put`: the page adds the element `other`, one like those of `others`, outside the parts.
- `run`: that code runs.
- `change`: the page changes those settings of the part `on`; `null` takes one away.
- `set`: the page sets the property `property` of the part `on` to `to`: a text, a number, or `null`. The names are those
  of the page's properties (another platform maps them to its own).
- `together`: the `steps` in it are done in one turn of the page, in order, without waiting between them.
- `add`: the page puts `thing`, an entry like one of `content`, behind what already stands inside the part `on`.
- `language`: the page changes its language to `to`.
- `focus`: move the keyboard focus to the element `on`.
- `activate`: the reader presses the element `on` `with` a `click`. An element that is no longer the one the page put
  there is not pressed.
- `read`: note now, for `readings`, the keys named in `of`.

A step with nothing to act on is still tried, and then does nothing.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built page, never
taken from `expect`; for `noElement` it gets the entries to look for and returns those for which the key holds. Where a
part says something about itself (a property, a state), the driver also reads what is drawn and what is told; where they
differ, it returns what is drawn or told as the row says. Lists hold each entry, also when two are equal; nothing is
collapsed. Prove the driver first: for each key, one sample that breaks that key MUST fail.

| Key | The driver returns |
|---|---|
| `seen` | for each part, in page order, the pieces that a reader sees of it |
| `told` | for each part, in page order, the pieces that assistive technology gets from it where it stands |
| `drawings` | for each part, every state that its seen pieces have been in since the page was drawn, in order: a state is added each time what is drawn differs from what was drawn before, however short it lasted. Drawings that look the same in a row are one |
| `heading` | for each part, the heading that assistive technology gets from it, as `level` and `words`; `null`: it has none |
| `warnings` | each warning that the developer has been given about a part, in order, since the start, one entry each: the `part`, and the `setting` it is about (`reason` or `label`) |
| `tone` | for each part, in page order, the tone that is drawn: `neutral`, `warning`, or the tone's word |
| `toneWithoutColour` | for each part, the tone that a reader who sees no colour still gets from a word or a shape: `warning` only where one tells it apart from a neutral part; the reason's words, seen, are such a word |
| `gaps` | for each part, for each two elements of the page that are seen one after the other, in order, whether a gap is seen between them: room on the line, or each on a line of its own |
| `alike` | each pair of parts whose seen pieces are exactly the same, as the two `id`s, in page order |
| `digits` | for each part, the digits that are seen of it, in order, as one text; empty: none |
| `marked` | for each part, the language that the reason's words are marked with: `page` when assistive technology takes them for the page's language and that is right, or they are the page's own words; `own` when they are marked with the language they are in, which is not the page's; `wrong` otherwise |
| `children` | for each part, the `id`s of the elements that are seen in it and are still the very ones that the page put there, in order |
| `controls` | for each part, everything in it that takes a press or the focus, in order: the `id` of an element of the page, or `the part` for one that the part draws |
| `focused` | the `id` of the element that has the focus; `null`: none of the parts' elements |
| `presses` | each press that the page's own listener on an element got, in order, since the start, as that `id` |
| `said` | each time words of a part were said, by a region of its own, one of the page, or a message that the part sends to such a region, since the start |
| `partLive` | whether any part, or anything that holds its words, is itself a live region |
| `labelIds` | every `id` of something that the part drew itself that holds the words of a label, in any case of letters |
| `noElement` | the expected element names of which no part has an element made from a text |
| `sideways` | whether the page can be scrolled sideways |
| `inPlace` | whether everything that the parts draw is within the left and right edges of the place that the page gives them |
| `cutOff` | the seen pieces of parts that are not seen whole; empty: none |
| `properties` | for each part, the values of the properties `reason`, `label`, `text`, `headingLevel`, `noneLabel`, `noMatchLabel`, `partLabel`, `unreadLabel`, `withheldLabel`, `readingLabel`, `notConnectedLabel` and `notChosenLabel`; one whose attribute is absent is left out |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

Inside `readings`, each key means what it means above.

`drawings`, `tone`, `toneWithoutColour`, `gaps`, `focused`, `presses`, `sideways`, `inPlace` and `cutOff` need a real browser or
a screen. A case with a key that a driver cannot read is reported as incomplete, with the name of each such key, and never
as passed. The same holds for a case with a step that a driver cannot take. Nothing that a rule forbids is left out of
grading for that reason. **Web only:** `noElement` and `labelIds`.

The reporting model in [`__tests__/empty-state.fixture.ts`](./__tests__/empty-state.fixture.ts) is exercised by
[`__tests__/empty-state.vectors.test.ts`](./__tests__/empty-state.vectors.test.ts).
[`__tests__/incomplete-results.test.ts`](./__tests__/incomplete-results.test.ts) asks the same report for every suite
whose harness contract has that sentence. These tests prove the reporting model; each implementation still has to prove
its own driver.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line, and no others, in the case of
that line, and MUST pass every case for which it has no line.
The case names are short for `empty-state/part/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| draws nothing of its own | `title-reason-sentence-and-children-in-order` | `seen` `told` `heading` |
| draws nothing of its own | `without-text-there-is-no-sentence` | `seen` `heading` |
| draws nothing of its own | `without-a-label-the-reason-comes-first` | `seen` |
| draws nothing of its own | `text-without-a-label` | `seen` |
| draws nothing of its own | `an-empty-label-gives-no-heading` | `seen` |
| draws nothing of its own | `a-label-of-blanks-gives-no-heading` | `seen` |
| draws nothing of its own | `a-label-that-nobody-can-see-gives-no-heading` | `seen` |
| draws nothing of its own | `a-label-with-unseen-characters-between-letters-is-kept` | `seen` `heading` |
| draws nothing of its own | `a-label-taken-away-takes-the-heading` | `readings` `seen` |
| draws nothing of its own | `a-label-that-comes-later-draws-the-heading` | `seen` `heading` |
| draws nothing of its own | `a-label-set-in-the-same-turn-is-not-missed` | `seen` `heading` `drawings` |
| draws nothing of its own | `heading-level-2` | `heading` |
| draws nothing of its own | `heading-level-6` | `heading` |
| draws nothing of its own | `heading-level-below-2-is-3` | `heading` |
| draws nothing of its own | `heading-level-above-6-is-3` | `heading` |
| draws nothing of its own | `heading-level-that-is-no-number-is-3` | `heading` |
| draws nothing of its own | `heading-level-that-is-not-whole-is-3` | `heading` |
| draws nothing of its own | `a-heading-level-that-changes` | `readings` `heading` |
| draws nothing of its own | `two-parts-with-one-label` | `seen` `heading` |
| draws nothing of its own | `two-children-keep-their-order` | `seen` |
| draws nothing of its own | `the-part-draws-no-control` | `seen` |
| draws nothing of its own | `the-reason-none` | `seen` `told` |
| draws nothing of its own | `the-reason-no-match` | `seen` `told` |
| draws nothing of its own | `the-reason-part` | `seen` `told` |
| draws nothing of its own | `the-reason-unread` | `seen` `told` |
| draws nothing of its own | `the-reason-withheld` | `seen` `told` |
| draws nothing of its own | `the-reason-reading` | `seen` `told` |
| draws nothing of its own | `the-reason-not-connected` | `seen` `told` |
| draws nothing of its own | `the-reason-not-chosen` | `seen` `told` |
| draws nothing of its own | `an-unknown-reason-is-unread` | `seen` |
| draws nothing of its own | `an-empty-reason-is-unread` | `seen` |
| draws nothing of its own | `no-reason-is-unread` | `seen` |
| draws nothing of its own | `a-reason-is-told-once` | `seen` |
| draws nothing of its own | `a-reason-taken-away-is-unread` | `readings` `seen` |
| draws nothing of its own | `a-reason-set-in-the-same-turn` | `seen` `drawings` |
| draws nothing of its own | `a-bad-reason-set-right-in-the-same-turn` | `seen` `drawings` |
| draws nothing of its own | `a-reason-set-after-the-turn` | `readings` `seen` |
| draws nothing of its own | `a-reason-that-changes` | `readings` `seen` |
| draws nothing of its own | `eight-reasons-worded-differently` | `seen` `alike` |
| draws nothing of its own | `the-words-in-german` | `seen` `alike` |
| draws nothing of its own | `text-never-replaces-the-reason` | `seen` `told` |
| draws nothing of its own | `the-page-words-for-none` | `seen` `told` |
| draws nothing of its own | `the-page-words-for-no-match` | `seen` `told` |
| draws nothing of its own | `the-page-words-for-part` | `seen` `told` |
| draws nothing of its own | `the-page-words-for-unread` | `seen` `told` |
| draws nothing of its own | `the-page-words-for-withheld` | `seen` `told` |
| draws nothing of its own | `the-page-words-for-reading` | `seen` `told` |
| draws nothing of its own | `the-page-words-for-not-connected` | `seen` `told` |
| draws nothing of its own | `the-page-words-for-not-chosen` | `seen` `told` |
| draws nothing of its own | `words-for-another-reason-are-not-shown` | `seen` `told` |
| draws nothing of its own | `reading-takes-no-words-for-nothing` | `seen` `drawings` |
| draws nothing of its own | `unread-label-with-an-unknown-reason` | `seen` |
| draws nothing of its own | `unread-label-with-an-empty-reason` | `seen` |
| draws nothing of its own | `unread-label-with-no-reason` | `seen` |
| draws nothing of its own | `emptied-words-give-the-parts-own` | `readings` `seen` |
| draws nothing of its own | `blank-words-give-the-parts-own` | `readings` `seen` |
| draws nothing of its own | `words-that-nobody-can-see-give-the-parts-own` | `readings` `seen` |
| draws nothing of its own | `words-taken-away-give-the-parts-own` | `readings` `seen` |
| draws nothing of its own | `the-old-words-go-with-the-old-reason` | `readings` `seen` |
| draws nothing of its own | `the-words-of-the-new-reason` | `readings` `seen` |
| draws nothing of its own | `words-that-change` | `readings` `seen` |
| draws nothing of its own | `a-language-without-words` | `seen` |
| draws nothing of its own | `page-words-on-a-language-without-words` | `seen` |
| draws nothing of its own | `the-language-changes` | `readings` `seen` |
| draws nothing of its own | `markup-is-text` | `seen` `heading` |
| draws nothing of its own | `unread-warns-with-words-of-the-page` | `seen` |
| draws nothing of its own | `the-other-reasons-are-neutral` | `seen` |
| draws nothing of its own | `the-warning-ends-with-the-reason` | `seen` |
| draws nothing of its own | `the-warning-comes-with-the-reason` | `seen` |
| draws nothing of its own | `the-focus-stays-in-a-child` | `seen` |
| draws nothing of its own | `the-same-child-takes-a-press-after-a-change` | `seen` |
| draws nothing of its own | `the-focus-stays-while-settings-change` | `seen` |
| draws nothing of its own | `a-new-button-takes-the-focus-in-the-same-turn` | `seen` |
| draws nothing of its own | `a-button-takes-the-focus-in-the-same-turn` | `seen` |
| draws nothing of its own | `a-failure-is-not-said-by-the-part` | `seen` |
| draws nothing of its own | `with-the-script-the-words-inside-are-gone` | `seen` `told` |
| draws nothing of its own | `elements-inside-stay` | `seen` |
| draws nothing of its own | `a-blank-between-two-elements-stays-a-gap` | `seen` `told` |
| draws nothing of its own | `words-between-two-elements-go-and-the-gap-stays` | `seen` `told` |
| draws nothing of its own | `words-inside-that-come-later-are-not-seen` | `seen` `told` |
| draws nothing of its own | `words-inside-that-come-later-stay-unseen-at-a-change` | `seen` `told` |
| draws nothing of its own | `an-element-that-comes-later-stays` | `seen` |
| draws nothing of its own | `reading-then-none` | `readings` `seen` `drawings` |
| draws nothing of its own | `reading-never-says-that-there-is-nothing` | `seen` `drawings` |
| draws nothing of its own | `reading-before-the-script-says-only-the-words-inside` | `seen` `drawings` |
| draws nothing of its own | `long-words` | `seen` |
| draws nothing of its own | `properties-that-are-set-count` | `readings` `seen` `heading` |
| draws nothing of its own | `the-reason-property-set-to-null-is-unread` | `readings` `seen` |
| draws nothing of its own | `the-words-set-by-their-properties` | `readings` `seen` |
| puts the reason before the title | `title-reason-sentence-and-children-in-order` | `seen` `told` |
| puts the reason before the title | `without-text-there-is-no-sentence` | `seen` |
| puts the reason before the title | `a-label-with-unseen-characters-between-letters-is-kept` | `seen` |
| puts the reason before the title | `a-label-that-comes-later-draws-the-heading` | `seen` |
| puts the reason before the title | `a-label-set-in-the-same-turn-is-not-missed` | `seen` `drawings` |
| puts the reason before the title | `two-parts-with-one-label` | `seen` |
| puts the reason before the title | `two-children-keep-their-order` | `seen` |
| puts the reason before the title | `the-part-draws-no-control` | `seen` |
| puts the reason before the title | `the-reason-none` | `seen` `told` |
| puts the reason before the title | `the-reason-no-match` | `seen` `told` |
| puts the reason before the title | `the-reason-part` | `seen` `told` |
| puts the reason before the title | `the-reason-unread` | `seen` `told` |
| puts the reason before the title | `the-reason-withheld` | `seen` `told` |
| puts the reason before the title | `the-reason-reading` | `seen` `told` |
| puts the reason before the title | `the-reason-not-connected` | `seen` `told` |
| puts the reason before the title | `the-reason-not-chosen` | `seen` `told` |
| puts the reason before the title | `an-unknown-reason-is-unread` | `seen` |
| puts the reason before the title | `an-empty-reason-is-unread` | `seen` |
| puts the reason before the title | `no-reason-is-unread` | `seen` |
| puts the reason before the title | `a-reason-is-told-once` | `seen` |
| puts the reason before the title | `a-reason-taken-away-is-unread` | `readings` `seen` |
| puts the reason before the title | `a-reason-set-in-the-same-turn` | `seen` `drawings` |
| puts the reason before the title | `a-bad-reason-set-right-in-the-same-turn` | `seen` `drawings` |
| puts the reason before the title | `a-reason-set-after-the-turn` | `readings` `seen` |
| puts the reason before the title | `a-reason-that-changes` | `readings` `seen` |
| puts the reason before the title | `eight-reasons-worded-differently` | `seen` |
| puts the reason before the title | `the-words-in-german` | `seen` |
| puts the reason before the title | `text-never-replaces-the-reason` | `seen` `told` |
| puts the reason before the title | `the-page-words-for-none` | `seen` `told` |
| puts the reason before the title | `the-page-words-for-no-match` | `seen` `told` |
| puts the reason before the title | `the-page-words-for-part` | `seen` `told` |
| puts the reason before the title | `the-page-words-for-unread` | `seen` `told` |
| puts the reason before the title | `the-page-words-for-withheld` | `seen` `told` |
| puts the reason before the title | `the-page-words-for-reading` | `seen` `told` |
| puts the reason before the title | `the-page-words-for-not-connected` | `seen` `told` |
| puts the reason before the title | `the-page-words-for-not-chosen` | `seen` `told` |
| puts the reason before the title | `words-for-another-reason-are-not-shown` | `seen` `told` |
| puts the reason before the title | `reading-takes-no-words-for-nothing` | `seen` `drawings` |
| puts the reason before the title | `unread-label-with-an-unknown-reason` | `seen` |
| puts the reason before the title | `unread-label-with-an-empty-reason` | `seen` |
| puts the reason before the title | `unread-label-with-no-reason` | `seen` |
| puts the reason before the title | `emptied-words-give-the-parts-own` | `readings` `seen` |
| puts the reason before the title | `blank-words-give-the-parts-own` | `readings` `seen` |
| puts the reason before the title | `words-that-nobody-can-see-give-the-parts-own` | `readings` `seen` |
| puts the reason before the title | `words-taken-away-give-the-parts-own` | `readings` `seen` |
| puts the reason before the title | `the-old-words-go-with-the-old-reason` | `readings` `seen` |
| puts the reason before the title | `the-words-of-the-new-reason` | `readings` `seen` |
| puts the reason before the title | `words-that-change` | `readings` `seen` |
| puts the reason before the title | `a-language-without-words` | `seen` |
| puts the reason before the title | `page-words-on-a-language-without-words` | `seen` |
| puts the reason before the title | `the-language-changes` | `readings` `seen` |
| puts the reason before the title | `markup-is-text` | `seen` |
| puts the reason before the title | `unread-warns-with-words-of-the-page` | `seen` |
| puts the reason before the title | `the-other-reasons-are-neutral` | `seen` |
| puts the reason before the title | `the-warning-ends-with-the-reason` | `seen` |
| puts the reason before the title | `the-warning-comes-with-the-reason` | `seen` |
| puts the reason before the title | `the-focus-stays-in-a-child` | `seen` |
| puts the reason before the title | `the-same-child-takes-a-press-after-a-change` | `seen` |
| puts the reason before the title | `a-new-button-takes-the-focus-in-the-same-turn` | `seen` |
| puts the reason before the title | `a-button-takes-the-focus-in-the-same-turn` | `seen` |
| puts the reason before the title | `a-failure-is-not-said-by-the-part` | `seen` |
| puts the reason before the title | `with-the-script-the-words-inside-are-gone` | `seen` `told` |
| puts the reason before the title | `elements-inside-stay` | `seen` |
| puts the reason before the title | `a-blank-between-two-elements-stays-a-gap` | `seen` `told` |
| puts the reason before the title | `words-between-two-elements-go-and-the-gap-stays` | `seen` `told` |
| puts the reason before the title | `words-inside-that-come-later-are-not-seen` | `seen` `told` |
| puts the reason before the title | `words-inside-that-come-later-stay-unseen-at-a-change` | `seen` `told` |
| puts the reason before the title | `an-element-that-comes-later-stays` | `seen` |
| puts the reason before the title | `reading-then-none` | `readings` `seen` `drawings` |
| puts the reason before the title | `reading-never-says-that-there-is-nothing` | `seen` `drawings` |
| puts the reason before the title | `reading-before-the-script-says-only-the-words-inside` | `seen` `drawings` |
| puts the reason before the title | `properties-that-are-set-count` | `readings` `seen` |
| puts the reason before the title | `the-reason-property-set-to-null-is-unread` | `readings` `seen` |
| puts the reason before the title | `the-words-set-by-their-properties` | `readings` `seen` |
| puts the sentence before the reason | `title-reason-sentence-and-children-in-order` | `seen` `told` |
| puts the sentence before the reason | `text-without-a-label` | `seen` |
| puts the sentence before the reason | `a-reason-is-told-once` | `seen` |
| puts the sentence before the reason | `text-never-replaces-the-reason` | `seen` `told` |
| puts the sentence before the reason | `markup-is-text` | `seen` |
| puts the sentence before the reason | `the-focus-stays-while-settings-change` | `seen` |
| puts the sentence before the reason | `long-words` | `seen` |
| puts the sentence before the reason | `properties-that-are-set-count` | `readings` `seen` |
| puts the elements of the page first | `title-reason-sentence-and-children-in-order` | `seen` `told` |
| puts the elements of the page first | `without-text-there-is-no-sentence` | `seen` |
| puts the elements of the page first | `without-a-label-the-reason-comes-first` | `seen` |
| puts the elements of the page first | `two-children-keep-their-order` | `seen` |
| puts the elements of the page first | `the-focus-stays-in-a-child` | `seen` |
| puts the elements of the page first | `the-same-child-takes-a-press-after-a-change` | `seen` |
| puts the elements of the page first | `the-focus-stays-while-settings-change` | `seen` |
| puts the elements of the page first | `a-new-button-takes-the-focus-in-the-same-turn` | `seen` |
| puts the elements of the page first | `a-button-takes-the-focus-in-the-same-turn` | `seen` |
| puts the elements of the page first | `elements-inside-stay` | `seen` |
| puts the elements of the page first | `a-blank-between-two-elements-stays-a-gap` | `seen` `told` |
| puts the elements of the page first | `words-between-two-elements-go-and-the-gap-stays` | `seen` `told` |
| puts the elements of the page first | `words-inside-that-come-later-are-not-seen` | `seen` `told` |
| puts the elements of the page first | `an-element-that-comes-later-stays` | `seen` |
| turns the elements of the page around | `title-reason-sentence-and-children-in-order` | `seen` `told` |
| turns the elements of the page around | `two-children-keep-their-order` | `seen` `children` `controls` |
| turns the elements of the page around | `the-focus-stays-in-a-child` | `seen` `children` |
| turns the elements of the page around | `elements-inside-stay` | `seen` `children` |
| turns the elements of the page around | `a-blank-between-two-elements-stays-a-gap` | `seen` `told` `gaps` |
| turns the elements of the page around | `words-between-two-elements-go-and-the-gap-stays` | `seen` `told` `gaps` |
| turns the elements of the page around | `an-element-that-comes-later-stays` | `seen` `children` |
| draws no heading | `title-reason-sentence-and-children-in-order` | `heading` |
| draws no heading | `without-text-there-is-no-sentence` | `heading` |
| draws no heading | `a-label-with-unseen-characters-between-letters-is-kept` | `heading` |
| draws no heading | `a-label-taken-away-takes-the-heading` | `readings` |
| draws no heading | `a-label-that-comes-later-draws-the-heading` | `heading` |
| draws no heading | `a-label-set-in-the-same-turn-is-not-missed` | `heading` |
| draws no heading | `heading-level-2` | `heading` |
| draws no heading | `heading-level-6` | `heading` |
| draws no heading | `heading-level-below-2-is-3` | `heading` |
| draws no heading | `heading-level-above-6-is-3` | `heading` |
| draws no heading | `heading-level-that-is-no-number-is-3` | `heading` |
| draws no heading | `heading-level-that-is-not-whole-is-3` | `heading` |
| draws no heading | `a-heading-level-that-changes` | `readings` `heading` |
| draws no heading | `two-parts-with-one-label` | `heading` |
| draws no heading | `markup-is-text` | `heading` |
| draws no heading | `properties-that-are-set-count` | `readings` `heading` |
| draws an empty heading without a label | `without-a-label-the-reason-comes-first` | `heading` |
| draws an empty heading without a label | `text-without-a-label` | `heading` |
| draws an empty heading without a label | `an-empty-label-gives-no-heading` | `heading` |
| draws an empty heading without a label | `a-label-of-blanks-gives-no-heading` | `heading` |
| draws an empty heading without a label | `a-label-that-nobody-can-see-gives-no-heading` | `heading` |
| draws an empty heading without a label | `a-label-taken-away-takes-the-heading` | `heading` |
| draws an empty heading without a label | `a-label-that-comes-later-draws-the-heading` | `readings` |
| does not tell of a missing label | `without-a-label-the-reason-comes-first` | `warnings` |
| does not tell of a missing label | `text-without-a-label` | `warnings` |
| does not tell of a missing label | `an-empty-label-gives-no-heading` | `warnings` |
| does not tell of a missing label | `a-label-of-blanks-gives-no-heading` | `warnings` |
| does not tell of a missing label | `a-label-that-nobody-can-see-gives-no-heading` | `warnings` |
| does not tell of a missing label | `a-label-taken-away-takes-the-heading` | `warnings` |
| does not tell of a missing label | `a-label-that-comes-later-draws-the-heading` | `readings` `warnings` |
| takes an empty label for one | `an-empty-label-gives-no-heading` | `heading` `warnings` |
| takes a label of blanks for one | `a-label-of-blanks-gives-no-heading` | `seen` `heading` `warnings` |
| takes characters nobody sees for a label | `a-label-that-nobody-can-see-gives-no-heading` | `seen` `heading` `warnings` |
| takes a soft hyphen for a label | `a-label-that-nobody-can-see-gives-no-heading` | `seen` `heading` `warnings` |
| strips unseen characters from a label | `a-label-with-unseen-characters-between-letters-is-kept` | `seen` `heading` |
| keeps the heading after the label is taken away | `a-label-taken-away-takes-the-heading` | `seen` `heading` `warnings` |
| keeps the heading after the label is taken away | `the-focus-stays-while-settings-change` | `seen` |
| draws no heading for a label that comes later | `a-label-that-comes-later-draws-the-heading` | `seen` `heading` |
| draws no heading for a label that comes later | `properties-that-are-set-count` | `readings` `seen` `heading` |
| always draws level 3 | `heading-level-2` | `heading` |
| always draws level 3 | `heading-level-6` | `heading` |
| always draws level 3 | `a-heading-level-that-changes` | `readings` `heading` |
| always draws level 3 | `properties-that-are-set-count` | `readings` `heading` |
| takes any heading level | `heading-level-below-2-is-3` | `heading` |
| takes any heading level | `heading-level-above-6-is-3` | `heading` |
| takes any heading level | `heading-level-that-is-no-number-is-3` | `heading` |
| takes any heading level | `heading-level-that-is-not-whole-is-3` | `heading` |
| cuts the heading level to a whole number | `heading-level-that-is-not-whole-is-3` | `heading` |
| keeps the first heading level | `a-heading-level-that-changes` | `heading` |
| keeps the first heading level | `properties-that-are-set-count` | `readings` `heading` |
| makes an id from the label | `two-parts-with-one-label` | `labelIds` |
| draws one heading for two parts with one label | `two-parts-with-one-label` | `seen` `heading` |
| draws one heading for two parts with one label | `eight-reasons-worded-differently` | `seen` |
| draws one heading for two parts with one label | `the-words-in-german` | `seen` |
| draws one heading for two parts with one label | `words-that-nobody-can-see-give-the-parts-own` | `readings` `seen` |
| draws one heading for two parts with one label | `the-other-reasons-are-neutral` | `seen` |
| draws one heading for two parts with one label | `the-words-set-by-their-properties` | `readings` `seen` |
| draws a button of its own | `the-part-draws-no-control` | `controls` |
| draws a button of its own | `the-action-is-the-control-of-the-page` | `controls` |
| takes an unknown reason for none | `an-unknown-reason-is-unread` | `seen` `tone` |
| takes an unknown reason for none | `a-reason-is-told-once` | `seen` |
| takes an unknown reason for none | `unread-label-with-an-unknown-reason` | `seen` |
| takes an empty reason for none | `an-empty-reason-is-unread` | `seen` `tone` |
| takes an empty reason for none | `unread-label-with-an-empty-reason` | `seen` |
| takes a missing reason for none | `no-reason-is-unread` | `seen` `tone` |
| takes a missing reason for none | `a-reason-taken-away-is-unread` | `seen` |
| takes a missing reason for none | `a-reason-set-after-the-turn` | `readings` |
| takes a missing reason for none | `unread-label-with-no-reason` | `seen` |
| takes a missing reason for none | `the-reason-property-set-to-null-is-unread` | `seen` |
| does not tell of a reason it cannot read | `an-unknown-reason-is-unread` | `warnings` |
| does not tell of a reason it cannot read | `an-empty-reason-is-unread` | `warnings` |
| does not tell of a reason it cannot read | `no-reason-is-unread` | `warnings` |
| does not tell of a reason it cannot read | `a-reason-is-told-once` | `readings` `warnings` |
| does not tell of a reason it cannot read | `a-reason-taken-away-is-unread` | `warnings` |
| does not tell of a reason it cannot read | `a-reason-set-after-the-turn` | `readings` `warnings` |
| does not tell of a reason it cannot read | `unread-label-with-an-unknown-reason` | `warnings` |
| does not tell of a reason it cannot read | `unread-label-with-an-empty-reason` | `warnings` |
| does not tell of a reason it cannot read | `unread-label-with-no-reason` | `warnings` |
| does not tell of a reason it cannot read | `the-reason-property-set-to-null-is-unread` | `warnings` |
| tells of a bad reason at every drawing | `a-reason-is-told-once` | `warnings` |
| tells of a bad reason at every drawing | `a-reason-set-after-the-turn` | `warnings` |
| draws before the turn has ended | `a-label-set-in-the-same-turn-is-not-missed` | `warnings` `drawings` |
| draws before the turn has ended | `a-reason-set-in-the-same-turn` | `drawings` `warnings` |
| draws before the turn has ended | `a-bad-reason-set-right-in-the-same-turn` | `drawings` `warnings` |
| draws before the turn has ended | `reading-never-says-that-there-is-nothing` | `drawings` `warnings` |
| warns before the turn has ended | `a-label-set-in-the-same-turn-is-not-missed` | `warnings` |
| warns before the turn has ended | `a-reason-set-in-the-same-turn` | `warnings` |
| warns before the turn has ended | `a-bad-reason-set-right-in-the-same-turn` | `warnings` |
| warns before the turn has ended | `reading-never-says-that-there-is-nothing` | `warnings` |
| keeps the first reason | `a-reason-taken-away-is-unread` | `seen` `warnings` |
| keeps the first reason | `a-bad-reason-set-right-in-the-same-turn` | `seen` `drawings` |
| keeps the first reason | `a-reason-set-after-the-turn` | `seen` |
| keeps the first reason | `a-reason-that-changes` | `readings` `seen` |
| keeps the first reason | `the-old-words-go-with-the-old-reason` | `readings` |
| keeps the first reason | `the-words-of-the-new-reason` | `seen` |
| keeps the first reason | `the-warning-ends-with-the-reason` | `seen` `tone` |
| keeps the first reason | `the-warning-comes-with-the-reason` | `seen` `tone` |
| keeps the first reason | `the-focus-stays-in-a-child` | `seen` |
| keeps the first reason | `a-new-button-takes-the-focus-in-the-same-turn` | `seen` |
| keeps the first reason | `a-button-takes-the-focus-in-the-same-turn` | `seen` |
| keeps the first reason | `a-failure-is-not-said-by-the-part` | `seen` |
| keeps the first reason | `words-inside-that-come-later-stay-unseen-at-a-change` | `seen` `told` |
| keeps the first reason | `an-element-that-comes-later-stays` | `seen` |
| keeps the first reason | `reading-then-none` | `seen` `drawings` |
| keeps the first reason | `properties-that-are-set-count` | `seen` |
| keeps the first reason | `the-reason-property-set-to-null-is-unread` | `seen` `warnings` |
| takes part for none | `the-reason-part` | `seen` `told` |
| takes part for none | `a-reason-that-changes` | `readings` |
| takes part for none | `eight-reasons-worded-differently` | `seen` `alike` |
| takes part for none | `the-words-in-german` | `seen` `alike` |
| takes part for none | `the-page-words-for-part` | `seen` `told` |
| takes part for none | `the-other-reasons-are-neutral` | `seen` |
| takes part for none | `the-words-set-by-their-properties` | `readings` `seen` |
| takes no-match for none | `the-reason-no-match` | `seen` `told` |
| takes no-match for none | `a-reason-that-changes` | `readings` |
| takes no-match for none | `eight-reasons-worded-differently` | `seen` `alike` |
| takes no-match for none | `the-words-in-german` | `seen` `alike` |
| takes no-match for none | `the-page-words-for-no-match` | `seen` `told` |
| takes no-match for none | `the-other-reasons-are-neutral` | `seen` |
| takes no-match for none | `the-words-set-by-their-properties` | `readings` `seen` |
| takes withheld for unread | `the-reason-withheld` | `seen` `told` |
| takes withheld for unread | `a-bad-reason-set-right-in-the-same-turn` | `seen` `drawings` |
| takes withheld for unread | `a-reason-that-changes` | `readings` |
| takes withheld for unread | `eight-reasons-worded-differently` | `seen` `alike` |
| takes withheld for unread | `the-words-in-german` | `seen` `alike` |
| takes withheld for unread | `the-page-words-for-withheld` | `seen` `told` |
| takes withheld for unread | `the-other-reasons-are-neutral` | `seen` `tone` `toneWithoutColour` |
| takes withheld for unread | `the-words-set-by-their-properties` | `readings` `seen` |
| takes not-connected for unread | `the-reason-not-connected` | `seen` `told` |
| takes not-connected for unread | `a-reason-that-changes` | `readings` |
| takes not-connected for unread | `eight-reasons-worded-differently` | `seen` `alike` |
| takes not-connected for unread | `the-words-in-german` | `seen` `alike` |
| takes not-connected for unread | `the-page-words-for-not-connected` | `seen` `told` |
| takes not-connected for unread | `the-other-reasons-are-neutral` | `seen` `tone` `toneWithoutColour` |
| takes not-connected for unread | `the-words-set-by-their-properties` | `readings` `seen` |
| takes not-chosen for none | `the-reason-not-chosen` | `seen` `told` |
| takes not-chosen for none | `a-reason-that-changes` | `seen` |
| takes not-chosen for none | `eight-reasons-worded-differently` | `seen` `alike` |
| takes not-chosen for none | `the-words-in-german` | `seen` `alike` |
| takes not-chosen for none | `the-page-words-for-not-chosen` | `seen` `told` |
| takes not-chosen for none | `the-other-reasons-are-neutral` | `seen` |
| takes not-chosen for none | `the-words-set-by-their-properties` | `readings` `seen` |
| takes reading for none | `the-reason-reading` | `seen` `told` |
| takes reading for none | `a-reason-that-changes` | `readings` |
| takes reading for none | `eight-reasons-worded-differently` | `seen` `alike` |
| takes reading for none | `the-words-in-german` | `seen` `alike` |
| takes reading for none | `the-page-words-for-reading` | `seen` `told` |
| takes reading for none | `reading-takes-no-words-for-nothing` | `seen` `drawings` |
| takes reading for none | `the-words-of-the-new-reason` | `readings` |
| takes reading for none | `the-other-reasons-are-neutral` | `seen` |
| takes reading for none | `the-focus-stays-in-a-child` | `seen` |
| takes reading for none | `reading-then-none` | `readings` `drawings` |
| takes reading for none | `reading-never-says-that-there-is-nothing` | `seen` `drawings` |
| takes reading for none | `reading-before-the-script-says-only-the-words-inside` | `seen` `drawings` |
| takes reading for none | `the-words-set-by-their-properties` | `readings` `seen` |
| takes unread for none | `two-parts-with-one-label` | `seen` |
| takes unread for none | `the-part-draws-no-control` | `seen` |
| takes unread for none | `the-reason-unread` | `seen` `told` |
| takes unread for none | `a-reason-that-changes` | `readings` |
| takes unread for none | `eight-reasons-worded-differently` | `seen` `alike` |
| takes unread for none | `the-words-in-german` | `seen` `alike` |
| takes unread for none | `text-never-replaces-the-reason` | `seen` `told` |
| takes unread for none | `the-page-words-for-unread` | `seen` `told` |
| takes unread for none | `words-taken-away-give-the-parts-own` | `readings` `seen` |
| takes unread for none | `the-old-words-go-with-the-old-reason` | `readings` |
| takes unread for none | `unread-warns` | `tone` `toneWithoutColour` |
| takes unread for none | `unread-warns-with-words-of-the-page` | `seen` `tone` `toneWithoutColour` |
| takes unread for none | `the-warning-ends-with-the-reason` | `readings` |
| takes unread for none | `the-warning-comes-with-the-reason` | `seen` `tone` |
| takes unread for none | `the-same-child-takes-a-press-after-a-change` | `seen` |
| takes unread for none | `a-new-button-takes-the-focus-in-the-same-turn` | `seen` |
| takes unread for none | `a-button-takes-the-focus-in-the-same-turn` | `seen` |
| takes unread for none | `a-failure-is-not-said-by-the-part` | `seen` |
| takes unread for none | `an-element-that-comes-later-stays` | `seen` |
| takes unread for none | `properties-that-are-set-count` | `seen` |
| takes unread for none | `the-words-set-by-their-properties` | `readings` `seen` |
| says no reason where the page gives a sentence | `title-reason-sentence-and-children-in-order` | `seen` `told` |
| says no reason where the page gives a sentence | `text-without-a-label` | `seen` |
| says no reason where the page gives a sentence | `a-reason-is-told-once` | `seen` |
| says no reason where the page gives a sentence | `text-never-replaces-the-reason` | `seen` `told` |
| says no reason where the page gives a sentence | `markup-is-text` | `seen` |
| says no reason where the page gives a sentence | `the-focus-stays-while-settings-change` | `seen` |
| says no reason where the page gives a sentence | `long-words` | `seen` |
| says no reason where the page gives a sentence | `properties-that-are-set-count` | `readings` `seen` |
| writes a zero for none | `title-reason-sentence-and-children-in-order` | `seen` `told` |
| writes a zero for none | `without-text-there-is-no-sentence` | `seen` |
| writes a zero for none | `without-a-label-the-reason-comes-first` | `seen` |
| writes a zero for none | `text-without-a-label` | `seen` |
| writes a zero for none | `an-empty-label-gives-no-heading` | `seen` |
| writes a zero for none | `a-label-of-blanks-gives-no-heading` | `seen` |
| writes a zero for none | `a-label-that-nobody-can-see-gives-no-heading` | `seen` |
| writes a zero for none | `a-label-taken-away-takes-the-heading` | `seen` |
| writes a zero for none | `a-label-that-comes-later-draws-the-heading` | `seen` |
| writes a zero for none | `a-label-set-in-the-same-turn-is-not-missed` | `seen` `drawings` |
| writes a zero for none | `two-parts-with-one-label` | `seen` |
| writes a zero for none | `two-children-keep-their-order` | `seen` |
| writes a zero for none | `the-reason-none` | `seen` `told` |
| writes a zero for none | `a-reason-taken-away-is-unread` | `readings` |
| writes a zero for none | `a-reason-set-in-the-same-turn` | `seen` `drawings` |
| writes a zero for none | `a-bad-reason-set-right-in-the-same-turn` | `drawings` |
| writes a zero for none | `a-reason-set-after-the-turn` | `seen` |
| writes a zero for none | `a-reason-that-changes` | `readings` |
| writes a zero for none | `eight-reasons-worded-differently` | `seen` `digits` |
| writes a zero for none | `the-words-in-german` | `seen` |
| writes a zero for none | `words-for-another-reason-are-not-shown` | `seen` `told` |
| writes a zero for none | `emptied-words-give-the-parts-own` | `seen` |
| writes a zero for none | `blank-words-give-the-parts-own` | `seen` |
| writes a zero for none | `words-that-nobody-can-see-give-the-parts-own` | `seen` |
| writes a zero for none | `a-language-without-words` | `seen` |
| writes a zero for none | `the-language-changes` | `readings` `seen` |
| writes a zero for none | `the-other-reasons-are-neutral` | `seen` |
| writes a zero for none | `the-warning-ends-with-the-reason` | `seen` |
| writes a zero for none | `the-focus-stays-while-settings-change` | `seen` |
| writes a zero for none | `with-the-script-the-words-inside-are-gone` | `seen` `told` |
| writes a zero for none | `elements-inside-stay` | `seen` |
| writes a zero for none | `a-blank-between-two-elements-stays-a-gap` | `seen` `told` |
| writes a zero for none | `words-between-two-elements-go-and-the-gap-stays` | `seen` `told` |
| writes a zero for none | `words-inside-that-come-later-are-not-seen` | `seen` `told` |
| writes a zero for none | `words-inside-that-come-later-stay-unseen-at-a-change` | `seen` `told` |
| writes a zero for none | `reading-then-none` | `seen` `drawings` |
| writes a zero for none | `properties-that-are-set-count` | `readings` |
| writes a zero for none | `the-reason-property-set-to-null-is-unread` | `readings` |
| writes a zero for none | `the-words-set-by-their-properties` | `readings` |
| says the same for none and part | `the-reason-part` | `seen` `told` |
| says the same for none and part | `a-reason-that-changes` | `readings` |
| says the same for none and part | `eight-reasons-worded-differently` | `seen` `alike` |
| says the same for none and part | `the-words-in-german` | `seen` `alike` |
| says the same for none and part | `the-other-reasons-are-neutral` | `seen` |
| says the same for none and part | `the-words-set-by-their-properties` | `readings` |
| says its words in English on every page | `a-reason-is-told-once` | `seen` |
| says its words in English on every page | `the-words-in-german` | `seen` |
| says its words in English on every page | `the-language-changes` | `readings` |
| keeps the words of the old language | `a-reason-is-told-once` | `seen` |
| keeps the words of the old language | `the-language-changes` | `readings` |
| does not read the labels | `a-label-with-unseen-characters-between-letters-is-kept` | `seen` |
| does not read the labels | `the-page-words-for-none` | `seen` `told` |
| does not read the labels | `the-page-words-for-no-match` | `seen` `told` |
| does not read the labels | `the-page-words-for-part` | `seen` `told` |
| does not read the labels | `the-page-words-for-unread` | `seen` `told` |
| does not read the labels | `the-page-words-for-withheld` | `seen` `told` |
| does not read the labels | `the-page-words-for-reading` | `seen` `told` |
| does not read the labels | `the-page-words-for-not-connected` | `seen` `told` |
| does not read the labels | `the-page-words-for-not-chosen` | `seen` `told` |
| does not read the labels | `unread-label-with-an-unknown-reason` | `seen` |
| does not read the labels | `unread-label-with-an-empty-reason` | `seen` |
| does not read the labels | `unread-label-with-no-reason` | `seen` |
| does not read the labels | `emptied-words-give-the-parts-own` | `readings` |
| does not read the labels | `blank-words-give-the-parts-own` | `readings` |
| does not read the labels | `words-that-nobody-can-see-give-the-parts-own` | `readings` |
| does not read the labels | `words-taken-away-give-the-parts-own` | `readings` |
| does not read the labels | `the-old-words-go-with-the-old-reason` | `readings` `seen` |
| does not read the labels | `the-words-of-the-new-reason` | `readings` `seen` |
| does not read the labels | `words-that-change` | `readings` `seen` |
| does not read the labels | `page-words-on-a-language-without-words` | `seen` `marked` |
| does not read the labels | `markup-is-text` | `seen` |
| does not read the labels | `unread-warns-with-words-of-the-page` | `seen` |
| does not read the labels | `long-words` | `seen` |
| does not read the labels | `the-words-set-by-their-properties` | `seen` |
| shows the words for another reason | `words-for-another-reason-are-not-shown` | `seen` `told` |
| shows the words for another reason | `reading-takes-no-words-for-nothing` | `seen` `drawings` |
| shows the words for another reason | `the-old-words-go-with-the-old-reason` | `readings` |
| does not use unread-label for a bad reason | `unread-label-with-an-unknown-reason` | `seen` |
| does not use unread-label for a bad reason | `unread-label-with-an-empty-reason` | `seen` |
| does not use unread-label for a bad reason | `unread-label-with-no-reason` | `seen` |
| shows empty words | `emptied-words-give-the-parts-own` | `seen` |
| shows blank words | `blank-words-give-the-parts-own` | `seen` |
| shows words that nobody can see | `words-that-nobody-can-see-give-the-parts-own` | `seen` |
| keeps words that were taken away | `words-taken-away-give-the-parts-own` | `seen` |
| keeps the words of the old reason | `the-old-words-go-with-the-old-reason` | `readings` |
| keeps the words of the old reason | `the-words-of-the-new-reason` | `seen` |
| keeps the first words for a reason | `emptied-words-give-the-parts-own` | `seen` |
| keeps the first words for a reason | `blank-words-give-the-parts-own` | `seen` |
| keeps the first words for a reason | `words-that-nobody-can-see-give-the-parts-own` | `seen` |
| keeps the first words for a reason | `words-taken-away-give-the-parts-own` | `seen` |
| keeps the first words for a reason | `words-that-change` | `seen` |
| says its own words beside the page words | `a-label-with-unseen-characters-between-letters-is-kept` | `seen` |
| says its own words beside the page words | `the-page-words-for-none` | `seen` `told` |
| says its own words beside the page words | `the-page-words-for-no-match` | `seen` `told` |
| says its own words beside the page words | `the-page-words-for-part` | `seen` `told` |
| says its own words beside the page words | `the-page-words-for-unread` | `seen` `told` |
| says its own words beside the page words | `the-page-words-for-withheld` | `seen` `told` |
| says its own words beside the page words | `the-page-words-for-reading` | `seen` `told` |
| says its own words beside the page words | `the-page-words-for-not-connected` | `seen` `told` |
| says its own words beside the page words | `the-page-words-for-not-chosen` | `seen` `told` |
| says its own words beside the page words | `unread-label-with-an-unknown-reason` | `seen` |
| says its own words beside the page words | `unread-label-with-an-empty-reason` | `seen` |
| says its own words beside the page words | `unread-label-with-no-reason` | `seen` |
| says its own words beside the page words | `emptied-words-give-the-parts-own` | `readings` |
| says its own words beside the page words | `blank-words-give-the-parts-own` | `readings` |
| says its own words beside the page words | `words-that-nobody-can-see-give-the-parts-own` | `readings` |
| says its own words beside the page words | `words-taken-away-give-the-parts-own` | `readings` |
| says its own words beside the page words | `the-old-words-go-with-the-old-reason` | `readings` `seen` |
| says its own words beside the page words | `the-words-of-the-new-reason` | `readings` `seen` |
| says its own words beside the page words | `words-that-change` | `readings` `seen` |
| says its own words beside the page words | `page-words-on-a-language-without-words` | `seen` |
| says its own words beside the page words | `markup-is-text` | `seen` |
| says its own words beside the page words | `unread-warns-with-words-of-the-page` | `seen` |
| says its own words beside the page words | `long-words` | `seen` |
| says its own words beside the page words | `the-words-set-by-their-properties` | `seen` |
| never marks the language of its words | `a-language-without-words` | `marked` |
| never marks the language of its words | `the-language-changes` | `marked` |
| marks the page words with its own language | `the-page-words-for-none` | `marked` |
| marks the page words with its own language | `the-page-words-for-no-match` | `marked` |
| marks the page words with its own language | `the-page-words-for-part` | `marked` |
| marks the page words with its own language | `the-page-words-for-unread` | `marked` |
| marks the page words with its own language | `the-page-words-for-withheld` | `marked` |
| marks the page words with its own language | `the-page-words-for-reading` | `marked` |
| marks the page words with its own language | `the-page-words-for-not-connected` | `marked` |
| marks the page words with its own language | `the-page-words-for-not-chosen` | `marked` |
| marks the page words with its own language | `page-words-on-a-language-without-words` | `marked` |
| reads words as markup | `markup-is-text` | `seen` `noElement` |
| never warns | `an-unknown-reason-is-unread` | `tone` |
| never warns | `an-empty-reason-is-unread` | `tone` |
| never warns | `no-reason-is-unread` | `tone` |
| never warns | `unread-warns` | `tone` `toneWithoutColour` |
| never warns | `unread-warns-with-words-of-the-page` | `tone` `toneWithoutColour` |
| never warns | `the-warning-ends-with-the-reason` | `readings` |
| never warns | `the-warning-comes-with-the-reason` | `tone` |
| warns for not-connected | `the-other-reasons-are-neutral` | `tone` `toneWithoutColour` |
| warns for every reason | `the-other-reasons-are-neutral` | `tone` `toneWithoutColour` |
| warns for every reason | `the-warning-ends-with-the-reason` | `tone` |
| warns for every reason | `the-warning-comes-with-the-reason` | `readings` |
| warns by colour without the words of the reason | `two-parts-with-one-label` | `seen` |
| warns by colour without the words of the reason | `the-part-draws-no-control` | `seen` |
| warns by colour without the words of the reason | `the-reason-unread` | `seen` `told` |
| warns by colour without the words of the reason | `an-unknown-reason-is-unread` | `seen` |
| warns by colour without the words of the reason | `an-empty-reason-is-unread` | `seen` |
| warns by colour without the words of the reason | `no-reason-is-unread` | `seen` |
| warns by colour without the words of the reason | `a-reason-is-told-once` | `seen` |
| warns by colour without the words of the reason | `a-reason-taken-away-is-unread` | `seen` |
| warns by colour without the words of the reason | `a-reason-set-after-the-turn` | `readings` |
| warns by colour without the words of the reason | `a-reason-that-changes` | `readings` |
| warns by colour without the words of the reason | `eight-reasons-worded-differently` | `seen` |
| warns by colour without the words of the reason | `the-words-in-german` | `seen` |
| warns by colour without the words of the reason | `text-never-replaces-the-reason` | `seen` `told` |
| warns by colour without the words of the reason | `the-page-words-for-unread` | `seen` `told` |
| warns by colour without the words of the reason | `unread-label-with-an-unknown-reason` | `seen` |
| warns by colour without the words of the reason | `unread-label-with-an-empty-reason` | `seen` |
| warns by colour without the words of the reason | `unread-label-with-no-reason` | `seen` |
| warns by colour without the words of the reason | `words-taken-away-give-the-parts-own` | `readings` `seen` |
| warns by colour without the words of the reason | `the-old-words-go-with-the-old-reason` | `readings` |
| warns by colour without the words of the reason | `unread-warns` | `toneWithoutColour` |
| warns by colour without the words of the reason | `unread-warns-with-words-of-the-page` | `seen` `toneWithoutColour` |
| warns by colour without the words of the reason | `the-warning-comes-with-the-reason` | `seen` |
| warns by colour without the words of the reason | `the-same-child-takes-a-press-after-a-change` | `seen` |
| warns by colour without the words of the reason | `a-new-button-takes-the-focus-in-the-same-turn` | `seen` |
| warns by colour without the words of the reason | `a-button-takes-the-focus-in-the-same-turn` | `seen` |
| warns by colour without the words of the reason | `a-failure-is-not-said-by-the-part` | `seen` |
| warns by colour without the words of the reason | `an-element-that-comes-later-stays` | `seen` |
| warns by colour without the words of the reason | `properties-that-are-set-count` | `seen` |
| warns by colour without the words of the reason | `the-reason-property-set-to-null-is-unread` | `seen` |
| warns by colour without the words of the reason | `the-words-set-by-their-properties` | `readings` `seen` |
| keeps the warning after the reason changes | `the-warning-ends-with-the-reason` | `tone` |
| draws the tone of the first reason | `the-warning-ends-with-the-reason` | `tone` |
| draws the tone of the first reason | `the-warning-comes-with-the-reason` | `tone` |
| draws the elements anew at a change | `the-focus-stays-in-a-child` | `children` `focused` |
| draws the elements anew at a change | `the-same-child-takes-a-press-after-a-change` | `presses` |
| draws the elements anew at a change | `the-focus-stays-while-settings-change` | `focused` `children` |
| draws the elements anew at a change | `a-button-takes-the-focus-in-the-same-turn` | `children` `focused` |
| draws the elements anew at a change | `an-element-that-comes-later-stays` | `children` |
| moves the focus at a change | `the-focus-stays-in-a-child` | `focused` |
| moves the focus at a change | `the-focus-stays-while-settings-change` | `focused` |
| moves the elements at the end of the turn | `the-focus-stays-in-a-child` | `focused` |
| moves the elements at the end of the turn | `the-focus-stays-while-settings-change` | `focused` |
| moves the elements at the end of the turn | `a-new-button-takes-the-focus-in-the-same-turn` | `focused` |
| moves the elements at the end of the turn | `a-button-takes-the-focus-in-the-same-turn` | `focused` |
| moves a new element into place at the end of the turn | `a-new-button-takes-the-focus-in-the-same-turn` | `focused` |
| says each change | `a-failure-is-not-said-by-the-part` | `said` |
| says each change | `reading-then-none` | `said` |
| is a live region | `a-failure-is-not-said-by-the-part` | `partLive` |
| shows the bare words beside its own | `with-the-script-the-words-inside-are-gone` | `seen` `told` |
| shows the bare words beside its own | `elements-inside-stay` | `seen` |
| shows the bare words beside its own | `a-blank-between-two-elements-stays-a-gap` | `seen` `told` |
| shows the bare words beside its own | `words-between-two-elements-go-and-the-gap-stays` | `seen` `told` |
| shows the bare words beside its own | `words-inside-that-come-later-are-not-seen` | `seen` `told` |
| shows the bare words beside its own | `words-inside-that-come-later-stay-unseen-at-a-change` | `seen` `told` |
| shows the bare words beside its own | `reading-never-says-that-there-is-nothing` | `seen` `drawings` |
| shows the bare words beside its own | `reading-before-the-script-says-only-the-words-inside` | `seen` `drawings` |
| tells the bare words that it does not show | `with-the-script-the-words-inside-are-gone` | `told` |
| tells the bare words that it does not show | `a-blank-between-two-elements-stays-a-gap` | `told` |
| tells the bare words that it does not show | `words-between-two-elements-go-and-the-gap-stays` | `told` |
| tells the bare words that it does not show | `words-inside-that-come-later-are-not-seen` | `told` |
| tells the bare words that it does not show | `words-inside-that-come-later-stay-unseen-at-a-change` | `told` |
| shows bare words that come later | `words-inside-that-come-later-are-not-seen` | `seen` `told` |
| shows bare words that come later | `words-inside-that-come-later-stay-unseen-at-a-change` | `seen` `told` |
| takes the elements away with the bare words | `elements-inside-stay` | `seen` `children` |
| takes the elements away with the bare words | `a-blank-between-two-elements-stays-a-gap` | `seen` `told` `gaps` |
| takes the elements away with the bare words | `words-between-two-elements-go-and-the-gap-stays` | `seen` `told` `gaps` |
| takes the elements away with the bare words | `words-inside-that-come-later-are-not-seen` | `seen` `told` |
| takes a blank between elements for bare words | `a-blank-between-two-elements-stays-a-gap` | `gaps` |
| takes words between elements away with their blanks | `words-between-two-elements-go-and-the-gap-stays` | `gaps` |
| takes the blanks away with the bare words | `a-blank-between-two-elements-stays-a-gap` | `gaps` |
| takes the blanks away with the bare words | `words-between-two-elements-go-and-the-gap-stays` | `gaps` |
| hides the words inside without script | `before-the-script-the-words-inside-are-seen` | `seen` `told` `drawings` |
| hides the words inside without script | `with-the-script-the-words-inside-are-gone` | `readings` |
| hides the words inside without script | `elements-inside-stay` | `readings` |
| hides the words inside without script | `reading-before-the-script-says-only-the-words-inside` | `readings` `drawings` |
| draws its words before the script | `before-the-script-the-words-inside-are-seen` | `seen` `told` `drawings` |
| draws its words before the script | `with-the-script-the-words-inside-are-gone` | `readings` |
| draws its words before the script | `elements-inside-stay` | `readings` |
| draws its words before the script | `reading-before-the-script-says-only-the-words-inside` | `readings` `drawings` |
| says that there is nothing before the reason | `reading-takes-no-words-for-nothing` | `drawings` |
| says that there is nothing before the reason | `reading-then-none` | `drawings` |
| says that there is nothing before the reason | `reading-never-says-that-there-is-nothing` | `drawings` |
| says that there is nothing before the reason | `reading-before-the-script-says-only-the-words-inside` | `drawings` |
| drops an element that comes later | `a-new-button-takes-the-focus-in-the-same-turn` | `seen` `children` |
| drops an element that comes later | `an-element-that-comes-later-stays` | `seen` `children` |
| lets a long word push the page sideways | `long-words` | `sideways` |
| lets a long word leave its place | `long-words` | `inPlace` |
| cuts a long word off | `long-words` | `cutOff` |
| has no properties for its attributes | `the-properties-are-the-attributes` | `properties` |
| does not read a property that is set | `properties-that-are-set-count` | `readings` `seen` `heading` |
| does not read a property that is set | `the-reason-property-set-to-null-is-unread` | `seen` `warnings` |
| does not read a property that is set | `the-words-set-by-their-properties` | `seen` |
| has no properties for its labels | `the-properties-are-the-attributes` | `properties` |
| has no properties for its labels | `the-words-set-by-their-properties` | `seen` |
| keeps the reason at a property set to null | `the-reason-property-set-to-null-is-unread` | `seen` `warnings` |
| draws nothing of its own | `a-reference-instead-of-a-label` | `seen` |
| draws nothing of its own | `a-referenced-heading-that-comes-in-the-same-turn` | `seen` |
| draws nothing of its own | `a-label-taken-away-leaves-the-reference` | `readings` `seen` |
| draws nothing of its own | `a-label-beside-a-reference-is-the-heading` | `seen` `heading` |
| puts the reason before the title | `a-label-beside-a-reference-is-the-heading` | `seen` |
| draws no heading | `a-label-taken-away-leaves-the-reference` | `readings` |
| draws no heading | `a-label-beside-a-reference-is-the-heading` | `heading` |
| draws an empty heading without a label | `a-reference-instead-of-a-label` | `heading` |
| draws an empty heading without a label | `a-reference-to-no-element-is-told` | `heading` |
| draws an empty heading without a label | `a-reference-to-an-element-without-words-is-told` | `heading` |
| draws an empty heading without a label | `one-of-several-references-is-enough` | `heading` |
| draws an empty heading without a label | `a-reference-in-the-parts-own-tree` | `heading` |
| draws an empty heading without a label | `a-reference-into-another-tree-is-told` | `heading` |
| draws an empty heading without a label | `a-referenced-heading-that-comes-in-the-same-turn` | `heading` |
| draws an empty heading without a label | `a-reference-that-comes-to-lead-nowhere-is-told` | `heading` |
| draws an empty heading without a label | `a-reference-taken-away-is-told` | `heading` |
| draws an empty heading without a label | `a-label-taken-away-leaves-the-reference` | `heading` |
| does not tell of a missing label | `a-reference-to-no-element-is-told` | `warnings` |
| does not tell of a missing label | `a-reference-to-an-element-without-words-is-told` | `warnings` |
| does not tell of a missing label | `a-reference-into-another-tree-is-told` | `warnings` |
| does not tell of a missing label | `a-reference-that-comes-to-lead-nowhere-is-told` | `warnings` |
| does not tell of a missing label | `a-reference-taken-away-is-told` | `warnings` |
| keeps the heading after the label is taken away | `a-label-taken-away-leaves-the-reference` | `seen` `heading` |
| does not read a reference | `a-reference-instead-of-a-label` | `warnings` |
| does not read a reference | `one-of-several-references-is-enough` | `warnings` |
| does not read a reference | `a-reference-in-the-parts-own-tree` | `warnings` |
| does not read a reference | `a-referenced-heading-that-comes-in-the-same-turn` | `warnings` |
| does not read a reference | `a-reference-that-comes-to-lead-nowhere-is-told` | `readings` |
| does not read a reference | `a-reference-taken-away-is-told` | `readings` |
| does not read a reference | `a-label-taken-away-leaves-the-reference` | `warnings` |
| takes any reference for words | `a-reference-to-no-element-is-told` | `warnings` |
| takes any reference for words | `a-reference-to-an-element-without-words-is-told` | `warnings` |
| takes any reference for words | `a-reference-into-another-tree-is-told` | `warnings` |
| takes any reference for words | `a-reference-that-comes-to-lead-nowhere-is-told` | `warnings` |
| takes an element without words for one | `a-reference-to-an-element-without-words-is-told` | `warnings` |
| reads only the first id of a reference | `one-of-several-references-is-enough` | `warnings` |
| looks for a reference in the document only | `a-reference-in-the-parts-own-tree` | `warnings` |
| looks for a reference in the document only | `a-reference-into-another-tree-is-told` | `warnings` |
| looks for a reference in every tree | `a-reference-into-another-tree-is-told` | `warnings` |
| reads a reference only once | `a-reference-that-comes-to-lead-nowhere-is-told` | `warnings` |
| reads a reference only once | `a-reference-taken-away-is-told` | `warnings` |
| draws a heading from a reference | `a-reference-instead-of-a-label` | `seen` `heading` |
| draws a heading from a reference | `one-of-several-references-is-enough` | `heading` |
| draws a heading from a reference | `a-reference-in-the-parts-own-tree` | `heading` |
| draws a heading from a reference | `a-referenced-heading-that-comes-in-the-same-turn` | `seen` `heading` |
| draws a heading from a reference | `a-label-taken-away-leaves-the-reference` | `seen` `heading` |
| lets a reference stand before the label | `a-reference-instead-of-a-label` | `seen` `heading` |
| lets a reference stand before the label | `one-of-several-references-is-enough` | `heading` |
| lets a reference stand before the label | `a-reference-in-the-parts-own-tree` | `heading` |
| lets a reference stand before the label | `a-referenced-heading-that-comes-in-the-same-turn` | `seen` `heading` |
| lets a reference stand before the label | `a-label-taken-away-leaves-the-reference` | `seen` `heading` |
| lets a reference stand before the label | `a-label-beside-a-reference-is-the-heading` | `seen` `heading` |
| keeps the heading where a reference stands in for the label | `a-label-taken-away-leaves-the-reference` | `seen` `heading` |
| draws before the turn has ended | `a-referenced-heading-that-comes-in-the-same-turn` | `warnings` |
| warns before the turn has ended | `a-referenced-heading-that-comes-in-the-same-turn` | `warnings` |
| writes a zero for none | `a-reference-instead-of-a-label` | `seen` |
| writes a zero for none | `a-referenced-heading-that-comes-in-the-same-turn` | `seen` |
| writes a zero for none | `a-label-taken-away-leaves-the-reference` | `seen` |
| writes a zero for none | `a-label-beside-a-reference-is-the-heading` | `seen` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input, and
`observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`emptyStateSuite` from `@webeverything/conformance-vectors`.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| EP-1, EP-4 | `title-reason-sentence-and-children-in-order` `without-text-there-is-no-sentence` `without-a-label-the-reason-comes-first` `text-without-a-label` `an-empty-label-gives-no-heading` `a-label-of-blanks-gives-no-heading` `a-label-that-nobody-can-see-gives-no-heading` `a-label-with-unseen-characters-between-letters-is-kept` `a-label-taken-away-takes-the-heading` `a-label-that-comes-later-draws-the-heading` `a-label-set-in-the-same-turn-is-not-missed` `heading-level-2` `heading-level-6` `heading-level-below-2-is-3` `heading-level-above-6-is-3` `heading-level-that-is-no-number-is-3` `heading-level-that-is-not-whole-is-3` `a-heading-level-that-changes` `two-parts-with-one-label` `two-children-keep-their-order` `the-part-draws-no-control` `the-action-is-the-control-of-the-page` `a-reference-instead-of-a-label` `a-reference-to-no-element-is-told` `a-reference-to-an-element-without-words-is-told` `one-of-several-references-is-enough` `a-reference-in-the-parts-own-tree` `a-reference-into-another-tree-is-told` `a-referenced-heading-that-comes-in-the-same-turn` `a-reference-that-comes-to-lead-nowhere-is-told` `a-reference-taken-away-is-told` `a-label-taken-away-leaves-the-reference` `a-label-beside-a-reference-is-the-heading` | that the part stands in place of the list, table or chart, and that the page gives it one main action at most: the page decides both. That words which change later in the element of a reference need not be followed, and an element that comes in a later turn without a change of the attribute: not asked of the part |
| EP-2 | `the-reason-none` `the-reason-no-match` `the-reason-part` `the-reason-unread` `the-reason-withheld` `the-reason-reading` `the-reason-not-connected` `the-reason-not-chosen` `an-unknown-reason-is-unread` `an-empty-reason-is-unread` `no-reason-is-unread` `a-reason-is-told-once` `a-reason-taken-away-is-unread` `a-reason-set-in-the-same-turn` `a-bad-reason-set-right-in-the-same-turn` `a-reason-set-after-the-turn` `a-reason-that-changes` | whether the page chose the right reason: the page decides that |
| EP-3, RV-10 | `eight-reasons-worded-differently` `the-words-in-german` `text-never-replaces-the-reason` `the-page-words-for-none` `the-page-words-for-no-match` `the-page-words-for-part` `the-page-words-for-unread` `the-page-words-for-withheld` `the-page-words-for-reading` `the-page-words-for-not-connected` `the-page-words-for-not-chosen` `words-for-another-reason-are-not-shown` `reading-takes-no-words-for-nothing` `unread-label-with-an-unknown-reason` `unread-label-with-an-empty-reason` `unread-label-with-no-reason` `emptied-words-give-the-parts-own` `blank-words-give-the-parts-own` `words-that-nobody-can-see-give-the-parts-own` `words-taken-away-give-the-parts-own` `the-old-words-go-with-the-old-reason` `the-words-of-the-new-reason` `words-that-change` `a-language-without-words` `page-words-on-a-language-without-words` `the-language-changes` `markup-is-text` | that the own words of a reason mean what the reason means, in each language: a person reads them |
| EP-5 | `unread-warns` `unread-warns-with-words-of-the-page` `the-other-reasons-are-neutral` `the-warning-ends-with-the-reason` `the-warning-comes-with-the-reason` | that a picture the page adds is decoration: the page does that |
| EP-6 | `the-focus-stays-in-a-child` `the-same-child-takes-a-press-after-a-change` `the-focus-stays-while-settings-change` `a-new-button-takes-the-focus-in-the-same-turn` `a-button-takes-the-focus-in-the-same-turn` `a-failure-is-not-said-by-the-part` | that a screen reader stays silent; that the page says a failure once by a status line: the status line grades that |
| EP-7 | `before-the-script-the-words-inside-are-seen` `with-the-script-the-words-inside-are-gone` `elements-inside-stay` `a-blank-between-two-elements-stays-a-gap` `words-between-two-elements-go-and-the-gap-stays` `words-inside-that-come-later-are-not-seen` `words-inside-that-come-later-stay-unseen-at-a-change` `an-element-that-comes-later-stays` `reading-then-none` `reading-never-says-that-there-is-nothing` `reading-before-the-script-says-only-the-words-inside` | none |
| EP-8, PP-3 to PP-5 | `long-words` | contrast and colours on light and dark pages, asked of the page that styles the part; the size of the page's own control |
| Properties | `the-properties-are-the-attributes` `properties-that-are-set-count` `the-reason-property-set-to-null-is-unread` `the-words-set-by-their-properties` | what a property gives where its attribute is absent, and a property other than `reason` set to no value: the page says no value for them |
