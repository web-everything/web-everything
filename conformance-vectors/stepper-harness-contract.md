# Stepper: how to grade an implementation

Suite: `stepper.vectors.ts`, rules ST-1 to ST-8 of the Stepper page. It grades a part that shows one step of a flow at a
time. A case asks only for what a reader or a page can observe. It never asks for class names or a markup shape.

## Words

The **part** is one stepper. A **step** is one block of the page inside it, known by its `id`; its **name** is what the
page gives for it. The **marks** are the page's buttons that lead to a step by its number, from 1; a mark is known as
`mark1`, `mark2` and so on, after its number. `prev` and `next` are the page's buttons that lead one step back and one
step on. The **shown** step is the one that is seen. **Told** means given to assistive technology. A step is **done**
when it was left with Next.

A **stepper inside a step** is a second part that stands in one step of the first. Its buttons are `inner-next` and
`inner-prev`; the keys that begin with `inner` are read on it, all others on the outer part.

Around the part the page has, in this order when moving with `Tab`: something before it (`before`), the part, and
something after it (`after`). Away from them stands a second control (`beside`). Inside the part the order is: the marks,
the fields of the shown step, `prev`, `next`. The page's language is English.

## Steps

- `render`: build one part and wait until it is drawn. `label` is its setting `label`; `null`: none. `attributes` are
  its other settings. `steps` lists what the page puts in it, in order, each with its `id` and `name` (`null`: the page
  gives no name). `off` means that the page has turned the step off. `heading` is a heading that the page wrote in the
  step. `fields` are the fields of the step, each with its `id`: `as` is `line` for a one-line field and `text` for a
  many-line field; `required` means that the browser's own check calls it faulty while it is empty; `check` is another rule of that check: `mail` calls it faulty while it holds something that is no mail address (on the web, an input of type `email`), and not while it is empty; `value` is what it
  holds at the start. `inner` is a stepper that stands in the step, with a `label` and `steps` of its own. `marks` is the
  words of the page's marks, the first one leading to step 1; without it there are no marks. `place` means that the page
  has an element in which the part writes the place. `form` means that a form of the page stands around the whole part, with one button of its own after `after` that sends it, so that `Enter` in a field can send the form as the platform does it; the page's other buttons are then plain buttons (on the web, `type="button"`).
  `cancels` says which `step-request` events the page cancels: `all`, `first` (only the first of the case) or `later`
  (all but the first), or a number: only the one with that number in the case, counted from 1. Set everything before the part is connected. At the start the focus is on `before`.
- `press`: give the thing named in `on` the focus and press it, as a reader does with a pointer or a keyboard. When it
  is a field, only the focus goes there.
- `focus`: give the thing named in `on` the focus, without pressing it.
- `tab`: press `Tab` once. `back-tab`: press `Tab` once with `Shift` held.
- `type`: the reader replaces what the field `field` holds with `text`, without moving the focus to another place than
  that field.
- `key`: press that key where the focus is.
- `set`: the page sets the property `property` of the part to `to`. Then wait until it is drawn.
- `add`: the page adds `step` so that it stands as number `at` plus 1 among all blocks. `remove`: the page removes the
  step of that `id`. `off`: the page turns the step of that `id` off (`to` true) or on again. Then wait until it is drawn.
- `swap`: in one turn the page takes out every step and puts in those of `steps`, all of them new elements, also where an
  `id` or a name is the same. Then wait until it is drawn. A focus that was in a step is lost with it, unless the part
  puts it somewhere.
- `read`: note now, for `readings`, the keys named in `of`.

