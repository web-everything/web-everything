## Not-owed publishes a check

Except under the `redTeamGate.source=drain-scan` rollback, any review-side path that settles a head as red-team not-owed must publish the head-bound `Policy-clear:` `red-team` check run as the WE App before it posts its result comment or changes a label, and if that publish fails the path posts nothing and the head stays held.

Under `drain-scan`, publication is still attempted first; failure is logged and settlement continues under the shared rollback policy. Backlog-only settlement holds in every mode if its publisher or seal check is unavailable. A seal refusal also holds before publication.

Only `review:prep` heads with `red-team:pending` become backlog-only candidates; heads without any `red-team:*` label stay ignored and receive no exemption, policy-clear check or clearance comment. The fresh net-files proof remains mandatory. Both live label reads must match the original labels, so a pending label disappearing before publication holds the row. Other not-owed conditions and acceptance provenance are unchanged.

The injected-IO cases in `scripts/lib/__tests__/red-team-backlog-only.test.mjs` cover publication order, strict success, missing callbacks, seal refusal, blocking labels, net-files proof, both live-read races, existing results and dry runs. The backlog-only cases in `scripts/lib/__tests__/review-red-team-on-skip.test.mjs` cover daemon wiring, each gate mode, holding seals and App-bound check facts; unfinished rounds continue to outrank policy-clear success.
