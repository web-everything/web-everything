# Live Region Status: announcer cases

The rules are on the [Live Region Status](/intents/live-region-status/) page. The cases are in
`live-region-status.vectors.ts`.

## Steps

| Step | What the harness does |
| --- | --- |
| `mount` | Puts one announcer on the page, with `pauseMs` as the pause, at time 0; the announcer makes its region. With `pageRegion`, the page first has an empty status region of its own and names it to the announcer. Where `lostAfter` is given, the announcer is set to it: the number of commits or moves after which a lost text goes next. |
| `send` | At `atMs` on a clock that the harness controls, dispatches `statuschange` with `kind`, `message`, `tag` and, where the step has one, `lang`. The event can be cancelled, unless the step has `cancelable: false`. Neither the page nor anything round the region names a language. With `from`, the event is sent by that source: each name is a part of the page of its own, inside what the announcer listens on. |

Steps with the same `atMs` are sent in their order, in one task. After the last
step the harness lets the clock run to `untilMs` (on `mount`) and no further, and
reads what was written by then. A region that is written more than `maxWrites`
times (on `mount`) fails the case. A harness that cannot set `lostAfter`, or cannot
hold to `untilMs` or `maxWrites`, reports the case as incomplete and names that key.

The cases that need a certain `lostAfter` set it. Where it is left out, the harness sets nothing: the announcer
uses its own number, and `commit/lost-text-has-its-turn-with-nothing-set` and
`move/lost-text-has-its-turn-with-nothing-set` allow any up to ten.

## Keys

