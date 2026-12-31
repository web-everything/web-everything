# Notification: how to grade an implementation

Suite: `notification.vectors.ts`, rules NT-1 to NT-12 of the Notification page. A case asks only for what a reader or a
page can observe. It never asks for class names or a markup shape.

## Words

The **region** is the one place where notifications stand. A **notification** has a message and may have a kind
(`severity`), a time (`duration`), an action and an id. It is **shown** while it stands in the region, and **waiting**
while it is held for a free place. The **lengths** of `short` and `long` are the implementation's own; the driver knows
them, and `long` is longer than `short`. In a step, `close:Saved` is the close button of the notification with the
message `Saved`, `action:Saved` is its action, and `page:button` is a button of the page outside the region.

## Steps

- `render`: build the region with `attributes` (`label`, `stack-limit`) and wait until it is drawn. The page has a
  button outside the region. The pointer is not over the region, the page is seen, and nothing has the focus.
- `show`: the page shows a notification with `message`, and with `severity`, `duration`, `action` (`label`, `id`) and
  `id` where the step gives them; then wait until it is drawn. Keep the id that is returned. With `atLoad`, call it as
  soon as the page has loaded, in the same task in which the region is made, without waiting before.
- `wait`: let that much time pass on a clock that the driver controls. `time` alone: the time of a `short` or a `long`
  one, and enough more that one shown for that time has left. With `part` (`half`, `three-quarters`): that share of the
  length, and no more.
- `look`: read `shown` now and keep it for `shownEach`.
- `point`: move the pointer over the region (`region`) or away from it (`page`).
- `focus`: move the keyboard focus there.
- `activate`: work that button, without moving the pointer or the focus.
- `key`: press that key where the focus is.
- `visibility`: the page becomes hidden from the reader (`hidden` true), or is seen again.
- `dismiss`: the page closes the notification of that `id`; with `of`, of the id that the `show` of that number
  returned, the first `show` of the case being 1.
- `clear`: the page closes all.
- `change`: the page changes those settings of the region; then wait until it is drawn.
- `move`: the page moves the region to another place in the page; then wait until it is drawn. No time passes.
- `cover`: the page lays content of its own over the whole window, as high as its own styles can put it.

A step takes no time on the driver's clock unless it is a `wait`.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built region, never
taken from `expect`. It is read at the end of the case unless its row says otherwise. Prove the driver first: for each
key, one sample that breaks that key MUST fail.

| Key | The driver returns |
|---|---|
| `shown` | the messages of the notifications that are seen, in reading order |
| `shownEach` | what `shown` returns at each `look` step, in order |
| `said` | one entry for each announcement that assistive technology gets from the region, in order, from the start of the case: `politely` or `at once`, then `: `, then the words announced, parts joined by one space. A word that only names the kind is left out of the entry |
| `events` | one entry for each notification event that reached the document, in order, from the start of the case: `shown`, the id and the severity; `dismissed`, the id and the reason; or `action`, the id and the action's id. Where one step closes one and shows another, the `dismissed` entry is written first. Where one `clear` closes several, their entries stand in the order in which the events came, which is that of the `show` steps that first gave their ids |
| `eventBubbles` | whether every one of these events reaches a listener on the document |
| `eventCancelable` | whether any of these events says that it can be cancelled |
| `returned` | for each `show` step in order, the id it returned: the given id as it is, `new` for an id that is not empty and that no other notification has, when none was given |
| `drawn` | whether anything of the region is seen |
| `pressThrough` | whether a press where the region stands reaches the page below |
| `landmark` | whether assistive technology lists the region as a landmark |
| `name` | the accessible name of the region |
| `named` | whether that name is not empty |
| `above` | whether every shown notification is seen on top of the page's own content, also where that content lies in the same place |
| `focused` | what has the focus: `page:button`; `note:` and the message, for anything inside that notification; `null`: neither |
| `noElement` | of the expected tag names, those of which the region holds no element that came from a message |
| `marked` | whether any two shown notifications of different kinds differ in something besides colour, such as a word or a shape |
| `kindTold` | of the shown notifications of kind `warning` or `error`, the messages of those whose kind assistive technology is told |
| `closeNamed` | of the shown notifications, the messages of those that have a close button with a name |
| `leftToPage` | for each `key` step in order, whether the region left the key's own action to the page |

