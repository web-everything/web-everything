---
kind: story
size: 2
status: open
scope: ["we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8136 (head 27ab68173)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8136 (reviewed head `27ab681736d9a7118dcb139033d9be774a9a3e0e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_includes/block-descriptions/router-example/ask-before-leaving.mjs:17` — (edge-case, degraded) An explicit push to the current URL asks for consent twice
   - Scenario: On /app/full with askBeforeLeaving installed as its leave guard, call navigation.navigate(location.href, { history: 'push' }) and approve the dialog. The helper records consent for 'push', but replays using history: 'auto'. Because the destination equals the current URL, that replay becomes 'replace'; the new step comparison rejects the approval and opens another dialog. Expected: one approval resumes the requested push without asking again.
   - Class: correctness-in-normal-use (basis: A dependency-free Node probe exercised the actual helper with a Navigation API mock: after one approval, the replay returned false and the dialog count became two. The mocked conversion from auto to replace for an identical URL follows the [HTML navigation algorithm] (https://html.spec.whatwg.org/multipage/browsing-the-web.html#navigate). Browser verification was unavailable because Playwright is not installed. This requires a valid explicit push, without concurrency or attacker involvement.)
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
