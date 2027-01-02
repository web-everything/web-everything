---
kind: story
size: 2
status: open
scope: ["we:blocks/renderers/jsx/render-strategy/crossStrategy.ts"]
dateOpened: "2027-01-02"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8375 (head 5840a222f)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8375 (reviewed head `5840a222f73a97b1fdb11bdd5790b10112d2e3a8`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:425` — (failing-input, degraded) A comparison inside a spread prevents conversion of a following named handler.
   - Scenario: Input: &lt;button {...(count &gt; 0 ? enabled : disabled)} onClick={go}/&gt;. The head returns this unchanged with a braces-not-read diagnostic. Before this change, onClick={go} became on:click="go($event)". The tag scanner treats the comparison's &gt; as the opening tag's end because it does not skip standalone spread braces; the new attribute traversal consequently misses the handler. Preserve the spread while converting the button's named handler.
   - Class: live-reproduced (basis: Node probes compared the head and pre-change implementations with TypeScript annotations erased in memory. Assertions confirmed that only the pre-change implementation converts this handler.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:426` — (edge-case, degraded) An escaped quote in preceding string markup makes a real button appear to be inside the string.
   - Scenario: Input: &lt;p&gt;{'&lt;b title="it\'s"/&gt;'}&lt;button title='x' onClick={go}/&gt;&lt;/p&gt;. The head leaves the button's onClick={go} unchanged; the previous implementation converted it to on:click="go($event)". Lift.places counts the escaped apostrophe inside the apparent b tag as a string delimiter, then misclassifies the actual button as string text. The new inText guard skips it. Preserve the JavaScript string and convert the real button's handler; the returned diagnostic mentions only the string expression, not the skipped handler.
   - Class: live-reproduced (basis: Reproduced against both implementations using in-memory TypeScript annotation erasure. Assertions confirmed that the head preserves the entire input while the pre-change implementation converts the actual button's handler.)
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
