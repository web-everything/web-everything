# Record Plan: how to grade an implementation

Suite: `record-plan.vectors.ts`, rules PL-1 to PL-10 of the Record Plan page, with RV-1 to RV-18 and RS-1 to RS-4 of
the Record Table page; the table at the end says which have a case. A case asks only for what a reader, a developer or a
page can observe, and for the `data-` names that the pages give. It never asks for class names or a markup shape.

## Steps

- `render`: build one plan with `attributes` (attribute name to text) and `properties` (the lists), all set before the
  element is connected, and wait until it is drawn. The page's language is `en`. The page is served over `https` from
  `https://app.example/list`, and no request has to reach another site. `width` is the width of the box in CSS pixels,
  and of the window when it is 360 or less. `readerZone` is the reader's time zone, `UTC` when a case names none. With
  `deviceNow`, set the device's clock to it first. Add no styles of your own. Give each build its own copy of the lists.
- `focus`: put the keyboard focus on the link at the name of the step at place `record` (counted from zero).
- `read`: read the built part now, for the keys named in `of`, and keep what you read for the key `before`.
- `set`: set `properties` and `attributes`, all in the same turn of the page's script, with the part in place. Then wait
  until it is drawn again.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect` except where a row below says that the expected entries are what is asked about. Prove the driver
first: for each key, one sample that breaks that key MUST fail. A driver never believes what a part says about itself,
such as a `data-` name, without comparing it with what is drawn and written.

A "step" is what the part writes for one record in its list, and a "list per step" has one entry per step, in the order
shown. A "track" is the drawing area of a step, and a "bar" is what is drawn there for its planned or its real times.
A step is named in a drawing list by its `data-record`, and such a list is in the order of the steps shown. A "place" is
a horizontal position on the time scale, as a share of the width of the track: `0` at its start, `1` at its end. A
place within 0.01 of the expected one is returned as that one (PL-2), else rounded to two decimals. A moment is written
as `YYYY-MM-DD HH:MM`, from whatever usual written form the part uses; a year written once for two moments belongs to
both. An amount of time is a whole number of minutes, from whatever units the words use; a day is 24 hours. A name said
of another step is the name as written, or, where it is said to be missing, the reason: `hidden`, `unknown`, `none` or
`unreadable`; a step that is said not to be shown is `not shown`.

| Key | The driver returns |
|---|---|
| `figures` | how many figures assistive technology finds in the part |
| `figureName` | the name that assistive technology gives the figure; an empty text when it has none |
| `captionShown` | whether the name of the plan is visible |
| `lists` | how many ordered lists of steps the part has, as assistive technology finds them |
| `rowLabels` | per step, the name as written, or `null` where it is said to be missing or unreadable |
| `reasonsSaid` | the reason that the visible words of each step without a name give, in order: `hidden`, `unknown`, `none` or `unreadable` |
| `rowTexts` | per step, the second text as written, or `null` |
| `rowPlaces` | the `data-record` of each step |
| `times` | per step, `[planned start, planned end]`: each a moment, `missing` or `unreadable` as the words say it; both `null` for a step whose words say that it is not planned or that no time is known |
| `planState` | per step, `not planned` or `no time` when the words say that, else `null` |
| `windowSaid` | the start and the end of the window that visible words give, as two moments, or `null` when they give none |
| `zoneSaid` | the zone that visible words name for the times, as an IANA name; a zone named by its city counts |
| `saysUnknownZone` | whether visible words say that the part does not know the zone name |
| `saysReaderZone` | whether visible words say that its times are in the reader's zone |
| `saysWindowFault` | whether visible words say that the window, or one of its bounds, cannot be used |
| `saysUnreadable` | which of `now`, `earliest` and `latest` visible words say cannot be read |
| `drawing` | whether there is a drawing with bars |
| `hasTicks` | whether the scale has at least two written marks of days or hours |
| `ticksWrong` | the written marks of the scale that do not stand, within 0.01, where the moment they name falls in the zone (a day at its midnight) |
| `ticksApart` | whether no two written marks of the scale overlap |
| `planBars` | per planned bar, `[step, place of its start, place of its end]` |
| `realBars` | per real bar, `[step, place of its start, place of its end]` |
| `realBelow` | whether every real bar of a step that has both stands below the planned one, not beside it on one line |
| `barsSeen` | whether every bar is at least 2 CSS pixels wide |
| `barsInside` | whether every bar lies wholly inside its track |
| `markPlaces` | the `data-record` of each step that has a bar, from the lowest to the highest |
| `waiting` | per planned bar of which a part is drawn as waiting, `[step, share of that bar drawn so]`; a bar drawn whole is not listed. The share is compared as a place is |
| `waitingLook` | how the waiting part looks with colours taken away: `outline` (an edge around an empty or plain inside), `hatched`, `filled`, or `null` when none is drawn |
| `workSaid` | per step, `[work, waiting]` as amounts of time its words give, `0` for waiting that they do not give; `null` when they say nothing of work |
| `sourceSaid` | per step, what its words say the hours come from: `estimated`, `measured`, `earlier` or `null` |
| `waitsForSaid` | per step, the page's words for what it waits for as written, or `null` |
| `hourNotes` | how many times visible words say that a bar does not show at which hour the work is |
| `keyNames` | of the expected `work`, `waiting`, `planned` and `real`, those that the legend of the drawing names |
| `needsSaid` | per step, the names that its words give as needed, in the order said; an empty list when none |
| `droppedNeeds` | per step, the names that its words say are needed and were dropped |
| `earlyNeeds` | per step, `[name, amount]` for each needed step that its words say it starts before the end of |
| `warned` | whether the part gives the developer a warning while it draws (on the web, a warning on the console) |
| `warnings` | how many warnings the part gives the developer while it draws |
| `nowAt` | per mark of now on a track, `[step, place]` |
| `nowSaid` | `before` or `after` when visible words say that now lies before or after the window, else `null` |
| `earliestAt` | per mark of the earliest day on a track, `[step, place]` |
| `latestAt` | per mark of the latest day on a track, `[step, place]` |
| `scaleWords` | which of `earliest`, `latest` and `now` are written beside the scale or the tracks, once for each time written, in that order of names |
| `announced` | what assistive technology is told as an announcement from the last `set` on |
| `realSaid` | per step, `[real start, real end]` as its words give them: a moment, `unreadable`, or `null` when they say nothing |
| `endDiff` | per step, the difference its words give between the real and the planned end: above 0 later, below 0 earlier, 0 on time, `null` when none is said |
| `runningSaid` | per step, `null` when its words do not say that it is running; else the amount by which they say it is past its planned end, `0` when they say none |
| `roundsSaid` | per step, the number of rounds its words give, or `null` |
| `movedSaid` | per step, `[from, to]` when its words say that the planned end moved, else `null` |
| `droppedSaid` | per step, whether its words say that it was dropped |
| `leftOut` | the numbers that visible words give for steps not shown, each under what they are said to be: `outside` (outside the window), `unreadable` or `hidden`; a kind that is not said is not there |
| `countsSaid` | the same numbers without their kinds, in the order said; an empty list when nothing is said |
| `daysSaid` | `[earliest, planned, latest]` as the words for the whole plan give them, `null` for one not given; `null` as a whole when they give neither an earliest nor a latest day |
| `roomSaid` | `["room", amount]` or `["over", amount]` as visible words give it, `0` for words that say there is no room; `null` when nothing of it is said |
| `roomBounds` | of the expected `[kind, low, high]`, each one that `roomSaid` meets (same kind, amount from `low` to `high`); where it does not, what `roomSaid` would return |
| `overSigned` | whether words that the plan ends after its latest day have beside them a sign that is a shape, seen with colours taken away |
| `roomDrawn` | the places of the start and the end of the stretch drawn as room, or `null` when none is drawn |
| `toldApart` | of the expected kinds, those drawn and unlike every other one with colours taken away, by fill, pattern, outline or shape and not by position alone: `work`, `waiting`, `room`, `planned` (a planned bar of a step without work), `real` (a real bar), `dropped` (the planned bar of a dropped step) |
| `toneSaid` | per step, the tone that words at the step give (the tone word, or the implementation's wording for it), or `null` |
| `toneSeen` | whether each step with a tone shows a sighted reader a shape or a word for it at its name, and two different tones do not share one |
| `tonesMarked` | per step, the `data-tone` of the step, `null` where there is none; a bar of the step that has a `data-tone` has the same one |
| `barsAsToneless` | whether every bar looks as it does in a second build of the case in which no step has a tone |
| `sideways` | whether the part, or the page because of it, scrolls sideways |
| `wordsWhole` | whether every word of every step is shown whole: none cut off, shortened or covered |
| `namesAbove` | whether the name of each step stands above its track and not beside it |
| `wordsBelow` | whether the words of each step stand below its track and not beside it |
| `nameCounts` | per step, how many times its name is written as the name of a step, anywhere in the part |
| `drawingHidden` | whether assistive technology gets nothing from the bars and the scale |
| `textRead` | the expected texts that assistive technology gets from the part |
| `text` | the expected texts that the visible text of the part contains |
| `noText` | the expected texts that it does not contain |
| `noElement` | the expected element names of which the part has no element made from a host text, in the page or inside a drawing (SVG) |
| `nowhere` | the expected texts found nowhere in the part: not in its words, its names, or a label, title, `data-` name or other attribute of what it draws; what assistive technology is told, as a name, a description or an announcement, counts as words |
| `tabStops` | the steps, by `data-record`, at which Tab stops when pressed one time after another from before the part until the focus has left it; one entry per stop |
| `linkTargets` | per step that has a link, the full address that a press on it would follow. On the web it is read from the link's `href` and then pressed, as the Record Table's contract says of the same key: `not as pressed` and `refused, but followed` count here too |
| `linkNames` | per step that has a link, the visible words that the link covers |
| `originsShown` | per step, the origin (scheme, host and port) written beside its link, or `null` |
| `refusedSaid` | per step, whether visible words say that the link is not allowed |
| `piecesHeld` | the expected `data-piece` names that the part carries |
| `foreignPieces` | the `data-piece` names on the part that are neither in the list of RS-1 nor start with `x-` |
| `missingOn` | for each step with an `absence` piece, in the order of the steps, the `data-missing` of that piece and of the step or bar that holds it |
| `before` | what was read at the `read` step: an object with one entry for each key named there |
| `focusOn` | where the focus is: the `data-record` of the step that has it, `part` when the part itself has it, or `other` |
| `focusName` | the name of what has the focus, or an empty text when the part does not have it |
| `redraws` | how many times the part draws after the last `set`, counting every state that the page's script could see |

**Web only:** `noElement`, `rowPlaces`, `markPlaces`, `tonesMarked`, `piecesHeld`, `foreignPieces`, `missingOn`,
`linkTargets`, `tabStops`, `warned`, `warnings`, `sideways`. A case with a key that a driver on another platform cannot
read is reported as incomplete, with the name of each such key, and never as passed.

## Choices left to the part

No case asks how a step that needs itself is worded, how the part words or rounds an amount (beyond the bounds of the
rules), whether the planned end alone is written for a plan without an earliest or latest day, whether a bar of a
dropped step shows work, or whether a step without a bar has a track. A part without a `label` may give the figure no
name or a name of its own.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail every key of a line in the case of that line, and MUST
pass every case for which it has no line.

| Faulty sample | Case | Keys |
|---|---|---|
| draws the figure without a role | `text/names-planned-times-and-zone` | `figures` |
| gives the figure no name | `text/names-planned-times-and-zone` | `figureName` |
| gives the figure no name | `text/a-hidden-caption-still-names-the-plan` | `figureName` |
| gives the figure no name | `text/an-empty-plan-says-so-and-keeps-the-counts` | `figureName` |
| writes a word for a name not given | `text/without-a-label-the-steps-are-still-read` | `noText` |
| shows a name that was to be hidden | `text/a-hidden-caption-still-names-the-plan` | `captionShown` |
| writes the steps as two lists | `text/names-planned-times-and-zone` | `lists` |
| writes the steps as two lists | `reading/one-list-no-name-twice` | `lists` `nameCounts` |
| puts the steps in order of their start | `real/not-planned` | `planState` `times` |
| puts the steps in order of their start | `real/no-time-at-all` | `planState` `rowLabels` |
| leaves the second text out | `text/a-second-text-stands-at-its-step` | `rowTexts` |
| leaves the second text out | `text/host-text-is-never-markup` | `text` |
| says nothing when empty | `text/an-empty-plan-says-so-and-keeps-the-counts` | `text` |
| drops the counts when there is no step | `text/an-empty-plan-says-so-and-keeps-the-counts` | `leftOut` |
| says no work where none was given | `text/the-smallest-plan-says-nothing-more` | `workSaid` |
| says no work where none was given | `work/a-length-that-cannot-be-read` | `workSaid` |
| says no work where none was given | `work/what-it-waits-for` | `workSaid` |
| reads a label as markup | `text/host-text-is-never-markup` | `noElement` `text` |
| keeps steps outside the window | `text/steps-outside-the-window-are-counted` | `rowPlaces` `rowLabels` `leftOut` |
| keeps steps outside the window | `text/the-counts-of-the-host-are-added` | `leftOut` |
| keeps steps outside the window | `reading/names-for-styling` | `piecesHeld` `markPlaces` |
| says nothing of steps it left out | `text/an-empty-plan-says-so-and-keeps-the-counts` | `leftOut` |
| says nothing of steps it left out | `text/steps-outside-the-window-are-counted` | `leftOut` |
| says nothing of steps it left out | `text/the-counts-of-the-host-are-added` | `leftOut` |
| says nothing of steps it left out | `reading/names-for-styling` | `piecesHeld` |
| shows only the count of the host | `text/the-counts-of-the-host-are-added` | `leftOut` |
| says only the first count | `text/the-counts-of-the-host-are-added` | `leftOut` |
| draws each step on its own scale | `scale/two-steps-on-one-scale` | `planBars` |
| draws each step on its own scale | `scale/a-window-not-given-comes-from-the-times` | `planBars` |
| draws each step on its own scale | `scale/a-day-of-23-hours` | `planBars` |
| draws each step on its own scale | `real/a-second-bar-below-the-planned-one` | `planBars` |
| draws each step on its own scale | `real/a-real-time-that-cannot-be-read` | `planBars` |
| draws each step on its own scale | `real/not-planned` | `planBars` |
| draws each step on its own scale | `real/a-missing-planned-end` | `planBars` |
| draws each step on its own scale | `real/a-planned-end-that-moved` | `planBars` |
| draws each step on its own scale | `real/dropped` | `planBars` |
| takes the window from the planned times only | `scale/a-window-not-given-comes-from-the-times` | `windowSaid` `planBars` |
| stretches the window to now | `scale/now-does-not-stretch-the-window` | `windowSaid` `nowAt` `nowSaid` |
| draws every day as 24 hours | `scale/a-day-of-23-hours` | `ticksWrong` |
| writes a mark for every day however narrow | `scale/marks-never-overlap` | `ticksApart` |
| writes no marks on the scale | `scale/two-steps-on-one-scale` | `hasTicks` |
| writes no marks on the scale | `scale/a-day-of-23-hours` | `hasTicks` |
| writes no marks on the scale | `scale/marks-never-overlap` | `hasTicks` |
| swaps the bounds of a backwards window | `scale/a-window-that-ends-before-it-starts` | `saysWindowFault` `drawing` `planBars` |
| hides the list when the window cannot be used | `scale/a-window-that-ends-before-it-starts` | `rowLabels` |
| hides the list when the window cannot be used | `scale/a-bound-that-cannot-be-read` | `rowLabels` |
| ignores a bound it cannot read | `scale/a-bound-that-cannot-be-read` | `saysWindowFault` `drawing` |
| writes times in UTC when no zone is given | `scale/a-zone-not-given-is-the-readers` | `zoneSaid` `times` |
| says nothing of a zone name it does not know | `scale/an-unknown-zone-name` | `saysUnknownZone` |
| does not say whose zone the times are in | `scale/an-unknown-zone-name` | `saysReaderZone` |
| draws bars in a zone it does not know | `scale/an-unknown-zone-name` | `drawing` |
| counts steps outside a window it cannot use | `scale/a-window-that-ends-before-it-starts` | `rowLabels` `countsSaid` |
| draws the work share as waiting | `work/a-share-of-the-bar` | `waiting` |
| draws the work share as waiting | `work/no-work-at-all` | `waiting` |
| draws the work share as waiting | `work/more-work-than-the-step-is-long` | `waiting` |
| draws the work share as waiting | `work/a-length-that-cannot-be-read` | `waiting` |
| hatches the waiting | `work/a-share-of-the-bar` | `waitingLook` |
| hatches the waiting | `signs/each-kind-differs-without-colour` | `waitingLook` |
| leaves waiting out of the words | `work/a-share-of-the-bar` | `workSaid` |
| leaves waiting out of the words | `work/no-work-at-all` | `workSaid` |
| leaves waiting out of the words | `work/minutes-alone` | `workSaid` |
| leaves waiting out of the words | `work/a-length-that-cannot-be-read` | `workSaid` |
| leaves waiting out of the words | `work/an-unknown-source-word` | `workSaid` |
| leaves waiting out of the words | `work/what-it-waits-for` | `workSaid` |
| leaves waiting out of the words | `work/a-narrow-bar-is-whole-and-the-words-tell-both` | `workSaid` |
| keys the work without the waiting | `work/a-share-of-the-bar` | `keyNames` |
| never says that hours are not shown | `work/a-share-of-the-bar` | `hourNotes` |
| says a step that only waits has no work said | `work/no-work-at-all` | `workSaid` |
| cuts work to the length of the step | `work/more-work-than-the-step-is-long` | `workSaid` |
| reads minutes above 59 as unreadable | `work/minutes-alone` | `workSaid` `warned` |
| reads any length it is given | `work/a-length-that-cannot-be-read` | `workSaid` `waiting` `warned` |
| says nothing to the developer | `work/a-length-that-cannot-be-read` | `warned` |
| says nothing to the developer | `work/an-unknown-source-word` | `warned` |
| says nothing to the developer | `needs/a-step-that-is-not-in-the-list` | `warned` |
| says nothing to the developer | `needs/itself` | `warned` |
| says nothing to the developer | `needs/a-circle-of-two` | `warned` |
| says nothing to the developer | `needs/two-steps-with-one-key` | `warned` |
| says nothing to the developer | `needs/without-keys` | `warnings` |
| says nothing to the developer | `real/rounds-that-cannot-be-read` | `warned` |
| says nothing to the developer | `real/a-first-end-that-cannot-be-read` | `warned` |
| says nothing to the developer | `latest/earliest-after-the-planned-end` | `warned` |
| says nothing to the developer | `latest/earliest-after-latest` | `warned` |
| leaves out where the hours come from | `work/each-source-of-the-hours` | `sourceSaid` |
| says estimated for every source | `work/each-source-of-the-hours` | `sourceSaid` |
| says estimated for every source | `work/an-unknown-source-word` | `sourceSaid` |
| shows an unknown source word | `work/an-unknown-source-word` | `sourceSaid` `nowhere` |
| says what a step waits for only with work | `text/host-text-is-never-markup` | `text` |
| says what a step waits for only with work | `work/what-it-waits-for` | `waitsForSaid` |
| splits a narrow bar | `work/a-narrow-bar-is-whole-and-the-words-tell-both` | `waiting` |
| draws a short bar too thin to see | `work/a-narrow-bar-is-whole-and-the-words-tell-both` | `barsSeen` |
| draws a short bar too thin to see | `narrow/three-weeks-at-320` | `barsSeen` |
| draws a short bar too thin to see | `narrow/three-weeks-at-360` | `barsSeen` |
| writes the keys of what a step needs | `needs/one` | `needsSaid` |
| writes the keys of what a step needs | `needs/two-and-one-of-them-twice` | `needsSaid` |
| writes the keys of what a step needs | `needs/a-step-with-a-hidden-name` | `needsSaid` |
| writes the keys of what a step needs | `needs/a-step-with-an-unknown-name` | `needsSaid` |
| writes the keys of what a step needs | `needs/a-step-that-is-not-in-the-list` | `needsSaid` `nowhere` |
| writes the keys of what a step needs | `needs/a-circle-of-two` | `needsSaid` |
| writes the keys of what a step needs | `needs/a-dropped-step` | `needsSaid` |
| writes the keys of what a step needs | `needs/two-steps-with-one-key` | `needsSaid` |
| writes the keys of what a step needs | `needs/without-keys` | `needsSaid` |
| writes the keys of what a step needs | `needs/starts-before-the-need-ends` | `needsSaid` |
| writes the keys of what a step needs | `needs/starts-just-as-the-need-ends` | `needsSaid` |
| writes the keys of what a step needs | `needs/starts-after-the-need-ends` | `needsSaid` |
| names a need twice | `needs/two-and-one-of-them-twice` | `needsSaid` |
| says the name of a hidden step | `needs/a-step-with-a-hidden-name` | `needsSaid` `nowhere` |
| calls every missing name hidden | `needs/a-step-with-an-unknown-name` | `needsSaid` |
| drops a need that is not in the list | `needs/a-step-that-is-not-in-the-list` | `needsSaid` |
| drops a need that is not in the list | `needs/two-steps-with-one-key` | `needsSaid` |
| takes the first of two steps with one key | `needs/two-steps-with-one-key` | `needsSaid` `warned` |
| matches needs by name without keys | `needs/without-keys` | `needsSaid` |
| warns for every step without keys | `needs/without-keys` | `warnings` |
| follows no circle | `needs/itself` | `warned` |
| follows no circle | `needs/a-circle-of-two` | `warned` |
| says nothing of a dropped need | `needs/a-dropped-step` | `droppedNeeds` |
| measures a need against the real end | `needs/starts-just-as-the-need-ends` | `earlyNeeds` |
| says a step starts early when it starts just at the end | `needs/one` | `earlyNeeds` |
| says a step starts early when it starts just at the end | `needs/starts-just-as-the-need-ends` | `earlyNeeds` |
| says nothing of an early start | `needs/starts-before-the-need-ends` | `earlyNeeds` |
| reads the clock for now | `now/not-given-the-clock-is-not-read` | `nowAt` `scaleWords` `realBars` `runningSaid` |
| draws now at the edge when outside | `scale/now-does-not-stretch-the-window` | `nowAt` |
| draws now at the edge when outside | `now/before-the-window` | `nowAt` |
| says nothing when now is outside | `scale/now-does-not-stretch-the-window` | `nowSaid` |
| says nothing when now is outside | `now/before-the-window` | `nowSaid` |
| says now inside the window in words only | `now/inside-the-window` | `scaleWords` |
| announces a moved now | `now/moved-later-nothing-is-said-aloud` | `announced` |
| keeps the old now | `now/moved-later-nothing-is-said-aloud` | `nowAt` |
| ignores a value it cannot read | `now/a-value-that-cannot-be-read` | `saysUnreadable` |
| ignores a value it cannot read | `latest/a-value-that-cannot-be-read` | `saysUnreadable` |
| says the difference the wrong way round | `real/earlier-on-time-and-later` | `endDiff` |
| says the difference the wrong way round | `real/only-a-real-end` | `endDiff` |
| says the difference the wrong way round | `real/a-planned-end-that-moved` | `endDiff` |
| says nothing of an end on time | `real/earlier-on-time-and-later` | `endDiff` |
| says every real time as running | `real/earlier-on-time-and-later` | `runningSaid` |
| draws the real bar beside the planned one | `real/a-second-bar-below-the-planned-one` | `realBelow` |
| draws no real bar | `real/earlier-on-time-and-later` | `keyNames` |
| draws no real bar | `real/a-second-bar-below-the-planned-one` | `realBars` |
| draws no real bar | `real/running-before-its-planned-end` | `realBars` |
| draws no real bar | `real/running-past-its-planned-end` | `realBars` |
| draws no real bar | `real/not-planned` | `realBars` |
| draws no real bar | `real/an-unreadable-plan-keeps-the-real-bar` | `realBars` |
| draws no real bar | `real/dropped-with-real-times` | `realBars` |
| draws no real bar | `signs/each-kind-differs-without-colour` | `toldApart` |
| runs a real bar to the planned end | `real/running-before-its-planned-end` | `realBars` |
| runs a real bar to the planned end | `real/running-past-its-planned-end` | `realBars` |
| says nothing of running past the end | `real/running-past-its-planned-end` | `runningSaid` |
| draws a running bar without now | `now/not-given-the-clock-is-not-read` | `realBars` |
| draws a running bar without now | `real/running-without-now` | `realBars` |
| draws a bar for a real end alone | `real/only-a-real-end` | `realBars` |
| shows an unreadable real time as not given | `real/a-real-time-that-cannot-be-read` | `realSaid` |
| calls a step without a plan late | `real/not-planned` | `endDiff` |
| says nothing of a step not planned | `real/not-planned` | `planState` |
| drops the real bar of an unreadable plan | `real/an-unreadable-plan-keeps-the-real-bar` | `realBars` |
| takes a missing planned end as running | `real/a-missing-planned-end` | `planBars` |
| draws a plan that ends before it starts | `real/a-planned-end-before-its-start` | `times` `planBars` |
| says nothing when no time is known | `real/no-time-at-all` | `planState` |
| says one round | `real/rounds` | `roundsSaid` |
| rounds a count of rounds | `real/rounds-that-cannot-be-read` | `roundsSaid` `warned` |
| says a moved end that did not move | `real/a-first-end-that-is-the-same` | `movedSaid` |
| counts lateness from the first end | `real/a-planned-end-that-moved` | `endDiff` |
| draws the first end | `real/a-planned-end-that-moved` | `planBars` |
| says nothing of a moved end | `real/a-planned-end-that-moved` | `movedSaid` |
| says a dropped step is late | `real/dropped-with-real-times` | `endDiff` |
| drops the planned bar of a dropped step | `real/dropped` | `planBars` |
| drops the planned bar of a dropped step | `signs/each-kind-differs-without-colour` | `toldApart` |
| counts a dropped end as the end of the plan | `latest/the-last-step-was-dropped` | `daysSaid` `roomSaid` |
| runs a dropped step on | `real/dropped-with-real-times` | `endDiff` |
| runs a dropped step on | `real/dropped-while-it-ran` | `runningSaid` `realBars` |
| counts only planned ends | `latest/the-last-step-really-ended-later` | `roomSaid` |
| rounds room to the nearest day | `latest/room-is-rounded-down` | `roomBounds` |
| rounds room to the nearest day | `latest/lateness-is-rounded-up` | `roomBounds` |
| rounds room to the nearest day | `latest/the-last-step-really-ended-later` | `roomSaid` |
| says nothing of no room | `latest/no-room` | `roomSaid` |
| shows lateness by colour alone | `latest/after-it` | `overSigned` |
| draws room as waiting | `signs/each-kind-differs-without-colour` | `toldApart` |
| puts each mark on the first step only | `now/inside-the-window` | `nowAt` |
| puts each mark on the first step only | `now/moved-later-nothing-is-said-aloud` | `before` `nowAt` |
| puts each mark on the first step only | `latest/room-to-spare` | `latestAt` |
| puts each mark on the first step only | `latest/earliest-and-latest` | `earliestAt` |
| writes the word at every step | `now/inside-the-window` | `scaleWords` |
| writes the word at every step | `latest/room-to-spare` | `scaleWords` |
| writes the word at every step | `latest/earliest-and-latest` | `scaleWords` |
| writes the word at every step | `latest/earliest-alone` | `scaleWords` |
| draws no room | `latest/room-to-spare` | `roomDrawn` |
| draws no room | `signs/each-kind-differs-without-colour` | `toldApart` |
| says nothing of a dropped step | `needs/a-dropped-step` | `droppedSaid` |
| says nothing of a dropped step | `real/dropped` | `droppedSaid` |
| says nothing of a dropped step | `real/dropped-with-real-times` | `droppedSaid` |
| says nothing of a dropped step | `real/dropped-while-it-ran` | `droppedSaid` |
| leaves the tone word out | `signs/a-tone-is-a-sign-at-the-name` | `toneSaid` |
| hides the words from assistive technology | `reading/one-list-no-name-twice` | `textRead` |
| says nothing of an earliest in the wrong order | `latest/earliest-after-the-planned-end` | `warned` |
| says nothing of an earliest in the wrong order | `latest/earliest-after-latest` | `warned` |
| leaves the earliest out of the words | `latest/earliest-and-latest` | `daysSaid` |
| leaves the earliest out of the words | `latest/earliest-alone` | `daysSaid` |
| leaves the earliest out of the words | `latest/earliest-after-the-planned-end` | `daysSaid` |
| leaves the earliest out of the words | `latest/earliest-after-latest` | `daysSaid` |
| tells a dropped bar by colour alone | `signs/each-kind-differs-without-colour` | `toldApart` |
| tells the real bar by colour alone | `signs/each-kind-differs-without-colour` | `toldApart` |
| fills the bar with the tone | `signs/a-tone-is-a-sign-at-the-name` | `barsAsToneless` |
| shows a tone by colour alone | `signs/a-tone-is-a-sign-at-the-name` | `toneSeen` |
| marks an unknown tone word | `signs/an-unknown-tone-word` | `tonesMarked` `noText` |
| scrolls sideways when narrow | `narrow/three-weeks-at-320` | `sideways` |
| scrolls sideways when narrow | `narrow/three-weeks-at-360` | `sideways` |
| cuts words short when narrow | `narrow/three-weeks-at-320` | `wordsWhole` |
| cuts words short when narrow | `narrow/three-weeks-at-360` | `wordsWhole` |
| puts the name beside the bar | `narrow/three-weeks-at-320` | `namesAbove` |
| puts the name beside the bar | `narrow/three-weeks-at-360` | `namesAbove` |
| draws the words beside the bar | `narrow/three-weeks-at-320` | `wordsBelow` |
| draws the words beside the bar | `narrow/three-weeks-at-360` | `wordsBelow` |
| grows a bar past the end of the window | `narrow/three-weeks-at-320` | `barsInside` |
| grows a bar past the end of the window | `narrow/three-weeks-at-360` | `barsInside` |
| reads the drawing to assistive technology | `reading/one-list-no-name-twice` | `drawingHidden` |
| takes the tab key to every step | `reading/one-list-no-name-twice` | `tabStops` |
| takes the tab key to every step | `reading/only-links-take-the-tab-key` | `tabStops` |
| takes the tab key to every step | `reading/refused-addresses` | `tabStops` |
| leads away without showing where | `reading/only-links-take-the-tab-key` | `originsShown` |
| links the value instead of the name | `reading/only-links-take-the-tab-key` | `linkNames` |
| links a script address | `reading/refused-addresses` | `linkTargets` `tabStops` `refusedSaid` |
| links an address with a user name | `reading/refused-addresses` | `linkTargets` `tabStops` `originsShown` `refusedSaid` |
| links an address with a password alone | `reading/refused-addresses` | `linkTargets` `tabStops` `originsShown` `refusedSaid` |
| drops a refused link without a word | `reading/refused-addresses` | `refusedSaid` |
| keeps a hidden name in a tooltip | `needs/a-step-with-a-hidden-name` | `nowhere` |
| keeps a hidden name in a tooltip | `reading/a-hidden-name` | `nowhere` |
| keeps a hidden name in a tooltip | `reading/an-entry-with-hidden-true` | `nowhere` |
| links the address of a hidden name | `reading/a-hidden-name` | `nowhere` `linkTargets` |
| links the address of a hidden name | `reading/an-entry-with-hidden-true` | `nowhere` `linkTargets` |
| keeps the tone of a hidden name | `reading/a-hidden-name` | `nowhere` `tonesMarked` |
| hides only where the reason is the word hidden | `reading/an-entry-with-hidden-true` | `rowLabels` `reasonsSaid` `nowhere` `linkTargets` |
| gives the bars no name for styling | `reading/names-for-styling` | `piecesHeld` |
| uses a name of its own without x- | `reading/names-for-styling` | `foreignPieces` |
| marks the missing reason on the words only | `reading/names-for-styling` | `missingOn` |
| writes the key on the step | `reading/a-key-is-never-shown` | `nowhere` |
| finds steps by their place | `redraw/keys-keep-the-focus-on-the-step` | `focusOn` |
| finds steps by their place | `redraw/a-step-that-is-gone-leaves-the-focus-on-the-part` | `focusOn` `focusName` |
| gives the focus to the step now at that place | `redraw/a-step-that-is-gone-leaves-the-focus-on-the-part` | `focusOn` `focusName` |
| gives the part that takes the focus no name | `redraw/a-step-that-is-gone-leaves-the-focus-on-the-part` | `focusName` |
| draws after each change | `redraw/changes-in-one-turn-are-one-redraw` | `redraws` |

The case names are short for `record-plan/<name>`.

## Not graded

Whether the words mean the right thing: a person reads them. Each rule below says what else has no case, and why. Three
things a driver can't ask for in the same way everywhere are checked by hand, each on the build of
`signs/each-kind-differs-without-colour`:

| Check | Setup | Steps | What is measured |
|---|---|---|---|
| forced colours | the system forces colours | look at the tracks | work, waiting, room, planned, real and dropped still differ; names, words and marks are still seen |
| text at 200 % | box 360 CSS pixels wide, text size doubled | read every step | no word is cut off or covered, and nothing scrolls sideways |
| right to left | the page's direction is right to left | read the scale and the bars | time runs one way for the scale, the bars and the marks, and each name stays with its bar |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags and the other steps and keys to what they say above. A
runner drives each case of the suite and judges it. A JavaScript implementation imports `recordPlanSuite` from
`@webeverything/conformance-vectors`. Places, looks, narrow boxes, focus and redraws need a real browser; elsewhere
report those cases as not run.

## Rules and cases

| Rule | Cases | Not graded |
|---|---|---|
| PL-1 | `text/names-planned-times-and-zone`, `text/without-a-label-the-steps-are-still-read`, `text/a-second-text-stands-at-its-step`, `text/a-hidden-caption-still-names-the-plan` | lists of different lengths: no rule says more than how many steps there are |
| PL-2 | `scale/*` | the short window from one moment, whose length is open; hour marks, which a part chooses; a `to` that cannot be read |
| PL-3 | `work/*`, `text/the-smallest-plan-says-nothing-more`, `signs/each-kind-differs-without-colour` | a bar just under or over 12 pixels, which depends on the width of the track |
| PL-4 | `needs/*` | an entry of `needs` that is not a list |
| PL-5 | `now/*` | a mark exactly at a bound of the window |
| PL-6 | `real/*` | a real end before its real start; a real start after now; `dropped` with a value that is not true or false |
| PL-7 | `latest/*` | the sign of an `earliest` mark; rounding where the part writes to the minute |
| PL-8 | `reading/*`, `redraw/*`, `signs/a-tone-is-a-sign-at-the-name`, `signs/an-unknown-tone-word` | that nothing is found only by pointing: there is no list of what to point at; link objects, which the record table's suite holds |
| PL-9 | `narrow/*`, `work/a-narrow-bar-is-whole-and-the-words-tell-both` | a bar at the very end of the window that is under 2 pixels |
| PL-10 | `real/not-planned`, `real/a-missing-planned-end`, `real/no-time-at-all`, `text/steps-outside-the-window-are-counted`, `text/the-counts-of-the-host-are-added`, `text/an-empty-plan-says-so-and-keeps-the-counts` | the part's own words without `empty` |
| RV-1 | `reading/a-hidden-name`, `reading/an-entry-with-hidden-true`, `needs/a-step-with-a-hidden-name` | a list of entries, which the lanes' suite holds |
| RV-2 | `reading/a-hidden-name` | |
| RV-3 | `real/a-real-time-that-cannot-be-read`, `now/a-value-that-cannot-be-read`, `latest/a-value-that-cannot-be-read` | a name or text of the wrong kind |
| RV-5 | `signs/a-tone-is-a-sign-at-the-name`, `signs/an-unknown-tone-word` | |
| RV-6 | `reading/only-links-take-the-tab-key`, `reading/refused-addresses` | link objects |
| RV-7 | `reading/only-links-take-the-tab-key` | link objects and their warnings |
| RV-8 | `reading/refused-addresses` | |
| RV-10 | `text/host-text-is-never-markup` | the `empty` text as markup |
| RV-12 | `scale/a-zone-not-given-is-the-readers`, `scale/an-unknown-zone-name` | |
| RV-13 | `text/names-planned-times-and-zone` | |
| RV-16 | `redraw/*` | steps found by link and name without keys; the scroll place; an attribute that changes the window |
| RV-4, RV-9, RV-11, RV-14, RV-15, RV-17, RV-18 | | the plan takes no partial count, duration word, form word or element of the page; a search has no records piece to work on; the form of numbers and dates in a language is not asked |
| RS-1 | `reading/names-for-styling` | the names of a part that the case does not draw |
| RS-2 | `reading/names-for-styling`, `signs/an-unknown-tone-word` | |
| RS-3, RS-4 | | asked of the page that styles the part |
