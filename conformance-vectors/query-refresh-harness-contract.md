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
window is 30 seconds. Where the control offers frequencies, the slowest is 120 seconds or more. The amount of record
`1` is 100 until the server changes it. For the `block` cases the amounts are values that would mislead. On this page
an answer of `403` means that the reader may no longer see the list, and `404` that the list is gone.

These numbers are inputs of the sample page, not rules. A page that cannot take them is not graded; it is not failed.

The driver declares one input of its own, `saidWithin`: the longest your page may take, from its first failed read,
until it says so (a page may retry first), whether the read is its own or a refresh by hand. It is at most 60 seconds,
so a page that never says it still fails. Report it with the result.

`saidWithin` is only for a read that failed and may be tried again. A `403` or `404` is an answer, not a failed read:
the old data goes as soon as that answer has come. Those cases do not wait for `saidWithin`. They wait 15 seconds,
which is the next read and a few seconds more.

## Steps

The clock stands still except during `wait` and `background`.

- `open`: open the page fresh, as `source` says (`timer` or `push`), and wait until drawn. `staleness` is set as
  given; where it is not given, leave it out.
- `wait`: move the clock by this many `seconds`, letting every timer and answer due in that time happen.
- `wait-for-failure`: as `wait`, for 10 seconds and then `saidWithin`.
- `change`: the server changes. `amount`: the amount of record `1` becomes 120. `rows-above`: two new records stand
  before record `1`. `many-rows-above`: thirty do, more than fit on the screen. A push page is sent the change.
- `answer`: how the server answers reads from now on: `ok`, `error` (status 500), `403`, `404`, or `none` (no answer
  comes).
- `lose-connection`: the push connection stops carrying anything and cannot be opened again, and any read the page
  makes instead gets no answer either.
- `mark`: start counting reads and announcements anew.
- `pause`: use the control to stop the refreshing.
- `choose-slowest`: use the control to choose the slowest frequency.
- `refresh`: use the control that refreshes by hand, and wait for its answer.
- `filter`, `type`: put `text` in the filter or the note field.
- `scroll-to`: scroll until row `row` is the first in view. Before the next step, check that row `1` is out of sight;
  if it is in sight, the case has not been run.
- `focus`, `open-row`, `select`: move the focus to the row's link, open its part, or select it.
- `background`: put the page in the background for this many `seconds`, then bring it back.

## What a driver returns

Each name in `observeVia` is a key of `expect`, judged `exact`, or `deep-equal` for the lists. The driver returns what
it read, never a value from `expect`. Keys are read after the last step.

| Key | The driver returns |
|---|---|
| `amount` | the amount the page shows for record `1`, as a number, or `null` when it shows none |
| `oldDataShown` | whether any row or amount from an earlier read is still on the page |
| `saysRemoved` | whether the page says in words that the data is gone or may no longer be seen (a person reads the words once) |
| `readTimeTrue` | whether the page shows a time or an age of the last read, and it agrees with the driver's clock to the precision it shows. The last read is the last one whose data is shown: a read that a paused page holds back does not count. For a push page it is the last change or sign that reached the page |
| `saysNotRefreshed` | whether the page says in words that it could not be refreshed |
| `controlInSight` | whether a control to pause the refreshing or to set its frequency is visible |
| `saysPaused` | whether the page says in words that the refreshing is paused |
| `fewerReads` | whether the server got fewer reads that the reader did not ask for since the last `mark` than between the first mark and the last. A read that a filter or a choice of frequency causes is one the reader asked for |
| `firstRowInView` | the id of the first row in view |
| `rowOneInView` | whether row `1` is in view |
| `rowsMatchFilter` | whether the rows on the page, in view or reached by scrolling, are exactly those that match the filter field |
| `focusOn` | `row:<id>` for a row's link, else `other` |
| `openRows`, `selectedRows` | the ids of the rows that are open, or selected |
| `filterText`, `typedText` | what the filter and the note field hold |
| `announced` | status messages since the last `mark`: each time words reach a status, alert or live region, the same words put in again included. Words that only say that a refresh the reader started is under way don't count |
| `announcedAtMostOnce` | whether `announced` is 0 or 1 |

## A page that only pauses, or only sets the frequency

QR-2 allows either. A page with no way to pause reports the cases that use `pause` as not applicable. A page with no
choice of frequency does the same for the `frequency/` cases, and for the two `quiet/` cases whose names end in
`at-a-chosen-frequency`. Say which in the result.

QR-2 asks for a refresh by hand only while paused, so a page that only sets the frequency need not offer one. If it
does, QR-4 holds for it, and the two `at-a-chosen-frequency` cases grade it. If it does not, they are not applicable.

