# Text field and number field: how to grade an implementation

Suite: `input-family.vectors.ts`, rules IN-1 to IN-13 of the Input Family page. A case asks only for what a reader or a
page can observe. It never asks for class names or a markup shape.

## Words

The **field** is one text field or number field: the platform's own input and everything shown and told with it. The
**input** is that platform input. The **words around the input** are all the words the field shows that are not what
the input holds: the label, the help, the error, the field's own words about what is allowed, the unit, the sign of
required. **Told** means given to assistive technology. **Less** and **more** are the two buttons of a number field.

## Steps

- `render`: build one field and wait until it is drawn. `part` is `text-field` or `number-field`. `attributes` are its
  settings; a setting with no value of its own is `true`. Set them before the field is connected. The field stands in
  a form, in a page that is in `en`.
- `focus`: move the keyboard focus to the input. `leave`: move the focus from the field to something else.
- `pressLabel`: press the words of the label with a pointer.
- `type`: the reader types that text where the cursor is, one key at a time, in the input.
- `caret`: the reader puts the cursor after that many characters.
- `set`: the page sets `value` to that, a text for a text field and a number for a number field.
- `change`: the page changes those settings; `null` takes one away. Then wait until the field is drawn.
- `press`: press `less` or `more` with a pointer.
- `key`: press that key in the input.
- `scroll`: turn the scroll wheel over the input.
- `copy`: the reader selects all of the input and copies.
- `read`: note now, for `readings`, the keys named in `of`.

A step that the platform does not allow, such as typing into a disabled field, is still tried, and then does nothing.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built field, never
taken from `expect`. Prove the driver first: for each key, one sample that breaks that key MUST fail. For the keys that
hold entries to look for (`text`, `noText`, `seenBelow`, `descriptionHas`, `notSaid`, `toldHas`), the driver returns,
in the expected order, the entries for which the key holds.

| Key | The driver returns |
|---|---|
| `sent` | the names and values that the form would send now, as one name to one value |
| `inputType` | the type that the input has, as the platform reports it |
| `valid` | what the validity that the field passes on says of the whole value: valid or not |
| `checkPasses` | what the field's method that checks without telling the reader returns |
| `name` | the accessible name of the input; empty: none |
| `labelSeen` | whether the words of a label are seen |
| `focused` | what has the focus: `field` for the input, `less`, `more`, or `null` for nothing in the field |
| `warned` | whether the developer was given a warning about this field |
| `text` | the entries that the words around the input contain, as seen |
| `noText` | the entries that the words around the input do not contain |
| `seenBelow` | the entries that are seen under the input |
| `descriptionHas` | the entries that the accessible description of the input contains |
| `notSaid` | the entries that assistive technology gets nowhere from the field: not as text, name or description |
| `toldHas` | the entries that the accessible name or the accessible description of the input contains |
| `invalid` | whether the field is told to be wrong |
| `announced` | each time words are said on their own, without the reader moving, from the start of the case: the error's `words` and the `politeness` (`polite` or `assertive`) |
| `requiredTold` | whether assistive technology is told that the input is required |
| `requiredSeen` | whether a word or a sign that says required is seen; a driver returns `true` for a sign that is not the word |
| `value` | what the page reads as `value`; `null`: nothing |
| `events` | the `input` and `change` events that reached the page, in order, from the start of the case, each one listed, also when the same name comes twice; typing gives one `input` for each key |
| `typed` | the text in the input |
| `caret` | how many characters stand before the cursor |
| `onInput` | the settings the field does not know, as they stand on the input |
| `copied` | what the reader got by copying |
| `focusSeen` | whether the focus is seen on the input that has it |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |
| `namedWithLabel` | which of the buttons have the field's label in their accessible name |
| `namesDiffer` | whether the two buttons have different accessible names |
| `buttons` | which of `less` and `more` the field has |

Inside `readings`: `value` and `invalid` as above; `badInput` is what the validity that the field passes on says of
text that is no number; `atEnd` is which of `less` and `more` say that they can do nothing now.

`focusSeen`, `seenBelow`, `labelSeen` and `scroll` need a real browser or a screen. **Web only:** `inputType`,
`valid`, `checkPasses`, `onInput`, `badInput`. On another platform a driver maps them to what that platform has. A case
with a key that a driver cannot read is reported as incomplete, with the name of each such key, and never as passed. A
platform may itself tell that an empty required field is wrong; a driver reports what it reads.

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

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input,
and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`inputFamilySuite` from `@webeverything/conformance-vectors`. Typing, copying, keys, scrolling, focus and what is seen
need a real browser; elsewhere report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| IN-1 | `form-sends-under-name` `checks-are-the-inputs` `unknown-type-is-text` | autofill and undo; the method that reports a check to the reader; each known type but `email` |
| IN-2 | `label-seen-and-pressed` `label-hidden` `label-missing` `placeholder-is-no-label` `placeholder-beside-a-label` | what the warning says |
| IN-3 | `help-and-error-told` | |
| IN-4 | `help-and-error-told` `error-comes-while-in-field` `error-taken-away` | that the words are not told apart by colour alone: a person looks; an error that comes while the reader is elsewhere |
| IN-5 | `required-not-wrong-at-start` | what holds after the reader has left the field or tried to send |
| IN-6 | `value-set-by-the-page` `typing-sends-events` | `input` events for text that is pasted or filled in by the browser |
| IN-7 | `words-change-while-typing` `other-attributes-reach-the-input` | a change of `type`, `required`, `disabled` or the number settings while typing |
| IN-8 | `read-only-sent-and-copied` `disabled-not-sent` | |
| IN-9 | `empty-and-no-number` | an empty required number field |
| IN-10 | `number-too-large` `number-too-small` `number-between-two-steps` `page-error-wins` | the wording of what is allowed, beyond naming the limit or the step; when the words appear |
| IN-11 | `less-and-more` `decimals-of-the-step` `stops-at-the-ends` `arrow-keys-step` `no-steps` `steps-start-at-the-value-attribute` `min-starts-the-steps-before-the-value` `less-goes-to-the-step-below` `steps-start-at-0-without-min-and-value` | a press on an empty field; a `max` that is not on a step; the arrow keys with `no-steps`; how an end is told |
| IN-12 | `scrolling-changes-nothing` | |
| IN-13 | `unit-beside-the-number` | where beside the number the unit stands |
| The focus is seen | `focus-is-seen` | how strong the mark is: a person looks |

Also not graded: dark pages, the size of a button (PP-4) and colours (PP-5).
