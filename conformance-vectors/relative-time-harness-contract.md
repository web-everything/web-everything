# Relative time: how to grade an implementation

Suite: `relative-time.vectors.ts`, rules RE-1 to RE-8 of the Relative Time page, for a time on a page that is told by how
far it is from now. A case asks only for what a reader, a developer or a page can observe. It never asks for class names
or a markup shape.

## Words

A **time** is one relative time. Its **moment** is the date and time with a zone that its `datetime` names. Its
**words** are all that a reader sees of it. Its **tip** is what a mouse that rests on it is shown. The **reader's zone**
and the **page's language** are those of the device and of the page.

## Steps

The driver controls the clock of the device, the reader's zone and the timers of the page. No time passes except by
`pass`. After every step, and after `render`, the driver lets the page's turn end, so that what a part does at the end of
a turn, or when it hears of a change to the page, is done. A time is named by its `id`.

- `render`: set the device's clock to `now` and the reader's zone to `zone`, build a page in the language `lang` with
  `times`, in order, and connect them. Each time has its settings in `attributes` (a setting with no value of its own is
  `true`), set before it is connected, and may have `inside`, words written inside its tag, and `lang`, a language set on
  the tag itself. The words of `inside` are written as text, never as markup: `<b>x</b>` there is those eight characters.
  `in: link` puts the time inside a link, `in: button` inside a button. `place` is a language set on one
  block round all the times. The page has a button before the times and one after them, and a paragraph of its own words
  outside them. The focus starts on the button before.
  - `script: "not run"`: the page is drawn with the times and the words inside them, and the code that makes a time work
    never runs.
- `change`: the page changes those settings of the time; `true` sets a setting with no value of its own, `null` takes it
  away.
- `set`: the page sets the property `property` of the time `on` to `to`, a text or `true` or `false`.
- `language`: the page changes a language to `to`: with `on: page` that of the page, with `on: place` that of the block
  round the times.
- `pass`: `ms` milliseconds pass: the device's clock moves on and the page's timers run as they fall due.
- `background`: the page goes into the background (another tab or window covers it). Until it comes back, none of its
  timers runs; a `pass` moves the device's clock only. `return`: it comes back, and the page is told that it is seen.
- `leave`: the reader goes to another page. The page is kept as it was, and none of its timers runs. `restore`: the
  reader comes back by Back to the kept page, and the page is told that it is shown again (on the web, `pageshow`); the
  driver tells nothing else. A driver that cannot bring a kept page back reports the case as incomplete.
- `sleep`: the computer sleeps for `ms`: the device's clock is that much later, no timer has run or counted that time, and
  the page is told nothing.
- `setClock`: the device's clock is set on by `ms` (back, where it is below zero). Timers count as before, and the page
  is told nothing.
- `focus`: move the keyboard focus to the link round the time `on`.
- `tab`: press `Tab` once.
- `press`: press the words of the time `on` with a pointer.
- `select`: select by the reader's means, `of: elsewhere` the words of the page's own paragraph, `of: time` all the words
  of the time.
- `read`: note now, for `readings`, the keys named in `of`.

A step with nothing to act on is still tried, and then does nothing.

## Word values

What the platform writes differs a little between browsers and versions, so no case names a fixed text for it. The driver
turns a word value of `seen` or `tip` into words with the platform's own formatters, in the same engine as the part under
test. The language is `lang` of the value, else `en`; the zone is `zone` of the value, else `UTC`. A plain text is itself,
and `null` is no words.

| Value | Words |
|---|---|
| `ago` with `n` and `unit` | the platform's relative time (`Intl.RelativeTimeFormat`, style `short`, numeric `always`) of minus `n` of that unit |
| `ahead` with `n` and `unit` | the same of plus `n` |
| `now` | the same formatter with numeric `auto`, of 0 seconds |
| `day` with `at` and `year` | the platform's date (`Intl.DateTimeFormat`) of `at` with `day` numeric and `month` short, and `year` numeric where `year` is true |
| `length` with `n` and `unit` | the platform's number with its unit (`Intl.NumberFormat`, style `unit`, unitDisplay `long`) |
| `underMinute` | the part's own words for under a minute: in English `under a minute`, else as said below |
| `notKnown` | the part's own words for not known: in English `not known`, else as said below |
| `exact` with `at` and `shown` | the platform's date and time of `at` with `hour` numeric and `minute` 2-digit; `shown: day` adds `day` numeric and `month` short, `shown: year` adds those and `year` numeric |
| `tip` | the platform's date and time of that moment with `year` numeric, `month` short, `day` numeric, `hour` numeric, `minute` 2-digit |

A value that has `exact` beside others is those words, then a comma and a space, then the exact words. An exact value
alone is its words alone.

The rules give the English words of `underMinute` and `notKnown`. In another language the part has its own, and the
implementation tells the driver both texts for each such language a case uses (here `de`). A German text is also looked up
in the list below. Every text has these limits, which the driver checks, capitals and blanks round the text aside: neither is empty, a dash alone or one
of the English texts, the two differ, and neither holds a digit or the word `NaN`. Where a text is missing or breaks a limit, a case that needs it is reported as
incomplete, naming the key, never as passed. The driver compares these texts with what is drawn.

### German wordings

Every German word value that a case draws is also looked up here, by its form, after the comparison above: the platform's
words for `ago`, `ahead`, `now` and `length`, and the part's own words. A date (`day`) is the platform's date and has no
row. The list holds what `Intl.RelativeTimeFormat` and `Intl.NumberFormat` give for `de` in Node 26.15.1 (ICU 78.3, CLDR
48.0), short and long, and other good German. It has the forms that the cases draw, and no others. Under a minute a time
shows the platform's "now" (RE-2), so "gerade eben" has no row. A length is written out after RE-8, so "3 Tg." is not
listed.

