# A page that refreshes by itself: how to grade an implementation

Suite: `query-refresh.vectors.ts`. The rules are QR-1 to QR-4 of the query intent. Each vector's `description` names
its rules. A vector asks only for what a reader, assistive technology or the server can observe.

## The sample page

The driver's author builds it, and controls the server and the clock. The page shows a list of 40 records, `1` to
`40`, each a row with a link, an amount, a part that opens in place and a mark that selects it. Only part of the list
fits on the screen. The page has a filter, which writes itself into the page's address, and a field to type a note in.
The filter shows the rows whose id contains its text, so filtering by `1` keeps the rows `10` and `12`.

The page refreshes by itself. As a timer page it reads every 10 seconds. As a push page the server sends each change,
and a sign that the connection works every 15 seconds. A lost connection is noticed within 30 seconds. The fresh
window is 30 seconds. The page shows the time or the age of the last read to the minute or finer. A refresh by hand
sends its read at once. Where the control offers frequencies, the slowest is 120 seconds or more, and a page set to it
reads once in that time. The amount of record
`1` is 100 until the server changes it. For the `block` cases the amounts are values that would mislead. On this page
an answer of `403` means that the reader may no longer see the list, and `404` that the list is gone.

These numbers are inputs of the sample page, not rules. A page that cannot take them is not graded: it is not failed, and it is no pass.

The driver declares these inputs of its own. Report them with the result.

- `saidWithin`: the longest your page may take until it says that a read failed (a page may retry first). For its own
  read it counts from the first failed read; for a refresh by hand, from the moment the refresh control is used. It is
  at most 60 seconds, so a page that never says it still fails.
- `slowestEvery`: the seconds between two reads at the slowest frequency the control offers, 120 or more. A page with
  no choice of frequency leaves it out.
- `filterWithin`: the longest your page may take, from the moment text is put in the filter, until it shows the rows
  that match and has the answer to any read the filter causes, when the server answers at once with `ok`. A wait before
  filtering, such as a debounce, counts. It is at most 5 seconds; a page that needs longer is not graded on the three cases
  that use `wait-for-filter`, which is no pass.
- `handWithin`: the longest your page may take, from the moment the refresh control is used, until it shows what the
  refresh brought and has said its result, when the server answers at once with `ok`. It is at most 5 seconds.

`saidWithin` is only for a read that failed and may be tried again. A `403` or `404` is an answer, not a failed read:
the old data goes as soon as that answer has come, so those cases look 1 second after it, and after a refresh by hand
1 second after the control is used. A lost connection has its
own limit, the 30 seconds above, and `saidWithin` is not added to it.

On a push page the same answers, `403` and `404`, are also sent on the connection at once: the server tells the page
that access has ended or that the list is gone.

A page with no push mode reports every case whose `open` step has the source `push` as not applicable. A page that only
takes pushes does the same for the source `timer`.

## Steps

The clock stands still except during `background` and the steps whose names start with `wait`. The driver's server
answers every read at once, unless a step says otherwise. No time is counted from something the page may put off; only
`wait-for-filter` ends when the page has drawn, and it has a limit.

- `open`: open the page fresh, as `source` says (`timer` or `push`), and wait until drawn. `staleness` is set as
  given; where it is not given, leave it out.
- `wait`: move the clock by this many `seconds`, letting every timer and answer due in that time happen.
- `wait-for-failure`: move the clock until `saidWithin` and 1 second have passed since a starting point. If a
  `refresh` step came after the last `answer` step, the start is that `refresh` step. Else it is the server's first
  `error` answer since the `answer` step, and at the latest 10 seconds after that step, whether or not a read came.
- `wait-for-answer`: move the clock until 1 second has passed since a starting point. If a `refresh` step came after the
  last `answer` step, the start is that `refresh` step. Else it is the server's first answer since the `answer` step,
  and at the latest 10 seconds after that step, whether or not a read came. On a push page, a `403` or `404` sent on the
  connection counts as that answer.
