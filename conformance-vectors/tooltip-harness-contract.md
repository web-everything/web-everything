# Tooltip: how to grade an implementation

Suite: `tooltip.vectors.ts`, rules TT-1 to TT-9 of the Tooltip page. A case asks only for what a reader, a developer or
a page can observe. It never asks for class names or a markup shape.

## Words

A **control** is a button of the page, known by its id and its name. A **tooltip** is a few words that describe one
control. A tooltip is **seen** when its words can be read on the screen, also when the
reader has to scroll in it for the last of them. **Told** means given to assistive technology.
The **pointer** is a mouse or what works like one; it **rests** when it stays still on one place.

## Steps

- `render`: build the page and wait until it is drawn. `controls` are its controls, in order, each with `id`, `name`
  and, where the page gives one, its own `description`. After the last one stands one more button, `after`, without a
  tooltip. The tooltips stand before all of them in the page, because after a press on a tooltip `Tab` goes on from where
  it stands. `tooltips` are the tooltips: `for` is the id of the control it describes, `words` its text, `placement` the
  side asked for, `button` the words of a button that the page wrongly put into it. `around: closes-on-escape` puts the
  controls into something that `Escape` closes, such as an open panel. `box: cuts-off` puts each control into a small box
  that cuts off what reaches out of it. `edge: top` puts the controls at the top edge of the window. `dir: rtl` is a page
  that reads right to left; else it reads left to right. `width: narrow` is a window 320 CSS pixels wide;
  `textSize: large` is text at twice the usual size. `room: none-beside` leaves the control no room for a tooltip at its
  start or at its end. `pointer: touch` is a device whose only pointer is a finger. Set
  everything before the parts are connected. At the start the focus is nowhere and the pointer is on no control.
- `hover`: the pointer moves onto the control `on`, and stays. The next step follows at once, before the resting time has passed.
- `wait`: nothing is done for a while. `for: rest` is longer than the time a still pointer must rest before the part opens;
  `for: long` is far longer than that time and than the time given for the way over. Both times are values of the
  organisation or the theme: the driver reads or sets them, and this contract names no number for them.
- `travel`: the pointer moves from the control onto the tooltip that is seen, at the speed of a hand, through the space
  between them, within the time the part is set to give for that way. With none seen, nothing happens.
- `away`: the pointer moves to an empty place.
- `tab`: press `Tab` once. From the start, it reaches the first control.
- `back-tab`: press `Tab` once with `Shift` held. From `after`, it reaches the last control.
- `press`: press the control `on` with the pointer; `on: tooltip` presses the tooltip that is seen.
- `long-press`: hold a finger on the control `on` until the platform takes it as a long press, then lift it.
- `key`: press that key where the focus is.
- `words`: the page changes the words of the tooltip of the control `of` to `to`; then wait until it is drawn.
- `add`: the page adds that control after the last one; then wait until it is drawn.
- `remove`: the page removes the control `id`.
- `remove-tooltip`: the page removes the tooltip of the control `of`.
- `read`: note now, for `readings`, the keys named in `of`.

A press on a button or a field gives it the focus; where the platform does not focus a button on a press, the driver
does so as part of the step. A step with nothing to act on is still tried, and then does nothing.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built page, never
taken from `expect`. Prove the driver first: for each key, one sample that breaks that key MUST fail.

| Key | The driver returns |
|---|---|
| `names` | for each control that is on the page, its id and its accessible name |
| `described` | for each control that is on the page, and for each control that a `remove` step took out (the driver keeps hold of it), its id and the list of the texts told as its description, sorted alphabetically; empty: none |
| `seen` | the words of each tooltip that is seen, in the order of the tooltips |
| `focused` | the id of the control that has the focus, or `after`; `tooltip`: the focus is on a tooltip or in it, also on a box in it that scrolls; `null`: nowhere |
| `warned` | whether the developer was given a warning about a tooltip |
| `aroundOpen` | whether the thing around the controls is still open |
| `placed` | the side of its control on which the seen tooltip stands: `top`, `bottom`, `start` (where reading starts) or `end`; `null`: none is seen |
| `aboveOrBelow` | whether the seen tooltip stands above or below its control; `null`: none is seen |
| `whole` | whether the whole of the seen tooltip, with all its words, is inside the window and nothing cuts it off; `null`: none is seen |
| `covers` | whether the seen tooltip lies over any part of its control; `null`: none is seen |
| `longPressLeft` | for each long press, in order, whether the part left it to the platform: it did not cancel it |
| `parts` | which of the part names `panel` the page can style the seen tooltip by, from outside (on the web, `::part()`) |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

