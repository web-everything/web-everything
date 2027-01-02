# Record Plan: how to grade an implementation

Suite: `record-plan.vectors.ts`, rules PL-1 to PL-17 of the Record Plan page, with RV-1 to RV-18 and RS-1 to RS-4 of
the Record Table page; the table at the end says which have a case. A case asks only for what a reader, a developer or a
page can observe, and for the `data-` names that the pages give. It never asks for class names or a markup shape.

## Steps

- `render`: build one plan with `attributes` (attribute name to text) and `properties` (the lists, `kinds` among them), all set before the
  element is connected, and wait until it is drawn. The page's language is `en`. The page is served over `https` from
  `https://app.example/list`, and no request has to reach another site. `width` is the width of the box in CSS pixels,
  and of the window when it is 360 or less. `readerZone` is the reader's time zone, `UTC` when a case names none. With
  `deviceNow`, set the device's clock to it first. Add no styles of your own. Give each build its own copy of the lists.
  `properties.opened`, when a case gives it, is set with the lists; keep that list, for `pageList`. With `window: 'low'`
  the window is so low that no more than half of the steps fit in it, yet high enough for the scale and two steps; the
  plan has text of the page's own after it, more than one window high, and no box around it cuts off what overflows.
- `focus`: put the keyboard focus on the link at the name of the step at place `record`, counted from zero among the
  steps seen.
- `press`: put the focus on the button that opens or closes the step at place `record` among the steps seen, and press
  it, then wait until the part is drawn. On the web: focus it and press `Enter`. On another platform: give the control
  the input focus and activate it the way that the platform's keyboard or switch control does. `on` is always
  `button`. Where that step is not there, or has no button, nothing is pressed.
- `scroll`: scroll the page. With `to: 'last'`, until the last step stands whole at the lower edge of the window; with
  `to: 'past'`, until nothing of the plan is in the window.
