---
kind: story
size: 2
status: open
scope: ["we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8136 (head 95f8a988a)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8136 (reviewed head `95f8a988ab5100204c0697de6e865dd6deb705f3`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs:11` — (edge-case, degraded) Back between entries sharing a URL requires a second confirmation
   - Scenario: On a guarded /app/leave page, create two same-URL history entries using history.pushState(), invoke Back, and approve the leave dialog. The approval records 'push URL', but the replay uses history:'auto', which produces a replace navigation to the current URL. Its 'replace URL' signature fails the new comparison and opens another dialog. One approval should permit this replay.
   - Class: correctness-in-normal-use (basis: A read-only probe of the actual askBeforeLeaving module supplied the same-URL replace replay and observed false after approval and two dialogs; a second approval passed. The browser's same-URL auto-to-replace behavior is documented in the [Navigation API explainer] (https://github.com/WICG/navigation-api/blob/main/README.md). This was a controlled module probe, not a browser reproduction.)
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