| Key | What is read |
| --- | --- |
| `said` | Every text written into the region, in order, as it reads there: words that look like markup are words. |
| `late` | The messages of `notAfter` (on `mount`) that are written later than their time, or never. |
| `early` | The messages of `notBefore` (on `mount`) that are written sooner than their time. |
| `commitsSaid` | Of the texts written into the region, in order, those that are the message of a `send` of kind `commit`. |
| `madeElements` | The names of the elements made from the text of a message, from the start of the case on, in the order in which they were made: also ones taken away again before the write ends, and ones never put into the page; empty: none. The driver watches from before the announcer starts and does not ask it (web: a mutation observer over the whole page, which also reports what was taken away, the platform's ways of turning a text into nodes, and requests for an address that stands in a message). |
| `saidIn` | For each text of `said`, in order, the language that assistive technology is given for it: the nearest `lang` of where it stands in the region; `null`: none. |
| `cancelled` | For each `send`, in order, whether its event is marked as cancelled once its dispatch has returned. |
| `toldAs` | For each text of `said`, in order, how assistive technology is told of it: `polite` (said when the reader is idle) or `assertive` (it interrupts). |
| `focusMoved` | Whether the focus moved, from the start of the case, although the harness moved it nowhere. |
| `regions` | How many live regions the page has at the end that the announcer made or wrote into. |
| `intoPageRegion` | Whether every text of `said` was written into the region that the page gave. |

A case with a key that a harness cannot read is reported as incomplete, with the name of each such key, and never as
passed.

Times are in milliseconds and take a settle window of 150 ms. A harness allows the same small slack on each.

## An error at the end of a pause

Of the errors sent less than 150 ms before a pause ends, the oldest is said when the pause ends, before its 150 ms
are over, but no sooner than a settle window after the last write. The others follow, a settle window apart. The one
said then goes before the commit or move that is due at that moment. If it is the first error of that pause, the pause
starts again, so that message cannot cover it.

## Limit

Only the first error said during a pause starts it again. A second error late in the same pause can still be
followed by the waiting commit after 150 ms. That is the price of the limit. An error that itself begins a pause
is not counted as its first.

## Faulty samples

Each sample is an announcer that is wrong in one way. It fails the named keys of the named cases, and it may fail
other cases too.

| Faulty sample | Cases | Keys |
|---|---|---|
| drops a move that loses | `move/kept-after-a-count`, `move/goes-before-a-lost-text`, `move/counts-toward-the-turn-of-a-lost-text` | `said` |
| says a move without the pause | `move/kept-after-a-count` | `early` |
| keeps the first position of a move | `move/latest-position`, `move/later-position-keeps-the-pause` | `said` |
| keeps a move that was taken back | `move/replaced-by-its-commit`, `move/replaced-by-its-cancel` | `said` |
| keeps every move with no tag | `move/with-no-tag` | `said` |
| says the newest move first | `move/older-first`, `move/counts-toward-the-turn-of-a-lost-text` | `said` |
| says another kind before a waiting move | `move/before-another-kind` | `late` |
| lets every count go first | `commit/passed-by-a-count-once`, `move/passed-by-a-count-once` | `said` |
| lets every loading message go first | `commit/passed-by-a-loading-once` | `said` |
| lets no count go before the next commit | `commit/next-after-one-written` | `said` |
| drops a count or loading message that is passed | `commit/result-not-lost`, `commit/later-messages-leave-the-pause`, `commit/goes-before-a-lost-text`, `move/goes-before-a-lost-text`, `commit/lost-text-has-its-turn`, `move/counts-toward-the-turn-of-a-lost-text`, `commit/lost-text-turn-as-set` | `said` |
| says the newest commit first | `commit/each-oldest-first` | `said`, `late` |
| says a commit that was taken back | `commit/taken-back`, `commit/take-back-keeps-the-pause` | `said` |
| keeps the mark of a passed commit after a take-back | `commit/take-back-clears-the-mark` | `said` |
| ends the pause at a take-back | `commit/take-back-keeps-the-pause` | `early` |
| lets a count pass again when a move ends | `move/replaced-by-its-cancel` | `said` |
| starts the pause again after every error | `commit/second-error-leaves-the-pause` | `late` |
| lets no error start the pause again | `commit/error-starts-the-pause-again`, `commit/error-goes-first-when-due`, `commit/second-error-leaves-the-pause`, `commit/error-that-begins-a-pause-is-not-counted` | `early` |
| counts the error that begins a pause as its first | `commit/error-that-begins-a-pause-is-not-counted` | `early` |
| lets a later message move the end of the pause | `commit/later-messages-leave-the-pause`, `move/later-position-keeps-the-pause`, `commit/next-after-one-written` | `late` |
| says a due commit before an error | `commit/error-goes-first-when-due`, `commit/second-error-leaves-the-pause` | `said`, `early` |
| says the commit with no time after an error | `commit/second-error-leaves-the-pause` | `early` |
| says a message with no settle window | `text/window-from-the-last-message` | `said`, `early` |
| runs the window from the first message | `text/window-from-the-last-message`, `commit/first-one-moves-the-window` | `early` |
| pushes the window although a commit, a move or an error waits | `commit/window-held`, `move/window-held`, `error/window-held` | `late` |
| lets a further commit, move or error move the window | `commit/window-held`, `move/window-held`, `error/window-held` | `late` |
| takes back a waiting message at an empty one with no tag | `text/empty-with-no-tag-does-nothing` | `said` |
| keeps the place of a replaced commit | `commit/replaced-goes-behind` | `said` |
| says a waiting commit with no pause | `commit/passed-by-a-count-once`, `commit/error-starts-the-pause-again` | `early` |
| drops a waiting commit when it says an error | `commit/error-starts-the-pause-again`, `commit/error-goes-first-when-due`, `commit/second-error-leaves-the-pause`, `commit/error-that-begins-a-pause-is-not-counted` | `said`, `late` |
| lets any number of counts pass a move | `move/passed-by-a-count-once` | `said`, `late` |
| says a waiting move before a commit | `move/behind-a-commit` | `said`, `late` |
| starts the pause again for a later position | `move/later-position-keeps-the-pause` | `late` |
| gives the commit that ends a move the place of the move | `commit/ends-a-move-in-its-own-turn` | `said` |
| clears the mark when a message comes between a take-back and its commit | `move/replaced-by-its-cancel` | `said` |
| says a new text before one that has waited | `text/longest-waiting-first`, `commit/goes-before-a-lost-text`, `move/goes-before-a-lost-text` | `said` |
| gives a newer text of a tag a new place | `text/longest-waiting-first` | `said` |
| keeps only the latest error | `error/each-tag-is-said`, `error/window-held` | `said` |
| says the newest error first | `error/each-tag-is-said` | `said` |
| keeps only the latest error with no tag | `error/with-no-tag-each-is-said` | `said` |
| says errors that came together at once | `error/waiting-errors-a-window-apart` | `early` |
| says errors that came together a pause apart | `error/waiting-errors-a-window-apart` | `late` |
| says an error that was taken back | `error/taken-back` | `said` |
| gives a newer position a new place | `move/older-keeps-its-place` | `said` |
| clears the region at the take-back of a written message | `commit/written-is-not-taken-back` | `said` |
| says a written message again at its take-back | `commit/written-is-not-taken-back` | `said` |
| says a count or loading text that was taken back | `text/taken-back` | `said` |
| never pauses less than 1 second | `commit/shorter-pause` | `late` |
| never pauses more than 1 second | `commit/longer-pause` | `early` |
| says the newest commit first | `commit/lost-text-has-its-turn`, `commit/lost-text-turn-as-set` | `said` |
| drops a waiting commit when it says an error | `commit/goes-before-a-lost-text` | `said` |
| says a waiting move before a commit | `move/counts-toward-the-turn-of-a-lost-text` | `said` |
| says a waiting commit with no pause | `text/result-replaces-a-waiting-loading` | `said` |
| keeps a waiting loading message beside its result | `text/result-replaces-a-waiting-loading` | `said` |
| drops a later error that comes while a text waits | `error/window-held` | `said` |
| holds back the first of two errors that came together | `error/waiting-errors-a-window-apart` | `late` |
| says a lost text ahead of a waiting commit | `commit/goes-before-a-lost-text` | `said` |
| says a lost text ahead of a waiting move | `move/goes-before-a-lost-text` | `said` |
| lets a lost text wait for ever | `commit/lost-text-has-its-turn`, `move/counts-toward-the-turn-of-a-lost-text`, `commit/lost-text-turn-as-set` | `said` |
| lets a lost text wait for ever | `commit/lost-text-has-its-turn-with-nothing-set` | `late` |
| has no number for a lost text when none is set | `commit/lost-text-has-its-turn-with-nothing-set` | `late` |
| lets eleven go ahead of a lost text when no number is set | `commit/lost-text-has-its-turn-with-nothing-set` | `late` |
| counts only commits toward the turn of a lost text | `move/counts-toward-the-turn-of-a-lost-text` | `said` |
| keeps counting after a lost text has had its turn | `commit/lost-text-has-its-turn` | `said` |
| gives the turn to the text that has waited least | `commit/lost-text-has-its-turn` | `said` |
| always lets three commits or moves go ahead of a lost text | `commit/lost-text-turn-as-set` | `said` |
| says a written message over and over at its take-back | `commit/written-is-not-taken-back` | `said` |
| drops a count or loading message that is passed | `error/window-held` | `said`, `late` |
| says the newest error first | `error/window-held` | `said`, `late` |
| says the newest error first | `error/waiting-errors-a-window-apart` | `said`, `late`, `early` |
| keeps only the latest error | `error/waiting-errors-a-window-apart` | `said`, `late`, `early` |
| says a message with no settle window | `error/waiting-errors-a-window-apart` | `early` |
| says the commit with no time after an error | `error/waiting-errors-a-window-apart` | `early` |
| says the newest commit first | `commit/lost-text-has-its-turn-with-nothing-set` | `commitsSaid` |
| holds no more than ten waiting commits | `commit/lost-text-has-its-turn-with-nothing-set` | `commitsSaid` |
| drops a count or loading message that is passed | `move/lost-text-has-its-turn-with-nothing-set` | `late` |
| lets a lost text wait for ever | `move/lost-text-has-its-turn-with-nothing-set` | `late` |
| counts only commits toward the turn of a lost text | `move/lost-text-has-its-turn-with-nothing-set` | `late` |
| counts only commits toward the turn of a lost text when no number is set | `move/lost-text-has-its-turn-with-nothing-set` | `late` |
| has no number for a lost text when none is set | `move/lost-text-has-its-turn-with-nothing-set` | `late` |
| lets eleven go ahead of a lost text when no number is set | `move/lost-text-has-its-turn-with-nothing-set` | `late` |


| does not mark a message that has a language | `language/marked-and-not-left-on-the-next` | `saidIn` |
| does not mark a message that has a language | `language/a-waiting-message-keeps-its-own` | `saidIn` |
| leaves the mark on the next message | `language/marked-and-not-left-on-the-next` | `saidIn` |
| gives a waiting message the language of the latest one | `language/a-waiting-message-keeps-its-own` | `saidIn` |
| drops a message that names a language | `language/marked-and-not-left-on-the-next` | `said`, `saidIn` |
| drops a message that names a language | `language/a-waiting-message-keeps-its-own` | `said`, `saidIn` |
| says a message with no settle window | `take/each-event-is-cancelled` | `said` |
| says a count or loading text that was taken back | `take/each-event-is-cancelled` | `said` |
| takes an event and does not cancel it | `take/each-event-is-cancelled` | `cancelled` |
| takes an event and does not cancel it | `take/an-event-that-cannot-be-cancelled` | `cancelled` |
| does not cancel an event with an empty message | `take/each-event-is-cancelled` | `cancelled` |
| does not cancel an event that replaces a waiting one | `take/each-event-is-cancelled` | `cancelled` |
| cancels only the first event it takes | `take/each-event-is-cancelled` | `cancelled` |
| cancels only the first event it takes | `take/an-event-that-cannot-be-cancelled` | `cancelled` |
| takes only an event that can be cancelled | `take/an-event-that-cannot-be-cancelled` | `said` |
| gives a newer text the language of the one it replaces | `language/a-newer-text-keeps-its-own-mark` | `saidIn` |
| does not mark a message that has a language | `language/a-newer-text-keeps-its-own-mark` | `saidIn` |
| leaves the mark on the next message | `language/a-newer-text-keeps-its-own-mark` | `saidIn` |
| gives a waiting message the language of the latest one | `language/a-newer-text-keeps-its-own-mark` | `saidIn` |
| drops a message that names a language | `language/a-newer-text-keeps-its-own-mark` | `said`, `saidIn` |
| cancels only the events of counts | `take/an-event-of-each-kind-is-cancelled` | `cancelled` |
| takes an event and does not cancel it | `take/an-event-of-each-kind-is-cancelled` | `cancelled` |
| cancels only the first event it takes | `take/an-event-of-each-kind-is-cancelled` | `cancelled` |
| reads a message as markup | `text/markup-is-said-as-words` | `said`, `madeElements` |
| reads a message as markup and then puts the plain text back | `text/markup-is-said-as-words` | `madeElements` |
| drops a count or loading message that is passed | `region/errors-stay-polite-and-focus-stays` | `toldAs` |
| drops a count or loading message that is passed | `commit/errors-do-not-count-toward-a-lost-text` | `said` |
| drops a count or loading message that is passed | `text/loading-goes-before-a-count-sent-first` | `said` |
| says the newest commit first | `commit/errors-do-not-count-toward-a-lost-text` | `said` |
| drops a waiting commit when it says an error | `commit/errors-do-not-count-toward-a-lost-text` | `said` |
| lets a lost text wait for ever | `commit/errors-do-not-count-toward-a-lost-text` | `said` |
| always lets three commits or moves go ahead of a lost text | `commit/errors-do-not-count-toward-a-lost-text` | `said` |
| says an error assertively | `region/errors-stay-polite-and-focus-stays` | `toldAs` |
| moves the focus to the region | `region/errors-stay-polite-and-focus-stays` | `focusMoved` |
| gives each source a region of its own | `region/two-sources-share-one` | `regions` |
| makes a region of its own beside the one the page gives | `region/the-page-gives-the-region` | `regions`, `intoPageRegion` |
| counts errors toward the turn of a lost text | `commit/errors-do-not-count-toward-a-lost-text` | `said` |
| says a count before a loading message | `move/passed-by-a-count-once` | `said`, `late` |
| says a count before a loading message | `text/empty-with-no-tag-does-nothing` | `said` |
| says a count before a loading message | `commit/lost-text-has-its-turn` | `said` |
| says a count before a loading message | `move/counts-toward-the-turn-of-a-lost-text` | `said` |
| says a count before a loading message | `commit/lost-text-turn-as-set` | `said` |
| says a count before a loading message | `text/loading-goes-before-a-count-sent-first` | `said` |
| takes the messages of one source only | `region/two-sources-share-one` | `said` |
| says nothing where the page gives a region | `region/the-page-gives-the-region` | `said` |

## Running them

`__tests__/live-region-status.vectors.test.ts` runs the cases on a small model and on each faulty sample.

## Rules, their cases and what is not graded

The page has no rule numbers; these lines cover the cases named `region/`, one `commit/` case and two `text/`
cases, and what stays open beside them.

| Rule | Cases | Not graded |
|---|---|---|
| Errors stay polite; focus is not moved to the region | `region/errors-stay-polite-and-focus-stays` | the role and the atomic setting of the region |
| One region, which sources share; the page's own is taken first | `region/two-sources-share-one` `region/the-page-gives-the-region` | two announcers on one page; a region that the page gives later; that a made region exists before the first text |
| Errors do not count toward the turn of a lost text | `commit/errors-do-not-count-toward-a-lost-text` | |
| Precedence of loading over count | `text/loading-goes-before-a-count-sent-first` | |
| A message is words: it never makes an element, also none that is gone again | `text/markup-is-said-as-words` | |
| What a source has to do, such as one tag for a load and what follows it | none: it is asked of the source, not of the announcer | |