A paused page may go on reading. The cases judge what the reader sees.

## A faulty sample for each case

Prove the driver before its results are used: each sample below MUST fail its case, for the reason given. Also, for
each key, one sample that breaks that key MUST fail. `__tests__/query-refresh.fixture.ts` models these samples.

| Vector, after `query-refresh/` | Faulty sample |
|---|---|
| `said/refused-answer-removes-the-data` | a 403 is treated as any failure, and the old data stays |
| `said/gone-answer-removes-the-data` | a 404 is treated as any failure, and the old data stays |
| `said/refused-data-stays-away` | after a 403, a later ordinary failure brings the old data back |
| `said/gone-data-stays-away` | after a 404, a later ordinary failure brings the old data back |
| `said/failure-keeps-data-and-time` | a failure clears what was shown; and a failure is never said |
| `said/failure-keeps-data-and-time-with-silent` | with `silent` set, the time and the failure are left out |
| `said/age-stays-true` | the age is written once and never again |
| `said/new-read-new-time` | the time of the first read is kept |
| `push/quiet-connection-is-up-to-date` | the time of the last change is shown, not of the last sign |
| `push/lost-connection-is-a-failure` | a lost connection is not noticed |
| `pause/control-on-a-timer-page` | there is no control |
| `pause/control-on-a-push-page` | only a timer page gets a control |
| `pause/holds-timer-changes` | the control says paused and new reads are still drawn |
| `pause/holds-pushed-changes` | a paused page still draws what the server sends |
| `pause/refresh-by-hand` | refreshing by hand does nothing while paused |
| `pause/holds-through-a-filter` | changing the address ends the pause |
| `pause/holds-after-the-background` | coming back ends the pause |
| `pause/block-hides-a-stale-value` | a paused page keeps a stale value in sight |
| `frequency/choice-changes-the-reading` | the choice is shown and not followed |
| `frequency/holds-through-a-filter` | changing the address forgets the choice |
| `frequency/holds-after-the-background` | coming back forgets the choice |
| `age/true-after-the-background` | the age stands still while in the background and is not corrected |
| `place/rows-added-above` | the scroll distance is kept, so the rows move down under the reader |
| `place/rows-added-above-the-top` | a reader at the top is left at the top, and the new rows push what they read out of view |
| `place/focus-stays` | a redraw drops the focus |
| `place/open-and-selected-stay` | a redraw closes and unselects rows |
| `place/filter-and-typed-text-stay` | a redraw empties the fields; and a redraw shows all rows under the filter |
| `place/reader-goes-on-during-a-refresh` | the page takes no typing while a read is under way |
| `place/block-keeps-the-place` | the whole list is replaced by a loading state |
| `quiet/automatic-refresh` | each refresh is announced |
| `quiet/failing-said-once` | each failure is announced |
| `quiet/lost-connection-said-once` | each attempt to reconnect is announced |
| `quiet/recovery-said-at-most-once` | every refresh after the recovery announces it again; and the failure text never goes away |
| `quiet/refresh-by-hand-says-its-result` | a refresh by hand says nothing |
| `quiet/failing-again-by-hand` | a refresh by hand says nothing while refreshing is already failing |
| `quiet/refresh-by-hand-at-a-chosen-frequency` | a refresh by hand says nothing |
| `quiet/failing-again-by-hand-at-a-chosen-frequency` | a refresh by hand says nothing while refreshing is already failing |
| `block/failure-keeps-the-value-hidden` | a failure brings the hidden value back |

## Not graded

The rules do not decide these, so no case asks for them:

- a page that reads only once, on opening, on focus or on reconnect: the rules ask nothing of it, so nothing can fail;
- when a control may be left out because the refreshing is essential;
- answers other than 403 and 404 that may mean no access or gone, such as 401;
- whether the removal of the data is announced;
- how many messages a refresh by hand that ends a failure may give: its result, and that it works again;
- a reader at the top of the list whom new rows push down while what they read stays in view;
- under `block`, whether the time of the last read is said after a failure with no pause.

These are decided by the rules and have no case yet, so a passing run says nothing about them:

- a reload, and going to another page, which may end the reader's choice;
- a refresh by hand while not paused, other than at a chosen frequency;
- the words for the states, beyond a person reading them once;
- that a push change alone, without a sign, moves the time;
- the folds and the column focus of record parts, which RV-16 covers.

## On another platform

`announced` counts the web's live regions, and `controlInSight`, `firstRowInView` and `focusOn` read the screen and
the focus. A driver elsewhere counts what its screen reader is told, and leaves out a key it cannot read. A result
with keys left out does not say that the page passes the vector.