`drawn`, `shown`, `above`, `marked` and `pressThrough` need a real browser or a screen. **Web only:** `landmark`,
`eventBubbles`, `noElement`. On another platform a driver maps the events to those of its own part. A case with
a key that a driver cannot read is reported as incomplete, with the name of each such key, and never as passed.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line in the case of that line, and on
the model MUST pass every case for which it has no line. An implementation with such a fault may fail more cases. The
case names are short for `notification/region/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| draws a box while it is empty | `empty-region` | `drawn` |
| catches a press while it is empty | `empty-region` | `pressThrough` |
| is no landmark | `empty-region` | `landmark` |
| has no name without a label | `empty-region` | `named` |
| keeps the first label | `label-changed-later` | `name` |
| takes the focus when it shows one with an action | `showing-takes-no-focus` | `focused` |
| returns nothing when no id is given | `ids` | `returned` |
| cannot close by the id it returned | `ids` | `shown` |
| reads the message as markup | `markup-is-text` | `shown` `noElement` |
| takes an unknown severity as error | `unknown-severity` | `events` `said` |
| does not know the word danger | `danger-is-error` | `events` |
| takes an unknown duration as indefinite | `unknown-duration` | `shown` |
| adds a second one for the id of one that is shown | `same-id-while-shown` | `shown` |
| keeps the old time at the same id | `same-id-while-shown` | `shownEach` |
| announces again although the message is the same | `same-id-while-shown` | `said` |
| sends an event for an update | `same-id-while-shown` | `events` |
| adds a second one for the id of one that waits | `same-id-while-waiting` | `shown` |
| moves a changed one that waits to the end | `same-id-while-waiting` | `shown` |
| announces a changed one while it waits | `same-id-while-waiting` | `said` |
| says everything politely | `said-politely-or-at-once` | `said` |
| leaves the words of the action out | `said-politely-or-at-once` | `said` |
| says the words of the close button after the action | `said-politely-or-at-once` | `said` |
| does not announce the first one after loading | `first-one-after-loading` | `said` |
| gives no severity when none is given | `first-one-after-loading` | `events` |
| tells the kind by colour only | `kind-without-colour` | `marked` |
| does not tell assistive technology the kind | `kind-without-colour` | `kindTold` |
| makes a new one wait at a limit of one | `replaced-at-one` | `shown` `events` |
| replaces without an event | `replaced-at-one` | `events` |
| sends no event for one that moves up | `stack-and-waiting` | `events` |
| rounds a limit that is no whole number down | `limit-not-a-whole-number` | `shown` `events` |
| takes a limit of zero as no limit | `limit-of-zero` | `shown` `events` |
| drops the sign of a limit below zero | `limit-below-zero` | `shown` `events` |
| gives an error the short time without a duration | `times-without-a-duration` | `shownEach` |
| lets a success stay without a duration | `times-without-a-duration` | `shown` |
| takes the time from the kind although short or long is given | `times-as-given` | `shownEach` |
| lets an indefinite one leave | `times-as-given` | `shown` |
| runs the time of one with an action | `with-an-action-it-stays` | `shown` |
| lets time run under the pointer | `time-stands-still-under-the-pointer` | `shownEach` |
| starts the time again when the pointer leaves | `time-stands-still-under-the-pointer` | `shown` |
| lets time run while the focus is in the region | `time-stands-still-with-the-focus` | `shownEach` |
| starts the time again when the focus leaves | `time-stands-still-with-the-focus` | `shown` |
| lets time run on a hidden page | `time-stands-still-on-a-hidden-page` | `shownEach` |
| starts the time again when the page is seen again | `time-stands-still-on-a-hidden-page` | `shown` |
| keeps time still after the focused one is closed | `focused-one-closed-and-time-runs` | `shown` |
| gives the close button no name | `close-button` | `closeNamed` |
| calls a close by the reader programmatic | `close-button` | `events` |
| takes Escape from outside the region | `escape-in-and-outside-the-region` | `leftToPage` |
| closes the newest on Escape although another has the focus | `escape-in-and-outside-the-region` | `shown` |
| does not take Escape in the region | `escape-in-and-outside-the-region` | `shown` `leftToPage` |
| leaves for the page although a next one is shown | `focus-goes-to-the-next-one` | `focused` |
| loses the focus when the last one with it leaves | `focus-goes-back` | `focused` |
| keeps the notification after its action | `events-after-an-action` | `shown` `events` |
| closes before it sends the action | `events-after-an-action` | `events` |
| sends events that do not bubble | `events-after-an-action` | `eventBubbles` |
| says that an event can be cancelled | `events-after-an-action` | `eventCancelable` |
| cannot close one that waits | `dismiss-from-the-page` | `events` |
| sends an event for an unknown id | `dismiss-from-the-page` | `events` |
| lets one that waits move up while it clears | `clear-with-some-waiting` | `shown` `said` `events` |
| tells of a clear newest first | `clear-with-some-waiting` | `events` |
| starts the time again when it is moved | `region-moved` | `shown` |
| loses the ones that wait when it is moved | `region-moved` | `shown` |
| falls behind the page when it is moved | `region-moved` | `above` |
| announces again when it is moved | `region-moved` | `said` |
| does not know the word danger | `danger-stays-as-long-as-an-error` | `shownEach` |
| says everything politely | `danger-is-error` | `said` |
| gives an error the short time without a duration | `danger-stays-as-long-as-an-error` | `shownEach` |
| says a danger politely | `danger-is-error` | `said` |
| gives a danger the short time | `danger-stays-as-long-as-an-error` | `shownEach` |
| makes a new one wait at a limit of one | `limit-not-a-whole-number` | `shown` `events` |
| makes a new one wait at a limit of one | `limit-of-zero` | `shown` `events` |
| makes a new one wait at a limit of one | `limit-below-zero` | `shown` `events` |
| replaces without an event | `limit-not-a-whole-number` | `events` |
| replaces without an event | `limit-of-zero` | `events` |
| replaces without an event | `limit-below-zero` | `events` |
| returns nothing when no id is given | `an-id-of-the-page-is-never-made-up` | `returned` |
| makes up an id that the page gave | `an-id-of-the-page-is-never-made-up` | `returned` `shown` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own calls and
input, and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation
imports `notificationSuite` from `@webeverything/conformance-vectors`. It needs a clock that the driver controls; focus,
keys and what is seen need a real browser; elsewhere report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| NT-1 | `empty-region` `label-changed-later` `showing-takes-no-focus` `region-moved` | which word names a region without a `label`; above the page before a move |
| NT-2 | `ids` `an-id-of-the-page-is-never-made-up` `markup-is-text` `unknown-severity` `danger-is-error` `danger-stays-as-long-as-an-error` `unknown-duration` `same-id-while-shown` `same-id-while-waiting` `first-one-after-loading` | that the developer is warned about an unknown word; an update that changes the severity or the action |
| NT-3 | `said-politely-or-at-once` `first-one-after-loading` `same-id-while-shown` `clear-with-some-waiting` | what a real screen reader speaks: a person listens |
| NT-4 | `kind-without-colour` | whether the word or shape is understood: a person looks |
| NT-5 | `replaced-at-one` `stack-and-waiting` `limit-not-a-whole-number` `limit-of-zero` `limit-below-zero` `same-id-while-waiting` | that the developer is warned about such a limit; `stack-limit` changed later; which event comes first at a replacement |
| NT-6 | `times-without-a-duration` `times-as-given` `with-an-action-it-stays` `unknown-duration` | the lengths; when the time of one that waited begins |
| NT-7 | `time-stands-still-under-the-pointer` `time-stands-still-with-the-focus` `time-stands-still-on-a-hidden-page` `focused-one-closed-and-time-runs` | two of these at once |
| NT-8 | `close-button` `escape-in-and-outside-the-region` | `Escape` with the focus in the region but in no notification (the newest closes) |
| NT-9 | `focus-goes-to-the-next-one` `focus-goes-back` | what inside the next one takes the focus; a place to go back to that is gone |
| NT-10 | `events-after-an-action` `replaced-at-one` `close-button` `unknown-severity` `dismiss-from-the-page` | |
| NT-11 | `dismiss-from-the-page` `clear-with-some-waiting` | `clear` with nothing to close |
| NT-12 | `region-moved` | a region taken out of the page and not put back |

Also not graded: the size of what is pressed (PP-4) and the colours (PP-5); look, place, movement and swiping; and a
region under a modal dialog that opens later, which is an open point.
