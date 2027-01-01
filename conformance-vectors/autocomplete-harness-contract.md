# Field with suggestions: how to grade an implementation

Suite: `autocomplete.vectors.ts`, rules AC-1 to AC-9 of the Autocomplete page, with the rules that it takes over: IN-1
to IN-8 of the Input Family page and PP-3 to PP-5 of the Badge page. A case asks only for what a reader or a page can
observe. It never asks for class names or a markup shape.

## Words

The **field** is one text field with suggestions. A **suggestion** has its words (the label), an id, an optional second
line (the **note**), an optional **group** of words, and may be **off** (can't be picked). The **list** is the surface
that shows the suggestions. The **marked** suggestion is the one that `Enter` would pick. The **mark** is what is drawn
to show it. The field **waits** from a change of the text by the reader until the page sets the suggestions.
**Told** means given to assistive technology. The **words around the field** are its label, help, error and sign of
required.

## Steps

After every step, and after `render`, the driver waits until the field is drawn and the page's turn has ended. The page
of a case sets `suggestions` only at `render`, at `offer` and at `offerAgain`: it never answers an `input` by itself.

- `render`: build one field and wait until it is drawn. `part` is `autocomplete`. `attributes` are its settings; a
  setting with no value of its own is `true`. `suggestions` is the property `suggestions` (none when left out). Set
  everything before the field is connected. The page is in `en`. The field stands in a form with a send button, and the
  page does not leave when the form is sent. Something that can take the focus stands before and after the field.
  - `room`: a number: the window leaves the list room for exactly that many suggestions of one line. Without it all the
    suggestions of the case fit.
  - `keyboard: "up"`: a phone-sized window with the on-screen keyboard open; `room` counts what fits above it.
  - `look: "dark"`: the page is dark.
  - `theme: true`: the page's theme sets every colour name that the parts share (PP-5) to a colour that nothing else on
    the page has.
  - `inside: "dialog"`: the field stands in something of the page that `Escape` closes.
- `tab`: the reader moves into the field with `Tab` from what stands before it (a driver puts the focus there first when
  it is elsewhere). Afterwards the driver puts the cursor after the last letter. A field that takes no focus is passed,
  and the focus is after it.
- `focus`: the page calls the method that moves the focus to the field (`focus()` on the web). The cursor is then after
  the last letter.
- `leave`: the reader moves the focus from the field to what stands after it, not by a key.
- `pressLabel`: press the words of the label with a pointer.
- `type`: the reader types `words` at the cursor, one letter right after the other, with no pause between them. After
  each letter the driver waits for the page's turn. Where the field has no focus, or does not take letters, nothing is
  typed.
- `key`: press that key once where the focus is.
- `compose`: the reader starts to compose `words` at the cursor with an input method and does not finish: the words
  stand in the field as unfinished. A following `key` is pressed while composing; `Enter` then ends the composing, as the
  platform does.
- `offer`: the page sets the property `suggestions` to those suggestions.
- `offerAgain`: the page sets the property `suggestions` once more to the very list that it set last, at `render` or at
  `offer`: the same object, not a copy of it. Where a platform knows no such sameness, it sets the same suggestions.
- `set`: the page sets `value` to that text.
- `change`: the page changes those settings; `null` takes one away.
- `point`: the pointer moves over the suggestion with the words `on`, without pressing.
- `press`: press with a pointer on the suggestion with the words `on`.
- `swipe`: the reader puts a finger on the suggestion `on` and moves it up, scrolling the list, until the suggestion
  `to` stands at the top of what is seen, and lifts it.
- `scroll`: the list is scrolled (by a wheel or its bar) until the suggestion `to` stands at the top of what is seen.
- `pause`: the reader does nothing until what the field says after a pause has been said (at least two seconds).
- `read`: note now, for `readings`, the keys named in `of`.

A step with nothing to act on (a suggestion that is not seen) is still tried, and then does nothing.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built field, never
taken from `expect`. Where a field says something about itself (a property, a state), the driver also reads what is
drawn and what is told; where they differ, it returns what is drawn or told as the row says. Prove the driver first:
for each key, one sample that breaks that key MUST fail. For the keys that hold entries to look for (`text`, `noText`,
`seenBelow`, `descriptionHas`, `notSaid`, `markedHas`), the driver returns, in the expected order, the entries for which
the key holds.

| Key | The driver returns |
|---|---|
| `name` | the accessible name of the field; empty: none |
| `labelSeen` | whether the words of the label are seen |
| `warned` | whether the developer has been given a warning about the field since it was built |
| `focused` | what has the focus: `field`; `before` or `after` for what stands before or after it; `null`: nothing of these (a suggestion that took the focus counts as `null`) |
| `text` | the entries that the words around the field contain, as seen |
| `noText` | the entries that the words around the field do not contain |
| `seenBelow` | the entries that are seen under the field |
| `descriptionHas` | the entries that the accessible description of the field contains |
| `notSaid` | the entries that assistive technology gets nowhere from the field: not as text, name or description |
| `invalid` | whether the field is told to be wrong |
| `requiredTold` | whether assistive technology is told that the field is required |
| `requiredSeen` | whether a word or a sign that says required is seen |
| `valid` | what the validity that the field passes on says: valid or not |
| `checkPasses` | what the field's method that checks without telling the reader returns |
| `reportPasses` | what the field's method that checks and tells the reader returns |
| `inputType` | the type of the platform's input |
| `hint` | the words of `placeholder` as seen in the field; empty: not seen |
| `ownColours` | what is drawn in a colour that no named value of the theme set, words, lines and background alike, in this order: `label`, `field` (the box that is typed in), `help`, `status`, `list` (the box of the list), then each suggestion by its words. What lets the page's own colour through draws none |
| `value` | what the page reads as `value` |
| `inField` | the text that is seen in the field, the unfinished words of a composing included |
| `cursor` | how many letters stand before the cursor |
| `sent` | the names and values that the form would send now, as one name to one value; a field that is not sent has no entry |
| `formSends` | how many times the form has been sent since the start |
| `memory` | what the input tells the platform about its memory of earlier entries: `off`, or the word the page named |
| `events` | the `input`, `change` and `suggestion-pick` events that reached the page above the field, in order, from the start of the case, each one listed |
| `picked` | for each `suggestion-pick` that reached the page, in order: `id` and `label` of its detail, `field` (the text in the field when the page got it), `bubbles` (whether it bubbles) and `cancelable` (whether the page can cancel it) |
| `shown` | whether the list, the box for suggestions, is seen, also when it is empty; the words of `status` alone are not the list |
| `expanded` | `true` when the field is told that its list is open, `false` when it is told that it is closed or the field itself is out of reach, `"not told"` when it says neither |
| `hasList` | whether assistive technology is told that the field has a list of suggestions |
| `list` | the suggestions as drawn and told, in order: for a suggestion its words as `label`, its `note` when it has one, and `off` (`true`) when it is told that it can't be picked; for a group its words as `group` and its suggestions as `choices`. Empty while the list is not seen |
| `marked` | the words of the suggestions that assistive technology is told are the current one |
| `seenMarked` | the words of the suggestions that have the mark by sight |
| `markedHas` | the entries that are told for the current suggestion: its words, note and group |
| `announced` | each time words are said on their own, from the start of the case, in order: `politeness` (`polite` or `assertive`), and either `words` when they are the page's (an error, the `status`) or `count`, the number of suggestions that the field's own words name |
| `underList` | the words of `status` as seen under the list, or in its place when there is none; empty: not seen |
| `inSight` | the words of the suggestions that are wholly in sight, in order |
| `markedInSight` | whether there is a marked suggestion and it is wholly in sight |
| `scrollsInside` | whether not all suggestions fit and the list itself scrolls to the others |
| `inWindow` | whether the whole list lies inside the window, above the on-screen keyboard when one is open |
| `pageMoved` | whether anything of the page outside the field and its list changed place or size when the list opened |
| `outerOpen` | whether the thing that the field stands in is still open |
| `escapes` | how many presses of `Escape` reached what stands around the field |
| `moreThanColour` | whether a suggestion has the mark and is still told apart by sight from the others when colours are taken away |
| `smallTargets` | the words of the suggestions, and `field` for the input, whose area that takes a press is smaller than 24 by 24 CSS pixels (or the platform's own unit) and that no exception of WCAG 2.5.8 allows |
| `sideways` | whether the page can be scrolled sideways |
| `cutOff` | the words (suggestion, note, group or status) that are not seen whole |
| `faint` | the words seen in the field, under it or in the list whose contrast with what is behind them is below the one that WCAG 2.2 AA asks |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

`labelSeen`, `seenBelow`, `seenMarked`, `shown`, `inSight`, `markedInSight`, `scrollsInside`, `inWindow`, `pageMoved`,
`moreThanColour`, `smallTargets`, `sideways`, `cutOff`, `faint` and the steps of a pointer or a finger need a real
browser or a screen. **Web only:** `valid`, `checkPasses`, `inputType` and `memory`. On a platform without a web page, a
driver maps a form, a list and an event to what that platform has. A case with a key that a driver cannot read is
reported as incomplete, with the name of each such key, and never as passed.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail exactly the keys of a line in the case of that
line, and MUST pass every case for which it has no line. The case names are short for `autocomplete/field/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| gives the field no name | `label-names-the-field` | `name` |
| gives the field no name | `label-hidden` | `name` |
| gives the field no name | `placeholder-is-not-the-name` | `name` |
| gives the field no name | `words-change-while-typing` | `name` |
| gives the field no name | `markup-in-the-words-around-the-field` | `name` |
| hides every label | `label-names-the-field` | `labelSeen` |
| shows a hidden label | `label-hidden` | `labelSeen` |
| takes the placeholder for the name | `placeholder-is-not-the-name` | `name` |
| does not warn about a missing label | `label-missing` | `warned` |
| warns about every label | `label-names-the-field` | `warned` |
| warns about every label | `label-hidden` | `warned` |
| warns about every label | `placeholder-is-not-the-name` | `warned` |
| does nothing when the label is pressed | `label-pressed` | `focused` `shown` `expanded` |
| drops the help while an error is shown | `help-and-error-told` | `text` `seenBelow` |
| drops the help while an error is shown | `error-comes-while-in-the-field` | `text` |
| drops the help while an error is shown | `markup-in-the-words-around-the-field` | `text` |
| does not show the error | `help-and-error-told` | `text` `seenBelow` |
| does not show the error | `error-comes-while-in-the-field` | `text` |
| does not show the error | `markup-in-the-words-around-the-field` | `text` |
| does not describe the field with the help | `help-and-error-told` | `descriptionHas` |
| does not call an error wrong | `help-and-error-told` | `invalid` |
| does not call an error wrong | `error-taken-away` | `readings` |
| does not say an error that comes | `error-comes-while-in-the-field` | `announced` |
| does not say an error that comes | `an-error-is-said-once` | `announced` |
| says an error assertively | `error-comes-while-in-the-field` | `announced` |
| says an error assertively | `an-error-is-said-once` | `announced` |
| leaves the error when it is taken away | `error-taken-away` | `noText` `notSaid` |
| leaves a taken-away error in the description | `error-taken-away` | `notSaid` |
| still calls the field wrong after its error is gone | `error-taken-away` | `invalid` |
| does not tell that the field is required | `required-not-wrong-at-start` | `requiredTold` |
| shows no sign of required | `required-not-wrong-at-start` | `requiredSeen` |
| calls a required field wrong at the start | `required-not-wrong-at-start` | `invalid` |
| calls a required field wrong at the start | `required-wrong-after-leaving` | `readings` |
| calls a required field wrong at the start | `a-quiet-check-changes-nothing` | `invalid` |
| does not notice that the reader left | `required-wrong-after-leaving` | `invalid` |
| sends a form though a required field is empty | `required-empty-is-not-sent` | `readings` `formSends` |
| does not call a refused empty field wrong | `required-empty-is-not-sent` | `readings` |
| never sends a form with a required field | `required-empty-is-not-sent` | `formSends` |
| says that the check always passes | `the-check-is-passed-on` | `readings` |
| says that the check always passes | `a-wrong-email-fails-the-check` | `checkPasses` |
| says that the check always passes | `a-quiet-check-changes-nothing` | `readings` |
| says that the value is always valid | `required-empty-is-not-sent` | `readings` |
| says that the value is always valid | `the-check-is-passed-on` | `readings` |
| says that the value is always valid | `a-wrong-email-fails-the-check` | `valid` |
| takes every type for text | `search-type-is-kept` | `inputType` |
| takes every type for text | `the-other-types-are-kept` | `readings` `inputType` |
| keeps an unknown type | `unknown-type-is-text` | `inputType` |
| sends the value under another name | `sent-under-its-name` | `sent` |
| sends the value under another name | `own-text-stays-and-is-sent` | `sent` |
| sends the value under another name | `readonly-has-no-list` | `sent` |
| sends the value under another name | `disabled-later` | `readings` |
| sends the value under another name | `picking-by-press` | `sent` |
| reads value as nothing | `sent-under-its-name` | `value` |
| reads value as nothing | `own-text-stays-and-is-sent` | `value` |
| reads value as nothing | `value-set-by-the-page` | `value` |
| reads value as nothing | `picking-by-enter` | `value` |
| reads value as nothing | `picking-by-press` | `value` |
| drops a text that is not in the list | `sent-under-its-name` | `value` `sent` |
| drops a text that is not in the list | `own-text-stays-and-is-sent` | `value` `sent` |
| drops a text that is not in the list | `value-set-by-the-page` | `value` |
| drops a text that is not in the list | `readonly-has-no-list` | `sent` |
| drops a text that is not in the list | `disabled-later` | `readings` |
| empties a text that is not in the list on leaving | `own-text-stays-and-is-sent` | `inField` `value` `sent` |
| empties a text that is not in the list on leaving | `platform-events-reach-the-page` | `events` |
| empties a text that is not in the list on leaving | `readonly-has-no-list` | `inField` `sent` |
| empties a text that is not in the list on leaving | `change-after-picking-and-typing-on` | `inField` `events` |
| empties a text that is not in the list on leaving | `no-change-when-the-text-is-back` | `inField` `events` |
| empties a text that is not in the list on leaving | `one-change-over-two-visits` | `events` |
| sends an event when the page sets a value | `value-set-by-the-page` | `events` |
| does not take a value that the page sets | `value-set-by-the-page` | `value` `inField` |
| sends no input event | `platform-events-reach-the-page` | `events` |
| sends no input event | `picking-sends-no-input` | `events` |
| sends no input event | `change-after-picking-and-typing-on` | `events` |
| sends no input event | `no-change-when-the-text-is-back` | `events` |
| sends no input event | `no-change-when-picking-brings-the-text-back` | `events` |
| sends no input event | `one-change-over-two-visits` | `events` |
| sends no change event | `platform-events-reach-the-page` | `events` |
| sends no change event | `change-on-leaving-after-picking` | `events` |
| sends no change event | `change-after-picking-and-typing-on` | `events` |
| sends no change event | `one-change-over-two-visits` | `events` |
| keeps the list of a readonly field | `readonly-has-no-list` | `shown` `expanded` |
| keeps the list of a readonly field | `readonly-while-open` | `shown` `expanded` |
| lets the reader type in a readonly field | `readonly-has-no-list` | `inField` `sent` |
| takes no focus when readonly | `readonly-has-no-list` | `focused` |
| sends nothing for a readonly field | `readonly-has-no-list` | `sent` |
| leaves a disabled field usable | `disabled-later` | `focused` `shown` `expanded` `sent` |
| sends a disabled field | `disabled-later` | `sent` |
| leaves the platform memory on | `platform-memory-is-off` | `memory` |
| leaves the platform memory on | `platform-memory-when-the-page-names-something` | `readings` `memory` |
| keeps the memory off when the page names something | `platform-memory-when-the-page-names-something` | `memory` |
| moves the cursor to the end when words change | `words-change-while-typing` | `inField` `cursor` |
| keeps the old label | `words-change-while-typing` | `name` `text` |
| does not pass unknown attributes on | `platform-memory-when-the-page-names-something` | `memory` |
| does not pass unknown attributes on | `unknown-attribute-reaches-the-input` | `inField` |
| filters the suggestions by the text | `readonly-has-no-list` | `readings` |
| filters the suggestions by the text | `disabled-later` | `readings` |
| filters the suggestions by the text | `order-kept-and-nothing-filtered` | `list` |
| filters the suggestions by the text | `typing-opens-again` | `shown` `expanded` |
| filters the suggestions by the text | `arrows-while-waiting` | `shown` `expanded` |
| filters the suggestions by the text | `same-ones-end-the-waiting` | `picked` `formSends` |
| filters the suggestions by the text | `mark-first-answer-marks-again` | `readings` `picked` |
| filters the suggestions by the text | `press-on-an-old-one-counts` | `picked` `inField` |
| filters the suggestions by the text | `no-change-when-picking-brings-the-text-back` | `inField` `events` |
| filters the suggestions by the text | `after-typing-the-list-is-at-its-top` | `inSight` |
| filters the suggestions by the text | `count-said-after-a-pause` | `announced` |
| filters the suggestions by the text | `count-once-across-answers` | `announced` |
| filters the suggestions by the text | `count-said-at-each-pause` | `announced` |
| filters the suggestions by the text | `typing-opens-again-after-picking` | `shown` `expanded` |
| filters the suggestions by the text | `the-same-list-set-again-ends-the-waiting` | `picked` `formSends` |
| sorts the suggestions | `order-kept-and-nothing-filtered` | `list` |
| sorts the suggestions | `groups-in-one-piece` | `list` |
| sorts the suggestions | `group-in-two-pieces` | `list` |
| sorts the suggestions | `marked-stays-at-another-place` | `list` |
| sorts the suggestions | `marked-gone-with-mark-first` | `marked` `seenMarked` |
| sorts the suggestions | `marked-told-with-note-and-group` | `marked` `seenMarked` `markedHas` |
| drops the notes | `a-note` | `list` |
| drops the notes | `groups-in-one-piece` | `list` |
| drops the notes | `group-in-two-pieces` | `list` |
| drops the notes | `markup-stays-words` | `list` |
| drops the notes | `marked-told-with-note-and-group` | `markedHas` |
| drops the groups | `groups-in-one-piece` | `list` |
| drops the groups | `group-in-two-pieces` | `list` |
| drops the groups | `markup-stays-words` | `list` |
| drops the groups | `marked-told-with-note-and-group` | `markedHas` |
| makes two groups of a group in two pieces | `group-in-two-pieces` | `list` |
| offers a suggestion that is off | `one-that-is-off` | `list` |
| offers a suggestion that is off | `arrow-down-passes-one-that-is-off` | `marked` `seenMarked` |
| offers a suggestion that is off | `arrow-up-passes-one-that-is-off` | `marked` `seenMarked` |
| offers a suggestion that is off | `press-on-one-that-is-off` | `picked` `inField` `shown` `expanded` |
| offers a suggestion that is off | `mark-first-passes-one-that-is-off` | `marked` `seenMarked` |
| offers a suggestion that is off | `marked-turns-off` | `marked` `seenMarked` |
| offers a suggestion that is off | `arrow-down-over-the-end-past-one-that-is-off` | `readings` `marked` `seenMarked` |
| offers a suggestion that is off | `arrow-up-over-the-start-past-one-that-is-off` | `marked` `seenMarked` |
| offers a suggestion that is off | `marked-turns-off-with-mark-first` | `marked` `seenMarked` |
| shows both of two with one id | `two-with-one-id` | `list` |
| takes the last of two with one id | `two-with-one-id` | `list` |
| does not warn about two with one id | `two-with-one-id` | `warned` |
| reads words as markup | `markup-stays-words` | `list` |
| does not open with the focus | `label-pressed` | `shown` `expanded` |
| does not open with the focus | `readonly-has-no-list` | `readings` |
| does not open with the focus | `readonly-while-open` | `readings` |
| does not open with the focus | `disabled-later` | `readings` |
| does not open with the focus | `a-note` | `list` |
| does not open with the focus | `groups-in-one-piece` | `list` |
| does not open with the focus | `group-in-two-pieces` | `list` |
| does not open with the focus | `one-that-is-off` | `list` |
| does not open with the focus | `two-with-one-id` | `list` |
| does not open with the focus | `markup-stays-words` | `list` |
| does not open with the focus | `opens-with-the-focus` | `shown` `expanded` |
| does not open with the focus | `suggestions-come-while-in-the-field` | `shown` `expanded` |
| does not open with the focus | `suggestions-taken-away` | `readings` |
| does not open with the focus | `picking-closes` | `readings` |
| does not open with the focus | `picked-stays-closed-when-set-anew` | `readings` |
| does not open with the focus | `escape-closes` | `readings` |
| does not open with the focus | `escaped-stays-closed-when-set-anew` | `readings` |
| does not open with the focus | `leaving-closes` | `readings` |
| does not open with the focus | `left-stays-closed-when-set-anew` | `readings` |
| does not open with the focus | `first-escape-keeps-the-text` | `readings` `escapes` |
| does not open with the focus | `first-escape-in-a-search-field` | `readings` `escapes` |
| does not open with the focus | `first-escape-inside-a-dialog` | `readings` `outerOpen` |
| does not open with the focus | `second-escape-closes-the-dialog` | `readings` |
| does not open with the focus | `second-escape-reaches-the-page` | `readings` `escapes` |
| does not open with the focus | `none-marked-at-the-start` | `shown` `expanded` |
| does not open with the focus | `arrow-down-marks-the-first` | `marked` `seenMarked` |
| does not open with the focus | `arrow-down-goes-on` | `marked` `seenMarked` |
| does not open with the focus | `arrow-up-goes-back` | `marked` `seenMarked` |
| does not open with the focus | `arrow-up-from-none-marks-the-last` | `marked` `seenMarked` |
| does not open with the focus | `arrow-down-over-the-end` | `readings` `marked` `seenMarked` |
| does not open with the focus | `arrow-up-over-the-start` | `readings` |
| does not open with the focus | `arrow-down-passes-one-that-is-off` | `marked` `seenMarked` |
| does not open with the focus | `arrow-up-passes-one-that-is-off` | `marked` `seenMarked` |
| does not open with the focus | `enter-picks-the-marked-one` | `picked` `inField` `formSends` |
| does not open with the focus | `enter-after-escape-sends` | `readings` |
| does not open with the focus | `tab-picks-nothing` | `readings` |
| does not open with the focus | `pointer-over-another-keeps-the-mark` | `readings` `picked` |
| does not open with the focus | `press-keeps-the-focus` | `picked` |
| does not open with the focus | `press-on-one-that-is-off` | `shown` `expanded` |
| does not open with the focus | `finger-scroll-picks-nothing` | `readings` `inSight` |
| does not open with the focus | `mark-first-marks-at-once` | `marked` `seenMarked` |
| does not open with the focus | `mark-first-passes-one-that-is-off` | `marked` `seenMarked` |
| does not open with the focus | `mark-first-enter-picks` | `picked` `formSends` `inField` |
| does not open with the focus | `enter-before-the-answer` | `readings` |
| does not open with the focus | `mark-first-enter-before-the-answer` | `readings` |
| does not open with the focus | `erasing-waits-too` | `readings` |
| does not open with the focus | `picking-by-enter` | `picked` `inField` `value` |
| does not open with the focus | `picking-by-press` | `picked` `inField` `value` `events` `sent` |
| does not open with the focus | `change-on-leaving-after-picking` | `readings` `events` |
| does not open with the focus | `change-after-picking-and-typing-on` | `inField` `events` |
| does not open with the focus | `marked-stays-at-another-place` | `marked` `seenMarked` |
| does not open with the focus | `marked-gone` | `readings` |
| does not open with the focus | `marked-gone-with-mark-first` | `readings` `marked` `seenMarked` |
| does not open with the focus | `marked-turns-off` | `readings` |
| does not open with the focus | `list-stays-where-it-was-scrolled` | `readings` `inSight` |
| does not open with the focus | `after-typing-the-list-is-at-its-top` | `readings` |
| does not open with the focus | `says-that-it-has-a-list` | `readings` |
| does not open with the focus | `marked-told-with-note-and-group` | `marked` `seenMarked` `markedHas` |
| does not open with the focus | `list-lies-over-the-page` | `shown` `expanded` |
| does not open with the focus | `many-in-little-room` | `scrollsInside` `inSight` |
| does not open with the focus | `marked-in-sight-going-down` | `marked` `seenMarked` |
| does not open with the focus | `marked-in-sight-over-the-end` | `marked` `seenMarked` `markedInSight` |
| does not open with the focus | `inside-the-window-above-the-keyboard` | `shown` `expanded` |
| does not open with the focus | `mark-is-not-told-by-colour-alone` | `marked` `seenMarked` `moreThanColour` |
| does not open with the focus | `large-enough-to-press` | `shown` `expanded` |
| does not open with the focus | `picked-by-enter-stays-closed-when-set-anew` | `readings` `shown` `expanded` |
| does not open with the focus | `arrow-down-over-the-end-past-one-that-is-off` | `readings` `marked` `seenMarked` |
| does not open with the focus | `arrow-up-over-the-start-past-one-that-is-off` | `readings` |
| does not open with the focus | `none-marked-in-a-closed-list` | `readings` |
| does not open with the focus | `home-and-end-with-one-marked` | `readings` `marked` `seenMarked` |
| does not open with the focus | `mark-first-marks-suggestions-that-come` | `marked` `seenMarked` `shown` `expanded` |
| does not open with the focus | `marked-stays-with-mark-first` | `marked` `seenMarked` |
| does not open with the focus | `marked-turns-off-with-mark-first` | `readings` |
| does not open with the focus | `marked-that-moves-is-brought-into-sight` | `marked` `seenMarked` `markedInSight` |
| does not open with the focus | `marked-in-sight-going-up` | `marked` `seenMarked` |
| does not open when the page moves the focus | `opens-when-the-page-moves-the-focus` | `shown` `expanded` |
| does not open when the page moves the focus | `suggestions-come-while-elsewhere` | `shown` `expanded` |
| does not open when the page moves the focus | `coming-back-opens-again` | `shown` `expanded` |
| does not open for suggestions that come | `order-kept-and-nothing-filtered` | `list` |
| does not open for suggestions that come | `suggestions-come-while-in-the-field` | `shown` `expanded` |
| does not open for suggestions that come | `picking-sends-no-input` | `events` |
| does not open for suggestions that come | `status-seen-and-said-instead-of-the-count` | `shown` `expanded` |
| does not open for suggestions that come | `mark-first-marks-suggestions-that-come` | `marked` `seenMarked` `shown` `expanded` |
| opens a list while the focus is elsewhere | `suggestions-come-while-elsewhere` | `readings` |
| shows an empty box | `suggestions-come-while-in-the-field` | `readings` |
| shows an empty box | `no-suggestions-no-box` | `shown` |
| shows an empty box | `suggestions-taken-away` | `shown` |
| shows an empty box | `status-with-no-suggestions` | `shown` |
| shows an empty box | `no-box-after-typing-or-an-arrow` | `readings` `shown` |
| shows an empty box | `an-empty-answer-ends-the-waiting` | `shown` |
| says an empty list is open | `no-suggestions-no-box` | `expanded` |
| says an empty list is open | `suggestions-taken-away` | `expanded` |
| says an empty list is open | `no-box-after-typing-or-an-arrow` | `readings` `expanded` |
| says an empty list is open | `an-empty-answer-ends-the-waiting` | `expanded` |
| keeps the old list when the suggestions go | `suggestions-taken-away` | `shown` `expanded` |
| keeps the old list when the suggestions go | `status-with-no-suggestions` | `shown` `expanded` |
| keeps the old list when the suggestions go | `an-empty-answer-ends-the-waiting` | `picked` `formSends` |
| does not open again with typing | `typing-opens-again` | `shown` `expanded` |
| does not open again with typing | `typing-opens-again-after-picking` | `shown` `expanded` |
| does not open with the arrow down | `arrow-down-opens-again` | `shown` `expanded` |
| does not open with the arrow up | `arrow-up-opens-again` | `shown` `expanded` |
| stays open after picking | `picking-closes` | `shown` `expanded` |
| stays open after picking | `picked-stays-closed-when-set-anew` | `readings` `shown` `expanded` |
| stays open after picking | `picking-by-enter` | `shown` `expanded` |
| stays open after picking | `picked-by-enter-stays-closed-when-set-anew` | `readings` `shown` `expanded` |
| stays open after picking | `typing-opens-again-after-picking` | `readings` |
| opens again when suggestions are set after picking | `picked-stays-closed-when-set-anew` | `shown` `expanded` |
| opens again when suggestions are set after picking | `picked-by-enter-stays-closed-when-set-anew` | `shown` `expanded` |
| ignores Escape | `typing-opens-again` | `readings` |
| ignores Escape | `arrow-down-opens-again` | `readings` |
| ignores Escape | `arrow-up-opens-again` | `readings` |
| ignores Escape | `escape-closes` | `shown` `expanded` |
| ignores Escape | `escaped-stays-closed-when-set-anew` | `shown` `expanded` |
| ignores Escape | `first-escape-keeps-the-text` | `shown` `expanded` `escapes` |
| ignores Escape | `first-escape-in-a-search-field` | `shown` `expanded` `escapes` |
| ignores Escape | `first-escape-inside-a-dialog` | `outerOpen` |
| ignores Escape | `second-escape-closes-the-dialog` | `readings` |
| ignores Escape | `second-escape-reaches-the-page` | `readings` `escapes` |
| ignores Escape | `enter-after-escape-sends` | `picked` `inField` `formSends` |
| ignores Escape | `says-that-it-has-a-list` | `expanded` |
| ignores Escape | `none-marked-in-a-closed-list` | `marked` `seenMarked` `shown` `expanded` |
| opens again when suggestions are set after Escape | `escaped-stays-closed-when-set-anew` | `shown` `expanded` |
| stays open after leaving | `leaving-closes` | `shown` `expanded` |
| stays open after leaving | `left-stays-closed-when-set-anew` | `shown` `expanded` |
| stays open after leaving | `tab-picks-nothing` | `shown` `expanded` |
| opens when suggestions are set after leaving | `left-stays-closed-when-set-anew` | `shown` `expanded` |
| empties the text at Escape | `first-escape-keeps-the-text` | `inField` |
| empties the text at Escape | `first-escape-in-a-search-field` | `inField` |
| empties the text at Escape | `enter-after-escape-sends` | `inField` |
| empties a search field at Escape | `first-escape-in-a-search-field` | `inField` |
| lets the first Escape reach the page | `first-escape-keeps-the-text` | `escapes` |
| lets the first Escape reach the page | `first-escape-in-a-search-field` | `escapes` |
| lets the first Escape reach the page | `first-escape-inside-a-dialog` | `outerOpen` |
| lets the first Escape reach the page | `second-escape-closes-the-dialog` | `readings` |
| lets the first Escape reach the page | `second-escape-reaches-the-page` | `readings` `escapes` |
| keeps every Escape from the page | `second-escape-closes-the-dialog` | `outerOpen` |
| keeps every Escape from the page | `second-escape-reaches-the-page` | `escapes` |
| keeps every Escape from the page | `escape-without-a-list-reaches-the-page` | `escapes` |
| does not tell that the list is open | `label-pressed` | `expanded` |
| does not tell that the list is open | `opens-with-the-focus` | `expanded` |
| does not tell that the list is open | `opens-when-the-page-moves-the-focus` | `expanded` |
| does not tell that the list is open | `suggestions-come-while-in-the-field` | `expanded` |
| does not tell that the list is open | `suggestions-come-while-elsewhere` | `expanded` |
| does not tell that the list is open | `typing-opens-again` | `expanded` |
| does not tell that the list is open | `arrow-down-opens-again` | `expanded` |
| does not tell that the list is open | `arrow-up-opens-again` | `expanded` |
| does not tell that the list is open | `none-marked-at-the-start` | `expanded` |
| does not tell that the list is open | `press-on-one-that-is-off` | `expanded` |
| does not tell that the list is open | `arrows-while-waiting` | `expanded` |
| does not tell that the list is open | `says-that-it-has-a-list` | `readings` |
| does not tell that the list is open | `status-seen-and-said-instead-of-the-count` | `expanded` |
| does not tell that the list is open | `list-lies-over-the-page` | `expanded` |
| does not tell that the list is open | `inside-the-window-above-the-keyboard` | `expanded` |
| does not tell that the list is open | `large-enough-to-press` | `expanded` |
| does not tell that the list is open | `readable-on-a-light-page` | `expanded` |
| does not tell that the list is open | `readable-on-a-dark-page` | `expanded` |
| does not tell that the list is open | `typing-opens-again-after-picking` | `expanded` |
| does not tell that the list is open | `coming-back-opens-again` | `expanded` |
| does not tell that the list is open | `mark-first-marks-suggestions-that-come` | `expanded` |
| does not tell that the list is open | `colours-come-from-named-values` | `expanded` |
| tells a list open that is closed | `disabled-later` | `expanded` |
| tells a list open that is closed | `picking-closes` | `expanded` |
| tells a list open that is closed | `picked-stays-closed-when-set-anew` | `expanded` |
| tells a list open that is closed | `escape-closes` | `expanded` |
| tells a list open that is closed | `escaped-stays-closed-when-set-anew` | `expanded` |
| tells a list open that is closed | `leaving-closes` | `expanded` |
| tells a list open that is closed | `left-stays-closed-when-set-anew` | `expanded` |
| tells a list open that is closed | `first-escape-keeps-the-text` | `expanded` |
| tells a list open that is closed | `first-escape-in-a-search-field` | `expanded` |
| tells a list open that is closed | `first-escape-inside-a-dialog` | `expanded` |
| tells a list open that is closed | `tab-picks-nothing` | `expanded` |
| tells a list open that is closed | `picking-by-enter` | `expanded` |
| tells a list open that is closed | `says-that-it-has-a-list` | `expanded` |
| tells a list open that is closed | `picked-by-enter-stays-closed-when-set-anew` | `expanded` |
| tells a list open that is closed | `none-marked-in-a-closed-list` | `expanded` |
| marks the first at once always | `required-empty-is-not-sent` | `readings` |
| marks the first at once always | `none-marked-at-the-start` | `marked` `seenMarked` |
| marks the first at once always | `arrow-down-marks-the-first` | `marked` `seenMarked` |
| marks the first at once always | `arrow-down-goes-on` | `marked` `seenMarked` |
| marks the first at once always | `arrow-up-goes-back` | `marked` `seenMarked` |
| marks the first at once always | `arrow-down-over-the-end` | `readings` `marked` `seenMarked` |
| marks the first at once always | `arrow-up-over-the-start` | `readings` `marked` `seenMarked` |
| marks the first at once always | `arrow-down-passes-one-that-is-off` | `marked` `seenMarked` |
| marks the first at once always | `enter-picks-the-marked-one` | `picked` `inField` |
| marks the first at once always | `enter-with-none-marked-sends` | `picked` `inField` `formSends` |
| marks the first at once always | `enter-after-escape-sends` | `readings` |
| marks the first at once always | `left-and-home-move-in-the-text` | `marked` `seenMarked` |
| marks the first at once always | `right-and-end-move-in-the-text` | `marked` `seenMarked` |
| marks the first at once always | `tab-picks-nothing` | `readings` |
| marks the first at once always | `pointer-over-marks-nothing` | `readings` `picked` `formSends` |
| marks the first at once always | `pointer-over-another-keeps-the-mark` | `readings` `picked` |
| marks the first at once always | `enter-before-the-answer` | `readings` |
| marks the first at once always | `same-ones-end-the-waiting` | `picked` |
| marks the first at once always | `picking-by-enter` | `picked` `inField` `value` |
| marks the first at once always | `marked-stays-at-another-place` | `marked` `seenMarked` |
| marks the first at once always | `marked-gone` | `readings` `marked` `seenMarked` |
| marks the first at once always | `marked-turns-off` | `readings` `marked` `seenMarked` |
| marks the first at once always | `marked-told-with-note-and-group` | `marked` `seenMarked` `markedHas` |
| marks the first at once always | `marked-in-sight-going-down` | `marked` `seenMarked` |
| marks the first at once always | `mark-is-not-told-by-colour-alone` | `marked` `seenMarked` |
| marks the first at once always | `list-stays-where-it-was-scrolled` | `inSight` |
| marks the first at once always | `arrow-down-over-the-end-past-one-that-is-off` | `readings` `marked` `seenMarked` |
| marks the first at once always | `arrow-up-over-the-start-past-one-that-is-off` | `readings` `marked` `seenMarked` |
| marks the first at once always | `none-marked-in-a-closed-list` | `readings` |
| marks the first at once always | `home-and-end-with-one-marked` | `readings` `marked` `seenMarked` |
| marks the first at once always | `marked-that-moves-is-brought-into-sight` | `marked` `seenMarked` |
| marks the first at once always | `the-same-list-set-again-ends-the-waiting` | `picked` |
| never marks at once | `enter-while-composing` | `readings` |
| never marks at once | `arrow-while-composing` | `readings` `marked` `seenMarked` |
| never marks at once | `mark-first-marks-at-once` | `marked` `seenMarked` |
| never marks at once | `mark-first-passes-one-that-is-off` | `marked` `seenMarked` |
| never marks at once | `mark-first-enter-picks` | `picked` `formSends` `inField` |
| never marks at once | `mark-first-enter-before-the-answer` | `readings` |
| never marks at once | `erasing-waits-too` | `readings` |
| never marks at once | `mark-first-answer-marks-again` | `readings` `picked` |
| never marks at once | `marked-gone-with-mark-first` | `readings` `marked` `seenMarked` |
| never marks at once | `arrow-up-while-composing` | `readings` `marked` `seenMarked` |
| never marks at once | `mark-first-marks-suggestions-that-come` | `marked` `seenMarked` |
| never marks at once | `marked-stays-with-mark-first` | `marked` `seenMarked` |
| never marks at once | `marked-turns-off-with-mark-first` | `readings` |
| marks at once one that is off | `mark-first-passes-one-that-is-off` | `marked` `seenMarked` |
| ignores the arrow down | `arrow-down-opens-again` | `shown` `expanded` |
| ignores the arrow down | `arrow-down-marks-the-first` | `marked` `seenMarked` |
| ignores the arrow down | `arrow-down-goes-on` | `marked` `seenMarked` |
| ignores the arrow down | `arrow-up-goes-back` | `marked` `seenMarked` |
| ignores the arrow down | `arrow-down-over-the-end` | `readings` `marked` `seenMarked` |
| ignores the arrow down | `arrow-up-over-the-start` | `readings` |
| ignores the arrow down | `arrow-down-passes-one-that-is-off` | `marked` `seenMarked` |
| ignores the arrow down | `enter-picks-the-marked-one` | `picked` `inField` `formSends` |
| ignores the arrow down | `enter-after-escape-sends` | `readings` |
| ignores the arrow down | `tab-picks-nothing` | `readings` |
| ignores the arrow down | `pointer-over-another-keeps-the-mark` | `readings` `picked` |
| ignores the arrow down | `enter-before-the-answer` | `readings` |
| ignores the arrow down | `same-ones-end-the-waiting` | `picked` `formSends` |
| ignores the arrow down | `picking-by-enter` | `picked` `inField` `value` `events` `shown` `expanded` |
| ignores the arrow down | `marked-stays-at-another-place` | `marked` `seenMarked` |
| ignores the arrow down | `marked-gone` | `readings` |
| ignores the arrow down | `marked-gone-with-mark-first` | `readings` `marked` `seenMarked` |
| ignores the arrow down | `marked-turns-off` | `readings` |
| ignores the arrow down | `marked-told-with-note-and-group` | `marked` `seenMarked` `markedHas` |
| ignores the arrow down | `marked-in-sight-going-down` | `marked` `seenMarked` `markedInSight` |
| ignores the arrow down | `mark-is-not-told-by-colour-alone` | `marked` `seenMarked` `moreThanColour` |
| ignores the arrow down | `picked-by-enter-stays-closed-when-set-anew` | `readings` `shown` `expanded` |
| ignores the arrow down | `arrow-down-over-the-end-past-one-that-is-off` | `readings` `marked` `seenMarked` |
| ignores the arrow down | `arrow-up-over-the-start-past-one-that-is-off` | `readings` |
| ignores the arrow down | `none-marked-in-a-closed-list` | `readings` |
| ignores the arrow down | `home-and-end-with-one-marked` | `readings` `marked` `seenMarked` |
| ignores the arrow down | `marked-stays-with-mark-first` | `marked` `seenMarked` |
| ignores the arrow down | `marked-turns-off-with-mark-first` | `readings` |
| ignores the arrow down | `marked-that-moves-is-brought-into-sight` | `marked` `seenMarked` `markedInSight` |
| ignores the arrow down | `the-same-list-set-again-ends-the-waiting` | `picked` `formSends` |
| ignores the arrow up | `arrow-up-opens-again` | `shown` `expanded` |
| ignores the arrow up | `arrow-up-goes-back` | `marked` `seenMarked` |
| ignores the arrow up | `arrow-up-from-none-marks-the-last` | `marked` `seenMarked` |
| ignores the arrow up | `arrow-up-over-the-start` | `marked` `seenMarked` |
| ignores the arrow up | `arrow-up-passes-one-that-is-off` | `marked` `seenMarked` |
| ignores the arrow up | `marked-in-sight-over-the-end` | `marked` `seenMarked` `markedInSight` |
| ignores the arrow up | `arrow-up-over-the-start-past-one-that-is-off` | `marked` `seenMarked` |
| ignores the arrow up | `marked-in-sight-going-up` | `marked` `seenMarked` `markedInSight` |
| moves the arrow up forwards | `arrow-up-goes-back` | `marked` `seenMarked` |
| moves the arrow up forwards | `arrow-up-from-none-marks-the-last` | `marked` `seenMarked` |
| moves the arrow up forwards | `arrow-up-over-the-start` | `marked` `seenMarked` |
| moves the arrow up forwards | `arrow-up-passes-one-that-is-off` | `marked` `seenMarked` |
| moves the arrow up forwards | `marked-in-sight-over-the-end` | `marked` `seenMarked` |
| moves the arrow up forwards | `marked-in-sight-going-up` | `marked` `seenMarked` |
| starts the arrow up at the first | `arrow-up-from-none-marks-the-last` | `marked` `seenMarked` |
| starts the arrow up at the first | `arrow-up-passes-one-that-is-off` | `marked` `seenMarked` |
| starts the arrow up at the first | `marked-in-sight-over-the-end` | `marked` `seenMarked` |
| starts the arrow up at the first | `marked-in-sight-going-up` | `marked` `seenMarked` |
| stops at the ends | `arrow-down-over-the-end` | `marked` `seenMarked` |
| stops at the ends | `arrow-up-over-the-start` | `marked` `seenMarked` |
| stops at the ends | `arrow-down-over-the-end-past-one-that-is-off` | `marked` `seenMarked` |
| stops at the ends | `arrow-up-over-the-start-past-one-that-is-off` | `marked` `seenMarked` |
| marks a suggestion that is off | `arrow-down-passes-one-that-is-off` | `marked` `seenMarked` |
| marks a suggestion that is off | `arrow-up-passes-one-that-is-off` | `marked` `seenMarked` |
| marks a suggestion that is off | `arrow-down-over-the-end-past-one-that-is-off` | `readings` `marked` `seenMarked` |
| marks a suggestion that is off | `arrow-up-over-the-start-past-one-that-is-off` | `marked` `seenMarked` |
| stops before one that is off | `arrow-down-passes-one-that-is-off` | `marked` `seenMarked` |
| stops before one that is off | `arrow-up-passes-one-that-is-off` | `marked` `seenMarked` |
| moves the focus into the list | `arrow-down-marks-the-first` | `marked` `seenMarked` `focused` |
| moves the focus into the list | `arrow-down-goes-on` | `marked` `seenMarked` `focused` |
| moves the focus into the list | `arrow-up-goes-back` | `marked` `seenMarked` |
| moves the focus into the list | `arrow-up-from-none-marks-the-last` | `marked` `seenMarked` |
| moves the focus into the list | `arrow-down-over-the-end` | `readings` `marked` `seenMarked` |
| moves the focus into the list | `arrow-up-over-the-start` | `readings` `marked` `seenMarked` |
| moves the focus into the list | `arrow-down-passes-one-that-is-off` | `marked` `seenMarked` |
| moves the focus into the list | `arrow-up-passes-one-that-is-off` | `marked` `seenMarked` |
| moves the focus into the list | `enter-picks-the-marked-one` | `picked` `inField` |
| moves the focus into the list | `enter-after-escape-sends` | `readings` `formSends` |
| moves the focus into the list | `tab-picks-nothing` | `readings` `focused` |
| moves the focus into the list | `pointer-over-another-keeps-the-mark` | `readings` `picked` |
| moves the focus into the list | `enter-before-the-answer` | `readings` `inField` `formSends` |
| moves the focus into the list | `same-ones-end-the-waiting` | `picked` |
| moves the focus into the list | `picking-by-enter` | `picked` `inField` `value` `events` |
| moves the focus into the list | `marked-stays-at-another-place` | `marked` `seenMarked` `list` |
| moves the focus into the list | `marked-gone` | `readings` `list` |
| moves the focus into the list | `marked-gone-with-mark-first` | `readings` `marked` `seenMarked` |
| moves the focus into the list | `marked-turns-off` | `readings` |
| moves the focus into the list | `marked-told-with-note-and-group` | `marked` `seenMarked` `markedHas` |
| moves the focus into the list | `marked-in-sight-going-down` | `marked` `seenMarked` `markedInSight` |
| moves the focus into the list | `marked-in-sight-over-the-end` | `marked` `seenMarked` `markedInSight` |
| moves the focus into the list | `mark-is-not-told-by-colour-alone` | `marked` `seenMarked` `moreThanColour` |
| moves the focus into the list | `readable-on-a-light-page` | `shown` `expanded` |
| moves the focus into the list | `readable-on-a-dark-page` | `shown` `expanded` |
| moves the focus into the list | `arrow-down-over-the-end-past-one-that-is-off` | `readings` `marked` `seenMarked` |
| moves the focus into the list | `arrow-up-over-the-start-past-one-that-is-off` | `readings` `marked` `seenMarked` |
| moves the focus into the list | `none-marked-in-a-closed-list` | `readings` |
| moves the focus into the list | `home-and-end-with-one-marked` | `readings` `marked` `seenMarked` |
| moves the focus into the list | `marked-stays-with-mark-first` | `marked` `seenMarked` |
| moves the focus into the list | `marked-turns-off-with-mark-first` | `readings` `marked` `seenMarked` |
| moves the focus into the list | `marked-that-moves-is-brought-into-sight` | `marked` `seenMarked` `markedInSight` |
| moves the focus into the list | `marked-in-sight-going-up` | `marked` `seenMarked` `markedInSight` |
| moves the focus into the list | `colours-come-from-named-values` | `shown` `expanded` |
| moves the focus into the list | `the-same-list-set-again-ends-the-waiting` | `picked` |
| sends the form at a pick by Enter | `enter-picks-the-marked-one` | `formSends` |
| sends the form at a pick by Enter | `mark-first-enter-picks` | `formSends` |
| sends the form at a pick by Enter | `same-ones-end-the-waiting` | `formSends` |
| sends the form at a pick by Enter | `the-same-list-set-again-ends-the-waiting` | `formSends` |
| keeps Enter though none is marked | `required-empty-is-not-sent` | `readings` |
| keeps Enter though none is marked | `enter-with-none-marked-sends` | `formSends` |
| keeps Enter though none is marked | `pointer-over-marks-nothing` | `formSends` |
| keeps Enter though none is marked | `enter-before-the-answer` | `formSends` |
| picks the first at Enter with none marked | `required-empty-is-not-sent` | `readings` |
| picks the first at Enter with none marked | `enter-with-none-marked-sends` | `picked` `inField` `formSends` |
| picks the first at Enter with none marked | `pointer-over-marks-nothing` | `picked` `formSends` |
| picks the first at Enter with none marked | `enter-before-the-answer` | `picked` `inField` `formSends` |
| picks at Enter in a closed list | `enter-after-escape-sends` | `picked` `inField` `formSends` |
| takes left and right for the list | `words-change-while-typing` | `inField` `cursor` |
| takes left and right for the list | `left-and-home-move-in-the-text` | `readings` `marked` `seenMarked` |
| takes left and right for the list | `right-and-end-move-in-the-text` | `readings` `marked` `seenMarked` |
| takes Home and End for the list | `left-and-home-move-in-the-text` | `cursor` `marked` `seenMarked` |
| takes Home and End for the list | `right-and-end-move-in-the-text` | `readings` `marked` `seenMarked` |
| takes Home and End for the list | `home-and-end-with-one-marked` | `readings` `marked` `seenMarked` |
| picks the marked one at Tab | `tab-picks-nothing` | `picked` `inField` |
| keeps the focus at Tab | `tab-picks-nothing` | `focused` `shown` `expanded` |
| picks at Enter while composing | `enter-while-composing` | `picked` `inField` |
| sends the form at Enter while composing | `enter-while-composing` | `formSends` |
| sends the form at Enter while composing | `enter-while-composing-does-not-send` | `formSends` |
| moves the mark while composing | `arrow-while-composing` | `marked` `seenMarked` |
| moves the mark while composing | `arrow-up-while-composing` | `marked` `seenMarked` |
| marks what the pointer is over | `pointer-over-marks-nothing` | `readings` `picked` `formSends` |
| marks what the pointer is over | `pointer-over-another-keeps-the-mark` | `readings` `picked` |
| picks what the pointer is over at Enter | `pointer-over-marks-nothing` | `picked` |
| picks what the pointer is over at Enter | `pointer-over-another-keeps-the-mark` | `picked` |
| takes the focus from the field at a press | `picked-stays-closed-when-set-anew` | `focused` |
| takes the focus from the field at a press | `press-keeps-the-focus` | `focused` |
| takes the focus from the field at a press | `press-on-one-that-is-off` | `focused` `shown` `expanded` |
| takes the focus from the field at a press | `change-on-leaving-after-picking` | `events` |
| takes the focus from the field at a press | `change-after-picking-and-typing-on` | `inField` `events` |
| takes the focus from the field at a press | `typing-opens-again-after-picking` | `shown` `expanded` |
| does not take a press | `picking-closes` | `shown` `expanded` |
| does not take a press | `picked-stays-closed-when-set-anew` | `readings` `shown` `expanded` |
| does not take a press | `press-keeps-the-focus` | `picked` |
| does not take a press | `press-on-an-old-one-counts` | `picked` `inField` |
| does not take a press | `picking-by-press` | `picked` `inField` `value` `events` `sent` |
| does not take a press | `picking-sends-no-input` | `events` |
| does not take a press | `change-on-leaving-after-picking` | `readings` `events` |
| does not take a press | `change-after-picking-and-typing-on` | `inField` `events` |
| does not take a press | `no-change-when-picking-brings-the-text-back` | `inField` `events` |
| does not take a press | `typing-opens-again-after-picking` | `readings` |
| picks one that is off | `press-on-one-that-is-off` | `picked` `inField` `shown` `expanded` |
| picks at the end of a finger scroll | `finger-scroll-picks-nothing` | `inSight` `picked` |
| does not scroll by finger | `finger-scroll-picks-nothing` | `inSight` |
| keeps the mark after typing | `enter-before-the-answer` | `picked` `inField` `formSends` |
| keeps the mark after typing | `mark-first-enter-before-the-answer` | `marked` `seenMarked` |
| keeps the mark after typing | `mark-first-answer-marks-again` | `readings` |
| picks the old one at Enter while waiting | `enter-before-the-answer` | `picked` `inField` `formSends` |
| picks the old one at Enter while waiting | `mark-first-enter-before-the-answer` | `picked` `inField` |
| picks the old one at Enter while waiting | `erasing-waits-too` | `picked` `inField` |
| picks the old one at Enter while waiting | `mark-first-answer-marks-again` | `readings` |
| keeps Enter while waiting without mark-first | `enter-before-the-answer` | `formSends` |
| sends the form at Enter while waiting with mark-first | `mark-first-enter-before-the-answer` | `formSends` |
| sends the form at Enter while waiting with mark-first | `erasing-waits-too` | `formSends` |
| marks with an arrow while waiting | `arrows-while-waiting` | `readings` `marked` `seenMarked` |
| marks with an arrow while waiting | `the-same-list-set-again-ends-the-waiting` | `readings` |
| does not wait after erasing | `erasing-waits-too` | `formSends` |
| still waits when the same ones are set | `enter-while-composing` | `readings` |
| still waits when the same ones are set | `arrow-while-composing` | `readings` `marked` `seenMarked` |
| still waits when the same ones are set | `same-ones-end-the-waiting` | `picked` `formSends` |
| still waits when the same ones are set | `mark-first-answer-marks-again` | `readings` `picked` |
| still waits when the same ones are set | `after-typing-the-list-is-at-its-top` | `inSight` |
| still waits when the same ones are set | `arrow-up-while-composing` | `readings` `marked` `seenMarked` |
| still waits when the same ones are set | `an-empty-answer-ends-the-waiting` | `formSends` |
| still waits when the same ones are set | `the-same-list-set-again-ends-the-waiting` | `picked` `formSends` |
| does not mark the first at the answer | `enter-while-composing` | `readings` |
| does not mark the first at the answer | `arrow-while-composing` | `readings` `marked` `seenMarked` |
| does not mark the first at the answer | `mark-first-answer-marks-again` | `readings` `picked` |
| does not mark the first at the answer | `arrow-up-while-composing` | `readings` `marked` `seenMarked` |
| ignores a press while waiting | `press-on-an-old-one-counts` | `picked` `inField` |
| puts the id into the field | `enter-picks-the-marked-one` | `picked` `inField` |
| puts the id into the field | `pointer-over-another-keeps-the-mark` | `picked` |
| puts the id into the field | `press-keeps-the-focus` | `picked` |
| puts the id into the field | `mark-first-enter-picks` | `picked` `inField` |
| puts the id into the field | `same-ones-end-the-waiting` | `picked` |
| puts the id into the field | `mark-first-answer-marks-again` | `picked` |
| puts the id into the field | `press-on-an-old-one-counts` | `picked` `inField` |
| puts the id into the field | `picking-by-enter` | `picked` `inField` `value` |
| puts the id into the field | `picking-by-press` | `picked` `inField` `value` `sent` |
| puts the id into the field | `change-after-picking-and-typing-on` | `inField` |
| puts the id into the field | `no-change-when-picking-brings-the-text-back` | `inField` `events` |
| puts the id into the field | `the-same-list-set-again-ends-the-waiting` | `picked` |
| sends no pick event | `enter-picks-the-marked-one` | `picked` |
| sends no pick event | `pointer-over-another-keeps-the-mark` | `picked` |
| sends no pick event | `press-keeps-the-focus` | `picked` |
| sends no pick event | `mark-first-enter-picks` | `picked` |
| sends no pick event | `same-ones-end-the-waiting` | `picked` |
| sends no pick event | `mark-first-answer-marks-again` | `picked` |
| sends no pick event | `press-on-an-old-one-counts` | `picked` |
| sends no pick event | `picking-by-enter` | `picked` `events` |
| sends no pick event | `picking-by-press` | `picked` `events` |
| sends no pick event | `picking-sends-no-input` | `events` |
| sends no pick event | `change-on-leaving-after-picking` | `readings` `events` |
| sends no pick event | `change-after-picking-and-typing-on` | `events` |
| sends no pick event | `no-change-when-picking-brings-the-text-back` | `events` |
| sends no pick event | `the-same-list-set-again-ends-the-waiting` | `picked` |
| sends the pick event twice | `enter-picks-the-marked-one` | `picked` |
| sends the pick event twice | `pointer-over-another-keeps-the-mark` | `picked` |
| sends the pick event twice | `press-keeps-the-focus` | `picked` |
| sends the pick event twice | `mark-first-enter-picks` | `picked` |
| sends the pick event twice | `same-ones-end-the-waiting` | `picked` |
| sends the pick event twice | `mark-first-answer-marks-again` | `picked` |
| sends the pick event twice | `press-on-an-old-one-counts` | `picked` |
| sends the pick event twice | `picking-by-enter` | `picked` `events` |
| sends the pick event twice | `picking-by-press` | `picked` `events` |
| sends the pick event twice | `picking-sends-no-input` | `events` |
| sends the pick event twice | `change-on-leaving-after-picking` | `readings` `events` |
| sends the pick event twice | `change-after-picking-and-typing-on` | `events` |
| sends the pick event twice | `no-change-when-picking-brings-the-text-back` | `events` |
| sends the pick event twice | `the-same-list-set-again-ends-the-waiting` | `picked` |
| leaves the id out of the pick | `enter-picks-the-marked-one` | `picked` |
| leaves the id out of the pick | `pointer-over-another-keeps-the-mark` | `picked` |
| leaves the id out of the pick | `press-keeps-the-focus` | `picked` |
| leaves the id out of the pick | `mark-first-enter-picks` | `picked` |
| leaves the id out of the pick | `same-ones-end-the-waiting` | `picked` |
| leaves the id out of the pick | `mark-first-answer-marks-again` | `picked` |
| leaves the id out of the pick | `press-on-an-old-one-counts` | `picked` |
| leaves the id out of the pick | `picking-by-enter` | `picked` |
| leaves the id out of the pick | `picking-by-press` | `picked` |
| leaves the id out of the pick | `the-same-list-set-again-ends-the-waiting` | `picked` |
| leaves the label out of the pick | `enter-picks-the-marked-one` | `picked` |
| leaves the label out of the pick | `pointer-over-another-keeps-the-mark` | `picked` |
| leaves the label out of the pick | `press-keeps-the-focus` | `picked` |
| leaves the label out of the pick | `mark-first-enter-picks` | `picked` |
| leaves the label out of the pick | `same-ones-end-the-waiting` | `picked` |
| leaves the label out of the pick | `mark-first-answer-marks-again` | `picked` |
| leaves the label out of the pick | `press-on-an-old-one-counts` | `picked` |
| leaves the label out of the pick | `picking-by-enter` | `picked` |
| leaves the label out of the pick | `picking-by-press` | `picked` |
| leaves the label out of the pick | `the-same-list-set-again-ends-the-waiting` | `picked` |
| sends the pick before the text is in the field | `enter-picks-the-marked-one` | `picked` |
| sends the pick before the text is in the field | `pointer-over-another-keeps-the-mark` | `picked` |
| sends the pick before the text is in the field | `press-keeps-the-focus` | `picked` |
| sends the pick before the text is in the field | `mark-first-enter-picks` | `picked` |
| sends the pick before the text is in the field | `same-ones-end-the-waiting` | `picked` |
| sends the pick before the text is in the field | `mark-first-answer-marks-again` | `picked` |
| sends the pick before the text is in the field | `press-on-an-old-one-counts` | `picked` |
| sends the pick before the text is in the field | `picking-by-enter` | `picked` |
| sends the pick before the text is in the field | `picking-by-press` | `picked` |
| sends the pick before the text is in the field | `the-same-list-set-again-ends-the-waiting` | `picked` |
| sends a pick that does not bubble | `enter-picks-the-marked-one` | `picked` |
| sends a pick that does not bubble | `pointer-over-another-keeps-the-mark` | `picked` |
| sends a pick that does not bubble | `press-keeps-the-focus` | `picked` |
| sends a pick that does not bubble | `mark-first-enter-picks` | `picked` |
| sends a pick that does not bubble | `same-ones-end-the-waiting` | `picked` |
| sends a pick that does not bubble | `mark-first-answer-marks-again` | `picked` |
| sends a pick that does not bubble | `press-on-an-old-one-counts` | `picked` |
| sends a pick that does not bubble | `picking-by-enter` | `picked` |
| sends a pick that does not bubble | `picking-by-press` | `picked` |
| sends a pick that does not bubble | `the-same-list-set-again-ends-the-waiting` | `picked` |
| sends a pick that can be cancelled | `enter-picks-the-marked-one` | `picked` |
| sends a pick that can be cancelled | `pointer-over-another-keeps-the-mark` | `picked` |
| sends a pick that can be cancelled | `press-keeps-the-focus` | `picked` |
| sends a pick that can be cancelled | `mark-first-enter-picks` | `picked` |
| sends a pick that can be cancelled | `same-ones-end-the-waiting` | `picked` |
| sends a pick that can be cancelled | `mark-first-answer-marks-again` | `picked` |
| sends a pick that can be cancelled | `press-on-an-old-one-counts` | `picked` |
| sends a pick that can be cancelled | `picking-by-enter` | `picked` |
| sends a pick that can be cancelled | `picking-by-press` | `picked` |
| sends a pick that can be cancelled | `the-same-list-set-again-ends-the-waiting` | `picked` |
| sends input at a pick | `picking-by-enter` | `events` |
| sends input at a pick | `picking-by-press` | `events` |
| sends input at a pick | `picking-sends-no-input` | `events` |
| sends input at a pick | `change-on-leaving-after-picking` | `readings` `events` |
| sends input at a pick | `change-after-picking-and-typing-on` | `events` |
| sends input at a pick | `no-change-when-picking-brings-the-text-back` | `events` |
| sends change at a pick | `picking-by-enter` | `events` |
| sends change at a pick | `picking-by-press` | `events` |
| sends change at a pick | `picking-sends-no-input` | `events` |
| sends change at a pick | `change-on-leaving-after-picking` | `readings` |
| sends change at a pick | `change-after-picking-and-typing-on` | `events` |
| sends change at a pick | `no-change-when-picking-brings-the-text-back` | `events` |
| sends no change after picking | `change-on-leaving-after-picking` | `events` |
| sends change at every leaving | `no-change-when-the-text-is-back` | `events` |
| sends change at every leaving | `no-change-when-picking-brings-the-text-back` | `events` |
| sends change at every leaving | `one-change-over-two-visits` | `events` |
| compares with the text at the start only | `one-change-over-two-visits` | `events` |
| sends change when the text is back | `change-on-leaving-after-picking` | `events` |
| sends change when the text is back | `no-change-when-the-text-is-back` | `events` |
| sends change when the text is back | `no-change-when-picking-brings-the-text-back` | `events` |
| keeps the mark by its place | `marked-gone` | `marked` `seenMarked` |
| keeps the mark by its place | `marked-gone-with-mark-first` | `marked` `seenMarked` |
| keeps the mark by its place | `marked-turns-off` | `marked` `seenMarked` |
| keeps the mark by its place | `marked-turns-off-with-mark-first` | `marked` `seenMarked` |
| keeps the mark by its place | `marked-that-moves-is-brought-into-sight` | `marked` `seenMarked` |
| loses the mark when suggestions are set anew | `marked-stays-at-another-place` | `marked` `seenMarked` |
| loses the mark when suggestions are set anew | `marked-stays-with-mark-first` | `marked` `seenMarked` |
| loses the mark when suggestions are set anew | `marked-that-moves-is-brought-into-sight` | `marked` `seenMarked` `markedInSight` |
| keeps the mark of one that is gone | `marked-gone` | `marked` `seenMarked` |
| keeps the mark of one that is gone | `marked-gone-with-mark-first` | `marked` `seenMarked` |
| marks none when the marked one is gone | `marked-gone-with-mark-first` | `marked` `seenMarked` |
| keeps the mark of one that turns off | `marked-turns-off` | `marked` `seenMarked` |
| keeps the mark of one that turns off | `marked-turns-off-with-mark-first` | `marked` `seenMarked` |
| jumps to the top when set anew | `list-stays-where-it-was-scrolled` | `inSight` |
| stays scrolled after the text changed | `after-typing-the-list-is-at-its-top` | `inSight` |
| keeps the old suggestions | `label-pressed` | `shown` `expanded` |
| keeps the old suggestions | `readonly-has-no-list` | `readings` |
| keeps the old suggestions | `readonly-while-open` | `readings` |
| keeps the old suggestions | `disabled-later` | `readings` |
| keeps the old suggestions | `order-kept-and-nothing-filtered` | `list` |
| keeps the old suggestions | `a-note` | `list` |
| keeps the old suggestions | `groups-in-one-piece` | `list` |
| keeps the old suggestions | `group-in-two-pieces` | `list` |
| keeps the old suggestions | `one-that-is-off` | `list` |
| keeps the old suggestions | `two-with-one-id` | `list` `warned` |
| keeps the old suggestions | `markup-stays-words` | `list` |
| keeps the old suggestions | `opens-with-the-focus` | `shown` `expanded` |
| keeps the old suggestions | `opens-when-the-page-moves-the-focus` | `shown` `expanded` |
| keeps the old suggestions | `suggestions-come-while-in-the-field` | `shown` `expanded` |
| keeps the old suggestions | `suggestions-come-while-elsewhere` | `shown` `expanded` |
| keeps the old suggestions | `suggestions-taken-away` | `readings` |
| keeps the old suggestions | `typing-opens-again` | `shown` `expanded` |
| keeps the old suggestions | `arrow-down-opens-again` | `shown` `expanded` |
| keeps the old suggestions | `arrow-up-opens-again` | `shown` `expanded` |
| keeps the old suggestions | `picking-closes` | `readings` |
| keeps the old suggestions | `picked-stays-closed-when-set-anew` | `readings` |
| keeps the old suggestions | `escape-closes` | `readings` |
| keeps the old suggestions | `escaped-stays-closed-when-set-anew` | `readings` |
| keeps the old suggestions | `leaving-closes` | `readings` |
| keeps the old suggestions | `left-stays-closed-when-set-anew` | `readings` |
| keeps the old suggestions | `first-escape-keeps-the-text` | `readings` `escapes` |
| keeps the old suggestions | `first-escape-in-a-search-field` | `readings` `escapes` |
| keeps the old suggestions | `first-escape-inside-a-dialog` | `readings` `outerOpen` |
| keeps the old suggestions | `second-escape-closes-the-dialog` | `readings` |
| keeps the old suggestions | `second-escape-reaches-the-page` | `readings` `escapes` |
| keeps the old suggestions | `none-marked-at-the-start` | `shown` `expanded` |
| keeps the old suggestions | `arrow-down-marks-the-first` | `marked` `seenMarked` |
| keeps the old suggestions | `arrow-down-goes-on` | `marked` `seenMarked` |
| keeps the old suggestions | `arrow-up-goes-back` | `marked` `seenMarked` |
| keeps the old suggestions | `arrow-up-from-none-marks-the-last` | `marked` `seenMarked` |
| keeps the old suggestions | `arrow-down-over-the-end` | `readings` `marked` `seenMarked` |
| keeps the old suggestions | `arrow-up-over-the-start` | `readings` `marked` `seenMarked` |
| keeps the old suggestions | `arrow-down-passes-one-that-is-off` | `marked` `seenMarked` |
| keeps the old suggestions | `arrow-up-passes-one-that-is-off` | `marked` `seenMarked` |
| keeps the old suggestions | `enter-picks-the-marked-one` | `picked` `inField` `formSends` |
| keeps the old suggestions | `enter-after-escape-sends` | `readings` |
| keeps the old suggestions | `tab-picks-nothing` | `readings` |
| keeps the old suggestions | `enter-while-composing` | `readings` |
| keeps the old suggestions | `arrow-while-composing` | `readings` `marked` `seenMarked` |
| keeps the old suggestions | `pointer-over-another-keeps-the-mark` | `readings` `picked` |
| keeps the old suggestions | `press-keeps-the-focus` | `picked` |
| keeps the old suggestions | `press-on-one-that-is-off` | `shown` `expanded` |
| keeps the old suggestions | `finger-scroll-picks-nothing` | `readings` `inSight` |
| keeps the old suggestions | `mark-first-marks-at-once` | `marked` `seenMarked` |
| keeps the old suggestions | `mark-first-passes-one-that-is-off` | `marked` `seenMarked` |
| keeps the old suggestions | `mark-first-enter-picks` | `picked` `formSends` `inField` |
| keeps the old suggestions | `enter-before-the-answer` | `readings` |
| keeps the old suggestions | `mark-first-enter-before-the-answer` | `readings` |
| keeps the old suggestions | `arrows-while-waiting` | `shown` `expanded` |
| keeps the old suggestions | `erasing-waits-too` | `readings` |
| keeps the old suggestions | `same-ones-end-the-waiting` | `picked` `formSends` |
| keeps the old suggestions | `mark-first-answer-marks-again` | `readings` `picked` |
| keeps the old suggestions | `press-on-an-old-one-counts` | `picked` `inField` |
| keeps the old suggestions | `picking-by-enter` | `picked` `inField` `value` `events` |
| keeps the old suggestions | `picking-by-press` | `picked` `inField` `value` `events` `sent` |
| keeps the old suggestions | `picking-sends-no-input` | `events` |
| keeps the old suggestions | `change-on-leaving-after-picking` | `readings` `events` |
| keeps the old suggestions | `change-after-picking-and-typing-on` | `inField` `events` |
| keeps the old suggestions | `no-change-when-picking-brings-the-text-back` | `inField` `events` |
| keeps the old suggestions | `marked-stays-at-another-place` | `marked` `seenMarked` `list` |
| keeps the old suggestions | `marked-gone` | `readings` `list` |
| keeps the old suggestions | `marked-gone-with-mark-first` | `readings` `marked` `seenMarked` |
| keeps the old suggestions | `marked-turns-off` | `readings` |
| keeps the old suggestions | `list-stays-where-it-was-scrolled` | `readings` `inSight` |
| keeps the old suggestions | `after-typing-the-list-is-at-its-top` | `readings` `inSight` |
| keeps the old suggestions | `says-that-it-has-a-list` | `readings` |
| keeps the old suggestions | `marked-told-with-note-and-group` | `marked` `seenMarked` `markedHas` |
| keeps the old suggestions | `count-said-after-a-pause` | `announced` |
| keeps the old suggestions | `count-of-one` | `announced` |
| keeps the old suggestions | `count-once-across-answers` | `announced` |
| keeps the old suggestions | `status-seen-and-said-instead-of-the-count` | `shown` `expanded` |
| keeps the old suggestions | `list-lies-over-the-page` | `shown` `expanded` |
| keeps the old suggestions | `many-in-little-room` | `scrollsInside` `inSight` |
| keeps the old suggestions | `marked-in-sight-going-down` | `marked` `seenMarked` `markedInSight` |
| keeps the old suggestions | `marked-in-sight-over-the-end` | `marked` `seenMarked` `markedInSight` |
| keeps the old suggestions | `inside-the-window-above-the-keyboard` | `shown` `expanded` |
| keeps the old suggestions | `mark-is-not-told-by-colour-alone` | `marked` `seenMarked` `moreThanColour` |
| keeps the old suggestions | `large-enough-to-press` | `shown` `expanded` |
| keeps the old suggestions | `readable-on-a-light-page` | `shown` `expanded` |
| keeps the old suggestions | `readable-on-a-dark-page` | `shown` `expanded` |
| keeps the old suggestions | `count-said-at-each-pause` | `announced` |
| keeps the old suggestions | `typing-opens-again-after-picking` | `shown` `expanded` |
| keeps the old suggestions | `coming-back-opens-again` | `shown` `expanded` |
| keeps the old suggestions | `arrow-down-over-the-end-past-one-that-is-off` | `readings` `marked` `seenMarked` |
| keeps the old suggestions | `arrow-up-over-the-start-past-one-that-is-off` | `readings` `marked` `seenMarked` |
| keeps the old suggestions | `none-marked-in-a-closed-list` | `readings` |
| keeps the old suggestions | `home-and-end-with-one-marked` | `readings` `marked` `seenMarked` |
| keeps the old suggestions | `arrow-up-while-composing` | `readings` `marked` `seenMarked` |
| keeps the old suggestions | `mark-first-marks-suggestions-that-come` | `marked` `seenMarked` `shown` `expanded` |
| keeps the old suggestions | `marked-stays-with-mark-first` | `marked` `seenMarked` |
| keeps the old suggestions | `marked-turns-off-with-mark-first` | `readings` `marked` `seenMarked` |
| keeps the old suggestions | `marked-that-moves-is-brought-into-sight` | `marked` `seenMarked` `markedInSight` |
| keeps the old suggestions | `marked-in-sight-going-up` | `marked` `seenMarked` `markedInSight` |
| keeps the old suggestions | `colours-come-from-named-values` | `shown` `expanded` |
| keeps the old suggestions | `the-same-list-set-again-ends-the-waiting` | `picked` `formSends` |
| does not tell that there is a list | `says-that-it-has-a-list` | `readings` `hasList` |
| does not tell that there is a list | `status-with-no-suggestions` | `hasList` |
| does not tell which is marked | `arrow-down-marks-the-first` | `marked` |
| does not tell which is marked | `arrow-down-goes-on` | `marked` |
| does not tell which is marked | `arrow-up-goes-back` | `marked` |
| does not tell which is marked | `arrow-up-from-none-marks-the-last` | `marked` |
| does not tell which is marked | `arrow-down-over-the-end` | `readings` `marked` |
| does not tell which is marked | `arrow-up-over-the-start` | `readings` `marked` |
| does not tell which is marked | `arrow-down-passes-one-that-is-off` | `marked` |
| does not tell which is marked | `arrow-up-passes-one-that-is-off` | `marked` |
| does not tell which is marked | `enter-after-escape-sends` | `readings` |
| does not tell which is marked | `tab-picks-nothing` | `readings` |
| does not tell which is marked | `enter-while-composing` | `readings` |
| does not tell which is marked | `arrow-while-composing` | `readings` `marked` |
| does not tell which is marked | `pointer-over-another-keeps-the-mark` | `readings` |
| does not tell which is marked | `mark-first-marks-at-once` | `marked` |
| does not tell which is marked | `mark-first-passes-one-that-is-off` | `marked` |
| does not tell which is marked | `enter-before-the-answer` | `readings` |
| does not tell which is marked | `mark-first-enter-before-the-answer` | `readings` |
| does not tell which is marked | `erasing-waits-too` | `readings` |
| does not tell which is marked | `mark-first-answer-marks-again` | `readings` |
| does not tell which is marked | `marked-stays-at-another-place` | `marked` |
| does not tell which is marked | `marked-gone` | `readings` |
| does not tell which is marked | `marked-gone-with-mark-first` | `readings` `marked` |
| does not tell which is marked | `marked-turns-off` | `readings` |
| does not tell which is marked | `marked-told-with-note-and-group` | `marked` `markedHas` |
| does not tell which is marked | `marked-in-sight-going-down` | `marked` |
| does not tell which is marked | `marked-in-sight-over-the-end` | `marked` |
| does not tell which is marked | `mark-is-not-told-by-colour-alone` | `marked` |
| does not tell which is marked | `arrow-down-over-the-end-past-one-that-is-off` | `readings` `marked` |
| does not tell which is marked | `arrow-up-over-the-start-past-one-that-is-off` | `readings` `marked` |
| does not tell which is marked | `none-marked-in-a-closed-list` | `readings` |
| does not tell which is marked | `home-and-end-with-one-marked` | `readings` `marked` |
| does not tell which is marked | `arrow-up-while-composing` | `readings` `marked` |
| does not tell which is marked | `mark-first-marks-suggestions-that-come` | `marked` |
| does not tell which is marked | `marked-stays-with-mark-first` | `marked` |
| does not tell which is marked | `marked-turns-off-with-mark-first` | `readings` `marked` |
| does not tell which is marked | `marked-that-moves-is-brought-into-sight` | `marked` |
| does not tell which is marked | `marked-in-sight-going-up` | `marked` |
| leaves the note out of the marked one | `marked-told-with-note-and-group` | `markedHas` |
| leaves the group out of the marked one | `marked-told-with-note-and-group` | `markedHas` |
| says the count for each letter | `count-said-after-a-pause` | `announced` |
| says the count for each letter | `count-of-one` | `announced` |
| says the count for each letter | `count-once-across-answers` | `announced` |
| says the count for each letter | `status-with-no-suggestions` | `announced` |
| says the count for each letter | `count-said-at-each-pause` | `announced` |
| does not wait for a pause | `count-said-after-a-pause` | `announced` |
| does not wait for a pause | `count-of-one` | `announced` |
| does not wait for a pause | `count-once-across-answers` | `announced` |
| does not wait for a pause | `status-seen-and-said-instead-of-the-count` | `announced` |
| does not wait for a pause | `status-with-no-suggestions` | `announced` |
| does not wait for a pause | `count-said-at-each-pause` | `announced` |
| does not wait for a pause | `status-changed-and-then-taken-away` | `readings` |
| does not say the count | `count-said-after-a-pause` | `announced` |
| does not say the count | `count-of-one` | `announced` |
| does not say the count | `count-once-across-answers` | `announced` |
| does not say the count | `count-said-at-each-pause` | `announced` |
| says the count assertively | `count-said-after-a-pause` | `announced` |
| says the count assertively | `count-of-one` | `announced` |
| says the count assertively | `count-once-across-answers` | `announced` |
| says the count assertively | `count-said-at-each-pause` | `announced` |
| counts the first answer | `count-once-across-answers` | `announced` |
| counts the first answer | `count-said-at-each-pause` | `announced` |
| does not show the status | `status-seen-and-said-instead-of-the-count` | `underList` |
| does not show the status | `status-with-no-suggestions` | `underList` |
| does not show the status | `status-changed-and-then-taken-away` | `readings` |
| does not show the status | `markup-in-the-words-around-the-field` | `underList` |
| does not say the status | `status-seen-and-said-instead-of-the-count` | `announced` |
| does not say the status | `status-with-no-suggestions` | `announced` |
| does not say the status | `status-changed-and-then-taken-away` | `readings` |
| says the count beside the status | `status-seen-and-said-instead-of-the-count` | `announced` |
| says the count beside the status | `status-changed-and-then-taken-away` | `readings` |
| shows no status without suggestions | `status-with-no-suggestions` | `underList` |
| says the list is open for a status alone | `status-with-no-suggestions` | `expanded` |
| pushes the page down | `list-lies-over-the-page` | `pageMoved` |
| leaves the window | `list-lies-over-the-page` | `inWindow` |
| leaves the window | `many-in-little-room` | `inWindow` |
| leaves the window | `marked-in-sight-going-down` | `inWindow` |
| leaves the window | `inside-the-window-above-the-keyboard` | `inWindow` |
| lies under the keyboard | `inside-the-window-above-the-keyboard` | `inWindow` |
| does not scroll inside | `finger-scroll-picks-nothing` | `readings` `inSight` |
| does not scroll inside | `list-stays-where-it-was-scrolled` | `readings` `inSight` |
| does not scroll inside | `after-typing-the-list-is-at-its-top` | `readings` `inSight` |
| does not scroll inside | `many-in-little-room` | `inWindow` `scrollsInside` `inSight` |
| does not scroll inside | `marked-in-sight-going-down` | `inWindow` |
| does not scroll inside | `inside-the-window-above-the-keyboard` | `inWindow` |
| leaves the marked one out of sight | `marked-in-sight-going-down` | `markedInSight` |
| leaves the marked one out of sight | `marked-in-sight-over-the-end` | `markedInSight` |
| leaves the marked one out of sight | `marked-that-moves-is-brought-into-sight` | `markedInSight` |
| draws no mark | `arrow-down-marks-the-first` | `seenMarked` |
| draws no mark | `arrow-down-goes-on` | `seenMarked` |
| draws no mark | `arrow-up-goes-back` | `seenMarked` |
| draws no mark | `arrow-up-from-none-marks-the-last` | `seenMarked` |
| draws no mark | `arrow-down-over-the-end` | `seenMarked` |
| draws no mark | `arrow-up-over-the-start` | `seenMarked` |
| draws no mark | `arrow-down-passes-one-that-is-off` | `seenMarked` |
| draws no mark | `arrow-up-passes-one-that-is-off` | `seenMarked` |
| draws no mark | `arrow-while-composing` | `seenMarked` |
| draws no mark | `mark-first-marks-at-once` | `seenMarked` |
| draws no mark | `mark-first-passes-one-that-is-off` | `seenMarked` |
| draws no mark | `marked-stays-at-another-place` | `seenMarked` |
| draws no mark | `marked-gone-with-mark-first` | `seenMarked` |
| draws no mark | `marked-told-with-note-and-group` | `seenMarked` |
| draws no mark | `marked-in-sight-going-down` | `seenMarked` |
| draws no mark | `marked-in-sight-over-the-end` | `seenMarked` |
| draws no mark | `mark-is-not-told-by-colour-alone` | `seenMarked` `moreThanColour` |
| draws no mark | `arrow-down-over-the-end-past-one-that-is-off` | `seenMarked` |
| draws no mark | `arrow-up-over-the-start-past-one-that-is-off` | `seenMarked` |
| draws no mark | `arrow-up-while-composing` | `seenMarked` |
| draws no mark | `mark-first-marks-suggestions-that-come` | `seenMarked` |
| draws no mark | `marked-stays-with-mark-first` | `seenMarked` |
| draws no mark | `marked-turns-off-with-mark-first` | `seenMarked` |
| draws no mark | `marked-that-moves-is-brought-into-sight` | `seenMarked` |
| draws no mark | `marked-in-sight-going-up` | `seenMarked` |
| tells the mark by colour alone | `mark-is-not-told-by-colour-alone` | `moreThanColour` |
| cuts a long word off | `long-words-wrap` | `cutOff` |
| cuts a long word off | `long-status-wraps` | `cutOff` |
| lets a long word push the page sideways | `long-words-wrap` | `sideways` |
| lets a long word push the page sideways | `long-status-wraps` | `sideways` |
| draws suggestions too small to press | `large-enough-to-press` | `smallTargets` |
| draws faint words | `readable-on-a-light-page` | `faint` |
| draws faint words | `readable-on-a-dark-page` | `faint` |
| draws faint words on a dark page | `readable-on-a-dark-page` | `faint` |
| calls a field wrong after a quiet check | `a-quiet-check-changes-nothing` | `invalid` |
| says that the reported check always passes | `the-reported-check-is-passed-on` | `readings` |
| says that the reported check never passes | `the-reported-check-is-passed-on` | `reportPasses` |
| keeps no type but search and email | `the-other-types-are-kept` | `readings` `inputType` |
| says the error again at every change | `an-error-is-said-once` | `announced` |
| reads the words around the field as markup | `markup-in-the-words-around-the-field` | `name` `text` |
| reads the status as markup | `markup-in-the-words-around-the-field` | `underList` |
| shows no placeholder | `placeholder-in-the-empty-field` | `readings` |
| reads the placeholder as markup | `placeholder-in-the-empty-field` | `readings` |
| keeps the placeholder over the text | `placeholder-in-the-empty-field` | `hint` |
| shows an empty box after typing | `status-with-no-suggestions` | `shown` |
| shows an empty box after typing | `no-box-after-typing-or-an-arrow` | `readings` `shown` |
| shows an empty box after typing | `an-empty-answer-ends-the-waiting` | `shown` |
| opens again when suggestions are set after a pick by Enter | `picked-by-enter-stays-closed-when-set-anew` | `shown` `expanded` |
| stays closed after a pick | `typing-opens-again-after-picking` | `shown` `expanded` |
| stays closed when the focus comes back | `coming-back-opens-again` | `shown` `expanded` |
| wraps onto one that is off | `arrow-down-over-the-end-past-one-that-is-off` | `marked` `seenMarked` |
| wraps onto one that is off | `arrow-up-over-the-start-past-one-that-is-off` | `marked` `seenMarked` |
| keeps the mark told in a closed list | `none-marked-in-a-closed-list` | `marked` |
| takes Home and End for the list while one is marked | `home-and-end-with-one-marked` | `readings` `marked` `seenMarked` |
| moves the mark up while composing | `arrow-up-while-composing` | `marked` `seenMarked` |
| marks at once only when the focus comes in | `mark-first-marks-suggestions-that-come` | `marked` `seenMarked` |
| still waits after an empty answer | `an-empty-answer-ends-the-waiting` | `formSends` |
| marks the first again at every set with mark-first | `marked-stays-with-mark-first` | `marked` `seenMarked` |
| marks none when the marked one turns off with mark-first | `marked-turns-off-with-mark-first` | `marked` `seenMarked` |
| does not bring a moved mark into sight | `marked-that-moves-is-brought-into-sight` | `markedInSight` |
| says the count only once | `count-said-at-each-pause` | `announced` |
| says and shows only the first status | `status-changed-and-then-taken-away` | `readings` |
| leaves a status that is taken away | `status-changed-and-then-taken-away` | `underList` |
| scrolls to the mark downwards only | `marked-in-sight-going-up` | `markedInSight` |
| draws a colour of its own | `colours-come-from-named-values` | `ownColours` |
| draws a small input | `large-enough-to-press` | `smallTargets` |
| says nothing about its list being closed | `readonly-has-no-list` | `expanded` |
| says nothing about its list being closed | `readonly-while-open` | `expanded` |
| says nothing about its list being closed | `disabled-later` | `expanded` |
| says nothing about its list being closed | `no-suggestions-no-box` | `expanded` |
| says nothing about its list being closed | `suggestions-taken-away` | `expanded` |
| says nothing about its list being closed | `picking-closes` | `expanded` |
| says nothing about its list being closed | `picked-stays-closed-when-set-anew` | `expanded` |
| says nothing about its list being closed | `escape-closes` | `expanded` |
| says nothing about its list being closed | `escaped-stays-closed-when-set-anew` | `expanded` |
| says nothing about its list being closed | `leaving-closes` | `expanded` |
| says nothing about its list being closed | `left-stays-closed-when-set-anew` | `expanded` |
| says nothing about its list being closed | `first-escape-keeps-the-text` | `expanded` |
| says nothing about its list being closed | `first-escape-in-a-search-field` | `expanded` |
| says nothing about its list being closed | `first-escape-inside-a-dialog` | `expanded` |
| says nothing about its list being closed | `tab-picks-nothing` | `expanded` |
| says nothing about its list being closed | `picking-by-enter` | `expanded` |
| says nothing about its list being closed | `says-that-it-has-a-list` | `expanded` |
| says nothing about its list being closed | `status-with-no-suggestions` | `expanded` |
| says nothing about its list being closed | `no-box-after-typing-or-an-arrow` | `readings` `expanded` |
| says nothing about its list being closed | `picked-by-enter-stays-closed-when-set-anew` | `expanded` |
| says nothing about its list being closed | `none-marked-in-a-closed-list` | `expanded` |
| says nothing about its list being closed | `an-empty-answer-ends-the-waiting` | `expanded` |
| draws no mark | `home-and-end-with-one-marked` | `seenMarked` |
| draws the field in a colour of its own | `colours-come-from-named-values` | `ownColours` |
| draws the help in a colour of its own | `colours-come-from-named-values` | `ownColours` |
| draws the status in a colour of its own | `colours-come-from-named-values` | `ownColours` |
| draws the list on a colour of its own | `colours-come-from-named-values` | `ownColours` |
| still waits when the very same list is set | `the-same-list-set-again-ends-the-waiting` | `picked` `formSends` |

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| AC-1 | `own-text-stays-and-is-sent` `platform-memory-is-off` `platform-memory-when-the-page-names-something` `readonly-has-no-list` `readonly-while-open` | undo and autofill of a named field: the platform's own |
| IN-1 | `the-check-is-passed-on` `a-wrong-email-fails-the-check` `unknown-type-is-text` `search-type-is-kept` `sent-under-its-name` `the-reported-check-is-passed-on` `the-other-types-are-kept` | what the platform itself shows the reader at a reported check |
| IN-2 | `label-names-the-field` `label-pressed` `label-hidden` `label-missing` `placeholder-is-not-the-name` `placeholder-in-the-empty-field` | what a warning says |
| IN-3 | `help-and-error-told` | |
| IN-4 | `error-comes-while-in-the-field` `error-taken-away` `an-error-is-said-once` | |
| IN-5 | `required-not-wrong-at-start` `required-wrong-after-leaving` `required-empty-is-not-sent` `a-quiet-check-changes-nothing` | the words about a missing entry |
| IN-6 | `value-set-by-the-page` `platform-events-reach-the-page` | |
| IN-7 | `words-change-while-typing` `unknown-attribute-reaches-the-input` | a change of `type` while typing |
| IN-8 | `disabled-later` | |
| AC-2 | `order-kept-and-nothing-filtered` `a-note` `groups-in-one-piece` `group-in-two-pieces` `one-that-is-off` `two-with-one-id` `markup-stays-words` `markup-in-the-words-around-the-field` | a `note` or `group` that is an empty text |
| AC-3 | `opens-with-the-focus` `opens-when-the-page-moves-the-focus` `suggestions-come-while-in-the-field` `suggestions-come-while-elsewhere` `no-suggestions-no-box` `suggestions-taken-away` `typing-opens-again` `arrow-down-opens-again` `arrow-up-opens-again` `picking-closes` `picked-stays-closed-when-set-anew` `escape-closes` `escaped-stays-closed-when-set-anew` `leaving-closes` `left-stays-closed-when-set-anew` `first-escape-keeps-the-text` `first-escape-in-a-search-field` `first-escape-inside-a-dialog` `second-escape-closes-the-dialog` `second-escape-reaches-the-page` `escape-without-a-list-reaches-the-page` `no-box-after-typing-or-an-arrow` `picked-by-enter-stays-closed-when-set-anew` `typing-opens-again-after-picking` `coming-back-opens-again` | |
| AC-4 | `none-marked-at-the-start` `arrow-down-marks-the-first` `arrow-down-goes-on` `arrow-up-goes-back` `arrow-up-from-none-marks-the-last` `arrow-down-over-the-end` `arrow-up-over-the-start` `arrow-down-passes-one-that-is-off` `arrow-up-passes-one-that-is-off` `enter-picks-the-marked-one` `enter-with-none-marked-sends` `enter-after-escape-sends` `left-and-home-move-in-the-text` `right-and-end-move-in-the-text` `tab-picks-nothing` `enter-while-composing` `arrow-while-composing` `enter-while-composing-does-not-send` `pointer-over-marks-nothing` `pointer-over-another-keeps-the-mark` `press-keeps-the-focus` `press-on-one-that-is-off` `finger-scroll-picks-nothing` `mark-first-marks-at-once` `mark-first-passes-one-that-is-off` `mark-first-enter-picks` `arrow-down-over-the-end-past-one-that-is-off` `arrow-up-over-the-start-past-one-that-is-off` `none-marked-in-a-closed-list` `home-and-end-with-one-marked` `arrow-up-while-composing` `mark-first-marks-suggestions-that-come` | which one is marked right after an arrow opens a closed list; keys held with a modifier |
| AC-5 | `enter-before-the-answer` `mark-first-enter-before-the-answer` `arrows-while-waiting` `erasing-waits-too` `same-ones-end-the-waiting` `the-same-list-set-again-ends-the-waiting` `mark-first-answer-marks-again` `press-on-an-old-one-counts` `an-empty-answer-ends-the-waiting` | |
| AC-6 | `picking-by-enter` `picking-by-press` `picking-sends-no-input` `change-on-leaving-after-picking` `change-after-picking-and-typing-on` `no-change-when-the-text-is-back` `no-change-when-picking-brings-the-text-back` `one-change-over-two-visits` | whether leaving sends `change` after a text that only the page has set |
| AC-7 | `marked-stays-at-another-place` `marked-gone` `marked-gone-with-mark-first` `marked-turns-off` `list-stays-where-it-was-scrolled` `after-typing-the-list-is-at-its-top` `marked-stays-with-mark-first` `marked-turns-off-with-mark-first` `marked-that-moves-is-brought-into-sight` | |
| AC-8 | `says-that-it-has-a-list` `marked-told-with-note-and-group` `count-said-after-a-pause` `count-of-one` `count-once-across-answers` `status-seen-and-said-instead-of-the-count` `status-with-no-suggestions` `count-said-at-each-pause` `status-changed-and-then-taken-away` | the field's own words for the count; when the count is said without typing; what is said for no suggestions without `status` |
| AC-9 | `list-lies-over-the-page` `many-in-little-room` `marked-in-sight-going-down` `marked-in-sight-over-the-end` `inside-the-window-above-the-keyboard` `long-words-wrap` `mark-is-not-told-by-colour-alone` `marked-in-sight-going-up` | which side of the field the list takes |
| PP-3 | `long-status-wraps` | what a page hides: the page's duty |
| PP-4 | `large-enough-to-press` | |
| PP-5 | `readable-on-a-light-page` `readable-on-a-dark-page` `colours-come-from-named-values` | a second set of colours from a theme or a policy |

## Running them

`__tests__/autocomplete.vectors.test.ts` runs every case on the logic model `__tests__/autocomplete.fixture.ts`, on a
right part and on each faulty sample, and checks the tables above against it. A driver for a built field runs the same
cases in a real browser.
