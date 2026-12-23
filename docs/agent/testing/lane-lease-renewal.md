## Lane lease renewal races

Keep lease decisions in `scripts/lib/lane-lease.mjs` free of Node imports: operation declarations
reach it through the Git retry helper. Filesystem renewal and mutex helpers belong in
`scripts/lib/lane-lease-io.mjs`; their import-only test must still reject probes and dispatch.
Register the import probe's pass-through loader before installing filesystem guards: Node can
use synchronous filesystem reads to load module source. The loader worker isolates those reads;
the module graph still evaluates under the guards. Negative controls in both an entry module
and a dependency must reject reads, command dispatch and exit, even with swallowed exceptions.
The renewal suite is registered as a full scanner because its structural assertions inspect the
fixed lane-pool source, and its CLI races must also run when either lease helper changes.

CLI subprocess suites must declare `// @vitest-environment node` so child import URLs stay
`file:` URLs under the repository's default happy-dom config. Interrupted-reclone assertions
compare the marker captured at the clone boundary: same-session acquire legitimately rewrites
it first. The whole-module mutation check covers unlisted writers as well as the minimum named
inventory; its negative samples include top-level, arrow, aliased and deferred writes.
The named dependency test walks the decision module's import closure and rejects built-ins,
package dependencies and nonliteral dynamic dependencies that cannot be inspected statically.

Release retries a delayed reaper for at most 20 waits of 10 ms. A persistent check or any other
release failure reports `ELEASEMUTATIONRELEASE`, with an inspection instruction and a warning
that the action may already be applied. Acquire, trim and recovery must propagate that code;
they must never treat it as pre-action contention and continue picking lanes. The contention
soak injects the check after a real CLI claim, asserts the exact marker survives, and releases
the lane again to prove the public mutex was freed. The judged-barrier forced-adoption test
keeps inode and size identical so only the full byte comparison can protect the new occupant.

Stale-verdict deletion pins lease identity and `renewedAt`, then rechecks TTL on the moved marker.
Owner release uses identity alone so its own renewal remains releasable. Short acquire TTL fixtures
must pass `--exact-ttl` with a finite positive TTL; ordinary acquire raises short TTLs to 240 minutes,
including stored metadata. Already-expired CLI fixtures acquire normally, then use
`scripts/__tests__/fixtures/expired-lane-lease.mjs` to backdate their persisted heartbeat rather than
requesting a rejected zero TTL or sleeping for expiry. Private-IO acquire replays must supply both
TTL helpers and `DEFAULT_LEASE_TTL_MINUTES` to the VM context.
The lease-keep regression shares a real CLI barrier scenario with the soak break. Its ready FIFO
provides synchronization without filesystem watchers or polling (macOS watchers can fail with EMFILE).

The removal-race matrix covers acquire takeover, acquire-time reap, trim, reclaim and salvage.
Each path pauses both after its verdict and after moving the marker. The moved-marker tests separately
change `renewedAt` and extend only `ttlMinutes`; the latter must keep identity and renewal version
unchanged to independently defend the freshness predicate. An isolated expression mutation test checks
that removing the freshness conjunct breaks that invariant without editing any on-disk guard.
An inventory test fails when a stale-verdict marker take is added without extending the matrix.

Renewal comparison uses the persisted JSON value, including malformed values and the distinction
between absent and null. Unchanged corrupt renewal evidence remains reclaimable after TTL expiry;
changed evidence after a verdict refuses removal. Missing-lease diagnostics select the caller's session
in history, so a later holder's release cannot hide that caller's expiry. Trim and both reclaim branches
journal the expired session as soon as its marker is taken, including later recovery refusals.

Completion signals in acquire's reaper remain gated on TTL expiry (the existing #3283 policy).
A resolved item or merged PR does not by itself prove the lane's current holder has stopped working.

### The holder process of a lease

`acquire --holder-pid=<n>` names the long-lived process that works in the lane. The lease stores it as
`holderProcess: { pid, start }`; `start` is that process's start time as `ps` prints it, or null when it could
not be read; then only the number is asked for, and a reused number keeps the lease until the TTL. The flag takes a positive safe integer only; anything else is refused before a lane is taken.
A review job names itself this way, because no `claude agents` listing ever shows it.

The lease reaper (`scripts/conveyor/lease-reaper.mjs`, `holderProcessAliveForLease`) asks for that process first:

- Not proven gone: the PR and session signals (merged, closed, session gone) are not used, and the lease stays.
  "Cannot be read", "written on another host" and a stored number or start time that is not one all count as this.
- Proven gone (no such process, a zombie, or another start time): the PR and session signals decide as for any lease.
- No `holderProcess` in the lease: nothing changes, and no process is looked up.

The field can only keep a lease. The TTL still ends it, and reserved lanes are never ended.

`check:standards` parses production JavaScript/TypeScript callers under `scripts/` and `tools/` for
literal short-TTL acquire argv arrays without `--exact-ttl` (including joined/resolved script paths).
Dynamic argv construction and shell commands are outside this literal-array check. It also requires
each `takeMarkerIf` predicate to use `sameStaleLease` or carry a nearby `owner-operation:` explanation;
owner release and cleanup of a temporary claim intentionally accept the holder's own renewal.
