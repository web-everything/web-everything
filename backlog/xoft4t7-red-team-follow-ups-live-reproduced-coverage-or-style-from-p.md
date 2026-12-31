---
kind: story
size: 2
status: open
scope: ["we:scripts/live-stand-in.harness.mjs", "we:scripts/lib/test-start-setup.mjs", "we:scripts/lib/moved-clock.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from plateauapp/plateau-app#421 (head b7635cc98)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#421 (reviewed head `b7635cc98784447567022fc43bea93667f4e0f35`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/live-stand-in.harness.mjs:18` — (edge-case, degraded) The host's sender and keeper run without the connection limit
   - Scenario: In we:live-take-back.test.mjs, the host inherits the preserved network preload, but we:host.mjs starts its sender and keeper using childEnv(), which removes NODE_OPTIONS. Their explicitly supplied fast-clock preload does not restore the network guard. A read-only probe using childEnv() allowed 2,001 connection attempts through a no-op transport and exited successfully; explicitly loading the guard stopped the same probe with exit code 1. These whole programs should also stop at 2,000 attempts and report the failure to the test.
   - Class: live-reproduced (basis: Verified the existing host environment path in subprocesses. The transport was replaced in memory to avoid consuming ports; the actual connection guard supplied the control result.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
2. `we:scripts/lib/test-start-setup.mjs:14` — (edge-case, degraded) Worker threads retain the real clock during a moved-clock run
   - Scenario: Set the clock offset to one hour and install childImport through NODE_OPTIONS as this setup does, then create a Worker with default options, as createLane() does. The worker has no __movedClock; its Date.now() and file timestamps remain one hour behind the test. Updating NODE_OPTIONS after process startup does not install that preload in workers. Threaded readers should observe the requested clock and matching filesystem timestamps too.
   - Class: live-reproduced (basis: A read-only Worker probe observed the one-hour discrepancy in both Date.now() and statSync('we:package.json').mtimeMs. Existing threaded readers use the same default Worker options.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
3. `we:scripts/lib/moved-clock.mjs:36` — (failing-input, degraded) Far-forward clocks break explicit file timestamp round trips
   - Scenario: With PLATEAU_TEST_CLOCK=2055-05-06T23:52:00Z, set a fixture's mtime to 2027-03-04T15:00:00Z using utimesSync. back() subtracts the clock offset, placing the physical timestamp before 2000. shift() then treats that physical timestamp as an invented time and skips conversion, so statSync reports approximately 1998 instead of the requested 2027 timestamp. Explicit fixture timestamps should survive the write/read round trip.
   - Class: live-reproduced (basis: Reproduced through moveClock using an in-memory filesystem stand-in, without writing files. The requested 2027 timestamp read back as 1998 because the converted physical timestamp crossed the OWN cutoff.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break

## Acceptance

- [A1] **Executable** — TODO: a command that fails before this item lands and passes after.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] TODO: what this item deliberately does not do — or `n/a: <why>` when nothing is excluded.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — TODO: the handling, or n/a: <why>.
2. **Truncated reads** — TODO: the handling, or n/a: <why>.
3. **Shared state files** — TODO: the handling, or n/a: <why>.
4. **Fail closed** — TODO: the handling, or n/a: <why>.
5. **Identity scoping** — TODO: the handling, or n/a: <why>.
6. **State over time** — TODO: the handling, or n/a: <why>.
7. **Who wrote it** — TODO: the handling, or n/a: <why>.
