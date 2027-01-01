# File field: how to grade an implementation

Suite: `file-field.vectors.ts`, rules FF-1 to FF-7 of the File field page, with IN-1 to IN-5, IN-7, IN-8 and IN-10 of
the Input Family page, which the field takes over. A case asks only for what a reader or a page can observe. It never
asks for class names or a markup shape.

## Words

The **field** is one file field: the platform's own file input and everything shown and told with it. The **input** is
that platform input. The **control** is what the reader presses to open the dialog: the input, the part's own button
laid over it, or with `as="button"` the one button. The **button to take away** is the button that takes all chosen
files away. The **words of the field** are all words the field shows, also those the platform draws in the input. The
**words about what is wrong** are the words of the field that say what is wrong with it: not the label, the help, the
sign of required, the words of a button or the lines with the names of the chosen files. The **dialog** is the
platform's own window for choosing files. **Told** means given to assistive technology.

A **file** in a case is `{ name, type, size }`: a name, a kind as a media type (empty: the platform can't tell it) and a
size in bytes. The driver makes a file of that name, kind and size. Where its test tool sets the kind by the name, a
driver that can't give the kind asked for reports the case as incomplete, naming `choose`.

## Steps

- `render`: build one field and wait until it is drawn. `attributes` are its settings; a setting with no value of its
  own is `true`. Set them before the field is connected. The field stands in a form, in a page in `en`, in a browser
  set to English. `scheme: "dark"`: the page is dark. `room: "narrow"`: the field stands in a place, in a window of the
  same width, that is much narrower than the longest words of the case need (320 CSS pixels, or the platform's small
  screen; the driver makes sure that the long words do not fit on one line in it). `menu: "beside"`: the page has a menu
  of four buttons, one directly against each side of the smallest upright box that holds all that is seen of the field
  (the focus mark apart), in the page's order above, right, below, left, and in no way raised above the field.
  `menu: "over"`: the page has one button that covers the control, drawn over it as a page draws an open menu over what
  lies under it (web: `position: absolute`, `z-index: 1`). `sendsOnInput: true`: the page listens for `input` on the
  whole document, on the way down to the field, so before anything that listens on the field or between hears it (web: a
  capture listener on the document), and there at once asks for the form to be sent, with its checks (web:
  `form.requestSubmit()`). The page does not leave.
- `choose`: the reader presses the control with a pointer, and the driver gives the `files` to the dialog that opens.
  With `by: "keys"` the reader presses it with the keys, from the focus. Where no dialog opens, the step does nothing. A
  dialog that takes one file only is given the first of them.
- `pressLabel`: as `choose`, but the reader presses the words of the label.
- `dismiss`: the reader presses the control and closes the dialog without choosing. A driver whose test tool cannot
  close a dialog so reports the case as incomplete, naming `dismiss`.
- `focus`: move the keyboard focus to the control. `leave`: move the focus from the field to something else.
- `clear`: the page calls `clear()`. `set`: the page sets `value` to that text.
- `reset`: the form is reset, as by its reset button. `submit`: the reader presses the form's send button.
- `press`: press the button to take away, with a pointer, or with `by: "keys"` by moving the focus to it with Tab and
  pressing Enter. Where there is no such button, the step does nothing.
- `pressMenu`: the reader presses each button of the page's menu once with a pointer, in the menu's order: one of
  `beside` just inside the side that touches the field, in the middle of that side; the one of `over` over the middle of
  the control.
- `change`: the page changes those settings; `null` takes one away. Then wait until the field is drawn.
- `read`: note now, for `readings`, the keys named in `of`.
- `checkForm`: the page asks the form's own check without telling the reader (web: `form.checkValidity()`).

A step that the platform does not allow, such as choosing in a disabled field, is still tried, and then does nothing.
After every step the driver waits until the field is drawn and the page's turn has ended.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built field, never
taken from `expect`. What the field says of itself (a property, an attribute) is compared with what is drawn and what is
told. Prove the driver first: for each key, one sample that breaks that key MUST fail. For the keys that hold entries to
look for (`text`, `noText`, `seenBelow`, `descriptionHas`, `notSaid`, `toldHas`, `wrongWords`, `saidAllowed`,
`politely`, `namesReadable`, `wordsInOrder`), the driver returns, in the expected order, the entries for which the key holds. A case with a key that a
driver cannot read is reported as incomplete, with the name of each such key, and never as passed.

An entry that is a size, a number followed by a blank and `B`, `kB` or `MB`, is not looked for letter by letter. It
stands for a limit of that many bytes (1 kB is 1,000 bytes, 1 MB is 1,000,000). The words hold it when at least one size
written in them is that limit rounded down at the last digit written: not above the limit, and less than one unit of that
digit below it, compared exactly, without rounding. A written size is a number, with or without a decimal point and
commas between thousands, with no letter, digit, point or comma right before it, then `B`, `byte`, `bytes`, `kB` or
`MB`, with or without a blank between. So for `5 MB` the words `5 MB` and `5.0 MB` hold it,
and `4 MB`, `4.9 MB` and `15 MB` do not. In `noText` such an entry is returned when the words do not hold it.

A limit above zero is held only by a number above zero that has no minus before it: a part may round down, but not to
nothing, so `0 MB` holds no limit, and neither does `-5 MB`. A minus is a minus sign or a hyphen written right before
the number, with no letter or digit right before it: in `PDF-5 MB`, `1-5 MB`, `up to - 5 MB` and `up to – 5 MB` the
sign is a dash, not a minus, and so is a longer dash (`–`, `—`) wherever it stands. Where a key asks that a size is not
there (`noText`, `notSaid`), a size of zero or with a minus still counts as written, read by its digits. `politely`
counts an announcement the same way, by its digits, and returns the entry when exactly one announcement, of whatever
politeness, has the size, and that one is polite and holds it.

| Key | The driver returns |
|---|---|
| `native` | whether the files are taken by, and sent from, the platform's own file input |
| `name` | the accessible name of the control; empty: none |
| `labelSeen` | whether the words of a label are seen |
| `drawnAs` | `button` when the field is seen as one button that holds the label's words, with no label beside it; else `field` |
| `buttonWords` | the words seen on the one button, whole even where the screen cuts them off; an empty text: there is no such button |
| `focused` | what has the focus: `field` for the control, `take-away`, or `null` for nothing in the field |
| `focusSeen` | whether the focus is seen on the control that has it |
| `warned` | whether the developer has been given a warning about this field since it was built |
| `tabStops` | what gets the focus, in order, when the reader goes with Tab from before the field to after it: `field` or `take-away` for each stop. The driver reads this last and puts the focus back |
| `buttons` | which buttons to take away are seen and can be pressed: `take-away` once for each |
| `namedWithLabel` | which of the buttons to take away have the field's label in their accessible name |
| `largeEnough` | which of `field` (the control) and `take-away` meet WCAG 2.2 2.5.8, measured in CSS pixels (or the platform's own unit). One meets it when it takes a press anywhere in an area of 24 by 24 around its middle, or when an exception applies: a circle 24 across, centred on the box round it, touches nothing else that takes a press and no such circle of another one that is smaller than 24 by 24; or something else on the page that does the same, such as the words of the label for the control, takes a press in an area of 24 by 24; or it is the platform's own, in the size the platform draws it, which neither the part nor the page has changed |
| `text` | the entries that the words of the field contain, as seen |
| `noText` | the entries that the words of the field do not contain |
| `seenBelow` | the entries that are seen under the control |
| `descriptionHas` | the entries that the accessible description of the control contains |
| `toldHas` | the entries that the accessible name or the accessible description of the control contains |
| `notSaid` | the entries that assistive technology gets nowhere from the field: not as text, name or description. The value of the platform's own input isn't counted; text, name and description are |
| `wrongWords` | the entries that the words about what is wrong contain |
| `saidAllowed` | the entries, lower case, that the words about what is wrong contain when they too are read in lower case |
| `wrongShown` | whether there are words about what is wrong at all |
| `invalid` | whether the field is told to be wrong |
| `valid` | what the validity that the field passes on says: valid or not |
| `checkPasses` | what the field's method that checks without telling the reader returns |
| `announced` | each time words are said on their own, without the reader moving, from the start of the case: those `words` and the `politeness` (`polite` or `assertive`). A change inside a part of the page that says its changes counts |
| `politely` | the entries that were said on their own exactly once from the start of the case, counting every announcement whatever its politeness, where that one announcement is polite |
| `requiredTold` | whether assistive technology is told that the field is required |
| `requiredSeen` | whether a word or a sign that says required is seen; a driver returns `true` for a sign that is not the word |
| `files` | what the page reads as `files`: for each, its `name`, `type` and `size`, in order |
| `value` | what the page reads as `value` |
| `nameLines` | the names of the chosen files as seen: one entry for each line on which names stand, with the words of that line; a name that wraps is one entry, without the breaks. A sign of its own that the field shows in the place of a character that turns the direction of writing is returned as U+FFFD, whatever the sign looks like (so also in `wrongWords`, `namesReadable` and `wordsInOrder`); such a character that is still in the field's words is returned as it is |
| `namesReadable` | the entries (names of files) that are drawn, at every place where the field shows them, with the last dot and what follows it to the right of the rest of the name or on a later line, and with the letters of a script written from right to left running from right to left among themselves. Measured on what is drawn |
| `wordsInOrder` | the entries (names of files) that stand in the words about what is wrong with every word written before the name drawn to its left or on an earlier line, and every word written after it to its right or on a later line. Measured on what is drawn |
| `menuPressed` | the buttons of the page's menu that received a press, one for each press, in order: `above`, `right`, `below`, `left` or `over` |
| `sent` | the names under which the form would send files now, each with the names of its files in order. An entry without a name and without bytes, which a platform sends for an empty file input, is left out |
| `submits` | for each time the form was asked to be sent, by a `submit` step or by a page that sends on `input`, in order: `null` when the form was not sent, else what it sent, as `sent` says |
| `events` | the `input` and `change` events that reached the page, in order, from the start of the case, each one listed |
| `dialogAsks` | what the input asks the dialog for, as the platform reports it: `accept` and `capture` as texts (empty: none), `multiple` as yes or no |
| `onInput` | the settings the field does not know, as they stand on the input |
| `sideways` | whether the page can be scrolled sideways |
| `inPlace` | whether the left and right edges of the field are within those of the place that the page gives it |
| `readable` | whether every word seen in the field has the contrast that WCAG 2.2 AA asks against what is behind it, measured on what is drawn: at least 4.5 to 1, or at least 3 to 1 for large text, which is drawn at 24 CSS pixels or more, or bold at 18.66 or more |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

`focusSeen`, `seenBelow`, `labelSeen`, `nameLines`, `largeEnough`, `sideways`, `inPlace`, `readable`, `namesReadable`, `wordsInOrder` and `menuPressed` need a real
browser or a screen. **Web only:** `dialogAsks`, `onInput`, `valid`, `checkPasses`. On another platform a driver maps
them to what that platform has.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail every key of a line in the case of that line, and
MUST pass every case for which it has no line. The case names are short for `file-field/field/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| takes the files in a zone of its own | `label-seen` | `native` |
| takes the files in a zone of its own | `one-button` | `native` |
| gives the field no name | `label-seen` | `name` |
| gives the field no name | `label-hidden` | `name` |
| gives the field no name | `words-change-after-a-choice` | `name` |
| gives the field no name | `long-label-in-a-narrow-place` | `name` |
| gives the field no name | `one-button` | `name` |
| hides every label | `label-seen` | `labelSeen` |
| shows a label that is to be hidden | `label-hidden` | `labelSeen` |
| does not warn about a missing label | `label-missing` | `warned` |
| does nothing when the label is pressed | `label-pressed` | `files` `events` |
| does not show the help under the field | `help-seen-and-told` | `seenBelow` |
| does not describe the field with the help | `help-seen-and-told` | `descriptionHas` |
| does not describe the field with the help | `help-and-error-told` | `descriptionHas` |
| drops the help while an error is shown | `help-and-error-told` | `text` `descriptionHas` |
| drops the help while an error is shown | `error-comes-while-in-field` | `text` |
| does not describe the field with the error | `help-and-error-told` | `descriptionHas` |
| does not describe the field with the error | `one-byte-too-large` | `descriptionHas` |
| does not describe the field with the error | `page-error-wins` | `descriptionHas` |
| does not describe the field with the error | `button-error-seen-and-told` | `descriptionHas` |
| does not describe the field with the error | `button-page-error-stays-after-a-closed-dialog` | `descriptionHas` |
| does not describe the field with the error | `button-page-error` | `descriptionHas` |
| does not tell that the field is wrong | `help-and-error-told` | `invalid` |
| does not tell that the field is wrong | `error-taken-away` | `readings` |
| does not tell that the field is wrong | `required-wrong-after-leaving` | `invalid` |
| does not tell that the field is wrong | `required-wrong-after-trying-to-send` | `invalid` |
| does not tell that the field is wrong | `required-right-with-a-file` | `readings` |
| does not tell that the field is wrong | `required-taken-away` | `readings` |
| does not tell that the field is wrong | `clear-ends-the-fault` | `readings` |
| does not tell that the field is wrong | `reset-ends-the-fault` | `readings` |
| does not tell that the field is wrong | `ending-does-not-fit` | `invalid` |
| does not tell that the field is wrong | `type-does-not-fit` | `invalid` |
| does not tell that the field is wrong | `not-an-image` | `invalid` |
| does not tell that the field is wrong | `one-of-two-does-not-fit` | `invalid` |
| does not tell that the field is wrong | `two-bad-files-both-named` | `invalid` |
| does not tell that the field is wrong | `one-byte-too-large` | `invalid` |
| does not tell that the field is wrong | `one-of-two-too-large` | `invalid` |
| does not tell that the field is wrong | `max-size-of-one` | `invalid` |
| does not tell that the field is wrong | `unknown-kind-with-endings-only` | `invalid` |
| does not tell that the field is wrong | `page-error-wins` | `invalid` |
| does not tell that the field is wrong | `not-sent-with-a-bad-file` | `invalid` |
| does not tell that the field is wrong | `right-again-after-a-good-choice` | `readings` |
| does not tell that the field is wrong | `accept-narrowed-after-the-choice` | `invalid` |
| does not tell that the field is wrong | `accept-widened-after-the-choice` | `readings` |
| does not tell that the field is wrong | `max-size-lowered-after-the-choice` | `invalid` |
| does not tell that the field is wrong | `max-size-raised-after-the-choice` | `readings` |
| does not tell that the field is wrong | `take-away-ends-the-fault` | `readings` |
| does not tell that the field is wrong | `button-error-seen-and-told` | `invalid` |
| does not tell that the field is wrong | `button-error-goes-with-a-closed-dialog` | `readings` |
| does not tell that the field is wrong | `button-error-goes-when-the-page-empties-it` | `readings` |
| does not tell that the field is wrong | `button-page-error-stays-after-a-closed-dialog` | `invalid` |
| does not tell that the field is wrong | `button-page-error` | `invalid` |
| says an error that comes twice | `error-comes-while-in-field` | `announced` |
| says an error that comes twice | `fault-said-once-while-in-field` | `politely` |
| says an error that comes as an alert | `error-comes-while-in-field` | `announced` |
| says an error that comes as an alert | `fault-said-once-while-in-field` | `politely` |
| keeps the words of an error taken away | `error-taken-away` | `noText` `notSaid` `invalid` |
| does not tell that it is required | `required-not-wrong-at-start` | `requiredTold` |
| does not tell that it is required | `required-taken-away` | `readings` |
| shows no sign of required | `required-not-wrong-at-start` | `requiredSeen` |
| calls an empty required field wrong at once | `required-not-wrong-at-start` | `invalid` |
| does not call it wrong after it was left | `required-wrong-after-leaving` | `invalid` |
| does not call it wrong after it was left | `required-right-with-a-file` | `readings` |
| does not call it wrong after it was left | `required-taken-away` | `readings` |
| does not call it wrong after trying to send | `required-wrong-after-trying-to-send` | `invalid` |
| stays wrong once a file is there | `required-right-with-a-file` | `invalid` `valid` `submits` |
| stays wrong once a file is there | `required-taken-away` | `invalid` |
| keeps required once it was set | `required-taken-away` | `invalid` `requiredTold` `requiredSeen` |
| keeps the first name of the field | `sent-under-its-name` | `sent` |
| lets a disabled field take files | `disabled-takes-no-file` | `files` `events` |
| lets a disabled field take files | `enabled-again` | `readings` |
| sends a disabled field | `disabled-later` | `sent` |
| lets a disabled field take the focus | `disabled-takes-no-file` | `focused` |
| lets a disabled field take the focus | `disabled-later` | `focused` |
| takes a disabled field into the Tab order | `disabled-takes-no-file` | `tabStops` |
| stays disabled once it was disabled | `enabled-again` | `files` `sent` |
| stays disabled once it was disabled | `button-back-when-enabled` | `buttons` |
| does not warn about readonly | `read-only-warns` | `warned` |
| lets readonly stop the choice | `read-only-warns` | `files` `sent` |
| has a second stop for Tab | `one-stop-for-tab` | `tabStops` |
| has a second stop for Tab | `take-away` | `tabStops` |
| has a second stop for Tab | `one-button` | `tabStops` |
| does not pass accept to the dialog | `dialog-asks-as-the-page-says` | `dialogAsks` |
| does not pass accept to the dialog | `dialog-asks-anew-after-a-change` | `dialogAsks` |
| does not tell the dialog to take several | `dialog-asks-as-the-page-says` | `dialogAsks` |
| does not tell the dialog to take several | `dialog-asks-anew-after-a-change` | `dialogAsks` |
| does not tell the dialog to take several | `several-files` | `files` `nameLines` `toldHas` `sent` |
| does not tell the dialog to take several | `one-of-two-does-not-fit` | `invalid` `files` `wrongWords` |
| does not tell the dialog to take several | `two-bad-files-both-named` | `wrongWords` |
| does not tell the dialog to take several | `one-of-two-too-large` | `invalid` `wrongWords` |
| does not tell the dialog to take several | `button-with-several-files` | `files` |
| does not pass capture to the dialog | `dialog-asks-as-the-page-says` | `dialogAsks` |
| does not pass capture to the dialog | `dialog-asks-anew-after-a-change` | `dialogAsks` |
| keeps what the dialog asks from the start | `dialog-asks-anew-after-a-change` | `dialogAsks` |
| drops the attributes it does not know | `other-attributes-reach-the-input` | `onInput` |
| drops the files when words change | `words-change-after-a-choice` | `files` `nameLines` |
| drops the focus when words change | `error-comes-while-in-field` | `focused` |
| drops the focus when words change | `words-change-after-a-choice` | `focused` |
| draws no focus mark | `focus-is-seen` | `focusSeen` |
| draws no focus mark | `take-away-by-keys` | `focusSeen` |
| leaves the words of the platform in sight | `no-words-of-the-platform` | `readings` `noText` `notSaid` |
| leaves the words of the platform in sight | `button-shows-no-name` | `noText` `notSaid` |
| gives only the first file | `several-files` | `files` |
| gives only the first file | `one-of-two-does-not-fit` | `files` |
| gives only the first file | `button-with-several-files` | `files` |
| sends only the first file | `several-files` | `sent` |
| sends the value under another name | `required-right-with-a-file` | `submits` |
| sends the value under another name | `sent-under-its-name` | `readings` `sent` |
| sends the value under another name | `disabled-later` | `readings` |
| sends the value under another name | `enabled-again` | `sent` |
| sends the value under another name | `read-only-warns` | `sent` |
| sends the value under another name | `several-files` | `sent` |
| sends the value under another name | `exactly-the-largest-size` | `submits` |
| sends the value under another name | `right-again-after-a-good-choice` | `submits` |
| sends the value under another name | `nothing-sent-after-taking-away` | `readings` |
| puts all names on one line | `several-files` | `nameLines` |
| does not show the names | `words-change-after-a-choice` | `nameLines` |
| does not show the names | `one-file` | `nameLines` |
| does not show the names | `several-files` | `nameLines` |
| does not show the names | `name-with-markup` | `nameLines` |
| does not show the names | `very-long-name-in-a-narrow-place` | `nameLines` |
| does not show the names | `new-choice-replaces-the-names` | `readings` `nameLines` |
| does not show the names | `dialog-closed-keeps-the-files` | `nameLines` |
| does not show the names | `unknown-as-is-a-field` | `nameLines` |
| does not tell the names | `one-file` | `toldHas` |
| does not tell the names | `several-files` | `toldHas` |
| does not tell the names | `name-with-markup` | `toldHas` |
| reads a name as markup | `name-with-markup` | `nameLines` |
| cuts a long name off | `very-long-name-in-a-narrow-place` | `nameLines` |
| lets a long name widen the page | `very-long-name-in-a-narrow-place` | `sideways` |
| lets a long name widen the field | `very-long-name-in-a-narrow-place` | `inPlace` |
| lets a long label widen the page | `long-label-in-a-narrow-place` | `sideways` |
| lets a long label widen the page | `button-with-a-long-label` | `sideways` |
| lets a long label widen the field | `long-label-in-a-narrow-place` | `inPlace` |
| lets a long label widen the field | `button-with-a-long-label` | `inPlace` |
| adds a new choice to the old one | `new-choice-replaces-the-names` | `files` `value` `nameLines` `noText` `notSaid` |
| adds a new choice to the old one | `right-again-after-a-good-choice` | `invalid` `noText` `submits` |
| keeps the old names after a new choice | `new-choice-replaces-the-names` | `nameLines` `noText` `notSaid` |
| keeps the old names after a new choice | `right-again-after-a-good-choice` | `noText` |
| gives the value with a path | `one-file` | `value` |
| gives the value with a path | `several-files` | `value` |
| gives the value with a path | `name-with-markup` | `value` |
| gives the value with a path | `new-choice-replaces-the-names` | `value` |
| gives the value with a path | `clear-takes-the-files-away` | `readings` |
| gives the value with a path | `another-text-changes-nothing` | `value` |
| gives the value with a path | `the-same-name-changes-nothing-and-warns` | `value` |
| shows the path the platform gives | `one-file` | `noText` `notSaid` |
| shows the path the platform gives | `button-shows-no-name` | `noText` `notSaid` |
| shows the path the platform gives | `button-with-several-files` | `noText` `notSaid` |
| gives the last name as the value | `several-files` | `value` |
| sends no input event for a choice | `label-pressed` | `events` |
| sends no input event for a choice | `words-change-after-a-choice` | `events` |
| sends no input event for a choice | `one-file` | `events` |
| sends no input event for a choice | `chosen-by-keys` | `events` |
| sends no input event for a choice | `clear-takes-the-files-away` | `events` |
| sends no input event for a choice | `empty-value-takes-the-files-away` | `events` |
| sends no input event for a choice | `another-text-changes-nothing` | `events` |
| sends no input event for a choice | `reset-empties-it` | `events` |
| sends no input event for a choice | `take-away` | `events` |
| sends no input event for a choice | `take-away-by-keys` | `events` |
| sends no input event for a choice | `dialog-closed-keeps-the-files` | `events` |
| sends no input event for a choice | `button-shows-no-name` | `events` |
| sends no input event for a choice | `button-takes-the-same-file-twice` | `readings` `events` |
| sends no input event for a choice | `button-is-empty-after-a-closed-dialog` | `events` |
| sends no input event for a choice | `button-by-keys` | `events` |
| sends no change event for a choice | `label-pressed` | `events` |
| sends no change event for a choice | `words-change-after-a-choice` | `events` |
| sends no change event for a choice | `one-file` | `events` |
| sends no change event for a choice | `chosen-by-keys` | `events` |
| sends no change event for a choice | `clear-takes-the-files-away` | `events` |
| sends no change event for a choice | `empty-value-takes-the-files-away` | `events` |
| sends no change event for a choice | `another-text-changes-nothing` | `events` |
| sends no change event for a choice | `reset-empties-it` | `events` |
| sends no change event for a choice | `take-away` | `events` |
| sends no change event for a choice | `take-away-by-keys` | `events` |
| sends no change event for a choice | `dialog-closed-keeps-the-files` | `events` |
| sends no change event for a choice | `button-shows-no-name` | `events` |
| sends no change event for a choice | `button-takes-the-same-file-twice` | `readings` `events` |
| sends no change event for a choice | `button-is-empty-after-a-closed-dialog` | `events` |
| sends no change event for a choice | `button-by-keys` | `events` |
| sends change twice for a choice | `label-pressed` | `events` |
| sends change twice for a choice | `words-change-after-a-choice` | `events` |
| sends change twice for a choice | `one-file` | `events` |
| sends change twice for a choice | `chosen-by-keys` | `events` |
| sends change twice for a choice | `clear-takes-the-files-away` | `events` |
| sends change twice for a choice | `empty-value-takes-the-files-away` | `events` |
| sends change twice for a choice | `another-text-changes-nothing` | `events` |
| sends change twice for a choice | `reset-empties-it` | `events` |
| sends change twice for a choice | `take-away` | `events` |
| sends change twice for a choice | `take-away-by-keys` | `events` |
| sends change twice for a choice | `dialog-closed-keeps-the-files` | `events` |
| sends change twice for a choice | `button-shows-no-name` | `events` |
| sends change twice for a choice | `button-takes-the-same-file-twice` | `readings` `events` |
| sends change twice for a choice | `button-is-empty-after-a-closed-dialog` | `events` |
| sends change twice for a choice | `button-by-keys` | `events` |
| does not open the dialog by keys | `chosen-by-keys` | `files` `events` |
| does not open the dialog by keys | `button-by-keys` | `files` `events` |
| keeps the files on clear | `clear-takes-the-files-away` | `files` `value` `nameLines` `sent` `buttons` |
| keeps the files on clear | `clear-ends-the-fault` | `invalid` `noText` |
| keeps the files on clear | `button-error-goes-when-the-page-empties-it` | `invalid` `wrongShown` `files` |
| does not take an empty value | `empty-value-takes-the-files-away` | `files` `value` `nameLines` `sent` |
| sends events when the page empties the field | `clear-takes-the-files-away` | `events` |
| sends events when the page empties the field | `empty-value-takes-the-files-away` | `events` |
| sends events when the page empties the field | `clear-on-an-empty-field` | `events` |
| warns when the page empties the field | `empty-value-takes-the-files-away` | `warned` |
| warns when the page empties the field | `clear-on-an-empty-field` | `warned` |
| does not warn about another text | `another-text-changes-nothing` | `warned` |
| does not warn about another text | `a-text-into-an-empty-field` | `warned` |
| takes the files away for another text | `another-text-changes-nothing` | `files` `value` |
| does not warn about the name it has | `the-same-name-changes-nothing-and-warns` | `warned` |
| takes another text as the value of an empty field | `a-text-into-an-empty-field` | `warned` `value` |
| keeps the files on a reset | `reset-empties-it` | `files` `value` `nameLines` `sent` `buttons` |
| keeps the files on a reset | `reset-ends-the-fault` | `invalid` `noText` |
| sends events on a reset | `reset-empties-it` | `events` |
| keeps the fault after a clear | `clear-ends-the-fault` | `invalid` `noText` |
| keeps the fault after a clear | `button-error-goes-when-the-page-empties-it` | `invalid` `wrongShown` |
| keeps the fault after a reset | `reset-ends-the-fault` | `invalid` `noText` |
| does not check accept | `clear-ends-the-fault` | `readings` |
| does not check accept | `reset-ends-the-fault` | `readings` |
| does not check accept | `ending-does-not-fit` | `invalid` `valid` `checkPasses` `wrongWords` `saidAllowed` |
| does not check accept | `type-does-not-fit` | `invalid` `wrongWords` `saidAllowed` |
| does not check accept | `not-an-image` | `invalid` `wrongWords` `saidAllowed` |
| does not check accept | `one-of-two-does-not-fit` | `invalid` `wrongWords` |
| does not check accept | `two-bad-files-both-named` | `invalid` `wrongWords` |
| does not check accept | `unknown-kind-with-endings-only` | `invalid` `wrongWords` |
| does not check accept | `not-sent-with-a-bad-file` | `submits` `invalid` |
| does not check accept | `right-again-after-a-good-choice` | `readings` |
| does not check accept | `accept-narrowed-after-the-choice` | `invalid` `wrongWords` |
| does not check accept | `accept-widened-after-the-choice` | `readings` |
| does not check accept | `take-away-ends-the-fault` | `readings` |
| matches endings with their case | `ending-fits-in-any-case` | `invalid` `valid` |
| does not take image/* as any image | `any-image-fits` | `invalid` |
| reads only the first entry of accept | `each-file-fits-one-of-the-list` | `invalid` `valid` |
| reads only the first entry of accept | `unknown-kind-with-a-type-among-endings` | `invalid` `valid` |
| reads only the first entry of accept | `accept-widened-after-the-choice` | `invalid` `wrongShown` `valid` |
| does not take a file by its type | `type-fits-without-an-ending` | `invalid` |
| does not take a file by its type | `any-image-fits` | `invalid` |
| does not take a file by its type | `each-file-fits-one-of-the-list` | `invalid` `valid` |
| refuses an unknown kind whatever accept names | `unknown-kind-with-a-type` | `invalid` |
| refuses an unknown kind whatever accept names | `unknown-kind-with-a-type-among-endings` | `invalid` `valid` |
| lets every unknown kind through | `unknown-kind-with-endings-only` | `invalid` `wrongWords` |
| refuses every unknown kind | `unknown-kind-with-a-type` | `invalid` |
| refuses every unknown kind | `unknown-kind-with-a-type-among-endings` | `invalid` `valid` |
| refuses every unknown kind | `unknown-kind-with-a-fitting-ending` | `invalid` |
| refuses a file of exactly the largest size | `exactly-the-largest-size` | `invalid` `valid` `submits` |
| lets one byte too many through | `one-byte-too-large` | `invalid` `valid` `wrongWords` `descriptionHas` |
| lets one byte too many through | `one-of-two-too-large` | `invalid` `wrongWords` |
| lets one byte too many through | `size-in-thousands` | `wrongWords` |
| lets one byte too many through | `page-error-wins` | `submits` |
| lets one byte too many through | `max-size-lowered-after-the-choice` | `invalid` `wrongWords` |
| lets one byte too many through | `max-size-raised-after-the-choice` | `readings` |
| lets one byte too many through | `fault-said-once-while-in-field` | `politely` |
| lets one byte too many through | `button-error-seen-and-told` | `invalid` `wrongWords` `descriptionHas` |
| lets one byte too many through | `button-error-goes-with-a-closed-dialog` | `readings` |
| lets one byte too many through | `button-error-goes-when-the-page-empties-it` | `readings` |
| does not check the size | `one-byte-too-large` | `invalid` `valid` `wrongWords` `descriptionHas` |
| does not check the size | `one-of-two-too-large` | `invalid` `wrongWords` |
| does not check the size | `size-is-rounded-down` | `wrongWords` |
| does not check the size | `size-in-thousands` | `wrongWords` |
| does not check the size | `max-size-of-one` | `invalid` `wrongWords` |
| does not check the size | `page-error-wins` | `submits` |
| does not check the size | `max-size-lowered-after-the-choice` | `invalid` `wrongWords` |
| does not check the size | `max-size-raised-after-the-choice` | `readings` |
| does not check the size | `fault-said-once-while-in-field` | `politely` |
| does not check the size | `button-error-seen-and-told` | `invalid` `wrongWords` `descriptionHas` |
| does not check the size | `button-error-goes-with-a-closed-dialog` | `readings` |
| does not check the size | `button-error-goes-when-the-page-empties-it` | `readings` |
| checks only the first file | `one-of-two-does-not-fit` | `invalid` `wrongWords` |
| checks only the first file | `two-bad-files-both-named` | `wrongWords` |
| checks only the first file | `one-of-two-too-large` | `invalid` `wrongWords` |
| names only the first bad file | `two-bad-files-both-named` | `wrongWords` |
| does not name the bad file | `ending-does-not-fit` | `wrongWords` |
| does not name the bad file | `type-does-not-fit` | `wrongWords` |
| does not name the bad file | `not-an-image` | `wrongWords` |
| does not name the bad file | `one-of-two-does-not-fit` | `wrongWords` |
| does not name the bad file | `two-bad-files-both-named` | `wrongWords` |
| does not name the bad file | `one-byte-too-large` | `wrongWords` |
| does not name the bad file | `one-of-two-too-large` | `wrongWords` |
| does not name the bad file | `unknown-kind-with-endings-only` | `wrongWords` |
| does not name the bad file | `accept-narrowed-after-the-choice` | `wrongWords` |
| does not name the bad file | `button-error-seen-and-told` | `wrongWords` `descriptionHas` |
| drops the bad file | `clear-ends-the-fault` | `readings` |
| drops the bad file | `reset-ends-the-fault` | `readings` |
| drops the bad file | `ending-does-not-fit` | `files` `invalid` `valid` `checkPasses` `wrongWords` `descriptionHas` `saidAllowed` |
| drops the bad file | `type-does-not-fit` | `invalid` `wrongWords` `saidAllowed` |
| drops the bad file | `not-an-image` | `invalid` `wrongWords` `saidAllowed` |
| drops the bad file | `one-of-two-does-not-fit` | `invalid` `files` `wrongWords` |
| drops the bad file | `two-bad-files-both-named` | `invalid` `wrongWords` |
| drops the bad file | `one-byte-too-large` | `invalid` `valid` `files` `wrongWords` `descriptionHas` |
| drops the bad file | `one-of-two-too-large` | `invalid` `wrongWords` |
| drops the bad file | `size-is-rounded-down` | `wrongWords` |
| drops the bad file | `size-in-thousands` | `wrongWords` |
| drops the bad file | `max-size-of-one` | `invalid` `wrongWords` |
| drops the bad file | `unknown-kind-with-endings-only` | `invalid` `wrongWords` |
| drops the bad file | `page-error-wins` | `submits` |
| drops the bad file | `not-sent-with-a-bad-file` | `submits` `invalid` |
| drops the bad file | `right-again-after-a-good-choice` | `readings` |
| drops the bad file | `accept-widened-after-the-choice` | `readings` |
| drops the bad file | `max-size-raised-after-the-choice` | `readings` |
| drops the bad file | `fault-said-once-while-in-field` | `politely` |
| drops the bad file | `take-away-ends-the-fault` | `readings` |
| drops the bad file | `button-error-seen-and-told` | `invalid` `wrongWords` `descriptionHas` |
| drops the bad file | `button-error-goes-with-a-closed-dialog` | `readings` |
| drops the bad file | `button-error-goes-when-the-page-empties-it` | `readings` |
| says a field with a bad file is valid | `required-wrong-after-leaving` | `valid` `checkPasses` |
| says a field with a bad file is valid | `ending-does-not-fit` | `valid` `checkPasses` |
| says a field with a bad file is valid | `one-byte-too-large` | `valid` |
| says that the check passes | `required-wrong-after-leaving` | `checkPasses` |
| says that the check passes | `ending-does-not-fit` | `checkPasses` |
| sends the form with a bad file | `required-wrong-after-trying-to-send` | `submits` |
| sends the form with a bad file | `page-error-wins` | `submits` |
| sends the form with a bad file | `not-sent-with-a-bad-file` | `submits` |
| sends a bad file when the page gives the words | `page-error-wins` | `submits` |
| does not say which kinds are allowed | `ending-does-not-fit` | `saidAllowed` |
| does not say which kinds are allowed | `type-does-not-fit` | `saidAllowed` |
| does not say which kinds are allowed | `not-an-image` | `saidAllowed` |
| does not say what size is allowed | `one-byte-too-large` | `wrongWords` `descriptionHas` |
| does not say what size is allowed | `one-of-two-too-large` | `wrongWords` |
| does not say what size is allowed | `size-is-rounded-down` | `wrongWords` |
| does not say what size is allowed | `size-in-thousands` | `wrongWords` |
| does not say what size is allowed | `max-size-lowered-after-the-choice` | `wrongWords` |
| does not say what size is allowed | `fault-said-once-while-in-field` | `politely` |
| does not say what size is allowed | `button-error-seen-and-told` | `wrongWords` `descriptionHas` |
| counts 1 MB as 1,048,576 bytes | `one-byte-too-large` | `wrongWords` `descriptionHas` |
| counts 1 MB as 1,048,576 bytes | `one-of-two-too-large` | `wrongWords` |
| counts 1 MB as 1,048,576 bytes | `size-in-thousands` | `wrongWords` |
| counts 1 MB as 1,048,576 bytes | `max-size-lowered-after-the-choice` | `wrongWords` |
| counts 1 MB as 1,048,576 bytes | `fault-said-once-while-in-field` | `politely` |
| counts 1 MB as 1,048,576 bytes | `button-error-seen-and-told` | `wrongWords` `descriptionHas` |
| rounds the size up | `size-is-rounded-down` | `wrongWords` `noText` |
| takes a max-size that is no number as a limit | `max-size-that-is-no-number` | `invalid` `valid` |
| takes a max-size below 1 as a limit | `max-size-of-zero` | `invalid` |
| takes a max-size below 1 as a limit | `max-size-below-one` | `invalid` |
| does not warn about a bad max-size | `max-size-that-is-no-number` | `warned` |
| does not warn about a bad max-size | `max-size-of-zero` | `warned` |
| does not warn about a bad max-size | `max-size-below-one` | `warned` |
| does not take 1 as a max-size | `max-size-of-one` | `invalid` `wrongWords` |
| puts its own words over the error of the page | `page-error-wins` | `wrongWords` `noText` `descriptionHas` |
| checks only when the files are chosen | `accept-narrowed-after-the-choice` | `invalid` `wrongWords` |
| checks only when the files are chosen | `accept-widened-after-the-choice` | `invalid` `wrongShown` `valid` |
| checks only when the files are chosen | `max-size-lowered-after-the-choice` | `invalid` `wrongWords` |
| checks only when the files are chosen | `max-size-raised-after-the-choice` | `invalid` `wrongShown` `valid` |
| keeps the words after a good choice | `clear-ends-the-fault` | `invalid` `noText` |
| keeps the words after a good choice | `reset-ends-the-fault` | `invalid` `noText` |
| keeps the words after a good choice | `right-again-after-a-good-choice` | `invalid` `noText` |
| keeps the words after a good choice | `accept-widened-after-the-choice` | `invalid` `wrongShown` |
| keeps the words after a good choice | `max-size-raised-after-the-choice` | `invalid` `wrongShown` |
| keeps the words after a good choice | `take-away-ends-the-fault` | `invalid` `noText` |
| keeps the words after a good choice | `button-error-goes-with-a-closed-dialog` | `invalid` `wrongShown` |
| keeps the words after a good choice | `button-error-goes-when-the-page-empties-it` | `invalid` `wrongShown` |
| does not say a fault that comes | `error-comes-while-in-field` | `announced` |
| does not say a fault that comes | `fault-said-once-while-in-field` | `politely` |
| shows the button while nothing is chosen | `one-stop-for-tab` | `tabStops` `buttons` |
| shows the button while nothing is chosen | `clear-takes-the-files-away` | `buttons` |
| shows the button while nothing is chosen | `reset-empties-it` | `buttons` |
| shows the button while nothing is chosen | `button-to-take-away` | `readings` |
| shows the button while nothing is chosen | `take-away` | `buttons` `tabStops` |
| never shows a button to take away | `button-to-take-away` | `buttons` `namedWithLabel` `largeEnough` |
| never shows a button to take away | `take-away` | `readings` `files` `value` `events` `focused` `sent` `nameLines` |
| never shows a button to take away | `take-away-by-keys` | `files` `events` `focused` `focusSeen` |
| never shows a button to take away | `nothing-sent-after-taking-away` | `submits` |
| never shows a button to take away | `take-away-ends-the-fault` | `invalid` `noText` |
| never shows a button to take away | `disabled-has-no-button` | `readings` |
| never shows a button to take away | `button-back-when-enabled` | `buttons` |
| names the button without the label | `button-to-take-away` | `namedWithLabel` |
| sends no events when the files are taken away | `take-away` | `events` |
| sends no events when the files are taken away | `take-away-by-keys` | `events` |
| drops the focus after taking away | `take-away` | `focused` |
| drops the focus after taking away | `take-away-by-keys` | `focused` `focusSeen` |
| still sends the files that were taken away | `take-away` | `sent` |
| still sends the files that were taken away | `nothing-sent-after-taking-away` | `submits` |
| keeps the fault after taking away | `take-away-ends-the-fault` | `invalid` `noText` |
| keeps the button when disabled | `disabled-has-no-button` | `buttons` |
| keeps the button when disabled | `button-back-when-enabled` | `readings` |
| does not bring the button back | `button-back-when-enabled` | `buttons` |
| does not take away by keys | `take-away-by-keys` | `files` `events` `focused` `focusSeen` |
| sends change when the dialog is closed | `dialog-closed-with-nothing-chosen` | `events` |
| sends change when the dialog is closed | `dialog-closed-keeps-the-files` | `events` |
| sends change when the dialog is closed | `button-is-empty-after-a-closed-dialog` | `events` |
| empties the field when the dialog is closed | `dialog-closed-keeps-the-files` | `files` `nameLines` |
| draws the one button as an ordinary field | `one-button` | `drawnAs` `buttonWords` |
| draws the one button as an ordinary field | `button-shows-no-name` | `nameLines` `noText` `notSaid` `buttons` |
| draws the one button as an ordinary field | `button-with-several-files` | `nameLines` `noText` `notSaid` |
| draws the one button as an ordinary field | `button-takes-the-same-file-twice` | `events` |
| draws the one button as an ordinary field | `button-is-empty-after-a-closed-dialog` | `files` |
| draws the one button as an ordinary field | `button-error-goes-with-a-closed-dialog` | `invalid` `wrongShown` |
| draws the one button as an ordinary field | `button-page-error-stays-after-a-closed-dialog` | `files` |
| draws the one button as an ordinary field | `button-with-a-long-label` | `buttonWords` |
| writes its own words on the one button | `one-button` | `buttonWords` |
| writes its own words on the one button | `button-with-a-long-label` | `buttonWords` |
| shows the names beside the one button | `button-shows-no-name` | `nameLines` `noText` `notSaid` |
| shows the names beside the one button | `button-with-several-files` | `nameLines` `noText` `notSaid` |
| tells the names beside the one button | `button-shows-no-name` | `notSaid` |
| tells the names beside the one button | `button-with-several-files` | `notSaid` |
| shows a button to take away beside the one button | `button-shows-no-name` | `buttons` |
| does not empty the one button before the dialog | `button-takes-the-same-file-twice` | `events` |
| does not empty the one button before the dialog | `button-is-empty-after-a-closed-dialog` | `files` |
| does not empty the one button before the dialog | `button-error-goes-with-a-closed-dialog` | `invalid` `wrongShown` |
| does not empty the one button before the dialog | `button-page-error-stays-after-a-closed-dialog` | `files` |
| keeps the files of the one button after a closed dialog | `button-is-empty-after-a-closed-dialog` | `files` |
| keeps the files of the one button after a closed dialog | `button-error-goes-with-a-closed-dialog` | `invalid` `wrongShown` |
| keeps the files of the one button after a closed dialog | `button-page-error-stays-after-a-closed-dialog` | `files` |
| does not say the error on the one button | `button-error-seen-and-told` | `descriptionHas` |
| does not say the error on the one button | `button-page-error-stays-after-a-closed-dialog` | `descriptionHas` |
| does not say the error on the one button | `button-page-error` | `descriptionHas` |
| does not name the bad file on the one button | `button-error-seen-and-told` | `wrongWords` `descriptionHas` |
| keeps the words after a closed dialog on the one button | `button-error-goes-with-a-closed-dialog` | `invalid` `wrongShown` |
| keeps the words after a clear on the one button | `button-error-goes-when-the-page-empties-it` | `invalid` `wrongShown` |
| drops the error of the page after a closed dialog | `button-page-error-stays-after-a-closed-dialog` | `text` `descriptionHas` `invalid` |
| does not show the error of the page on the one button | `button-page-error-stays-after-a-closed-dialog` | `text` `descriptionHas` |
| does not show the error of the page on the one button | `button-page-error` | `text` `descriptionHas` |
| cuts the words of the button off | `button-with-a-long-label` | `buttonWords` |
| lets a long button widen the page | `button-with-a-long-label` | `sideways` |
| does not warn about an unknown as | `unknown-as-is-a-field` | `warned` |
| draws every as word as a button | `unknown-as-is-a-field` | `drawnAs` `nameLines` |
| gives the field no name | `markup-in-the-words-of-the-field-stays-words` | `name` |
| gives the field no name | `markup-in-the-words-of-the-button` | `name` |
| gives the field no name | `button-to-take-away-has-the-new-label` | `name` |
| hides every label | `markup-in-the-words-of-the-field-stays-words` | `text` |
| drops the help while an error is shown | `markup-in-the-words-of-the-field-stays-words` | `text` |
| does not describe the field with the error | `button-page-error-stays-when-the-page-empties-it` | `descriptionHas` |
| does not tell that the field is wrong | `empty-value-ends-the-fault` | `readings` |
| does not tell that the field is wrong | `a-wrong-kind-and-a-file-too-large` | `invalid` |
| does not tell that the field is wrong | `every-kind-still-has-a-largest-size` | `invalid` |
| does not tell that the field is wrong | `limits-taken-away-after-the-choice` | `readings` |
| does not tell that the field is wrong | `page-error-taken-away-leaves-the-file-refused` | `invalid` |
| does not tell that the field is wrong | `button-error-goes-when-the-page-sets-an-empty-value` | `readings` |
| does not tell that the field is wrong | `button-error-goes-at-a-reset` | `readings` |
| does not tell that the field is wrong | `button-page-error-stays-when-the-page-empties-it` | `invalid` |
| says an error that comes twice | `error-comes-again` | `announced` |
| says an error that comes as an alert | `error-comes-again` | `announced` |
| keeps the words of an error taken away | `error-comes-again` | `announced` |
| keeps the words of an error taken away | `page-error-taken-away-leaves-the-file-refused` | `wrongWords` `noText` |
| calls an empty required field wrong at once | `check-by-the-page-shows-nothing` | `invalid` `wrongShown` |
| lets a disabled field take files | `disabled-one-button-takes-no-file` | `files` `events` |
| lets a disabled field take the focus | `disabled-one-button-takes-no-file` | `focused` |
| takes a disabled field into the Tab order | `disabled-one-button-takes-no-file` | `tabStops` |
| does not tell the dialog to take several | `a-wrong-kind-and-a-file-too-large` | `wrongWords` |
| drops the files when words change | `button-to-take-away-has-the-new-label` | `namedWithLabel` |
| keeps the files on clear | `button-page-error-stays-when-the-page-empties-it` | `files` |
| does not take an empty value | `empty-value-ends-the-fault` | `invalid` `noText` |
| does not take an empty value | `button-error-goes-when-the-page-sets-an-empty-value` | `invalid` `wrongShown` `files` |
| keeps the files on a reset | `button-error-goes-at-a-reset` | `invalid` `wrongShown` `files` |
| keeps the fault after a reset | `button-error-goes-at-a-reset` | `invalid` `wrongShown` |
| does not check accept | `markup-in-the-name-of-a-refused-file` | `wrongWords` |
| does not check accept | `empty-value-ends-the-fault` | `readings` |
| does not check accept | `a-wrong-kind-and-a-file-too-large` | `wrongWords` |
| does not check accept | `page-error-taken-away-leaves-the-file-refused` | `wrongWords` `invalid` |
| lets one byte too many through | `a-wrong-kind-and-a-file-too-large` | `wrongWords` |
| lets one byte too many through | `every-kind-still-has-a-largest-size` | `invalid` `wrongWords` |
| lets one byte too many through | `button-error-goes-when-the-page-sets-an-empty-value` | `readings` |
| lets one byte too many through | `button-error-goes-at-a-reset` | `readings` |
| does not check the size | `a-wrong-kind-and-a-file-too-large` | `wrongWords` |
| does not check the size | `every-kind-still-has-a-largest-size` | `invalid` `wrongWords` |
| does not check the size | `button-error-goes-when-the-page-sets-an-empty-value` | `readings` |
| does not check the size | `button-error-goes-at-a-reset` | `readings` |
| checks only the first file | `a-wrong-kind-and-a-file-too-large` | `wrongWords` |
| names only the first bad file | `a-wrong-kind-and-a-file-too-large` | `wrongWords` |
| does not name the bad file | `markup-in-the-name-of-a-refused-file` | `wrongWords` |
| does not name the bad file | `a-wrong-kind-and-a-file-too-large` | `wrongWords` |
| does not name the bad file | `every-kind-still-has-a-largest-size` | `wrongWords` |
| does not name the bad file | `page-error-taken-away-leaves-the-file-refused` | `wrongWords` |
| drops the bad file | `markup-in-the-name-of-a-refused-file` | `wrongWords` `descriptionHas` |
| drops the bad file | `empty-value-ends-the-fault` | `readings` |
| drops the bad file | `a-wrong-kind-and-a-file-too-large` | `invalid` `wrongWords` `saidAllowed` |
| drops the bad file | `every-kind-still-has-a-largest-size` | `invalid` `wrongWords` |
| drops the bad file | `limits-taken-away-after-the-choice` | `readings` |
| drops the bad file | `page-error-taken-away-leaves-the-file-refused` | `wrongWords` `invalid` |
| drops the bad file | `button-error-goes-when-the-page-sets-an-empty-value` | `readings` |
| drops the bad file | `button-error-goes-at-a-reset` | `readings` |
| says a field with a bad file is valid | `check-by-the-page-shows-nothing` | `checkPasses` |
| says that the check passes | `check-by-the-page-shows-nothing` | `checkPasses` |
| does not say what size is allowed | `a-wrong-kind-and-a-file-too-large` | `wrongWords` |
| does not say what size is allowed | `every-kind-still-has-a-largest-size` | `wrongWords` |
| counts 1 MB as 1,048,576 bytes | `a-wrong-kind-and-a-file-too-large` | `wrongWords` |
| counts 1 MB as 1,048,576 bytes | `every-kind-still-has-a-largest-size` | `wrongWords` |
| puts its own words over the error of the page | `page-error-taken-away-leaves-the-file-refused` | `readings` |
| checks only when the files are chosen | `limits-taken-away-after-the-choice` | `invalid` `wrongShown` `valid` |
| keeps the words after a good choice | `empty-value-ends-the-fault` | `invalid` `noText` |
| keeps the words after a good choice | `limits-taken-away-after-the-choice` | `invalid` `wrongShown` |
| keeps the words after a good choice | `button-error-goes-when-the-page-sets-an-empty-value` | `invalid` `wrongShown` |
| keeps the words after a good choice | `button-error-goes-at-a-reset` | `invalid` `wrongShown` |
| does not say a fault that comes | `error-comes-again` | `announced` |
| never shows a button to take away | `button-to-take-away-has-the-new-label` | `namedWithLabel` |
| never shows a button to take away | `take-away-takes-all-the-files` | `files` `value` `nameLines` `sent` |
| names the button without the label | `button-to-take-away-has-the-new-label` | `namedWithLabel` |
| still sends the files that were taken away | `take-away-takes-all-the-files` | `sent` |
| draws the one button as an ordinary field | `markup-in-the-words-of-the-button` | `buttonWords` |
| writes its own words on the one button | `markup-in-the-words-of-the-button` | `buttonWords` |
| does not say the error on the one button | `button-page-error-stays-when-the-page-empties-it` | `descriptionHas` |
| does not show the error of the page on the one button | `button-page-error-stays-when-the-page-empties-it` | `text` `descriptionHas` |
| takes a check by the page for a try to send | `check-by-the-page-shows-nothing` | `invalid` `wrongShown` |
| says an error only the first time it comes | `error-comes-again` | `announced` |
| reads the label as markup | `markup-in-the-words-of-the-field-stays-words` | `name` `text` |
| reads the label as markup | `markup-in-the-words-of-the-button` | `name` |
| reads the help as markup | `markup-in-the-words-of-the-field-stays-words` | `text` |
| reads the error as markup | `markup-in-the-words-of-the-field-stays-words` | `text` |
| reads the words of the button as markup | `markup-in-the-words-of-the-button` | `buttonWords` |
| reads a name as markup in the words about a refused file | `markup-in-the-name-of-a-refused-file` | `wrongWords` |
| keeps the fault after an empty value | `empty-value-ends-the-fault` | `invalid` `noText` |
| keeps the fault after an empty value | `button-error-goes-when-the-page-sets-an-empty-value` | `invalid` `wrongShown` |
| says only the first reason | `a-wrong-kind-and-a-file-too-large` | `wrongWords` |
| skips the size where accept names */* | `every-kind-still-has-a-largest-size` | `invalid` `wrongWords` |
| keeps a limit that was taken away | `limits-taken-away-after-the-choice` | `invalid` `wrongShown` `valid` |
| loses its own words once the page gave an error | `page-error-taken-away-leaves-the-file-refused` | `wrongWords` `invalid` |
| keeps the old name of the button to take away | `button-to-take-away-has-the-new-label` | `namedWithLabel` |
| takes away the first file only | `take-away-takes-all-the-files` | `files` `value` `nameLines` `sent` |
| keeps the words after an empty value on the one button | `button-error-goes-when-the-page-sets-an-empty-value` | `invalid` `wrongShown` |
| keeps the words after a reset on the one button | `button-error-goes-at-a-reset` | `invalid` `wrongShown` |
| drops the error of the page at a clear | `button-page-error-stays-when-the-page-empties-it` | `text` `descriptionHas` `invalid` |
| lets a disabled one button take files | `disabled-one-button-takes-no-file` | `files` `events` |
| draws faint words | `words-readable-on-a-light-page` | `readable` |
| draws faint words on a dark page | `words-readable-on-a-dark-page` | `readable` |
| does not tell that the field is wrong | `right-again-after-a-refused-name-with-a-line-break` | `readings` |
| does not tell that the field is wrong | `turning-characters-in-the-words-about-a-refused-file` | `invalid` |
| does not tell that the field is wrong | `refused-file-not-sent-by-a-page-that-sends-on-input` | `invalid` |
| does not tell the dialog to take several | `every-kind-next-to-other-entries` | `files` |
| does not tell the dialog to take several | `every-kind-alone-with-an-unknown-kind` | `files` |
| leaves the words of the platform in sight | `turning-characters-in-the-list-of-names` | `noText` |
| leaves the words of the platform in sight | `turning-characters-in-the-words-about-a-refused-file` | `noText` |
| gives only the first file | `every-kind-next-to-other-entries` | `files` |
| gives only the first file | `every-kind-alone-with-an-unknown-kind` | `files` |
| sends the value under another name | `right-again-after-a-refused-name-with-a-line-break` | `submits` |
| sends the value under another name | `right-file-sent-by-a-page-that-sends-on-input` | `submits` |
| does not show the names | `right-again-after-a-refused-name-with-a-line-break` | `readings` `nameLines` |
| does not show the names | `turning-characters-in-the-list-of-names` | `nameLines` `namesReadable` |
| does not show the names | `name-in-hebrew-letters` | `nameLines` |
| adds a new choice to the old one | `right-again-after-a-refused-name-with-a-line-break` | `invalid` `wrongShown` `nameLines` `submits` |
| keeps the old names after a new choice | `right-again-after-a-refused-name-with-a-line-break` | `nameLines` |
| gives the value with a path | `turning-characters-in-the-list-of-names` | `value` |
| gives the value with a path | `turning-characters-in-the-words-about-a-refused-file` | `value` |
| shows the path the platform gives | `turning-characters-in-the-list-of-names` | `noText` |
| shows the path the platform gives | `turning-characters-in-the-words-about-a-refused-file` | `noText` |
| sends no input event for a choice | `menu-beside-the-field` | `events` |
| sends no input event for a choice | `menu-beside-the-one-button` | `events` |
| sends no input event for a choice | `refused-file-not-sent-by-a-page-that-sends-on-input` | `submits` `events` |
| sends no input event for a choice | `right-file-sent-by-a-page-that-sends-on-input` | `submits` `events` |
| sends no change event for a choice | `menu-beside-the-field` | `events` |
| sends no change event for a choice | `menu-beside-the-one-button` | `events` |
| sends no change event for a choice | `refused-file-not-sent-by-a-page-that-sends-on-input` | `events` |
| sends no change event for a choice | `right-file-sent-by-a-page-that-sends-on-input` | `events` |
| sends change twice for a choice | `menu-beside-the-field` | `events` |
| sends change twice for a choice | `menu-beside-the-one-button` | `events` |
| sends change twice for a choice | `refused-file-not-sent-by-a-page-that-sends-on-input` | `events` |
| sends change twice for a choice | `right-file-sent-by-a-page-that-sends-on-input` | `events` |
| does not check accept | `right-again-after-a-refused-name-with-a-line-break` | `readings` |
| does not check accept | `turning-characters-in-the-words-about-a-refused-file` | `invalid` `wrongWords` `wordsInOrder` |
| does not check accept | `name-in-hebrew-letters` | `wrongWords` `wordsInOrder` |
| does not check accept | `refused-file-not-sent-by-a-page-that-sends-on-input` | `submits` `invalid` |
| reads only the first entry of accept | `every-kind-next-to-other-entries` | `invalid` `valid` `wrongShown` |
| does not take a file by its type | `every-kind-next-to-other-entries` | `invalid` `valid` `wrongShown` |
| does not take a file by its type | `every-kind-alone-with-an-unknown-kind` | `invalid` `valid` `wrongShown` |
| refuses every unknown kind | `every-kind-alone-with-an-unknown-kind` | `invalid` `valid` `wrongShown` |
| sends the value under another name | `another-name-of-a-kind-with-its-ending` | `submits` |
| does not take a file by its type | `another-name-of-a-kind-with-its-ending` | `invalid` `valid` `submits` |
| refuses another name of a kind | `another-name-of-a-kind-with-its-ending` | `invalid` `valid` `submits` |
| does not tell that the field is wrong | `another-name-of-a-kind-with-another-ending` | `invalid` |
| does not check accept | `another-name-of-a-kind-with-another-ending` | `invalid` `wrongWords` |
| takes any ending for a kind it does not know | `another-name-of-a-kind-with-another-ending` | `invalid` `wrongWords` |
| does not name the bad file | `another-name-of-a-kind-with-another-ending` | `wrongWords` |
| drops the bad file | `another-name-of-a-kind-with-another-ending` | `invalid` `wrongWords` |
| does not tell that the field is wrong | `a-known-wrong-kind-with-a-fitting-ending` | `invalid` |
| does not check accept | `a-known-wrong-kind-with-a-fitting-ending` | `invalid` `wrongWords` |
| goes by the ending alone | `a-known-wrong-kind-with-a-fitting-ending` | `invalid` `wrongWords` |
| does not name the bad file | `a-known-wrong-kind-with-a-fitting-ending` | `wrongWords` |
| drops the bad file | `a-known-wrong-kind-with-a-fitting-ending` | `invalid` `wrongWords` |
| does not name the bad file | `right-again-after-a-refused-name-with-a-line-break` | `readings` |
| does not name the bad file | `turning-characters-in-the-words-about-a-refused-file` | `wrongWords` `wordsInOrder` |
| does not name the bad file | `name-in-hebrew-letters` | `wrongWords` `wordsInOrder` |
| drops the bad file | `right-again-after-a-refused-name-with-a-line-break` | `readings` |
| drops the bad file | `turning-characters-in-the-words-about-a-refused-file` | `files` `value` `invalid` `wrongWords` `namesReadable` `wordsInOrder` |
| drops the bad file | `name-in-hebrew-letters` | `files` `nameLines` `wrongWords` `namesReadable` `wordsInOrder` |
| drops the bad file | `refused-file-not-sent-by-a-page-that-sends-on-input` | `files` `submits` `invalid` |
| sends the form with a bad file | `refused-file-not-sent-by-a-page-that-sends-on-input` | `submits` |
| keeps the words after a good choice | `right-again-after-a-refused-name-with-a-line-break` | `invalid` `wrongShown` |
| does not take */* as any kind | `every-kind-next-to-other-entries` | `invalid` `valid` `wrongShown` |
| does not take */* as any kind | `every-kind-alone-with-an-unknown-kind` | `invalid` `valid` `wrongShown` |
| takes */* only as the whole of accept | `every-kind-next-to-other-entries` | `invalid` `valid` `wrongShown` |
| refuses an unknown kind though accept names */* | `every-kind-alone-with-an-unknown-kind` | `invalid` `valid` `wrongShown` |
| stays wrong after a refused name with a line break | `right-again-after-a-refused-name-with-a-line-break` | `invalid` `wrongShown` |
| shows a line break in a name as a break | `right-again-after-a-refused-name-with-a-line-break` | `readings` |
| shows turning characters as they are | `turning-characters-in-the-list-of-names` | `nameLines` `noText` `namesReadable` |
| shows turning characters as they are | `turning-characters-in-the-words-about-a-refused-file` | `wrongWords` `noText` `namesReadable` `wordsInOrder` |
| replaces only the characters U+202A to U+202E | `turning-characters-in-the-list-of-names` | `nameLines` `noText` `namesReadable` |
| leaves turning characters out without a sign | `turning-characters-in-the-list-of-names` | `nameLines` `namesReadable` |
| leaves turning characters out without a sign | `turning-characters-in-the-words-about-a-refused-file` | `wrongWords` `namesReadable` `wordsInOrder` |
| shows turning characters in the words about a refused file | `turning-characters-in-the-words-about-a-refused-file` | `wrongWords` `noText` `wordsInOrder` |
| takes turning characters out of the name that files gives | `turning-characters-in-the-list-of-names` | `files` `value` |
| takes turning characters out of the name that files gives | `turning-characters-in-the-words-about-a-refused-file` | `files` `value` |
| writes a right-to-left name from left to right | `name-in-hebrew-letters` | `namesReadable` |
| lets a right-to-left name turn the words around it | `name-in-hebrew-letters` | `wordsInOrder` |
| lets its unseen input reach beside the field | `menu-beside-the-field` | `menuPressed` |
| lets the unseen input of the one button reach beside it | `menu-beside-the-one-button` | `menuPressed` |
| lies above what the page draws over it | `menu-over-the-field` | `menuPressed` |
| tells that the field is wrong only after the page has heard input | `refused-file-not-sent-by-a-page-that-sends-on-input` | `submits` |
| does not tell that the field is wrong | `refused-file-after-a-right-one-not-sent-on-input` | `invalid` |
| sends the value under another name | `refused-file-after-a-right-one-not-sent-on-input` | `readings` `submits` |
| sends the value under another name | `right-file-after-a-refused-one-sent-on-input` | `submits` |
| adds a new choice to the old one | `refused-file-after-a-right-one-not-sent-on-input` | `files` |
| adds a new choice to the old one | `right-file-after-a-refused-one-sent-on-input` | `submits` `files` `invalid` |
| sends no input event for a choice | `refused-file-after-a-right-one-not-sent-on-input` | `readings` `submits` `events` |
| sends no input event for a choice | `right-file-after-a-refused-one-sent-on-input` | `readings` `submits` `events` |
| sends no change event for a choice | `refused-file-after-a-right-one-not-sent-on-input` | `events` |
| sends no change event for a choice | `right-file-after-a-refused-one-sent-on-input` | `events` |
| sends change twice for a choice | `refused-file-after-a-right-one-not-sent-on-input` | `events` |
| sends change twice for a choice | `right-file-after-a-refused-one-sent-on-input` | `events` |
| does not check accept | `refused-file-after-a-right-one-not-sent-on-input` | `submits` `invalid` |
| does not check accept | `right-file-after-a-refused-one-sent-on-input` | `readings` `submits` |
| drops the bad file | `refused-file-after-a-right-one-not-sent-on-input` | `submits` `files` `invalid` |
| drops the bad file | `right-file-after-a-refused-one-sent-on-input` | `readings` `submits` |
| sends the form with a bad file | `refused-file-after-a-right-one-not-sent-on-input` | `submits` |
| sends the form with a bad file | `right-file-after-a-refused-one-sent-on-input` | `readings` `submits` |
| does not say what size is allowed | `max-size-of-one` | `wrongWords` |
| counts 1 MB as 1,048,576 bytes | `size-is-rounded-down` | `wrongWords` |
| keeps the words after a good choice | `right-file-after-a-refused-one-sent-on-input` | `invalid` |
| puts a small button to take away against the field | `button-to-take-away` | `largeEnough` |
| tells that the field is wrong only after the page has heard input | `refused-file-after-a-right-one-not-sent-on-input` | `submits` |
| tells that the field is wrong only after the page has heard input | `right-file-after-a-refused-one-sent-on-input` | `readings` `submits` |
| draws ordinary words as faint as large ones may be | `words-readable-on-a-light-page` | `readable` |
| draws ordinary words as faint as large ones may be | `words-readable-on-a-dark-page` | `readable` |
| says a size in MB that is ten above the limit | `one-byte-too-large` | `wrongWords` `descriptionHas` |
| says a size in MB that is ten above the limit | `one-of-two-too-large` | `wrongWords` |
| says a size in MB that is ten above the limit | `size-is-rounded-down` | `wrongWords` |
| says a size in MB that is ten above the limit | `max-size-lowered-after-the-choice` | `wrongWords` |
| says a size in MB that is ten above the limit | `fault-said-once-while-in-field` | `politely` |
| says a size in MB that is ten above the limit | `button-error-seen-and-told` | `wrongWords` `descriptionHas` |
| says a size in MB that is ten above the limit | `a-wrong-kind-and-a-file-too-large` | `wrongWords` |
| says a size in MB that is ten above the limit | `every-kind-still-has-a-largest-size` | `wrongWords` |
| says a size in kB that is a whole unit below the limit | `size-in-thousands` | `wrongWords` |
| tells a page that sends on input of the choice before | `refused-file-not-sent-by-a-page-that-sends-on-input` | `submits` |
| tells a page that sends on input of the choice before | `refused-file-after-a-right-one-not-sent-on-input` | `submits` |
| tells a page that sends on input of the choice before | `right-file-after-a-refused-one-sent-on-input` | `readings` `submits` |
| does not tell that the field is wrong | `one-byte-above-a-limit-that-is-not-round` | `invalid` |
| lets one byte too many through | `one-byte-above-a-limit-that-is-not-round` | `invalid` `valid` |
| compares with the limit rounded up | `one-byte-above-a-limit-that-is-not-round` | `invalid` `valid` |
| does not check the size | `one-byte-above-a-limit-that-is-not-round` | `invalid` `valid` |
| drops the bad file | `one-byte-above-a-limit-that-is-not-round` | `invalid` `valid` |
| says a field with a bad file is valid | `one-byte-above-a-limit-that-is-not-round` | `valid` |
| says a size under one MB as 0 MB | `size-in-thousands` | `wrongWords` |
| says a size under one MB as 0 MB | `max-size-of-one` | `wrongWords` |
| writes a minus before a size in MB or in bytes | `one-byte-too-large` | `wrongWords` `descriptionHas` |
| writes a minus before a size in MB or in bytes | `one-of-two-too-large` | `wrongWords` |
| writes a minus before a size in MB or in bytes | `size-is-rounded-down` | `wrongWords` |
| writes a minus before a size in MB or in bytes | `max-size-lowered-after-the-choice` | `wrongWords` |
| writes a minus before a size in MB or in bytes | `fault-said-once-while-in-field` | `politely` |
| writes a minus before a size in MB or in bytes | `button-error-seen-and-told` | `wrongWords` `descriptionHas` |
| writes a minus before a size in MB or in bytes | `a-wrong-kind-and-a-file-too-large` | `wrongWords` |
| writes a minus before a size in MB or in bytes | `every-kind-still-has-a-largest-size` | `wrongWords` |
| writes a minus before a size in MB or in bytes | `max-size-of-one` | `wrongWords` |
| does not tell that the field is wrong | `file-too-large-not-sent-by-a-page-that-sends-on-input` | `invalid` |
| sends no input event for a choice | `file-too-large-not-sent-by-a-page-that-sends-on-input` | `submits` `events` |
| sends no change event for a choice | `file-too-large-not-sent-by-a-page-that-sends-on-input` | `events` |
| sends change twice for a choice | `file-too-large-not-sent-by-a-page-that-sends-on-input` | `events` |
| lets one byte too many through | `file-too-large-not-sent-by-a-page-that-sends-on-input` | `submits` `invalid` |
| does not check the size | `file-too-large-not-sent-by-a-page-that-sends-on-input` | `submits` `invalid` |
| drops the bad file | `file-too-large-not-sent-by-a-page-that-sends-on-input` | `files` `submits` `invalid` |
| sends the form with a bad file | `file-too-large-not-sent-by-a-page-that-sends-on-input` | `submits` |
| tells that the field is wrong only after the page has heard input | `file-too-large-not-sent-by-a-page-that-sends-on-input` | `submits` |
| tells a page that sends on input of the choice before | `file-too-large-not-sent-by-a-page-that-sends-on-input` | `submits` |
| checks the size only at change | `file-too-large-not-sent-by-a-page-that-sends-on-input` | `submits` |
| says an error politely and again as an alert | `error-comes-while-in-field` | `announced` |
| says an error politely and again as an alert | `fault-said-once-while-in-field` | `politely` |
| says an error politely and again as an alert | `error-comes-again` | `announced` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the reader and the
page, and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation
imports `fileFieldSuite` from `@webeverything/conformance-vectors`. The dialog, keys, focus and what is seen need a real
browser; elsewhere report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| FF-1 | `check-by-the-page-shows-nothing` `error-comes-again` `markup-in-the-words-of-the-field-stays-words` `disabled-one-button-takes-no-file` `label-seen` `label-pressed` `label-hidden` `label-missing` `help-seen-and-told` `help-and-error-told` `error-comes-while-in-field` `error-taken-away` `required-not-wrong-at-start` `required-wrong-after-leaving` `required-wrong-after-trying-to-send` `required-right-with-a-file` `required-taken-away` `sent-under-its-name` `disabled-takes-no-file` `disabled-later` `enabled-again` `read-only-warns` `one-stop-for-tab` `dialog-asks-as-the-page-says` `dialog-asks-anew-after-a-change` `other-attributes-reach-the-input` `words-change-after-a-choice` `focus-is-seen` `no-words-of-the-platform` `menu-beside-the-field` `menu-over-the-field` `menu-beside-the-one-button` | autofill, undo and the method that reports a check to the reader: the platform's own; that `capture` opens a camera: the platform's; what a screen reader gets as the value of the platform's input; the language of the part's own words: there is no list of words to compare with; the words of a warning |
| FF-2 | `markup-in-the-name-of-a-refused-file` `one-file` `several-files` `name-with-markup` `very-long-name-in-a-narrow-place` `long-label-in-a-narrow-place` `new-choice-replaces-the-names` `chosen-by-keys` `right-again-after-a-refused-name-with-a-line-break` `turning-characters-in-the-list-of-names` `turning-characters-in-the-words-about-a-refused-file` `name-in-hebrew-letters` | files dropped onto the input: the platform's own; what a screen reader is told of a name with a line break or a turning character; the same file dropped twice may send nothing the second time; folders |
| FF-3 | `empty-value-ends-the-fault` `clear-takes-the-files-away` `empty-value-takes-the-files-away` `another-text-changes-nothing` `the-same-name-changes-nothing-and-warns` `a-text-into-an-empty-field` `reset-empties-it` `clear-on-an-empty-field` `clear-ends-the-fault` `reset-ends-the-fault` | |
| FF-4 | `a-wrong-kind-and-a-file-too-large` `every-kind-still-has-a-largest-size` `limits-taken-away-after-the-choice` `page-error-taken-away-leaves-the-file-refused` `ending-does-not-fit` `ending-fits-in-any-case` `type-does-not-fit` `type-fits-without-an-ending` `any-image-fits` `not-an-image` `each-file-fits-one-of-the-list` `one-of-two-does-not-fit` `two-bad-files-both-named` `exactly-the-largest-size` `one-byte-too-large` `one-of-two-too-large` `size-is-rounded-down` `one-byte-above-a-limit-that-is-not-round` `size-in-thousands` `max-size-that-is-no-number` `max-size-of-zero` `max-size-below-one` `max-size-of-one` `unknown-kind-with-endings-only` `unknown-kind-with-a-type` `unknown-kind-with-a-type-among-endings` `unknown-kind-with-a-fitting-ending` `another-name-of-a-kind-with-its-ending` `another-name-of-a-kind-with-another-ending` `a-known-wrong-kind-with-a-fitting-ending` `page-error-wins` `not-sent-with-a-bad-file` `right-again-after-a-good-choice` `accept-narrowed-after-the-choice` `accept-widened-after-the-choice` `max-size-lowered-after-the-choice` `max-size-raised-after-the-choice` `fault-said-once-while-in-field` `every-kind-next-to-other-entries` `every-kind-alone-with-an-unknown-kind` `refused-file-not-sent-by-a-page-that-sends-on-input` `file-too-large-not-sent-by-a-page-that-sends-on-input` `right-file-sent-by-a-page-that-sends-on-input` `refused-file-after-a-right-one-not-sent-on-input` `right-file-after-a-refused-one-sent-on-input` | the wording beyond the file names, the kinds and the size; how many decimals a size is written with; how a size is written in another language; whether a page's `error` alone, with fitting files, stops the form; which other names of a kind a field knows, and so what it takes by such a name with another ending |
| FF-5 | `button-to-take-away-has-the-new-label` `take-away-takes-all-the-files` `button-to-take-away` `take-away` `take-away-by-keys` `nothing-sent-after-taking-away` `take-away-ends-the-fault` `disabled-has-no-button` `button-back-when-enabled` | the order of the two Tab stops while files are chosen; the words of the button beyond the label |
| FF-6 | `dialog-closed-with-nothing-chosen` `dialog-closed-keeps-the-files` | |
| FF-7 | `markup-in-the-words-of-the-button` `button-error-goes-when-the-page-sets-an-empty-value` `button-error-goes-at-a-reset` `button-page-error-stays-when-the-page-empties-it` `one-button` `button-shows-no-name` `button-with-several-files` `button-takes-the-same-file-twice` `button-is-empty-after-a-closed-dialog` `button-error-seen-and-told` `button-error-goes-with-a-closed-dialog` `button-error-goes-when-the-page-empties-it` `button-page-error-stays-after-a-closed-dialog` `button-page-error` `button-by-keys` `button-with-a-long-label` `unknown-as-is-a-field` | `label-hidden` on the one button |
| FF-8 | | that the part opens, reads and sends no file: no observation from outside can show that a file was not read |
| PP-4, PP-5 | `button-to-take-away` `words-readable-on-a-light-page` `words-readable-on-a-dark-page` | the contrast of lines and marks, and that nothing is said by colour alone: a person looks |

Also not graded: PP-3, which is the page's duty.
