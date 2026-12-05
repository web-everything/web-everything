## Smoke slot priority

A rebuild queues for a host smoke slot with priority when any string in its caller `entries` has a basename exactly equal to an item of `smokePriorityEntries` in `daemon-rebuild-settings.json`; a non-array `entries`, a missing, unreadable, malformed or non-array setting, any setting item that is not a non-empty string, or an effective queue wait of `PRIORITY_OVERTAKE_AGE_MS` (600000 ms) or less gives routine order, and this entry priority is ORed with the existing force-adopt and behind-main signals without changing waiter order, aging, the cap or the queue wait.

Both caller and configured paths are compared by basename; non-string caller items are ignored. One invalid configured item disables the whole list.
The shipped list is `["review-daemon.mjs", "merge-ai-prs.mjs"]`; the off switch is `"smokePriorityEntries": []`.
Logs name the configuration and its source with `daemon-live-smoke: smokePriorityEntries=<list> (tool)` (or a named routine-order reason), and Phase 2 emits `daemon-live-smoke: entryPriority=<bool> (entries=<basenames>)`.
Priority never preempts holders. Routine waiters aged strictly more than 600000 ms share ticket order with priority waiters; a timeout retry starts a new ticket and age.
Validate with the smoke-slot, rebuild, shipped-settings and priority soak tests; live acceptance stays `pending-live` until adopted review and merge jobs log true, a routine job logs false, and timestamped slot snapshots prove a later priority ticket takes a free slot ahead of an earlier routine ticket aged at most 600000 ms.
