---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/stand-down-answer-core.mjs"]
dateOpened: "2026-12-02"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7768 (head 4c7063779)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7768 (reviewed head `4c70637795e3e2252198d3475a510af3de7cecf3`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/stand-down-answer-core.mjs:319` — (edge-case, degraded) Orphaned retry evidence is treated as proof that no red-team pass exists
   - Scenario: For PR 42 at head aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa, let retry admission create web-everything%we:2Fweb-everything-42-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.json.retry-1 and fail before persisting its status JSON. With another head's JSON in the directory, the new reader returns null without reading status; the pending gate then returns blocks:false. An otherwise eligible no-code answer can therefore proceed and be consumed despite incomplete retry evidence. It should remain held for inspection, matching readRedTeamStatus, which throws 'red-team retry marker has no status' for this state
   - Class: live-reproduced (basis: A read-only Node probe executed the actual new reader and pending gate with injected directory-listing and status-read ports: status was null, status-read calls were zero, and blocks was false. The existing writer explicitly preserves retry markers after persistence failure, and its existing regression test covers this orphaned-marker state.)
   - Also class: correctness-in-normal-use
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
