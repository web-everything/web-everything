---
kind: story
size: 2
status: open
scope: ["we:blocks/renderers/jsx/render-strategy/crossStrategy.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8346 (head 19291130d)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8346 (reviewed head `19291130df98882df881c142b9eefd04ca09e559`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:463` — (failing-input, degraded) Ordinary apostrophes in JSX text prevent previously supported maps from lowering.
   - Scenario: Input: {users.map(user =&gt; &lt;li&gt;don't&lt;/li&gt;)}. lower returns the source unchanged with expression-with-markup. The new afterBraces lookup treats the apostrophe in JSX text as a JavaScript string opener and fails to locate the closing brace. Expected: &lt;template is="for-each" items="users" item="user"&gt;&lt;li&gt;don't&lt;/li&gt;&lt;/template&gt;, which the pre-change converter produces without diagnostics.
   - Class: live-reproduced (basis: Observed using read-only, in-memory type erasure of the checked-out converter; compared against the pre-change source reconstructed from the supplied diff.)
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
