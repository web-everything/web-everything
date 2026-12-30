# Tabs: how to grade an implementation

Suite: `tabs.vectors.ts`, rules TB-1 to TB-13 of the Tabs page. A case asks only for what a reader or a page can
observe. It never asks for class names or a markup shape.

## Words

A **group** is one set of tabs with its list and its panels. A **tab** has a name (a short word that ties it to its
panel and that the page uses to choose it) and the words it shows. A panel is named after its tab. In a case, `tab:a`
is the tab named `a`, `panel:a` is its panel, `control:a` is the button or text field inside that panel, and
`list-field` is a text field that stands in the list and is no tab. Names are not repeated between groups.

## Steps

- `render`: build the group and wait until it is drawn. `tabs` lists the tabs in order, each with `name` and `words`.
  `off` makes a tab one that cannot be chosen: `disabled` is the platform's own disabled state, `aria-disabled` says
  the same to assistive technology only. `panel` is what the panel holds: `text` (the default, only text), `button`,
  `field` (a text field), or `false` for a tab with no panel. `group` lists the tabs of a second group inside that
  panel. `extraPanels` names panels that have no tab. `attributes` are the group's settings (`default`, `activation`,
  `orientation`). `label` is the name the page gives the list; `null` gives none. `dir` is `rtl` for a page that reads
  right to left; else the page reads left to right and is in `en`. `listField` puts a text field in the list. With
  `cancel`, the page cancels every `tab-change`. Set everything before the group is connected.
- `focus`: move the keyboard focus there.
- `key`: press that key where the focus is. `held` is a modifier held down with it. `' '` is the space bar.
- `activate`: press that tab with a pointer.
- `set`: the page chooses the tab of that name.
- `change`: the page changes those settings of the group; then wait until it is drawn.
- `move`: the page moves the group to another place on the page; then wait until it is drawn.
- `type`: the reader types that text in the field of that panel.
- `add`: the page adds that tab and its panel after the last one; then wait until it is drawn.
- `remove`: the page removes that tab and its panel; then wait until it is drawn.
- Where `render` has `width`, the group stands in a box that wide, in CSS pixels, on a page that is higher
  than the window can show at once. Add no other styles of your own. With `below`, the group stands just below what the
  window shows, and the page is at its top when the group is connected.
- `scroll-list`: scroll the list of tabs, and nothing else, to its `start`, its `middle` or its `end`, in reading
  direction.
- `scroll-page`: scroll the page down until the whole list is just above the window.

A step on a tab that the platform does not let be pressed or focused is still tried, and then does nothing.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built group, never
taken from `expect`. A list of tabs or panels is in the order in which they stand on the page, the outer group first.
Prove the driver first: for each key, one sample that breaks that key MUST fail.

| Key | The driver returns |
|---|---|
| `selected` | the names of the tabs that assistive technology is told are chosen |
| `shown` | the names of the panels that are seen |
| `events` | one `from>to` for each `tab-change` that reached the document, in order, from the start of the case |
| `atEvent` | what held while the first `tab-change` was being handled: `selected`, `shown`, and `trigger`, the name of the tab that the event gives as its trigger |
| `eventBubbles` | whether `tab-change` reaches a listener on the document |
| `eventCancelable` | whether `tab-change` says that it can be cancelled |
| `warned` | whether the developer was given a warning about this group |
| `listRole` | `tablist` when the list has that role, else `null` |
| `listName` | the accessible name of the list; `null`: none |
| `listVertical` | whether assistive technology is told that the list is vertical |
| `tabRoles` | the names of the tabs that have the role `tab` |
| `panelRoles` | the names of the panels that have the role `tabpanel`, the hidden ones too |
| `controls` | for each tab that has a panel, the name of the panel that it says it controls |
| `panelNames` | for each panel that has a tab, its accessible name |
| `marked` | whether the chosen tab is told apart from another by something besides colour, such as a line, a border, an icon, a weight or a size that one has and the other lacks |
| `focusSeen` | whether the focus, moved there by a key, is seen on the tab that has it |
| `tabStops` | what the Tab key stops on, in order, from just before the group to just after it |
| `focused` | what has the focus, written as in the steps; `null`: nothing in the group |
| `leftToPage` | for each `key` step in order, whether the group left the key's own action to the page |
| `typed` | the text in the field where the reader typed |
| `selectedEach` | what `selected` returns after each `remove` step, in order |
| `sideScroll` | whether the page needs sideways scrolling |
| `listScrolls` | whether the list of tabs can be scrolled sideways, by itself, to reach every tab |
| `tabRows` | how many rows the tabs stand in |
| `moreEach` | after each `scroll-list` step, in order, the sides on which a sighted reader sees that more tabs follow: `start`, `end`, both (in that order) or none |
| `chosenInView` | whether the whole chosen tab can be seen inside the list after the last step, without any further scrolling of the list |
| `focusedInView` | whether the whole tab that has the focus can be seen inside the list after the last step, without any further scrolling of the list |
| `pageMoved` | whether the page stands at another scroll place, down or sideways, than it did right before the last step; where that step is `render`, right before the group was connected |

