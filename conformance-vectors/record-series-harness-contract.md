# Record Series, small form: how to grade an implementation

Suite: `record-series.vectors.ts`. The words come from the Record Series page. A case asks only for what a reader or
a page can observe. It never asks for class names or a markup shape.

## Steps

- `render`: build one part with `attributes` (attribute name to text) and `properties` (the lists), all set before the
  element is connected, and wait until it is drawn. The page's language is `en`. Give it a box 300 CSS pixels wide
  and no styles of your own. The day of every case is 2 March 2026, unless its times say another one; run it on any
  later day. Where `render` has `readerZone`, the reader's time zone is that one (on the web the time zone of the
  browser); a driver that cannot set it reports the case as incomplete, naming `readerZone`. Where `render` has no
  `readerZone`, set the reader's time zone to UTC: a right part passes in any zone, but the exact failures of the
  faulty samples below are given for UTC. A value written NaN or
  Infinity in a case is that JavaScript number, also when the cases are passed on as JSON, which cannot hold it. Give
  each build its own copy of the lists.
- `set`: set the lists of `properties` anew, with the part in place, and wait until it is drawn again.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`. Prove the driver first: for each key, one sample that breaks that key MUST fail. A "reading" is
named by its place in the lists, counted from zero. `strokes`, `between`, `strokeStarts`, `strokeEnds`, `lowOverHigh`, `limitDrawn`
and `limitDiffers` may be read from a picture of the part.

| Key | The driver returns |
|---|---|
| `images` | how many images assistive technology finds in the part |
| `otherMarks` | how many things are drawn that are not the line, a mark on a reading or the line of the limit with what stands on it, such as a tick, an axis, a grid or a key, with or without text |
| `newestSaid` | whether the name says that the newest reading has no value (also "hidden" or "not known") or cannot be read |
| `newestSaidUnreadable` | whether the name says that the newest reading cannot be read, and does not say that it has no value. Words such as "not readable" or "no readable value" say that it cannot be read |
| `nowhere` | the expected texts found nowhere in the part: not in its name, its words, or a label, title or `data-` name of what it draws |
| `across` | for each reading drawn, in time order, its place across the period, from 0 at the start to 1 at the end, where the same length of time takes the same room, also when a clock changes; a value within 0.05 of the expected one is returned as that one |
| `limitOverHigh` | the height of the line of the limit above the bottom of the drawing, divided by that of the highest reading; a value within 0.15 of the expected one is returned as that one |
| `highInUpperHalf` | whether the highest reading stands in the upper half of the drawing |
| `highUnderLow` | the distance of the highest reading below the top of the drawing, divided by that of the lowest; a value within 0.15 of the expected one is returned as that one |
| `noRole` | the expected role when no element of the part has it, else `null` |
| `nameHas` | the expected texts that the name of the image contains |
| `nameLacks` | the expected texts that the name of the image does not contain |
| `nameTimes` | the expected times that the name writes, as a clock and a calendar show them in the zone of the case: that of the attribute `zone`, or without one `readerZone`; with their date, in any usual form (`2 March 2026, 10:00`, `3/2/26, 10:00 AM`) |
| `text` | the expected texts that the visible text of the part contains |
| `leftOutCount` | the number of readings that the visible words say are left out, written as a digit or as a word; `0` when they say none |
| `missingCount` | the number of readings that the visible words say have no value, for any reason; `0` when they say none |
| `reasonsSaid` | the reasons that the visible words give for them, each `hidden`, `unknown` or `none` (no value) |
| `visibleWords` | whether the part shows any words |
| `wordsRead` | whether assistive technology gets the words that the part shows |
| `wordsBelow` | whether those words stand below the line, within the width of the part, none cut off or over the line |
| `focusable` | whether the keyboard can reach anything in the part |
| `height` | the height of the drawing in CSS pixels; a value within 2 of the expected one is returned as that one |
| `strokes` | for each unbroken stroke, in time order, the readings it joins; a lone mark is a stroke of one reading |
| `places` | the numbers of all `data-record` in the drawing, in rising order |
| `between` | `level` when the line stays level from a reading to the next time and then jumps, else `straight` |
| `strokeStarts` | for each stroke, in time order, the time at which it starts, read from its place across the period; a time within 3% of the period of the expected one is returned as that one |
| `strokeEnds` | for each stroke, in time order, the time at which it ends, read from its place across the period; a time within 3% of the period of the expected one is returned as that one |
| `lowOverHigh` | the height of the lowest reading above the bottom of the drawing, divided by that of the highest; a value within 0.15 of the expected one is returned as that one |
| `aboveCount` | the number of readings that the visible words say stand above the top of the scale, written as a digit or as a word; `0` when they say none |
| `warned` | whether the developer gets a warning while the case runs |
| `limitDrawn` | whether a line for the limit is drawn |
| `limitDiffers` | whether that line differs from the line of the readings in pattern or width, or by a shape or a word on it, not only in colour |

**Web only:** `images`, `noRole`, `places`, `height`. A case with a key that a driver on another
platform cannot read is reported as incomplete, with the name of each such key, and never as passed.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail every key of a line in the case of that line, and MUST
pass every case for which it has no line.

| Faulty sample | Case | Keys |
|---|---|---|
| draws axis labels | `look/nothing-but-the-line` | `otherMarks` `visibleWords` |
| draws axis labels | `limit/drawn-and-named` | `otherMarks` |
| draws axis labels | `limit/empty-is-no-limit` | `visibleWords` |
| draws axis labels | `limit/blanks-only-is-no-limit` | `visibleWords` |
| adds a table of values | `look/nothing-but-the-line` | `noRole` |
| takes the focus | `look/nothing-but-the-line` | `focusable` |
| draws at the height of a full chart | `look/nothing-but-the-line` | `height` |
| hides the drawing from assistive technology | `look/nothing-but-the-line` | `images` |
| makes each reading an image of its own | `look/nothing-but-the-line` | `images` |
| draws ticks without text | `look/nothing-but-the-line` | `otherMarks` |
| draws ticks without text | `limit/drawn-and-named` | `otherMarks` |
| names both times without saying that the newest has no value | `name/newest-missing-is-said` | `newestSaid` |
| names both times without saying that the newest has no value | `name/newest-unreadable-is-said` | `newestSaid` `newestSaidUnreadable` |
| names both times without saying that the newest has no value | `name/newest-hidden-is-said` | `newestSaid` |
| calls an unreadable newest reading missing | `name/newest-unreadable-is-said` | `newestSaidUnreadable` |
| names what a hidden reading would show | `name/newest-hidden-is-said` | `nowhere` |
| names what a hidden reading would show | `gap/missing-value-breaks` | `nowhere` |
| names what a hidden reading would show | `gap/one-of-several-entries-says-hidden` | `nowhere` |
| names what a hidden reading would show | `gap/hidden-before-another-entry` | `nowhere` |
| names what a hidden reading would show | `gap/hidden-over-an-unreadable-value` | `nowhere` |
| shows a hidden value | `name/newest-hidden-is-said` | `nameHas` `nameTimes` `newestSaid` `nowhere` |
| shows a hidden value | `gap/missing-value-breaks` | `strokes` `places` `missingCount` `reasonsSaid` `nowhere` `highInUpperHalf` |
| shows a hidden value | `gap/one-of-several-entries-says-hidden` | `strokes` `missingCount` `reasonsSaid` `nowhere` |
| shows a hidden value | `gap/hidden-before-another-entry` | `strokes` `missingCount` `reasonsSaid` `nowhere` |
| shows a hidden value | `gap/hidden-over-an-unreadable-value` | `missingCount` `reasonsSaid` `leftOutCount` |
| pins the limit to the top | `limit/drawn-and-named` | `limitOverHigh` |
| scales by a hidden value | `gap/missing-value-breaks` | `highInUpperHalf` |
| calls every missing reading hidden | `gap/unknown-value-says-why` | `reasonsSaid` |
| calls every missing reading hidden | `gap/a-reason-that-is-neither-hidden-nor-unknown` | `reasonsSaid` |
| draws a reading without a time | `left-out/unreadable-time` | `strokes` |
| draws a reading without a time | `left-out/time-without-an-offset` | `strokes` |
| draws the line under its message | `input/no-start` | `strokes` |
| draws the line under its message | `input/no-end` | `strokes` |
| draws the line under its message | `input/unreadable-end` | `strokes` |
| draws the line under its message | `input/start-after-end` | `strokes` |
| draws the line under its message | `input/unreadable-silence` | `strokes` |
| draws the line under its message | `input/silence-of-zero` | `strokes` |
| draws the line under its message | `input/endless-silence` | `strokes` |
| draws the line under its message | `input/unreadable-until` | `strokes` |
| draws the line under its message | `input/unreadable-start` | `strokes` |
| draws the line under its message | `input/unreadable-until-without-steps` | `strokes` |
| draws the line under its message | `input/silence-below-zero` | `strokes` |
| draws the line under its message | `input/start-without-an-offset` | `strokes` |
| draws the line under its message | `input/end-without-an-offset` | `strokes` |
| draws the line under its message | `input/until-without-an-offset` | `strokes` |
| draws the line under its message | `series/more-than-one-draws-no-line` | `strokes` |
| never draws again | `redraw/a-new-list-draws-again` | `strokes` `nameHas` |
| spaces the readings evenly | `look/nothing-but-the-line` | `across` |
| spaces the readings evenly | `name/in-the-readers-zone` | `across` |
| spaces the readings evenly | `left-out/times-with-other-offsets` | `across` |
| takes every entry of series for another series | `series/one-name-draws-the-line` | `strokes` |
| takes a number that is not finite as a reading | `gap/a-number-that-is-not-finite-breaks` | `strokes` `leftOutCount` |
| takes an endless silence as given | `input/endless-silence` | `noRole` `strokes` `visibleWords` |
| leaves zero out when all readings are below it | `scale/all-below-zero-takes-in-zero` | `highUnderLow` |
| marks no places | `look/nothing-but-the-line` | `places` |
| marks no places | `gap/missing-value-breaks` | `places` |
| draws steps that were not asked for | `look/nothing-but-the-line` | `between` |
| breaks the line although no silence was given | `look/nothing-but-the-line` | `strokes` |
| breaks the line although no silence was given | `redraw/a-new-list-draws-again` | `strokes` |
| breaks the line although no silence was given | `name/latest-by-time-not-by-place` | `strokes` |
| breaks the line although no silence was given | `limit/unreadable-is-said` | `strokes` |
| breaks the line although no silence was given | `scale/a-domain-max-that-cannot-be-read-is-not-used` | `strokes` |
| breaks the line although no silence was given | `scale/from-lowest-all-equal` | `strokes` |
| breaks the line although no silence was given | `gap/no-silence-given-joins` | `strokes` |
| breaks the line although no silence was given | `steps/level-then-jump` | `strokes` `strokeEnds` |
| breaks the line although no silence was given | `steps/held-until` | `strokeEnds` |
| breaks the line although no silence was given | `steps/until-past-the-end-is-cut` | `strokeEnds` |
| breaks the line although no silence was given | `steps/early-until-adds-nothing` | `strokeEnds` |
| breaks the line although no silence was given | `steps/held-up-to-a-missing-reading` | `strokes` `strokeEnds` |
| breaks the line although no silence was given | `steps/without-silence-held-to-the-next-reading` | `strokes` `strokeEnds` |
| breaks the line although no silence was given | `left-out/outside-the-period` | `strokes` |
| breaks the line although no silence was given | `left-out/unreadable-time` | `strokes` |
| breaks the line although no silence was given | `left-out/after-the-period` | `strokes` |
| breaks the line although no silence was given | `left-out/a-reading-at-the-end` | `strokes` |
| breaks the line although no silence was given | `left-out/time-without-an-offset` | `strokes` |
| breaks the line although no silence was given | `steps/a-reading-before-the-start-is-not-carried-in` | `strokes` `strokeStarts` |
| breaks the line although no silence was given | `series/one-name-draws-the-line` | `strokes` |
| breaks the line although no silence was given | `left-out/times-with-other-offsets` | `strokes` |
| names no value | `redraw/a-new-list-draws-again` | `nameHas` |
| names no value | `name/latest-value-and-time` | `nameHas` |
| names no value | `name/latest-by-time-not-by-place` | `nameHas` |
| names no value | `name/newest-missing-is-said` | `nameHas` |
| names no value | `name/newest-unreadable-is-said` | `nameHas` |
| names no value | `name/newest-hidden-is-said` | `nameHas` |
| names no value | `name/host-wording` | `nameHas` |
| names no value | `name/in-the-readers-zone` | `nameHas` |
| names no value | `name/in-the-readers-zone-from-another-offset` | `nameHas` |
| names no value | `name/in-the-zone-of-the-part` | `nameHas` |
| names no value | `left-out/after-the-period` | `nameHas` |
| names no value | `left-out/a-reading-at-the-end` | `nameHas` |
| names no value | `left-out/time-without-an-offset` | `nameHas` |
| names no value | `left-out/times-with-other-offsets` | `nameHas` |
| takes the last readable reading as the newest | `name/newest-unreadable-is-said` | `nameTimes` `newestSaid` `newestSaidUnreadable` |
| names no time | `name/latest-value-and-time` | `nameTimes` |
| names no time | `name/latest-by-time-not-by-place` | `nameTimes` |
| names no time | `name/newest-missing-is-said` | `nameTimes` `newestSaid` |
| names no time | `name/newest-unreadable-is-said` | `nameTimes` `newestSaid` `newestSaidUnreadable` |
| names no time | `name/newest-hidden-is-said` | `nameTimes` `newestSaid` |
| names no time | `name/in-the-readers-zone` | `nameTimes` |
| names no time | `name/in-the-readers-zone-from-another-offset` | `nameTimes` |
| names no time | `name/in-the-zone-of-the-part` | `nameTimes` |
| names no time | `left-out/after-the-period` | `nameTimes` |
| names no time | `left-out/a-reading-at-the-end` | `nameTimes` |
| names no time | `left-out/time-without-an-offset` | `nameTimes` |
| names no time | `left-out/times-with-other-offsets` | `nameTimes` |
| names a time without its date | `name/latest-value-and-time` | `nameTimes` |
| names a time without its date | `name/latest-by-time-not-by-place` | `nameTimes` |
| names a time without its date | `name/newest-missing-is-said` | `nameTimes` |
| names a time without its date | `name/newest-unreadable-is-said` | `nameTimes` |
| names a time without its date | `name/newest-hidden-is-said` | `nameTimes` |
| names a time without its date | `name/in-the-readers-zone` | `nameTimes` |
| names a time without its date | `name/in-the-readers-zone-from-another-offset` | `nameTimes` |
| names a time without its date | `name/in-the-zone-of-the-part` | `nameTimes` |
| names a time without its date | `left-out/after-the-period` | `nameTimes` |
| names a time without its date | `left-out/a-reading-at-the-end` | `nameTimes` |
| names a time without its date | `left-out/time-without-an-offset` | `nameTimes` |
| names a time without its date | `left-out/times-with-other-offsets` | `nameTimes` |
| names every value | `name/latest-value-and-time` | `nameLacks` |
| names every value | `name/latest-by-time-not-by-place` | `nameLacks` |
| leaves out the last value when the newest is missing | `name/newest-missing-is-said` | `nameHas` |
| leaves out the last value when the newest is missing | `name/newest-unreadable-is-said` | `nameHas` |
| leaves out the last value when the newest is missing | `name/newest-hidden-is-said` | `nameHas` |
| takes the last in the list as the latest | `name/latest-by-time-not-by-place` | `nameHas` `nameTimes` `nameLacks` |
| joins in list order | `name/latest-by-time-not-by-place` | `strokes` |
| gives an older value as the latest | `name/newest-missing-is-said` | `nameTimes` `newestSaid` |
| gives an older value as the latest | `name/newest-unreadable-is-said` | `nameTimes` `newestSaid` `newestSaidUnreadable` |
| gives an older value as the latest | `name/newest-hidden-is-said` | `nameTimes` `newestSaid` |
| writes its own number over the host's wording | `name/host-wording` | `nameHas` `nameLacks` |
| leaves the limit out of the name | `limit/drawn-and-named` | `nameHas` |
| names a limit that is not drawn | `limit/above-three-times-is-said` | `nameLacks` |
| names a limit that is not drawn | `limit/above-a-domain-max-is-said` | `nameLacks` |
| names a limit that is not drawn | `limit/below-the-start-under-a-domain-max-is-said` | `nameLacks` |
| hides its words from assistive technology | `limit/above-three-times-is-said` | `wordsRead` |
| hides its words from assistive technology | `scale/above-a-domain-max-is-drawn-at-the-edge-and-said` | `wordsRead` |
| hides its words from assistive technology | `scale/a-domain-max-below-zero-leaves-zero-out` | `wordsRead` |
| hides its words from assistive technology | `scale/from-lowest-and-said` | `wordsRead` |
| hides its words from assistive technology | `gap/long-silence-breaks` | `wordsRead` |
| writes its words over the line | `gap/long-silence-breaks` | `wordsBelow` |
| takes a silence of zero as none | `input/silence-of-zero` | `noRole` `strokes` `visibleWords` |
| never draws the limit | `limit/drawn-and-named` | `nameHas` `limitDrawn` `limitDiffers` `limitOverHigh` |
| never draws the limit | `limit/three-times-is-drawn` | `limitDrawn` `limitDiffers` |
| never draws the limit | `limit/negative-values-three-times-from-zero` | `limitDrawn` |
| never draws the limit | `limit/far-from-the-readings-under-a-domain-max` | `limitDrawn` |
| measures three times from the highest value | `limit/negative-values-three-times-from-zero` | `limitDrawn` |
| always draws the limit | `limit/above-three-times-is-said` | `limitDrawn` `nameLacks` |
| always draws the limit | `limit/unreadable-is-said` | `limitDrawn` |
| always draws the limit | `limit/below-a-raised-start-is-said` | `limitDrawn` |
| always draws the limit | `limit/above-a-domain-max-is-said` | `limitDrawn` `nameLacks` |
| always draws the limit | `limit/below-the-start-under-a-domain-max-is-said` | `limitDrawn` `nameLacks` |
| drops a limit without a word | `limit/above-three-times-is-said` | `text` `wordsRead` |
| drops a limit without a word | `limit/unreadable-is-said` | `visibleWords` |
| drops a limit without a word | `limit/below-a-raised-start-is-said` | `text` |
| drops a limit without a word | `limit/above-a-domain-max-is-said` | `text` `visibleWords` |
| drops a limit without a word | `limit/below-the-start-under-a-domain-max-is-said` | `text` `visibleWords` |
| draws the limit like the readings | `limit/drawn-and-named` | `limitDiffers` |
| draws the limit like the readings | `limit/three-times-is-drawn` | `limitDiffers` |
| draws nothing when the limit cannot be read | `limit/unreadable-is-said` | `strokes` |
| starts the scale at the lowest value unasked | `limit/drawn-and-named` | `limitOverHigh` |
| starts the scale at the lowest value unasked | `limit/negative-values-three-times-from-zero` | `limitDrawn` |
| starts the scale at the lowest value unasked | `scale/from-zero` | `lowOverHigh` |
| starts the scale at the lowest value unasked | `scale/above-a-domain-max-is-drawn-at-the-edge-and-said` | `lowOverHigh` |
| starts the scale at the lowest value unasked | `scale/a-domain-max-that-cannot-be-read-is-not-used` | `lowOverHigh` |
| starts the scale at the lowest value unasked | `scale/all-below-zero-takes-in-zero` | `highUnderLow` |
| ignores from-lowest | `limit/below-a-raised-start-is-said` | `limitDrawn` `text` |
| ignores from-lowest | `scale/a-domain-max-not-above-the-start-is-not-used` | `aboveCount` `warned` |
| ignores from-lowest | `scale/from-lowest-and-said` | `lowOverHigh` `text` `visibleWords` `wordsRead` |
| ignores from-lowest | `scale/from-lowest-all-equal` | `text` |
| does not say where a raised scale starts | `scale/from-lowest-and-said` | `text` `visibleWords` `wordsRead` |
| does not say where a raised scale starts | `scale/from-lowest-all-equal` | `text` |
| draws nothing when all values are the same | `scale/from-lowest-all-equal` | `strokes` `text` |
| joins across a missing value | `gap/missing-value-breaks` | `strokes` |
| joins across a missing value | `gap/one-of-several-entries-says-hidden` | `strokes` |
| joins across a missing value | `gap/hidden-before-another-entry` | `strokes` |
| joins across a missing value | `gap/hidden-over-an-unreadable-value` | `strokes` |
| joins across a missing value | `gap/unknown-value-says-why` | `strokes` |
| joins across a missing value | `gap/a-number-that-is-not-finite-breaks` | `strokes` |
| joins across a missing value | `gap/unreadable-value-breaks` | `strokes` |
| joins across a missing value | `steps/held-up-to-a-missing-reading` | `strokes` `strokeEnds` |
| says nothing of missing readings | `gap/missing-value-breaks` | `missingCount` `reasonsSaid` |
| says nothing of missing readings | `gap/one-of-several-entries-says-hidden` | `missingCount` `reasonsSaid` |
| says nothing of missing readings | `gap/hidden-before-another-entry` | `missingCount` `reasonsSaid` |
| says nothing of missing readings | `gap/hidden-over-an-unreadable-value` | `missingCount` `reasonsSaid` |
| says nothing of missing readings | `gap/unknown-value-says-why` | `missingCount` `reasonsSaid` |
| says nothing of missing readings | `gap/a-reason-that-is-neither-hidden-nor-unknown` | `missingCount` `reasonsSaid` |
| says nothing of missing readings | `empty/every-value-missing` | `missingCount` |
| gives no reason | `gap/missing-value-breaks` | `reasonsSaid` |
| gives no reason | `gap/one-of-several-entries-says-hidden` | `reasonsSaid` |
| gives no reason | `gap/hidden-before-another-entry` | `reasonsSaid` |
| gives no reason | `gap/hidden-over-an-unreadable-value` | `reasonsSaid` |
| gives no reason | `gap/unknown-value-says-why` | `reasonsSaid` |
| gives no reason | `gap/a-reason-that-is-neither-hidden-nor-unknown` | `reasonsSaid` |
| joins across a long silence | `gap/long-silence-breaks` | `strokes` `visibleWords` `wordsRead` `wordsBelow` |
| does not say that there are times without readings | `gap/long-silence-breaks` | `visibleWords` `wordsRead` `wordsBelow` |
| does not say that there are times without readings | `steps/held-no-longer-than-the-silence` | `visibleWords` |
| does not say that there are times without readings | `steps/silence-ends-the-line-before-until` | `visibleWords` |
| slopes between steps | `steps/level-then-jump` | `between` |
| holds the last value to the end of the period | `steps/level-then-jump` | `strokeEnds` |
| holds the last value to the end of the period | `steps/held-until` | `strokeEnds` |
| holds the last value to the end of the period | `steps/early-until-adds-nothing` | `strokeEnds` |
| holds the last value to the end of the period | `steps/held-up-to-a-missing-reading` | `strokeEnds` |
| holds the last value to the end of the period | `steps/held-no-longer-than-the-silence` | `strokeEnds` |
| holds the last value to the end of the period | `steps/silence-ends-the-line-before-until` | `strokeEnds` `visibleWords` |
| holds the last value to the end of the period | `steps/without-silence-held-to-the-next-reading` | `strokeEnds` |
| ignores until | `steps/held-until` | `strokeEnds` |
| ignores until | `steps/until-past-the-end-is-cut` | `strokeEnds` |
| ignores until | `steps/silence-ends-the-line-before-until` | `strokeEnds` `visibleWords` |
| draws past the end of the period | `steps/until-past-the-end-is-cut` | `strokeEnds` |
| ends a held value at its own reading before a missing one | `steps/held-up-to-a-missing-reading` | `strokeEnds` |
| holds a value longer than the silence | `steps/held-no-longer-than-the-silence` | `strokes` `strokeEnds` `visibleWords` |
| holds a value longer than the silence | `steps/silence-ends-the-line-before-until` | `strokeEnds` `visibleWords` |
| lets until carry a value past the silence | `steps/silence-ends-the-line-before-until` | `strokeEnds` `visibleWords` |
| breaks steps although no silence was given | `steps/without-silence-held-to-the-next-reading` | `strokes` `strokeEnds` |
| leaves readings out without a word | `gap/a-number-that-is-not-finite-breaks` | `leftOutCount` |
| leaves readings out without a word | `gap/unreadable-value-breaks` | `leftOutCount` |
| leaves readings out without a word | `left-out/outside-the-period` | `leftOutCount` |
| leaves readings out without a word | `left-out/unreadable-time` | `leftOutCount` |
| leaves readings out without a word | `left-out/after-the-period` | `leftOutCount` |
| leaves readings out without a word | `left-out/time-without-an-offset` | `leftOutCount` |
| leaves readings out without a word | `steps/a-reading-before-the-start-is-not-carried-in` | `leftOutCount` |
| leaves readings out without a word | `left-out/times-with-other-offsets` | `leftOutCount` |
| draws readings outside the period | `left-out/outside-the-period` | `strokes` `leftOutCount` |
| draws readings outside the period | `left-out/after-the-period` | `strokes` `leftOutCount` `nameHas` `nameTimes` `nameLacks` |
| draws readings outside the period | `steps/a-reading-before-the-start-is-not-carried-in` | `strokes` `strokeStarts` `leftOutCount` |
| draws readings outside the period | `left-out/times-with-other-offsets` | `strokes` `across` `leftOutCount` `nameHas` `nameTimes` `nameLacks` |
| draws a line over a period it cannot read | `input/no-start` | `noRole` `strokes` `visibleWords` |
| draws a line over a period it cannot read | `input/no-end` | `noRole` `strokes` `visibleWords` |
| draws a line over a period it cannot read | `input/unreadable-end` | `noRole` `strokes` `visibleWords` |
| draws a line over a period it cannot read | `input/start-after-end` | `noRole` `strokes` `visibleWords` |
| draws a line over a period it cannot read | `input/unreadable-start` | `noRole` `strokes` `visibleWords` |
| draws a line over a period it cannot read | `input/start-without-an-offset` | `noRole` `strokes` `visibleWords` |
| draws a line over a period it cannot read | `input/end-without-an-offset` | `noRole` `strokes` `visibleWords` |
| ignores an unreadable silence or until | `input/unreadable-silence` | `noRole` `strokes` `visibleWords` |
| ignores an unreadable silence or until | `input/endless-silence` | `noRole` `strokes` `visibleWords` |
| ignores an unreadable silence or until | `input/unreadable-until` | `noRole` `strokes` `visibleWords` |
| ignores an unreadable silence or until | `input/unreadable-until-without-steps` | `noRole` `strokes` `visibleWords` |
| ignores an unreadable silence or until | `input/silence-below-zero` | `noRole` `strokes` `visibleWords` |
| ignores an unreadable silence or until | `input/until-without-an-offset` | `noRole` `strokes` `visibleWords` |
| draws an image of nothing | `empty/no-readings` | `noRole` |
| draws an image of nothing | `empty/every-value-missing` | `noRole` |
| draws an image of nothing | `empty/no-readings-and-no-words-from-the-page` | `noRole` |
| says nothing when there is nothing | `input/no-start` | `visibleWords` |
| says nothing when there is nothing | `input/no-end` | `visibleWords` |
| says nothing when there is nothing | `input/unreadable-end` | `visibleWords` |
| says nothing when there is nothing | `input/start-after-end` | `visibleWords` |
| says nothing when there is nothing | `input/unreadable-silence` | `visibleWords` |
| says nothing when there is nothing | `input/silence-of-zero` | `visibleWords` |
| says nothing when there is nothing | `input/endless-silence` | `visibleWords` |
| says nothing when there is nothing | `input/unreadable-until` | `visibleWords` |
| says nothing when there is nothing | `input/unreadable-start` | `visibleWords` |
| says nothing when there is nothing | `input/unreadable-until-without-steps` | `visibleWords` |
| says nothing when there is nothing | `input/silence-below-zero` | `visibleWords` |
| says nothing when there is nothing | `input/start-without-an-offset` | `visibleWords` |
| says nothing when there is nothing | `input/end-without-an-offset` | `visibleWords` |
| says nothing when there is nothing | `input/until-without-an-offset` | `visibleWords` |
| says nothing when there is nothing | `empty/no-readings` | `text` |
| says nothing when there is nothing | `empty/every-value-missing` | `text` |
| says nothing when there is nothing | `empty/no-readings-and-no-words-from-the-page` | `visibleWords` |
| says nothing when there is nothing | `series/more-than-one-draws-no-line` | `visibleWords` |
| draws two series as one line | `series/more-than-one-draws-no-line` | `noRole` `strokes` `visibleWords` |
| reads an empty limit as zero | `limit/empty-is-no-limit` | `limitDrawn` |
| calls an empty limit unreadable | `limit/empty-is-no-limit` | `visibleWords` |
| ignores domain-max | `scale/a-domain-max-fixes-the-top` | `highUnderLow` |
| ignores domain-max | `scale/above-a-domain-max-is-drawn-at-the-edge-and-said` | `lowOverHigh` `aboveCount` `visibleWords` `wordsRead` |
| ignores domain-max | `limit/above-a-domain-max-is-said` | `limitDrawn` `text` `nameLacks` `visibleWords` |
| ignores domain-max | `limit/far-from-the-readings-under-a-domain-max` | `limitDrawn` |
| ignores domain-max | `limit/below-the-start-under-a-domain-max-is-said` | `limitDrawn` `text` `nameLacks` `visibleWords` |
| ignores domain-max | `scale/a-domain-max-below-zero-leaves-zero-out` | `highUnderLow` `text` `visibleWords` `wordsRead` |
| ignores domain-max | `scale/a-domain-max-that-cannot-be-read-is-not-used` | `warned` |
| ignores domain-max | `scale/a-domain-max-not-above-the-start-is-not-used` | `warned` |
| measures three times also under a domain-max | `limit/far-from-the-readings-under-a-domain-max` | `limitDrawn` |
| takes in zero above a domain-max below zero | `scale/a-domain-max-below-zero-leaves-zero-out` | `highUnderLow` `text` `visibleWords` `wordsRead` |
| does not say that a domain-max below zero leaves zero out | `scale/a-domain-max-below-zero-leaves-zero-out` | `text` `visibleWords` `wordsRead` |
| draws a value above domain-max outside the drawing | `scale/above-a-domain-max-is-drawn-at-the-edge-and-said` | `lowOverHigh` `highUnderLow` |
| says nothing of values above domain-max | `scale/above-a-domain-max-is-drawn-at-the-edge-and-said` | `aboveCount` `visibleWords` `wordsRead` |
| draws a limit above domain-max | `limit/above-a-domain-max-is-said` | `limitDrawn` `text` `nameLacks` `visibleWords` |
| draws a limit below the start under a domain-max | `limit/below-the-start-under-a-domain-max-is-said` | `limitDrawn` `text` `nameLacks` `visibleWords` |
| draws nothing when domain-max cannot be read | `scale/a-domain-max-that-cannot-be-read-is-not-used` | `strokes` |
| takes a domain-max it cannot read as zero | `scale/a-domain-max-that-cannot-be-read-is-not-used` | `lowOverHigh` `aboveCount` |
| uses a domain-max that is not above the start | `scale/a-domain-max-not-above-the-start-is-not-used` | `aboveCount` `warned` |
| does not warn of a domain-max it cannot use | `scale/a-domain-max-that-cannot-be-read-is-not-used` | `warned` |
| does not warn of a domain-max it cannot use | `scale/a-domain-max-not-above-the-start-is-not-used` | `warned` |
| looks only at the first of several entries | `gap/one-of-several-entries-says-hidden` | `strokes` `missingCount` `reasonsSaid` `nowhere` |
| names a reading after the period as the latest | `left-out/after-the-period` | `nameHas` `nameTimes` `nameLacks` |
| names a reading after the period as the latest | `left-out/times-with-other-offsets` | `nameHas` `nameTimes` `nameLacks` |
| takes a time without an offset as UTC | `left-out/time-without-an-offset` | `strokes` `leftOutCount` `nameHas` `nameTimes` `nameLacks` |
| takes every offset for UTC | `left-out/times-with-other-offsets` | `strokes` `across` `leftOutCount` `nameHas` `nameTimes` `nameLacks` |
| takes every offset for UTC | `name/in-the-readers-zone` | `nameHas` `nameTimes` `strokes` `across` |
| takes a time without an offset as UTC | `input/start-without-an-offset` | `noRole` `strokes` `visibleWords` |
| takes a time without an offset as UTC | `input/end-without-an-offset` | `noRole` `strokes` `visibleWords` |
| takes a time without an offset as UTC | `input/until-without-an-offset` | `noRole` `strokes` `visibleWords` |
| carries a value from before the start into the period | `steps/a-reading-before-the-start-is-not-carried-in` | `strokeStarts` |
| says nothing unless the page gives the words | `input/no-start` | `visibleWords` |
| says nothing unless the page gives the words | `input/no-end` | `visibleWords` |
| says nothing unless the page gives the words | `input/unreadable-end` | `visibleWords` |
| says nothing unless the page gives the words | `input/start-after-end` | `visibleWords` |
| says nothing unless the page gives the words | `input/unreadable-silence` | `visibleWords` |
| says nothing unless the page gives the words | `input/silence-of-zero` | `visibleWords` |
| says nothing unless the page gives the words | `input/endless-silence` | `visibleWords` |
| says nothing unless the page gives the words | `input/unreadable-until` | `visibleWords` |
| says nothing unless the page gives the words | `input/unreadable-start` | `visibleWords` |
| says nothing unless the page gives the words | `input/unreadable-until-without-steps` | `visibleWords` |
| says nothing unless the page gives the words | `input/silence-below-zero` | `visibleWords` |
| says nothing unless the page gives the words | `input/start-without-an-offset` | `visibleWords` |
| says nothing unless the page gives the words | `input/end-without-an-offset` | `visibleWords` |
| says nothing unless the page gives the words | `input/until-without-an-offset` | `visibleWords` |
| says nothing unless the page gives the words | `empty/no-readings-and-no-words-from-the-page` | `visibleWords` |
| says nothing unless the page gives the words | `series/more-than-one-draws-no-line` | `visibleWords` |
| writes times in UTC whatever the zone | `name/in-the-readers-zone` | `nameTimes` |
| writes times in UTC whatever the zone | `name/in-the-readers-zone-from-another-offset` | `nameTimes` |
| writes times in UTC whatever the zone | `name/in-the-zone-of-the-part` | `nameTimes` |
| writes times in the reader's zone over the zone it is given | `name/in-the-zone-of-the-part` | `nameTimes` |
| writes every time with the clock offset of the start of the period | `name/in-the-readers-zone` | `nameTimes` |
| places readings by the clock of the zone | `name/in-the-readers-zone` | `across` |
| measures the silence by the clock of the zone | `name/in-the-readers-zone` | `strokes` |
| reads only a time that ends in Z | `name/in-the-readers-zone` | `nameHas` `nameTimes` `strokes` `across` |
| reads only a time that ends in Z | `left-out/times-with-other-offsets` | `strokes` `across` `leftOutCount` `nameHas` `nameTimes` |
| looks at until only where it draws steps | `input/unreadable-until-without-steps` | `noRole` `strokes` `visibleWords` |
| takes a silence below zero as none | `input/silence-below-zero` | `noRole` `strokes` `visibleWords` |
| reads a limit of blanks as zero | `limit/blanks-only-is-no-limit` | `limitDrawn` |
| calls a limit of blanks unreadable | `limit/blanks-only-is-no-limit` | `visibleWords` |
| calls a reason it does not know unknown | `gap/a-reason-that-is-neither-hidden-nor-unknown` | `reasonsSaid` |
| writes a time as the list writes it when no zone is given | `name/in-the-readers-zone-from-another-offset` | `nameTimes` |
| looks only at the last of several entries | `gap/hidden-before-another-entry` | `strokes` `missingCount` `reasonsSaid` `nowhere` |
| leaves out a reading at the end of the period | `left-out/a-reading-at-the-end` | `strokes` `leftOutCount` `nameHas` `nameTimes` |
| places readings by the clock written in their times | `name/in-the-readers-zone` | `across` |
| places readings by the clock written in their times | `left-out/times-with-other-offsets` | `across` |
| takes a hidden value that cannot be read for an unreadable one | `gap/hidden-over-an-unreadable-value` | `missingCount` `reasonsSaid` `leftOutCount` `nowhere` |

## Not graded

A passing run says nothing about what the table below marks as not graded. A case checks only the counts, numbers
and places that it names; a person reads the words.

## Rules and cases

Case names stand after `record-series/`.

| Rule | What it asks | Cases, or why it is not graded |
|---|---|---|
| SS-1 | readings are placed and joined by their times, not their places | `small/name/latest-by-time-not-by-place` `small/look/nothing-but-the-line` |
| SS-1 | `label` and `unit` are in the name; a host wording is used | `small/name/latest-value-and-time` `small/name/host-wording` |
| SS-1 | an empty text is missing; what is no finite number, or a time that cannot be read, is not drawn | `small/gap/unknown-value-says-why` `small/gap/a-number-that-is-not-finite-breaks` `small/gap/unreadable-value-breaks` `small/left-out/unreadable-time` |
| SS-1 | a new list draws the line again | `small/redraw/a-new-list-draws-again` |
| SS-1, SS-3, SS-9 | times are compared as instants, whatever their offset | `small/left-out/times-with-other-offsets` |
| SS-1 | a reading’s time without an offset cannot be read | `small/left-out/time-without-an-offset` |
| SS-1 | `from`, `to` or `until` without an offset cannot be read | `small/input/start-without-an-offset` `small/input/end-without-an-offset` `small/input/until-without-an-offset` |
| SS-1 | times are written in the zone given, else the reader’s; readings are placed and joined by their instants, also where the clock changes (RV-12) | `small/name/in-the-readers-zone` `small/name/in-the-readers-zone-from-another-offset` `small/name/in-the-zone-of-the-part` |
| SS-1 | an entry that says hidden wins, wherever it stands among the entries (RV-1) | `small/gap/one-of-several-entries-says-hidden` `small/gap/hidden-before-another-entry` `small/gap/hidden-over-an-unreadable-value` |
| SS-1, SS-3, SS-9 | a reading at `to` is in the period: drawn, not counted, and the latest | `small/left-out/a-reading-at-the-end` |
| SS-1 | a wording of the wrong kind, a zone name that isn’t known (RV-12) | Not graded: no case yet |
| SS-2 | one line, 56 pixels high; no axis, tick, key or table, nothing to focus, no other words | `small/look/nothing-but-the-line` `small/limit/drawn-and-named` `small/limit/empty-is-no-limit` |
| SS-2 | more than one series name draws no line and says so | `small/series/more-than-one-draws-no-line` `small/series/one-name-draws-the-line` |
| SS-2 | a height set with `--record-line-height` | Not graded: no case yet |
| SS-3 | one image, named with label, latest value, unit, time with date, and the limit only when drawn | `small/look/nothing-but-the-line` `small/name/latest-value-and-time` `small/name/latest-by-time-not-by-place` `small/limit/drawn-and-named` `small/limit/above-three-times-is-said` `small/limit/below-the-start-under-a-domain-max-is-said` |
| SS-3 | a newest reading without a value is said with its time, then the last value with its own; readings are not listed | `small/name/newest-missing-is-said` `small/name/newest-unreadable-is-said` `small/name/newest-hidden-is-said` `small/name/latest-value-and-time` |
| SS-3 | a reading after `to` is not named as the latest | `small/left-out/after-the-period` |
| SS-3 | a time of the reader’s present day may go without its date; the lowest and highest may be added | Not graded: it permits; "each called so" has no case |
| SS-4 | zero is on the scale; `from-lowest` starts at the lowest value and says so | `small/scale/from-zero` `small/scale/all-below-zero-takes-in-zero` `small/scale/from-lowest-and-said` `small/scale/from-lowest-all-equal` |
| SS-4 | `domain-max` fixes the top; below zero it leaves zero out; values above are at the edge and counted; an unusable one is warned of | `small/scale/a-domain-max-fixes-the-top` `small/scale/a-domain-max-below-zero-leaves-zero-out` `small/scale/above-a-domain-max-is-drawn-at-the-edge-and-said` `small/limit/above-a-domain-max-is-said` `small/scale/a-domain-max-that-cannot-be-read-is-not-used` `small/scale/a-domain-max-not-above-the-start-is-not-used` |
| SS-5 | the line breaks at a reading without a value and across a longer silence; without `silence`, time breaks nothing | `small/gap/missing-value-breaks` `small/gap/one-of-several-entries-says-hidden` `small/gap/unknown-value-says-why` `small/gap/a-number-that-is-not-finite-breaks` `small/gap/unreadable-value-breaks` `small/gap/long-silence-breaks` `small/gap/no-silence-given-joins` |
| SS-5 | readings taken at intervals give `silence` | Not graded: the page’s duty |
| SS-6 | steps are level up to the next reading or `until`, cut at `to`, held no longer than `silence` | `small/steps/level-then-jump` `small/steps/held-until` `small/steps/until-past-the-end-is-cut` `small/steps/early-until-adds-nothing` `small/steps/held-up-to-a-missing-reading` `small/steps/held-no-longer-than-the-silence` `small/steps/silence-ends-the-line-before-until` `small/steps/without-silence-held-to-the-next-reading` |
| SS-6 | with `stepped`, a reading before `from` is left out and not carried in | `small/steps/a-reading-before-the-start-is-not-carried-in` |
| SS-7 | a limit line told apart by more than colour, drawn up to three times the farthest value and not below a raised start | `small/limit/drawn-and-named` `small/limit/three-times-is-drawn` `small/limit/negative-values-three-times-from-zero` `small/limit/above-three-times-is-said` `small/limit/below-a-raised-start-is-said` |
| SS-7 | under `domain-max` only its place on the scale counts | `small/limit/far-from-the-readings-under-a-domain-max` `small/limit/above-a-domain-max-is-said` `small/limit/below-the-start-under-a-domain-max-is-said` |
| SS-7 | an unreadable limit is said; an empty one is none | `small/limit/unreadable-is-said` `small/limit/empty-is-no-limit` |
| SS-7 | a limit of blanks only is none | `small/limit/blanks-only-is-no-limit` |
| SS-7 | the words say that it is not drawn and do not contradict the line | Not graded: a person reads them |
| SS-8 | no value to draw: no image, and the words of `empty` | `small/empty/no-readings` `small/empty/every-value-missing` |
| SS-8 | a missing `from` or `to`, a wrong order, or an unreadable `to`, `until` or `silence`: no line, and said | `small/input/no-start` `small/input/no-end` `small/input/unreadable-end` `small/input/start-after-end` `small/input/unreadable-silence` `small/input/silence-of-zero` `small/input/endless-silence` `small/input/unreadable-until` |
| SS-8 | without `empty` the part says words of its own | `small/empty/no-readings-and-no-words-from-the-page` |
| SS-8 | an unreadable `from`, a silence below zero, an unreadable `until` without `stepped`: no line, and said | `small/input/unreadable-start` `small/input/silence-below-zero` `small/input/unreadable-until-without-steps` |
| SS-9 | readings left out are counted: before `from`, or with a time or value that cannot be read | `small/left-out/outside-the-period` `small/left-out/unreadable-time` `small/gap/unreadable-value-breaks` `small/gap/a-number-that-is-not-finite-breaks` |
| SS-9 | a reading after `to` is not drawn and is counted | `small/left-out/after-the-period` |
| SS-9 | readings without a value are counted, with their reasons | `small/gap/missing-value-breaks` `small/gap/one-of-several-entries-says-hidden` `small/gap/hidden-before-another-entry` `small/gap/unknown-value-says-why` `small/empty/every-value-missing` |
| SS-9 | a reading whose entry says neither hidden nor unknown has the reason `none` | `small/gap/a-reason-that-is-neither-hidden-nor-unknown` |
| SS-9 | a silence is said; the words stand below the line, whole, and assistive technology reads them | `small/gap/long-silence-breaks` `small/steps/held-no-longer-than-the-silence` `small/steps/silence-ends-the-line-before-until` `small/scale/from-lowest-and-said` `small/limit/above-three-times-is-said` |
| SS-9 | the words are short and mean what they should | Not graded: a person reads them |
| SS-10 | what a page writes beside the line, and when it may use the small form | Not graded: the page’s duty; the suite builds one part alone |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tag or factory and `observe` returns the values above. A
runner drives each case of the suite and judges it. A JavaScript implementation imports `recordSeriesSuite` from
`@webeverything/conformance-vectors`. A runner with a simulated DOM cannot measure the drawing; grade these cases in
a real browser.