- `wait-before-slowest`: move the clock until 2 seconds before `slowestEvery` has passed since `choose-slowest`.
- `wait-past-slowest`: move the clock by `slowestEvery` and 1 second.
- `wait-for-filter`: move the clock a second at a time, at least once, until the page shows the rows that match and has
  the answer to any read the filter causes; at most `filterWithin` and 1 second. A read the filter causes that is not
  sent yet counts as not answered.
- `wait-for-refresh`: move the clock by `handWithin` and 1 second.
- `change`: the server changes. `amount`: the amount of record `1` becomes 120. `rows-above`: two new records stand
  before record `1`. `many-rows-above`: thirty do, more than fit on the screen. A push page is sent the change.
- `answer`: how the server answers reads from now on: `ok`, `error` (status 500), `403`, `404`, or `none` (no answer
  comes). A read left without an answer under `none` gets the next answer set, at once.
- `lose-connection`: the push connection stops carrying anything and cannot be opened again, and any read the page
  makes instead gets no answer either.
- `mark`: start counting reads and announcements anew, and start watching for data shown again.
- `pause`: use the control to stop the refreshing.
- `choose-slowest`: use the control to choose the slowest frequency.
- `refresh`: use the control that refreshes by hand, and go straight to the next step. Do not wait for the page.
- `filter`, `type`: put `text` in the filter or the note field.
- `scroll-to`: scroll until row `row` is the first in view. Before the next step, check that row `1` is out of sight;
  if it is in sight, the case has not been run.
- `focus`, `open-row`, `select`: move the focus to the row's link, open its part, or select it.
- `background`: put the page in the background for this many `seconds`, then bring it back.

## What a driver returns

Each name in `observeVia` is a key of `expect`, judged `exact`, or `deep-equal` for the lists. The driver returns what
it read, never a value from `expect`. Keys are read after the last step; `goneDataShownAgain` is watched from the last
`mark` until then.

| Key | The driver returns |
|---|---|
| `amount` | the amount the page shows for record `1`, as a number, or `null` when it shows none |
| `oldDataShown` | whether any row or amount from an earlier read is still on the page |
| `goneDataShownAgain` | whether data that was off the page at the last `mark` was on it at any moment since, however short: the amount of record `1`, and, after a `403` or `404`, any row or amount from an earlier read. The driver watches every change of the page; a look at the end does not do |
| `saysRemoved` | whether the page says in words that the data is gone or may no longer be seen (a person reads the words once) |
| `readTimeTrue` | whether the page shows a time or an age of the last read, and it agrees with the driver's clock to the precision it shows. The last read is the last one whose data is shown: a read that a paused page holds back does not count. For a push page it is the last change, sign or read by hand that reached the page and is shown |
| `saysNotRefreshed` | whether the page says in words that it could not be refreshed |
| `controlInSight` | whether a control to pause the refreshing or to set its frequency, or, while paused, to end the pause, is visible |
| `saysPaused` | whether the page says in words that the refreshing is paused |
| `fewerReads` | whether the server got fewer reads that the reader did not ask for since the last `mark` than between the first mark and the last. A read that a filter causes is one the reader asked for. Only reads after a `mark` count, so a read that the choice causes during `choose-slowest`, before the next `mark`, does not; one that comes later does |
| `firstRowInView` | the id of the first row in view |
| `rowOneInView` | whether row `1` is in view |
| `rowsMatchFilter` | whether the rows on the page, in view or reached by scrolling, are exactly those of the sample's records that match the filter field (all 40 when it is empty) |
| `focusOn` | `row:<id>` for a row's link, else `other` |
| `openRows`, `selectedRows` | the ids of the rows that are open, or selected |
| `filterText`, `typedText` | what the filter and the note field hold |
| `announced` | status messages since the last `mark`: each time words reach a status, alert or live region, the same words put in again included. Words that only say that a refresh the reader started is under way don't count |
| `announcedAtMostOnce` | whether `announced` is 0 or 1 |
| `announcedResult` | the kind of the last status message since the last `mark`: `success` when its words say that the refresh worked or that what is shown is up to date, or give what the refresh brought (a count such as "40 records", a change, or that nothing changed), `failure` when they say that it could not be refreshed, `other` for anything else, or `null` when there was none. The kind is looked up in the message table (below) |
| `announcedFailure` | whether any status message since the last `mark` was of the kind `failure` |