`listScrolls`, `tabRows`, `moreEach`, `chosenInView`, `focusedInView`, `pageMoved` and `sideScroll` need a real browser.

`marked`, `focusSeen` and `shown` need a real browser or a screen. **Web only:** `listRole`, `tabRoles`, `panelRoles`,
`eventBubbles`. On another platform a driver maps `tab-change` to the event of its own part, and a
case with a key that it cannot read is reported as incomplete, with the name of each such key, and never as passed.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail every key of a line in the case of that line, and MUST
pass every case for which it has no line.
The case names are short for `tabs/group/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| takes a tab without a panel | `first-tab-without-a-panel` | `selected` `shown` |
| does not warn about a tab without a panel | `first-tab-without-a-panel` | `warned` |
| shows a panel that has no tab | `panel-without-a-tab` | `shown` `warned` |
| ignores default | `default-starts` | `selected` `shown` |
| ignores default | `tab-that-starts-comes-into-view` | `selected` |
| chooses nothing for an unknown default | `default-unknown-name` | `selected` `shown` |
| lets default name a tab that cannot be chosen | `default-names-a-disabled-tab` | `selected` `shown` |
| leaves the list without its role | `roles-and-names` | `listRole` |
| leaves the list without its name | `roles-and-names` | `listName` |
| gives the tabs no role | `roles-and-names` | `tabRoles` |
| gives the panels no role | `roles-and-names` | `panelRoles` |
| points every tab at the first panel | `roles-and-names` | `controls` |
| names the panels by their place | `roles-and-names` | `panelNames` |
| does not say that a list is vertical | `vertical-list-says-so` | `listVertical` |
| does not warn about a list with no name | `list-without-a-name` | `warned` |
| marks the chosen tab by colour only | `chosen-and-focus-are-seen` | `marked` |
| draws no focus mark | `chosen-and-focus-are-seen` | `focusSeen` |
| gives a panel with a button the focus too | `panel-with-a-button` | `tabStops` |
| leaves a text panel out of the Tab order | `panel-with-only-text` | `tabStops` |
| stops at the ends | `arrows-go-round` | `events` |
| does not take Home and End | `home-and-end` | `events` `selected` `focused` |
| does not take Home and End | `tab-with-the-focus-comes-into-view` | `focused` |
| moves on Up and Down in a horizontal list | `horizontal-list-leaves-up-and-down` | `leftToPage` |
| moves on Left and Right in a vertical list | `vertical-list-leaves-left-and-right` | `events` `leftToPage` |
| takes Right as the next tab in a page that reads right to left | `right-to-left` | `events` |
| takes a key with Alt | `key-with-a-modifier` | `selected` `leftToPage` |
| takes a key with Control | `key-with-a-modifier` | `selected` `leftToPage` |
| takes a key with Meta | `key-with-a-modifier` | `selected` `leftToPage` |
| takes the keys of a text field in the list | `key-in-a-text-field-in-the-list` | `focused` `leftToPage` |
| chooses on an arrow in manual | `manual-arrow-moves-the-focus-only` | `selected` `shown` `events` |
| does not choose with Space | `manual-enter-and-space-choose` | `selected` `shown` `events` |
| reads an unknown activation word as manual | `unknown-activation-is-automatic` | `selected` `shown` |
| goes back to the start when a setting changes | `setting-changed-or-group-moved` | `selected` `shown` |
| goes back to the start when the group is moved | `setting-changed-or-group-moved` | `selected` `shown` |
| lets the arrows stop on a disabled tab | `arrows-pass-over-a-disabled-tab` | `events` |
| lets a press choose a disabled tab | `disabled-tab-by-press-and-by-the-page` | `selected` `shown` `events` |
| lets the page choose a disabled tab | `disabled-tab-by-press-and-by-the-page` | `selected` `shown` |
| builds a panel anew on return | `typed-text-is-still-there` | `typed` |
| sends the event after the change | `event-comes-before-the-change` | `atEvent` |
| sends the tab that is left as the trigger | `event-comes-before-the-change` | `atEvent` |
| sends an event that does not bubble | `event-comes-before-the-change` | `eventBubbles` |
| says that the event cannot be cancelled | `event-comes-before-the-change` | `eventCancelable` |
| leaves the focus on the other tab after a cancel | `event-cancelled-in-automatic` | `focused` |
| takes the focus back after a cancel in manual | `event-cancelled-in-manual` | `focused` |
| sends an event for the chosen tab pressed again | `chosen-tab-pressed-again` | `events` |
| sends an event when the page chooses | `set-by-the-page` | `events` |
| chooses nothing for an unknown name from the page | `set-by-the-page` | `selected` `shown` |
| lets the outer group take the keys of the inner one | `group-in-a-panel` | `selected` `shown` `focused` `events` |
| does not know a tab added later | `tab-added-later` | `selected` `shown` `events` |
| takes the first tab when the chosen one is removed | `chosen-tab-removed` | `selectedEach` |
| loses the focus with the removed tab | `chosen-tab-removed` | `focused` |
| lets the page scroll sideways with a narrow list | `narrow-list-scrolls-inside-itself` | `sideScroll` |
| wraps a narrow list onto more rows | `narrow-list-scrolls-inside-itself` | `listScrolls` `tabRows` |
| shows no mark where more tabs follow | `narrow-list-shows-where-more-follows` | `moreEach` |
| marks more tabs on the far side only | `narrow-list-shows-where-more-follows` | `moreEach` |
| leaves a tab chosen by the page out of view | `tab-chosen-by-the-page-comes-into-view` | `chosenInView` |
| leaves the tab that starts out of view | `tab-that-starts-comes-into-view` | `chosenInView` |
| scrolls the page to show the tab that starts | `tab-that-starts-comes-into-view` | `pageMoved` |
| scrolls the page to show the tab chosen by the page | `tab-chosen-by-the-page-comes-into-view` | `pageMoved` |
| leaves the tab with the focus out of view | `tab-with-the-focus-comes-into-view` | `focusedInView` |
| leaves the focus on the other tab after a cancel | `event-cancelled-on-a-press` | `focused` |
| takes no notice of a cancel when a tab is pressed | `event-cancelled-on-a-press` | `selected` `shown` `focused` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input,
and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`tabsSuite` from `@webeverything/conformance-vectors`. Keys, focus and what is seen need a real browser; elsewhere
report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| TB-1 | `first-tab-without-a-panel` `panel-without-a-tab` | a group with no tab that can be chosen; what the warning says |
| TB-2 | `default-starts` `default-unknown-name` `default-names-a-disabled-tab` | |
| TB-3 | `roles-and-names` `vertical-list-says-so` `list-without-a-name` | a list named by another element of the page |
| TB-4 | `chosen-and-focus-are-seen` | how strong the mark is: a person looks |
| TB-5 | `panel-with-a-button` `panel-with-only-text` `arrows-go-round` `home-and-end` `horizontal-list-leaves-up-and-down` `vertical-list-leaves-left-and-right` `right-to-left` `key-with-a-modifier` `key-in-a-text-field-in-the-list` | going back with Shift and Tab |
| TB-6 | `manual-arrow-moves-the-focus-only` `manual-enter-and-space-choose` `unknown-activation-is-automatic` `setting-changed-or-group-moved` | how the new setting behaves after a change |
| TB-7 | `arrows-pass-over-a-disabled-tab` `disabled-tab-by-press-and-by-the-page` `default-names-a-disabled-tab` | Enter and Space on a tab that cannot be chosen; a tab that stops being choosable later |
| TB-8 | `typed-text-is-still-there` `panel-with-only-text` `panel-with-a-button` | scroll position and other state; content that arrives in a panel later |
| TB-9 | `event-comes-before-the-change` `event-cancelled-in-automatic` `event-cancelled-in-manual` `event-cancelled-on-a-press` `chosen-tab-pressed-again` | |
| TB-10 | `set-by-the-page` `disabled-tab-by-press-and-by-the-page` | |
| TB-11 | `group-in-a-panel` | a press on a tab of the inner group |
| TB-12 | `tab-added-later` `chosen-tab-removed` | whether a removal sends an event; the last tab removed |
| TB-13 | `narrow-list-scrolls-inside-itself` `narrow-list-shows-where-more-follows` `tab-chosen-by-the-page-comes-into-view` `tab-with-the-focus-comes-into-view` `tab-that-starts-comes-into-view` | a page that reads right to left; whether the page itself scrolls to a tab that the reader reaches by key, as browsers do; a box that changes its width later |

Also not graded: `sync`, `view:lazy`, `hidden-mode` and view transitions, which have no rule yet; the size of a tab
(PP-4) and its colours (PP-5).
