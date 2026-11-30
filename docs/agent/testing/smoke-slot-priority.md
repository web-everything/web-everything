## Smoke slot priority

A rebuild requests entry priority for a host smoke slot when any string in its caller `entries` has a basename exactly equal to an item of `smokePriorityEntries` in `daemon-rebuild-settings.json`; a non-array `entries`, a missing, unreadable, malformed or non-array setting, any setting item that is not a non-empty string, or an effective queue wait of `PRIORITY_OVERTAKE_AGE_MS` (600000 ms) or less gives routine order. When neither force-adopt nor behind-main independently grants priority, this request is marked `entryPriorityOnly` and may pass only routine tickets whose own persisted `maxWaitMs` is strictly above 600000 ms. An earlier routine ticket with a short or unknown timeout keeps entry-only callers in FIFO order until it leaves; this also protects fresh tickets on retries. Historical records without timeout evidence keep that protection. Malformed timeout or entry-only evidence refuses acquisition; inspect `smoke-slots.json` before retrying. The cap and queue wait are unchanged.

Setting items are compared by basename too; non-string caller items are ignored. Review and merge ship enabled. Set `"smokePriorityEntries": []` to turn entry priority off.

Entry-only tickets carry `entryPriorityOnly: true` without the hard `priority` flag, so older queue readers conservatively retain FIFO for them.

The logs are `daemon-live-smoke: smokePriorityEntries=<list> (tool)` (or `smokePriorityEntries=off (reason=<reason>; routine order; inspect daemon-rebuild-settings.json before retrying)`) and `daemon-live-smoke: entryPriority=<bool> (entries=<basenames>)`.

Priority never preempts a holder. Force-adopt and behind-main priority retain their existing ordering. Eligible entry-priority waiters, other priority waiters and routine waiters aged strictly more than 600000 ms share ticket order; younger routine waiters follow. Aging does not guarantee admission before timeout, and a retry starts a new age.

The hermetic regression `entry-only rebuild priority cannot repeatedly overtake short or unknown routine waits and refuses malformed persisted evidence` drives the real rebuild queue call with an invalid force request and a below-threshold count. It checks repeated short-timeout attempts, the 600000/600001 ms boundary, historical records, corrupt and oversized timeout evidence, holder preservation, reverse polling and actual admission order.

Delivery stays `pending-live` until the orchestrator observes review/merge priority logs, a routine rebuild log, and a qualifying contention window with timestamped slot snapshots proving ticket order, waiter age and admission, correlated with job logs and results. The observer only reads and never creates contention.
