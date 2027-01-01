# Text, number, date, time, select and slider fields and the large text box: how to grade an implementation

Suite: `input-family.vectors.ts`, rules IN-1 to IN-13, DT-1 to DT-6 and SE-1 to SE-7 of the Input Family page, and SL-1
to SL-7 of the Slider page, and TA-1 to TA-6 (the large text box) of the Input Family page. A case asks only for what a
reader or a page can observe. It never asks for class names or a markup shape.

## Words

The **field** is one text, number, date, time, or date and time field: the platform's own input and everything shown
and told with it. The
**input** is that platform input. The **words around the input** are all the words the field shows that are not what
the input holds: the label, the help, the error, the field's own words about what is allowed, the unit, the sign of
required. **Told** means given to assistive technology. **Less** and **more** are the two buttons of a number field.

A **select field** is a choice from a list. Its **control** is the platform's own list control for one choice; in a
step or a key that says input, a select field's control is meant. Its **list** is what the control offers. A **choice**
is one entry of the list: its **words** (the label), its value, whether it is **off** (can't be chosen), and the group
it stands in, if any. The page gives choices as its **own options** (written inside the field, as the platform's
options and option groups) or as the property `options`. A choice is **on** when the control holds it.

A **slider** is a field whose input is the platform's own range input. Its **thumb** is what the reader takes hold of,
its **line** is what the thumb runs along. Its **words for the value** are what the page gives to say what the number
means; in a step or a key that says input, the range input is meant.

A **text area** is the large text box: a field for several lines of text. Where a step or a key says input, the
platform's own control for several lines is meant. A **line** of its height is one line of the text in that control.

## Steps

- `render`: build one field and wait until it is drawn. `part` is `text-field`, `number-field`, `date-field`,
  `time-field`, `datetime-field`, `select-field`, `slider` or `text-area`. `attributes` are its settings; a setting with no value of its own is `true`. Set
  them before the field is connected. The field stands in a form, in a page that is in `en`, or in the language that
  `lang` names; on an `en-GB` page a time is written with a 24-hour clock and two digits for the hour.
  `zone` names the time zone that the machine is in; set it before the page starts. With `second`, a second field with
  that `part` and those `attributes` follows the first, in the same form, and the page puts both in one group that it
  names with the words of `group`. A later step with `field: 2` is for the second field, any other for the first.
- `focus`: move the keyboard focus to the input. `leave`: move the focus from the field to something else.
- In `render`, for a text field and a select field: `setsBack` is a text. The page listens for `input` on the field and,
  each time, inside that listener, sets `value` to it.
- `checkForm`: the page asks the form's own check without telling the reader, as a page does at each `input` of another
  field (web: `form.checkValidity()`).
- `pressLabel`: press the words of the label with a pointer.
- `type`: the reader types that text where the cursor is, one key at a time, in the input.
- `caret`: the reader puts the cursor after that many characters.
- `set`: the page sets `value` to that, a number for a number field and a slider and a text for any other. Where
  the step has `property` (`min`, `max` or `step`), the page sets that property of the slider to the number in
  `value` instead, and `value` of the slider is not set.
- `enter`: the reader puts a whole `value` into a date or time field as one act (such as picking it in the
  platform's own picker, or the driver's way of filling a field), which gives one `input` and then one `change`. A
  driver that can only type the parts one by one reports as incomplete a case that asks for `events`, or for what the
  field says before a `leave`. With `typed: true` the reader types every part of `value` one after the other, by keys,
  and the browser sends the events that it sends then. With `leaveOut`
  (`year`, `month`, `day`, `hour` or `minute`) the reader instead types every part of `value` but that one, by keys,
  and leaves that one empty, clearing it if it held something. Browsers differ in the order of the parts and the keys
  they take; a driver that cannot enter a whole or a half value as said here reports the case as incomplete, naming
  `enter`.
- `change`: the page changes those settings; `null` takes one away. Then wait until the field is drawn.
- `press`: press `less` or `more` with a pointer.
- `key`: press that key in the input, the one that has the focus. A key that reaches nothing that can take it does
  nothing.
- `scroll`: turn the scroll wheel over the input.
- `copy`: the reader selects all of the input and copies.
- `read`: note now, for `readings`, the keys named in `of`.

Select fields. After every step, and after `render`, the driver waits until the field is drawn and the page's turn has
ended, so that what a field does at the end of a turn is done.

- In `render`: `own` is the page's own options, in order, written inside the field before it is connected; choices
  that carry the same `group` and stand together are written as one option group with those words; `disabled` is an option
  that is off, `selected` one that the page marks as selected. `options` is the property `options`, set before the
  field is connected. With `optionsFirst: true` the page sets `options` first and then the settings of `attributes`,
  one after the other, all before the field is connected. An own option with `hidden` is written as an option that the
  platform does not offer (`<option hidden>`). Without either the field starts with no choices. `room: "narrow"`: the field stands in a place,
  in a window of the same width, that is much narrower than the longest words of the case need (320 CSS pixels, or the
  platform's small screen; a driver makes sure that the long words do not fit in it). `script: "not run"`: the page is
  drawn with the field and its own options, and the code that makes the field work has not run yet.
- `run`: that code runs. Then wait until the field is drawn.
- `choose`: the reader chooses, in the control, the choice with those `words`. A driver that cannot open the
  platform's list may set the control the way its test tool does, as long as the platform's `input` and `change`
  events come from the platform, or as the platform would send them: one of each when the choice changes, none when it
  is the one that is on. A choice that is off, or that the list does not offer, is still tried, and then does nothing.
  With `by: "keys"` the reader does it with the keyboard alone, from the control that has the focus, to a choice next
  to the one that is on. A driver that cannot do that reports the case as incomplete, naming `choose`.
- `setOptions`: the page sets the property `options`.
- `addOwn`: the page adds `choice` as an own option after the last one. `removeOwn`: it takes away the own option
  with those `words`. `rewordOwn`: it changes the words of that option to `to`. `turnOffOwn`: it turns the own option
  with those `words` off (web: sets `disabled` on it). `moveOwn`: it moves the own option with those `words`, the same
  element, so that `to` other own options stand before it. `turnOnOwn`: it turns the own option with those `words` on
  again (web: takes `disabled` off it).
- `rewriteOwn`: the page writes all of the field's content anew, at once, with `choices` as its own options, as in
  `render` (web: `innerHTML` or `replaceChildren` on the field).
- `browserPutsBack`: the reader has chosen the choice of `value` on an earlier visit of this page, went to another page
  and now comes back (Back): the page is drawn anew as by `render`, and the browser itself puts that choice back. A
  driver whose browser does not do this, or that keeps the whole page alive instead, reports the case as incomplete,
  naming `browserPutsBack`.
- `setThroughForm`: the page sets the value to `value` through the form's entry of the field's name, not through the
  field (web: `form.elements.fruit.value = 'b'`). **Web only.**
- `together`: the `steps` in it are done in one turn of the page, in order, without waiting between them. A `read`
  among them notes at that very moment.
- `reset`: the form is reset, as by its reset button.
- `mark`: the driver keeps hold of the elements that draw the choices now.

Sliders. After every step, and after `render`, the driver waits until the slider is drawn and the page's turn has
ended.

- In `render`: the settings are set on the slider in the order written, before it is connected. `valueText` is the
  property `valueText`, set before it is connected: `{ text }` is that text; `{ made: { before, add, after, noted } }`
  is a function that the page writes, which takes the value it is given, adds `add` to it with the language's own plus,
  and returns `before`, the sum and `after` joined; with `noted` it also appends the page's note, which is empty at
  first. It does no conversion of its own, so that a value given as a text shows. `{ broken }` is a function that the
  page writes and that the slider cannot use: with `throws` it throws an error, with `nothing` it returns nothing, with
  `number` it returns the number 7. `direction: "rtl"`: the page is
  written from right to left. `scheme: "dark"`: the page is dark. `room: "narrow"` is as for a select field.
- `setValueText`: the page sets the property `valueText` to that, in the forms of `render`; `null` takes the words
  away (the property is set to nothing). With `same: true` it sets the very same value once more, the same function
  object, not a new one that does the same.
- `setNote`: the page changes its note to `text`, without telling the slider.
- `take`: the reader presses down on the thumb with a pointer and holds it. `move`: still holding, the pointer goes in
  one move, with no point between, to where the thumb stands for the value `to`; `start` is the end of the line at
  the lowest value the slider allows now, `end` the other. `letGo`: the pointer lets go. A driver finds the place from
  what is drawn: the two ends of the thumb's way, and the share of it that the value has. It takes the values of the
  cases, which are allowed ones, and reports a case as incomplete, naming `move`, when it cannot put the thumb there.
- `secondFinger`: while the pointer of `take` still holds (here a finger on a touch screen), a second finger is put down
  elsewhere on the page, away from the slider, and lifted. A driver first tries the platform's own range input: where a
  limit that changes during a pull does not cut that pull off, a part need hold nothing back, and the driver reports the
  case as incomplete, naming `secondFinger`, as does a driver that cannot do the step.
- `together` and `reset` are as for a select field.

Text areas. After every step, and after `render`, the driver waits until the field is drawn and its height is settled.
A driver that cannot set up or do one of these as said reports the case as incomplete, naming the step or the setting.

- In `render`: `between` is text that the page writes between the field's opening and its end. `folds` is a number:
  the place of the field is as wide as makes the long line of the case (its value or its placeholder) take exactly that
  many lines on the screen, with the typeface the page starts with. A shorter line of a case takes one line.
  `room: "narrow"` is as for a select field. `place: "cell"`: the field stands in the first of the two cells of a table
  of one row that has the width of the page, with one short word in the second and no width set on either. `place: "row"`:
  the field stands beside one short word in a row that shares its width between the two, neither with a width of its own
  (web: a flex row).
- `type` in a text area: a line break in `text` is the Enter key.
- `key` in a text area: `Enter`, `Tab` or `PageDown`, pressed in the input that has the focus.
- `set` in a text area: the text is given as it is, with its `\r` and `\n`.
- `paste`: the reader pastes that `text`, with its `\r` and `\n`, where the cursor is, from the clipboard.
- `width`: the page makes the place of the field wider or narrower, so that the long line now takes `folds` lines.
- `typefaceArrives`: a typeface that the page asked for, and that was not there when the field was drawn, is there
  now; with it the long line takes `folds` lines at the same width.
- `stretch`: the reader takes hold of the platform's handle on the control and pulls until it shows `lines` lines; with
  `wider: true` the pointer also goes well to the right. Then the reader lets go.
- `call`: the page calls that `method` (`focus` or `select`) on the field itself, not on anything inside it.
- `setCaret`: the page puts the cursor after `at` characters, through the field itself, with nothing selected. With
  `to`, it selects instead what stands after `at` and up to `to` characters.
- `empty`: the reader takes out everything typed in a date or time field, every part by keys, so that the field is
  empty. A driver that cannot do that reports the case as incomplete, naming `empty`.
- `call` with the `method` `checkValidity` or `reportValidity`: the page calls that method on the field itself, not
  on anything inside it.

A step that the platform does not allow, such as typing into a disabled field, is still tried, and then does nothing.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built field, never
taken from `expect`. Prove the driver first: for each key, one sample that breaks that key MUST fail. For the keys that
hold entries to look for (`text`, `noText`, `seenBelow`, `descriptionHas`, `notSaid`, `toldHas`, `stillThere`), the driver returns,
in the expected order, the entries for which the key holds.

| Key | The driver returns |
|---|---|
| `sent` | the names and values that the form would send now, as one name to one value. A line break in a value is returned as `\n`, however the platform spells it, and a time in the short way, as for `value` |
| `inputType` | the type that the input has, as the platform reports it |
| `valid` | what the validity that the field passes on says of the whole value: valid or not |
| `checkPasses` | what the field's method that checks without telling the reader returns |
| `name` | the accessible name of the input; empty: none |
| `labelSeen` | whether the words of a label are seen |
| `focused` | what has the focus: `field` for the input, `less`, `more`, or `null` for nothing in the field |
| `warned` | whether the developer has been given a warning about this field since it was built |
| `warnings` | how many warnings the developer has been given about this field since it was built, each one counted, also when the words are the same |
| `text` | the entries that the words around the input contain, as seen |
| `noText` | the entries that the words around the input do not contain |
| `seenBelow` | the entries that are seen under the input |
| `descriptionHas` | the entries that the accessible description of the input contains |
| `notSaid` | the entries that assistive technology gets nowhere from the field: not as text, name or description |
| `toldHas` | the entries that the accessible name or the accessible description of the input contains |
| `invalid` | whether the field is told to be wrong |
| `announced` | each time words are said on their own, without the reader moving, from the start of the case: those `words` (an error's, or any other) and the `politeness` (`polite` or `assertive`). What assistive technology says of a focused slider as its value is not said on its own. A change inside a part of the page that says its changes (a live region, also one that the platform makes of an element by its role) counts |
| `requiredTold` | whether assistive technology is told that the input is required |
| `requiredSeen` | whether a word or a sign that says required is seen; a driver returns `true` for a sign that is not the word |
| `value` | what the page reads as `value`; `null`: nothing; an empty text: an empty date or time field. A time that is spelt another way (`07:40:00` for `07:40`) is returned in the short way, when both mean the same time |
| `events` | the `input` and `change` events that reached the page, in order, from the start of the case, each one listed, also when the same name comes twice; typing gives one `input` for each key |
| `typed` | the text in the input; for a date or time input, the input's own value, which is empty unless it shows a whole day or time; a time in the short way, as for `value` |
| `caret` | how many characters stand before the cursor |
| `onInput` | the settings that the case's steps give and the field does not know, as they stand on the input; on a text area also `placeholder`, which the field knows and the input has as it was given; one that is not on it is left out |
| `copied` | what the reader got by copying |
| `focusSeen` | whether the focus is seen on the input that has it |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |
| `namedWithLabel` | which of the buttons have the field's label in their accessible name |
| `namesDiffer` | whether the two buttons have different accessible names |
| `buttons` | which of `less` and `more` the field has |
| `textInOrder` | the entries that the words around the input contain, each after the end of the one before it |
| `values` | what the page reads as `value` of each field, in their order |
| `wrongFields` | the places (1, 2) of the fields that are told to be wrong |
| `limits` | for each field in order, the `min` and the `max` that its input has; `null`: none |
| `numberProperties` | for a slider, what the page reads from its properties `min`, `max` and `step`, under those names, each as the kind of value it is given (a number, a text or `null`); where the case also asks `value`, `limits` or `thumbAt`, none of them is worked out from these: `value` stays what the page reads as `value`, and `limits` and `thumbAt` are read from what is drawn |
| `answers` | for each `call` of `checkValidity` or `reportValidity`, in order, what it returned: `true` or `false`; `null`: the field has no such method or it returned neither |
| `invalidEvents` | how many `invalid` events the page has heard on the field, or on anything inside it, since the start of the case. **Web only** |
| `group` | the `name`, which is the accessible name of the group that holds the inputs, and `inputs`, the accessible names of the inputs inside that group, in order; `null`: the page made no group |
| `native` | whether the thing that has the name, takes the focus and sends the value is the platform's own list control for one choice, not one drawn by the field; for a slider, the platform's own range input |
| `shown` | the words that the closed control shows as its content, whole even where they are cut off on the screen; an empty text: none |
| `list` | what the control's list offers, as drawn, in order: for a choice its words as `label`, its `value`, and `off` (`true`) when it can't be chosen; for a group its words as `group` and its entries as `choices`. An entry that holds the words of the placeholder and can't be chosen is left out |
| `stray` | the words of the page's own options that are seen, or given to assistive technology, anywhere else than in the control and its list; a choice that is only in the list once counts as there |
| `ownKept` | the words of the page's own options that still stand, as options, where the page put them |
| `stillThere` | the words of the choices that the list offers now and that are drawn by the very same element as at the last `mark`, not by a new one and not by one that drew another choice |
| `sideways` | whether the page can be scrolled sideways |
| `inPlace` | whether the left and right edges of the control are within those of the place that the page gives the field |

| `told` | the words that assistive technology is given for the slider's value, as the platform's accessibility tree holds them: the value text when there is one, else the number. Read from the tree, not from what the part says of itself |
| `shownValue` | the words seen beside the label that say what the value is: not the label, the help or the error; an empty text: none. Whole, also where the screen cuts them off |
| `heard` | for each `input` that reached the page, in order, what the page read at that very moment, inside its listener: `value`, `told` and `shown`, as `value`, `told` and `shownValue` say. A page can't read the platform's accessibility tree, so `told` is read here from what the tree is made of (web: `aria-valuetext` of the input, else its value) |
| `thumbAt` | where the middle of the thumb stands on its way, from the left end (0) to the right end (1), measured on what is drawn and rounded to one decimal |
| `target` | whether a press anywhere in an area of 24 by 24 CSS pixels around the middle of the thumb (or the platform's own unit) takes the thumb |
| `standsOut` | which of `line` and `thumb`, in this order, have at least 3 to 1 contrast against what is behind them, measured on what is drawn |
| `lines` | how many whole lines of text the input has room for, measured on what is drawn: its height inside its padding and border, divided by the height of one of its lines, rounded to the nearest whole number |
| `scrollsInside` | whether the text is taller than the room the input has and the reader can scroll inside the input to the rest of it, measured on what is drawn |
| `scrolled` | whether the text in the input has moved up from where it stood when the field was first drawn, measured on what is drawn |
| `submits` | how many times the form has been sent since the field was built. The form has a button that sends it; the driver counts each sending and keeps the page where it is |
| `selected` | the text that is selected in the input; an empty text: nothing |
| `pageSelection` | the two numbers that the page reads from the field itself as the start and the end of the selection, counted in characters of `value`; with nothing selected both are the place of the cursor. Web: `selectionStart` and `selectionEnd` |
| `fieldSideways` | whether what is inside the input can be scrolled sideways, measured on what is drawn |
| `widthChanged` | whether the input is now wider or narrower than when the field was first drawn, measured on what is drawn |
| `asWideAsText` | whether the input, both as first drawn and now, is at least as wide as the input of a text field with the same label and name that stands in the same place on a page just like this one (the driver builds that page too); widths measured on what is drawn and rounded to whole units of the screen |
| `formChecks` | for each `checkForm` step in order, whether the form's check passed |
| `touched` | the values of the choices that were touched in what the control's list offers since the last `mark`, sorted, each once: a choice that was taken out, put in, written again, or changed in its words or in whether it is off. The driver keeps hold of what draws the choices and watches it for changes (web: the identity of each option and a mutation observer on the control); it does not ask the field. A choice that was taken out and put back counts |
| `wordsOfItsOwn` | whether there are words that are seen under the input and are also in its accessible description, and that are none of the words the page gave (label, help, error, placeholder, choices) and not the sign of required. Which words, and in which language, is not asked here |
| `ownWordsSeen` | whether words that are seen under the input are none of the words the page gave (the same list) and not the sign of required. Asked of what is seen alone, whatever the accessible description holds |
| `ownWordsTold` | whether the input's accessible description holds words that are none of the words the page gave (the same list) and not the sign of required. Asked of the description alone, whatever is seen. The unit of a number field is a word the page gave |

Inside `readings`: a key of the table as said there; `badInput` is what the validity that the field passes on says of
an entry that is no number, or no whole day or time; `atEnd` is which of `less` and `more` say that they can do
nothing now.

In the date and time cases the words that a field writes of its own are read in the page's language: a month is
written as a word (`March`; `März` on a `de` page, `มีนาคม` on a `th` page), and on an `en` page the words for a half-entered field contain
`complete`, as in "not complete", and not `missing`. The words for a value between two steps contain the step as a
number: in days for a date, in minutes for a time and a date and time.

`focusSeen`, `seenBelow`, `labelSeen`, `scroll`, `told`, `shownValue`, `thumbAt`, `target`, `standsOut`, `take`,
`move` and `letGo` need a real browser or a screen. **Web only:** `inputType`,
`valid`, `checkPasses`, `onInput`, `badInput`, `limits`. On another platform a driver maps them to what that platform has. A case
with a key that a driver cannot read is reported as incomplete, with the name of each such key, and never as passed. A
platform may itself tell that an empty required field is wrong; a driver reports what it reads.

`lines`, `scrollsInside`, `scrolled`, `selected`, `fieldSideways`, `widthChanged`, `asWideAsText`, `stretch`, `folds` and
`typefaceArrives` need a real browser or a screen. **Web only:** `pageSelection` and the `inputType` of a text area, which
is `textarea`.

## Where the slider's expectations come from

- The value: HTML, "Range state (type=range)": the start in the middle, a value kept within the limits and on a step
  counted from `min`, and at equal distance from two steps the higher one.
- Right to left: HTML, rendering, "The input element as a range control": the lowest value is on the inline-start side,
  which is the right on a page written from right to left. ArrowUp makes more and ArrowDown less there too. Which of
  ArrowLeft and ArrowRight makes more is not graded: browsers differ (read on 2026-12-30: Chromium's range input turns
  the two around on such a page, WebKit's does not).

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail every key of a line in the case of that line, and
MUST pass every case for which it has no line. The case names are short for `input-family/field/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| sends the value under another name | `form-sends-under-name` | `sent` |
| reads every type as text | `checks-are-the-inputs` | `inputType` |
| says an invalid input is valid | `checks-are-the-inputs` | `valid` |
| says that the check passes | `checks-are-the-inputs` | `checkPasses` |
| keeps an unknown type word | `unknown-type-is-text` | `inputType` |
| gives the field no name | `label-seen-and-pressed` | `name` |
| does nothing when the label is pressed | `label-seen-and-pressed` | `focused` |
| hides every label | `label-seen-and-pressed` | `labelSeen` |
| shows a label that is to be hidden | `label-hidden` | `labelSeen` |
| names a hidden label to nobody | `label-hidden` | `name` |
| does not warn about a missing label | `label-missing` | `warned` |
| takes the placeholder as the label | `placeholder-is-no-label` | `warned` `labelSeen` |
| names the field after its placeholder | `placeholder-beside-a-label` | `name` |
| does not show the help under the field | `help-and-error-told` | `seenBelow` |
| drops the help while an error is shown | `help-and-error-told` | `text` `seenBelow` `descriptionHas` |
| does not describe the field with the error | `help-and-error-told` | `descriptionHas` |
| does not tell that the field is wrong | `help-and-error-told` | `invalid` |
| says an error that comes twice | `error-comes-while-in-field` | `announced` |
| says an error that comes as an alert | `error-comes-while-in-field` | `announced` |
| keeps the words of an error taken away | `error-taken-away` | `noText` `notSaid` |
| keeps telling that the field is wrong | `error-taken-away` | `invalid` |
| does not tell that it is required | `required-not-wrong-at-start` | `requiredTold` |
| shows no sign of required | `required-not-wrong-at-start` | `requiredSeen` |
| calls an empty required field wrong at once | `required-not-wrong-at-start` | `invalid` |
| sends events when the page sets the value | `value-set-by-the-page` | `events` |
| does not show the value the page sets | `value-set-by-the-page` | `value` `typed` |
| does not show the value the page sets | `steps-start-at-the-value-attribute` | `readings` |
| sends no change event | `typing-sends-events` | `events` |
| sends change twice | `typing-sends-events` | `events` |
| builds the input anew when words change | `words-change-while-typing` | `typed` `caret` |
| moves the cursor to the end when words change | `words-change-while-typing` | `caret` |
| drops the focus when words change | `words-change-while-typing` | `focused` |
| drops the attributes it does not know | `other-attributes-reach-the-input` | `onInput` |
| lets a read-only field be typed in | `read-only-sent-and-copied` | `typed` `sent` `copied` |
| does not send a read-only field | `read-only-sent-and-copied` | `sent` |
| makes read-only text impossible to copy | `read-only-sent-and-copied` | `copied` |
| sends a disabled field | `disabled-not-sent` | `sent` |
| lets a disabled field take the focus | `disabled-not-sent` | `focused` |
| draws no focus mark | `focus-is-seen` | `focusSeen` |
| reads an empty field as 0 | `empty-and-no-number` | `readings` |
| does not pass on badInput | `empty-and-no-number` | `readings` |
| calls an empty number field wrong | `empty-and-no-number` | `readings` |
| does not call no number wrong | `empty-and-no-number` | `readings` |
| cuts a large number to max | `number-too-large` | `typed` `value` `invalid` `text` `descriptionHas` |
| raises a small number to min | `number-too-small` | `typed` `value` `invalid` `text` `descriptionHas` |
| rounds a number to the step | `number-between-two-steps` | `typed` `value` `invalid` `text` `descriptionHas` |
| rounds a number to the step | `steps-start-at-0-without-min-and-value` | `readings` |
| leaves out the next step from between two | `steps-start-at-the-value-attribute` | `readings` |
| leaves out the next step from between two | `min-starts-the-steps-before-the-value` | `readings` |
| leaves out the next step from between two | `less-goes-to-the-step-below` | `readings` `events` |
| leaves out the next step from between two | `steps-start-at-0-without-min-and-value` | `readings` |
| does not call a number between two steps wrong | `number-between-two-steps` | `invalid` |
| does not call a number between two steps wrong | `steps-start-at-the-value-attribute` | `readings` |
| does not call a number between two steps wrong | `min-starts-the-steps-before-the-value` | `readings` |
| does not call a number between two steps wrong | `steps-start-at-0-without-min-and-value` | `readings` |
| does not say what is allowed above max | `number-too-large` | `text` `descriptionHas` |
| does not say what is allowed below min | `number-too-small` | `text` `descriptionHas` |
| does not say what is allowed between steps | `number-between-two-steps` | `text` `descriptionHas` |
| puts its own words over the error of the page | `page-error-wins` | `text` `noText` `descriptionHas` |
| names the buttons without the label | `less-and-more` | `namedWithLabel` |
| names both buttons alike | `less-and-more` | `namesDiffer` |
| counts the steps from 0 | `less-and-more` | `readings` `value` |
| counts the steps from 0 | `steps-start-at-the-value-attribute` | `readings` |
| sends no events from the buttons | `less-and-more` | `events` |
| sends no events from the buttons | `less-goes-to-the-step-below` | `events` |
| adds decimals without rounding | `decimals-of-the-step` | `value` `typed` |
| steps past the ends | `stops-at-the-ends` | `readings` `events` |
| does not say that a button is at its end | `stops-at-the-ends` | `readings` |
| does not take the arrow keys | `arrow-keys-step` | `value` `events` |
| keeps the buttons with no-steps | `no-steps` | `buttons` |
| changes the number on scroll | `scrolling-changes-nothing` | `value` `events` |
| does not show the unit | `unit-beside-the-number` | `text` |
| does not tell the unit | `unit-beside-the-number` | `toldHas` |
| sends the unit with the value | `unit-beside-the-number` | `sent` |
| starts the steps at the value attribute before min | `min-starts-the-steps-before-the-value` | `readings` |
| starts the steps at the value attribute before min | `less-goes-to-the-step-below` | `readings` `value` `events` |
| counts the steps from the number in the field | `steps-start-at-the-value-attribute` | `readings` |
| counts the steps from the number in the field | `steps-start-at-0-without-min-and-value` | `readings` |
| sends the value under another name | `date-entered-and-sent` | `sent` |
| sends the value under another name | `time-entered-and-sent` | `sent` |
| sends the value under another name | `datetime-entered-and-sent` | `sent` |
| sends the value under another name | `date-read-only-later` | `sent` |
| sends the value under another name | `date-east-of-utc` | `sent` |
| sends the value under another name | `date-west-of-utc` | `sent` |
| sends the value under another name | `datetime-east-of-utc` | `sent` |
| sends the value under another name | `datetime-hour-the-clocks-leave-out` | `sent` |
| reads every type as text | `date-label-seen-and-pressed` | `inputType` |
| reads every type as text | `time-label-seen-and-pressed` | `inputType` |
| reads every type as text | `datetime-label-seen-and-pressed` | `inputType` |
| reads every type as text | `date-type-from-the-page` | `readings` `inputType` |
| reads every type as text | `time-type-from-the-page` | `readings` `inputType` |
| reads every type as text | `datetime-type-from-the-page` | `readings` `inputType` |
| says an invalid input is valid | `date-before-min` | `valid` |
| says that the check passes | `date-before-min` | `checkPasses` |
| keeps an unknown type word | `time-type-from-the-page` | `readings` |
| keeps an unknown type word | `datetime-type-from-the-page` | `inputType` |
| gives the field no name | `date-label-seen-and-pressed` | `name` |
| gives the field no name | `time-label-seen-and-pressed` | `name` |
| gives the field no name | `datetime-label-seen-and-pressed` | `name` |
| gives the field no name | `date-words-change-while-in-field` | `readings` |
| gives the field no name | `date-aria-label-names` | `name` |
| gives the field no name | `span-two-named-fields` | `group` |
| gives the field no name | `date-markup-stays-words` | `name` |
| does nothing when the label is pressed | `date-label-seen-and-pressed` | `focused` |
| does nothing when the label is pressed | `time-label-seen-and-pressed` | `focused` |
| does nothing when the label is pressed | `datetime-label-seen-and-pressed` | `focused` |
| hides every label | `date-label-seen-and-pressed` | `labelSeen` |
| hides every label | `time-label-seen-and-pressed` | `labelSeen` |
| hides every label | `datetime-label-seen-and-pressed` | `labelSeen` |
| hides every label | `date-markup-stays-words` | `text` |
| shows a label that is to be hidden | `date-label-hidden` | `labelSeen` |
| names a hidden label to nobody | `date-label-hidden` | `name` |
| does not warn about a missing label | `date-label-missing` | `warned` |
| does not warn about a missing label | `date-aria-label-names` | `warned` |
| does not show the help under the field | `date-help-and-error-told` | `seenBelow` |
| drops the help while an error is shown | `date-help-and-error-told` | `text` `seenBelow` `descriptionHas` |
| drops the help while an error is shown | `date-markup-stays-words` | `text` `descriptionHas` |
| does not describe the field with the error | `date-help-and-error-told` | `descriptionHas` |
| does not describe the field with the error | `date-markup-stays-words` | `descriptionHas` |
| does not tell that the field is wrong | `date-help-and-error-told` | `invalid` |
| does not tell that the field is wrong | `date-error-taken-away` | `readings` |
| says an error that comes twice | `date-error-comes-while-in-field` | `announced` |
| says an error that comes as an alert | `date-error-comes-while-in-field` | `announced` |
| keeps the words of an error taken away | `date-error-taken-away` | `noText` `notSaid` |
| keeps telling that the field is wrong | `date-error-taken-away` | `invalid` |
| does not tell that it is required | `date-required-not-wrong-at-start` | `requiredTold` |
| shows no sign of required | `date-required-not-wrong-at-start` | `requiredSeen` |
| calls an empty required field wrong at once | `date-required-not-wrong-at-start` | `invalid` |
| calls an empty required field wrong at once | `date-half-entered-required` | `readings` |
| sends events when the page sets the value | `date-set-by-the-page` | `events` |
| sends events when the page sets the value | `time-set-by-the-page` | `events` |
| sends events when the page sets the value | `datetime-set-by-the-page` | `events` |
| does not show the value the page sets | `date-set-by-the-page` | `value` `typed` `sent` |
| does not show the value the page sets | `time-set-by-the-page` | `value` `typed` `sent` |
| does not show the value the page sets | `datetime-set-by-the-page` | `value` `typed` `sent` |
| does not show the value the page sets | `date-no-day-as-property` | `readings` `warned` |
| does not show the value the page sets | `time-no-time-as-property` | `readings` `warned` |
| does not show the value the page sets | `datetime-no-moment-as-property` | `readings` `warned` |
| does not show the value the page sets | `date-emptied-by-the-page` | `readings` |
| sends no change event | `date-entered-and-sent` | `events` |
| sends no change event | `time-entered-and-sent` | `events` |
| sends no change event | `datetime-entered-and-sent` | `events` |
| sends change twice | `date-entered-and-sent` | `events` |
| sends change twice | `time-entered-and-sent` | `events` |
| sends change twice | `datetime-entered-and-sent` | `events` |
| builds the input anew when words change | `date-disabled-later` | `value` |
| builds the input anew when words change | `date-read-only-later` | `value` `sent` |
| builds the input anew when words change | `date-words-change-while-in-field` | `readings` |
| builds the input anew when words change | `date-limit-changed-by-the-page` | `value` `invalid` `text` `descriptionHas` |
| builds the input anew when words change | `span-from-later-than-to` | `readings` `values` |
| drops the focus when words change | `date-words-change-while-in-field` | `readings` |
| drops the attributes it does not know | `date-other-attributes-reach-the-input` | `onInput` |
| lets a read-only field be typed in | `date-read-only-later` | `value` `sent` |
| does not send a read-only field | `date-read-only-later` | `sent` |
| sends a disabled field | `date-disabled-later` | `sent` |
| lets a disabled field take the focus | `date-disabled-later` | `focused` |
| draws no focus mark | `date-label-seen-and-pressed` | `focusSeen` |
| draws no focus mark | `time-label-seen-and-pressed` | `focusSeen` |
| draws no focus mark | `datetime-label-seen-and-pressed` | `focusSeen` |
| reads an empty field as 0 | `date-words-change-while-in-field` | `readings` |
| reads an empty field as 0 | `date-no-day-as-attribute` | `value` |
| reads an empty field as 0 | `date-no-day-as-property` | `value` |
| reads an empty field as 0 | `time-no-time-as-property` | `value` |
| reads an empty field as 0 | `datetime-no-moment-as-property` | `value` |
| reads an empty field as 0 | `date-emptied-by-the-page` | `value` |
| reads an empty field as 0 | `date-half-entered` | `readings` |
| reads an empty field as 0 | `date-half-entered-required` | `readings` |
| does not pass on badInput | `date-words-change-while-in-field` | `readings` |
| does not pass on badInput | `date-half-entered` | `readings` |
| does not pass on badInput | `date-half-entered-required` | `readings` |
| does not call no number wrong | `date-half-entered` | `readings` |
| does not call no number wrong | `date-half-entered-required` | `readings` |
| cuts a large number to max | `date-after-max` | `value` `typed` `invalid` `text` `descriptionHas` |
| cuts a large number to max | `time-outside-a-night` | `value` `typed` `invalid` `textInOrder` `descriptionHas` |
| raises a small number to min | `date-before-min` | `value` `typed` `invalid` `valid` `checkPasses` `text` `descriptionHas` |
| raises a small number to min | `datetime-before-min` | `value` `invalid` `text` `descriptionHas` |
| raises a small number to min | `time-outside-a-night` | `value` `typed` `invalid` `textInOrder` `descriptionHas` |
| rounds a number to the step | `time-between-two-steps` | `value` `typed` `invalid` `text` `descriptionHas` |
| does not call a number between two steps wrong | `time-between-two-steps` | `invalid` |
| does not say what is allowed above max | `date-after-max` | `text` `descriptionHas` |
| does not say what is allowed below min | `date-before-min` | `text` `descriptionHas` |
| does not say what is allowed below min | `date-limit-in-german` | `text` `descriptionHas` |
| does not say what is allowed below min | `datetime-before-min` | `text` `descriptionHas` |
| does not say what is allowed below min | `date-limit-changed-by-the-page` | `text` `descriptionHas` |
| does not say what is allowed between steps | `time-between-two-steps` | `text` `descriptionHas` |
| puts its own words over the error of the page | `date-page-error-wins` | `text` `noText` `descriptionHas` |
| takes the type the page gives | `date-type-from-the-page` | `readings` `inputType` |
| takes the type the page gives | `time-type-from-the-page` | `readings` `inputType` |
| takes the type the page gives | `datetime-type-from-the-page` | `readings` `inputType` |
| does not pass aria-label to the input | `date-aria-label-names` | `name` |
| does not warn when only aria-label names the field | `date-aria-label-names` | `warned` |
| loses a half-entered value when words change | `date-words-change-while-in-field` | `readings` |
| keeps a text that is no day or time | `date-no-day-as-attribute` | `value` `typed` |
| keeps a text that is no day or time | `date-no-day-as-property` | `value` `typed` |
| keeps a text that is no day or time | `time-no-time-as-property` | `value` `typed` |
| keeps a text that is no day or time | `datetime-no-moment-as-property` | `value` `typed` |
| does not warn about a text that is no day or time | `date-no-day-as-attribute` | `warned` |
| does not warn about a text that is no day or time | `date-no-day-as-property` | `warned` |
| does not warn about a text that is no day or time | `time-no-time-as-property` | `warned` |
| does not warn about a text that is no day or time | `datetime-no-moment-as-property` | `warned` |
| warns when the page empties the field | `date-emptied-by-the-page` | `warned` |
| reads a day as it is written on the screen | `date-entered-and-sent` | `value` |
| reads a day as it is written on the screen | `datetime-entered-and-sent` | `value` |
| reads a day as it is written on the screen | `date-disabled-later` | `value` |
| reads a day as it is written on the screen | `date-read-only-later` | `readings` `value` |
| reads a day as it is written on the screen | `date-words-change-while-in-field` | `readings` |
| reads a day as it is written on the screen | `date-set-by-the-page` | `value` |
| reads a day as it is written on the screen | `datetime-set-by-the-page` | `value` |
| reads a day as it is written on the screen | `date-no-day-as-property` | `readings` |
| reads a day as it is written on the screen | `datetime-no-moment-as-property` | `readings` |
| reads a day as it is written on the screen | `date-emptied-by-the-page` | `readings` |
| reads a day as it is written on the screen | `date-east-of-utc` | `readings` `value` |
| reads a day as it is written on the screen | `date-west-of-utc` | `readings` `value` |
| reads a day as it is written on the screen | `datetime-east-of-utc` | `readings` `value` |
| reads a day as it is written on the screen | `datetime-hour-the-clocks-leave-out` | `readings` `value` |
| reads a day as it is written on the screen | `date-before-min` | `value` |
| reads a day as it is written on the screen | `date-after-max` | `value` |
| reads a day as it is written on the screen | `date-on-the-limits` | `readings` |
| reads a day as it is written on the screen | `datetime-before-min` | `value` |
| reads a day as it is written on the screen | `date-limit-changed-by-the-page` | `readings` `value` |
| reads a day as it is written on the screen | `span-no-limit-of-its-own` | `values` |
| reads a day as it is written on the screen | `span-from-later-than-to` | `readings` `values` |
| reads a day as it is written on the screen | `span-one-limit-set` | `values` |
| calls a half-entered field missing | `date-half-entered` | `text` `descriptionHas` `noText` |
| calls a half-entered field missing | `date-half-entered-required` | `text` `descriptionHas` `noText` |
| says nothing about a half-entered field | `date-half-entered` | `text` `descriptionHas` |
| says nothing about a half-entered field | `date-half-entered-required` | `text` `descriptionHas` |
| moves a day to UTC | `date-east-of-utc` | `readings` `value` `sent` |
| moves a day to UTC | `datetime-east-of-utc` | `readings` `value` `sent` |
| reads a day as midnight in UTC | `date-west-of-utc` | `readings` `value` `sent` |
| reads a day as midnight in UTC | `datetime-hour-the-clocks-leave-out` | `readings` `value` `sent` |
| moves an hour that the clocks leave out | `datetime-hour-the-clocks-leave-out` | `readings` `value` `sent` |
| sends the value with a zone | `date-entered-and-sent` | `sent` |
| sends the value with a zone | `time-entered-and-sent` | `sent` |
| sends the value with a zone | `datetime-entered-and-sent` | `sent` |
| sends the value with a zone | `date-disabled-later` | `readings` |
| sends the value with a zone | `date-read-only-later` | `sent` |
| sends the value with a zone | `date-set-by-the-page` | `sent` |
| sends the value with a zone | `time-set-by-the-page` | `sent` |
| sends the value with a zone | `datetime-set-by-the-page` | `sent` |
| sends the value with a zone | `date-east-of-utc` | `readings` `sent` |
| sends the value with a zone | `date-west-of-utc` | `readings` `sent` |
| sends the value with a zone | `datetime-east-of-utc` | `readings` `sent` |
| sends the value with a zone | `datetime-hour-the-clocks-leave-out` | `readings` `sent` |
| writes the month as a number | `date-before-min` | `text` `descriptionHas` |
| writes the month as a number | `date-after-max` | `text` `descriptionHas` |
| writes the month as a number | `date-limit-in-german` | `text` `descriptionHas` |
| writes the month as a number | `datetime-before-min` | `text` `descriptionHas` |
| writes the month as a number | `date-limit-changed-by-the-page` | `text` `descriptionHas` |
| writes the day in English on every page | `date-limit-in-german` | `text` `descriptionHas` |
| calls a value on a limit wrong | `date-on-the-limits` | `readings` `valid` |
| does not let a span go over midnight | `time-late-in-a-night` | `invalid` |
| does not let a span go over midnight | `time-early-in-a-night` | `invalid` |
| takes only the late part of a night | `time-early-in-a-night` | `invalid` |
| takes only the early part of a night | `time-late-in-a-night` | `invalid` |
| calls every time right in a span over midnight | `time-outside-a-night` | `invalid` `textInOrder` `descriptionHas` |
| names the ends of a night the other way round | `time-outside-a-night` | `textInOrder` |
| does not take a limit that the page changes | `date-limit-changed-by-the-page` | `invalid` `text` `descriptionHas` |
| does not take a limit that the page changes | `span-from-later-than-to` | `readings` `wrongFields` |
| stays wrong once it was wrong | `steps-start-at-the-value-attribute` | `readings` |
| stays wrong once it was wrong | `min-starts-the-steps-before-the-value` | `readings` |
| stays wrong once it was wrong | `steps-start-at-0-without-min-and-value` | `readings` |
| stays wrong once it was wrong | `date-error-taken-away` | `invalid` |
| stays wrong once it was wrong | `span-from-later-than-to` | `wrongFields` |
| takes the fields out of their group | `span-two-named-fields` | `group` |
| sets the limits of the other field itself | `span-no-limit-of-its-own` | `wrongFields` `limits` |
| sets the limits of the other field itself | `span-one-limit-set` | `wrongFields` `limits` |
| tells only the first field of a span wrong | `span-from-later-than-to` | `readings` |
| tells only the second field of a span wrong | `span-from-later-than-to` | `readings` |
| tells only the second field of a span wrong | `span-one-limit-set` | `wrongFields` |
| reads the label as markup | `date-markup-stays-words` | `name` `text` |
| reads the help as markup | `date-markup-stays-words` | `text` `descriptionHas` |
| reads the error as markup | `date-markup-stays-words` | `text` `descriptionHas` |
| sends the value under another name | `select-chosen-and-sent` | `sent` |
| sends the value under another name | `select-reset-goes-back-to-the-start` | `sent` |
| says an invalid input is valid | `select-required-wrong-after-leaving` | `valid` |
| says that the check passes | `select-required-wrong-after-leaving` | `checkPasses` |
| gives the field no name | `select-label-seen-and-pressed` | `name` |
| gives the field no name | `select-words-change-while-in-field` | `name` |
| gives the field no name | `select-long-label-in-a-narrow-place` | `name` |
| does nothing when the label is pressed | `select-label-seen-and-pressed` | `focused` |
| hides every label | `select-label-seen-and-pressed` | `labelSeen` |
| does not warn about a missing label | `select-label-missing` | `warned` |
| does not show the help under the field | `select-help-and-error-told` | `seenBelow` |
| drops the help while an error is shown | `select-help-and-error-told` | `text` `seenBelow` `descriptionHas` |
| does not describe the field with the error | `select-help-and-error-told` | `descriptionHas` |
| does not tell that the field is wrong | `select-help-and-error-told` | `invalid` |
| does not tell that the field is wrong | `select-error-comes-and-goes` | `readings` |
| says an error that comes twice | `select-error-comes-and-goes` | `readings` |
| says an error that comes as an alert | `select-error-comes-and-goes` | `readings` |
| keeps the words of an error taken away | `select-error-comes-and-goes` | `noText` `notSaid` |
| keeps telling that the field is wrong | `select-error-comes-and-goes` | `invalid` |
| does not tell that it is required | `select-required-not-wrong-at-start` | `requiredTold` |
| shows no sign of required | `select-required-not-wrong-at-start` | `requiredSeen` |
| calls an empty required field wrong at once | `select-required-not-wrong-at-start` | `invalid` |
| calls an empty required field wrong at once | `select-required-wrong-after-leaving` | `readings` |
| sends events when the page sets the value | `select-value-set-by-the-page` | `events` |
| sends events when the page sets the value | `select-wanted-value-comes-later` | `events` |
| sends events when the page sets the value | `select-page-value-gone` | `events` |
| sends events when the page sets the value | `select-page-value-comes-back` | `events` |
| sends events when the page sets the value | `select-script-sends-no-events` | `events` |
| does not show the value the page sets | `select-value-set-by-the-page` | `value` `shown` `sent` |
| does not show the value the page sets | `select-value-that-no-choice-has` | `value` `shown` `sent` `warned` |
| does not show the value the page sets | `select-value-before-choices-in-one-turn` | `value` `shown` |
| does not show the value the page sets | `select-choices-before-value-in-one-turn` | `value` `shown` `warned` |
| does not show the value the page sets | `select-wanted-value-comes-later` | `readings` `value` `shown` |
| does not show the value the page sets | `select-page-set-another-meanwhile` | `value` `shown` |
| does not show the value the page sets | `select-page-value-gone` | `readings` `value` `shown` `warned` |
| does not show the value the page sets | `select-page-value-comes-back` | `readings` `value` `shown` |
| does not show the value the page sets | `select-script-sends-no-events` | `readings` |
| sends no change event | `select-words-change-while-in-field` | `events` |
| sends no change event | `select-own-options-with-a-group` | `events` |
| sends no change event | `select-placeholder-not-picked-again` | `events` |
| sends no change event | `select-reset-goes-back-to-the-start` | `events` |
| sends no change event | `select-reset-goes-back-to-the-placeholder` | `events` |
| sends no change event | `select-same-value-with-new-words` | `events` |
| sends no change event | `select-reader-choice-gone` | `events` |
| sends no change event | `select-reader-choice-gone-to-the-placeholder` | `events` |
| sends no change event | `select-same-choices-touch-nothing` | `events` |
| sends no change event | `select-choice-sends-events` | `events` |
| sends no change event | `select-choice-that-is-on-sends-none` | `readings` `events` |
| sends no change event | `select-choice-by-keys` | `events` |
| sends change twice | `select-words-change-while-in-field` | `events` |
| sends change twice | `select-own-options-with-a-group` | `events` |
| sends change twice | `select-placeholder-not-picked-again` | `events` |
| sends change twice | `select-reset-goes-back-to-the-start` | `events` |
| sends change twice | `select-reset-goes-back-to-the-placeholder` | `events` |
| sends change twice | `select-same-value-with-new-words` | `events` |
| sends change twice | `select-reader-choice-gone` | `events` |
| sends change twice | `select-reader-choice-gone-to-the-placeholder` | `events` |
| sends change twice | `select-same-choices-touch-nothing` | `events` |
| sends change twice | `select-choice-sends-events` | `events` |
| sends change twice | `select-choice-that-is-on-sends-none` | `readings` `events` |
| sends change twice | `select-choice-by-keys` | `events` |
| builds the input anew when words change | `select-words-change-while-in-field` | `value` `shown` |
| drops the focus when words change | `select-words-change-while-in-field` | `focused` |
| drops the attributes it does not know | `select-other-attributes-reach-the-control` | `onInput` |
| sends a disabled field | `select-disabled-later` | `sent` |
| lets a disabled field take the focus | `select-disabled-later` | `focused` |
| draws no focus mark | `select-label-seen-and-pressed` | `focusSeen` |
| reads an empty field as 0 | `select-placeholder-starts-with-none` | `value` |
| reads an empty field as 0 | `select-empty-value-without-its-choice` | `value` |
| reads an empty field as 0 | `select-reset-goes-back-to-the-placeholder` | `value` |
| reads an empty field as 0 | `select-value-that-no-choice-has` | `value` |
| reads an empty field as 0 | `select-start-waits-for-its-choice` | `readings` |
| reads an empty field as 0 | `select-first-is-on-when-choices-come` | `readings` |
| reads an empty field as 0 | `select-choices-come-and-none-fits` | `value` |
| reads an empty field as 0 | `select-wanted-value-comes-later` | `readings` |
| reads an empty field as 0 | `select-reader-choice-gone-to-the-placeholder` | `value` |
| reads an empty field as 0 | `select-page-value-gone` | `value` |
| reads an empty field as 0 | `select-page-value-comes-back` | `readings` |
| stays wrong once it was wrong | `select-error-comes-and-goes` | `invalid` |
| stays wrong once it was wrong | `select-required-filled-in` | `invalid` |
| draws its own list in place of the platform select | `select-label-seen-and-pressed` | `native` |
| says that a required value is missing | `select-required-wrong-after-leaving` | `text` `descriptionHas` `noText` |
| says Choose one in English on every page | `select-required-words-in-german` | `noText` |
| says nothing when a required choice is left out | `select-required-wrong-after-leaving` | `text` `descriptionHas` |
| does not call a required choice wrong after it was left | `select-required-wrong-after-leaving` | `invalid` `text` `descriptionHas` |
| does not call a required choice wrong after it was left | `select-required-filled-in` | `readings` |
| does not call a required choice wrong after it was left | `select-required-words-in-german` | `invalid` |
| does not warn about readonly on a select | `select-read-only-warns` | `warned` |
| lets readonly stop the choice | `select-read-only-warns` | `value` |
| lets the own options win over the property | `select-property-wins-over-own-options` | `list` `value` |
| mixes the own options and the property | `select-property-wins-over-own-options` | `list` `value` |
| does not take the options property | `select-options-from-the-property` | `list` `value` `shown` |
| does not take the options property | `select-property-wins-over-own-options` | `list` `value` |
| does not take the options property | `select-markup-stays-words` | `list` `shown` |
| does not take the options property | `select-two-choices-with-one-value` | `warned` `value` `shown` |
| does not take the options property | `select-group-in-two-pieces` | `list` |
| does not take the options property | `select-value-before-choices-in-one-turn` | `value` `shown` |
| does not take the options property | `select-choices-before-value-in-one-turn` | `value` `shown` |
| does not take the options property | `select-start-waits-for-its-choice` | `value` `shown` |
| does not take the options property | `select-first-is-on-when-choices-come` | `value` `shown` |
| does not take the options property | `select-choices-come-and-none-fits` | `warned` |
| does not take the options property | `select-wanted-value-comes-later` | `readings` `value` `shown` |
| does not take the options property | `select-reader-chose-meanwhile` | `value` `shown` |
| does not take the options property | `select-page-set-another-meanwhile` | `value` `shown` |
| does not take the options property | `select-same-value-with-new-words` | `value` `shown` `events` |
| does not take the options property | `select-reader-choice-gone` | `readings` `value` `shown` `events` |
| does not take the options property | `select-reader-choice-gone-to-the-placeholder` | `readings` `events` |
| does not take the options property | `select-page-value-gone` | `readings` `warned` |
| does not take the options property | `select-page-value-comes-back` | `value` `shown` |
| does not take the options property | `select-same-choices-touch-nothing` | `stillThere` `value` `events` |
| does not take the options property | `select-one-of-three-changed` | `stillThere` `list` |
| does not take the options property | `select-choice-added-in-front` | `stillThere` `value` |
| does not take the options property | `select-script-sends-no-events` | `readings` |
| does not take the options property | `select-long-choice-in-a-narrow-place` | `list` |
| does not take the options of the page | `select-chosen-and-sent` | `value` `shown` `sent` |
| does not take the options of the page | `select-required-filled-in` | `invalid` `valid` `checkPasses` `noText` `value` |
| does not take the options of the page | `select-disabled-later` | `readings` `value` |
| does not take the options of the page | `select-read-only-warns` | `readings` `value` |
| does not take the options of the page | `select-words-change-while-in-field` | `value` `shown` `events` |
| does not take the options of the page | `select-own-options-with-a-group` | `list` `readings` `value` `events` |
| does not take the options of the page | `select-own-options-stay-unseen-and-untold` | `list` |
| does not take the options of the page | `select-own-options-before-the-script` | `list` |
| does not take the options of the page | `select-own-option-added` | `readings` `list` `value` |
| does not take the options of the page | `select-own-option-removed` | `readings` `list` `value` |
| does not take the options of the page | `select-own-option-reworded` | `list` `shown` `value` `stillThere` |
| does not take the options of the page | `select-starts-at-the-value-attribute` | `value` `shown` `sent` |
| does not take the options of the page | `select-value-attribute-before-selected` | `value` `shown` |
| does not take the options of the page | `select-starts-at-the-last-selected` | `value` `shown` |
| does not take the options of the page | `select-selected-before-placeholder` | `value` `shown` |
| does not take the options of the page | `select-placeholder-starts-with-none` | `list` |
| does not take the options of the page | `select-placeholder-not-picked-again` | `readings` `value` `shown` `events` |
| does not take the options of the page | `select-first-choice-that-is-not-off` | `value` `shown` |
| does not take the options of the page | `select-empty-value-with-its-choice` | `value` `shown` `sent` |
| does not take the options of the page | `select-empty-value-without-its-choice` | `warned` |
| does not take the options of the page | `select-reset-goes-back-to-the-start` | `readings` `value` `shown` `sent` `events` |
| does not take the options of the page | `select-reset-goes-back-to-the-placeholder` | `readings` `events` |
| does not take the options of the page | `select-value-set-by-the-page` | `value` `shown` `sent` |
| does not take the options of the page | `select-value-that-no-choice-has` | `readings` `warned` |
| does not take the options of the page | `select-choice-sends-events` | `value` `events` |
| does not take the options of the page | `select-choice-that-is-on-sends-none` | `readings` `events` |
| does not take the options of the page | `select-choice-by-keys` | `value` `events` |
| drops the groups | `select-own-options-with-a-group` | `list` |
| drops the groups | `select-options-from-the-property` | `list` |
| drops the groups | `select-group-in-two-pieces` | `list` |
| makes two groups of a group in two pieces | `select-group-in-two-pieces` | `list` |
| offers a choice that is off | `select-own-options-with-a-group` | `list` `value` `events` |
| offers a choice that is off | `select-options-from-the-property` | `list` |
| offers a choice that is off | `select-first-choice-that-is-not-off` | `value` `shown` |
| reads the labels of choices as markup | `select-markup-stays-words` | `list` `shown` |
| takes the last of two choices with one value | `select-two-choices-with-one-value` | `shown` |
| does not warn about two choices with one value | `select-two-choices-with-one-value` | `warned` |
| leaves the options of the page seen and told | `select-property-wins-over-own-options` | `stray` |
| leaves the options of the page seen and told | `select-own-options-stay-unseen-and-untold` | `stray` |
| leaves the options of the page seen and told | `select-own-options-before-the-script` | `readings` `stray` |
| leaves the options of the page seen and told | `select-own-option-added` | `stray` |
| leaves the options of the page seen and told | `select-own-option-reworded` | `stray` |
| shows the options of the page until its script has run | `select-own-options-before-the-script` | `readings` |
| moves the options of the page into its control | `select-own-options-stay-unseen-and-untold` | `ownKept` |
| does not follow an option that the page adds | `select-own-option-added` | `list` |
| does not follow an option that the page removes | `select-own-option-removed` | `list` |
| keeps the old words of a choice | `select-own-option-reworded` | `list` `shown` |
| keeps the old words of a choice | `select-same-value-with-new-words` | `shown` |
| keeps the old words of a choice | `select-one-of-three-changed` | `list` |
| puts the option marked selected over the value attribute | `select-value-attribute-before-selected` | `value` `shown` |
| takes the first option marked selected | `select-starts-at-the-last-selected` | `value` `shown` |
| puts the placeholder over the option marked selected | `select-selected-before-placeholder` | `value` `shown` |
| takes the first choice though there is a placeholder | `select-required-not-wrong-at-start` | `shown` |
| takes the first choice though there is a placeholder | `select-required-wrong-after-leaving` | `invalid` `valid` `checkPasses` `text` `descriptionHas` |
| takes the first choice though there is a placeholder | `select-required-filled-in` | `readings` |
| takes the first choice though there is a placeholder | `select-required-words-in-german` | `invalid` |
| takes the first choice though there is a placeholder | `select-placeholder-starts-with-none` | `value` `shown` `sent` |
| takes the first choice though there is a placeholder | `select-reset-goes-back-to-the-placeholder` | `value` `shown` `sent` |
| takes the first choice though there is a placeholder | `select-reader-choice-gone-to-the-placeholder` | `value` `shown` |
| takes the first choice though it is off | `select-first-choice-that-is-not-off` | `value` `shown` |
| takes an empty value attribute for none | `select-empty-value-with-its-choice` | `value` `shown` `sent` |
| takes an empty value attribute for none | `select-empty-value-without-its-choice` | `value` `shown` `sent` `warned` |
| reads no choice as an empty text | `select-placeholder-starts-with-none` | `value` |
| reads no choice as an empty text | `select-empty-value-without-its-choice` | `value` |
| reads no choice as an empty text | `select-reset-goes-back-to-the-placeholder` | `value` |
| reads no choice as an empty text | `select-value-that-no-choice-has` | `value` |
| reads no choice as an empty text | `select-start-waits-for-its-choice` | `readings` |
| reads no choice as an empty text | `select-first-is-on-when-choices-come` | `readings` |
| reads no choice as an empty text | `select-choices-come-and-none-fits` | `value` |
| reads no choice as an empty text | `select-wanted-value-comes-later` | `readings` |
| reads no choice as an empty text | `select-reader-choice-gone-to-the-placeholder` | `value` |
| reads no choice as an empty text | `select-page-value-gone` | `value` |
| reads no choice as an empty text | `select-page-value-comes-back` | `readings` |
| sends an empty text when no choice is on | `select-placeholder-starts-with-none` | `sent` |
| sends an empty text when no choice is on | `select-empty-value-without-its-choice` | `sent` |
| sends an empty text when no choice is on | `select-reset-goes-back-to-the-placeholder` | `sent` |
| sends an empty text when no choice is on | `select-value-that-no-choice-has` | `sent` |
| sends an empty text when no choice is on | `select-first-is-on-when-choices-come` | `readings` |
| lets the placeholder be picked again | `select-placeholder-starts-with-none` | `list` |
| lets the placeholder be picked again | `select-placeholder-not-picked-again` | `value` `shown` `events` |
| does not show the placeholder in the control | `select-required-not-wrong-at-start` | `shown` |
| does not show the placeholder in the control | `select-placeholder-starts-with-none` | `shown` |
| does not show the placeholder in the control | `select-reset-goes-back-to-the-placeholder` | `shown` |
| does not show the placeholder in the control | `select-reader-choice-gone-to-the-placeholder` | `shown` |
| keeps the choice when the form is reset | `select-reset-goes-back-to-the-start` | `value` `shown` `sent` |
| keeps the choice when the form is reset | `select-reset-goes-back-to-the-placeholder` | `value` `shown` `sent` |
| sends events when the form is reset | `select-reset-goes-back-to-the-start` | `events` |
| sends events when the form is reset | `select-reset-goes-back-to-the-placeholder` | `events` |
| takes the first choice for a value that is not there | `select-empty-value-without-its-choice` | `value` `shown` `sent` |
| takes the first choice for a value that is not there | `select-value-that-no-choice-has` | `value` `shown` `sent` |
| takes the first choice for a value that is not there | `select-value-before-choices-in-one-turn` | `value` `shown` |
| takes the first choice for a value that is not there | `select-choices-come-and-none-fits` | `value` |
| takes the first choice for a value that is not there | `select-wanted-value-comes-later` | `readings` `value` `shown` |
| takes the first choice for a value that is not there | `select-page-value-gone` | `value` `shown` |
| takes the first choice for a value that is not there | `select-page-value-comes-back` | `readings` `value` `shown` |
| keeps the old choice for a value that is not there | `select-value-that-no-choice-has` | `value` `shown` `sent` |
| keeps the old choice for a value that is not there | `select-value-before-choices-in-one-turn` | `value` `shown` |
| keeps the old choice for a value that is not there | `select-wanted-value-comes-later` | `readings` `value` `shown` |
| keeps the old choice for a value that is not there | `select-page-value-gone` | `value` `shown` |
| keeps the old choice for a value that is not there | `select-page-value-comes-back` | `readings` |
| warns at once about a value that is not there | `select-value-before-choices-in-one-turn` | `warned` |
| warns at once about a value that is not there | `select-choices-before-value-in-one-turn` | `warned` |
| warns before the choices are there | `select-start-waits-for-its-choice` | `readings` `warned` |
| warns before the choices are there | `select-choices-come-and-none-fits` | `readings` |
| does not warn about a value that no choice has | `select-empty-value-without-its-choice` | `warned` |
| does not warn about a value that no choice has | `select-value-that-no-choice-has` | `warned` |
| does not warn about a value that no choice has | `select-choices-come-and-none-fits` | `warned` |
| does not warn about a value that no choice has | `select-wanted-value-comes-later` | `readings` |
| does not warn about a value that no choice has | `select-page-value-gone` | `warned` |
| forgets the value that waits for its choice | `select-empty-value-without-its-choice` | `warned` |
| forgets the value that waits for its choice | `select-value-that-no-choice-has` | `warned` |
| forgets the value that waits for its choice | `select-value-before-choices-in-one-turn` | `value` `shown` |
| forgets the value that waits for its choice | `select-start-waits-for-its-choice` | `value` `shown` |
| forgets the value that waits for its choice | `select-choices-come-and-none-fits` | `warned` |
| forgets the value that waits for its choice | `select-wanted-value-comes-later` | `readings` `value` `shown` |
| forgets the value that waits for its choice | `select-page-value-gone` | `warned` |
| forgets the value that waits for its choice | `select-page-value-comes-back` | `value` `shown` |
| brings back the waiting value after the reader has chosen | `select-reader-chose-meanwhile` | `value` `shown` |
| brings back the waiting value after the page has set another | `select-page-set-another-meanwhile` | `value` `shown` |
| takes the first choice after the choices are set anew | `select-value-before-choices-in-one-turn` | `value` `shown` |
| takes the first choice after the choices are set anew | `select-start-waits-for-its-choice` | `value` `shown` |
| takes the first choice after the choices are set anew | `select-choices-come-and-none-fits` | `value` |
| takes the first choice after the choices are set anew | `select-wanted-value-comes-later` | `value` `shown` |
| takes the first choice after the choices are set anew | `select-reader-chose-meanwhile` | `value` `shown` |
| takes the first choice after the choices are set anew | `select-page-set-another-meanwhile` | `value` `shown` |
| takes the first choice after the choices are set anew | `select-same-value-with-new-words` | `value` `shown` |
| takes the first choice after the choices are set anew | `select-reader-choice-gone` | `value` `shown` |
| takes the first choice after the choices are set anew | `select-reader-choice-gone-to-the-placeholder` | `value` `shown` |
| takes the first choice after the choices are set anew | `select-page-value-gone` | `value` `shown` |
| takes the first choice after the choices are set anew | `select-page-value-comes-back` | `readings` `value` `shown` |
| takes the first choice after the choices are set anew | `select-same-choices-touch-nothing` | `value` |
| takes the first choice after the choices are set anew | `select-choice-added-in-front` | `value` |
| keeps a choice that is gone | `select-reader-choice-gone` | `value` `shown` |
| keeps a choice that is gone | `select-reader-choice-gone-to-the-placeholder` | `value` `shown` |
| keeps a choice that is gone | `select-page-value-gone` | `value` `shown` |
| keeps a choice that is gone | `select-page-value-comes-back` | `readings` |
| goes back to the start when a value the page set is gone | `select-page-value-gone` | `value` `shown` `warned` |
| goes back to the start when a value the page set is gone | `select-page-value-comes-back` | `readings` `value` `shown` |
| leaves no choice on when the choice of the reader is gone | `select-reader-choice-gone` | `value` `shown` |
| sends events when the page sets the choices | `select-own-option-added` | `events` |
| sends events when the page sets the choices | `select-own-option-removed` | `events` |
| sends events when the page sets the choices | `select-own-option-reworded` | `events` |
| sends events when the page sets the choices | `select-start-waits-for-its-choice` | `events` |
| sends events when the page sets the choices | `select-first-is-on-when-choices-come` | `events` |
| sends events when the page sets the choices | `select-wanted-value-comes-later` | `events` |
| sends events when the page sets the choices | `select-same-value-with-new-words` | `events` |
| sends events when the page sets the choices | `select-reader-choice-gone` | `events` |
| sends events when the page sets the choices | `select-reader-choice-gone-to-the-placeholder` | `events` |
| sends events when the page sets the choices | `select-page-value-gone` | `events` |
| sends events when the page sets the choices | `select-page-value-comes-back` | `events` |
| sends events when the page sets the choices | `select-same-choices-touch-nothing` | `events` |
| sends events when the page sets the choices | `select-script-sends-no-events` | `events` |
| drops the focus when the choices are set anew | `select-same-value-with-new-words` | `focused` |
| drops the focus when the choices are set anew | `select-reader-choice-gone` | `focused` |
| drops the focus when the choices are set anew | `select-reader-choice-gone-to-the-placeholder` | `focused` |
| drops the focus when the choices are set anew | `select-page-value-gone` | `focused` |
| drops the focus when the choices are set anew | `select-same-choices-touch-nothing` | `focused` |
| drops the focus when the choices are set anew | `select-choice-added-in-front` | `focused` |
| builds every choice anew | `select-own-option-reworded` | `stillThere` |
| builds every choice anew | `select-same-choices-touch-nothing` | `stillThere` |
| builds every choice anew | `select-one-of-three-changed` | `stillThere` |
| builds every choice anew | `select-choice-added-in-front` | `stillThere` |
| writes the choices anew by their place | `select-choice-added-in-front` | `stillThere` |
| sends no input event for a choice | `select-words-change-while-in-field` | `events` |
| sends no input event for a choice | `select-own-options-with-a-group` | `events` |
| sends no input event for a choice | `select-placeholder-not-picked-again` | `events` |
| sends no input event for a choice | `select-reset-goes-back-to-the-start` | `events` |
| sends no input event for a choice | `select-reset-goes-back-to-the-placeholder` | `events` |
| sends no input event for a choice | `select-same-value-with-new-words` | `events` |
| sends no input event for a choice | `select-reader-choice-gone` | `events` |
| sends no input event for a choice | `select-reader-choice-gone-to-the-placeholder` | `events` |
| sends no input event for a choice | `select-same-choices-touch-nothing` | `events` |
| sends no input event for a choice | `select-choice-sends-events` | `events` |
| sends no input event for a choice | `select-choice-that-is-on-sends-none` | `readings` `events` |
| sends no input event for a choice | `select-choice-by-keys` | `events` |
| sends events when the chosen one is chosen again | `select-choice-that-is-on-sends-none` | `events` |
| sends no events for a choice by keys | `select-choice-by-keys` | `events` |
| lets a long choice widen the page | `select-long-choice-in-a-narrow-place` | `sideways` `inPlace` |
| lets a long choice widen the control | `select-long-choice-in-a-narrow-place` | `inPlace` |
| lets a long label widen the page | `select-long-label-in-a-narrow-place` | `sideways` |
| cuts the words of a choice off in the list | `select-long-choice-in-a-narrow-place` | `list` |
| sends the value under another name | `slider-moved-and-sent` | `sent` |
| sends the value under another name | `slider-reset-goes-back-to-the-start` | `sent` |
| reads every type as text | `slider-label-seen-and-pressed` | `inputType` |
| gives the field no name | `slider-label-seen-and-pressed` | `name` |
| gives the field no name | `slider-words-change-while-in-field` | `name` |
| gives the field no name | `slider-long-label-in-a-narrow-place` | `name` |
| gives the field no name | `slider-long-label-and-words-in-a-narrow-place` | `name` |
| does nothing when the label is pressed | `slider-label-seen-and-pressed` | `focused` |
| hides every label | `slider-label-seen-and-pressed` | `labelSeen` |
| shows a label that is to be hidden | `slider-label-hidden` | `labelSeen` |
| names a hidden label to nobody | `slider-label-hidden` | `name` |
| does not warn about a missing label | `slider-label-missing` | `warned` |
| does not show the help under the field | `slider-help-and-error-told` | `seenBelow` |
| drops the help while an error is shown | `slider-help-and-error-told` | `text` `seenBelow` `descriptionHas` |
| does not describe the field with the error | `slider-help-and-error-told` | `descriptionHas` |
| does not tell that the field is wrong | `slider-help-and-error-told` | `invalid` |
| does not tell that the field is wrong | `slider-error-comes-and-goes` | `readings` |
| says an error that comes twice | `slider-error-comes-and-goes` | `readings` |
| says an error that comes as an alert | `slider-error-comes-and-goes` | `readings` |
| keeps the words of an error taken away | `slider-error-comes-and-goes` | `noText` `notSaid` |
| keeps telling that the field is wrong | `slider-error-comes-and-goes` | `invalid` |
| sends events when the page sets the value | `slider-reset-goes-back-to-the-middle` | `events` |
| sends events when the page sets the value | `slider-page-sets-outside-and-between` | `events` |
| sends events when the page sets the value | `slider-value-before-limits-in-one-turn` | `events` |
| sends events when the page sets the value | `slider-limits-before-value-in-one-turn` | `events` |
| sends events when the page sets the value | `slider-lower-limits-and-value-in-one-turn` | `events` |
| sends events when the page sets the value | `slider-step-and-value-in-one-turn` | `events` |
| sends events when the page sets the value | `slider-script-sends-no-events` | `events` |
| does not show the value the page sets | `slider-reset-goes-back-to-the-middle` | `readings` |
| does not show the value the page sets | `slider-page-sets-outside-and-between` | `readings` `value` |
| does not show the value the page sets | `slider-value-before-limits-in-one-turn` | `value` `thumbAt` |
| does not show the value the page sets | `slider-limits-before-value-in-one-turn` | `value` `thumbAt` |
| does not show the value the page sets | `slider-lower-limits-and-value-in-one-turn` | `value` `thumbAt` |
| does not show the value the page sets | `slider-step-and-value-in-one-turn` | `readings` `value` |
| does not show the value the page sets | `slider-words-after-a-set` | `value` `told` `shownValue` |
| does not show the value the page sets | `slider-function-gets-a-number` | `told` `shownValue` |
| does not show the value the page sets | `slider-seen-words-are-not-announced` | `shownValue` |
| does not show the value the page sets | `slider-script-sends-no-events` | `readings` `value` |
| does not show the value the page sets | `slider-right-to-left-starts-on-the-right` | `value` `thumbAt` |
| sends no change event | `slider-words-change-while-in-field` | `events` |
| sends no change event | `slider-required-warns` | `events` |
| sends no change event | `slider-read-only-warns` | `events` |
| sends no change event | `slider-reset-goes-back-to-the-start` | `events` |
| sends no change event | `slider-arrow-keys` | `events` |
| sends no change event | `slider-pull` | `events` |
| sends no change event | `slider-key-at-the-upper-end` | `readings` `events` |
| sends no change event | `slider-key-at-the-lower-end` | `readings` `events` |
| sends no change event | `slider-max-grows-during-a-pull` | `events` |
| sends no change event | `slider-max-falls-during-a-pull` | `events` |
| sends no change event | `slider-right-to-left-up-and-down` | `events` |
| sends change twice | `slider-words-change-while-in-field` | `events` |
| sends change twice | `slider-required-warns` | `events` |
| sends change twice | `slider-read-only-warns` | `events` |
| sends change twice | `slider-reset-goes-back-to-the-start` | `events` |
| sends change twice | `slider-arrow-keys` | `events` |
| sends change twice | `slider-pull` | `events` |
| sends change twice | `slider-key-at-the-upper-end` | `readings` `events` |
| sends change twice | `slider-key-at-the-lower-end` | `readings` `events` |
| sends change twice | `slider-max-grows-during-a-pull` | `events` |
| sends change twice | `slider-max-falls-during-a-pull` | `events` |
| sends change twice | `slider-right-to-left-up-and-down` | `events` |
| builds the input anew when words change | `slider-disabled-later` | `value` |
| builds the input anew when words change | `slider-words-change-while-in-field` | `value` |
| builds the input anew when words change | `slider-required-warns` | `value` |
| builds the input anew when words change | `slider-read-only-warns` | `value` |
| builds the input anew when words change | `slider-value-before-limits-in-one-turn` | `value` `thumbAt` |
| builds the input anew when words change | `slider-step-and-value-in-one-turn` | `readings` |
| builds the input anew when words change | `slider-words-hidden-from-sight` | `told` |
| builds the input anew when words change | `slider-script-sends-no-events` | `readings` `value` |
| builds the input anew when words change | `slider-max-grows` | `value` `thumbAt` |
| builds the input anew when words change | `slider-max-falls-below-the-value` | `value` `thumbAt` |
| builds the input anew when words change | `slider-min-rises-above-the-value` | `value` `thumbAt` |
| builds the input anew when words change | `slider-min-moves-by-half-a-step` | `value` |
| builds the input anew when words change | `slider-max-grows-during-a-pull` | `readings` |
| drops the focus when words change | `slider-words-change-while-in-field` | `focused` |
| drops the attributes it does not know | `slider-words-change-while-in-field` | `onInput` |
| sends a disabled field | `slider-disabled-later` | `sent` |
| lets a disabled field take the focus | `slider-disabled-later` | `focused` |
| draws no focus mark | `slider-label-seen-and-pressed` | `focusSeen` |
| does not take the arrow keys | `slider-moved-and-sent` | `sent` |
| does not take the arrow keys | `slider-words-change-while-in-field` | `value` `events` |
| does not take the arrow keys | `slider-required-warns` | `value` `events` |
| does not take the arrow keys | `slider-read-only-warns` | `value` `events` |
| does not take the arrow keys | `slider-reset-goes-back-to-the-start` | `readings` `events` |
| does not take the arrow keys | `slider-number-without-words` | `told` `shownValue` |
| does not take the arrow keys | `slider-words-after-a-key` | `told` `shownValue` |
| does not take the arrow keys | `slider-words-heard-with-a-key` | `heard` |
| does not take the arrow keys | `slider-arrow-keys` | `readings` `events` |
| does not take the arrow keys | `slider-key-at-the-upper-end` | `readings` `value` `events` |
| does not take the arrow keys | `slider-key-at-the-lower-end` | `readings` `value` `events` |
| does not take the arrow keys | `slider-right-to-left-up-and-down` | `readings` `value` `thumbAt` `events` |
| does not take a limit that the page changes | `slider-value-before-limits-in-one-turn` | `value` `thumbAt` `limits` |
| does not take a limit that the page changes | `slider-limits-before-value-in-one-turn` | `value` `thumbAt` `limits` |
| does not take a limit that the page changes | `slider-lower-limits-and-value-in-one-turn` | `value` `thumbAt` `limits` |
| does not take a limit that the page changes | `slider-script-sends-no-events` | `readings` `value` `limits` |
| does not take a limit that the page changes | `slider-max-grows` | `thumbAt` `limits` |
| does not take a limit that the page changes | `slider-max-falls-below-the-value` | `value` `thumbAt` `limits` |
| does not take a limit that the page changes | `slider-min-rises-above-the-value` | `value` `thumbAt` `limits` |
| does not take a limit that the page changes | `slider-min-moves-by-half-a-step` | `value` `limits` |
| does not take a limit that the page changes | `slider-max-grows-during-a-pull` | `limits` |
| does not take a limit that the page changes | `slider-max-falls-during-a-pull` | `limits` |
| stays wrong once it was wrong | `slider-error-comes-and-goes` | `invalid` |
| draws its own list in place of the platform select | `slider-label-seen-and-pressed` | `native` |
| keeps the choice when the form is reset | `slider-reset-goes-back-to-the-start` | `value` `sent` |
| keeps the choice when the form is reset | `slider-reset-goes-back-to-the-middle` | `value` |
| sends events when the form is reset | `slider-reset-goes-back-to-the-start` | `events` |
| sends events when the form is reset | `slider-reset-goes-back-to-the-middle` | `events` |
| lets a long label widen the page | `slider-long-label-in-a-narrow-place` | `sideways` |
| lets a long label widen the page | `slider-long-label-and-words-in-a-narrow-place` | `sideways` |
| does not warn about required on a slider | `slider-required-warns` | `warned` |
| does not warn about readonly on a slider | `slider-read-only-warns` | `warned` |
| makes a slider required | `slider-required-warns` | `requiredTold` `requiredSeen` |
| calls a required slider wrong | `slider-required-warns` | `invalid` |
| lets readonly stop a slider | `slider-read-only-warns` | `value` `events` |
| draws the thumb away from the value | `slider-reset-goes-back-to-the-start` | `thumbAt` |
| draws the thumb away from the value | `slider-starts-at-the-value` | `thumbAt` |
| draws the thumb away from the value | `slider-start-above-max` | `thumbAt` |
| draws the thumb away from the value | `slider-start-below-min` | `thumbAt` |
| draws the thumb away from the value | `slider-start-far-above-100` | `thumbAt` |
| draws the thumb away from the value | `slider-value-before-limits-in-one-turn` | `thumbAt` |
| draws the thumb away from the value | `slider-limits-before-value-in-one-turn` | `thumbAt` |
| draws the thumb away from the value | `slider-pull` | `thumbAt` |
| draws the thumb away from the value | `slider-max-grows` | `thumbAt` |
| draws the thumb away from the value | `slider-max-falls-below-the-value` | `thumbAt` |
| draws the thumb away from the value | `slider-min-rises-above-the-value` | `thumbAt` |
| draws the thumb away from the value | `slider-right-to-left-starts-on-the-right` | `readings` `thumbAt` |
| draws the thumb away from the value | `slider-right-to-left-up-and-down` | `readings` `thumbAt` |
| reads the value of a slider as text | `slider-disabled-later` | `value` |
| reads the value of a slider as text | `slider-words-change-while-in-field` | `value` |
| reads the value of a slider as text | `slider-required-warns` | `value` |
| reads the value of a slider as text | `slider-read-only-warns` | `value` |
| reads the value of a slider as text | `slider-reset-goes-back-to-the-start` | `readings` `value` |
| reads the value of a slider as text | `slider-reset-goes-back-to-the-middle` | `readings` `value` |
| reads the value of a slider as text | `slider-starts-in-the-middle` | `value` |
| reads the value of a slider as text | `slider-starts-in-the-middle-of-its-limits` | `value` |
| reads the value of a slider as text | `slider-starts-at-the-value` | `value` |
| reads the value of a slider as text | `slider-start-above-max` | `value` |
| reads the value of a slider as text | `slider-start-below-min` | `value` |
| reads the value of a slider as text | `slider-start-between-two-steps` | `value` |
| reads the value of a slider as text | `slider-page-sets-outside-and-between` | `readings` `value` |
| reads the value of a slider as text | `slider-start-far-above-100` | `value` |
| reads the value of a slider as text | `slider-value-before-limits-in-one-turn` | `value` |
| reads the value of a slider as text | `slider-limits-before-value-in-one-turn` | `value` |
| reads the value of a slider as text | `slider-lower-limits-and-value-in-one-turn` | `readings` `value` |
| reads the value of a slider as text | `slider-step-and-value-in-one-turn` | `readings` `value` |
| reads the value of a slider as text | `slider-words-from-a-function` | `value` |
| reads the value of a slider as text | `slider-words-after-a-pull` | `value` |
| reads the value of a slider as text | `slider-words-after-a-set` | `value` |
| reads the value of a slider as text | `slider-words-heard-with-a-key` | `heard` |
| reads the value of a slider as text | `slider-words-heard-during-a-pull` | `heard` |
| reads the value of a slider as text | `slider-same-function-asked-anew` | `value` |
| reads the value of a slider as text | `slider-another-plain-text` | `value` |
| reads the value of a slider as text | `slider-arrow-keys` | `readings` `value` |
| reads the value of a slider as text | `slider-pull` | `readings` `value` |
| reads the value of a slider as text | `slider-key-at-the-upper-end` | `readings` `value` |
| reads the value of a slider as text | `slider-key-at-the-lower-end` | `readings` `value` |
| reads the value of a slider as text | `slider-script-sends-no-events` | `readings` `value` |
| reads the value of a slider as text | `slider-max-grows` | `value` |
| reads the value of a slider as text | `slider-max-falls-below-the-value` | `value` |
| reads the value of a slider as text | `slider-min-rises-above-the-value` | `value` |
| reads the value of a slider as text | `slider-min-moves-by-half-a-step` | `value` |
| reads the value of a slider as text | `slider-max-grows-during-a-pull` | `readings` `value` |
| reads the value of a slider as text | `slider-max-falls-during-a-pull` | `value` |
| reads the value of a slider as text | `slider-right-to-left-starts-on-the-right` | `value` |
| reads the value of a slider as text | `slider-right-to-left-up-and-down` | `readings` `value` |
| starts a slider without a value at its min | `slider-reset-goes-back-to-the-middle` | `value` |
| starts a slider without a value at its min | `slider-starts-in-the-middle` | `value` `thumbAt` `sent` |
| starts a slider without a value at its min | `slider-starts-in-the-middle-of-its-limits` | `value` `thumbAt` |
| starts a slider without a value at 50 | `slider-starts-in-the-middle-of-its-limits` | `value` `thumbAt` |
| keeps a value outside the limits | `slider-start-above-max` | `value` `sent` |
| keeps a value outside the limits | `slider-start-below-min` | `value` |
| keeps a value outside the limits | `slider-page-sets-outside-and-between` | `readings` |
| keeps a value outside the limits | `slider-script-sends-no-events` | `readings` `value` |
| keeps a value outside the limits | `slider-max-falls-below-the-value` | `value` |
| keeps a value outside the limits | `slider-min-rises-above-the-value` | `value` |
| keeps a value between two steps | `slider-start-between-two-steps` | `value` `sent` |
| keeps a value between two steps | `slider-page-sets-outside-and-between` | `value` |
| keeps a value between two steps | `slider-script-sends-no-events` | `value` |
| keeps a value between two steps | `slider-min-moves-by-half-a-step` | `value` |
| cuts a value to the limit of before | `slider-start-far-above-100` | `value` `thumbAt` |
| cuts a value to the limit of before | `slider-value-before-limits-in-one-turn` | `value` `thumbAt` |
| cuts a value to the limit of before | `slider-lower-limits-and-value-in-one-turn` | `readings` `value` `thumbAt` |
| cuts a value to the limit of before | `slider-step-and-value-in-one-turn` | `readings` |
| does not show the words | `slider-words-from-a-function` | `shownValue` |
| does not show the words | `slider-words-as-a-plain-text` | `shownValue` |
| does not show the words | `slider-words-hidden-from-sight` | `readings` |
| does not show the words | `slider-words-taken-away` | `readings` |
| does not show the words | `slider-words-after-a-key` | `readings` `shownValue` |
| does not show the words | `slider-words-after-a-pull` | `shownValue` |
| does not show the words | `slider-words-after-a-set` | `shownValue` |
| does not show the words | `slider-words-heard-with-a-key` | `heard` |
| does not show the words | `slider-words-heard-during-a-pull` | `heard` |
| does not show the words | `slider-same-function-asked-anew` | `shownValue` |
| does not show the words | `slider-another-plain-text` | `shownValue` |
| does not show the words | `slider-function-gets-a-number` | `shownValue` |
| does not show the words | `slider-words-with-markup-stay-words` | `shownValue` |
| does not show the words | `slider-seen-words-are-not-announced` | `shownValue` |
| does not show the words | `slider-long-words-in-a-narrow-place` | `shownValue` |
| does not show the words | `slider-long-label-and-words-in-a-narrow-place` | `shownValue` |
| tells the number though the page gives words | `slider-words-from-a-function` | `told` |
| tells the number though the page gives words | `slider-words-as-a-plain-text` | `told` |
| tells the number though the page gives words | `slider-words-hidden-from-sight` | `readings` `told` |
| tells the number though the page gives words | `slider-words-taken-away` | `readings` |
| tells the number though the page gives words | `slider-words-after-a-key` | `readings` `told` |
| tells the number though the page gives words | `slider-words-after-a-pull` | `readings` `told` |
| tells the number though the page gives words | `slider-words-after-a-set` | `readings` `told` |
| tells the number though the page gives words | `slider-words-heard-with-a-key` | `heard` |
| tells the number though the page gives words | `slider-words-heard-during-a-pull` | `heard` `readings` |
| tells the number though the page gives words | `slider-same-function-asked-anew` | `readings` `told` |
| tells the number though the page gives words | `slider-another-plain-text` | `readings` `told` |
| tells the number though the page gives words | `slider-function-gets-a-number` | `readings` `told` |
| tells the number though the page gives words | `slider-words-with-markup-stay-words` | `told` |
| tells the number though the page gives words | `slider-script-sends-no-events` | `told` |
| tells the number though the page gives words | `slider-long-words-in-a-narrow-place` | `told` |
| shows the number though the page gives words | `slider-words-from-a-function` | `shownValue` |
| shows the number though the page gives words | `slider-words-as-a-plain-text` | `shownValue` |
| shows the number though the page gives words | `slider-words-hidden-from-sight` | `readings` |
| shows the number though the page gives words | `slider-words-taken-away` | `readings` |
| shows the number though the page gives words | `slider-words-after-a-key` | `readings` `shownValue` |
| shows the number though the page gives words | `slider-words-after-a-pull` | `shownValue` |
| shows the number though the page gives words | `slider-words-after-a-set` | `shownValue` |
| shows the number though the page gives words | `slider-words-heard-with-a-key` | `heard` |
| shows the number though the page gives words | `slider-words-heard-during-a-pull` | `heard` |
| shows the number though the page gives words | `slider-same-function-asked-anew` | `shownValue` |
| shows the number though the page gives words | `slider-another-plain-text` | `shownValue` |
| shows the number though the page gives words | `slider-function-gets-a-number` | `shownValue` |
| shows the number though the page gives words | `slider-words-with-markup-stay-words` | `shownValue` |
| shows the number though the page gives words | `slider-seen-words-are-not-announced` | `shownValue` |
| shows the number though the page gives words | `slider-long-words-in-a-narrow-place` | `shownValue` |
| shows the number though the page gives words | `slider-long-label-and-words-in-a-narrow-place` | `shownValue` |
| tells nothing without words | `slider-number-without-words` | `readings` `told` |
| tells nothing without words | `slider-words-taken-away` | `told` |
| shows nothing without words | `slider-number-without-words` | `readings` `shownValue` |
| shows nothing without words | `slider-words-taken-away` | `shownValue` |
| keeps the words that were taken away | `slider-words-taken-away` | `told` `shownValue` |
| shows the words though they are to be hidden | `slider-words-hidden-from-sight` | `shownValue` |
| does not tell the words that are hidden from sight | `slider-words-hidden-from-sight` | `told` |
| tells the words of the value before | `slider-words-after-a-key` | `told` `shownValue` |
| tells the words of the value before | `slider-words-after-a-pull` | `told` `shownValue` |
| tells the words of the value before | `slider-words-after-a-set` | `told` `shownValue` |
| tells the words of the value before | `slider-words-heard-with-a-key` | `heard` |
| tells the words of the value before | `slider-words-heard-during-a-pull` | `heard` `readings` |
| tells the words of the value before | `slider-function-gets-a-number` | `told` `shownValue` |
| tells the words of the value before | `slider-seen-words-are-not-announced` | `shownValue` |
| keeps the words after a key | `slider-words-after-a-key` | `told` `shownValue` |
| keeps the words after a key | `slider-words-heard-with-a-key` | `heard` |
| keeps the words after a pull | `slider-words-after-a-pull` | `told` `shownValue` |
| keeps the words after a pull | `slider-words-heard-during-a-pull` | `heard` `readings` |
| keeps the words after the page sets the value | `slider-words-after-a-set` | `told` `shownValue` |
| keeps the words after the page sets the value | `slider-function-gets-a-number` | `told` `shownValue` |
| keeps the words after the page sets the value | `slider-seen-words-are-not-announced` | `shownValue` |
| asks for the words after the page hears input | `slider-words-heard-with-a-key` | `heard` |
| asks for the words after the page hears input | `slider-words-heard-during-a-pull` | `heard` |
| does not ask again when the same function is set | `slider-same-function-asked-anew` | `told` `shownValue` |
| does not take a plain text set anew | `slider-another-plain-text` | `told` `shownValue` |
| does not take a plain text set anew | `slider-script-sends-no-events` | `told` |
| gives the function the value as text | `slider-words-from-a-function` | `told` `shownValue` |
| gives the function the value as text | `slider-words-hidden-from-sight` | `readings` `told` |
| gives the function the value as text | `slider-words-taken-away` | `readings` |
| gives the function the value as text | `slider-words-after-a-key` | `readings` `told` `shownValue` |
| gives the function the value as text | `slider-words-after-a-pull` | `readings` `told` `shownValue` |
| gives the function the value as text | `slider-words-after-a-set` | `readings` `told` `shownValue` |
| gives the function the value as text | `slider-words-heard-with-a-key` | `heard` |
| gives the function the value as text | `slider-words-heard-during-a-pull` | `heard` `readings` |
| gives the function the value as text | `slider-same-function-asked-anew` | `readings` `told` `shownValue` |
| gives the function the value as text | `slider-function-gets-a-number` | `readings` `told` `shownValue` |
| gives the function the value as text | `slider-words-with-markup-stay-words` | `told` `shownValue` |
| gives the function the value as text | `slider-seen-words-are-not-announced` | `shownValue` |
| reads the words for the value as markup | `slider-words-with-markup-stay-words` | `told` `shownValue` |
| announces the seen words | `slider-seen-words-are-not-announced` | `announced` |
| sends change for each value of a pull | `slider-pull` | `readings` `events` |
| sends change for each value of a pull | `slider-max-grows-during-a-pull` | `events` |
| sends change for each value of a pull | `slider-max-falls-during-a-pull` | `events` |
| sends input only when a pull ends | `slider-words-heard-during-a-pull` | `heard` |
| sends input only when a pull ends | `slider-pull` | `readings` `events` |
| sends input only when a pull ends | `slider-max-grows-during-a-pull` | `events` |
| sends input only when a pull ends | `slider-max-falls-during-a-pull` | `events` |
| sends events at the end of the line | `slider-key-at-the-upper-end` | `events` |
| sends events at the end of the line | `slider-key-at-the-lower-end` | `events` |
| sends events when the page changes a limit | `slider-value-before-limits-in-one-turn` | `events` |
| sends events when the page changes a limit | `slider-limits-before-value-in-one-turn` | `events` |
| sends events when the page changes a limit | `slider-lower-limits-and-value-in-one-turn` | `events` |
| sends events when the page changes a limit | `slider-script-sends-no-events` | `events` |
| sends events when the page changes a limit | `slider-max-grows` | `events` |
| sends events when the page changes a limit | `slider-max-falls-below-the-value` | `events` |
| sends events when the page changes a limit | `slider-min-rises-above-the-value` | `events` |
| sends events when the page changes a limit | `slider-min-moves-by-half-a-step` | `events` |
| sends events when the page changes a limit | `slider-max-grows-during-a-pull` | `events` |
| sends events when the page changes a limit | `slider-max-falls-during-a-pull` | `events` |
| moves the value to the end when max grows | `slider-value-before-limits-in-one-turn` | `value` `thumbAt` |
| moves the value to the end when max grows | `slider-max-grows` | `value` `thumbAt` |
| moves the value to the end when max grows | `slider-max-grows-during-a-pull` | `readings` |
| keeps a value above a max that falls | `slider-script-sends-no-events` | `readings` `value` |
| keeps a value above a max that falls | `slider-max-falls-below-the-value` | `value` |
| starts in the middle again when a limit changes | `slider-value-before-limits-in-one-turn` | `value` `thumbAt` |
| starts in the middle again when a limit changes | `slider-script-sends-no-events` | `readings` `value` |
| starts in the middle again when a limit changes | `slider-max-grows` | `value` `thumbAt` |
| starts in the middle again when a limit changes | `slider-max-falls-below-the-value` | `value` `thumbAt` |
| starts in the middle again when a limit changes | `slider-min-rises-above-the-value` | `value` `thumbAt` |
| starts in the middle again when a limit changes | `slider-min-moves-by-half-a-step` | `value` |
| starts in the middle again when a limit changes | `slider-max-grows-during-a-pull` | `readings` |
| keeps the value when min moves the steps | `slider-script-sends-no-events` | `value` |
| keeps the value when min moves the steps | `slider-min-moves-by-half-a-step` | `value` |
| drops the focus when a limit changes | `slider-max-grows` | `focused` |
| drops the focus when a limit changes | `slider-max-falls-below-the-value` | `focused` |
| drops the focus when a limit changes | `slider-min-rises-above-the-value` | `focused` |
| drops the focus when a limit changes | `slider-min-moves-by-half-a-step` | `focused` |
| drops the focus when a limit changes | `slider-max-grows-during-a-pull` | `focused` |
| drops the focus when a limit changes | `slider-max-falls-during-a-pull` | `focused` |
| cuts a pull off when a limit changes | `slider-max-grows-during-a-pull` | `value` `events` |
| cuts a pull off when a limit changes | `slider-max-falls-during-a-pull` | `value` `events` |
| draws a right to left slider from the left | `slider-right-to-left-starts-on-the-right` | `readings` `thumbAt` |
| draws a right to left slider from the left | `slider-right-to-left-up-and-down` | `readings` `thumbAt` |
| turns up and down around on a right to left page | `slider-right-to-left-up-and-down` | `readings` `value` `thumbAt` |
| makes the thumb too small to press | `slider-thumb-large-enough` | `target` |
| draws a faint line | `slider-line-and-thumb-stand-out` | `standsOut` |
| draws a faint line | `slider-line-and-thumb-stand-out-on-a-dark-page` | `standsOut` |
| draws a faint thumb | `slider-line-and-thumb-stand-out` | `standsOut` |
| draws a faint thumb | `slider-line-and-thumb-stand-out-on-a-dark-page` | `standsOut` |
| draws a faint line on a dark page | `slider-line-and-thumb-stand-out-on-a-dark-page` | `standsOut` |
| lets long words widen the page | `slider-long-words-in-a-narrow-place` | `sideways` `inPlace` |
| lets long words widen the page | `slider-long-label-and-words-in-a-narrow-place` | `sideways` `inPlace` |
| lets long words widen the control | `slider-long-words-in-a-narrow-place` | `inPlace` |
| lets long words widen the control | `slider-long-label-and-words-in-a-narrow-place` | `inPlace` |
| complains while a day is typed | `date-half-entered-not-left` | `invalid` `noText` |
| complains while a day is typed | `date-typed-past-max-not-left` | `invalid` `noText` |
| says nothing of a picked day until it is left | `date-picked-past-max` | `invalid` `text` |
| says nothing of a picked day until it is left | `span-from-later-than-to` | `readings` |
| says nothing of a picked day until it is left | `span-one-limit-set` | `wrongFields` |
| loses a half-entered day when a limit changes | `date-limit-comes-while-half-entered` | `readings` |
| loses a half-entered day when a limit changes | `span-limit-comes-while-from-is-half-entered` | `wrongFields` `text` |
| drops a limit that comes while a day is half entered | `date-limit-comes-while-half-entered` | `invalid` `text` |
| writes the year of another calendar | `date-limit-in-thai` | `text` `noText` |
| builds the input anew when words change | `date-limit-comes-while-half-entered` | `readings` |
| builds the input anew when words change | `span-limit-comes-while-from-is-half-entered` | `wrongFields` `text` |
| reads an empty field as 0 | `date-half-entered-not-left` | `value` |
| reads an empty field as 0 | `date-limit-comes-while-half-entered` | `readings` |
| reads an empty field as 0 | `span-limit-comes-while-from-is-half-entered` | `values` |
| does not pass on badInput | `date-half-entered-not-left` | `readings` |
| does not pass on badInput | `date-limit-comes-while-half-entered` | `readings` |
| does not call no number wrong | `date-limit-comes-while-half-entered` | `readings` |
| does not call no number wrong | `span-limit-comes-while-from-is-half-entered` | `wrongFields` |
| cuts a large number to max | `date-limit-comes-while-half-entered` | `value` `invalid` `text` |
| cuts a large number to max | `date-typed-past-max-and-left` | `value` `invalid` `text` |
| does not say what is allowed above max | `date-limit-comes-while-half-entered` | `text` |
| does not say what is allowed above max | `date-typed-past-max-and-left` | `text` |
| does not say what is allowed above max | `date-picked-past-max` | `text` |
| does not say what is allowed below min | `date-limit-in-thai` | `text` |
| loses a half-entered value when words change | `date-limit-comes-while-half-entered` | `readings` |
| loses a half-entered value when words change | `span-limit-comes-while-from-is-half-entered` | `wrongFields` `text` |
| reads a day as it is written on the screen | `date-limit-comes-while-half-entered` | `value` |
| reads a day as it is written on the screen | `date-typed-past-max-not-left` | `value` |
| reads a day as it is written on the screen | `date-typed-past-max-and-left` | `value` |
| reads a day as it is written on the screen | `date-picked-past-max` | `value` |
| reads a day as it is written on the screen | `span-limit-comes-while-from-is-half-entered` | `values` |
| calls a half-entered field missing | `span-limit-comes-while-from-is-half-entered` | `text` |
| says nothing about a half-entered field | `span-limit-comes-while-from-is-half-entered` | `text` |
| writes the month as a number | `date-limit-comes-while-half-entered` | `text` |
| writes the month as a number | `date-typed-past-max-and-left` | `text` |
| writes the month as a number | `date-picked-past-max` | `text` |
| writes the month as a number | `date-limit-in-thai` | `text` |
| writes the day in English on every page | `date-limit-in-thai` | `text` |
| does not take a limit that the page changes | `date-limit-comes-while-half-entered` | `invalid` `text` |
| tells only the second field of a span wrong | `span-limit-comes-while-from-is-half-entered` | `wrongFields` |
| sends the value under another name | `area-sent-under-its-name` | `sent` |
| sends the value under another name | `area-typed-blanks-stay` | `sent` |
| reads every type as text | `area-label-seen-and-pressed` | `inputType` |
| reads every type as text | `area-type-changes-nothing` | `readings` `inputType` |
| says an invalid input is valid | `area-checks-are-the-controls` | `readings` |
| says that the check passes | `area-checks-are-the-controls` | `readings` |
| keeps an unknown type word | `area-type-changes-nothing` | `inputType` |
| gives the field no name | `area-label-seen-and-pressed` | `name` |
| gives the field no name | `area-attributes-change-while-typing` | `name` |
| does nothing when the label is pressed | `area-label-seen-and-pressed` | `focused` |
| hides every label | `area-label-seen-and-pressed` | `labelSeen` |
| shows a label that is to be hidden | `area-label-hidden` | `labelSeen` |
| names a hidden label to nobody | `area-label-hidden` | `name` |
| does not warn about a missing label | `area-label-missing` | `warned` |
| takes the placeholder as the label | `area-placeholder-is-no-label` | `warned` `labelSeen` |
| does not show the help under the field | `area-help-and-error-told` | `seenBelow` |
| drops the help while an error is shown | `area-help-and-error-told` | `text` `seenBelow` `descriptionHas` |
| does not describe the field with the error | `area-help-and-error-told` | `descriptionHas` |
| does not tell that the field is wrong | `area-help-and-error-told` | `invalid` |
| does not tell that the field is wrong | `area-error-taken-away` | `readings` |
| says an error that comes twice | `area-error-comes-while-in-field` | `announced` |
| says an error that comes as an alert | `area-error-comes-while-in-field` | `announced` |
| keeps the words of an error taken away | `area-error-taken-away` | `noText` `notSaid` |
| keeps telling that the field is wrong | `area-error-taken-away` | `invalid` |
| does not tell that it is required | `area-required-not-wrong-at-start` | `requiredTold` |
| shows no sign of required | `area-required-not-wrong-at-start` | `requiredSeen` |
| calls an empty required field wrong at once | `area-required-not-wrong-at-start` | `invalid` |
| calls an empty required field wrong at once | `area-required-wrong-after-leaving` | `readings` |
| sends events when the page sets the value | `area-value-set-by-the-page` | `events` |
| does not show the value the page sets | `area-value-set-by-the-page` | `value` `typed` |
| does not show the value the page sets | `area-grows-and-shrinks-with-the-page` | `readings` `value` |
| does not show the value the page sets | `area-max-rows-below-rows` | `scrollsInside` |
| does not show the value the page sets | `area-max-rows-not-a-number` | `scrollsInside` |
| does not show the value the page sets | `area-max-rows-below-one` | `scrollsInside` |
| does not show the value the page sets | `area-long-line-wraps` | `lines` |
| does not show the value the page sets | `area-pulled-height-stays` | `value` |
| does not show the value the page sets | `area-breaks-from-the-page` | `value` `typed` |
| does not show the value the page sets | `area-blanks-and-empty-lines-stay` | `value` `sent` |
| does not show the value the page sets | `area-markup-stays-text` | `value` `typed` |
| sends no change event | `area-typing-sends-events` | `events` |
| sends change twice | `area-typing-sends-events` | `events` |
| builds the input anew when words change | `area-disabled-later` | `typed` |
| builds the input anew when words change | `area-attributes-change-while-typing` | `typed` `caret` |
| builds the input anew when words change | `area-read-only-later` | `value` `typed` |
| moves the cursor to the end when words change | `area-attributes-change-while-typing` | `caret` |
| drops the focus when words change | `area-attributes-change-while-typing` | `focused` |
| drops the attributes it does not know | `area-other-attributes-reach-the-control` | `onInput` |
| lets a read-only field be typed in | `area-enter-in-read-only-sends-nothing` | `typed` |
| lets a read-only field be typed in | `area-read-only-sent-and-copied` | `typed` `sent` `copied` |
| lets a read-only field be typed in | `area-read-only-later` | `value` `typed` |
| does not send a read-only field | `area-read-only-sent-and-copied` | `sent` |
| makes read-only text impossible to copy | `area-read-only-sent-and-copied` | `copied` |
| sends a disabled field | `area-disabled-later` | `sent` |
| lets a disabled field take the focus | `area-disabled-later` | `focused` |
| draws no focus mark | `area-focus-is-seen` | `focusSeen` |
| takes the type the page gives | `area-type-changes-nothing` | `readings` `inputType` |
| stays wrong once it was wrong | `area-error-taken-away` | `invalid` |
| takes the text between the tags over the value attribute | `area-value-attribute-before-the-text-between-the-tags` | `value` `typed` |
| takes the text between the tags as the value | `area-text-between-the-tags` | `value` `typed` |
| does not warn about text between the tags | `area-text-between-the-tags` | `warned` |
| does not warn about text between the tags | `area-value-attribute-before-the-text-between-the-tags` | `warned` |
| does not call an empty required field wrong after it was left | `area-required-wrong-after-leaving` | `invalid` |
| calls a filled required field wrong after it was left | `select-required-filled-in` | `invalid` |
| calls a filled required field wrong after it was left | `area-required-filled-is-not-wrong` | `invalid` |
| does not pass the placeholder to the control | `area-other-attributes-reach-the-control` | `onInput` |
| shows 2 lines without rows | `area-attributes-change-while-typing` | `readings` |
| shows 2 lines without rows | `area-three-lines-without-rows` | `lines` |
| shows 2 lines without rows | `area-pulled-higher-not-wider` | `readings` |
| does not keep rows as the least | `area-attributes-change-while-typing` | `readings` `lines` |
| does not keep rows as the least | `area-rows-without-text` | `lines` |
| does not keep rows as the least | `area-three-lines-without-rows` | `lines` |
| does not keep rows as the least | `area-grows-to-max-rows` | `readings` |
| does not keep rows as the least | `area-grows-and-shrinks-with-the-page` | `lines` |
| does not keep rows as the least | `area-rows-not-a-number` | `lines` |
| does not keep rows as the least | `area-rows-below-one` | `lines` |
| does not keep rows as the least | `area-long-line-wraps` | `readings` |
| does not keep rows as the least | `area-long-placeholder-counts` | `lines` |
| does not keep rows as the least | `area-pulled-higher-not-wider` | `readings` |
| does not grow with its text | `area-grows-to-max-rows` | `readings` `lines` |
| does not grow with its text | `area-grows-and-shrinks-with-the-page` | `readings` |
| does not grow with its text | `area-long-line-wraps` | `lines` |
| does not grow with its text | `area-width-changes` | `readings` `lines` |
| does not grow with its text | `area-typeface-arrives` | `readings` `lines` |
| does not grow with its text | `area-long-placeholder-counts` | `readings` |
| grows past max-rows | `area-grows-to-max-rows` | `lines` `scrollsInside` |
| grows past max-rows | `area-max-rows-below-rows` | `lines` `scrollsInside` |
| grows without max-rows | `area-does-not-grow-without-max-rows` | `lines` `scrollsInside` |
| grows without max-rows | `area-read-only-scrolls-with-keys` | `scrolled` |
| does not grow when the page sets the value | `area-grows-and-shrinks-with-the-page` | `readings` |
| does not grow when the page sets the value | `area-long-line-wraps` | `lines` |
| does not shrink again | `area-grows-and-shrinks-with-the-page` | `lines` |
| does not shrink again | `area-width-changes` | `lines` |
| does not shrink again | `area-long-placeholder-counts` | `lines` |
| lets max-rows win below rows | `area-max-rows-below-rows` | `lines` |
| takes a rows that is no number as 1 | `area-rows-not-a-number` | `lines` |
| takes a rows of 0 as 1 | `area-rows-below-one` | `lines` |
| grows without limit for a max-rows that is no number | `area-max-rows-not-a-number` | `lines` `scrollsInside` |
| does not warn about a bad rows | `area-rows-not-a-number` | `warned` |
| does not warn about a bad rows | `area-rows-below-one` | `warned` |
| does not warn about a bad max-rows | `area-max-rows-not-a-number` | `warned` |
| does not warn about a bad max-rows | `area-max-rows-below-one` | `warned` |
| counts only the line breaks | `area-long-line-wraps` | `lines` |
| counts only the line breaks | `area-width-changes` | `readings` `lines` |
| counts only the line breaks | `area-typeface-arrives` | `readings` `lines` |
| counts only the line breaks | `area-long-placeholder-counts` | `readings` |
| does not grow for a long placeholder | `area-long-placeholder-counts` | `readings` |
| keeps the height of the placeholder once there is text | `area-long-placeholder-counts` | `lines` |
| keeps the height when the width changes | `area-width-changes` | `readings` |
| keeps the height when the typeface arrives | `area-typeface-arrives` | `lines` |
| cuts off the text that does not fit | `area-grows-to-max-rows` | `scrollsInside` |
| cuts off the text that does not fit | `area-does-not-grow-without-max-rows` | `scrollsInside` |
| cuts off the text that does not fit | `area-max-rows-below-rows` | `scrollsInside` |
| cuts off the text that does not fit | `area-max-rows-not-a-number` | `scrollsInside` |
| cuts off the text that does not fit | `area-max-rows-below-one` | `scrollsInside` |
| cuts off the text that does not fit | `area-read-only-scrolls-with-keys` | `scrolled` |
| grows after the reader has pulled it | `area-pulled-height-stays` | `readings` |
| shrinks after the reader has pulled it | `area-pulled-higher-not-wider` | `lines` |
| shrinks after the reader has pulled it | `area-pulled-height-stays` | `readings` `lines` |
| cannot be pulled higher | `area-pulled-higher-not-wider` | `lines` |
| cannot be pulled higher | `area-pulled-height-stays` | `readings` `lines` |
| can be pulled wider | `area-pulled-higher-not-wider` | `widthChanged` `inPlace` |
| sends the form on Enter | `area-enter-makes-a-line` | `submits` |
| sends the form on Enter | `area-enter-in-read-only-sends-nothing` | `submits` |
| sends the form on Enter in a read-only field | `area-enter-in-read-only-sends-nothing` | `submits` |
| makes no line on Enter | `area-sent-under-its-name` | `sent` `value` |
| makes no line on Enter | `area-typing-sends-events` | `value` `events` |
| makes no line on Enter | `area-attributes-change-while-typing` | `typed` |
| makes no line on Enter | `area-grows-to-max-rows` | `readings` `lines` `scrollsInside` |
| makes no line on Enter | `area-does-not-grow-without-max-rows` | `scrollsInside` `typed` |
| makes no line on Enter | `area-enter-makes-a-line` | `typed` `value` |
| makes no line on Enter | `area-typed-blanks-stay` | `value` `sent` |
| takes Tab as a character | `area-tab-leaves` | `focused` `typed` |
| keeps the carriage returns of the page | `area-breaks-from-the-page` | `value` `typed` |
| keeps the carriage returns of the page | `area-breaks-from-the-attribute` | `value` `typed` |
| keeps the carriage returns of a paste | `area-breaks-from-a-paste` | `value` `typed` |
| keeps a carriage return that stands alone | `area-breaks-from-the-page` | `value` `typed` |
| keeps a carriage return that stands alone | `area-breaks-from-the-attribute` | `value` `typed` |
| keeps a carriage return that stands alone | `area-breaks-from-a-paste` | `value` `typed` |
| joins the lines in what it sends | `area-sent-under-its-name` | `sent` |
| joins the lines in what it sends | `area-blanks-and-empty-lines-stay` | `sent` |
| joins the lines in what it sends | `area-typed-blanks-stay` | `sent` |
| joins the lines in what it sends | `area-read-only-sent-and-copied` | `sent` |
| trims the start of the value | `area-blanks-and-empty-lines-stay` | `value` `sent` |
| trims the start of the value | `area-typed-blanks-stay` | `value` `sent` |
| trims the end of the value | `area-blanks-and-empty-lines-stay` | `value` `sent` |
| trims the end of the value | `area-typed-blanks-stay` | `value` `sent` |
| trims the text when the reader leaves | `area-typed-blanks-stay` | `value` `sent` |
| reads the value as markup | `area-markup-stays-text` | `value` `typed` |
| does not scroll a read-only field with the keys | `area-read-only-scrolls-with-keys` | `scrolled` |
| keeps the focus out of a read-only field | `area-enter-in-read-only-sends-nothing` | `readings` |
| keeps the focus out of a read-only field | `area-read-only-sent-and-copied` | `focused` |
| keeps the focus out of a read-only field | `area-read-only-scrolls-with-keys` | `scrolled` |
| does not pass focus() to the control | `area-page-focuses-and-selects` | `readings` |
| does not pass select() to the control | `area-page-focuses-and-selects` | `selected` `pageSelection` |
| tells the page no selection | `area-page-focuses-and-selects` | `pageSelection` |
| tells the page no selection | `area-page-sets-the-cursor` | `readings` |
| tells the page no selection | `area-page-reads-the-cursor` | `pageSelection` |
| does not pass on the cursor place that the page sets | `area-page-sets-the-cursor` | `readings` `typed` |
| lets a long word widen the page | `area-long-word-wraps` | `sideways` `inPlace` |
| lets a long word scroll the field sideways | `area-long-word-wraps` | `fieldSideways` |
| sends the value under another name | `select-content-written-anew` | `sent` |
| sends the value under another name | `select-content-written-anew-without-the-choice` | `sent` |
| sends the value under another name | `select-reset-and-read-in-one-turn` | `readings` |
| sends the value under another name | `select-browser-puts-back` | `readings` |
| says that the check passes | `select-start-with-the-options-set-first` | `checkPasses` |
| says that the check passes | `select-start-with-settings-in-one-turn` | `checkPasses` |
| sends events when the page sets the value | `select-value-set-through-the-form` | `events` |
| does not show the value the page sets | `select-value-set-through-the-form` | `readings` `value` `shown` `sent` |
| sends no change event | `select-content-written-anew` | `events` |
| sends no change event | `select-content-written-anew-without-the-choice` | `events` |
| sends no change event | `select-hidden-option-is-the-start` | `events` |
| sends no change event | `select-reset-and-read-in-one-turn` | `events` |
| sends no change event | `slider-words-function-that-throws` | `events` |
| sends no change event | `slider-words-function-that-gives-nothing` | `events` |
| sends no change event | `slider-words-function-that-gives-no-text` | `events` |
| sends no change event | `slider-second-finger-during-a-pull` | `events` |
| sends change twice | `select-content-written-anew` | `events` |
| sends change twice | `select-content-written-anew-without-the-choice` | `events` |
| sends change twice | `select-hidden-option-is-the-start` | `events` |
| sends change twice | `select-reset-and-read-in-one-turn` | `events` |
| sends change twice | `slider-words-function-that-throws` | `events` |
| sends change twice | `slider-words-function-that-gives-nothing` | `events` |
| sends change twice | `slider-words-function-that-gives-no-text` | `events` |
| sends change twice | `slider-second-finger-during-a-pull` | `events` |
| builds the input anew when words change | `select-browser-puts-back` | `readings` |
| builds the input anew when words change | `select-value-set-through-the-form` | `value` `shown` `sent` |
| builds the input anew when words change | `slider-value-setting-before-max-in-one-turn` | `value` |
| builds the input anew when words change | `slider-second-finger-during-a-pull` | `readings` |
| reads an empty field as 0 | `select-start-with-the-options-set-first` | `value` |
| reads an empty field as 0 | `select-start-with-settings-in-one-turn` | `readings` `value` |
| does not take the arrow keys | `slider-words-function-that-throws` | `value` `told` `shownValue` `events` |
| does not take the arrow keys | `slider-words-function-that-gives-nothing` | `value` `told` `shownValue` `events` |
| does not take the arrow keys | `slider-words-function-that-gives-no-text` | `value` `told` `shownValue` `events` |
| does not take a limit that the page changes | `slider-max-then-value-setting-in-one-turn` | `value` `limits` |
| does not take a limit that the page changes | `slider-value-setting-before-max-in-one-turn` | `value` `limits` |
| does not take a limit that the page changes | `slider-value-setting-in-a-later-turn` | `value` `limits` |
| does not take a limit that the page changes | `slider-second-finger-during-a-pull` | `limits` |
| does not take the options property | `select-start-with-settings-in-one-turn` | `list` |
| does not take the options property | `select-browser-puts-back` | `readings` `value` `shown` |
| does not take the options of the page | `select-content-written-anew` | `readings` `value` `shown` `sent` `events` |
| does not take the options of the page | `select-content-written-anew-without-the-choice` | `readings` `value` `shown` `sent` `events` |
| does not take the options of the page | `select-hidden-option-is-the-start` | `readings` `value` `shown` `list` `events` |
| does not take the options of the page | `select-reset-and-read-in-one-turn` | `readings` `value` `shown` `events` |
| does not take the options of the page | `select-value-set-through-the-form` | `readings` `value` `shown` `sent` |
| leaves the options of the page seen and told | `select-content-written-anew` | `readings` |
| leaves the options of the page seen and told | `select-content-written-anew-without-the-choice` | `readings` |
| does not follow an option that the page adds | `select-content-written-anew` | `readings` `value` `shown` `sent` `events` |
| does not follow an option that the page adds | `select-content-written-anew-without-the-choice` | `readings` `value` `shown` `sent` `events` |
| does not follow an option that the page removes | `select-content-written-anew` | `readings` |
| does not follow an option that the page removes | `select-content-written-anew-without-the-choice` | `readings` |
| takes the first choice though there is a placeholder | `select-start-with-the-options-set-first` | `value` `shown` `sent` `checkPasses` |
| takes the first choice though there is a placeholder | `select-start-with-settings-in-one-turn` | `value` `shown` `sent` `checkPasses` |
| reads no choice as an empty text | `select-start-with-the-options-set-first` | `value` |
| reads no choice as an empty text | `select-start-with-settings-in-one-turn` | `readings` `value` |
| sends an empty text when no choice is on | `select-start-with-the-options-set-first` | `sent` |
| sends an empty text when no choice is on | `select-start-with-settings-in-one-turn` | `sent` |
| lets the placeholder be picked again | `select-start-with-settings-in-one-turn` | `list` |
| does not show the placeholder in the control | `select-start-with-the-options-set-first` | `shown` |
| does not show the placeholder in the control | `select-start-with-settings-in-one-turn` | `shown` |
| keeps the choice when the form is reset | `select-reset-and-read-in-one-turn` | `readings` `value` `shown` |
| sends events when the form is reset | `select-reset-and-read-in-one-turn` | `events` |
| takes the first choice after the choices are set anew | `select-content-written-anew` | `readings` `events` |
| takes the first choice after the choices are set anew | `select-content-written-anew-without-the-choice` | `readings` |
| takes the first choice after the choices are set anew | `select-browser-puts-back` | `readings` |
| keeps a choice that is gone | `select-content-written-anew-without-the-choice` | `readings` |
| keeps a choice that is gone | `select-browser-puts-back` | `value` `shown` |
| leaves no choice on when the choice of the reader is gone | `select-content-written-anew-without-the-choice` | `readings` |
| leaves no choice on when the choice of the reader is gone | `select-browser-puts-back` | `value` `shown` |
| sends events when the page sets the choices | `select-content-written-anew` | `events` |
| sends events when the page sets the choices | `select-content-written-anew-without-the-choice` | `events` |
| sends no input event for a choice | `select-content-written-anew` | `events` |
| sends no input event for a choice | `select-content-written-anew-without-the-choice` | `events` |
| sends no input event for a choice | `select-hidden-option-is-the-start` | `events` |
| sends no input event for a choice | `select-reset-and-read-in-one-turn` | `events` |
| reads the value of a slider as text | `slider-max-then-value-setting-in-one-turn` | `readings` `value` |
| reads the value of a slider as text | `slider-value-setting-before-max-in-one-turn` | `readings` `value` |
| reads the value of a slider as text | `slider-value-setting-in-a-later-turn` | `readings` `value` |
| reads the value of a slider as text | `slider-words-function-that-throws` | `value` |
| reads the value of a slider as text | `slider-words-function-that-gives-nothing` | `value` |
| reads the value of a slider as text | `slider-words-function-that-gives-no-text` | `value` |
| reads the value of a slider as text | `slider-second-finger-during-a-pull` | `readings` `value` |
| cuts a value to the limit of before | `slider-value-setting-before-max-in-one-turn` | `value` |
| does not show the words | `slider-words-function-that-throws` | `readings` |
| does not show the words | `slider-words-function-that-gives-nothing` | `readings` |
| does not show the words | `slider-words-function-that-gives-no-text` | `readings` |
| tells the number though the page gives words | `slider-words-function-that-throws` | `readings` |
| tells the number though the page gives words | `slider-words-function-that-gives-nothing` | `readings` |
| tells the number though the page gives words | `slider-words-function-that-gives-no-text` | `readings` |
| shows the number though the page gives words | `slider-words-function-that-throws` | `readings` |
| shows the number though the page gives words | `slider-words-function-that-gives-nothing` | `readings` |
| shows the number though the page gives words | `slider-words-function-that-gives-no-text` | `readings` |
| tells nothing without words | `slider-words-function-that-throws` | `readings` `told` |
| tells nothing without words | `slider-words-function-that-gives-nothing` | `readings` `told` |
| tells nothing without words | `slider-words-function-that-gives-no-text` | `readings` `told` |
| shows nothing without words | `slider-words-function-that-throws` | `readings` `shownValue` |
| shows nothing without words | `slider-words-function-that-gives-nothing` | `readings` `shownValue` |
| shows nothing without words | `slider-words-function-that-gives-no-text` | `readings` `shownValue` |
| gives the function the value as text | `slider-words-function-that-throws` | `readings` |
| gives the function the value as text | `slider-words-function-that-gives-nothing` | `readings` |
| gives the function the value as text | `slider-words-function-that-gives-no-text` | `readings` |
| sends change for each value of a pull | `slider-second-finger-during-a-pull` | `events` |
| sends input only when a pull ends | `slider-second-finger-during-a-pull` | `events` |
| sends events when the page changes a limit | `slider-max-then-value-setting-in-one-turn` | `events` |
| sends events when the page changes a limit | `slider-value-setting-before-max-in-one-turn` | `events` |
| sends events when the page changes a limit | `slider-value-setting-in-a-later-turn` | `events` |
| sends events when the page changes a limit | `slider-second-finger-during-a-pull` | `events` |
| moves the value to the end when max grows | `slider-value-setting-before-max-in-one-turn` | `value` |
| moves the value to the end when max grows | `slider-second-finger-during-a-pull` | `readings` |
| starts in the middle again when a limit changes | `slider-value-setting-before-max-in-one-turn` | `value` |
| starts in the middle again when a limit changes | `slider-second-finger-during-a-pull` | `readings` |
| drops the focus when a limit changes | `slider-second-finger-during-a-pull` | `focused` |
| cuts a pull off when a limit changes | `slider-second-finger-during-a-pull` | `readings` `value` `events` |
| does not follow content written anew | `select-content-written-anew` | `readings` `value` `shown` `sent` `events` |
| does not follow content written anew | `select-content-written-anew-without-the-choice` | `readings` `value` `shown` `sent` `events` |
| loses its control when the content is written anew | `select-content-written-anew` | `readings` `value` `shown` `sent` `events` |
| loses its control when the content is written anew | `select-content-written-anew-without-the-choice` | `readings` `value` `shown` `sent` `events` |
| leaves the content written anew seen and told | `select-content-written-anew` | `readings` |
| leaves the content written anew seen and told | `select-content-written-anew-without-the-choice` | `readings` |
| keeps the start it took before all settings were given | `select-start-with-the-options-set-first` | `value` `shown` `sent` `checkPasses` |
| keeps the start it took before all settings were given | `select-start-with-settings-in-one-turn` | `value` `shown` `sent` `checkPasses` |
| shows the first choice until the turn after a reset | `select-reset-and-read-in-one-turn` | `readings` |
| forgets at the next change what the browser put back | `select-browser-puts-back` | `readings` |
| takes what the browser puts back as set by the page | `select-browser-puts-back` | `value` `shown` `warned` |
| loses at the next change what the page set through the form | `select-value-set-through-the-form` | `value` `shown` `sent` |
| offers a hidden option | `select-hidden-option-is-the-start` | `readings` `value` `shown` `list` `events` |
| does not start at a hidden option | `select-hidden-option-is-the-start` | `readings` |
| does not follow the value setting once it is in the page | `slider-max-then-value-setting-in-one-turn` | `value` |
| does not follow the value setting once it is in the page | `slider-value-setting-before-max-in-one-turn` | `value` |
| does not follow the value setting once it is in the page | `slider-value-setting-in-a-later-turn` | `value` |
| lets a held back limit in when a second finger lifts | `slider-second-finger-during-a-pull` | `readings` |
| ends the pull at a second finger | `slider-second-finger-during-a-pull` | `readings` `value` `events` |
| keeps holding a limit after the reader lets go | `slider-max-grows-during-a-pull` | `limits` |
| keeps holding a limit after the reader lets go | `slider-max-falls-during-a-pull` | `limits` |
| keeps holding a limit after the reader lets go | `slider-second-finger-during-a-pull` | `limits` |
| keeps the words of before when the function fails | `slider-words-function-that-throws` | `readings` `told` `shownValue` |
| keeps the words of before when the function fails | `slider-words-function-that-gives-nothing` | `readings` `told` `shownValue` |
| keeps the words of before when the function fails | `slider-words-function-that-gives-no-text` | `readings` `told` `shownValue` |
| tells nothing when the function fails | `slider-words-function-that-throws` | `readings` `told` `shownValue` |
| tells nothing when the function fails | `slider-words-function-that-gives-nothing` | `readings` `told` `shownValue` |
| tells nothing when the function fails | `slider-words-function-that-gives-no-text` | `readings` `told` `shownValue` |
| shows what the function gives though it is no text | `slider-words-function-that-gives-nothing` | `readings` `told` `shownValue` |
| shows what the function gives though it is no text | `slider-words-function-that-gives-no-text` | `readings` `told` `shownValue` |
| does not warn about words it cannot use | `slider-words-function-that-throws` | `readings` `warnings` |
| does not warn about words it cannot use | `slider-words-function-that-gives-nothing` | `readings` `warnings` |
| does not warn about words it cannot use | `slider-words-function-that-gives-no-text` | `readings` `warnings` |
| warns at every value about words it cannot use | `slider-words-function-that-throws` | `warnings` |
| warns at every value about words it cannot use | `slider-words-function-that-gives-nothing` | `warnings` |
| warns at every value about words it cannot use | `slider-words-function-that-gives-no-text` | `warnings` |
| sends the value under another name | `value-set-back-by-a-listener-of-the-page` | `sent` |
| sends the value under another name | `select-value-set-back-by-a-listener-of-the-page` | `sent` |
| says that the check passes | `check-by-the-page-shows-nothing` | `formChecks` |
| says that the check passes | `select-check-by-the-page-shows-nothing` | `formChecks` |
| calls an empty required field wrong at once | `check-by-the-page-shows-nothing` | `invalid` |
| calls an empty required field wrong at once | `select-check-by-the-page-shows-nothing` | `invalid` `noText` `notSaid` |
| sends events when the page sets the value | `value-set-back-by-a-listener-of-the-page` | `events` |
| sends events when the page sets the value | `select-value-set-back-by-a-listener-of-the-page` | `events` |
| does not show the value the page sets | `value-set-back-by-a-listener-of-the-page` | `readings` `value` `typed` `sent` |
| does not show the value the page sets | `select-value-set-back-by-a-listener-of-the-page` | `readings` `value` `shown` `sent` |
| sends no change event | `select-value-set-back-by-a-listener-of-the-page` | `events` |
| sends change twice | `select-value-set-back-by-a-listener-of-the-page` | `events` |
| builds the input anew when words change | `value-set-back-by-a-listener-of-the-page` | `value` `typed` `sent` |
| does not take the options of the page | `select-value-set-back-by-a-listener-of-the-page` | `readings` `value` `shown` `sent` `events` |
| takes the first choice though there is a placeholder | `select-check-by-the-page-shows-nothing` | `formChecks` `shown` |
| does not show the placeholder in the control | `select-check-by-the-page-shows-nothing` | `shown` |
| sends no input event for a choice | `select-value-set-back-by-a-listener-of-the-page` | `readings` `value` `shown` `sent` `events` |
| takes a check by the page for a try to send | `check-by-the-page-shows-nothing` | `invalid` |
| takes a check by the page for a try to send | `select-check-by-the-page-shows-nothing` | `invalid` `noText` `notSaid` |
| keeps the choice of the reader over what the page set at input | `value-set-back-by-a-listener-of-the-page` | `readings` `value` `typed` `sent` |
| keeps the choice of the reader over what the page set at input | `select-value-set-back-by-a-listener-of-the-page` | `readings` `value` `shown` `sent` |
| puts the choice of the reader back at the next change of a setting | `value-set-back-by-a-listener-of-the-page` | `value` `typed` `sent` |
| puts the choice of the reader back at the next change of a setting | `select-value-set-back-by-a-listener-of-the-page` | `value` `shown` `sent` |
| lets the text set the width in a table cell | `area-width-in-a-table-cell` | `widthChanged` |
| lets the text set the width in a shared row | `area-width-in-a-shared-row` | `widthChanged` |
| makes a text area narrower than a text field in a table cell | `area-width-in-a-table-cell` | `asWideAsText` |
| makes a text area narrower than a text field in a shared row | `area-width-in-a-shared-row` | `asWideAsText` |
| says an invalid input is valid | `time-half-entered` | `valid` |
| says an invalid input is valid | `datetime-half-entered` | `valid` |
| says an invalid input is valid | `date-half-entered-is-not-valid` | `valid` |
| says an invalid input is valid | `select-required-empty-first-choice` | `readings` `valid` |
| says that the check passes | `time-half-entered` | `checkPasses` |
| says that the check passes | `datetime-half-entered` | `checkPasses` |
| says that the check passes | `date-half-entered-is-not-valid` | `checkPasses` |
| says that the check passes | `select-required-empty-first-choice` | `readings` `checkPasses` |
| gives the field no name | `time-markup-stays-words` | `name` |
| gives the field no name | `datetime-markup-stays-words` | `name` |
| gives the field no name | `select-label-help-and-error-markup-stays-words` | `name` |
| hides every label | `time-markup-stays-words` | `text` |
| hides every label | `datetime-markup-stays-words` | `text` |
| hides every label | `select-label-help-and-error-markup-stays-words` | `text` |
| drops the help while an error is shown | `time-markup-stays-words` | `text` `descriptionHas` |
| drops the help while an error is shown | `datetime-markup-stays-words` | `text` `descriptionHas` |
| drops the help while an error is shown | `select-label-help-and-error-markup-stays-words` | `text` `descriptionHas` |
| does not describe the field with the error | `time-markup-stays-words` | `descriptionHas` |
| does not describe the field with the error | `datetime-markup-stays-words` | `descriptionHas` |
| does not describe the field with the error | `select-label-help-and-error-markup-stays-words` | `descriptionHas` |
| calls an empty required field wrong at once | `select-required-words-there-in-german` | `readings` |
| calls an empty required field wrong at once | `select-required-empty-first-choice` | `readings` |
| does not show the value the page sets | `date-impossible-month-as-property` | `readings` `warned` |
| does not show the value the page sets | `time-impossible-minute-as-property` | `readings` `warned` |
| does not show the value the page sets | `datetime-impossible-hour-as-property` | `readings` `warned` |
| sends no change event | `select-chosen-own-option-turned-off` | `events` |
| sends no change event | `select-chosen-own-option-moved` | `events` |
| sends no change event | `select-own-option-moved-before-the-chosen-one` | `events` |
| sends change twice | `select-chosen-own-option-turned-off` | `events` |
| sends change twice | `select-chosen-own-option-moved` | `events` |
| sends change twice | `select-own-option-moved-before-the-chosen-one` | `events` |
| reads an empty field as 0 | `time-half-entered` | `value` |
| reads an empty field as 0 | `datetime-half-entered` | `value` |
| reads an empty field as 0 | `date-half-entered-is-not-valid` | `value` |
| reads an empty field as 0 | `date-impossible-day-as-attribute` | `value` |
| reads an empty field as 0 | `date-impossible-month-as-property` | `value` |
| reads an empty field as 0 | `time-impossible-hour-as-attribute` | `value` |
| reads an empty field as 0 | `time-impossible-minute-as-property` | `value` |
| reads an empty field as 0 | `datetime-impossible-day-as-attribute` | `value` |
| reads an empty field as 0 | `datetime-impossible-hour-as-property` | `value` |
| reads an empty field as 0 | `select-placeholder-markup-stays-words` | `value` |
| does not call no number wrong | `time-half-entered` | `invalid` |
| does not call no number wrong | `datetime-half-entered` | `invalid` |
| cuts a large number to max | `time-on-steps-and-past-max` | `value` `invalid` `text` `descriptionHas` |
| raises a small number to min | `time-before-a-min-with-minutes` | `value` `invalid` `text` `descriptionHas` |
| rounds a number to the step | `date-between-two-steps` | `value` `invalid` `text` `descriptionHas` |
| does not call a number between two steps wrong | `time-steps-from-a-min-with-minutes` | `invalid` |
| does not call a number between two steps wrong | `date-between-two-steps` | `invalid` |
| does not call a number between two steps wrong | `datetime-between-two-steps` | `invalid` |
| does not say what is allowed above max | `time-on-steps-and-past-max` | `text` `descriptionHas` |
| does not say what is allowed below min | `time-before-a-min-with-minutes` | `text` `descriptionHas` |
| does not say what is allowed between steps | `time-steps-from-a-min-with-minutes` | `text` `descriptionHas` |
| does not say what is allowed between steps | `date-between-two-steps` | `text` `descriptionHas` |
| does not say what is allowed between steps | `datetime-between-two-steps` | `text` `descriptionHas` |
| counts the steps from 0 | `time-steps-from-a-min-with-minutes` | `readings` `invalid` `text` `descriptionHas` |
| counts the steps from 0 | `time-on-steps-and-past-max` | `readings` |
| counts the steps from 0 | `datetime-between-two-steps` | `readings` `invalid` `text` `descriptionHas` |
| keeps a text that is no day or time | `date-impossible-day-as-attribute` | `value` `typed` |
| keeps a text that is no day or time | `date-impossible-month-as-property` | `value` `typed` |
| keeps a text that is no day or time | `time-impossible-hour-as-attribute` | `value` `typed` |
| keeps a text that is no day or time | `time-impossible-minute-as-property` | `value` `typed` |
| keeps a text that is no day or time | `datetime-impossible-day-as-attribute` | `value` `typed` |
| keeps a text that is no day or time | `datetime-impossible-hour-as-property` | `value` `typed` |
| does not warn about a text that is no day or time | `date-impossible-day-as-attribute` | `warned` |
| does not warn about a text that is no day or time | `date-impossible-month-as-property` | `warned` |
| does not warn about a text that is no day or time | `time-impossible-hour-as-attribute` | `warned` |
| does not warn about a text that is no day or time | `time-impossible-minute-as-property` | `warned` |
| does not warn about a text that is no day or time | `datetime-impossible-day-as-attribute` | `warned` |
| does not warn about a text that is no day or time | `datetime-impossible-hour-as-property` | `warned` |
| reads a day as it is written on the screen | `date-impossible-month-as-property` | `readings` |
| reads a day as it is written on the screen | `datetime-impossible-hour-as-property` | `readings` |
| reads a day as it is written on the screen | `date-between-two-steps` | `readings` `value` |
| reads a day as it is written on the screen | `datetime-between-two-steps` | `readings` `value` |
| reads a day as it is written on the screen | `date-impossible-min` | `value` |
| reads a day as it is written on the screen | `date-impossible-max` | `value` |
| reads a day as it is written on the screen | `datetime-impossible-max` | `value` |
| calls a half-entered field missing | `time-half-entered` | `text` `descriptionHas` `noText` |
| calls a half-entered field missing | `datetime-half-entered` | `text` `descriptionHas` `noText` |
| says nothing about a half-entered field | `time-half-entered` | `text` `descriptionHas` |
| says nothing about a half-entered field | `datetime-half-entered` | `text` `descriptionHas` |
| calls a value on a limit wrong | `time-on-steps-and-past-max` | `readings` |
| reads the label as markup | `time-markup-stays-words` | `name` `text` |
| reads the label as markup | `datetime-markup-stays-words` | `name` `text` |
| reads the label as markup | `select-label-help-and-error-markup-stays-words` | `name` `text` |
| reads the help as markup | `time-markup-stays-words` | `text` `descriptionHas` |
| reads the help as markup | `datetime-markup-stays-words` | `text` `descriptionHas` |
| reads the help as markup | `select-label-help-and-error-markup-stays-words` | `text` `descriptionHas` |
| reads the error as markup | `time-markup-stays-words` | `text` `descriptionHas` |
| reads the error as markup | `datetime-markup-stays-words` | `text` `descriptionHas` |
| reads the error as markup | `select-label-help-and-error-markup-stays-words` | `text` `descriptionHas` |
| says that a required value is missing | `select-required-words-there-in-german` | `noText` |
| says that a required value is missing | `select-required-empty-first-choice` | `text` `descriptionHas` |
| says Choose one in English on every page | `select-required-words-there-in-german` | `noText` |
| says nothing when a required choice is left out | `select-required-words-there-in-german` | `wordsOfItsOwn` |
| says nothing when a required choice is left out | `select-required-empty-first-choice` | `text` `descriptionHas` |
| does not call a required choice wrong after it was left | `select-required-words-there-in-german` | `wordsOfItsOwn` `invalid` |
| does not call a required choice wrong after it was left | `select-required-empty-first-choice` | `invalid` `text` `descriptionHas` |
| does not take the options property | `select-one-choice-changed-touches-one` | `list` `touched` |
| does not take the options of the page | `select-required-empty-first-choice` | `readings` `value` |
| does not take the options of the page | `select-empty-first-choice-not-required` | `value` |
| does not take the options of the page | `select-required-empty-choice-that-is-not-first` | `value` `valid` `checkPasses` `invalid` |
| does not take the options of the page | `select-chosen-own-option-turned-off` | `readings` `list` `value` `shown` `events` |
| does not take the options of the page | `select-chosen-own-option-moved` | `readings` `list` `value` `shown` `events` |
| does not take the options of the page | `select-own-option-moved-before-the-chosen-one` | `readings` `list` `value` `shown` `events` |
| does not take the options of the page | `select-own-option-reworded-touches-one` | `list` `touched` |
| does not take the options of the page | `select-own-option-added-touches-one` | `list` `touched` |
| does not take the options of the page | `select-own-option-removed-touches-one` | `readings` `list` `touched` |
| does not take the options of the page | `select-own-option-turned-off-touches-one` | `readings` `list` `touched` |
| does not take the options of the page | `select-own-content-written-anew-touches-one` | `list` `touched` |
| does not take the options of the page | `select-own-option-markup-stays-words` | `list` `shown` |
| does not take the options of the page | `select-group-name-markup-stays-words` | `list` |
| drops the groups | `select-group-name-markup-stays-words` | `list` |
| offers a choice that is off | `select-chosen-own-option-turned-off` | `list` |
| offers a choice that is off | `select-own-option-turned-off-touches-one` | `list` `touched` |
| reads the labels of choices as markup | `select-own-option-markup-stays-words` | `list` `shown` |
| does not follow an option that the page adds | `select-own-option-added-touches-one` | `list` `touched` |
| does not follow an option that the page removes | `select-own-option-removed-touches-one` | `list` `touched` |
| keeps the old words of a choice | `select-own-option-reworded-touches-one` | `list` |
| keeps the old words of a choice | `select-own-content-written-anew-touches-one` | `list` |
| keeps the old words of a choice | `select-one-choice-changed-touches-one` | `list` |
| takes the first choice though there is a placeholder | `select-required-words-there-in-german` | `wordsOfItsOwn` `invalid` |
| takes the first choice though there is a placeholder | `select-placeholder-markup-stays-words` | `shown` `value` |
| reads no choice as an empty text | `select-placeholder-markup-stays-words` | `value` |
| does not show the placeholder in the control | `select-placeholder-markup-stays-words` | `shown` |
| takes the first choice after the choices are set anew | `select-chosen-own-option-turned-off` | `value` `shown` |
| takes the first choice after the choices are set anew | `select-own-option-moved-before-the-chosen-one` | `value` `shown` |
| sends events when the page sets the choices | `select-chosen-own-option-turned-off` | `events` |
| sends events when the page sets the choices | `select-chosen-own-option-moved` | `events` |
| sends events when the page sets the choices | `select-own-option-moved-before-the-chosen-one` | `events` |
| builds every choice anew | `select-own-option-reworded-touches-one` | `touched` |
| builds every choice anew | `select-own-option-added-touches-one` | `touched` |
| builds every choice anew | `select-own-option-removed-touches-one` | `touched` |
| builds every choice anew | `select-own-option-turned-off-touches-one` | `touched` |
| builds every choice anew | `select-own-content-written-anew-touches-one` | `touched` |
| builds every choice anew | `select-one-choice-changed-touches-one` | `touched` |
| sends no input event for a choice | `select-chosen-own-option-turned-off` | `events` |
| sends no input event for a choice | `select-chosen-own-option-moved` | `events` |
| sends no input event for a choice | `select-own-option-moved-before-the-chosen-one` | `events` |
| calls a filled required field wrong after it was left | `select-required-empty-first-choice` | `readings` |
| calls a filled required field wrong after it was left | `select-required-empty-choice-that-is-not-first` | `invalid` |
| does not follow content written anew | `select-own-content-written-anew-touches-one` | `list` `touched` |
| loses its control when the content is written anew | `select-own-content-written-anew-touches-one` | `list` `touched` |
| keeps a day or time that does not exist | `date-impossible-day-as-attribute` | `value` `typed` `warned` |
| keeps a day or time that does not exist | `date-impossible-month-as-property` | `value` `typed` `warned` |
| keeps a day or time that does not exist | `time-impossible-hour-as-attribute` | `value` `typed` `warned` |
| keeps a day or time that does not exist | `time-impossible-minute-as-property` | `value` `typed` `warned` |
| keeps a day or time that does not exist | `datetime-impossible-day-as-attribute` | `value` `typed` `warned` |
| keeps a day or time that does not exist | `datetime-impossible-hour-as-property` | `value` `typed` `warned` |
| rolls a day or time that does not exist over | `date-impossible-day-as-attribute` | `value` `typed` `warned` |
| rolls a day or time that does not exist over | `date-impossible-month-as-property` | `value` `typed` `warned` |
| rolls a day or time that does not exist over | `time-impossible-hour-as-attribute` | `value` `typed` `warned` |
| rolls a day or time that does not exist over | `time-impossible-minute-as-property` | `value` `typed` `warned` |
| rolls a day or time that does not exist over | `datetime-impossible-day-as-attribute` | `value` `typed` `warned` |
| rolls a day or time that does not exist over | `datetime-impossible-hour-as-property` | `value` `typed` `warned` |
| compares a limit that does not exist as text | `date-impossible-min` | `invalid` `valid` `checkPasses` |
| compares a limit that does not exist as text | `date-impossible-max` | `invalid` `valid` `checkPasses` |
| compares a limit that does not exist as text | `time-impossible-min` | `invalid` `valid` `checkPasses` |
| compares a limit that does not exist as text | `datetime-impossible-max` | `invalid` `valid` `checkPasses` |
| rolls a limit that does not exist over | `date-impossible-min` | `invalid` `valid` `checkPasses` |
| rolls a limit that does not exist over | `date-impossible-max` | `invalid` `valid` `checkPasses` |
| rolls a limit that does not exist over | `time-impossible-min` | `invalid` `valid` `checkPasses` |
| rolls a limit that does not exist over | `time-impossible-max` | `invalid` `valid` `checkPasses` |
| takes a time limit by its whole hour | `time-steps-from-a-min-with-minutes` | `readings` `invalid` `text` `descriptionHas` |
| takes a time limit by its whole hour | `time-before-a-min-with-minutes` | `invalid` `text` `descriptionHas` |
| takes a time limit by its whole hour | `time-on-steps-and-past-max` | `readings` `text` `descriptionHas` |
| counts the steps of a time from the whole hour | `time-steps-from-a-min-with-minutes` | `readings` `invalid` `text` `descriptionHas` |
| counts the steps of a time from the whole hour | `time-on-steps-and-past-max` | `readings` |
| does not call a day between two steps wrong | `date-between-two-steps` | `invalid` `text` `descriptionHas` |
| ignores the step of a date and time | `datetime-between-two-steps` | `invalid` `text` `descriptionHas` |
| says that a half entry is valid | `time-half-entered` | `valid` `checkPasses` |
| says that a half entry is valid | `datetime-half-entered` | `valid` `checkPasses` |
| says that a half entry is valid | `date-half-entered-is-not-valid` | `valid` `checkPasses` |
| gives the page a half entry as a value | `date-words-change-while-in-field` | `readings` |
| gives the page a half entry as a value | `date-half-entered` | `readings` |
| gives the page a half entry as a value | `date-half-entered-required` | `readings` |
| gives the page a half entry as a value | `date-half-entered-not-left` | `value` |
| gives the page a half entry as a value | `date-limit-comes-while-half-entered` | `readings` |
| gives the page a half entry as a value | `time-half-entered` | `value` |
| gives the page a half entry as a value | `datetime-half-entered` | `value` |
| gives the page a half entry as a value | `date-half-entered-is-not-valid` | `value` |
| gives the page a half entry as a value | `span-limit-comes-while-from-is-half-entered` | `values` |
| does not follow an option that the page turns off | `select-chosen-own-option-turned-off` | `list` |
| does not follow an option that the page turns off | `select-own-option-turned-off-touches-one` | `list` `touched` |
| goes back to the start when the chosen option is turned off | `select-chosen-own-option-turned-off` | `value` `shown` |
| does not follow an option that the page moves | `select-chosen-own-option-moved` | `list` |
| does not follow an option that the page moves | `select-own-option-moved-before-the-chosen-one` | `list` |
| keeps the choice by its place when options move | `select-chosen-own-option-moved` | `value` `shown` |
| keeps the choice by its place when options move | `select-own-option-moved-before-the-chosen-one` | `value` `shown` |
| rewrites every choice in place | `select-own-option-reworded-touches-one` | `touched` |
| rewrites every choice in place | `select-own-option-added-touches-one` | `touched` |
| rewrites every choice in place | `select-own-option-removed-touches-one` | `touched` |
| rewrites every choice in place | `select-own-option-turned-off-touches-one` | `touched` |
| rewrites every choice in place | `select-own-content-written-anew-touches-one` | `touched` |
| rewrites every choice in place | `select-one-choice-changed-touches-one` | `touched` |
| says nothing about a missing choice in German | `select-required-words-there-in-german` | `wordsOfItsOwn` |
| takes an empty first choice as filled in | `select-required-empty-first-choice` | `readings` `valid` `checkPasses` `invalid` `text` `descriptionHas` |
| takes every empty value as not filled in | `select-required-empty-choice-that-is-not-first` | `valid` `checkPasses` `invalid` |
| calls an empty first choice not valid though it is not required | `select-empty-first-choice-not-required` | `valid` `checkPasses` |
| reads the name of a group as markup | `select-group-name-markup-stays-words` | `list` |
| reads the placeholder as markup | `select-placeholder-markup-stays-words` | `shown` |
| drops the attributes it does not know | `other-attributes-come-change-and-go` | `readings` `onInput` |
| drops the attributes it does not know | `number-other-attributes-come-change-and-go` | `readings` `onInput` |
| drops the attributes it does not know | `area-other-attributes-come-change-and-go` | `readings` `onInput` |
| gives the input an unknown attribute only at the start | `other-attributes-reach-the-input` | `onInput` |
| gives the input an unknown attribute only at the start | `other-attributes-come-change-and-go` | `readings` `onInput` |
| gives the input an unknown attribute only at the start | `number-other-attributes-come-change-and-go` | `readings` `onInput` |
| gives the input an unknown attribute only at the start | `date-other-attributes-reach-the-input` | `onInput` |
| gives the input an unknown attribute only at the start | `select-other-attributes-reach-the-control` | `onInput` |
| gives the input an unknown attribute only at the start | `slider-words-change-while-in-field` | `onInput` |
| gives the input an unknown attribute only at the start | `area-other-attributes-reach-the-control` | `onInput` |
| gives the input an unknown attribute only at the start | `area-other-attributes-come-change-and-go` | `readings` `onInput` |
| never takes an unknown attribute off the input | `other-attributes-come-change-and-go` | `onInput` |
| never takes an unknown attribute off the input | `number-other-attributes-come-change-and-go` | `onInput` |
| never takes an unknown attribute off the input | `area-other-attributes-come-change-and-go` | `onInput` |
| keeps the first value of an unknown attribute | `other-attributes-reach-the-input` | `onInput` |
| keeps the first value of an unknown attribute | `other-attributes-come-change-and-go` | `readings` |
| keeps the first value of an unknown attribute | `number-other-attributes-come-change-and-go` | `readings` |
| keeps the first value of an unknown attribute | `date-other-attributes-reach-the-input` | `onInput` |
| keeps the first value of an unknown attribute | `select-other-attributes-reach-the-control` | `onInput` |
| keeps the first value of an unknown attribute | `slider-words-change-while-in-field` | `onInput` |
| keeps the first value of an unknown attribute | `area-other-attributes-reach-the-control` | `onInput` |
| keeps the first value of an unknown attribute | `area-other-attributes-come-change-and-go` | `readings` |
| loses a half-entered day when a limit changes | `date-min-comes-while-half-entered` | `readings` |
| loses a half-entered day when a limit changes | `time-step-comes-while-half-entered` | `readings` |
| loses a half-entered day when a limit changes | `date-limit-let-in-when-emptied` | `readings` |
| drops a limit that comes while a day is half entered | `date-min-comes-while-half-entered` | `invalid` `text` |
| drops a limit that comes while a day is half entered | `date-limit-let-in-when-emptied` | `limits` |
| gives the field no name | `slider-label-help-and-error-markup-stays-words` | `name` |
| hides every label | `slider-label-help-and-error-markup-stays-words` | `text` |
| drops the help while an error is shown | `slider-label-help-and-error-markup-stays-words` | `text` `descriptionHas` |
| does not describe the field with the error | `slider-label-help-and-error-markup-stays-words` | `descriptionHas` |
| does not tell that the field is wrong | `slider-error-of-the-page-is-not-its-validity` | `invalid` |
| does not show the value the page sets | `time-step-comes-while-half-entered` | `value` `text` |
| builds the input anew when words change | `date-min-comes-while-half-entered` | `readings` |
| builds the input anew when words change | `time-step-comes-while-half-entered` | `readings` |
| builds the input anew when words change | `date-limit-let-in-when-emptied` | `readings` |
| builds the input anew when words change | `slider-words-after-a-max-cuts-the-value` | `value` `told` `shownValue` |
| builds the input anew when words change | `slider-words-after-a-min-raises-the-value` | `value` `told` `shownValue` |
| builds the input anew when words change | `slider-words-after-a-step-moves-the-value` | `value` `told` `shownValue` |
| reads an empty field as 0 | `date-min-comes-while-half-entered` | `readings` |
| reads an empty field as 0 | `time-step-comes-while-half-entered` | `readings` |
| reads an empty field as 0 | `date-limit-let-in-when-emptied` | `readings` `value` |
| does not pass on badInput | `date-min-comes-while-half-entered` | `readings` |
| does not pass on badInput | `time-step-comes-while-half-entered` | `readings` |
| does not pass on badInput | `date-limit-let-in-when-emptied` | `readings` |
| does not call no number wrong | `date-min-comes-while-half-entered` | `readings` |
| does not call no number wrong | `time-step-comes-while-half-entered` | `readings` |
| raises a small number to min | `date-min-comes-while-half-entered` | `value` `invalid` `text` |
| does not call a number between two steps wrong | `time-step-comes-while-half-entered` | `invalid` |
| does not say what is allowed below min | `date-min-comes-while-half-entered` | `text` |
| does not say what is allowed between steps | `time-step-comes-while-half-entered` | `text` |
| loses a half-entered value when words change | `date-min-comes-while-half-entered` | `readings` |
| loses a half-entered value when words change | `time-step-comes-while-half-entered` | `readings` |
| loses a half-entered value when words change | `date-limit-let-in-when-emptied` | `readings` |
| reads a day as it is written on the screen | `date-min-comes-while-half-entered` | `value` |
| writes the month as a number | `date-min-comes-while-half-entered` | `text` |
| does not take a limit that the page changes | `date-min-comes-while-half-entered` | `invalid` `text` |
| does not take a limit that the page changes | `date-limit-let-in-when-emptied` | `limits` |
| does not take a limit that the page changes | `slider-words-after-a-max-cuts-the-value` | `value` `told` `shownValue` |
| does not take a limit that the page changes | `slider-words-after-a-min-raises-the-value` | `value` `told` `shownValue` |
| stays wrong once it was wrong | `date-limit-let-in-when-emptied` | `invalid` |
| reads the label as markup | `slider-label-help-and-error-markup-stays-words` | `name` `text` |
| reads the help as markup | `slider-label-help-and-error-markup-stays-words` | `text` `descriptionHas` |
| reads the error as markup | `slider-label-help-and-error-markup-stays-words` | `text` `descriptionHas` |
| reads the value of a slider as text | `slider-words-after-a-max-cuts-the-value` | `value` |
| reads the value of a slider as text | `slider-words-after-a-min-raises-the-value` | `value` |
| reads the value of a slider as text | `slider-words-after-a-step-moves-the-value` | `value` |
| reads the value of a slider as text | `slider-given-outside-its-limits-is-valid` | `value` |
| keeps a value outside the limits | `slider-words-after-a-max-cuts-the-value` | `value` `told` `shownValue` |
| keeps a value outside the limits | `slider-words-after-a-min-raises-the-value` | `value` `told` `shownValue` |
| keeps a value outside the limits | `slider-given-outside-its-limits-is-valid` | `value` |
| keeps a value between two steps | `slider-words-after-a-step-moves-the-value` | `value` `told` `shownValue` |
| does not show the words | `slider-words-after-a-max-cuts-the-value` | `readings` `shownValue` |
| does not show the words | `slider-words-after-a-min-raises-the-value` | `readings` `shownValue` |
| does not show the words | `slider-words-after-a-step-moves-the-value` | `readings` `shownValue` |
| does not show the words | `slider-plain-words-with-markup-stay-words` | `shownValue` |
| tells the number though the page gives words | `slider-words-after-a-max-cuts-the-value` | `readings` `told` |
| tells the number though the page gives words | `slider-words-after-a-min-raises-the-value` | `readings` `told` |
| tells the number though the page gives words | `slider-words-after-a-step-moves-the-value` | `readings` `told` |
| tells the number though the page gives words | `slider-plain-words-with-markup-stay-words` | `told` |
| shows the number though the page gives words | `slider-words-after-a-max-cuts-the-value` | `readings` `shownValue` |
| shows the number though the page gives words | `slider-words-after-a-min-raises-the-value` | `readings` `shownValue` |
| shows the number though the page gives words | `slider-words-after-a-step-moves-the-value` | `readings` `shownValue` |
| shows the number though the page gives words | `slider-plain-words-with-markup-stay-words` | `shownValue` |
| tells the words of the value before | `slider-words-after-a-max-cuts-the-value` | `told` `shownValue` |
| tells the words of the value before | `slider-words-after-a-min-raises-the-value` | `told` `shownValue` |
| tells the words of the value before | `slider-words-after-a-step-moves-the-value` | `told` `shownValue` |
| keeps the words after the page sets the value | `slider-words-after-a-max-cuts-the-value` | `told` `shownValue` |
| keeps the words after the page sets the value | `slider-words-after-a-min-raises-the-value` | `told` `shownValue` |
| keeps the words after the page sets the value | `slider-words-after-a-step-moves-the-value` | `told` `shownValue` |
| gives the function the value as text | `slider-words-after-a-max-cuts-the-value` | `readings` `told` `shownValue` |
| gives the function the value as text | `slider-words-after-a-min-raises-the-value` | `readings` `told` `shownValue` |
| gives the function the value as text | `slider-words-after-a-step-moves-the-value` | `readings` `told` `shownValue` |
| reads the words for the value as markup | `slider-plain-words-with-markup-stay-words` | `told` `shownValue` |
| keeps a value above a max that falls | `slider-words-after-a-max-cuts-the-value` | `value` `told` `shownValue` |
| starts in the middle again when a limit changes | `slider-words-after-a-max-cuts-the-value` | `value` `told` `shownValue` |
| starts in the middle again when a limit changes | `slider-words-after-a-min-raises-the-value` | `value` `told` `shownValue` |
| gives the page a half entry as a value | `date-min-comes-while-half-entered` | `readings` |
| gives the page a half entry as a value | `time-step-comes-while-half-entered` | `readings` |
| gives the page a half entry as a value | `date-limit-let-in-when-emptied` | `readings` |
| loses a half-entered day when min comes | `date-min-comes-while-half-entered` | `readings` |
| loses a half-entered day when step comes | `time-step-comes-while-half-entered` | `readings` |
| keeps holding a limit after the day is filled in | `date-limit-comes-while-half-entered` | `invalid` `text` |
| keeps holding a limit after the day is filled in | `date-min-comes-while-half-entered` | `invalid` `text` |
| keeps holding a limit after the field is emptied | `date-limit-let-in-when-emptied` | `limits` |
| keeps holding a limit after the page writes the value | `time-step-comes-while-half-entered` | `invalid` `text` |
| keeps the words after a new max moves the value | `slider-words-after-a-max-cuts-the-value` | `told` `shownValue` |
| keeps the words after a new min moves the value | `slider-words-after-a-min-raises-the-value` | `told` `shownValue` |
| keeps the words after a new step moves the value | `slider-words-after-a-step-moves-the-value` | `told` `shownValue` |
| reads a plain text of words as markup | `slider-plain-words-with-markup-stay-words` | `told` `shownValue` |
| calls a slider given a value outside its limits invalid | `slider-given-outside-its-limits-is-valid` | `valid` `answers` `invalidEvents` |
| takes the error of the page as the validity of a slider | `slider-error-of-the-page-is-not-its-validity` | `valid` `answers` `invalidEvents` |
| does not pass checkValidity on to a slider | `slider-given-outside-its-limits-is-valid` | `answers` |
| does not pass checkValidity on to a slider | `slider-error-of-the-page-is-not-its-validity` | `answers` |
| does not pass reportValidity on to a slider | `slider-given-outside-its-limits-is-valid` | `answers` |
| does not pass reportValidity on to a slider | `slider-error-of-the-page-is-not-its-validity` | `answers` |
| sends an invalid event at a check of a valid slider | `slider-given-outside-its-limits-is-valid` | `invalidEvents` |
| sends an invalid event at a check of a valid slider | `slider-error-of-the-page-is-not-its-validity` | `invalidEvents` |
| moves the focus to a valid slider at reportValidity | `slider-given-outside-its-limits-is-valid` | `focused` |
| moves the focus to a valid slider at reportValidity | `slider-error-of-the-page-is-not-its-validity` | `focused` |
| complains while a day is typed | `time-typed-past-max-not-left` | `invalid` `noText` |
| sends the value under another name | `time-read-only-later` | `sent` |
| sends the value under another name | `datetime-read-only-later` | `sent` |
| sends the value under another name | `select-reset-goes-back-to-the-selected` | `sent` |
| sends the value under another name | `select-reset-goes-back-to-the-first-that-is-not-off` | `sent` |
| reads every type as text | `known-types-are-kept` | `readings` `inputType` |
| says that the check passes | `text-field-reports-its-check` | `answers` `focused` |
| says that the check passes | `number-field-reports-its-check` | `answers` `focused` |
| says that the check passes | `date-field-reports-its-check` | `answers` `focused` |
| says that the check passes | `select-field-reports-its-check` | `answers` `focused` |
| says that the check passes | `area-reports-its-check` | `answers` `focused` |
| says that the check passes | `date-check-by-the-page-shows-nothing` | `formChecks` |
| says that the check passes | `area-check-by-the-page-shows-nothing` | `formChecks` |
| shows a label that is to be hidden | `time-label-hidden` | `labelSeen` |
| shows a label that is to be hidden | `datetime-label-hidden` | `labelSeen` |
| shows a label that is to be hidden | `select-label-hidden` | `labelSeen` |
| names a hidden label to nobody | `time-label-hidden` | `name` |
| names a hidden label to nobody | `datetime-label-hidden` | `name` |
| names a hidden label to nobody | `select-label-hidden` | `name` |
| does not warn about a missing label | `time-label-missing` | `warned` |
| does not warn about a missing label | `datetime-label-missing` | `warned` |
| names the field after its placeholder | `area-placeholder-beside-a-label` | `name` |
| does not tell that it is required | `time-required-not-wrong-at-start` | `requiredTold` |
| does not tell that it is required | `datetime-required-not-wrong-at-start` | `requiredTold` |
| shows no sign of required | `time-required-not-wrong-at-start` | `requiredSeen` |
| shows no sign of required | `datetime-required-not-wrong-at-start` | `requiredSeen` |
| calls an empty required field wrong at once | `date-check-by-the-page-shows-nothing` | `invalid` |
| calls an empty required field wrong at once | `area-check-by-the-page-shows-nothing` | `invalid` |
| calls an empty required field wrong at once | `time-required-not-wrong-at-start` | `invalid` |
| calls an empty required field wrong at once | `datetime-required-not-wrong-at-start` | `invalid` |
| does not show the value the page sets | `select-empty-value-set-by-the-page` | `value` `shown` `sent` |
| sends no change event | `slider-min-rises-during-a-pull` | `events` |
| sends change twice | `slider-min-rises-during-a-pull` | `events` |
| builds the input anew when words change | `time-disabled-later` | `value` |
| builds the input anew when words change | `time-read-only-later` | `value` `sent` |
| builds the input anew when words change | `datetime-disabled-later` | `value` |
| builds the input anew when words change | `datetime-read-only-later` | `value` `sent` |
| builds the input anew when words change | `slider-min-falls-below-the-value` | `value` `thumbAt` |
| builds the input anew when words change | `slider-min-rises-during-a-pull` | `readings` |
| lets a read-only field be typed in | `time-read-only-later` | `value` `sent` |
| lets a read-only field be typed in | `datetime-read-only-later` | `value` `sent` |
| does not send a read-only field | `time-read-only-later` | `sent` |
| does not send a read-only field | `datetime-read-only-later` | `sent` |
| sends a disabled field | `time-disabled-later` | `sent` |
| sends a disabled field | `datetime-disabled-later` | `sent` |
| lets a disabled field take the focus | `time-disabled-later` | `focused` |
| lets a disabled field take the focus | `datetime-disabled-later` | `focused` |
| does not take the arrow keys | `slider-words-stay-hidden-after-a-key` | `value` `told` |
| reads a day as it is written on the screen | `datetime-disabled-later` | `value` |
| reads a day as it is written on the screen | `datetime-read-only-later` | `readings` `value` |
| sends the value with a zone | `time-disabled-later` | `readings` |
| sends the value with a zone | `time-read-only-later` | `sent` |
| sends the value with a zone | `datetime-disabled-later` | `readings` |
| sends the value with a zone | `datetime-read-only-later` | `sent` |
| does not take a limit that the page changes | `slider-min-falls-below-the-value` | `thumbAt` `limits` |
| does not take a limit that the page changes | `slider-min-rises-during-a-pull` | `limits` |
| lets the own options win over the property | `select-property-wins-when-own-options-change` | `readings` `list` `value` |
| mixes the own options and the property | `select-property-wins-when-own-options-change` | `readings` `list` `value` |
| does not take the options property | `select-property-wins-when-own-options-change` | `readings` `list` `value` |
| does not take the options of the page | `select-own-option-turned-on` | `readings` `list` `value` `shown` |
| does not take the options of the page | `select-empty-value-set-by-the-page` | `value` `shown` `sent` |
| does not take the options of the page | `select-reset-goes-back-to-the-selected` | `readings` `value` `shown` `sent` |
| does not take the options of the page | `select-reset-goes-back-to-the-first-that-is-not-off` | `readings` `value` `shown` `sent` |
| offers a choice that is off | `select-own-option-turned-on` | `readings` |
| offers a choice that is off | `select-reset-goes-back-to-the-first-that-is-not-off` | `value` `shown` `sent` |
| leaves the options of the page seen and told | `select-property-wins-when-own-options-change` | `stray` |
| takes the first choice though there is a placeholder | `select-field-reports-its-check` | `answers` `focused` |
| takes the first choice though it is off | `select-reset-goes-back-to-the-first-that-is-not-off` | `value` `shown` `sent` |
| keeps the choice when the form is reset | `select-reset-goes-back-to-the-selected` | `value` `shown` `sent` |
| keeps the choice when the form is reset | `select-reset-goes-back-to-the-first-that-is-not-off` | `value` `shown` `sent` |
| keeps a choice that is gone | `select-property-wins-when-own-options-change` | `value` |
| draws the thumb away from the value | `slider-min-falls-below-the-value` | `thumbAt` |
| reads the value of a slider as text | `slider-words-stay-hidden-after-a-key` | `value` |
| reads the value of a slider as text | `slider-min-falls-below-the-value` | `value` |
| reads the value of a slider as text | `slider-min-rises-during-a-pull` | `readings` `value` |
| tells the number though the page gives words | `slider-words-stay-hidden-after-a-key` | `told` |
| shows the words though they are to be hidden | `slider-words-stay-hidden-after-a-key` | `shownValue` |
| does not tell the words that are hidden from sight | `slider-words-stay-hidden-after-a-key` | `told` |
| tells the words of the value before | `slider-words-stay-hidden-after-a-key` | `told` |
| keeps the words after a key | `slider-words-stay-hidden-after-a-key` | `told` |
| gives the function the value as text | `slider-words-stay-hidden-after-a-key` | `told` |
| sends change for each value of a pull | `slider-min-rises-during-a-pull` | `events` |
| sends input only when a pull ends | `slider-min-rises-during-a-pull` | `events` |
| sends events when the page changes a limit | `slider-min-falls-below-the-value` | `events` |
| sends events when the page changes a limit | `slider-min-rises-during-a-pull` | `events` |
| starts in the middle again when a limit changes | `slider-min-falls-below-the-value` | `value` `thumbAt` |
| starts in the middle again when a limit changes | `slider-min-rises-during-a-pull` | `readings` |
| drops the focus when a limit changes | `slider-min-falls-below-the-value` | `focused` |
| drops the focus when a limit changes | `slider-min-rises-during-a-pull` | `focused` |
| cuts a pull off when a limit changes | `slider-min-rises-during-a-pull` | `value` `events` |
| grows after the reader has pulled it | `area-pulled-height-stays-when-the-place-changes` | `lines` |
| shrinks after the reader has pulled it | `area-pulled-height-stays-when-the-place-changes` | `readings` |
| cannot be pulled higher | `area-pulled-height-stays-when-the-place-changes` | `readings` `lines` |
| joins the lines in what it sends | `area-blanks-from-the-attribute-stay` | `sent` |
| trims the start of the value | `area-blanks-from-the-attribute-stay` | `value` `sent` |
| trims the end of the value | `area-blanks-from-the-attribute-stay` | `value` `sent` |
| tells the page no selection | `area-page-sets-a-selection` | `readings` |
| does not pass on the cursor place that the page sets | `area-page-sets-a-selection` | `readings` `typed` |
| keeps holding a limit after the reader lets go | `slider-min-rises-during-a-pull` | `limits` |
| takes a check by the page for a try to send | `date-check-by-the-page-shows-nothing` | `invalid` |
| takes a check by the page for a try to send | `area-check-by-the-page-shows-nothing` | `invalid` |
| shows what is missing at a check by the page though the field is not told wrong | `check-by-the-page-shows-nothing` | `ownWordsSeen` `ownWordsTold` |
| shows what is missing at a check by the page though the field is not told wrong | `date-check-by-the-page-shows-nothing` | `ownWordsSeen` `ownWordsTold` |
| shows what is missing at a check by the page though the field is not told wrong | `area-check-by-the-page-shows-nothing` | `ownWordsSeen` `ownWordsTold` |
| knows no type but text and email | `known-types-are-kept` | `readings` `inputType` |
| does not pass checkValidity on to a field | `text-field-reports-its-check` | `answers` |
| does not pass checkValidity on to a field | `number-field-reports-its-check` | `answers` |
| does not pass checkValidity on to a field | `date-field-reports-its-check` | `answers` |
| does not pass checkValidity on to a field | `select-field-reports-its-check` | `answers` |
| does not pass checkValidity on to a field | `area-reports-its-check` | `answers` |
| does not pass reportValidity on to a field | `text-field-reports-its-check` | `answers` `focused` |
| does not pass reportValidity on to a field | `number-field-reports-its-check` | `answers` `focused` |
| does not pass reportValidity on to a field | `date-field-reports-its-check` | `answers` `focused` |
| does not pass reportValidity on to a field | `select-field-reports-its-check` | `answers` `focused` |
| does not pass reportValidity on to a field | `area-reports-its-check` | `answers` `focused` |
| only checks at reportValidity and tells the reader nothing | `text-field-reports-its-check` | `focused` |
| only checks at reportValidity and tells the reader nothing | `number-field-reports-its-check` | `focused` |
| only checks at reportValidity and tells the reader nothing | `date-field-reports-its-check` | `focused` |
| only checks at reportValidity and tells the reader nothing | `select-field-reports-its-check` | `focused` |
| only checks at reportValidity and tells the reader nothing | `area-reports-its-check` | `focused` |
| tells the reader at checkValidity | `text-field-reports-its-check` | `readings` |
| tells the reader at checkValidity | `number-field-reports-its-check` | `readings` |
| tells the reader at checkValidity | `date-field-reports-its-check` | `readings` |
| tells the reader at checkValidity | `select-field-reports-its-check` | `readings` |
| tells the reader at checkValidity | `area-reports-its-check` | `readings` |
| takes no required on a time or date and time field | `time-required-not-wrong-at-start` | `requiredTold` `requiredSeen` |
| takes no required on a time or date and time field | `datetime-required-not-wrong-at-start` | `requiredTold` `requiredSeen` |
| takes no disabled on a time or date and time field | `time-disabled-later` | `sent` `focused` `value` |
| takes no disabled on a time or date and time field | `datetime-disabled-later` | `sent` `focused` `value` |
| takes no readonly on a time or date and time field | `time-read-only-later` | `value` `sent` |
| takes no readonly on a time or date and time field | `datetime-read-only-later` | `value` `sent` |
| shows a hidden label on a time or date and time field | `time-label-hidden` | `labelSeen` |
| shows a hidden label on a time or date and time field | `datetime-label-hidden` | `labelSeen` |
| does not warn about a missing label on a time or date and time field | `time-label-missing` | `warned` |
| does not warn about a missing label on a time or date and time field | `datetime-label-missing` | `warned` |
| complains while a time is typed | `time-typed-past-max-not-left` | `invalid` `noText` |
| shows the hidden label of a select field | `select-label-hidden` | `labelSeen` |
| takes the own options again once the page changes them | `select-property-wins-when-own-options-change` | `list` `value` |
| does not follow an option that the page turns on | `select-own-option-turned-on` | `list` `value` `shown` |
| takes an empty value that the page sets for none | `select-empty-value-set-by-the-page` | `value` `shown` `sent` |
| forgets at a reset the option that was marked selected | `select-reset-goes-back-to-the-selected` | `value` `shown` `sent` |
| goes to the first choice at a reset though it is off | `select-reset-goes-back-to-the-first-that-is-not-off` | `value` `shown` `sent` |
| shows the words again at the next value though they are hidden | `slider-words-stay-hidden-after-a-key` | `shownValue` |
| keeps the place of the thumb when min falls | `slider-lower-limits-and-value-in-one-turn` | `value` `thumbAt` |
| keeps the place of the thumb when min falls | `slider-min-falls-below-the-value` | `value` `thumbAt` |
| cuts a pull off when min moves | `slider-min-rises-during-a-pull` | `value` `events` |
| names a text area after its placeholder | `area-placeholder-beside-a-label` | `name` |
| fits anew after a pull when the width changes | `area-pulled-height-stays-when-the-place-changes` | `readings` |
| fits anew after a pull when the typeface arrives | `area-pulled-height-stays-when-the-place-changes` | `readings` |
| trims the value that the attribute gives | `area-blanks-from-the-attribute-stay` | `value` `typed` `sent` |
| sets only the cursor when the page sets a selection | `area-page-sets-a-selection` | `readings` `typed` |
| draws the thumb away from the value | `slider-with-decimals-reaches-its-end` | `thumbAt` |
| reads the value of a slider as text | `slider-with-decimals-reaches-its-end` | `value` |
| loses the last step of a slider with decimals | `slider-with-decimals-reaches-its-end` | `value` `thumbAt` `sent` |
| says an invalid input is valid | `date-before-min-in-a-year-before-100` | `valid` |
| says that the check passes | `date-before-min-in-a-year-before-100` | `checkPasses` |
| raises a small number to min | `date-before-min-in-a-year-before-100` | `value` `typed` `invalid` `valid` `checkPasses` |
| reads a day as it is written on the screen | `date-before-min-in-a-year-before-100` | `value` |
| shows what is missing at a check by the page to the eye only | `check-by-the-page-shows-nothing` | `ownWordsSeen` |
| shows what is missing at a check by the page to the eye only | `date-check-by-the-page-shows-nothing` | `ownWordsSeen` |
| shows what is missing at a check by the page to the eye only | `area-check-by-the-page-shows-nothing` | `ownWordsSeen` |
| tells what is missing at a check by the page to assistive technology only | `check-by-the-page-shows-nothing` | `ownWordsTold` |
| tells what is missing at a check by the page to assistive technology only | `date-check-by-the-page-shows-nothing` | `ownWordsTold` |
| tells what is missing at a check by the page to assistive technology only | `area-check-by-the-page-shows-nothing` | `ownWordsTold` |
| takes a year before 100 for one of the nineteen hundreds | `date-before-min-in-a-year-before-100` | `invalid` |
| puts the old words back while the pull goes on, once the page has heard input | `slider-words-heard-during-a-pull` | `readings` |
| sends the value under another name | `switched-off-and-on-while-typing` | `sent` |
| reads every type as text | `type-changes-while-typing` | `inputType` |
| hides every label | `settings-change-while-typing` | `readings` |
| shows a label that is to be hidden | `settings-change-while-typing` | `labelSeen` |
| does not tell that it is required | `settings-change-while-typing` | `requiredTold` |
| builds the input anew when words change | `settings-change-while-typing` | `typed` `caret` |
| builds the input anew when words change | `number-settings-change-while-typing` | `typed` |
| builds the input anew when words change | `switched-off-and-on-while-typing` | `typed` `caret` `sent` |
| builds the input anew when words change | `type-changes-while-typing` | `typed` `caret` |
| moves the cursor to the end when words change | `settings-change-while-typing` | `caret` |
| moves the cursor to the end when words change | `switched-off-and-on-while-typing` | `caret` |
| moves the cursor to the end when words change | `type-changes-while-typing` | `caret` |
| sends a disabled field | `switched-off-and-on-while-typing` | `readings` |
| does not take a limit that the page changes | `number-settings-change-while-typing` | `limits` |
| knows no type but text and email | `type-changes-while-typing` | `inputType` |
| tells the new value only when it is let go | `slider-words-heard-during-a-pull` | `heard` `readings` |
| moves the cursor to the end when the field becomes required | `settings-change-while-typing` | `caret` |
| writes the number anew when a limit changes | `number-settings-change-while-typing` | `typed` |
| loses what is typed when it is switched off | `switched-off-and-on-while-typing` | `typed` `caret` `sent` |
| loses what is typed when it is switched off | `date-disabled-later` | `value` |
| loses what is typed when it is switched off | `area-disabled-later` | `typed` |
| loses what is typed when it is switched off | `time-disabled-later` | `value` |
| loses what is typed when it is switched off | `datetime-disabled-later` | `value` |
| moves the cursor to the end when the type changes | `type-changes-while-typing` | `caret` |
| takes a step below a millionth for none | `a-very-small-step` | `value` |
| sends events when the page sets the value | `slider-value-then-max-property-in-one-turn` | `events` |
| sends events when the page sets the value | `slider-max-property-then-value-in-one-turn` | `events` |
| sends events when the page sets the value | `slider-value-then-min-property-in-one-turn` | `events` |
| sends events when the page sets the value | `slider-value-then-step-property-in-one-turn` | `events` |
| sends events when the page sets the value | `slider-fractions-set-as-properties` | `events` |
| does not show the value the page sets | `date-year-0000-as-property` | `warned` |
| does not show the value the page sets | `datetime-year-0000-as-property` | `warned` |
| does not show the value the page sets | `date-in-year-99` | `value` `typed` |
| does not show the value the page sets | `slider-value-then-max-property-in-one-turn` | `value` `thumbAt` |
| does not show the value the page sets | `slider-max-property-then-value-in-one-turn` | `value` `thumbAt` |
| does not show the value the page sets | `slider-value-then-min-property-in-one-turn` | `value` `thumbAt` |
| does not show the value the page sets | `slider-value-then-step-property-in-one-turn` | `value` `thumbAt` |
| does not show the value the page sets | `slider-fractions-set-as-properties` | `value` `thumbAt` |
| builds the input anew when words change | `slider-min-set-as-a-property` | `value` `thumbAt` |
| builds the input anew when words change | `slider-max-set-as-a-property` | `value` `thumbAt` |
| builds the input anew when words change | `slider-step-set-as-a-property` | `value` `thumbAt` |
| builds the input anew when words change | `slider-value-then-max-property-in-one-turn` | `value` `thumbAt` |
| builds the input anew when words change | `slider-value-then-min-property-in-one-turn` | `value` `thumbAt` |
| builds the input anew when words change | `slider-value-then-step-property-in-one-turn` | `value` `thumbAt` |
| reads an empty field as 0 | `date-year-0000-as-attribute` | `value` |
| reads an empty field as 0 | `date-year-0000-as-property` | `value` |
| reads an empty field as 0 | `datetime-year-0000-as-attribute` | `value` |
| reads an empty field as 0 | `datetime-year-0000-as-property` | `value` |
| keeps a text that is no day or time | `date-year-0000-as-attribute` | `value` `typed` |
| keeps a text that is no day or time | `date-year-0000-as-property` | `value` `typed` |
| keeps a text that is no day or time | `datetime-year-0000-as-attribute` | `value` `typed` |
| keeps a text that is no day or time | `datetime-year-0000-as-property` | `value` `typed` |
| does not warn about a text that is no day or time | `date-year-0000-as-attribute` | `warned` |
| does not warn about a text that is no day or time | `date-year-0000-as-property` | `warned` |
| does not warn about a text that is no day or time | `datetime-year-0000-as-attribute` | `warned` |
| does not warn about a text that is no day or time | `datetime-year-0000-as-property` | `warned` |
| reads a day as it is written on the screen | `date-max-in-year-0000` | `value` |
| reads a day as it is written on the screen | `datetime-max-in-year-0000` | `value` |
| reads a day as it is written on the screen | `date-in-year-1` | `value` |
| reads a day as it is written on the screen | `date-in-year-99` | `value` |
| reads a day as it is written on the screen | `datetime-in-year-1` | `value` |
| does not take a limit that the page changes | `slider-number-properties-give-the-settings` | `readings` `numberProperties` |
| does not take a limit that the page changes | `slider-min-set-as-a-property` | `numberProperties` `value` `thumbAt` `limits` |
| does not take a limit that the page changes | `slider-max-set-as-a-property` | `numberProperties` `value` `thumbAt` `limits` |
| does not take a limit that the page changes | `slider-value-then-max-property-in-one-turn` | `numberProperties` `value` `thumbAt` `limits` |
| does not take a limit that the page changes | `slider-max-property-then-value-in-one-turn` | `numberProperties` `value` `thumbAt` `limits` |
| does not take a limit that the page changes | `slider-value-then-min-property-in-one-turn` | `numberProperties` `value` `thumbAt` `limits` |
| does not take a limit that the page changes | `slider-fractions-set-as-properties` | `numberProperties` `thumbAt` `limits` |
| draws the thumb away from the value | `slider-min-set-as-a-property` | `thumbAt` |
| draws the thumb away from the value | `slider-max-set-as-a-property` | `thumbAt` |
| draws the thumb away from the value | `slider-step-set-as-a-property` | `thumbAt` |
| draws the thumb away from the value | `slider-value-then-max-property-in-one-turn` | `thumbAt` |
| draws the thumb away from the value | `slider-max-property-then-value-in-one-turn` | `thumbAt` |
| draws the thumb away from the value | `slider-value-then-min-property-in-one-turn` | `thumbAt` |
| draws the thumb away from the value | `slider-value-then-step-property-in-one-turn` | `thumbAt` |
| draws the thumb away from the value | `slider-fractions-set-as-properties` | `thumbAt` |
| reads the value of a slider as text | `slider-number-properties-without-settings` | `value` |
| reads the value of a slider as text | `slider-min-set-as-a-property` | `readings` `value` |
| reads the value of a slider as text | `slider-max-set-as-a-property` | `readings` `value` |
| reads the value of a slider as text | `slider-step-set-as-a-property` | `readings` `value` |
| reads the value of a slider as text | `slider-value-then-max-property-in-one-turn` | `readings` `value` |
| reads the value of a slider as text | `slider-max-property-then-value-in-one-turn` | `readings` `value` |
| reads the value of a slider as text | `slider-value-then-min-property-in-one-turn` | `readings` `value` |
| reads the value of a slider as text | `slider-value-then-step-property-in-one-turn` | `readings` `value` |
| reads the value of a slider as text | `slider-fractions-set-as-properties` | `value` |
| starts a slider without a value at its min | `slider-number-properties-without-settings` | `value` |
| keeps a value outside the limits | `slider-min-set-as-a-property` | `value` |
| keeps a value outside the limits | `slider-max-set-as-a-property` | `value` |
| keeps a value between two steps | `slider-step-set-as-a-property` | `value` |
| cuts a value to the limit of before | `slider-value-then-max-property-in-one-turn` | `value` `thumbAt` |
| cuts a value to the limit of before | `slider-value-then-min-property-in-one-turn` | `value` `thumbAt` |
| cuts a value to the limit of before | `slider-value-then-step-property-in-one-turn` | `value` |
| sends events when the page changes a limit | `slider-number-properties-give-the-settings` | `events` |
| sends events when the page changes a limit | `slider-min-set-as-a-property` | `events` |
| sends events when the page changes a limit | `slider-max-set-as-a-property` | `events` |
| sends events when the page changes a limit | `slider-value-then-max-property-in-one-turn` | `events` |
| sends events when the page changes a limit | `slider-max-property-then-value-in-one-turn` | `events` |
| sends events when the page changes a limit | `slider-value-then-min-property-in-one-turn` | `events` |
| sends events when the page changes a limit | `slider-fractions-set-as-properties` | `events` |
| moves the value to the end when max grows | `slider-value-then-max-property-in-one-turn` | `value` `thumbAt` |
| keeps a value above a max that falls | `slider-max-set-as-a-property` | `value` |
| starts in the middle again when a limit changes | `slider-min-set-as-a-property` | `value` `thumbAt` |
| starts in the middle again when a limit changes | `slider-max-set-as-a-property` | `value` `thumbAt` |
| starts in the middle again when a limit changes | `slider-value-then-max-property-in-one-turn` | `value` `thumbAt` |
| starts in the middle again when a limit changes | `slider-value-then-min-property-in-one-turn` | `value` `thumbAt` |
| keeps a day or time that does not exist | `date-year-0000-as-attribute` | `value` `typed` `warned` |
| keeps a day or time that does not exist | `date-year-0000-as-property` | `value` `typed` `warned` |
| keeps a day or time that does not exist | `datetime-year-0000-as-attribute` | `value` `typed` `warned` |
| keeps a day or time that does not exist | `datetime-year-0000-as-property` | `value` `typed` `warned` |
| rolls a day or time that does not exist over | `date-year-0000-as-attribute` | `value` `typed` `warned` |
| rolls a day or time that does not exist over | `date-year-0000-as-property` | `value` `typed` `warned` |
| rolls a day or time that does not exist over | `datetime-year-0000-as-attribute` | `value` `typed` `warned` |
| rolls a day or time that does not exist over | `datetime-year-0000-as-property` | `value` `typed` `warned` |
| compares a limit that does not exist as text | `date-max-in-year-0000` | `invalid` `valid` `checkPasses` |
| compares a limit that does not exist as text | `datetime-max-in-year-0000` | `invalid` `valid` `checkPasses` |
| rolls a limit that does not exist over | `date-max-in-year-0000` | `invalid` `valid` `checkPasses` |
| rolls a limit that does not exist over | `datetime-max-in-year-0000` | `invalid` `valid` `checkPasses` |
| takes a year before 100 for one of the nineteen hundreds | `date-in-year-1` | `value` `typed` `warned` |
| takes a year before 100 for one of the nineteen hundreds | `date-in-year-99` | `value` `typed` `warned` |
| takes a year before 100 for one of the nineteen hundreds | `datetime-in-year-1` | `value` `typed` `warned` |
| keeps the place of the thumb when min falls | `slider-value-then-min-property-in-one-turn` | `value` `thumbAt` |
| takes year 0000 for a year in a day | `date-year-0000-as-attribute` | `value` `typed` `warned` |
| takes year 0000 for a year in a day | `date-year-0000-as-property` | `value` `typed` `warned` |
| takes year 0000 for a year in a day | `date-max-in-year-0000` | `invalid` `valid` `checkPasses` |
| takes year 0000 for a year in a date and time | `datetime-year-0000-as-attribute` | `value` `typed` `warned` |
| takes year 0000 for a year in a date and time | `datetime-year-0000-as-property` | `value` `typed` `warned` |
| takes year 0000 for a year in a date and time | `datetime-max-in-year-0000` | `invalid` `valid` `checkPasses` |
| does not take min set as a property | `slider-min-set-as-a-property` | `numberProperties` `value` `thumbAt` `limits` |
| does not take min set as a property | `slider-value-then-min-property-in-one-turn` | `numberProperties` `value` `thumbAt` `limits` |
| does not take min set as a property | `slider-fractions-set-as-properties` | `numberProperties` `limits` |
| does not take max set as a property | `slider-max-set-as-a-property` | `numberProperties` `value` `thumbAt` `limits` |
| does not take max set as a property | `slider-value-then-max-property-in-one-turn` | `numberProperties` `value` `thumbAt` `limits` |
| does not take max set as a property | `slider-max-property-then-value-in-one-turn` | `numberProperties` `value` `thumbAt` `limits` |
| does not take max set as a property | `slider-fractions-set-as-properties` | `numberProperties` `thumbAt` `limits` |
| does not take step set as a property | `slider-step-set-as-a-property` | `numberProperties` `value` |
| does not take step set as a property | `slider-value-then-step-property-in-one-turn` | `numberProperties` `value` |
| does not take step set as a property | `slider-fractions-set-as-properties` | `numberProperties` `value` |
| gives no default where a number property has no setting | `slider-number-properties-without-settings` | `numberProperties` |
| gives no default where a number property has no setting | `slider-min-set-as-a-property` | `readings` `numberProperties` |
| gives no default where a number property has no setting | `slider-max-set-as-a-property` | `readings` `numberProperties` |
| gives no default where a number property has no setting | `slider-step-set-as-a-property` | `readings` |
| gives no default where a number property has no setting | `slider-value-then-max-property-in-one-turn` | `numberProperties` |
| gives no default where a number property has no setting | `slider-max-property-then-value-in-one-turn` | `numberProperties` |
| gives no default where a number property has no setting | `slider-value-then-min-property-in-one-turn` | `numberProperties` |
| gives a number property as text | `slider-number-properties-without-settings` | `numberProperties` |
| gives a number property as text | `slider-number-properties-give-the-settings` | `readings` `numberProperties` |
| gives a number property as text | `slider-min-set-as-a-property` | `readings` `numberProperties` |
| gives a number property as text | `slider-max-set-as-a-property` | `readings` `numberProperties` |
| gives a number property as text | `slider-step-set-as-a-property` | `readings` `numberProperties` |
| gives a number property as text | `slider-value-then-max-property-in-one-turn` | `numberProperties` |
| gives a number property as text | `slider-max-property-then-value-in-one-turn` | `numberProperties` |
| gives a number property as text | `slider-value-then-min-property-in-one-turn` | `numberProperties` |
| gives a number property as text | `slider-value-then-step-property-in-one-turn` | `numberProperties` |
| gives a number property as text | `slider-fractions-set-as-properties` | `numberProperties` |
| keeps what a number property gave first | `slider-number-properties-give-the-settings` | `readings` `numberProperties` |
| keeps what a number property gave first | `slider-min-set-as-a-property` | `numberProperties` |
| keeps what a number property gave first | `slider-max-set-as-a-property` | `numberProperties` |
| keeps what a number property gave first | `slider-step-set-as-a-property` | `numberProperties` |
| keeps what a number property gave first | `slider-value-then-max-property-in-one-turn` | `numberProperties` |
| keeps what a number property gave first | `slider-max-property-then-value-in-one-turn` | `numberProperties` |
| keeps what a number property gave first | `slider-value-then-min-property-in-one-turn` | `numberProperties` |
| keeps what a number property gave first | `slider-value-then-step-property-in-one-turn` | `numberProperties` |
| keeps what a number property gave first | `slider-fractions-set-as-properties` | `numberProperties` |
| sends events when a number property is set | `slider-min-set-as-a-property` | `events` |
| sends events when a number property is set | `slider-max-set-as-a-property` | `events` |
| sends events when a number property is set | `slider-step-set-as-a-property` | `events` |
| sends events when a number property is set | `slider-value-then-max-property-in-one-turn` | `events` |
| sends events when a number property is set | `slider-max-property-then-value-in-one-turn` | `events` |
| sends events when a number property is set | `slider-value-then-min-property-in-one-turn` | `events` |
| sends events when a number property is set | `slider-value-then-step-property-in-one-turn` | `events` |
| sends events when a number property is set | `slider-fractions-set-as-properties` | `events` |
| cuts a number property set by script to a whole number | `slider-fractions-set-as-properties` | `numberProperties` `value` `thumbAt` `limits` |
| gives a number property without its fraction | `slider-fractions-set-as-properties` | `numberProperties` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input,
and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`inputFamilySuite` from `@webeverything/conformance-vectors`. Typing, copying, keys, scrolling, focus and what is seen
need a real browser; elsewhere report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| IN-1 | `form-sends-under-name` `checks-are-the-inputs` `unknown-type-is-text` `known-types-are-kept` `text-field-reports-its-check` `number-field-reports-its-check` `date-field-reports-its-check` `select-field-reports-its-check` `area-reports-its-check` | autofill and undo; how the platform shows a check that it reports to the reader |
| IN-2 | `label-seen-and-pressed` `label-hidden` `label-missing` `placeholder-is-no-label` `placeholder-beside-a-label` | what the warning says |
| IN-3 | `help-and-error-told` | |
| IN-4 | `help-and-error-told` `error-comes-while-in-field` `error-taken-away` | that the words are not told apart by colour alone: a person looks; an error that comes while the reader is elsewhere |
| IN-5 | `required-not-wrong-at-start` `check-by-the-page-shows-nothing` `select-check-by-the-page-shows-nothing` `date-check-by-the-page-shows-nothing` `area-check-by-the-page-shows-nothing` | what holds after the reader has left the field or tried to send |
| IN-6 | `value-set-by-the-page` `typing-sends-events` `value-set-back-by-a-listener-of-the-page` | `input` events for text that is pasted or filled in by the browser |
| IN-7 | `words-change-while-typing` `other-attributes-reach-the-input` `other-attributes-come-change-and-go` `number-other-attributes-come-change-and-go` `area-other-attributes-come-change-and-go` `settings-change-while-typing` `number-settings-change-while-typing` `switched-off-and-on-while-typing` `type-changes-while-typing` | where the focus is after `disabled` comes and goes; the cursor place in a number field, which the platform does not tell; a `type` in whose input the platform keeps no cursor place (`email`); these changes on the date, time and select fields and the large text box |
| IN-8 | `read-only-sent-and-copied` `disabled-not-sent` | |
| IN-9 | `empty-and-no-number` | an empty required number field |
| IN-10 | `number-too-large` `number-too-small` `number-between-two-steps` `page-error-wins` | the wording of what is allowed, beyond naming the limit or the step; when the words appear |
| IN-11 | `less-and-more` `decimals-of-the-step` `stops-at-the-ends` `arrow-keys-step` `no-steps` `steps-start-at-the-value-attribute` `min-starts-the-steps-before-the-value` `less-goes-to-the-step-below` `steps-start-at-0-without-min-and-value` `a-very-small-step` | a press on an empty field; a `max` that is not on a step; the arrow keys with `no-steps`; how an end is told |
| IN-12 | `scrolling-changes-nothing` | |
| IN-13 | `unit-beside-the-number` | where beside the number the unit stands |
| The focus is seen | `focus-is-seen` | how strong the mark is: a person looks |
| DT-1 | `date-label-seen-and-pressed` `time-label-seen-and-pressed` `datetime-label-seen-and-pressed` `date-entered-and-sent` `time-entered-and-sent` `datetime-entered-and-sent` `date-type-from-the-page` `time-type-from-the-page` `datetime-type-from-the-page` `date-help-and-error-told` `date-error-comes-while-in-field` `date-error-taken-away` `date-required-not-wrong-at-start` `date-disabled-later` `date-read-only-later` `date-words-change-while-in-field` `date-label-missing` `date-aria-label-names` `date-label-hidden` `date-other-attributes-reach-the-input` `time-required-not-wrong-at-start` `datetime-required-not-wrong-at-start` `time-disabled-later` `datetime-disabled-later` `time-read-only-later` `datetime-read-only-later` `time-label-hidden` `datetime-label-hidden` `time-label-missing` `datetime-label-missing` | autofill, undo and copying; an error that comes or is taken away, and other attributes, on the time and the date and time field: help and error are graded there by the markup cases |
| DT-2 | `date-entered-and-sent` `time-entered-and-sent` `datetime-entered-and-sent` `date-set-by-the-page` `time-set-by-the-page` `datetime-set-by-the-page` `date-no-day-as-attribute` `date-no-day-as-property` `time-no-time-as-property` `datetime-no-moment-as-property` `date-emptied-by-the-page` `date-half-entered` `date-half-entered-required` `date-half-entered-not-left` `date-limit-comes-while-half-entered` `time-half-entered` `datetime-half-entered` `date-half-entered-is-not-valid` `date-impossible-day-as-attribute` `date-impossible-month-as-property` `time-impossible-hour-as-attribute` `time-impossible-minute-as-property` `datetime-impossible-day-as-attribute` `datetime-impossible-hour-as-property` `date-min-comes-while-half-entered` `time-step-comes-while-half-entered` `date-limit-let-in-when-emptied` `date-year-0000-as-attribute` `date-year-0000-as-property` `datetime-year-0000-as-attribute` `datetime-year-0000-as-property` `date-in-year-1` `date-in-year-99` `datetime-in-year-1` | what the warning says; which events a half entry sends, and what a form sends then: the platform's own |
| DT-3 | `date-east-of-utc` `date-west-of-utc` `datetime-east-of-utc` `datetime-hour-the-clocks-leave-out` | that a page which means a moment says so in `help`: the page's duty |
| DT-4 | `date-before-min` `date-after-max` `date-on-the-limits` `date-before-min-in-a-year-before-100` `date-limit-in-german` `date-page-error-wins` `datetime-before-min` `time-between-two-steps` `time-late-in-a-night` `time-early-in-a-night` `time-outside-a-night` `date-limit-changed-by-the-page` `date-typed-past-max-not-left` `date-typed-past-max-and-left` `date-picked-past-max` `date-limit-in-thai` `time-steps-from-a-min-with-minutes` `time-before-a-min-with-minutes` `time-on-steps-and-past-max` `date-between-two-steps` `datetime-between-two-steps` `date-impossible-min` `date-impossible-max` `time-impossible-min` `time-impossible-max` `datetime-impossible-max` `time-typed-past-max-not-left` `date-max-in-year-0000` `datetime-max-in-year-0000` | whether words that stand from before go or stay while the reader types anew; where the steps of a date or a time start without `min`; whether the developer is warned about a limit that no day or time is (DT-4 would need to say so); a span of times within one day |
| DT-5 | `span-two-named-fields` `span-no-limit-of-its-own` `span-from-later-than-to` `span-one-limit-set` `span-limit-comes-while-from-is-half-entered` |  |
| DT-6 | `date-markup-stays-words` `time-markup-stays-words` `datetime-markup-stays-words` | a placeholder on a date or time field, which the platform does not show; the platform's calendar button, which a driver cannot read the same way in every browser; the size of the letters and PP-3 to PP-5: a person looks |
| SE-1 | `select-label-seen-and-pressed` `select-chosen-and-sent` `select-help-and-error-told` `select-error-comes-and-goes` `select-required-not-wrong-at-start` `select-required-wrong-after-leaving` `select-required-filled-in` `select-required-words-in-german` `select-disabled-later` `select-label-missing` `select-other-attributes-reach-the-control` `select-read-only-warns` `select-words-change-while-in-field` `select-required-words-there-in-german` `select-label-help-and-error-markup-stays-words` `select-label-hidden` | which words stand for a missing choice in a language other than English, beyond that there are words and they are not the English ones; autofill and undo |
| SE-2 | `select-content-written-anew` `select-content-written-anew-without-the-choice` `select-hidden-option-is-the-start` `select-own-options-with-a-group` `select-options-from-the-property` `select-property-wins-over-own-options` `select-markup-stays-words` `select-two-choices-with-one-value` `select-group-in-two-pieces` `select-own-options-stay-unseen-and-untold` `select-own-options-before-the-script` `select-own-option-added` `select-own-option-removed` `select-own-option-reworded` `select-chosen-own-option-turned-off` `select-chosen-own-option-moved` `select-own-option-moved-before-the-chosen-one` `select-own-option-markup-stays-words` `select-group-name-markup-stays-words` `select-property-wins-when-own-options-change` `select-own-option-turned-on` | whether the second of two choices with one value is offered; whether a chosen option that is turned off is still sent: the platform's own (SE-3 would need to say it); `hidden` on a choice of `options`, or set or taken away later |
| SE-3 | `select-start-with-the-options-set-first` `select-start-with-settings-in-one-turn` `select-reset-and-read-in-one-turn` `select-starts-at-the-value-attribute` `select-value-attribute-before-selected` `select-starts-at-the-last-selected` `select-selected-before-placeholder` `select-placeholder-starts-with-none` `select-placeholder-not-picked-again` `select-first-choice-that-is-not-off` `select-empty-value-with-its-choice` `select-empty-value-without-its-choice` `select-reset-goes-back-to-the-start` `select-reset-goes-back-to-the-placeholder` `select-required-empty-first-choice` `select-empty-first-choice-not-required` `select-required-empty-choice-that-is-not-first` `select-placeholder-markup-stays-words` `select-empty-value-set-by-the-page` `select-reset-goes-back-to-the-selected` `select-reset-goes-back-to-the-first-that-is-not-off` | an empty first choice beside a `placeholder`, or in a group |
| SE-4 | `select-browser-puts-back` `select-value-set-through-the-form` `select-value-set-by-the-page` `select-value-that-no-choice-has` `select-value-before-choices-in-one-turn` `select-choices-before-value-in-one-turn` `select-start-waits-for-its-choice` `select-first-is-on-when-choices-come` `select-choices-come-and-none-fits` `select-wanted-value-comes-later` `select-reader-chose-meanwhile` `select-page-set-another-meanwhile` `select-value-set-back-by-a-listener-of-the-page` | what the warning says; the events of the browser when it puts a choice back |
| SE-5 | `select-same-value-with-new-words` `select-reader-choice-gone` `select-reader-choice-gone-to-the-placeholder` `select-page-value-gone` `select-page-value-comes-back` `select-same-choices-touch-nothing` `select-one-of-three-changed` `select-choice-added-in-front` `select-own-option-reworded-touches-one` `select-own-option-added-touches-one` `select-own-option-removed-touches-one` `select-own-option-turned-off-touches-one` `select-own-content-written-anew-touches-one` `select-one-choice-changed-touches-one` | a list that is open while the choices are set: a page is not told in every browser that it is open; which choices are touched when options move |
| SE-6 | `select-choice-sends-events` `select-choice-that-is-on-sends-none` `select-choice-by-keys` `select-script-sends-no-events` | |
| SE-7 | `select-long-choice-in-a-narrow-place` `select-long-label-in-a-narrow-place` | how the cut off words look, and that the platform's open list shows them whole on the screen: a person looks; PP-3 to PP-5: a person looks |

| SL-1 | `slider-label-seen-and-pressed` `slider-label-hidden` `slider-label-missing` `slider-moved-and-sent` `slider-help-and-error-told` `slider-error-comes-and-goes` `slider-disabled-later` `slider-words-change-while-in-field` `slider-required-warns` `slider-read-only-warns` `slider-reset-goes-back-to-the-start` `slider-reset-goes-back-to-the-middle` `slider-given-outside-its-limits-is-valid` `slider-error-of-the-page-is-not-its-validity` `slider-label-help-and-error-markup-stays-words` | what the warning says; autofill; what `validity`, `checkValidity` and `reportValidity` say of a slider that is not valid: a range input always is, and no setting of the slider makes it otherwise |
| SL-2 | `slider-with-decimals-reaches-its-end` `slider-max-then-value-setting-in-one-turn` `slider-value-setting-before-max-in-one-turn` `slider-value-setting-in-a-later-turn` `slider-starts-in-the-middle` `slider-starts-in-the-middle-of-its-limits` `slider-starts-at-the-value` `slider-start-above-max` `slider-start-below-min` `slider-start-between-two-steps` `slider-page-sets-outside-and-between` `slider-start-far-above-100` `slider-value-before-limits-in-one-turn` `slider-limits-before-value-in-one-turn` `slider-lower-limits-and-value-in-one-turn` `slider-step-and-value-in-one-turn` `slider-number-properties-without-settings` `slider-number-properties-give-the-settings` `slider-value-then-max-property-in-one-turn` `slider-max-property-then-value-in-one-turn` `slider-value-then-min-property-in-one-turn` `slider-value-then-step-property-in-one-turn` `slider-fractions-set-as-properties` | a `max` below `min`, and a step that is no number above 0: the platform's own; what a reset goes back to after the page has changed the `value` setting |
| SL-3 | `slider-words-function-that-throws` `slider-words-function-that-gives-nothing` `slider-words-function-that-gives-no-text` `slider-words-from-a-function` `slider-words-as-a-plain-text` `slider-words-hidden-from-sight` `slider-number-without-words` `slider-words-taken-away` `slider-words-after-a-key` `slider-words-after-a-pull` `slider-words-after-a-set` `slider-words-heard-with-a-key` `slider-words-heard-during-a-pull` `slider-same-function-asked-anew` `slider-another-plain-text` `slider-function-gets-a-number` `slider-words-with-markup-stay-words` `slider-seen-words-are-not-announced` `slider-words-after-a-max-cuts-the-value` `slider-words-after-a-min-raises-the-value` `slider-words-after-a-step-moves-the-value` `slider-plain-words-with-markup-stay-words` `slider-words-stay-hidden-after-a-key` | that the function uses nothing but the number: the page's duty |
| SL-4 | `slider-arrow-keys` `slider-pull` `slider-key-at-the-upper-end` `slider-key-at-the-lower-end` `slider-script-sends-no-events` | the keys Home, End, Page Up and Page Down, and a press on the line: the platform's own; a pull by touch |
| SL-5 | `slider-second-finger-during-a-pull` `slider-max-grows` `slider-max-falls-below-the-value` `slider-min-rises-above-the-value` `slider-min-moves-by-half-a-step` `slider-max-grows-during-a-pull` `slider-max-falls-during-a-pull` `slider-min-falls-below-the-value` `slider-min-rises-during-a-pull` `slider-min-set-as-a-property` `slider-max-set-as-a-property` `slider-step-set-as-a-property` | where the thumb and the value stand while a pull goes on after a limit has changed: a part may hold the new limit until the reader lets go |
| SL-6 | `slider-right-to-left-starts-on-the-right` `slider-right-to-left-up-and-down` | which of ArrowLeft and ArrowRight makes more on a right-to-left page: browsers differ |
| SL-7 | `slider-thumb-large-enough` `slider-line-and-thumb-stand-out` `slider-line-and-thumb-stand-out-on-a-dark-page` `slider-long-label-in-a-narrow-place` `slider-long-words-in-a-narrow-place` `slider-long-label-and-words-in-a-narrow-place` | that the slider's words are never hidden by the page (PP-3): the page's duty |
| TA-1 | `area-label-seen-and-pressed` `area-label-hidden` `area-label-missing` `area-placeholder-is-no-label` `area-help-and-error-told` `area-error-comes-while-in-field` `area-error-taken-away` `area-required-not-wrong-at-start` `area-required-wrong-after-leaving` `area-required-filled-is-not-wrong` `area-checks-are-the-controls` `area-sent-under-its-name` `area-disabled-later` `area-value-set-by-the-page` `area-typing-sends-events` `area-other-attributes-reach-the-control` `area-type-changes-nothing` `area-attributes-change-while-typing` `area-text-between-the-tags` `area-value-attribute-before-the-text-between-the-tags` `area-focus-is-seen` `area-placeholder-beside-a-label` | autofill and undo; what a warning says; a change of `disabled` or `required` while the reader types |
| TA-2 | `area-rows-without-text` `area-three-lines-without-rows` `area-grows-to-max-rows` `area-does-not-grow-without-max-rows` `area-grows-and-shrinks-with-the-page` `area-max-rows-below-rows` `area-rows-not-a-number` `area-rows-below-one` `area-max-rows-not-a-number` `area-max-rows-below-one` `area-long-line-wraps` `area-width-changes` `area-typeface-arrives` `area-long-placeholder-counts` `area-pulled-height-stays` `area-width-in-a-table-cell` `area-width-in-a-shared-row` `area-pulled-height-stays-when-the-place-changes` | a number that is not whole; a number below 0; `rows` or `max-rows` changed to a bad number later |
| TA-3 | `area-enter-makes-a-line` `area-enter-in-read-only-sends-nothing` `area-tab-leaves` | Enter or Tab with another key held; an input method that uses Enter to take a word |
| TA-4 | `area-breaks-from-the-page` `area-breaks-from-the-attribute` `area-breaks-from-a-paste` `area-blanks-and-empty-lines-stay` `area-typed-blanks-stay` `area-markup-stays-text` `area-blanks-from-the-attribute-stay` | how the platform spells a line break in what a form really sends |
| TA-5 | `area-read-only-sent-and-copied` `area-read-only-later` `area-read-only-scrolls-with-keys` `area-page-focuses-and-selects` `area-page-sets-the-cursor` `area-page-reads-the-cursor` `area-page-sets-a-selection` | scrolling with other keys than PageDown; selecting part of the text with the pointer or the keys: the platform's own |
| TA-6 | `area-long-word-wraps` `area-pulled-higher-not-wider` | PP-3 to PP-5: a person looks |

Also not graded: dark pages (but for the slider's line and thumb), the size of a button (PP-4) and colours (PP-5, but
for the contrast of the slider's line and thumb).
