# Record Series, small form: how to grade an implementation

Suite: `record-series.vectors.ts`. The words come from the Record Series page. A case asks only for what a reader or
a page can observe. It never asks for class names or a markup shape.

## Steps

- `render`: build one part with `attributes` (attribute name to text) and `properties` (the lists), all set before the
  element is connected, and wait until it is drawn. The page's language is `en`. Give it a box 300 CSS pixels wide
  and no styles of your own. The day of every case is 2 March 2026; run it on any later day.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`. Prove the driver first: for each key, one sample that breaks that key MUST fail. A "reading" is
named by its place in the lists, counted from zero. `strokes`, `between`, `strokeEnds`, `lowOverHigh`, `limitDrawn`
and `limitDiffers` may be read from a picture of the part.

| Key | The driver returns |
|---|---|
| `role` | the expected role when an element of the part has it, else `null` |
| `noRole` | the expected role when no element of the part has it, else `null` |
| `nameHas` | the expected texts that the name of the image contains |
| `nameLacks` | the expected texts that the name of the image does not contain |
| `nameTimes` | the expected times that the name writes, in zone `UTC`, with their date, in any usual form (`2 March 2026, 10:00`, `3/2/26, 10:00 AM`) |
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
| `strokeEnds` | for each stroke, in time order, the time at which it ends, read from its place across the period; a time within 3% of the period of the expected one is returned as that one |
| `lowOverHigh` | the height of the lowest reading above the bottom of the drawing, divided by that of the highest; a value within 0.15 of the expected one is returned as that one |
| `limitDrawn` | whether a line for the limit is drawn |
| `limitDiffers` | whether that line differs from the line of the readings in pattern or width, or by a shape or a word on it, not only in colour |

**Web only:** `role`, `noRole`, `places`, `height`. A driver on another platform takes them out and reports them.

## Faulty samples

Each sample MUST fail the keys of its line, in every case of its line.

| Faulty sample | Cases | Keys |
|---|---|---|
| draws axis labels | `look/nothing-but-the-line` | `visibleWords` |
| adds a table of values | `look/nothing-but-the-line` | `noRole` |
| takes the focus | `look/nothing-but-the-line` | `focusable` |
| draws at the height of a full chart | `look/nothing-but-the-line` | `height` |
| hides the drawing from assistive technology | `look/nothing-but-the-line` | `role` |
| marks no places | `look/nothing-but-the-line` `gap/missing-value-breaks` | `places` |
| draws steps that were not asked for | `look/nothing-but-the-line` | `between` |
| breaks the line although no silence was given | `look/nothing-but-the-line` `gap/no-silence-given-joins` `steps/level-then-jump` | `strokes` |
| names no value | `name/latest-value-and-time` `name/latest-by-time-not-by-place` `name/newest-missing-is-said` `name/newest-unreadable-is-said` | `nameHas` |
| takes the last readable reading as the newest | `name/newest-unreadable-is-said` | `nameTimes` |
| names no time | `name/latest-value-and-time` `name/latest-by-time-not-by-place` `name/newest-missing-is-said` | `nameTimes` |
| names a time without its date | `name/latest-value-and-time` `name/latest-by-time-not-by-place` `name/newest-missing-is-said` | `nameTimes` |
| names every value | `name/latest-value-and-time` `name/latest-by-time-not-by-place` | `nameLacks` |
| leaves out the last value when the newest is missing | `name/newest-missing-is-said` | `nameHas` |
| takes the last in the list as the latest | `name/latest-by-time-not-by-place` | `nameHas` `nameTimes` `nameLacks` |
| joins in list order | `name/latest-by-time-not-by-place` | `strokes` |
| gives an older value as the latest | `name/newest-missing-is-said` | `nameTimes` |
| writes its own number over the host's wording | `name/host-wording` | `nameHas` `nameLacks` |
| leaves the limit out of the name | `limit/drawn-and-named` | `nameHas` |
| names a limit that is not drawn | `limit/above-three-times-is-said` | `nameLacks` |
| hides its words from assistive technology | `limit/above-three-times-is-said` `scale/from-lowest-and-said` `gap/long-silence-breaks` | `wordsRead` |
| writes its words over the line | `gap/long-silence-breaks` | `wordsBelow` |
| takes a silence of zero as none | `input/silence-of-zero` | `noRole` `visibleWords` |
| never draws the limit | `limit/drawn-and-named` `limit/three-times-is-drawn` `limit/negative-values-three-times-from-zero` | `limitDrawn` |
| measures three times from the highest value | `limit/negative-values-three-times-from-zero` | `limitDrawn` |
| always draws the limit | `limit/above-three-times-is-said` `limit/below-a-raised-start-is-said` `limit/unreadable-is-said` | `limitDrawn` |
| drops a limit without a word | `limit/above-three-times-is-said` `limit/below-a-raised-start-is-said` `limit/unreadable-is-said` | `text` `visibleWords` |
| draws the limit like the readings | `limit/drawn-and-named` `limit/three-times-is-drawn` | `limitDiffers` |
| draws nothing when the limit cannot be read | `limit/unreadable-is-said` | `strokes` |
| starts the scale at the lowest value unasked | `scale/from-zero` | `lowOverHigh` |
| ignores from-lowest | `scale/from-lowest-and-said` `limit/below-a-raised-start-is-said` | `lowOverHigh` `limitDrawn` |
| does not say where a raised scale starts | `scale/from-lowest-and-said` `scale/from-lowest-all-equal` | `text` `visibleWords` |
| draws nothing when all values are the same | `scale/from-lowest-all-equal` | `strokes` `text` |
| joins across a missing value | `gap/missing-value-breaks` `gap/unreadable-value-breaks` `steps/held-up-to-a-missing-reading` | `strokes` |
| says nothing of missing readings | `gap/missing-value-breaks` `empty/every-value-missing` | `missingCount` `reasonsSaid` |
| gives no reason | `gap/missing-value-breaks` | `reasonsSaid` |
| joins across a long silence | `gap/long-silence-breaks` | `strokes` |
| does not say that there are times without readings | `gap/long-silence-breaks` | `visibleWords` |
| slopes between steps | `steps/level-then-jump` | `between` |
| holds the last value to the end of the period | `steps/level-then-jump` `steps/early-until-adds-nothing` | `strokeEnds` |
| ignores until | `steps/held-until` `steps/until-past-the-end-is-cut` | `strokeEnds` |
| draws past the end of the period | `steps/until-past-the-end-is-cut` | `strokeEnds` |
| ends a held value at its own reading before a missing one | `steps/held-up-to-a-missing-reading` | `strokeEnds` |
| holds a value longer than the silence | `steps/held-no-longer-than-the-silence` | `strokes` `strokeEnds` |
| lets until carry a value past the silence | `steps/silence-ends-the-line-before-until` | `strokeEnds` |
| breaks steps although no silence was given | `steps/without-silence-held-to-the-next-reading` | `strokes` `strokeEnds` |
| leaves readings out without a word | `left-out/outside-the-period` `gap/unreadable-value-breaks` | `leftOutCount` |
| draws readings outside the period | `left-out/outside-the-period` | `strokes` |
| draws a line over a period it cannot read | `input/no-end` `input/start-after-end` | `noRole` |
| ignores an unreadable silence or until | `input/unreadable-silence` `input/unreadable-until` | `noRole` `visibleWords` |
| draws an image of nothing | `empty/no-readings` `empty/every-value-missing` | `noRole` |
| says nothing when there is nothing | `empty/no-readings` `empty/every-value-missing` `input/no-end` `input/start-after-end` | `text` `visibleWords` |
| draws two series as one line | `series/more-than-one-draws-no-line` | `noRole` `visibleWords` |

## Not graded

What the page writes beside the line (SS-10): the suite builds one part alone. A person checks it. Also not graded:
whether the part's own words mean the right thing.

## Running them against an implementation

The implementation writes one binding: `render` maps to its tag or factory and `observe` returns the values above. A
runner drives each case of the suite and judges it. A JavaScript implementation imports `recordSeriesSuite` from
`@webeverything/conformance-vectors`. A runner with a simulated DOM cannot measure the drawing; grade these cases in
a real browser.
