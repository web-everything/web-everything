# State of the data: how to grade an implementation

Suite: `data-state.vectors.ts`, rules DS-1 to DS-8 of the State of the Data page, with RV-5 and PP-3 to PP-5. A case asks
only for what a reader, a developer or a page can observe. It never asks for class names or a markup shape.

## Words

A **line** is one part that says how far something on the page can be trusted. A **thing** is something on the page that a
line can speak of by its `id`: a table, a panel, a group, or a plain text, which has no role. **Told** means given to
assistive technology. **Said** means told on its own, without the reader going there.

The **part's own words** are the words that the part has for itself, in the page's language. The implementation tells the
driver its own words for each language a case uses; they may be any words. Where a key returns the words of a line, it
returns them as a list of pieces, in the order in which they stand. What only joins two pieces (punctuation and blanks) is
left out. A piece that is exactly the part's own words in the language that the case has set last (the page's language) is
returned as a code; words of the page, and any other words, as `{ page: words }`.

| Code | The part's own words for | in `en`, for example |
|---|---|---|
| `{ own: 'part' }` | a part of it, without a count | part of it |
| `{ own: 'count', used, of }` | a count, with both numbers written as the language writes numbers | 18 of 36 |
| `{ own: 'unsettled' }` | all of it is there, and it is still checked or can still change | can still change |
| `{ own: 'empty' }` | it was read and there is nothing | nothing there |
| `{ own: 'unread' }` | it couldn't be read | couldn't be read |
| `{ own: 'withheld' }` | it is not given here on purpose | not sent here |
| `{ own: 'reading' }` | it is being read | being read |
| `{ own: 'late' }` | late | late |
| `{ own: 'heard', ago }` | when the source was last heard of | last heard 12 min. ago |
| `{ own: 'as-of', ago }` | the age of the data | as of 4 min. ago |
| `{ own: 'age-unknown' }` | the age isn't known, in the short form too | age not known |
| `{ own: 'as-of', ago }` in a short form | the age, where a limit can't be read | as of 3 days ago |
| `{ own: 'short', word }` | the one word of the short form for `part`, `unsettled`, `empty`, `unread`, `withheld`, `reading` or `late` | not read |
| `{ own: 'exact', at, shown }` | the exact time of the moment `at`, behind the age | 10:00 AM |
| `{ own: 'warning' }` | the word of the tone of a warning: told only, before the line's words, where the page's tone makes the line stronger and there is no `why` | warning |
| `{ own: 'error' }` | the word of the tone of an error: told only, before the line's words, where the page's tone makes the line stronger and there is no `why` | error |

The page's words of `what` and `why` are each a piece of their own, `{ page: words }`. So a count with `what` is two
pieces: the count, then the words. A `why` that is empty or only blanks is no piece.

A tone is never colour alone (RV-5), so a line that warns by itself (its state is `unread`, its age isn't known, or it
is very late: DS-2, DS-8) may draw the word of a warning as its sign. A driver works out from the case's settings
whether a line warns by itself. On such a line, unless the page's `tone` is `error`, one seen piece that is exactly the
part's own word for a warning is that sign and no word of the line: it is left out of `seen`, `digits` and `alike`,
and the same one piece is left out of `told` and of the line's part of `described`. A word that is told and not seen is
never left out. Where the page's `tone` is `warning`, the driver also builds the same line without `tone`: only a word
that this line draws too is a sign. One that comes with the tone is a word that DS-8 doesn't allow, and it stays in. For `toneWithoutColour` the drawn word is a sign.

The exact time is the platform's date and time (`Intl.DateTimeFormat` on the web) of `at`, in the page's language and in
the reader's zone, with `hour` numeric and `minute` 2-digit. `shown: 'day'` adds `day` numeric and `month` short;
`shown: 'year'` adds those and `year` numeric; `shown: 'time'` adds nothing. It is a piece of its own.

`ago` is `{ n, unit }` or `now`. The driver turns it into words with the platform's formatter for relative times
(`Intl.RelativeTimeFormat` on the web), in the page's language, short and always with a number; `now` is the formatter's
word for no seconds at all. It never compares with a text that it holds itself for an age. The words of an age are part of
the `heard` and `as-of` pieces.

## Steps

The driver controls the clock and the language. At `render` the clock stands at 2026-12-30T12:00:00Z and the reader's
page is in `en`. No time passes except by `pass`. After every step, and after `render`, the driver lets the page's turn
end and the tasks that are then due run. A line is named by its `id`. A moment in a case that lies after the start is
ahead of the clock.

- `render`: build a page with `lines`, in order, and connect them in one turn. Each line has its settings in
  `attributes` (a setting with no value of its own is `true`), set before it is connected, and may have `inside`, words
  written inside its tag. `things` are elements of the page, each with its `id`; `kind` says what it is (`table`, `panel`,
  `group`, or `text`, a plain text without a role), and `description` is a description that the page gives it. Without
  `things` the page has none. `lang` is the page's language. `zone` is the reader's zone (an IANA name); without it
  the reader's zone is `UTC`.
  - `room: "narrow"`: the lines stand in a place, in a window of the same width, that is much narrower than the longest
    word of the case needs (320 CSS pixels, or the platform's small screen; a driver makes sure that the long word does
    not fit in one line of it).
  - `script: "not run"`: the page is drawn with the lines and the words inside them, and the code that makes a line work
    never runs.
  - `redrawAtLate`: a number. A listener of the page on the document draws a line anew, as `redraw` does, while it
    handles a `data-late` of that line, at most that many times in the case. An event that does not bubble never reaches
    it, so it draws nothing anew for one.
- `set`: the page sets the property named by `property` of the line `on` to the language's value with the name `value`,
  `null` or `undefined`; a language with only one of the two uses it for both. Where the step has `to` in place of
  `value`, the page sets the property to `to`, a text, a number, `true` or `false`.
- `change`: the page changes those settings of the line `on`; `true` sets a setting with no value of its own, `null`
  takes it away.
- `together`: the `steps` in it are done in one turn of the page, in order, without waiting between them.
- `pass`: `ms` milliseconds pass.
- `background`: the page goes into the background (another tab or window covers it). `return`: it comes back.
- `language`: the page changes its language to `to`.
- `redraw`: in one turn the page takes the thing `on` out and puts a new one of the same `id`, kind and description of
  the page in its place. Where `on` names a line, it puts a new line with the settings that the old one has, and the same
  words inside, in its place.
- `add`: the page adds the `thing`.
- `read`: note now, for `readings`, the keys named in `of`.

A step with nothing to act on is still tried, and then does nothing.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built page, never taken
from `expect`. Where a part says something about itself (a property, a state), the driver also reads what is drawn and
what is told; where they differ, it returns what is drawn or told as the row says. Lists hold each entry, also when two
are equal; nothing is collapsed. Prove the driver first: for each key, one sample that breaks that key MUST fail.

| Key | The driver returns |
|---|---|
| `seen` | for each line, in page order, the pieces that a reader sees of it; empty: none |
| `told` | for each line, in page order, the pieces that assistive technology gets from the line where it stands |
| `takesRoom` | for each line, in page order, whether it takes any height in the page |
| `digits` | for each line, in page order, the digits that are seen of it, in order, as one text; empty: none |
| `alike` | each pair of lines whose seen words are exactly the same, as the two `id`s, in page order |
| `mark` | for each line, in page order, how many marks are drawn beside its words in the short form; 0 for a line that is not in it. A sign drawn alone, on a line without words, counts as one |
| `tone` | for each line, in page order, the tone that is drawn: `neutral`, `warning`, `error`, or the tone's word |
| `toneWithoutColour` | for each line, in page order, the tone that a reader who sees no colour still gets from a word or a shape: `warning` or `error` only where one tells it apart from a neutral line, and `error` only where one also tells it apart from a warning |
| `described` | for each thing, in the order in which it came to the page, its `id` and `by`, the parts of its description as assistive technology gets it, in order: `{ page: words }` for the page's own, `{ line, words }` for that of a line, with the line's pieces |
| `events` | each `data-late` that a listener on a line or on the document got, since the start: the `line` it came from, its `detail` (`null` where it has none), and whether it `bubbles`, so that it reached the document. The list is ordered by line, in page order; the events of one line are in the order in which they came. Which of two lines sends first is not asked |
| `apart` | for each `data-late` after the first that the page's listener got, in the order in which they came, whether it came in a later task than the one before it |
| `said` | each time words of a line were said, by a region of its own, one of the page, or a message that the line sends to such a region, since the start: the `line` and its `words` |
| `lineLive` | whether any line, or anything that holds the words seen of it, is itself a live region |
| `warned` | whether the developer has been given a warning about a line |
| `contradictions` | how many warnings the developer has been given, since the start, that a line's `whole` or `unsettled` stands beside fewer `used` than `of` |
| `noElement` | the expected element names of which no line has an element made from a text |
| `properties` | for each line, in page order, the values of the properties `state`, `used`, `of`, `what`, `asOf`, `heardAt`, `lateAfter`, `veryLateAfter`, `from`, `why`, `tone`, `htmlFor`, `short` and `full`, in this order; a property whose attribute is absent is left out |
| `sideways` | whether the page can be scrolled sideways |
| `inPlace` | whether everything that the lines draw is within the left and right edges of the place that the page gives them |
| `cutOff` | the seen pieces of lines that are not seen whole; empty: none |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

Inside `readings`, each key means what it means above.