| Form | Accepted wordings |
|---|---|
| `ago 4 minute` | `vor 4 Min.` `vor 4 Minuten` |
| `ago 1 day` | `vor 1 Tag` `vor einem Tag` |
| `ahead 2 hour` | `in 2 Std.` `in 2 Stunden` |
| `now` | `jetzt` |
| `length 3 day` | `3 Tage` |
| `underMinute` | `weniger als eine Minute` `unter einer Minute` |
| `notKnown` | `nicht bekannt` `unbekannt` `Zeit unbekannt` `Zeitpunkt unbekannt` |

The drawn words are compared with the list as they are, capitals included, blanks round them aside. A wording that is not
on the list is not refused for that: the driver reports it as **for a person to check**, with the key, the form and the
wording, and the run counts as incomplete, never as passed. It stays so until the driver's own file has an entry for it.
That file is a list that whoever runs the driver keeps with it. Each entry holds four texts: `form`, as in the table;
`wording`, exactly as drawn; `by`, the name of the person who read it and found it right; and `date`, the day they did,
written as `2026-01-31`. An entry counts only for its own form and wording, and only with a name and a day that exists. It
accepts a wording; it never turns a failed comparison or a broken limit into a pass.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built page, never
taken from `expect`. Where a part says something about itself (a property, a state), the driver also reads what is drawn
and what assistive technology is given; where they differ, it returns what is drawn or told as the row says. Lists hold
each entry, also when two are equal; nothing is collapsed. Prove the driver first: for each key, one sample that breaks
that key MUST fail.