### The message table

Which kind a message is, is settled before the run, not while looking at results. The page's author lists each status
message the page can give, with its kind. Somebody else checks the list against the definitions above. The driver then
only looks messages up, and the table is reported with the result. `announced` and `announcedAtMostOnce` count messages
and need no table: judge them even when a message is not in it. Such a message counts, so the
author also lists the words that only say that a refresh is under way. Only `announcedResult` and `announcedFailure` wait for
the table: when a message is heard that is not in it, a case with one of these keys is not graded until the message is
added. A wrong other key still fails that case. A part that varies, such as a count or an amount, is
listed once with its place marked.

## A page that only pauses, or only sets the frequency

QR-2 allows either. A page with no way to pause reports the cases that use `pause` as not applicable. A page with no
choice of frequency does the same for the `frequency/` cases, and for the `quiet/` cases whose names end in
`at-a-chosen-frequency`. Say which in the result.

QR-2 asks for a refresh by hand only while paused, so a page that only sets the frequency need not offer one. If it
does, QR-4 holds for it, and the two `at-a-chosen-frequency` cases and
`frequency/refresh-by-hand-reads-at-the-choice` grade it. If it does not, they are not applicable.

A paused page may go on reading. The cases judge what the reader sees.

## A faulty sample for each case

Prove the driver before its results are used. For every key of every case, a faulty sample of that case MUST break
that key: judge each key by itself, not only whether the case failed. The table names the main samples.
`__tests__/query-refresh.fixture.ts` has all of them, each with the keys it must break.

A refresh by hand that starts late sends its read after the time allowed. One that ends late sends it at once and draws,
after that time, the answer the server gave then. `pause/stays-paused-after-a-refresh-by-hand` changes the server only
later, so it cannot tell this one from a page in time; `pause/refresh-by-hand` does. Of the samples that take the time of
a failed read, one takes it at every failed read and one at the first only.

One exception to the rule above: on a page that shows minutes, a faulty sample may be unable to break `readTimeTrue` in
`said/failure-keeps-data-and-time`, `push/pushed-change-is-drawn` or `push/lost-connection-is-a-failure`, which can look
less than a minute later. The key is left out for a sample only when its wrong time and the right one show the same on
that page; when they show differently, the sample must break it. `said/failure-keeps-the-time`,
`push/pushed-change-moves-the-time` and `push/lost-connection-keeps-the-time` look 120 seconds later and prove it.

