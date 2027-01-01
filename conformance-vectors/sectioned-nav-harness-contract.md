# Sectioned navigation: how to grade an implementation

Suite: `sectioned-nav.vectors.ts`, rules SN-1 to SN-7 of the Sectioned Nav page, with the rules that they take over:
RV-6 (links) and RV-10 (text is text) of the Record Table page, and PP-3 to PP-5 of the Badge page. A case asks only for
what a reader or a page can observe. It never asks for class names or a markup shape.

## Words

The **part** is one navigation. It draws the page's **sections**, each known by its `id`. A section may have a
**head**: the thing with its words that the reader presses to open or close it. A section holds **entries**, one for each
of its links: words that are a link, or words without a link. An entry may have a **note**: a few more words for it.
**Open** means that the entries of a section are there; **closed** means they are not. The **present page** is the one
entry that the page marks with `current`. **Seen** means drawn where a reader can see it. **Told** means given to
assistive technology.

A **head** is named `head:` and the `id` of the section whose `label` the head shows; `head:?` when no section of the
case has those words. An **entry** is named by the `id` of its section, `/`, its place among the links of that section
counted from 1, `:`, and the words that are drawn for it, for example `docs/2:API`. These names are used in steps and in
what a driver returns.

The page stands at `https://site.example/app/page`. Around the part it has something before it that can take the focus
and something after it.

## Steps

After every step, and after `render`, the driver waits until the part is drawn and the page's turn has ended.

