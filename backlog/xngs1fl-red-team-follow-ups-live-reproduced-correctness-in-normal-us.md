---
kind: story
size: 2
status: open
scope: ["we:src/wip/signed-out.ts"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use, theoretical-race] from plateauapp/plateau-app#320 (head ccf98b5db)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#320 (reviewed head `ccf98b5dba65a1e1a6ef253ffb731dd383e7a43b`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/wip/signed-out.ts:32` — (failing-input, degraded) Failed WIP heartbeat checks leave stale data labelled Live
   - Scenario: Open /wip, receive a snapshot, and leave its WebSocket open without further messages. Make the heartbeat fetches reject with TypeError('Failed to fetch'), as an unreadable sign-in redirect can do. After checks at 60 and 120 seconds, the display still shows a green 'Live · 2 min ago'. keepAsking discards every error except SignedOut, and ordinary polling skips open sockets. Failed checks should mark the displayed data old or the connection uncertain.
   - Class: live-reproduced (basis: An in-memory Node probe executed the head mountGlance, devSource, keepAsking and renderer with a simulated open socket and clock advanced two minutes. It observed two rejected requests and data-live="on" afterward. DOM morphing and diagnostics were stubbed.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:src/wip/signed-out.ts:37` — (edge-case, degraded) An unmounted heartbeat can still reload the next route
   - Scenario: Start a heartbeat, navigate away and call its cleanup, then let the outstanding fetch return 401. Cleanup leaves its signal active. devSource clears live storage and calls reload before keepAsking checks done, so the newly opened route is reloaded even though the originating page has stopped. Cleanup should cancel the outstanding request and prevent its navigation side effects.
   - Class: theoretical-race (basis: A controlled in-memory probe reproduced signal.aborted=false after cleanup, followed by one reload and cleared storage when the deferred response returned 401; the ended callback remained suppressed. User-visible occurrence requires navigation while a heartbeat refusal is in flight.)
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