| Vector, after `query-refresh/` | Faulty sample |
|---|---|
| `said/refused-answer-removes-the-data` | a 403 is treated as any failure, and the old data stays; and it goes, but 5 seconds late |
| `said/gone-answer-removes-the-data` | a 404 is treated as any failure, and the old data stays; and it goes, but 5 seconds late |
| `said/refused-data-stays-away` | after a 403, a later ordinary failure brings the old data back, to stay or for a moment |
| `said/gone-data-stays-away` | after a 404, a later ordinary failure brings the old data back, to stay or for a moment |
| `said/failure-keeps-data-and-time` | a failure clears what was shown, or all but one row; the failed read is shown as the last read; and a failure is never said |
| `said/failure-keeps-the-time` | a failed read is shown as the last read, every one or only the first |
| `said/failure-keeps-data-and-time-with-silent` | with `silent` set, the time and the failure are left out |
| `said/age-stays-true` | the age is written once and never again |
| `said/new-read-new-time` | the time of the first read is kept; new data is not drawn; and a good read is said to have failed |
| `push/quiet-connection-is-up-to-date` | the time of the last change is shown, not of the last sign |
| `push/pushed-change-is-drawn` | what the server sends is not drawn; the time of the last change is shown, not of the last sign; and a good change is said to have failed |
| `push/pushed-change-moves-the-time` | the time of the last change is shown, not of the last sign |
| `push/lost-connection-is-a-failure` | a lost connection is not noticed, or noticed late; and it clears what was shown |
| `push/lost-connection-keeps-the-time` | a lost connection is not noticed, and the time goes on as if it worked |
| `pause/control-on-a-timer-page` | there is no control |
| `pause/control-on-a-push-page` | only a timer page gets a control |
| `pause/holds-timer-changes` | the control says paused and new reads are still drawn |
| `pause/holds-pushed-changes` | a paused page still draws what the server sends |
| `pause/refresh-by-hand` | refreshing by hand does nothing while paused; it starts, or ends, too late |
| `pause/stays-paused-after-a-refresh-by-hand` | a refresh by hand ends the pause; it starts too late |
| `pause/block-can-be-refreshed-by-hand` | a paused page with a hidden value cannot be refreshed; the refresh starts, or ends, too late |
| `pause/refused-refresh-by-hand-removes-the-data` | a 403 on a refresh by hand is treated as any failure; the refresh starts, or ends, too late |
| `pause/gone-refresh-by-hand-removes-the-data` | a 404 on a refresh by hand is treated as any failure; the refresh starts, or ends, too late |
| `pause/failed-refresh-by-hand-keeps-the-data` | a failed refresh by hand clears what was shown, takes its time, says nothing, or ends the pause; it starts, or ends, too late |
| `pause/control-stays-in-sight` | the control goes away while paused; and the pause is not said |
| `push/refused-answer-removes-the-data`, `push/gone-answer-removes-the-data` | what the server says on the connection is ignored; and acted on 5 seconds late |
| `push/refresh-by-hand` | as for `pause/refresh-by-hand` |
| the five `push/` cases on the reader's place | as for the `place/` case of the same name |
| `frequency/refresh-by-hand-reads-at-the-choice` | a refresh by hand reads nothing; it starts, or ends, too late |
| `pause/holds-through-a-filter` | changing the address ends the pause; and it draws once on its own, 2 seconds after the filter's result |
| `pause/holds-after-the-background` | coming back ends the pause |
| `pause/block-hides-a-stale-value` | a paused page keeps a stale value in sight |
| `frequency/choice-changes-the-reading` | the choice is shown and not followed |
| `frequency/holds-through-a-filter` | changing the address forgets the choice; and it draws once on its own, 2 seconds after the filter's result |
| `frequency/reads-less-after-a-filter` | changing the address forgets the choice, on a page that holds new data back while the filter is in use |
| `frequency/holds-after-the-background` | coming back forgets the choice |
| `frequency/goes-on-reading-at-the-choice` | choosing the slowest ends the reading |
| `age/true-after-the-background` | the age stands still while in the background and is not corrected |
| `place/rows-added-above` | the scroll distance is kept, so the rows move down under the reader |
| `place/rows-added-above-the-top` | a reader at the top is left at the top, and the new rows push what they read out of view |
| `place/focus-stays` | a redraw drops the focus |
| `place/open-and-selected-stay` | a redraw closes and unselects rows |
| `place/filter-and-typed-text-stay` | a redraw empties the fields; and a redraw shows all rows under the filter |
| `place/reader-goes-on-during-a-refresh` | the page takes no typing while a read is under way |
| `place/block-keeps-the-place` | the whole list is replaced by a loading state |
| `quiet/automatic-refresh` | each refresh is announced |
| `quiet/automatic-refreshes-with-two-changes` | each refresh that brings new data is announced |
| `quiet/failing-said-once` | each failure is announced; and a failure is announced as a success |
| `quiet/failing-said-in-time` | the failure is written and not announced; and it is announced as a success |
| `quiet/lost-connection-said-once` | each attempt to reconnect is announced; and the loss is announced as a success |
| `quiet/lost-connection-said-in-time` | the loss is noticed after 40 seconds; and it is announced as a success |
| `quiet/recovery-said-at-most-once` | every refresh after the recovery announces it again; the recovery is announced as a failure; and the failure text never goes away |
| `quiet/refresh-by-hand-says-its-result` | a refresh by hand says nothing, or says that it failed; it starts, or ends, too late |
| `quiet/failing-again-by-hand` | a refresh by hand says nothing while refreshing is already failing, or says that it worked; it starts, or ends, too late |
| `quiet/refresh-by-hand-at-a-chosen-frequency` | a refresh by hand says nothing, or says that it failed; it starts, or ends, too late |
| `quiet/failing-again-by-hand-at-a-chosen-frequency` | as for `quiet/failing-again-by-hand` |
| `block/failure-keeps-the-value-hidden` | a failure brings the hidden value back; and a failure is never said |
| `block/failure-does-not-bring-the-value-back` | a failure brings the hidden value back, whenever it fails, only as the failing starts, or for a moment; and a failure is never said |

