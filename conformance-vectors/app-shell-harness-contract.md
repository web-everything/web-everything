# Page frame (app shell): how to grade an implementation

Suite: `app-shell.vectors.ts`, rules AS-1 to AS-7 of the App Shell page, with the rules that they take over: DW-4 of the
Drawer page, RV-6 (links) and RV-10 (text is text) of the Record Table page, and PP-3 to PP-5 of the Badge page. A case
asks only for what a reader, a developer or a page can observe. It never asks for class names or a markup shape.

## Words

The **part** is one page frame. The page gives it elements, each known by a name, and says in which **slot** each
stands: `brand`, `controls`, `nav`, `footer`, or the content (no slot). A **region** is one of the three places the part
draws: the page's header (told as a banner), its content region (main) and its footer (contentinfo). **The
navigation** is what the page gave in `nav`. **Wide** and **narrow** are the two forms. The **button** is the control in
the header that opens the drawer; the **drawer** is what then holds the navigation. The **skip link** is the part's link
"Skip to content". The **part's own words** are "Skip to content" and "Menu". **Seen** means drawn where a reader can
see it. **Told** means given to assistive technology.

The page stands at `https://site.example/app/page`.

## What the page holds

The elements a case can name. The driver builds them as the names say and can find each one again.

- `brand`: a link home with words.
- `controls`: the page's own control in the header.
- `nav`: one navigation landmark of the page named `Main`, holding, in this order: `nav-head`, the head of a section
  that starts closed and holds no other listed thing; `nav-link`, a link to a place in this page; and `nav-field`, a text
  field. After them stand more entries, words only, that together are higher than the window, so that the navigation can
  be scrolled by itself. Nothing in `nav` but these three can take the focus; the open section of `nav-head` shows words
  only. The section stays as it is until `nav-head` is pressed. `nav-link`, `nav-field` and `nav-head` can be reached
  also while the section is closed.
- `content`: a button in the content; `to-part`: a link in the content to a heading far down, with more than the
  height of the window of content after that heading; `upper`: a button near the top of the content. The content is much
  higher than the window.
- `footer`: a link at the end.

## Steps

After every step, and after `render`, the driver waits until the part is drawn and the page's turn has ended.

- `render`: build the page and wait until it is drawn. `attributes` are the settings of the part (`narrow-below`,
  `nav-place`, `nav-label`, `scroll-header`); `slots` lists which of `brand`, `controls`, `nav`, `content` and `footer`
  the page gives. `config` is the property of that name, set before the part is connected, holding a brand with `title`
  and `href`, the header control `c-control`, a navigation `c-nav` (a landmark named `Main`), a content `c-main` and a footer `c-footer`; the brand
  link is `c-brand`. With `config.slotMain` the config asks for the page's own content to be drawn in place of
  `c-main`. `lang` is the page's language (without it `en`). `width` and `height` are the window in CSS pixels (without
  them 1200 and 900). `controls: "many"` puts into `controls` so many controls that the header is taller than a quarter
  of a window 320 by 256, and lower than a quarter of a window 1200 by 900; without it the header is lower than a
  quarter of both. `words: "long"` puts a word with no place to break, much longer than 400 pixels, into `brand` and into
  `nav-link`. `theme: true`: the page's theme sets every colour name that the parts share (PP-5) to a colour that nothing
  else on the page has. `scrollPadding` is a `scroll-padding-top` that the page itself set on its root before. `partLater:
  true`: the page holds the elements without the part until `add-part`. `script: "not run"`: the page as it stands
  without any script. At the start the focus is at the start of the page: `start`.
- `resize`: the window takes this `width` (and `height`).
- `change`: the page changes those settings; `true` sets a setting with no value of its own, `null` takes it away.
- `tab`: press `Tab` once.
- `tabThrough`: the reader puts the focus at the start of the page and presses `Tab` until it is after the page.
- `focusOn`: the reader moves the focus to `on` without pressing it; the page scrolls as the platform does to show it.
  `on` is an element of the page, `menu` (the button) or, in the open drawer, `close`.
- `key`: press that key once where the focus is.
- `press`: press with a pointer on `on`: an element of the page, `menu` (the button) or `close` (the drawer's control
  named Close). A thing that is not seen is still tried, and then nothing happens.
- `type`: the reader types `words` into the field `on`.
- `scrollNav`: the reader scrolls the navigation just so far that `nav-head`, with what its open section shows, is out
  of sight: `nav-link` is then the first entry that is wholly in sight, and `nav-field` is wholly in sight after it.
- `scrollPage`: the reader scrolls the page to its end.
- `mark`: the driver keeps hold of the page's elements, and begins to count `switches`.
- `add`: the page puts into the page what `item` names: `controls`: more controls into `controls`, as
  `controls: "many"` does; `footer` or `nav`: that element, which the page did not give at the start.
- `setConfig`: the page sets the property `config` again, with this `config`.
- `scrollNavToEnd`: the reader scrolls the navigation to its end, where nothing that can take the focus is in sight.
  A driver builds it with `navEnd: "words"` in `render`: after the listed entries of `nav` stands running text higher
  than the window.
- `remove`: the page takes the element `item` out of the page (`controls`: the added controls only).
- `add-part`, `remove-part`: the page connects the part, or takes it out of the page.
- `read`: note now, for `readings`, the keys named in `of`.

A step that the platform does not allow is still tried, and then does nothing. A link that is followed is noted by the
driver, which keeps the page as it is; a link to a place in the same page is let through, so that the platform itself
brings that place into sight.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built page, never
taken from `expect`. Where a part says something about itself (a property, a state), the driver also reads what is drawn
and what assistive technology is given; where they differ, it returns what is drawn or told as the row says. Prove the
driver first: for each key, one sample that breaks that key MUST fail. Lists of elements are their names.

A reading leaves no trace. Where a driver scrolls to read a key (`headerStays`, `navStays`, `navScrolls`, `pageScrolls`,
`sideways`, `cutOff`, or any other), it first notes the scroll place of the page, of the navigation and of the drawer,
and puts each of them back before it reads another key or takes the next step, without moving the focus. So a step
after a `read` finds the page as it stood before that reading.

