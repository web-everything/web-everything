# Radio group: how to grade an implementation

Suite: `radio-group.vectors.ts`, rules RG-1 to RG-7 of the Radio Group page, with the rules of a field that it takes
over: IN-1 to IN-5, IN-7, IN-8 and SE-1 to SE-5 of the Input Family page. A case asks only for what a reader or a page
can observe. It never asks for class names or a markup shape.

## Words

The **group** is one radio group: several choices under one name, of which at most one is on. A **choice** is one of
them: its **words** (the label), its value, its **help** (words of its own under the label, if any), whether it is
**off** (can't be chosen), and the group of choices with words of its own that it stands in, if any. The page gives
choices as its **own options** (written inside the group, as the platform's options and option groups) or as the
property `options`. A choice is **on** when the group holds its value. The **mark** is what is drawn to show that a
choice is on. The **row** of a choice is the full width of the group at the height of its words and its help.

The **words around the choices** are all the words that the group shows and that belong to no choice: the label, the
help, the error, the part's own words about a missing choice, and the sign of required. **Told** means given to
assistive technology. The **stop** of a group is the one choice that `Tab` reaches.

## Steps

After every step, and after `render`, the driver waits until the group is drawn and the page's turn has ended, so that
what a part does at the end of a turn is done.

- `render`: build one group and wait until it is drawn. `part` is `radio-group`. `attributes` are its settings; a
  setting with no value of its own is `true`. Set them before the group is connected. The page is in `en`, or in the
  language that `lang` names, and reads left to right. The group stands in a form with a
  send button. The page has something that can take
  the focus before the first group and something after the last one.
  - `own` is the page's own options, in order, written inside the group before it is connected. Choices that carry the
    same `group` and stand together are written as one option group with those words; `disabled` is an option that is
    off, `selected` one that the page marks as selected, `help` is written as the option's `data-help`.
  - `options` is the property `options`, set before the group is connected. Without either the group starts with no
    choices. With `optionsFirst: true` the page sets `options` first and then the settings of `attributes`, one after
    the other, all before the group is connected.
  - An own option with `hidden` is written as an option that the platform does not offer (`<option hidden>`).
  - `room: "narrow"`: the group stands in a place, in a window of the same width, that is much narrower than the longest
    word of the case needs (320 CSS pixels, or the platform's small screen; a driver makes sure that the long word does
    not fit in one line of it).
  - `script: "not run"`: the page is drawn with the group and its own options, and the code that makes the group work
    has not run yet.
  - `second`: a second group, with those `attributes` and `own` options, follows the first. Both stand in the same
    form. With `forms: "none"` neither stands in a form; with `forms: "two"` each stands in a form of its own. Words of
    a choice are never the same in both groups.
  - `setsBack` is a value. The page listens for `input` on the first group and, each time, inside that listener, sets
    `value` of the group to it.
- `run`: that code runs. Then wait until the group is drawn.
- `focus`: the page calls the method that moves the focus to the first group (`focus()` on the web).
- `leave`: the reader moves the focus from the group to what stands after it, not by a key of the group.
- `tab`: the reader moves in with `Tab` from what stands before the first group. `shiftTab`: with `Shift` and `Tab` from
  what stands after the last one.
- `key`: press that key once where the focus is: `Tab`, `ShiftTab` (`Shift` and `Tab`), `Space`, `Enter`, or one of the
  four arrow keys. A key that reaches nothing that can take it does nothing.
- `pressLabel`: press the words of the group's label with a pointer.
- `choose`: the reader presses with a pointer on the choice with those `words`: on its words; with `at: "beside"` on its
  row, at the far end from where the words start, where no words stand; with `at: "help"` on the words of its help. A
  choice that is off, or that the group does not show, is still tried, and then does nothing. Where the browser does not
  move the focus to a choice that is pressed, the driver does not move it either; no case asks where the focus is
  after a press.
- `change`: the page changes those settings of the first group; `null` takes one away. Then wait until it is drawn.
- `set`: the page sets `value` of the first group to that text.
- `setOptions`: the page sets the property `options` of the first group.
- `addOwn`: the page adds `choice` as an own option of the first group after the last one. `removeOwn`: it takes away
  the own option with those `words`. `rewordOwn`: it changes the words of that option to `to`.
- `changeOwn`: the page changes the own option with those `words` in place, without taking it out: `help` sets its
  `data-help`, `disabled` turns it off.
- `rewriteOwn`: the page writes all of the first group's content anew, at once, with `choices` as its own options, as in
  `render` (web: `innerHTML` or `replaceChildren` on the group).
- `browserPutsBack`: the reader has chosen the choice of `value` in the first group on an earlier visit of this page,
  went to another page and now comes back (Back): the page is drawn anew as by `render`, and the browser itself puts
  that choice back. A driver whose browser does not do this, or that keeps the whole page alive instead, reports the
  case as incomplete, naming `browserPutsBack`.
- `setThroughForm`: the page sets the value of the first group to `value` through the form's entry of the group's name,
  not through the group (web: `form.elements.fruit.value = 'b'`). **Web only.**
- `together`: the `steps` in it are done in one turn of the page, in order, without waiting between them. A `read`
  among them notes at that very moment.
- `send`: the reader tries to send the form, as by its send button. The page does not leave.
- `checkForm`: the page asks the form's own check without telling the reader, as a page does at each `input` of another
  field (web: `form.checkValidity()`).
- `reset`: the form is reset, as by its reset button.
- `mark`: the driver keeps hold of the elements that draw the choices of the first group now.
- `read`: note now, for `readings`, the keys named in `of`.

A step that the platform does not allow is still tried, and then does nothing.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built group, never
taken from `expect`. Where a part says something about itself (a property, a state), the driver also reads what is
drawn and what assistive technology is given; where they differ, it returns what is drawn or told as the row says.
Prove the driver first: for each key, one sample that breaks that key MUST fail. For the keys that hold entries to look
for (`text`, `noText`, `seenBelow`, `descriptionHas`, `notSaid`, `stillThere`), the driver returns, in the expected
order, the entries for which the key holds. A key is read from the first group unless its row says more.

| Key | The driver returns |
|---|---|
| `groupTold` | whether assistive technology is told that the choices are one group of which one can be on |
| `name` | the accessible name of that group; empty: none |
| `labelSeen` | whether the words of the group's label are seen |
| `choiceNames` | the accessible name of each choice, in order |
| `focused` | the words of the choice that has the focus, in either group; `before` or `after` for what stands before or after the groups; `null`: nothing |
| `warned` | whether the developer has been given a warning about a group of the case since it was built |
| `value` | what the page reads as `value`; `null`: nothing |
| `valid` | what the validity that the group passes on says of the whole value: valid or not |
| `checkPasses` | what the group's method that checks without telling the reader returns |
| `reportPasses` | what the group's method that reports the check to the reader returns |
| `submits` | whether the form was sent at the last try of the reader, by `send` or by `Enter` on a choice |
| `formChecks` | for each `checkForm` step in order, whether the form's check passed |
| `values` | what the page reads as `value` of each group, in their order |
| `on` | the words of the choices that assistive technology is told are on, of all groups, in the order drawn |
| `seenOn` | the words of the choices that have the mark, of all groups, in the order drawn |
| `sent` | the names and values that the forms would send now: each name with its value, or with the list of its values, in order, where the name is sent more than once. With `forms: "two"` each form is sent on its own: a list with one such set of names and values for each form, in the order of the forms |
| `events` | the `input` and `change` events that reached the page from the groups, in order, from the start of the case, each one listed, also when the same name comes twice |
| `list` | the choices as drawn, in order: for a choice its words as `label`, its `value`, and `off` (`true`) when assistive technology is told that it can't be chosen; for a group of choices its words, as told, as `group` and its choices as `choices` |
| `stray` | the words of the page's own options that are seen, or given to assistive technology, anywhere else than in the drawn choices |
| `ownKept` | the words of the page's own options that still stand, as options, where the page put them |
| `stillThere` | the words of the choices that are shown now and drawn by the very same element as at the last `mark`, not by a new one and not by one that drew another choice |
| `helpUnder` | for each choice whose help is seen under its words, its words to the words of that help |
| `helpTold` | for each choice whose accessible description holds a help, its words to the words of that help |
| `text` | the entries that the words around the choices contain, as seen |
| `noText` | the entries that the words around the choices do not contain |
| `seenBelow` | the entries that are seen under the choices |
| `descriptionHas` | the entries that the accessible description of the group contains |
| `notSaid` | the entries that assistive technology gets nowhere from the group: not as text, name or description |
| `invalid` | whether the group is told to be wrong |
| `toldOnChoices` | the words of the choices that are themselves told to be wrong or required |
| `announced` | each time words are said on their own, without the reader moving, from the start of the case: those `words` and the `politeness` (`polite` or `assertive`) |
| `requiredTold` | whether assistive technology is told on the group that a choice is required |
| `requiredSeen` | whether a word or a sign that says required is seen; a driver returns `true` for a sign that is not the word |
| `stacked` | whether each choice stands under the one before it, in a place that is wide enough to put them side by side |
| `moreThanColour` | whether a choice has the mark and is still told apart by sight from the others when colours are taken away |
| `smallTargets` | the words of the choices whose area that takes a press is smaller than 24 by 24 CSS pixels (or the platform's own unit) |
| `sideways` | whether the page can be scrolled sideways |
| `inPlace` | whether everything that the group draws is within the left and right edges of the place that the page gives it |
| `cutOff` | the words (label, choice, help or error) that are not seen whole |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

`labelSeen`, `seenOn`, `seenBelow`, `stacked`, `moreThanColour`, `smallTargets`, `sideways`, `inPlace`, `cutOff` and the
keys of a pointer or of `Tab` need a real browser or a screen; a person may have to look for `moreThanColour`. On a
**Web only:** `valid` and `checkPasses`. On a
platform without a web page, a driver maps a group of choices and a form to what that platform has. A case with a key
that a driver cannot read is reported as incomplete, with the name of each such key, and never as passed.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail exactly the keys of a line in the case of that
line, and MUST pass every case for which it has no line. The case names are short for `radio-group/field/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| does not tell the choices as a group | `label-names-the-group` | `groupTold` |
| gives the group no name | `label-names-the-group` | `name` |
| gives the group no name | `label-hidden` | `name` |
| gives the group no name | `words-change-while-in-group` | `name` |
| gives the group no name | `a-long-word-in-the-label` | `name` |
| hides every label | `label-names-the-group` | `labelSeen` |
| hides every label | `words-change-while-in-group` | `text` |
| shows a hidden label | `label-hidden` | `labelSeen` |
| names each choice after the group | `label-names-the-group` | `choiceNames` |
| names each choice after the group | `help-of-an-own-option` | `choiceNames` |
| names each choice after the group | `help-of-a-choice-of-the-property` | `choiceNames` |
| names each choice after the group | `markup-in-a-label-stays-words` | `choiceNames` |
| names each choice after the group | `markup-in-a-help-stays-words` | `choiceNames` |
| names each choice after the group | `a-long-word-in-a-choice` | `choiceNames` |
| does not warn about a missing label | `label-missing` | `warned` |
| warns about a hidden label | `label-hidden` | `warned` |
| does nothing when the label is pressed | `label-pressed` | `focused` |
| chooses when the label is pressed | `label-pressed` | `value` `events` |
| drops the help while an error is shown | `help-and-error-told` | `text` `seenBelow` `descriptionHas` |
| drops the help while an error is shown | `error-comes-while-in-group` | `text` |
| drops the help while an error is shown | `words-change-while-in-group` | `text` |
| does not show the help under the choices | `help-and-error-told` | `seenBelow` |
| does not describe the group with the error | `help-and-error-told` | `descriptionHas` |
| does not call an error wrong | `help-and-error-told` | `invalid` |
| does not call an error wrong | `error-taken-away` | `readings` |
| tells wrong and required on each choice | `help-and-error-told` | `toldOnChoices` |
| tells wrong and required on each choice | `required-not-wrong-at-start` | `toldOnChoices` |
| tells wrong and required on each choice | `required-wrong-after-leaving` | `toldOnChoices` |
| says a new error at once and again at every change | `error-comes-while-in-group` | `announced` |
| does not say an error that comes | `error-comes-while-in-group` | `announced` |
| leaves the error when it is taken away | `error-taken-away` | `noText` `notSaid` |
| leaves a taken-away error in the description | `error-taken-away` | `notSaid` |
| still calls a group wrong after its error is gone | `error-taken-away` | `invalid` |
| does not tell that the group is required | `required-not-wrong-at-start` | `requiredTold` |
| shows no sign of required | `required-not-wrong-at-start` | `requiredSeen` |
| calls a required group wrong at the start | `required-not-wrong-at-start` | `invalid` |
| calls a required group wrong at the start | `required-wrong-after-leaving` | `readings` |
| does not call an empty required group wrong | `required-wrong-after-leaving` | `invalid` `text` `descriptionHas` |
| does not call an empty required group wrong | `required-wrong-after-sending` | `invalid` `text` |
| does not call an empty required group wrong | `required-filled-in` | `readings` |
| does not call an empty required group wrong | `required-words-in-german` | `invalid` |
| does not notice that the reader left | `required-wrong-after-leaving` | `invalid` `text` `descriptionHas` |
| does not notice that the reader tried to send | `required-wrong-after-sending` | `invalid` `text` |
| does not notice that the reader tried to send | `required-filled-in` | `readings` |
| does not notice that the reader tried to send | `required-words-in-german` | `invalid` |
| stays wrong after a choice | `required-filled-in` | `invalid` `noText` |
| says missing in English on every page | `required-words-in-german` | `noText` |
| says nothing of a missing choice | `required-wrong-after-leaving` | `text` `descriptionHas` |
| says nothing of a missing choice | `required-wrong-after-sending` | `text` |
| leaves disabled choices usable | `disabled-later` | `readings` `value` `events` |
| sends the choice of a disabled group | `disabled-later` | `sent` |
| forgets the choice when disabled | `disabled-later` | `value` |
| does not warn about readonly | `read-only-warns` | `warned` |
| lets readonly stop a choice | `read-only-warns` | `value` |
| sends the value under another name | `disabled-later` | `readings` |
| sends the value under another name | `chosen-and-sent` | `sent` |
| sends the value under another name | `starts-at-the-value-attribute` | `sent` |
| sends the value under another name | `starts-at-the-selected-option` | `sent` |
| sends the value under another name | `empty-value-with-its-choice` | `sent` |
| sends the value under another name | `reset-goes-back-to-the-value` | `sent` |
| sends the value under another name | `value-set-by-the-page` | `sent` |
| sends the value under another name | `two-groups-with-two-names-in-one-form` | `sent` |
| sends nothing for a choice | `disabled-later` | `readings` |
| sends nothing for a choice | `chosen-and-sent` | `sent` |
| sends nothing for a choice | `starts-at-the-value-attribute` | `sent` |
| sends nothing for a choice | `starts-at-the-selected-option` | `sent` |
| sends nothing for a choice | `empty-value-with-its-choice` | `sent` |
| sends nothing for a choice | `reset-goes-back-to-the-value` | `sent` |
| sends nothing for a choice | `value-set-by-the-page` | `sent` |
| sends nothing for a choice | `two-groups-with-two-names-in-one-form` | `sent` |
| sends an empty text when nothing is on | `required-wrong-after-sending` | `sent` |
| sends an empty text when nothing is on | `nothing-on-at-the-start` | `sent` |
| sends an empty text when nothing is on | `nothing-on-when-choices-come` | `readings` `sent` |
| sends an empty text when nothing is on | `empty-value-without-its-choice` | `sent` |
| sends an empty text when nothing is on | `reset-goes-back-to-nothing` | `sent` |
| sends an empty text when nothing is on | `value-that-no-choice-has` | `sent` |
| moves the focus when words change | `error-comes-while-in-group` | `focused` |
| moves the focus when words change | `words-change-while-in-group` | `focused` |
| loses the choice when words change | `words-change-while-in-group` | `value` |
| keeps the old label of the group | `words-change-while-in-group` | `name` `text` |
| focuses the first choice always | `disabled-later` | `readings` |
| focuses the first choice always | `focus-goes-to-the-one-that-is-on` | `focused` |
| focuses the first choice always | `focus-goes-to-the-first-that-is-not-off` | `focused` |
| focuses the first choice always | `reader-choice-gone-to-the-start` | `readings` `events` |
| focuses the first choice though it is off | `focus-goes-to-the-first-that-is-not-off` | `focused` |
| focuses the first choice though it is off | `tab-passes-a-first-choice-that-is-off` | `focused` |
| says an invalid group is valid | `required-with-nothing-on-fails-the-check` | `valid` |
| says an invalid group is valid | `required-with-a-choice-passes-the-check` | `readings` |
| says an invalid group is valid | `reset-takes-the-choice-and-fails-the-check-again` | `valid` |
| says that the check passes | `required-with-nothing-on-fails-the-check` | `checkPasses` |
| says that the check passes | `required-with-a-choice-passes-the-check` | `readings` |
| says that the check passes | `reset-takes-the-choice-and-fails-the-check-again` | `checkPasses` |
| says a group with a choice is invalid | `required-with-a-choice-passes-the-check` | `valid` |
| says a group with a choice is invalid | `reset-takes-the-choice-and-fails-the-check-again` | `readings` |
| says that the check fails with a choice | `required-with-a-choice-passes-the-check` | `checkPasses` |
| says that the check fails with a choice | `reset-takes-the-choice-and-fails-the-check-again` | `readings` |
| keeps passing the check after a reset | `reset-takes-the-choice-and-fails-the-check-again` | `valid` `checkPasses` |
| sends the form though a required group is empty | `required-form-is-not-sent-until-chosen` | `readings` |
| never sends a form with a required group | `required-form-is-not-sent-until-chosen` | `submits` |
| fails the check of a group that is not required | `not-required-with-nothing-on-passes-the-check` | `valid` `checkPasses` `submits` |
| drops the groups | `own-options-with-a-group` | `list` |
| drops the groups | `options-from-the-property` | `list` |
| drops the groups | `group-in-two-pieces` | `list` |
| makes two groups of a group in two pieces | `group-in-two-pieces` | `list` |
| does not take the options property | `options-from-the-property` | `list` |
| does not take the options property | `property-wins-over-own-options` | `list` |
| does not take the options property | `help-of-a-choice-of-the-property` | `helpUnder` `helpTold` `choiceNames` |
| does not take the options property | `markup-in-a-label-stays-words` | `choiceNames` `helpUnder` |
| does not take the options property | `markup-in-a-help-stays-words` | `choiceNames` `helpUnder` `helpTold` |
| does not take the options property | `two-choices-with-one-value` | `warned` `value` `on` `seenOn` |
| does not take the options property | `group-in-two-pieces` | `list` |
| does not take the options property | `value-before-choices-in-one-turn` | `value` `on` `seenOn` |
| does not take the options property | `choices-before-value-in-one-turn` | `value` `on` `seenOn` |
| does not take the options property | `start-waits-for-its-choice` | `value` `on` `seenOn` |
| does not take the options property | `choices-come-and-none-fits` | `warned` |
| does not take the options property | `wanted-value-comes-later` | `readings` `value` `on` `seenOn` |
| does not take the options property | `reader-chose-meanwhile` | `value` `on` `seenOn` `list` |
| does not take the options property | `page-set-another-meanwhile` | `value` `on` `seenOn` `list` |
| does not take the options property | `same-value-with-new-words` | `value` `on` `seenOn` `events` `focused` |
| does not take the options property | `reader-choice-gone-to-the-start` | `readings` `value` `on` `seenOn` `events` `focused` |
| does not take the options property | `reader-choice-gone-to-nothing` | `readings` `events` `focused` |
| does not take the options property | `page-value-gone` | `readings` `warned` `focused` |
| does not take the options property | `page-value-comes-back` | `value` `on` `seenOn` |
| does not take the options property | `same-choices-touch-nothing` | `stillThere` `value` `events` `focused` |
| does not take the options property | `one-of-three-changed` | `stillThere` `list` |
| does not take the options property | `choice-added-in-front` | `stillThere` `value` `focused` |
| does not take the options property | `script-sends-no-events` | `readings` `value` |
| does not take the options property | `a-long-word-in-a-choice` | `choiceNames` |
| does not take the options property | `a-long-word-in-a-help` | `helpUnder` |
| does not take the options of the page | `label-names-the-group` | `choiceNames` |
| does not take the options of the page | `label-pressed` | `focused` |
| does not take the options of the page | `error-comes-while-in-group` | `announced` `focused` |
| does not take the options of the page | `required-wrong-after-leaving` | `invalid` `text` `descriptionHas` |
| does not take the options of the page | `required-filled-in` | `invalid` `noText` `value` |
| does not take the options of the page | `required-with-a-choice-passes-the-check` | `valid` `checkPasses` |
| does not take the options of the page | `reset-takes-the-choice-and-fails-the-check-again` | `readings` |
| does not take the options of the page | `required-form-is-not-sent-until-chosen` | `submits` |
| does not take the options of the page | `disabled-later` | `readings` `value` |
| does not take the options of the page | `read-only-warns` | `value` |
| does not take the options of the page | `chosen-and-sent` | `value` `on` `seenOn` `sent` |
| does not take the options of the page | `words-change-while-in-group` | `value` `focused` `events` |
| does not take the options of the page | `focus-goes-to-the-one-that-is-on` | `focused` |
| does not take the options of the page | `focus-goes-to-the-first-that-is-not-off` | `focused` |
| does not take the options of the page | `own-options-with-a-group` | `list` `value` `events` |
| does not take the options of the page | `own-options-stay-unseen-and-untold` | `list` |
| does not take the options of the page | `own-options-before-the-script` | `list` |
| does not take the options of the page | `help-of-an-own-option` | `helpUnder` `helpTold` `choiceNames` |
| does not take the options of the page | `own-option-added` | `readings` `list` `helpUnder` |
| does not take the options of the page | `own-option-removed` | `readings` `list` |
| does not take the options of the page | `own-option-reworded` | `list` `value` `on` `seenOn` `stillThere` |
| does not take the options of the page | `starts-at-the-value-attribute` | `value` `on` `seenOn` `sent` |
| does not take the options of the page | `starts-at-the-selected-option` | `value` `on` `seenOn` `sent` |
| does not take the options of the page | `starts-at-the-last-selected` | `value` `on` `seenOn` |
| does not take the options of the page | `value-attribute-before-selected` | `value` `on` `seenOn` |
| does not take the options of the page | `empty-value-with-its-choice` | `value` `on` `seenOn` `sent` |
| does not take the options of the page | `empty-value-without-its-choice` | `warned` |
| does not take the options of the page | `reset-goes-back-to-the-value` | `readings` `value` `on` `seenOn` `sent` `events` |
| does not take the options of the page | `reset-goes-back-to-the-selected-option` | `readings` `value` `on` `seenOn` `events` |
| does not take the options of the page | `reset-goes-back-to-nothing` | `readings` `events` |
| does not take the options of the page | `value-set-by-the-page` | `value` `on` `seenOn` `sent` |
| does not take the options of the page | `value-that-no-choice-has` | `readings` `warned` |
| does not take the options of the page | `tab-goes-to-the-one-that-is-on` | `focused` |
| does not take the options of the page | `tab-goes-to-the-first-when-none-is-on` | `focused` |
| does not take the options of the page | `tab-passes-a-first-choice-that-is-off` | `focused` |
| does not take the options of the page | `shift-tab-goes-to-the-one-that-is-on` | `focused` |
| does not take the options of the page | `tab-leaves` | `readings` `focused` |
| does not take the options of the page | `tab-leaves-when-none-is-on` | `readings` `focused` |
| does not take the options of the page | `shift-tab-leaves` | `readings` |
| does not take the options of the page | `arrow-down-goes-on` | `focused` `value` `on` `seenOn` |
| does not take the options of the page | `arrow-right-goes-on` | `focused` `value` |
| does not take the options of the page | `arrow-up-goes-back` | `focused` `value` |
| does not take the options of the page | `arrow-left-goes-back` | `focused` `value` |
| does not take the options of the page | `arrow-goes-over-the-last` | `focused` `value` |
| does not take the options of the page | `arrow-goes-over-the-first` | `focused` `value` |
| does not take the options of the page | `arrow-passes-a-choice-that-is-off` | `focused` `value` |
| does not take the options of the page | `arrow-back-passes-a-choice-that-is-off` | `focused` `value` |
| does not take the options of the page | `arrow-over-the-end-passes-a-choice-that-is-off` | `focused` `value` |
| does not take the options of the page | `arrow-from-none-chooses-the-next` | `focused` `value` `on` `seenOn` `events` |
| does not take the options of the page | `space-chooses` | `value` `on` `seenOn` `events` |
| does not take the options of the page | `space-on-the-one-that-is-on` | `value` `on` `seenOn` |
| does not take the options of the page | `each-press-sends-input-and-change` | `value` `events` |
| does not take the options of the page | `each-arrow-key-sends-input-and-change` | `value` `events` |
| does not take the options of the page | `a-press-on-the-one-that-is-on-sends-none` | `readings` `value` `on` `seenOn` `events` |
| does not take the options of the page | `pressed-beside-the-words` | `value` `on` `seenOn` `events` |
| does not take the options of the page | `pressed-on-the-help` | `value` `on` `seenOn` `events` |
| does not take the options of the page | `a-row-that-is-off-takes-no-press` | `value` |
| does not take the options of the page | `chosen-is-not-told-by-colour-alone` | `seenOn` `moreThanColour` |
| does not take the options of the page | `two-groups-with-one-name-outside-a-form` | `values` `on` `seenOn` |
| does not take the options of the page | `two-groups-keep-their-start-outside-a-form` | `values` `on` |
| does not take the options of the page | `two-groups-with-one-name-in-two-forms` | `values` `sent` |
| does not take the options of the page | `two-groups-with-two-names-in-one-form` | `values` `sent` |
| does not take the options of the page | `arrows-stay-in-their-group` | `focused` `values` |
| does not take the options of the page | `each-group-has-its-own-stop` | `readings` `focused` |
| lets the own options win over the property | `property-wins-over-own-options` | `list` |
| mixes the own options and the property | `property-wins-over-own-options` | `list` |
| leaves the own options in sight | `property-wins-over-own-options` | `stray` |
| leaves the own options in sight | `own-options-stay-unseen-and-untold` | `stray` |
| leaves the own options in sight | `own-options-before-the-script` | `readings` `stray` |
| leaves the own options in sight | `own-option-added` | `stray` |
| leaves the own options in sight | `own-option-reworded` | `stray` |
| moves the own options away | `own-options-stay-unseen-and-untold` | `ownKept` |
| shows the own options until the script runs | `own-options-before-the-script` | `readings` |
| does not follow added options | `own-option-added` | `list` `helpUnder` |
| does not follow removed options | `own-option-removed` | `list` |
| does not follow reworded options | `own-option-reworded` | `list` `on` `seenOn` |
| drops the help of an own option | `help-of-an-own-option` | `helpUnder` `helpTold` |
| drops the help of an own option | `own-option-added` | `helpUnder` |
| drops the help of a choice of the property | `help-of-a-choice-of-the-property` | `helpUnder` `helpTold` |
| drops the help of a choice of the property | `markup-in-a-label-stays-words` | `helpUnder` |
| drops the help of a choice of the property | `markup-in-a-help-stays-words` | `helpUnder` `helpTold` |
| drops the help of a choice of the property | `a-long-word-in-a-help` | `helpUnder` |
| does not tell the help | `help-of-an-own-option` | `helpTold` |
| does not tell the help | `help-of-a-choice-of-the-property` | `helpTold` |
| does not tell the help | `markup-in-a-help-stays-words` | `helpTold` |
| puts the help into the name | `help-of-an-own-option` | `choiceNames` |
| puts the help into the name | `help-of-a-choice-of-the-property` | `choiceNames` |
| puts the help into the name | `markup-in-a-label-stays-words` | `choiceNames` |
| puts the help into the name | `markup-in-a-help-stays-words` | `choiceNames` |
| reads a label as markup | `markup-in-a-label-stays-words` | `choiceNames` `helpUnder` |
| reads a help as markup | `markup-in-a-help-stays-words` | `helpUnder` `helpTold` |
| does not warn about two choices with one value | `two-choices-with-one-value` | `warned` |
| takes the last of two choices with one value | `two-choices-with-one-value` | `on` `seenOn` |
| offers a choice that is off | `focus-goes-to-the-first-that-is-not-off` | `focused` |
| offers a choice that is off | `own-options-with-a-group` | `list` `value` `events` |
| offers a choice that is off | `options-from-the-property` | `list` |
| offers a choice that is off | `tab-passes-a-first-choice-that-is-off` | `focused` |
| offers a choice that is off | `arrow-passes-a-choice-that-is-off` | `focused` `value` |
| offers a choice that is off | `arrow-back-passes-a-choice-that-is-off` | `focused` `value` |
| offers a choice that is off | `arrow-over-the-end-passes-a-choice-that-is-off` | `focused` `value` |
| offers a choice that is off | `a-row-that-is-off-takes-no-press` | `value` `events` |
| takes the first choice at the start | `label-pressed` | `value` |
| takes the first choice at the start | `required-wrong-after-leaving` | `invalid` `text` `descriptionHas` |
| takes the first choice at the start | `required-wrong-after-sending` | `invalid` `text` `sent` |
| takes the first choice at the start | `required-filled-in` | `readings` |
| takes the first choice at the start | `required-words-in-german` | `invalid` |
| takes the first choice at the start | `required-with-nothing-on-fails-the-check` | `valid` `checkPasses` |
| takes the first choice at the start | `required-with-a-choice-passes-the-check` | `readings` |
| takes the first choice at the start | `reset-takes-the-choice-and-fails-the-check-again` | `value` `valid` `checkPasses` |
| takes the first choice at the start | `required-form-is-not-sent-until-chosen` | `readings` |
| takes the first choice at the start | `read-only-warns` | `readings` |
| takes the first choice at the start | `focus-goes-to-the-first-that-is-not-off` | `focused` `value` |
| takes the first choice at the start | `options-from-the-property` | `value` |
| takes the first choice at the start | `nothing-on-at-the-start` | `value` `on` `seenOn` `sent` |
| takes the first choice at the start | `nothing-on-when-choices-come` | `value` `on` `seenOn` `sent` |
| takes the first choice at the start | `reset-goes-back-to-nothing` | `value` `on` `seenOn` `sent` |
| takes the first choice at the start | `reader-choice-gone-to-nothing` | `value` `on` `seenOn` |
| takes the first choice at the start | `tab-goes-to-the-first-when-none-is-on` | `value` `on` `seenOn` |
| takes the first choice at the start | `tab-passes-a-first-choice-that-is-off` | `focused` `value` |
| takes the first choice at the start | `tab-leaves-when-none-is-on` | `value` |
| takes the first choice at the start | `space-chooses` | `events` |
| takes the first choice when choices come | `reset-takes-the-choice-and-fails-the-check-again` | `value` `valid` `checkPasses` |
| takes the first choice when choices come | `nothing-on-when-choices-come` | `value` `on` `seenOn` `sent` |
| takes the first choice when choices come | `reset-goes-back-to-nothing` | `value` `on` `seenOn` `sent` |
| takes the first choice when choices come | `choices-come-and-none-fits` | `value` |
| takes the first choice when choices come | `reader-choice-gone-to-nothing` | `value` `on` `seenOn` |
| does not take the value attribute | `disabled-later` | `readings` `value` |
| does not take the value attribute | `focus-goes-to-the-one-that-is-on` | `focused` |
| does not take the value attribute | `own-option-reworded` | `value` `on` `seenOn` |
| does not take the value attribute | `starts-at-the-value-attribute` | `value` `on` `seenOn` `sent` |
| does not take the value attribute | `value-attribute-before-selected` | `value` `on` `seenOn` |
| does not take the value attribute | `empty-value-with-its-choice` | `value` `on` `seenOn` `sent` |
| does not take the value attribute | `reset-goes-back-to-the-value` | `value` `on` `seenOn` `sent` |
| does not take the value attribute | `value-that-no-choice-has` | `readings` |
| does not take the value attribute | `start-waits-for-its-choice` | `value` `on` `seenOn` |
| does not take the value attribute | `reader-choice-gone-to-the-start` | `readings` |
| does not take the value attribute | `tab-goes-to-the-one-that-is-on` | `focused` |
| does not take the value attribute | `shift-tab-goes-to-the-one-that-is-on` | `focused` |
| does not take the value attribute | `tab-leaves` | `readings` |
| does not take the value attribute | `shift-tab-leaves` | `readings` |
| does not take the value attribute | `arrow-up-goes-back` | `focused` `value` |
| does not take the value attribute | `arrow-left-goes-back` | `focused` `value` |
| does not take the value attribute | `arrow-goes-over-the-last` | `focused` `value` |
| does not take the value attribute | `arrow-back-passes-a-choice-that-is-off` | `focused` `value` |
| does not take the value attribute | `arrow-over-the-end-passes-a-choice-that-is-off` | `focused` `value` |
| does not take the value attribute | `space-on-the-one-that-is-on` | `events` |
| does not take the value attribute | `script-sends-no-events` | `value` |
| does not take the value attribute | `a-row-that-is-off-takes-no-press` | `value` |
| does not take the value attribute | `chosen-is-not-told-by-colour-alone` | `seenOn` `moreThanColour` |
| does not take the value attribute | `two-groups-keep-their-start-outside-a-form` | `values` `on` |
| does not take the value attribute | `arrows-stay-in-their-group` | `focused` `values` |
| does not take the value attribute | `each-group-has-its-own-stop` | `readings` `focused` |
| does not take the selected option | `starts-at-the-selected-option` | `value` `on` `seenOn` `sent` |
| does not take the selected option | `starts-at-the-last-selected` | `value` `on` `seenOn` |
| does not take the selected option | `reset-goes-back-to-the-selected-option` | `value` `on` `seenOn` |
| takes the first option marked selected | `starts-at-the-last-selected` | `value` `on` `seenOn` |
| puts the option marked selected over the value attribute | `value-attribute-before-selected` | `value` `on` `seenOn` |
| takes an empty value attribute for none | `empty-value-with-its-choice` | `value` `on` `seenOn` `sent` |
| does not warn about a start value that no choice has | `empty-value-without-its-choice` | `warned` |
| does not warn about a start value that no choice has | `choices-come-and-none-fits` | `warned` |
| does not go back at a reset | `reset-takes-the-choice-and-fails-the-check-again` | `value` `valid` `checkPasses` |
| does not go back at a reset | `reset-goes-back-to-the-value` | `value` `on` `seenOn` `sent` |
| does not go back at a reset | `reset-goes-back-to-the-selected-option` | `value` `on` `seenOn` |
| does not go back at a reset | `reset-goes-back-to-nothing` | `value` `on` `seenOn` `sent` |
| does not go back at a reset | `script-sends-no-events` | `value` |
| resets to nothing always | `reset-goes-back-to-the-value` | `value` `on` `seenOn` `sent` |
| resets to nothing always | `reset-goes-back-to-the-selected-option` | `value` `on` `seenOn` |
| resets to nothing always | `script-sends-no-events` | `value` |
| resets past the selected option | `reset-goes-back-to-the-selected-option` | `value` `on` `seenOn` |
| sends events at a reset | `reset-goes-back-to-the-value` | `events` |
| sends events at a reset | `reset-goes-back-to-the-selected-option` | `events` |
| sends events at a reset | `reset-goes-back-to-nothing` | `events` |
| sends events at a reset | `script-sends-no-events` | `events` |
| does not take a value that the page sets | `two-choices-with-one-value` | `value` `on` `seenOn` |
| does not take a value that the page sets | `value-set-by-the-page` | `value` `on` `seenOn` `sent` |
| does not take a value that the page sets | `value-that-no-choice-has` | `value` `on` `seenOn` `sent` `warned` |
| does not take a value that the page sets | `value-before-choices-in-one-turn` | `value` `on` `seenOn` |
| does not take a value that the page sets | `choices-before-value-in-one-turn` | `value` `on` `seenOn` `warned` |
| does not take a value that the page sets | `wanted-value-comes-later` | `readings` `value` `on` `seenOn` |
| does not take a value that the page sets | `page-set-another-meanwhile` | `value` `on` `seenOn` |
| does not take a value that the page sets | `page-value-gone` | `readings` `value` `on` `seenOn` `warned` `focused` |
| does not take a value that the page sets | `page-value-comes-back` | `value` `on` `seenOn` |
| does not take a value that the page sets | `script-sends-no-events` | `readings` |
| sends events when the page sets a value | `value-set-by-the-page` | `events` |
| sends events when the page sets a value | `page-value-gone` | `events` |
| sends events when the page sets a value | `page-value-comes-back` | `events` |
| sends events when the page sets a value | `script-sends-no-events` | `events` |
| warns about every value the page sets | `value-set-by-the-page` | `warned` |
| warns about every value the page sets | `value-before-choices-in-one-turn` | `warned` |
| warns about every value the page sets | `choices-before-value-in-one-turn` | `warned` |
| keeps the old choice for a value that is not there | `value-that-no-choice-has` | `value` `on` `seenOn` `sent` |
| keeps the old choice for a value that is not there | `page-value-gone` | `value` |
| keeps the old choice for a value that is not there | `page-value-comes-back` | `readings` |
| does not warn about a value that is not there | `empty-value-without-its-choice` | `warned` |
| does not warn about a value that is not there | `value-that-no-choice-has` | `warned` |
| does not warn about a value that is not there | `choices-come-and-none-fits` | `warned` |
| does not warn about a value that is not there | `wanted-value-comes-later` | `readings` |
| does not warn about a value that is not there | `page-value-gone` | `warned` |
| warns before the turn has ended | `value-before-choices-in-one-turn` | `warned` |
| warns while there are no choices | `start-waits-for-its-choice` | `readings` `warned` |
| warns while there are no choices | `choices-come-and-none-fits` | `readings` |
| forgets the value that waits for its choice | `page-value-gone` | `warned` |
| forgets the value that waits for its choice | `page-value-comes-back` | `value` `on` `seenOn` |
| sends events when a waiting choice arrives | `wanted-value-comes-later` | `events` |
| sends events when a waiting choice arrives | `page-value-comes-back` | `events` |
| brings back the waiting value after the reader has chosen | `reader-chose-meanwhile` | `value` `on` `seenOn` |
| brings back the waiting value after the page has set another | `page-set-another-meanwhile` | `value` `on` `seenOn` |
| keeps the old words of a choice | `own-option-reworded` | `list` `on` `seenOn` |
| keeps the old words of a choice | `same-value-with-new-words` | `on` `seenOn` `focused` |
| keeps the old words of a choice | `one-of-three-changed` | `list` |
| loses the choice when choices are set anew | `own-option-reworded` | `value` `on` `seenOn` |
| loses the choice when choices are set anew | `reset-goes-back-to-the-value` | `value` `on` `seenOn` `sent` |
| loses the choice when choices are set anew | `reset-goes-back-to-the-selected-option` | `value` `on` `seenOn` |
| loses the choice when choices are set anew | `reader-chose-meanwhile` | `value` `on` `seenOn` |
| loses the choice when choices are set anew | `page-set-another-meanwhile` | `value` `on` `seenOn` |
| loses the choice when choices are set anew | `same-value-with-new-words` | `value` `on` `seenOn` |
| loses the choice when choices are set anew | `reader-choice-gone-to-the-start` | `value` `on` `seenOn` `focused` |
| loses the choice when choices are set anew | `page-value-gone` | `warned` |
| loses the choice when choices are set anew | `page-value-comes-back` | `value` `on` `seenOn` |
| loses the choice when choices are set anew | `same-choices-touch-nothing` | `value` |
| loses the choice when choices are set anew | `choice-added-in-front` | `value` |
| loses the choice when choices are set anew | `script-sends-no-events` | `value` |
| keeps a choice that is gone | `reader-choice-gone-to-the-start` | `value` `on` `seenOn` `focused` |
| keeps a choice that is gone | `reader-choice-gone-to-nothing` | `value` |
| keeps a choice that is gone | `page-value-gone` | `value` |
| keeps a choice that is gone | `page-value-comes-back` | `readings` |
| takes the first choice when the chosen one goes | `reader-choice-gone-to-the-start` | `value` `on` `seenOn` `focused` |
| takes the first choice when the chosen one goes | `reader-choice-gone-to-nothing` | `value` `on` `seenOn` |
| takes the first choice when the chosen one goes | `page-value-gone` | `value` `on` `seenOn` |
| takes the first choice when the chosen one goes | `page-value-comes-back` | `readings` |
| sends events when choices are set anew | `start-waits-for-its-choice` | `events` |
| sends events when choices are set anew | `wanted-value-comes-later` | `events` |
| sends events when choices are set anew | `reader-choice-gone-to-the-start` | `events` |
| sends events when choices are set anew | `reader-choice-gone-to-nothing` | `events` |
| sends events when choices are set anew | `page-value-gone` | `events` |
| sends events when choices are set anew | `page-value-comes-back` | `events` |
| sends events when choices are set anew | `script-sends-no-events` | `events` |
| loses the focus when choices are set anew | `same-value-with-new-words` | `focused` |
| loses the focus when choices are set anew | `reader-choice-gone-to-the-start` | `focused` |
| loses the focus when choices are set anew | `reader-choice-gone-to-nothing` | `focused` |
| loses the focus when choices are set anew | `page-value-gone` | `focused` |
| loses the focus when choices are set anew | `same-choices-touch-nothing` | `focused` |
| loses the focus when choices are set anew | `choice-added-in-front` | `focused` |
| builds every choice anew | `own-option-reworded` | `stillThere` |
| builds every choice anew | `same-choices-touch-nothing` | `stillThere` |
| builds every choice anew | `one-of-three-changed` | `stillThere` |
| builds every choice anew | `choice-added-in-front` | `stillThere` |
| writes the choices anew by their place | `choice-added-in-front` | `stillThere` |
| makes each choice a stop for Tab | `tab-goes-to-the-one-that-is-on` | `focused` |
| makes each choice a stop for Tab | `shift-tab-goes-to-the-one-that-is-on` | `focused` |
| makes each choice a stop for Tab | `tab-leaves` | `readings` `focused` |
| makes each choice a stop for Tab | `tab-leaves-when-none-is-on` | `focused` |
| makes each choice a stop for Tab | `shift-tab-leaves` | `readings` |
| makes each choice a stop for Tab | `arrow-up-goes-back` | `focused` `value` |
| makes each choice a stop for Tab | `arrow-left-goes-back` | `focused` `value` |
| makes each choice a stop for Tab | `arrow-goes-over-the-last` | `focused` `value` |
| makes each choice a stop for Tab | `arrow-back-passes-a-choice-that-is-off` | `focused` `value` |
| makes each choice a stop for Tab | `arrow-over-the-end-passes-a-choice-that-is-off` | `focused` `value` |
| makes each choice a stop for Tab | `arrows-stay-in-their-group` | `focused` `values` |
| makes each choice a stop for Tab | `each-group-has-its-own-stop` | `readings` `focused` |
| enters at the first choice with Tab | `disabled-later` | `readings` |
| enters at the first choice with Tab | `focus-goes-to-the-one-that-is-on` | `focused` |
| enters at the first choice with Tab | `reader-choice-gone-to-the-start` | `readings` `events` |
| enters at the first choice with Tab | `tab-goes-to-the-one-that-is-on` | `focused` |
| enters at the first choice with Tab | `shift-tab-goes-to-the-one-that-is-on` | `focused` |
| enters at the first choice with Tab | `tab-leaves` | `readings` |
| enters at the first choice with Tab | `shift-tab-leaves` | `readings` |
| enters at the first choice with Tab | `arrow-up-goes-back` | `focused` `value` |
| enters at the first choice with Tab | `arrow-left-goes-back` | `focused` `value` |
| enters at the first choice with Tab | `arrow-goes-over-the-last` | `focused` `value` |
| enters at the first choice with Tab | `arrow-back-passes-a-choice-that-is-off` | `focused` `value` |
| enters at the first choice with Tab | `arrow-over-the-end-passes-a-choice-that-is-off` | `focused` `value` |
| enters at the first choice with Tab | `arrows-stay-in-their-group` | `focused` `values` |
| enters at the first choice with Tab | `each-group-has-its-own-stop` | `readings` `focused` |
| enters at the last choice with Shift and Tab | `shift-tab-goes-to-the-one-that-is-on` | `focused` |
| skips the group with Tab | `tab-goes-to-the-one-that-is-on` | `focused` |
| skips the group with Tab | `tab-goes-to-the-first-when-none-is-on` | `focused` |
| skips the group with Tab | `tab-passes-a-first-choice-that-is-off` | `focused` |
| skips the group with Tab | `shift-tab-goes-to-the-one-that-is-on` | `focused` |
| skips the group with Tab | `tab-leaves` | `readings` `focused` |
| skips the group with Tab | `tab-leaves-when-none-is-on` | `readings` `focused` |
| skips the group with Tab | `shift-tab-leaves` | `readings` |
| skips the group with Tab | `arrow-down-goes-on` | `focused` `value` `on` `seenOn` |
| skips the group with Tab | `arrow-right-goes-on` | `focused` `value` |
| skips the group with Tab | `arrow-up-goes-back` | `focused` `value` |
| skips the group with Tab | `arrow-left-goes-back` | `focused` `value` |
| skips the group with Tab | `arrow-goes-over-the-last` | `focused` `value` |
| skips the group with Tab | `arrow-goes-over-the-first` | `focused` `value` |
| skips the group with Tab | `arrow-passes-a-choice-that-is-off` | `focused` `value` |
| skips the group with Tab | `arrow-back-passes-a-choice-that-is-off` | `focused` `value` |
| skips the group with Tab | `arrow-over-the-end-passes-a-choice-that-is-off` | `focused` `value` |
| skips the group with Tab | `arrow-from-none-chooses-the-next` | `focused` `value` `on` `seenOn` `events` |
| skips the group with Tab | `space-chooses` | `value` `on` `seenOn` `events` |
| skips the group with Tab | `each-arrow-key-sends-input-and-change` | `value` `events` |
| skips the group with Tab | `arrows-stay-in-their-group` | `focused` `values` |
| skips the group with Tab | `each-group-has-its-own-stop` | `readings` `focused` |
| chooses when Tab enters | `tab-goes-to-the-first-when-none-is-on` | `value` `on` `seenOn` `events` |
| chooses when Tab enters | `tab-passes-a-first-choice-that-is-off` | `value` |
| chooses when Tab enters | `tab-leaves-when-none-is-on` | `value` |
| chooses when Tab enters | `arrow-from-none-chooses-the-next` | `events` |
| keeps the focus in the group at Tab | `tab-leaves` | `focused` |
| keeps the focus in the group at Tab | `tab-leaves-when-none-is-on` | `focused` |
| keeps the focus in the group at Tab | `shift-tab-leaves` | `focused` |
| keeps the focus in the group at Tab | `each-group-has-its-own-stop` | `focused` |
| leaves forward at Shift and Tab | `shift-tab-leaves` | `focused` |
| ignores the arrow down | `words-change-while-in-group` | `value` `focused` `events` |
| ignores the arrow down | `same-value-with-new-words` | `value` `on` `seenOn` `events` `focused` |
| ignores the arrow down | `reader-choice-gone-to-nothing` | `readings` `events` |
| ignores the arrow down | `same-choices-touch-nothing` | `value` `events` `focused` |
| ignores the arrow down | `choice-added-in-front` | `value` `focused` |
| ignores the arrow down | `arrow-down-goes-on` | `focused` `value` `on` `seenOn` |
| ignores the arrow down | `arrow-goes-over-the-last` | `focused` `value` |
| ignores the arrow down | `arrow-passes-a-choice-that-is-off` | `focused` `value` |
| ignores the arrow down | `arrow-over-the-end-passes-a-choice-that-is-off` | `focused` `value` |
| ignores the arrow down | `arrow-from-none-chooses-the-next` | `focused` `value` `on` `seenOn` `events` |
| ignores the arrow down | `each-arrow-key-sends-input-and-change` | `value` `events` |
| ignores the arrow down | `arrows-stay-in-their-group` | `focused` `values` |
| ignores the arrow right | `arrow-right-goes-on` | `focused` `value` |
| ignores the arrow up | `reader-choice-gone-to-the-start` | `readings` `events` |
| ignores the arrow up | `arrow-up-goes-back` | `focused` `value` |
| ignores the arrow up | `arrow-goes-over-the-first` | `focused` `value` |
| ignores the arrow up | `arrow-back-passes-a-choice-that-is-off` | `focused` `value` |
| ignores the arrow left | `arrow-left-goes-back` | `focused` `value` |
| moves with the arrows without choosing | `words-change-while-in-group` | `value` `events` |
| moves with the arrows without choosing | `same-value-with-new-words` | `value` `on` `seenOn` `events` |
| moves with the arrows without choosing | `reader-choice-gone-to-the-start` | `readings` `events` |
| moves with the arrows without choosing | `reader-choice-gone-to-nothing` | `readings` `events` |
| moves with the arrows without choosing | `same-choices-touch-nothing` | `value` `events` |
| moves with the arrows without choosing | `choice-added-in-front` | `value` |
| moves with the arrows without choosing | `arrow-down-goes-on` | `value` `on` `seenOn` |
| moves with the arrows without choosing | `arrow-right-goes-on` | `value` |
| moves with the arrows without choosing | `arrow-up-goes-back` | `value` |
| moves with the arrows without choosing | `arrow-left-goes-back` | `value` |
| moves with the arrows without choosing | `arrow-goes-over-the-last` | `value` |
| moves with the arrows without choosing | `arrow-goes-over-the-first` | `value` |
| moves with the arrows without choosing | `arrow-passes-a-choice-that-is-off` | `value` |
| moves with the arrows without choosing | `arrow-back-passes-a-choice-that-is-off` | `value` |
| moves with the arrows without choosing | `arrow-over-the-end-passes-a-choice-that-is-off` | `value` |
| moves with the arrows without choosing | `arrow-from-none-chooses-the-next` | `value` `on` `seenOn` `events` |
| moves with the arrows without choosing | `each-arrow-key-sends-input-and-change` | `value` `events` |
| moves with the arrows without choosing | `arrows-stay-in-their-group` | `values` |
| stops at the ends | `arrow-goes-over-the-last` | `focused` `value` |
| stops at the ends | `arrow-goes-over-the-first` | `focused` `value` |
| stops at the ends | `arrow-over-the-end-passes-a-choice-that-is-off` | `focused` `value` |
| stops at the ends | `arrows-stay-in-their-group` | `focused` `values` |
| goes onto a choice that is off | `arrow-passes-a-choice-that-is-off` | `focused` `value` |
| goes onto a choice that is off | `arrow-back-passes-a-choice-that-is-off` | `focused` `value` |
| goes onto a choice that is off | `arrow-over-the-end-passes-a-choice-that-is-off` | `focused` `value` |
| stops before a choice that is off | `arrow-passes-a-choice-that-is-off` | `focused` `value` |
| stops before a choice that is off | `arrow-back-passes-a-choice-that-is-off` | `focused` `value` |
| stops before a choice that is off | `arrow-over-the-end-passes-a-choice-that-is-off` | `focused` `value` |
| starts the arrows from no choice | `words-change-while-in-group` | `value` `focused` |
| starts the arrows from no choice | `same-value-with-new-words` | `value` `on` `seenOn` `focused` |
| starts the arrows from no choice | `reader-choice-gone-to-nothing` | `readings` `value` `on` `seenOn` |
| starts the arrows from no choice | `same-choices-touch-nothing` | `value` `focused` |
| starts the arrows from no choice | `choice-added-in-front` | `value` `focused` |
| starts the arrows from no choice | `arrow-from-none-chooses-the-next` | `focused` `value` `on` `seenOn` |
| ignores Space | `space-chooses` | `value` `on` `seenOn` `events` |
| takes a choice back with Space | `space-on-the-one-that-is-on` | `value` `on` `seenOn` `events` |
| sends no input event | `words-change-while-in-group` | `events` |
| sends no input event | `own-options-with-a-group` | `events` |
| sends no input event | `reset-goes-back-to-the-value` | `events` |
| sends no input event | `reset-goes-back-to-the-selected-option` | `events` |
| sends no input event | `reset-goes-back-to-nothing` | `events` |
| sends no input event | `same-value-with-new-words` | `events` |
| sends no input event | `reader-choice-gone-to-the-start` | `events` |
| sends no input event | `reader-choice-gone-to-nothing` | `events` |
| sends no input event | `same-choices-touch-nothing` | `events` |
| sends no input event | `arrow-from-none-chooses-the-next` | `events` |
| sends no input event | `space-chooses` | `events` |
| sends no input event | `each-press-sends-input-and-change` | `events` |
| sends no input event | `each-arrow-key-sends-input-and-change` | `events` |
| sends no input event | `a-press-on-the-one-that-is-on-sends-none` | `readings` `events` |
| sends no input event | `pressed-beside-the-words` | `events` |
| sends no input event | `pressed-on-the-help` | `events` |
| sends no change event | `words-change-while-in-group` | `events` |
| sends no change event | `own-options-with-a-group` | `events` |
| sends no change event | `reset-goes-back-to-the-value` | `events` |
| sends no change event | `reset-goes-back-to-the-selected-option` | `events` |
| sends no change event | `reset-goes-back-to-nothing` | `events` |
| sends no change event | `same-value-with-new-words` | `events` |
| sends no change event | `reader-choice-gone-to-the-start` | `events` |
| sends no change event | `reader-choice-gone-to-nothing` | `events` |
| sends no change event | `same-choices-touch-nothing` | `events` |
| sends no change event | `arrow-from-none-chooses-the-next` | `events` |
| sends no change event | `space-chooses` | `events` |
| sends no change event | `each-press-sends-input-and-change` | `events` |
| sends no change event | `each-arrow-key-sends-input-and-change` | `events` |
| sends no change event | `a-press-on-the-one-that-is-on-sends-none` | `readings` `events` |
| sends no change event | `pressed-beside-the-words` | `events` |
| sends no change event | `pressed-on-the-help` | `events` |
| sends change twice | `words-change-while-in-group` | `events` |
| sends change twice | `own-options-with-a-group` | `events` |
| sends change twice | `reset-goes-back-to-the-value` | `events` |
| sends change twice | `reset-goes-back-to-the-selected-option` | `events` |
| sends change twice | `reset-goes-back-to-nothing` | `events` |
| sends change twice | `same-value-with-new-words` | `events` |
| sends change twice | `reader-choice-gone-to-the-start` | `events` |
| sends change twice | `reader-choice-gone-to-nothing` | `events` |
| sends change twice | `same-choices-touch-nothing` | `events` |
| sends change twice | `arrow-from-none-chooses-the-next` | `events` |
| sends change twice | `space-chooses` | `events` |
| sends change twice | `each-press-sends-input-and-change` | `events` |
| sends change twice | `each-arrow-key-sends-input-and-change` | `events` |
| sends change twice | `a-press-on-the-one-that-is-on-sends-none` | `readings` `events` |
| sends change twice | `pressed-beside-the-words` | `events` |
| sends change twice | `pressed-on-the-help` | `events` |
| sends events for the choice that is on | `space-on-the-one-that-is-on` | `events` |
| sends events for the choice that is on | `a-press-on-the-one-that-is-on-sends-none` | `events` |
| takes the choice back at a second press | `space-on-the-one-that-is-on` | `value` `on` `seenOn` `events` |
| takes the choice back at a second press | `a-press-on-the-one-that-is-on-sends-none` | `value` `on` `seenOn` `events` |
| puts the choices side by side | `one-under-the-other` | `stacked` |
| takes no press beside the words | `pressed-beside-the-words` | `value` `on` `seenOn` `events` |
| takes no press on the help | `pressed-on-the-help` | `value` `on` `seenOn` `events` |
| takes a press on a row that is off | `a-row-that-is-off-takes-no-press` | `value` `events` |
| draws only a small dot to press | `large-enough-to-press` | `smallTargets` |
| tells the chosen one by colour alone | `chosen-is-not-told-by-colour-alone` | `moreThanColour` |
| draws no mark on the chosen one | `chosen-and-sent` | `seenOn` |
| draws no mark on the chosen one | `two-choices-with-one-value` | `seenOn` |
| draws no mark on the chosen one | `own-option-reworded` | `seenOn` |
| draws no mark on the chosen one | `starts-at-the-value-attribute` | `seenOn` |
| draws no mark on the chosen one | `starts-at-the-selected-option` | `seenOn` |
| draws no mark on the chosen one | `starts-at-the-last-selected` | `seenOn` |
| draws no mark on the chosen one | `value-attribute-before-selected` | `seenOn` |
| draws no mark on the chosen one | `empty-value-with-its-choice` | `seenOn` |
| draws no mark on the chosen one | `reset-goes-back-to-the-value` | `seenOn` |
| draws no mark on the chosen one | `reset-goes-back-to-the-selected-option` | `seenOn` |
| draws no mark on the chosen one | `value-set-by-the-page` | `seenOn` |
| draws no mark on the chosen one | `value-before-choices-in-one-turn` | `seenOn` |
| draws no mark on the chosen one | `choices-before-value-in-one-turn` | `seenOn` |
| draws no mark on the chosen one | `start-waits-for-its-choice` | `seenOn` |
| draws no mark on the chosen one | `wanted-value-comes-later` | `seenOn` |
| draws no mark on the chosen one | `reader-chose-meanwhile` | `seenOn` |
| draws no mark on the chosen one | `page-set-another-meanwhile` | `seenOn` |
| draws no mark on the chosen one | `same-value-with-new-words` | `seenOn` |
| draws no mark on the chosen one | `reader-choice-gone-to-the-start` | `seenOn` |
| draws no mark on the chosen one | `page-value-comes-back` | `seenOn` |
| draws no mark on the chosen one | `arrow-down-goes-on` | `seenOn` |
| draws no mark on the chosen one | `arrow-from-none-chooses-the-next` | `seenOn` |
| draws no mark on the chosen one | `space-chooses` | `seenOn` |
| draws no mark on the chosen one | `space-on-the-one-that-is-on` | `seenOn` |
| draws no mark on the chosen one | `a-press-on-the-one-that-is-on-sends-none` | `seenOn` |
| draws no mark on the chosen one | `pressed-beside-the-words` | `seenOn` |
| draws no mark on the chosen one | `pressed-on-the-help` | `seenOn` |
| draws no mark on the chosen one | `chosen-is-not-told-by-colour-alone` | `seenOn` `moreThanColour` |
| draws no mark on the chosen one | `two-groups-with-one-name-outside-a-form` | `seenOn` |
| shares the choice of two groups outside a form | `two-groups-with-one-name-outside-a-form` | `values` `on` `seenOn` |
| shares the choice of two groups outside a form | `two-groups-keep-their-start-outside-a-form` | `values` `on` |
| shares the choice of two groups outside a form | `arrows-stay-in-their-group` | `values` |
| shares the choice of two groups outside a form | `each-group-has-its-own-stop` | `focused` |
| shares the choice of two groups in two forms | `two-groups-with-one-name-in-two-forms` | `values` `sent` |
| shares the choice of groups with two names | `two-groups-with-two-names-in-one-form` | `values` `sent` |
| does not warn about one name twice in a form | `two-groups-with-one-name-in-one-form` | `warned` |
| warns about one name twice outside a form | `two-groups-with-one-name-outside-a-form` | `warned` |
| lets the arrows cross into the next group | `arrows-stay-in-their-group` | `focused` `values` |
| makes one stop of two groups | `each-group-has-its-own-stop` | `focused` |
| lets a long word push the page sideways | `a-long-word-in-a-choice` | `sideways` |
| lets a long word push the page sideways | `a-long-word-in-a-help` | `sideways` |
| lets a long word push the page sideways | `a-long-word-in-the-label` | `sideways` |
| lets a long word leave its place | `a-long-word-in-a-choice` | `inPlace` |
| lets a long word leave its place | `a-long-word-in-a-help` | `inPlace` |
| lets a long word leave its place | `a-long-word-in-the-label` | `inPlace` |
| cuts a long word off | `a-long-word-in-a-choice` | `cutOff` |
| cuts a long word off | `a-long-word-in-a-help` | `cutOff` |
| cuts a long word off | `a-long-word-in-the-label` | `cutOff` |
| sends the value under another name | `own-content-written-anew` | `sent` |
| sends the value under another name | `own-content-written-anew-without-the-choice` | `sent` |
| sends the value under another name | `hidden-option-is-the-start` | `readings` |
| sends the value under another name | `start-with-the-options-set-first` | `sent` |
| sends the value under another name | `start-with-settings-in-one-turn` | `sent` |
| sends the value under another name | `reset-and-read-in-one-turn` | `readings` |
| sends the value under another name | `browser-puts-back` | `readings` |
| sends the value under another name | `value-set-through-the-form` | `sent` |
| sends nothing for a choice | `own-content-written-anew` | `sent` |
| sends nothing for a choice | `own-content-written-anew-without-the-choice` | `sent` |
| sends nothing for a choice | `hidden-option-is-the-start` | `readings` |
| sends nothing for a choice | `start-with-the-options-set-first` | `sent` |
| sends nothing for a choice | `start-with-settings-in-one-turn` | `sent` |
| sends nothing for a choice | `reset-and-read-in-one-turn` | `readings` |
| sends nothing for a choice | `browser-puts-back` | `readings` |
| sends nothing for a choice | `value-set-through-the-form` | `sent` |
| loses the choice when words change | `browser-puts-back` | `readings` |
| loses the choice when words change | `value-set-through-the-form` | `value` `on` `seenOn` `sent` |
| does not take the options property | `start-with-the-options-set-first` | `value` `on` `seenOn` `sent` |
| does not take the options property | `start-with-settings-in-one-turn` | `value` `on` `seenOn` `sent` `list` |
| does not take the options property | `browser-puts-back` | `readings` `value` `on` `seenOn` |
| does not take the options of the page | `own-content-written-anew` | `readings` `value` `on` `seenOn` `sent` `events` |
| does not take the options of the page | `own-content-written-anew-without-the-choice` | `readings` `value` `on` `seenOn` `sent` `events` |
| does not take the options of the page | `hidden-option-is-the-start` | `readings` `value` `on` `seenOn` `list` `events` |
| does not take the options of the page | `reset-and-read-in-one-turn` | `readings` `value` `on` `seenOn` `events` |
| does not take the options of the page | `value-set-through-the-form` | `readings` `value` `on` `seenOn` `sent` |
| leaves the own options in sight | `own-content-written-anew` | `readings` |
| leaves the own options in sight | `own-content-written-anew-without-the-choice` | `readings` |
| does not follow added options | `own-content-written-anew` | `readings` `value` `on` `seenOn` `sent` `events` |
| does not follow added options | `own-content-written-anew-without-the-choice` | `readings` `value` `on` `seenOn` `sent` `events` |
| does not follow removed options | `own-content-written-anew` | `readings` |
| does not follow removed options | `own-content-written-anew-without-the-choice` | `readings` |
| does not take the value attribute | `own-content-written-anew-without-the-choice` | `readings` |
| does not take the value attribute | `start-with-the-options-set-first` | `value` `on` `seenOn` `sent` |
| does not take the value attribute | `start-with-settings-in-one-turn` | `value` `on` `seenOn` `sent` |
| does not take the value attribute | `reset-and-read-in-one-turn` | `readings` `value` `on` `seenOn` |
| does not take the value attribute | `browser-puts-back` | `value` `on` `seenOn` |
| does not take the selected option | `hidden-option-is-the-start` | `readings` |
| does not go back at a reset | `reset-and-read-in-one-turn` | `readings` `value` `on` `seenOn` |
| resets to nothing always | `reset-and-read-in-one-turn` | `readings` `value` `on` `seenOn` |
| sends events at a reset | `reset-and-read-in-one-turn` | `events` |
| does not take a value that the page sets | `value-set-through-the-form` | `readings` `value` `on` `seenOn` `sent` |
| sends events when the page sets a value | `value-set-through-the-form` | `events` |
| loses the choice when choices are set anew | `own-content-written-anew` | `readings` |
| loses the choice when choices are set anew | `own-content-written-anew-without-the-choice` | `readings` |
| loses the choice when choices are set anew | `reset-and-read-in-one-turn` | `readings` `value` `on` `seenOn` |
| loses the choice when choices are set anew | `browser-puts-back` | `readings` |
| keeps a choice that is gone | `own-content-written-anew-without-the-choice` | `readings` |
| keeps a choice that is gone | `browser-puts-back` | `value` `on` `seenOn` |
| takes the first choice when the chosen one goes | `own-content-written-anew-without-the-choice` | `readings` |
| sends events when choices are set anew | `own-content-written-anew-without-the-choice` | `events` |
| sends no input event | `own-content-written-anew` | `events` |
| sends no input event | `own-content-written-anew-without-the-choice` | `events` |
| sends no input event | `hidden-option-is-the-start` | `events` |
| sends no input event | `reset-and-read-in-one-turn` | `events` |
| sends no change event | `own-content-written-anew` | `events` |
| sends no change event | `own-content-written-anew-without-the-choice` | `events` |
| sends no change event | `hidden-option-is-the-start` | `events` |
| sends no change event | `reset-and-read-in-one-turn` | `events` |
| sends change twice | `own-content-written-anew` | `events` |
| sends change twice | `own-content-written-anew-without-the-choice` | `events` |
| sends change twice | `hidden-option-is-the-start` | `events` |
| sends change twice | `reset-and-read-in-one-turn` | `events` |
| draws no mark on the chosen one | `own-content-written-anew` | `seenOn` |
| draws no mark on the chosen one | `own-content-written-anew-without-the-choice` | `seenOn` |
| draws no mark on the chosen one | `hidden-option-is-the-start` | `seenOn` |
| draws no mark on the chosen one | `start-with-the-options-set-first` | `seenOn` |
| draws no mark on the chosen one | `start-with-settings-in-one-turn` | `seenOn` |
| draws no mark on the chosen one | `reset-and-read-in-one-turn` | `seenOn` |
| draws no mark on the chosen one | `browser-puts-back` | `seenOn` |
| draws no mark on the chosen one | `value-set-through-the-form` | `seenOn` |
| does not follow content written anew | `own-content-written-anew` | `readings` `value` `on` `seenOn` `sent` `events` |
| does not follow content written anew | `own-content-written-anew-without-the-choice` | `readings` `value` `on` `seenOn` `sent` `events` |
| loses its choices when the content is written anew | `own-content-written-anew` | `readings` `value` `on` `seenOn` `sent` `events` |
| loses its choices when the content is written anew | `own-content-written-anew-without-the-choice` | `readings` `value` `on` `seenOn` `sent` `events` |
| leaves the content written anew in sight | `own-content-written-anew` | `readings` |
| leaves the content written anew in sight | `own-content-written-anew-without-the-choice` | `readings` |
| keeps the start it took before all settings were given | `start-with-the-options-set-first` | `value` `on` `seenOn` `sent` |
| keeps the start it took before all settings were given | `start-with-settings-in-one-turn` | `value` `on` `seenOn` `sent` |
| shows the first choice until the turn after a reset | `reset-and-read-in-one-turn` | `readings` |
| forgets at the next change what the browser put back | `browser-puts-back` | `readings` |
| takes what the browser puts back as set by the page | `browser-puts-back` | `value` `on` `seenOn` `warned` |
| loses at the next change what the page set through the form | `value-set-through-the-form` | `value` `on` `seenOn` `sent` |
| draws a hidden option | `hidden-option-is-the-start` | `readings` `list` |
| does not start at a hidden option | `hidden-option-is-the-start` | `readings` |
| calls a required group wrong at the start | `check-by-the-page-shows-nothing` | `invalid` `noText` `notSaid` |
| does not call an empty required group wrong | `enter-does-not-send-a-required-group-with-nothing-on` | `invalid` `text` |
| does not call an empty required group wrong | `required-with-read-only-is-not-sent` | `invalid` |
| does not notice that the reader tried to send | `enter-does-not-send-a-required-group-with-nothing-on` | `invalid` `text` |
| does not notice that the reader tried to send | `required-with-read-only-is-not-sent` | `invalid` |
| says nothing of a missing choice | `enter-does-not-send-a-required-group-with-nothing-on` | `text` |
| does not warn about readonly | `required-with-read-only-is-not-sent` | `warned` |
| sends the value under another name | `enter-sends-with-a-required-choice-on` | `sent` |
| sends the value under another name | `value-set-back-by-a-listener-of-the-page` | `sent` |
| sends nothing for a choice | `enter-sends-with-a-required-choice-on` | `sent` |
| sends nothing for a choice | `value-set-back-by-a-listener-of-the-page` | `sent` |
| sends an empty text when nothing is on | `enter-sends-with-nothing-on-and-nothing-required` | `sent` |
| loses the choice when words change | `value-set-back-by-a-listener-of-the-page` | `value` `on` `seenOn` `sent` |
| focuses the first choice though it is off | `tab-stops-when-a-hidden-option-is-the-start` | `focused` |
| says an invalid group is valid | `required-with-read-only-is-not-sent` | `valid` |
| says that the check passes | `required-with-read-only-is-not-sent` | `checkPasses` |
| says that the check passes | `check-by-the-page-shows-nothing` | `formChecks` |
| sends the form though a required group is empty | `enter-does-not-send-a-required-group-with-nothing-on` | `submits` |
| sends the form though a required group is empty | `required-with-read-only-is-not-sent` | `submits` |
| never sends a form with a required group | `enter-sends-with-a-required-choice-on` | `submits` |
| fails the check of a group that is not required | `enter-sends-with-nothing-on-and-nothing-required` | `submits` |
| does not take the options of the page | `enter-sends-with-a-required-choice-on` | `submits` `sent` `value` `on` `seenOn` `focused` |
| does not take the options of the page | `enter-sends-with-nothing-on-and-nothing-required` | `submits` `focused` |
| does not take the options of the page | `enter-does-not-send-a-required-group-with-nothing-on` | `submits` `invalid` `text` `focused` |
| does not take the options of the page | `tab-stops-when-a-hidden-option-is-the-start` | `focused` `value` |
| does not take the options of the page | `value-set-back-by-a-listener-of-the-page` | `readings` `value` `on` `seenOn` `sent` `events` |
| offers a choice that is off | `tab-stops-when-a-hidden-option-is-the-start` | `focused` |
| takes the first choice at the start | `enter-sends-with-nothing-on-and-nothing-required` | `sent` `value` `on` `seenOn` |
| takes the first choice at the start | `enter-does-not-send-a-required-group-with-nothing-on` | `submits` `invalid` `text` `value` `on` `seenOn` |
| takes the first choice at the start | `required-with-read-only-is-not-sent` | `submits` `value` `valid` `checkPasses` `invalid` |
| takes the first choice at the start | `check-by-the-page-shows-nothing` | `formChecks` |
| does not take the value attribute | `enter-sends-with-a-required-choice-on` | `submits` `sent` `value` `on` `seenOn` `focused` |
| does not take the selected option | `tab-stops-when-a-hidden-option-is-the-start` | `value` |
| does not take a value that the page sets | `value-set-back-by-a-listener-of-the-page` | `readings` `value` `on` `seenOn` `sent` |
| sends events when the page sets a value | `value-set-back-by-a-listener-of-the-page` | `events` |
| makes each choice a stop for Tab | `enter-sends-with-a-required-choice-on` | `focused` |
| enters at the first choice with Tab | `enter-sends-with-a-required-choice-on` | `focused` |
| skips the group with Tab | `enter-sends-with-a-required-choice-on` | `submits` `focused` |
| skips the group with Tab | `enter-sends-with-nothing-on-and-nothing-required` | `submits` `focused` |
| skips the group with Tab | `enter-does-not-send-a-required-group-with-nothing-on` | `submits` `invalid` `text` `focused` |
| skips the group with Tab | `tab-stops-when-a-hidden-option-is-the-start` | `focused` |
| chooses when Tab enters | `enter-sends-with-nothing-on-and-nothing-required` | `sent` `value` `on` `seenOn` `events` |
| chooses when Tab enters | `enter-does-not-send-a-required-group-with-nothing-on` | `submits` `invalid` `text` `value` `on` `seenOn` `events` |
| chooses when Tab enters | `tab-stops-when-a-hidden-option-is-the-start` | `value` `on` `events` |
| sends no input event | `value-set-back-by-a-listener-of-the-page` | `readings` `value` `on` `seenOn` `sent` `events` |
| sends no change event | `value-set-back-by-a-listener-of-the-page` | `events` |
| sends change twice | `value-set-back-by-a-listener-of-the-page` | `events` |
| draws no mark on the chosen one | `enter-sends-with-a-required-choice-on` | `seenOn` |
| draws no mark on the chosen one | `value-set-back-by-a-listener-of-the-page` | `seenOn` |
| draws a hidden option | `tab-stops-when-a-hidden-option-is-the-start` | `focused` `on` |
| does not start at a hidden option | `tab-stops-when-a-hidden-option-is-the-start` | `value` |
| does nothing at Enter | `enter-sends-with-a-required-choice-on` | `submits` |
| does nothing at Enter | `enter-sends-with-nothing-on-and-nothing-required` | `submits` |
| does nothing at Enter | `enter-does-not-send-a-required-group-with-nothing-on` | `invalid` `text` |
| chooses the focused choice at Enter | `enter-sends-with-nothing-on-and-nothing-required` | `sent` `value` `on` `seenOn` `events` |
| chooses the focused choice at Enter | `enter-does-not-send-a-required-group-with-nothing-on` | `submits` `invalid` `text` `value` `on` `seenOn` `events` |
| sends at Enter though a required group is empty | `enter-does-not-send-a-required-group-with-nothing-on` | `submits` `invalid` `text` |
| lets readonly drop the requirement | `required-with-read-only-is-not-sent` | `submits` `valid` `checkPasses` `invalid` |
| has no Tab stop when a hidden option is the start | `tab-stops-when-a-hidden-option-is-the-start` | `focused` |
| takes a check by the page for a try to send | `check-by-the-page-shows-nothing` | `invalid` `noText` `notSaid` |
| keeps the choice of the reader over what the page set at input | `value-set-back-by-a-listener-of-the-page` | `readings` `value` `on` `seenOn` `sent` |
| puts the choice of the reader back at the next change of a setting | `value-set-back-by-a-listener-of-the-page` | `value` `on` `seenOn` `sent` |
| gives the group no name | `markup-in-the-words-of-the-group-stays-words` | `name` |
| hides every label | `markup-in-the-words-of-the-group-stays-words` | `text` |
| drops the help while an error is shown | `markup-in-the-words-of-the-group-stays-words` | `text` |
| does not say an error that comes | `error-comes-again` | `announced` |
| does not call an empty required group wrong | `required-taken-away` | `readings` |
| does not notice that the reader tried to send | `required-taken-away` | `readings` |
| stays wrong after a choice | `required-taken-away` | `invalid` `noText` |
| sends the value under another name | `disabled-taken-away` | `sent` |
| sends nothing for a choice | `disabled-taken-away` | `sent` |
| moves the focus when words change | `error-comes-again` | `focused` |
| sends the form though a required group is empty | `required-taken-away` | `readings` |
| fails the check of a group that is not required | `required-taken-away` | `submits` |
| drops the groups | `markup-in-the-words-of-a-group-of-choices-stays-words` | `list` |
| does not take the options property | `markup-in-the-words-of-a-group-of-choices-stays-words` | `list` |
| does not take the options property | `reader-chose-while-the-start-waited` | `value` `on` `seenOn` `list` `events` |
| does not take the options of the page | `error-comes-again` | `announced` `focused` |
| does not take the options of the page | `disabled-taken-away` | `value` `on` `seenOn` `sent` `events` |
| does not take the options of the page | `the-reported-check` | `reportPasses` |
| does not take the options of the page | `hidden-option-that-is-not-the-start` | `list` |
| does not take the options of the page | `own-option-changed-in-place` | `readings` `list` `helpUnder` `helpTold` |
| does not take the options of the page | `tab-goes-to-the-one-the-page-set` | `focused` |
| drops the help of an own option | `own-option-changed-in-place` | `helpUnder` `helpTold` |
| does not tell the help | `own-option-changed-in-place` | `helpTold` |
| offers a choice that is off | `own-option-changed-in-place` | `list` |
| takes the first choice at the start | `required-taken-away` | `readings` |
| takes the first choice at the start | `the-reported-check` | `readings` |
| takes the first choice at the start | `hidden-option-that-is-not-the-start` | `value` `on` `seenOn` |
| does not take a value that the page sets | `tab-goes-to-the-one-the-page-set` | `focused` |
| sends events when the page sets a value | `tab-goes-to-the-one-the-page-set` | `events` |
| brings back the waiting value after the reader has chosen | `reader-chose-while-the-start-waited` | `value` `on` `seenOn` |
| loses the choice when choices are set anew | `reader-chose-while-the-start-waited` | `value` `on` `seenOn` |
| makes each choice a stop for Tab | `tab-goes-to-the-one-the-page-set` | `focused` |
| enters at the first choice with Tab | `tab-goes-to-the-one-the-page-set` | `focused` |
| skips the group with Tab | `tab-goes-to-the-one-the-page-set` | `focused` |
| sends no input event | `disabled-taken-away` | `events` |
| sends no input event | `reader-chose-while-the-start-waited` | `events` |
| sends no change event | `disabled-taken-away` | `events` |
| sends no change event | `reader-chose-while-the-start-waited` | `events` |
| sends change twice | `disabled-taken-away` | `events` |
| sends change twice | `reader-chose-while-the-start-waited` | `events` |
| draws no mark on the chosen one | `disabled-taken-away` | `seenOn` |
| draws no mark on the chosen one | `reader-chose-while-the-start-waited` | `seenOn` |
| lets a long word push the page sideways | `a-long-word-in-the-help-of-the-group` | `sideways` |
| lets a long word push the page sideways | `a-long-word-in-the-error` | `sideways` |
| lets a long word leave its place | `a-long-word-in-the-help-of-the-group` | `inPlace` |
| lets a long word leave its place | `a-long-word-in-the-error` | `inPlace` |
| cuts a long word off | `a-long-word-in-the-help-of-the-group` | `cutOff` |
| cuts a long word off | `a-long-word-in-the-error` | `cutOff` |
| draws a hidden option | `hidden-option-that-is-not-the-start` | `list` |
| reads the label of the group as markup | `markup-in-the-words-of-the-group-stays-words` | `name` `text` |
| reads the help of the group as markup | `markup-in-the-words-of-the-group-stays-words` | `text` |
| reads the error as markup | `markup-in-the-words-of-the-group-stays-words` | `text` |
| reads the words of a group of choices as markup | `markup-in-the-words-of-a-group-of-choices-stays-words` | `list` |
| says an error only the first time it comes | `error-comes-again` | `announced` |
| keeps requiring after required is taken away | `required-taken-away` | `submits` `invalid` `noText` `requiredTold` `requiredSeen` |
| stays disabled after the page allows again | `disabled-taken-away` | `value` `on` `seenOn` `sent` `events` |
| says that the reported check passes | `the-reported-check` | `readings` |
| says that the reported check fails with a choice | `the-reported-check` | `reportPasses` |
| draws a hidden option that is not the start | `hidden-option-that-is-not-the-start` | `list` |
| does not follow a changed own option | `own-option-changed-in-place` | `list` `helpUnder` `helpTold` |
| brings back the start after the reader has chosen | `reader-chose-while-the-start-waited` | `value` `on` `seenOn` |
| keeps the old stop when the page sets a value | `page-value-gone` | `focused` |
| keeps the old stop when the page sets a value | `tab-goes-to-the-one-the-page-set` | `focused` |
| lets a long help of the group push the page sideways | `a-long-word-in-the-help-of-the-group` | `sideways` |
| cuts a long error off | `a-long-word-in-the-error` | `cutOff` |
| sends the choice twice | `disabled-later` | `readings` |
| sends the choice twice | `chosen-and-sent` | `sent` |
| sends the choice twice | `own-content-written-anew` | `sent` |
| sends the choice twice | `own-content-written-anew-without-the-choice` | `sent` |
| sends the choice twice | `hidden-option-is-the-start` | `readings` |
| sends the choice twice | `start-with-the-options-set-first` | `sent` |
| sends the choice twice | `start-with-settings-in-one-turn` | `sent` |
| sends the choice twice | `reset-and-read-in-one-turn` | `readings` |
| sends the choice twice | `starts-at-the-value-attribute` | `sent` |
| sends the choice twice | `starts-at-the-selected-option` | `sent` |
| sends the choice twice | `empty-value-with-its-choice` | `sent` |
| sends the choice twice | `reset-goes-back-to-the-value` | `sent` |
| sends the choice twice | `value-set-by-the-page` | `sent` |
| sends the choice twice | `browser-puts-back` | `readings` |
| sends the choice twice | `value-set-through-the-form` | `sent` |
| sends the choice twice | `enter-sends-with-a-required-choice-on` | `sent` |
| sends the choice twice | `value-set-back-by-a-listener-of-the-page` | `sent` |
| sends the choice twice | `two-groups-with-two-names-in-one-form` | `sent` |
| sends the choice twice | `disabled-taken-away` | `sent` |
| sends the value under another name | `two-groups-with-one-name-in-two-forms` | `sent` |
| sends the choice twice | `two-groups-with-one-name-in-two-forms` | `sent` |
| sends nothing for a choice | `two-groups-with-one-name-in-two-forms` | `sent` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input,
and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`radioGroupSuite` from `@webeverything/conformance-vectors`. Presses, keys and what is seen need a real browser;
elsewhere report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| RG-1 | `label-names-the-group` `label-pressed` `label-hidden` `label-missing` `help-and-error-told` `error-comes-while-in-group` `error-taken-away` `required-not-wrong-at-start` `required-wrong-after-leaving` `required-wrong-after-sending` `required-filled-in` `required-words-in-german` `disabled-later` `read-only-warns` `chosen-and-sent` `words-change-while-in-group` `required-with-nothing-on-fails-the-check` `required-with-a-choice-passes-the-check` `reset-takes-the-choice-and-fails-the-check-again` `required-form-is-not-sent-until-chosen` `not-required-with-nothing-on-passes-the-check` `focus-goes-to-the-one-that-is-on` `focus-goes-to-the-first-that-is-not-off` `required-with-read-only-is-not-sent` `check-by-the-page-shows-nothing` `value-set-back-by-a-listener-of-the-page` `markup-in-the-words-of-the-group-stays-words` `error-comes-again` `required-taken-away` `disabled-taken-away` `the-reported-check` | what a warning says; the words for a missing choice in a language other than English, beyond not being the English ones; autofill; what the reader is shown by the method that reports a check: the platform's own |
| RG-2 | `own-content-written-anew` `own-content-written-anew-without-the-choice` `hidden-option-is-the-start` `own-options-with-a-group` `options-from-the-property` `property-wins-over-own-options` `own-options-stay-unseen-and-untold` `own-options-before-the-script` `help-of-an-own-option` `help-of-a-choice-of-the-property` `markup-in-a-label-stays-words` `markup-in-a-help-stays-words` `two-choices-with-one-value` `group-in-two-pieces` `own-option-added` `own-option-removed` `own-option-reworded` `markup-in-the-words-of-a-group-of-choices-stays-words` `hidden-option-that-is-not-the-start` `own-option-changed-in-place` | whether the second of two choices with one value is shown; an own option that is moved; `hidden` on a choice of `options` |
| RG-3 | `start-with-the-options-set-first` `start-with-settings-in-one-turn` `reset-and-read-in-one-turn` `nothing-on-at-the-start` `nothing-on-when-choices-come` `starts-at-the-value-attribute` `starts-at-the-selected-option` `starts-at-the-last-selected` `value-attribute-before-selected` `empty-value-with-its-choice` `empty-value-without-its-choice` `reset-goes-back-to-the-value` `reset-goes-back-to-the-selected-option` `reset-goes-back-to-nothing` | `required` with a choice whose value is an empty text: the platform's own check |
| RG-4 | `browser-puts-back` `value-set-through-the-form` `value-set-by-the-page` `value-that-no-choice-has` `value-before-choices-in-one-turn` `choices-before-value-in-one-turn` `start-waits-for-its-choice` `choices-come-and-none-fits` `wanted-value-comes-later` `reader-chose-meanwhile` `page-set-another-meanwhile` `same-value-with-new-words` `reader-choice-gone-to-the-start` `reader-choice-gone-to-nothing` `page-value-gone` `page-value-comes-back` `same-choices-touch-nothing` `one-of-three-changed` `choice-added-in-front` `reader-chose-while-the-start-waited` | setting `value` to nothing by script; the events of the browser when it puts a choice back |
| RG-5 | `tab-goes-to-the-one-that-is-on` `tab-goes-to-the-first-when-none-is-on` `tab-passes-a-first-choice-that-is-off` `shift-tab-goes-to-the-one-that-is-on` `tab-leaves` `tab-leaves-when-none-is-on` `shift-tab-leaves` `arrow-down-goes-on` `arrow-right-goes-on` `arrow-up-goes-back` `arrow-left-goes-back` `arrow-goes-over-the-last` `arrow-goes-over-the-first` `arrow-passes-a-choice-that-is-off` `arrow-back-passes-a-choice-that-is-off` `arrow-over-the-end-passes-a-choice-that-is-off` `arrow-from-none-chooses-the-next` `space-chooses` `space-on-the-one-that-is-on` `enter-sends-with-a-required-choice-on` `enter-sends-with-nothing-on-and-nothing-required` `enter-does-not-send-a-required-group-with-nothing-on` `tab-stops-when-a-hidden-option-is-the-start` `tab-goes-to-the-one-the-page-set` | `Shift` and `Tab` into a group with nothing on: the platform may enter at the last choice; the left and right arrows on a page written from right to left: the platform's own |
| RG-6 | `each-press-sends-input-and-change` `each-arrow-key-sends-input-and-change` `a-press-on-the-one-that-is-on-sends-none` `script-sends-no-events` | events of a choice that the browser fills in |
| RG-7 | `one-under-the-other` `pressed-beside-the-words` `pressed-on-the-help` `a-row-that-is-off-takes-no-press` `large-enough-to-press` `chosen-is-not-told-by-colour-alone` `two-groups-with-one-name-outside-a-form` `two-groups-keep-their-start-outside-a-form` `two-groups-with-one-name-in-two-forms` `two-groups-with-two-names-in-one-form` `two-groups-with-one-name-in-one-form` `arrows-stay-in-their-group` `each-group-has-its-own-stop` | what is chosen and sent for one name twice in one form: nothing is promised |
| Long words wrap | `a-long-word-in-a-choice` `a-long-word-in-a-help` `a-long-word-in-the-label` `a-long-word-in-the-help-of-the-group` `a-long-word-in-the-error` | a long word in the words of a group of choices |

Also not graded: PP-3 (the page's duty), colours and their contrast (PP-5) and dark pages: a person looks.