## Not graded

Not graded is never a pass. Report each case that is not graded by its id, with the reason. While one is open, a page
MUST NOT claim that it conforms.

The rules do not decide these, so no case asks for them:

- a page that reads only once, on opening, on focus or on reconnect: the rules ask nothing of it, so nothing can fail;
- when a control may be left out because the refreshing is essential;
- answers other than 403 and 404 that may mean no access or gone, such as 401;
- whether the removal of the data is announced;
- how many messages a refresh by hand that ends a failure may give: its result, and that it works again;
- a reader at the top of the list whom new rows push down while what they read stays in view;
- whether a page draws new data while the reader is scrolled, focused, filtering or typing: the `place/` cases check the
  reader's place only, and a page that holds the new data back passes them. `said/new-read-new-time` and
  `push/pushed-change-is-drawn` check that new data is drawn when nothing holds it back;
- how soon after its answer a refresh by hand says that it worked, beyond the `handWithin` of this sample;
- after a `403` or `404` and a later failure, which words the page shows;
- under `block`, whether the time of the last read is said after a failure with no pause.

These are decided by the rules and have no case yet, so a passing run says nothing about them:

- a reload, and going to another page, which may end the reader's choice;
- a refresh by hand while not paused, other than at a chosen frequency;
- the words for the states, beyond a person reading them once;
- that a push change alone, without a sign, moves the time;
- that a paused page is still paused more than 10 minutes later;
- on a push page: a failed refresh by hand, and one answered `403` or `404`; old data staying away after access ended; a
  pause kept through a filter or the background; a choice of frequency, if the page offers one; `block`;
- that the reading goes on after a filter at a chosen frequency: `frequency/reads-less-after-a-filter` checks that it
  is not read more often, so a page that stops reading passes it;
- while paused or at a chosen frequency, one draw of the page's own between 1 second after the filter and the filter's
  result, on a page whose filter needs longer than 1 second;
- under `block`, a page whose failing starts before the value is stale, and that shows the hidden value for a moment at
  a later failed read;
- old data shown for a moment after a `403` or `404` before any later failure;
- on a page that shows minutes: the time of the first failed read taken as the last read's, when the page gives up a
  silent read by itself in less than about 50 seconds, or takes the time at which that read was sent;
- on a page that holds new data back while the filter is in use, what four cases would see in that data:
  `pause/holds-through-a-filter`, `frequency/holds-through-a-filter`, `place/filter-and-typed-text-stay` and
  `push/filter-and-typed-text-stay`. The faulty samples of these four are made from a page that does not hold data
  back;
- on a push page: that the connection works again, said at most once, and the failure text goes;
- on a push page: that pushed changes are not announced each time;
- on a push page: that a good refresh by hand says its result;
- on a push page: a `403` or `404` sent on the connection while the page is paused;
- `staleness: indicator`;
- that the refresh by hand is in sight while paused, other than by using it.
- the folds and the column focus of record parts, which RV-16 covers.

## On another platform

`announced` counts the web's live regions, and `controlInSight`, `firstRowInView` and `focusOn` read the screen and
the focus. A driver elsewhere counts what its screen reader is told, and reports a case with a key that it
cannot read as not graded, naming the key.
