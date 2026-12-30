# Segmented control: how to grade an implementation

Suite: `segmented-control.vectors.ts`, rules SG-1 to SG-8 of the Segmented Control page. Where they fit, IN-1 to IN-8
of the Input Family page hold too; this suite grades what a segmented control does differently. A case asks only for
what a reader or a page can observe. It never asks for class names or a markup shape.

## Words

The **control** is one segmented control: a named row of choices. Its **options** are those choices, each known by its
value and shown with its words. The **chosen** option is the one that stands for the control's value. **Told** means
given to assistive technology.

## Steps

- `render`: build one control and wait until it is drawn. `attributes` are its settings; a setting with no value of its
  own is `true`. `options` lists the options in order, each with its `value`, its `words` and, when it is one that
  cannot be chosen, `disabled`. `dir` is `rtl` for a page that reads right to left; else the page reads left to right
  and is in `en`. `width` is `narrow` when the control is given less width than its options need side by side, and
  `wide` when it is given more. Set everything before the control is connected. The control stands in a form.
- `tab`: the reader moves into the control with `Tab` from what stands before it.
- `press`: press the option whose value is `on` with a pointer.
- `key`: press that key where the focus is; `' '` is the space bar. `held` is a modifier held down with it.
- `set`: the page sets the property `property` of the control to `to`.
- `change`: the page changes those settings of the control; `null` takes one away. Then wait until it is drawn.
- `add`: the page adds that option after the last one; then wait until it is drawn.
- `remove`: the page removes the option of that `value`; then wait until it is drawn.
- `redraw`: in one go, the page puts new options with the same values and words in place of all options; then wait until
  it is drawn.
- `reset`: the reader's form is reset.
- `read`: note now, for `readings`, the keys named in `of`.

A step that the platform does not allow, such as pressing a disabled option, is still tried, and then does nothing.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built control, never
taken from `expect`. Lists of options are values, in the order in which the options stand. Prove the driver first: for
each key, one sample that breaks that key MUST fail.

| Key | The driver returns |
|---|---|
| `groupTold` | whether assistive technology is told that the options are one group of choices of which one is chosen |
| `groupName` | the accessible name of that group; empty: none |
| `choices` | the options that are told as a choice of the group |
| `chosen` | the options that are told to be chosen |
| `seenChosen` | the options that are seen as chosen |
| `moreThanColour` | whether the chosen option is still told apart by sight when colours are taken away |
| `warned` | whether the developer was given a warning about this control |
| `focused` | the option that has the focus; `null`: none |
| `stops` | the options that moving through the page with `Tab` reaches |
| `keysLeft` | for each key pressed with a modifier, in order, whether the control left it to the browser: it neither cancelled it nor acted on it |
| `events` | the `input` and `change` events of the control that reached the page, in order, from the start of the case, each one listed, also when the same name comes twice |
| `value` | what the page reads as `value`; `null`: nothing |
| `sent` | what the form would send now: each name to the list of the values sent under it, in order; empty: nothing |
| `reachable` | the options that the reader can bring fully into view, by looking or by scrolling the control |
| `seenAtOnce` | the options that are fully in view without scrolling the control or pressing anything |
| `inPlace` | whether the control stays within the width it is given, so that the page need not scroll sideways for it |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

Inside `readings`: `choices`, `chosen`, `focused`, `stops`, `events` and `sent`, as above.