Inside `readings`: `seen`, `described`, `focused` and `aroundOpen`, as above.

`seen`, `placed`, `aboveOrBelow`, `whole`, `covers` and `longPressLeft` need a real browser or a screen. On a platform without a web
page, a driver maps a control, its description and a tooltip to what that platform has, and the part name to that
platform's own way of styling a part. A case with a key that a driver
cannot read is reported as incomplete, with the name of each such key, and never as passed.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line, and no others, in the case of
that line, and MUST pass every case for which it has no line.
The case names are short for `tooltip/hint/<name>`.
The samples that make a tooltip a stop for `Tab` draw its box right after the control in the order of `Tab`, wherever
the page wrote the tooltip.

| Faulty sample | Case | Keys |
|---|---|---|
| does not tell the words as a description | `told-also-while-not-seen` | `described` |
| does not tell the words as a description | `beside-a-description-of-the-page` | `described` |
| does not tell the words as a description | `a-control-that-comes-later` | `readings` |
| does not tell the words as a description | `changed-words-are-told-and-seen` | `readings` `described` |
| does not tell the words as a description | `the-tooltip-removed` | `readings` |
| does not tell the words as a description | `a-long-press-is-the-browsers` | `described` |
| tells the words only while they are seen | `told-also-while-not-seen` | `described` |
| tells the words only while they are seen | `beside-a-description-of-the-page` | `described` |
| tells the words only while they are seen | `a-control-that-comes-later` | `readings` |
| tells the words only while they are seen | `a-long-press-is-the-browsers` | `described` |
| drops the description of the page | `beside-a-description-of-the-page` | `described` |
| drops the description of the page | `the-tooltip-removed` | `readings` |
| uses the words as the name | `told-also-while-not-seen` | `names` `described` |
| uses the words as the name | `beside-a-description-of-the-page` | `names` `described` |
| uses the words as the name | `a-control-that-comes-later` | `readings` |
| uses the words as the name | `changed-words-are-told-and-seen` | `readings` `described` |
| uses the words as the name | `the-tooltip-removed` | `readings` |
| uses the words as the name | `a-long-press-is-the-browsers` | `described` |
| does not warn about a missing for | `no-for-warns` | `warned` |
| does not warn about an unknown for | `an-unknown-for-warns` | `warned` |
| warns although the control is there | `told-also-while-not-seen` | `warned` |
| does not find a control that comes later | `a-control-that-comes-later` | `readings` `seen` |
| opens at once for a passing pointer | `the-pointer-rests` | `readings` |
| does not open when the pointer rests | `the-pointer-rests` | `readings` |
| does not open when the pointer rests | `a-press-on-the-control-closes` | `readings` |
| does not open when the pointer rests | `the-pointer-moves-over-to-the-tooltip` | `readings` `seen` |
| does not open when the pointer rests | `closes-when-both-have-left` | `readings` |
| does not open when the pointer rests | `closed-until-the-reader-comes-back` | `readings` `seen` |
| does not open when the pointer rests | `escape-with-the-focus-elsewhere` | `readings` `aroundOpen` |
| does not open when the pointer rests | `one-tooltip-at-a-time` | `seen` |
| does not open for the keyboard | `a-control-that-comes-later` | `seen` |
| does not open for the keyboard | `the-keyboard-opens-at-once` | `seen` `placed` `covers` |
| does not open for the keyboard | `closes-when-both-have-left` | `readings` |
| does not open for the keyboard | `escape-closes-only-the-tooltip` | `readings` |
| does not open for the keyboard | `one-tooltip-at-a-time` | `readings` |
| does not open for the keyboard | `at-the-edge-it-turns` | `placed` `whole` `covers` |
| does not open for the keyboard | `the-side-asked-for` | `placed` `covers` |
| does not open for the keyboard | `start-in-a-right-to-left-page` | `placed` `covers` |
| does not open for the keyboard | `start-with-room-on-neither-side` | `aboveOrBelow` `whole` `covers` |
| does not open for the keyboard | `a-box-that-cuts-off` | `seen` `whole` |
| does not open for the keyboard | `large-text-wraps` | `seen` `whole` `covers` |
| does not open for the keyboard | `changed-words-are-told-and-seen` | `readings` `seen` |
| does not open for the keyboard | `the-control-removed` | `readings` |
| does not open for the keyboard | `the-tooltip-removed` | `readings` |
| does not open for the keyboard | `the-part-name-for-styling` | `seen` `parts` |
| waits before opening for the keyboard | `a-control-that-comes-later` | `seen` |
| waits before opening for the keyboard | `the-keyboard-opens-at-once` | `seen` `placed` `covers` |
| waits before opening for the keyboard | `closes-when-both-have-left` | `readings` |
| waits before opening for the keyboard | `escape-closes-only-the-tooltip` | `readings` |
| waits before opening for the keyboard | `one-tooltip-at-a-time` | `readings` |
| waits before opening for the keyboard | `at-the-edge-it-turns` | `placed` `whole` `covers` |
| waits before opening for the keyboard | `the-side-asked-for` | `placed` `covers` |
| waits before opening for the keyboard | `start-in-a-right-to-left-page` | `placed` `covers` |
| waits before opening for the keyboard | `start-with-room-on-neither-side` | `aboveOrBelow` `whole` `covers` |
| waits before opening for the keyboard | `a-box-that-cuts-off` | `seen` `whole` |
| waits before opening for the keyboard | `large-text-wraps` | `seen` `whole` `covers` |
| waits before opening for the keyboard | `changed-words-are-told-and-seen` | `readings` `seen` |
| waits before opening for the keyboard | `the-control-removed` | `readings` |
| waits before opening for the keyboard | `the-tooltip-removed` | `readings` |
| waits before opening for the keyboard | `the-part-name-for-styling` | `seen` `parts` |
| opens when the focus comes from a press | `focus-from-a-press-does-not-open` | `seen` |
| opens when the focus comes from a press | `a-press-on-the-control-closes` | `seen` |
| does not close on a press of the control | `focus-from-a-press-does-not-open` | `seen` |
| does not close on a press of the control | `a-press-on-the-control-closes` | `seen` |
| closes on the way to the tooltip | `the-pointer-moves-over-to-the-tooltip` | `seen` |
| closes by a clock | `the-pointer-moves-over-to-the-tooltip` | `seen` |
| closes by a clock | `stays-while-the-control-has-the-focus` | `seen` |
| closes by a clock | `stays-while-the-pointer-is-there` | `seen` |
| closes although the control has the focus | `stays-while-the-control-has-the-focus` | `seen` |
| closes although the pointer is there | `stays-while-the-pointer-is-there` | `readings` |
| stays open when pointer and focus have left | `closes-when-both-have-left` | `readings` `seen` |
| does not close on Escape | `escape-closes-only-the-tooltip` | `readings` `aroundOpen` |
| does not close on Escape | `closed-until-the-reader-comes-back` | `readings` |
| does not close on Escape | `escape-with-the-focus-elsewhere` | `seen` |
| lets Escape close what is around as well | `escape-closes-only-the-tooltip` | `readings` |
| lets Escape close what is around as well | `escape-with-the-focus-elsewhere` | `aroundOpen` |
| takes Escape when nothing is seen | `escape-closes-only-the-tooltip` | `aroundOpen` |
| moves the focus on Escape | `escape-closes-only-the-tooltip` | `readings` |
| moves the focus on Escape | `escape-with-the-focus-elsewhere` | `focused` |
| opens again although the reader stayed | `focus-from-a-press-does-not-open` | `seen` |
| opens again although the reader stayed | `a-press-on-the-control-closes` | `seen` |
| opens again although the reader stayed | `closed-until-the-reader-comes-back` | `readings` |
| does not open again after Escape | `closed-until-the-reader-comes-back` | `seen` |
| shows two tooltips at once | `one-tooltip-at-a-time` | `seen` |
| makes the tooltip a stop for Tab | `stays-while-the-pointer-is-there` | `focused` |
| makes the tooltip a stop for Tab | `escape-with-the-focus-elsewhere` | `focused` |
| makes the tooltip a stop for Tab | `the-tooltip-takes-no-focus` | `focused` |
| takes the focus on a press | `the-tooltip-takes-no-focus` | `readings` |
| does not warn about something to press | `something-to-press-warns` | `warned` |
| ignores placement | `the-side-asked-for` | `placed` |
| ignores placement | `start-in-a-right-to-left-page` | `placed` |
| takes start as the left side | `start-in-a-right-to-left-page` | `placed` |
| does not turn at the edge | `at-the-edge-it-turns` | `placed` `whole` |
| covers the control | `the-keyboard-opens-at-once` | `covers` |
| covers the control | `at-the-edge-it-turns` | `covers` |
| covers the control | `the-side-asked-for` | `covers` |
| covers the control | `start-in-a-right-to-left-page` | `covers` |
| covers the control | `start-with-room-on-neither-side` | `covers` |
| covers the control | `large-text-wraps` | `covers` |
| is cut off by the box around the control | `a-box-that-cuts-off` | `whole` |
| leaves the window with large text | `large-text-wraps` | `whole` |
| keeps the old words in sight | `changed-words-are-told-and-seen` | `seen` |
| keeps telling the old words | `changed-words-are-told-and-seen` | `described` |
| stays open when the control is removed | `the-control-removed` | `seen` |
| stays in sight when the tooltip is removed | `the-tooltip-removed` | `seen` |
| keeps the description when the tooltip is removed | `the-tooltip-removed` | `described` |
| blocks the long press | `a-long-press-is-the-browsers` | `longPressLeft` |
| gives the panel no part name | `the-part-name-for-styling` | `parts` |
| does not close on Escape with the focus elsewhere | `closed-until-the-reader-comes-back` | `readings` |
| does not close on Escape with the focus elsewhere | `escape-with-the-focus-elsewhere` | `seen` `aroundOpen` |
| keeps to a side that has no room | `start-with-room-on-neither-side` | `aboveOrBelow` `whole` |
| does not tell the words as a description | `the-description-leaves-with-the-control` | `readings` |
| drops the description of the page | `the-description-leaves-with-the-control` | `readings` `described` |
| uses the words as the name | `the-description-leaves-with-the-control` | `readings` |
| does not open when the pointer rests | `closed-while-the-focus-stays` | `seen` |
| does not open when the pointer rests | `closed-while-the-pointer-stays` | `readings` |
| does not open for the keyboard | `closed-while-the-focus-stays` | `readings` |
| does not open for the keyboard | `closed-while-the-pointer-stays` | `seen` |
| does not open for the keyboard | `the-description-leaves-with-the-control` | `readings` |
| waits before opening for the keyboard | `closed-while-the-focus-stays` | `readings` |
| waits before opening for the keyboard | `closed-while-the-pointer-stays` | `seen` |
| waits before opening for the keyboard | `the-description-leaves-with-the-control` | `readings` |
| does not close on Escape | `closed-while-the-focus-stays` | `readings` |
| does not close on Escape | `closed-while-the-pointer-stays` | `readings` |
| moves the focus on Escape | `closed-while-the-focus-stays` | `readings` `focused` |
| opens again although the reader stayed | `closed-while-the-focus-stays` | `readings` |
| opens again although the reader stayed | `closed-while-the-pointer-stays` | `readings` |
| does not open again after Escape | `closed-while-the-focus-stays` | `seen` |
| does not open again after Escape | `closed-while-the-pointer-stays` | `seen` |
| makes the tooltip a stop for Tab | `closed-while-the-focus-stays` | `focused` |
| stays open when the control is removed | `the-description-leaves-with-the-control` | `seen` |
| does not close on Escape with the focus elsewhere | `closed-while-the-pointer-stays` | `readings` |
| opens again once the pointer has left, although the focus stays | `closed-while-the-focus-stays` | `readings` |
| opens again once the focus has left, although the pointer stays | `closed-while-the-pointer-stays` | `readings` |
| leaves its description on a control that is removed | `the-description-leaves-with-the-control` | `described` |
| takes the description of the page from a control that is removed | `the-description-leaves-with-the-control` | `described` |
| does not open when the pointer rests | `words-longer-than-the-window` | `readings` |
| closes although the pointer is there | `words-longer-than-the-window` | `seen` |
| makes the tooltip a stop for Tab | `words-longer-than-the-window` | `focused` |
| makes a tooltip that scrolls a stop for Tab | `words-longer-than-the-window` | `readings` `focused` |
| does not open when the pointer rests | `pressed-while-the-focus-stays` | `seen` |
| does not open when the pointer rests | `pressed-while-the-pointer-stays` | `readings` |
| does not open for the keyboard | `pressed-while-the-focus-stays` | `readings` |
| does not open for the keyboard | `pressed-while-the-pointer-stays` | `seen` |
| waits before opening for the keyboard | `pressed-while-the-focus-stays` | `readings` |
| waits before opening for the keyboard | `pressed-while-the-pointer-stays` | `seen` |
| opens when the focus comes from a press | `pressed-while-the-focus-stays` | `readings` |
| opens when the focus comes from a press | `pressed-while-the-pointer-stays` | `readings` |
| does not close on a press of the control | `pressed-while-the-focus-stays` | `readings` |
| does not close on a press of the control | `pressed-while-the-pointer-stays` | `readings` |
| opens again although the reader stayed | `pressed-while-the-focus-stays` | `readings` |
| opens again although the reader stayed | `pressed-while-the-pointer-stays` | `readings` |
| does not open again after Escape | `pressed-while-the-focus-stays` | `seen` |
| does not open again after Escape | `pressed-while-the-pointer-stays` | `seen` |
| makes the tooltip a stop for Tab | `pressed-while-the-focus-stays` | `focused` |
| makes the tooltip a stop for Tab | `pressed-while-the-pointer-stays` | `readings` |
| opens again once the pointer has left, although the focus stays | `pressed-while-the-focus-stays` | `readings` |
| opens again once the focus has left, although the pointer stays | `pressed-while-the-pointer-stays` | `readings` |
| opens again after a press once the pointer has left, although the focus stays | `pressed-while-the-focus-stays` | `readings` |
| opens again after a press once the focus has left, although the pointer stays | `pressed-while-the-pointer-stays` | `readings` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input,
and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`tooltipSuite` from `@webeverything/conformance-vectors`. The pointer, keys, focus, waiting and what is seen need a real
browser; elsewhere report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| TT-1 | `told-also-while-not-seen` `beside-a-description-of-the-page` `no-for-warns` `an-unknown-for-warns` `a-control-that-comes-later` | what the warning says; the order of the descriptions; a warning about a control that comes later; a control inside a shadow tree of another tag, which `for` cannot name; a change of `for` |
| TT-2 | `the-pointer-rests` `the-keyboard-opens-at-once` `focus-from-a-press-does-not-open` `one-tooltip-at-a-time` | how long the short moment is, beyond that it is more than none; whether a tooltip that another one displaced comes back |
| TT-3 | `the-pointer-moves-over-to-the-tooltip` `stays-while-the-control-has-the-focus` `stays-while-the-pointer-is-there` | how much time the way to the tooltip is given; both times are values of the organisation or the theme |
| TT-4 | `closes-when-both-have-left` `a-press-on-the-control-closes` `escape-closes-only-the-tooltip` `closed-until-the-reader-comes-back` `escape-with-the-focus-elsewhere` `closed-while-the-focus-stays` `closed-while-the-pointer-stays` `pressed-while-the-focus-stays` `pressed-while-the-pointer-stays` | how soon it closes after both have left; a press beside both |
| TT-5 | `the-tooltip-takes-no-focus` `something-to-press-warns` `words-longer-than-the-window` | other content that is not words, such as a picture |
| TT-6 | `the-side-asked-for` `start-in-a-right-to-left-page` `start-with-room-on-neither-side` `at-the-edge-it-turns` `a-box-that-cuts-off` `large-text-wraps` `the-keyboard-opens-at-once` | the side `end`; the distance to the control; other edges; a scroll while it is open |
| TT-7 | `a-long-press-is-the-browsers` | that nothing the reader must know is only in a tooltip: it is the page's own duty, and no case can see it; whether a tooltip is seen at all on touch |
| TT-8 | `changed-words-are-told-and-seen` `the-control-removed` `the-tooltip-removed` `the-description-leaves-with-the-control` | a control or tooltip that comes back |
| TT-9 | `the-part-name-for-styling` | that a page hides no word (PP-3) and takes its colours from named values (PP-5): both are asked of the page that styles the part, and need the page's theme, so these steps can't see them; the size rule (PP-4) is for what is pressed, and nothing in a tooltip is |

Also not graded: dark pages, colours, sizes and movement.