For `apart`, a driver sees where a task ends from outside the page: from the platform's own record of the tasks that it
ran (a browser's trace, for one), or by running the page's tasks itself, one at a time. A task that the page's listener
queues shows nothing while it has not run: a part may queue its own task first, or use another source of tasks. Where it
has run before the next `data-late`, the two did come in different tasks, so a driver may take that as proof of `true`,
never of `false`. A driver that can tell neither way reports `apart` as incomplete.

`takesRoom`, `mark`, `tone`, `toneWithoutColour`, `sideways`, `inPlace` and `cutOff` need a real browser or a screen. A
case with a key that a driver cannot read is reported as incomplete, with the name of each such key, and never as passed.
The same holds for a case with a step that a driver cannot take. Nothing that a rule forbids is left out of grading for
that reason. On a platform without a web page, a driver maps a line, a thing, a description and the event to what that
platform has.

**Web only:** `noElement`.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line, and no others, in the case of
that line, and MUST pass every case for which it has no line.
The case names are short for `data-state/line/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| does not say what is there | `part-says-how-many` | `seen` `takesRoom` |
| does not say what is there | `empty-says-that-there-is-nothing` | `seen` |
| does not say what is there | `unread-says-that-it-could-not-be-read` | `seen` |
| does not say what is there | `withheld-says-that-it-is-not-given` | `seen` |
| does not say what is there | `reading-says-that-it-is-being-read` | `seen` |
| does not say what is there | `an-unknown-word-is-unread` | `seen` |
| does not say what is there | `four-words-that-are-never-alike` | `seen` `alike` |
| does not say what is there | `part-without-counts` | `seen` `warned` |
| does not say what is there | `part-with-used-alone` | `seen` `warned` |
| does not say what is there | `part-with-of-alone` | `seen` `warned` |
| does not say what is there | `part-with-a-count-that-is-no-number` | `seen` `warned` |
| does not say what is there | `part-with-a-count-that-is-not-whole` | `seen` `warned` |
| does not say what is there | `part-with-a-count-below-nothing` | `seen` `warned` |
| does not say what is there | `part-with-more-used-than-there-are` | `seen` `warned` |
| does not say what is there | `part-with-all-of-them` | `seen` |
| does not say what is there | `part-with-none-used` | `seen` |
| does not say what is there | `counts-belong-to-part-alone` | `seen` |
| does not say what is there | `counts-that-change` | `readings` `seen` `warned` |
| does not say what is there | `a-state-that-changes` | `readings` |
| does not say what is there | `a-state-taken-away-is-whole` | `readings` |
| does not say what is there | `the-words-in-german` | `seen` `alike` |
| does not say what is there | `the-language-changes` | `readings` `seen` |
| does not say what is there | `an-empty-state-is-unread` | `seen` |
| does not say what is there | `an-empty-state-with-counts-is-unread` | `seen` |
| does not say what is there | `the-property-set-to-null-is-unread` | `seen` |
| does not say what is there | `the-property-set-to-undefined-is-unread` | `seen` |
| does not say what is there | `used-without-a-state-is-part` | `seen` `warned` |
| does not say what is there | `of-without-a-state-is-part` | `seen` `warned` |
| does not say what is there | `counts-without-a-state-are-part` | `seen` |
| does not say what is there | `whole-with-fewer-used-is-part` | `seen` `told` `takesRoom` |
| does not say what is there | `whole-again-when-the-counts-agree` | `readings` `seen` |
| does not say what is there | `whole-taken-away-from-counts-is-part` | `seen` |
| does not say what is there | `without-as-of-nothing-of-the-age` | `seen` |
| does not say what is there | `a-day-alone-is-no-moment` | `seen` |
| does not say what is there | `a-limit-without-a-moment-beside-part` | `seen` |
| does not say what is there | `a-limit-without-a-moment-beside-empty` | `seen` |
| does not say what is there | `no-age-is-asked-of-unread-reading-or-withheld` | `seen` |
| does not say what is there | `an-unreadable-limit-without-a-moment-beside-part` | `seen` `told` |
| does not say what is there | `an-unreadable-limit-without-a-moment-beside-empty` | `seen` |
| does not say what is there | `an-unreadable-limit-asks-no-age-of-unread-reading-or-withheld` | `seen` |
| does not say what is there | `the-short-form-says-the-age-at-an-unreadable-limit` | `seen` `told` |
| does not say what is there | `the-short-form-says-the-age-behind-unread` | `seen` `told` |
| does not say what is there | `a-readable-very-late-limit-counts-alone` | `seen` |
| does not say what is there | `a-readable-late-limit-counts-alone` | `seen` |
| does not say what is there | `a-limit-that-can-be-read-again-ends-the-age-in-the-short-form` | `readings` `seen` |
| does not say what is there | `a-limit-taken-away-ends-the-age-in-the-short-form` | `readings` `seen` |
| does not say what is there | `late-and-part` | `seen` |
| does not say what is there | `late-and-unread` | `seen` |
| does not say what is there | `late-and-empty` | `seen` |
| does not say what is there | `unread-with-older-data` | `seen` |
| does not say what is there | `why-stands-after-the-words` | `seen` |
| does not say what is there | `why-is-text` | `readings` `seen` |
| does not say what is there | `why-taken-away` | `readings` `seen` |
| does not say what is there | `for-describes-the-thing` | `described` `seen` |
| does not say what is there | `for-describes-each-of-two-things` | `described` |
| does not say what is there | `a-description-of-the-page-stays-before` | `described` |
| does not say what is there | `for-taken-away-leaves-the-description-of-the-page` | `readings` |
| does not say what is there | `the-description-follows-the-line` | `readings` |
| does not say what is there | `two-lines-for-one-thing` | `described` |
| does not say what is there | `the-first-line-keeps-its-place` | `described` |
| does not say what is there | `the-thing-drawn-anew` | `readings` `described` |
| does not say what is there | `the-thing-that-comes-later` | `described` |
| does not say what is there | `for-names-nothing` | `seen` |
| does not say what is there | `the-short-form-of-a-count` | `seen` `mark` `told` |
| does not say what is there | `the-short-form-of-a-late-count` | `seen` `told` |
| does not say what is there | `the-short-form-of-late-and-unread` | `seen` `told` |
| does not say what is there | `the-short-form-of-a-count-with-an-unknown-age` | `seen` `told` |
| does not say what is there | `the-short-form-of-unread-late-and-unknown` | `seen` `told` |
| does not say what is there | `the-short-form-of-unread` | `seen` `mark` `told` `described` |
| does not say what is there | `the-short-form-taken-away` | `readings` `seen` |
| does not say what is there | `unread-shows-no-figure` | `seen` `told` |
| does not say what is there | `a-change-is-not-said` | `seen` |
| does not say what is there | `unread-warns` | `seen` |
| does not say what is there | `part-is-neutral` | `seen` |
| does not say what is there | `late-and-part-is-neutral` | `seen` |
| does not say what is there | `very-late-warns-also-with-withheld` | `seen` |
| does not say what is there | `words-that-never-warn` | `seen` |
| does not say what is there | `long-words` | `seen` |
| does not say what is there | `long-words-in-the-short-form` | `seen` `told` |
| says something of its own for whole | `whole-says-nothing` | `seen` `takesRoom` |
| says something of its own for whole | `no-state-is-whole` | `seen` |
| says something of its own for whole | `a-state-that-changes` | `seen` `takesRoom` |
| says something of its own for whole | `a-state-taken-away-is-whole` | `seen` `takesRoom` |
| says something of its own for whole | `the-words-in-german` | `seen` |
| says something of its own for whole | `the-property-set-to-null-is-unread` | `readings` |
| says something of its own for whole | `the-property-set-to-undefined-is-unread` | `readings` |
| says something of its own for whole | `whole-again-when-the-counts-agree` | `readings` |
| says something of its own for whole | `whole-with-all-of-them-used-tells-nothing` | `seen` |
| says something of its own for whole | `whole-with-more-used-than-there-are-stays-whole` | `seen` |
| says something of its own for whole | `whole-with-one-count-alone-tells-nothing` | `seen` |
| says something of its own for whole | `whole-with-a-count-that-cannot-be-read-stays-whole` | `seen` |
| says something of its own for whole | `whole-taken-away-from-counts-is-part` | `readings` |
| says something of its own for whole | `the-age-is-said` | `seen` |
| says something of its own for whole | `the-age-is-cut-not-rounded` | `seen` |
| says something of its own for whole | `under-a-minute-is-now` | `seen` |
| says something of its own for whole | `the-age-counts-on` | `readings` `seen` |
| says something of its own for whole | `as-of-taken-away` | `readings` `seen` |
| says something of its own for whole | `as-of-taken-away-without-a-limit` | `readings` `seen` `takesRoom` |
| says something of its own for whole | `a-blank-for-the-t-and-an-offset-without-a-colon` | `seen` |
| says something of its own for whole | `small-letters-are-no-moment` | `seen` |
| says something of its own for whole | `a-time-without-a-zone-is-no-moment` | `seen` |
| says something of its own for whole | `an-empty-as-of` | `seen` |
| says something of its own for whole | `an-as-of-a-minute-ahead-is-now` | `seen` |
| says something of its own for whole | `an-as-of-more-than-a-minute-ahead` | `seen` |
| says something of its own for whole | `an-as-of-a-minute-after-from-is-now` | `seen` |
| says something of its own for whole | `an-as-of-more-than-a-minute-after-from` | `seen` |
| says something of its own for whole | `an-as-of-ahead-gets-known-by-itself` | `readings` `seen` |
| says something of its own for whole | `a-good-as-of-ends-the-unknown-age` | `readings` `seen` |
| says something of its own for whole | `a-late-limit-without-a-moment` | `seen` |
| says something of its own for whole | `a-very-late-limit-without-a-moment` | `seen` |
| says something of its own for whole | `an-unreadable-limit-without-a-moment-says-age-not-known` | `seen` |
| says something of its own for whole | `an-unreadable-very-late-limit-without-a-moment` | `seen` `told` |
| says something of its own for whole | `a-source-heard-of-cannot-be-judged-by-an-unreadable-limit` | `seen` |
| says something of its own for whole | `an-unreadable-limit-leaves-the-whole-line-as-it-is` | `seen` |
| says something of its own for whole | `the-short-form-says-the-age-alone-with-whole` | `seen` |
| says something of its own for whole | `a-readable-limit-of-two-is-met-by-heard-at` | `seen` |
| says something of its own for whole | `the-age-in-the-short-form-counts-on` | `readings` `seen` |
| says something of its own for whole | `a-heard-at-a-minute-ahead-counts` | `seen` |
| says something of its own for whole | `a-heard-at-more-than-a-minute-ahead` | `seen` |
| says something of its own for whole | `a-heard-at-ahead-is-told-while-fresh` | `seen` |
| says something of its own for whole | `a-heard-at-a-minute-after-from-counts` | `seen` |
| says something of its own for whole | `a-heard-at-more-than-a-minute-after-from` | `seen` |
| says something of its own for whole | `a-heard-at-ahead-counts-by-itself-later` | `readings` `seen` |
| says something of its own for whole | `a-heard-at-ahead-is-no-moment-to-judge-by` | `seen` |
| says something of its own for whole | `a-new-as-of-with-an-old-heard-at-is-not-late` | `seen` |
| says something of its own for whole | `late-with-a-later-as-of-says-no-last-heard` | `seen` |
| says something of its own for whole | `two-moments-that-are-the-same` | `seen` |
| says something of its own for whole | `an-unknown-as-of-is-judged-by-heard-at` | `seen` |
| says something of its own for whole | `an-unknown-as-of-with-a-fresh-heard-at` | `seen` |
| says something of its own for whole | `an-unknown-as-of-gets-late-by-heard-at` | `readings` `seen` |
| says something of its own for whole | `just-before-the-limit-it-is-fresh` | `seen` |
| says something of its own for whole | `at-the-limit-it-is-late-by-itself` | `readings` `seen` |
| says something of its own for whole | `very-late-warns` | `readings` `seen` |
| says something of its own for whole | `a-new-as-of-ends-it` | `readings` `seen` |
| says something of its own for whole | `a-source-heard-of-late-is-not-late` | `seen` |
| says something of its own for whole | `a-source-not-heard-of-says-both` | `seen` |
| says something of its own for whole | `a-quiet-source-gets-late-by-itself` | `readings` `seen` |
| says something of its own for whole | `a-sign-of-life-ends-it` | `readings` `seen` |
| says something of its own for whole | `heard-of-with-no-as-of` | `readings` `seen` |
| says something of its own for whole | `from-makes-age-and-lateness-stand-still` | `readings` `seen` |
| says something of its own for whole | `late-as-seen-from-another-time` | `seen` |
| says something of its own for whole | `from-taken-away` | `readings` `seen` |
| says something of its own for whole | `very-late-after-alone` | `readings` `seen` |
| says something of its own for whole | `very-late-after-smaller-than-late-after` | `readings` `seen` |
| says something of its own for whole | `a-heard-at-that-is-no-moment` | `seen` |
| says something of its own for whole | `a-from-that-is-no-moment` | `seen` |
| says something of its own for whole | `a-limit-that-is-no-number` | `seen` |
| says something of its own for whole | `a-very-late-limit-that-is-no-number` | `seen` |
| says something of its own for whole | `why-alone-with-whole` | `seen` |
| says something of its own for whole | `the-description-follows-the-line` | `described` |
| says something of its own for whole | `the-short-form-of-a-late-figure` | `seen` `told` |
| says something of its own for whole | `the-short-form-of-an-unknown-age` | `seen` `told` |
| says something of its own for whole | `a-smaller-limit-makes-it-late` | `seen` |
| says something of its own for whole | `a-second-event-after-it-was-fresh` | `readings` `seen` |
| says something of its own for whole | `late-while-in-the-background` | `seen` |
| says something of its own for whole | `no-event-with-from` | `seen` |
| takes an unknown word for whole | `an-unknown-word-is-unread` | `seen` |
| shows an unknown word as it is given | `an-unknown-word-is-unread` | `seen` |
| does not tell of an unknown word | `an-unknown-word-is-unread` | `warned` |
| says the same for empty and unread | `unread-says-that-it-could-not-be-read` | `seen` |
| says the same for empty and unread | `an-unknown-word-is-unread` | `seen` |
| says the same for empty and unread | `four-words-that-are-never-alike` | `seen` `alike` |
| says the same for empty and unread | `a-state-that-changes` | `readings` |
| says the same for empty and unread | `a-state-taken-away-is-whole` | `readings` |
| says the same for empty and unread | `the-words-in-german` | `seen` `alike` |
| says the same for empty and unread | `the-language-changes` | `readings` `seen` |
| says the same for empty and unread | `an-empty-state-is-unread` | `seen` |
| says the same for empty and unread | `an-empty-state-with-counts-is-unread` | `seen` |
| says the same for empty and unread | `the-property-set-to-null-is-unread` | `seen` |
| says the same for empty and unread | `the-property-set-to-undefined-is-unread` | `seen` |
| says the same for empty and unread | `a-day-alone-is-no-moment` | `seen` |
| says the same for empty and unread | `no-age-is-asked-of-unread-reading-or-withheld` | `seen` |
| says the same for empty and unread | `an-unreadable-limit-asks-no-age-of-unread-reading-or-withheld` | `seen` |
| says the same for empty and unread | `the-short-form-says-the-age-behind-unread` | `seen` `told` |
| says the same for empty and unread | `late-and-unread` | `seen` |
| says the same for empty and unread | `unread-with-older-data` | `seen` |
| says the same for empty and unread | `why-is-text` | `readings` `seen` |
| says the same for empty and unread | `a-description-of-the-page-stays-before` | `described` |
| says the same for empty and unread | `for-taken-away-leaves-the-description-of-the-page` | `readings` |
| says the same for empty and unread | `the-description-follows-the-line` | `readings` |
| says the same for empty and unread | `two-lines-for-one-thing` | `described` |
| says the same for empty and unread | `the-first-line-keeps-its-place` | `described` |
| says the same for empty and unread | `the-thing-drawn-anew` | `readings` `described` |
| says the same for empty and unread | `the-thing-that-comes-later` | `described` |
| says the same for empty and unread | `the-short-form-of-late-and-unread` | `seen` `told` |
| says the same for empty and unread | `the-short-form-of-unread-late-and-unknown` | `seen` `told` |
| says the same for empty and unread | `the-short-form-of-unread` | `seen` `told` `described` |
| says the same for empty and unread | `unread-shows-no-figure` | `seen` `told` |
| says the same for empty and unread | `unread-warns` | `seen` |
| says the same for empty and unread | `long-words` | `seen` |
| says the same for empty and unread | `long-words-in-the-short-form` | `seen` `told` |
| says the same for withheld and empty | `withheld-says-that-it-is-not-given` | `seen` |
| says the same for withheld and empty | `four-words-that-are-never-alike` | `seen` `alike` |
| says the same for withheld and empty | `a-state-that-changes` | `readings` |
| says the same for withheld and empty | `the-words-in-german` | `seen` `alike` |
| says the same for withheld and empty | `no-age-is-asked-of-unread-reading-or-withheld` | `seen` |
| says the same for withheld and empty | `an-unreadable-limit-asks-no-age-of-unread-reading-or-withheld` | `seen` |
| says the same for withheld and empty | `why-taken-away` | `readings` `seen` |
| says the same for withheld and empty | `for-describes-each-of-two-things` | `described` |
| says the same for withheld and empty | `two-lines-for-one-thing` | `described` |
| says the same for withheld and empty | `the-first-line-keeps-its-place` | `described` |
| says the same for withheld and empty | `very-late-warns-also-with-withheld` | `seen` |
| says the same for withheld and empty | `words-that-never-warn` | `seen` |
| says the same for reading and unread | `reading-says-that-it-is-being-read` | `seen` |
| says the same for reading and unread | `four-words-that-are-never-alike` | `seen` `alike` |
| says the same for reading and unread | `a-state-that-changes` | `readings` |
| says the same for reading and unread | `the-words-in-german` | `seen` `alike` |
| says the same for reading and unread | `no-age-is-asked-of-unread-reading-or-withheld` | `seen` |
| says the same for reading and unread | `an-unreadable-limit-asks-no-age-of-unread-reading-or-withheld` | `seen` |
| says the same for reading and unread | `the-description-follows-the-line` | `readings` |
| says the same for reading and unread | `words-that-never-warn` | `seen` |
| writes a zero for empty | `empty-says-that-there-is-nothing` | `seen` `digits` |
| writes a zero for empty | `four-words-that-are-never-alike` | `seen` `digits` |
| writes a zero for empty | `counts-belong-to-part-alone` | `seen` `digits` |
| writes a zero for empty | `a-state-that-changes` | `readings` |
| writes a zero for empty | `the-words-in-german` | `seen` |
| writes a zero for empty | `a-limit-without-a-moment-beside-empty` | `seen` |
| writes a zero for empty | `an-unreadable-limit-without-a-moment-beside-empty` | `seen` |
| writes a zero for empty | `late-and-empty` | `seen` |
| writes a zero for empty | `words-that-never-warn` | `seen` |
| never says how many | `part-says-how-many` | `seen` |
| never says how many | `part-with-all-of-them` | `seen` |
| never says how many | `part-with-none-used` | `seen` |
| never says how many | `counts-that-change` | `readings` |
| never says how many | `a-state-that-changes` | `readings` |
| never says how many | `the-words-in-german` | `seen` |
| never says how many | `counts-without-a-state-are-part` | `seen` |
| never says how many | `whole-with-fewer-used-is-part` | `seen` `told` |
| never says how many | `whole-again-when-the-counts-agree` | `readings` `seen` |
| never says how many | `whole-taken-away-from-counts-is-part` | `seen` |
| never says how many | `without-as-of-nothing-of-the-age` | `seen` |
| never says how many | `a-limit-without-a-moment-beside-part` | `seen` |
| never says how many | `an-unreadable-limit-without-a-moment-beside-part` | `seen` `told` |
| never says how many | `the-short-form-says-the-age-at-an-unreadable-limit` | `seen` `told` |
| never says how many | `a-readable-very-late-limit-counts-alone` | `seen` |
| never says how many | `a-readable-late-limit-counts-alone` | `seen` |
| never says how many | `a-limit-that-can-be-read-again-ends-the-age-in-the-short-form` | `readings` `seen` |
| never says how many | `a-limit-taken-away-ends-the-age-in-the-short-form` | `readings` `seen` |
| never says how many | `late-and-part` | `seen` |
| never says how many | `why-stands-after-the-words` | `seen` |
| never says how many | `for-describes-the-thing` | `described` `seen` |
| never says how many | `for-names-nothing` | `seen` |
| never says how many | `the-short-form-of-a-count` | `seen` `told` |
| never says how many | `the-short-form-of-a-late-count` | `seen` `told` |
| never says how many | `the-short-form-of-a-count-with-an-unknown-age` | `seen` `told` |
| never says how many | `the-short-form-taken-away` | `readings` `seen` |
| never says how many | `a-change-is-not-said` | `seen` |
| never says how many | `part-is-neutral` | `seen` |
| never says how many | `late-and-part-is-neutral` | `seen` |
| shows any counts it is given | `part-with-a-count-that-is-no-number` | `seen` |
| shows any counts it is given | `part-with-a-count-that-is-not-whole` | `seen` |
| shows any counts it is given | `part-with-a-count-below-nothing` | `seen` |
| shows any counts it is given | `part-with-more-used-than-there-are` | `seen` |
| does not tell of counts that it cannot use | `part-without-counts` | `warned` |
| does not tell of counts that it cannot use | `part-with-used-alone` | `warned` |
| does not tell of counts that it cannot use | `part-with-of-alone` | `warned` |
| does not tell of counts that it cannot use | `part-with-a-count-that-is-no-number` | `warned` |
| does not tell of counts that it cannot use | `part-with-a-count-that-is-not-whole` | `warned` |
| does not tell of counts that it cannot use | `part-with-a-count-below-nothing` | `warned` |
| does not tell of counts that it cannot use | `part-with-more-used-than-there-are` | `warned` |
| does not tell of counts that it cannot use | `counts-that-change` | `warned` |
| does not tell of counts that it cannot use | `used-without-a-state-is-part` | `warned` |
| does not tell of counts that it cannot use | `of-without-a-state-is-part` | `warned` |
| takes a count of 0 for none | `part-with-none-used` | `seen` |
| takes a count of 0 for none | `a-limit-and-a-total-of-0-count` | `seen` |
| shows the counts of any state | `counts-belong-to-part-alone` | `seen` `digits` |
| shows the counts of any state | `an-empty-state-with-counts-is-unread` | `seen` `digits` |
| shows the counts of any state | `whole-again-when-the-counts-agree` | `readings` |
| shows the counts of any state | `whole-with-all-of-them-used-tells-nothing` | `seen` |
| shows the counts of any state | `whole-taken-away-from-counts-is-part` | `readings` |
| shows the counts of any state | `unread-shows-no-figure` | `seen` `digits` `told` |
| keeps the first state | `a-state-that-changes` | `readings` `seen` `takesRoom` |
| keeps the first state | `a-state-taken-away-is-whole` | `seen` `takesRoom` |
| keeps the first state | `the-property-set-to-null-is-unread` | `seen` `warned` |
| keeps the first state | `the-property-set-to-undefined-is-unread` | `seen` `warned` |
| keeps the first state | `whole-taken-away-from-counts-is-part` | `seen` |
| keeps the first state | `the-description-follows-the-line` | `readings` `described` |
| keeps the first state | `the-first-line-keeps-its-place` | `described` |
| keeps the first state | `a-change-is-not-said` | `seen` |
| says its words in English on every page | `the-words-in-german` | `seen` |
| says its words in English on every page | `the-language-changes` | `seen` |
| says its words in English on every page | `what-in-german` | `seen` `described` |
| says its words in English on every page | `unsettled-in-german` | `seen` `described` |
| keeps the words of the old language | `the-language-changes` | `seen` |
| warns about every line | `whole-says-nothing` | `warned` |
| warns about every line | `no-state-is-whole` | `warned` |
| warns about every line | `part-says-how-many` | `warned` |
| warns about every line | `empty-says-that-there-is-nothing` | `warned` |
| warns about every line | `unread-says-that-it-could-not-be-read` | `warned` |
| warns about every line | `withheld-says-that-it-is-not-given` | `warned` |
| warns about every line | `reading-says-that-it-is-being-read` | `warned` |
| warns about every line | `part-with-all-of-them` | `warned` |
| warns about every line | `part-with-none-used` | `warned` |
| warns about every line | `a-state-that-changes` | `warned` |
| warns about every line | `the-property-set-to-null-is-unread` | `readings` |
| warns about every line | `counts-without-a-state-are-part` | `warned` |
| warns about every line | `whole-with-all-of-them-used-tells-nothing` | `warned` |
| warns about every line | `whole-with-one-count-alone-tells-nothing` | `warned` |
| warns about every line | `the-age-is-said` | `warned` |
| warns about every line | `without-as-of-nothing-of-the-age` | `warned` |
| warns about every line | `as-of-taken-away-without-a-limit` | `warned` |
| warns about every line | `a-blank-for-the-t-and-an-offset-without-a-colon` | `warned` |
| warns about every line | `an-as-of-a-minute-ahead-is-now` | `warned` |
| warns about every line | `an-as-of-a-minute-after-from-is-now` | `warned` |
| warns about every line | `no-age-is-asked-of-unread-reading-or-withheld` | `warned` |
| warns about every line | `a-heard-at-a-minute-ahead-counts` | `warned` |
| warns about every line | `a-heard-at-a-minute-after-from-counts` | `warned` |
| warns about every line | `very-late-warns` | `warned` |
| warns about every line | `heard-of-with-no-as-of` | `warned` |
| warns about every line | `from-makes-age-and-lateness-stand-still` | `warned` |
| warns about every line | `unread-with-older-data` | `warned` |
| warns about every line | `why-alone-with-whole` | `warned` |
| warns about every line | `for-describes-the-thing` | `warned` |
| warns about every line | `for-describes-each-of-two-things` | `warned` |
| warns about every line | `the-thing-drawn-anew` | `warned` |
| says no age | `no-state-is-whole` | `seen` |
| says no age | `the-words-in-german` | `seen` |
| says no age | `the-language-changes` | `readings` `seen` |
| says no age | `the-age-is-said` | `seen` `takesRoom` |
| says no age | `the-age-is-cut-not-rounded` | `seen` |
| says no age | `under-a-minute-is-now` | `seen` |
| says no age | `the-age-counts-on` | `readings` `seen` |
| says no age | `as-of-taken-away` | `readings` |
| says no age | `as-of-taken-away-without-a-limit` | `readings` |
| says no age | `a-blank-for-the-t-and-an-offset-without-a-colon` | `seen` |
| says no age | `an-as-of-a-minute-ahead-is-now` | `seen` |
| says no age | `an-as-of-a-minute-after-from-is-now` | `seen` |
| says no age | `an-as-of-ahead-gets-known-by-itself` | `seen` |
| says no age | `a-good-as-of-ends-the-unknown-age` | `seen` |
| says no age | `an-unreadable-limit-leaves-the-whole-line-as-it-is` | `seen` |
| says no age | `the-short-form-says-the-age-at-an-unreadable-limit` | `told` |
| says no age | `the-short-form-says-the-age-behind-unread` | `told` |
| says no age | `a-heard-at-a-minute-ahead-counts` | `seen` |
| says no age | `a-heard-at-more-than-a-minute-ahead` | `seen` |
| says no age | `a-heard-at-ahead-is-told-while-fresh` | `seen` |
| says no age | `a-heard-at-a-minute-after-from-counts` | `seen` |
| says no age | `a-heard-at-more-than-a-minute-after-from` | `seen` |
| says no age | `a-heard-at-ahead-counts-by-itself-later` | `readings` `seen` |
| says no age | `a-new-as-of-with-an-old-heard-at-is-not-late` | `seen` |
| says no age | `late-with-a-later-as-of-says-no-last-heard` | `seen` |
| says no age | `two-moments-that-are-the-same` | `seen` |
| says no age | `just-before-the-limit-it-is-fresh` | `seen` |
| says no age | `at-the-limit-it-is-late-by-itself` | `readings` `seen` |
| says no age | `very-late-warns` | `readings` `seen` |
| says no age | `a-new-as-of-ends-it` | `readings` `seen` |
| says no age | `a-source-heard-of-late-is-not-late` | `seen` |
| says no age | `a-source-not-heard-of-says-both` | `seen` |
| says no age | `a-quiet-source-gets-late-by-itself` | `readings` `seen` |
| says no age | `a-sign-of-life-ends-it` | `readings` `seen` |
| says no age | `from-makes-age-and-lateness-stand-still` | `readings` `seen` |
| says no age | `late-as-seen-from-another-time` | `seen` |
| says no age | `from-taken-away` | `readings` `seen` |
| says no age | `very-late-after-alone` | `readings` `seen` |
| says no age | `very-late-after-smaller-than-late-after` | `readings` `seen` |
| says no age | `a-heard-at-that-is-no-moment` | `seen` |
| says no age | `a-from-that-is-no-moment` | `seen` |
| says no age | `a-limit-that-is-no-number` | `seen` |
| says no age | `a-very-late-limit-that-is-no-number` | `seen` |
| says no age | `late-and-part` | `seen` |
| says no age | `late-and-unread` | `seen` |
| says no age | `late-and-empty` | `seen` |
| says no age | `unread-with-older-data` | `seen` `digits` |
| says no age | `why-stands-after-the-words` | `seen` |
| says no age | `the-short-form-of-a-late-figure` | `told` |
| says no age | `the-short-form-of-a-late-count` | `told` |
| says no age | `the-short-form-of-late-and-unread` | `told` |
| says no age | `a-smaller-limit-makes-it-late` | `seen` |
| says no age | `a-second-event-after-it-was-fresh` | `readings` `seen` |
| says no age | `late-while-in-the-background` | `seen` |
| says no age | `no-event-with-from` | `seen` |
| says no age | `late-and-part-is-neutral` | `seen` |
| says no age | `very-late-warns-also-with-withheld` | `seen` |
| says an age of now without as-of | `whole-says-nothing` | `seen` `takesRoom` |
| says an age of now without as-of | `part-says-how-many` | `seen` |
| says an age of now without as-of | `empty-says-that-there-is-nothing` | `seen` |
| says an age of now without as-of | `unread-says-that-it-could-not-be-read` | `seen` |
| says an age of now without as-of | `withheld-says-that-it-is-not-given` | `seen` |
| says an age of now without as-of | `reading-says-that-it-is-being-read` | `seen` |
| says an age of now without as-of | `an-unknown-word-is-unread` | `seen` |
| says an age of now without as-of | `four-words-that-are-never-alike` | `seen` |
| says an age of now without as-of | `part-without-counts` | `seen` |
| says an age of now without as-of | `part-with-used-alone` | `seen` |
| says an age of now without as-of | `part-with-of-alone` | `seen` |
| says an age of now without as-of | `part-with-a-count-that-is-no-number` | `seen` |
| says an age of now without as-of | `part-with-a-count-that-is-not-whole` | `seen` |
| says an age of now without as-of | `part-with-a-count-below-nothing` | `seen` |
| says an age of now without as-of | `part-with-more-used-than-there-are` | `seen` |
| says an age of now without as-of | `part-with-all-of-them` | `seen` |
| says an age of now without as-of | `part-with-none-used` | `seen` |
| says an age of now without as-of | `counts-belong-to-part-alone` | `seen` |
| says an age of now without as-of | `counts-that-change` | `readings` `seen` |
| says an age of now without as-of | `a-state-that-changes` | `readings` `seen` `takesRoom` |
| says an age of now without as-of | `a-state-taken-away-is-whole` | `readings` `seen` `takesRoom` |
| says an age of now without as-of | `the-words-in-german` | `seen` |
| says an age of now without as-of | `an-empty-state-is-unread` | `seen` |
| says an age of now without as-of | `an-empty-state-with-counts-is-unread` | `seen` |
| says an age of now without as-of | `the-property-set-to-null-is-unread` | `readings` `seen` |
| says an age of now without as-of | `the-property-set-to-undefined-is-unread` | `readings` `seen` |
| says an age of now without as-of | `used-without-a-state-is-part` | `seen` |
| says an age of now without as-of | `of-without-a-state-is-part` | `seen` |
| says an age of now without as-of | `counts-without-a-state-are-part` | `seen` |
| says an age of now without as-of | `whole-with-fewer-used-is-part` | `seen` `told` |
| says an age of now without as-of | `whole-again-when-the-counts-agree` | `readings` `seen` |
| says an age of now without as-of | `whole-with-all-of-them-used-tells-nothing` | `seen` |
| says an age of now without as-of | `whole-with-more-used-than-there-are-stays-whole` | `seen` |
| says an age of now without as-of | `whole-with-one-count-alone-tells-nothing` | `seen` |
| says an age of now without as-of | `whole-with-a-count-that-cannot-be-read-stays-whole` | `seen` |
| says an age of now without as-of | `whole-taken-away-from-counts-is-part` | `readings` `seen` |
| says an age of now without as-of | `without-as-of-nothing-of-the-age` | `seen` |
| says an age of now without as-of | `as-of-taken-away-without-a-limit` | `seen` `takesRoom` |
| says an age of now without as-of | `no-age-is-asked-of-unread-reading-or-withheld` | `seen` |
| says an age of now without as-of | `an-unreadable-limit-asks-no-age-of-unread-reading-or-withheld` | `seen` |
| says an age of now without as-of | `a-readable-limit-of-two-is-met-by-heard-at` | `seen` |
| says an age of now without as-of | `heard-of-with-no-as-of` | `readings` `seen` |
| says an age of now without as-of | `why-is-text` | `readings` `seen` |
| says an age of now without as-of | `why-alone-with-whole` | `seen` |
| says an age of now without as-of | `why-taken-away` | `readings` `seen` |
| says an age of now without as-of | `for-describes-the-thing` | `described` `seen` |
| says an age of now without as-of | `for-describes-each-of-two-things` | `described` |
| says an age of now without as-of | `a-description-of-the-page-stays-before` | `described` |
| says an age of now without as-of | `for-taken-away-leaves-the-description-of-the-page` | `readings` |
| says an age of now without as-of | `the-description-follows-the-line` | `readings` `described` |
| says an age of now without as-of | `two-lines-for-one-thing` | `described` |
| says an age of now without as-of | `the-first-line-keeps-its-place` | `described` |
| says an age of now without as-of | `the-thing-drawn-anew` | `readings` `described` |
| says an age of now without as-of | `the-thing-that-comes-later` | `described` |
| says an age of now without as-of | `for-names-nothing` | `seen` |
| says an age of now without as-of | `the-short-form-of-a-count` | `told` |
| says an age of now without as-of | `the-short-form-of-unread` | `told` `described` |
| says an age of now without as-of | `the-short-form-taken-away` | `seen` |
| says an age of now without as-of | `unread-shows-no-figure` | `seen` `told` |
| says an age of now without as-of | `a-change-is-not-said` | `seen` |
| says an age of now without as-of | `unread-warns` | `seen` |
| says an age of now without as-of | `part-is-neutral` | `seen` |
| says an age of now without as-of | `words-that-never-warn` | `seen` |
| says an age of now without as-of | `long-words` | `seen` |
| says an age of now without as-of | `long-words-in-the-short-form` | `told` |
| rounds the age | `the-words-in-german` | `seen` |
| rounds the age | `the-age-is-cut-not-rounded` | `seen` |
| rounds the age | `a-heard-at-a-minute-after-from-counts` | `seen` |
| rounds the age | `a-heard-at-more-than-a-minute-after-from` | `seen` |
| rounds the age | `late-with-a-later-as-of-says-no-last-heard` | `seen` |
| rounds the age | `two-moments-that-are-the-same` | `seen` |
| rounds the age | `an-unknown-as-of-is-judged-by-heard-at` | `seen` |
| rounds the age | `just-before-the-limit-it-is-fresh` | `seen` |
| rounds the age | `at-the-limit-it-is-late-by-itself` | `readings` |
| rounds the age | `very-late-warns` | `readings` |
| rounds the age | `a-source-not-heard-of-says-both` | `seen` |
| rounds the age | `a-sign-of-life-ends-it` | `readings` |
| rounds the age | `late-as-seen-from-another-time` | `seen` |
| rounds the age | `very-late-after-alone` | `readings` |
| rounds the age | `very-late-after-smaller-than-late-after` | `readings` |
| rounds the age | `the-short-form-of-unread-late-and-unknown` | `told` |
| rounds the age | `late-while-in-the-background` | `seen` |
| rounds the age | `no-event-with-from` | `seen` |
| does not count the age on | `the-age-counts-on` | `seen` |
| does not count the age on | `an-as-of-ahead-gets-known-by-itself` | `seen` `tone` |
| does not count the age on | `the-age-in-the-short-form-counts-on` | `seen` |
| does not count the age on | `a-heard-at-ahead-counts-by-itself-later` | `seen` |
| does not count the age on | `an-unknown-as-of-gets-late-by-heard-at` | `seen` |
| does not count the age on | `at-the-limit-it-is-late-by-itself` | `seen` |
| does not count the age on | `very-late-warns` | `seen` |
| does not count the age on | `a-quiet-source-gets-late-by-itself` | `seen` |
| does not count the age on | `heard-of-with-no-as-of` | `seen` |
| does not count the age on | `very-late-after-alone` | `seen` |
| does not count the age on | `very-late-after-smaller-than-late-after` | `seen` |
| does not count the age on | `a-second-event-after-it-was-fresh` | `seen` |
| does not count the age on | `late-while-in-the-background` | `seen` |
| takes only a T between the date and the time | `a-blank-for-the-t-and-an-offset-without-a-colon` | `seen` `warned` |
| takes only an offset with a colon | `a-blank-for-the-t-and-an-offset-without-a-colon` | `seen` `warned` |
| takes small letters | `small-letters-are-no-moment` | `seen` `tone` `warned` |
| takes a time without a zone | `a-time-without-a-zone-is-no-moment` | `seen` `tone` `events` `warned` |
| takes a time without a zone | `a-day-alone-is-no-moment` | `seen` `digits` `warned` |
| takes a time without a zone | `a-heard-at-that-is-no-moment` | `seen` `events` `warned` |
| takes a time without a zone | `a-from-that-is-no-moment` | `seen` `events` |
| does not tell of a time that is no moment | `small-letters-are-no-moment` | `warned` |
| does not tell of a time that is no moment | `a-time-without-a-zone-is-no-moment` | `warned` |
| does not tell of a time that is no moment | `a-day-alone-is-no-moment` | `warned` |
| does not tell of a time that is no moment | `an-empty-as-of` | `warned` |
| does not tell of a time that is no moment | `an-unknown-as-of-is-judged-by-heard-at` | `warned` |
| does not tell of a time that is no moment | `a-heard-at-that-is-no-moment` | `warned` |
| does not tell of a time that is no moment | `a-from-that-is-no-moment` | `warned` |
| is never late | `the-words-in-german` | `seen` |
| is never late | `the-language-changes` | `readings` `seen` |
| is never late | `as-of-taken-away` | `readings` |
| is never late | `a-blank-for-the-t-and-an-offset-without-a-colon` | `seen` |
| is never late | `a-heard-at-more-than-a-minute-ahead` | `seen` `events` |
| is never late | `a-heard-at-more-than-a-minute-after-from` | `seen` |
| is never late | `a-heard-at-ahead-counts-by-itself-later` | `readings` |
| is never late | `late-with-a-later-as-of-says-no-last-heard` | `seen` `events` |
| is never late | `two-moments-that-are-the-same` | `seen` |
| is never late | `an-unknown-as-of-is-judged-by-heard-at` | `seen` `events` |
| is never late | `an-unknown-as-of-gets-late-by-heard-at` | `seen` `events` |
| is never late | `at-the-limit-it-is-late-by-itself` | `seen` |
| is never late | `very-late-warns` | `readings` `seen` `tone` `toneWithoutColour` |
| is never late | `a-new-as-of-ends-it` | `readings` |
| is never late | `a-source-not-heard-of-says-both` | `seen` `events` |
| is never late | `a-quiet-source-gets-late-by-itself` | `seen` `events` |
| is never late | `a-sign-of-life-ends-it` | `readings` |
| is never late | `heard-of-with-no-as-of` | `seen` `events` |
| is never late | `late-as-seen-from-another-time` | `seen` |
| is never late | `from-taken-away` | `seen` `events` |
| is never late | `very-late-after-alone` | `seen` `tone` |
| is never late | `very-late-after-smaller-than-late-after` | `seen` `tone` |
| is never late | `a-heard-at-that-is-no-moment` | `seen` `events` |
| is never late | `a-from-that-is-no-moment` | `seen` `events` |
| is never late | `a-very-late-limit-that-is-no-number` | `seen` |
| is never late | `late-and-part` | `seen` |
| is never late | `late-and-unread` | `seen` |
| is never late | `late-and-empty` | `seen` |
| is never late | `the-short-form-of-a-late-figure` | `seen` `mark` `told` |
| is never late | `the-short-form-of-a-late-count` | `seen` `told` |
| is never late | `the-short-form-of-late-and-unread` | `seen` `told` |
| is never late | `the-short-form-of-unread-late-and-unknown` | `seen` `told` |
| is never late | `one-event-at-the-limit-and-no-more` | `readings` `events` |
| is never late | `one-event-when-late-from-the-start` | `events` |
| is never late | `a-setting-that-makes-it-late` | `events` |
| is never late | `a-smaller-limit-makes-it-late` | `seen` `events` |
| is never late | `very-late-sends-no-second-event` | `readings` `tone` `events` |
| is never late | `a-second-event-after-it-was-fresh` | `readings` `seen` `events` |
| is never late | `late-while-in-the-background` | `seen` `events` |
| is never late | `twenty-lines-in-one-turn` | `events` |
| is never late | `no-event-with-from` | `seen` |
| is never late | `the-event-comes-after-the-change` | `events` |
| is never late | `a-line-drawn-anew-sends-again` | `readings` `events` |
| is never late | `a-listener-that-draws-anew-ends` | `events` `apart` |
| is never late | `late-and-part-is-neutral` | `seen` |
| is never late | `very-late-warns-also-with-withheld` | `seen` `tone` `toneWithoutColour` |
| is late ten seconds early | `an-unknown-as-of-gets-late-by-heard-at` | `readings` |
| is late ten seconds early | `just-before-the-limit-it-is-fresh` | `seen` `events` |
| is late ten seconds early | `at-the-limit-it-is-late-by-itself` | `readings` |
| is late ten seconds early | `very-late-warns` | `readings` |
| is late ten seconds early | `a-quiet-source-gets-late-by-itself` | `readings` |
| is late ten seconds early | `heard-of-with-no-as-of` | `readings` |
| is late ten seconds early | `very-late-after-alone` | `readings` |
| is late ten seconds early | `very-late-after-smaller-than-late-after` | `readings` |
| is late ten seconds early | `one-event-at-the-limit-and-no-more` | `readings` |
| is late ten seconds after the limit | `an-unknown-as-of-gets-late-by-heard-at` | `seen` `events` |
| is late ten seconds after the limit | `at-the-limit-it-is-late-by-itself` | `seen` |
| is late ten seconds after the limit | `very-late-warns` | `tone` `toneWithoutColour` |
| is late ten seconds after the limit | `a-quiet-source-gets-late-by-itself` | `seen` `events` |
| is late ten seconds after the limit | `heard-of-with-no-as-of` | `seen` `events` |
| is late ten seconds after the limit | `very-late-after-alone` | `seen` `tone` |
| is late ten seconds after the limit | `very-late-after-smaller-than-late-after` | `seen` `tone` |
| is late ten seconds after the limit | `one-event-at-the-limit-and-no-more` | `readings` |
| is late ten seconds after the limit | `very-late-sends-no-second-event` | `tone` |
| does not become late by itself | `an-unknown-as-of-gets-late-by-heard-at` | `seen` `events` |
| does not become late by itself | `at-the-limit-it-is-late-by-itself` | `seen` |
| does not become late by itself | `very-late-warns` | `tone` `toneWithoutColour` |
| does not become late by itself | `a-quiet-source-gets-late-by-itself` | `seen` `events` |
| does not become late by itself | `heard-of-with-no-as-of` | `seen` `events` |
| does not become late by itself | `very-late-after-alone` | `seen` `tone` |
| does not become late by itself | `very-late-after-smaller-than-late-after` | `seen` `tone` |
| does not become late by itself | `one-event-at-the-limit-and-no-more` | `readings` `events` |
| does not become late by itself | `very-late-sends-no-second-event` | `tone` |
| does not become late by itself | `a-second-event-after-it-was-fresh` | `seen` `events` |
| does not become late by itself | `late-while-in-the-background` | `seen` `events` |
| does not look again after the background | `late-while-in-the-background` | `seen` `events` |
| stays late at a new as-of | `as-of-taken-away` | `seen` |
| stays late at a new as-of | `a-heard-at-ahead-counts-by-itself-later` | `seen` |
| stays late at a new as-of | `a-new-as-of-ends-it` | `seen` |
| stays late at a new as-of | `a-sign-of-life-ends-it` | `seen` |
| stays late at a new as-of | `a-second-event-after-it-was-fresh` | `readings` `events` |
| warns as soon as it is late | `at-the-limit-it-is-late-by-itself` | `tone` |
| warns as soon as it is late | `very-late-warns` | `readings` |
| warns as soon as it is late | `a-very-late-limit-that-is-no-number` | `tone` |
| warns as soon as it is late | `late-and-part-is-neutral` | `tone` |
| warns as soon as it is late | `unsettled-and-late` | `tone` |
| never warns | `very-late-warns` | `tone` `toneWithoutColour` |
| never warns | `a-new-as-of-ends-it` | `readings` |
| never warns | `very-late-after-alone` | `tone` |
| never warns | `very-late-after-smaller-than-late-after` | `tone` |
| never warns | `very-late-sends-no-second-event` | `tone` |
| never warns | `very-late-warns-also-with-withheld` | `tone` `toneWithoutColour` |
| counts late from as-of although heard-at is set | `a-heard-at-a-minute-ahead-counts` | `seen` `events` |
| counts late from as-of although heard-at is set | `a-heard-at-a-minute-after-from-counts` | `seen` |
| counts late from as-of although heard-at is set | `a-heard-at-ahead-counts-by-itself-later` | `seen` |
| counts late from as-of although heard-at is set | `a-source-heard-of-late-is-not-late` | `seen` `events` |
| counts late from as-of although heard-at is set | `a-quiet-source-gets-late-by-itself` | `readings` |
| counts late from as-of although heard-at is set | `a-sign-of-life-ends-it` | `seen` |
| shows the age of heard-at | `the-words-in-german` | `seen` |
| shows the age of heard-at | `a-blank-for-the-t-and-an-offset-without-a-colon` | `seen` |
| shows the age of heard-at | `a-readable-limit-of-two-is-met-by-heard-at` | `seen` |
| shows the age of heard-at | `a-heard-at-a-minute-ahead-counts` | `seen` |
| shows the age of heard-at | `a-heard-at-a-minute-after-from-counts` | `seen` |
| shows the age of heard-at | `a-heard-at-ahead-counts-by-itself-later` | `seen` |
| shows the age of heard-at | `a-new-as-of-with-an-old-heard-at-is-not-late` | `seen` |
| shows the age of heard-at | `late-with-a-later-as-of-says-no-last-heard` | `seen` |
| shows the age of heard-at | `a-source-heard-of-late-is-not-late` | `seen` |
| shows the age of heard-at | `a-source-not-heard-of-says-both` | `seen` |
| shows the age of heard-at | `a-quiet-source-gets-late-by-itself` | `readings` `seen` |
| shows the age of heard-at | `a-sign-of-life-ends-it` | `readings` `seen` |
| shows the age of heard-at | `heard-of-with-no-as-of` | `readings` `seen` |
| does not say when it was last heard | `the-words-in-german` | `seen` |
| does not say when it was last heard | `a-blank-for-the-t-and-an-offset-without-a-colon` | `seen` |
| does not say when it was last heard | `an-unknown-as-of-is-judged-by-heard-at` | `seen` |
| does not say when it was last heard | `an-unknown-as-of-gets-late-by-heard-at` | `seen` |
| does not say when it was last heard | `a-source-not-heard-of-says-both` | `seen` |
| does not say when it was last heard | `a-quiet-source-gets-late-by-itself` | `seen` |
| does not say when it was last heard | `a-sign-of-life-ends-it` | `readings` |
| does not say when it was last heard | `heard-of-with-no-as-of` | `seen` |
| does not say when it was last heard | `the-short-form-of-unread-late-and-unknown` | `told` |
| says when it was heard although it is not late | `a-source-heard-of-cannot-be-judged-by-an-unreadable-limit` | `seen` |
| says when it was heard although it is not late | `a-readable-limit-of-two-is-met-by-heard-at` | `seen` |
| says when it was heard although it is not late | `a-heard-at-a-minute-ahead-counts` | `seen` |
| says when it was heard although it is not late | `a-heard-at-a-minute-after-from-counts` | `seen` |
| says when it was heard although it is not late | `a-heard-at-ahead-counts-by-itself-later` | `seen` |
| says when it was heard although it is not late | `an-unknown-as-of-with-a-fresh-heard-at` | `seen` |
| says when it was heard although it is not late | `an-unknown-as-of-gets-late-by-heard-at` | `readings` |
| says when it was heard although it is not late | `a-source-heard-of-late-is-not-late` | `seen` |
| says when it was heard although it is not late | `a-quiet-source-gets-late-by-itself` | `readings` |
| says when it was heard although it is not late | `a-sign-of-life-ends-it` | `seen` |
| says when it was heard although it is not late | `heard-of-with-no-as-of` | `readings` |
| says nothing of heard-at without as-of | `an-unknown-as-of-is-judged-by-heard-at` | `seen` |
| says nothing of heard-at without as-of | `an-unknown-as-of-gets-late-by-heard-at` | `seen` |
| says nothing of heard-at without as-of | `heard-of-with-no-as-of` | `seen` |
| says nothing of heard-at without as-of | `the-short-form-of-unread-late-and-unknown` | `told` |
| does not read from | `an-as-of-a-minute-after-from-is-now` | `seen` |
| does not read from | `an-as-of-more-than-a-minute-after-from` | `seen` `tone` `warned` |
| does not read from | `a-heard-at-a-minute-after-from-counts` | `seen` |
| does not read from | `a-heard-at-more-than-a-minute-after-from` | `seen` `warned` |
| does not read from | `from-makes-age-and-lateness-stand-still` | `readings` `seen` `events` |
| does not read from | `late-as-seen-from-another-time` | `seen` `events` |
| does not read from | `from-taken-away` | `readings` |
| does not read from | `a-from-that-is-no-moment` | `warned` |
| does not read from | `no-event-with-from` | `seen` `events` |
| keeps from after it is taken away | `from-taken-away` | `seen` `events` |
| keeps from after it is taken away | `a-from-that-is-no-moment` | `seen` `events` |
| ignores very-late-after without late-after | `a-very-late-limit-without-a-moment` | `seen` `tone` |
| ignores very-late-after without late-after | `very-late-after-alone` | `seen` `tone` |
| takes late-after although very-late-after is smaller | `very-late-after-smaller-than-late-after` | `seen` |
| does not tell of limits that do not fit | `very-late-after-alone` | `warned` |
| does not tell of limits that do not fit | `very-late-after-smaller-than-late-after` | `warned` |
| takes a limit that is no number for 0 | `a-source-heard-of-cannot-be-judged-by-an-unreadable-limit` | `seen` `tone` |
| takes a limit that is no number for 0 | `an-unreadable-limit-leaves-the-whole-line-as-it-is` | `seen` `events` |
| takes a limit that is no number for 0 | `the-short-form-says-the-age-at-an-unreadable-limit` | `seen` `told` |
| takes a limit that is no number for 0 | `the-short-form-says-the-age-alone-with-whole` | `seen` `tone` |
| takes a limit that is no number for 0 | `the-short-form-says-the-age-behind-unread` | `seen` `told` |
| takes a limit that is no number for 0 | `a-readable-very-late-limit-counts-alone` | `seen` |
| takes a limit that is no number for 0 | `a-readable-late-limit-counts-alone` | `seen` |
| takes a limit that is no number for 0 | `a-readable-limit-of-two-is-met-by-heard-at` | `seen` `tone` |
| takes a limit that is no number for 0 | `a-limit-that-can-be-read-again-ends-the-age-in-the-short-form` | `readings` |
| takes a limit that is no number for 0 | `a-limit-taken-away-ends-the-age-in-the-short-form` | `readings` |
| takes a limit that is no number for 0 | `the-age-in-the-short-form-counts-on` | `readings` `seen` |
| takes a limit that is no number for 0 | `a-limit-that-is-no-number` | `seen` `events` |
| takes a limit that is no number for 0 | `a-very-late-limit-that-is-no-number` | `tone` |
| does not tell of a limit that is no number | `an-unreadable-limit-asks-no-age-of-unread-reading-or-withheld` | `warned` |
| does not tell of a limit that is no number | `an-unreadable-limit-leaves-the-whole-line-as-it-is` | `warned` |
| does not tell of a limit that is no number | `the-short-form-says-the-age-at-an-unreadable-limit` | `warned` |
| does not tell of a limit that is no number | `the-short-form-says-the-age-alone-with-whole` | `warned` |
| does not tell of a limit that is no number | `a-readable-late-limit-counts-alone` | `warned` |
| does not tell of a limit that is no number | `a-readable-limit-of-two-is-met-by-heard-at` | `warned` |
| does not tell of a limit that is no number | `a-limit-that-is-no-number` | `warned` |
| does not tell of a limit that is no number | `a-very-late-limit-that-is-no-number` | `warned` |
| does not tell of a heard-at that is no moment | `a-heard-at-that-is-no-moment` | `warned` |
| takes a heard-at that is no moment for a sign of life | `a-heard-at-that-is-no-moment` | `seen` `events` |
| does not tell of a from that is no moment | `a-from-that-is-no-moment` | `warned` |
| sends nothing when from is no moment | `a-from-that-is-no-moment` | `events` |
| says late in place of what is there | `the-words-in-german` | `seen` |
| says late in place of what is there | `the-language-changes` | `readings` `seen` |
| says late in place of what is there | `late-and-part` | `seen` |
| says late in place of what is there | `late-and-unread` | `seen` |
| says late in place of what is there | `late-and-empty` | `seen` |
| says late in place of what is there | `the-short-form-of-a-late-count` | `told` |
| says late in place of what is there | `the-short-form-of-late-and-unread` | `told` |
| says late in place of what is there | `the-short-form-of-unread-late-and-unknown` | `told` |
| says late in place of what is there | `late-and-part-is-neutral` | `seen` |
| says late in place of what is there | `very-late-warns-also-with-withheld` | `seen` |
| does not say late beside what is there | `the-words-in-german` | `seen` |
| does not say late beside what is there | `the-language-changes` | `readings` `seen` |
| does not say late beside what is there | `late-and-part` | `seen` |
| does not say late beside what is there | `late-and-unread` | `seen` |
| does not say late beside what is there | `late-and-empty` | `seen` |
| does not say late beside what is there | `the-short-form-of-a-late-count` | `told` |
| does not say late beside what is there | `the-short-form-of-late-and-unread` | `told` |
| does not say late beside what is there | `the-short-form-of-unread-late-and-unknown` | `told` |
| does not say late beside what is there | `late-and-part-is-neutral` | `seen` |
| does not say late beside what is there | `very-late-warns-also-with-withheld` | `seen` |
| drops the age of unread data | `the-language-changes` | `readings` `seen` |
| drops the age of unread data | `the-short-form-says-the-age-behind-unread` | `told` |
| drops the age of unread data | `late-and-unread` | `seen` |
| drops the age of unread data | `unread-with-older-data` | `seen` `digits` |
| drops the age of unread data | `the-short-form-of-late-and-unread` | `told` |
| does not show why | `why-stands-after-the-words` | `seen` |
| does not show why | `why-is-text` | `readings` `seen` |
| does not show why | `why-alone-with-whole` | `seen` `takesRoom` |
| does not show why | `why-taken-away` | `readings` |
| does not show why | `the-short-form-of-a-count` | `told` |
| does not show why | `the-short-form-of-unread` | `told` `described` |
| does not show why | `the-short-form-taken-away` | `seen` |
| does not show why | `a-change-is-not-said` | `seen` |
| does not show why | `long-words` | `seen` |
| does not show why | `long-words-in-the-short-form` | `told` |
| shows why before the words | `why-stands-after-the-words` | `seen` |
| shows why before the words | `why-is-text` | `readings` `seen` |
| shows why before the words | `why-taken-away` | `readings` |
| shows why before the words | `the-short-form-of-a-count` | `told` |
| shows why before the words | `the-short-form-of-unread` | `told` `described` |
| shows why before the words | `the-short-form-taken-away` | `seen` |
| shows why before the words | `a-change-is-not-said` | `seen` |
| shows why before the words | `long-words` | `seen` |
| shows why before the words | `long-words-in-the-short-form` | `told` |
| reads why as markup | `why-is-text` | `readings` `seen` `noElement` |
| keeps why after it is taken away | `why-taken-away` | `seen` |
| shows why only beside other words | `why-alone-with-whole` | `seen` `takesRoom` |
| shows why only beside other words | `tone-warning-on-every-state` | `seen` `described` |
| shows why only beside other words | `tone-error-on-every-state` | `seen` `described` |
| describes nothing | `for-describes-the-thing` | `described` |
| describes nothing | `for-describes-each-of-two-things` | `described` |
| describes nothing | `a-description-of-the-page-stays-before` | `described` |
| describes nothing | `for-taken-away-leaves-the-description-of-the-page` | `readings` |
| describes nothing | `the-description-follows-the-line` | `readings` |
| describes nothing | `two-lines-for-one-thing` | `described` |
| describes nothing | `the-first-line-keeps-its-place` | `described` |
| describes nothing | `the-thing-drawn-anew` | `readings` `described` |
| describes nothing | `the-thing-that-comes-later` | `described` |
| describes nothing | `the-short-form-of-unread` | `described` |
| describes only the first of the ids | `for-describes-each-of-two-things` | `described` |
| replaces the description of the page | `a-description-of-the-page-stays-before` | `described` |
| replaces the description of the page | `for-taken-away-leaves-the-description-of-the-page` | `readings` |
| puts its words before the description of the page | `a-description-of-the-page-stays-before` | `described` |
| puts its words before the description of the page | `for-taken-away-leaves-the-description-of-the-page` | `readings` |
| takes the whole description away with for | `for-taken-away-leaves-the-description-of-the-page` | `described` |
| keeps the description after for is taken away | `for-taken-away-leaves-the-description-of-the-page` | `described` |
| keeps the first words in the description | `the-description-follows-the-line` | `readings` `described` |
| lets the last line replace the others | `two-lines-for-one-thing` | `described` |
| lets the last line replace the others | `the-first-line-keeps-its-place` | `described` |
| puts the line that changed last | `the-first-line-keeps-its-place` | `described` |
| does not find a thing drawn anew | `the-thing-drawn-anew` | `described` |
| does not find a thing that comes later | `the-thing-that-comes-later` | `described` |
| does not tell of a for that names nothing | `for-names-nothing` | `warned` |
| does not tell of a for that names plain text | `for-names-plain-text` | `warned` |
| describes plain text | `for-names-plain-text` | `described` |
| shows the whole line in the short form | `the-short-form-says-the-age-behind-unread` | `seen` |
| shows the whole line in the short form | `a-readable-very-late-limit-counts-alone` | `seen` |
| shows the whole line in the short form | `a-readable-late-limit-counts-alone` | `seen` |
| shows the whole line in the short form | `a-limit-that-can-be-read-again-ends-the-age-in-the-short-form` | `seen` |
| shows the whole line in the short form | `a-limit-taken-away-ends-the-age-in-the-short-form` | `seen` |
| shows the whole line in the short form | `the-short-form-of-a-count` | `seen` |
| shows the whole line in the short form | `the-short-form-of-a-late-figure` | `seen` |
| shows the whole line in the short form | `the-short-form-of-a-late-count` | `seen` |
| shows the whole line in the short form | `the-short-form-of-late-and-unread` | `seen` |
| shows the whole line in the short form | `the-short-form-of-unread-late-and-unknown` | `seen` |
| shows the whole line in the short form | `the-short-form-of-unread` | `seen` |
| shows the whole line in the short form | `the-short-form-taken-away` | `readings` |
| shows the whole line in the short form | `long-words-in-the-short-form` | `seen` |
| shows why in the short form | `the-short-form-of-a-count` | `seen` |
| shows why in the short form | `the-short-form-of-unread` | `seen` |
| shows why in the short form | `the-short-form-taken-away` | `readings` |
| shows why in the short form | `long-words-in-the-short-form` | `seen` |
| draws no mark in the short form | `the-short-form-says-the-age-at-an-unreadable-limit` | `mark` |
| draws no mark in the short form | `the-short-form-says-the-age-alone-with-whole` | `mark` |
| draws no mark in the short form | `the-short-form-of-a-count` | `mark` |
| draws no mark in the short form | `the-short-form-of-a-late-figure` | `mark` |
| draws no mark in the short form | `the-short-form-of-a-late-count` | `mark` |
| draws no mark in the short form | `the-short-form-of-late-and-unread` | `mark` |
| draws no mark in the short form | `the-short-form-of-an-unknown-age` | `mark` |
| draws no mark in the short form | `the-short-form-of-a-count-with-an-unknown-age` | `mark` |
| draws no mark in the short form | `the-short-form-of-unread-late-and-unknown` | `mark` |
| draws no mark in the short form | `the-short-form-of-unread` | `mark` |
| tells only the short form | `the-short-form-says-the-age-behind-unread` | `told` |
| tells only the short form | `the-short-form-of-a-count` | `told` |
| tells only the short form | `the-short-form-of-a-late-figure` | `told` |
| tells only the short form | `the-short-form-of-a-late-count` | `told` |
| tells only the short form | `the-short-form-of-late-and-unread` | `told` |
| tells only the short form | `the-short-form-of-unread-late-and-unknown` | `told` |
| tells only the short form | `the-short-form-of-unread` | `told` `described` |
| tells only the short form | `long-words-in-the-short-form` | `told` |
| describes with the short form | `the-short-form-of-unread` | `described` |
| keeps the short form | `the-short-form-taken-away` | `seen` |
| drops late in the short form when something is missing | `the-short-form-of-a-late-count` | `seen` |
| drops late in the short form when something is missing | `the-short-form-of-late-and-unread` | `seen` |
| drops late in the short form when something is missing | `the-short-form-of-unread-late-and-unknown` | `seen` |
| drops late in the short form when something is missing | `unsettled-and-late-in-the-short-form` | `seen` |
| drops what is there in the short form when late | `the-short-form-of-a-late-count` | `seen` |
| drops what is there in the short form when late | `the-short-form-of-late-and-unread` | `seen` |
| drops what is there in the short form when late | `the-short-form-of-unread-late-and-unknown` | `seen` |
| drops what is there in the short form when late | `unsettled-and-late-in-the-short-form` | `seen` |
| draws a mark for each word of the short form | `the-short-form-says-the-age-at-an-unreadable-limit` | `mark` |
| draws a mark for each word of the short form | `the-short-form-of-a-late-count` | `mark` |
| draws a mark for each word of the short form | `the-short-form-of-late-and-unread` | `mark` |
| draws a mark for each word of the short form | `the-short-form-of-a-count-with-an-unknown-age` | `mark` |
| draws a mark for each word of the short form | `the-short-form-of-unread-late-and-unknown` | `mark` |
| draws a mark for each word of the short form | `what-in-the-short-form` | `mark` |
| shows the counts with unread data | `an-empty-state-with-counts-is-unread` | `seen` `digits` |
| shows the counts with unread data | `unread-shows-no-figure` | `seen` `digits` `told` |
| shows the counts with unread data | `what-says-nothing-in-other-states` | `seen` |
| writes a zero where the figure would stand | `unread-says-that-it-could-not-be-read` | `seen` |
| writes a zero where the figure would stand | `an-unknown-word-is-unread` | `seen` |
| writes a zero where the figure would stand | `four-words-that-are-never-alike` | `seen` `digits` |
| writes a zero where the figure would stand | `a-state-that-changes` | `readings` |
| writes a zero where the figure would stand | `a-state-taken-away-is-whole` | `readings` |
| writes a zero where the figure would stand | `the-words-in-german` | `seen` |
| writes a zero where the figure would stand | `an-empty-state-is-unread` | `seen` |
| writes a zero where the figure would stand | `an-empty-state-with-counts-is-unread` | `seen` `digits` |
| writes a zero where the figure would stand | `the-property-set-to-null-is-unread` | `seen` |
| writes a zero where the figure would stand | `the-property-set-to-undefined-is-unread` | `seen` |
| writes a zero where the figure would stand | `no-age-is-asked-of-unread-reading-or-withheld` | `seen` |
| writes a zero where the figure would stand | `an-unreadable-limit-asks-no-age-of-unread-reading-or-withheld` | `seen` |
| writes a zero where the figure would stand | `why-is-text` | `readings` `seen` |
| writes a zero where the figure would stand | `a-description-of-the-page-stays-before` | `described` |
| writes a zero where the figure would stand | `for-taken-away-leaves-the-description-of-the-page` | `readings` |
| writes a zero where the figure would stand | `the-description-follows-the-line` | `readings` |
| writes a zero where the figure would stand | `two-lines-for-one-thing` | `described` |
| writes a zero where the figure would stand | `the-first-line-keeps-its-place` | `described` |
| writes a zero where the figure would stand | `the-thing-drawn-anew` | `readings` `described` |
| writes a zero where the figure would stand | `the-thing-that-comes-later` | `described` |
| writes a zero where the figure would stand | `the-short-form-of-unread` | `seen` `mark` `told` `described` |
| writes a zero where the figure would stand | `unread-shows-no-figure` | `seen` `digits` `told` |
| writes a zero where the figure would stand | `unread-warns` | `seen` |
| writes a zero where the figure would stand | `long-words` | `seen` |
| writes a zero where the figure would stand | `long-words-in-the-short-form` | `seen` `told` |
| says each change | `a-change-is-not-said` | `said` |
| says each change | `one-event-at-the-limit-and-no-more` | `said` |
| says each change | `one-event-when-late-from-the-start` | `said` |
| says each change | `a-setting-that-makes-it-late` | `said` |
| says each change | `late-while-in-the-background` | `said` |
| says each change | `twenty-lines-in-one-turn` | `said` |
| says each change | `no-event-with-from` | `said` |
| says that it has become late | `one-event-at-the-limit-and-no-more` | `said` |
| says that it has become late | `one-event-when-late-from-the-start` | `said` |
| says that it has become late | `a-setting-that-makes-it-late` | `said` |
| says that it has become late | `late-while-in-the-background` | `said` |
| says that it has become late | `twenty-lines-in-one-turn` | `said` |
| says that it has become late | `a-line-drawn-anew-sends-again` | `said` |
| makes the line a live region | `a-change-is-not-said` | `lineLive` |
| makes the line a live region | `one-event-at-the-limit-and-no-more` | `lineLive` |
| makes the line a live region | `twenty-lines-in-one-turn` | `lineLive` |
| sends no data-late | `a-heard-at-more-than-a-minute-ahead` | `events` |
| sends no data-late | `late-with-a-later-as-of-says-no-last-heard` | `events` |
| sends no data-late | `an-unknown-as-of-is-judged-by-heard-at` | `events` |
| sends no data-late | `an-unknown-as-of-gets-late-by-heard-at` | `events` |
| sends no data-late | `a-source-not-heard-of-says-both` | `events` |
| sends no data-late | `a-quiet-source-gets-late-by-itself` | `events` |
| sends no data-late | `heard-of-with-no-as-of` | `events` |
| sends no data-late | `from-taken-away` | `events` |
| sends no data-late | `a-heard-at-that-is-no-moment` | `events` |
| sends no data-late | `a-from-that-is-no-moment` | `events` |
| sends no data-late | `one-event-at-the-limit-and-no-more` | `readings` `events` |
| sends no data-late | `one-event-when-late-from-the-start` | `events` |
| sends no data-late | `a-setting-that-makes-it-late` | `events` |
| sends no data-late | `a-smaller-limit-makes-it-late` | `events` |
| sends no data-late | `very-late-sends-no-second-event` | `readings` `events` |
| sends no data-late | `a-second-event-after-it-was-fresh` | `readings` `events` |
| sends no data-late | `late-while-in-the-background` | `events` |
| sends no data-late | `twenty-lines-in-one-turn` | `events` |
| sends no data-late | `the-event-comes-after-the-change` | `events` |
| sends no data-late | `a-line-drawn-anew-sends-again` | `readings` `events` |
| sends no data-late | `a-listener-that-draws-anew-ends` | `events` `apart` |
| sends data-late each time the page draws | `an-unknown-as-of-gets-late-by-heard-at` | `events` |
| sends data-late each time the page draws | `a-quiet-source-gets-late-by-itself` | `events` |
| sends data-late each time the page draws | `heard-of-with-no-as-of` | `events` |
| sends data-late each time the page draws | `one-event-at-the-limit-and-no-more` | `readings` `events` |
| sends data-late each time the page draws | `one-event-when-late-from-the-start` | `events` |
| sends data-late each time the page draws | `very-late-sends-no-second-event` | `events` |
| sends data-late each time the page draws | `a-second-event-after-it-was-fresh` | `events` |
| sends data-late each time the page draws | `late-while-in-the-background` | `events` |
| sends data-late each time the page draws | `twenty-lines-in-one-turn` | `events` |
| sends data-late each time the page draws | `a-line-drawn-anew-sends-again` | `events` |
| sends data-late each time the page draws | `a-listener-that-draws-anew-ends` | `events` `apart` |
| sends data-late once in its life | `a-second-event-after-it-was-fresh` | `events` |
| sends nothing when a setting makes it late | `a-heard-at-more-than-a-minute-ahead` | `events` |
| sends nothing when a setting makes it late | `late-with-a-later-as-of-says-no-last-heard` | `events` |
| sends nothing when a setting makes it late | `an-unknown-as-of-is-judged-by-heard-at` | `events` |
| sends nothing when a setting makes it late | `a-source-not-heard-of-says-both` | `events` |
| sends nothing when a setting makes it late | `from-taken-away` | `events` |
| sends nothing when a setting makes it late | `a-heard-at-that-is-no-moment` | `events` |
| sends nothing when a setting makes it late | `a-from-that-is-no-moment` | `events` |
| sends nothing when a setting makes it late | `one-event-when-late-from-the-start` | `events` |
| sends nothing when a setting makes it late | `a-setting-that-makes-it-late` | `events` |
| sends nothing when a setting makes it late | `a-smaller-limit-makes-it-late` | `events` |
| sends nothing when a setting makes it late | `very-late-sends-no-second-event` | `readings` `events` |
| sends nothing when a setting makes it late | `a-second-event-after-it-was-fresh` | `readings` `events` |
| sends nothing when a setting makes it late | `twenty-lines-in-one-turn` | `events` |
| sends nothing when a setting makes it late | `the-event-comes-after-the-change` | `events` |
| sends nothing when a setting makes it late | `a-line-drawn-anew-sends-again` | `readings` `events` |
| sends nothing when a setting makes it late | `a-listener-that-draws-anew-ends` | `events` `apart` |
| sends nothing when it becomes late by itself | `an-unknown-as-of-gets-late-by-heard-at` | `events` |
| sends nothing when it becomes late by itself | `a-quiet-source-gets-late-by-itself` | `events` |
| sends nothing when it becomes late by itself | `heard-of-with-no-as-of` | `events` |
| sends nothing when it becomes late by itself | `one-event-at-the-limit-and-no-more` | `readings` `events` |
| sends nothing when it becomes late by itself | `a-second-event-after-it-was-fresh` | `events` |
| sends nothing when it becomes late by itself | `late-while-in-the-background` | `events` |
| sends an event that does not bubble | `a-heard-at-more-than-a-minute-ahead` | `events` |
| sends an event that does not bubble | `late-with-a-later-as-of-says-no-last-heard` | `events` |
| sends an event that does not bubble | `an-unknown-as-of-is-judged-by-heard-at` | `events` |
| sends an event that does not bubble | `an-unknown-as-of-gets-late-by-heard-at` | `events` |
| sends an event that does not bubble | `a-source-not-heard-of-says-both` | `events` |
| sends an event that does not bubble | `a-quiet-source-gets-late-by-itself` | `events` |
| sends an event that does not bubble | `heard-of-with-no-as-of` | `events` |
| sends an event that does not bubble | `from-taken-away` | `events` |
| sends an event that does not bubble | `a-heard-at-that-is-no-moment` | `events` |
| sends an event that does not bubble | `a-from-that-is-no-moment` | `events` |
| sends an event that does not bubble | `one-event-at-the-limit-and-no-more` | `readings` `events` |
| sends an event that does not bubble | `one-event-when-late-from-the-start` | `events` |
| sends an event that does not bubble | `a-setting-that-makes-it-late` | `events` |
| sends an event that does not bubble | `a-smaller-limit-makes-it-late` | `events` |
| sends an event that does not bubble | `very-late-sends-no-second-event` | `readings` `events` |
| sends an event that does not bubble | `a-second-event-after-it-was-fresh` | `readings` `events` |
| sends an event that does not bubble | `late-while-in-the-background` | `events` |
| sends an event that does not bubble | `twenty-lines-in-one-turn` | `events` |
| sends an event that does not bubble | `the-event-comes-after-the-change` | `events` |
| sends an event that does not bubble | `a-line-drawn-anew-sends-again` | `readings` `events` |
| sends an event that does not bubble | `a-listener-that-draws-anew-ends` | `events` `apart` |
| sends data-late with from | `late-as-seen-from-another-time` | `events` |
| sends data-late with from | `no-event-with-from` | `events` |
| sends one data-late for many lines | `twenty-lines-in-one-turn` | `events` |
| sends one data-late for many lines | `a-limit-and-a-total-of-0-count` | `events` |
| sends one data-late for many lines | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `events` |
| puts the words into the event | `a-heard-at-more-than-a-minute-ahead` | `events` |
| puts the words into the event | `late-with-a-later-as-of-says-no-last-heard` | `events` |
| puts the words into the event | `an-unknown-as-of-is-judged-by-heard-at` | `events` |
| puts the words into the event | `an-unknown-as-of-gets-late-by-heard-at` | `events` |
| puts the words into the event | `a-source-not-heard-of-says-both` | `events` |
| puts the words into the event | `a-quiet-source-gets-late-by-itself` | `events` |
| puts the words into the event | `heard-of-with-no-as-of` | `events` |
| puts the words into the event | `from-taken-away` | `events` |
| puts the words into the event | `a-heard-at-that-is-no-moment` | `events` |
| puts the words into the event | `a-from-that-is-no-moment` | `events` |
| puts the words into the event | `one-event-at-the-limit-and-no-more` | `readings` `events` |
| puts the words into the event | `one-event-when-late-from-the-start` | `events` |
| puts the words into the event | `a-setting-that-makes-it-late` | `events` |
| puts the words into the event | `a-smaller-limit-makes-it-late` | `events` |
| puts the words into the event | `very-late-sends-no-second-event` | `readings` `events` |
| puts the words into the event | `a-second-event-after-it-was-fresh` | `readings` `events` |
| puts the words into the event | `late-while-in-the-background` | `events` |
| puts the words into the event | `twenty-lines-in-one-turn` | `events` |
| puts the words into the event | `the-event-comes-after-the-change` | `events` |
| puts the words into the event | `a-line-drawn-anew-sends-again` | `readings` `events` |
| puts the words into the event | `a-listener-that-draws-anew-ends` | `events` |
| sends data-late again when very late | `very-late-sends-no-second-event` | `events` |
| tells a warning by colour alone | `very-late-warns` | `toneWithoutColour` |
| tells a warning by colour alone | `very-late-warns-also-with-withheld` | `toneWithoutColour` |
| tells a warning by colour alone | `tone-warning-on-every-state` | `toneWithoutColour` |
| tells a warning by colour alone | `tone-error-on-every-state` | `toneWithoutColour` |
| tells a warning by colour alone | `a-warning-tone-on-a-late-line` | `toneWithoutColour` |
| tells a warning by colour alone | `an-error-tone-on-a-very-late-line` | `toneWithoutColour` |
| tells a warning by colour alone | `a-tone-without-why-gives-the-sign-alone` | `toneWithoutColour` |
| tells a warning by colour alone | `a-tone-on-a-line-with-nothing-to-say` | `toneWithoutColour` |
| tells a warning by colour alone | `tone-in-the-short-form` | `toneWithoutColour` |
| tells a warning by colour alone | `tone-in-the-short-form-without-why` | `toneWithoutColour` |
| warns for withheld | `words-that-never-warn` | `tone` |
| warns for reading | `words-that-never-warn` | `tone` |
| warns for empty | `words-that-never-warn` | `tone` |
| warns for part | `whole-with-fewer-used-is-part` | `tone` |
| warns for part | `the-short-form-says-the-age-at-an-unreadable-limit` | `tone` |
| warns for part | `part-is-neutral` | `tone` |
| warns for part | `late-and-part-is-neutral` | `tone` |
| warns for part | `unsettled-with-fewer-used-is-part` | `tone` |
| warns for part | `the-words-of-a-weaker-tone-change-nothing` | `tone` |
| warns for part | `an-unknown-tone-word` | `tone` |
| warns for part | `an-empty-tone` | `tone` |
| warns for part | `tone-taken-away` | `tone` |
| warns for part | `the-properties-what-and-tone-are-set` | `readings` |
| does not warn for unread | `unread-warns` | `tone` `toneWithoutColour` |
| lets what is there hold over very late | `very-late-warns-also-with-withheld` | `tone` `toneWithoutColour` |
| lets a long word push the page sideways | `long-words` | `sideways` |
| lets a long word leave its place | `long-words` | `inPlace` |
| cuts a long word off | `long-words` | `cutOff` |
| keeps room when it has nothing to say | `whole-says-nothing` | `takesRoom` |
| keeps room when it has nothing to say | `a-state-that-changes` | `takesRoom` |
| keeps room when it has nothing to say | `a-state-taken-away-is-whole` | `takesRoom` |
| keeps room when it has nothing to say | `as-of-taken-away-without-a-limit` | `takesRoom` |
| takes no room for its words | `part-says-how-many` | `takesRoom` |
| takes no room for its words | `whole-with-fewer-used-is-part` | `takesRoom` |
| takes no room for its words | `the-age-is-said` | `takesRoom` |
| takes no room for its words | `why-alone-with-whole` | `takesRoom` |
| takes no room for its words | `without-script-the-words-inside-are-seen` | `takesRoom` |
| hides the words inside without script | `without-script-the-words-inside-are-seen` | `seen` `takesRoom` |
| draws its own words without script | `without-script-the-words-inside-are-seen` | `seen` |
| takes an empty state for whole | `an-empty-state-is-unread` | `seen` `warned` |
| takes an empty state for whole | `an-empty-state-with-counts-is-unread` | `seen` |
| takes an empty state for whole | `the-property-set-to-null-is-unread` | `seen` `warned` |
| takes an empty state for whole | `the-property-set-to-undefined-is-unread` | `seen` `warned` |
| does not tell of an empty state | `an-empty-state-is-unread` | `warned` |
| does not tell of an empty state | `the-property-set-to-null-is-unread` | `warned` |
| does not tell of an empty state | `the-property-set-to-undefined-is-unread` | `warned` |
| takes the attribute away at a property set to null | `the-property-set-to-null-is-unread` | `seen` `warned` |
| takes the attribute away at a property set to undefined | `the-property-set-to-undefined-is-unread` | `seen` `warned` |
| does not take used alone for part | `used-without-a-state-is-part` | `seen` `warned` |
| does not take of alone for part | `of-without-a-state-is-part` | `seen` `warned` |
| keeps whole although fewer were used | `whole-with-fewer-used-is-part` | `seen` `told` `takesRoom` |
| keeps whole although fewer were used | `whole-again-when-the-counts-agree` | `readings` `seen` |
| keeps whole although fewer were used | `what-with-whole-and-fewer-used` | `seen` `described` |
| says nothing where the age is not known | `the-words-in-german` | `seen` |
| says nothing where the age is not known | `as-of-taken-away` | `seen` `tone` |
| says nothing where the age is not known | `small-letters-are-no-moment` | `seen` `tone` |
| says nothing where the age is not known | `a-time-without-a-zone-is-no-moment` | `seen` `tone` |
| says nothing where the age is not known | `a-day-alone-is-no-moment` | `seen` |
| says nothing where the age is not known | `an-empty-as-of` | `seen` `tone` `toneWithoutColour` |
| says nothing where the age is not known | `an-as-of-more-than-a-minute-ahead` | `seen` `tone` `toneWithoutColour` |
| says nothing where the age is not known | `an-as-of-more-than-a-minute-after-from` | `seen` `tone` |
| says nothing where the age is not known | `an-as-of-ahead-gets-known-by-itself` | `readings` |
| says nothing where the age is not known | `a-good-as-of-ends-the-unknown-age` | `readings` |
| says nothing where the age is not known | `a-late-limit-without-a-moment` | `seen` `tone` |
| says nothing where the age is not known | `a-very-late-limit-without-a-moment` | `seen` `tone` |
| says nothing where the age is not known | `a-limit-without-a-moment-beside-part` | `seen` `tone` |
| says nothing where the age is not known | `a-limit-without-a-moment-beside-empty` | `seen` |
| says nothing where the age is not known | `an-unreadable-limit-without-a-moment-says-age-not-known` | `seen` `tone` |
| says nothing where the age is not known | `an-unreadable-very-late-limit-without-a-moment` | `seen` `tone` `told` |
| says nothing where the age is not known | `an-unreadable-limit-without-a-moment-beside-part` | `seen` `tone` `told` |
| says nothing where the age is not known | `an-unreadable-limit-without-a-moment-beside-empty` | `seen` `tone` |
| says nothing where the age is not known | `a-source-heard-of-cannot-be-judged-by-an-unreadable-limit` | `seen` `tone` |
| says nothing where the age is not known | `a-heard-at-ahead-is-no-moment-to-judge-by` | `seen` |
| says nothing where the age is not known | `an-unknown-as-of-is-judged-by-heard-at` | `seen` `tone` |
| says nothing where the age is not known | `an-unknown-as-of-with-a-fresh-heard-at` | `seen` |
| says nothing where the age is not known | `an-unknown-as-of-gets-late-by-heard-at` | `readings` `seen` |
| says nothing where the age is not known | `the-short-form-of-an-unknown-age` | `seen` `mark` `told` |
| says nothing where the age is not known | `the-short-form-of-a-count-with-an-unknown-age` | `seen` `told` |
| says nothing where the age is not known | `the-short-form-of-unread-late-and-unknown` | `seen` `told` |
| says nothing where the age is not known | `unsettled-asks-for-an-age-at-a-limit` | `seen` `described` `tone` |
| takes an as-of ahead for now | `an-as-of-more-than-a-minute-ahead` | `seen` `tone` `toneWithoutColour` `warned` |
| takes an as-of ahead for now | `an-as-of-more-than-a-minute-after-from` | `seen` `tone` `warned` |
| takes an as-of ahead for now | `an-as-of-ahead-gets-known-by-itself` | `readings` |
| takes an as-of ahead for now | `an-unknown-as-of-with-a-fresh-heard-at` | `seen` |
| takes a minute ahead for unknown | `an-as-of-a-minute-ahead-is-now` | `seen` `tone` `warned` |
| takes a minute ahead for unknown | `an-as-of-a-minute-after-from-is-now` | `seen` `warned` |
| allows two minutes ahead | `an-as-of-more-than-a-minute-ahead` | `seen` `tone` `toneWithoutColour` `warned` |
| allows two minutes ahead | `an-as-of-more-than-a-minute-after-from` | `seen` `tone` `warned` |
| allows two minutes ahead | `an-as-of-ahead-gets-known-by-itself` | `readings` |
| allows two minutes ahead | `a-heard-at-more-than-a-minute-ahead` | `seen` `events` `warned` |
| allows two minutes ahead | `a-heard-at-ahead-is-told-while-fresh` | `warned` |
| allows two minutes ahead | `a-heard-at-more-than-a-minute-after-from` | `seen` `warned` |
| allows two minutes ahead | `a-heard-at-ahead-counts-by-itself-later` | `readings` |
| allows two minutes ahead | `a-heard-at-ahead-is-no-moment-to-judge-by` | `seen` `warned` |
| allows two minutes ahead | `an-unknown-as-of-with-a-fresh-heard-at` | `seen` |
| does not look at from for a moment ahead | `an-as-of-more-than-a-minute-after-from` | `seen` `tone` `warned` |
| does not look at from for a moment ahead | `a-heard-at-more-than-a-minute-after-from` | `seen` `warned` |
| keeps a moment ahead for unknown | `an-as-of-ahead-gets-known-by-itself` | `seen` `tone` |
| keeps a moment ahead for unknown | `a-heard-at-ahead-counts-by-itself-later` | `seen` |
| does not warn where the age is not known | `as-of-taken-away` | `tone` |
| does not warn where the age is not known | `small-letters-are-no-moment` | `tone` |
| does not warn where the age is not known | `a-time-without-a-zone-is-no-moment` | `tone` |
| does not warn where the age is not known | `an-empty-as-of` | `tone` `toneWithoutColour` |
| does not warn where the age is not known | `an-as-of-more-than-a-minute-ahead` | `tone` `toneWithoutColour` |
| does not warn where the age is not known | `an-as-of-more-than-a-minute-after-from` | `tone` |
| does not warn where the age is not known | `an-as-of-ahead-gets-known-by-itself` | `readings` |
| does not warn where the age is not known | `a-good-as-of-ends-the-unknown-age` | `readings` |
| does not warn where the age is not known | `a-late-limit-without-a-moment` | `tone` |
| does not warn where the age is not known | `a-very-late-limit-without-a-moment` | `tone` |
| does not warn where the age is not known | `a-limit-without-a-moment-beside-part` | `tone` |
| does not warn where the age is not known | `an-unreadable-limit-without-a-moment-says-age-not-known` | `tone` |
| does not warn where the age is not known | `an-unreadable-very-late-limit-without-a-moment` | `tone` |
| does not warn where the age is not known | `an-unreadable-limit-without-a-moment-beside-part` | `tone` |
| does not warn where the age is not known | `an-unreadable-limit-without-a-moment-beside-empty` | `tone` |
| does not warn where the age is not known | `a-source-heard-of-cannot-be-judged-by-an-unreadable-limit` | `tone` |
| does not warn where the age is not known | `an-unknown-as-of-is-judged-by-heard-at` | `tone` |
| does not warn where the age is not known | `unsettled-asks-for-an-age-at-a-limit` | `tone` |
| does not tell where the age is not known | `as-of-taken-away` | `warned` |
| does not tell where the age is not known | `an-as-of-more-than-a-minute-ahead` | `warned` |
| does not tell where the age is not known | `an-as-of-more-than-a-minute-after-from` | `warned` |
| does not tell where the age is not known | `a-late-limit-without-a-moment` | `warned` |
| does not tell where the age is not known | `a-limit-without-a-moment-beside-part` | `warned` |
| does not tell where the age is not known | `a-limit-without-a-moment-beside-empty` | `warned` |
| does not tell where the age is not known | `unsettled-asks-for-an-age-at-a-limit` | `warned` |
| asks for no age at a limit without a moment | `as-of-taken-away` | `seen` `tone` `warned` |
| asks for no age at a limit without a moment | `a-late-limit-without-a-moment` | `seen` `tone` `warned` |
| asks for no age at a limit without a moment | `a-very-late-limit-without-a-moment` | `seen` `tone` |
| asks for no age at a limit without a moment | `a-limit-without-a-moment-beside-part` | `seen` `tone` `warned` |
| asks for no age at a limit without a moment | `a-limit-without-a-moment-beside-empty` | `seen` `warned` |
| asks for no age at a limit without a moment | `an-unreadable-limit-without-a-moment-says-age-not-known` | `seen` `tone` |
| asks for no age at a limit without a moment | `an-unreadable-very-late-limit-without-a-moment` | `seen` `tone` `told` |
| asks for no age at a limit without a moment | `an-unreadable-limit-without-a-moment-beside-part` | `seen` `tone` `told` |
| asks for no age at a limit without a moment | `an-unreadable-limit-without-a-moment-beside-empty` | `seen` `tone` |
| asks for no age at a limit without a moment | `a-source-heard-of-cannot-be-judged-by-an-unreadable-limit` | `seen` `tone` |
| asks for no age at a limit without a moment | `a-heard-at-ahead-is-no-moment-to-judge-by` | `seen` |
| asks for no age at a limit without a moment | `unsettled-asks-for-an-age-at-a-limit` | `seen` `described` `tone` `warned` |
| asks for an age only at late-after | `a-very-late-limit-without-a-moment` | `seen` `tone` |
| asks for an age only with whole | `a-limit-without-a-moment-beside-part` | `seen` `tone` `warned` |
| asks for an age only with whole | `a-limit-without-a-moment-beside-empty` | `seen` `warned` |
| asks for an age only with whole | `an-unreadable-limit-without-a-moment-beside-part` | `seen` `tone` `told` |
| asks for an age only with whole | `an-unreadable-limit-without-a-moment-beside-empty` | `seen` `tone` |
| asks for an age only with whole | `unsettled-asks-for-an-age-at-a-limit` | `seen` `described` `tone` `warned` |
| adds age not known to every state | `no-age-is-asked-of-unread-reading-or-withheld` | `seen` `warned` |
| adds age not known to every state | `an-unreadable-limit-asks-no-age-of-unread-reading-or-withheld` | `seen` |
| does not tell of whole with counts below | `whole-with-fewer-used-is-part` | `warned` `contradictions` |
| does not tell of whole with counts below | `whole-again-when-the-counts-agree` | `readings` `contradictions` |
| does not tell of whole with counts below | `what-with-whole-and-fewer-used` | `warned` |
| tells of whole with all of them used | `whole-with-all-of-them-used-tells-nothing` | `warned` |
| tells of whole at any count | `whole-with-all-of-them-used-tells-nothing` | `warned` |
| tells of whole at any count | `whole-with-one-count-alone-tells-nothing` | `warned` |
| tells of whole with fewer used at every drawing | `whole-again-when-the-counts-agree` | `readings` `contradictions` |
| tells of whole with fewer used only once in its life | `whole-again-when-the-counts-agree` | `contradictions` |
| stays part when the counts agree again | `whole-again-when-the-counts-agree` | `readings` |
| takes whole for part with all of them used | `whole-again-when-the-counts-agree` | `readings` |
| takes whole for part with all of them used | `whole-with-all-of-them-used-tells-nothing` | `seen` |
| takes whole for part with all of them used | `whole-taken-away-from-counts-is-part` | `readings` |
| takes whole for part with all of them used | `what-says-nothing-in-other-states` | `seen` `described` |
| takes whole for part with more used than there are | `whole-with-more-used-than-there-are-stays-whole` | `seen` |
| takes whole for part with one count alone | `whole-with-one-count-alone-tells-nothing` | `seen` `warned` |
| takes whole for part with counts it cannot read | `whole-with-a-count-that-cannot-be-read-stays-whole` | `seen` |
| takes every state for part with fewer used | `counts-belong-to-part-alone` | `seen` `digits` |
| takes every state for part with fewer used | `unread-shows-no-figure` | `seen` `digits` `told` |
| says nothing of the age at a limit it cannot read | `the-short-form-says-the-age-at-an-unreadable-limit` | `seen` |
| says nothing of the age at a limit it cannot read | `the-short-form-says-the-age-alone-with-whole` | `seen` `mark` |
| says nothing of the age at a limit it cannot read | `the-short-form-says-the-age-behind-unread` | `seen` |
| says nothing of the age at a limit it cannot read | `a-limit-that-can-be-read-again-ends-the-age-in-the-short-form` | `readings` |
| says nothing of the age at a limit it cannot read | `a-limit-taken-away-ends-the-age-in-the-short-form` | `readings` |
| says nothing of the age at a limit it cannot read | `the-age-in-the-short-form-counts-on` | `readings` `seen` |
| says the age twice at a limit it cannot read | `an-unreadable-limit-leaves-the-whole-line-as-it-is` | `seen` |
| says the age twice at a limit it cannot read | `the-short-form-says-the-age-at-an-unreadable-limit` | `told` |
| says the age twice at a limit it cannot read | `the-short-form-says-the-age-behind-unread` | `told` |
| says the age twice at a limit it cannot read | `a-limit-that-is-no-number` | `seen` |
| warns at a limit it cannot read although the age is known | `an-unreadable-limit-leaves-the-whole-line-as-it-is` | `tone` |
| warns at a limit it cannot read although the age is known | `the-short-form-says-the-age-at-an-unreadable-limit` | `tone` |
| warns at a limit it cannot read although the age is known | `the-short-form-says-the-age-alone-with-whole` | `tone` |
| says age not known at a limit it cannot read although the age is known | `an-unreadable-limit-leaves-the-whole-line-as-it-is` | `seen` `tone` |
| says age not known at a limit it cannot read although the age is known | `the-short-form-says-the-age-at-an-unreadable-limit` | `seen` `tone` `told` |
| says age not known at a limit it cannot read although the age is known | `the-short-form-says-the-age-alone-with-whole` | `seen` `tone` |
| says age not known at a limit it cannot read although the age is known | `the-short-form-says-the-age-behind-unread` | `seen` `told` |
| says age not known at a limit it cannot read although the age is known | `a-limit-that-can-be-read-again-ends-the-age-in-the-short-form` | `readings` |
| says age not known at a limit it cannot read although the age is known | `a-limit-taken-away-ends-the-age-in-the-short-form` | `readings` |
| says age not known at a limit it cannot read although the age is known | `the-age-in-the-short-form-counts-on` | `readings` `seen` |
| says age not known at a limit it cannot read although the age is known | `a-limit-that-is-no-number` | `seen` |
| does not ask for an age at a limit it cannot read | `an-unreadable-limit-without-a-moment-says-age-not-known` | `seen` `tone` |
| does not ask for an age at a limit it cannot read | `an-unreadable-very-late-limit-without-a-moment` | `seen` `tone` `told` |
| does not ask for an age at a limit it cannot read | `an-unreadable-limit-without-a-moment-beside-part` | `seen` `tone` `told` |
| does not ask for an age at a limit it cannot read | `an-unreadable-limit-without-a-moment-beside-empty` | `seen` `tone` |
| does not ask for an age at a limit it cannot read | `a-source-heard-of-cannot-be-judged-by-an-unreadable-limit` | `seen` `tone` |
| lets heard-at stand for the age at a limit it cannot read | `a-source-heard-of-cannot-be-judged-by-an-unreadable-limit` | `seen` `tone` |
| asks for an age at a limit it cannot read only for late-after | `an-unreadable-very-late-limit-without-a-moment` | `seen` `tone` `told` |
| asks for an age at a limit it cannot read only for late-after | `the-short-form-says-the-age-alone-with-whole` | `seen` `mark` |
| takes one limit of two that cannot be read for both | `a-readable-very-late-limit-counts-alone` | `seen` |
| takes one limit of two that cannot be read for both | `a-readable-late-limit-counts-alone` | `seen` |
| takes one limit of two that cannot be read for both | `a-readable-limit-of-two-is-met-by-heard-at` | `seen` `tone` |
| keeps the age in the short form when the limit can be read | `a-limit-that-can-be-read-again-ends-the-age-in-the-short-form` | `seen` |
| keeps the age in the short form when the limit is gone | `a-limit-taken-away-ends-the-age-in-the-short-form` | `seen` |
| keeps the first age in the short form | `the-age-in-the-short-form-counts-on` | `seen` |
| drops what is there for the age in the short form | `the-short-form-says-the-age-at-an-unreadable-limit` | `seen` |
| drops what is there for the age in the short form | `the-short-form-says-the-age-behind-unread` | `seen` |
| drops what is there for the age in the short form | `a-limit-that-can-be-read-again-ends-the-age-in-the-short-form` | `readings` |
| drops what is there for the age in the short form | `a-limit-taken-away-ends-the-age-in-the-short-form` | `readings` |
| puts the age before what is there in the short form | `the-short-form-says-the-age-at-an-unreadable-limit` | `seen` |
| puts the age before what is there in the short form | `the-short-form-says-the-age-behind-unread` | `seen` |
| puts the age before what is there in the short form | `a-limit-that-can-be-read-again-ends-the-age-in-the-short-form` | `readings` |
| puts the age before what is there in the short form | `a-limit-taken-away-ends-the-age-in-the-short-form` | `readings` |
| takes a heard-at ahead for a sign of life | `a-heard-at-more-than-a-minute-ahead` | `seen` `events` `warned` |
| takes a heard-at ahead for a sign of life | `a-heard-at-ahead-is-told-while-fresh` | `warned` |
| takes a heard-at ahead for a sign of life | `a-heard-at-more-than-a-minute-after-from` | `seen` `warned` |
| takes a heard-at ahead for a sign of life | `a-heard-at-ahead-counts-by-itself-later` | `readings` |
| takes a heard-at ahead for a sign of life | `a-heard-at-ahead-is-no-moment-to-judge-by` | `seen` `warned` |
| takes a heard-at a minute ahead for none | `a-heard-at-a-minute-ahead-counts` | `seen` `events` `warned` |
| takes a heard-at a minute ahead for none | `a-heard-at-a-minute-after-from-counts` | `seen` `warned` |
| tells of a heard-at ahead only when late | `a-heard-at-ahead-is-told-while-fresh` | `warned` |
| counts late from heard-at although as-of is later | `a-new-as-of-with-an-old-heard-at-is-not-late` | `seen` `events` |
| says last heard although as-of is later | `late-with-a-later-as-of-says-no-last-heard` | `seen` |
| says last heard although as-of is later | `two-moments-that-are-the-same` | `seen` |
| says last heard at the same moment | `two-moments-that-are-the-same` | `seen` |
| does not judge by heard-at when as-of is unknown | `an-unknown-as-of-is-judged-by-heard-at` | `seen` `events` |
| does not judge by heard-at when as-of is unknown | `an-unknown-as-of-gets-late-by-heard-at` | `seen` `events` |
| does not judge by heard-at when as-of is unknown | `the-short-form-of-unread-late-and-unknown` | `seen` `told` |
| says late in place of age not known | `an-unknown-as-of-is-judged-by-heard-at` | `seen` |
| says late in place of age not known | `an-unknown-as-of-gets-late-by-heard-at` | `seen` |
| says late in place of age not known | `the-short-form-of-unread-late-and-unknown` | `seen` `told` |
| drops age not known in the short form | `an-unreadable-very-late-limit-without-a-moment` | `seen` |
| drops age not known in the short form | `an-unreadable-limit-without-a-moment-beside-part` | `seen` |
| drops age not known in the short form | `a-source-heard-of-cannot-be-judged-by-an-unreadable-limit` | `seen` |
| drops age not known in the short form | `the-short-form-of-an-unknown-age` | `seen` `mark` |
| drops age not known in the short form | `the-short-form-of-a-count-with-an-unknown-age` | `seen` |
| drops age not known in the short form | `the-short-form-of-unread-late-and-unknown` | `seen` |
| puts age not known before what is there in the short form | `an-unreadable-limit-without-a-moment-beside-part` | `seen` |
| puts age not known before what is there in the short form | `the-short-form-of-a-count-with-an-unknown-age` | `seen` |
| puts age not known before what is there in the short form | `the-short-form-of-unread-late-and-unknown` | `seen` |
| sends data-late while the setting is made | `the-event-comes-after-the-change` | `readings` |
| sends data-late again in the same task | `a-listener-that-draws-anew-ends` | `apart` |
| does not send again for a line drawn anew | `a-line-drawn-anew-sends-again` | `events` |
| does not send again for a line drawn anew | `a-listener-that-draws-anew-ends` | `events` `apart` |
| does not say what is there | `part-with-a-total-that-is-no-count` | `seen` `warned` |
| does not say what is there | `counts-do-not-change-withheld-or-reading` | `seen` |
| does not say what is there | `the-short-form-has-a-word-for-each-state` | `seen` `told` `mark` `takesRoom` |
| does not say what is there | `why-is-text-where-it-is-only-told` | `told` `described` |
| does not say what is there | `for-describes-a-group` | `described` |
| does not say what is there | `for-that-names-another-thing` | `readings` `described` |
| does not say what is there | `late-and-unread-warns` | `seen` |
| does not say what is there | `with-script-the-words-inside-are-not-seen` | `seen` `told` |
| does not say what is there | `a-property-that-is-set-counts` | `readings` `seen` `mark` |
| does not say what is there | `what-stands-behind-the-counts` | `seen` `described` |
| does not say what is there | `what-comes-before-late-the-age-and-why` | `seen` `described` |
| does not say what is there | `what-without-counts-is-not-shown` | `seen` `described` `warned` |
| does not say what is there | `what-with-used-alone-is-not-shown` | `seen` `described` `warned` |
| does not say what is there | `what-says-nothing-in-other-states` | `seen` |
| does not say what is there | `what-is-text` | `seen` `described` |
| does not say what is there | `what-in-the-short-form` | `seen` `mark` `told` `described` |
| does not say what is there | `what-with-whole-and-fewer-used` | `seen` `described` |
| does not say what is there | `what-taken-away` | `readings` `seen` `described` |
| does not say what is there | `what-in-german` | `seen` `described` |
| does not say what is there | `unsettled-says-that-it-can-still-change` | `seen` `described` `takesRoom` |
| does not say what is there | `unsettled-is-never-alike` | `seen` `alike` `described` |
| does not say what is there | `unsettled-with-why` | `seen` `described` |
| does not say what is there | `unsettled-with-equal-counts` | `seen` `described` |
| does not say what is there | `unsettled-with-more-used-than-there-are` | `seen` `described` |
| does not say what is there | `unsettled-with-a-count-that-cannot-be-read` | `seen` `described` |
| does not say what is there | `unsettled-with-fewer-used-is-part` | `seen` `described` |
| does not say what is there | `unsettled-again-when-the-counts-agree` | `readings` `seen` `described` |
| does not say what is there | `unsettled-and-late` | `seen` `described` |
| does not say what is there | `unsettled-asks-for-an-age-at-a-limit` | `seen` `described` |
| does not say what is there | `unsettled-in-the-short-form` | `seen` `mark` `told` `described` |
| does not say what is there | `unsettled-and-late-in-the-short-form` | `seen` `told` `described` |
| does not say what is there | `unsettled-in-german` | `seen` `described` |
| does not say what is there | `tone-warning-on-every-state` | `seen` |
| does not say what is there | `tone-error-on-every-state` | `seen` |
| does not say what is there | `a-weaker-tone-on-unread` | `described` |
| does not say what is there | `the-words-of-a-weaker-tone-change-nothing` | `described` |
| does not say what is there | `an-unknown-tone-word` | `seen` `described` |
| does not say what is there | `an-empty-tone` | `described` |
| does not say what is there | `a-tone-without-why-gives-the-sign-alone` | `seen` `told` `described` |
| does not say what is there | `tone-in-the-short-form` | `seen` `told` `described` |
| does not say what is there | `tone-taken-away` | `readings` `described` |
| does not say what is there | `the-properties-what-and-tone-are-set` | `readings` `seen` `described` |
| says something of its own for whole | `the-short-form-has-a-word-for-each-state` | `seen` `told` `mark` `takesRoom` |
| says something of its own for whole | `with-a-from-that-is-no-moment-the-age-counts-on` | `readings` `seen` |
| says something of its own for whole | `what-is-told-follows-the-line` | `readings` `told` `described` |
| says something of its own for whole | `a-sign-of-life-lets-it-be-late-again` | `seen` |
| says the same for empty and unread | `why-is-text-where-it-is-only-told` | `told` `described` |
| says the same for empty and unread | `for-that-names-another-thing` | `readings` `described` |
| says the same for empty and unread | `late-and-unread-warns` | `seen` |
| says the same for empty and unread | `with-script-the-words-inside-are-not-seen` | `seen` `told` |
| says the same for empty and unread | `what-says-nothing-in-other-states` | `seen` |
| says the same for empty and unread | `unsettled-is-never-alike` | `seen` |
| says the same for empty and unread | `tone-warning-on-every-state` | `seen` |
| says the same for empty and unread | `tone-error-on-every-state` | `seen` |
| says the same for empty and unread | `a-weaker-tone-on-unread` | `described` |
| says the same for withheld and empty | `counts-do-not-change-withheld-or-reading` | `seen` |
| says the same for withheld and empty | `the-short-form-has-a-word-for-each-state` | `seen` `told` |
| says the same for withheld and empty | `what-says-nothing-in-other-states` | `seen` |
| says the same for withheld and empty | `tone-warning-on-every-state` | `seen` |
| says the same for withheld and empty | `tone-error-on-every-state` | `seen` |
| says the same for reading and unread | `counts-do-not-change-withheld-or-reading` | `seen` |
| says the same for reading and unread | `the-short-form-has-a-word-for-each-state` | `seen` `told` |
| says the same for reading and unread | `what-says-nothing-in-other-states` | `seen` |
| says the same for reading and unread | `unsettled-is-never-alike` | `seen` `alike` |
| says the same for reading and unread | `tone-warning-on-every-state` | `seen` |
| says the same for reading and unread | `tone-error-on-every-state` | `seen` |
| writes a zero for empty | `the-short-form-has-a-word-for-each-state` | `seen` `told` `mark` `takesRoom` |
| writes a zero for empty | `what-says-nothing-in-other-states` | `seen` |
| writes a zero for empty | `tone-warning-on-every-state` | `seen` |
| writes a zero for empty | `tone-error-on-every-state` | `seen` |
| never says how many | `for-describes-a-group` | `described` |
| never says how many | `a-property-that-is-set-counts` | `readings` `seen` |
| never says how many | `what-stands-behind-the-counts` | `seen` `described` |
| never says how many | `what-comes-before-late-the-age-and-why` | `seen` `described` |
| never says how many | `what-is-text` | `seen` `described` |
| never says how many | `what-in-the-short-form` | `seen` `told` `described` |
| never says how many | `what-with-whole-and-fewer-used` | `seen` `described` |
| never says how many | `what-taken-away` | `readings` `seen` `described` |
| never says how many | `what-in-german` | `seen` `described` |
| never says how many | `unsettled-with-fewer-used-is-part` | `seen` `described` |
| never says how many | `unsettled-again-when-the-counts-agree` | `readings` |
| never says how many | `tone-warning-on-every-state` | `seen` |
| never says how many | `tone-error-on-every-state` | `seen` |
| never says how many | `the-words-of-a-weaker-tone-change-nothing` | `described` |
| never says how many | `an-unknown-tone-word` | `seen` `described` |
| never says how many | `an-empty-tone` | `described` |
| never says how many | `a-tone-without-why-gives-the-sign-alone` | `seen` `told` `described` |
| never says how many | `tone-in-the-short-form` | `seen` `told` `described` |
| never says how many | `tone-taken-away` | `readings` `described` |
| never says how many | `the-properties-what-and-tone-are-set` | `readings` `seen` `described` |
| shows any counts it is given | `part-with-a-total-that-is-no-count` | `seen` |
| does not tell of counts that it cannot use | `part-with-a-total-that-is-no-count` | `warned` |
| does not tell of counts that it cannot use | `what-without-counts-is-not-shown` | `warned` |
| does not tell of counts that it cannot use | `what-with-used-alone-is-not-shown` | `warned` |
| shows the counts of any state | `counts-do-not-change-withheld-or-reading` | `seen` |
| shows the counts of any state | `what-says-nothing-in-other-states` | `seen` `described` |
| shows the counts of any state | `unsettled-with-equal-counts` | `seen` `digits` `described` |
| shows the counts of any state | `unsettled-again-when-the-counts-agree` | `seen` `described` |
| shows the counts of any state | `counts-set-to-no-value-are-like-counts-that-are-absent` | `readings` |
| warns about every line | `counts-do-not-change-withheld-or-reading` | `warned` |
| warns about every line | `for-describes-a-group` | `warned` |
| warns about every line | `what-stands-behind-the-counts` | `warned` |
| warns about every line | `unsettled-says-that-it-can-still-change` | `warned` |
| warns about every line | `unsettled-with-why` | `warned` |
| warns about every line | `unsettled-with-equal-counts` | `warned` |
| warns about every line | `tone-warning-on-every-state` | `warned` |
| warns about every line | `tone-error-on-every-state` | `warned` |
| warns about every line | `a-weaker-tone-on-unread` | `warned` |
| warns about every line | `a-weaker-tone-on-a-very-late-line` | `warned` |
| warns about every line | `the-words-of-a-weaker-tone-change-nothing` | `warned` |
| warns about every line | `tone-in-the-short-form` | `warned` |
| says no age | `with-a-from-that-is-no-moment-the-age-counts-on` | `readings` `seen` |
| says no age | `what-is-told-follows-the-line` | `readings` `told` `described` |
| says no age | `a-sign-of-life-lets-it-be-late-again` | `seen` |
| says no age | `late-and-unread-warns` | `seen` |
| says no age | `a-property-that-is-set-counts` | `readings` |
| says an age of now without as-of | `part-with-a-total-that-is-no-count` | `seen` |
| says an age of now without as-of | `counts-do-not-change-withheld-or-reading` | `seen` |
| says an age of now without as-of | `the-short-form-has-a-word-for-each-state` | `told` |
| says an age of now without as-of | `why-is-text-where-it-is-only-told` | `told` `described` |
| says an age of now without as-of | `for-describes-a-group` | `described` |
| says an age of now without as-of | `for-that-names-another-thing` | `readings` `described` |
| says an age of now without as-of | `with-script-the-words-inside-are-not-seen` | `seen` `told` |
| says an age of now without as-of | `what-stands-behind-the-counts` | `seen` `described` |
| says an age of now without as-of | `what-without-counts-is-not-shown` | `seen` `described` |
| says an age of now without as-of | `what-with-used-alone-is-not-shown` | `seen` `described` |
| says an age of now without as-of | `what-says-nothing-in-other-states` | `seen` `described` |
| says an age of now without as-of | `what-is-text` | `seen` `described` |
| says an age of now without as-of | `what-in-the-short-form` | `told` `described` |
| says an age of now without as-of | `what-with-whole-and-fewer-used` | `seen` `described` |
| says an age of now without as-of | `what-taken-away` | `readings` `seen` `described` |
| says an age of now without as-of | `what-in-german` | `seen` `described` |
| says an age of now without as-of | `unsettled-says-that-it-can-still-change` | `seen` `described` |
| says an age of now without as-of | `unsettled-is-never-alike` | `seen` `described` |
| says an age of now without as-of | `unsettled-with-why` | `seen` `described` |
| says an age of now without as-of | `unsettled-with-equal-counts` | `seen` `described` |
| says an age of now without as-of | `unsettled-with-more-used-than-there-are` | `seen` `described` |
| says an age of now without as-of | `unsettled-with-a-count-that-cannot-be-read` | `seen` `described` |
| says an age of now without as-of | `unsettled-with-fewer-used-is-part` | `seen` `described` |
| says an age of now without as-of | `unsettled-again-when-the-counts-agree` | `readings` `seen` `described` |
| says an age of now without as-of | `unsettled-in-the-short-form` | `told` `described` |
| says an age of now without as-of | `unsettled-in-german` | `seen` `described` |
| says an age of now without as-of | `tone-warning-on-every-state` | `seen` `described` |
| says an age of now without as-of | `tone-error-on-every-state` | `seen` `described` |
| says an age of now without as-of | `a-weaker-tone-on-unread` | `described` |
| says an age of now without as-of | `the-words-of-a-weaker-tone-change-nothing` | `described` |
| says an age of now without as-of | `an-unknown-tone-word` | `seen` `described` |
| says an age of now without as-of | `an-empty-tone` | `described` |
| says an age of now without as-of | `a-tone-without-why-gives-the-sign-alone` | `seen` `told` `described` |
| says an age of now without as-of | `a-tone-on-a-line-with-nothing-to-say` | `seen` `told` `described` |
| says an age of now without as-of | `tone-in-the-short-form` | `told` `described` |
| says an age of now without as-of | `tone-in-the-short-form-without-why` | `told` `described` |
| says an age of now without as-of | `tone-taken-away` | `readings` `described` |
| says an age of now without as-of | `the-properties-what-and-tone-are-set` | `readings` `seen` `described` |
| rounds the age | `what-is-told-follows-the-line` | `readings` |
| rounds the age | `a-property-that-is-set-counts` | `readings` |
| does not count the age on | `with-a-from-that-is-no-moment-the-age-counts-on` | `seen` |
| does not count the age on | `what-is-told-follows-the-line` | `told` `described` |
| does not count the age on | `a-sign-of-life-lets-it-be-late-again` | `seen` |
| takes a time without a zone | `with-a-from-that-is-no-moment-the-age-counts-on` | `readings` `seen` |
| is never late | `what-is-told-follows-the-line` | `told` `described` |
| is never late | `a-sign-of-life-lets-it-be-late-again` | `readings` `seen` `events` |
| is never late | `late-and-unread-warns` | `seen` |
| is never late | `a-property-that-is-set-counts` | `readings` |
| is never late | `what-comes-before-late-the-age-and-why` | `seen` `described` |
| is never late | `unsettled-and-late` | `seen` `described` |
| is never late | `unsettled-and-late-in-the-short-form` | `seen` `told` `described` |
| is never late | `a-weaker-tone-on-a-very-late-line` | `seen` `tone` `described` |
| is never late | `a-warning-tone-on-a-late-line` | `seen` `described` |
| is never late | `an-error-tone-on-a-very-late-line` | `described` |
| is late ten seconds early | `what-is-told-follows-the-line` | `readings` |
| is late ten seconds after the limit | `what-is-told-follows-the-line` | `told` `described` |
| is late ten seconds after the limit | `a-sign-of-life-lets-it-be-late-again` | `seen` `events` |
| is late ten seconds after the limit | `a-property-that-is-set-counts` | `readings` |
| does not become late by itself | `what-is-told-follows-the-line` | `told` `described` |
| does not become late by itself | `a-sign-of-life-lets-it-be-late-again` | `seen` `events` |
| stays late at a new as-of | `a-sign-of-life-lets-it-be-late-again` | `events` |
| stays late at a new as-of | `a-property-that-is-set-counts` | `readings` `seen` |
| never warns | `a-property-that-is-set-counts` | `readings` |
| never warns | `a-weaker-tone-on-a-very-late-line` | `tone` |
| counts late from as-of although heard-at is set | `a-sign-of-life-lets-it-be-late-again` | `events` |
| counts late from as-of although heard-at is set | `a-property-that-is-set-counts` | `readings` `seen` |
| shows the age of heard-at | `a-sign-of-life-lets-it-be-late-again` | `seen` |
| shows the age of heard-at | `a-property-that-is-set-counts` | `readings` |
| does not say when it was last heard | `a-sign-of-life-lets-it-be-late-again` | `seen` |
| says when it was heard although it is not late | `a-property-that-is-set-counts` | `readings` |
| does not read from | `a-property-that-is-set-counts` | `readings` |
| keeps from after it is taken away | `with-a-from-that-is-no-moment-the-age-counts-on` | `readings` `seen` |
| says late in place of what is there | `late-and-unread-warns` | `seen` |
| says late in place of what is there | `a-property-that-is-set-counts` | `readings` |
| says late in place of what is there | `what-comes-before-late-the-age-and-why` | `seen` `described` |
| says late in place of what is there | `unsettled-and-late` | `seen` `described` |
| says late in place of what is there | `unsettled-and-late-in-the-short-form` | `told` `described` |
| does not say late beside what is there | `late-and-unread-warns` | `seen` |
| does not say late beside what is there | `a-property-that-is-set-counts` | `readings` |
| does not say late beside what is there | `what-comes-before-late-the-age-and-why` | `seen` `described` |
| does not say late beside what is there | `unsettled-and-late` | `seen` `described` |
| does not say late beside what is there | `unsettled-and-late-in-the-short-form` | `told` `described` |
| drops the age of unread data | `late-and-unread-warns` | `seen` |
| does not show why | `why-is-text-where-it-is-only-told` | `told` `described` |
| does not show why | `a-property-that-is-set-counts` | `readings` |
| does not show why | `what-comes-before-late-the-age-and-why` | `seen` `described` |
| does not show why | `what-in-the-short-form` | `told` `described` |
| does not show why | `unsettled-with-why` | `seen` `described` |
| does not show why | `unsettled-in-the-short-form` | `told` `described` |
| does not show why | `tone-warning-on-every-state` | `seen` `described` |
| does not show why | `tone-error-on-every-state` | `seen` `described` |
| does not show why | `a-weaker-tone-on-unread` | `described` |
| does not show why | `a-weaker-tone-on-a-very-late-line` | `seen` `described` |
| does not show why | `the-words-of-a-weaker-tone-change-nothing` | `described` |
| does not show why | `a-warning-tone-on-a-late-line` | `seen` `described` |
| does not show why | `an-error-tone-on-a-very-late-line` | `described` |
| does not show why | `an-unknown-tone-word` | `seen` `described` |
| does not show why | `an-empty-tone` | `described` |
| does not show why | `tone-in-the-short-form` | `told` `described` |
| does not show why | `tone-taken-away` | `readings` `described` |
| does not show why | `the-properties-what-and-tone-are-set` | `seen` `described` |
| shows why before the words | `why-is-text-where-it-is-only-told` | `told` `described` |
| shows why before the words | `a-property-that-is-set-counts` | `readings` |
| shows why before the words | `what-comes-before-late-the-age-and-why` | `seen` `described` |
| shows why before the words | `what-in-the-short-form` | `told` `described` |
| shows why before the words | `unsettled-with-why` | `seen` `described` |
| shows why before the words | `unsettled-in-the-short-form` | `told` `described` |
| shows why before the words | `tone-warning-on-every-state` | `seen` |
| shows why before the words | `tone-error-on-every-state` | `seen` |
| shows why before the words | `a-weaker-tone-on-unread` | `described` |
| shows why before the words | `a-weaker-tone-on-a-very-late-line` | `seen` `described` |
| shows why before the words | `the-words-of-a-weaker-tone-change-nothing` | `described` |
| shows why before the words | `a-warning-tone-on-a-late-line` | `seen` `described` |
| shows why before the words | `an-error-tone-on-a-very-late-line` | `described` |
| shows why before the words | `an-unknown-tone-word` | `seen` `described` |
| shows why before the words | `an-empty-tone` | `described` |
| shows why before the words | `tone-in-the-short-form` | `told` `described` |
| shows why before the words | `tone-taken-away` | `readings` `described` |
| shows why before the words | `the-properties-what-and-tone-are-set` | `seen` `described` |
| reads why as markup | `why-is-text-where-it-is-only-told` | `told` `described` `noElement` |
| describes nothing | `what-is-told-follows-the-line` | `readings` `described` |
| describes nothing | `why-is-text-where-it-is-only-told` | `described` |
| describes nothing | `for-describes-a-group` | `described` |
| describes nothing | `for-that-names-another-thing` | `readings` `described` |
| describes nothing | `a-property-that-is-set-counts` | `readings` |
| describes nothing | `what-stands-behind-the-counts` | `described` |
| describes nothing | `what-comes-before-late-the-age-and-why` | `described` |
| describes nothing | `what-without-counts-is-not-shown` | `described` |
| describes nothing | `what-with-used-alone-is-not-shown` | `described` |
| describes nothing | `what-is-text` | `described` |
| describes nothing | `what-in-the-short-form` | `described` |
| describes nothing | `what-with-whole-and-fewer-used` | `described` |
| describes nothing | `what-taken-away` | `readings` `described` |
| describes nothing | `what-in-german` | `described` |
| describes nothing | `unsettled-says-that-it-can-still-change` | `described` |
| describes nothing | `unsettled-is-never-alike` | `described` |
| describes nothing | `unsettled-with-why` | `described` |
| describes nothing | `unsettled-with-equal-counts` | `described` |
| describes nothing | `unsettled-with-more-used-than-there-are` | `described` |
| describes nothing | `unsettled-with-a-count-that-cannot-be-read` | `described` |
| describes nothing | `unsettled-with-fewer-used-is-part` | `described` |
| describes nothing | `unsettled-again-when-the-counts-agree` | `described` |
| describes nothing | `unsettled-and-late` | `described` |
| describes nothing | `unsettled-asks-for-an-age-at-a-limit` | `described` |
| describes nothing | `unsettled-in-the-short-form` | `described` |
| describes nothing | `unsettled-and-late-in-the-short-form` | `described` |
| describes nothing | `unsettled-in-german` | `described` |
| describes nothing | `tone-warning-on-every-state` | `described` |
| describes nothing | `tone-error-on-every-state` | `described` |
| describes nothing | `a-weaker-tone-on-unread` | `described` |
| describes nothing | `a-weaker-tone-on-a-very-late-line` | `described` |
| describes nothing | `the-words-of-a-weaker-tone-change-nothing` | `described` |
| describes nothing | `a-warning-tone-on-a-late-line` | `described` |
| describes nothing | `an-error-tone-on-a-very-late-line` | `described` |
| describes nothing | `an-unknown-tone-word` | `described` |
| describes nothing | `an-empty-tone` | `described` |
| describes nothing | `a-tone-without-why-gives-the-sign-alone` | `described` |
| describes nothing | `tone-in-the-short-form` | `described` |
| describes nothing | `tone-taken-away` | `readings` `described` |
| describes nothing | `the-properties-what-and-tone-are-set` | `described` |
| keeps the description after for is taken away | `for-that-names-another-thing` | `described` |
| keeps the first words in the description | `what-is-told-follows-the-line` | `described` |
| keeps the first words in the description | `what-taken-away` | `described` |
| shows the whole line in the short form | `the-short-form-has-a-word-for-each-state` | `seen` |
| shows the whole line in the short form | `a-property-that-is-set-counts` | `seen` |
| shows the whole line in the short form | `what-in-the-short-form` | `seen` |
| shows the whole line in the short form | `unsettled-in-the-short-form` | `seen` |
| shows the whole line in the short form | `unsettled-and-late-in-the-short-form` | `seen` |
| shows the whole line in the short form | `tone-in-the-short-form` | `seen` |
| shows why in the short form | `a-property-that-is-set-counts` | `seen` |
| shows why in the short form | `what-in-the-short-form` | `seen` |
| shows why in the short form | `unsettled-in-the-short-form` | `seen` |
| shows why in the short form | `tone-in-the-short-form` | `seen` |
| draws no mark in the short form | `the-short-form-has-a-word-for-each-state` | `mark` |
| draws no mark in the short form | `a-property-that-is-set-counts` | `mark` |
| draws no mark in the short form | `what-in-the-short-form` | `mark` |
| draws no mark in the short form | `unsettled-in-the-short-form` | `mark` |
| draws no mark in the short form | `tone-in-the-short-form` | `mark` |
| draws no mark in the short form | `tone-in-the-short-form-without-why` | `mark` |
| tells only the short form | `the-short-form-has-a-word-for-each-state` | `told` |
| tells only the short form | `what-is-told-follows-the-line` | `readings` `told` |
| tells only the short form | `why-is-text-where-it-is-only-told` | `told` `described` |
| tells only the short form | `what-in-the-short-form` | `told` `described` |
| tells only the short form | `unsettled-in-the-short-form` | `told` `described` |
| tells only the short form | `unsettled-and-late-in-the-short-form` | `told` `described` |
| tells only the short form | `tone-in-the-short-form` | `told` `described` |
| describes with the short form | `why-is-text-where-it-is-only-told` | `described` |
| describes with the short form | `what-in-the-short-form` | `described` |
| describes with the short form | `unsettled-in-the-short-form` | `described` |
| describes with the short form | `unsettled-and-late-in-the-short-form` | `described` |
| describes with the short form | `tone-in-the-short-form` | `described` |
| writes a zero where the figure would stand | `why-is-text-where-it-is-only-told` | `told` `described` |
| writes a zero where the figure would stand | `for-that-names-another-thing` | `readings` `described` |
| writes a zero where the figure would stand | `with-script-the-words-inside-are-not-seen` | `seen` `told` |
| writes a zero where the figure would stand | `what-says-nothing-in-other-states` | `seen` |
| writes a zero where the figure would stand | `unsettled-is-never-alike` | `seen` |
| writes a zero where the figure would stand | `tone-warning-on-every-state` | `seen` |
| writes a zero where the figure would stand | `tone-error-on-every-state` | `seen` |
| writes a zero where the figure would stand | `a-weaker-tone-on-unread` | `described` |
| sends no data-late | `a-sign-of-life-lets-it-be-late-again` | `readings` `events` |
| sends data-late each time the page draws | `a-sign-of-life-lets-it-be-late-again` | `events` |
| sends data-late once in its life | `a-sign-of-life-lets-it-be-late-again` | `events` |
| sends nothing when a setting makes it late | `a-sign-of-life-lets-it-be-late-again` | `readings` `events` |
| sends nothing when it becomes late by itself | `a-sign-of-life-lets-it-be-late-again` | `events` |
| sends an event that does not bubble | `a-sign-of-life-lets-it-be-late-again` | `readings` `events` |
| puts the words into the event | `a-sign-of-life-lets-it-be-late-again` | `readings` `events` |
| does not warn for unread | `late-and-unread-warns` | `tone` `toneWithoutColour` |
| does not warn for unread | `a-weaker-tone-on-unread` | `tone` `toneWithoutColour` |
| lets what is there hold over very late | `a-property-that-is-set-counts` | `readings` |
| keeps room when it has nothing to say | `the-short-form-has-a-word-for-each-state` | `takesRoom` |
| takes no room for its words | `the-short-form-has-a-word-for-each-state` | `takesRoom` |
| takes no room for its words | `unsettled-says-that-it-can-still-change` | `takesRoom` |
| takes every state for part with fewer used | `counts-do-not-change-withheld-or-reading` | `seen` |
| takes every state for part with fewer used | `what-says-nothing-in-other-states` | `seen` |
| takes every state for part with fewer used | `counts-set-to-no-value-are-like-counts-that-are-absent` | `readings` |
| takes any total | `part-with-a-total-that-is-no-count` | `seen` `warned` |
| takes withheld and reading for part with fewer used | `counts-do-not-change-withheld-or-reading` | `seen` |
| takes withheld and reading for part with fewer used | `what-says-nothing-in-other-states` | `seen` |
| says the full words for empty, withheld and reading in the short form | `the-short-form-has-a-word-for-each-state` | `seen` |
| draws a mark where the short form has nothing to say | `the-short-form-has-a-word-for-each-state` | `mark` |
| stands still at a from that is no moment | `with-a-from-that-is-no-moment-the-age-counts-on` | `seen` |
| tells what it first drew | `the-description-follows-the-line` | `readings` `described` |
| tells what it first drew | `the-first-line-keeps-its-place` | `described` |
| tells what it first drew | `what-is-told-follows-the-line` | `told` `described` |
| tells what it first drew | `a-property-that-is-set-counts` | `readings` |
| tells what it first drew | `what-taken-away` | `described` |
| tells what it first drew | `unsettled-again-when-the-counts-agree` | `described` |
| tells what it first drew | `the-properties-what-and-tone-are-set` | `described` |
| reads why as markup where it is only told | `why-is-text-where-it-is-only-told` | `told` `described` `noElement` |
| does not take a group for a thing with a role | `for-describes-a-group` | `described` `warned` |
| stays on the thing named before although for names another | `for-that-names-another-thing` | `described` |
| does not send again after a sign of life | `a-sign-of-life-lets-it-be-late-again` | `events` |
| lets late hold over unread | `late-and-unread-warns` | `tone` `toneWithoutColour` |
| draws the words inside beside its own | `with-script-the-words-inside-are-not-seen` | `seen` `told` |
| has no properties for its attributes | `the-properties-are-the-attributes` | `properties` |
| does not write the attribute at a property set | `a-property-that-is-set-counts` | `readings` `seen` `mark` |
| does not write the attribute at a property set | `the-properties-what-and-tone-are-set` | `seen` `tone` `described` |
| says something of its own for whole | `late-and-fresh-again-in-one-turn` | `seen` |
| says something of its own for whole | `what-says-nothing-in-other-states` | `seen` `described` |
| says something of its own for whole | `tone-warning-on-every-state` | `seen` `described` |
| says something of its own for whole | `tone-error-on-every-state` | `seen` `described` |
| says something of its own for whole | `a-weaker-tone-on-a-very-late-line` | `seen` `described` |
| says something of its own for whole | `a-warning-tone-on-a-late-line` | `seen` `described` |
| says something of its own for whole | `an-error-tone-on-a-very-late-line` | `described` |
| says something of its own for whole | `a-tone-on-a-line-with-nothing-to-say` | `seen` `told` `described` |
| says something of its own for whole | `tone-in-the-short-form-without-why` | `seen` `told` `described` |
| says no age | `late-and-fresh-again-in-one-turn` | `seen` |
| says no age | `what-comes-before-late-the-age-and-why` | `seen` `described` |
| says no age | `unsettled-and-late` | `seen` `described` |
| says no age | `unsettled-and-late-in-the-short-form` | `told` `described` |
| says no age | `a-weaker-tone-on-a-very-late-line` | `seen` `described` |
| says no age | `a-warning-tone-on-a-late-line` | `seen` `described` |
| says no age | `an-error-tone-on-a-very-late-line` | `described` |
| sends data-late while the setting is made | `late-and-fresh-again-in-one-turn` | `events` |
| sends data-late for a line that is fresh again | `late-and-fresh-again-in-one-turn` | `events` |
| ignores what | `what-stands-behind-the-counts` | `seen` `described` |
| ignores what | `what-comes-before-late-the-age-and-why` | `seen` `described` |
| ignores what | `what-is-text` | `seen` `described` |
| ignores what | `what-in-the-short-form` | `seen` `told` `described` |
| ignores what | `what-with-whole-and-fewer-used` | `seen` `described` |
| ignores what | `what-taken-away` | `readings` |
| ignores what | `what-in-german` | `seen` `described` |
| ignores what | `unsettled-with-fewer-used-is-part` | `seen` `described` |
| ignores what | `the-properties-what-and-tone-are-set` | `seen` `described` |
| puts what before the counts | `what-stands-behind-the-counts` | `seen` `described` |
| puts what before the counts | `what-comes-before-late-the-age-and-why` | `seen` `described` |
| puts what before the counts | `what-is-text` | `seen` `described` |
| puts what before the counts | `what-in-the-short-form` | `seen` `told` `described` |
| puts what before the counts | `what-with-whole-and-fewer-used` | `seen` `described` |
| puts what before the counts | `what-taken-away` | `readings` |
| puts what before the counts | `what-in-german` | `seen` `described` |
| puts what before the counts | `unsettled-with-fewer-used-is-part` | `seen` `described` |
| puts what before the counts | `the-properties-what-and-tone-are-set` | `seen` `described` |
| shows what without counts | `what-without-counts-is-not-shown` | `seen` `described` |
| shows what without counts | `what-with-used-alone-is-not-shown` | `seen` `described` |
| shows what with any state | `what-without-counts-is-not-shown` | `seen` `described` |
| shows what with any state | `what-with-used-alone-is-not-shown` | `seen` `described` |
| shows what with any state | `what-says-nothing-in-other-states` | `seen` `described` |
| shows what with any state | `unsettled-with-equal-counts` | `seen` `described` |
| reads what as markup | `what-is-text` | `seen` `described` `noElement` |
| drops what in the short form | `what-in-the-short-form` | `seen` |
| keeps what after it is taken away | `what-taken-away` | `seen` `described` |
| drops what where whole counts as part | `what-with-whole-and-fewer-used` | `seen` `described` |
| takes unsettled for an unknown word | `unsettled-says-that-it-can-still-change` | `seen` `described` `tone` `warned` |
| takes unsettled for an unknown word | `unsettled-is-never-alike` | `seen` `alike` `described` |
| takes unsettled for an unknown word | `unsettled-with-why` | `seen` `described` `warned` |
| takes unsettled for an unknown word | `unsettled-with-equal-counts` | `seen` `described` `warned` |
| takes unsettled for an unknown word | `unsettled-with-more-used-than-there-are` | `seen` `described` |
| takes unsettled for an unknown word | `unsettled-with-a-count-that-cannot-be-read` | `seen` `described` |
| takes unsettled for an unknown word | `unsettled-with-fewer-used-is-part` | `seen` `described` `tone` |
| takes unsettled for an unknown word | `unsettled-again-when-the-counts-agree` | `readings` `seen` `described` |
| takes unsettled for an unknown word | `unsettled-and-late` | `seen` `described` `tone` |
| takes unsettled for an unknown word | `unsettled-asks-for-an-age-at-a-limit` | `seen` `described` |
| takes unsettled for an unknown word | `unsettled-in-the-short-form` | `seen` `told` `described` |
| takes unsettled for an unknown word | `unsettled-and-late-in-the-short-form` | `seen` `told` `described` |
| takes unsettled for an unknown word | `unsettled-in-german` | `seen` `described` |
| takes unsettled for an unknown word | `tone-warning-on-every-state` | `seen` `warned` |
| takes unsettled for an unknown word | `tone-error-on-every-state` | `seen` `warned` |
| takes unsettled for whole | `unsettled-says-that-it-can-still-change` | `seen` `described` `takesRoom` |
| takes unsettled for whole | `unsettled-is-never-alike` | `seen` `described` |
| takes unsettled for whole | `unsettled-with-why` | `seen` `described` |
| takes unsettled for whole | `unsettled-with-equal-counts` | `seen` `described` |
| takes unsettled for whole | `unsettled-with-more-used-than-there-are` | `seen` `described` `warned` |
| takes unsettled for whole | `unsettled-with-a-count-that-cannot-be-read` | `seen` `described` `warned` |
| takes unsettled for whole | `unsettled-with-fewer-used-is-part` | `seen` `described` `warned` |
| takes unsettled for whole | `unsettled-again-when-the-counts-agree` | `readings` `seen` `described` |
| takes unsettled for whole | `unsettled-and-late` | `seen` `described` |
| takes unsettled for whole | `unsettled-asks-for-an-age-at-a-limit` | `seen` `described` |
| takes unsettled for whole | `unsettled-in-the-short-form` | `seen` `mark` `told` `described` |
| takes unsettled for whole | `unsettled-and-late-in-the-short-form` | `seen` `told` `described` |
| takes unsettled for whole | `unsettled-in-german` | `seen` `described` |
| takes unsettled for whole | `tone-warning-on-every-state` | `seen` |
| takes unsettled for whole | `tone-error-on-every-state` | `seen` |
| says being read for unsettled | `unsettled-says-that-it-can-still-change` | `seen` `described` |
| says being read for unsettled | `unsettled-is-never-alike` | `seen` `alike` `described` |
| says being read for unsettled | `unsettled-with-why` | `seen` `described` |
| says being read for unsettled | `unsettled-with-equal-counts` | `seen` `described` |
| says being read for unsettled | `unsettled-with-more-used-than-there-are` | `seen` `described` |
| says being read for unsettled | `unsettled-with-a-count-that-cannot-be-read` | `seen` `described` |
| says being read for unsettled | `unsettled-again-when-the-counts-agree` | `seen` `described` |
| says being read for unsettled | `unsettled-and-late` | `seen` `described` |
| says being read for unsettled | `unsettled-asks-for-an-age-at-a-limit` | `seen` `described` |
| says being read for unsettled | `unsettled-in-the-short-form` | `seen` `told` `described` |
| says being read for unsettled | `unsettled-and-late-in-the-short-form` | `seen` `told` `described` |
| says being read for unsettled | `unsettled-in-german` | `seen` `described` |
| says being read for unsettled | `tone-warning-on-every-state` | `seen` |
| says being read for unsettled | `tone-error-on-every-state` | `seen` |
| says part of it for unsettled | `unsettled-says-that-it-can-still-change` | `seen` `described` |
| says part of it for unsettled | `unsettled-is-never-alike` | `seen` `alike` `described` |
| says part of it for unsettled | `unsettled-with-why` | `seen` `described` |
| says part of it for unsettled | `unsettled-with-equal-counts` | `seen` `described` |
| says part of it for unsettled | `unsettled-with-more-used-than-there-are` | `seen` `described` |
| says part of it for unsettled | `unsettled-with-a-count-that-cannot-be-read` | `seen` `described` |
| says part of it for unsettled | `unsettled-again-when-the-counts-agree` | `seen` `described` |
| says part of it for unsettled | `unsettled-and-late` | `seen` `described` |
| says part of it for unsettled | `unsettled-asks-for-an-age-at-a-limit` | `seen` `described` |
| says part of it for unsettled | `unsettled-in-the-short-form` | `seen` `told` `described` |
| says part of it for unsettled | `unsettled-and-late-in-the-short-form` | `seen` `told` `described` |
| says part of it for unsettled | `unsettled-in-german` | `seen` `described` |
| says part of it for unsettled | `tone-warning-on-every-state` | `seen` |
| says part of it for unsettled | `tone-error-on-every-state` | `seen` |
| shows the counts with unsettled | `unsettled-with-equal-counts` | `seen` `digits` `described` |
| shows the counts with unsettled | `unsettled-again-when-the-counts-agree` | `seen` `described` |
| keeps unsettled although fewer were used | `unsettled-with-fewer-used-is-part` | `seen` `described` |
| keeps unsettled although fewer were used | `unsettled-again-when-the-counts-agree` | `readings` |
| takes unsettled for part with all of them used | `unsettled-with-equal-counts` | `seen` `digits` `described` |
| takes unsettled for part with all of them used | `unsettled-again-when-the-counts-agree` | `seen` `described` |
| takes unsettled for part with counts it cannot read | `unsettled-with-a-count-that-cannot-be-read` | `seen` `described` |
| does not tell of unsettled with counts below | `unsettled-with-fewer-used-is-part` | `warned` `contradictions` |
| does not tell of unsettled with counts below | `unsettled-again-when-the-counts-agree` | `readings` `contradictions` |
| asks for no age of unsettled | `unsettled-asks-for-an-age-at-a-limit` | `seen` `described` `tone` `warned` |
| warns for unsettled | `unsettled-says-that-it-can-still-change` | `tone` |
| warns for unsettled | `unsettled-and-late` | `tone` |
| says the full words for unsettled in the short form | `unsettled-in-the-short-form` | `seen` |
| says the full words for unsettled in the short form | `unsettled-and-late-in-the-short-form` | `seen` |
| ignores tone | `tone-warning-on-every-state` | `tone` `toneWithoutColour` |
| ignores tone | `tone-error-on-every-state` | `tone` `toneWithoutColour` |
| ignores tone | `a-warning-tone-on-a-late-line` | `tone` `toneWithoutColour` |
| ignores tone | `an-error-tone-on-a-very-late-line` | `tone` `toneWithoutColour` |
| ignores tone | `a-tone-without-why-gives-the-sign-alone` | `tone` `toneWithoutColour` `told` `described` |
| ignores tone | `a-tone-on-a-line-with-nothing-to-say` | `takesRoom` `tone` `toneWithoutColour` `told` `described` |
| ignores tone | `tone-in-the-short-form` | `tone` `toneWithoutColour` |
| ignores tone | `tone-in-the-short-form-without-why` | `mark` `tone` `toneWithoutColour` `told` `described` |
| ignores tone | `tone-taken-away` | `readings` |
| ignores tone | `the-properties-what-and-tone-are-set` | `tone` |
| takes error for warning | `tone-error-on-every-state` | `tone` `toneWithoutColour` |
| takes error for warning | `an-error-tone-on-a-very-late-line` | `tone` `toneWithoutColour` |
| takes error for warning | `a-tone-without-why-gives-the-sign-alone` | `tone` `toneWithoutColour` `told` `described` |
| takes error for warning | `tone-in-the-short-form` | `tone` `toneWithoutColour` |
| takes error for warning | `tone-taken-away` | `readings` |
| takes error for warning | `the-properties-what-and-tone-are-set` | `tone` |
| lets a weaker tone calm the line | `a-weaker-tone-on-unread` | `tone` `toneWithoutColour` |
| lets a weaker tone calm the line | `a-weaker-tone-on-a-very-late-line` | `tone` |
| drops the tone on a late line | `a-warning-tone-on-a-late-line` | `tone` `toneWithoutColour` |
| drops the tone on a late line | `an-error-tone-on-a-very-late-line` | `tone` `toneWithoutColour` |
| takes an unknown tone word for a warning | `an-unknown-tone-word` | `tone` |
| takes an unknown tone word for a warning | `an-empty-tone` | `tone` |
| does not tell of an unknown tone word | `an-unknown-tone-word` | `warned` |
| does not tell of an unknown tone word | `an-empty-tone` | `warned` |
| tells of a weaker tone word | `a-weaker-tone-on-unread` | `warned` |
| tells of a weaker tone word | `a-weaker-tone-on-a-very-late-line` | `warned` |
| tells of a weaker tone word | `the-words-of-a-weaker-tone-change-nothing` | `warned` |
| does not tell of a tone without why | `a-tone-without-why-gives-the-sign-alone` | `warned` |
| does not tell of a tone without why | `a-tone-on-a-line-with-nothing-to-say` | `warned` |
| does not tell of a tone without why | `tone-in-the-short-form-without-why` | `warned` |
| tells of a tone although why is there | `tone-warning-on-every-state` | `warned` |
| tells of a tone although why is there | `tone-error-on-every-state` | `warned` |
| tells of a tone although why is there | `tone-in-the-short-form` | `warned` |
| says a word of its own for the tone | `tone-warning-on-every-state` | `seen` `described` |
| says a word of its own for the tone | `tone-error-on-every-state` | `seen` `described` |
| says a word of its own for the tone | `a-warning-tone-on-a-late-line` | `seen` `described` |
| says a word of its own for the tone | `an-error-tone-on-a-very-late-line` | `described` |
| says a word of its own for the tone | `a-tone-without-why-gives-the-sign-alone` | `seen` `told` `described` |
| says a word of its own for the tone | `a-tone-on-a-line-with-nothing-to-say` | `seen` `told` `described` |
| says a word of its own for the tone | `tone-in-the-short-form` | `told` `described` |
| says a word of its own for the tone | `tone-in-the-short-form-without-why` | `told` `described` |
| says a word of its own for the tone | `tone-taken-away` | `readings` |
| says a word of its own for the tone | `the-properties-what-and-tone-are-set` | `seen` `described` |
| shows the tone of the page by colour alone | `tone-warning-on-every-state` | `toneWithoutColour` |
| shows the tone of the page by colour alone | `tone-error-on-every-state` | `toneWithoutColour` |
| shows the tone of the page by colour alone | `a-warning-tone-on-a-late-line` | `toneWithoutColour` |
| shows the tone of the page by colour alone | `an-error-tone-on-a-very-late-line` | `toneWithoutColour` |
| shows the tone of the page by colour alone | `a-tone-without-why-gives-the-sign-alone` | `toneWithoutColour` |
| shows the tone of the page by colour alone | `a-tone-on-a-line-with-nothing-to-say` | `toneWithoutColour` |
| shows the tone of the page by colour alone | `tone-in-the-short-form` | `toneWithoutColour` |
| shows the tone of the page by colour alone | `tone-in-the-short-form-without-why` | `toneWithoutColour` |
| draws no sign on a line with nothing to say | `a-tone-on-a-line-with-nothing-to-say` | `takesRoom` |
| draws no sign on a line with nothing to say | `tone-in-the-short-form-without-why` | `mark` |
| draws no tone in the short form | `tone-in-the-short-form` | `tone` `toneWithoutColour` |
| draws no tone in the short form | `tone-in-the-short-form-without-why` | `mark` `tone` `toneWithoutColour` `told` `described` |
| keeps the tone after it is taken away | `tone-taken-away` | `tone` |
| leaves what and tone out of the properties | `the-properties-are-the-attributes` | `properties` |
| does not tell of whole with counts that do not fit | `whole-with-more-used-than-there-are-stays-whole` | `warned` |
| does not tell of whole with counts that do not fit | `whole-with-a-count-that-cannot-be-read-stays-whole` | `warned` |
| does not tell of unsettled with counts that do not fit | `unsettled-with-more-used-than-there-are` | `warned` |
| does not tell of unsettled with counts that do not fit | `unsettled-with-a-count-that-cannot-be-read` | `warned` |
| does not say what is there | `part-without-counts-with-why` | `seen` |
| does not say what is there | `part-with-an-empty-why` | `seen` `warned` |
| does not say what is there | `part-with-a-why-of-blanks` | `seen` `warned` |
| does not say what is there | `part-with-used-alone-and-why` | `seen` `warned` |
| does not say what is there | `part-with-of-alone-and-why` | `seen` `warned` |
| does not say what is there | `part-with-a-count-that-cannot-be-read-and-why` | `seen` `warned` |
| does not say what is there | `part-with-more-used-than-there-are-and-why` | `seen` `warned` |
| does not say what is there | `why-taken-away-from-a-part-without-counts` | `readings` `seen` `warned` |
| does not say what is there | `part-without-counts-with-why-in-the-short-form` | `seen` `mark` `told` |
| does not say what is there | `full-stands-before-why` | `seen` |
| does not say what is there | `full-without-as-of-adds-nothing` | `seen` |
| does not say what is there | `full-in-the-short-form-at-an-unreadable-limit` | `seen` `told` |
| does not say what is there | `unknown-beside-part-empty-and-unsettled` | `seen` |
| does not say what is there | `unknown-adds-nothing-to-unread` | `seen` |
| does not say what is there | `unknown-adds-nothing-to-reading-or-withheld` | `seen` |
| says something of its own for whole | `full-today-says-the-time` | `seen` |
| says something of its own for whole | `full-on-another-day-says-the-day` | `seen` |
| says something of its own for whole | `full-judges-today-in-the-readers-zone` | `seen` |
| says something of its own for whole | `full-says-the-year-counted-from-from` | `seen` |
| says something of its own for whole | `full-with-from-judges-today-by-from` | `seen` |
| says something of its own for whole | `full-beside-late` | `seen` |
| says something of its own for whole | `full-moves-with-a-new-as-of` | `readings` `seen` |
| says something of its own for whole | `full-gets-the-day-when-midnight-passes` | `readings` `seen` |
| says something of its own for whole | `full-taken-away` | `readings` `seen` |
| says something of its own for whole | `full-with-heard-at-alone-adds-nothing` | `seen` |
| says something of its own for whole | `full-leaves-the-time-of-heard-at-relative` | `seen` |
| says something of its own for whole | `full-with-an-empty-as-of-adds-nothing` | `seen` |
| says something of its own for whole | `full-with-an-as-of-ahead-adds-nothing` | `seen` |
| says something of its own for whole | `full-in-the-short-form` | `seen` `told` `described` |
| says something of its own for whole | `full-in-german` | `seen` `described` |
| says something of its own for whole | `full-set-by-script` | `readings` `seen` |
| says something of its own for whole | `unknown-says-that-the-age-is-not-known` | `seen` `told` |
| says something of its own for whole | `unknown-is-judged-by-heard-at` | `readings` `seen` |
| says something of its own for whole | `unknown-at-a-limit-without-heard-at-is-said-once` | `seen` |
| says something of its own for whole | `unknown-with-full-adds-no-time` | `seen` |
| says something of its own for whole | `unknown-with-a-capital-is-told` | `seen` |
| says something of its own for whole | `unknown-with-blanks-round-it-is-told` | `seen` |
| says something of its own for whole | `unknown-is-no-word-for-heard-at` | `seen` |
| says something of its own for whole | `unknown-replaced-by-a-moment` | `readings` `seen` |
| says something of its own for whole | `a-moment-replaced-by-unknown` | `readings` `seen` |
| says the same for empty and unread | `unknown-adds-nothing-to-unread` | `seen` |
| says the same for withheld and empty | `unknown-adds-nothing-to-reading-or-withheld` | `seen` |
| says the same for reading and unread | `unknown-adds-nothing-to-reading-or-withheld` | `seen` |
| writes a zero for empty | `unknown-beside-part-empty-and-unsettled` | `seen` |
| writes a zero for empty | `counts-set-to-no-value-are-like-counts-that-are-absent` | `readings` `seen` |
| never says how many | `full-stands-before-why` | `seen` |
| never says how many | `full-without-as-of-adds-nothing` | `seen` |
| never says how many | `full-in-the-short-form-at-an-unreadable-limit` | `seen` `told` |
| never says how many | `unknown-beside-part-empty-and-unsettled` | `seen` |
| shows any counts it is given | `part-with-a-count-that-cannot-be-read-and-why` | `seen` |
| shows any counts it is given | `part-with-more-used-than-there-are-and-why` | `seen` |
| does not tell of counts that it cannot use | `part-with-an-empty-why` | `warned` |
| does not tell of counts that it cannot use | `part-with-a-why-of-blanks` | `warned` |
| does not tell of counts that it cannot use | `part-with-used-alone-and-why` | `warned` |
| does not tell of counts that it cannot use | `part-with-of-alone-and-why` | `warned` |
| does not tell of counts that it cannot use | `part-with-a-count-that-cannot-be-read-and-why` | `warned` |
| does not tell of counts that it cannot use | `part-with-more-used-than-there-are-and-why` | `warned` |
| does not tell of counts that it cannot use | `why-taken-away-from-a-part-without-counts` | `warned` |
| says its words in English on every page | `full-in-german` | `seen` `described` |
| warns about every line | `part-without-counts-with-why` | `warned` |
| warns about every line | `why-taken-away-from-a-part-without-counts` | `readings` |
| warns about every line | `part-without-counts-with-why-in-the-short-form` | `warned` |
| warns about every line | `full-today-says-the-time` | `warned` |
| warns about every line | `full-says-the-year-counted-from-from` | `warned` |
| warns about every line | `full-without-as-of-adds-nothing` | `warned` |
| warns about every line | `unknown-says-that-the-age-is-not-known` | `warned` |
| warns about every line | `unknown-beside-part-empty-and-unsettled` | `warned` |
| warns about every line | `unknown-adds-nothing-to-unread` | `warned` |
| warns about every line | `unknown-adds-nothing-to-reading-or-withheld` | `warned` |
| warns about every line | `unknown-is-judged-by-heard-at` | `warned` |
| warns about every line | `unknown-at-a-limit-without-heard-at-is-said-once` | `warned` |
| warns about every line | `unknown-with-full-adds-no-time` | `warned` |
| warns about every line | `unknown-replaced-by-a-moment` | `warned` |
| warns about every line | `a-moment-replaced-by-unknown` | `warned` |
| says no age | `full-today-says-the-time` | `seen` |
| says no age | `full-on-another-day-says-the-day` | `seen` |
| says no age | `full-judges-today-in-the-readers-zone` | `seen` |
| says no age | `full-says-the-year-counted-from-from` | `seen` |
| says no age | `full-with-from-judges-today-by-from` | `seen` |
| says no age | `full-beside-late` | `seen` |
| says no age | `full-stands-before-why` | `seen` |
| says no age | `full-moves-with-a-new-as-of` | `readings` |
| says no age | `full-gets-the-day-when-midnight-passes` | `readings` `seen` |
| says no age | `full-taken-away` | `readings` `seen` |
| says no age | `full-leaves-the-time-of-heard-at-relative` | `seen` |
| says no age | `full-in-the-short-form` | `told` `described` |
| says no age | `full-in-the-short-form-at-an-unreadable-limit` | `told` |
| says no age | `full-in-german` | `seen` `described` |
| says no age | `full-set-by-script` | `readings` `seen` |
| says no age | `unknown-is-no-word-for-heard-at` | `seen` |
| says no age | `unknown-replaced-by-a-moment` | `seen` |
| says no age | `a-moment-replaced-by-unknown` | `readings` |
| says an age of now without as-of | `part-without-counts-with-why` | `seen` |
| says an age of now without as-of | `part-with-an-empty-why` | `seen` |
| says an age of now without as-of | `part-with-a-why-of-blanks` | `seen` |
| says an age of now without as-of | `part-with-used-alone-and-why` | `seen` |
| says an age of now without as-of | `part-with-of-alone-and-why` | `seen` |
| says an age of now without as-of | `part-with-a-count-that-cannot-be-read-and-why` | `seen` |
| says an age of now without as-of | `part-with-more-used-than-there-are-and-why` | `seen` |
| says an age of now without as-of | `why-taken-away-from-a-part-without-counts` | `readings` `seen` |
| says an age of now without as-of | `part-without-counts-with-why-in-the-short-form` | `told` |
| says an age of now without as-of | `full-without-as-of-adds-nothing` | `seen` |
| says an age of now without as-of | `full-with-heard-at-alone-adds-nothing` | `seen` |
| says an age of now without as-of | `unknown-adds-nothing-to-unread` | `seen` |
| says an age of now without as-of | `unknown-adds-nothing-to-reading-or-withheld` | `seen` |
| rounds the age | `full-with-heard-at-alone-adds-nothing` | `seen` |
| rounds the age | `full-leaves-the-time-of-heard-at-relative` | `seen` |
| does not count the age on | `full-gets-the-day-when-midnight-passes` | `seen` |
| does not count the age on | `unknown-is-judged-by-heard-at` | `seen` |
| does not tell of a time that is no moment | `full-with-an-empty-as-of-adds-nothing` | `warned` |
| does not tell of a time that is no moment | `unknown-with-a-capital-is-told` | `warned` |
| does not tell of a time that is no moment | `unknown-with-blanks-round-it-is-told` | `warned` |
| does not tell of a time that is no moment | `unknown-is-no-word-for-heard-at` | `warned` |
| is never late | `full-beside-late` | `seen` `events` |
| is never late | `full-with-heard-at-alone-adds-nothing` | `seen` |
| is never late | `full-leaves-the-time-of-heard-at-relative` | `seen` |
| is never late | `full-in-the-short-form` | `seen` `mark` `told` `described` |
| is never late | `unknown-is-judged-by-heard-at` | `seen` `events` |
| is never late | `a-moment-replaced-by-unknown` | `readings` |
| is late ten seconds early | `unknown-is-judged-by-heard-at` | `readings` |
| is late ten seconds early | `the-tone-word-goes-when-the-line-warns-by-itself` | `readings` |
| is late ten seconds after the limit | `unknown-is-judged-by-heard-at` | `seen` `events` |
| is late ten seconds after the limit | `the-tone-word-goes-when-the-line-warns-by-itself` | `told` `described` |
| does not become late by itself | `unknown-is-judged-by-heard-at` | `seen` `events` |
| does not become late by itself | `the-tone-word-goes-when-the-line-warns-by-itself` | `told` `described` |
| stays late at a new as-of | `a-moment-replaced-by-unknown` | `seen` |
| warns as soon as it is late | `a-moment-replaced-by-unknown` | `readings` |
| warns as soon as it is late | `a-limit-and-a-total-of-0-count` | `tone` |
| shows the age of heard-at | `full-with-heard-at-alone-adds-nothing` | `seen` |
| shows the age of heard-at | `full-leaves-the-time-of-heard-at-relative` | `seen` |
| does not say when it was last heard | `full-with-heard-at-alone-adds-nothing` | `seen` |
| does not say when it was last heard | `full-leaves-the-time-of-heard-at-relative` | `seen` |
| does not say when it was last heard | `unknown-is-judged-by-heard-at` | `seen` |
| says when it was heard although it is not late | `unknown-is-judged-by-heard-at` | `readings` |
| says nothing of heard-at without as-of | `full-with-heard-at-alone-adds-nothing` | `seen` |
| says nothing of heard-at without as-of | `unknown-is-judged-by-heard-at` | `seen` |
| does not read from | `full-says-the-year-counted-from-from` | `seen` |
| does not read from | `full-with-from-judges-today-by-from` | `seen` |
| takes a limit that is no number for 0 | `full-in-the-short-form-at-an-unreadable-limit` | `seen` `told` |
| does not tell of a heard-at that is no moment | `unknown-is-no-word-for-heard-at` | `warned` |
| does not show why | `part-without-counts-with-why` | `seen` |
| does not show why | `part-with-used-alone-and-why` | `seen` |
| does not show why | `part-with-of-alone-and-why` | `seen` |
| does not show why | `part-with-a-count-that-cannot-be-read-and-why` | `seen` |
| does not show why | `part-with-more-used-than-there-are-and-why` | `seen` |
| does not show why | `why-taken-away-from-a-part-without-counts` | `readings` |
| does not show why | `part-without-counts-with-why-in-the-short-form` | `told` |
| does not show why | `full-stands-before-why` | `seen` |
| shows why before the words | `part-without-counts-with-why` | `seen` |
| shows why before the words | `part-with-used-alone-and-why` | `seen` |
| shows why before the words | `part-with-of-alone-and-why` | `seen` |
| shows why before the words | `part-with-a-count-that-cannot-be-read-and-why` | `seen` |
| shows why before the words | `part-with-more-used-than-there-are-and-why` | `seen` |
| shows why before the words | `why-taken-away-from-a-part-without-counts` | `readings` |
| shows why before the words | `part-without-counts-with-why-in-the-short-form` | `told` |
| shows why before the words | `full-stands-before-why` | `seen` |
| keeps why after it is taken away | `why-taken-away-from-a-part-without-counts` | `seen` `warned` |
| describes nothing | `full-in-the-short-form` | `described` |
| describes nothing | `full-in-german` | `described` |
| shows the whole line in the short form | `part-without-counts-with-why-in-the-short-form` | `seen` |
| shows the whole line in the short form | `full-in-the-short-form` | `seen` |
| shows the whole line in the short form | `full-in-the-short-form-at-an-unreadable-limit` | `seen` |
| shows why in the short form | `part-without-counts-with-why-in-the-short-form` | `seen` |
| draws no mark in the short form | `part-without-counts-with-why-in-the-short-form` | `mark` |
| draws no mark in the short form | `full-in-the-short-form` | `mark` |
| tells only the short form | `part-without-counts-with-why-in-the-short-form` | `told` |
| tells only the short form | `full-in-the-short-form` | `told` `described` |
| tells only the short form | `full-in-the-short-form-at-an-unreadable-limit` | `told` |
| describes with the short form | `full-in-the-short-form` | `described` |
| sends no data-late | `full-beside-late` | `events` |
| sends no data-late | `unknown-is-judged-by-heard-at` | `events` |
| sends data-late each time the page draws | `unknown-is-judged-by-heard-at` | `events` |
| sends nothing when a setting makes it late | `full-beside-late` | `events` |
| sends nothing when it becomes late by itself | `unknown-is-judged-by-heard-at` | `events` |
| sends an event that does not bubble | `full-beside-late` | `events` |
| sends an event that does not bubble | `unknown-is-judged-by-heard-at` | `events` |
| puts the words into the event | `full-beside-late` | `events` |
| puts the words into the event | `unknown-is-judged-by-heard-at` | `events` |
| warns for withheld | `unknown-adds-nothing-to-reading-or-withheld` | `tone` |
| warns for reading | `unknown-adds-nothing-to-reading-or-withheld` | `tone` |
| takes no room for its words | `unknown-says-that-the-age-is-not-known` | `takesRoom` |
| says nothing where the age is not known | `full-with-an-empty-as-of-adds-nothing` | `seen` |
| says nothing where the age is not known | `full-with-an-as-of-ahead-adds-nothing` | `seen` |
| says nothing where the age is not known | `unknown-says-that-the-age-is-not-known` | `seen` `told` `mark` `tone` `toneWithoutColour` `takesRoom` |
| says nothing where the age is not known | `unknown-beside-part-empty-and-unsettled` | `seen` `tone` |
| says nothing where the age is not known | `unknown-is-judged-by-heard-at` | `readings` `seen` |
| says nothing where the age is not known | `unknown-at-a-limit-without-heard-at-is-said-once` | `seen` `tone` |
| says nothing where the age is not known | `unknown-with-full-adds-no-time` | `seen` |
| says nothing where the age is not known | `unknown-with-a-capital-is-told` | `seen` |
| says nothing where the age is not known | `unknown-with-blanks-round-it-is-told` | `seen` |
| says nothing where the age is not known | `unknown-replaced-by-a-moment` | `readings` |
| says nothing where the age is not known | `a-moment-replaced-by-unknown` | `seen` `tone` |
| takes an as-of ahead for now | `full-with-an-as-of-ahead-adds-nothing` | `seen` `warned` |
| allows two minutes ahead | `full-with-an-as-of-ahead-adds-nothing` | `seen` `warned` |
| does not warn where the age is not known | `unknown-says-that-the-age-is-not-known` | `tone` `toneWithoutColour` |
| does not warn where the age is not known | `unknown-beside-part-empty-and-unsettled` | `tone` |
| does not warn where the age is not known | `unknown-at-a-limit-without-heard-at-is-said-once` | `tone` |
| does not warn where the age is not known | `unknown-replaced-by-a-moment` | `readings` |
| does not warn where the age is not known | `a-moment-replaced-by-unknown` | `tone` |
| does not tell where the age is not known | `full-with-an-as-of-ahead-adds-nothing` | `warned` |
| says nothing of the age at a limit it cannot read | `full-in-the-short-form-at-an-unreadable-limit` | `seen` |
| says the age twice at a limit it cannot read | `full-in-the-short-form-at-an-unreadable-limit` | `told` |
| says age not known at a limit it cannot read although the age is known | `full-in-the-short-form-at-an-unreadable-limit` | `seen` `told` |
| drops what is there for the age in the short form | `full-in-the-short-form-at-an-unreadable-limit` | `seen` |
| puts the age before what is there in the short form | `full-in-the-short-form-at-an-unreadable-limit` | `seen` |
| does not judge by heard-at when as-of is unknown | `unknown-is-judged-by-heard-at` | `seen` `events` |
| says late in place of age not known | `unknown-is-judged-by-heard-at` | `seen` |
| has no properties for its attributes | `the-property-full-is-the-attribute` | `properties` |
| has no properties for its attributes | `full-set-by-script` | `readings` `properties` |
| has no properties for its attributes | `counts-set-to-no-value-are-like-counts-that-are-absent` | `properties` |
| does not write the attribute at a property set | `full-set-by-script` | `readings` |
| takes unsettled for an unknown word | `unknown-beside-part-empty-and-unsettled` | `seen` `warned` |
| takes unsettled for whole | `unknown-beside-part-empty-and-unsettled` | `seen` |
| says being read for unsettled | `unknown-beside-part-empty-and-unsettled` | `seen` |
| says part of it for unsettled | `unknown-beside-part-empty-and-unsettled` | `seen` |
| tells of a part without counts although why says it | `part-without-counts-with-why` | `warned` |
| tells of a part without counts although why says it | `why-taken-away-from-a-part-without-counts` | `readings` |
| tells of a part without counts although why says it | `part-without-counts-with-why-in-the-short-form` | `warned` |
| takes any why that is written for words | `part-with-an-empty-why` | `warned` |
| takes any why that is written for words | `part-with-a-why-of-blanks` | `warned` |
| takes a why of blanks for words | `part-with-a-why-of-blanks` | `warned` |
| lets why excuse one count alone | `part-with-used-alone-and-why` | `warned` |
| lets why excuse one count alone | `part-with-of-alone-and-why` | `warned` |
| lets why excuse counts that cannot be used | `part-with-used-alone-and-why` | `warned` |
| lets why excuse counts that cannot be used | `part-with-of-alone-and-why` | `warned` |
| lets why excuse counts that cannot be used | `part-with-a-count-that-cannot-be-read-and-why` | `warned` |
| lets why excuse counts that cannot be used | `part-with-more-used-than-there-are-and-why` | `warned` |
| looks only at used for a part without counts | `part-with-of-alone-and-why` | `warned` |
| remembers a why that is gone | `why-taken-away-from-a-part-without-counts` | `warned` |
| tells of a part that why explains in the short form | `part-without-counts-with-why-in-the-short-form` | `warned` |
| does not read full | `full-today-says-the-time` | `seen` |
| does not read full | `full-on-another-day-says-the-day` | `seen` |
| does not read full | `full-judges-today-in-the-readers-zone` | `seen` |
| does not read full | `full-says-the-year-counted-from-from` | `seen` |
| does not read full | `full-with-from-judges-today-by-from` | `seen` |
| does not read full | `full-beside-late` | `seen` |
| does not read full | `full-stands-before-why` | `seen` |
| does not read full | `full-moves-with-a-new-as-of` | `readings` |
| does not read full | `full-gets-the-day-when-midnight-passes` | `readings` `seen` |
| does not read full | `full-taken-away` | `readings` |
| does not read full | `full-leaves-the-time-of-heard-at-relative` | `seen` |
| does not read full | `full-in-the-short-form` | `told` `described` |
| does not read full | `full-in-the-short-form-at-an-unreadable-limit` | `told` |
| does not read full | `full-in-german` | `seen` `described` |
| does not read full | `full-set-by-script` | `readings` |
| always writes the day with the exact time | `full-today-says-the-time` | `seen` |
| always writes the day with the exact time | `full-with-from-judges-today-by-from` | `seen` |
| always writes the day with the exact time | `full-beside-late` | `seen` |
| always writes the day with the exact time | `full-stands-before-why` | `seen` |
| always writes the day with the exact time | `full-moves-with-a-new-as-of` | `readings` |
| always writes the day with the exact time | `full-gets-the-day-when-midnight-passes` | `readings` |
| always writes the day with the exact time | `full-taken-away` | `readings` |
| always writes the day with the exact time | `full-leaves-the-time-of-heard-at-relative` | `seen` |
| always writes the day with the exact time | `full-in-the-short-form` | `told` `described` |
| always writes the day with the exact time | `full-in-german` | `seen` `described` |
| always writes the day with the exact time | `full-set-by-script` | `readings` |
| never writes the day with the exact time | `full-on-another-day-says-the-day` | `seen` |
| never writes the day with the exact time | `full-judges-today-in-the-readers-zone` | `seen` |
| never writes the day with the exact time | `full-says-the-year-counted-from-from` | `seen` |
| never writes the day with the exact time | `full-gets-the-day-when-midnight-passes` | `seen` |
| never writes the day with the exact time | `full-in-the-short-form-at-an-unreadable-limit` | `told` |
| leaves the year out of the exact time | `full-says-the-year-counted-from-from` | `seen` |
| judges today by UTC | `full-judges-today-in-the-readers-zone` | `seen` |
| judges today by UTC | `full-gets-the-day-when-midnight-passes` | `seen` |
| writes the exact time in UTC | `full-judges-today-in-the-readers-zone` | `seen` |
| writes the exact time in UTC | `full-gets-the-day-when-midnight-passes` | `readings` `seen` |
| judges today by the clock although from is set | `full-with-from-judges-today-by-from` | `seen` |
| keeps full after it is taken away | `full-taken-away` | `seen` |
| keeps full after it is taken away | `full-set-by-script` | `seen` |
| keeps the exact time of the first as-of | `full-moves-with-a-new-as-of` | `readings` |
| keeps the exact time of the first as-of | `full-gets-the-day-when-midnight-passes` | `seen` |
| judges today only when a setting changes | `full-gets-the-day-when-midnight-passes` | `seen` |
| writes the exact time of a moment that is ahead | `full-with-an-as-of-ahead-adds-nothing` | `seen` |
| writes the exact time of heard-at where no age is said | `full-with-heard-at-alone-adds-nothing` | `seen` |
| writes the time of now where no age is said | `full-without-as-of-adds-nothing` | `seen` |
| writes the time of now where no age is said | `full-with-heard-at-alone-adds-nothing` | `seen` |
| writes the exact time of heard-at beside the age | `full-with-heard-at-alone-adds-nothing` | `seen` |
| writes the exact time of heard-at beside the age | `full-leaves-the-time-of-heard-at-relative` | `seen` |
| writes the exact time before the age | `full-today-says-the-time` | `seen` |
| writes the exact time before the age | `full-on-another-day-says-the-day` | `seen` |
| writes the exact time before the age | `full-judges-today-in-the-readers-zone` | `seen` |
| writes the exact time before the age | `full-says-the-year-counted-from-from` | `seen` |
| writes the exact time before the age | `full-with-from-judges-today-by-from` | `seen` |
| writes the exact time before the age | `full-beside-late` | `seen` |
| writes the exact time before the age | `full-stands-before-why` | `seen` |
| writes the exact time before the age | `full-moves-with-a-new-as-of` | `readings` |
| writes the exact time before the age | `full-gets-the-day-when-midnight-passes` | `readings` `seen` |
| writes the exact time before the age | `full-taken-away` | `readings` |
| writes the exact time before the age | `full-leaves-the-time-of-heard-at-relative` | `seen` |
| writes the exact time before the age | `full-in-the-short-form` | `told` `described` |
| writes the exact time before the age | `full-in-the-short-form-at-an-unreadable-limit` | `told` |
| writes the exact time before the age | `full-in-german` | `seen` `described` |
| writes the exact time before the age | `full-set-by-script` | `readings` |
| writes the exact time behind why | `full-stands-before-why` | `seen` |
| drops the exact time when late | `full-beside-late` | `seen` |
| drops the exact time when late | `full-leaves-the-time-of-heard-at-relative` | `seen` |
| drops the exact time when late | `full-in-the-short-form` | `told` `described` |
| shows the exact time in the short form | `full-in-the-short-form` | `seen` |
| shows the exact time in the short form | `full-in-the-short-form-at-an-unreadable-limit` | `seen` |
| tells no exact time in the short form | `full-in-the-short-form` | `told` `described` |
| tells no exact time in the short form | `full-in-the-short-form-at-an-unreadable-limit` | `told` |
| keeps full at a property set to false | `full-set-by-script` | `seen` `properties` |
| leaves full out of the properties | `the-property-full-is-the-attribute` | `properties` |
| leaves full out of the properties | `full-set-by-script` | `readings` |
| tells of the word unknown | `unknown-says-that-the-age-is-not-known` | `warned` |
| tells of the word unknown | `unknown-beside-part-empty-and-unsettled` | `warned` |
| tells of the word unknown | `unknown-adds-nothing-to-unread` | `warned` |
| tells of the word unknown | `unknown-adds-nothing-to-reading-or-withheld` | `warned` |
| tells of the word unknown | `unknown-is-judged-by-heard-at` | `warned` |
| tells of the word unknown | `unknown-at-a-limit-without-heard-at-is-said-once` | `warned` |
| tells of the word unknown | `unknown-with-full-adds-no-time` | `warned` |
| tells of the word unknown | `unknown-replaced-by-a-moment` | `warned` |
| tells of the word unknown | `a-moment-replaced-by-unknown` | `warned` |
| takes any capitals of unknown | `unknown-with-a-capital-is-told` | `warned` |
| takes unknown with blanks around it | `unknown-with-blanks-round-it-is-told` | `warned` |
| takes an empty as-of for unknown | `an-empty-as-of` | `warned` |
| takes an empty as-of for unknown | `an-unknown-as-of-is-judged-by-heard-at` | `warned` |
| takes an empty as-of for unknown | `the-short-form-of-unread-late-and-unknown` | `seen` `told` |
| takes an empty as-of for unknown | `full-with-an-empty-as-of-adds-nothing` | `warned` |
| takes unknown for no as-of | `unknown-says-that-the-age-is-not-known` | `seen` `told` `mark` `tone` `toneWithoutColour` `takesRoom` |
| takes unknown for no as-of | `unknown-beside-part-empty-and-unsettled` | `seen` `tone` |
| takes unknown for no as-of | `unknown-is-judged-by-heard-at` | `readings` `seen` |
| takes unknown for no as-of | `unknown-at-a-limit-without-heard-at-is-said-once` | `warned` |
| takes unknown for no as-of | `unknown-with-full-adds-no-time` | `seen` |
| takes unknown for no as-of | `unknown-replaced-by-a-moment` | `readings` |
| takes unknown for no as-of | `a-moment-replaced-by-unknown` | `warned` |
| says nothing for unknown | `unknown-says-that-the-age-is-not-known` | `seen` `told` `mark` `tone` `toneWithoutColour` `takesRoom` |
| says nothing for unknown | `unknown-beside-part-empty-and-unsettled` | `seen` `tone` |
| says nothing for unknown | `unknown-is-judged-by-heard-at` | `readings` `seen` |
| says nothing for unknown | `unknown-at-a-limit-without-heard-at-is-said-once` | `seen` `tone` |
| says nothing for unknown | `unknown-with-full-adds-no-time` | `seen` |
| says nothing for unknown | `unknown-replaced-by-a-moment` | `readings` |
| says nothing for unknown | `a-moment-replaced-by-unknown` | `seen` `tone` |
| does not warn at the word unknown | `unknown-says-that-the-age-is-not-known` | `tone` `toneWithoutColour` |
| does not warn at the word unknown | `unknown-beside-part-empty-and-unsettled` | `tone` |
| does not warn at the word unknown | `unknown-at-a-limit-without-heard-at-is-said-once` | `tone` |
| does not warn at the word unknown | `unknown-replaced-by-a-moment` | `readings` |
| does not warn at the word unknown | `a-moment-replaced-by-unknown` | `tone` |
| does not judge by heard-at at the word unknown | `unknown-is-judged-by-heard-at` | `seen` `events` |
| says age not known twice at a limit for unknown | `unknown-at-a-limit-without-heard-at-is-said-once` | `seen` |
| says age not known twice at a limit for unknown | `a-moment-replaced-by-unknown` | `seen` |
| tells of unknown at a limit without heard-at | `unknown-at-a-limit-without-heard-at-is-said-once` | `warned` |
| tells of unknown at a limit without heard-at | `a-moment-replaced-by-unknown` | `warned` |
| adds age not known to unread at unknown | `unknown-adds-nothing-to-unread` | `seen` |
| adds age not known to reading and withheld at unknown | `unknown-adds-nothing-to-reading-or-withheld` | `seen` `tone` |
| takes unknown as a word of heard-at too | `unknown-is-no-word-for-heard-at` | `warned` |
| keeps the age that unknown replaced | `a-moment-replaced-by-unknown` | `seen` `tone` |
| keeps unknown after a good moment | `unknown-replaced-by-a-moment` | `seen` `tone` |
| does not say what is there | `counts-set-to-no-value-are-like-counts-that-are-absent` | `readings` `seen` |
| does not say what is there | `unknown-leaves-unread-a-warning` | `seen` |
| does not say what is there | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `seen` |
| does not say what is there | `an-empty-as-of-beside-reading-is-not-unknown` | `seen` |
| does not say what is there | `an-empty-as-of-beside-withheld-is-not-unknown` | `seen` |
| says something of its own for whole | `unknown-is-no-word-for-from` | `readings` `seen` |
| says the same for empty and unread | `unknown-leaves-unread-a-warning` | `seen` |
| says the same for withheld and empty | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `seen` |
| says the same for withheld and empty | `an-empty-as-of-beside-withheld-is-not-unknown` | `seen` |
| says the same for reading and unread | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `seen` |
| says the same for reading and unread | `an-empty-as-of-beside-reading-is-not-unknown` | `seen` |
| never says how many | `counts-set-to-no-value-are-like-counts-that-are-absent` | `readings` |
| warns about every line | `counts-set-to-no-value-are-like-counts-that-are-absent` | `readings` `warned` |
| warns about every line | `unknown-leaves-unread-a-warning` | `warned` |
| warns about every line | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `warned` |
| says no age | `unknown-is-no-word-for-from` | `readings` `seen` |
| says an age of now without as-of | `counts-set-to-no-value-are-like-counts-that-are-absent` | `readings` `seen` |
| says an age of now without as-of | `unknown-leaves-unread-a-warning` | `seen` |
| says an age of now without as-of | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `seen` |
| rounds the age | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `seen` |
| rounds the age | `the-tone-word-goes-when-the-line-warns-by-itself` | `readings` |
| does not count the age on | `unknown-is-no-word-for-from` | `seen` |
| does not count the age on | `the-tone-word-goes-when-the-line-warns-by-itself` | `told` `described` |
| does not tell of a time that is no moment | `unknown-is-no-word-for-from` | `readings` `warned` |
| does not tell of a time that is no moment | `an-empty-as-of-beside-reading-is-not-unknown` | `warned` |
| does not tell of a time that is no moment | `an-empty-as-of-beside-withheld-is-not-unknown` | `warned` |
| is never late | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `seen` `tone` `toneWithoutColour` `events` |
| never warns | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `tone` `toneWithoutColour` |
| never warns | `the-tone-word-goes-when-the-line-warns-by-itself` | `told` `described` |
| never warns | `a-limit-and-a-total-of-0-count` | `tone` |
| shows the age of heard-at | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `seen` |
| does not say when it was last heard | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `seen` |
| says nothing of heard-at without as-of | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `seen` |
| does not read from | `unknown-is-no-word-for-from` | `readings` `warned` |
| does not tell of a from that is no moment | `unknown-is-no-word-for-from` | `readings` `warned` |
| says late in place of what is there | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `seen` |
| does not say late beside what is there | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `seen` |
| does not show why | `counts-set-to-no-value-are-like-counts-that-are-absent` | `readings` `seen` |
| shows why before the words | `counts-set-to-no-value-are-like-counts-that-are-absent` | `readings` `seen` |
| tells a warning by colour alone | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `toneWithoutColour` |
| does not warn for unread | `unknown-leaves-unread-a-warning` | `tone` `toneWithoutColour` |
| lets what is there hold over very late | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `tone` `toneWithoutColour` |
| says nothing where the age is not known | `an-empty-as-of-beside-reading-is-not-unknown` | `seen` `tone` `toneWithoutColour` |
| says nothing where the age is not known | `an-empty-as-of-beside-withheld-is-not-unknown` | `seen` `tone` `toneWithoutColour` |
| does not warn where the age is not known | `an-empty-as-of-beside-reading-is-not-unknown` | `tone` `toneWithoutColour` |
| does not warn where the age is not known | `an-empty-as-of-beside-withheld-is-not-unknown` | `tone` `toneWithoutColour` |
| does not judge by heard-at when as-of is unknown | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `seen` `tone` `toneWithoutColour` `events` |
| stands still at a from that is no moment | `unknown-is-no-word-for-from` | `seen` |
| tells of a part without counts although why says it | `counts-set-to-no-value-are-like-counts-that-are-absent` | `warned` |
| tells of the word unknown | `unknown-leaves-unread-a-warning` | `warned` |
| tells of the word unknown | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `warned` |
| takes an empty as-of for unknown | `an-empty-as-of-beside-reading-is-not-unknown` | `seen` `tone` `toneWithoutColour` `warned` |
| takes an empty as-of for unknown | `an-empty-as-of-beside-withheld-is-not-unknown` | `seen` `tone` `toneWithoutColour` `warned` |
| does not judge by heard-at at the word unknown | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `seen` `tone` `toneWithoutColour` `events` |
| adds age not known to unread at unknown | `unknown-leaves-unread-a-warning` | `seen` |
| adds age not known to reading and withheld at unknown | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `seen` |
| takes a count set to null for 0 | `counts-set-to-no-value-are-like-counts-that-are-absent` | `seen` `properties` |
| writes NaN for a count set to undefined | `counts-set-to-no-value-are-like-counts-that-are-absent` | `warned` `properties` |
| takes unknown as a word of from too | `unknown-is-no-word-for-from` | `readings` `warned` |
| stands still at unknown in from | `unknown-is-no-word-for-from` | `seen` |
| takes the warning of unread away at unknown | `unknown-leaves-unread-a-warning` | `tone` `toneWithoutColour` |
| does not judge by heard-at for reading at unknown | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `seen` `tone` `toneWithoutColour` `events` |
| does not judge by heard-at for withheld at unknown | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `seen` `tone` `toneWithoutColour` `events` |
| takes an empty as-of of reading for unknown | `an-empty-as-of-beside-reading-is-not-unknown` | `seen` `tone` `toneWithoutColour` `warned` |
| takes an empty as-of of withheld for unknown | `an-empty-as-of-beside-withheld-is-not-unknown` | `seen` `tone` `toneWithoutColour` `warned` |
| does not say what is there | `part-with-an-empty-count-says-no-number` | `seen` `warned` |
| shows any counts it is given | `part-with-an-empty-count-says-no-number` | `seen` `digits` |
| does not tell of counts that it cannot use | `part-with-an-empty-count-says-no-number` | `warned` |
| says an age of now without as-of | `part-with-an-empty-count-says-no-number` | `seen` |
| takes any total | `part-with-an-empty-count-says-no-number` | `seen` `digits` |
| reads an empty count as 0 | `part-with-an-empty-count-says-no-number` | `seen` `digits` `warned` |
| says something of its own for whole | `whole-with-an-empty-count-stays-whole` | `seen` |
| says an age of now without as-of | `whole-with-an-empty-count-stays-whole` | `seen` |
| does not tell of whole with counts that do not fit | `whole-with-an-empty-count-stays-whole` | `warned` |
| takes whole for part with counts it cannot read | `whole-with-an-empty-count-stays-whole` | `seen` |
| reads an empty count as 0 | `whole-with-an-empty-count-stays-whole` | `seen` `contradictions` |
| says something of its own for whole | `an-empty-late-after-is-no-limit` | `seen` |
| says something of its own for whole | `an-empty-very-late-after-is-no-limit` | `seen` |
| says no age | `an-empty-late-after-is-no-limit` | `seen` |
| says no age | `an-empty-very-late-after-is-no-limit` | `seen` |
| takes a limit that is no number for 0 | `an-empty-late-after-is-no-limit` | `seen` `events` |
| takes a limit that is no number for 0 | `an-empty-very-late-after-is-no-limit` | `seen` `tone` `events` |
| takes a limit that is no number for 0 | `a-late-after-of-blanks-is-no-limit` | `seen` `events` |
| takes a limit that is no number for 0 | `a-very-late-after-of-blanks-is-no-limit` | `seen` `tone` `events` |
| does not tell of a limit that is no number | `an-empty-late-after-is-no-limit` | `warned` |
| does not tell of a limit that is no number | `an-empty-very-late-after-is-no-limit` | `warned` |
| does not tell of a limit that is no number | `a-late-after-of-blanks-is-no-limit` | `warned` |
| does not tell of a limit that is no number | `a-very-late-after-of-blanks-is-no-limit` | `warned` |
| says the age twice at a limit it cannot read | `an-empty-late-after-is-no-limit` | `seen` |
| says the age twice at a limit it cannot read | `a-late-after-of-blanks-is-no-limit` | `seen` |
| says the age twice at a limit it cannot read | `a-very-late-after-of-blanks-is-no-limit` | `seen` |
| warns at a limit it cannot read although the age is known | `an-empty-late-after-is-no-limit` | `tone` |
| warns at a limit it cannot read although the age is known | `a-late-after-of-blanks-is-no-limit` | `tone` |
| warns at a limit it cannot read although the age is known | `a-very-late-after-of-blanks-is-no-limit` | `tone` |
| says age not known at a limit it cannot read although the age is known | `an-empty-late-after-is-no-limit` | `seen` `tone` |
| says age not known at a limit it cannot read although the age is known | `a-late-after-of-blanks-is-no-limit` | `seen` `tone` |
| says age not known at a limit it cannot read although the age is known | `a-very-late-after-of-blanks-is-no-limit` | `seen` `tone` |
| reads an empty late-after as 0 | `an-empty-late-after-is-no-limit` | `seen` `events` `warned` |
| reads an empty late-after as 0 | `a-late-after-of-blanks-is-no-limit` | `seen` `events` `warned` |
| reads an empty very-late-after as 0 | `an-empty-very-late-after-is-no-limit` | `seen` `tone` `events` |
| reads an empty very-late-after as 0 | `a-very-late-after-of-blanks-is-no-limit` | `seen` `tone` `events` |
| says something of its own for whole | `the-tone-word-in-german` | `seen` `told` `described` |
| says something of its own for whole | `the-tone-word-goes-with-the-tone` | `readings` `takesRoom` `told` `described` |
| says something of its own for whole | `the-tone-word-gives-way-to-why` | `readings` `seen` `told` `described` |
| says its words in English on every page | `the-tone-word-in-german` | `told` `described` |
| says an age of now without as-of | `the-tone-word-in-german` | `seen` `told` `described` |
| says an age of now without as-of | `the-tone-word-goes-with-the-tone` | `readings` `takesRoom` `told` `described` |
| says an age of now without as-of | `the-tone-word-gives-way-to-why` | `readings` `seen` `told` `described` |
| does not show why | `the-tone-word-gives-way-to-why` | `seen` `told` `described` |
| shows why only beside other words | `the-tone-word-gives-way-to-why` | `seen` `told` `described` |
| describes nothing | `a-tone-on-a-line-with-nothing-to-say` | `described` |
| describes nothing | `the-tone-word-in-german` | `described` |
| describes nothing | `the-tone-word-goes-with-the-tone` | `readings` |
| describes nothing | `the-tone-word-gives-way-to-why` | `readings` `described` |
| describes nothing | `tone-in-the-short-form-without-why` | `described` |
| keeps the first words in the description | `the-tone-word-goes-with-the-tone` | `described` |
| keeps the first words in the description | `the-tone-word-gives-way-to-why` | `described` |
| keeps the first words in the description | `the-tone-word-goes-when-the-line-warns-by-itself` | `described` |
| describes with the short form | `tone-in-the-short-form-without-why` | `described` |
| keeps room when it has nothing to say | `the-tone-word-goes-with-the-tone` | `takesRoom` |
| tells what it first drew | `the-tone-word-gives-way-to-why` | `told` `described` |
| tells what it first drew | `the-tone-word-goes-when-the-line-warns-by-itself` | `told` `described` |
| ignores tone | `the-tone-word-in-german` | `takesRoom` `tone` `told` `described` |
| ignores tone | `the-tone-word-goes-with-the-tone` | `readings` |
| ignores tone | `the-tone-word-gives-way-to-why` | `readings` `tone` |
| takes error for warning | `the-tone-word-in-german` | `tone` `told` `described` |
| takes error for warning | `the-tone-word-goes-with-the-tone` | `readings` |
| does not tell of a tone without why | `the-tone-word-in-german` | `warned` |
| does not tell of a tone without why | `the-tone-word-goes-with-the-tone` | `warned` |
| says a word of its own for the tone | `the-tone-word-in-german` | `seen` `told` `described` |
| says a word of its own for the tone | `the-tone-word-goes-with-the-tone` | `readings` |
| says a word of its own for the tone | `the-tone-word-gives-way-to-why` | `readings` `seen` `told` `described` |
| tells nothing of a sign drawn alone | `a-tone-on-a-line-with-nothing-to-say` | `told` `described` |
| tells nothing of a sign drawn alone | `the-tone-word-in-german` | `told` `described` |
| tells nothing of a sign drawn alone | `the-tone-word-goes-with-the-tone` | `readings` |
| tells nothing of a sign drawn alone | `the-tone-word-gives-way-to-why` | `readings` |
| tells nothing of a sign drawn alone | `tone-in-the-short-form-without-why` | `told` `described` |
| says warning for a sign of error | `the-tone-word-in-german` | `told` `described` |
| says warning for a sign of error | `the-tone-word-goes-with-the-tone` | `readings` |
| keeps the word of a tone that is gone | `the-tone-word-goes-with-the-tone` | `told` `described` |
| draws no sign on a line with nothing to say | `the-tone-word-in-german` | `takesRoom` |
| draws no sign on a line with nothing to say | `the-tone-word-goes-with-the-tone` | `readings` |
| keeps the tone after it is taken away | `the-tone-word-goes-with-the-tone` | `takesRoom` `tone` `told` `described` |
| does not say what is there | `a-warning-tone-beside-counts` | `seen` `told` `described` |
| does not say what is there | `a-warning-tone-on-a-line-that-warns-by-itself` | `seen` `told` `described` |
| does not say what is there | `an-error-tone-on-a-line-that-warns-by-itself` | `seen` `told` `described` |
| does not say what is there | `the-tone-word-in-the-short-form` | `seen` `told` `described` |
| says the same for empty and unread | `a-warning-tone-on-a-line-that-warns-by-itself` | `seen` `told` `described` |
| says the same for empty and unread | `an-error-tone-on-a-line-that-warns-by-itself` | `seen` `told` `described` |
| never says how many | `a-warning-tone-beside-counts` | `seen` `told` `described` |
| never says how many | `a-limit-and-a-total-of-0-count` | `seen` |
| says an age of now without as-of | `a-warning-tone-beside-counts` | `seen` `told` `described` |
| says an age of now without as-of | `a-warning-tone-on-a-line-that-warns-by-itself` | `seen` `told` `described` |
| says an age of now without as-of | `an-error-tone-on-a-line-that-warns-by-itself` | `seen` `told` `described` |
| says an age of now without as-of | `the-tone-word-in-the-short-form` | `told` `described` |
| describes nothing | `a-warning-tone-beside-counts` | `described` |
| describes nothing | `a-warning-tone-on-a-line-that-warns-by-itself` | `described` |
| describes nothing | `an-error-tone-on-a-line-that-warns-by-itself` | `described` |
| describes nothing | `the-tone-word-in-the-short-form` | `described` |
| describes nothing | `the-tone-word-goes-when-the-line-warns-by-itself` | `readings` `described` |
| shows the whole line in the short form | `the-tone-word-in-the-short-form` | `seen` |
| draws no mark in the short form | `the-tone-word-in-the-short-form` | `mark` |
| tells only the short form | `the-tone-word-in-the-short-form` | `told` `described` |
| describes with the short form | `the-tone-word-in-the-short-form` | `described` |
| writes a zero where the figure would stand | `a-warning-tone-on-a-line-that-warns-by-itself` | `seen` `told` `described` |
| writes a zero where the figure would stand | `an-error-tone-on-a-line-that-warns-by-itself` | `seen` `told` `described` |
| warns for part | `a-warning-tone-beside-counts` | `told` `described` |
| warns for part | `a-limit-and-a-total-of-0-count` | `tone` |
| does not warn for unread | `a-warning-tone-on-a-line-that-warns-by-itself` | `told` `described` |
| takes unsettled for an unknown word | `the-tone-word-in-the-short-form` | `seen` `told` `described` |
| takes unsettled for whole | `the-tone-word-in-the-short-form` | `seen` `told` `described` |
| says being read for unsettled | `the-tone-word-in-the-short-form` | `seen` `told` `described` |
| says part of it for unsettled | `the-tone-word-in-the-short-form` | `seen` `told` `described` |
| warns for unsettled | `the-tone-word-in-the-short-form` | `told` `described` |
| says the full words for unsettled in the short form | `the-tone-word-in-the-short-form` | `seen` |
| ignores tone | `a-warning-tone-beside-counts` | `tone` `told` `described` |
| ignores tone | `an-error-tone-on-a-line-that-warns-by-itself` | `tone` `told` `described` |
| ignores tone | `the-tone-word-in-the-short-form` | `tone` `told` `described` |
| ignores tone | `the-tone-word-goes-when-the-line-warns-by-itself` | `readings` |
| takes error for warning | `an-error-tone-on-a-line-that-warns-by-itself` | `tone` `told` `described` |
| does not tell of a tone without why | `a-warning-tone-beside-counts` | `warned` |
| does not tell of a tone without why | `a-warning-tone-on-a-line-that-warns-by-itself` | `warned` |
| does not tell of a tone without why | `an-error-tone-on-a-line-that-warns-by-itself` | `warned` |
| does not tell of a tone without why | `the-tone-word-in-the-short-form` | `warned` |
| says a word of its own for the tone | `a-warning-tone-beside-counts` | `seen` `told` `described` |
| says a word of its own for the tone | `a-warning-tone-on-a-line-that-warns-by-itself` | `seen` `told` `described` |
| says a word of its own for the tone | `an-error-tone-on-a-line-that-warns-by-itself` | `seen` `told` `described` |
| says a word of its own for the tone | `the-tone-word-in-the-short-form` | `told` `described` |
| says a word of its own for the tone | `the-tone-word-goes-when-the-line-warns-by-itself` | `readings` `told` `described` |
| says warning for a sign of error | `a-tone-without-why-gives-the-sign-alone` | `told` `described` |
| says warning for a sign of error | `an-error-tone-on-a-line-that-warns-by-itself` | `told` `described` |
| keeps telling the word of the tone beside a why that comes later | `the-tone-word-gives-way-to-why` | `told` `described` |
| tells the word of the tone only where the line has no other words | `a-tone-without-why-gives-the-sign-alone` | `told` `described` |
| tells the word of the tone only where the line has no other words | `a-warning-tone-beside-counts` | `told` `described` |
| tells the word of the tone only where the line has no other words | `an-error-tone-on-a-line-that-warns-by-itself` | `told` `described` |
| tells the word of the tone only where the line has no other words | `the-tone-word-in-the-short-form` | `told` `described` |
| tells the word of the tone only where the line has no other words | `the-tone-word-goes-when-the-line-warns-by-itself` | `readings` |
| tells the word of a tone that changes nothing | `a-warning-tone-on-a-line-that-warns-by-itself` | `told` `described` |
| tells the word of a tone that changes nothing | `the-tone-word-goes-when-the-line-warns-by-itself` | `told` `described` |
| draws a word of its own for a warning tone that changes nothing | `tone-warning-on-every-state` | `seen` |
| draws a word of its own for a warning tone that changes nothing | `a-warning-tone-on-a-line-that-warns-by-itself` | `seen` `told` `described` |
| draws a word of its own for a warning tone that changes nothing | `the-tone-word-goes-when-the-line-warns-by-itself` | `told` `described` |
| tells no word of a tone on a line that warns by itself | `an-error-tone-on-a-line-that-warns-by-itself` | `told` `described` |
| tells the word of a tone beside why | `tone-warning-on-every-state` | `described` |
| tells the word of a tone beside why | `tone-error-on-every-state` | `described` |
| tells the word of a tone beside why | `a-warning-tone-on-a-late-line` | `described` |
| tells the word of a tone beside why | `an-error-tone-on-a-very-late-line` | `described` |
| tells the word of a tone beside why | `the-tone-word-gives-way-to-why` | `told` `described` |
| tells the word of a tone beside why | `tone-in-the-short-form` | `told` `described` |
| tells the word of a tone beside why | `tone-taken-away` | `readings` |
| tells the word of a tone beside why | `the-properties-what-and-tone-are-set` | `described` |
| puts the word of the tone behind the words | `a-tone-without-why-gives-the-sign-alone` | `told` `described` |
| puts the word of the tone behind the words | `a-warning-tone-beside-counts` | `told` `described` |
| puts the word of the tone behind the words | `an-error-tone-on-a-line-that-warns-by-itself` | `told` `described` |
| puts the word of the tone behind the words | `the-tone-word-in-the-short-form` | `told` `described` |
| puts the word of the tone behind the words | `the-tone-word-goes-when-the-line-warns-by-itself` | `readings` |
| tells no word of a tone in the short form | `the-tone-word-in-the-short-form` | `told` `described` |
| tells no word of a tone in the short form | `tone-in-the-short-form-without-why` | `told` `described` |
| draws no tone in the short form | `the-tone-word-in-the-short-form` | `tone` `told` `described` |
| says something of its own for whole | `a-day-that-does-not-exist-is-no-moment` | `seen` |
| says something of its own for whole | `a-29th-of-february-of-a-leap-year-is-a-moment` | `seen` |
| says something of its own for whole | `a-month-that-does-not-exist-is-no-moment` | `seen` |
| says something of its own for whole | `a-minute-or-an-offset-that-does-not-exist-is-no-moment` | `seen` |
| says something of its own for whole | `a-heard-at-at-a-time-that-does-not-exist` | `seen` |
| says something of its own for whole | `the-tone-word-goes-when-the-line-warns-by-itself` | `readings` `told` `described` |
| says something of its own for whole | `a-late-after-of-blanks-is-no-limit` | `seen` |
| says something of its own for whole | `a-very-late-after-of-blanks-is-no-limit` | `seen` |
| says something of its own for whole | `a-limit-and-a-total-of-0-count` | `seen` |
| warns about every line | `a-29th-of-february-of-a-leap-year-is-a-moment` | `warned` |
| says no age | `a-29th-of-february-of-a-leap-year-is-a-moment` | `seen` |
| says no age | `a-heard-at-at-a-time-that-does-not-exist` | `seen` |
| says no age | `the-tone-word-goes-when-the-line-warns-by-itself` | `readings` `told` `described` |
| says no age | `a-late-after-of-blanks-is-no-limit` | `seen` |
| says no age | `a-very-late-after-of-blanks-is-no-limit` | `seen` |
| says no age | `a-limit-and-a-total-of-0-count` | `seen` |
| does not tell of a time that is no moment | `a-day-that-does-not-exist-is-no-moment` | `warned` |
| does not tell of a time that is no moment | `a-month-that-does-not-exist-is-no-moment` | `warned` |
| does not tell of a time that is no moment | `a-minute-or-an-offset-that-does-not-exist-is-no-moment` | `warned` |
| does not tell of a time that is no moment | `a-heard-at-at-a-time-that-does-not-exist` | `warned` |
| is never late | `a-heard-at-at-a-time-that-does-not-exist` | `seen` `events` |
| is never late | `the-tone-word-goes-when-the-line-warns-by-itself` | `told` `described` |
| is never late | `a-limit-and-a-total-of-0-count` | `seen` `tone` `events` |
| does not read from | `a-29th-of-february-of-a-leap-year-is-a-moment` | `seen` |
| does not tell of a heard-at that is no moment | `a-heard-at-at-a-time-that-does-not-exist` | `warned` |
| takes a heard-at that is no moment for a sign of life | `a-heard-at-at-a-time-that-does-not-exist` | `seen` `events` |
| sends no data-late | `a-heard-at-at-a-time-that-does-not-exist` | `events` |
| sends no data-late | `a-limit-and-a-total-of-0-count` | `events` |
| sends no data-late | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `events` |
| sends nothing when a setting makes it late | `a-heard-at-at-a-time-that-does-not-exist` | `events` |
| sends nothing when a setting makes it late | `a-limit-and-a-total-of-0-count` | `events` |
| sends nothing when a setting makes it late | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `events` |
| sends an event that does not bubble | `a-heard-at-at-a-time-that-does-not-exist` | `events` |
| sends an event that does not bubble | `a-limit-and-a-total-of-0-count` | `events` |
| sends an event that does not bubble | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `events` |
| puts the words into the event | `a-heard-at-at-a-time-that-does-not-exist` | `events` |
| puts the words into the event | `a-limit-and-a-total-of-0-count` | `events` |
| puts the words into the event | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `events` |
| says nothing where the age is not known | `a-day-that-does-not-exist-is-no-moment` | `seen` `tone` |
| says nothing where the age is not known | `a-month-that-does-not-exist-is-no-moment` | `seen` `tone` |
| says nothing where the age is not known | `a-minute-or-an-offset-that-does-not-exist-is-no-moment` | `seen` `tone` |
| does not warn where the age is not known | `a-day-that-does-not-exist-is-no-moment` | `tone` |
| does not warn where the age is not known | `a-month-that-does-not-exist-is-no-moment` | `tone` |
| does not warn where the age is not known | `a-minute-or-an-offset-that-does-not-exist-is-no-moment` | `tone` |
| takes a day that does not exist | `a-day-that-does-not-exist-is-no-moment` | `seen` `tone` `events` `warned` |
| takes a month that does not exist | `a-month-that-does-not-exist-is-no-moment` | `seen` `tone` `warned` |
| takes a time that does not exist | `a-minute-or-an-offset-that-does-not-exist-is-no-moment` | `seen` `tone` `warned` |
| takes a time that does not exist | `a-heard-at-at-a-time-that-does-not-exist` | `seen` `events` `warned` |
| takes no 29 February for a day | `a-29th-of-february-of-a-leap-year-is-a-moment` | `seen` `tone` `warned` |
| does not say what is there | `part-with-a-count-of-0-alone-and-why` | `seen` `warned` |
| does not say what is there | `a-limit-and-a-total-of-0-count` | `seen` |
| does not tell of counts that it cannot use | `part-with-a-count-of-0-alone-and-why` | `warned` |
| warns about every line | `full-moves-with-a-new-as-of` | `warned` |
| warns about every line | `a-limit-and-a-total-of-0-count` | `warned` |
| says an age of now without as-of | `part-with-a-count-of-0-alone-and-why` | `seen` |
| says an age of now without as-of | `a-limit-and-a-total-of-0-count` | `seen` |
| does not show why | `part-with-a-count-of-0-alone-and-why` | `seen` |
| shows why before the words | `part-with-a-count-of-0-alone-and-why` | `seen` |
| draws no mark in the short form | `unknown-says-that-the-age-is-not-known` | `mark` |
| says nothing where the age is not known | `full-moves-with-a-new-as-of` | `seen` |
| drops age not known in the short form | `unknown-says-that-the-age-is-not-known` | `seen` `mark` `takesRoom` |
| lets why excuse one count alone | `part-with-a-count-of-0-alone-and-why` | `warned` |
| lets why excuse counts that cannot be used | `part-with-a-count-of-0-alone-and-why` | `warned` |
| tells of the word unknown | `full-moves-with-a-new-as-of` | `warned` |
| takes unknown for no as-of | `full-moves-with-a-new-as-of` | `seen` |
| says nothing for unknown | `full-moves-with-a-new-as-of` | `seen` |
| keeps the age that unknown replaced | `full-moves-with-a-new-as-of` | `seen` |
| says nothing for unknown in the short form | `unknown-says-that-the-age-is-not-known` | `seen` `mark` `takesRoom` |
| drops the exact time when the age is now | `full-today-says-the-time` | `seen` |
| keeps the exact time when the age becomes unknown | `full-moves-with-a-new-as-of` | `seen` |
| takes a count of 0 alone for no count | `part-with-a-count-of-0-alone-and-why` | `warned` |
| judges what it tells before the turn has ended | `late-and-fresh-again-in-one-turn` | `events` |
| judges what it tells before the turn has ended | `counts-set-to-no-value-are-like-counts-that-are-absent` | `warned` |
| takes both counts away when one is set to no value | `counts-set-to-no-value-are-like-counts-that-are-absent` | `properties` |
| leaves the attribute of a count that is set to no value | `counts-set-to-no-value-are-like-counts-that-are-absent` | `properties` |
| takes a total of 0 for none | `a-limit-and-a-total-of-0-count` | `seen` `warned` |
| takes a limit of 0 for none | `a-limit-and-a-total-of-0-count` | `seen` `tone` `events` `warned` |
| takes a very-late-after of 0 for none | `a-limit-and-a-total-of-0-count` | `tone` |
| does not tell of a limit that is an empty text | `an-empty-late-after-is-no-limit` | `warned` |
| does not tell of a limit that is an empty text | `an-empty-very-late-after-is-no-limit` | `warned` |
| does not tell of a limit of blanks | `a-late-after-of-blanks-is-no-limit` | `warned` |
| does not tell of a limit of blanks | `a-very-late-after-of-blanks-is-no-limit` | `warned` |
| sends no data-late for a line that is reading or withheld | `unknown-with-reading-or-withheld-is-very-late-by-heard-at` | `events` |
| keeps telling the word of the tone when the line warns by itself | `the-tone-word-goes-when-the-line-warns-by-itself` | `told` `described` |
| shows full set by a property without writing the attribute | `full-set-by-script` | `readings` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input and
clock, and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation
imports `dataStateSuite` from `@webeverything/conformance-vectors`.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| DS-1 | `what-stands-behind-the-counts` `what-comes-before-late-the-age-and-why` `what-without-counts-is-not-shown` `what-with-used-alone-is-not-shown` `what-says-nothing-in-other-states` `what-is-text` `what-in-the-short-form` `what-with-whole-and-fewer-used` `what-taken-away` `what-in-german` `unsettled-says-that-it-can-still-change` `unsettled-is-never-alike` `unsettled-with-why` `unsettled-with-equal-counts` `unsettled-with-more-used-than-there-are` `unsettled-with-a-count-that-cannot-be-read` `unsettled-with-fewer-used-is-part` `unsettled-again-when-the-counts-agree` `unsettled-and-late` `unsettled-asks-for-an-age-at-a-limit` `unsettled-in-the-short-form` `unsettled-and-late-in-the-short-form` `unsettled-in-german` `whole-says-nothing` `no-state-is-whole` `part-says-how-many` `empty-says-that-there-is-nothing` `unread-says-that-it-could-not-be-read` `withheld-says-that-it-is-not-given` `reading-says-that-it-is-being-read` `an-unknown-word-is-unread` `four-words-that-are-never-alike` `part-without-counts` `part-with-used-alone` `part-with-of-alone` `part-with-a-count-that-is-no-number` `part-with-a-count-that-is-not-whole` `part-with-a-count-below-nothing` `part-with-more-used-than-there-are` `part-with-all-of-them` `part-with-none-used` `counts-belong-to-part-alone` `counts-that-change` `a-state-that-changes` `a-state-taken-away-is-whole` `the-words-in-german` `the-language-changes` `an-empty-state-is-unread` `an-empty-state-with-counts-is-unread` `the-property-set-to-null-is-unread` `the-property-set-to-undefined-is-unread` `used-without-a-state-is-part` `of-without-a-state-is-part` `counts-without-a-state-are-part` `whole-with-fewer-used-is-part` `whole-again-when-the-counts-agree` `whole-with-all-of-them-used-tells-nothing` `whole-with-more-used-than-there-are-stays-whole` `whole-with-one-count-alone-tells-nothing` `whole-with-a-count-that-cannot-be-read-stays-whole` `whole-taken-away-from-counts-is-part` `part-with-a-total-that-is-no-count` `counts-do-not-change-withheld-or-reading` `the-short-form-has-a-word-for-each-state` `part-without-counts-with-why` `part-with-an-empty-why` `part-with-a-why-of-blanks` `part-with-used-alone-and-why` `part-with-a-count-of-0-alone-and-why` `part-with-of-alone-and-why` `part-with-a-count-that-cannot-be-read-and-why` `part-with-more-used-than-there-are-and-why` `why-taken-away-from-a-part-without-counts` `part-without-counts-with-why-in-the-short-form` `part-with-an-empty-count-says-no-number` `whole-with-an-empty-count-stays-whole` | the language that the part puts on its own words where it has none for the page's (RV-11): no key reads it; how a count is written beyond a whole number from 0, such as with a sign, blanks round it, an exponent or another base (`+5`, ` 5 `, `1e2`, `0x10`): the page says nothing of it |
| DS-2 | `the-age-is-said` `the-age-is-cut-not-rounded` `under-a-minute-is-now` `the-age-counts-on` `without-as-of-nothing-of-the-age` `as-of-taken-away` `as-of-taken-away-without-a-limit` `a-blank-for-the-t-and-an-offset-without-a-colon` `small-letters-are-no-moment` `a-time-without-a-zone-is-no-moment` `a-day-alone-is-no-moment` `a-day-that-does-not-exist-is-no-moment` `a-29th-of-february-of-a-leap-year-is-a-moment` `a-month-that-does-not-exist-is-no-moment` `a-minute-or-an-offset-that-does-not-exist-is-no-moment` `a-heard-at-at-a-time-that-does-not-exist` `an-empty-as-of` `an-as-of-a-minute-ahead-is-now` `an-as-of-more-than-a-minute-ahead` `an-as-of-a-minute-after-from-is-now` `an-as-of-more-than-a-minute-after-from` `an-as-of-ahead-gets-known-by-itself` `a-good-as-of-ends-the-unknown-age` `a-late-limit-without-a-moment` `a-very-late-limit-without-a-moment` `a-limit-without-a-moment-beside-part` `a-limit-without-a-moment-beside-empty` `no-age-is-asked-of-unread-reading-or-withheld` `an-unreadable-limit-without-a-moment-says-age-not-known` `an-unreadable-very-late-limit-without-a-moment` `an-unreadable-limit-without-a-moment-beside-part` `an-unreadable-limit-without-a-moment-beside-empty` `a-source-heard-of-cannot-be-judged-by-an-unreadable-limit` `an-unreadable-limit-asks-no-age-of-unread-reading-or-withheld` `an-unreadable-limit-leaves-the-whole-line-as-it-is` `the-short-form-says-the-age-at-an-unreadable-limit` `the-short-form-says-the-age-alone-with-whole` `the-short-form-says-the-age-behind-unread` `a-readable-very-late-limit-counts-alone` `a-readable-late-limit-counts-alone` `a-readable-limit-of-two-is-met-by-heard-at` `a-limit-that-can-be-read-again-ends-the-age-in-the-short-form` `a-limit-taken-away-ends-the-age-in-the-short-form` `the-age-in-the-short-form-counts-on` `a-heard-at-a-minute-ahead-counts` `a-heard-at-more-than-a-minute-ahead` `a-heard-at-ahead-is-told-while-fresh` `a-heard-at-a-minute-after-from-counts` `a-heard-at-more-than-a-minute-after-from` `a-heard-at-ahead-counts-by-itself-later` `a-heard-at-ahead-is-no-moment-to-judge-by` `a-new-as-of-with-an-old-heard-at-is-not-late` `late-with-a-later-as-of-says-no-last-heard` `two-moments-that-are-the-same` `an-unknown-as-of-is-judged-by-heard-at` `an-unknown-as-of-with-a-fresh-heard-at` `an-unknown-as-of-gets-late-by-heard-at` `just-before-the-limit-it-is-fresh` `at-the-limit-it-is-late-by-itself` `very-late-warns` `a-new-as-of-ends-it` `a-source-heard-of-late-is-not-late` `a-source-not-heard-of-says-both` `a-quiet-source-gets-late-by-itself` `a-sign-of-life-ends-it` `heard-of-with-no-as-of` `from-makes-age-and-lateness-stand-still` `late-as-seen-from-another-time` `from-taken-away` `very-late-after-alone` `very-late-after-smaller-than-late-after` `a-heard-at-that-is-no-moment` `a-from-that-is-no-moment` `a-limit-that-is-no-number` `a-very-late-limit-that-is-no-number` `with-a-from-that-is-no-moment-the-age-counts-on` `full-today-says-the-time` `full-on-another-day-says-the-day` `full-judges-today-in-the-readers-zone` `full-says-the-year-counted-from-from` `full-with-from-judges-today-by-from` `full-beside-late` `full-stands-before-why` `full-moves-with-a-new-as-of` `full-gets-the-day-when-midnight-passes` `full-taken-away` `full-without-as-of-adds-nothing` `full-with-heard-at-alone-adds-nothing` `full-leaves-the-time-of-heard-at-relative` `full-with-an-empty-as-of-adds-nothing` `full-with-an-as-of-ahead-adds-nothing` `full-in-the-short-form` `full-in-the-short-form-at-an-unreadable-limit` `full-in-german` `full-set-by-script` `unknown-says-that-the-age-is-not-known` `unknown-beside-part-empty-and-unsettled` `unknown-adds-nothing-to-unread` `unknown-adds-nothing-to-reading-or-withheld` `unknown-is-judged-by-heard-at` `unknown-at-a-limit-without-heard-at-is-said-once` `unknown-with-full-adds-no-time` `unknown-with-a-capital-is-told` `unknown-with-blanks-round-it-is-told` `unknown-is-no-word-for-heard-at` `unknown-replaced-by-a-moment` `a-moment-replaced-by-unknown` `unknown-is-no-word-for-from` `unknown-leaves-unread-a-warning` `unknown-with-reading-or-withheld-is-very-late-by-heard-at` `an-empty-as-of-beside-reading-is-not-unknown` `an-empty-as-of-beside-withheld-is-not-unknown` `an-empty-late-after-is-no-limit` `an-empty-very-late-after-is-no-limit` `a-late-after-of-blanks-is-no-limit` `a-very-late-after-of-blanks-is-no-limit` `a-limit-and-a-total-of-0-count` | ages of 30 days and more (also with `full`, where the day is then written once), and ages that change while the computer sleeps: the rules RE grade them; how a limit is written beyond a number from 0, such as with a sign, blanks round it, an exponent or another base (`+5`, ` 5 `, `1e2`, `0x10`): the page says nothing of it |
| DS-3 | `late-and-part` `late-and-unread` `late-and-empty` `unread-with-older-data` | none |
| DS-4 | `why-stands-after-the-words` `why-is-text` `why-alone-with-whole` `why-taken-away` | none |
| DS-5 | `for-describes-the-thing` `for-describes-each-of-two-things` `a-description-of-the-page-stays-before` `for-taken-away-leaves-the-description-of-the-page` `the-description-follows-the-line` `two-lines-for-one-thing` `the-first-line-keeps-its-place` `the-thing-drawn-anew` `the-thing-that-comes-later` `for-names-nothing` `for-names-plain-text` `the-short-form-of-a-count` `the-short-form-of-a-late-figure` `the-short-form-of-a-late-count` `the-short-form-of-late-and-unread` `the-short-form-of-an-unknown-age` `the-short-form-of-a-count-with-an-unknown-age` `the-short-form-of-unread-late-and-unknown` `the-short-form-of-unread` `the-short-form-taken-away` `what-is-told-follows-the-line` `why-is-text-where-it-is-only-told` `for-describes-a-group` `for-that-names-another-thing` | an id inside another part's shadow tree, which the rule says isn't reached; where the page puts the line |
| DS-6 | `unread-shows-no-figure` | that the page draws no figure of its own: a person looks |
| DS-7 | `a-change-is-not-said` `one-event-at-the-limit-and-no-more` `one-event-when-late-from-the-start` `a-setting-that-makes-it-late` `a-smaller-limit-makes-it-late` `very-late-sends-no-second-event` `a-second-event-after-it-was-fresh` `late-while-in-the-background` `twenty-lines-in-one-turn` `no-event-with-from` `the-event-comes-after-the-change` `a-line-drawn-anew-sends-again` `a-listener-that-draws-anew-ends` `a-sign-of-life-lets-it-be-late-again` `late-and-fresh-again-in-one-turn` | that a screen reader stays silent; one and the same line that is taken out and put back; that the page's one status line keeps its words when a line drawn anew sends again |
| DS-8, RV-5, PP-3 to PP-5 | `tone-warning-on-every-state` `tone-error-on-every-state` `a-weaker-tone-on-unread` `a-weaker-tone-on-a-very-late-line` `the-words-of-a-weaker-tone-change-nothing` `a-warning-tone-on-a-late-line` `an-error-tone-on-a-very-late-line` `an-unknown-tone-word` `an-empty-tone` `a-tone-without-why-gives-the-sign-alone` `a-tone-on-a-line-with-nothing-to-say` `the-tone-word-in-german` `the-tone-word-goes-with-the-tone` `the-tone-word-gives-way-to-why` `a-warning-tone-beside-counts` `a-warning-tone-on-a-line-that-warns-by-itself` `an-error-tone-on-a-line-that-warns-by-itself` `the-tone-word-in-the-short-form` `tone-in-the-short-form` `tone-in-the-short-form-without-why` `tone-taken-away` `unread-warns` `part-is-neutral` `late-and-part-is-neutral` `very-late-warns-also-with-withheld` `words-that-never-warn` `long-words` `long-words-in-the-short-form` `without-script-the-words-inside-are-seen` `late-and-unread-warns` `with-script-the-words-inside-are-not-seen` `the-tone-word-goes-when-the-line-warns-by-itself` | contrast and colours on light and dark pages, asked of the page that styles the part; what the sign of a tone looks like, beyond that it tells the tones apart |
| Properties | `the-properties-what-and-tone-are-set` `the-properties-are-the-attributes` `a-property-that-is-set-counts` `the-property-full-is-the-attribute` `counts-set-to-no-value-are-like-counts-that-are-absent` | what a property gives where its attribute is absent or holds no number, and a property other than `state`, `used` and `of` set to no value: neither the page nor the list of the block's properties says |
