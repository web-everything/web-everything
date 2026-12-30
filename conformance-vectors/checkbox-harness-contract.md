# Checkbox and checkbox group: how to grade an implementation

Suite: `checkbox.vectors.ts`, rules CB-1 to CB-6 of the Checkbox page. Where they fit, IN-1 to IN-8 of the Input Family
page hold too; this suite grades what a checkbox does differently. A case asks only for what a reader or a page can
observe. It never asks for class names or a markup shape.

## Words

A **box** is one checkbox: the platform's own control and the words shown and told with it. A **group** is a named set
of boxes; its boxes are its **options**, each known by its value. The **box above** is the one box of a group with
`select-all` that stands for all its options. A box is **on** (checked), **off**, or **partly on**
(`indeterminate`). **Told** means given to assistive technology.

## Steps

- `render`: build one box or one group and wait until it is drawn. `part` is `checkbox` or `checkbox-group`.
  `attributes` are its settings; a setting with no value of its own is `true`. `options` lists the boxes of a group in
  order, each with its `value` and, when it starts so, `checked` and `disabled`. Set everything before the part is
  connected. The part stands in a form, in a page that is in `en`.
- `focus`: move the keyboard focus to the box.
- `press`: press with a pointer. `on` is `box` for a single box, `selectAll` for the box above, else the value of an
  option.
- `pressLabel`: press the words of the box's label with a pointer.
- `key`: press that key where the focus is. `' '` is the space bar.
- `set`: the page sets the property `property` of `on` to `to`.
- `change`: the page changes those settings; `null` takes one away. Then wait until the part is drawn.
- `read`: note now, for `readings`, the keys named in `of`.

