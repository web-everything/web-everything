# Menu behind a button: how to grade an implementation

Suite: `menu.vectors.ts`, rules MN-1 to MN-10 of the Menu page. It grades a menu that its button opens. The menubar,
the context menu, submenus and checkable items have no numbered rule yet and are not graded. A case asks only for what a
reader or a page can observe. It never asks for class names or a markup shape.

## Words

The **control** is one menu with the **button** that opens it. Its **list** is what opens. The **entries** are what the
page puts in the list, each known by its `id`. An **item** is an entry that the reader can choose: a button or a link of
the page. **Told** means given to assistive technology.

Around the control the page has, in this order when moving with `Tab`: something before it (`before`), the control, and
something after it (`after`). Away from them stand a second control (`beside`) and a text field (`field`).

## Steps

- `render`: build one control and wait until it is drawn. `attributes` are its settings; a setting with no value of its
  own is `true`. `items` lists the entries in order, each with its `id` and, where it has them, its `words`. An entry is
  a button of the page unless `as` says otherwise: `link` (a link of the page), `separator`, or `other` (an element that
  is neither a button nor a link). Entries with the same `group` stand in one group of that name. `off` is `aria` for an
  item that the page marks as disabled and that can still take the focus, or `native` for a button that the platform
  itself has turned off. `takesFocus` means that the page, when this item is clicked, moves the focus to `field`. `wrapped` is how many
  elements of the page's own stand around the entry inside the control, as a framework puts them.
  `button` is what the page gives to be seen on the button instead of the words of `label`. `inside` is `dialog` when
  the control stands in something of the page that `Escape` closes. `at` is `edge` when the button stands in the bottom
  corner of the window, or `clipped` when it stands in a small box that cuts off what reaches outside it. `width` is
  `narrow` for a narrow window, and `text` is `large` when the reader's text is twice its usual size. At the start the
  focus is on `before`. Set everything before the control is connected.
- `tab`: the reader moves to the button with `Tab` from `before`.
- `press`: press with a pointer on `on`: the `button`, `beside`, or the item with that `id`. `held` is a modifier held
  down with it; on a link, `Control` stands for whatever the platform uses to open a link in a new tab.
- `key`: press that key where the focus is; `' '` is the space bar. `held` is a modifier held down with it; with
  `Enter` on a link, `Control` stands for the same as in `press`.
- `hold`: press that key where the focus is and keep it down until the platform has repeated it, then let go.
- `replace`: in one go, the page puts the entries `items` in place of all entries; then wait until it is drawn.
- `set`: the page sets the property `property` of the control to `to`.
- `change`: the page changes those settings of the control; `null` takes one away. Then wait until it is drawn.
- `add`: the page adds that entry after the last one; then wait until it is drawn.
- `remove`: the page removes the entry of that `id`; then wait until it is drawn.
- `reword`: the page gives the item of that `id` new `words`; then wait until it is drawn.
- `read`: note now, for `readings`, the keys named in `of`.

A step that the platform does not allow, such as pressing a disabled button, is still tried, and then does nothing. A
link that is followed is noted by the driver, which keeps the page as it is.

A step is over when the control has finished and every `toggle` event that the step caused has reached the page. Only
then comes the next step or reading: a platform may join two changes into one event while the first is not yet delivered.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built control, never
taken from `expect`. Lists of entries are their `id`, in the order in which they stand. Prove the driver first: for each
key, one sample that breaks that key MUST fail.