- `read`: read the built part now, for the keys named in `of`, and keep what you read for the key `before`.
- `set`: set `properties` and `attributes`, all in the same turn of the page's script, with the part in place. Then wait
  until it is drawn again. Of `opened`, keep the list that you hand over, for `pageList`.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect` except where a row below says that the expected entries are what is asked about. Prove the driver
first: for each key, one sample that breaks that key MUST fail. A driver never believes what a part says about itself,
such as a `data-` name, without comparing it with what is drawn and written.

A "step" is what the part writes for one record in its list, and a "list per step" has one entry per step that is seen,
in the order shown, an inner step after the step it stands in. A step is seen when a reader can reach it by scrolling
alone, with nothing pressed: an inner step of a closed step is not. Where a row speaks of the steps seen, a driver reads
what is drawn, not what the part says of itself. A "track" is the drawing area of a step, and a "bar" is what is drawn there for its planned or its real times.
The "bar of actions" of a step is a second drawing for its kinds of action, and its parts are "pieces"; where a row says
"bar" or "drawing", it does not mean these. The "legend" is what names the colours and signs of the drawings.
A step is named in a drawing list by its `data-record`, and such a list is in the order of the steps shown. A "place" is
a horizontal position on the time scale, as a share of the width of the track: `0` at its start, `1` at its end. A
place within 0.01 of the expected one is returned as that one (PL-2), else rounded to two decimals. A moment is written
as `YYYY-MM-DD HH:MM`, from whatever usual written form the part uses; a year, or a whole date, written once for two
moments belongs to both. An amount of time is a whole number of minutes, from whatever units the words use; a day is 24 hours. A name said
of another step is the name as written, or, where it is said to be missing, the reason: `hidden`, `unknown`, `none` or
`unreadable`; a step that is said not to be shown is `not shown`.

| Key | The driver returns |
|---|---|
| `figures` | how many figures assistive technology finds in the part |
| `figureName` | the name that assistive technology gives the figure; an empty text when it has none |
| `captionShown` | whether the name of the plan is visible |
| `lists` | how many ordered lists of steps that stand in no other step the part has, as assistive technology finds them |
| `rowLabels` | per step, the name as written, or `null` where it is said to be missing or unreadable |
| `reasonsSaid` | the reason that the visible words of each step without a name give, in order: `hidden`, `unknown`, `none` or `unreadable` |
| `rowTexts` | per step, the second text as written, or `null` |
| `rowPlaces` | the `data-record` of each step |
| `times` | per step, `[planned start, planned end]`: each a moment, `missing` or `unreadable` as the words say it; both `null` for a step whose words say that it is not planned or that no time is known, or say nothing about its time |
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
| `announced` | what assistive technology is told as an announcement from the last `set` or `press` on |
| `realSaid` | per step, `[real start, real end]` as its words give them: a moment, `unreadable`, or `null` when they say nothing |
| `endDiff` | per step, the difference its words give between the real and the planned end: above 0 later, below 0 earlier, 0 on time, `null` when none is said |
| `runningSaid` | per step, `null` when its words do not say that it is running; else the amount by which they say it is past its planned end, `0` when they say none |
| `roundsSaid` | per step, the number of rounds its words give, or `null` |
| `movedSaid` | per step, `[from, to]` when its words say that the planned end moved, else `null` |
| `droppedSaid` | per step, whether its words say that it was dropped |
| `leftOut` | the numbers that visible words give for steps not shown, each under what they are said to be: `outside` (outside the window), `unreadable` or `hidden`; a kind that is not said is not there |
| `countsSaid` | the same numbers without their kinds, in the order said; an empty list when nothing is said |
| `daysSaid` | `[earliest, planned, latest]` as the words for the whole plan give them, `null` for one not given; `null` as a whole when they give neither an earliest nor a latest day |
| `roomSaid` | `["room", amount]` or `["over", amount]` as visible words give it, `["room", 0]` for words that say there is no room; `null` when nothing of it is said |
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
| `readPlaces` | the `data-record` of each step that assistive technology gets, in the order it gets them |
| `tree` | per step, `[depth, holder]` as assistive technology gets the lists: how many steps it stands in, and the place, counted from zero among the steps seen, of the step it stands in directly, `null` for none |
| `buttonNames` | per step, `null` when it has no button that opens it; else what the button's accessible name says which step it is: the step's name as written, or for a step whose name is missing the reason. A button whose name holds neither gives its whole name |
| `buttonStates` | per step, `null` when it has no button; else `open` or `closed`, the state that assistive technology is told of the button |
| `openedRead` | the keys that the part's `opened` holds, sorted, each as the part holds it: a key given as a number is returned as a number and not as a text |
| `pageList` | the list that the page last handed to `opened`, as it is now |
| `openedIsPageList` | whether the part's `opened` is that very list, and not another one with the same or other keys |
| `events` | each `record-plan-toggle` heard at the part since it was built, one by one and in order, as `[key, open]` from its detail |
| `aroundEvents` | the same, heard at an element around the part |
| `doneSaid` | per step, the page's words for what done means that a reader sees or assistive technology gets at that step, as written, or `null` |
| `risksSaid` | per step, the same for the page's words for what could make it longer |
| `innerDone` | per step, `[done, all]` as its words give how many of its inner steps are done, or `null` when they say nothing of it |
| `needLook` | per step, the number of steps inside that its words say need a look, `0` when they say none or nothing |
| `lookSigned` | per step, `null` when `needLook` is `0`; else whether those words have beside them a sign that is a shape, seen with colours taken away |
| `tracksAlike` | whether every track drawn is as wide as every other and starts at the same place across the page |
| `setInFault` | the steps, by `data-record`, whose name or words are set in from those of a step that stands in none by more than 16 CSS pixels for each step it stands in, or by more than 48 |
| `scaleInSight` | whether at least two of the written marks of the scale are seen in the window, not covered |
| `backStops` | with the page as the case's steps left it, press `Shift` with `Tab` from after the part until the focus has left it: per stop, `[step, covered]`, the `data-record` of the step and whether any of what has the focus is hidden by something drawn over it |
| `beforeStayed` | whether every step shown before the one last pressed stands, in the page, where it stood before that press, within 1 CSS pixel |
| `focusIs` | what has the focus: `link` (a step's link), `button` (a step's button), `part` or `other` |
| `actionsSaid` | per step, what its words say of actions, one entry `[kind, time, at least, source, words]` for each action or sum they state; an empty list when they say nothing of actions. `kind` is the label as written, or `other` for words that say another kind. `time` is a number of minutes, `unknown` or `unreadable` as said, or `null` where the page's words stand in place of it. `at least` is whether the time is said to be at least that. `source` is `estimated`, `measured`, `earlier` or `null`. `words` is the page's text as written, or `null`. Where the words give each action one by one, one entry for each, in the order said (and no sums beside them); where they give sums by kind, one entry for each kind, sorted as `kinds` lists them, another kind last. A count of actions of unknown time is not returned |
| `innerSumsSaid` | per step, whether its words say that its actions are sums over the steps inside it |
| `actionPieces` | per piece, `[step, kind, place of its start, place of its end]`, step by step and from the start of the track. `kind` is the label of the legend entry whose colour and second sign the piece shows (a narrow piece has its colour alone), or `unknown` for the piece of unknown time, whose end is `null`. A place is a share of the track; one within 0.01 of the expected one is returned as that one. In a step whose pieces fill the track, add to that 0.01 the length of 2 CSS pixels for each piece that is widened to be seen, and the length of the piece of unknown time |
| `actionsBelow` | whether in every step that has both, the bar of actions stands below the bars of times |
| `actionsThinner` | whether every bar of actions is less high than the planned bar |
| `piecesSeen` | whether every piece is at least 2 CSS pixels wide. The pieces of a step whose track has no room for that, as their number times 2 is more than the width of the track in CSS pixels, are not asked |
| `pieceCounts` | per step with a bar of actions, `[step, number of its pieces that are drawn with a width above nothing]`, however narrow |
| `piecesInside` | whether every piece lies wholly inside its track |
| `tracksInBox` | whether every track of a bar of actions lies, across the page, wholly inside the box that the part was given; a track that is cut off at the edge of that box does not |
| `actionMarks` | how many marks of days, hours, now, earliest or latest stand on bars of actions |
| `actionBarHidden` | whether assistive technology gets nothing from the bars of actions |
| `unknownAlike` | whether every piece of unknown time is as long as every other, within 1 CSS pixel |
| `unknownLook` | how the pieces of unknown time look with colours taken away: `not known` (the sign that a Color Key gives a value that is not known, its CK-4), `pattern` (one of the patterns of CK-3), `plain` or `null` when none is drawn |
| `legendKinds` | the kinds that the legend names, as written, in its order |
| `legendSigns` | per kind in the legend, `[label, sign]`: the second sign on its sample, `pattern` for a pattern of CK-3, else the number or the page's own sign as written |
| `legendOutlined` | the labels of the kinds whose sample in the legend, and whose pieces at least 12 CSS pixels wide, are drawn as an outline, as waiting is |
| `pieceSigns` | per piece of a kind at least 12 CSS pixels wide, `[step, label, sign]`, the sign as for `legendSigns` |
| `kindsApart` | whether every two kinds in the legend look unlike with colours taken away, by outline or fill, pattern, number or own sign |
| `legendGroups` | how many groups with a heading of their own the legend has |
| `saysHowMuch` | whether visible words say that the bar of actions shows how much and not when |
| `saysUnknownLength` | whether visible words say that the length of the piece of unknown time says nothing |
| `tabOrder` | each stop of `Tab` from before the part until the focus has left it, as `[step, kind]`, `kind` being `link` or `button`. Where one step has both, its link is given first, whichever comes first |

**Web only:** `actionBarHidden`, `noElement`, `rowPlaces`, `markPlaces`, `tonesMarked`, `piecesHeld`, `foreignPieces`, `missingOn`,
`linkTargets`, `tabStops`, `tabOrder`, `backStops`, `readPlaces`, `setInFault`, `openedRead`, `pageList`,
`openedIsPageList`, `events`, `aroundEvents`, `warned`, `warnings`, `sideways`. A case with a key that a driver on another platform cannot
read is reported as incomplete, with the name of each such key, and never as passed.

## Choices left to the part

No case asks how a step that needs itself is worded, how the part words or rounds an amount (beyond the bounds of the
rules), whether the planned end alone is written for a plan without an earliest or latest day, whether a bar of a
dropped step shows work, or whether a step without a bar has a track. A part without a `label` may give the figure no
name or a name of its own.

Of steps inside steps, no case asks either: whether the button is the platform's own disclosure element or a button, how
its name words the step, where beside the name it stands, how far inside the limits an inner step is set in (or whether
at all), whether a step whose inner steps are all left out has a button, what a step says of inner steps that are all
dropped, what becomes of `opened` for two steps with one key, whether a finished step whose planned end is after the
planned end of the step around it needs a look, whether a dropped or left out inner step with a tone does, which outer
end counts for a step two levels down that ends after one of them and not after the other, whether a step with only an
estimate says that planned times are missing, and whether it says that a bar shows no hours.

Of actions, no case asks either: how long the piece of unknown time is, how a sum counts the actions of unknown time,
whether an open step also gives sums, whether the legend names a kind of which no time is known, the heading of a legend that has one group only, and which number or pattern a narrow piece has: it is
drawn in its colour alone, and the words carry the kind.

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
| puts the steps in order of their start | `text/more-names-than-times` | `rowPlaces` `rowLabels` `times` |
| puts the steps in order of their start | `text/more-planned-ends-than-names` | `rowPlaces` `rowLabels` `times` |
| puts the steps in order of their start | `text/more-real-starts-than-names` | `rowPlaces` `rowLabels` `times` |
| puts the steps in order of their start | `text/more-real-ends-than-names` | `rowPlaces` `rowLabels` `times` |
| puts the steps in order of their start | `real/not-planned` | `planState` `times` |
| puts the steps in order of their start | `real/no-time-at-all` | `planState` `rowLabels` |
| puts the steps in order of their start | `inside/siblings-keep-the-given-order` | `rowLabels` |
| puts the steps in order of their start | `inside/done-counts-the-steps-directly-inside` | `rowPlaces` |
| puts the steps in order of their start | `inside/scale-an-outer-step-outside-the-window-stays` | `before` `rowPlaces` `rowLabels` |
| puts the steps in order of their start | `inside/estimate-neither-time-nor-hours` | `planState` `times` |
| puts the steps in order of their start | `open/lists-set-anew-keep-it-open` | `rowPlaces` `rowLabels` `buttonStates` |
| puts the steps in order of their start | `open/the-focus-inside-stays-with-its-step` | `rowLabels` |
| puts the steps in order of their start | `open/a-step-keyed-zero` | `doneSaid` `buttonStates` `rowLabels` |
| leaves the second text out | `text/a-second-text-stands-at-its-step` | `rowTexts` |
| leaves the second text out | `text/host-text-is-never-markup` | `text` |
| says nothing when empty | `text/an-empty-plan-says-so-and-keeps-the-counts` | `text` |
| drops the counts when there is no step | `text/an-empty-plan-says-so-and-keeps-the-counts` | `leftOut` |
| says no work where none was given | `text/the-smallest-plan-says-nothing-more` | `workSaid` |
| says no work where none was given | `work/a-length-that-cannot-be-read` | `workSaid` |
| says no work where none was given | `work/what-it-waits-for` | `workSaid` |
| says no work where none was given | `inside/estimate-neither-time-nor-hours` | `workSaid` |
| reads a label as markup | `text/host-text-is-never-markup` | `noElement` `text` |
| keeps steps outside the window | `text/steps-outside-the-window-are-counted` | `rowPlaces` `rowLabels` `leftOut` |
| keeps steps outside the window | `text/the-counts-of-the-host-are-added` | `leftOut` |
| keeps steps outside the window | `reading/names-for-styling` | `piecesHeld` `markPlaces` |
| keeps steps outside the window | `inside/scale-left-out-inner-steps-are-counted-once` | `before` `rowPlaces` `leftOut` |
| keeps steps outside the window | `actions/a-left-out-step-does-not-count` | `rowPlaces` `leftOut` `actionPieces` `legendKinds` |
| says nothing of steps it left out | `text/an-empty-plan-says-so-and-keeps-the-counts` | `leftOut` |
| says nothing of steps it left out | `text/steps-outside-the-window-are-counted` | `leftOut` |
| says nothing of steps it left out | `text/the-counts-of-the-host-are-added` | `leftOut` |
| says nothing of steps it left out | `reading/names-for-styling` | `piecesHeld` |
| says nothing of steps it left out | `inside/scale-left-out-inner-steps-are-counted-once` | `before` `leftOut` |
| says nothing of steps it left out | `actions/a-left-out-step-does-not-count` | `leftOut` |
| shows only the count of the host | `text/the-counts-of-the-host-are-added` | `leftOut` |
| counts only the steps that every list has | `text/more-names-than-times` | `rowPlaces` `rowLabels` `times` |
| counts only the steps that every list has | `text/more-planned-starts-than-names` | `rowPlaces` `rowLabels` `times` |
| counts only the steps that every list has | `text/more-planned-ends-than-names` | `rowPlaces` `rowLabels` `times` |
| counts only the steps that every list has | `text/more-real-starts-than-names` | `rowPlaces` `rowLabels` `times` |
| counts only the steps that every list has | `text/more-real-ends-than-names` | `rowPlaces` `rowLabels` `times` |
| counts the labels only | `text/more-planned-starts-than-names` | `rowPlaces` `rowLabels` `times` |
| counts the labels only | `text/more-planned-ends-than-names` | `rowPlaces` `rowLabels` `times` |
| counts the labels only | `text/more-real-starts-than-names` | `rowPlaces` `rowLabels` `times` |
| counts the labels only | `text/more-real-ends-than-names` | `rowPlaces` `rowLabels` `times` |
| leaves the real times out of the number of steps | `text/more-real-starts-than-names` | `rowPlaces` `rowLabels` `times` |
| leaves the real times out of the number of steps | `text/more-real-ends-than-names` | `rowPlaces` `rowLabels` `times` |
| counts the longest of all lists | `text/more-texts-than-steps` | `rowPlaces` `rowLabels` `times` `noText` |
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
| draws each step on its own scale | `inside/one-level` | `planBars` |
| draws each step on its own scale | `inside/scale-opening-moves-no-bar` | `before` `planBars` |
| draws each step on its own scale | `inside/scale-an-inner-time-stretches-the-window` | `planBars` |
| draws each step on its own scale | `actions/a-window-that-cannot-be-used-keeps-the-actions` | `before` |
| takes the window from the planned times only | `scale/a-window-not-given-comes-from-the-times` | `windowSaid` `planBars` |
| stretches the window to now | `scale/now-does-not-stretch-the-window` | `windowSaid` `nowAt` `nowSaid` |
| draws every day as 24 hours | `scale/a-day-of-23-hours` | `ticksWrong` |
| writes a mark for every day however narrow | `scale/marks-never-overlap` | `ticksApart` |
| writes no marks on the scale | `scale/two-steps-on-one-scale` | `hasTicks` |
| writes no marks on the scale | `scale/a-day-of-23-hours` | `hasTicks` |
| writes no marks on the scale | `scale/marks-never-overlap` | `hasTicks` |
| writes no marks on the scale | `open/the-scale-stays-in-sight` | `hasTicks` |
| swaps the bounds of a backwards window | `scale/a-window-that-ends-before-it-starts` | `saysWindowFault` `drawing` `planBars` |
| swaps the bounds of a backwards window | `actions/a-window-that-cannot-be-used-keeps-the-actions` | `drawing` `planBars` |
| hides the list when the window cannot be used | `scale/a-window-that-ends-before-it-starts` | `rowLabels` |
| hides the list when the window cannot be used | `scale/a-bound-that-cannot-be-read` | `rowLabels` |
| hides the list when the window cannot be used | `actions/a-window-that-cannot-be-used-keeps-the-actions` | `actionPieces` |
| ignores a bound it cannot read | `scale/a-bound-that-cannot-be-read` | `saysWindowFault` `drawing` |
| writes times in UTC when no zone is given | `scale/a-zone-not-given-is-the-readers` | `zoneSaid` `times` |
| says nothing of a zone name it does not know | `scale/an-unknown-zone-name` | `saysUnknownZone` |
| does not say whose zone the times are in | `scale/an-unknown-zone-name` | `saysReaderZone` |
| draws bars in a zone it does not know | `scale/an-unknown-zone-name` | `drawing` |
| counts steps outside a window it cannot use | `scale/a-window-that-ends-before-it-starts` | `rowLabels` `countsSaid` |
| counts steps outside a window it cannot use | `actions/a-window-that-cannot-be-used-keeps-the-actions` | `actionPieces` `legendKinds` |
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
| leaves waiting out of the words | `actions/work-stays-apart` | `workSaid` |
| keys the work without the waiting | `work/a-share-of-the-bar` | `keyNames` |
| never says that hours are not shown | `work/a-share-of-the-bar` | `hourNotes` |
| says a step that only waits has no work said | `work/no-work-at-all` | `workSaid` |
| cuts work to the length of the step | `work/more-work-than-the-step-is-long` | `workSaid` |
| reads minutes above 59 as unreadable | `work/minutes-alone` | `workSaid` `warned` |
| reads any length it is given | `work/a-length-that-cannot-be-read` | `workSaid` `waiting` `warned` |
| reads any length it is given | `actions/a-time-that-cannot-be-read` | `actionsSaid` `actionPieces` `warned` |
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
| says nothing to the developer | `inside/a-parent-that-is-not-in-the-list` | `warned` |
| says nothing to the developer | `inside/a-parent-key-that-two-steps-have` | `warned` |
| says nothing to the developer | `inside/a-step-that-is-its-own-parent` | `warned` |
| says nothing to the developer | `inside/a-circle-of-two-parents` | `warned` |
| says nothing to the developer | `inside/parents-without-keys` | `warnings` |
| says nothing to the developer | `inside/a-step-that-needs-the-step-it-stands-in` | `warned` |
| says nothing to the developer | `inside/an-outer-step-that-needs-its-inner-one` | `warned` |
| says nothing to the developer | `actions/own-signs-that-cannot-be-used` | `warned` |
| says nothing to the developer | `actions/two-entries-of-one-kind` | `warned` |
| says nothing to the developer | `actions/a-kind-without-a-label` | `warned` |
| says nothing to the developer | `actions/a-kind-label-hidden-by-reason` | `warned` |
| says nothing to the developer | `actions/a-kind-label-with-hidden-true` | `warned` |
| says nothing to the developer | `actions/actions-without-kinds` | `warned` |
| says nothing to the developer | `actions/an-unknown-source-word` | `warned` |
| says nothing to the developer | `actions/a-time-that-cannot-be-read` | `warned` |
| says nothing to the developer | `actions/an-entry-that-is-not-a-list` | `warned` |
| leaves out where the hours come from | `work/each-source-of-the-hours` | `sourceSaid` |
| leaves out where the hours come from | `inside/estimate-alone` | `sourceSaid` |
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
| writes the keys of what a step needs | `inside/a-need-of-a-step-in-a-closed-step` | `needsSaid` |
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
| keeps the old now | `inside/a-step-running-past-its-end-needs-a-look` | `needLook` `lookSigned` |
| keeps the old now | `actions/a-window-that-cannot-be-used-keeps-the-actions` | `drawing` `planBars` |
| ignores a value it cannot read | `now/a-value-that-cannot-be-read` | `saysUnreadable` |
| ignores a value it cannot read | `latest/a-value-that-cannot-be-read` | `saysUnreadable` |
| says the difference the wrong way round | `real/earlier-on-time-and-later` | `endDiff` |
| says the difference the wrong way round | `real/only-a-real-end` | `endDiff` |
| says the difference the wrong way round | `real/a-planned-end-that-moved` | `endDiff` |
| says the difference the wrong way round | `inside/a-finished-plan-asks-for-no-look` | `endDiff` |
| says nothing of an end on time | `real/earlier-on-time-and-later` | `endDiff` |
| says nothing of an end on time | `inside/a-finished-plan-asks-for-no-look` | `endDiff` |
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
| says nothing when no time is known | `inside/estimate-neither-time-nor-hours` | `planState` |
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
| counts a dropped end as the end of the plan | `inside/the-steps-in-a-dropped-step-are-dropped` | `daysSaid` `roomSaid` |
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
| puts each mark on the first step only | `actions/work-and-waiting` | `nowAt` `latestAt` |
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
| says nothing of a dropped step | `inside/the-steps-in-a-dropped-step-are-dropped` | `droppedSaid` |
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
| scrolls sideways when narrow | `inside/narrow-three-levels-at-320` | `sideways` |
| scrolls sideways when narrow | `actions/a-long-wait-beside-minutes-at-360` | `sideways` |
| scrolls sideways when narrow | `actions/more-pieces-than-the-track-has-room-for` | `sideways` |
| cuts words short when narrow | `narrow/three-weeks-at-320` | `wordsWhole` |
| cuts words short when narrow | `narrow/three-weeks-at-360` | `wordsWhole` |
| cuts words short when narrow | `inside/narrow-three-levels-at-320` | `wordsWhole` |
| puts the name beside the bar | `narrow/three-weeks-at-320` | `namesAbove` |
| puts the name beside the bar | `narrow/three-weeks-at-360` | `namesAbove` |
| puts the name beside the bar | `inside/narrow-three-levels-at-320` | `namesAbove` |
| draws the words beside the bar | `narrow/three-weeks-at-320` | `wordsBelow` |
| draws the words beside the bar | `narrow/three-weeks-at-360` | `wordsBelow` |
| draws the words beside the bar | `inside/narrow-three-levels-at-320` | `wordsBelow` |
| grows a bar past the end of the window | `narrow/three-weeks-at-320` | `barsInside` |
| grows a bar past the end of the window | `narrow/three-weeks-at-360` | `barsInside` |
| reads the drawing to assistive technology | `reading/one-list-no-name-twice` | `drawingHidden` |
| takes the tab key to every step | `reading/one-list-no-name-twice` | `tabStops` |
| takes the tab key to every step | `reading/only-links-take-the-tab-key` | `tabStops` |
| takes the tab key to every step | `reading/refused-addresses` | `tabStops` |
| takes the tab key to every step | `reading/link-objects` | `tabStops` |
| takes the tab key to every step | `reading/a-link-object-with-a-script-address` | `tabStops` |
| takes the tab key to every step | `reading/a-link-object-with-a-user-name` | `tabStops` |
| takes the tab key to every step | `reading/a-link-object-with-a-password-alone` | `tabStops` |
| takes the tab key to every step | `open/tab-reaches-links-and-buttons-in-order` | `tabOrder` |
| leads away without showing where | `reading/only-links-take-the-tab-key` | `originsShown` |
| leads away without showing where | `reading/link-objects` | `originsShown` |
| links the value instead of the name | `reading/only-links-take-the-tab-key` | `linkNames` |
| links a script address | `reading/refused-addresses` | `linkTargets` `tabStops` `refusedSaid` |
| links a script address | `reading/a-link-object-with-a-script-address` | `linkTargets` `tabStops` `refusedSaid` |
| links an address with a user name | `reading/refused-addresses` | `linkTargets` `tabStops` `originsShown` `refusedSaid` |
| links an address with a user name | `reading/a-link-object-with-a-user-name` | `linkTargets` `tabStops` `originsShown` `refusedSaid` |
| links an address with a password alone | `reading/refused-addresses` | `linkTargets` `tabStops` `originsShown` `refusedSaid` |
| links an address with a password alone | `reading/a-link-object-with-a-password-alone` | `linkTargets` `tabStops` `originsShown` `refusedSaid` |
| drops a refused link without a word | `reading/refused-addresses` | `refusedSaid` |
| drops a refused link without a word | `reading/link-objects` | `refusedSaid` |
| drops a refused link without a word | `reading/a-link-object-with-a-script-address` | `refusedSaid` |
| drops a refused link without a word | `reading/a-link-object-with-a-user-name` | `refusedSaid` |
| drops a refused link without a word | `reading/a-link-object-with-a-password-alone` | `refusedSaid` |
| calls a link object without a link refused | `reading/link-objects` | `refusedSaid` |
| takes every link object for no link | `reading/link-objects` | `linkTargets` `tabStops` `originsShown` `refusedSaid` |
| takes every link object for no link | `reading/a-link-object-with-a-script-address` | `refusedSaid` |
| takes every link object for no link | `reading/a-link-object-with-a-user-name` | `refusedSaid` |
| takes every link object for no link | `reading/a-link-object-with-a-password-alone` | `refusedSaid` |
| links a link object whatever its state | `reading/link-objects` | `linkTargets` `tabStops` `refusedSaid` |
| keeps a hidden name in a tooltip | `needs/a-step-with-a-hidden-name` | `nowhere` |
| keeps a hidden name in a tooltip | `reading/a-hidden-name` | `nowhere` |
| keeps a hidden name in a tooltip | `reading/an-entry-with-hidden-true` | `nowhere` |
| keeps a hidden name in a tooltip | `inside/an-outer-step-with-a-hidden-name` | `nowhere` |
| keeps a hidden name in a tooltip | `inside/an-outer-step-with-hidden-true` | `nowhere` |
| keeps a hidden name in a tooltip | `actions/a-hidden-name-keeps-its-actions` | `nowhere` |
| links the address of a hidden name | `reading/a-hidden-name` | `nowhere` `linkTargets` |
| links the address of a hidden name | `reading/an-entry-with-hidden-true` | `nowhere` `linkTargets` |
| links the address of a hidden name | `inside/an-outer-step-with-a-hidden-name` | `nowhere` `linkTargets` |
| links the address of a hidden name | `inside/an-outer-step-with-hidden-true` | `nowhere` `linkTargets` |
| keeps the tone of a hidden name | `reading/a-hidden-name` | `nowhere` `tonesMarked` |
| hides only where the reason is the word hidden | `reading/an-entry-with-hidden-true` | `rowLabels` `reasonsSaid` `nowhere` `linkTargets` |
| hides only where the reason is the word hidden | `inside/an-outer-step-with-hidden-true` | `rowLabels` `buttonNames` `nowhere` `linkTargets` |
| gives the bars no name for styling | `reading/names-for-styling` | `piecesHeld` |
| uses a name of its own without x- | `reading/names-for-styling` | `foreignPieces` |
| marks the missing reason on the words only | `reading/names-for-styling` | `missingOn` |
| writes the key on the step | `reading/a-key-is-never-shown` | `nowhere` |
| finds steps by their place | `redraw/keys-keep-the-focus-on-the-step` | `focusOn` |
| finds steps by their place | `redraw/a-step-that-is-gone-leaves-the-focus-on-the-part` | `focusOn` `focusName` |
| finds steps by their place | `open/the-focus-inside-stays-with-its-step` | `focusOn` |
| finds steps by their place | `open/the-page-closes-around-the-focus` | `focusOn` `focusIs` |
| gives the focus to the step now at that place | `redraw/a-step-that-is-gone-leaves-the-focus-on-the-part` | `focusOn` `focusName` |
| gives the part that takes the focus no name | `redraw/a-step-that-is-gone-leaves-the-focus-on-the-part` | `focusName` |
| draws after each change | `redraw/changes-in-one-turn-are-one-redraw` | `redraws` |
| tells no depth of inner steps | `inside/one-level` | `tree` |
| tells no depth of inner steps | `inside/three-levels` | `tree` |
| tells no depth of inner steps | `inside/an-inner-step-before-its-outer-one` | `tree` |
| tells no depth of inner steps | `inside/narrow-three-levels-at-320` | `tree` |
| flattens every step below the first level | `inside/three-levels` | `tree` |
| flattens every step below the first level | `inside/done-counts-the-steps-directly-inside` | `before` `rowPlaces` `innerDone` |
| flattens every step below the first level | `inside/a-look-from-two-levels-down` | `rowPlaces` `needLook` `lookSigned` |
| flattens every step below the first level | `inside/narrow-three-levels-at-320` | `tree` |
| flattens every step below the first level | `actions/sums-of-inner-steps-at-two-depths` | `rowPlaces` `actionsSaid` `innerSumsSaid` `actionPieces` |
| puts inner steps in the order of the lists | `inside/an-inner-step-before-its-outer-one` | `rowPlaces` `rowLabels` `tree` |
| sorts inner steps by their start | `inside/siblings-keep-the-given-order` | `rowLabels` |
| sorts inner steps by their start | `inside/done-counts-the-steps-directly-inside` | `rowPlaces` |
| drops a step whose parent it cannot find | `inside/a-parent-that-is-not-in-the-list` | `rowPlaces` `tree` |
| takes the first of two parents with one key | `inside/a-parent-key-that-two-steps-have` | `rowPlaces` `tree` `buttonNames` `warned` |
| drops the steps of a circle of parents | `inside/a-step-that-is-its-own-parent` | `rowPlaces` `tree` `buttonNames` |
| drops the steps of a circle of parents | `inside/a-circle-of-two-parents` | `rowPlaces` `tree` `buttonNames` |
| says nothing of a parent it cannot use | `inside/a-parent-that-is-not-in-the-list` | `warned` |
| says nothing of a parent it cannot use | `inside/a-parent-key-that-two-steps-have` | `warned` |
| says nothing of a parent it cannot use | `inside/a-step-that-is-its-own-parent` | `warned` |
| says nothing of a parent it cannot use | `inside/a-circle-of-two-parents` | `warned` |
| matches parents by name without keys | `inside/parents-without-keys` | `rowPlaces` `tree` `buttonNames` |
| warns for every parent without keys | `inside/parents-without-keys` | `warnings` |
| lets the steps in a dropped step go on | `inside/the-steps-in-a-dropped-step-are-dropped` | `droppedSaid` `daysSaid` `roomSaid` |
| calls a need inside a closed step not shown | `inside/a-need-of-a-step-in-a-closed-step` | `needsSaid` |
| says nothing of a need of the step it stands in | `inside/a-step-that-needs-the-step-it-stands-in` | `warned` |
| says nothing of a need of its own inner step | `inside/an-outer-step-that-needs-its-inner-one` | `warned` |
| opens every step at first | `inside/one-level` | `rowPlaces` `readPlaces` `tree` `planBars` |
| opens every step at first | `inside/three-levels` | `rowPlaces` `tree` |
| opens every step at first | `inside/an-inner-step-before-its-outer-one` | `rowPlaces` `rowLabels` `tree` |
| opens every step at first | `inside/siblings-keep-the-given-order` | `rowLabels` |
| opens every step at first | `inside/the-steps-in-a-dropped-step-are-dropped` | `droppedSaid` |
| opens every step at first | `inside/an-outer-step-with-a-hidden-name` | `before` `rowPlaces` `rowLabels` `buttonNames` |
| opens every step at first | `inside/an-outer-step-with-hidden-true` | `before` `rowPlaces` `rowLabels` `buttonNames` |
| opens every step at first | `inside/a-need-of-a-step-in-a-closed-step` | `rowPlaces` `needsSaid` |
| opens every step at first | `inside/a-step-that-needs-the-step-it-stands-in` | `rowPlaces` |
| opens every step at first | `inside/an-outer-step-that-needs-its-inner-one` | `rowPlaces` |
| opens every step at first | `inside/done-counts-the-steps-directly-inside` | `before` `rowPlaces` `innerDone` |
| opens every step at first | `inside/none-done` | `innerDone` |
| opens every step at first | `inside/all-done` | `innerDone` |
| opens every step at first | `inside/a-step-running-past-its-end-needs-a-look` | `before` `needLook` `lookSigned` |
| opens every step at first | `inside/an-end-after-the-outer-end-needs-a-look` | `rowPlaces` `needLook` `lookSigned` |
| opens every step at first | `inside/a-warning-or-an-error-needs-a-look` | `rowPlaces` `needLook` `lookSigned` |
| opens every step at first | `inside/a-look-from-two-levels-down` | `before` `rowPlaces` `needLook` `lookSigned` |
| opens every step at first | `inside/a-step-with-two-reasons-is-counted-once` | `needLook` |
| opens every step at first | `inside/a-finished-plan-asks-for-no-look` | `before` `needLook` `endDiff` |
| opens every step at first | `inside/scale-opening-moves-no-bar` | `before` `planBars` |
| opens every step at first | `inside/scale-an-inner-time-stretches-the-window` | `rowPlaces` `planBars` |
| opens every step at first | `inside/scale-an-outer-step-outside-the-window-stays` | `before` `rowPlaces` `rowLabels` |
| opens every step at first | `inside/scale-left-out-inner-steps-are-counted-once` | `before` `rowPlaces` |
| opens every step at first | `inside/scale-the-last-planned-end-is-an-inner-one` | `rowPlaces` |
| opens every step at first | `inside/estimate-alone` | `planState` `workSaid` `sourceSaid` |
| opens every step at first | `inside/estimate-neither-time-nor-hours` | `planState` `times` `workSaid` |
| opens every step at first | `inside/narrow-three-levels-at-320` | `tree` |
| opens every step at first | `open/all-closed-at-first` | `rowPlaces` `readPlaces` `buttonNames` `buttonStates` |
| opens every step at first | `open/a-press-opens` | `before` `rowPlaces` `readPlaces` `buttonStates` `events` `aroundEvents` |
| opens every step at first | `open/a-second-press-closes` | `before` `rowPlaces` `readPlaces` `buttonStates` `events` |
| opens every step at first | `open/a-press-on-a-later-step-moves-nothing-above-it` | `before` `rowPlaces` |
| opens every step at first | `open/the-page-opens` | `before` `rowPlaces` `buttonStates` |
| opens every step at first | `open/the-page-closes` | `before` `rowPlaces` `buttonStates` |
| opens every step at first | `open/a-change-makes-a-new-list` | `openedRead` `openedIsPageList` |
| opens every step at first | `open/a-key-that-no-step-has-is-kept` | `before` |
| opens every step at first | `open/lists-that-bring-the-key` | `before` `rowPlaces` `buttonStates` |
| opens every step at first | `open/lists-set-anew-keep-it-open` | `before` `rowPlaces` `rowLabels` `buttonStates` `events` |
| opens every step at first | `open/the-focus-inside-stays-with-its-step` | `before` `focusOn` `focusIs` `rowLabels` |
| opens every step at first | `open/the-page-closes-around-the-focus` | `before` `rowPlaces` `focusOn` `focusIs` |
| opens every step at first | `open/a-step-without-a-key` | `before` `doneSaid` `buttonStates` |
| opens every step at first | `open/a-step-keyed-zero` | `before` `events` `doneSaid` `buttonStates` |
| opens every step at first | `open/a-step-without-a-key-closes-at-new-lists` | `before` `doneSaid` `buttonStates` |
| opens every step at first | `open/a-step-without-a-key-stays-open-at-new-actions` | `before` `doneSaid` `buttonStates` |
| opens every step at first | `open/a-step-without-a-key-stays-open-at-new-actions-alone` | `before` `doneSaid` `buttonStates` |
| opens every step at first | `open/a-step-without-a-key-stays-open-at-new-kinds-alone` | `before` `doneSaid` `buttonStates` |
| opens every step at first | `open/tab-reaches-links-and-buttons-in-order` | `rowPlaces` `tabOrder` |
| opens every step at first | `open/what-done-means-and-the-risks` | `before` `doneSaid` `risksSaid` `text` `events` |
| opens every step at first | `open/markup-in-both-texts-stays-text` | `text` `doneSaid` `risksSaid` |
| opens every step at first | `actions/work-and-waiting` | `buttonStates` |
| opens every step at first | `actions/a-kind-without-a-label` | `actionsSaid` |
| opens every step at first | `actions/a-kind-label-hidden-by-reason` | `actionsSaid` |
| opens every step at first | `actions/a-kind-label-with-hidden-true` | `actionsSaid` |
| opens every step at first | `actions/actions-without-kinds` | `actionsSaid` `buttonStates` |
| opens every step at first | `actions/markup-stays-text` | `text` |
| opens every step at first | `actions/a-time-that-cannot-be-read` | `actionsSaid` |
| opens every step at first | `actions/words-in-place-of-the-length` | `actionsSaid` |
| opens every step at first | `actions/words-without-a-time-make-a-sum-at-least` | `actionsSaid` |
| opens every step at first | `actions/two-of-one-kind-in-one-step` | `actionsSaid` |
| opens every step at first | `actions/one-measure-and-opening-moves-nothing` | `before` `actionPieces` |
| opens every step at first | `actions/sums-of-inner-steps-at-two-depths` | `before` `rowPlaces` `actionsSaid` `innerSumsSaid` `actionPieces` |
| opens every step at first | `actions/own-actions-win-over-inner-ones` | `actionsSaid` `innerSumsSaid` `actionPieces` |
| opens every step at first | `actions/closed-says-sums-and-open-one-by-one` | `before` `actionsSaid` `events` |
| opens every step at first | `actions/a-button-from-two-actions` | `buttonStates` |
| opens nothing on a press | `inside/an-outer-step-with-a-hidden-name` | `rowPlaces` `rowLabels` `buttonNames` |
| opens nothing on a press | `inside/an-outer-step-with-hidden-true` | `rowPlaces` `rowLabels` `buttonNames` |
| opens nothing on a press | `inside/done-counts-the-steps-directly-inside` | `rowPlaces` `innerDone` |
| opens nothing on a press | `inside/a-look-from-two-levels-down` | `rowPlaces` `needLook` `lookSigned` |
| opens nothing on a press | `inside/a-finished-plan-asks-for-no-look` | `needLook` `endDiff` |
| opens nothing on a press | `inside/scale-opening-moves-no-bar` | `planBars` |
| opens nothing on a press | `inside/scale-an-outer-step-outside-the-window-stays` | `rowPlaces` `rowLabels` |
| opens nothing on a press | `inside/scale-left-out-inner-steps-are-counted-once` | `rowPlaces` |
| opens nothing on a press | `open/a-press-opens` | `rowPlaces` `readPlaces` `buttonStates` `openedRead` `events` `aroundEvents` |
| opens nothing on a press | `open/a-second-press-closes` | `before` `events` |
| opens nothing on a press | `open/a-press-on-a-later-step-moves-nothing-above-it` | `rowPlaces` |
| opens nothing on a press | `open/a-change-makes-a-new-list` | `openedRead` `openedIsPageList` |
| opens nothing on a press | `open/a-key-that-no-step-has-is-kept` | `openedRead` |
| opens nothing on a press | `open/lists-set-anew-keep-it-open` | `before` `rowPlaces` `rowLabels` `buttonStates` `openedRead` `events` |
| opens nothing on a press | `open/a-step-without-a-key` | `before` |
| opens nothing on a press | `open/a-step-keyed-zero` | `before` `openedRead` `events` `doneSaid` `buttonStates` |
| opens nothing on a press | `open/a-step-without-a-key-closes-at-new-lists` | `before` |
| opens nothing on a press | `open/a-step-without-a-key-stays-open-at-new-actions` | `before` `doneSaid` `buttonStates` |
| opens nothing on a press | `open/a-step-without-a-key-stays-open-at-new-actions-alone` | `before` `doneSaid` `buttonStates` |
| opens nothing on a press | `open/a-step-without-a-key-stays-open-at-new-kinds-alone` | `before` `doneSaid` `buttonStates` |
| opens nothing on a press | `open/what-done-means-and-the-risks` | `doneSaid` `risksSaid` `text` `events` |
| opens nothing on a press | `actions/one-measure-and-opening-moves-nothing` | `actionPieces` |
| opens nothing on a press | `actions/sums-of-inner-steps-at-two-depths` | `rowPlaces` `actionsSaid` `innerSumsSaid` `actionPieces` |
| opens nothing on a press | `actions/closed-says-sums-and-open-one-by-one` | `actionsSaid` `events` |
| cannot close a step again | `open/a-second-press-closes` | `rowPlaces` `readPlaces` `buttonStates` `openedRead` `events` |
| cannot close a step again | `open/a-step-without-a-key` | `doneSaid` `buttonStates` |
| ignores what the page sets as opened | `inside/one-level` | `rowPlaces` `readPlaces` `tree` `planBars` |
| ignores what the page sets as opened | `inside/three-levels` | `rowPlaces` `tree` |
| ignores what the page sets as opened | `inside/an-inner-step-before-its-outer-one` | `rowPlaces` `rowLabels` `tree` |
| ignores what the page sets as opened | `inside/siblings-keep-the-given-order` | `rowLabels` |
| ignores what the page sets as opened | `inside/the-steps-in-a-dropped-step-are-dropped` | `droppedSaid` |
| ignores what the page sets as opened | `inside/a-step-that-needs-the-step-it-stands-in` | `rowPlaces` |
| ignores what the page sets as opened | `inside/estimate-alone` | `planState` `workSaid` `sourceSaid` |
| ignores what the page sets as opened | `inside/estimate-neither-time-nor-hours` | `planState` `times` `workSaid` |
| ignores what the page sets as opened | `inside/narrow-three-levels-at-320` | `tree` |
| ignores what the page sets as opened | `open/the-page-opens` | `rowPlaces` `buttonStates` `openedRead` |
| ignores what the page sets as opened | `open/the-page-closes` | `before` |
| ignores what the page sets as opened | `open/a-change-makes-a-new-list` | `before` `openedRead` `openedIsPageList` |
| ignores what the page sets as opened | `open/a-key-that-no-step-has-is-kept` | `before` `openedRead` |
| ignores what the page sets as opened | `open/lists-that-bring-the-key` | `rowPlaces` `buttonStates` `openedRead` |
| ignores what the page sets as opened | `open/the-focus-inside-stays-with-its-step` | `before` `focusOn` `focusIs` `rowLabels` |
| ignores what the page sets as opened | `open/the-page-closes-around-the-focus` | `before` `focusOn` `focusIs` |
| ignores what the page sets as opened | `open/tab-reaches-links-and-buttons-in-order` | `rowPlaces` `tabOrder` |
| ignores what the page sets as opened | `open/markup-in-both-texts-stays-text` | `text` `doneSaid` `risksSaid` |
| ignores what the page sets as opened | `actions/a-kind-without-a-label` | `actionsSaid` |
| ignores what the page sets as opened | `actions/a-kind-label-hidden-by-reason` | `actionsSaid` |
| ignores what the page sets as opened | `actions/a-kind-label-with-hidden-true` | `actionsSaid` |
| ignores what the page sets as opened | `actions/actions-without-kinds` | `actionsSaid` `buttonStates` |
| ignores what the page sets as opened | `actions/markup-stays-text` | `text` |
| ignores what the page sets as opened | `actions/a-time-that-cannot-be-read` | `actionsSaid` |
| ignores what the page sets as opened | `actions/words-in-place-of-the-length` | `actionsSaid` |
| ignores what the page sets as opened | `actions/two-of-one-kind-in-one-step` | `actionsSaid` |
| sends no event | `open/a-press-opens` | `events` `aroundEvents` |
| sends no event | `open/a-second-press-closes` | `events` |
| sends no event | `open/lists-set-anew-keep-it-open` | `events` |
| sends no event | `open/a-step-keyed-zero` | `before` `events` |
| sends no event | `open/what-done-means-and-the-risks` | `events` |
| sends no event | `actions/closed-says-sums-and-open-one-by-one` | `events` |
| sends an event when the page opens | `open/the-page-opens` | `events` |
| sends an event when the page opens | `open/the-page-closes` | `events` |
| sends an event when the page opens | `open/the-page-closes-around-the-focus` | `events` |
| sends each press twice | `open/a-press-opens` | `events` `aroundEvents` |
| sends each press twice | `open/a-second-press-closes` | `events` |
| sends each press twice | `open/lists-set-anew-keep-it-open` | `events` |
| sends each press twice | `open/a-step-keyed-zero` | `before` `events` |
| sends each press twice | `open/what-done-means-and-the-risks` | `events` |
| sends each press twice | `actions/closed-says-sums-and-open-one-by-one` | `events` |
| sends the old state with a press | `open/a-press-opens` | `events` `aroundEvents` |
| sends the old state with a press | `open/a-second-press-closes` | `events` |
| sends the old state with a press | `open/lists-set-anew-keep-it-open` | `events` |
| sends the old state with a press | `open/a-step-keyed-zero` | `before` `events` |
| sends the old state with a press | `open/what-done-means-and-the-risks` | `events` |
| sends the old state with a press | `actions/closed-says-sums-and-open-one-by-one` | `events` |
| sends an event that stays at the part | `open/a-press-opens` | `aroundEvents` |
| sends an event for a step without a key | `open/a-step-without-a-key` | `events` |
| changes the list of the page | `open/a-change-makes-a-new-list` | `pageList` `openedIsPageList` |
| drops a key that no step has | `open/a-key-that-no-step-has-is-kept` | `before` `openedRead` |
| drops a key that no step has | `open/lists-that-bring-the-key` | `rowPlaces` `buttonStates` `openedRead` |
| closes every step when lists are set anew | `open/lists-that-bring-the-key` | `rowPlaces` `buttonStates` `openedRead` |
| closes every step when lists are set anew | `open/lists-set-anew-keep-it-open` | `rowPlaces` `rowLabels` `buttonStates` `openedRead` |
| closes every step when lists are set anew | `open/the-focus-inside-stays-with-its-step` | `focusOn` `focusIs` `rowLabels` |
| closes every step when lists are set anew | `open/a-step-keyed-zero` | `openedRead` `doneSaid` `buttonStates` |
| keeps a step without a key open by its place | `open/a-step-without-a-key-closes-at-new-lists` | `doneSaid` `buttonStates` |
| closes a step without a key at new actions | `open/a-step-without-a-key-stays-open-at-new-actions` | `doneSaid` `buttonStates` |
| closes a step without a key at new actions | `open/a-step-without-a-key-stays-open-at-new-actions-alone` | `doneSaid` `buttonStates` |
| closes a step without a key at new actions | `open/a-step-without-a-key-stays-open-at-new-kinds-alone` | `doneSaid` `buttonStates` |
| closes a step without a key at new kinds alone | `open/a-step-without-a-key-stays-open-at-new-kinds-alone` | `doneSaid` `buttonStates` |
| closes a step without a key at new actions alone | `open/a-step-without-a-key-stays-open-at-new-actions-alone` | `doneSaid` `buttonStates` |
| keeps steps open by their place | `open/lists-set-anew-keep-it-open` | `rowPlaces` `rowLabels` `buttonStates` `openedRead` |
| keeps steps open by their place | `open/the-focus-inside-stays-with-its-step` | `focusOn` `focusIs` `rowLabels` |
| keeps steps open by their place | `open/a-step-keyed-zero` | `openedRead` `doneSaid` `buttonStates` |
| loses the focus when the page closes around it | `open/the-page-closes-around-the-focus` | `focusOn` `focusIs` |
| moves the focus into what it opens | `open/a-press-opens` | `focusOn` `focusIs` |
| moves the focus into what it opens | `open/a-press-on-a-later-step-moves-nothing-above-it` | `focusOn` `focusIs` |
| announces what it opens | `open/a-press-opens` | `announced` |
| says closed of every button | `open/a-press-opens` | `buttonStates` |
| says closed of every button | `open/the-page-opens` | `buttonStates` |
| says closed of every button | `open/lists-that-bring-the-key` | `buttonStates` |
| says closed of every button | `open/lists-set-anew-keep-it-open` | `buttonStates` |
| says closed of every button | `open/a-step-keyed-zero` | `buttonStates` |
| says closed of every button | `open/a-step-without-a-key-stays-open-at-new-actions` | `before` `buttonStates` |
| says closed of every button | `open/a-step-without-a-key-stays-open-at-new-actions-alone` | `before` `buttonStates` |
| says closed of every button | `open/a-step-without-a-key-stays-open-at-new-kinds-alone` | `before` `buttonStates` |
| says closed of every button | `actions/actions-without-kinds` | `buttonStates` |
| gives every button the same name | `inside/an-outer-step-with-a-hidden-name` | `buttonNames` |
| gives every button the same name | `inside/an-outer-step-with-hidden-true` | `buttonNames` |
| gives every button the same name | `open/all-closed-at-first` | `buttonNames` |
| gives every button the same name | `open/what-done-means-and-the-risks` | `before` |
| gives every button the same name | `actions/a-button-from-two-actions` | `buttonNames` |
| names the button by a hidden name | `inside/an-outer-step-with-a-hidden-name` | `buttonNames` `nowhere` |
| names the button by a hidden name | `inside/an-outer-step-with-hidden-true` | `buttonNames` `nowhere` |
| names the button by a hidden name | `actions/a-hidden-name-keeps-its-actions` | `nowhere` |
| gives a button to every step | `reading/one-list-no-name-twice` | `tabStops` |
| gives a button to every step | `reading/only-links-take-the-tab-key` | `tabStops` |
| gives a button to every step | `reading/refused-addresses` | `tabStops` |
| gives a button to every step | `reading/link-objects` | `tabStops` |
| gives a button to every step | `reading/a-link-object-with-a-script-address` | `tabStops` |
| gives a button to every step | `reading/a-link-object-with-a-user-name` | `tabStops` |
| gives a button to every step | `reading/a-link-object-with-a-password-alone` | `tabStops` |
| gives a button to every step | `inside/a-parent-key-that-two-steps-have` | `buttonNames` |
| gives a button to every step | `inside/a-step-that-is-its-own-parent` | `buttonNames` |
| gives a button to every step | `inside/a-circle-of-two-parents` | `buttonNames` |
| gives a button to every step | `inside/parents-without-keys` | `buttonNames` |
| gives a button to every step | `inside/an-outer-step-with-a-hidden-name` | `buttonNames` |
| gives a button to every step | `inside/an-outer-step-with-hidden-true` | `buttonNames` |
| gives a button to every step | `open/all-closed-at-first` | `buttonNames` `buttonStates` |
| gives a button to every step | `open/a-press-opens` | `before` `buttonStates` |
| gives a button to every step | `open/a-second-press-closes` | `buttonStates` |
| gives a button to every step | `open/the-page-opens` | `buttonStates` |
| gives a button to every step | `open/the-page-closes` | `buttonStates` |
| gives a button to every step | `open/lists-that-bring-the-key` | `buttonStates` |
| gives a button to every step | `open/lists-set-anew-keep-it-open` | `buttonStates` |
| gives a button to every step | `open/a-step-without-a-key` | `buttonStates` |
| gives a button to every step | `open/a-step-keyed-zero` | `buttonStates` |
| gives a button to every step | `open/tab-reaches-links-and-buttons-in-order` | `tabOrder` |
| gives a button to every step | `open/what-done-means-and-the-risks` | `before` |
| gives a button to every step | `open/tab-back-up-with-nothing-covered` | `backStops` |
| gives a button to every step | `actions/work-and-waiting` | `buttonStates` |
| gives a button to every step | `actions/a-button-from-two-actions` | `buttonStates` `buttonNames` |
| gives no button for the texts alone | `open/a-change-makes-a-new-list` | `openedRead` `openedIsPageList` |
| gives no button for the texts alone | `open/a-step-without-a-key` | `before` `buttonStates` |
| gives no button for the texts alone | `open/a-step-keyed-zero` | `before` `openedRead` `events` `doneSaid` `buttonStates` |
| gives no button for the texts alone | `open/a-step-without-a-key-closes-at-new-lists` | `before` `buttonStates` |
| gives no button for the texts alone | `open/a-step-without-a-key-stays-open-at-new-actions` | `before` `doneSaid` `buttonStates` |
| gives no button for the texts alone | `open/a-step-without-a-key-stays-open-at-new-actions-alone` | `before` `doneSaid` `buttonStates` |
| gives no button for the texts alone | `open/a-step-without-a-key-stays-open-at-new-kinds-alone` | `before` `doneSaid` `buttonStates` |
| gives no button for the texts alone | `open/tab-reaches-links-and-buttons-in-order` | `tabOrder` |
| gives no button for the texts alone | `open/what-done-means-and-the-risks` | `before` `doneSaid` `risksSaid` `text` `events` |
| gives no button for the texts alone | `open/markup-in-both-texts-stays-text` | `text` `doneSaid` `risksSaid` |
| shows the texts while closed | `open/a-step-without-a-key` | `doneSaid` |
| shows the texts while closed | `open/a-step-without-a-key-closes-at-new-lists` | `doneSaid` |
| shows the texts while closed | `open/what-done-means-and-the-risks` | `before` |
| leaves out what done means | `open/a-step-without-a-key` | `before` |
| leaves out what done means | `open/a-step-keyed-zero` | `before` `doneSaid` |
| leaves out what done means | `open/a-step-without-a-key-closes-at-new-lists` | `before` |
| leaves out what done means | `open/a-step-without-a-key-stays-open-at-new-actions` | `before` `doneSaid` |
| leaves out what done means | `open/a-step-without-a-key-stays-open-at-new-actions-alone` | `before` `doneSaid` |
| leaves out what done means | `open/a-step-without-a-key-stays-open-at-new-kinds-alone` | `before` `doneSaid` |
| leaves out what done means | `open/what-done-means-and-the-risks` | `doneSaid` `text` |
| leaves out what done means | `open/markup-in-both-texts-stays-text` | `text` `doneSaid` |
| leaves out the risks | `open/what-done-means-and-the-risks` | `risksSaid` `text` |
| leaves out the risks | `open/markup-in-both-texts-stays-text` | `text` `risksSaid` |
| reads the two texts as markup | `open/markup-in-both-texts-stays-text` | `noElement` `text` |
| hides the steps of a closed step from sight only | `open/all-closed-at-first` | `readPlaces` |
| hides the steps of a closed step from sight only | `open/a-second-press-closes` | `readPlaces` |
| counts done steps at every depth | `inside/done-counts-the-steps-directly-inside` | `before` `innerDone` |
| counts dropped steps among the inner ones | `inside/done-counts-the-steps-directly-inside` | `before` `innerDone` |
| calls a step done when it has started | `inside/done-counts-the-steps-directly-inside` | `before` `innerDone` |
| calls a step done when it has started | `inside/none-done` | `innerDone` |
| says how many are done only when open | `inside/done-counts-the-steps-directly-inside` | `before` `innerDone` |
| says how many are done only when open | `inside/none-done` | `innerDone` |
| says how many are done only when open | `inside/all-done` | `innerDone` |
| says how many are done only when open | `inside/a-finished-plan-asks-for-no-look` | `before` |
| says how many are done only when open | `inside/scale-left-out-inner-steps-are-counted-once` | `before` |
| asks for a look at a step that ended late | `inside/a-finished-plan-asks-for-no-look` | `before` `needLook` |
| looks only at the steps directly inside | `inside/a-look-from-two-levels-down` | `before` `needLook` `lookSigned` |
| counts a step once for each reason | `inside/a-step-with-two-reasons-is-counted-once` | `needLook` |
| takes a running step as past its end without now | `inside/a-step-running-past-its-end-needs-a-look` | `before` |
| leaves running steps out of the look | `inside/a-step-running-past-its-end-needs-a-look` | `needLook` `lookSigned` |
| leaves an end after the outer end out of the look | `inside/an-end-after-the-outer-end-needs-a-look` | `needLook` `lookSigned` |
| counts only the tone error | `inside/a-warning-or-an-error-needs-a-look` | `needLook` |
| counts every tone | `inside/a-warning-or-an-error-needs-a-look` | `needLook` |
| asks for a look only when open | `inside/a-step-running-past-its-end-needs-a-look` | `needLook` `lookSigned` |
| asks for a look only when open | `inside/an-end-after-the-outer-end-needs-a-look` | `needLook` `lookSigned` |
| asks for a look only when open | `inside/a-warning-or-an-error-needs-a-look` | `needLook` `lookSigned` |
| asks for a look only when open | `inside/a-look-from-two-levels-down` | `before` `needLook` `lookSigned` |
| asks for a look only when open | `inside/a-step-with-two-reasons-is-counted-once` | `needLook` |
| shows the look by colour alone | `inside/a-step-running-past-its-end-needs-a-look` | `lookSigned` |
| shows the look by colour alone | `inside/an-end-after-the-outer-end-needs-a-look` | `lookSigned` |
| shows the look by colour alone | `inside/a-warning-or-an-error-needs-a-look` | `lookSigned` |
| shows the look by colour alone | `inside/a-look-from-two-levels-down` | `lookSigned` |
| draws inner tracks narrower | `inside/one-level` | `tracksAlike` |
| draws inner tracks narrower | `inside/three-levels` | `tracksAlike` |
| draws inner tracks narrower | `inside/scale-opening-moves-no-bar` | `tracksAlike` |
| draws inner tracks narrower | `inside/narrow-three-levels-at-320` | `tracksAlike` |
| draws inner steps on the scale of their outer step | `inside/one-level` | `planBars` |
| draws inner steps on the scale of their outer step | `inside/scale-opening-moves-no-bar` | `planBars` |
| takes the window from the seen steps only | `inside/scale-an-inner-time-stretches-the-window` | `windowSaid` `planBars` |
| leaves out an outer step that has an inner one in the window | `inside/scale-an-outer-step-outside-the-window-stays` | `before` `rowPlaces` `rowLabels` |
| counts a left out inner step twice | `inside/scale-left-out-inner-steps-are-counted-once` | `before` `leftOut` |
| counts left out inner steps only when open | `inside/scale-left-out-inner-steps-are-counted-once` | `before` `leftOut` |
| takes the last planned end from the top steps only | `inside/scale-the-last-planned-end-is-an-inner-one` | `daysSaid` `roomSaid` |
| lets the scale scroll away | `open/the-scale-stays-in-sight` | `scaleInSight` |
| keeps the scale in sight past the plan | `open/the-scale-goes-with-the-plan` | `scaleInSight` |
| covers the focus with the scale | `open/tab-back-up-with-nothing-covered` | `backStops` |
| says no time is known of a step with an estimate | `inside/estimate-alone` | `planState` |
| says no time is known of every inner step without one | `inside/estimate-neither-time-nor-hours` | `planState` |
| sets inner steps in without a limit | `inside/one-level` | `setInFault` |
| sets inner steps in without a limit | `inside/three-levels` | `setInFault` |
| sets inner steps in without a limit | `inside/narrow-three-levels-at-320` | `setInFault` |
| takes the tab key to links only | `open/tab-reaches-links-and-buttons-in-order` | `tabOrder` |
| takes the tab key into closed steps | `open/tab-reaches-links-and-buttons-in-order` | `tabOrder` |
| moves the steps above when one opens | `open/a-press-on-a-later-step-moves-nothing-above-it` | `beforeStayed` |
| says a kind it does not know by its word | `actions/a-kind-without-a-label` | `actionsSaid` `nowhere` |
| says a kind it does not know by its word | `actions/a-kind-label-hidden-by-reason` | `actionsSaid` `nowhere` |
| says a kind it does not know by its word | `actions/a-kind-label-with-hidden-true` | `actionsSaid` `nowhere` |
| says a kind it does not know by its word | `actions/actions-without-kinds` | `actionsSaid` `nowhere` |
| says nothing of a kind it does not know | `actions/actions-without-kinds` | `warned` |
| takes the second of two entries of one kind | `actions/two-entries-of-one-kind` | `legendKinds` `legendSigns` `nowhere` |
| says nothing of two entries of one kind | `actions/two-entries-of-one-kind` | `warned` |
| names a kind with no label by its word | `actions/a-kind-without-a-label` | `actionsSaid` `legendKinds` `actionPieces` `nowhere` |
| names a kind with no label by its word | `actions/a-kind-label-hidden-by-reason` | `actionsSaid` `legendKinds` `actionPieces` `nowhere` |
| names a kind with no label by its word | `actions/a-kind-label-with-hidden-true` | `actionsSaid` `legendKinds` `actionPieces` `nowhere` |
| shows a kind label that was to be hidden | `actions/a-kind-label-hidden-by-reason` | `actionsSaid` `legendKinds` `actionPieces` `nowhere` `warned` |
| shows a kind label that was to be hidden | `actions/a-kind-label-with-hidden-true` | `actionsSaid` `legendKinds` `actionPieces` `nowhere` `warned` |
| hides a kind only where the reason is the word hidden | `actions/a-kind-label-with-hidden-true` | `actionsSaid` `legendKinds` `actionPieces` `nowhere` `warned` |
| keeps the sign of a hidden kind | `actions/a-kind-label-hidden-by-reason` | `nowhere` |
| keeps the sign of a hidden kind | `actions/a-kind-label-with-hidden-true` | `nowhere` |
| reads a kind label as markup | `actions/markup-stays-text` | `noElement` `text` |
| reads the words of an action as markup | `actions/markup-stays-text` | `noElement` `text` |
| names every kind of the page in the legend | `actions/work-and-waiting` | `legendKinds` `legendSigns` `legendOutlined` |
| names every kind of the page in the legend | `actions/two-kinds-of-waiting` | `legendSigns` |
| names every kind of the page in the legend | `actions/a-kind-without-a-label` | `legendKinds` |
| names every kind of the page in the legend | `actions/a-kind-label-hidden-by-reason` | `legendKinds` |
| names every kind of the page in the legend | `actions/a-kind-label-with-hidden-true` | `legendKinds` |
| names every kind of the page in the legend | `actions/the-legend-takes-the-order-of-the-kinds` | `legendKinds` `legendSigns` `nowhere` |
| names every kind of the page in the legend | `actions/a-time-of-nothing` | `legendKinds` |
| names every kind of the page in the legend | `actions/no-actions-says-nothing` | `before` |
| names every kind of the page in the legend | `actions/a-window-that-cannot-be-used-keeps-the-actions` | `legendKinds` |
| names every kind of the page in the legend | `actions/own-actions-win-over-inner-ones` | `legendKinds` |
| names every kind of the page in the legend | `actions/a-left-out-step-does-not-count` | `legendKinds` |
| names only the kinds of the seen steps in the legend | `actions/own-actions-win-over-inner-ones` | `legendKinds` |
| orders the legend as the steps come | `actions/the-legend-takes-the-order-of-the-kinds` | `legendKinds` `legendSigns` |
| orders the legend as the steps come | `actions/own-actions-win-over-inner-ones` | `legendKinds` |
| keeps the legend in one group | `actions/work-and-waiting` | `legendGroups` |
| hatches a waiting kind | `actions/work-and-waiting` | `legendSigns` `legendOutlined` `pieceSigns` |
| hatches a waiting kind | `actions/two-kinds-of-waiting` | `legendSigns` `legendOutlined` `pieceSigns` |
| hatches a waiting kind | `actions/an-own-sign-on-work-and-on-waiting` | `legendOutlined` |
| hatches a waiting kind | `actions/own-signs-that-cannot-be-used` | `legendSigns` |
| hatches a waiting kind | `actions/a-long-wait-beside-minutes-at-360` | `pieceSigns` |
| fills a waiting kind like work | `actions/work-and-waiting` | `legendOutlined` |
| fills a waiting kind like work | `actions/two-kinds-of-waiting` | `legendOutlined` |
| fills a waiting kind like work | `actions/an-own-sign-on-work-and-on-waiting` | `legendOutlined` |
| numbers a kind of work before the ninth | `actions/work-and-waiting` | `legendSigns` `pieceSigns` |
| numbers a kind of work before the ninth | `actions/nine-kinds` | `legendSigns` `pieceSigns` |
| numbers a kind of work before the ninth | `actions/own-signs-that-cannot-be-used` | `legendSigns` |
| numbers a kind of work before the ninth | `actions/two-entries-of-one-kind` | `legendSigns` |
| numbers a kind of work before the ninth | `actions/the-legend-takes-the-order-of-the-kinds` | `legendSigns` |
| gives the ninth kind a pattern again | `actions/nine-kinds` | `legendSigns` `pieceSigns` `kindsApart` |
| gives every waiting kind the same sign | `actions/work-and-waiting` | `legendSigns` `pieceSigns` |
| gives every waiting kind the same sign | `actions/two-kinds-of-waiting` | `legendSigns` `pieceSigns` `kindsApart` |
| gives every waiting kind the same sign | `actions/own-signs-that-cannot-be-used` | `legendSigns` `kindsApart` |
| gives every waiting kind the same sign | `actions/a-long-wait-beside-minutes-at-360` | `pieceSigns` |
| leaves out own signs | `actions/an-own-sign-on-work-and-on-waiting` | `legendSigns` `pieceSigns` |
| takes own signs on work only | `actions/an-own-sign-on-work-and-on-waiting` | `legendSigns` `pieceSigns` |
| uses an own sign of any length | `actions/own-signs-that-cannot-be-used` | `legendSigns` |
| uses one own sign for two kinds | `actions/own-signs-that-cannot-be-used` | `legendSigns` `kindsApart` |
| says nothing of actions | `open/a-step-without-a-key-stays-open-at-new-actions` | `actionsSaid` |
| says nothing of actions | `open/a-step-without-a-key-stays-open-at-new-actions-alone` | `actionsSaid` |
| says nothing of actions | `open/a-step-without-a-key-stays-open-at-new-kinds-alone` | `actionsSaid` |
| says nothing of actions | `actions/work-and-waiting` | `actionsSaid` |
| says nothing of actions | `actions/a-kind-without-a-label` | `actionsSaid` |
| says nothing of actions | `actions/a-kind-label-hidden-by-reason` | `actionsSaid` |
| says nothing of actions | `actions/a-kind-label-with-hidden-true` | `actionsSaid` |
| says nothing of actions | `actions/actions-without-kinds` | `actionsSaid` |
| says nothing of actions | `actions/markup-stays-text` | `text` |
| says nothing of actions | `actions/each-source` | `actionsSaid` |
| says nothing of actions | `actions/an-unknown-source-word` | `actionsSaid` |
| says nothing of actions | `actions/a-time-that-cannot-be-read` | `actionsSaid` |
| says nothing of actions | `actions/no-time-on-work-and-on-waiting` | `actionsSaid` |
| says nothing of actions | `actions/words-in-place-of-the-length` | `actionsSaid` |
| says nothing of actions | `actions/words-without-a-time-make-a-sum-at-least` | `actionsSaid` |
| says nothing of actions | `actions/a-time-of-nothing` | `actionsSaid` |
| says nothing of actions | `actions/an-entry-that-is-not-a-list` | `actionsSaid` |
| says nothing of actions | `actions/two-of-one-kind-in-one-step` | `actionsSaid` |
| says nothing of actions | `actions/no-actions-says-nothing` | `before` |
| says nothing of actions | `actions/sums-of-inner-steps-at-two-depths` | `before` `actionsSaid` `innerSumsSaid` |
| says nothing of actions | `actions/own-actions-win-over-inner-ones` | `actionsSaid` |
| says nothing of actions | `actions/closed-says-sums-and-open-one-by-one` | `before` `actionsSaid` |
| says nothing of actions | `actions/a-button-from-two-actions` | `actionsSaid` |
| says nothing of actions | `actions/work-stays-apart` | `actionsSaid` |
| says nothing of actions | `actions/a-hidden-name-keeps-its-actions` | `actionsSaid` |
| draws no bar of actions | `actions/work-and-waiting` | `actionPieces` `legendKinds` `legendSigns` `legendOutlined` `pieceSigns` `legendGroups` `saysHowMuch` |
| draws no bar of actions | `actions/two-kinds-of-waiting` | `legendSigns` `legendOutlined` `pieceSigns` |
| draws no bar of actions | `actions/nine-kinds` | `legendKinds` `legendSigns` `pieceSigns` |
| draws no bar of actions | `actions/an-own-sign-on-work-and-on-waiting` | `legendSigns` `legendOutlined` `pieceSigns` |
| draws no bar of actions | `actions/own-signs-that-cannot-be-used` | `legendSigns` |
| draws no bar of actions | `actions/two-entries-of-one-kind` | `legendKinds` `legendSigns` |
| draws no bar of actions | `actions/a-kind-without-a-label` | `legendKinds` `actionPieces` |
| draws no bar of actions | `actions/a-kind-label-hidden-by-reason` | `legendKinds` `actionPieces` |
| draws no bar of actions | `actions/a-kind-label-with-hidden-true` | `legendKinds` `actionPieces` |
| draws no bar of actions | `actions/the-legend-takes-the-order-of-the-kinds` | `legendKinds` `legendSigns` |
| draws no bar of actions | `actions/a-time-that-cannot-be-read` | `actionPieces` |
| draws no bar of actions | `actions/no-time-on-work-and-on-waiting` | `actionPieces` `saysUnknownLength` `unknownLook` |
| draws no bar of actions | `actions/words-in-place-of-the-length` | `actionPieces` |
| draws no bar of actions | `actions/words-without-a-time-make-a-sum-at-least` | `actionPieces` |
| draws no bar of actions | `actions/a-time-of-nothing` | `actionPieces` `legendKinds` |
| draws no bar of actions | `actions/an-entry-that-is-not-a-list` | `actionPieces` |
| draws no bar of actions | `actions/two-of-one-kind-in-one-step` | `actionPieces` |
| draws no bar of actions | `actions/no-actions-says-nothing` | `before` |
| draws no bar of actions | `actions/one-measure-and-opening-moves-nothing` | `before` `actionPieces` |
| draws no bar of actions | `actions/a-long-wait-beside-minutes-at-360` | `pieceSigns` `actionPieces` |
| draws no bar of actions | `actions/unknown-pieces-are-alike` | `actionPieces` `unknownLook` `saysUnknownLength` |
| draws no bar of actions | `actions/a-window-that-cannot-be-used-keeps-the-actions` | `before` `actionPieces` `legendKinds` |
| draws no bar of actions | `actions/sums-of-inner-steps-at-two-depths` | `actionPieces` |
| draws no bar of actions | `actions/own-actions-win-over-inner-ones` | `actionPieces` `legendKinds` |
| draws no bar of actions | `actions/a-hidden-name-keeps-its-actions` | `actionPieces` |
| draws no bar of actions | `actions/a-left-out-step-does-not-count` | `actionPieces` `legendKinds` |
| draws no bar of actions | `actions/more-pieces-than-the-track-has-room-for` | `pieceCounts` |
| says an action without a time as zero | `actions/actions-without-kinds` | `actionsSaid` |
| says an action without a time as zero | `actions/no-time-on-work-and-on-waiting` | `actionsSaid` `actionPieces` `saysUnknownLength` `unknownLook` |
| says an action without a time as zero | `actions/words-in-place-of-the-length` | `actionPieces` |
| says an action without a time as zero | `actions/words-without-a-time-make-a-sum-at-least` | `actionsSaid` `actionPieces` |
| says an action without a time as zero | `actions/unknown-pieces-are-alike` | `actionPieces` `unknownLook` `saysUnknownLength` |
| says an action without a time as zero | `actions/sums-of-inner-steps-at-two-depths` | `before` `actionsSaid` `actionPieces` |
| says an action without a time as zero | `actions/closed-says-sums-and-open-one-by-one` | `before` `actionsSaid` |
| shows an unreadable action time as not known | `actions/a-time-that-cannot-be-read` | `actionsSaid` |
| says unknown beside the words of the page | `actions/words-in-place-of-the-length` | `actionsSaid` |
| writes the length beside the words of the page | `actions/words-in-place-of-the-length` | `actionsSaid` |
| leaves the words of the page out of actions | `actions/markup-stays-text` | `text` |
| leaves the words of the page out of actions | `actions/words-in-place-of-the-length` | `actionsSaid` |
| leaves out where an action time comes from | `actions/each-source` | `actionsSaid` |
| leaves out where an action time comes from | `actions/closed-says-sums-and-open-one-by-one` | `before` `actionsSaid` |
| shows an unknown source of an action | `actions/an-unknown-source-word` | `actionsSaid` |
| draws a piece for no time | `actions/a-time-of-nothing` | `actionPieces` `legendKinds` |
| leaves an action of no time out of the words | `actions/a-time-of-nothing` | `actionsSaid` |
| reads an action that is not in a list | `actions/an-entry-that-is-not-a-list` | `actionsSaid` `actionPieces` |
| says nothing of actions that are not a list | `actions/an-entry-that-is-not-a-list` | `warned` |
| draws one piece per action | `actions/two-of-one-kind-in-one-step` | `actionPieces` |
| draws one piece per action | `actions/sums-of-inner-steps-at-two-depths` | `actionPieces` |
| draws one piece per action | `actions/own-actions-win-over-inner-ones` | `actionPieces` |
| says sums in an open step | `actions/a-kind-without-a-label` | `actionsSaid` |
| says sums in an open step | `actions/a-kind-label-hidden-by-reason` | `actionsSaid` |
| says sums in an open step | `actions/a-kind-label-with-hidden-true` | `actionsSaid` |
| says sums in an open step | `actions/actions-without-kinds` | `actionsSaid` |
| says sums in an open step | `actions/markup-stays-text` | `text` |
| says sums in an open step | `actions/a-time-that-cannot-be-read` | `actionsSaid` |
| says sums in an open step | `actions/words-in-place-of-the-length` | `actionsSaid` |
| says sums in an open step | `actions/two-of-one-kind-in-one-step` | `actionsSaid` |
| says sums in an open step | `actions/closed-says-sums-and-open-one-by-one` | `actionsSaid` |
| says every action in a closed step | `actions/words-without-a-time-make-a-sum-at-least` | `actionsSaid` |
| says every action in a closed step | `actions/own-actions-win-over-inner-ones` | `actionsSaid` |
| says every action in a closed step | `actions/closed-says-sums-and-open-one-by-one` | `before` |
| sorts the actions of an open step by kind | `actions/a-kind-without-a-label` | `actionsSaid` |
| sorts the actions of an open step by kind | `actions/a-kind-label-hidden-by-reason` | `actionsSaid` |
| sorts the actions of an open step by kind | `actions/a-kind-label-with-hidden-true` | `actionsSaid` |
| sorts the actions of an open step by kind | `actions/two-of-one-kind-in-one-step` | `actionsSaid` |
| sorts the actions of an open step by kind | `actions/closed-says-sums-and-open-one-by-one` | `actionsSaid` |
| draws the pieces in the order of the actions | `actions/two-of-one-kind-in-one-step` | `actionPieces` |
| measures each bar of actions by its own step | `actions/work-and-waiting` | `actionPieces` |
| measures each bar of actions by its own step | `actions/one-measure-and-opening-moves-nothing` | `before` `actionPieces` |
| measures each bar of actions by its own step | `actions/a-long-wait-beside-minutes-at-360` | `pieceSigns` `actionPieces` |
| measures each bar of actions by its own step | `actions/unknown-pieces-are-alike` | `actionPieces` |
| measures each bar of actions by its own step | `actions/sums-of-inner-steps-at-two-depths` | `actionPieces` |
| takes the measure from the seen steps only | `actions/one-measure-and-opening-moves-nothing` | `before` |
| counts left out steps in the measure | `actions/a-left-out-step-does-not-count` | `actionPieces` |
| draws a piece for every unknown action | `actions/no-time-on-work-and-on-waiting` | `actionPieces` |
| draws a piece for every unknown action | `actions/unknown-pieces-are-alike` | `actionPieces` |
| draws the unknown piece first | `actions/a-time-that-cannot-be-read` | `actionPieces` |
| draws the unknown piece first | `actions/no-time-on-work-and-on-waiting` | `actionPieces` |
| draws the unknown piece first | `actions/words-in-place-of-the-length` | `actionPieces` |
| draws the unknown piece first | `actions/words-without-a-time-make-a-sum-at-least` | `actionPieces` |
| draws the unknown piece first | `actions/unknown-pieces-are-alike` | `actionPieces` |
| draws the unknown piece first | `actions/sums-of-inner-steps-at-two-depths` | `actionPieces` |
| draws the unknown piece by the measure | `actions/unknown-pieces-are-alike` | `unknownAlike` |
| gives the unknown piece a pattern | `actions/no-time-on-work-and-on-waiting` | `unknownLook` |
| gives the unknown piece a pattern | `actions/unknown-pieces-are-alike` | `unknownLook` |
| never says that the unknown length says nothing | `actions/no-time-on-work-and-on-waiting` | `saysUnknownLength` |
| never says that the unknown length says nothing | `actions/unknown-pieces-are-alike` | `saysUnknownLength` |
| never says that the bar shows how much | `actions/work-and-waiting` | `saysHowMuch` |
| never says that the bar shows how much | `actions/no-actions-says-nothing` | `before` |
| marks days and now on the bar of actions | `actions/work-and-waiting` | `actionMarks` |
| draws the actions above the times | `actions/work-and-waiting` | `actionsBelow` |
| draws the actions as thick as the times | `actions/work-and-waiting` | `actionsThinner` |
| drops the actions when the window cannot be used | `actions/a-window-that-cannot-be-used-keeps-the-actions` | `actionPieces` `legendKinds` |
| draws a small piece too thin to see | `actions/a-long-wait-beside-minutes-at-360` | `piecesSeen` |
| lets small pieces push past the track | `actions/a-long-wait-beside-minutes-at-360` | `piecesInside` |
| lets small pieces push past the track | `actions/more-pieces-than-the-track-has-room-for` | `piecesInside` |
| reads the bar of actions aloud | `actions/work-and-waiting` | `actionBarHidden` |
| gives no sums to an outer step | `actions/sums-of-inner-steps-at-two-depths` | `before` `actionsSaid` `innerSumsSaid` `actionPieces` |
| sums only the steps directly inside | `actions/sums-of-inner-steps-at-two-depths` | `before` `actionsSaid` `actionPieces` |
| adds the inner actions to its own | `actions/one-measure-and-opening-moves-nothing` | `before` `actionPieces` |
| adds the inner actions to its own | `actions/own-actions-win-over-inner-ones` | `actionsSaid` `actionPieces` |
| counts dropped steps in the sums | `actions/sums-of-inner-steps-at-two-depths` | `before` `actionsSaid` `actionPieces` |
| leaves at least out | `actions/words-without-a-time-make-a-sum-at-least` | `actionsSaid` |
| leaves at least out | `actions/closed-says-sums-and-open-one-by-one` | `before` |
| says at least of every sum | `actions/work-and-waiting` | `actionsSaid` |
| says at least of every sum | `actions/sums-of-inner-steps-at-two-depths` | `before` `actionsSaid` |
| says at least of every sum | `actions/own-actions-win-over-inner-ones` | `actionsSaid` |
| says at least of every sum | `actions/closed-says-sums-and-open-one-by-one` | `before` |
| says at least of every sum | `actions/a-button-from-two-actions` | `actionsSaid` |
| says at least of every sum | `actions/work-stays-apart` | `actionsSaid` |
| says at least of every sum | `actions/a-hidden-name-keeps-its-actions` | `actionsSaid` |
| says the first source for a sum | `actions/closed-says-sums-and-open-one-by-one` | `before` |
| never says that the times are sums | `actions/sums-of-inner-steps-at-two-depths` | `before` `innerSumsSaid` |
| calls its own actions sums of inner steps | `actions/own-actions-win-over-inner-ones` | `innerSumsSaid` |
| gives no button for actions | `actions/work-and-waiting` | `buttonStates` |
| gives no button for actions | `actions/actions-without-kinds` | `buttonStates` |
| gives no button for actions | `actions/words-without-a-time-make-a-sum-at-least` | `actionsSaid` |
| gives no button for actions | `actions/closed-says-sums-and-open-one-by-one` | `before` `events` |
| gives no button for actions | `actions/a-button-from-two-actions` | `buttonStates` `buttonNames` |
| gives a button for one action | `actions/work-and-waiting` | `buttonStates` |
| gives a button for one action | `actions/a-button-from-two-actions` | `buttonStates` `buttonNames` |
| works out the work from the actions | `actions/work-stays-apart` | `workSaid` |
| warns when work and actions differ | `actions/work-stays-apart` | `warned` |
| leaves out the actions of a hidden name | `actions/a-hidden-name-keeps-its-actions` | `actionsSaid` `actionPieces` |
| trusts a link object with a script address | `reading/a-link-object-with-a-script-address` | `linkTargets` `tabStops` `refusedSaid` |
| trusts a link object with a user name | `reading/a-link-object-with-a-user-name` | `linkTargets` `tabStops` `originsShown` `refusedSaid` |
| trusts a link object with a password alone | `reading/a-link-object-with-a-password-alone` | `linkTargets` `tabStops` `originsShown` `refusedSaid` |
| keeps a piece two pixels wide with no room for it | `actions/more-pieces-than-the-track-has-room-for` | `piecesInside` |
| drops the pieces that find no room | `actions/more-pieces-than-the-track-has-room-for` | `pieceCounts` |
| lists a step without a key as open by its place | `open/a-step-without-a-key` | `before` |
| lists a step without a key as open by its place | `open/a-step-without-a-key-closes-at-new-lists` | `before` |
| lists a step without a key as open by its place | `open/a-step-without-a-key-stays-open-at-new-actions` | `before` `openedRead` |
| lists a step without a key as open by its place | `open/a-step-without-a-key-stays-open-at-new-actions-alone` | `before` `openedRead` |
| lists a step without a key as open by its place | `open/a-step-without-a-key-stays-open-at-new-kinds-alone` | `before` `openedRead` |
| widens the track to give every piece two pixels | `actions/more-pieces-than-the-track-has-room-for` | `sideways` `tracksInBox` |
| widens the track and cuts off what leaves the part | `actions/more-pieces-than-the-track-has-room-for` | `tracksInBox` |
| takes a key of zero for no key | `open/a-step-keyed-zero` | `before` `openedRead` `events` `doneSaid` `buttonStates` |

The case names are short for `record-plan/<name>`.

## Not graded

Whether the words mean the right thing: a person reads them. Each rule below says what else has no case, and why. Three
things a driver can't ask for in the same way everywhere are checked by hand, each on the build of
`signs/each-kind-differs-without-colour`:

| Check | Setup | Steps | What is measured |
|---|---|---|---|
| forced colours | the system forces colours | look at the tracks | work, waiting, room, planned, real and dropped still differ; names, words and marks are still seen. Then on the builds of `actions/work-and-waiting` and `actions/no-time-on-work-and-on-waiting`: the kinds still differ by pattern, number, own sign or outline, and the piece of unknown time by its sign |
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
| PL-1 | `text/names-planned-times-and-zone`, `text/without-a-label-the-steps-are-still-read`, `text/a-second-text-stands-at-its-step`, `text/a-hidden-caption-still-names-the-plan`, `text/more-names-than-times`, `text/more-planned-starts-than-names`, `text/more-planned-ends-than-names`, `text/more-real-starts-than-names`, `text/more-real-ends-than-names`, `text/more-texts-than-steps` | |
| PL-2 | `scale/*`, `inside/scale-opening-moves-no-bar`, `inside/scale-an-inner-time-stretches-the-window`, `inside/scale-an-outer-step-outside-the-window-stays`, `inside/scale-left-out-inner-steps-are-counted-once`, `inside/scale-the-last-planned-end-is-an-inner-one`, `open/the-scale-stays-in-sight`, `open/the-scale-goes-with-the-plan`, `open/tab-back-up-with-nothing-covered` | the short window from one moment, whose length is open; hour marks, which a part chooses; a `to` that cannot be read |
| PL-3 | `work/*`, `inside/estimate-alone`, `text/the-smallest-plan-says-nothing-more`, `signs/each-kind-differs-without-colour` | a bar just under or over 12 pixels, which depends on the width of the track |
| PL-4 | `needs/*`, `inside/a-need-of-a-step-in-a-closed-step`, `inside/a-step-that-needs-the-step-it-stands-in`, `inside/an-outer-step-that-needs-its-inner-one` | an entry of `needs` that is not a list |
| PL-5 | `now/*` | a mark exactly at a bound of the window |
| PL-6 | `real/*` | a real end before its real start; a real start after now; `dropped` with a value that is not true or false |
| PL-7 | `latest/*`, `inside/scale-the-last-planned-end-is-an-inner-one`, `inside/the-steps-in-a-dropped-step-are-dropped` | the sign of an `earliest` mark; rounding where the part writes to the minute |
| PL-8 | `reading/*`, `open/tab-reaches-links-and-buttons-in-order`, `redraw/*`, `signs/a-tone-is-a-sign-at-the-name`, `signs/an-unknown-tone-word` | that nothing is found only by pointing: there is no list of what to point at; of link objects, one of the kind record, a resolved one without an address, a refused one without a reason and one of an unknown kind or state |
| PL-9 | `narrow/*`, `inside/narrow-three-levels-at-320`, `work/a-narrow-bar-is-whole-and-the-words-tell-both`, `actions/more-pieces-than-the-track-has-room-for` | a bar at the very end of the window that is under 2 pixels |
| PL-10 | `inside/estimate-alone`, `inside/estimate-neither-time-nor-hours`, `inside/scale-an-outer-step-outside-the-window-stays`, `inside/scale-left-out-inner-steps-are-counted-once`, `real/not-planned`, `real/a-missing-planned-end`, `real/no-time-at-all`, `text/steps-outside-the-window-are-counted`, `text/the-counts-of-the-host-are-added`, `text/an-empty-plan-says-so-and-keeps-the-counts` | the part's own words without `empty` |
| PL-11 | `inside/one-level`, `inside/three-levels`, `inside/an-inner-step-before-its-outer-one`, `inside/siblings-keep-the-given-order`, `inside/a-parent-that-is-not-in-the-list`, `inside/a-parent-key-that-two-steps-have`, `inside/a-step-that-is-its-own-parent`, `inside/a-circle-of-two-parents`, `inside/parents-without-keys`, `inside/the-steps-in-a-dropped-step-are-dropped` | a circle of more than two parents |
| PL-12 | `open/*`, `inside/an-outer-step-with-a-hidden-name`, `inside/an-outer-step-with-hidden-true` | a press with a pointer; the name's words around the step's name |
| PL-13 | `open/what-done-means-and-the-risks`, `open/markup-in-both-texts-stays-text`, `open/a-step-without-a-key` | the part's own headings, which a person reads |
| PL-14 | `inside/done-counts-the-steps-directly-inside`, `inside/none-done`, `inside/all-done`, `inside/a-step-running-past-its-end-needs-a-look`, `inside/an-end-after-the-outer-end-needs-a-look`, `inside/a-warning-or-an-error-needs-a-look`, `inside/a-look-from-two-levels-down`, `inside/a-step-with-two-reasons-is-counted-once`, `inside/a-finished-plan-asks-for-no-look` | the exact words |
| PL-15 | `actions/work-and-waiting`, `actions/two-kinds-of-waiting`, `actions/nine-kinds`, `actions/an-own-sign-on-work-and-on-waiting`, `actions/own-signs-that-cannot-be-used`, `actions/two-entries-of-one-kind`, `actions/a-kind-without-a-label`, `actions/a-kind-label-hidden-by-reason`, `actions/a-kind-label-with-hidden-true`, `actions/the-legend-takes-the-order-of-the-kinds`, `actions/own-actions-win-over-inner-ones`, `actions/markup-stays-text` | which of the colours a kind has, and that they start again above six; an own sign that is empty, blank, or the number of another kind (the Color Key's suite holds these) |
| PL-16 | `actions/each-source`, `actions/an-unknown-source-word`, `actions/a-time-that-cannot-be-read`, `actions/no-time-on-work-and-on-waiting`, `actions/words-in-place-of-the-length`, `actions/words-without-a-time-make-a-sum-at-least`, `actions/a-time-of-nothing`, `actions/an-entry-that-is-not-a-list`, `actions/actions-without-kinds`, `actions/no-actions-says-nothing`, `actions/work-stays-apart`, `actions/a-hidden-name-keeps-its-actions`, `actions/a-button-from-two-actions` | an entry of the list that is not a record |
| PL-17 | `actions/two-of-one-kind-in-one-step`, `actions/one-measure-and-opening-moves-nothing`, `actions/a-long-wait-beside-minutes-at-360`, `actions/unknown-pieces-are-alike`, `actions/a-window-that-cannot-be-used-keeps-the-actions`, `actions/sums-of-inner-steps-at-two-depths`, `actions/own-actions-win-over-inner-ones`, `actions/closed-says-sums-and-open-one-by-one`, `actions/a-left-out-step-does-not-count`, `actions/more-pieces-than-the-track-has-room-for` | a plan in which no time is known at all; how wide each piece is where the track has no room for 2 pixels each |
| RV-1 | `reading/a-hidden-name`, `reading/an-entry-with-hidden-true`, `needs/a-step-with-a-hidden-name` | a list of entries, which the lanes' suite holds |
| RV-2 | `reading/a-hidden-name` | |
| RV-3 | `real/a-real-time-that-cannot-be-read`, `now/a-value-that-cannot-be-read`, `latest/a-value-that-cannot-be-read` | a name or text of the wrong kind |
| RV-5 | `signs/a-tone-is-a-sign-at-the-name`, `signs/an-unknown-tone-word` | |
| RV-6 | `reading/only-links-take-the-tab-key`, `reading/refused-addresses`, `reading/link-objects`, `reading/a-link-object-with-a-script-address`, `reading/a-link-object-with-a-user-name`, `reading/a-link-object-with-a-password-alone` | a link object of kind `record` |
| RV-7 | `reading/only-links-take-the-tab-key`, `reading/link-objects` | the warning that a link object can carry; the origin of an object that leads to the page itself |
| RV-8 | `reading/refused-addresses`, `reading/link-objects`, `reading/a-link-object-with-a-script-address`, `reading/a-link-object-with-a-user-name`, `reading/a-link-object-with-a-password-alone` | |
| RV-10 | `text/host-text-is-never-markup` | the `empty` text as markup |
| RV-12 | `scale/a-zone-not-given-is-the-readers`, `scale/an-unknown-zone-name` | |
| RV-13 | `text/names-planned-times-and-zone` | |
| RV-16 | `redraw/*`, `open/a-step-keyed-zero`, `open/lists-set-anew-keep-it-open`, `open/the-focus-inside-stays-with-its-step` | steps found by link and name without keys; the scroll place; an attribute that changes the window |
| RV-4, RV-9, RV-11, RV-14, RV-15, RV-17, RV-18 | | the plan takes no partial count, duration word, form word or element of the page; a search has no records piece to work on; the form of numbers and dates in a language is not asked |
| RS-1 | `reading/names-for-styling` | the names of a part that the case does not draw |
| RS-2 | `reading/names-for-styling`, `signs/an-unknown-tone-word` | |
| RS-3, RS-4 | | asked of the page that styles the part |