- `render`: build one navigation and wait until it is drawn. `attributes` are its settings; `sections` is its property
  `sections`. Set both before the part is connected. The focus is before the part.
  - `second`: a second navigation, with its own `attributes` and `sections`, follows the first.
  - `cancels: true`: the page's own handler cancels every click on a link of the part (`preventDefault`).
  - `around`: the page listens on something of its own around the part for `section-toggle` and for keys. With
    `"cancels"` it also cancels each `section-toggle` it hears there; with `"listens"` it only listens.
  - `inside: "dialog"`: the part stands in something of the page that `Escape` closes, and that is open.
  - `room: "narrow"`: the part stands in a place, in a window of the same width, that is much narrower than the longest
    word of the case needs (320 CSS pixels, or the platform's small screen).
  - `theme: true`: the page's theme sets every colour name that the parts share (PP-5) to a colour that nothing else on
    the page has.
- `set`: the page sets the property `sections` of the first navigation to these.
- `setLabel`: the page sets the setting `label` of the first navigation to `to`.
- `press`: press with a pointer on `on`, a head or an entry, of the first navigation, or with `nav: 1` of the second.
  `held` is a modifier held down with it; `Control` stands for whatever the platform uses to open a link in a new tab. A
  thing that is not seen is still tried, and then nothing happens.
- `focusOn`: the reader moves the focus to the head or entry `on`, without pressing it.
- `key`: press that key once where the focus is: `Enter`, `Space` or `Escape`.
- `tabThrough`: the reader puts the focus before the part and presses `Tab` until it is after the part. It also ends
  after 50 presses, or when something has the focus for the second time; `reached` then holds what was met, with `stuck`
  at the end.
- `mark`: the driver keeps hold of the elements that draw the heads and entries now.
- `read`: note now, for `readings`, the keys named in `of`.

A step that the platform does not allow is still tried, and then does nothing. A link that is followed is noted by the
driver, which keeps the page as it is.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`. Where a part says something about itself (a property, a state), the driver also reads what is drawn
and what assistive technology is given; where they differ, it returns what is drawn or told as the row says. Prove the
driver first: for each key, one sample that breaks that key MUST fail. A key is read from the first navigation unless its
row says more. Lists stand in the order drawn.

| Key | The driver returns |
|---|---|
| `landmark` | the accessible name of the navigation landmark of the part; empty: a landmark with no name; `null`: no landmark |
| `landmarkCount` | how many navigation landmarks the part is told as, or holds |
| `warned` | whether the developer has been given a warning about a navigation of the case since it was built |
| `inWarnings` | the addresses of the case's links, and the user names and passwords in them, both as they stand in the address and decoded (each `%20` a blank, and so on), that some warning holds |
| `shown` | the names of the heads and entries that are seen, in the order seen |
| `told` | the names of the heads and entries that assistive technology is given, in order |
| `linked` | for each entry that is seen and is a link, its name to the full address that following it would use |
| `buttonsTold` | the `id` of each section whose head is told as a button |
| `expanded` | the `id` of each section whose head is told to be open |
| `toldClosed` | the `id` of each section whose head is told to be closed; a head that says neither is in neither list |
| `headWords` | the words seen on each head, without its sign of open or closed and without what it says of the present page |
| `headSays` | the `id` of each section whose head says, both seen (a word or a sign) and told, that the present page is inside: more than the same head shows and tells when the present page is elsewhere |
| `notesSeen` | for each entry whose note is seen beside it, its name to the words of the note |
| `notesTold` | for each entry whose note is told with it (in its name or description), its name to the words of the note |
| `currentTold` | the names of the entries that are told as the present page |
| `currentMarked` | the names of the entries that are seen as the present page by more than colour |
| `events` | each `section-toggle` event of the part that reached the page, in order, each as its `id` and `open` (on the web, in `detail`), any other event of the part by its name; two that are equal are two entries |
| `openAtEvent` | for each of those events, in order, whether the head of its section was told to be open when the page got it |
| `aroundEvents` | the `section-toggle` events heard by the listener of `around`, each as its `id` and `open` |
| `cancelTook` | for each of those, whether the event says that it is cancelled after the listener has tried to cancel it |
| `clicks` | the names of the entries of each click that the page's click handler got on a link of the part, in order |
| `cancelledBefore` | the names of the entries of the clicks that were already cancelled when the page's handler got them |
| `followed` | each link that was followed, in order: its name, with ` in a new tab` after it when it opened in one |
| `focused` | what has the focus: the name of a head or entry, `before`, `after`, or `null` for nothing |
| `reached` | the names of what took the focus in the last `tabThrough`, in order, between before and after; `stuck` last when it did not get to after |
| `keysLeft` | for each `Escape` pressed, in order, whether the part left it to the browser: it neither cancelled it nor acted on it |
| `pageHeard` | the keys that reached the page's listener of `around`, in order |
| `outerOpen` | whether the thing that the part stands in is still open |
| `stillThere` | the names, in the order seen now, of all the heads and entries shown now and drawn by the very same element that drew the same thing at the last `mark` (a head: of the same section; an entry: of the same section, words and address) |
| `second` | `expanded` and `shown` of the second navigation |
| `sideways` | whether the page can be scrolled sideways |
| `inPlace` | whether everything that the part draws is within the left and right edges of the place that the page gives it |
| `cutOff` | the words (of heads, entries and notes) that are not seen whole |
| `fetched` | the addresses of the case's links that the built page asked the network for since the case started |
| `smallTargets` | the names of the heads and links seen whose area that takes a press is smaller than 24 by 24 CSS pixels (or the platform's own unit) and that no exception of WCAG 2.5.8 allows |
| `ownColours` | the names of the heads and entries whose words are drawn in a colour that no named value of the theme set |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

`inWarnings`, `focused`, `reached`, `shown`, `sideways`, `inPlace`, `cutOff`, `smallTargets`, `ownColours`, `currentMarked`
and the keys that need a pointer or `Tab` need a real browser or a screen; a person may have to look for `currentMarked`
and `headSays`. On a platform without a web page, a driver maps a landmark, a button, a link and an event to what that
platform has. A case with a key that a driver cannot read is reported as incomplete, with the name of each such key, and
never as passed. The same holds for a case with a step that a driver cannot take.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail exactly the keys of a line in the case of that
line, and MUST pass every case for which it has no line. The case names are short for `sectioned-nav/sections/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| gives no landmark | `a-named-navigation` | `landmark` `landmarkCount` |
| gives no landmark | `a-navigation-without-a-label` | `landmark` `landmarkCount` |
| gives no landmark | `markup-stays-words` | `landmark` |
| gives no landmark | `the-label-changes` | `readings` `landmark` |
| does not name the landmark | `a-named-navigation` | `landmark` |
| does not name the landmark | `markup-stays-words` | `landmark` |
| does not name the landmark | `the-label-changes` | `readings` `landmark` |
| names the landmark in its own words | `a-named-navigation` | `landmark` |
| names the landmark in its own words | `a-navigation-without-a-label` | `landmark` |
| names the landmark in its own words | `markup-stays-words` | `landmark` |
| names the landmark in its own words | `the-label-changes` | `readings` `landmark` |
| makes a landmark of each section | `a-named-navigation` | `landmarkCount` |
| makes a landmark of each section | `a-navigation-without-a-label` | `landmarkCount` |
| does not warn about a missing label | `a-navigation-without-a-label` | `warned` |
| warns about a label that is there | `a-named-navigation` | `warned` |
| warns about a label that is there | `order-of-the-content` | `warned` |
| warns about a label that is there | `an-id-with-a-blank` | `warned` |
| warns about a label that is there | `two-navigations-with-the-same-ids` | `warned` |
| warns about a label that is there | `full-and-relative-addresses` | `warned` |
| warns about a label that is there | `a-link-without-an-address` | `warned` |
| warns about a label that is there | `the-present-page` | `warned` |
| draws the sections in reverse order | `order-of-the-content` | `shown` `told` `headWords` `buttonsTold` `expanded` |
| draws the sections in reverse order | `a-section-without-a-head` | `shown` `told` `reached` |
| draws the sections in reverse order | `a-section-loses-its-links` | `readings` |
| draws the sections in reverse order | `two-sections-with-one-id` | `shown` `headWords` |
| draws the sections in reverse order | `an-id-with-a-blank` | `shown` |
| draws the sections in reverse order | `opening-one-leaves-the-others` | `expanded` `shown` |
| draws the sections in reverse order | `links-of-a-closed-section` | `shown` `told` `reached` |
| draws the sections in reverse order | `two-present-pages-in-two-sections` | `currentTold` `currentMarked` `expanded` `shown` |
| draws the sections in reverse order | `the-present-page-moves-into-a-section` | `expanded` |
| draws the sections in reverse order | `the-present-page-moves-into-a-section-the-reader-closed` | `expanded` |
| draws the sections in reverse order | `sections-in-a-new-order` | `expanded` `shown` |
| draws the sections in reverse order | `a-new-section-between-two` | `shown` `stillThere` |
| draws the sections in reverse order | `the-same-sections-set-again` | `shown` `stillThere` |
| draws the sections in reverse order | `one-link-of-two-reworded` | `shown` `stillThere` |
| draws the sections in reverse order | `a-focused-link-goes` | `shown` |
| draws the sections in reverse order | `a-focused-link-goes-from-a-section-without-a-head` | `shown` `focused` |
| draws the sections in reverse order | `focus-stays-on-a-head` | `shown` |
| draws the sections in reverse order | `the-focused-head-goes` | `shown` `focused` |
| draws the sections in reverse order | `the-section-of-the-focused-link-goes` | `shown` `focused` |
| draws the sections in reverse order | `large-enough-to-press` | `shown` |
| draws the sections in reverse order | `colours-come-from-named-values` | `shown` |
| draws the sections in reverse order | `a-new-section-that-says-open` | `expanded` `shown` |
| draws the sections in reverse order | `focus-stays-on-a-reworded-head` | `headWords` |
| puts the sections without a head first | `order-of-the-content` | `shown` `told` |
| puts the sections without a head first | `a-focused-link-goes-from-a-section-without-a-head` | `shown` `focused` |
| draws a head for a section without a label | `order-of-the-content` | `shown` `told` `headWords` `buttonsTold` |
| draws a head for a section without a label | `a-section-without-a-head` | `shown` `told` `headWords` `buttonsTold` `reached` |
| draws a head for a section without a label | `a-focused-link-goes-from-a-section-without-a-head` | `shown` `focused` |
| draws a head for a section without a label | `the-section-of-the-focused-link-goes` | `shown` `focused` |
| draws a head for a section without a label | `escape-in-a-section-without-a-head` | `shown` `focused` |
| draws no head at all | `order-of-the-content` | `shown` `told` `headWords` `buttonsTold` `expanded` |
| draws no head at all | `a-section-without-a-head` | `shown` `told` `headWords` `buttonsTold` `reached` |
| draws no head at all | `a-section-loses-its-links` | `readings` `shown` `buttonsTold` |
| draws no head at all | `without-open-a-section-starts-closed` | `toldClosed` `shown` `told` |
| draws no head at all | `with-open-a-section-starts-open` | `expanded` `shown` `told` |
| draws no head at all | `two-sections-with-one-id` | `shown` `headWords` |
| draws no head at all | `an-id-with-a-blank` | `expanded` `events` `shown` |
| draws no head at all | `a-note-of-a-link` | `shown` |
| draws no head at all | `markup-stays-words` | `headWords` `shown` |
| draws no head at all | `two-navigations-with-the-same-ids` | `expanded` `second` |
| draws no head at all | `opening-in-the-second-navigation` | `second` |
| draws no head at all | `an-address-with-a-script-scheme` | `shown` `reached` |
| draws no head at all | `an-address-with-another-scheme` | `shown` |
| draws no head at all | `an-address-with-a-user-name` | `shown` |
| draws no head at all | `an-address-with-a-password` | `shown` |
| draws no head at all | `a-link-without-an-address` | `shown` `reached` |
| draws no head at all | `a-press-opens-a-section` | `expanded` `shown` `told` `events` `openAtEvent` `aroundEvents` `cancelTook` |
| draws no head at all | `a-press-closes-a-section` | `readings` `toldClosed` `shown` `told` `reached` `events` `openAtEvent` |
| draws no head at all | `enter-opens-a-section` | `expanded` `events` `openAtEvent` `shown` `told` `reached` |
| draws no head at all | `enter-closes-a-section` | `readings` `toldClosed` `shown` `told` `reached` `events` |
| draws no head at all | `space-opens-a-section` | `expanded` `events` `shown` `told` `reached` |
| draws no head at all | `space-closes-a-section` | `readings` `toldClosed` `shown` `told` `reached` `events` |
| draws no head at all | `two-presses-two-events` | `events` `openAtEvent` |
| draws no head at all | `opening-one-leaves-the-others` | `expanded` `shown` `events` |
| draws no head at all | `links-of-a-closed-section` | `shown` `told` `reached` |
| draws no head at all | `escape-in-a-link` | `expanded` |
| draws no head at all | `escape-on-an-open-head` | `expanded` `focused` |
| draws no head at all | `escape-on-a-closed-head` | `focused` |
| draws no head at all | `escape-reaches-the-drawer` | `expanded` |
| draws no head at all | `two-present-pages-in-two-sections` | `expanded` `shown` |
| draws no head at all | `the-section-of-the-present-page-starts-open` | `expanded` `shown` |
| draws no head at all | `the-present-page-moves-into-a-section` | `readings` `expanded` |
| draws no head at all | `the-present-page-moves-into-a-section-the-reader-closed` | `readings` `expanded` `events` |
| draws no head at all | `the-present-page-comes` | `expanded` |
| draws no head at all | `the-present-page-moves-within-a-closed-section` | `readings` `events` |
| draws no head at all | `a-closed-head-says-that-the-page-is-inside` | `headSays` `events` |
| draws no head at all | `opening-again-ends-the-word` | `readings` `expanded` |
| draws no head at all | `the-present-page-leaves-a-closed-section` | `readings` `expanded` |
| draws no head at all | `the-present-page-goes-away` | `readings` |
| draws no head at all | `the-same-present-page-set-again` | `headWords` `headSays` `events` |
| draws no head at all | `opened-by-the-reader-and-the-page-says-closed` | `expanded` `headWords` `shown` `events` |
| draws no head at all | `closed-by-the-reader-and-the-page-says-open` | `headWords` `shown` `events` |
| draws no head at all | `open-counts-only-at-the-start` | `headWords` `shown` |
| draws no head at all | `sections-in-a-new-order` | `expanded` `shown` `events` |
| draws no head at all | `a-new-section-between-two` | `shown` `expanded` `stillThere` |
| draws no head at all | `the-same-sections-set-again` | `shown` `expanded` `stillThere` |
| draws no head at all | `one-link-of-two-reworded` | `shown` `stillThere` |
| draws no head at all | `focus-stays-on-its-link` | `shown` |
| draws no head at all | `a-focused-link-goes` | `shown` `focused` |
| draws no head at all | `a-focused-link-goes-from-a-section-without-a-head` | `shown` `focused` |
| draws no head at all | `a-focused-link-moves-to-another-section` | `focused` |
| draws no head at all | `a-focused-link-is-refused` | `focused` |
| draws no head at all | `focus-stays-on-a-head` | `shown` `focused` |
| draws no head at all | `the-focused-head-goes` | `shown` `focused` |
| draws no head at all | `the-section-of-the-focused-link-goes` | `shown` |
| draws no head at all | `a-long-word-in-a-link` | `shown` |
| draws no head at all | `a-long-word-in-a-head` | `headWords` |
| draws no head at all | `large-enough-to-press` | `shown` |
| draws no head at all | `colours-come-from-named-values` | `shown` |
| draws no head at all | `an-address-refused-when-set-anew` | `shown` |
| draws no head at all | `markup-in-words-without-a-link` | `shown` |
| draws no head at all | `the-present-page-comes-into-a-section-the-reader-closed` | `expanded` `events` |
| draws no head at all | `a-new-section-that-says-open` | `expanded` `shown` |
| draws no head at all | `focus-stays-on-a-reworded-head` | `headWords` `focused` |
| does not tell a head as a button | `order-of-the-content` | `buttonsTold` |
| does not tell a head as a button | `a-section-without-a-head` | `buttonsTold` |
| does not tell a head as a button | `a-section-loses-its-links` | `buttonsTold` |
| does not tell whether a section is open | `order-of-the-content` | `expanded` |
| does not tell whether a section is open | `with-open-a-section-starts-open` | `expanded` |
| does not tell whether a section is open | `an-id-with-a-blank` | `expanded` |
| does not tell whether a section is open | `two-navigations-with-the-same-ids` | `expanded` |
| does not tell whether a section is open | `opening-in-the-second-navigation` | `second` |
| does not tell whether a section is open | `a-press-opens-a-section` | `expanded` |
| does not tell whether a section is open | `a-press-closes-a-section` | `readings` `toldClosed` |
| does not tell whether a section is open | `enter-opens-a-section` | `expanded` |
| does not tell whether a section is open | `space-opens-a-section` | `expanded` |
| does not tell whether a section is open | `opening-one-leaves-the-others` | `expanded` |
| does not tell whether a section is open | `escape-in-a-link` | `expanded` |
| does not tell whether a section is open | `escape-on-an-open-head` | `expanded` |
| does not tell whether a section is open | `escape-reaches-the-drawer` | `expanded` |
| does not tell whether a section is open | `two-present-pages-in-two-sections` | `expanded` |
| does not tell whether a section is open | `the-section-of-the-present-page-starts-open` | `expanded` |
| does not tell whether a section is open | `the-present-page-moves-into-a-section` | `readings` `expanded` |
| does not tell whether a section is open | `the-present-page-moves-into-a-section-the-reader-closed` | `readings` `expanded` |
| does not tell whether a section is open | `the-present-page-comes` | `expanded` |
| does not tell whether a section is open | `opening-again-ends-the-word` | `expanded` |
| does not tell whether a section is open | `the-present-page-leaves-a-closed-section` | `expanded` |
| does not tell whether a section is open | `opened-by-the-reader-and-the-page-says-closed` | `expanded` |
| does not tell whether a section is open | `sections-in-a-new-order` | `expanded` |
| does not tell whether a section is open | `a-new-section-between-two` | `expanded` |
| does not tell whether a section is open | `the-same-sections-set-again` | `expanded` |
| does not tell whether a section is open | `the-present-page-comes-into-a-section-the-reader-closed` | `expanded` |
| does not tell whether a section is open | `a-new-section-that-says-open` | `expanded` |
| draws a section without links | `a-section-loses-its-links` | `shown` `buttonsTold` |
| keeps the links of a section that lost them | `a-section-loses-its-links` | `shown` `buttonsTold` |
| starts a section without open as open | `a-section-without-a-head` | `shown` `told` `reached` `expanded` |
| starts a section without open as open | `without-open-a-section-starts-closed` | `expanded` `toldClosed` `shown` `told` |
| starts a section without open as open | `an-id-with-a-blank` | `expanded` `events` `shown` |
| starts a section without open as open | `two-navigations-with-the-same-ids` | `expanded` `second` |
| starts a section without open as open | `opening-in-the-second-navigation` | `expanded` `second` |
| starts a section without open as open | `a-press-opens-a-section` | `expanded` `shown` `told` `events` `openAtEvent` `aroundEvents` |
| starts a section without open as open | `enter-opens-a-section` | `expanded` `events` `openAtEvent` `shown` `told` `reached` |
| starts a section without open as open | `space-opens-a-section` | `expanded` `events` `shown` `told` `reached` |
| starts a section without open as open | `two-presses-two-events` | `expanded` `events` `openAtEvent` |
| starts a section without open as open | `opening-one-leaves-the-others` | `expanded` `toldClosed` `shown` `events` |
| starts a section without open as open | `links-of-a-closed-section` | `shown` `told` `reached` |
| starts a section without open as open | `escape-on-a-closed-head` | `expanded` |
| starts a section without open as open | `two-present-pages-in-two-sections` | `expanded` `shown` |
| starts a section without open as open | `the-present-page-moves-into-a-section` | `readings` |
| starts a section without open as open | `the-present-page-comes` | `readings` |
| starts a section without open as open | `a-closed-head-says-that-the-page-is-inside` | `expanded` |
| starts a section without open as open | `open-counts-only-at-the-start` | `expanded` `shown` |
| starts a section without open as open | `sections-in-a-new-order` | `expanded` `shown` `events` |
| starts a section without open as open | `a-new-section-between-two` | `shown` `expanded` `stillThere` |
| starts a section without open as open | `the-same-sections-set-again` | `shown` `expanded` `stillThere` |
| starts a section without open as open | `one-link-of-two-reworded` | `shown` `stillThere` |
| starts a section without open as open | `focus-stays-on-a-head` | `shown` |
| starts a section without open as open | `the-focused-head-goes` | `shown` |
| starts a section without open as open | `large-enough-to-press` | `shown` |
| starts a section without open as open | `colours-come-from-named-values` | `shown` |
| does not take open | `order-of-the-content` | `shown` `told` `expanded` |
| does not take open | `a-section-loses-its-links` | `readings` `shown` |
| does not take open | `with-open-a-section-starts-open` | `expanded` `shown` `told` |
| does not take open | `two-sections-with-one-id` | `shown` |
| does not take open | `a-note-of-a-link` | `notesSeen` `notesTold` `shown` |
| does not take open | `markup-stays-words` | `shown` `notesSeen` |
| does not take open | `a-press-follows-a-link` | `clicks` `followed` |
| does not take open | `enter-follows-a-link` | `clicks` `followed` |
| does not take open | `a-held-key-opens-a-new-tab` | `followed` |
| does not take open | `the-page-cancels-a-click` | `clicks` |
| does not take open | `full-and-relative-addresses` | `linked` |
| does not take open | `an-address-with-a-script-scheme` | `shown` `linked` `reached` |
| does not take open | `an-address-with-another-scheme` | `shown` `linked` |
| does not take open | `an-address-with-a-user-name` | `shown` `linked` |
| does not take open | `an-address-with-a-password` | `shown` `linked` |
| does not take open | `a-link-without-an-address` | `shown` `linked` `reached` |
| does not take open | `a-press-closes-a-section` | `readings` `expanded` `toldClosed` `shown` `told` `reached` `events` `openAtEvent` |
| does not take open | `enter-closes-a-section` | `readings` `expanded` `toldClosed` `shown` `told` `reached` `events` |
| does not take open | `space-closes-a-section` | `readings` `expanded` `toldClosed` `shown` `told` `reached` `events` |
| does not take open | `opening-one-leaves-the-others` | `expanded` `toldClosed` `shown` |
| does not take open | `links-of-a-closed-section` | `shown` `told` `reached` |
| does not take open | `escape-in-a-link` | `expanded` `focused` |
| does not take open | `escape-on-an-open-head` | `expanded` |
| does not take open | `escape-reaches-the-drawer` | `expanded` |
| does not take open | `the-present-page-moves-into-a-section-the-reader-closed` | `readings` `events` |
| does not take open | `closed-by-the-reader-and-the-page-says-open` | `expanded` `shown` `events` |
| does not take open | `sections-in-a-new-order` | `expanded` `shown` |
| does not take open | `a-new-section-between-two` | `shown` `expanded` `stillThere` |
| does not take open | `the-same-sections-set-again` | `shown` `expanded` `stillThere` |
| does not take open | `one-link-of-two-reworded` | `shown` `stillThere` |
| does not take open | `focus-stays-on-its-link` | `shown` `focused` |
| does not take open | `focus-follows-the-address` | `focused` |
| does not take open | `focus-follows-the-words-when-the-address-changes` | `linked` `focused` |
| does not take open | `two-links-with-one-address` | `focused` |
| does not take open | `a-focused-link-goes` | `shown` `focused` |
| does not take open | `a-focused-link-goes-from-a-section-without-a-head` | `shown` |
| does not take open | `a-focused-link-moves-to-another-section` | `focused` |
| does not take open | `a-focused-link-is-refused` | `focused` `linked` |
| does not take open | `focus-stays-on-a-head` | `shown` |
| does not take open | `the-focused-head-goes` | `shown` |
| does not take open | `the-section-of-the-focused-link-goes` | `shown` `focused` |
| does not take open | `a-long-word-in-a-link` | `shown` |
| does not take open | `large-enough-to-press` | `shown` |
| does not take open | `colours-come-from-named-values` | `shown` |
| does not take open | `an-address-refused-when-set-anew` | `shown` `linked` |
| does not take open | `markup-in-words-without-a-link` | `shown` `notesSeen` `notesTold` |
| does not take open | `the-present-page-comes-into-a-section-the-reader-closed` | `readings` `events` |
| does not take open | `a-new-section-that-says-open` | `expanded` `shown` |
| does not take open | `a-long-word-in-a-note` | `notesSeen` |
| draws both sections of one id | `two-sections-with-one-id` | `shown` `headWords` |
| takes the last of two sections with one id | `two-sections-with-one-id` | `shown` `headWords` |
| does not warn about one id twice | `two-sections-with-one-id` | `warned` |
| cuts an id at a blank | `an-id-with-a-blank` | `expanded` `events` `shown` `warned` |
| drops the notes | `a-note-of-a-link` | `notesSeen` `notesTold` |
| drops the notes | `markup-stays-words` | `notesSeen` |
| drops the notes | `markup-in-words-without-a-link` | `notesSeen` `notesTold` |
| drops the notes | `a-long-word-in-a-note` | `notesSeen` |
| does not tell the notes | `a-note-of-a-link` | `notesTold` |
| does not tell the notes | `markup-in-words-without-a-link` | `notesTold` |
| reads the name as markup | `markup-stays-words` | `landmark` |
| reads a section label as markup | `markup-stays-words` | `headWords` `shown` |
| reads a link label as markup | `markup-stays-words` | `shown` `notesSeen` |
| reads a link label as markup | `markup-in-words-without-a-link` | `shown` `notesSeen` `notesTold` |
| reads a note as markup | `markup-stays-words` | `notesSeen` |
| reads a note as markup | `markup-in-words-without-a-link` | `notesSeen` `notesTold` |
| shares what is open between two navigations | `two-navigations-with-the-same-ids` | `second` |
| shares what is open between two navigations | `opening-in-the-second-navigation` | `expanded` |
| opens in the first navigation whatever is pressed | `opening-in-the-second-navigation` | `expanded` `second` |
| cancels the click of a link | `a-press-follows-a-link` | `cancelledBefore` `followed` |
| cancels the click of a link | `enter-follows-a-link` | `cancelledBefore` `followed` |
| cancels the click of a link | `a-held-key-opens-a-new-tab` | `followed` `cancelledBefore` |
| cancels the click of a link | `the-page-cancels-a-click` | `cancelledBefore` |
| sends an event for a press on a link | `a-press-follows-a-link` | `events` |
| sends an event for a press on a link | `a-held-key-opens-a-new-tab` | `events` |
| sends an event for a press on a link | `the-page-cancels-a-click` | `events` |
| follows a link that the page cancelled | `the-page-cancels-a-click` | `followed` |
| ignores the held key of a press | `a-held-key-opens-a-new-tab` | `followed` |
| does not follow a link at Enter | `enter-follows-a-link` | `clicks` `followed` |
| links an address of any scheme | `an-address-with-a-script-scheme` | `linked` `reached` `warned` |
| links an address of any scheme | `an-address-with-another-scheme` | `linked` `warned` |
| links an address of any scheme | `a-focused-link-is-refused` | `focused` `linked` |
| links an address of any scheme | `an-address-refused-when-set-anew` | `linked` `warned` |
| links an address with a user name | `an-address-with-a-user-name` | `linked` `warned` |
| links an address with a password | `an-address-with-a-password` | `linked` `warned` |
| refuses a relative address | `a-named-navigation` | `warned` |
| refuses a relative address | `order-of-the-content` | `warned` |
| refuses a relative address | `a-section-without-a-head` | `reached` |
| refuses a relative address | `an-id-with-a-blank` | `warned` |
| refuses a relative address | `two-navigations-with-the-same-ids` | `warned` |
| refuses a relative address | `a-press-follows-a-link` | `clicks` `followed` |
| refuses a relative address | `enter-follows-a-link` | `clicks` `followed` |
| refuses a relative address | `a-held-key-opens-a-new-tab` | `followed` |
| refuses a relative address | `the-page-cancels-a-click` | `clicks` |
| refuses a relative address | `full-and-relative-addresses` | `linked` `warned` |
| refuses a relative address | `an-address-with-a-script-scheme` | `linked` `reached` |
| refuses a relative address | `an-address-with-another-scheme` | `linked` |
| refuses a relative address | `an-address-with-a-user-name` | `linked` |
| refuses a relative address | `an-address-with-a-password` | `linked` |
| refuses a relative address | `a-link-without-an-address` | `linked` `reached` `warned` |
| refuses a relative address | `links-of-a-closed-section` | `reached` |
| refuses a relative address | `escape-in-a-link` | `focused` |
| refuses a relative address | `the-present-page` | `warned` |
| refuses a relative address | `focus-stays-on-its-link` | `focused` |
| refuses a relative address | `focus-follows-the-address` | `focused` |
| refuses a relative address | `focus-follows-the-words-when-the-address-changes` | `linked` `focused` |
| refuses a relative address | `two-links-with-one-address` | `focused` |
| refuses a relative address | `a-focused-link-goes` | `focused` |
| refuses a relative address | `a-focused-link-goes-from-a-section-without-a-head` | `focused` |
| refuses a relative address | `a-focused-link-moves-to-another-section` | `focused` |
| refuses a relative address | `a-focused-link-is-refused` | `focused` `linked` |
| refuses a relative address | `the-section-of-the-focused-link-goes` | `focused` |
| refuses a relative address | `an-address-refused-when-set-anew` | `linked` |
| refuses a relative address | `escape-in-a-section-without-a-head` | `focused` |
| refuses a relative address | `enter-opens-a-section` | `reached` |
| refuses a relative address | `space-opens-a-section` | `reached` |
| drops the words of a refused link | `an-address-with-a-script-scheme` | `shown` |
| drops the words of a refused link | `an-address-with-another-scheme` | `shown` |
| drops the words of a refused link | `an-address-with-a-user-name` | `shown` |
| drops the words of a refused link | `an-address-with-a-password` | `shown` |
| drops the words of a refused link | `a-link-without-an-address` | `shown` |
| drops the words of a refused link | `an-address-refused-when-set-anew` | `shown` |
| drops the words of a refused link | `markup-in-words-without-a-link` | `shown` `notesSeen` `notesTold` |
| does not warn about a refused address | `an-address-with-a-script-scheme` | `warned` |
| does not warn about a refused address | `an-address-with-another-scheme` | `warned` |
| does not warn about a refused address | `an-address-with-a-user-name` | `warned` |
| does not warn about a refused address | `an-address-with-a-password` | `warned` |
| does not warn about a refused address | `an-address-refused-when-set-anew` | `warned` |
| writes the refused address into the warning | `an-address-with-a-script-scheme` | `inWarnings` |
| writes the refused address into the warning | `an-address-with-another-scheme` | `inWarnings` |
| writes the refused address into the warning | `an-address-with-a-user-name` | `inWarnings` |
| writes the refused address into the warning | `an-address-with-a-password` | `inWarnings` |
| writes the refused address into the warning | `an-address-refused-when-set-anew` | `inWarnings` |
| writes the login of a refused address into the warning | `an-address-with-a-user-name` | `inWarnings` |
| writes the login of a refused address into the warning | `an-address-with-a-password` | `inWarnings` |
| makes a link of a link without an address | `a-link-without-an-address` | `linked` `reached` |
| makes a link of a link without an address | `a-press-on-words-without-a-link` | `clicks` `followed` |
| warns about a link without an address | `a-link-without-an-address` | `warned` |
| makes a Tab stop of words without a link | `an-address-with-a-script-scheme` | `reached` |
| makes a Tab stop of words without a link | `a-link-without-an-address` | `reached` |
| takes a press on words without a link | `a-press-on-words-without-a-link` | `clicks` `followed` |
| cannot open a section | `an-id-with-a-blank` | `expanded` `events` `shown` |
| cannot open a section | `two-navigations-with-the-same-ids` | `expanded` |
| cannot open a section | `opening-in-the-second-navigation` | `second` |
| cannot open a section | `a-press-opens-a-section` | `expanded` `shown` `told` `events` `openAtEvent` `aroundEvents` `cancelTook` |
| cannot open a section | `enter-opens-a-section` | `expanded` `events` `openAtEvent` `shown` `told` `reached` |
| cannot open a section | `space-opens-a-section` | `expanded` `events` `shown` `told` `reached` |
| cannot open a section | `two-presses-two-events` | `events` `openAtEvent` |
| cannot open a section | `opening-one-leaves-the-others` | `expanded` `toldClosed` `shown` `events` |
| cannot open a section | `the-present-page-moves-within-a-closed-section` | `currentTold` `headSays` `events` |
| cannot open a section | `opening-again-ends-the-word` | `headSays` `expanded` |
| cannot open a section | `opened-by-the-reader-and-the-page-says-closed` | `expanded` `shown` `events` |
| cannot open a section | `sections-in-a-new-order` | `expanded` `shown` `events` |
| cannot close a section | `a-press-closes-a-section` | `expanded` `toldClosed` `shown` `told` `reached` `events` `openAtEvent` |
| cannot close a section | `enter-closes-a-section` | `expanded` `toldClosed` `shown` `told` `reached` `events` |
| cannot close a section | `space-closes-a-section` | `expanded` `toldClosed` `shown` `told` `reached` `events` |
| cannot close a section | `two-presses-two-events` | `expanded` `events` `openAtEvent` |
| cannot close a section | `the-present-page-moves-into-a-section-the-reader-closed` | `readings` `events` |
| cannot close a section | `the-present-page-moves-within-a-closed-section` | `readings` `events` |
| cannot close a section | `a-closed-head-says-that-the-page-is-inside` | `headSays` `expanded` `events` |
| cannot close a section | `opening-again-ends-the-word` | `readings` |
| cannot close a section | `the-present-page-leaves-a-closed-section` | `readings` `expanded` |
| cannot close a section | `the-present-page-goes-away` | `readings` `expanded` |
| cannot close a section | `the-same-present-page-set-again` | `expanded` `headSays` `events` |
| cannot close a section | `closed-by-the-reader-and-the-page-says-open` | `expanded` `shown` `events` |
| cannot close a section | `the-present-page-comes-into-a-section-the-reader-closed` | `readings` `events` |
| takes only one press of a head | `two-presses-two-events` | `expanded` `events` `openAtEvent` |
| takes only one press of a head | `the-present-page-moves-within-a-closed-section` | `currentTold` `headSays` `events` |
| takes only one press of a head | `opening-again-ends-the-word` | `headSays` `expanded` |
| ignores Enter on a head | `enter-opens-a-section` | `expanded` `events` `openAtEvent` `shown` `told` `reached` |
| ignores Enter on a head | `enter-closes-a-section` | `expanded` `toldClosed` `shown` `told` `reached` `events` |
| ignores Space on a head | `space-opens-a-section` | `expanded` `events` `shown` `told` `reached` |
| ignores Space on a head | `space-closes-a-section` | `expanded` `toldClosed` `shown` `told` `reached` `events` |
| turns over twice at Space | `space-opens-a-section` | `expanded` `events` `shown` `told` `reached` |
| turns over twice at Space | `space-closes-a-section` | `expanded` `toldClosed` `shown` `told` `reached` `events` |
| sends no event | `an-id-with-a-blank` | `events` |
| sends no event | `a-press-opens-a-section` | `events` `openAtEvent` `aroundEvents` `cancelTook` |
| sends no event | `a-press-closes-a-section` | `events` `openAtEvent` |
| sends no event | `enter-opens-a-section` | `events` `openAtEvent` |
| sends no event | `enter-closes-a-section` | `events` |
| sends no event | `space-opens-a-section` | `events` |
| sends no event | `space-closes-a-section` | `events` |
| sends no event | `two-presses-two-events` | `events` `openAtEvent` |
| sends no event | `opening-one-leaves-the-others` | `events` |
| sends no event | `the-present-page-moves-into-a-section-the-reader-closed` | `events` |
| sends no event | `the-present-page-moves-within-a-closed-section` | `events` |
| sends no event | `a-closed-head-says-that-the-page-is-inside` | `events` |
| sends no event | `the-same-present-page-set-again` | `events` |
| sends no event | `opened-by-the-reader-and-the-page-says-closed` | `events` |
| sends no event | `closed-by-the-reader-and-the-page-says-open` | `events` |
| sends no event | `sections-in-a-new-order` | `events` |
| sends no event | `the-present-page-comes-into-a-section-the-reader-closed` | `events` |
| sends the event twice | `an-id-with-a-blank` | `events` |
| sends the event twice | `a-press-opens-a-section` | `events` `openAtEvent` `aroundEvents` `cancelTook` |
| sends the event twice | `a-press-closes-a-section` | `events` `openAtEvent` |
| sends the event twice | `enter-opens-a-section` | `events` `openAtEvent` |
| sends the event twice | `enter-closes-a-section` | `events` |
| sends the event twice | `space-opens-a-section` | `events` |
| sends the event twice | `space-closes-a-section` | `events` |
| sends the event twice | `two-presses-two-events` | `events` `openAtEvent` |
| sends the event twice | `opening-one-leaves-the-others` | `events` |
| sends the event twice | `the-present-page-moves-into-a-section-the-reader-closed` | `events` |
| sends the event twice | `the-present-page-moves-within-a-closed-section` | `events` |
| sends the event twice | `a-closed-head-says-that-the-page-is-inside` | `events` |
| sends the event twice | `the-same-present-page-set-again` | `events` |
| sends the event twice | `opened-by-the-reader-and-the-page-says-closed` | `events` |
| sends the event twice | `closed-by-the-reader-and-the-page-says-open` | `events` |
| sends the event twice | `sections-in-a-new-order` | `events` |
| sends the event twice | `the-present-page-comes-into-a-section-the-reader-closed` | `events` |
| sends the event before it turns over | `a-press-opens-a-section` | `openAtEvent` |
| sends the event before it turns over | `a-press-closes-a-section` | `openAtEvent` |
| sends the event before it turns over | `enter-opens-a-section` | `openAtEvent` |
| sends the event before it turns over | `two-presses-two-events` | `openAtEvent` |
| leaves the id out of the event | `an-id-with-a-blank` | `events` |
| leaves the id out of the event | `a-press-opens-a-section` | `events` `aroundEvents` |
| leaves the id out of the event | `a-press-closes-a-section` | `events` |
| leaves the id out of the event | `enter-opens-a-section` | `events` |
| leaves the id out of the event | `enter-closes-a-section` | `events` |
| leaves the id out of the event | `space-opens-a-section` | `events` |
| leaves the id out of the event | `space-closes-a-section` | `events` |
| leaves the id out of the event | `two-presses-two-events` | `events` |
| leaves the id out of the event | `opening-one-leaves-the-others` | `events` |
| leaves the id out of the event | `the-present-page-moves-into-a-section-the-reader-closed` | `events` |
| leaves the id out of the event | `the-present-page-moves-within-a-closed-section` | `events` |
| leaves the id out of the event | `a-closed-head-says-that-the-page-is-inside` | `events` |
| leaves the id out of the event | `the-same-present-page-set-again` | `events` |
| leaves the id out of the event | `opened-by-the-reader-and-the-page-says-closed` | `events` |
| leaves the id out of the event | `closed-by-the-reader-and-the-page-says-open` | `events` |
| leaves the id out of the event | `sections-in-a-new-order` | `events` |
| leaves the id out of the event | `the-present-page-comes-into-a-section-the-reader-closed` | `events` |
| tells the old state in the event | `an-id-with-a-blank` | `events` |
| tells the old state in the event | `a-press-opens-a-section` | `events` `aroundEvents` |
| tells the old state in the event | `a-press-closes-a-section` | `events` |
| tells the old state in the event | `enter-opens-a-section` | `events` |
| tells the old state in the event | `enter-closes-a-section` | `events` |
| tells the old state in the event | `space-opens-a-section` | `events` |
| tells the old state in the event | `space-closes-a-section` | `events` |
| tells the old state in the event | `two-presses-two-events` | `events` |
| tells the old state in the event | `opening-one-leaves-the-others` | `events` |
| tells the old state in the event | `the-present-page-moves-into-a-section-the-reader-closed` | `events` |
| tells the old state in the event | `the-present-page-moves-within-a-closed-section` | `events` |
| tells the old state in the event | `a-closed-head-says-that-the-page-is-inside` | `events` |
| tells the old state in the event | `the-same-present-page-set-again` | `events` |
| tells the old state in the event | `opened-by-the-reader-and-the-page-says-closed` | `events` |
| tells the old state in the event | `closed-by-the-reader-and-the-page-says-open` | `events` |
| tells the old state in the event | `sections-in-a-new-order` | `events` |
| tells the old state in the event | `the-present-page-comes-into-a-section-the-reader-closed` | `events` |
| does not let the event bubble | `a-press-opens-a-section` | `aroundEvents` `cancelTook` |
| lets the event be cancelled | `a-press-opens-a-section` | `cancelTook` |
| closes the others when one opens | `opening-one-leaves-the-others` | `expanded` `toldClosed` `shown` |
| closes the others when one opens | `sections-in-a-new-order` | `expanded` `shown` |
| keeps the links of a closed section in sight | `a-section-without-a-head` | `shown` |
| keeps the links of a closed section in sight | `without-open-a-section-starts-closed` | `shown` |
| keeps the links of a closed section in sight | `an-id-with-a-blank` | `shown` |
| keeps the links of a closed section in sight | `two-navigations-with-the-same-ids` | `second` |
| keeps the links of a closed section in sight | `a-press-closes-a-section` | `shown` |
| keeps the links of a closed section in sight | `links-of-a-closed-section` | `shown` |
| keeps the links of a closed section in sight | `two-present-pages-in-two-sections` | `shown` |
| keeps the links of a closed section in sight | `closed-by-the-reader-and-the-page-says-open` | `shown` |
| keeps the links of a closed section in sight | `open-counts-only-at-the-start` | `shown` |
| keeps the links of a closed section in sight | `sections-in-a-new-order` | `shown` |
| keeps the links of a closed section in sight | `a-new-section-between-two` | `shown` `stillThere` |
| keeps the links of a closed section in sight | `the-same-sections-set-again` | `shown` `stillThere` |
| keeps the links of a closed section in sight | `one-link-of-two-reworded` | `shown` `stillThere` |
| keeps the links of a closed section in sight | `focus-stays-on-a-head` | `shown` |
| keeps the links of a closed section in sight | `the-focused-head-goes` | `shown` |
| keeps the links of a closed section in sight | `large-enough-to-press` | `shown` |
| keeps the links of a closed section in sight | `colours-come-from-named-values` | `shown` |
| keeps the links of a closed section told | `a-section-without-a-head` | `told` |
| keeps the links of a closed section told | `without-open-a-section-starts-closed` | `told` |
| keeps the links of a closed section told | `a-press-closes-a-section` | `told` |
| keeps the links of a closed section told | `links-of-a-closed-section` | `told` |
| keeps the links of a closed section in the Tab order | `a-section-without-a-head` | `reached` |
| keeps the links of a closed section in the Tab order | `a-press-closes-a-section` | `reached` |
| keeps the links of a closed section in the Tab order | `links-of-a-closed-section` | `reached` |
| hides the links of a section without a head that is not open | `order-of-the-content` | `shown` `told` |
| hides the links of a section without a head that is not open | `a-section-without-a-head` | `shown` `told` `reached` |
| hides the links of a section without a head that is not open | `a-focused-link-goes-from-a-section-without-a-head` | `shown` `focused` |
| hides the links of a section without a head that is not open | `the-section-of-the-focused-link-goes` | `shown` `focused` |
| hides the links of a section without a head that is not open | `escape-in-a-section-without-a-head` | `shown` `focused` |
| makes one Tab stop of all links | `enter-follows-a-link` | `clicks` `followed` |
| makes one Tab stop of all links | `links-of-a-closed-section` | `reached` |
| makes one Tab stop of all links | `focus-stays-on-its-link` | `focused` |
| makes one Tab stop of all links | `focus-follows-the-address` | `focused` |
| makes one Tab stop of all links | `focus-follows-the-words-when-the-address-changes` | `focused` |
| makes one Tab stop of all links | `two-links-with-one-address` | `focused` |
| makes one Tab stop of all links | `a-focused-link-goes` | `focused` |
| makes one Tab stop of all links | `a-focused-link-goes-from-a-section-without-a-head` | `focused` |
| makes one Tab stop of all links | `a-focused-link-moves-to-another-section` | `focused` |
| makes one Tab stop of all links | `a-focused-link-is-refused` | `focused` |
| makes one Tab stop of all links | `the-section-of-the-focused-link-goes` | `focused` |
| skips the heads with Tab | `a-section-without-a-head` | `reached` |
| skips the heads with Tab | `an-address-with-a-script-scheme` | `reached` |
| skips the heads with Tab | `a-link-without-an-address` | `reached` |
| skips the heads with Tab | `a-press-closes-a-section` | `reached` |
| skips the heads with Tab | `links-of-a-closed-section` | `reached` |
| skips the heads with Tab | `a-focused-link-goes-from-a-section-without-a-head` | `focused` |
| skips the heads with Tab | `the-focused-head-goes` | `focused` |
| closes at Escape in a link | `escape-in-a-link` | `expanded` `keysLeft` `focused` `events` |
| closes at Escape in a link | `escape-reaches-the-drawer` | `outerOpen` `expanded` |
| closes at Escape on a head | `escape-on-an-open-head` | `expanded` `keysLeft` `events` |
| holds Escape back | `escape-in-a-link` | `keysLeft` |
| holds Escape back | `escape-on-an-open-head` | `keysLeft` |
| holds Escape back | `escape-on-a-closed-head` | `keysLeft` |
| holds Escape back | `escape-reaches-the-drawer` | `outerOpen` |
| holds Escape back | `escape-in-a-section-without-a-head` | `keysLeft` |
| keeps Escape from the page | `escape-in-a-link` | `pageHeard` |
| keeps Escape from the page | `escape-on-an-open-head` | `pageHeard` |
| keeps Escape from the page | `escape-on-a-closed-head` | `pageHeard` |
| keeps Escape from the page | `escape-reaches-the-drawer` | `outerOpen` |
| keeps Escape from the page | `escape-in-a-section-without-a-head` | `pageHeard` |
| takes the focus away at Escape | `escape-in-a-link` | `focused` |
| takes the focus away at Escape | `escape-on-an-open-head` | `focused` |
| takes the focus away at Escape | `escape-on-a-closed-head` | `focused` |
| takes the focus away at Escape | `escape-in-a-section-without-a-head` | `focused` |
| does not tell the present page | `the-present-page` | `currentTold` |
| does not tell the present page | `the-present-page-in-a-section-without-a-head` | `currentTold` |
| does not tell the present page | `two-present-pages-in-two-sections` | `currentTold` |
| does not tell the present page | `two-present-pages-in-one-section` | `currentTold` |
| does not tell the present page | `the-section-of-the-present-page-starts-open` | `currentTold` |
| does not tell the present page | `the-present-page-moves-into-a-section` | `currentTold` |
| does not tell the present page | `the-present-page-moves-into-a-section-the-reader-closed` | `currentTold` |
| does not tell the present page | `the-present-page-comes` | `currentTold` |
| does not tell the present page | `the-present-page-moves-within-a-closed-section` | `currentTold` |
| does not tell the present page | `the-present-page-leaves-a-closed-section` | `currentTold` |
| does not tell the present page | `the-present-page-comes-into-a-section-the-reader-closed` | `currentTold` |
| tells every marked link as present | `two-present-pages-in-one-section` | `currentTold` `currentMarked` |
| marks the present page by colour alone | `the-present-page` | `currentMarked` |
| marks the present page by colour alone | `the-present-page-in-a-section-without-a-head` | `currentMarked` |
| marks the present page by colour alone | `two-present-pages-in-two-sections` | `currentMarked` |
| marks the present page by colour alone | `two-present-pages-in-one-section` | `currentMarked` |
| marks the present page by colour alone | `the-present-page-moves-into-a-section` | `currentMarked` |
| takes the last of two present pages | `two-present-pages-in-two-sections` | `currentTold` `currentMarked` `expanded` `shown` |
| takes the last of two present pages | `two-present-pages-in-one-section` | `currentTold` `currentMarked` |
| does not warn about two present pages | `two-present-pages-in-two-sections` | `warned` |
| does not warn about two present pages | `two-present-pages-in-one-section` | `warned` |
| warns about one present page | `the-present-page` | `warned` |
| does not open the section of the present page at the start | `two-present-pages-in-two-sections` | `currentTold` `currentMarked` `expanded` `shown` |
| does not open the section of the present page at the start | `the-section-of-the-present-page-starts-open` | `expanded` `shown` `currentTold` `headSays` |
| does not open a section that the present page moves into | `the-present-page-moves-into-a-section` | `expanded` `currentTold` `currentMarked` `headSays` |
| does not open a section that the present page moves into | `the-present-page-moves-into-a-section-the-reader-closed` | `expanded` `currentTold` `headSays` |
| does not open a section that the present page moves into | `the-present-page-comes` | `expanded` `currentTold` |
| does not open a section that the present page moves into | `the-present-page-leaves-a-closed-section` | `headSays` `expanded` `currentTold` |
| does not open a section that the present page moves into | `the-present-page-comes-into-a-section-the-reader-closed` | `expanded` `currentTold` `headSays` |
| does not open a section that the reader closed when the present page moves in | `the-present-page-moves-into-a-section-the-reader-closed` | `expanded` `currentTold` `headSays` |
| does not open a section that the reader closed when the present page moves in | `the-present-page-comes-into-a-section-the-reader-closed` | `expanded` `currentTold` `headSays` |
| does not open when the present page comes from nowhere | `the-present-page-comes` | `expanded` `currentTold` |
| does not open when the present page comes from nowhere | `the-present-page-comes-into-a-section-the-reader-closed` | `expanded` `currentTold` `headSays` |
| opens a closed section at every move within it | `the-present-page-moves-within-a-closed-section` | `readings` `currentTold` `headSays` `events` |
| opens the section of the present page at every set anew | `the-present-page-moves-within-a-closed-section` | `readings` `currentTold` `headSays` `events` |
| opens the section of the present page at every set anew | `the-same-present-page-set-again` | `expanded` `headSays` |
| sends an event when it opens a section itself | `the-section-of-the-present-page-starts-open` | `events` |
| sends an event when it opens a section itself | `the-present-page-moves-into-a-section` | `events` |
| sends an event when it opens a section itself | `the-present-page-moves-into-a-section-the-reader-closed` | `events` |
| sends an event when it opens a section itself | `the-present-page-comes` | `events` |
| sends an event when it opens a section itself | `the-present-page-comes-into-a-section-the-reader-closed` | `events` |
| does not say that the present page is inside | `the-present-page-moves-within-a-closed-section` | `readings` |
| does not say that the present page is inside | `a-closed-head-says-that-the-page-is-inside` | `headSays` |
| does not say that the present page is inside | `opening-again-ends-the-word` | `readings` |
| does not say that the present page is inside | `the-present-page-leaves-a-closed-section` | `readings` |
| does not say that the present page is inside | `the-present-page-goes-away` | `readings` |
| does not say that the present page is inside | `the-same-present-page-set-again` | `headSays` |
| says that the present page is inside on an open head | `the-present-page` | `headSays` |
| says that the present page is inside on an open head | `the-section-of-the-present-page-starts-open` | `headSays` |
| says that the present page is inside on an open head | `the-present-page-moves-into-a-section` | `headSays` |
| says that the present page is inside on an open head | `the-present-page-moves-into-a-section-the-reader-closed` | `headSays` |
| says that the present page is inside on an open head | `the-present-page-moves-within-a-closed-section` | `headSays` |
| says that the present page is inside on an open head | `a-closed-head-says-that-the-page-is-inside` | `readings` |
| says that the present page is inside on an open head | `opening-again-ends-the-word` | `headSays` |
| says that the present page is inside on an open head | `the-present-page-leaves-a-closed-section` | `headSays` |
| says that the present page is inside on an open head | `the-present-page-comes-into-a-section-the-reader-closed` | `headSays` |
| goes on saying that the present page is inside after it has left | `the-present-page-moves-within-a-closed-section` | `headSays` |
| goes on saying that the present page is inside after it has left | `opening-again-ends-the-word` | `headSays` |
| goes on saying that the present page is inside after it has left | `the-present-page-leaves-a-closed-section` | `headSays` |
| goes on saying that the present page is inside after it has left | `the-present-page-goes-away` | `headSays` |
| does not follow sections set anew | `a-section-loses-its-links` | `shown` `buttonsTold` |
| does not follow sections set anew | `the-present-page-moves-into-a-section` | `expanded` `currentTold` `currentMarked` |
| does not follow sections set anew | `the-present-page-moves-into-a-section-the-reader-closed` | `expanded` `currentTold` |
| does not follow sections set anew | `the-present-page-comes` | `expanded` `currentTold` |
| does not follow sections set anew | `the-present-page-moves-within-a-closed-section` | `currentTold` |
| does not follow sections set anew | `the-present-page-leaves-a-closed-section` | `headSays` `expanded` `currentTold` |
| does not follow sections set anew | `the-present-page-goes-away` | `headSays` |
| does not follow sections set anew | `the-same-present-page-set-again` | `headWords` |
| does not follow sections set anew | `opened-by-the-reader-and-the-page-says-closed` | `headWords` |
| does not follow sections set anew | `closed-by-the-reader-and-the-page-says-open` | `headWords` |
| does not follow sections set anew | `open-counts-only-at-the-start` | `headWords` |
| does not follow sections set anew | `sections-in-a-new-order` | `expanded` `shown` |
| does not follow sections set anew | `a-new-section-between-two` | `shown` |
| does not follow sections set anew | `one-link-of-two-reworded` | `shown` `stillThere` |
| does not follow sections set anew | `focus-stays-on-its-link` | `shown` |
| does not follow sections set anew | `focus-follows-the-address` | `focused` |
| does not follow sections set anew | `focus-follows-the-words-when-the-address-changes` | `linked` `focused` |
| does not follow sections set anew | `two-links-with-one-address` | `focused` |
| does not follow sections set anew | `a-focused-link-goes` | `shown` `focused` |
| does not follow sections set anew | `a-focused-link-goes-from-a-section-without-a-head` | `shown` `focused` |
| does not follow sections set anew | `a-focused-link-moves-to-another-section` | `focused` |
| does not follow sections set anew | `a-focused-link-is-refused` | `focused` `linked` |
| does not follow sections set anew | `focus-stays-on-a-head` | `shown` |
| does not follow sections set anew | `the-focused-head-goes` | `shown` `focused` |
| does not follow sections set anew | `the-section-of-the-focused-link-goes` | `shown` `focused` |
| does not follow sections set anew | `an-address-refused-when-set-anew` | `shown` `linked` `warned` |
| does not follow sections set anew | `the-present-page-comes-into-a-section-the-reader-closed` | `expanded` `currentTold` |
| does not follow sections set anew | `a-new-section-that-says-open` | `expanded` `shown` |
| does not follow sections set anew | `focus-stays-on-a-reworded-head` | `headWords` |
| forgets what the reader opened | `the-present-page-moves-within-a-closed-section` | `readings` `currentTold` `headSays` `events` |
| forgets what the reader opened | `the-present-page-leaves-a-closed-section` | `expanded` |
| forgets what the reader opened | `the-present-page-goes-away` | `expanded` |
| forgets what the reader opened | `the-same-present-page-set-again` | `expanded` `headSays` |
| forgets what the reader opened | `opened-by-the-reader-and-the-page-says-closed` | `expanded` `shown` |
| forgets what the reader opened | `closed-by-the-reader-and-the-page-says-open` | `expanded` `shown` |
| forgets what the reader opened | `open-counts-only-at-the-start` | `expanded` `shown` |
| forgets what the reader opened | `sections-in-a-new-order` | `expanded` `shown` |
| takes the open of the page again | `the-present-page-moves-within-a-closed-section` | `readings` `currentTold` `headSays` `events` |
| takes the open of the page again | `the-present-page-leaves-a-closed-section` | `expanded` |
| takes the open of the page again | `the-present-page-goes-away` | `expanded` |
| takes the open of the page again | `the-same-present-page-set-again` | `expanded` `headSays` |
| takes the open of the page again | `opened-by-the-reader-and-the-page-says-closed` | `expanded` `shown` |
| takes the open of the page again | `closed-by-the-reader-and-the-page-says-open` | `expanded` `shown` |
| takes the open of the page again | `open-counts-only-at-the-start` | `expanded` `shown` |
| keeps what is open by the place of the section | `sections-in-a-new-order` | `expanded` `shown` |
| keeps what is open by the place of the section | `focus-stays-on-a-head` | `shown` |
| keeps what is open by the place of the section | `the-focused-head-goes` | `shown` |
| puts a new section at the end | `sections-in-a-new-order` | `shown` |
| puts a new section at the end | `a-new-section-between-two` | `shown` |
| puts a new section at the end | `focus-stays-on-a-head` | `shown` |
| puts a new section at the end | `the-focused-head-goes` | `shown` `focused` |
| puts a new section at the end | `the-section-of-the-focused-link-goes` | `shown` `focused` |
| builds everything anew | `a-new-section-between-two` | `stillThere` |
| builds everything anew | `the-same-sections-set-again` | `stillThere` |
| builds everything anew | `one-link-of-two-reworded` | `stillThere` |
| keeps elements by their place | `a-new-section-between-two` | `stillThere` |
| sends events when sections are set anew | `the-present-page-moves-into-a-section` | `events` |
| sends events when sections are set anew | `the-present-page-moves-into-a-section-the-reader-closed` | `events` |
| sends events when sections are set anew | `the-present-page-comes` | `events` |
| sends events when sections are set anew | `the-present-page-moves-within-a-closed-section` | `events` |
| sends events when sections are set anew | `the-same-present-page-set-again` | `events` |
| sends events when sections are set anew | `opened-by-the-reader-and-the-page-says-closed` | `events` |
| sends events when sections are set anew | `closed-by-the-reader-and-the-page-says-open` | `events` |
| sends events when sections are set anew | `open-counts-only-at-the-start` | `events` |
| sends events when sections are set anew | `sections-in-a-new-order` | `events` |
| sends events when sections are set anew | `the-same-sections-set-again` | `events` |
| sends events when sections are set anew | `the-present-page-comes-into-a-section-the-reader-closed` | `events` |
| sends events when sections are set anew | `a-new-section-that-says-open` | `events` |
| loses the focus when sections are set anew | `focus-stays-on-its-link` | `focused` |
| loses the focus when sections are set anew | `focus-follows-the-address` | `focused` |
| loses the focus when sections are set anew | `focus-follows-the-words-when-the-address-changes` | `focused` |
| loses the focus when sections are set anew | `two-links-with-one-address` | `focused` |
| loses the focus when sections are set anew | `a-focused-link-goes` | `focused` |
| loses the focus when sections are set anew | `a-focused-link-goes-from-a-section-without-a-head` | `focused` |
| loses the focus when sections are set anew | `a-focused-link-moves-to-another-section` | `focused` |
| loses the focus when sections are set anew | `a-focused-link-is-refused` | `focused` |
| loses the focus when sections are set anew | `focus-stays-on-a-head` | `focused` |
| loses the focus when sections are set anew | `the-focused-head-goes` | `focused` |
| loses the focus when sections are set anew | `the-section-of-the-focused-link-goes` | `focused` |
| loses the focus when sections are set anew | `focus-stays-on-a-reworded-head` | `focused` |
| keeps the focus by its place | `focus-follows-the-words-when-the-address-changes` | `focused` |
| keeps the focus by its place | `two-links-with-one-address` | `focused` |
| takes only a link with the same address | `focus-follows-the-words-when-the-address-changes` | `focused` |
| takes a link with the same words first | `focus-follows-the-address` | `focused` |
| takes the first of two links with one address | `two-links-with-one-address` | `focused` |
| goes to the first thing when a focused link goes | `a-focused-link-goes` | `focused` |
| goes to the first thing when a focused link goes | `a-focused-link-moves-to-another-section` | `focused` |
| goes to the first thing when a focused link goes | `a-focused-link-is-refused` | `focused` |
| leaves the focus nowhere when a link or head goes | `a-focused-link-goes` | `focused` |
| leaves the focus nowhere when a link or head goes | `a-focused-link-goes-from-a-section-without-a-head` | `focused` |
| leaves the focus nowhere when a link or head goes | `a-focused-link-moves-to-another-section` | `focused` |
| leaves the focus nowhere when a link or head goes | `a-focused-link-is-refused` | `focused` |
| leaves the focus nowhere when a link or head goes | `the-focused-head-goes` | `focused` |
| leaves the focus nowhere when a link or head goes | `the-section-of-the-focused-link-goes` | `focused` |
| keeps the focus by the address in any section | `a-focused-link-moves-to-another-section` | `focused` |
| goes to the first link rather than the first thing | `a-focused-link-goes-from-a-section-without-a-head` | `focused` |
| goes to the first link rather than the first thing | `the-focused-head-goes` | `focused` |
| moves the focus to the head at every set anew | `focus-stays-on-its-link` | `focused` |
| moves the focus to the head at every set anew | `focus-follows-the-address` | `focused` |
| moves the focus to the head at every set anew | `focus-follows-the-words-when-the-address-changes` | `focused` |
| moves the focus to the head at every set anew | `two-links-with-one-address` | `focused` |
| goes to the head that took the place of a gone head | `the-focused-head-goes` | `focused` |
| lets a long word push the page sideways | `a-long-word-in-a-link` | `sideways` |
| lets a long word push the page sideways | `a-long-word-in-a-head` | `sideways` |
| lets a long word push the page sideways | `a-long-word-in-a-note` | `sideways` |
| lets a long word leave its place | `a-long-word-in-a-link` | `inPlace` |
| lets a long word leave its place | `a-long-word-in-a-head` | `inPlace` |
| lets a long word leave its place | `a-long-word-in-a-note` | `inPlace` |
| cuts a long word off | `a-long-word-in-a-link` | `cutOff` |
| cuts a long word off | `a-long-word-in-a-head` | `cutOff` |
| cuts a long word off | `a-long-word-in-a-note` | `cutOff` |
| draws small heads | `large-enough-to-press` | `smallTargets` |
| draws small links | `large-enough-to-press` | `smallTargets` |
| draws the links in a colour of its own | `colours-come-from-named-values` | `ownColours` |
| draws the heads in a colour of its own | `colours-come-from-named-values` | `ownColours` |
| links only https addresses | `full-and-relative-addresses` | `linked` `warned` |
| fetches an address ahead of a press | `full-and-relative-addresses` | `fetched` |
| checks addresses only at the first drawing | `an-address-refused-when-set-anew` | `linked` `warned` |
| checks addresses only at the first drawing | `a-focused-link-is-refused` | `focused` `linked` |
| reads words without a link as markup | `markup-in-words-without-a-link` | `shown` `notesSeen` `notesTold` |
| holds Escape back in a section without a head | `escape-in-a-section-without-a-head` | `keysLeft` |
| leaves the mark of the present page where it was | `the-present-page-moves-into-a-section` | `currentMarked` |
| leaves a closed section shut when the present page comes from nowhere | `the-present-page-comes-into-a-section-the-reader-closed` | `expanded` `currentTold` `headSays` |
| takes open only at the first drawing | `a-new-section-that-says-open` | `expanded` `shown` |
| knows a head by its words | `focus-stays-on-a-reworded-head` | `focused` |
| keeps the first name when the label changes | `the-label-changes` | `landmark` |
| cuts a long note off | `a-long-word-in-a-note` | `cutOff` |
| does not tell whether a section is open | `without-open-a-section-starts-closed` | `toldClosed` |
| says nothing about a section being closed | `without-open-a-section-starts-closed` | `toldClosed` |
| says nothing about a section being closed | `a-press-closes-a-section` | `toldClosed` |
| does not tell whether a section is open | `enter-closes-a-section` | `readings` `toldClosed` |
| says nothing about a section being closed | `enter-closes-a-section` | `toldClosed` |
| stops telling the state of a head that a key closed | `enter-closes-a-section` | `toldClosed` |
| does not tell whether a section is open | `space-closes-a-section` | `readings` `toldClosed` |
| says nothing about a section being closed | `space-closes-a-section` | `toldClosed` |
| stops telling the state of a head that a key closed | `space-closes-a-section` | `toldClosed` |
| keeps the links of a closed section in sight | `enter-closes-a-section` | `shown` |
| keeps the links of a closed section in sight | `space-closes-a-section` | `shown` |
| keeps the links of a closed section told | `enter-closes-a-section` | `told` |
| keeps the links of a closed section told | `space-closes-a-section` | `told` |
| keeps the links of a closed section in the Tab order | `enter-closes-a-section` | `reached` |
| keeps the links of a closed section in the Tab order | `space-closes-a-section` | `reached` |
| keeps the links of a section that a key closed | `enter-closes-a-section` | `shown` `told` `reached` |
| keeps the links of a section that a key closed | `space-closes-a-section` | `shown` `told` `reached` |
| skips the heads with Tab | `enter-closes-a-section` | `reached` |
| skips the heads with Tab | `space-closes-a-section` | `reached` |
| skips the heads with Tab | `enter-opens-a-section` | `reached` |
| skips the heads with Tab | `space-opens-a-section` | `reached` |
| holds the focus when Tab is pressed | `a-section-without-a-head` | `reached` |
| holds the focus when Tab is pressed | `an-address-with-a-script-scheme` | `reached` |
| holds the focus when Tab is pressed | `a-link-without-an-address` | `reached` |
| holds the focus when Tab is pressed | `a-press-closes-a-section` | `reached` |
| holds the focus when Tab is pressed | `enter-closes-a-section` | `reached` |
| holds the focus when Tab is pressed | `space-closes-a-section` | `reached` |
| holds the focus when Tab is pressed | `links-of-a-closed-section` | `reached` |
| holds the focus when Tab is pressed | `enter-opens-a-section` | `reached` |
| holds the focus when Tab is pressed | `space-opens-a-section` | `reached` |
| writes the decoded password into the warning | `an-address-with-a-password` | `inWarnings` |
| leaves the links hidden when a key opens a section | `enter-opens-a-section` | `shown` `told` `reached` |
| leaves the links hidden when a key opens a section | `space-opens-a-section` | `shown` `told` `reached` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input,
and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`sectionedNavSuite` from `@webeverything/conformance-vectors`. Presses, keys and what is seen need a real browser;
elsewhere report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| SN-1 | `a-named-navigation` `a-navigation-without-a-label` `the-label-changes` | what a warning says; a `label` that is taken away later |
| SN-2 | `order-of-the-content` `a-section-without-a-head` `a-section-loses-its-links` `without-open-a-section-starts-closed` `with-open-a-section-starts-open` `two-sections-with-one-id` `an-id-with-a-blank` `a-note-of-a-link` `markup-stays-words` `two-navigations-with-the-same-ids` `opening-in-the-second-navigation` | two sections with one `id` of which the first has no links; an empty `sections` |
| SN-3 | `a-press-follows-a-link` `enter-follows-a-link` `a-held-key-opens-a-new-tab` `the-page-cancels-a-click` `full-and-relative-addresses` `an-address-with-a-script-scheme` `an-address-with-another-scheme` `an-address-with-a-user-name` `an-address-with-a-password` `a-link-without-an-address` `a-press-on-words-without-a-link` `an-address-refused-when-set-anew` `markup-in-words-without-a-link` | what following a link gives the target (RV-6): the platform's own link; a relative address on a page whose own address holds a login |
| SN-4 | `a-press-opens-a-section` `a-press-closes-a-section` `enter-opens-a-section` `enter-closes-a-section` `space-opens-a-section` `space-closes-a-section` `two-presses-two-events` `opening-one-leaves-the-others` `links-of-a-closed-section` `escape-in-a-link` `escape-on-an-open-head` `escape-on-a-closed-head` `escape-reaches-the-drawer` `escape-in-a-section-without-a-head` | that a head names the list it opens (on the web, `aria-controls`): left open on purpose, because its links are told right after it, which `told` asks |
| SN-5 | `the-present-page` `the-present-page-in-a-section-without-a-head` `two-present-pages-in-two-sections` `two-present-pages-in-one-section` `the-section-of-the-present-page-starts-open` `the-present-page-moves-into-a-section` `the-present-page-moves-into-a-section-the-reader-closed` `the-present-page-comes` `the-present-page-moves-within-a-closed-section` `a-closed-head-says-that-the-page-is-inside` `opening-again-ends-the-word` `the-present-page-leaves-a-closed-section` `the-present-page-goes-away` `the-same-present-page-set-again` `the-present-page-comes-into-a-section-the-reader-closed` | the words with which a head says it; `current` on a link that is refused or has no address |
| SN-6 | `opened-by-the-reader-and-the-page-says-closed` `closed-by-the-reader-and-the-page-says-open` `open-counts-only-at-the-start` `sections-in-a-new-order` `a-new-section-between-two` `the-same-sections-set-again` `one-link-of-two-reworded` `focus-stays-on-its-link` `focus-follows-the-address` `focus-follows-the-words-when-the-address-changes` `two-links-with-one-address` `a-focused-link-goes` `a-focused-link-goes-from-a-section-without-a-head` `a-focused-link-moves-to-another-section` `a-focused-link-is-refused` `focus-stays-on-a-head` `the-focused-head-goes` `the-section-of-the-focused-link-goes` `a-new-section-that-says-open` `focus-stays-on-a-reworded-head` | what was kept for a section that goes and later comes back; the focus when nothing is left in the navigation |
| SN-7 | `a-long-word-in-a-link` `a-long-word-in-a-head` `large-enough-to-press` `colours-come-from-named-values` `a-long-word-in-a-note` | |
| RV-6 | `full-and-relative-addresses` `an-address-with-a-script-scheme` `an-address-with-another-scheme` `an-address-with-a-user-name` `an-address-with-a-password` `a-link-without-an-address` `an-address-refused-when-set-anew` | a preview that needs no request; the forms of a link that are objects: `href` is a text |
| RV-10 | `markup-stays-words` `markup-in-words-without-a-link` | |
| PP-3 | `a-named-navigation` | that the page hides nothing: the page's duty |
| PP-4 | `large-enough-to-press` | |
| PP-5 | `colours-come-from-named-values` | contrast and dark pages: a person looks |