| Key | The driver returns |
|---|---|
| `buttonTold` | whether the control has a button that is told as a button |
| `opensMenu` | whether that button is told to open a menu |
| `expanded` | `true` when that button is told that its menu is open, `false` when it is told that it is closed; `null`: it is told neither |
| `buttonName` | the accessible name of the button; empty: none |
| `buttonShows` | the words that are seen on the button |
| `menuName` | the accessible name of the list; empty: none |
| `warned` | whether the developer was given a warning about this control |
| `shown` | whether the list is seen |
| `openProperty` | what the page reads as `open` |
| `openAttribute` | whether the control has the setting `open` |
| `focused` | what has the focus: the `id` of an entry, or `button`, `before`, `after`, `beside` or `field`; `null`: none of these |
| `items` | the entries that are told as a menu item; none while the list is not seen |
| `itemNames` | the accessible names of those items, in order |
| `separators` | how many separators are told in the list |
| `groups` | the accessible names of the groups told in the list, in order |
| `kept` | the entries of the sort `other` that are still in the control, unchanged |
| `disabledTold` | the items that are told as disabled |
| `disabledSeen` | the items that are seen as disabled |
| `clicks` | each click that the item's own click handler of the page got, in order, the same one listed again when it comes twice |
| `atClick` | for each of those clicks, in order, `shown` and `focused` as they were when the handler got it, before it did anything |
| `followed` | each link that was followed, in order: its `id`, with ` in a new tab` after it when it opened in one |
| `events` | each `toggle` event of the control that reached the page, in order from the start of the case: `open` when the list was open as the page got it, `closed` when it was not; each one listed, also when the same comes twice |
| `outerOpen` | whether the thing that the control stands in is still open |
| `keysLeft` | for each key pressed with a modifier, in order, whether the control left it to the browser: it neither cancelled it nor acted on it |
| `pageMoved` | whether anything of the page outside the control and its list changed place or size when the list opened |
| `inWindow` | whether the whole list lies inside the window |
| `reachable` | the items that the reader can bring fully into view, by looking or by scrolling the list |
| `parts` | which of the part names `button` and `list` the page can style the control's button and list by, from outside (on the web, `::part()`), in that order |
| `smallTargets` | of `button` and the items in the open list, those smaller than 24 by 24 CSS pixels (or the platform's own unit) that no exception of the rule allows |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

Inside `readings`: `expanded`, `shown`, `menuName`, `openProperty`, `openAttribute`, `focused`, `items`, `itemNames`,
`events` and `outerOpen`, as above.

`buttonShows`, `shown`, `disabledSeen`, `pageMoved`, `inWindow`, `reachable` and `smallTargets` need a real browser or a
screen. On a platform without a web page, a driver maps a button, a list and a link to what that platform has, and the
part names to that platform's own way of styling a part (PP-6). A case with a key that a driver cannot read is reported as
incomplete, with the name of each such key, and never as passed. Nothing that a rule forbids is left out of grading for
that reason.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line, and no others, in the case of
that line, and MUST pass every case for which it has no line.
The case names are short for `menu/button/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| does not tell the button as a button | `says-that-it-opens-a-menu` | `buttonTold` |
| does not tell the button as a button | `no-item-left` | `buttonTold` |
| does not tell that the button opens a menu | `says-that-it-opens-a-menu` | `opensMenu` |
| does not tell whether the menu is open | `says-that-it-opens-a-menu` | `expanded` `readings` |
| does not tell whether the menu is open | `a-press-opens-at-the-first` | `expanded` |
| does not tell whether the menu is open | `the-page-opens-it-by-property-and-the-focus-stays` | `expanded` |
| does not tell whether the menu is open | `the-page-opens-it-by-attribute-and-the-focus-stays` | `expanded` |
| does not tell whether the menu is open | `the-page-closes-it-by-property` | `expanded` `readings` |
| does not tell whether the menu is open | `the-page-closes-it-by-attribute` | `expanded` `readings` |
| does not tell whether the menu is open | `starts-open` | `expanded` |
| does not tell whether the menu is open | `a-press-chooses` | `expanded` |
| does not tell whether the menu is open | `escape-closes-the-menu-only` | `expanded` |
| does not tell whether the menu is open | `a-press-on-the-button-closes` | `expanded` |
| tells no state while the menu is closed | `says-that-it-opens-a-menu` | `expanded` `readings` |
| tells no state while the menu is closed | `the-page-closes-it-by-property` | `expanded` |
| tells no state while the menu is closed | `the-page-closes-it-by-attribute` | `expanded` |
| tells no state while the menu is closed | `a-press-chooses` | `expanded` |
| tells no state while the menu is closed | `escape-closes-the-menu-only` | `expanded` |
| tells no state while the menu is closed | `a-press-on-the-button-closes` | `expanded` |
| keeps saying open after it has closed | `says-that-it-opens-a-menu` | `expanded` |
| keeps saying open after it has closed | `the-page-closes-it-by-property` | `expanded` |
| keeps saying open after it has closed | `the-page-closes-it-by-attribute` | `expanded` |
| keeps saying open after it has closed | `a-press-chooses` | `expanded` |
| keeps saying open after it has closed | `escape-closes-the-menu-only` | `expanded` |
| keeps saying open after it has closed | `a-press-on-the-button-closes` | `expanded` |
| gives the button no name | `says-that-it-opens-a-menu` | `buttonName` |
| gives the button no name | `something-else-is-seen-on-the-button` | `buttonName` |
| names the button with what is seen on it | `something-else-is-seen-on-the-button` | `buttonName` |
| gives the menu no name | `says-that-it-opens-a-menu` | `readings` |
| gives the menu no name | `something-else-is-seen-on-the-button` | `menuName` |
| shows the label although the page gave what is seen | `something-else-is-seen-on-the-button` | `buttonShows` |
| does not warn about a missing label | `no-label-warns` | `warned` |
| warns although there is a label | `says-that-it-opens-a-menu` | `warned` |
| warns although there is a label | `the-pages-buttons-and-links-are-items` | `warned` |
| warns although there is a label | `a-separator-and-a-named-group` | `warned` |
| warns although there is a label | `items-at-any-depth` | `warned` |
| does not tell the items as menu items | `the-pages-buttons-and-links-are-items` | `items` `itemNames` |
| does not tell the items as menu items | `a-separator-and-a-named-group` | `items` |
| does not tell the items as menu items | `an-element-that-is-no-item` | `items` |
| does not tell the items as menu items | `items-at-any-depth` | `items` |
| does not tell the items as menu items | `menu-with-open-attribute-and-no-item` | `items` |
| does not tell the items as menu items | `menu-with-open-property-and-no-item` | `items` |
| does not tell the items as menu items | `the-focused-item-removed` | `items` |
| does not tell the items as menu items | `the-focused-last-item-removed` | `items` |
| does not tell the items as menu items | `an-item-added-while-open` | `readings` |
| does not tell the items as menu items | `all-items-replaced` | `items` |
| does not tell the items as menu items | `an-item-changed-while-open` | `readings` |
| does not tell the words of an item | `the-pages-buttons-and-links-are-items` | `itemNames` |
| does not tell the words of an item | `an-item-changed-while-open` | `readings` |
| tells a separator as an item | `a-separator-and-a-named-group` | `items` `separators` |
| lets a separator take the focus | `a-separator-and-a-named-group` | `readings` |
| does not tell the name of a group | `a-separator-and-a-named-group` | `groups` |
| takes an element that is no item for one | `an-element-that-is-no-item` | `items` `focused` |
| takes out an element that is no item | `an-element-that-is-no-item` | `kept` |
| does not warn about an element that is no item | `an-element-that-is-no-item` | `warned` |
| does not open on a press | `says-that-it-opens-a-menu` | `readings` |
| does not open on a press | `the-pages-buttons-and-links-are-items` | `items` `itemNames` |
| does not open on a press | `a-press-opens-at-the-first` | `shown` `expanded` `focused` `events` |
| does not open on a press | `open-follows-the-reader` | `readings` |
| does not open on a press | `a-press-chooses` | `readings` `clicks` `atClick` `events` |
| does not open on a press | `the-focus-that-the-page-moved-after-a-press` | `clicks` `focused` |
| does not open on a press | `a-link-in-a-new-tab` | `followed` `clicks` |
| does not open on a press | `a-press-on-the-button-closes` | `readings` `events` |
| does not open on a press | `closed-by-property-while-the-focus-is-in-the-list` | `readings` |
| does not open on a press | `closed-by-attribute-while-the-focus-is-in-the-list` | `readings` |
| does not open on a press | `near-the-edge-of-the-window` | `shown` `reachable` |
| does not open on a press | `inside-something-that-cuts-off` | `shown` `reachable` |
| does not open on a press | `narrow-with-large-text` | `shown` `reachable` |
| does not open on a press | `one-toggle-for-each-opening-and-closing` | `events` |
| does not open on a press | `the-part-names-for-styling` | `shown` |
| does not open on a press | `the-size-of-a-control` | `shown` |
| does not open on Enter | `enter-opens-at-the-first` | `shown` `focused` `events` |
| does not open on Enter | `enter-held-down-chooses-nothing` | `shown` `focused` `events` |
| does not open on Space | `space-opens-at-the-first` | `shown` `focused` `events` |
| does not open on Space | `space-held-down-chooses-nothing` | `shown` `focused` `events` |
| does not open on ArrowDown | `a-separator-and-a-named-group` | `items` `separators` `groups` `readings` |
| does not open on ArrowDown | `an-element-that-is-no-item` | `items` `focused` |
| does not open on ArrowDown | `items-at-any-depth` | `items` `readings` |
| does not open on ArrowDown | `arrow-down-opens-at-the-first` | `shown` `focused` |
| does not open on ArrowDown | `the-arrows-go-round` | `readings` |
| does not open on ArrowDown | `home-and-end` | `readings` |
| does not open on ArrowDown | `a-letter` | `focused` `shown` |
| does not open on ArrowDown | `a-letter-that-two-items-begin-with` | `readings` |
| does not open on ArrowDown | `keys-with-a-modifier-stay-the-browsers` | `focused` `shown` |
| does not open on ArrowDown | `enter-chooses` | `readings` `clicks` `atClick` `shown` `focused` `events` |
| does not open on ArrowDown | `space-chooses` | `readings` `clicks` `atClick` `shown` `focused` `events` |
| does not open on ArrowDown | `escape-closes-the-menu-only` | `readings` `events` |
| does not open on ArrowDown | `tab-closes-and-goes-on` | `readings` `events` |
| does not open on ArrowDown | `a-press-beside-closes` | `readings` `events` |
| does not open on ArrowDown | `an-aria-disabled-item-is-reached-and-does-nothing` | `readings` `disabledTold` `disabledSeen` `clicks` `shown` `focused` |
| does not open on ArrowDown | `a-natively-disabled-button-is-passed-over` | `readings` |
| does not open on ArrowDown | `the-focused-item-removed` | `readings` `items` `focused` `shown` |
| does not open on ArrowDown | `an-item-added-while-open` | `readings` `focused` |
| does not open on ArrowDown | `an-item-changed-while-open` | `readings` `focused` |
| does not open on ArrowDown | `no-item-left` | `readings` |
| does not open on ArrowDown | `all-items-replaced` | `readings` `items` `focused` `shown` |
| does not open on ArrowUp | `arrow-up-opens-at-the-last` | `shown` `focused` |
| does not open on ArrowUp | `the-focus-that-the-page-moved-after-a-key` | `clicks` `shown` `focused` |
| does not open on ArrowUp | `a-link-is-followed` | `followed` `clicks` `atClick` `shown` `focused` |
| does not open on ArrowUp | `space-on-a-link` | `followed` `clicks` `atClick` `shown` `focused` |
| does not open on ArrowUp | `an-aria-disabled-link-is-not-followed` | `readings` |
| does not open on ArrowUp | `the-focused-last-item-removed` | `readings` `items` `focused` `shown` |
| chooses the first item with the key that opens it | `enter-opens-at-the-first` | `shown` `focused` `clicks` `events` |
| chooses the first item with the key that opens it | `space-opens-at-the-first` | `shown` `focused` `clicks` `events` |
| chooses the first item with the key that opens it | `enter-held-down-chooses-nothing` | `shown` `focused` `clicks` `events` |
| chooses the first item with the key that opens it | `space-held-down-chooses-nothing` | `shown` `focused` `clicks` `events` |
| goes to the first item on ArrowUp | `arrow-up-opens-at-the-last` | `focused` |
| goes to the first item on ArrowUp | `the-focus-that-the-page-moved-after-a-key` | `clicks` `focused` |
| goes to the first item on ArrowUp | `a-link-is-followed` | `followed` `clicks` |
| goes to the first item on ArrowUp | `space-on-a-link` | `followed` `clicks` |
| goes to the first item on ArrowUp | `an-aria-disabled-link-is-not-followed` | `readings` `clicks` `shown` |
| goes to the first item on ArrowUp | `the-focused-last-item-removed` | `readings` `focused` |
| does not move the focus when the reader opens it | `a-separator-and-a-named-group` | `readings` |
| does not move the focus when the reader opens it | `an-element-that-is-no-item` | `focused` |
| does not move the focus when the reader opens it | `items-at-any-depth` | `readings` |
| does not move the focus when the reader opens it | `a-press-opens-at-the-first` | `focused` |
| does not move the focus when the reader opens it | `enter-opens-at-the-first` | `focused` |
| does not move the focus when the reader opens it | `space-opens-at-the-first` | `focused` |
| does not move the focus when the reader opens it | `arrow-down-opens-at-the-first` | `focused` |
| does not move the focus when the reader opens it | `arrow-up-opens-at-the-last` | `focused` |
| does not move the focus when the reader opens it | `enter-held-down-chooses-nothing` | `focused` |
| does not move the focus when the reader opens it | `space-held-down-chooses-nothing` | `focused` |
| does not move the focus when the reader opens it | `the-arrows-go-round` | `readings` |
| does not move the focus when the reader opens it | `home-and-end` | `readings` |
| does not move the focus when the reader opens it | `a-letter` | `focused` |
| does not move the focus when the reader opens it | `a-letter-that-two-items-begin-with` | `readings` |
| does not move the focus when the reader opens it | `keys-with-a-modifier-stay-the-browsers` | `focused` |
| does not move the focus when the reader opens it | `enter-chooses` | `readings` `clicks` `atClick` `shown` `events` |
| does not move the focus when the reader opens it | `space-chooses` | `readings` `clicks` `atClick` `shown` `events` |
| does not move the focus when the reader opens it | `the-focus-that-the-page-moved-after-a-key` | `clicks` `shown` `focused` |
| does not move the focus when the reader opens it | `a-link-is-followed` | `followed` `clicks` `atClick` `shown` |
| does not move the focus when the reader opens it | `space-on-a-link` | `followed` `clicks` `atClick` `shown` |
| does not move the focus when the reader opens it | `tab-closes-and-goes-on` | `shown` `events` |
| does not move the focus when the reader opens it | `a-press-on-the-button-closes` | `readings` |
| does not move the focus when the reader opens it | `closed-by-property-while-the-focus-is-in-the-list` | `readings` |
| does not move the focus when the reader opens it | `closed-by-attribute-while-the-focus-is-in-the-list` | `readings` |
| does not move the focus when the reader opens it | `an-aria-disabled-item-is-reached-and-does-nothing` | `readings` |
| does not move the focus when the reader opens it | `an-aria-disabled-link-is-not-followed` | `readings` |
| does not move the focus when the reader opens it | `a-natively-disabled-button-is-passed-over` | `readings` |
| does not move the focus when the reader opens it | `the-focused-item-removed` | `readings` `focused` |
| does not move the focus when the reader opens it | `the-focused-last-item-removed` | `readings` `focused` |
| does not move the focus when the reader opens it | `an-item-added-while-open` | `readings` `focused` |
| does not move the focus when the reader opens it | `an-item-changed-while-open` | `focused` |
| does not move the focus when the reader opens it | `no-item-left` | `readings` |
| does not move the focus when the reader opens it | `all-items-replaced` | `readings` `focused` |
| takes the focus when the page opens it | `the-page-opens-it-by-property-and-the-focus-stays` | `focused` |
| takes the focus when the page opens it | `the-page-opens-it-by-attribute-and-the-focus-stays` | `focused` |
| takes the focus when the page opens it | `the-page-closes-it-by-property` | `focused` |
| takes the focus when the page opens it | `the-page-closes-it-by-attribute` | `focused` |
| leaves the focus on the button when the page opens it | `the-page-opens-it-while-the-button-has-the-focus` | `focused` |
| does not open when the page sets the property | `the-page-opens-it-by-property-and-the-focus-stays` | `shown` `expanded` `openProperty` `openAttribute` `events` |
| does not open when the page sets the property | `the-page-opens-it-while-the-button-has-the-focus` | `shown` `focused` |
| does not open when the page sets the property | `the-page-closes-it-by-property` | `readings` `events` |
| does not open when the page sets the property | `menu-with-open-property-and-no-item` | `shown` `items` |
| does not close when the page sets the property | `the-page-closes-it-by-property` | `shown` `expanded` `openAttribute` `events` |
| does not close when the page sets the property | `closed-by-property-while-the-focus-is-in-the-list` | `shown` `focused` |
| does not follow the open attribute when it is set | `the-page-opens-it-by-attribute-and-the-focus-stays` | `shown` `expanded` `openProperty` `events` |
| does not follow the open attribute when it is set | `the-page-closes-it-by-attribute` | `readings` `events` |
| does not follow the open attribute when it is taken away | `the-page-closes-it-by-attribute` | `shown` `expanded` `openProperty` `events` |
| does not follow the open attribute when it is taken away | `closed-by-attribute-while-the-focus-is-in-the-list` | `shown` `focused` |
| starts closed although open is set | `starts-open` | `shown` `expanded` `openProperty` |
| starts closed although open is set | `menu-with-open-attribute-and-no-item` | `shown` `items` |
| does not set the open attribute | `the-page-opens-it-by-property-and-the-focus-stays` | `openAttribute` |
| does not set the open attribute | `open-follows-the-reader` | `readings` |
| keeps the open attribute after it has closed | `the-page-closes-it-by-property` | `openAttribute` |
| keeps the open attribute after it has closed | `open-follows-the-reader` | `readings` `openAttribute` |
| does not read as open in the property | `the-page-opens-it-by-property-and-the-focus-stays` | `openProperty` |
| does not read as open in the property | `the-page-opens-it-by-attribute-and-the-focus-stays` | `openProperty` |
| does not read as open in the property | `starts-open` | `openProperty` |
| does not read as open in the property | `open-follows-the-reader` | `readings` |
| stops at the ends | `a-separator-and-a-named-group` | `readings` |
| stops at the ends | `the-arrows-go-round` | `readings` |
| stops at the ends | `a-natively-disabled-button-is-passed-over` | `readings` |
| does not take the arrows | `a-separator-and-a-named-group` | `readings` |
| does not take the arrows | `an-element-that-is-no-item` | `focused` |
| does not take the arrows | `items-at-any-depth` | `readings` |
| does not take the arrows | `the-arrows-go-round` | `readings` |
| does not take the arrows | `enter-chooses` | `readings` `clicks` |
| does not take the arrows | `space-chooses` | `readings` `clicks` |
| does not take the arrows | `an-aria-disabled-item-is-reached-and-does-nothing` | `readings` `clicks` |
| does not take the arrows | `a-natively-disabled-button-is-passed-over` | `readings` |
| does not take the arrows | `the-focused-item-removed` | `readings` `focused` |
| does not take the arrows | `all-items-replaced` | `readings` `focused` |
| does not take Home and End | `home-and-end` | `readings` |
| does not take Home and End | `an-item-added-while-open` | `focused` |
| does not take letters | `a-letter` | `focused` |
| does not take letters | `a-letter-that-two-items-begin-with` | `readings` |
| does not take letters | `an-item-changed-while-open` | `focused` |
| goes to the first item that begins with the letter | `a-letter-that-two-items-begin-with` | `readings` |
| takes keys with a modifier | `keys-with-a-modifier-stay-the-browsers` | `keysLeft` |
| does not click a pressed item | `a-press-chooses` | `clicks` `atClick` |
| does not click a pressed item | `the-focus-that-the-page-moved-after-a-press` | `clicks` `focused` |
| does not click a pressed item | `a-link-in-a-new-tab` | `followed` `clicks` |
| does not click on Enter | `enter-chooses` | `clicks` `atClick` |
| does not click on Enter | `the-focus-that-the-page-moved-after-a-key` | `clicks` `focused` |
| does not click on Enter | `a-link-is-followed` | `followed` `clicks` `atClick` |
| does not click on Space | `space-chooses` | `clicks` `atClick` |
| does not click on Space | `space-on-a-link` | `followed` `clicks` `atClick` |
| does not click a link on Space | `space-on-a-link` | `followed` `clicks` `atClick` |
| clicks an item twice | `a-press-chooses` | `clicks` `atClick` |
| clicks an item twice | `enter-chooses` | `clicks` `atClick` |
| clicks an item twice | `space-chooses` | `clicks` `atClick` |
| clicks an item twice | `the-focus-that-the-page-moved-after-a-press` | `clicks` |
| clicks an item twice | `the-focus-that-the-page-moved-after-a-key` | `clicks` |
| clicks an item twice | `a-link-is-followed` | `clicks` `atClick` |
| clicks an item twice | `space-on-a-link` | `clicks` `atClick` |
| clicks an item twice | `a-link-in-a-new-tab` | `clicks` |
| stays open after a choice | `a-press-chooses` | `atClick` `shown` `expanded` `focused` `events` |
| stays open after a choice | `enter-chooses` | `atClick` `shown` `focused` `events` |
| stays open after a choice | `space-chooses` | `atClick` `shown` `focused` `events` |
| stays open after a choice | `the-focus-that-the-page-moved-after-a-press` | `shown` |
| stays open after a choice | `the-focus-that-the-page-moved-after-a-key` | `shown` |
| stays open after a choice | `a-link-is-followed` | `atClick` `shown` `focused` |
| stays open after a choice | `space-on-a-link` | `atClick` `shown` `focused` |
| does not give the focus back after a choice | `a-press-chooses` | `atClick` `focused` |
| does not give the focus back after a choice | `enter-chooses` | `atClick` `focused` |
| does not give the focus back after a choice | `space-chooses` | `atClick` `focused` |
| does not give the focus back after a choice | `a-link-is-followed` | `atClick` `focused` |
| does not give the focus back after a choice | `space-on-a-link` | `atClick` `focused` |
| takes the focus back although the page has moved it | `the-focus-that-the-page-moved-after-a-press` | `focused` |
| takes the focus back although the page has moved it | `the-focus-that-the-page-moved-after-a-key` | `focused` |
| does not follow a link | `a-link-is-followed` | `followed` |
| does not follow a link | `space-on-a-link` | `followed` |
| does not follow a link | `a-link-in-a-new-tab` | `followed` |
| follows every link in the same tab | `a-link-in-a-new-tab` | `followed` |
| does not close on Escape | `says-that-it-opens-a-menu` | `expanded` `shown` |
| does not close on Escape | `escape-closes-the-menu-only` | `shown` `expanded` `focused` `events` |
| lets Escape close what the menu stands in | `escape-closes-the-menu-only` | `outerOpen` |
| does not give the focus back on Escape | `escape-closes-the-menu-only` | `focused` |
| does not close on Tab | `tab-closes-and-goes-on` | `shown` `events` |
| goes to the start of the page on Tab | `tab-closes-and-goes-on` | `focused` |
| does not close on a press beside it | `open-follows-the-reader` | `readings` `openAttribute` |
| does not close on a press beside it | `a-press-beside-closes` | `shown` `events` |
| does not close on a press beside it | `one-toggle-for-each-opening-and-closing` | `events` |
| takes the focus back on a press beside it | `a-press-beside-closes` | `focused` |
| lets a disabled item be chosen | `an-aria-disabled-item-is-reached-and-does-nothing` | `disabledTold` `disabledSeen` `clicks` `shown` `focused` |
| lets a disabled item be chosen | `an-aria-disabled-link-is-not-followed` | `followed` `clicks` `shown` |
| passes over an item with aria-disabled | `an-aria-disabled-item-is-reached-and-does-nothing` | `readings` `clicks` |
| passes over an item with aria-disabled | `an-aria-disabled-link-is-not-followed` | `readings` `clicks` `shown` |
| does not tell that an item is disabled | `an-aria-disabled-item-is-reached-and-does-nothing` | `disabledTold` |
| does not tell that an item is disabled | `a-natively-disabled-button-is-passed-over` | `disabledTold` |
| shows a disabled item like any other | `an-aria-disabled-item-is-reached-and-does-nothing` | `disabledSeen` |
| shows a disabled item like any other | `a-natively-disabled-button-is-passed-over` | `disabledSeen` |
| stops on a natively disabled button | `a-natively-disabled-button-is-passed-over` | `readings` |
| draws the list inside the page | `near-the-edge-of-the-window` | `pageMoved` |
| draws the list inside the page | `inside-something-that-cuts-off` | `pageMoved` |
| lets the list leave the window | `near-the-edge-of-the-window` | `inWindow` `reachable` |
| lets the list leave the window | `narrow-with-large-text` | `inWindow` |
| lets the list be cut off | `inside-something-that-cuts-off` | `reachable` |
| does not let a long list be scrolled | `near-the-edge-of-the-window` | `reachable` |
| does not let a long list be scrolled | `inside-something-that-cuts-off` | `reachable` |
| does not let a long list be scrolled | `narrow-with-large-text` | `reachable` |
| does not take up an added item | `menu-with-open-attribute-and-no-item` | `shown` `items` |
| does not take up an added item | `menu-with-open-property-and-no-item` | `shown` `items` |
| does not take up an added item | `an-item-added-while-open` | `readings` `focused` |
| does not take up changed words | `an-item-changed-while-open` | `readings` `focused` |
| loses the focus when its item is removed | `the-focused-item-removed` | `focused` |
| loses the focus when its item is removed | `the-focused-last-item-removed` | `focused` |
| loses the focus when its item is removed | `no-item-left` | `readings` |
| loses the focus when its item is removed | `all-items-replaced` | `focused` |
| goes to the first item when the focused one is removed | `the-focused-item-removed` | `focused` |
| goes to the first item when the focused one is removed | `the-focused-last-item-removed` | `focused` |
| takes the button away when no item is left | `no-item-left` | `buttonTold` |
| shows an empty list | `menu-with-open-attribute-and-no-item` | `readings` |
| shows an empty list | `menu-with-open-property-and-no-item` | `readings` |
| shows an empty list | `no-item-left` | `readings` |
| sends no toggle event | `a-press-opens-at-the-first` | `events` |
| sends no toggle event | `enter-opens-at-the-first` | `events` |
| sends no toggle event | `space-opens-at-the-first` | `events` |
| sends no toggle event | `enter-held-down-chooses-nothing` | `events` |
| sends no toggle event | `space-held-down-chooses-nothing` | `events` |
| sends no toggle event | `the-page-opens-it-by-property-and-the-focus-stays` | `events` |
| sends no toggle event | `the-page-opens-it-by-attribute-and-the-focus-stays` | `events` |
| sends no toggle event | `the-page-closes-it-by-property` | `events` |
| sends no toggle event | `the-page-closes-it-by-attribute` | `events` |
| sends no toggle event | `a-press-chooses` | `events` |
| sends no toggle event | `enter-chooses` | `events` |
| sends no toggle event | `space-chooses` | `events` |
| sends no toggle event | `escape-closes-the-menu-only` | `events` |
| sends no toggle event | `tab-closes-and-goes-on` | `events` |
| sends no toggle event | `a-press-beside-closes` | `events` |
| sends no toggle event | `a-press-on-the-button-closes` | `events` |
| sends no toggle event | `one-toggle-for-each-opening-and-closing` | `readings` `events` |
| sends toggle before it has opened or closed | `a-press-opens-at-the-first` | `events` |
| sends toggle before it has opened or closed | `enter-opens-at-the-first` | `events` |
| sends toggle before it has opened or closed | `space-opens-at-the-first` | `events` |
| sends toggle before it has opened or closed | `enter-held-down-chooses-nothing` | `events` |
| sends toggle before it has opened or closed | `space-held-down-chooses-nothing` | `events` |
| sends toggle before it has opened or closed | `the-page-opens-it-by-property-and-the-focus-stays` | `events` |
| sends toggle before it has opened or closed | `the-page-opens-it-by-attribute-and-the-focus-stays` | `events` |
| sends toggle before it has opened or closed | `the-page-closes-it-by-property` | `events` |
| sends toggle before it has opened or closed | `the-page-closes-it-by-attribute` | `events` |
| sends toggle before it has opened or closed | `a-press-chooses` | `events` |
| sends toggle before it has opened or closed | `enter-chooses` | `events` |
| sends toggle before it has opened or closed | `space-chooses` | `events` |
| sends toggle before it has opened or closed | `escape-closes-the-menu-only` | `events` |
| sends toggle before it has opened or closed | `tab-closes-and-goes-on` | `events` |
| sends toggle before it has opened or closed | `a-press-beside-closes` | `events` |
| sends toggle before it has opened or closed | `a-press-on-the-button-closes` | `events` |
| sends toggle before it has opened or closed | `one-toggle-for-each-opening-and-closing` | `readings` `events` |
| sends toggle twice | `a-press-opens-at-the-first` | `events` |
| sends toggle twice | `enter-opens-at-the-first` | `events` |
| sends toggle twice | `space-opens-at-the-first` | `events` |
| sends toggle twice | `enter-held-down-chooses-nothing` | `events` |
| sends toggle twice | `space-held-down-chooses-nothing` | `events` |
| sends toggle twice | `the-page-opens-it-by-property-and-the-focus-stays` | `events` |
| sends toggle twice | `the-page-opens-it-by-attribute-and-the-focus-stays` | `events` |
| sends toggle twice | `the-page-closes-it-by-property` | `events` |
| sends toggle twice | `the-page-closes-it-by-attribute` | `events` |
| sends toggle twice | `a-press-chooses` | `events` |
| sends toggle twice | `enter-chooses` | `events` |
| sends toggle twice | `space-chooses` | `events` |
| sends toggle twice | `escape-closes-the-menu-only` | `events` |
| sends toggle twice | `tab-closes-and-goes-on` | `events` |
| sends toggle twice | `a-press-beside-closes` | `events` |
| sends toggle twice | `a-press-on-the-button-closes` | `events` |
| sends toggle twice | `one-toggle-for-each-opening-and-closing` | `readings` `events` |
| sends toggle when nothing changes | `one-toggle-for-each-opening-and-closing` | `readings` `events` |
| draws what is pressed smaller than a control | `the-size-of-a-control` | `smallTargets` |
| takes only items that stand directly in the control | `items-at-any-depth` | `items` `readings` |
| chooses with a key held down from opening | `enter-held-down-chooses-nothing` | `shown` `focused` `clicks` `events` |
| chooses with a key held down from opening | `space-held-down-chooses-nothing` | `shown` `focused` `clicks` `events` |
| clicks before the menu has closed | `a-press-chooses` | `atClick` |
| clicks before the menu has closed | `enter-chooses` | `atClick` |
| clicks before the menu has closed | `space-chooses` | `atClick` |
| clicks before the menu has closed | `a-link-is-followed` | `atClick` |
| clicks before the menu has closed | `space-on-a-link` | `atClick` |
| clicks before the focus is back on the button | `a-press-chooses` | `atClick` |
| clicks before the focus is back on the button | `enter-chooses` | `atClick` |
| clicks before the focus is back on the button | `space-chooses` | `atClick` |
| clicks before the focus is back on the button | `a-link-is-followed` | `atClick` |
| clicks before the focus is back on the button | `space-on-a-link` | `atClick` |
| does not close on a press on the button | `a-press-on-the-button-closes` | `shown` `expanded` `events` |
| loses the focus on a press on the button that closes it | `a-press-on-the-button-closes` | `focused` |
| leaves the focus in the list when the page closes it | `closed-by-property-while-the-focus-is-in-the-list` | `focused` |
| leaves the focus in the list when the page closes it | `closed-by-attribute-while-the-focus-is-in-the-list` | `focused` |
| takes the focus to the button when the page closes it from elsewhere | `the-page-closes-it-by-property` | `focused` |
| takes the focus to the button when the page closes it from elsewhere | `the-page-closes-it-by-attribute` | `focused` |
| goes to the first item when all items are replaced | `all-items-replaced` | `focused` |
| does not take up items that replace all of them | `all-items-replaced` | `items` `focused` |
| does not open when the first item comes | `menu-with-open-attribute-and-no-item` | `shown` `items` |
| does not open when the first item comes | `menu-with-open-property-and-no-item` | `shown` `items` |
| gives the button no part name | `the-part-names-for-styling` | `parts` |
| gives the list no part name | `the-part-names-for-styling` | `parts` |
| does not tell whether the menu is open | `a-press-on-a-natively-disabled-button` | `expanded` |
| does not open on a press | `a-press-on-a-natively-disabled-button` | `readings` `shown` `expanded` `events` |
| does not open on ArrowUp | `a-disabled-link-and-the-space-bar` | `readings` `focused` |
| does not open on ArrowUp | `a-disabled-link-pressed-with-control` | `readings` `shown` `focused` `events` |
| does not open on ArrowUp | `a-disabled-link-and-enter-with-control` | `readings` `shown` `focused` `events` |
| goes to the first item on ArrowUp | `a-disabled-link-and-the-space-bar` | `readings` `clicks` `shown` `focused` `events` |
| goes to the first item on ArrowUp | `a-disabled-link-pressed-with-control` | `readings` |
| goes to the first item on ArrowUp | `a-disabled-link-and-enter-with-control` | `readings` `focused` |
| does not move the focus when the reader opens it | `a-disabled-link-and-the-space-bar` | `readings` `focused` |
| does not move the focus when the reader opens it | `a-disabled-link-pressed-with-control` | `readings` |
| does not move the focus when the reader opens it | `a-disabled-link-and-enter-with-control` | `readings` `focused` |
| lets a disabled item be chosen | `a-disabled-link-and-the-space-bar` | `followed` `clicks` `shown` `focused` `events` |
| lets a disabled item be chosen | `a-disabled-link-pressed-with-control` | `followed` `clicks` `shown` `focused` `events` |
| lets a disabled item be chosen | `a-disabled-link-and-enter-with-control` | `followed` `clicks` |
| passes over an item with aria-disabled | `a-disabled-link-and-the-space-bar` | `readings` `clicks` `shown` `focused` `events` |
| passes over an item with aria-disabled | `a-disabled-link-pressed-with-control` | `readings` |
| passes over an item with aria-disabled | `a-disabled-link-and-enter-with-control` | `readings` `focused` |
| sends no toggle event | `a-disabled-link-and-the-space-bar` | `events` |
| sends no toggle event | `a-disabled-link-pressed-with-control` | `events` |
| sends no toggle event | `a-disabled-link-and-enter-with-control` | `events` |
| sends no toggle event | `a-press-on-a-natively-disabled-button` | `events` |
| sends toggle before it has opened or closed | `a-disabled-link-and-the-space-bar` | `events` |
| sends toggle before it has opened or closed | `a-disabled-link-pressed-with-control` | `events` |
| sends toggle before it has opened or closed | `a-disabled-link-and-enter-with-control` | `events` |
| sends toggle before it has opened or closed | `a-press-on-a-natively-disabled-button` | `events` |
| sends toggle twice | `a-disabled-link-and-the-space-bar` | `events` |
| sends toggle twice | `a-disabled-link-pressed-with-control` | `events` |
| sends toggle twice | `a-disabled-link-and-enter-with-control` | `events` |
| sends toggle twice | `a-press-on-a-natively-disabled-button` | `events` |
| lets a disabled link be chosen with the space bar | `a-disabled-link-and-the-space-bar` | `followed` `clicks` `shown` `focused` `events` |
| lets a disabled link be opened by a press with Control | `a-disabled-link-pressed-with-control` | `followed` `clicks` `shown` `focused` `events` |
| lets a disabled link be opened by Enter with Control | `a-disabled-link-and-enter-with-control` | `followed` `clicks` |
| sends a click to a natively disabled button | `a-press-on-a-natively-disabled-button` | `clicks` |
| closes on a press on a natively disabled button | `a-press-on-a-natively-disabled-button` | `shown` `expanded` `events` |
| does not open on a press | `a-press-on-a-link` | `readings` `followed` `clicks` `atClick` |
| does not click a pressed item | `a-press-on-a-link` | `followed` `clicks` `atClick` |
| clicks an item twice | `a-press-on-a-link` | `clicks` `atClick` |
| stays open after a choice | `a-press-on-a-link` | `atClick` `shown` `focused` |
| does not give the focus back after a choice | `a-press-on-a-link` | `atClick` `focused` |
| does not follow a link | `a-press-on-a-link` | `followed` |
| clicks before the menu has closed | `a-press-on-a-link` | `atClick` |
| clicks before the focus is back on the button | `a-press-on-a-link` | `atClick` |
| goes to the last item on every ArrowUp | `the-arrows-go-round` | `readings` |
| leaves a press on a link to the browser | `a-press-on-a-link` | `atClick` `shown` `focused` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input,
and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`menuSuite` from `@webeverything/conformance-vectors`. Presses, keys, focus, placement and what is seen need a real
browser; elsewhere report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| MN-1 | `says-that-it-opens-a-menu` `no-label-warns` `something-else-is-seen-on-the-button` | that the button is the platform's own element; what the warning says (a second press on the button is graded under MN-6, `a-press-on-the-button-closes`) |
| MN-2 | `the-pages-buttons-and-links-are-items` `a-separator-and-a-named-group` `an-element-that-is-no-item` `items-at-any-depth` | what the warning says; a group without a name |
| MN-3 | `a-press-opens-at-the-first` `enter-opens-at-the-first` `space-opens-at-the-first` `arrow-down-opens-at-the-first` `arrow-up-opens-at-the-last` `the-page-opens-it-by-property-and-the-focus-stays` `the-page-opens-it-by-attribute-and-the-focus-stays` `the-page-opens-it-while-the-button-has-the-focus` `the-page-closes-it-by-property` `the-page-closes-it-by-attribute` `starts-open` `open-follows-the-reader` `enter-held-down-chooses-nothing` `space-held-down-chooses-nothing` | whether a control that starts open sends `toggle` |
| MN-4 | `the-arrows-go-round` `home-and-end` `a-letter` `a-letter-that-two-items-begin-with` `keys-with-a-modifier-stay-the-browsers` | several letters typed quickly; letters with accents; `Shift` |
| MN-5 | `a-press-chooses` `enter-chooses` `space-chooses` `the-focus-that-the-page-moved-after-a-press` `the-focus-that-the-page-moved-after-a-key` `a-link-is-followed` `space-on-a-link` `a-press-on-a-link` `a-link-in-a-new-tab` | what a press with `Control` on a link does to the list and the focus; the middle button of a pointer; a dialog that the item opens later |
| MN-6 | `escape-closes-the-menu-only` `tab-closes-and-goes-on` `a-press-beside-closes` `a-press-on-the-button-closes` `closed-by-property-while-the-focus-is-in-the-list` `closed-by-attribute-while-the-focus-is-in-the-list` | `Shift` with `Tab`; a second `Escape` |
| MN-7 | `an-aria-disabled-item-is-reached-and-does-nothing` `an-aria-disabled-link-is-not-followed` `a-natively-disabled-button-is-passed-over` `a-disabled-link-and-the-space-bar` `a-disabled-link-pressed-with-control` `a-disabled-link-and-enter-with-control` `a-press-on-a-natively-disabled-button` | a listener around the menu that hears the click before the control; letters and `Home` and `End` with disabled items; that it is the platform itself that tells a natively disabled button as disabled; where the focus is after a press on one |
| MN-8 | `near-the-edge-of-the-window` `inside-something-that-cuts-off` `narrow-with-large-text` | which side the list turns to; the window resized or scrolled while open |
| MN-9 | `the-focused-item-removed` `the-focused-last-item-removed` `an-item-added-while-open` `an-item-changed-while-open` `no-item-left` `all-items-replaced` `menu-with-open-attribute-and-no-item` `menu-with-open-property-and-no-item` | what the button says while there are no items; `toggle` while a menu with `open` has no item; fewer new items than the place; several items removed at once; an item turned off while it has the focus |
| MN-10 | `the-part-names-for-styling` `the-size-of-a-control` | that nothing is hidden by the page (PP-3), and colours and dark pages (PP-5): both are asked of the page that styles the part, and need the page's theme |
| the `toggle` event | `one-toggle-for-each-opening-and-closing` | that the event is of the platform's own kind; two changes before the first event is sent |
