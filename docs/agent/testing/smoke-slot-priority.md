## Smoke slot priority

A rebuild queues for a host smoke slot with priority when any string in its caller `entries` has a basename exactly equal to an item of `smokePriorityEntries` in `daemon-rebuild-settings.json`; a non-array `entries`, a missing, unreadable, malformed or non-array setting, any setting item that is not a non-empty string, or an effective queue wait of `PRIORITY_OVERTAKE_AGE_MS` (600000 ms) or less gives routine order, and this entry priority is ORed with the existing force-adopt and behind-main signals without changing waiter order, aging, the cap or the queue wait.

Setting items are compared by basename too; non-string caller items are ignored. Review and merge ship enabled. Set `"smokePriorityEntries": []` to turn entry priority off.

The logs are `daemon-live-smoke: smokePriorityEntries=<list> (tool)` (or `smokePriorityEntries=off (reason=<reason>; routine order; inspect daemon-rebuild-settings.json before retrying)`) and `daemon-live-smoke: entryPriority=<bool> (entries=<basenames>)`.

Priority never preempts a holder. Priority waiters and routine waiters aged strictly more than 600000 ms share ticket order; younger routine waiters follow. Aging does not guarantee admission before timeout, and a retry starts a new age.

Delivery stays `pending-live` until the orchestrator observes review/merge priority logs, a routine rebuild log, and a qualifying contention window with timestamped slot snapshots proving ticket order, waiter age and admission, correlated with job logs and results. The observer only reads and never creates contention.
