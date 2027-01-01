---
kind: story
size: 2
status: open
scope: ["we:blocks/renderers/jsx/render-strategy/crossStrategy.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8346 (head 5ad275775)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8346 (reviewed head `5ad2757754eb1c203b8c206130947a322a6e522f`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:478` — (failing-input, degraded) Key extraction silently removes literal text from a quoted attribute.
   - Scenario: Input: {xs.map($x =&gt; &lt;li title="row key={$x.id}"&gt;x&lt;/li&gt;)}. lower returns &lt;template is="for-each" items="xs" item="$x" key="id"&gt;&lt;li title="row"&gt;x&lt;/li&gt;&lt;/template&gt;, with lossy=false and no diagnostics. The regex mistakes text inside title for an actual key attribute. Preserve the complete title and omit the invented template key. The pre-change converter preserves this input's title.
   - Class: live-reproduced (basis: A read-only Node probe, with TypeScript annotations erased in memory, asserted the exact outputs against both the current converter and the pre-change blob.)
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