`seenChosen`, `moreThanColour`, `reachable`, `seenAtOnce` and `inPlace` need a real browser or a screen; a person may
have to look for `moreThanColour`. On a platform without a web page, a driver maps a group of choices and a form to what that platform
has. A case with a key that a driver cannot read is reported as incomplete, with the name of each such key, and never
as passed.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line, and no others, in the case of that line, and
MUST pass every case for which it has no line.
The case names are short for `segmented-control/row/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| does not tell that the choices are a group | `a-named-group-of-choices` | `groupTold` |
| gives the group no name | `a-named-group-of-choices` | `groupName` |
| tells no choices | `a-named-group-of-choices` | `choices` |
| tells no choices | `an-option-added` | `readings` |
| does not tell which is chosen at the start | `a-named-group-of-choices` | `chosen` |
| does not tell which is chosen at the start | `keys-with-a-modifier-stay-the-browsers` | `chosen` |
| does not tell which is chosen at the start | `pressing-the-chosen-sends-nothing` | `chosen` |
| does not tell which is chosen at the start | `value-taken-away` | `readings` |
| does not tell which is chosen at the start | `unknown-value-by-property-changes-nothing` | `chosen` |
| does not tell which is chosen at the start | `unknown-value-by-attribute-changes-nothing` | `chosen` |
| does not tell which is chosen at the start | `the-whole-control-disabled` | `readings` |
| does not tell which is chosen at the start | `an-option-added` | `readings` |
| does not tell which is chosen at the start | `the-chosen-one-removed` | `readings` |
| shows no chosen one at the start | `a-named-group-of-choices` | `seenChosen` |
| shows the choice by a colour alone | `a-named-group-of-choices` | `moreThanColour` |
| warns although the control has a name | `a-named-group-of-choices` | `warned` |
| does not warn about a missing name | `no-name-warns` | `warned` |
| chooses the first when there is no value | `no-value-none-chosen` | `chosen` |
| chooses the first when there is no value | `space-chooses-when-none-is-chosen` | `readings` `events` |
| chooses the first when there is no value | `none-chosen-nothing-sent` | `sent` |
| takes no focus when none is chosen | `no-value-none-chosen` | `focused` `stops` |
| takes no focus when none is chosen | `unknown-value-none-chosen` | `focused` |
| takes no focus when none is chosen | `a-disabled-one-is-never-the-start` | `focused` `stops` |
| takes no focus when none is chosen | `space-chooses-when-none-is-chosen` | `readings` `chosen` `events` |
| takes no focus when none is chosen | `the-chosen-one-removed` | `stops` |
| chooses the first for an unknown value | `unknown-value-none-chosen` | `chosen` |
| chooses the first for an unknown value | `a-value-before-its-option` | `readings` `chosen` |
| chooses a disabled one that value names | `a-disabled-one-is-never-the-start` | `chosen` `focused` `stops` |
| puts the focus on a disabled first one | `a-disabled-one-is-never-the-start` | `focused` `stops` |
| makes every option a stop | `no-value-none-chosen` | `stops` |
| makes every option a stop | `a-disabled-one-is-never-the-start` | `stops` |
| makes every option a stop | `one-stop-at-the-chosen` | `focused` `stops` |
| makes every option a stop | `arrows-choose-and-go-round` | `readings` |
| makes every option a stop | `the-whole-control-disabled` | `readings` |
| enters at the first when another is chosen | `one-stop-at-the-chosen` | `focused` `stops` |
| enters at the first when another is chosen | `arrows-choose-and-go-round` | `readings` |
| stops at the ends | `arrows-choose-and-go-round` | `readings` `events` |
| moves the focus without choosing | `arrows-choose-and-go-round` | `readings` `events` |
| moves the focus without choosing | `right-to-left` | `readings` |
| moves the focus without choosing | `up-and-down-in-a-right-to-left-page` | `readings` |
| moves the focus without choosing | `home-and-end` | `readings` |
| moves the focus without choosing | `a-disabled-one-is-passed-over` | `readings` `events` |
| ignores the reading direction | `right-to-left` | `readings` |
| does not take Home and End | `home-and-end` | `readings` |
| takes keys with a modifier | `keys-with-a-modifier-stay-the-browsers` | `chosen` `events` `keysLeft` |
| sends change twice for a choice | `arrows-choose-and-go-round` | `events` |
| sends change twice for a choice | `space-chooses-when-none-is-chosen` | `readings` `events` |
| sends change twice for a choice | `choosing-sends-input-and-change-once` | `events` |
| sends change twice for a choice | `a-disabled-one-is-passed-over` | `events` |
| sends change twice for a choice | `a-reset-goes-back-to-the-value-attribute` | `events` |
| sends change twice for a choice | `options-drawn-anew-keep-the-choice` | `events` |
| sends no input event | `arrows-choose-and-go-round` | `events` |
| sends no input event | `space-chooses-when-none-is-chosen` | `readings` `events` |
| sends no input event | `choosing-sends-input-and-change-once` | `events` |
| sends no input event | `a-disabled-one-is-passed-over` | `events` |
| sends no input event | `a-reset-goes-back-to-the-value-attribute` | `events` |
| sends no input event | `options-drawn-anew-keep-the-choice` | `events` |
| sends events for pressing the chosen one | `space-chooses-when-none-is-chosen` | `events` |
| sends events for pressing the chosen one | `pressing-the-chosen-sends-nothing` | `events` |
| clears the choice on a second press | `space-chooses-when-none-is-chosen` | `chosen` |
| clears the choice on a second press | `pressing-the-chosen-sends-nothing` | `chosen` |
| sends events when the page sets the property | `set-by-property` | `events` |
| does not show a property set by the page | `set-by-property` | `seenChosen` |
| does not follow the value attribute | `set-by-attribute` | `chosen` `value` |
| sends events when the attribute changes | `set-by-attribute` | `events` |
| clears the choice for an unknown property value | `unknown-value-by-property-changes-nothing` | `chosen` `value` |
| keeps the unknown word as value | `unknown-value-by-property-changes-nothing` | `value` |
| clears the choice for an unknown attribute value | `unknown-value-by-attribute-changes-nothing` | `chosen` `sent` |
| lets the arrows choose a disabled one | `a-disabled-one-is-passed-over` | `readings` |
| lets a disabled one be pressed | `a-disabled-one-is-passed-over` | `readings` `events` |
| sends a disabled control | `the-whole-control-disabled` | `readings` |
| lets a disabled control be chosen in | `the-whole-control-disabled` | `readings` `events` |
| keeps a disabled control as a stop | `the-whole-control-disabled` | `readings` |
| sends the words in place of the value | `unknown-value-by-attribute-changes-nothing` | `sent` |
| sends the words in place of the value | `the-whole-control-disabled` | `readings` |
| sends the words in place of the value | `a-form-sends-the-chosen-value` | `sent` |
| sends the words in place of the value | `a-reset-goes-back-to-the-value-attribute` | `readings` `sent` |
| sends an empty value when none is chosen | `none-chosen-nothing-sent` | `sent` |
| sends an empty value when none is chosen | `the-chosen-one-removed` | `sent` |
| hides options although there is room | `wide-every-option-is-seen-at-once` | `seenAtOnce` |
| cuts off the options that do not fit | `narrow-every-option-can-be-reached` | `reachable` |
| spills out of its place | `narrow-every-option-can-be-reached` | `inPlace` |
| does not take up an added option | `an-option-added` | `readings` |
| does not take up an added option | `a-value-before-its-option` | `chosen` |
| does not let an added option be chosen | `an-option-added` | `readings` |
| sends change when another one is removed | `the-chosen-one-removed` | `readings` |
| chooses another when the chosen one is removed | `the-chosen-one-removed` | `readings` `sent` |
| sends no change when the chosen one is removed | `the-chosen-one-removed` | `readings` |
| keeps sending the removed value | `the-chosen-one-removed` | `sent` |
| loses its stop when the chosen one is removed | `the-chosen-one-removed` | `stops` |
| does not take the up and down arrows | `up-and-down-in-a-right-to-left-page` | `readings` |
| turns up and down round on a right-to-left page | `up-and-down-in-a-right-to-left-page` | `readings` |
| does not take Space | `space-chooses-when-none-is-chosen` | `readings` `chosen` `events` |
| keeps the choice when value is taken away | `value-taken-away` | `chosen` |
| forgets a value that no option has yet | `a-value-before-its-option` | `chosen` |
| sends events when the option of the value comes | `a-value-before-its-option` | `events` |
| loses the choice when the options are drawn anew | `options-drawn-anew-keep-the-choice` | `chosen` |
| clears the choice on a reset | `a-reset-goes-back-to-the-value-attribute` | `chosen` `sent` |
| keeps the old form value on a reset | `a-reset-goes-back-to-the-value-attribute` | `sent` |
| chooses the first when there is no value | `a-disabled-one-is-not-chosen-by-the-property` | `chosen` `value` `sent` |
| chooses the first when there is no value | `a-disabled-one-is-not-chosen-by-the-attribute` | `chosen` `sent` |
| sends an empty value when none is chosen | `a-disabled-one-is-not-chosen-by-the-property` | `sent` |
| sends an empty value when none is chosen | `a-disabled-one-is-not-chosen-by-the-attribute` | `sent` |
| lets the property choose a disabled one | `a-disabled-one-is-not-chosen-by-the-property` | `chosen` `value` `sent` |
| lets the attribute choose a disabled one | `a-disabled-one-is-not-chosen-by-the-attribute` | `chosen` `sent` |
| makes every option a stop | `the-stop-goes-with-the-arrows` | `chosen` `stops` |
| enters at the first when another is chosen | `the-stop-goes-with-the-arrows` | `chosen` |
| stops at the ends | `the-stop-goes-with-the-arrows` | `chosen` `stops` |
| moves the focus without choosing | `the-stop-goes-with-the-arrows` | `chosen` `stops` |
| keeps the stop where it was before an arrow chose | `the-stop-goes-with-the-arrows` | `stops` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input,
and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`segmentedControlSuite` from `@webeverything/conformance-vectors`. Presses, keys, focus, width and what is seen need a
real browser; elsewhere report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| SG-1 | `a-named-group-of-choices` `no-name-warns` | what the warning says; whether the name is seen (IN-2) |
| SG-2 | `no-value-none-chosen` `unknown-value-none-chosen` `a-disabled-one-is-never-the-start` | |
| SG-3 | `one-stop-at-the-chosen` `arrows-choose-and-go-round` `the-stop-goes-with-the-arrows` `right-to-left` `up-and-down-in-a-right-to-left-page` `space-chooses-when-none-is-chosen` `home-and-end` `keys-with-a-modifier-stay-the-browsers` | that `Space` doesn't scroll the page; `Enter` on an option; `Shift` |
| SG-4 | `choosing-sends-input-and-change-once` `pressing-the-chosen-sends-nothing` `set-by-property` `set-by-attribute` `value-taken-away` `a-value-before-its-option` `unknown-value-by-property-changes-nothing` `unknown-value-by-attribute-changes-nothing` | the property set to nothing; a value given before its option by the property, or while another option is chosen; what the reader chooses before that option comes |
| SG-5 | `a-disabled-one-is-never-the-start` `a-disabled-one-is-passed-over` `the-whole-control-disabled` | how a disabled option looks; an option or the chosen one becoming disabled later; `Home` and `End` with a disabled first or last one |
| SG-6 | `a-form-sends-the-chosen-value` `a-reset-goes-back-to-the-value-attribute` `none-chosen-nothing-sent` `unknown-value-by-attribute-changes-nothing` `the-whole-control-disabled` | |
| SG-7 | `narrow-every-option-can-be-reached`, `wide-every-option-is-seen-at-once` | whether it wraps or scrolls; that the focused option is scrolled into view |
| SG-8 | `an-option-added` `options-drawn-anew-keep-the-choice` `the-chosen-one-removed` | where the focus goes when the option that has it is removed; the chosen one moved or its value changed |

Also not graded: help, error and required (IN-3 to IN-5, graded for the fields), dark pages, the size of a control and
colours.