A step that the platform does not allow is still tried, and then does nothing. What the part says of itself and what is
drawn are read apart: `step` from the property, `shown` from what is seen, `current` from what is told, neither from
another. A case that reads several of them fails a part where they differ. Events are listened for from the start of the
case, and every one is listed: two that are equal are two entries, never one.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`. Lists of steps are their `id`, in the order in which they stand. Prove the driver first: for each
key, one sample that breaks that key MUST fail.

An event is written as one line of words: `step-request 1>2` (from step 1 to step 2), `step-change 1>2`,
`step-blocked 1>2 fields` (the reason last: `fields`, `page` or `locked`; `none` in place of the second number when no
step was asked for, on the last step), and `flow-complete`. The numbers are the `from` and `to` of the event's detail,
from 1.

| Key | The driver returns |
|---|---|
| `shown` | the steps that are seen |
| `told` | the steps whose content is given to assistive technology |
| `partName` | the accessible name of the group that the part is; empty: a group with no name, or no group |
| `stepName` | the accessible names of the groups of the steps that are told, one for each |
| `step` | what the page reads as the property `step` of the part |
| `events` | each event that the part itself sends and that the page hears on the part, in order, each one listed; an event of a stepper inside it is not the part's own |
| `aroundEvents` | as `events`, of the part's own events only, but as the page hears them on the element that stands around the part |
| `atEvents` | for each of those events, in order: its line as `name`, and what `shown`, `current`, `step` and `place` were while the page heard it |
| `current` | the marks that are told as the current step |
| `done` | the marks in which, after the words that the page wrote, words of the part are seen and are also in the accessible name |
| `parts` | the marks in which the page can style those words of the part from outside, by the part name `state` (on the web, `::part(state)`) |
| `markWords` | for each mark, in order, the words that its accessible name begins with, before any words of the part |
| `markTold` | for each mark, what it is told as |
| `unavailable` | of `prev` and the marks other than the current one, those that are told as not available or cannot be pressed: `prev` first, then the marks |
| `place` | the words seen in the page's place element; empty: none |
| `focused` | what has the focus: the `id` of a field, `step:` and the `id` of a step for the group of that step, `prev`, `next`, a mark, `before`, `after` or `beside`; `null`: none of these |
| `typed` | what each field that the case sets up holds, by its `id` |
| `said` | every message that the part has had announced since the start, in order, also through a live region that it added to the page |
| `warned` | whether the developer was given a warning about this part |
| `threw` | whether any error was raised or reported by the part |
| `formSent` | how often the form around the part was sent |
| `headings` | the words of the headings that the page wrote in the steps that are seen |
| `innerShown` | as `shown`, of the stepper inside a step |
| `innerStep` | as `step`, of the stepper inside a step |
| `innerEvents` | as `events`, of the stepper inside a step: only those that it sends itself |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

`shown`, `told`, `partName`, `stepName`, `done`, `parts`, `place`, `focused`, `said` and `headings` need a real browser
or a screen. On a platform without a web page, a driver maps a group, a button, a field and an announcement to what that
platform has, and the part name to that platform's own way of styling a part (PP-6). A case with a key that a driver
cannot read is reported as incomplete, with the name of each such key, and never as passed. The same holds for a case
with a step that a driver cannot take.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line, and no others, in the case of
that line, and MUST pass every case for which it has no line.
The case names are short for `stepper/steps/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| shows every step | `the-first-drawing` | `shown` |
| shows every step | `no-label-warns` | `shown` |
| shows every step | `a-step-without-a-name-is-counted` | `shown` |
| shows every step | `what-was-typed-stays` | `shown` |
| shows every step | `next-goes-one-on` | `shown` |
| shows every step | `previous-goes-one-back` | `readings` `shown` |
| shows every step | `a-mark-goes-to-its-step` | `shown` |
| shows every step | `step-set-by-the-page-goes-one-on` | `shown` |
| shows every step | `previous-on-the-first-step-does-nothing` | `shown` |
| shows every step | `the-buttons-of-an-inner-stepper` | `innerShown` `shown` |
| shows every step | `the-buttons-of-the-outer-stepper` | `shown` |
| shows every step | `an-inner-stepper-finishes-alone` | `shown` |
| shows every step | `step-zero-is-no-step` | `shown` |
| shows every step | `a-step-past-the-end-is-no-step` | `shown` |
| shows every step | `a-step-that-is-no-number` | `shown` |
| shows every step | `locked-a-mark-ahead-does-nothing` | `shown` |
| shows every step | `locked-the-page-cannot-jump-ahead` | `shown` |
| shows every step | `locked-back-to-any-earlier-step` | `shown` |
| shows every step | `locked-forward-again-to-the-first-not-left` | `shown` |
| shows every step | `locked-not-beyond-the-first-not-left` | `readings` `shown` |
| shows every step | `free-any-step-at-any-time` | `readings` `shown` |
| shows every step | `free-the-page-can-jump` | `shown` |
| shows every step | `free-a-jump-asks-nothing` | `shown` |
| shows every step | `free-next-still-asks` | `shown` |
| shows every step | `a-faulty-field-stops-next` | `shown` |
| shows every step | `the-first-faulty-field-gets-the-focus` | `shown` |
| shows every step | `right-fields-let-the-step-go` | `shown` |
| shows every step | `only-the-fields-of-this-step` | `shown` |
| shows every step | `the-page-says-no` | `shown` |
| shows every step | `going-back-with-a-faulty-field` | `readings` `shown` |
| shows every step | `going-back-asks-the-page-nothing` | `readings` `shown` |
| shows every step | `the-page-says-no-to-a-step-that-it-set` | `shown` |
| shows every step | `cancel-and-set-the-step-later` | `readings` `shown` |
| shows every step | `a-step-set-by-the-page-asks-the-fields` | `shown` |
| shows every step | `a-jump-forward-over-done-steps-asks` | `shown` |
| shows every step | `enter-in-a-one-line-field-means-next` | `shown` |
| shows every step | `enter-on-the-last-step-finishes` | `shown` |
| shows every step | `enter-with-a-faulty-field` | `shown` |
| shows every step | `enter-in-a-many-line-field` | `shown` |
| shows every step | `enter-on-previous-goes-back` | `shown` |
| shows every step | `enter-on-next-goes-one-step` | `shown` |
| shows every step | `enter-in-a-field-of-an-inner-stepper` | `innerShown` `shown` |
| shows every step | `a-step-left-by-a-mark-is-not-done` | `readings` `shown` |
| shows every step | `a-blocked-step-is-not-done` | `shown` |
| shows every step | `what-stands-at-each-event` | `atEvents` |
| shows every step | `what-stands-when-blocked` | `atEvents` |
| shows every step | `flow-complete-once-for-each-press` | `shown` |
| shows every step | `a-faulty-last-step-does-not-finish` | `shown` |
| shows every step | `no-event-when-nothing-changes` | `shown` |
| shows every step | `headings-stay-as-written` | `readings` `headings` |
| shows every step | `a-step-added-before` | `shown` |
| shows every step | `a-step-added-after` | `shown` |
| shows every step | `a-step-turned-off-and-on` | `shown` |
| shows every step | `a-step-that-is-off-from-the-start` | `shown` |
| shows every step | `the-current-step-removed-with-the-focus-in-it` | `shown` |
| shows every step | `the-current-step-removed-with-the-focus-elsewhere` | `shown` |
| shows every step | `the-current-step-turned-off` | `shown` |
| shows every step | `the-last-step-removed` | `shown` |
| shows every step | `no-step-left` | `readings` |
| keeps the other steps in the accessibility tree | `the-first-drawing` | `told` `stepName` |
| keeps the other steps in the accessibility tree | `what-was-typed-stays` | `told` |
| keeps the other steps in the accessibility tree | `next-goes-one-on` | `told` |
| keeps the other steps in the accessibility tree | `a-step-without-a-name-is-counted` | `stepName` |
| keeps the other steps in the accessibility tree | `the-focus-goes-to-the-step` | `stepName` |
| keeps the other steps in the accessibility tree | `a-step-added-before` | `stepName` |
| keeps the other steps in the accessibility tree | `a-step-added-after` | `stepName` |
| keeps the other steps in the accessibility tree | `a-step-turned-off-and-on` | `readings` |
| keeps the other steps in the accessibility tree | `a-step-that-is-off-from-the-start` | `stepName` |
| keeps the other steps in the accessibility tree | `names-with-markup-stay-words` | `stepName` |
| does not name the part | `the-first-drawing` | `partName` |
| does not name the part | `names-with-markup-stay-words` | `partName` |
| does not warn about a part with no name | `no-label-warns` | `warned` |
| does not warn about a step with no name | `a-step-without-a-name-is-counted` | `warned` |
| does not count a step with no name | `a-step-without-a-name-is-counted` | `shown` `stepName` `place` |
| builds a step anew on return | `what-was-typed-stays` | `typed` |
| does not take a next button | `a-step-without-a-name-is-counted` | `shown` `stepName` `place` |
| does not take a next button | `what-was-typed-stays` | `typed` `shown` `told` |
| does not take a next button | `next-goes-one-on` | `shown` `told` `step` `events` |
| does not take a next button | `previous-goes-one-back` | `readings` `events` |
| does not take a next button | `previous-is-available-after-next` | `unavailable` |
| does not take a next button | `the-buttons-of-an-inner-stepper` | `innerShown` `innerStep` `innerEvents` |
| does not take a next button | `the-buttons-of-the-outer-stepper` | `shown` `step` `events` `place` |
| does not take a next button | `an-inner-stepper-finishes-alone` | `innerEvents` `innerStep` |
| does not take a next button | `step-zero-is-no-step` | `step` `shown` `events` |
| does not take a next button | `a-step-past-the-end-is-no-step` | `step` `shown` `events` |
| does not take a next button | `a-step-that-is-no-number` | `step` `shown` `events` |
| does not take a next button | `locked-back-to-any-earlier-step` | `events` |
| does not take a next button | `locked-forward-again-to-the-first-not-left` | `readings` `shown` `step` `events` |
| does not take a next button | `locked-not-beyond-the-first-not-left` | `readings` `shown` `unavailable` `events` |
| does not take a next button | `free-next-still-asks` | `events` `focused` |
| does not take a next button | `a-faulty-field-stops-next` | `focused` `events` |
| does not take a next button | `the-first-faulty-field-gets-the-focus` | `focused` `events` |
| does not take a next button | `right-fields-let-the-step-go` | `shown` `events` |
| does not take a next button | `only-the-fields-of-this-step` | `shown` `events` |
| does not take a next button | `the-page-says-no` | `events` |
| does not take a next button | `going-back-with-a-faulty-field` | `readings` `events` |
| does not take a next button | `going-back-asks-the-page-nothing` | `readings` `events` |
| does not take a next button | `cancel-and-set-the-step-later` | `shown` `done` `events` |
| does not take a next button | `a-jump-forward-over-done-steps-asks` | `focused` `events` |
| does not take a next button | `enter-on-the-last-step-finishes` | `shown` `events` |
| does not take a next button | `enter-on-previous-goes-back` | `events` |
| does not take a next button | `enter-on-next-goes-one-step` | `shown` `events` |
| does not take a next button | `the-current-mark-alone` | `readings` `current` |
| does not take a next button | `done-says-so-in-words` | `done` `parts` |
| does not take a next button | `done-stays-after-going-back` | `done` `current` |
| does not take a next button | `a-step-left-by-a-mark-is-not-done` | `done` |
| does not take a next button | `a-blocked-step-is-not-done` | `done` `shown` `unavailable` |
| does not take a next button | `marks-become-available` | `unavailable` |
| does not take a next button | `the-place-in-words` | `readings` `place` |
| does not take a next button | `what-stands-at-each-event` | `atEvents` |
| does not take a next button | `what-stands-when-blocked` | `atEvents` |
| does not take a next button | `the-focus-goes-to-the-step` | `focused` `stepName` |
| does not take a next button | `the-step-is-no-tab-stop` | `readings` `focused` |
| does not take a next button | `flow-complete-once-for-each-press` | `events` `shown` `step` `done` |
| does not take a next button | `a-faulty-last-step-does-not-finish` | `events` `focused` `shown` |
| does not take a next button | `headings-stay-as-written` | `headings` `focused` |
| does not take a next button | `a-step-added-before` | `shown` `step` `place` `current` `done` `stepName` `events` |
| does not take a next button | `a-step-added-after` | `shown` `step` `place` `stepName` `events` |
| does not take a next button | `a-step-that-is-off-from-the-start` | `shown` `stepName` `place` `events` |
| does not take a next button | `the-current-step-removed-with-the-focus-in-it` | `shown` `focused` `place` `step` `events` |
| does not take a next button | `the-current-step-removed-with-the-focus-elsewhere` | `shown` `events` |
| does not take a next button | `the-current-step-turned-off` | `shown` `focused` `place` `events` |
| does not take a next button | `the-last-step-removed` | `shown` `step` `focused` `place` `events` |
| does not take a next button | `no-step-left` | `readings` `events` |
| does not take a next button | `the-name-for-styling` | `parts` |
| does not take a previous button | `what-was-typed-stays` | `shown` `told` |
| does not take a previous button | `previous-goes-one-back` | `shown` `step` `events` |
| does not take a previous button | `going-back-with-a-faulty-field` | `shown` `events` |
| does not take a previous button | `going-back-asks-the-page-nothing` | `shown` `events` |
| does not take a previous button | `enter-on-previous-goes-back` | `shown` `events` |
| does not take a previous button | `the-current-mark-alone` | `current` |
| does not take a previous button | `done-stays-after-going-back` | `current` |
| does not take a previous button | `the-place-in-words` | `place` |
| does not take a mark | `a-mark-goes-to-its-step` | `shown` `step` `events` `current` |
| does not take a mark | `locked-back-to-any-earlier-step` | `shown` `step` `events` |
| does not take a mark | `locked-forward-again-to-the-first-not-left` | `readings` `events` |
| does not take a mark | `locked-not-beyond-the-first-not-left` | `readings` `events` |
| does not take a mark | `free-any-step-at-any-time` | `readings` `shown` `unavailable` `events` |
| does not take a mark | `free-a-jump-asks-nothing` | `shown` `events` |
| does not take a mark | `a-jump-forward-over-done-steps-asks` | `shown` `focused` `events` |
| does not take a mark | `a-step-left-by-a-mark-is-not-done` | `readings` `shown` |
| does not take a mark | `marks-become-available` | `unavailable` |
| does not take the property step | `step-set-by-the-page-goes-one-on` | `shown` `step` `events` `done` |
| does not take the property step | `step-zero-is-no-step` | `warned` |
| does not take the property step | `a-step-past-the-end-is-no-step` | `warned` |
| does not take the property step | `a-step-that-is-no-number` | `warned` |
| does not take the property step | `locked-the-page-cannot-jump-ahead` | `events` |
| does not take the property step | `free-the-page-can-jump` | `shown` `step` `events` |
| does not take the property step | `the-page-says-no-to-a-step-that-it-set` | `events` |
| does not take the property step | `cancel-and-set-the-step-later` | `shown` `done` `events` |
| does not take the property step | `a-step-set-by-the-page-asks-the-fields` | `focused` `events` |
| takes previous on the first step as a change | `previous-on-the-first-step-does-nothing` | `events` |
| does not say that previous is not available | `previous-on-the-first-step-does-nothing` | `unavailable` |
| does not say that previous is not available | `previous-is-available-after-next` | `readings` |
| does not say that previous is not available | `locked-a-mark-ahead-does-nothing` | `unavailable` |
| does not say that previous is not available | `locked-forward-again-to-the-first-not-left` | `readings` |
| does not say that previous is not available | `locked-not-beyond-the-first-not-left` | `readings` |
| does not say that previous is not available | `marks-become-available` | `readings` `unavailable` |
| takes the steps of an inner stepper | `the-buttons-of-an-inner-stepper` | `place` |
| takes the steps of an inner stepper | `the-buttons-of-the-outer-stepper` | `place` |
| takes the buttons of an inner stepper | `the-buttons-of-an-inner-stepper` | `shown` `step` `events` `place` |
| takes the buttons of an inner stepper | `an-inner-stepper-finishes-alone` | `innerEvents` `events` `shown` |
| takes step zero as the first | `step-zero-is-no-step` | `step` `shown` `events` |
| takes a step past the end as the last | `a-step-past-the-end-is-no-step` | `step` `shown` `events` |
| takes a step that is no number as the first | `a-step-that-is-no-number` | `step` `shown` `events` |
| does not warn about a step that is no step | `step-zero-is-no-step` | `warned` |
| does not warn about a step that is no step | `a-step-past-the-end-is-no-step` | `warned` |
| does not warn about a step that is no step | `a-step-that-is-no-number` | `warned` |
| lets a mark jump ahead when locked | `locked-a-mark-ahead-does-nothing` | `shown` `events` `unavailable` `step` |
| lets a mark jump ahead when locked | `locked-not-beyond-the-first-not-left` | `readings` `events` |
| lets the page jump ahead when locked | `locked-the-page-cannot-jump-ahead` | `shown` `step` `events` |
| refuses a jump by the page without saying so | `locked-the-page-cannot-jump-ahead` | `events` |
| holds a step set to the next one as locked | `step-set-by-the-page-goes-one-on` | `shown` `step` `events` `done` |
| holds a step set to the next one as locked | `the-page-says-no-to-a-step-that-it-set` | `events` |
| holds a step set to the next one as locked | `cancel-and-set-the-step-later` | `shown` `done` `events` |
| holds a step set to the next one as locked | `a-step-set-by-the-page-asks-the-fields` | `focused` `events` |
| does not let a step be taken again | `a-mark-goes-to-its-step` | `shown` `step` `events` `current` |
| does not let a step be taken again | `locked-forward-again-to-the-first-not-left` | `shown` `step` `events` |
| does not let a step be taken again | `locked-not-beyond-the-first-not-left` | `shown` `unavailable` `events` |
| does not let a step be taken again | `free-any-step-at-any-time` | `readings` `events` |
| does not let a step be taken again | `free-a-jump-asks-nothing` | `shown` `events` |
| does not let a step be taken again | `a-jump-forward-over-done-steps-asks` | `focused` `events` |
| lets the reader go no further than one step | `a-mark-goes-to-its-step` | `shown` `step` `events` `current` |
| lets the reader go no further than one step | `locked-forward-again-to-the-first-not-left` | `shown` `step` `events` |
| lets the reader go no further than one step | `locked-not-beyond-the-first-not-left` | `shown` `unavailable` `events` |
| lets the reader go no further than one step | `free-any-step-at-any-time` | `readings` `events` |
| lets the reader go no further than one step | `free-the-page-can-jump` | `shown` `step` `events` |
| lets the reader go no further than one step | `free-a-jump-asks-nothing` | `shown` `events` |
| lets the reader go no further than one step | `a-jump-forward-over-done-steps-asks` | `focused` `events` |
| marks steps ahead as available | `previous-on-the-first-step-does-nothing` | `unavailable` |
| marks steps ahead as available | `previous-is-available-after-next` | `readings` `unavailable` |
| marks steps ahead as available | `locked-a-mark-ahead-does-nothing` | `unavailable` |
| marks steps ahead as available | `locked-not-beyond-the-first-not-left` | `readings` `unavailable` |
| marks steps ahead as available | `a-blocked-step-is-not-done` | `unavailable` |
| marks steps ahead as available | `marks-become-available` | `readings` `unavailable` |
| takes free as locked | `a-mark-goes-to-its-step` | `shown` `step` `events` `current` |
| takes free as locked | `free-any-step-at-any-time` | `readings` `shown` `unavailable` `events` |
| takes free as locked | `free-the-page-can-jump` | `shown` `step` `events` |
| takes free as locked | `free-a-jump-asks-nothing` | `shown` `events` |
| takes free as locked | `a-step-left-by-a-mark-is-not-done` | `readings` |
| asks a jump in free mode | `a-mark-goes-to-its-step` | `events` |
| asks a jump in free mode | `free-any-step-at-any-time` | `events` |
| asks a jump in free mode | `free-the-page-can-jump` | `events` |
| asks a jump in free mode | `free-a-jump-asks-nothing` | `shown` `events` |
| asks nothing on next in free mode | `free-next-still-asks` | `shown` `events` `focused` |
| does not ask the fields | `free-next-still-asks` | `shown` `events` `focused` |
| does not ask the fields | `a-faulty-field-stops-next` | `shown` `step` `focused` `events` `done` |
| does not ask the fields | `the-first-faulty-field-gets-the-focus` | `focused` `events` `shown` |
| does not ask the fields | `a-step-set-by-the-page-asks-the-fields` | `shown` `focused` `events` |
| does not ask the fields | `a-jump-forward-over-done-steps-asks` | `shown` `focused` `events` |
| does not ask the fields | `enter-with-a-faulty-field` | `shown` `focused` `events` |
| does not ask the fields | `a-blocked-step-is-not-done` | `done` `shown` `unavailable` |
| does not ask the fields | `a-faulty-last-step-does-not-finish` | `events` `focused` |
| focuses the last faulty field | `the-first-faulty-field-gets-the-focus` | `focused` |
| does not focus a faulty field | `free-next-still-asks` | `focused` |
| does not focus a faulty field | `a-faulty-field-stops-next` | `focused` |
| does not focus a faulty field | `the-first-faulty-field-gets-the-focus` | `focused` |
| does not focus a faulty field | `a-step-set-by-the-page-asks-the-fields` | `focused` |
| does not focus a faulty field | `a-jump-forward-over-done-steps-asks` | `focused` |
| does not focus a faulty field | `a-faulty-last-step-does-not-finish` | `focused` |
| asks the fields of every step | `only-the-fields-of-this-step` | `shown` `events` |
| asks the fields of every step | `going-back-with-a-faulty-field` | `readings` `events` |
| asks the fields of every step | `a-blocked-step-is-not-done` | `done` `shown` `unavailable` |
| asks the fields of every step | `a-faulty-last-step-does-not-finish` | `events` `shown` |
| does not send a request | `next-goes-one-on` | `events` |
| does not send a request | `previous-goes-one-back` | `events` |
| does not send a request | `step-set-by-the-page-goes-one-on` | `events` |
| does not send a request | `the-buttons-of-an-inner-stepper` | `innerEvents` |
| does not send a request | `the-buttons-of-the-outer-stepper` | `events` |
| does not send a request | `an-inner-stepper-finishes-alone` | `innerEvents` |
| does not send a request | `step-zero-is-no-step` | `events` |
| does not send a request | `a-step-past-the-end-is-no-step` | `events` |
| does not send a request | `a-step-that-is-no-number` | `events` |
| does not send a request | `locked-back-to-any-earlier-step` | `events` |
| does not send a request | `locked-forward-again-to-the-first-not-left` | `events` |
| does not send a request | `locked-not-beyond-the-first-not-left` | `events` |
| does not send a request | `right-fields-let-the-step-go` | `events` |
| does not send a request | `only-the-fields-of-this-step` | `events` |
| does not send a request | `the-page-says-no` | `shown` `step` `events` `done` |
| does not send a request | `going-back-with-a-faulty-field` | `events` |
| does not send a request | `going-back-asks-the-page-nothing` | `events` |
| does not send a request | `the-page-says-no-to-a-step-that-it-set` | `shown` `step` `events` |
| does not send a request | `cancel-and-set-the-step-later` | `readings` `events` |
| does not send a request | `a-jump-forward-over-done-steps-asks` | `events` |
| does not send a request | `enter-in-a-one-line-field-means-next` | `events` |
| does not send a request | `enter-on-the-last-step-finishes` | `events` |
| does not send a request | `enter-on-previous-goes-back` | `events` |
| does not send a request | `enter-on-next-goes-one-step` | `events` |
| does not send a request | `enter-in-a-field-of-an-inner-stepper` | `innerEvents` |
| does not send a request | `what-stands-at-each-event` | `atEvents` |
| does not send a request | `what-stands-when-blocked` | `atEvents` |
| does not send a request | `flow-complete-once-for-each-press` | `events` |
| does not send a request | `a-faulty-last-step-does-not-finish` | `events` |
| does not send a request | `a-step-added-before` | `events` |
| does not send a request | `a-step-added-after` | `events` |
| does not send a request | `a-step-that-is-off-from-the-start` | `events` |
| does not send a request | `the-current-step-removed-with-the-focus-in-it` | `events` |
| does not send a request | `the-current-step-removed-with-the-focus-elsewhere` | `events` |
| does not send a request | `the-current-step-turned-off` | `events` |
| does not send a request | `the-last-step-removed` | `events` |
| does not send a request | `no-step-left` | `events` |
| ignores a cancelled request | `the-page-says-no` | `shown` `step` `events` `done` |
| ignores a cancelled request | `the-page-says-no-to-a-step-that-it-set` | `shown` `step` `events` |
| ignores a cancelled request | `cancel-and-set-the-step-later` | `readings` `events` |
| ignores a cancelled request | `what-stands-when-blocked` | `atEvents` |
| asks before going back | `previous-goes-one-back` | `events` |
| asks before going back | `locked-back-to-any-earlier-step` | `events` |
| asks before going back | `locked-forward-again-to-the-first-not-left` | `events` |
| asks before going back | `locked-not-beyond-the-first-not-left` | `events` |
| asks before going back | `free-any-step-at-any-time` | `events` |
| asks before going back | `going-back-with-a-faulty-field` | `shown` `events` |
| asks before going back | `going-back-asks-the-page-nothing` | `shown` `events` |
| asks before going back | `a-jump-forward-over-done-steps-asks` | `events` |
| asks before going back | `enter-on-previous-goes-back` | `events` |
| says nothing when the fields stop it | `free-next-still-asks` | `events` |
| says nothing when the fields stop it | `a-faulty-field-stops-next` | `events` |
| says nothing when the fields stop it | `the-first-faulty-field-gets-the-focus` | `events` |
| says nothing when the fields stop it | `a-step-set-by-the-page-asks-the-fields` | `events` |
| says nothing when the fields stop it | `a-jump-forward-over-done-steps-asks` | `events` |
| says nothing when the fields stop it | `enter-with-a-faulty-field` | `events` |
| says nothing when the fields stop it | `a-faulty-last-step-does-not-finish` | `events` |
| asks the fields only of a button | `a-step-set-by-the-page-asks-the-fields` | `shown` `focused` `events` |
| sends the request before it asks the fields | `free-next-still-asks` | `events` |
| shows every step | `free-the-following-step-set-by-the-page-asks` | `shown` |
| shows every step | `free-a-mark-to-the-following-step-asks-nothing` | `shown` |
| does not take a mark | `free-a-mark-to-the-following-step-asks-nothing` | `shown` `events` |
| does not take the property step | `free-the-following-step-set-by-the-page-asks` | `shown` `step` `events` |
| holds a step set to the next one as locked | `free-the-following-step-set-by-the-page-asks` | `events` |
| takes the following step set by the page for a jump in free mode | `free-the-following-step-set-by-the-page-asks` | `events` |
| takes a mark to the following step for Next in free mode | `free-a-mark-to-the-following-step-asks-nothing` | `shown` `events` |
| takes a mark to the following step for Next in free mode | `a-step-left-by-a-mark-is-not-done` | `done` |
| takes a mark to the following step for Next in free mode | `redrawn-two-of-one-name-in-other-places` | `readings` `done` |
| takes free as locked | `free-a-mark-to-the-following-step-asks-nothing` | `shown` `events` |
| asks a jump in free mode | `free-a-mark-to-the-following-step-asks-nothing` | `shown` `events` |
| asks nothing on next in free mode | `free-the-following-step-set-by-the-page-asks` | `events` |
| does not send a request | `free-the-following-step-set-by-the-page-asks` | `events` |
| sends no change | `free-the-following-step-set-by-the-page-asks` | `events` |
| sends no change | `free-a-mark-to-the-following-step-asks-nothing` | `events` |
| sends the request before it asks the fields | `a-faulty-field-stops-next` | `events` |
| sends the request before it asks the fields | `the-first-faulty-field-gets-the-focus` | `events` |
| sends the request before it asks the fields | `a-step-set-by-the-page-asks-the-fields` | `events` |
| sends the request before it asks the fields | `a-jump-forward-over-done-steps-asks` | `events` |
| sends the request before it asks the fields | `enter-with-a-faulty-field` | `events` |
| ignores Enter in a one-line field | `enter-in-a-one-line-field-means-next` | `shown` `formSent` `events` |
| ignores Enter in a one-line field | `enter-on-the-last-step-finishes` | `formSent` `events` |
| ignores Enter in a one-line field | `enter-with-a-faulty-field` | `events` |
| ignores Enter in a one-line field | `enter-in-a-field-of-an-inner-stepper` | `innerShown` `innerEvents` |
| lets Enter send the form | `enter-in-a-one-line-field-means-next` | `formSent` |
| lets Enter send the form | `enter-on-the-last-step-finishes` | `formSent` |
| takes Enter in a many-line field as Next | `enter-in-a-many-line-field` | `typed` `shown` `events` |
| takes Enter on a button as Next | `enter-on-previous-goes-back` | `shown` `events` |
| finishes without asking the fields | `a-faulty-last-step-does-not-finish` | `events` `focused` |
| sends a request before it finishes | `an-inner-stepper-finishes-alone` | `innerEvents` |
| sends a request before it finishes | `enter-on-the-last-step-finishes` | `events` |
| sends a request before it finishes | `flow-complete-once-for-each-press` | `events` |
| marks two steps as current | `a-mark-goes-to-its-step` | `current` |
| marks two steps as current | `the-current-mark-alone` | `readings` `current` |
| marks two steps as current | `done-stays-after-going-back` | `current` |
| marks two steps as current | `what-stands-at-each-event` | `atEvents` |
| marks two steps as current | `a-step-added-before` | `current` |
| marks no step as current | `the-first-drawing` | `current` |
| marks no step as current | `a-mark-goes-to-its-step` | `current` |
| marks no step as current | `the-current-mark-alone` | `readings` `current` |
| marks no step as current | `done-stays-after-going-back` | `current` |
| marks no step as current | `what-stands-at-each-event` | `atEvents` |
| marks no step as current | `what-stands-when-blocked` | `atEvents` |
| marks no step as current | `a-step-added-before` | `current` |
| shows done by colour only | `step-set-by-the-page-goes-one-on` | `done` |
| shows done by colour only | `cancel-and-set-the-step-later` | `done` |
| shows done by colour only | `done-says-so-in-words` | `done` `parts` |
| shows done by colour only | `done-stays-after-going-back` | `done` |
| shows done by colour only | `a-step-left-by-a-mark-is-not-done` | `done` |
| shows done by colour only | `a-blocked-step-is-not-done` | `done` |
| shows done by colour only | `flow-complete-once-for-each-press` | `done` |
| shows done by colour only | `a-step-added-before` | `done` |
| shows done by colour only | `the-name-for-styling` | `parts` |
| writes done over the words of the page | `done-says-so-in-words` | `done` `markWords` `parts` |
| writes done over the words of the page | `the-name-for-styling` | `parts` |
| writes done over the words of the page | `step-set-by-the-page-goes-one-on` | `done` |
| writes done over the words of the page | `cancel-and-set-the-step-later` | `done` |
| writes done over the words of the page | `the-page-brings-the-reader-back` | `done` |
| writes done over the words of the page | `done-stays-after-going-back` | `done` |
| writes done over the words of the page | `a-step-left-by-a-mark-is-not-done` | `done` |
| writes done over the words of the page | `a-blocked-step-is-not-done` | `done` |
| writes done over the words of the page | `flow-complete-once-for-each-press` | `done` |
| writes done over the words of the page | `a-step-added-before` | `done` |
| writes done over the words of the page | `redrawn-steps-are-the-same-steps` | `done` |
| writes done over the words of the page | `redrawn-with-a-step-more-before` | `done` |
| writes done over the words of the page | `redrawn-with-the-focus-elsewhere` | `done` |
| writes done over the words of the page | `another-step-in-the-place-of-the-current` | `done` |
| gives the done word no name for styling | `done-says-so-in-words` | `parts` |
| gives the done word no name for styling | `the-name-for-styling` | `parts` |
| counts a step left by a mark as done | `a-step-left-by-a-mark-is-not-done` | `done` |
| counts a blocked step as done | `a-faulty-field-stops-next` | `done` |
| counts a blocked step as done | `the-page-says-no` | `done` |
| counts a blocked step as done | `cancel-and-set-the-step-later` | `readings` |
| counts a blocked step as done | `a-blocked-step-is-not-done` | `done` `unavailable` |
| forgets done on the way back | `done-stays-after-going-back` | `done` |
| counts the current step as done | `step-set-by-the-page-goes-one-on` | `done` |
| counts the current step as done | `a-faulty-field-stops-next` | `done` |
| counts the current step as done | `the-page-says-no` | `done` |
| counts the current step as done | `cancel-and-set-the-step-later` | `readings` `done` |
| counts the current step as done | `done-says-so-in-words` | `done` `parts` |
| counts the current step as done | `a-blocked-step-is-not-done` | `done` |
| counts the current step as done | `flow-complete-once-for-each-press` | `done` |
| counts the current step as done | `a-step-added-before` | `done` |
| counts the current step as done | `the-name-for-styling` | `readings` `parts` |
| does not write the place | `the-first-drawing` | `place` |
| does not write the place | `a-step-without-a-name-is-counted` | `place` |
| does not write the place | `the-buttons-of-an-inner-stepper` | `place` |
| does not write the place | `the-buttons-of-the-outer-stepper` | `place` |
| does not write the place | `the-place-in-words` | `readings` `place` |
| does not write the place | `what-stands-at-each-event` | `atEvents` |
| does not write the place | `what-stands-when-blocked` | `atEvents` |
| does not write the place | `a-step-added-before` | `place` |
| does not write the place | `a-step-added-after` | `place` |
| does not write the place | `a-step-turned-off-and-on` | `readings` `place` |
| does not write the place | `a-step-that-is-off-from-the-start` | `place` |
| does not write the place | `the-current-step-removed-with-the-focus-in-it` | `place` |
| does not write the place | `the-current-step-turned-off` | `place` |
| does not write the place | `the-last-step-removed` | `place` |
| writes the place without the total | `the-first-drawing` | `place` |
| writes the place without the total | `a-step-without-a-name-is-counted` | `place` |
| writes the place without the total | `the-buttons-of-an-inner-stepper` | `place` |
| writes the place without the total | `the-buttons-of-the-outer-stepper` | `place` |
| writes the place without the total | `the-place-in-words` | `readings` `place` |
| writes the place without the total | `what-stands-at-each-event` | `atEvents` |
| writes the place without the total | `what-stands-when-blocked` | `atEvents` |
| writes the place without the total | `a-step-added-before` | `place` |
| writes the place without the total | `a-step-added-after` | `place` |
| writes the place without the total | `a-step-turned-off-and-on` | `readings` `place` |
| writes the place without the total | `a-step-that-is-off-from-the-start` | `place` |
| writes the place without the total | `the-current-step-removed-with-the-focus-in-it` | `place` |
| writes the place without the total | `the-current-step-turned-off` | `place` |
| writes the place without the total | `the-last-step-removed` | `place` |
| does not tell a mark as a button | `the-first-drawing` | `markTold` |
| does not tell a mark as a button | `done-says-so-in-words` | `markTold` |
| sends the change before the new step stands | `what-stands-at-each-event` | `atEvents` |
| sends no change | `next-goes-one-on` | `events` |
| sends no change | `previous-goes-one-back` | `events` |
| sends no change | `a-mark-goes-to-its-step` | `events` |
| sends no change | `step-set-by-the-page-goes-one-on` | `events` |
| sends no change | `the-buttons-of-an-inner-stepper` | `innerEvents` |
| sends no change | `the-buttons-of-the-outer-stepper` | `events` |
| sends no change | `an-inner-stepper-finishes-alone` | `innerEvents` |
| sends no change | `step-zero-is-no-step` | `events` |
| sends no change | `a-step-past-the-end-is-no-step` | `events` |
| sends no change | `a-step-that-is-no-number` | `events` |
| sends no change | `locked-back-to-any-earlier-step` | `events` |
| sends no change | `locked-forward-again-to-the-first-not-left` | `events` |
| sends no change | `locked-not-beyond-the-first-not-left` | `events` |
| sends no change | `free-any-step-at-any-time` | `events` |
| sends no change | `free-the-page-can-jump` | `events` |
| sends no change | `free-a-jump-asks-nothing` | `events` |
| sends no change | `right-fields-let-the-step-go` | `events` |
| sends no change | `only-the-fields-of-this-step` | `events` |
| sends no change | `going-back-with-a-faulty-field` | `events` |
| sends no change | `going-back-asks-the-page-nothing` | `events` |
| sends no change | `cancel-and-set-the-step-later` | `events` |
| sends no change | `a-jump-forward-over-done-steps-asks` | `events` |
| sends no change | `enter-in-a-one-line-field-means-next` | `events` |
| sends no change | `enter-on-the-last-step-finishes` | `events` |
| sends no change | `enter-on-previous-goes-back` | `events` |
| sends no change | `enter-on-next-goes-one-step` | `events` |
| sends no change | `enter-in-a-field-of-an-inner-stepper` | `innerEvents` |
| sends no change | `what-stands-at-each-event` | `atEvents` |
| sends no change | `flow-complete-once-for-each-press` | `events` |
| sends no change | `a-faulty-last-step-does-not-finish` | `events` |
| sends no change | `a-step-added-before` | `events` |
| sends no change | `a-step-added-after` | `events` |
| sends no change | `a-step-that-is-off-from-the-start` | `events` |
| sends no change | `the-current-step-removed-with-the-focus-in-it` | `events` |
| sends no change | `the-current-step-removed-with-the-focus-elsewhere` | `events` |
| sends no change | `the-current-step-turned-off` | `events` |
| sends no change | `the-last-step-removed` | `events` |
| sends no change | `no-step-left` | `events` |
| does not move the focus | `the-focus-goes-to-the-step` | `focused` |
| does not move the focus | `the-step-is-no-tab-stop` | `readings` `focused` |
| does not move the focus | `headings-stay-as-written` | `focused` |
| does not move the focus | `the-current-step-turned-off` | `focused` |
| does not move the focus | `the-last-step-removed` | `focused` |
| moves the focus to the first field | `the-focus-goes-to-the-step` | `focused` |
| moves the focus to the first field | `the-step-is-no-tab-stop` | `readings` `focused` |
| moves the focus to the first field | `headings-stay-as-written` | `focused` |
| focuses the step at the first drawing | `the-first-drawing` | `focused` |
| says the new place | `the-focus-goes-to-the-step` | `said` |
| makes the step a Tab stop | `the-step-is-no-tab-stop` | `focused` |
| sends flow-complete only once | `flow-complete-once-for-each-press` | `events` |
| goes back to the first step after finishing | `an-inner-stepper-finishes-alone` | `innerStep` |
| goes back to the first step after finishing | `enter-on-the-last-step-finishes` | `shown` |
| goes back to the first step after finishing | `flow-complete-once-for-each-press` | `events` `shown` `step` `done` `focused` |
| sends a change when nothing changed | `no-event-when-nothing-changes` | `events` |
| writes the place into the heading | `headings-stay-as-written` | `readings` `headings` |
| keeps the old count after a change | `a-step-added-before` | `place` `stepName` |
| keeps the old count after a change | `a-step-added-after` | `place` `stepName` |
| keeps the old count after a change | `a-step-turned-off-and-on` | `readings` `place` |
| keeps the old count after a change | `the-current-step-removed-with-the-focus-in-it` | `place` |
| keeps the old count after a change | `the-current-step-turned-off` | `place` |
| keeps the old count after a change | `the-last-step-removed` | `place` |
| counts a step that is off | `a-step-turned-off-and-on` | `readings` |
| counts a step that is off | `a-step-that-is-off-from-the-start` | `shown` `stepName` `place` |
| counts a step that is off | `the-current-step-turned-off` | `shown` `focused` `place` |
| keeps a removed step current | `the-current-step-removed-with-the-focus-in-it` | `shown` `focused` `place` `step` |
| keeps a removed step current | `the-current-step-removed-with-the-focus-elsewhere` | `shown` |
| keeps a removed step current | `the-current-step-turned-off` | `shown` `focused` `place` |
| keeps a removed step current | `the-last-step-removed` | `shown` `step` `focused` `place` |
| keeps a removed step current | `no-step-left` | `shown` `told` `place` `events` |
| keeps a removed step current | `no-step-left-with-the-focus-in-it` | `shown` `focused` |
| shows the one before when the current one goes | `the-current-step-removed-with-the-focus-in-it` | `shown` `focused` `place` `step` |
| shows the one before when the current one goes | `the-current-step-removed-with-the-focus-elsewhere` | `shown` |
| shows the one before when the current one goes | `the-current-step-turned-off` | `shown` `focused` `place` |
| leaves the focus nowhere when the current step goes | `the-current-step-removed-with-the-focus-in-it` | `focused` |
| leaves the focus nowhere when the current step goes | `the-current-step-turned-off` | `focused` |
| leaves the focus nowhere when the current step goes | `the-last-step-removed` | `focused` |
| takes the focus when it was elsewhere | `the-current-step-removed-with-the-focus-elsewhere` | `focused` |
| sends a change when a step goes | `the-current-step-removed-with-the-focus-in-it` | `events` |
| sends a change when a step goes | `the-current-step-removed-with-the-focus-elsewhere` | `events` |
| sends a change when a step goes | `the-current-step-turned-off` | `events` |
| sends a change when a step goes | `the-last-step-removed` | `events` |
| sends a change when a step goes | `no-step-left` | `events` |
| raises an error with no step left | `no-step-left` | `threw` |
| raises an error with no step left | `no-step-left-with-the-focus-in-it` | `threw` |
| reads a name as HTML | `names-with-markup-stay-words` | `partName` `stepName` |
| does not tell the steps as groups | `the-first-drawing` | `stepName` |
| does not tell the steps as groups | `a-step-without-a-name-is-counted` | `stepName` |
| does not tell the steps as groups | `the-focus-goes-to-the-step` | `stepName` |
| does not tell the steps as groups | `a-step-added-before` | `stepName` |
| does not tell the steps as groups | `a-step-added-after` | `stepName` |
| does not tell the steps as groups | `a-step-turned-off-and-on` | `readings` |
| does not tell the steps as groups | `a-step-that-is-off-from-the-start` | `stepName` |
| does not tell the steps as groups | `names-with-markup-stay-words` | `stepName` |
| does not name the steps | `the-first-drawing` | `stepName` |
| does not name the steps | `a-step-without-a-name-is-counted` | `stepName` |
| does not name the steps | `the-focus-goes-to-the-step` | `stepName` |
| does not name the steps | `a-step-added-before` | `stepName` |
| does not name the steps | `a-step-added-after` | `stepName` |
| does not name the steps | `a-step-turned-off-and-on` | `readings` |
| does not name the steps | `a-step-that-is-off-from-the-start` | `stepName` |
| does not name the steps | `names-with-markup-stay-words` | `stepName` |
| shows every step | `the-page-brings-the-reader-back` | `shown` |
| does not take the property step | `the-page-brings-the-reader-back` | `shown` `step` `done` `unavailable` |
| holds a step set to the next one as locked | `the-page-brings-the-reader-back` | `shown` `step` `done` `unavailable` |
| shows done by colour only | `the-page-brings-the-reader-back` | `done` |
| counts the current step as done | `the-page-brings-the-reader-back` | `done` |
| does not take a next button | `the-events-bubble` | `events` `aroundEvents` |
| does not send a request | `the-events-bubble` | `events` `aroundEvents` |
| ignores a cancelled request | `the-events-bubble` | `events` `aroundEvents` |
| sends a request before it finishes | `the-events-bubble` | `events` `aroundEvents` |
| sends no change | `the-events-bubble` | `events` `aroundEvents` |
| keeps its events from bubbling | `the-events-bubble` | `aroundEvents` |
| keeps flow-complete from bubbling | `the-events-bubble` | `aroundEvents` |
| shows every step | `a-field-that-holds-the-wrong-thing-stops-next` | `readings` `shown` |
| does not take a next button | `a-field-that-holds-the-wrong-thing-stops-next` | `readings` `shown` `focused` `events` |
| does not ask the fields | `a-field-that-holds-the-wrong-thing-stops-next` | `readings` `shown` `focused` `events` |
| does not focus a faulty field | `a-field-that-holds-the-wrong-thing-stops-next` | `readings` |
| does not send a request | `a-field-that-holds-the-wrong-thing-stops-next` | `events` |
| says nothing when the fields stop it | `a-field-that-holds-the-wrong-thing-stops-next` | `readings` `events` |
| sends the request before it asks the fields | `a-field-that-holds-the-wrong-thing-stops-next` | `readings` `events` |
| sends no change | `a-field-that-holds-the-wrong-thing-stops-next` | `events` |
| does not move the focus | `a-field-that-holds-the-wrong-thing-stops-next` | `focused` |
| moves the focus to the first field | `a-field-that-holds-the-wrong-thing-stops-next` | `focused` |
| asks only for empty fields | `a-field-that-holds-the-wrong-thing-stops-next` | `readings` `shown` `focused` `events` |
| shows every step | `free-finishing-shows-a-faulty-step` | `shown` |
| shows every step | `free-finishing-asks-the-shown-step-first` | `shown` |
| shows every step | `free-finishing-shows-the-first-faulty-step` | `shown` |
| shows every step | `a-jump-stops-at-a-faulty-step-between` | `shown` |
| shows every step | `the-page-says-no-to-a-jump-that-would-stop-between` | `shown` |
| shows every step | `finishing-shows-a-faulty-step` | `shown` |
| shows every step | `the-shown-step-of-an-inner-stepper-is-asked` | `shown` |
| shows every step | `a-hidden-step-of-an-inner-stepper-is-not-asked` | `shown` |
| shows every step | `redrawn-steps-are-the-same-steps` | `shown` |
| shows every step | `redrawn-with-a-step-more-before` | `shown` |
| shows every step | `redrawn-with-the-focus-elsewhere` | `shown` |
| shows every step | `another-step-in-the-place-of-the-current` | `shown` |
| shows every step | `redrawn-without-the-last-step` | `shown` |
| does not take a next button | `free-finishing-shows-a-faulty-step` | `shown` `focused` `events` |
| does not take a next button | `free-finishing-asks-the-shown-step-first` | `focused` `events` |
| does not take a next button | `free-finishing-shows-the-first-faulty-step` | `shown` `focused` `events` |
| does not take a next button | `a-jump-stops-at-a-faulty-step-between` | `shown` `focused` `events` |
| does not take a next button | `the-page-says-no-to-a-jump-that-would-stop-between` | `events` |
| does not take a next button | `finishing-shows-a-faulty-step` | `shown` `focused` `events` |
| does not take a next button | `the-shown-step-of-an-inner-stepper-is-asked` | `focused` `events` |
| does not take a next button | `a-hidden-step-of-an-inner-stepper-is-not-asked` | `shown` `events` |
| does not take a next button | `redrawn-steps-are-the-same-steps` | `shown` `step` `done` `unavailable` `focused` `events` |
| does not take a next button | `redrawn-with-a-step-more-before` | `shown` `step` `done` `place` `focused` `events` |
| does not take a next button | `redrawn-with-the-focus-elsewhere` | `shown` `done` `events` |
| does not take a next button | `another-step-in-the-place-of-the-current` | `shown` `step` `done` `unavailable` `focused` `events` |
| does not take a next button | `redrawn-without-the-last-step` | `shown` `step` `place` `focused` `events` |
| does not take a previous button | `a-jump-stops-at-a-faulty-step-between` | `shown` `focused` `events` |
| does not take a previous button | `the-page-says-no-to-a-jump-that-would-stop-between` | `shown` `events` |
| does not take a previous button | `redrawn-steps-are-the-same-steps` | `shown` `step` `focused` `events` |
| does not take a previous button | `another-step-in-the-place-of-the-current` | `shown` `step` `unavailable` `focused` `events` |
| does not take a mark | `free-finishing-shows-a-faulty-step` | `events` |
| does not take a mark | `free-finishing-asks-the-shown-step-first` | `shown` `focused` `events` |
| does not take a mark | `free-finishing-shows-the-first-faulty-step` | `focused` `events` |
| does not take a mark | `a-jump-stops-at-a-faulty-step-between` | `shown` `focused` `events` |
| does not take a mark | `the-page-says-no-to-a-jump-that-would-stop-between` | `events` |
| does not let a step be taken again | `free-finishing-shows-a-faulty-step` | `events` |
| does not let a step be taken again | `free-finishing-asks-the-shown-step-first` | `shown` `focused` `events` |
| does not let a step be taken again | `free-finishing-shows-the-first-faulty-step` | `focused` `events` |
| does not let a step be taken again | `a-jump-stops-at-a-faulty-step-between` | `shown` `focused` `events` |
| does not let a step be taken again | `the-page-says-no-to-a-jump-that-would-stop-between` | `events` |
| lets the reader go no further than one step | `free-finishing-shows-a-faulty-step` | `events` |
| lets the reader go no further than one step | `free-finishing-asks-the-shown-step-first` | `shown` `focused` `events` |
| lets the reader go no further than one step | `free-finishing-shows-the-first-faulty-step` | `focused` `events` |
| lets the reader go no further than one step | `a-jump-stops-at-a-faulty-step-between` | `shown` `focused` `events` |
| lets the reader go no further than one step | `the-page-says-no-to-a-jump-that-would-stop-between` | `events` |
| marks steps ahead as available | `another-step-in-the-place-of-the-current` | `unavailable` |
| takes free as locked | `free-finishing-shows-a-faulty-step` | `events` |
| takes free as locked | `free-finishing-asks-the-shown-step-first` | `shown` `focused` `events` |
| takes free as locked | `free-finishing-shows-the-first-faulty-step` | `focused` `events` |
| asks a jump in free mode | `free-finishing-shows-a-faulty-step` | `events` |
| asks a jump in free mode | `free-finishing-asks-the-shown-step-first` | `shown` `focused` `events` |
| asks a jump in free mode | `free-finishing-shows-the-first-faulty-step` | `events` |
| does not ask the fields | `free-finishing-shows-a-faulty-step` | `shown` `focused` `events` |
| does not ask the fields | `free-finishing-asks-the-shown-step-first` | `focused` `events` |
| does not ask the fields | `free-finishing-shows-the-first-faulty-step` | `shown` `focused` `events` |
| does not ask the fields | `a-jump-stops-at-a-faulty-step-between` | `shown` `focused` `events` |
| does not ask the fields | `the-page-says-no-to-a-jump-that-would-stop-between` | `events` |
| does not ask the fields | `finishing-shows-a-faulty-step` | `shown` `focused` `events` |
| does not ask the fields | `the-shown-step-of-an-inner-stepper-is-asked` | `shown` `focused` `events` |
| does not focus a faulty field | `free-finishing-shows-a-faulty-step` | `focused` |
| does not focus a faulty field | `free-finishing-asks-the-shown-step-first` | `focused` |
| does not focus a faulty field | `free-finishing-shows-the-first-faulty-step` | `focused` |
| does not focus a faulty field | `a-jump-stops-at-a-faulty-step-between` | `focused` |
| does not focus a faulty field | `finishing-shows-a-faulty-step` | `focused` |
| does not focus a faulty field | `the-shown-step-of-an-inner-stepper-is-asked` | `focused` |
| asks the fields of every step | `free-finishing-shows-a-faulty-step` | `shown` `events` |
| asks the fields of every step | `free-finishing-asks-the-shown-step-first` | `focused` |
| asks the fields of every step | `free-finishing-shows-the-first-faulty-step` | `shown` `events` |
| asks the fields of every step | `a-jump-stops-at-a-faulty-step-between` | `shown` `events` |
| asks the fields of every step | `the-page-says-no-to-a-jump-that-would-stop-between` | `events` |
| asks the fields of every step | `finishing-shows-a-faulty-step` | `shown` `events` |
| does not send a request | `a-jump-stops-at-a-faulty-step-between` | `events` |
| does not send a request | `the-page-says-no-to-a-jump-that-would-stop-between` | `shown` `events` |
| does not send a request | `finishing-shows-a-faulty-step` | `events` |
| does not send a request | `a-hidden-step-of-an-inner-stepper-is-not-asked` | `events` |
| does not send a request | `redrawn-steps-are-the-same-steps` | `events` |
| does not send a request | `redrawn-with-a-step-more-before` | `events` |
| does not send a request | `redrawn-with-the-focus-elsewhere` | `events` |
| does not send a request | `another-step-in-the-place-of-the-current` | `events` |
| does not send a request | `redrawn-without-the-last-step` | `events` |
| ignores a cancelled request | `the-page-says-no-to-a-jump-that-would-stop-between` | `shown` `events` |
| asks before going back | `free-finishing-shows-a-faulty-step` | `events` |
| asks before going back | `free-finishing-shows-the-first-faulty-step` | `events` |
| asks before going back | `a-jump-stops-at-a-faulty-step-between` | `events` |
| asks before going back | `the-page-says-no-to-a-jump-that-would-stop-between` | `shown` `events` |
| asks before going back | `finishing-shows-a-faulty-step` | `events` |
| asks before going back | `redrawn-steps-are-the-same-steps` | `events` |
| asks before going back | `another-step-in-the-place-of-the-current` | `events` |
| says nothing when the fields stop it | `free-finishing-shows-a-faulty-step` | `events` |
| says nothing when the fields stop it | `free-finishing-asks-the-shown-step-first` | `events` |
| says nothing when the fields stop it | `free-finishing-shows-the-first-faulty-step` | `events` |
| says nothing when the fields stop it | `a-jump-stops-at-a-faulty-step-between` | `events` |
| says nothing when the fields stop it | `finishing-shows-a-faulty-step` | `events` |
| says nothing when the fields stop it | `the-shown-step-of-an-inner-stepper-is-asked` | `events` |
| sends the request before it asks the fields | `the-shown-step-of-an-inner-stepper-is-asked` | `events` |
| finishes without asking the fields | `free-finishing-shows-a-faulty-step` | `shown` `focused` `events` |
| finishes without asking the fields | `free-finishing-asks-the-shown-step-first` | `focused` `events` |
| finishes without asking the fields | `free-finishing-shows-the-first-faulty-step` | `shown` `focused` `events` |
| finishes without asking the fields | `finishing-shows-a-faulty-step` | `shown` `focused` `events` |
| shows done by colour only | `redrawn-steps-are-the-same-steps` | `done` |
| shows done by colour only | `redrawn-with-a-step-more-before` | `done` |
| shows done by colour only | `redrawn-with-the-focus-elsewhere` | `done` |
| shows done by colour only | `another-step-in-the-place-of-the-current` | `done` |
| forgets done on the way back | `a-jump-stops-at-a-faulty-step-between` | `shown` `focused` `events` |
| forgets done on the way back | `the-page-says-no-to-a-jump-that-would-stop-between` | `events` |
| forgets done on the way back | `redrawn-steps-are-the-same-steps` | `done` `unavailable` |
| counts the current step as done | `redrawn-with-a-step-more-before` | `done` |
| counts the current step as done | `redrawn-with-the-focus-elsewhere` | `done` |
| counts the current step as done | `another-step-in-the-place-of-the-current` | `done` |
| does not write the place | `redrawn-with-a-step-more-before` | `place` |
| does not write the place | `redrawn-without-the-last-step` | `place` |
| writes the place without the total | `redrawn-with-a-step-more-before` | `place` |
| writes the place without the total | `redrawn-without-the-last-step` | `place` |
| sends no change | `free-finishing-shows-a-faulty-step` | `events` |
| sends no change | `free-finishing-asks-the-shown-step-first` | `events` |
| sends no change | `free-finishing-shows-the-first-faulty-step` | `events` |
| sends no change | `a-jump-stops-at-a-faulty-step-between` | `events` |
| sends no change | `the-page-says-no-to-a-jump-that-would-stop-between` | `events` |
| sends no change | `finishing-shows-a-faulty-step` | `events` |
| sends no change | `a-hidden-step-of-an-inner-stepper-is-not-asked` | `events` |
| sends no change | `redrawn-steps-are-the-same-steps` | `events` |
| sends no change | `redrawn-with-a-step-more-before` | `events` |
| sends no change | `redrawn-with-the-focus-elsewhere` | `events` |
| sends no change | `another-step-in-the-place-of-the-current` | `events` |
| sends no change | `redrawn-without-the-last-step` | `events` |
| does not move the focus | `redrawn-steps-are-the-same-steps` | `focused` |
| does not move the focus | `redrawn-with-a-step-more-before` | `focused` |
| does not move the focus | `another-step-in-the-place-of-the-current` | `focused` |
| does not move the focus | `redrawn-without-the-last-step` | `focused` |
| keeps the old count after a change | `redrawn-with-a-step-more-before` | `place` |
| keeps the old count after a change | `redrawn-without-the-last-step` | `place` |
| leaves the focus nowhere when the current step goes | `redrawn-steps-are-the-same-steps` | `focused` |
| leaves the focus nowhere when the current step goes | `redrawn-with-a-step-more-before` | `focused` |
| leaves the focus nowhere when the current step goes | `another-step-in-the-place-of-the-current` | `focused` |
| leaves the focus nowhere when the current step goes | `redrawn-without-the-last-step` | `focused` |
| takes the focus when it was elsewhere | `redrawn-with-the-focus-elsewhere` | `focused` |
| sends a change when a step goes | `redrawn-steps-are-the-same-steps` | `events` |
| sends a change when a step goes | `redrawn-with-a-step-more-before` | `events` |
| sends a change when a step goes | `redrawn-with-the-focus-elsewhere` | `events` |
| sends a change when a step goes | `another-step-in-the-place-of-the-current` | `events` |
| sends a change when a step goes | `redrawn-without-the-last-step` | `events` |
| jumps over a faulty step between | `a-jump-stops-at-a-faulty-step-between` | `shown` `focused` `events` |
| jumps over a faulty step between | `the-page-says-no-to-a-jump-that-would-stop-between` | `events` |
| stays where it was when a step between is faulty | `a-jump-stops-at-a-faulty-step-between` | `shown` `focused` `events` |
| stays where it was when a step between is faulty | `the-page-says-no-to-a-jump-that-would-stop-between` | `events` |
| goes to a faulty step between without asking the page | `a-jump-stops-at-a-faulty-step-between` | `events` |
| goes to a faulty step between without asking the page | `the-page-says-no-to-a-jump-that-would-stop-between` | `shown` `events` |
| asks the page for each step of a jump | `locked-forward-again-to-the-first-not-left` | `events` |
| asks the page for each step of a jump | `locked-not-beyond-the-first-not-left` | `events` |
| finishes with a faulty step before | `free-finishing-shows-a-faulty-step` | `shown` `focused` `events` |
| finishes with a faulty step before | `free-finishing-shows-the-first-faulty-step` | `shown` `focused` `events` |
| finishes with a faulty step before | `finishing-shows-a-faulty-step` | `shown` `focused` `events` |
| asks the steps before the shown one first | `free-finishing-asks-the-shown-step-first` | `shown` `focused` `events` |
| shows the last faulty step | `free-finishing-shows-the-first-faulty-step` | `shown` `focused` `events` |
| asks the fields of a hidden inner step | `a-hidden-step-of-an-inner-stepper-is-not-asked` | `shown` `events` |
| asks no field of an inner stepper | `the-shown-step-of-an-inner-stepper-is-asked` | `shown` `focused` `events` |
| forgets done when the steps are redrawn | `redrawn-steps-are-the-same-steps` | `done` `unavailable` |
| forgets done when the steps are redrawn | `redrawn-with-a-step-more-before` | `done` |
| forgets done when the steps are redrawn | `redrawn-with-the-focus-elsewhere` | `done` |
| forgets done when the steps are redrawn | `another-step-in-the-place-of-the-current` | `done` |
| goes back to the first step when the steps are redrawn | `redrawn-steps-are-the-same-steps` | `shown` `step` `unavailable` `focused` |
| goes back to the first step when the steps are redrawn | `redrawn-with-a-step-more-before` | `shown` `step` `place` `focused` |
| goes back to the first step when the steps are redrawn | `redrawn-with-the-focus-elsewhere` | `shown` |
| goes back to the first step when the steps are redrawn | `another-step-in-the-place-of-the-current` | `shown` `step` `unavailable` `focused` |
| goes back to the first step when the steps are redrawn | `redrawn-without-the-last-step` | `shown` `step` `place` `focused` |
| goes by the place when the steps are redrawn | `redrawn-with-a-step-more-before` | `shown` `step` `done` `place` `focused` |
| goes by the place when the steps are redrawn | `another-step-in-the-place-of-the-current` | `done` `unavailable` |
| takes a new step in an old place as done | `redrawn-with-a-step-more-before` | `done` |
| takes a new step in an old place as done | `another-step-in-the-place-of-the-current` | `done` `unavailable` |
| goes on to the next one when a new step stands in the place | `another-step-in-the-place-of-the-current` | `shown` `step` `unavailable` `focused` |
| shows every step | `redrawn-two-of-one-name-the-second-stays-current` | `shown` |
| shows every step | `redrawn-two-of-one-name-the-second-stays-done` | `shown` |
| shows every step | `redrawn-two-of-one-name-in-other-places` | `readings` `shown` |
| does not take a next button | `redrawn-two-of-one-name-the-second-stays-done` | `readings` `done` |
| does not take a next button | `redrawn-two-of-one-name-in-other-places` | `readings` `shown` `step` `current` `done` `place` |
| does not take a mark | `redrawn-two-of-one-name-the-second-stays-current` | `shown` `step` `current` `place` |
| does not take a mark | `redrawn-two-of-one-name-the-second-stays-done` | `readings` `done` |
| does not take a mark | `redrawn-two-of-one-name-in-other-places` | `readings` `shown` `step` `current` `done` `place` |
| does not let a step be taken again | `redrawn-two-of-one-name-the-second-stays-current` | `shown` `step` `current` `place` |
| does not let a step be taken again | `redrawn-two-of-one-name-the-second-stays-done` | `readings` `done` |
| lets the reader go no further than one step | `redrawn-two-of-one-name-the-second-stays-current` | `shown` `step` `current` `place` |
| lets the reader go no further than one step | `redrawn-two-of-one-name-the-second-stays-done` | `readings` `done` |
| takes free as locked | `redrawn-two-of-one-name-the-second-stays-current` | `shown` `step` `current` `place` |
| takes free as locked | `redrawn-two-of-one-name-the-second-stays-done` | `readings` `done` |
| takes free as locked | `redrawn-two-of-one-name-in-other-places` | `readings` `shown` `step` `current` `done` `place` |
| marks two steps as current | `redrawn-two-of-one-name-the-second-stays-current` | `current` |
| marks two steps as current | `redrawn-two-of-one-name-the-second-stays-done` | `current` |
| marks two steps as current | `redrawn-two-of-one-name-in-other-places` | `current` |
| marks no step as current | `redrawn-two-of-one-name-the-second-stays-current` | `current` |
| marks no step as current | `redrawn-two-of-one-name-the-second-stays-done` | `current` |
| marks no step as current | `redrawn-two-of-one-name-in-other-places` | `current` |
| shows done by colour only | `redrawn-two-of-one-name-the-second-stays-done` | `readings` `done` |
| shows done by colour only | `redrawn-two-of-one-name-in-other-places` | `readings` `done` |
| writes done over the words of the page | `redrawn-two-of-one-name-the-second-stays-done` | `readings` `done` |
| writes done over the words of the page | `redrawn-two-of-one-name-in-other-places` | `readings` `done` |
| counts a step left by a mark as done | `redrawn-two-of-one-name-the-second-stays-current` | `done` |
| counts a step left by a mark as done | `redrawn-two-of-one-name-the-second-stays-done` | `readings` `done` |
| counts a step left by a mark as done | `redrawn-two-of-one-name-in-other-places` | `readings` `done` |
| counts the current step as done | `redrawn-two-of-one-name-the-second-stays-current` | `done` |
| counts the current step as done | `redrawn-two-of-one-name-the-second-stays-done` | `readings` `done` |
| counts the current step as done | `redrawn-two-of-one-name-in-other-places` | `readings` `done` |
| does not write the place | `redrawn-two-of-one-name-the-second-stays-current` | `place` |
| does not write the place | `redrawn-two-of-one-name-the-second-stays-done` | `place` |
| does not write the place | `redrawn-two-of-one-name-in-other-places` | `place` |
| writes the place without the total | `redrawn-two-of-one-name-the-second-stays-current` | `place` |
| writes the place without the total | `redrawn-two-of-one-name-the-second-stays-done` | `place` |
| writes the place without the total | `redrawn-two-of-one-name-in-other-places` | `place` |
| keeps the old count after a change | `redrawn-two-of-one-name-the-second-stays-current` | `place` |
| keeps the old count after a change | `redrawn-two-of-one-name-the-second-stays-done` | `place` |
| forgets done when the steps are redrawn | `redrawn-two-of-one-name-the-second-stays-done` | `done` |
| forgets done when the steps are redrawn | `redrawn-two-of-one-name-in-other-places` | `done` |
| goes back to the first step when the steps are redrawn | `redrawn-two-of-one-name-the-second-stays-current` | `shown` `step` `current` `place` |
| goes back to the first step when the steps are redrawn | `redrawn-two-of-one-name-the-second-stays-done` | `shown` `step` `current` `place` |
| goes back to the first step when the steps are redrawn | `redrawn-two-of-one-name-in-other-places` | `shown` `step` `current` `place` |
| goes by the place when the steps are redrawn | `redrawn-two-of-one-name-the-second-stays-current` | `shown` `step` `current` `place` |
| goes by the place when the steps are redrawn | `redrawn-two-of-one-name-the-second-stays-done` | `shown` `step` `current` `done` `place` |
| goes by the place when the steps are redrawn | `redrawn-two-of-one-name-in-other-places` | `shown` `step` `current` `done` `place` |
| makes the first step of a name current when the steps are redrawn | `redrawn-two-of-one-name-the-second-stays-current` | `shown` `step` `current` `place` |
| makes the first step of a name current when the steps are redrawn | `redrawn-two-of-one-name-in-other-places` | `shown` `step` `current` `place` |
| takes every step of a done name as done when the steps are redrawn | `redrawn-two-of-one-name-the-second-stays-done` | `done` |
| takes every step of a done name as done when the steps are redrawn | `redrawn-two-of-one-name-in-other-places` | `done` |
| matches the steps of one name from the last | `redrawn-two-of-one-name-the-second-stays-current` | `shown` `step` `current` `place` |
| matches the steps of one name from the last | `redrawn-two-of-one-name-the-second-stays-done` | `shown` `step` `current` `done` `place` |
| matches the steps of one name from the last | `redrawn-two-of-one-name-in-other-places` | `shown` `step` `current` `done` `place` |
| does not take a next button | `redrawn-with-fewer-and-only-new-steps` | `focused` `events` |
| does not send a request | `redrawn-with-fewer-and-only-new-steps` | `events` |
| counts the current step as done | `redrawn-with-fewer-and-only-new-steps` | `done` |
| does not write the place | `redrawn-with-fewer-and-only-new-steps` | `place` |
| writes the place without the total | `redrawn-with-fewer-and-only-new-steps` | `place` |
| sends no change | `redrawn-with-fewer-and-only-new-steps` | `events` |
| does not move the focus | `redrawn-with-fewer-and-only-new-steps` | `focused` |
| keeps the old count after a change | `redrawn-with-fewer-and-only-new-steps` | `place` |
| leaves the focus nowhere when the current step goes | `redrawn-with-fewer-and-only-new-steps` | `focused` |
| sends a change when a step goes | `redrawn-with-fewer-and-only-new-steps` | `events` |
| goes by the place when the steps are redrawn | `redrawn-with-fewer-and-only-new-steps` | `done` |
| takes a new step in an old place as done | `redrawn-with-fewer-and-only-new-steps` | `done` |
| shows nothing when none of the old steps is left | `redrawn-with-fewer-and-only-new-steps` | `shown` `step` `place` `focused` |