A step that the platform does not allow, such as pressing a disabled box, is still tried, and then does nothing.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`. Lists of options are in the order in which they stand. Prove the driver first: for each key, one
sample that breaks that key MUST fail.

| Key | The driver returns |
|---|---|
| `inputType` | the type that the platform's control of a single box reports; `null`: there is no platform control |
| `checked` | what the page reads as `checked` of a single box |
| `sent` | what the form would send now: each name to the list of the values sent under it, in order; empty: nothing |
| `name` | the accessible name of a single box; empty: none |
| `labelSeen` | whether the words of the label of the box, or of the group, are seen |
| `told` | what assistive technology is told of a single box: `on`, `off` or `mixed` |
| `sign` | which sign is seen on a single box: `on`, `off` or `mixed` |
| `events` | the `input` and `change` events of a single box that reached the page, in order, from the start of the case, each one listed, also when the same name comes twice |
| `focused` | `box` when a single box has the focus, else `null` |
| `enterLeft` | for each press of `Enter` in order, whether the part left the key to the form: it neither cancelled it nor acted on it |
| `groupTold` | whether assistive technology is told that the boxes are one group |
| `groupName` | the accessible name of the group; empty: none |
| `selectAll` | what assistive technology is told of the box above: `on` (all), `off` (none) or `mixed` (some) |
| `selectAllName` | the accessible name of the box above; empty: none |
| `boxes` | the values of the options that are on |
| `changes` | one entry for each `change` that reached the page from a group or from one of its options, in order, from the start of the case: `group` for the group, else the value of the option |
| `values` | for each `change` of the group in order, the values that it carries as on |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

Inside `readings`: `checked`, `sent`, `told`, `sign`, `selectAll` and `boxes`, as above.

`labelSeen` and `sign` need a real browser or a screen. **Web only:** `inputType`. On another platform a driver maps it
to what that platform has. A case with a key that a driver cannot read is reported as incomplete, with the name of each
such key, and never as passed.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line, and no others, in the case of that line, and
MUST pass every case for which it has no line.
The case names are short for `checkbox/box/<name>` or `checkbox/group/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| draws its own box in place of the input | `form-sends-the-value` | `inputType` |
| sends on in place of the value | `form-sends-the-value` | `sent` |
| sends on in place of the value | `disabled-is-not-sent` | `readings` |
| sends on in place of the value | `changed-later-keeps-focus-and-state` | `sent` |
| sends nothing for a box without a value | `on-without-value-and-off` | `readings` |
| sends a box the reader has switched off | `on-without-value-and-off` | `readings` |
| sends a disabled box | `disabled-is-not-sent` | `readings` |
| lets a disabled box be pressed | `disabled-is-not-sent` | `readings` `events` |
| gives the box no name | `label-seen-and-pressed` | `name` |
| gives the box no name | `changed-later-keeps-focus-and-state` | `name` |
| hides the label of a box | `label-seen-and-pressed` | `labelSeen` |
| does nothing when the label is pressed | `label-seen-and-pressed` | `checked` |
| sends no events when a press switches off | `each-press-sends-input-and-change` | `events` |
| sends events when the page sets checked | `set-by-property` | `events` |
| does not show a state the page sets | `set-by-property` | `sign` |
| keeps the box on when the attribute is taken away | `set-by-attribute` | `readings` |
| sends events when the attribute changes | `set-by-attribute` | `events` |
| does not take Space | `space-changes-enter-does-not` | `readings` `events` |
| does not take Space | `changed-later-keeps-focus-and-state` | `checked` `sent` |
| changes the box with Enter | `space-changes-enter-does-not` | `readings` `enterLeft` |
| keeps Enter from the form | `space-changes-enter-does-not` | `enterLeft` |
| tells partly on as off | `partly-on-told-seen-not-sent` | `told` |
| tells partly on as off | `press-ends-partly-on` | `readings` |
| tells partly on as off | `partly-on-set-by-property` | `told` |
| tells partly on as off | `partly-on-taken-by-attribute` | `readings` |
| draws partly on like off | `partly-on-told-seen-not-sent` | `sign` |
| draws partly on like off | `partly-on-set-by-property` | `sign` |
| sends partly on as a value | `partly-on-told-seen-not-sent` | `sent` |
| keeps the box partly on after a press | `press-ends-partly-on` | `readings` |
| does not show partly on that the page sets | `partly-on-set-by-property` | `told` `sign` |
| sends events when the page sets partly on | `partly-on-set-by-property` | `events` |
| keeps partly on when the attribute is taken away | `partly-on-taken-by-attribute` | `readings` |
| drops the focus when the label changes | `changed-later-keeps-focus-and-state` | `focused` |
| builds the box anew when the label changes | `changed-later-keeps-focus-and-state` | `checked` `sent` |
| keeps the old name for sending | `changed-later-keeps-focus-and-state` | `sent` |
| does not tell that the boxes are a group | `named-by-its-label` | `groupTold` |
| gives the group no name | `named-by-its-label` | `groupName` |
| shows no label on the group | `named-by-its-label` | `labelSeen` |
| sends only the first box of a group | `sends-the-values-that-are-on` | `sent` |
| gives the box above no name | `box-above-says-none-some-all` | `selectAllName` |
| says none where some are on | `box-above-says-none-some-all` | `readings` |
| says none where some are on | `box-above-follows-the-page` | `selectAll` |
| says all where some are on | `box-above-says-none-some-all` | `readings` |
| says all where some are on | `box-above-follows-the-page` | `selectAll` |
| sends one change for each box from the box above | `box-above-sets-every-box` | `changes` |
| sends one change for each box from the box above | `box-above-passes-a-disabled-box-that-is-on` | `changes` |
| only switches on from the box above | `box-above-sets-every-box` | `readings` `values` |
| only switches on from the box above | `box-above-passes-a-disabled-box-that-is-on` | `readings` |
| switches on a disabled box | `box-above-passes-a-disabled-box-that-is-off` | `boxes` `values` |
| switches off a disabled box | `box-above-passes-a-disabled-box-that-is-on` | `readings` |
| lets the change of a box reach the page too | `one-change-from-the-group` | `changes` |
| sends only the pressed value | `one-change-from-the-group` | `values` |
| sends a change when the page sets a box | `box-above-follows-the-page` | `changes` |
| does not follow the page in the box above | `box-above-follows-the-page` | `selectAll` |
| sends a disabled box | `box-above-passes-a-disabled-box-that-is-on` | `readings` |
| sends only the first box of a group | `box-above-sets-every-box` | `readings` |
| sends only the first box of a group | `box-above-passes-a-disabled-box-that-is-on` | `readings` |
| sends only the first box of a group | `one-change-from-the-group` | `sent` |
| keeps sending what the group sent at the start | `box-above-sets-every-box` | `readings` |
| keeps sending what the group sent at the start | `box-above-passes-a-disabled-box-that-is-on` | `readings` |
| keeps sending what the group sent at the start | `one-change-from-the-group` | `sent` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input,
and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`checkboxSuite` from `@webeverything/conformance-vectors`. Presses, keys, focus and what is seen need a real browser;
elsewhere report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| CB-1 | `form-sends-the-value` `on-without-value-and-off` `disabled-is-not-sent` | a box that is both on and partly on |
| CB-2 | `label-seen-and-pressed` | on which side of the box the label stands; a hidden or missing label (IN-2) |
| CB-3 | `each-press-sends-input-and-change` `set-by-property` `set-by-attribute` `space-changes-enter-does-not` | the box's own `value` changed by the page |
| CB-4 | `partly-on-told-seen-not-sent` `press-ends-partly-on` `partly-on-set-by-property` `partly-on-taken-by-attribute` | what the sign looks like, beyond that it is not the sign for off: a person looks; partly on ended by a press of `Space` or on the label |
| CB-5 | `changed-later-keeps-focus-and-state` | a change of `required`; what a change of `disabled` does beyond sending and pressing, such as to the focus; a change in a group, such as an option added |
| CB-6 | `named-by-its-label` `sends-the-values-that-are-on` `box-above-says-none-some-all` `box-above-sets-every-box` `box-above-passes-a-disabled-box-that-is-off` `box-above-passes-a-disabled-box-that-is-on` `one-change-from-the-group` `box-above-follows-the-page` | what the box above says while a disabled box differs from the rest; whether a disabled box that is on is among the values of a `change`; `input` events in a group; whether the label of the box above is seen |

Also not graded: help, error and required (IN-3 to IN-5, graded for the fields), dark pages, the size of a control and
colours.