| Key | The driver returns |
|---|---|
| `seen` | for each time, in page order, all the words that a reader sees of it; empty: none |
| `tip` | for each time, the words that the platform's tip for it shows; where the text has a space and an opening bracket, the words before them; no tip: null |
| `moment` | for each time, the moment that the platform's time element inside it carries, written as `2026-06-15T11:56:00Z` in UTC (the element may carry that instant with `Z` or with any offset: the driver turns it into UTC first, so only another instant gives another value); no such element, or one that carries no date and time with a zone: null (where it carries any other text, that text) |
| `zoneSaid` | for each time, two answers from what is seen of it and its tip: `unknown`, whether it says that it does not know the name of the zone; `readers`, whether it says that its times are in the reader's zone |
| `warned` | whether the developer was given a warning about a time |
| `warnedTimes` | how many warnings about a time the developer was given since the start of the case |
| `said` | each text that was written into a live region, from the start of the case, in order; also a change of the words of a time that stands in a live region of the part's own |
| `focused` | what has the focus: `link` or `button` round a time, `time` for a time or something in it, `before` or `after` for the page's own buttons; nothing of these: null |
| `selected` | `elsewhere` while the page's own words are still selected as before; `time` while a selection still covers all the words that the time now shows; else null |
| `pressed` | how often the button or the link round a time has been pressed (a link: followed) |
| `properties` | for each time, the values of the properties `dateTime`, `full`, `length`, `past`, `from` and `zone`, in this order; a property whose attribute is absent is left out |
| `attributes` | for each time, the settings `datetime`, `full`, `length`, `past`, `from` and `zone` that the page reads on the time itself, in this order: each as the text it has, one with no value of its own as `true`, one that is absent left out (web: the element's attributes) |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

Inside `readings`, each key means what it means above.

`tip`, `said`, `focused` and `selected` need a real browser or an accessibility tree. A case with a key that a driver
cannot read is reported as incomplete, with the name of each such key, and never as passed. The same holds for a case
with a step that a driver cannot take. Nothing that a rule forbids is left out of grading for that reason. On a platform
without a web page, a driver maps a time, its tip, the time element and a live region to what that platform has.

**Web only:** `moment`, `attributes`.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line, and no others, in the case of
that line, and MUST pass every case for which it has no line. A key with a German wording for a person to check does not
pass, and counts among the keys of its line.
The case names are short for `relative-time/time/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| ignores the offset | `a-moment-with-z-and-one-with-an-offset` | `seen` |
| ignores the offset | `the-time-element-carries-the-moment` | `moment` |
| takes a moment without a zone | `the-time-element-carries-the-moment` | `moment` |
| takes a moment without a zone | `without-a-zone-the-words-inside-stay` | `seen` `moment` `tip` `warned` |
| takes a moment without a zone | `with-nothing-inside-it-says-not-known` | `seen` |
| takes a day alone | `a-day-alone-is-no-moment` | `seen` `moment` `warned` |
| takes a day alone | `with-nothing-inside-it-says-not-known` | `seen` |
| takes a day alone | `a-from-that-is-no-moment` | `seen` `warned` |
| takes a day that does not exist | `a-day-that-does-not-exist-is-no-moment` | `seen` `moment` `warned` |
| takes a day that does not exist | `with-nothing-inside-it-says-not-known` | `seen` |
| shows a dash for no moment | `with-nothing-inside-it-says-not-known` | `seen` |
| shows a dash for no moment | `not-known-is-in-the-language` | `seen` |
| shows a dash for no moment | `a-datetime-taken-away-with-nothing-inside` | `seen` |
| drops the words inside at no moment | `without-a-zone-the-words-inside-stay` | `seen` |
| drops the words inside at no moment | `a-day-alone-is-no-moment` | `seen` |
| drops the words inside at no moment | `no-date-at-all-is-no-moment` | `seen` |
| drops the words inside at no moment | `a-day-that-does-not-exist-is-no-moment` | `seen` |
| drops the words inside at no moment | `a-datetime-set-later` | `readings` |
| drops the words inside at no moment | `a-datetime-taken-away` | `seen` |
| drops the words inside at no moment | `a-datetime-changed-from-wrong-to-right` | `readings` |
| writes NaN for no date | `no-date-at-all-is-no-moment` | `seen` |
| writes NaN for no date | `with-nothing-inside-it-says-not-known` | `seen` |
| writes NaN for no date | `not-known-is-in-the-language` | `seen` |
| writes NaN for no date | `a-datetime-changed-from-wrong-to-right` | `readings` |
| does not tell of a text that is no moment | `without-a-zone-the-words-inside-stay` | `warned` |
| does not tell of a text that is no moment | `a-day-alone-is-no-moment` | `warned` |
| does not tell of a text that is no moment | `no-date-at-all-is-no-moment` | `warned` |
| does not tell of a text that is no moment | `a-day-that-does-not-exist-is-no-moment` | `warned` |
| does not tell of a text that is no moment | `with-nothing-inside-it-says-not-known` | `warned` |
| does not tell of a text that is no moment | `a-datetime-changed-from-wrong-to-right` | `readings` |
| tells of every moment | `a-moment-with-z-and-one-with-an-offset` | `warned` |
| tells of every moment | `with-from-the-words-count-from-it` | `warned` |
| tells of every moment | `past-with-a-moment-a-little-ahead` | `warned` |
| tells of every moment | `past-with-a-moment-far-ahead` | `readings` `warnedTimes` |
| tells of every moment | `past-counts-what-has-been` | `warned` |
| tells of every moment | `a-length-in-each-unit` | `warned` |
| tells of every moment | `a-length-to-a-moment-ahead` | `warned` |
| tells of every moment | `a-length-with-past-and-a-moment-ahead` | `warnedTimes` |
| says not known in English only | `not-known-is-in-the-language` | `seen` |
| gives the time element a text that is no moment | `the-time-element-carries-the-moment` | `moment` |
| gives the time element a text that is no moment | `without-a-zone-the-words-inside-stay` | `moment` |
| gives the time element a text that is no moment | `a-day-alone-is-no-moment` | `moment` |
| gives the time element a text that is no moment | `no-date-at-all-is-no-moment` | `moment` |
| gives the time element a text that is no moment | `a-day-that-does-not-exist-is-no-moment` | `moment` |
| draws no time element | `the-time-element-carries-the-moment` | `moment` |
| draws no time element | `a-datetime-set-later` | `moment` |
| draws no time element | `a-datetime-taken-away` | `readings` |
| draws no time element | `a-datetime-changed-from-wrong-to-right` | `moment` |
| draws no time element | `a-new-datetime-counts-at-once` | `moment` |
| does not notice a datetime set later | `a-datetime-set-later` | `seen` `moment` |
| keeps the old words when datetime is taken away | `a-datetime-taken-away` | `seen` |
| keeps the old words when datetime is taken away | `a-datetime-taken-away-with-nothing-inside` | `seen` |
| rounds to the nearest | `minutes-to-sixty-then-hours` | `seen` |
| rounds to the nearest | `hours-to-twenty-four-then-days` | `seen` |
| rounds to the nearest | `days-to-thirty-then-the-day` | `seen` |
| rounds to the nearest | `ahead-under-a-minute-and-minutes` | `seen` |
| rounds to the nearest | `ahead-hours-days-and-the-day` | `seen` |
| rounds to the nearest | `each-of-many-at-its-own-limit` | `readings` |
| rounds to the nearest | `midnight-passes-while-the-page-is-open` | `readings` |
| rounds to the nearest | `a-length-in-each-unit` | `seen` |
| shows seconds under a minute | `under-a-minute-is-now` | `seen` |
| shows seconds under a minute | `ahead-under-a-minute-and-minutes` | `seen` |
| shows seconds under a minute | `the-words-of-the-language` | `seen` |
| shows seconds under a minute | `the-words-change-at-the-limit` | `readings` |
| shows seconds under a minute | `words-ahead-change-at-the-limit` | `seen` |
| shows seconds under a minute | `each-of-many-at-its-own-limit` | `readings` |
| goes to hours after ninety minutes | `minutes-to-sixty-then-hours` | `seen` |
| goes to hours after ninety minutes | `ahead-under-a-minute-and-minutes` | `seen` |
| goes to hours after ninety minutes | `each-of-many-at-its-own-limit` | `seen` |
| goes to hours after ninety minutes | `right-within-thirty-seconds-after-the-clock-went-back` | `seen` |
| goes to hours after ninety minutes | `full-judges-today-by-the-zone` | `seen` |
| goes to hours after ninety minutes | `midnight-passes-while-the-page-is-open` | `seen` |
| goes to days after two days | `hours-to-twenty-four-then-days` | `seen` |
| goes to days after two days | `ahead-hours-days-and-the-day` | `seen` |
| goes to days after two days | `the-words-of-the-language` | `seen` |
| goes to days after two days | `full-on-another-day-has-the-day` | `seen` |
| goes to days after two days | `from-taken-away` | `seen` |
| goes to days after two days | `a-length-in-each-unit` | `seen` |
| says yesterday | `hours-to-twenty-four-then-days` | `seen` |
| says yesterday | `ahead-hours-days-and-the-day` | `seen` |
| says yesterday | `the-words-of-the-language` | `seen` |
| says yesterday | `full-on-another-day-has-the-day` | `seen` |
| says yesterday | `from-taken-away` | `seen` |
| never gives the day | `days-to-thirty-then-the-day` | `seen` |
| never gives the day | `another-year-is-written` | `seen` |
| never gives the day | `the-day-is-the-day-of-the-zone` | `seen` |
| never gives the day | `ahead-hours-days-and-the-day` | `seen` |
| never gives the day | `the-words-of-the-language` | `seen` |
| never gives the day | `the-day-gets-its-year-when-the-year-turns` | `readings` `seen` |
| never gives the day | `full-past-thirty-days-gives-the-day-once` | `seen` |
| gives the day after a week | `days-to-thirty-then-the-day` | `seen` |
| gives the day after a week | `ahead-hours-days-and-the-day` | `seen` |
| gives the day only after thirty one days | `days-to-thirty-then-the-day` | `seen` |
| gives the day only after thirty one days | `ahead-hours-days-and-the-day` | `seen` |
| leaves the year out | `another-year-is-written` | `seen` |
| leaves the year out | `the-day-gets-its-year-when-the-year-turns` | `seen` |
| always writes the year | `days-to-thirty-then-the-day` | `seen` |
| always writes the year | `another-year-is-written` | `seen` |
| always writes the year | `the-day-is-the-day-of-the-zone` | `seen` |
| always writes the year | `ahead-hours-days-and-the-day` | `seen` |
| always writes the year | `the-words-of-the-language` | `seen` |
| always writes the year | `the-day-gets-its-year-when-the-year-turns` | `readings` |
| writes the day in the zone of the reader | `the-day-is-the-day-of-the-zone` | `seen` |
| rounds up what is ahead | `ahead-under-a-minute-and-minutes` | `seen` |
| rounds up what is ahead | `ahead-hours-days-and-the-day` | `seen` |
| rounds up what is ahead | `words-ahead-change-at-the-limit` | `readings` |
| says what is ahead as past | `ahead-under-a-minute-and-minutes` | `seen` |
| says what is ahead as past | `ahead-hours-days-and-the-day` | `seen` |
| says what is ahead as past | `the-words-of-the-language` | `seen` |
| says what is ahead as past | `words-ahead-change-at-the-limit` | `readings` |
| uses the long words | `a-moment-with-z-and-one-with-an-offset` | `seen` |
| uses the long words | `a-datetime-set-later` | `seen` |
| uses the long words | `a-datetime-taken-away` | `readings` |
| uses the long words | `a-datetime-taken-away-with-nothing-inside` | `readings` |
| uses the long words | `a-datetime-changed-from-wrong-to-right` | `seen` |
| uses the long words | `under-a-minute-is-now` | `seen` |
| uses the long words | `minutes-to-sixty-then-hours` | `seen` |
| uses the long words | `hours-to-twenty-four-then-days` | `seen` |
| uses the long words | `ahead-under-a-minute-and-minutes` | `seen` |
| uses the long words | `ahead-hours-days-and-the-day` | `seen` |
| uses the long words | `the-words-of-the-language` | `seen` |
| uses the long words | `the-nearest-language-counts` | `seen` |
| uses the long words | `a-changed-language-of-a-place` | `readings` `seen` |
| uses the long words | `a-changed-language-of-the-page` | `readings` `seen` |
| uses the long words | `the-words-change-at-the-limit` | `seen` |
| uses the long words | `words-ahead-change-at-the-limit` | `readings` |
| uses the long words | `each-of-many-at-its-own-limit` | `readings` `seen` |
| uses the long words | `right-as-soon-as-the-page-is-seen-again` | `seen` |
| uses the long words | `right-when-the-page-comes-back-by-back` | `seen` |
| uses the long words | `right-within-thirty-seconds-after-sleep` | `seen` |
| uses the long words | `right-within-thirty-seconds-after-the-clock-went-back` | `seen` |
| uses the long words | `a-new-datetime-counts-at-once` | `readings` `seen` |
| uses the long words | `a-change-of-the-words-says-nothing` | `seen` |
| uses the long words | `the-focus-on-a-link-round-it-stays` | `seen` |
| uses the long words | `a-selection-elsewhere-stays` | `seen` |
| uses the long words | `a-selection-that-covers-the-time-stays` | `seen` |
| uses the long words | `full-today-has-no-day` | `seen` |
| uses the long words | `full-judges-today-by-the-zone` | `seen` |
| uses the long words | `full-taken-away` | `readings` `seen` |
| uses the long words | `midnight-passes-while-the-page-is-open` | `readings` `seen` |
| uses the long words | `with-from-the-words-count-from-it` | `seen` |
| uses the long words | `with-from-the-words-stand-still` | `readings` `seen` |
| uses the long words | `from-taken-away` | `readings` |
| uses the long words | `past-counts-what-has-been` | `seen` |
| uses the long words | `a-moment-ahead-that-past-has-reached` | `seen` |
| uses the long words | `a-from-that-is-no-moment` | `seen` |
| uses the long words | `length-taken-away` | `seen` |
| speaks English whatever the language | `not-known-is-in-the-language` | `seen` |
| speaks English whatever the language | `the-words-of-the-language` | `seen` |
| speaks English whatever the language | `the-nearest-language-counts` | `seen` |
| speaks English whatever the language | `a-changed-language-of-a-place` | `readings` |
| speaks English whatever the language | `a-changed-language-of-the-page` | `seen` |
| speaks English whatever the language | `a-length-in-german` | `seen` |
| takes the language of the page only | `the-nearest-language-counts` | `seen` |
| takes the language of the page only | `a-changed-language-of-a-place` | `readings` |
| does not notice a changed language | `a-changed-language-of-a-place` | `seen` |
| does not notice a changed language | `a-changed-language-of-the-page` | `seen` |
| never looks again | `the-words-change-at-the-limit` | `seen` |
| never looks again | `words-ahead-change-at-the-limit` | `seen` |
| never looks again | `each-of-many-at-its-own-limit` | `readings` `seen` |
| never looks again | `the-day-gets-its-year-when-the-year-turns` | `seen` |
| never looks again | `right-as-soon-as-the-page-is-seen-again` | `seen` |
| never looks again | `right-when-the-page-comes-back-by-back` | `seen` |
| never looks again | `right-within-thirty-seconds-after-sleep` | `seen` |
| never looks again | `right-within-thirty-seconds-after-the-clock-went-on` | `seen` |
| never looks again | `right-within-thirty-seconds-after-the-clock-went-back` | `seen` |
| never looks again | `a-change-of-the-words-says-nothing` | `seen` |
| never looks again | `the-focus-on-a-link-round-it-stays` | `seen` |
| never looks again | `a-selection-elsewhere-stays` | `seen` |
| never looks again | `a-selection-that-covers-the-time-stays` | `seen` |
| never looks again | `midnight-passes-while-the-page-is-open` | `seen` |
| never looks again | `a-moment-ahead-that-past-has-reached` | `seen` |
| never looks again | `a-length-moves-on` | `seen` |
| looks again once a minute | `the-words-change-at-the-limit` | `seen` |
| looks again once a minute | `words-ahead-change-at-the-limit` | `seen` |
| looks again once a minute | `each-of-many-at-its-own-limit` | `readings` `seen` |
| looks again once a minute | `the-day-gets-its-year-when-the-year-turns` | `seen` |
| looks again once a minute | `right-within-thirty-seconds-after-sleep` | `seen` |
| looks again once a minute | `right-within-thirty-seconds-after-the-clock-went-on` | `seen` |
| looks again once a minute | `right-within-thirty-seconds-after-the-clock-went-back` | `seen` |
| looks again once a minute | `a-change-of-the-words-says-nothing` | `seen` |
| looks again once a minute | `the-focus-on-a-link-round-it-stays` | `seen` |
| looks again once a minute | `a-selection-elsewhere-stays` | `seen` |
| looks again once a minute | `a-selection-that-covers-the-time-stays` | `seen` |
| looks again once a minute | `midnight-passes-while-the-page-is-open` | `seen` |
| looks again once a minute | `a-length-moves-on` | `seen` |
| changes a second early | `under-a-minute-is-now` | `seen` |
| changes a second early | `minutes-to-sixty-then-hours` | `seen` |
| changes a second early | `days-to-thirty-then-the-day` | `seen` |
| changes a second early | `ahead-under-a-minute-and-minutes` | `seen` |
| changes a second early | `the-words-change-at-the-limit` | `readings` |
| changes a second early | `words-ahead-change-at-the-limit` | `seen` |
| changes a second early | `a-length-under-a-minute` | `seen` |
| moves only the first of many | `each-of-many-at-its-own-limit` | `readings` `seen` |
| waits for its next look after the background | `right-as-soon-as-the-page-is-seen-again` | `seen` |
| waits for its next look after Back | `right-when-the-page-comes-back-by-back` | `seen` |
| counts on its own timer only | `words-ahead-change-at-the-limit` | `seen` |
| counts on its own timer only | `the-day-gets-its-year-when-the-year-turns` | `seen` |
| counts on its own timer only | `right-within-thirty-seconds-after-sleep` | `seen` |
| counts on its own timer only | `right-within-thirty-seconds-after-the-clock-went-on` | `seen` |
| counts on its own timer only | `right-within-thirty-seconds-after-the-clock-went-back` | `seen` |
| never counts less than before | `right-within-thirty-seconds-after-the-clock-went-back` | `seen` |
| waits for its next look after a new datetime | `a-datetime-set-later` | `seen` `moment` |
| waits for its next look after a new datetime | `a-datetime-changed-from-wrong-to-right` | `seen` `moment` |
| waits for its next look after a new datetime | `a-new-datetime-counts-at-once` | `seen` `moment` |
| says each change | `a-change-of-the-words-says-nothing` | `said` |
| takes the focus away at a change | `the-focus-on-a-link-round-it-stays` | `focused` |
| ends a selection elsewhere | `a-selection-elsewhere-stays` | `selected` |
| ends a selection over the time | `a-selection-that-covers-the-time-stays` | `selected` |
| is a stop for Tab | `tab-passes-it` | `focused` |
| is a stop for Tab | `tab-reaches-the-link-round-it-only` | `focused` |
| takes the press for itself | `a-press-on-it-presses-the-button-round-it` | `pressed` |
| has no tip | `the-tip-is-in-the-readers-zone` | `tip` |
| has no tip | `the-tip-is-in-the-zone-of-zone` | `tip` |
| has no tip | `zone-taken-away` | `readings` `tip` |
| has no tip | `an-unknown-zone-is-said` | `tip` |
| has no tip | `full-today-has-no-day` | `tip` |
| gives the tip in the zone of the reader | `the-tip-is-in-the-zone-of-zone` | `tip` |
| gives the tip in the zone of the reader | `zone-taken-away` | `readings` |
| takes UTC for an unknown zone | `an-unknown-zone-is-said` | `tip` |
| does not say that the zone is unknown | `an-unknown-zone-is-said` | `zoneSaid` |
| does not say that the zone of the reader is used | `an-unknown-zone-is-said` | `zoneSaid` |
| does not read full | `full-today-has-no-day` | `seen` |
| does not read full | `full-on-another-day-has-the-day` | `seen` |
| does not read full | `full-judges-today-by-the-zone` | `seen` |
| does not read full | `full-past-thirty-days-gives-the-day-once` | `seen` |
| does not read full | `full-taken-away` | `readings` |
| does not read full | `midnight-passes-while-the-page-is-open` | `readings` `seen` |
| does not read full | `a-length-with-full` | `warned` |
| always writes the day with the full time | `full-today-has-no-day` | `seen` |
| always writes the day with the full time | `full-taken-away` | `readings` |
| always writes the day with the full time | `midnight-passes-while-the-page-is-open` | `readings` |
| never writes the day with the full time | `full-on-another-day-has-the-day` | `seen` |
| never writes the day with the full time | `full-judges-today-by-the-zone` | `seen` |
| never writes the day with the full time | `full-past-thirty-days-gives-the-day-once` | `seen` |
| never writes the day with the full time | `midnight-passes-while-the-page-is-open` | `seen` |
| leaves the year out of the full time | `full-past-thirty-days-gives-the-day-once` | `seen` |
| keeps full after it is taken away | `full-taken-away` | `seen` |
| judges today by the zone of the reader | `full-judges-today-by-the-zone` | `seen` |
| keeps the full time it first worked out | `midnight-passes-while-the-page-is-open` | `seen` |
| writes the day twice | `full-past-thirty-days-gives-the-day-once` | `seen` |
| does not read from | `with-from-the-words-count-from-it` | `seen` |
| does not read from | `with-from-the-words-stand-still` | `readings` `seen` |
| does not read from | `from-taken-away` | `readings` |
| does not read from | `a-from-that-is-no-moment` | `warned` |
| does not read from | `a-length-with-from-stands-still` | `readings` `seen` |
| moves on although from is set | `with-from-the-words-stand-still` | `seen` |
| moves on although from is set | `a-length-with-from-stands-still` | `seen` |
| keeps from after it is taken away | `from-taken-away` | `seen` |
| does not read past | `past-with-a-moment-far-ahead` | `readings` `seen` `warned` `warnedTimes` |
| does not read past | `a-moment-ahead-that-past-has-reached` | `readings` |
| does not read past | `a-length-with-past-and-a-moment-ahead` | `seen` `warnedTimes` |
| shows now for everything under past | `past-counts-what-has-been` | `seen` |
| shows now for everything under past | `a-moment-ahead-that-past-has-reached` | `seen` |
| tells of a moment a little ahead | `past-with-a-moment-a-little-ahead` | `warned` |
| tells at every look | `past-with-a-moment-far-ahead` | `warnedTimes` |
| does not tell of a moment far ahead | `past-with-a-moment-far-ahead` | `readings` `warned` `warnedTimes` |
| does not tell of a moment far ahead | `a-length-with-past-and-a-moment-ahead` | `warnedTimes` |
| says not known when from is no moment | `a-from-that-is-no-moment` | `seen` |
| does not tell of a wrong from | `a-from-that-is-no-moment` | `warned` |
| hides the words inside without script | `without-script-the-words-inside-are-seen` | `seen` |
| says not known without script | `without-script-the-words-inside-are-seen` | `seen` |
| does not read length | `a-length-in-each-unit` | `seen` |
| does not read length | `a-length-past-thirty-days-goes-on-in-days` | `seen` |
| does not read length | `a-length-under-a-minute` | `seen` |
| does not read length | `a-length-to-a-moment-ahead` | `seen` |
| does not read length | `a-length-with-past-and-a-moment-ahead` | `seen` |
| does not read length | `a-length-with-from-stands-still` | `readings` `seen` |
| does not read length | `a-length-moves-on` | `readings` `seen` |
| does not read length | `a-length-with-full` | `seen` `warned` |
| does not read length | `length-taken-away` | `readings` |
| does not read length | `a-length-in-german` | `seen` |
| gives a length in the words for ago | `a-length-in-each-unit` | `seen` |
| gives a length in the words for ago | `a-length-past-thirty-days-goes-on-in-days` | `seen` |
| gives a length in the words for ago | `a-length-under-a-minute` | `seen` |
| gives a length in the words for ago | `a-length-to-a-moment-ahead` | `seen` |
| gives a length in the words for ago | `a-length-with-past-and-a-moment-ahead` | `seen` |
| gives a length in the words for ago | `a-length-with-from-stands-still` | `readings` `seen` |
| gives a length in the words for ago | `a-length-moves-on` | `readings` `seen` |
| gives a length in the words for ago | `a-length-with-full` | `seen` |
| gives a length in the words for ago | `length-taken-away` | `readings` |
| gives a length in the words for ago | `a-length-in-german` | `seen` |
| rounds a length | `a-length-in-each-unit` | `seen` |
| says zero minutes under a minute | `a-length-under-a-minute` | `seen` |
| says zero minutes under a minute | `a-length-with-past-and-a-moment-ahead` | `seen` |
| says zero minutes under a minute | `a-length-moves-on` | `readings` |
| says zero minutes under a minute | `a-length-in-german` | `seen` |
| gives a day for a long length | `a-length-past-thirty-days-goes-on-in-days` | `seen` |
| does not read past for a length | `a-length-with-past-and-a-moment-ahead` | `seen` `warnedTimes` |
| adds the full time to a length | `a-length-with-full` | `seen` |
| does not tell of full with a length | `a-length-with-full` | `warned` |
| says under a minute in English only | `a-length-in-german` | `seen` |
| uses short units for a length | `a-length-in-each-unit` | `seen` |
| uses short units for a length | `a-length-under-a-minute` | `seen` |
| uses short units for a length | `a-length-to-a-moment-ahead` | `seen` |
| uses short units for a length | `a-length-moves-on` | `seen` |
| uses short units for a length | `a-length-with-full` | `seen` |
| uses short units for a length | `length-taken-away` | `readings` |
| uses short units for a length | `a-length-in-german` | `seen` |
| keeps length after it is taken away | `length-taken-away` | `seen` |
| takes only a T between the date and the time | `a-blank-for-the-t-and-an-offset-without-a-colon` | `seen` `moment` `warned` |
| takes only an offset with a colon | `a-blank-for-the-t-and-an-offset-without-a-colon` | `seen` `moment` `warned` |
| takes small letters | `small-letters-are-no-moment` | `seen` `moment` `warned` |
| ignores the offset | `a-blank-for-the-t-and-an-offset-without-a-colon` | `seen` `moment` |
| drops the words inside at no moment | `small-letters-are-no-moment` | `seen` |
| does not tell of a text that is no moment | `small-letters-are-no-moment` | `warned` |
| tells of every moment | `a-blank-for-the-t-and-an-offset-without-a-colon` | `warned` |
| gives the time element a text that is no moment | `small-letters-are-no-moment` | `moment` |
| draws no time element | `a-blank-for-the-t-and-an-offset-without-a-colon` | `moment` |
| uses the long words | `a-blank-for-the-t-and-an-offset-without-a-colon` | `seen` |
| takes a day alone | `with-a-from-that-is-no-moment-the-words-move-on` | `readings` `seen` |
| shows a dash for no moment | `no-datetime-and-nothing-inside-tells-nothing` | `seen` |
| drops the words inside at no moment | `a-datetime-changed-from-right-to-wrong` | `seen` |
| drops the words inside at no moment | `markup-inside-is-words` | `seen` |
| writes NaN for no date | `a-datetime-changed-from-right-to-wrong` | `seen` |
| writes NaN for no date | `markup-inside-is-words` | `seen` |
| does not tell of a text that is no moment | `a-datetime-changed-from-right-to-wrong` | `warned` |
| gives the time element a text that is no moment | `a-datetime-changed-from-right-to-wrong` | `moment` |
| keeps the old words when datetime is taken away | `markup-inside-is-words` | `seen` |
| goes to hours after ninety minutes | `full-of-a-time-in-another-year` | `seen` |
| goes to hours after ninety minutes | `the-day-and-the-year-are-counted-from-from` | `seen` |
| goes to days after two days | `from-taken-away-and-time-goes-on` | `readings` |
| says yesterday | `from-taken-away-and-time-goes-on` | `readings` |
| never gives the day | `the-day-is-the-day-of-the-readers-zone` | `seen` |
| never gives the day | `the-day-and-the-year-are-counted-from-from` | `seen` |
| always writes the year | `the-day-is-the-day-of-the-readers-zone` | `seen` |
| always writes the year | `the-day-and-the-year-are-counted-from-from` | `seen` |
| uses the long words | `a-datetime-changed-from-right-to-wrong` | `readings` |
| uses the long words | `full-is-in-the-readers-zone` | `seen` |
| uses the long words | `full-of-a-time-in-another-year` | `seen` |
| uses the long words | `the-tip-and-the-full-time-follow-a-new-datetime` | `seen` |
| uses the long words | `the-day-and-the-year-are-counted-from-from` | `seen` |
| uses the long words | `with-a-from-that-is-no-moment-the-words-move-on` | `readings` `seen` |
| uses the long words | `a-property-that-is-set-counts` | `readings` |
| never looks again | `with-a-from-that-is-no-moment-the-words-move-on` | `seen` |
| never looks again | `from-taken-away-and-time-goes-on` | `seen` |
| never counts less than before | `a-property-that-is-set-counts` | `readings` `seen` |
| waits for its next look after a new datetime | `a-datetime-changed-from-right-to-wrong` | `seen` `moment` `tip` `warned` |
| waits for its next look after a new datetime | `the-tip-and-the-full-time-follow-a-new-datetime` | `tip` `seen` |
| takes the press for itself | `a-press-on-it-follows-the-link-round-it` | `pressed` |
| has no tip | `the-tip-and-the-full-time-follow-a-new-datetime` | `readings` `tip` |
| has no tip | `a-property-that-is-set-counts` | `readings` |
| gives the tip in the zone of the reader | `a-property-that-is-set-counts` | `readings` |
| does not read full | `full-is-in-the-readers-zone` | `seen` |
| does not read full | `full-of-a-time-in-another-year` | `seen` |
| does not read full | `the-tip-and-the-full-time-follow-a-new-datetime` | `seen` |
| does not read full | `the-day-and-the-year-are-counted-from-from` | `seen` |
| does not read full | `a-property-that-is-set-counts` | `readings` |
| always writes the day with the full time | `full-is-in-the-readers-zone` | `seen` |
| always writes the day with the full time | `the-tip-and-the-full-time-follow-a-new-datetime` | `seen` |
| always writes the day with the full time | `the-day-and-the-year-are-counted-from-from` | `seen` |
| always writes the day with the full time | `a-property-that-is-set-counts` | `readings` |
| never writes the day with the full time | `full-of-a-time-in-another-year` | `seen` |
| leaves the year out of the full time | `full-of-a-time-in-another-year` | `seen` |
| keeps the full time it first worked out | `the-tip-and-the-full-time-follow-a-new-datetime` | `seen` |
| does not read from | `the-day-and-the-year-are-counted-from-from` | `seen` |
| does not read from | `a-property-that-is-set-counts` | `readings` |
| keeps from after it is taken away | `from-taken-away-and-time-goes-on` | `readings` `seen` |
| does not read past | `a-property-that-is-set-counts` | `seen` |
| says not known when from is no moment | `with-a-from-that-is-no-moment-the-words-move-on` | `readings` `seen` |
| does not read length | `a-property-that-is-set-counts` | `readings` |
| gives a length in the words for ago | `a-property-that-is-set-counts` | `readings` |
| uses short units for a length | `a-property-that-is-set-counts` | `readings` |
| keeps the old moment when the new datetime is none | `a-datetime-changed-from-right-to-wrong` | `seen` `moment` `tip` `warned` |
| reads the words inside as markup | `markup-inside-is-words` | `seen` |
| tells of a missing datetime with nothing inside | `no-datetime-and-nothing-inside-tells-nothing` | `warned` |
| writes the day in UTC without a zone | `the-day-is-the-day-of-the-readers-zone` | `seen` |
| judges the year of the day in UTC | `the-day-is-the-day-of-the-readers-zone` | `seen` |
| writes the full time in UTC without a zone | `full-is-in-the-readers-zone` | `seen` |
| writes the year of the full time only with the day as words | `full-of-a-time-in-another-year` | `seen` |
| keeps the tip it first worked out | `the-tip-and-the-full-time-follow-a-new-datetime` | `tip` |
| takes the press inside a link | `a-press-on-it-follows-the-link-round-it` | `pressed` |
| judges the year by the clock although from is set | `the-day-and-the-year-are-counted-from-from` | `seen` |
| judges today by the clock although from is set | `the-day-and-the-year-are-counted-from-from` | `seen` |
| stands still at a from that is no moment | `with-a-from-that-is-no-moment-the-words-move-on` | `seen` |
| stands still for good once from was set | `from-taken-away-and-time-goes-on` | `seen` |
| has no properties for its attributes | `the-properties-are-the-attributes` | `properties` |
| takes a time that does not exist | `a-time-that-does-not-exist-is-no-moment` | `seen` `moment` `warned` |
| takes a time that does not exist | `a-from-at-a-time-that-does-not-exist` | `seen` `warned` |
| drops the words inside at no moment | `a-time-that-does-not-exist-is-no-moment` | `seen` |
| does not tell of a text that is no moment | `a-time-that-does-not-exist-is-no-moment` | `warned` |
| gives the time element a text that is no moment | `a-time-that-does-not-exist-is-no-moment` | `moment` |
| uses the long words | `a-from-at-a-time-that-does-not-exist` | `seen` |
| does not read from | `a-from-at-a-time-that-does-not-exist` | `warned` |
| says not known when from is no moment | `a-from-at-a-time-that-does-not-exist` | `seen` |
| does not tell of a wrong from | `a-from-at-a-time-that-does-not-exist` | `warned` |
| ignores a property that is set | `a-property-that-is-set-counts` | `readings` `seen` |
| does not write the attribute at a property set | `a-property-that-is-set-is-written-to-its-attribute` | `readings` `attributes` |
| ignores a property that is set | `a-property-that-is-set-is-written-to-its-attribute` | `readings` `attributes` |
| keeps the attribute at a property set to false | `a-property-that-is-set-is-written-to-its-attribute` | `readings` `attributes` |
| writes a wrong German plural for one day | `the-words-of-the-language` | `seen` |
| declares a German word of its own with the wrong number | `a-length-in-german` | `seen` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input and
clock, and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation
imports `relativeTimeSuite` from `@webeverything/conformance-vectors`.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| RE-1 | `a-moment-with-z-and-one-with-an-offset` `a-blank-for-the-t-and-an-offset-without-a-colon` `small-letters-are-no-moment` `the-time-element-carries-the-moment` `without-a-zone-the-words-inside-stay` `a-day-alone-is-no-moment` `no-date-at-all-is-no-moment` `a-day-that-does-not-exist-is-no-moment` `a-time-that-does-not-exist-is-no-moment` `with-nothing-inside-it-says-not-known` `not-known-is-in-the-language` `a-datetime-set-later` `a-datetime-taken-away` `a-datetime-taken-away-with-nothing-inside` `a-datetime-changed-from-wrong-to-right` `a-datetime-changed-from-right-to-wrong` `markup-inside-is-words` `no-datetime-and-nothing-inside-tells-nothing` | the part's own words in other languages than English and German |
| RE-2 | `under-a-minute-is-now` `minutes-to-sixty-then-hours` `hours-to-twenty-four-then-days` `days-to-thirty-then-the-day` `another-year-is-written` `the-day-is-the-day-of-the-zone` `ahead-under-a-minute-and-minutes` `ahead-hours-days-and-the-day` `the-words-of-the-language` `the-nearest-language-counts` `a-changed-language-of-a-place` `a-changed-language-of-the-page` `the-day-is-the-day-of-the-readers-zone` | none |
| RE-3 | `the-words-change-at-the-limit` `words-ahead-change-at-the-limit` `each-of-many-at-its-own-limit` `the-day-gets-its-year-when-the-year-turns` `right-as-soon-as-the-page-is-seen-again` `right-when-the-page-comes-back-by-back` `right-within-thirty-seconds-after-sleep` `right-within-thirty-seconds-after-the-clock-went-on` `right-within-thirty-seconds-after-the-clock-went-back` `a-new-datetime-counts-at-once` | that 500 times on a page change without a wait that a reader notices: a person looks |
| RE-4 | `a-change-of-the-words-says-nothing` `the-focus-on-a-link-round-it-stays` `a-selection-elsewhere-stays` `a-selection-that-covers-the-time-stays` `tab-passes-it` `tab-reaches-the-link-round-it-only` `a-press-on-it-presses-the-button-round-it` `a-press-on-it-follows-the-link-round-it` | that a screen reader stays silent; a selection that covers a part of the words only |
| RE-5 | `the-tip-is-in-the-readers-zone` `the-tip-is-in-the-zone-of-zone` `zone-taken-away` `an-unknown-zone-is-said` `full-today-has-no-day` `full-on-another-day-has-the-day` `full-judges-today-by-the-zone` `full-past-thirty-days-gives-the-day-once` `full-taken-away` `midnight-passes-while-the-page-is-open` `full-is-in-the-readers-zone` `full-of-a-time-in-another-year` `the-tip-and-the-full-time-follow-a-new-datetime` | where a time with `full` says an unknown zone besides its tip |
| RE-6 | `with-from-the-words-count-from-it` `with-from-the-words-stand-still` `from-taken-away` `past-with-a-moment-a-little-ahead` `past-with-a-moment-far-ahead` `past-counts-what-has-been` `a-moment-ahead-that-past-has-reached` `a-from-that-is-no-moment` `a-from-at-a-time-that-does-not-exist` `the-day-and-the-year-are-counted-from-from` `with-a-from-that-is-no-moment-the-words-move-on` `from-taken-away-and-time-goes-on` | none |
| RE-7 | `without-script-the-words-inside-are-seen` | a time with nothing inside and no script: the page has put nothing there |
| RE-8 | `a-length-in-each-unit` `a-length-past-thirty-days-goes-on-in-days` `a-length-under-a-minute` `a-length-to-a-moment-ahead` `a-length-with-past-and-a-moment-ahead` `a-length-with-from-stands-still` `a-length-moves-on` `a-length-with-full` `length-taken-away` `a-length-in-german` | none |
| Properties | `the-properties-are-the-attributes` `a-property-that-is-set-counts` `a-property-that-is-set-is-written-to-its-attribute` | what a property gives where its attribute is absent: the page says no value for it |