## Running them

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input,
and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`stepperSuite` from `@webeverything/conformance-vectors`. Presses, keys, focus and what is seen or told need a real
browser; elsewhere report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| ST-1 | `the-first-drawing` `no-label-warns` `a-step-without-a-name-is-counted` `what-was-typed-stays` | what a warning says |
| ST-2 | `next-goes-one-on` `previous-goes-one-back` `a-mark-goes-to-its-step` `step-set-by-the-page-goes-one-on` `previous-on-the-first-step-does-nothing` `previous-is-available-after-next` `the-buttons-of-an-inner-stepper` `the-buttons-of-the-outer-stepper` `an-inner-stepper-finishes-alone` `step-zero-is-no-step` `a-step-past-the-end-is-no-step` `a-step-that-is-no-number` | a fraction as a step; the property read with no step left |
| ST-3 | `locked-a-mark-ahead-does-nothing` `locked-the-page-cannot-jump-ahead` `locked-back-to-any-earlier-step` `locked-forward-again-to-the-first-not-left` `locked-not-beyond-the-first-not-left` `free-any-step-at-any-time` `free-the-page-can-jump` `free-a-jump-asks-nothing` `free-next-still-asks` `free-finishing-shows-a-faulty-step` `free-finishing-asks-the-shown-step-first` `free-finishing-shows-the-first-faulty-step` `free-the-following-step-set-by-the-page-asks` `free-a-mark-to-the-following-step-asks-nothing` | a change of `progression` after the first drawing; whether a mark that is not available is a stop for `Tab` |
| ST-4 | `a-faulty-field-stops-next` `a-field-that-holds-the-wrong-thing-stops-next` `the-first-faulty-field-gets-the-focus` `right-fields-let-the-step-go` `only-the-fields-of-this-step` `the-page-says-no` `going-back-with-a-faulty-field` `going-back-asks-the-page-nothing` `the-page-says-no-to-a-step-that-it-set` `cancel-and-set-the-step-later` `the-page-brings-the-reader-back` `a-step-set-by-the-page-asks-the-fields` `a-jump-forward-over-done-steps-asks` `a-jump-stops-at-a-faulty-step-between` `the-page-says-no-to-a-jump-that-would-stop-between` `finishing-shows-a-faulty-step` `the-shown-step-of-an-inner-stepper-is-asked` `a-hidden-step-of-an-inner-stepper-is-not-asked` `enter-in-a-one-line-field-means-next` `enter-on-the-last-step-finishes` `enter-with-a-faulty-field` `enter-in-a-many-line-field` `enter-on-previous-goes-back` `enter-on-next-goes-one-step` `enter-in-a-field-of-an-inner-stepper` | how the browser shows why a field is faulty (its own message cannot be read by a driver); `Enter` with a modifier; a button with no type inside a form |
| ST-5 | `the-current-mark-alone` `done-says-so-in-words` `done-stays-after-going-back` `a-step-left-by-a-mark-is-not-done` `a-blocked-step-is-not-done` `marks-become-available` `the-place-in-words` | a list that the page puts around the marks; the word for done and its language; the words of the place in another language |
| ST-6 | `what-stands-at-each-event` `what-stands-when-blocked` `the-focus-goes-to-the-step` `the-step-is-no-tab-stop` `flow-complete-once-for-each-press` `a-faulty-last-step-does-not-finish` `no-event-when-nothing-changes` `headings-stay-as-written` `the-events-bubble` | where the focus is while an event is heard; the group names in another language |
| ST-7 | `a-step-added-before` `a-step-added-after` `a-step-turned-off-and-on` `a-step-that-is-off-from-the-start` `the-current-step-removed-with-the-focus-in-it` `the-current-step-removed-with-the-focus-elsewhere` `the-current-step-turned-off` `the-last-step-removed` `no-step-left` `no-step-left-with-the-focus-in-it` `redrawn-steps-are-the-same-steps` `redrawn-with-a-step-more-before` `redrawn-with-the-focus-elsewhere` `another-step-in-the-place-of-the-current` `redrawn-without-the-last-step` `redrawn-two-of-one-name-the-second-stays-current` `redrawn-two-of-one-name-the-second-stays-done` `redrawn-two-of-one-name-in-other-places` `redrawn-with-fewer-and-only-new-steps` | a redraw with more or fewer steps of one name than before (ST-7 would need to say which of them are the same); other changes at once than in these cases; a step hidden in another way than `data-step-off` |
| ST-8 | `names-with-markup-stay-words` `the-name-for-styling` | the size of the buttons (PP-4), which the part draws none of; that nothing is hidden by the page (PP-3) and colours and dark pages (PP-5), which are asked of the page that styles the part |