| Key | The driver returns |
|---|---|
| `regions` | of `banner`, `main` and `contentinfo`, those that assistive technology is told of, in the order drawn |
| `holds` | `header`, `main` and `footer`: of `brand`, `controls`, `content`, `footer`, `c-brand`, `c-control`, `c-main` and `c-footer` only, those seen in each of those regions, in the order drawn; nothing else is counted (not `to-part`, `upper`, the button, the skip link or the navigation) |
| `navAt` | where the navigation is seen: `side` (beside the content), `header` (in the header's row) or `null` (not seen, or only in the open drawer) |
| `navLandmarks` | the names of the navigation landmarks told on the page, in order |
| `menu` | the button, when it is seen or covered by the open drawer: its accessible name (empty: none) and `expanded`: `true` when it is told as open, `false` when it is told as closed, `"not told"` when it says neither; `null`: there is none |
| `drawer` | the open drawer: the words seen as its title and the edge it stands at (`start` or `end` of the direction of writing); `null`: none is open |
| `columnBeside` | whether the content region leaves room at the side: it does not begin at the start edge of the window |
| `warned` | whether the developer has been given a warning about the part since it was built |
| `brandWords` | the words seen on the brand from `config`; `null`: the part draws no brand from `config` |
| `brandLink` | the full address that following that brand would use; `null`: it is no link, or there is none |
| `focused` | what has the focus: the name of an element, `skip`, `main` (the content region), `menu`, `title` (the drawer's title), `close` (the drawer's control named Close), `start` (the next `Tab` reaches the first thing of the page); `null`: nowhere |
| `navFocusSeen` | whether an entry of the navigation has the focus and is seen whole where the navigation stands, not scrolled out |
| `skipSeen` | whether the skip link is seen |
| `address` | the address of the page |
| `historyAdded` | how many entries the history has gained since the start |
| `visits` | how many times a router of the page saw a visit: a click on a link that reached it not cancelled, `hashchange`, `popstate` or a navigation event |
| `reached` | what took the focus in the last `tabThrough`, in order, from the start of the page to its end |
| `englishWords` | of the part's own words, those that are seen or told now, in English, in the order `Skip to content`, `Menu` |
| `unnamed` | of `skip` and `menu`, those that are there and have no accessible name |
| `pointerReaches` | which of `brand` and `content` a pointer can press |
| `readerReaches` | which of `brand` and `content` are told to assistive technology |
| `pageScrolls` | whether the reader can scroll the page behind, by wheel, finger or keys |
| `focusedAtClick` | where the focus was, in the words of `focused`, when a click handler of the page heard the last press on a link of the navigation; `null`: the handler heard none |
| `navStays` | with the page scrolled to its end, whether the navigation beside the content is still in sight |
| `navScrolls` | whether the last entry of the navigation can be brought into sight by scrolling the navigation alone, while the page does not scroll |
| `navState` | `opened`: whether the section of `nav-head` is open; `typed`: the text in `nav-field`; `scrolled`: whether the navigation stands at the scroll place that `scrollNav` gave it |
| `stillThere` | of `brand`, `controls`, `nav`, `content` and `footer`, those drawn now and drawn by the very same element as at the last `mark` |
| `taken` | the elements of the page that left their place in the document at any time since the last `mark`, also when they came back |
| `atFirstFrame` | after the last change of width that turned narrow to wide: `drawer`, `pageScrolls` and `pointerReaches` as they were at the first animation frame after the change; `null`: no such change |
| `cancels` | how many `dialog-cancel` events the page heard |
| `headerStays` | with the page scrolled to its end, whether the whole header is in sight at the top of the window |
| `underHeader` | whether something is hidden. When the last `press` or `focusOn` of the case was a `press` on a link to a place in the page, that is the heading the link leads to; else the element with the focus. It is hidden when any part of it lies under the header, or when it is not wholly inside the window (it was not brought into sight). After such a press an element of the page that has the focus counts too, but only where a part of it lies under the header inside the window: the link itself may have scrolled out of sight. The driver reads this before it scrolls the page for another key |
| `rootPadding` | the `scroll-padding-top` of the page's root: `header` (at least the height of the header), `page` (what the page set itself), `none`, or else the value. A part may keep the header off what has the focus in another way, so no case asks for `header` |
| `switches` | how many times the header changed between staying and scrolling away since the last `mark`, watched for some frames after the last step |
| `order` | of `brand`, `controls`, `nav`, `content` and `footer`, those seen, in the order they are read and seen from the top |
| `sideways` | whether the page can be scrolled sideways |
| `cutOff` | the elements whose words are not seen whole |
| `smallTargets` | of `skip` and `menu`, those that are seen and whose area that takes a press is smaller than 24 by 24 CSS pixels (or the platform's own unit) and that no exception of WCAG 2.5.8 allows |
| `ownColours` | of `skip` and `menu`, those seen whose words are drawn in a colour that no named value of the theme set |
| `partNames` | which of `skip`, `header`, `brand`, `controls`, `menu`, `nav`, `main` and `footer`, in that order, the page can style the part by from outside (on the web, `::part()`) |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

Everything that is seen, scrolled, measured or pressed needs a real browser or a screen. On a platform without a web
page, a driver maps a region, a button, a drawer and a link to what that platform has, and the part names to that
platform's own way of styling a part. A case with a key that a driver cannot read is reported as incomplete, with the
name of each such key, and never as passed. The same holds for a case with a step that a driver cannot take.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail exactly the keys of a line in the case of that
line, and MUST pass every case for which it has no line. The case names are short for `app-shell/frame/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| tells the header as no region | `with-everything` | `regions` |
| tells the header as no region | `without-footer` | `regions` |
| tells the header as no region | `footer-taken-away` | `readings` `regions` |
| tells the header as no region | `without-navigation` | `regions` |
| tells the header as no region | `without-brand` | `regions` |
| tells the header as no region | `without-controls` | `regions` |
| tells the header as no region | `config-alone-draws` | `regions` |
| draws a footer although the page gave none | `without-footer` | `regions` |
| draws a footer although the page gave none | `footer-taken-away` | `regions` |
| keeps a footer that was taken away | `footer-taken-away` | `regions` |
| keeps the column without a navigation | `without-navigation` | `columnBeside` |
| keeps the column without a navigation | `navigation-taken-away-when-wide` | `columnBeside` |
| keeps the button without a navigation | `navigation-taken-away-when-narrow` | `menu` |
| keeps the drawn navigation when it is taken away | `navigation-taken-away-when-narrow` | `menu` |
| keeps the drawn navigation when it is taken away | `navigation-taken-away-when-wide` | `columnBeside` `navAt` `navLandmarks` |
| draws no header without a brand | `without-brand` | `regions` |
| draws no controls without a brand | `without-brand` | `holds` |
| puts a second navigation round the navigation | `with-everything` | `navLandmarks` |
| puts a second navigation round the navigation | `nav-place-header` | `navLandmarks` |
| puts a second navigation round the navigation | `a-nav-label-names-button-and-drawer` | `navLandmarks` |
| ignores the config | `config-with-the-content-of-the-page` | `holds` |
| ignores the config | `config-words-are-words` | `brandWords` |
| ignores the config | `config-address-refused` | `brandWords` `warned` |
| lets the config win over the slots | `slots-win-over-config` | `holds` |
| lets the config win over the slots | `one-slot-wins-over-config` | `holds` |
| does not warn about config beside slots | `slots-win-over-config` | `warned` |
| does not warn about config beside slots | `one-slot-wins-over-config` | `warned` |
| takes the content of the page for slots | `config-with-the-content-of-the-page` | `holds` `warned` |
| warns about every config | `config-alone-draws` | `warned` |
| warns about every config | `config-with-the-content-of-the-page` | `warned` |
| warns about every config | `config-words-are-words` | `warned` |
| drops the slotted footer beside config | `slots-win-over-config` | `holds` |
| drops the slotted footer beside config | `one-slot-wins-over-config` | `holds` |
| reads config words as markup | `config-words-are-words` | `brandWords` |
| follows any config address | `config-address-refused` | `brandLink` `warned` |
| links no config brand | `config-alone-draws` | `brandLink` |
| makes no skip link | `the-first-stop-is-the-skip-link` | `focused` `skipSeen` |
| makes no skip link | `the-skip-link-goes-out-of-sight` | `readings` `focused` |
| makes no skip link | `the-skip-link-moves-the-focus-only` | `readings` `focused` |
| makes no skip link | `tab-goes-on-into-the-content` | `focused` |
| makes no skip link | `the-content-region-is-no-stop` | `reached` |
| makes no skip link | `its-words-in-english` | `englishWords` |
| shows the skip link always | `the-first-stop-is-the-skip-link` | `readings` |
| shows the skip link always | `the-skip-link-goes-out-of-sight` | `skipSeen` |
| keeps the skip link in sight after the focus left | `the-skip-link-goes-out-of-sight` | `skipSeen` |
| puts the skip link last | `the-first-stop-is-the-skip-link` | `focused` `skipSeen` |
| puts the skip link last | `the-skip-link-goes-out-of-sight` | `readings` `focused` |
| puts the skip link last | `the-skip-link-moves-the-focus-only` | `readings` `focused` |
| puts the skip link last | `tab-goes-on-into-the-content` | `focused` |
| puts the skip link last | `the-content-region-is-no-stop` | `reached` |
| leaves the focus on the skip link | `the-skip-link-moves-the-focus-only` | `focused` |
| leaves the focus on the skip link | `tab-goes-on-into-the-content` | `focused` |
| adds the skip to the address | `the-skip-link-moves-the-focus-only` | `address` |
| adds a history entry at the skip | `the-skip-link-moves-the-focus-only` | `historyAdded` |
| lets a router see the skip | `the-skip-link-moves-the-focus-only` | `visits` |
| makes the content region a stop for Tab | `the-content-region-is-no-stop` | `reached` |
| makes the content region a stop for Tab | `without-script` | `reached` |
| does not go on into the content after the skip | `tab-goes-on-into-the-content` | `focused` |
| says its words in English everywhere | `its-words-in-german` | `englishWords` |
| gives the button and the skip link no words | `navigation-taken-away-when-narrow` | `readings` |
| gives the button and the skip link no words | `its-words-in-english` | `englishWords` `unnamed` |
| gives the button and the skip link no words | `its-words-in-german` | `unnamed` |
| gives the button and the skip link no words | `just-below-the-default` | `menu` |
| gives the button and the skip link no words | `just-below-a-given-width` | `menu` |
| gives the button and the skip link no words | `a-width-that-is-no-number-is-narrow-at-799` | `menu` |
| gives the button and the skip link no words | `narrow-below-changed` | `menu` |
| gives the button and the skip link no words | `nav-place-header-when-narrow` | `readings` `drawer` |
| gives the button and the skip link no words | `the-controls-stay-in-the-header-when-narrow` | `menu` |
| gives the button and the skip link no words | `the-button-is-told-closed-and-open` | `readings` `menu` |
| gives the button and the skip link no words | `the-drawer-holds-the-reader` | `drawer` |
| gives the button and the skip link no words | `a-link-closes-the-drawer` | `readings` |
| gives the button and the skip link no words | `wide-to-narrow-and-back` | `readings` |
| gives the button and the skip link no words | `open-drawer-when-it-becomes-wide` | `readings` |
| gives the button and the skip link no words | `the-focus-in-the-drawer-stays-when-wide` | `readings` |
| gives the button and the skip link no words | `closed-again-after-wide-and-narrow` | `readings` `menu` |
| gives the button and the skip link no words | `the-focus-elsewhere-stays-when-narrow` | `menu` |
| gives the button and the skip link no words | `the-focus-on-the-drawer-title-goes-into-the-navigation` | `readings` |
| gives the button and the skip link no words | `the-focus-on-close-goes-into-the-navigation` | `readings` |
| gives the button and the skip link no words | `the-focus-goes-into-a-navigation-in-the-header` | `readings` |
| gives the button and the skip link no words | `long-words-in-the-drawer` | `drawer` |
| is narrow at the width itself | `at-the-default` | `navAt` `menu` |
| is narrow at the width itself | `at-a-given-width` | `navAt` `menu` |
| is narrow just above the default | `just-above-the-default` | `navAt` `menu` |
| is narrow just above the default | `at-the-default` | `navAt` `menu` |
| ignores narrow-below | `just-below-a-given-width` | `navAt` `menu` |
| ignores narrow-below | `narrow-below-changed` | `menu` `navAt` |
| takes a width with a unit | `a-width-that-is-no-number-is-narrow-at-799` | `navAt` `menu` |
| does not warn about a width that is no number | `a-width-that-is-no-number-is-narrow-at-799` | `warned` |
| does not warn about a width that is no number | `a-width-that-is-no-number-is-wide-at-801` | `warned` |
| does not follow a changed narrow-below | `narrow-below-changed` | `menu` `navAt` |
| keeps a navigation in sight when narrow | `just-below-the-default` | `navAt` `navLandmarks` |
| keeps a navigation in sight when narrow | `just-below-a-given-width` | `navAt` |
| keeps a navigation in sight when narrow | `a-width-that-is-no-number-is-narrow-at-799` | `navAt` |
| keeps a navigation in sight when narrow | `narrow-below-changed` | `navAt` |
| keeps a navigation in sight when narrow | `nav-place-header-when-narrow` | `readings` `drawer` |
| keeps a navigation in sight when narrow | `the-focus-goes-into-a-navigation-in-the-header` | `readings` `focused` |
| does not tell the button | `navigation-taken-away-when-narrow` | `readings` |
| does not tell the button | `its-words-in-english` | `unnamed` |
| does not tell the button | `its-words-in-german` | `unnamed` |
| does not tell the button | `just-below-the-default` | `menu` |
| does not tell the button | `just-below-a-given-width` | `menu` |
| does not tell the button | `a-width-that-is-no-number-is-narrow-at-799` | `menu` |
| does not tell the button | `narrow-below-changed` | `menu` |
| does not tell the button | `nav-place-header-when-narrow` | `readings` |
| does not tell the button | `a-nav-label-names-button-and-drawer` | `menu` |
| does not tell the button | `the-controls-stay-in-the-header-when-narrow` | `menu` |
| does not tell the button | `the-button-is-told-closed-and-open` | `readings` `menu` |
| does not tell the button | `closed-again-after-wide-and-narrow` | `menu` |
| does not tell the button | `the-focus-elsewhere-stays-when-narrow` | `menu` |
| lets the navigation scroll with the page | `the-navigation-scrolls-by-itself-and-stays` | `navStays` |
| does not scroll the navigation by itself | `the-navigation-scrolls-by-itself-and-stays` | `navScrolls` |
| ignores nav-place | `nav-place-header` | `navAt` `columnBeside` |
| ignores nav-place | `nav-place-changed` | `navAt` `columnBeside` |
| ignores nav-place | `the-focus-goes-into-a-navigation-in-the-header` | `navAt` |
| keeps a column beside a navigation in the header | `nav-place-header` | `columnBeside` |
| keeps a column beside a navigation in the header | `nav-place-changed` | `columnBeside` |
| takes the word side for header | `nav-place-side` | `navAt` `columnBeside` |
| takes an unknown nav-place for header | `nav-place-unknown` | `navAt` `columnBeside` |
| does not warn about an unknown nav-place | `nav-place-unknown` | `warned` |
| does not follow a changed nav-place | `nav-place-changed` | `navAt` `columnBeside` |
| keeps the button when the navigation is in the header | `nav-place-header` | `menu` |
| ignores nav-label | `a-nav-label-names-button-and-drawer` | `menu` `drawer` |
| names the landmark by nav-label | `a-nav-label-names-button-and-drawer` | `navLandmarks` |
| hides the controls when narrow | `the-controls-stay-in-the-header-when-narrow` | `holds` |
| hides the controls when narrow | `wide-to-narrow-and-back` | `readings` |
| hides the controls when narrow | `narrow-to-wide-and-back` | `stillThere` |
| always tells the button as closed | `a-nav-label-names-button-and-drawer` | `menu` |
| always tells the button as closed | `the-button-is-told-closed-and-open` | `readings` |
| does not put the focus back on the button | `the-button-is-told-closed-and-open` | `focused` |
| leaves the page behind in reach | `the-drawer-holds-the-reader` | `pointerReaches` `readerReaches` |
| leaves the page behind in reach | `open-drawer-when-it-becomes-wide` | `readings` |
| lets the page behind scroll | `the-drawer-holds-the-reader` | `pageScrolls` |
| lets the page behind scroll | `open-drawer-when-it-becomes-wide` | `readings` |
| opens the drawer at the end | `nav-place-header-when-narrow` | `drawer` |
| opens the drawer at the end | `a-nav-label-names-button-and-drawer` | `drawer` |
| opens the drawer at the end | `the-drawer-holds-the-reader` | `drawer` |
| opens the drawer at the end | `a-link-closes-the-drawer` | `readings` |
| opens the drawer at the end | `wide-to-narrow-and-back` | `readings` |
| opens the drawer at the end | `open-drawer-when-it-becomes-wide` | `readings` |
| opens the drawer at the end | `the-focus-in-the-drawer-stays-when-wide` | `readings` |
| opens the drawer at the end | `closed-again-after-wide-and-narrow` | `readings` |
| opens the drawer at the end | `the-focus-on-the-drawer-title-goes-into-the-navigation` | `readings` |
| opens the drawer at the end | `the-focus-on-close-goes-into-the-navigation` | `readings` |
| opens the drawer at the end | `the-focus-goes-into-a-navigation-in-the-header` | `readings` |
| opens the drawer at the end | `long-words-in-the-drawer` | `drawer` |
| keeps the drawer open at a link | `a-link-closes-the-drawer` | `drawer` `focusedAtClick` `pageScrolls` |
| focuses nothing before the page hears a link | `a-link-closes-the-drawer` | `focusedAtClick` |
| makes the navigation anew | `wide-to-narrow-and-back` | `readings` `stillThere` |
| makes the navigation anew | `narrow-to-wide-and-back` | `readings` `stillThere` |
| moves the navigation into the drawer | `wide-to-narrow-and-back` | `taken` |
| moves the navigation into the drawer | `narrow-to-wide-and-back` | `taken` |
| forgets what was opened | `wide-to-narrow-and-back` | `readings` `navState` |
| forgets what was opened | `narrow-to-wide-and-back` | `readings` `navState` |
| forgets the typed words | `wide-to-narrow-and-back` | `readings` `navState` |
| forgets the typed words | `narrow-to-wide-and-back` | `readings` `navState` |
| forgets the scroll place | `wide-to-narrow-and-back` | `readings` `navState` |
| forgets the scroll place | `narrow-to-wide-and-back` | `readings` `navState` |
| keeps the drawer open when it becomes wide | `open-drawer-when-it-becomes-wide` | `atFirstFrame` `navAt` |
| keeps the drawer open when it becomes wide | `the-focus-in-the-drawer-stays-when-wide` | `drawer` |
| keeps the drawer open when it becomes wide | `closed-again-after-wide-and-narrow` | `drawer` `menu` `pageScrolls` |
| keeps the drawer open when it becomes wide | `the-focus-on-the-drawer-title-goes-into-the-navigation` | `drawer` `navAt` |
| keeps the drawer open when it becomes wide | `the-focus-on-close-goes-into-the-navigation` | `drawer` `navAt` |
| keeps the drawer open when it becomes wide | `the-focus-goes-into-a-navigation-in-the-header` | `drawer` `navAt` |
| frees the page behind a turn later | `open-drawer-when-it-becomes-wide` | `atFirstFrame` |
| asks before the drawer closes for width | `open-drawer-when-it-becomes-wide` | `cancels` |
| loses the focus when it becomes wide | `the-focus-in-the-drawer-stays-when-wide` | `focused` |
| keeps the drawer told as open after wide | `closed-again-after-wide-and-narrow` | `menu` |
| leaves the focus in the hidden navigation | `the-focus-in-the-navigation-goes-to-the-button` | `focused` |
| moves every focus to the button when narrow | `the-focus-elsewhere-stays-when-narrow` | `focused` |
| moves the focus to the start when wide | `the-focus-in-the-drawer-stays-when-wide` | `focused` |
| moves the focus to the start when wide | `the-focus-elsewhere-stays-when-wide` | `focused` |
| moves the focus to the start when wide | `the-focus-on-the-button-goes-into-the-navigation` | `focused` |
| moves the focus to the start when wide | `the-focus-on-the-drawer-title-goes-into-the-navigation` | `focused` |
| moves the focus to the start when wide | `the-focus-on-close-goes-into-the-navigation` | `focused` |
| moves the focus to the start when wide | `the-focus-goes-into-a-navigation-in-the-header` | `focused` |
| leaves the focus nowhere when what had it is gone | `the-focus-on-the-button-goes-into-the-navigation` | `focused` |
| leaves the focus nowhere when what had it is gone | `the-focus-on-the-drawer-title-goes-into-the-navigation` | `focused` |
| leaves the focus nowhere when what had it is gone | `the-focus-on-close-goes-into-the-navigation` | `focused` |
| leaves the focus nowhere when what had it is gone | `the-focus-goes-into-a-navigation-in-the-header` | `focused` |
| sends the focus of what is gone to the skip link | `the-focus-on-the-button-goes-into-the-navigation` | `focused` |
| sends the focus of what is gone to the skip link | `the-focus-on-the-drawer-title-goes-into-the-navigation` | `focused` |
| sends the focus of what is gone to the skip link | `the-focus-on-close-goes-into-the-navigation` | `focused` |
| sends the focus of what is gone to the skip link | `the-focus-goes-into-a-navigation-in-the-header` | `focused` |
| sends the focus of what is gone to the content region | `the-focus-on-the-button-goes-into-the-navigation` | `focused` |
| sends the focus of what is gone to the content region | `the-focus-on-the-drawer-title-goes-into-the-navigation` | `focused` |
| sends the focus of what is gone to the content region | `the-focus-on-close-goes-into-the-navigation` | `focused` |
| sends the focus of what is gone to the content region | `the-focus-goes-into-a-navigation-in-the-header` | `focused` |
| thinks of the button only when it becomes wide | `the-focus-on-the-drawer-title-goes-into-the-navigation` | `focused` |
| thinks of the button only when it becomes wide | `the-focus-on-close-goes-into-the-navigation` | `focused` |
| thinks of the button only when it becomes wide | `the-focus-goes-into-a-navigation-in-the-header` | `focused` |
| thinks of the column only when it becomes wide | `the-focus-goes-into-a-navigation-in-the-header` | `focused` |
| does not keep the header | `the-header-stays` | `headerStays` |
| does not keep the header | `scroll-header-added` | `readings` |
| does not keep the header | `scroll-header-taken-away` | `headerStays` |
| does not keep the header | `the-focus-is-not-under-the-header` | `headerStays` |
| does not keep the header | `a-link-target-is-not-under-the-header` | `headerStays` |
| does not keep the header | `the-page-gets-its-scroll-padding-back` | `readings` |
| does not keep the header | `no-scroll-padding-is-left-behind` | `readings` |
| does not keep the header | `a-low-header-stays` | `headerStays` |
| does not keep the header | `a-header-that-grows-goes` | `readings` |
| does not keep the header | `a-header-that-shrinks-stays-again` | `headerStays` |
| does not keep the header | `the-window-shrinks-and-the-header-settles` | `readings` `switches` |
| ignores scroll-header | `scroll-header-lets-it-scroll` | `headerStays` |
| ignores scroll-header | `scroll-header-added` | `headerStays` `rootPadding` |
| ignores scroll-header | `scroll-header-taken-away` | `readings` |
| ignores scroll-header | `scroll-header-sets-nothing` | `rootPadding` |
| does not follow scroll-header when added | `scroll-header-added` | `headerStays` `rootPadding` |
| does not follow scroll-header when taken away | `scroll-header-taken-away` | `headerStays` |
| lets the header cover the focus | `the-focus-is-not-under-the-header` | `underHeader` |
| lets the header cover a link target | `a-link-target-is-not-under-the-header` | `underHeader` |
| keeps its scroll padding when it goes | `the-page-gets-its-scroll-padding-back` | `rootPadding` |
| keeps its scroll padding when it goes | `no-scroll-padding-is-left-behind` | `rootPadding` |
| takes away the scroll padding of the page | `the-page-gets-its-scroll-padding-back` | `rootPadding` |
| sets scroll padding although the header scrolls | `scroll-header-added` | `rootPadding` |
| sets scroll padding although the header scrolls | `scroll-header-taken-away` | `readings` |
| sets scroll padding although the header scrolls | `scroll-header-sets-nothing` | `rootPadding` |
| sets scroll padding although the header scrolls | `a-tall-header-scrolls-away` | `rootPadding` |
| hides the navigation until the script runs | `without-script` | `order` `reached` |
| hides the navigation until the script runs | `without-script-in-a-small-window` | `order` |
| draws the navigation after the content without script | `without-script` | `order` |
| draws the navigation after the content without script | `without-script-in-a-small-window` | `order` |
| breaks no long word | `long-words-when-wide` | `sideways` |
| breaks no long word | `long-words-in-the-drawer` | `sideways` |
| hides a long word | `long-words-when-wide` | `cutOff` |
| hides a long word | `long-words-in-the-drawer` | `cutOff` |
| keeps a tall header | `a-tall-header-scrolls-away` | `headerStays` `rootPadding` |
| keeps a tall header | `a-header-that-grows-goes` | `headerStays` |
| keeps a tall header | `a-header-that-shrinks-stays-again` | `readings` |
| keeps a tall header | `the-window-shrinks-and-the-header-settles` | `headerStays` `switches` `rootPadding` |
| scrolls a low header away | `a-low-header-stays` | `headerStays` |
| scrolls a low header away | `a-header-that-grows-goes` | `readings` |
| scrolls a low header away | `a-header-that-shrinks-stays-again` | `headerStays` |
| does not measure when the header changes | `a-header-that-grows-goes` | `headerStays` |
| does not measure when the header changes | `a-header-that-shrinks-stays-again` | `headerStays` |
| does not measure when the header shrinks | `a-header-that-shrinks-stays-again` | `headerStays` |
| flickers between the two | `the-window-shrinks-and-the-header-settles` | `switches` |
| draws a small button | `large-enough-to-press` | `smallTargets` |
| draws the button in its own colour | `colours-come-from-named-values` | `ownColours` |
| gives no part names | `the-part-names-for-styling` | `partNames` |
| ignores the config | `config-address-with-a-login` | `brandWords` `warned` |
| follows any config address | `config-address-with-a-login` | `brandLink` `warned` |
| follows a config address with a login | `config-address-with-a-login` | `brandLink` `warned` |
| ignores the config | `config-address-with-only-a-password` | `brandWords` `warned` |
| ignores the config | `config-address-that-is-relative` | `brandWords` `brandLink` |
| warns about every config | `config-address-that-is-relative` | `warned` |
| follows any config address | `config-address-with-only-a-password` | `brandLink` `warned` |
| follows a config address with a login | `config-address-with-only-a-password` | `brandLink` `warned` |
| refuses relative config addresses | `config-address-that-is-relative` | `brandLink` `warned` |
| looks only for a user name in a config address | `config-address-with-only-a-password` | `brandLink` `warned` |
| links no config brand | `config-address-that-is-relative` | `brandLink` |
| puts a second navigation round the navigation | `config-alone-draws` | `navLandmarks` |
| ignores the config | `config-alone-draws` | `regions` `holds` `navLandmarks` `brandWords` `brandLink` |
| ignores the config | `config-address-empty` | `brandWords` |
| warns about every config | `config-address-empty` | `warned` |
| follows any config address | `config-address-empty` | `brandLink` |
| links an empty config address | `config-address-empty` | `brandLink` |
| warns about an empty config address | `config-address-empty` | `warned` |
| focuses a thing scrolled out of sight | `the-focus-from-the-drawer-goes-to-a-thing-in-sight` | `focused` `navFocusSeen` |
| focuses a thing scrolled out of sight | `the-focus-from-the-button-goes-to-a-thing-in-sight` | `focused` `navFocusSeen` |
| scrolls the navigation back for the focus | `wide-to-narrow-and-back` | `navState` |
| scrolls the navigation back for the focus | `narrow-to-wide-and-back` | `readings` `navState` |
| scrolls the navigation back for the focus | `the-focus-from-the-drawer-goes-to-a-thing-in-sight` | `focused` `navState` |
| scrolls the navigation back for the focus | `the-focus-from-the-button-goes-to-a-thing-in-sight` | `focused` `navState` |
| gives the button and the skip link no words | `the-focus-from-the-drawer-goes-to-a-thing-in-sight` | `readings` |
| does not put the focus back on the button | `the-focus-from-the-button-goes-to-a-thing-in-sight` | `readings` `focused` `navFocusSeen` |
| opens the drawer at the end | `the-focus-from-the-drawer-goes-to-a-thing-in-sight` | `readings` |
| forgets what was opened | `the-focus-from-the-drawer-goes-to-a-thing-in-sight` | `readings` `navState` |
| forgets what was opened | `the-focus-from-the-button-goes-to-a-thing-in-sight` | `navState` |
| forgets the typed words | `the-focus-from-the-drawer-goes-to-a-thing-in-sight` | `readings` `navState` |
| forgets the typed words | `the-focus-from-the-button-goes-to-a-thing-in-sight` | `navState` |
| forgets the scroll place | `the-focus-from-the-drawer-goes-to-a-thing-in-sight` | `readings` `navState` |
| forgets the scroll place | `the-focus-from-the-button-goes-to-a-thing-in-sight` | `navState` |
| keeps the drawer open when it becomes wide | `the-focus-from-the-drawer-goes-to-a-thing-in-sight` | `navFocusSeen` `navAt` |
| moves the focus to the start when wide | `the-focus-from-the-drawer-goes-to-a-thing-in-sight` | `focused` `navFocusSeen` |
| moves the focus to the start when wide | `the-focus-from-the-button-goes-to-a-thing-in-sight` | `focused` `navFocusSeen` |
| leaves the focus nowhere when what had it is gone | `the-focus-from-the-drawer-goes-to-a-thing-in-sight` | `focused` `navFocusSeen` |
| leaves the focus nowhere when what had it is gone | `the-focus-from-the-button-goes-to-a-thing-in-sight` | `focused` `navFocusSeen` |
| sends the focus of what is gone to the skip link | `the-focus-from-the-drawer-goes-to-a-thing-in-sight` | `focused` `navFocusSeen` |
| sends the focus of what is gone to the skip link | `the-focus-from-the-button-goes-to-a-thing-in-sight` | `focused` `navFocusSeen` |
| sends the focus of what is gone to the content region | `the-focus-from-the-drawer-goes-to-a-thing-in-sight` | `focused` `navFocusSeen` |
| sends the focus of what is gone to the content region | `the-focus-from-the-button-goes-to-a-thing-in-sight` | `focused` `navFocusSeen` |
| thinks of the button only when it becomes wide | `the-focus-from-the-drawer-goes-to-a-thing-in-sight` | `focused` `navFocusSeen` |
| tells the header as no region | `footer-added-later` | `readings` `regions` |
| draws a footer although the page gave none | `footer-added-later` | `readings` |
| keeps the button without a navigation | `navigation-added-when-narrow` | `readings` |
| draws no controls without a brand | `a-controls-slot-wins-over-config` | `holds` |
| puts a second navigation round the navigation | `a-navigation-slot-wins-over-config` | `navLandmarks` |
| ignores the config | `config-set-again` | `readings` `brandWords` `brandLink` |
| ignores the config | `config-address-of-another-scheme` | `brandWords` `warned` |
| ignores the config | `config-address-over-http` | `brandLink` |
| lets the config win over the slots | `a-brand-slot-wins-over-config` | `holds` |
| lets the config win over the slots | `a-controls-slot-wins-over-config` | `holds` |
| lets the config win over the slots | `a-navigation-slot-wins-over-config` | `holds` |
| does not warn about config beside slots | `a-brand-slot-wins-over-config` | `warned` |
| does not warn about config beside slots | `a-controls-slot-wins-over-config` | `warned` |
| does not warn about config beside slots | `a-navigation-slot-wins-over-config` | `warned` |
| warns about every config | `config-set-again` | `warned` |
| warns about every config | `config-address-over-http` | `warned` |
| follows any config address | `config-address-of-another-scheme` | `brandLink` `warned` |
| focuses a thing scrolled out of sight | `with-nothing-in-sight-the-navigation-shows-the-focus` | `navFocusSeen` |
| refuses relative config addresses | `config-set-again` | `brandLink` `warned` |
| links no config brand | `config-set-again` | `brandLink` |
| links no config brand | `config-address-over-http` | `brandLink` |
| gives the button and the skip link no words | `navigation-added-when-narrow` | `menu` |
| gives the button and the skip link no words | `nav-label-changed-and-taken-away` | `menu` |
| gives the button and the skip link no words | `narrow-below-taken-away` | `readings` |
| gives the button and the skip link no words | `escape-tells-the-button-closed` | `readings` `menu` |
| gives the button and the skip link no words | `a-link-tells-the-button-closed` | `readings` `menu` |
| gives the button and the skip link no words | `with-nothing-in-sight-the-navigation-shows-the-focus` | `readings` |
| ignores narrow-below | `narrow-below-taken-away` | `readings` |
| does not follow a changed narrow-below | `narrow-below-taken-away` | `menu` `navAt` |
| does not tell the button | `navigation-added-when-narrow` | `menu` |
| does not tell the button | `markup-in-the-nav-label-stays-words` | `menu` |
| does not tell the button | `nav-label-changed-and-taken-away` | `readings` `menu` |
| does not tell the button | `narrow-below-taken-away` | `readings` |
| does not tell the button | `escape-tells-the-button-closed` | `readings` `menu` |
| does not tell the button | `a-link-tells-the-button-closed` | `readings` `menu` |
| ignores nav-place | `nav-place-changed-to-an-unknown-word` | `readings` |
| takes an unknown nav-place for header | `nav-place-changed-to-an-unknown-word` | `navAt` `columnBeside` |
| does not warn about an unknown nav-place | `nav-place-changed-to-an-unknown-word` | `warned` |
| does not follow a changed nav-place | `nav-place-changed-to-an-unknown-word` | `navAt` `columnBeside` |
| ignores nav-label | `markup-in-the-nav-label-stays-words` | `menu` `drawer` |
| ignores nav-label | `nav-label-changed-and-taken-away` | `readings` |
| always tells the button as closed | `markup-in-the-nav-label-stays-words` | `menu` |
| always tells the button as closed | `escape-tells-the-button-closed` | `readings` |
| always tells the button as closed | `a-link-tells-the-button-closed` | `readings` |
| does not put the focus back on the button | `escape-tells-the-button-closed` | `focused` |
| opens the drawer at the end | `markup-in-the-nav-label-stays-words` | `drawer` |
| opens the drawer at the end | `nav-label-changed-and-taken-away` | `readings` |
| opens the drawer at the end | `with-nothing-in-sight-the-navigation-shows-the-focus` | `readings` |
| keeps the drawer open at a link | `a-link-tells-the-button-closed` | `menu` `drawer` |
| keeps the drawer open when it becomes wide | `with-nothing-in-sight-the-navigation-shows-the-focus` | `navFocusSeen` `navAt` |
| moves the focus to the start when wide | `with-nothing-in-sight-the-navigation-shows-the-focus` | `focused` `navFocusSeen` |
| leaves the focus nowhere when what had it is gone | `with-nothing-in-sight-the-navigation-shows-the-focus` | `focused` `navFocusSeen` |
| sends the focus of what is gone to the skip link | `with-nothing-in-sight-the-navigation-shows-the-focus` | `focused` `navFocusSeen` |
| sends the focus of what is gone to the content region | `with-nothing-in-sight-the-navigation-shows-the-focus` | `focused` `navFocusSeen` |
| thinks of the button only when it becomes wide | `with-nothing-in-sight-the-navigation-shows-the-focus` | `focused` `navFocusSeen` |
| does not keep the header | `the-scroll-padding-follows-the-header` | `readings` `headerStays` |
| does not keep the header | `a-header-stays-again-when-the-window-grows` | `headerStays` |
| sets scroll padding although the header scrolls | `the-scroll-padding-follows-the-header` | `readings` |
| keeps a tall header | `the-scroll-padding-follows-the-header` | `readings` |
| keeps a tall header | `a-header-stays-again-when-the-window-grows` | `readings` |
| scrolls a low header away | `the-scroll-padding-follows-the-header` | `readings` `headerStays` |
| does not measure when the header changes | `the-scroll-padding-follows-the-header` | `readings` |
| does not measure when the header shrinks | `the-scroll-padding-follows-the-header` | `headerStays` |
| does not draw a footer that comes later | `footer-added-later` | `regions` `holds` |
| gives a navigation that comes later no button | `navigation-added-when-narrow` | `menu` |
| lets the config win over a brand slot | `a-brand-slot-wins-over-config` | `holds` `warned` |
| lets the config win over a controls slot | `a-controls-slot-wins-over-config` | `holds` `warned` |
| lets the config win over a navigation slot | `a-navigation-slot-wins-over-config` | `holds` `warned` |
| does not redraw when config is set again | `config-set-again` | `brandWords` `brandLink` |
| refuses only script addresses | `config-address-of-another-scheme` | `brandLink` `warned` |
| links only https addresses | `config-address-over-http` | `brandLink` `warned` |
| reads nav-label as markup | `markup-in-the-nav-label-stays-words` | `menu` `drawer` |
| keeps the first nav-label | `nav-label-changed-and-taken-away` | `readings` |
| does not warn about an unknown nav-place set later | `nav-place-changed-to-an-unknown-word` | `warned` |
| keeps a width that was taken away | `narrow-below-taken-away` | `menu` `navAt` |
| tells the button as open after Escape | `escape-tells-the-button-closed` | `menu` |
| tells the button as open after a link | `a-link-tells-the-button-closed` | `menu` |
| leaves the focus out of sight when nothing else is in sight | `with-nothing-in-sight-the-navigation-shows-the-focus` | `navFocusSeen` |
| leaves the focus nowhere when nothing is in sight | `with-nothing-in-sight-the-navigation-shows-the-focus` | `focused` `navFocusSeen` |
| keeps its scroll padding when the header starts to scroll | `the-scroll-padding-follows-the-header` | `readings` |
| does not measure when the window grows | `a-header-stays-again-when-the-window-grows` | `headerStays` |
| says nothing about the drawer being closed | `navigation-taken-away-when-narrow` | `readings` |
| says nothing about the drawer being closed | `just-below-the-default` | `menu` |
| says nothing about the drawer being closed | `just-below-a-given-width` | `menu` |
| says nothing about the drawer being closed | `a-width-that-is-no-number-is-narrow-at-799` | `menu` |
| says nothing about the drawer being closed | `narrow-below-changed` | `menu` |
| says nothing about the drawer being closed | `nav-place-header-when-narrow` | `readings` |
| says nothing about the drawer being closed | `the-controls-stay-in-the-header-when-narrow` | `menu` |
| says nothing about the drawer being closed | `the-button-is-told-closed-and-open` | `readings` `menu` |
| says nothing about the drawer being closed | `closed-again-after-wide-and-narrow` | `menu` |
| says nothing about the drawer being closed | `the-focus-elsewhere-stays-when-narrow` | `menu` |
| says nothing about the drawer being closed | `navigation-added-when-narrow` | `menu` |
| says nothing about the drawer being closed | `nav-label-changed-and-taken-away` | `readings` `menu` |
| says nothing about the drawer being closed | `narrow-below-taken-away` | `readings` |
| says nothing about the drawer being closed | `escape-tells-the-button-closed` | `menu` |
| says nothing about the drawer being closed | `a-link-tells-the-button-closed` | `menu` |
| lets the header cover the focus | `scroll-header-taken-away` | `underHeader` |
| lets the header cover the focus | `the-scroll-padding-follows-the-header` | `underHeader` |
| lets the header cover the focus when it stays again | `scroll-header-taken-away` | `underHeader` |
| lets the header cover the focus when it stays again | `the-scroll-padding-follows-the-header` | `underHeader` |
| takes the last thing in sight for the focus | `the-focus-on-the-button-goes-into-the-navigation` | `focused` |
| takes the last thing in sight for the focus | `the-focus-on-the-drawer-title-goes-into-the-navigation` | `focused` |
| takes the last thing in sight for the focus | `the-focus-on-close-goes-into-the-navigation` | `focused` |
| takes the last thing in sight for the focus | `the-focus-goes-into-a-navigation-in-the-header` | `focused` |
| takes the last thing in sight for the focus | `the-focus-from-the-drawer-goes-to-a-thing-in-sight` | `focused` |
| takes the last thing in sight for the focus | `the-focus-from-the-button-goes-to-a-thing-in-sight` | `focused` |
| lets the header cover the focus once a link was followed | `a-link-target-is-not-under-the-header` | `underHeader` |
| does not keep the header | `the-focus-after-a-link-is-not-under-the-header` | `headerStays` |
| lets the header cover the focus | `the-focus-after-a-link-is-not-under-the-header` | `underHeader` |
| lets the header cover the focus once a link was followed | `the-focus-after-a-link-is-not-under-the-header` | `underHeader` |
| does not keep the header | `the-focus-is-not-under-the-header-with-a-padding-of-the-page` | `headerStays` |
| lets the header cover the focus | `the-focus-is-not-under-the-header-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover the focus where the page has a padding | `the-focus-is-not-under-the-header-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover the focus | `the-page-gets-its-scroll-padding-back` | `readings` |
| lets the header cover the focus when it comes later | `the-page-gets-its-scroll-padding-back` | `readings` |
| lets the header cover the focus where the page has a padding | `the-page-gets-its-scroll-padding-back` | `readings` |
| lets the header cover the focus where the page has a padding | `the-scroll-padding-follows-the-header` | `underHeader` |
| does not keep the header | `a-link-target-is-not-under-the-header-with-a-padding-of-the-page` | `headerStays` |
| lets the header cover a link target | `a-link-target-is-not-under-the-header-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover the focus once a link was followed | `a-link-target-is-not-under-the-header-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover a link target where the page has a padding | `a-link-target-is-not-under-the-header-with-a-padding-of-the-page` | `underHeader` |
| does not keep the header | `a-link-target-is-not-under-a-header-that-stays-again` | `headerStays` |
| ignores scroll-header | `a-link-target-is-not-under-a-header-that-stays-again` | `readings` |
| does not follow scroll-header when taken away | `a-link-target-is-not-under-a-header-that-stays-again` | `headerStays` |
| lets the header cover a link target | `a-link-target-is-not-under-a-header-that-stays-again` | `underHeader` |
| lets the header cover the focus once a link was followed | `a-link-target-is-not-under-a-header-that-stays-again` | `underHeader` |
| lets the header cover a link target when it stays again | `a-link-target-is-not-under-a-header-that-stays-again` | `underHeader` |
| does not keep the header | `a-link-target-is-not-under-a-header-that-is-low-again` | `headerStays` |
| lets the header cover a link target | `a-link-target-is-not-under-a-header-that-is-low-again` | `underHeader` |
| keeps a tall header | `a-link-target-is-not-under-a-header-that-is-low-again` | `readings` |
| scrolls a low header away | `a-link-target-is-not-under-a-header-that-is-low-again` | `headerStays` |
| does not measure when the header changes | `a-link-target-is-not-under-a-header-that-is-low-again` | `readings` |
| does not measure when the header shrinks | `a-link-target-is-not-under-a-header-that-is-low-again` | `headerStays` |
| lets the header cover the focus once a link was followed | `a-link-target-is-not-under-a-header-that-is-low-again` | `underHeader` |
| lets the header cover a link target when it stays again | `a-link-target-is-not-under-a-header-that-is-low-again` | `underHeader` |
| does not keep the header | `a-link-target-is-not-under-a-header-that-comes-later` | `headerStays` |
| lets the header cover a link target | `a-link-target-is-not-under-a-header-that-comes-later` | `underHeader` |
| lets the header cover the focus once a link was followed | `a-link-target-is-not-under-a-header-that-comes-later` | `underHeader` |
| lets the header cover a link target when it comes later | `a-link-target-is-not-under-a-header-that-comes-later` | `underHeader` |
| does not keep the header | `a-link-target-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page` | `headerStays` |
| ignores scroll-header | `a-link-target-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page` | `readings` |
| does not follow scroll-header when taken away | `a-link-target-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page` | `headerStays` |
| lets the header cover a link target | `a-link-target-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover the focus once a link was followed | `a-link-target-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover a link target when it stays again | `a-link-target-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover a link target where the page has a padding | `a-link-target-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover a link target when it stays again beside a padding of the page | `a-link-target-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page` | `underHeader` |
| does not keep the header | `a-link-target-is-not-under-a-header-that-is-low-again-with-a-padding-of-the-page` | `headerStays` |
| lets the header cover a link target | `a-link-target-is-not-under-a-header-that-is-low-again-with-a-padding-of-the-page` | `underHeader` |
| keeps a tall header | `a-link-target-is-not-under-a-header-that-is-low-again-with-a-padding-of-the-page` | `readings` |
| scrolls a low header away | `a-link-target-is-not-under-a-header-that-is-low-again-with-a-padding-of-the-page` | `headerStays` |
| does not measure when the header changes | `a-link-target-is-not-under-a-header-that-is-low-again-with-a-padding-of-the-page` | `readings` |
| does not measure when the header shrinks | `a-link-target-is-not-under-a-header-that-is-low-again-with-a-padding-of-the-page` | `headerStays` |
| lets the header cover the focus once a link was followed | `a-link-target-is-not-under-a-header-that-is-low-again-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover a link target when it stays again | `a-link-target-is-not-under-a-header-that-is-low-again-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover a link target where the page has a padding | `a-link-target-is-not-under-a-header-that-is-low-again-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover a link target when it stays again beside a padding of the page | `a-link-target-is-not-under-a-header-that-is-low-again-with-a-padding-of-the-page` | `underHeader` |
| does not keep the header | `a-link-target-is-not-under-a-header-that-comes-later-with-a-padding-of-the-page` | `headerStays` |
| lets the header cover a link target | `a-link-target-is-not-under-a-header-that-comes-later-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover the focus once a link was followed | `a-link-target-is-not-under-a-header-that-comes-later-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover a link target when it comes later | `a-link-target-is-not-under-a-header-that-comes-later-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover a link target where the page has a padding | `a-link-target-is-not-under-a-header-that-comes-later-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover a link target when it comes later beside a padding of the page | `a-link-target-is-not-under-a-header-that-comes-later-with-a-padding-of-the-page` | `underHeader` |
| does not keep the header | `the-focus-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page` | `headerStays` |
| ignores scroll-header | `the-focus-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page` | `readings` |
| does not follow scroll-header when taken away | `the-focus-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page` | `headerStays` |
| lets the header cover the focus | `the-focus-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover the focus when it stays again | `the-focus-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover the focus when it stays again beside a padding of the page | `the-focus-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page` | `underHeader` |
| lets the header cover the focus where the page has a padding | `the-focus-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page` | `underHeader` |
| does not keep the header | `the-focus-is-not-under-a-header-that-is-low-again` | `headerStays` |
| lets the header cover the focus | `the-focus-is-not-under-a-header-that-is-low-again` | `underHeader` |
| keeps a tall header | `the-focus-is-not-under-a-header-that-is-low-again` | `readings` |
| scrolls a low header away | `the-focus-is-not-under-a-header-that-is-low-again` | `headerStays` |
| does not measure when the header changes | `the-focus-is-not-under-a-header-that-is-low-again` | `readings` |
| does not measure when the header shrinks | `the-focus-is-not-under-a-header-that-is-low-again` | `headerStays` |
| lets the header cover the focus when it stays again | `the-focus-is-not-under-a-header-that-is-low-again` | `underHeader` |
| does not keep the header | `the-focus-is-not-under-a-header-that-comes-later` | `headerStays` |
| lets the header cover the focus | `the-focus-is-not-under-a-header-that-comes-later` | `underHeader` |
| lets the header cover the focus when it comes later | `the-focus-is-not-under-a-header-that-comes-later` | `underHeader` |
| lets the header cover the focus when it comes later beside a padding of the page | `the-page-gets-its-scroll-padding-back` | `readings` |
| lets the header cover the focus when it stays again beside a padding of the page | `the-scroll-padding-follows-the-header` | `underHeader` |
| sets scroll padding although the header scrolls | `the-window-shrinks-and-the-header-settles` | `rootPadding` |
| keeps its scroll padding when the header starts to scroll | `the-window-shrinks-and-the-header-settles` | `rootPadding` |
| keeps its scroll padding when the window shrinks | `the-window-shrinks-and-the-header-settles` | `rootPadding` |

## Running them

The model in `__tests__/app-shell.fixture.ts` draws nothing; it keeps the rules as this text says them, or breaks one of
them. `__tests__/app-shell.vectors.test.ts` runs every case on it and on every faulty sample and checks the lines above.

## Rules, their cases

| Rule | Cases | Not graded |
|---|---|---|
| AS-1 | `footer-added-later` `a-brand-slot-wins-over-config` `a-controls-slot-wins-over-config` `a-navigation-slot-wins-over-config` `config-set-again` `with-everything` `without-footer` `footer-taken-away` `without-navigation` `navigation-taken-away-when-narrow` `navigation-taken-away-when-wide` `without-brand` `without-controls` `config-alone-draws` `slots-win-over-config` `one-slot-wins-over-config` `config-with-the-content-of-the-page` | where `config` draws the navigation when wide, and the rest of the older way: the built part's own tests |
| AS-1 (words and address of `config`) | `config-address-of-another-scheme` `config-address-over-http` `config-words-are-words` `config-address-empty` `config-address-refused` `config-address-with-a-login` `config-address-with-only-a-password` `config-address-that-is-relative` | |
| AS-2 | `the-first-stop-is-the-skip-link` `the-skip-link-goes-out-of-sight` `the-skip-link-moves-the-focus-only` `tab-goes-on-into-the-content` `the-content-region-is-no-stop` `its-words-in-english` `its-words-in-german` | |
| AS-3 | `navigation-added-when-narrow` `markup-in-the-nav-label-stays-words` `nav-label-changed-and-taken-away` `nav-place-changed-to-an-unknown-word` `narrow-below-taken-away` `escape-tells-the-button-closed` `a-link-tells-the-button-closed` `just-above-the-default` `at-the-default` `just-below-the-default` `just-below-a-given-width` `at-a-given-width` `a-width-that-is-no-number-is-narrow-at-799` `a-width-that-is-no-number-is-wide-at-801` `narrow-below-changed` `the-navigation-scrolls-by-itself-and-stays` `nav-place-side` `nav-place-header` `nav-place-header-when-narrow` `nav-place-unknown` `nav-place-changed` `a-nav-label-names-button-and-drawer` `the-controls-stay-in-the-header-when-narrow` `the-button-is-told-closed-and-open` `the-drawer-holds-the-reader` `a-link-closes-the-drawer` | the rest of DW-1 to DW-5: graded by the drawer's own cases |
| AS-4 | `wide-to-narrow-and-back` `narrow-to-wide-and-back` `open-drawer-when-it-becomes-wide` `the-focus-in-the-drawer-stays-when-wide` `closed-again-after-wide-and-narrow` `the-focus-in-the-navigation-goes-to-the-button` `the-focus-elsewhere-stays-when-narrow` `the-focus-elsewhere-stays-when-wide` `the-focus-on-the-button-goes-into-the-navigation` `the-focus-on-the-drawer-title-goes-into-the-navigation` `the-focus-on-close-goes-into-the-navigation` `the-focus-goes-into-a-navigation-in-the-header` `the-focus-from-the-drawer-goes-to-a-thing-in-sight` `the-focus-from-the-button-goes-to-a-thing-in-sight` `with-nothing-in-sight-the-navigation-shows-the-focus` | |
| AS-5 | `the-header-stays` `scroll-header-lets-it-scroll` `scroll-header-added` `scroll-header-taken-away` `the-focus-is-not-under-the-header` `the-focus-is-not-under-the-header-with-a-padding-of-the-page` `a-link-target-is-not-under-the-header` `a-link-target-is-not-under-the-header-with-a-padding-of-the-page` `a-link-target-is-not-under-a-header-that-stays-again` `a-link-target-is-not-under-a-header-that-is-low-again` `a-link-target-is-not-under-a-header-that-comes-later` `a-link-target-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page` `a-link-target-is-not-under-a-header-that-is-low-again-with-a-padding-of-the-page` `a-link-target-is-not-under-a-header-that-comes-later-with-a-padding-of-the-page` `the-focus-is-not-under-a-header-that-stays-again-with-a-padding-of-the-page` `the-focus-is-not-under-a-header-that-is-low-again` `the-focus-is-not-under-a-header-that-comes-later` `the-focus-after-a-link-is-not-under-the-header` `the-page-gets-its-scroll-padding-back` `no-scroll-padding-is-left-behind` `scroll-header-sets-nothing` `the-scroll-padding-follows-the-header` | |
| AS-6 | `without-script` `without-script-in-a-small-window` | |
| AS-7 | `long-words-when-wide` `long-words-in-the-drawer` `a-tall-header-scrolls-away` `a-low-header-stays` `a-header-that-grows-goes` `a-header-that-shrinks-stays-again` `the-window-shrinks-and-the-header-settles` `a-header-stays-again-when-the-window-grows` | print (the header is not on each printed page): a person looks at the print preview |
| PP-3 | | that the page hides nothing: the page's duty |
| PP-4 | `large-enough-to-press` | |
| PP-5 | `colours-come-from-named-values` | contrast and dark pages: a person looks |
| Named parts | `the-part-names-for-styling` | |
