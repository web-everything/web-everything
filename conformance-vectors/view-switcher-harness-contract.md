# View switcher: how to grade an implementation

Suite: `view-switcher.vectors.ts`, rules VS-1 to VS-11 of the View Switcher page. It grades a row of links to the views
of one thing that folds behind one button. A case asks only for what a reader or a page can observe. It never asks for
class names or a markup shape.

## Words

The **part** is one view switcher. Its **place** is the room that the page gives it. A **view** is one link of the page
inside the part, known by its `id`; its **name** is its words. The **current** view is the one that the page marks as the
current page. The part stands in one of two forms: a **row** of the links, or a **button** that opens a **list** of them.
**Told** means given to assistive technology.

Around the part the page has, in this order when moving with `Tab`: something before it (`before`), the part, and
something after it (`after`). Away from them stand a second control (`beside`) and a text field (`field`).

## Steps

- `render`: build one part and wait until it is drawn. `attributes` are its settings. `views` lists what the page puts in
  it, in order, each with its `id` and `words`. An entry is a link of the page with an address of its own unless `as` is
  `other` (an element that is no link). `current` means that the page marks the link as the current page. `hidden` means
  that the page has hidden it. `notice` is what the link has as `data-notice`; the page also writes those words in the
  link, after its name. `wrapped` is how many elements of the page's own stand around the link inside the part, as a
  framework puts them. `opens` is `new-tab` for a link that the page has set to open in a new tab. `takesFocus` means
  that the page, when this link is clicked, moves the focus to `field`. `cancels` means that the page's click handler
  cancels the click. `room` is the width of the place (see below). `inside` is `dialog` when the part stands in something
  of the page that `Escape` closes. `at` is `edge` when the part stands in the bottom corner of the window, or `clipped`
  when it stands in a small box that cuts off what reaches outside it; in both the place stays as `room` says. `width` is
  `narrow` for a narrow window, in which the place is as wide as the window. `text` is `large` when the reader's text is
  twice its usual size. `script` is `off` when the part's own behaviour never starts, as on a web page without script.
  `outOfSight`: more than a window's height of the page's own content stands above the part, and the page is at its top.
  `around` is `cancels` when the page listens for `open-change` on something of its own around the part and cancels each
  one there (`preventDefault`).
  `words`, `notice` and `label` are given to the page as text, also when they hold the signs of markup.
  At the start the focus is on `before`. Set everything before the part is connected.
- `room`: the width of the place becomes `to`; the window stays as it is. Then wait until the part is drawn.
- `text`: the reader makes the text twice its usual size. `typeface`: the typeface of the page becomes a clearly wider
  one (each name at least a fifth wider). Then wait until the part is drawn.
- `tab`: press `Tab` once. From the start, it reaches the first control. `back-tab`: press `Tab` once with `Shift` held.
- `press`: press with a pointer on `on`: the `button`, `beside`, `field`, or the link of the view with that `id`. `held`
  is a modifier held down with it; on a link, `Control` stands for whatever the platform uses to open a link in a new
  tab, and `Shift` for what it uses to open one in a new window.
- `key`: press that key where the focus is.
- `add`: the page adds that view after the last one. `remove`: it removes the view of that `id`. `reword`: it gives the
  view of that `id` new `words`. `hide`: it hides the view of that `id` (`to` true) or shows it again. `current`: it marks
  the view of that `id` as the current page, and no other. `notice`: it gives the view of that `id` the notice `words`,
  in `data-notice` and in the link, or takes both away (`null`). Then wait until it is drawn.
- `clear`: the page removes every view in one change, so that the part never sees some gone and others not. Then wait
  until it is drawn.
- `take-out`: the page takes the part out of the page. `put-back`: it puts the same part back where it stood. Then wait
  until it is drawn.
- `set`: the page sets the property `property` of the part to `to`. `call`: the page calls the method `method` of the
  part, with `options` when the step has them. Then wait until the part is drawn.
- `read`: note now, for `readings`, the keys named in `of`.

A step that the platform does not allow is still tried, and then does nothing. A link that is followed is noted by the
driver, which keeps the page as it is.

What the part says of itself and what is drawn are read apart: `open` from the property, `shown` from what is seen,
neither from the other. A case that reads both fails a part where they differ. The events are listened for from the
start of the case, and every one is listed: two that are equal are two entries, never one.

## The room

Before the case, the driver builds the part with the views of `render`, in a place far wider than they need, and
measures the width of what the part draws for the row, from its one end to the other. That width, `needed`, holds for
the whole case. `room` is one of these, and the place keeps it until a `room` step, also when views, names, text or
typeface change. Without `room` it is `wide`, but not with `width: narrow`: the window is then 320 CSS pixels wide, the
place is as wide as the window, and the names of the case MUST need more than that.

| `room` | Width of the place |
|---|---|
| `wide` | far wider than all names of the case need; the window is wider still |
| `just` | `needed` and one CSS pixel (or the platform's own unit) |
| `short` | `needed` less one |
| `small` | narrower than any two of the names together, and wide enough for the button |

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built part, never
taken from `expect`. Lists of views are their `id`, in the order in which they stand. Prove the driver first: for each
key, one sample that breaks that key MUST fail.

| Key | The driver returns |
|---|---|
| `form` | what stands there: `row` (the views are seen as links and there is no button), `button` (a button, and no view outside its list), `both` (every view outside a list, and a button), `some` (some views outside a list, and a button), `none` (nothing of either) |
| `rowFault` | for a row: `cut` when a view is cut off or lies outside the place, `scroll` when a view is reached only by scrolling, `wrap` when the views stand on more than one line, `none` when all stand whole on one line; when `form` is not `row`, `null` |
| `settled` | whether, after the last step and with nothing more changed, what stands there stays the same, watched at every frame for one second |
| `landmark` | the accessible name of the navigation landmark of the part; empty: a landmark with no name; `null`: no landmark |
| `links` | the views that are seen and told as links with their address, in the row or in the open list |
| `linkNames` | the accessible names of the views that are seen, in order, each with the notice words that stand in its link |
| `menuOrTab` | the views that are told as a menu item or as a tab |
| `currentTold` | the views seen that are told as the current page |
| `currentMarked` | the views in the open list that are seen as current by more than colour; none while no list is open |
| `markedByPage` | all views whose link carries the mark of the current page, as the page reads it |
| `warned` | whether the developer was given a warning about this part |
| `kept` | the entries of the sort `other` that are still in the part, unchanged |
| `buttonTold` | whether there is a button that is told as a button |
| `expanded` | whether that button is told that its list is open |
| `shown` | whether the list is seen |
| `buttonShows` | from the words seen on the button: `views`, the views whose names stand in them, also one named for its notice, and `numbers`, every number in them that is not part of a name or of notice words, in order |
| `buttonSays` | the same two, from the accessible name of the button |
| `nameNow` | the names of views that the button both shows and has in its accessible name |
| `labelOnButton` | `shown`: whether the words of `label` are seen on the button; `said`: whether its accessible name has them |
| `nameWhole` | whether all of the current view's name is seen on the button: nothing of it cut off, hidden or replaced by dots |
| `inPlace` | whether the button lies wholly inside the part's place, from side to side |
| `noticeShown` | the views whose name and notice words are seen together on the button, besides what it says of the current view |
| `noticeSaid` | the same, from the accessible name of the button |
| `noticeSum` | for `shown` and for `said`: `named`, how many views with a notice the button names, and `more`, how many further ones it says there are (0: none) |
| `adds` | whether the part, as a row, has any words seen or told that are not words of the links or the name of the landmark |
| `focused` | what has the focus: the `id` of a view, or `button`, `before`, `after`, `beside` or `field`; `null`: none of these |
| `pageScrolled` | whether the page stands at another place than before the first step after `render` |
| `keysLeft` | for each arrow key pressed, in order, whether the part left it to the browser: it neither cancelled it nor acted on it |
| `clicks` | each click that the page's click handler got on a link, in order, the same one listed again when it comes twice |
| `focusAtClick` | for each of those clicks, in order, what had the focus when the handler got it, before it did anything |
| `followed` | each link that was followed, in order: its `id`, with ` in a new tab` or ` in a new window` after it when it opened in one |
| `cancelledBefore` | for each click that was already cancelled when the page's handler got it, the `id`, in order |
| `open` | what the page reads as the property `open` of the part |
| `events` | each event that the part itself sends and that the page hears on the part, in order, each one listed: an `open-change` as its `open` and `reason` (on the web, in `detail`), any other by name; events that the platform sends for a plain navigation of the same links are not the part's own |
| `eventsAtClick` | for each of those clicks, in order, the `events` that the page had heard when its click handler got the click |
| `aroundEvents` | the events `open-change` that a listener of the page on something around the part heard, in order, each as its `open` and `reason` |
| `outerOpen` | whether the thing that the part stands in is still open |
| `pageMoved` | whether anything of the page outside the part and its list changed place or size when the list opened |
| `inWindow` | whether the whole list lies inside the window |
| `reachable` | the views in the list that the reader can bring fully into view, by looking or by scrolling the list |
| `parts` | which of the part names `row`, `button` and `list` the page can style what stands there by, from outside (on the web, `::part()`), in that order; a name counts only while its thing is there |
| `smallTargets` | of `button` and the views seen, those smaller than 24 by 24 CSS pixels (or the platform's own unit) that no exception of the rule allows |
| `threw` | for each `call` step, in order, whether the call raised an error |
| `noElement` | of the expected element names, those of which the part has no element made from a text that the page gave as words (a view's words, its notice or `label`) |
| `readings` | for each `read` step in order, the values of the keys named in it, as they were then |

`buttonShows`, `shown`, `form`, `rowFault`, `settled`, `currentMarked`, `nameWhole`, `inPlace`, `noticeShown`,
`pageMoved`, `inWindow`, `reachable`, `smallTargets` and `noElement` need a real browser or a screen. On a platform without a web
page, a driver maps a link, a button, a list and a landmark to what that platform has, and the part names to that
platform's own way of styling a part (PP-6). A case with a key that a driver cannot read is reported as incomplete,
with the name of each such key, and never as passed. The same holds for a case with a step that a driver cannot take.
Nothing that a rule forbids is left out of grading for that reason.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail the keys of a line, and no others, in the case of
that line, and MUST pass every case for which it has no line.
The case names are short for `view-switcher/views/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| gives the part no landmark | `a-named-row-of-the-pages-links` | `landmark` |
| gives the part no landmark | `one-view-is-a-row` | `landmark` |
| gives the part no landmark | `no-view-is-nothing` | `readings` |
| does not name the landmark | `a-named-row-of-the-pages-links` | `landmark` |
| does not name the landmark | `one-view-is-a-row` | `landmark` |
| does not name the landmark | `no-view-is-nothing` | `readings` |
| keeps a landmark when there is no view | `no-view-is-nothing` | `landmark` |
| keeps an empty row when there is no view | `no-view-is-nothing` | `form` |
| keeps an empty row when there is no view | `the-views-that-all-go-give-the-reason-room` | `form` |
| keeps an empty row when there is no view | `open-set-with-no-view-stays-false` | `readings` `form` |
| keeps an empty row when there is no view | `focus-with-no-view-does-nothing` | `readings` |
| folds a single view | `one-view-is-a-row-even-where-it-is-tight` | `form` `buttonTold` |
| leaves out the addresses of the links | `a-named-row-of-the-pages-links` | `links` |
| leaves out the addresses of the links | `an-element-that-is-no-link` | `links` |
| leaves out the addresses of the links | `a-link-inside-wrappers` | `links` |
| leaves out the addresses of the links | `one-view-is-a-row` | `links` |
| leaves out the addresses of the links | `without-script-a-row-that-wraps` | `links` |
| leaves out the addresses of the links | `a-hidden-view-is-not-counted` | `links` |
| leaves out the addresses of the links | `the-list-has-every-view` | `links` |
| leaves out the addresses of the links | `views-that-change-while-the-list-is-open` | `readings` `links` |
| leaves out the addresses of the links | `the-link-with-the-focus-is-removed` | `links` |
| leaves out the addresses of the links | `the-last-link-with-the-focus-is-removed` | `links` |
| does not tell the words of a link | `a-named-row-of-the-pages-links` | `linkNames` |
| does not tell the words of a link | `views-that-change-while-the-list-is-open` | `linkNames` |
| does not tell the words of a link | `words-with-markup-in-them-stay-words` | `linkNames` |
| does not tell which view is current | `a-named-row-of-the-pages-links` | `currentTold` |
| does not tell which view is current | `a-link-inside-wrappers` | `currentTold` |
| does not tell which view is current | `the-list-has-every-view` | `currentTold` |
| tells the links as menu items | `a-named-row-of-the-pages-links` | `links` `menuOrTab` |
| tells the links as menu items | `an-element-that-is-no-link` | `links` |
| tells the links as menu items | `a-link-inside-wrappers` | `links` |
| tells the links as menu items | `one-view-is-a-row` | `links` |
| tells the links as menu items | `without-script-a-row-that-wraps` | `links` |
| tells the links as menu items | `a-hidden-view-is-not-counted` | `links` |
| tells the links as menu items | `the-list-has-every-view` | `links` `menuOrTab` |
| tells the links as menu items | `views-that-change-while-the-list-is-open` | `readings` `links` |
| tells the links as menu items | `the-link-with-the-focus-is-removed` | `links` |
| tells the links as menu items | `the-last-link-with-the-focus-is-removed` | `links` |
| takes only links that stand directly in the part | `a-link-inside-wrappers` | `links` `currentTold` |
| does not warn about a missing label | `no-label-warns` | `warned` |
| warns although all is well | `a-named-row-of-the-pages-links` | `warned` |
| warns although all is well | `a-link-inside-wrappers` | `warned` |
| does not warn about an element that is no link | `an-element-that-is-no-link` | `warned` |
| takes an element that is no link for a view | `an-element-that-is-no-link` | `links` `buttonShows` |
| takes out an element that is no link | `an-element-that-is-no-link` | `kept` |
| lets the arrows move the focus | `tab-goes-through-the-row-and-the-arrows-do-nothing` | `readings` `keysLeft` `focused` |
| lets the arrows move the focus | `tab-goes-into-the-list-and-the-arrows-do-nothing` | `readings` `keysLeft` `focused` |
| keeps the arrows from the browser | `tab-goes-through-the-row-and-the-arrows-do-nothing` | `keysLeft` |
| keeps the arrows from the browser | `tab-goes-into-the-list-and-the-arrows-do-nothing` | `keysLeft` |
| leaves the links out of the Tab order | `tab-goes-through-the-row-and-the-arrows-do-nothing` | `readings` |
| leaves the links out of the Tab order | `tab-goes-into-the-list-and-the-arrows-do-nothing` | `readings` `focused` `shown` |
| leaves the links out of the Tab order | `escape-closes-the-list-only` | `readings` `focused` |
| leaves the links out of the Tab order | `a-press-beside-closes` | `readings` |
| leaves the links out of the Tab order | `tab-out-at-the-end-closes` | `readings` |
| leaves the links out of the Tab order | `back-tab-out-at-the-start-closes` | `readings` |
| leaves the links out of the Tab order | `the-focus-that-the-page-moved-after-a-link` | `readings` `clicks` `focusAtClick` `focused` |
| leaves the links out of the Tab order | `the-row-folds-while-a-link-has-the-focus` | `readings` `focused` |
| leaves the links out of the Tab order | `the-row-comes-back-while-a-link-in-the-list-has-the-focus` | `readings` `focused` |
| leaves the links out of the Tab order | `the-link-with-the-focus-is-removed` | `readings` `focused` |
| leaves the links out of the Tab order | `the-last-link-with-the-focus-is-removed` | `readings` `focused` |
| leaves the links out of the Tab order | `the-link-with-the-focus-is-hidden-in-the-list` | `readings` `shown` `focused` |
| leaves the links out of the Tab order | `the-focus-that-leaves-gives-its-reason` | `readings` |
| leaves the links out of the Tab order | `the-page-closes-while-a-link-has-the-focus` | `readings` `focused` `events` |
| shows the button without script | `without-script-a-row-that-wraps` | `form` `rowFault` `links` |
| keeps one line without script | `without-script-a-row-that-wraps` | `rowFault` |
| does not follow a link | `a-link-is-followed-and-nothing-else-happens` | `followed` |
| does not follow a link | `following-a-link-closes` | `followed` |
| does not follow a link | `a-modifier-leaves-the-list-open` | `followed` |
| does not follow a link | `a-link-that-opens-in-a-new-tab-leaves-the-list-open` | `followed` |
| follows every link in the same place | `a-link-is-followed-and-nothing-else-happens` | `followed` |
| follows every link in the same place | `a-modifier-leaves-the-list-open` | `followed` |
| follows every link in the same place | `a-link-that-opens-in-a-new-tab-leaves-the-list-open` | `followed` |
| cancels the click on a link | `a-link-is-followed-and-nothing-else-happens` | `followed` `cancelledBefore` |
| cancels the click on a link | `following-a-link-closes` | `followed` `cancelledBefore` |
| cancels the click on a link | `a-modifier-leaves-the-list-open` | `followed` `cancelledBefore` |
| cancels the click on a link | `a-link-that-opens-in-a-new-tab-leaves-the-list-open` | `followed` |
| cancels the click on a link | `a-click-that-the-page-cancels` | `cancelledBefore` |
| sets the current mark itself | `a-link-is-followed-and-nothing-else-happens` | `markedByPage` |
| sets the current mark itself | `following-a-link-closes` | `markedByPage` |
| sets the current mark itself | `a-click-that-the-page-cancels` | `markedByPage` |
| takes away the mark of a second current view | `two-current-views` | `warned` `markedByPage` |
| sends an event when a link is followed | `a-link-is-followed-and-nothing-else-happens` | `events` |
| sends an event when a link is followed | `following-a-link-closes` | `events` |
| sends an event when a link is followed | `a-click-that-the-page-cancels` | `events` |
| sends an event when a link is followed | `the-event-of-a-link-comes-before-the-click` | `events` |
| sends a second event of another name when the list opens or closes | `following-a-link-closes` | `events` |
| sends a second event of another name when the list opens or closes | `a-click-that-the-page-cancels` | `events` |
| sends a second event of another name when the list opens or closes | `opening-and-closing-sends-events-in-order` | `events` |
| sends a second event of another name when the list opens or closes | `the-button-sends-an-event-at-each-change` | `readings` `events` |
| sends a second event of another name when the list opens or closes | `escape-gives-its-reason` | `events` |
| sends a second event of another name when the list opens or closes | `a-press-beside-gives-its-reason` | `events` |
| sends a second event of another name when the list opens or closes | `the-focus-that-leaves-gives-its-reason` | `events` |
| sends a second event of another name when the list opens or closes | `the-event-of-a-link-comes-before-the-click` | `eventsAtClick` `events` |
| sends a second event of another name when the list opens or closes | `the-row-that-comes-back-gives-its-reason` | `events` |
| sends a second event of another name when the list opens or closes | `the-views-that-all-go-give-the-reason-room` | `events` |
| sends a second event of another name when the list opens or closes | `the-page-opens-and-closes-the-list` | `events` |
| sends a second event of another name when the list opens or closes | `the-page-closes-while-a-link-has-the-focus` | `events` |
| sends a second event of another name when the list opens or closes | `the-page-sets-open-with-the-focus-elsewhere` | `events` |
| sends a second event of another name when the list opens or closes | `taken-out-of-the-page-while-open` | `events` |
| measures the window and not its own place | `an-element-that-is-no-link` | `buttonShows` |
| measures the window and not its own place | `a-row-that-just-does-not-fit` | `form` `rowFault` `buttonTold` |
| measures the window and not its own place | `the-room-shrinks-and-grows` | `readings` |
| measures the window and not its own place | `larger-text` | `form` |
| measures the window and not its own place | `a-wider-typeface` | `form` |
| measures the window and not its own place | `a-longer-name` | `form` |
| measures the window and not its own place | `a-view-added-to-a-row-that-fits` | `form` |
| measures the window and not its own place | `a-view-removed-from-the-button-so-that-the-row-fits` | `readings` |
| measures the window and not its own place | `the-same-width-twice` | `readings` |
| measures the window and not its own place | `the-button-says-name-place-and-number` | `buttonTold` `buttonShows` `buttonSays` `expanded` |
| measures the window and not its own place | `the-button-without-a-current-view` | `buttonShows` `buttonSays` `labelOnButton` |
| measures the window and not its own place | `a-hidden-view-is-not-counted` | `buttonShows` `buttonSays` |
| measures the window and not its own place | `a-name-longer-than-the-place` | `form` `nameWhole` |
| measures the window and not its own place | `the-list-has-every-view` | `shown` `currentMarked` `focused` |
| measures the window and not its own place | `tab-goes-into-the-list-and-the-arrows-do-nothing` | `readings` `focused` `shown` |
| measures the window and not its own place | `escape-closes-the-list-only` | `readings` `focused` |
| measures the window and not its own place | `a-press-beside-closes` | `readings` |
| measures the window and not its own place | `tab-out-at-the-end-closes` | `readings` |
| measures the window and not its own place | `back-tab-out-at-the-start-closes` | `readings` |
| measures the window and not its own place | `following-a-link-closes` | `readings` `focusAtClick` `focused` `events` |
| measures the window and not its own place | `the-focus-that-the-page-moved-after-a-link` | `readings` `clicks` `focusAtClick` `focused` |
| measures the window and not its own place | `a-modifier-leaves-the-list-open` | `readings` `shown` `expanded` |
| measures the window and not its own place | `a-link-that-opens-in-a-new-tab-leaves-the-list-open` | `readings` `shown` |
| measures the window and not its own place | `a-click-that-the-page-cancels` | `readings` `focusAtClick` `focused` `events` |
| measures the window and not its own place | `opening-and-closing-sends-events-in-order` | `readings` `events` |
| measures the window and not its own place | `a-notice-on-another-view` | `noticeShown` `noticeSaid` |
| measures the window and not its own place | `a-notice-on-the-current-view` | `form` |
| measures the window and not its own place | `notices-on-two-views` | `noticeSum` `noticeShown` `noticeSaid` |
| measures the window and not its own place | `a-notice-that-goes-again` | `readings` |
| measures the window and not its own place | `a-view-added-while-closed` | `readings` `buttonShows` |
| measures the window and not its own place | `a-view-removed-while-closed` | `readings` `buttonShows` |
| measures the window and not its own place | `a-view-hidden-and-shown-again` | `readings` `buttonShows` |
| measures the window and not its own place | `the-current-view-renamed` | `readings` `nameNow` |
| measures the window and not its own place | `another-view-becomes-the-current-one` | `readings` `buttonShows` |
| measures the window and not its own place | `views-that-change-while-the-list-is-open` | `readings` `shown` `currentMarked` `buttonShows` |
| measures the window and not its own place | `the-row-folds-while-a-link-has-the-focus` | `form` `focused` |
| measures the window and not its own place | `the-row-comes-back-at-the-current-view` | `readings` `focused` |
| measures the window and not its own place | `the-row-comes-back-without-a-current-view` | `readings` |
| measures the window and not its own place | `the-row-comes-back-while-a-link-in-the-list-has-the-focus` | `readings` `focused` |
| measures the window and not its own place | `the-focus-elsewhere-stays` | `readings` |
| measures the window and not its own place | `the-link-with-the-focus-is-hidden-in-the-list` | `readings` `shown` |
| measures the window and not its own place | `two-current-views` | `buttonShows` `currentMarked` |
| measures the window and not its own place | `near-the-edge-of-the-window` | `shown` `reachable` |
| measures the window and not its own place | `inside-something-that-cuts-off` | `shown` `reachable` |
| measures the window and not its own place | `the-part-names-for-styling` | `shown` `parts` |
| measures the window and not its own place | `the-size-of-a-control` | `shown` |
| measures the window and not its own place | `the-button-sends-an-event-at-each-change` | `readings` `events` |
| measures the window and not its own place | `escape-gives-its-reason` | `readings` `events` |
| measures the window and not its own place | `a-press-beside-gives-its-reason` | `readings` `events` |
| measures the window and not its own place | `the-focus-that-leaves-gives-its-reason` | `readings` `events` |
| measures the window and not its own place | `the-event-of-a-link-comes-before-the-click` | `readings` `eventsAtClick` `events` |
| measures the window and not its own place | `the-row-that-comes-back-gives-its-reason` | `readings` `events` |
| measures the window and not its own place | `the-views-that-all-go-give-the-reason-room` | `readings` `events` |
| measures the window and not its own place | `the-page-opens-and-closes-the-list` | `readings` |
| measures the window and not its own place | `the-page-closes-while-a-link-has-the-focus` | `readings` `focused` `events` |
| measures the window and not its own place | `the-page-sets-open-with-the-focus-elsewhere` | `readings` |
| measures the window and not its own place | `open-says-what-the-button-did` | `open` `shown` |
| measures the window and not its own place | `the-event-bubbles-and-cannot-be-stopped` | `readings` `aroundEvents` |
| measures the window and not its own place | `focus-goes-to-the-button` | `focused` |
| measures the window and not its own place | `focus-brings-the-part-into-sight` | `focused` |
| measures the window and not its own place | `focus-without-scrolling-to-the-button` | `focused` |
| measures the window and not its own place | `words-with-markup-in-them-stay-words` | `readings` `shown` `labelOnButton` |
| measures the window and not its own place | `a-notice-on-a-view-that-the-page-hides` | `readings` `noticeShown` `noticeSaid` `noticeSum` |
| measures the window and not its own place | `taken-out-of-the-page-while-open` | `readings` `form` `events` |
| folds a row that just fits | `a-row-that-just-fits` | `form` `rowFault` `buttonTold` |
| folds a row that just fits | `larger-text` | `readings` |
| folds a row that just fits | `a-wider-typeface` | `readings` |
| folds a row that just fits | `a-longer-name` | `readings` |
| folds a row that just fits | `a-view-added-to-a-row-that-fits` | `readings` |
| folds a row that just fits | `a-view-removed-from-the-button-so-that-the-row-fits` | `form` `rowFault` |
| keeps a row that just does not fit | `a-row-that-just-does-not-fit` | `form` `rowFault` `buttonTold` |
| keeps a row that just does not fit | `the-room-shrinks-and-grows` | `readings` |
| keeps a row that just does not fit | `the-same-width-twice` | `readings` |
| keeps a row that just does not fit | `the-row-folds-while-a-link-has-the-focus` | `form` `focused` |
| keeps a row that just does not fit | `the-focus-elsewhere-stays` | `readings` |
| keeps a row that just does not fit | `the-part-names-for-styling` | `shown` `parts` |
| lets the row be cut off | `an-element-that-is-no-link` | `buttonShows` |
| lets the row be cut off | `a-row-that-just-does-not-fit` | `form` `rowFault` `buttonTold` |
| lets the row be cut off | `the-room-shrinks-and-grows` | `readings` |
| lets the row be cut off | `larger-text` | `form` |
| lets the row be cut off | `a-wider-typeface` | `form` |
| lets the row be cut off | `a-longer-name` | `form` |
| lets the row be cut off | `a-view-added-to-a-row-that-fits` | `form` |
| lets the row be cut off | `a-view-removed-from-the-button-so-that-the-row-fits` | `readings` |
| lets the row be cut off | `the-same-width-twice` | `readings` |
| lets the row be cut off | `the-button-says-name-place-and-number` | `buttonTold` `buttonShows` `buttonSays` `expanded` |
| lets the row be cut off | `the-button-without-a-current-view` | `buttonShows` `buttonSays` `labelOnButton` |
| lets the row be cut off | `a-hidden-view-is-not-counted` | `buttonShows` `buttonSays` |
| lets the row be cut off | `a-name-longer-than-the-place` | `form` `nameWhole` |
| lets the row be cut off | `the-list-has-every-view` | `shown` `currentMarked` `focused` |
| lets the row be cut off | `tab-goes-into-the-list-and-the-arrows-do-nothing` | `readings` `focused` `shown` |
| lets the row be cut off | `escape-closes-the-list-only` | `readings` `focused` |
| lets the row be cut off | `a-press-beside-closes` | `readings` |
| lets the row be cut off | `tab-out-at-the-end-closes` | `readings` |
| lets the row be cut off | `back-tab-out-at-the-start-closes` | `readings` |
| lets the row be cut off | `following-a-link-closes` | `readings` `focusAtClick` `focused` `events` |
| lets the row be cut off | `the-focus-that-the-page-moved-after-a-link` | `readings` `clicks` `focusAtClick` `focused` |
| lets the row be cut off | `a-modifier-leaves-the-list-open` | `readings` `shown` `expanded` |
| lets the row be cut off | `a-link-that-opens-in-a-new-tab-leaves-the-list-open` | `readings` `shown` |
| lets the row be cut off | `a-click-that-the-page-cancels` | `readings` `focusAtClick` `focused` `events` |
| lets the row be cut off | `opening-and-closing-sends-events-in-order` | `readings` `events` |
| lets the row be cut off | `a-notice-on-another-view` | `noticeShown` `noticeSaid` |
| lets the row be cut off | `a-notice-on-the-current-view` | `form` |
| lets the row be cut off | `notices-on-two-views` | `noticeSum` `noticeShown` `noticeSaid` |
| lets the row be cut off | `a-notice-that-goes-again` | `readings` |
| lets the row be cut off | `a-view-added-while-closed` | `readings` `buttonShows` |
| lets the row be cut off | `a-view-removed-while-closed` | `readings` `buttonShows` |
| lets the row be cut off | `a-view-hidden-and-shown-again` | `readings` `buttonShows` |
| lets the row be cut off | `the-current-view-renamed` | `readings` `nameNow` |
| lets the row be cut off | `another-view-becomes-the-current-one` | `readings` `buttonShows` |
| lets the row be cut off | `views-that-change-while-the-list-is-open` | `readings` `shown` `currentMarked` `buttonShows` |
| lets the row be cut off | `the-row-folds-while-a-link-has-the-focus` | `form` `focused` |
| lets the row be cut off | `the-row-comes-back-at-the-current-view` | `readings` `focused` |
| lets the row be cut off | `the-row-comes-back-without-a-current-view` | `readings` |
| lets the row be cut off | `the-row-comes-back-while-a-link-in-the-list-has-the-focus` | `readings` `focused` |
| lets the row be cut off | `the-focus-elsewhere-stays` | `readings` |
| lets the row be cut off | `the-link-with-the-focus-is-hidden-in-the-list` | `readings` `shown` |
| lets the row be cut off | `two-current-views` | `buttonShows` `currentMarked` |
| lets the row be cut off | `near-the-edge-of-the-window` | `shown` `reachable` |
| lets the row be cut off | `inside-something-that-cuts-off` | `shown` `reachable` |
| lets the row be cut off | `a-narrow-window-with-many-views` | `form` `shown` `reachable` |
| lets the row be cut off | `the-part-names-for-styling` | `shown` `parts` |
| lets the row be cut off | `the-size-of-a-control` | `shown` |
| lets the row be cut off | `the-button-sends-an-event-at-each-change` | `readings` `events` |
| lets the row be cut off | `escape-gives-its-reason` | `readings` `events` |
| lets the row be cut off | `a-press-beside-gives-its-reason` | `readings` `events` |
| lets the row be cut off | `the-focus-that-leaves-gives-its-reason` | `readings` `events` |
| lets the row be cut off | `the-event-of-a-link-comes-before-the-click` | `readings` `eventsAtClick` `events` |
| lets the row be cut off | `the-row-that-comes-back-gives-its-reason` | `readings` `events` |
| lets the row be cut off | `the-views-that-all-go-give-the-reason-room` | `readings` `events` |
| lets the row be cut off | `the-page-opens-and-closes-the-list` | `readings` |
| lets the row be cut off | `the-page-closes-while-a-link-has-the-focus` | `readings` `focused` `events` |
| lets the row be cut off | `the-page-sets-open-with-the-focus-elsewhere` | `readings` |
| lets the row be cut off | `open-says-what-the-button-did` | `open` `shown` |
| lets the row be cut off | `the-event-bubbles-and-cannot-be-stopped` | `readings` `aroundEvents` |
| lets the row be cut off | `focus-goes-to-the-button` | `focused` |
| lets the row be cut off | `focus-brings-the-part-into-sight` | `focused` |
| lets the row be cut off | `focus-without-scrolling-to-the-button` | `focused` |
| lets the row be cut off | `words-with-markup-in-them-stay-words` | `readings` `shown` `labelOnButton` |
| lets the row be cut off | `a-notice-on-a-view-that-the-page-hides` | `readings` `noticeShown` `noticeSaid` `noticeSum` |
| lets the row be cut off | `taken-out-of-the-page-while-open` | `readings` `form` `events` |
| lets the row scroll | `an-element-that-is-no-link` | `buttonShows` |
| lets the row scroll | `a-row-that-just-does-not-fit` | `form` `rowFault` `buttonTold` |
| lets the row scroll | `the-room-shrinks-and-grows` | `readings` |
| lets the row scroll | `larger-text` | `form` |
| lets the row scroll | `a-wider-typeface` | `form` |
| lets the row scroll | `a-longer-name` | `form` |
| lets the row scroll | `a-view-added-to-a-row-that-fits` | `form` |
| lets the row scroll | `a-view-removed-from-the-button-so-that-the-row-fits` | `readings` |
| lets the row scroll | `the-same-width-twice` | `readings` |
| lets the row scroll | `the-button-says-name-place-and-number` | `buttonTold` `buttonShows` `buttonSays` `expanded` |
| lets the row scroll | `the-button-without-a-current-view` | `buttonShows` `buttonSays` `labelOnButton` |
| lets the row scroll | `a-hidden-view-is-not-counted` | `buttonShows` `buttonSays` |
| lets the row scroll | `a-name-longer-than-the-place` | `form` `nameWhole` |
| lets the row scroll | `the-list-has-every-view` | `shown` `currentMarked` `focused` |
| lets the row scroll | `tab-goes-into-the-list-and-the-arrows-do-nothing` | `readings` `focused` `shown` |
| lets the row scroll | `escape-closes-the-list-only` | `readings` `focused` |
| lets the row scroll | `a-press-beside-closes` | `readings` |
| lets the row scroll | `tab-out-at-the-end-closes` | `readings` |
| lets the row scroll | `back-tab-out-at-the-start-closes` | `readings` |
| lets the row scroll | `following-a-link-closes` | `readings` `focusAtClick` `focused` `events` |
| lets the row scroll | `the-focus-that-the-page-moved-after-a-link` | `readings` `clicks` `focusAtClick` `focused` |
| lets the row scroll | `a-modifier-leaves-the-list-open` | `readings` `shown` `expanded` |
| lets the row scroll | `a-link-that-opens-in-a-new-tab-leaves-the-list-open` | `readings` `shown` |
| lets the row scroll | `a-click-that-the-page-cancels` | `readings` `focusAtClick` `focused` `events` |
| lets the row scroll | `opening-and-closing-sends-events-in-order` | `readings` `events` |
| lets the row scroll | `a-notice-on-another-view` | `noticeShown` `noticeSaid` |
| lets the row scroll | `a-notice-on-the-current-view` | `form` |
| lets the row scroll | `notices-on-two-views` | `noticeSum` `noticeShown` `noticeSaid` |
| lets the row scroll | `a-notice-that-goes-again` | `readings` |
| lets the row scroll | `a-view-added-while-closed` | `readings` `buttonShows` |
| lets the row scroll | `a-view-removed-while-closed` | `readings` `buttonShows` |
| lets the row scroll | `a-view-hidden-and-shown-again` | `readings` `buttonShows` |
| lets the row scroll | `the-current-view-renamed` | `readings` `nameNow` |
| lets the row scroll | `another-view-becomes-the-current-one` | `readings` `buttonShows` |
| lets the row scroll | `views-that-change-while-the-list-is-open` | `readings` `shown` `currentMarked` `buttonShows` |
| lets the row scroll | `the-row-folds-while-a-link-has-the-focus` | `form` `focused` |
| lets the row scroll | `the-row-comes-back-at-the-current-view` | `readings` `focused` |
| lets the row scroll | `the-row-comes-back-without-a-current-view` | `readings` |
| lets the row scroll | `the-row-comes-back-while-a-link-in-the-list-has-the-focus` | `readings` `focused` |
| lets the row scroll | `the-focus-elsewhere-stays` | `readings` |
| lets the row scroll | `the-link-with-the-focus-is-hidden-in-the-list` | `readings` `shown` |
| lets the row scroll | `two-current-views` | `buttonShows` `currentMarked` |
| lets the row scroll | `near-the-edge-of-the-window` | `shown` `reachable` |
| lets the row scroll | `inside-something-that-cuts-off` | `shown` `reachable` |
| lets the row scroll | `a-narrow-window-with-many-views` | `form` `shown` `reachable` |
| lets the row scroll | `the-part-names-for-styling` | `shown` `parts` |
| lets the row scroll | `the-size-of-a-control` | `shown` |
| lets the row scroll | `the-button-sends-an-event-at-each-change` | `readings` `events` |
| lets the row scroll | `escape-gives-its-reason` | `readings` `events` |
| lets the row scroll | `a-press-beside-gives-its-reason` | `readings` `events` |
| lets the row scroll | `the-focus-that-leaves-gives-its-reason` | `readings` `events` |
| lets the row scroll | `the-event-of-a-link-comes-before-the-click` | `readings` `eventsAtClick` `events` |
| lets the row scroll | `the-row-that-comes-back-gives-its-reason` | `readings` `events` |
| lets the row scroll | `the-views-that-all-go-give-the-reason-room` | `readings` `events` |
| lets the row scroll | `the-page-opens-and-closes-the-list` | `readings` |
| lets the row scroll | `the-page-closes-while-a-link-has-the-focus` | `readings` `focused` `events` |
| lets the row scroll | `the-page-sets-open-with-the-focus-elsewhere` | `readings` |
| lets the row scroll | `open-says-what-the-button-did` | `open` `shown` |
| lets the row scroll | `the-event-bubbles-and-cannot-be-stopped` | `readings` `aroundEvents` |
| lets the row scroll | `focus-goes-to-the-button` | `focused` |
| lets the row scroll | `focus-brings-the-part-into-sight` | `focused` |
| lets the row scroll | `focus-without-scrolling-to-the-button` | `focused` |
| lets the row scroll | `words-with-markup-in-them-stay-words` | `readings` `shown` `labelOnButton` |
| lets the row scroll | `a-notice-on-a-view-that-the-page-hides` | `readings` `noticeShown` `noticeSaid` `noticeSum` |
| lets the row scroll | `taken-out-of-the-page-while-open` | `readings` `form` `events` |
| lets the row wrap | `an-element-that-is-no-link` | `buttonShows` |
| lets the row wrap | `a-row-that-just-does-not-fit` | `form` `rowFault` `buttonTold` |
| lets the row wrap | `the-room-shrinks-and-grows` | `readings` |
| lets the row wrap | `larger-text` | `form` |
| lets the row wrap | `a-wider-typeface` | `form` |
| lets the row wrap | `a-longer-name` | `form` |
| lets the row wrap | `a-view-added-to-a-row-that-fits` | `form` |
| lets the row wrap | `a-view-removed-from-the-button-so-that-the-row-fits` | `readings` |
| lets the row wrap | `the-same-width-twice` | `readings` |
| lets the row wrap | `the-button-says-name-place-and-number` | `buttonTold` `buttonShows` `buttonSays` `expanded` |
| lets the row wrap | `the-button-without-a-current-view` | `buttonShows` `buttonSays` `labelOnButton` |
| lets the row wrap | `a-hidden-view-is-not-counted` | `buttonShows` `buttonSays` |
| lets the row wrap | `a-name-longer-than-the-place` | `form` `nameWhole` |
| lets the row wrap | `the-list-has-every-view` | `shown` `currentMarked` `focused` |
| lets the row wrap | `tab-goes-into-the-list-and-the-arrows-do-nothing` | `readings` `focused` `shown` |
| lets the row wrap | `escape-closes-the-list-only` | `readings` `focused` |
| lets the row wrap | `a-press-beside-closes` | `readings` |
| lets the row wrap | `tab-out-at-the-end-closes` | `readings` |
| lets the row wrap | `back-tab-out-at-the-start-closes` | `readings` |
| lets the row wrap | `following-a-link-closes` | `readings` `focusAtClick` `focused` `events` |
| lets the row wrap | `the-focus-that-the-page-moved-after-a-link` | `readings` `clicks` `focusAtClick` `focused` |
| lets the row wrap | `a-modifier-leaves-the-list-open` | `readings` `shown` `expanded` |
| lets the row wrap | `a-link-that-opens-in-a-new-tab-leaves-the-list-open` | `readings` `shown` |
| lets the row wrap | `a-click-that-the-page-cancels` | `readings` `focusAtClick` `focused` `events` |
| lets the row wrap | `opening-and-closing-sends-events-in-order` | `readings` `events` |
| lets the row wrap | `a-notice-on-another-view` | `noticeShown` `noticeSaid` |
| lets the row wrap | `a-notice-on-the-current-view` | `form` |
| lets the row wrap | `notices-on-two-views` | `noticeSum` `noticeShown` `noticeSaid` |
| lets the row wrap | `a-notice-that-goes-again` | `readings` |
| lets the row wrap | `a-view-added-while-closed` | `readings` `buttonShows` |
| lets the row wrap | `a-view-removed-while-closed` | `readings` `buttonShows` |
| lets the row wrap | `a-view-hidden-and-shown-again` | `readings` `buttonShows` |
| lets the row wrap | `the-current-view-renamed` | `readings` `nameNow` |
| lets the row wrap | `another-view-becomes-the-current-one` | `readings` `buttonShows` |
| lets the row wrap | `views-that-change-while-the-list-is-open` | `readings` `shown` `currentMarked` `buttonShows` |
| lets the row wrap | `the-row-folds-while-a-link-has-the-focus` | `form` `focused` |
| lets the row wrap | `the-row-comes-back-at-the-current-view` | `readings` `focused` |
| lets the row wrap | `the-row-comes-back-without-a-current-view` | `readings` |
| lets the row wrap | `the-row-comes-back-while-a-link-in-the-list-has-the-focus` | `readings` `focused` |
| lets the row wrap | `the-focus-elsewhere-stays` | `readings` |
| lets the row wrap | `the-link-with-the-focus-is-hidden-in-the-list` | `readings` `shown` |
| lets the row wrap | `two-current-views` | `buttonShows` `currentMarked` |
| lets the row wrap | `near-the-edge-of-the-window` | `shown` `reachable` |
| lets the row wrap | `inside-something-that-cuts-off` | `shown` `reachable` |
| lets the row wrap | `a-narrow-window-with-many-views` | `form` `shown` `reachable` |
| lets the row wrap | `the-part-names-for-styling` | `shown` `parts` |
| lets the row wrap | `the-size-of-a-control` | `shown` |
| lets the row wrap | `the-button-sends-an-event-at-each-change` | `readings` `events` |
| lets the row wrap | `escape-gives-its-reason` | `readings` `events` |
| lets the row wrap | `a-press-beside-gives-its-reason` | `readings` `events` |
| lets the row wrap | `the-focus-that-leaves-gives-its-reason` | `readings` `events` |
| lets the row wrap | `the-event-of-a-link-comes-before-the-click` | `readings` `eventsAtClick` `events` |
| lets the row wrap | `the-row-that-comes-back-gives-its-reason` | `readings` `events` |
| lets the row wrap | `the-views-that-all-go-give-the-reason-room` | `readings` `events` |
| lets the row wrap | `the-page-opens-and-closes-the-list` | `readings` |
| lets the row wrap | `the-page-closes-while-a-link-has-the-focus` | `readings` `focused` `events` |
| lets the row wrap | `the-page-sets-open-with-the-focus-elsewhere` | `readings` |
| lets the row wrap | `open-says-what-the-button-did` | `open` `shown` |
| lets the row wrap | `the-event-bubbles-and-cannot-be-stopped` | `readings` `aroundEvents` |
| lets the row wrap | `focus-goes-to-the-button` | `focused` |
| lets the row wrap | `focus-brings-the-part-into-sight` | `focused` |
| lets the row wrap | `focus-without-scrolling-to-the-button` | `focused` |
| lets the row wrap | `words-with-markup-in-them-stay-words` | `readings` `shown` `labelOnButton` |
| lets the row wrap | `a-notice-on-a-view-that-the-page-hides` | `readings` `noticeShown` `noticeSaid` `noticeSum` |
| lets the row wrap | `taken-out-of-the-page-while-open` | `readings` `form` `events` |
| shows the button beside the row | `a-row-that-just-does-not-fit` | `form` |
| shows the button beside the row | `the-room-shrinks-and-grows` | `readings` |
| shows the button beside the row | `larger-text` | `form` |
| shows the button beside the row | `a-wider-typeface` | `form` |
| shows the button beside the row | `a-longer-name` | `form` |
| shows the button beside the row | `a-view-added-to-a-row-that-fits` | `form` |
| shows the button beside the row | `a-view-removed-from-the-button-so-that-the-row-fits` | `readings` |
| shows the button beside the row | `the-same-width-twice` | `readings` |
| shows the button beside the row | `a-name-longer-than-the-place` | `form` |
| shows the button beside the row | `the-list-has-every-view` | `shown` |
| shows the button beside the row | `tab-goes-into-the-list-and-the-arrows-do-nothing` | `shown` |
| shows the button beside the row | `escape-closes-the-list-only` | `readings` |
| shows the button beside the row | `a-press-beside-closes` | `readings` |
| shows the button beside the row | `tab-out-at-the-end-closes` | `readings` `expanded` |
| shows the button beside the row | `back-tab-out-at-the-start-closes` | `readings` `expanded` |
| shows the button beside the row | `following-a-link-closes` | `readings` `focusAtClick` `expanded` `focused` `events` |
| shows the button beside the row | `the-focus-that-the-page-moved-after-a-link` | `readings` `focusAtClick` |
| shows the button beside the row | `a-modifier-leaves-the-list-open` | `readings` `shown` |
| shows the button beside the row | `a-link-that-opens-in-a-new-tab-leaves-the-list-open` | `readings` `shown` |
| shows the button beside the row | `a-click-that-the-page-cancels` | `readings` `focusAtClick` `focused` `events` |
| shows the button beside the row | `opening-and-closing-sends-events-in-order` | `readings` |
| shows the button beside the row | `a-notice-on-the-current-view` | `form` |
| shows the button beside the row | `views-that-change-while-the-list-is-open` | `readings` `shown` |
| shows the button beside the row | `the-row-folds-while-a-link-has-the-focus` | `form` |
| shows the button beside the row | `the-row-comes-back-while-a-link-in-the-list-has-the-focus` | `readings` |
| shows the button beside the row | `the-focus-elsewhere-stays` | `readings` |
| shows the button beside the row | `the-link-with-the-focus-is-hidden-in-the-list` | `shown` |
| shows the button beside the row | `near-the-edge-of-the-window` | `shown` `reachable` |
| shows the button beside the row | `inside-something-that-cuts-off` | `shown` `reachable` |
| shows the button beside the row | `a-narrow-window-with-many-views` | `form` `shown` `reachable` |
| shows the button beside the row | `the-part-names-for-styling` | `shown` |
| shows the button beside the row | `the-size-of-a-control` | `shown` |
| shows the button beside the row | `the-button-sends-an-event-at-each-change` | `readings` |
| shows the button beside the row | `escape-gives-its-reason` | `readings` |
| shows the button beside the row | `a-press-beside-gives-its-reason` | `readings` |
| shows the button beside the row | `the-focus-that-leaves-gives-its-reason` | `readings` `open` `events` |
| shows the button beside the row | `the-event-of-a-link-comes-before-the-click` | `readings` `eventsAtClick` `events` |
| shows the button beside the row | `the-row-that-comes-back-gives-its-reason` | `readings` |
| shows the button beside the row | `the-views-that-all-go-give-the-reason-room` | `readings` |
| shows the button beside the row | `the-page-opens-and-closes-the-list` | `readings` |
| shows the button beside the row | `the-page-closes-while-a-link-has-the-focus` | `readings` `focused` |
| shows the button beside the row | `the-page-sets-open-with-the-focus-elsewhere` | `readings` |
| shows the button beside the row | `open-says-what-the-button-did` | `shown` |
| shows the button beside the row | `the-event-bubbles-and-cannot-be-stopped` | `readings` |
| shows the button beside the row | `words-with-markup-in-them-stay-words` | `shown` |
| shows the button beside the row | `taken-out-of-the-page-while-open` | `readings` `form` |
| keeps some views beside a More button | `an-element-that-is-no-link` | `links` |
| keeps some views beside a More button | `a-row-that-just-does-not-fit` | `form` |
| keeps some views beside a More button | `the-room-shrinks-and-grows` | `readings` |
| keeps some views beside a More button | `larger-text` | `form` |
| keeps some views beside a More button | `a-wider-typeface` | `form` |
| keeps some views beside a More button | `a-longer-name` | `form` |
| keeps some views beside a More button | `a-view-added-to-a-row-that-fits` | `form` |
| keeps some views beside a More button | `a-view-removed-from-the-button-so-that-the-row-fits` | `readings` |
| keeps some views beside a More button | `the-same-width-twice` | `readings` |
| keeps some views beside a More button | `a-hidden-view-is-not-counted` | `links` |
| keeps some views beside a More button | `a-name-longer-than-the-place` | `form` |
| keeps some views beside a More button | `the-list-has-every-view` | `shown` `links` `currentTold` `currentMarked` |
| keeps some views beside a More button | `tab-goes-into-the-list-and-the-arrows-do-nothing` | `readings` `focused` `shown` |
| keeps some views beside a More button | `escape-closes-the-list-only` | `readings` |
| keeps some views beside a More button | `a-press-beside-closes` | `readings` |
| keeps some views beside a More button | `tab-out-at-the-end-closes` | `readings` `expanded` |
| keeps some views beside a More button | `back-tab-out-at-the-start-closes` | `readings` `expanded` `focused` |
| keeps some views beside a More button | `following-a-link-closes` | `readings` `clicks` `focusAtClick` `followed` `expanded` `events` |
| keeps some views beside a More button | `the-focus-that-the-page-moved-after-a-link` | `readings` `clicks` `focusAtClick` `focused` |
| keeps some views beside a More button | `a-modifier-leaves-the-list-open` | `readings` `followed` `clicks` `shown` |
| keeps some views beside a More button | `a-link-that-opens-in-a-new-tab-leaves-the-list-open` | `readings` `followed` `clicks` `shown` |
| keeps some views beside a More button | `a-click-that-the-page-cancels` | `readings` `clicks` `focusAtClick` `events` |
| keeps some views beside a More button | `opening-and-closing-sends-events-in-order` | `readings` |
| keeps some views beside a More button | `a-notice-on-the-current-view` | `form` |
| keeps some views beside a More button | `views-that-change-while-the-list-is-open` | `readings` `shown` `links` `linkNames` `currentMarked` |
| keeps some views beside a More button | `the-row-folds-while-a-link-has-the-focus` | `form` |
| keeps some views beside a More button | `the-row-comes-back-at-the-current-view` | `readings` `focused` |
| keeps some views beside a More button | `the-row-comes-back-without-a-current-view` | `readings` |
| keeps some views beside a More button | `the-row-comes-back-while-a-link-in-the-list-has-the-focus` | `readings` `focused` |
| keeps some views beside a More button | `the-focus-elsewhere-stays` | `readings` |
| keeps some views beside a More button | `the-link-with-the-focus-is-hidden-in-the-list` | `readings` `shown` `focused` |
| keeps some views beside a More button | `near-the-edge-of-the-window` | `shown` `reachable` |
| keeps some views beside a More button | `inside-something-that-cuts-off` | `shown` `reachable` |
| keeps some views beside a More button | `a-narrow-window-with-many-views` | `form` `shown` `reachable` |
| keeps some views beside a More button | `the-part-names-for-styling` | `shown` |
| keeps some views beside a More button | `the-size-of-a-control` | `shown` |
| keeps some views beside a More button | `the-button-sends-an-event-at-each-change` | `readings` |
| keeps some views beside a More button | `escape-gives-its-reason` | `readings` |
| keeps some views beside a More button | `a-press-beside-gives-its-reason` | `readings` |
| keeps some views beside a More button | `the-focus-that-leaves-gives-its-reason` | `readings` `open` `events` |
| keeps some views beside a More button | `the-event-of-a-link-comes-before-the-click` | `readings` `clicks` `eventsAtClick` `events` |
| keeps some views beside a More button | `the-row-that-comes-back-gives-its-reason` | `readings` |
| keeps some views beside a More button | `the-views-that-all-go-give-the-reason-room` | `readings` |
| keeps some views beside a More button | `the-page-opens-and-closes-the-list` | `readings` |
| keeps some views beside a More button | `the-page-closes-while-a-link-has-the-focus` | `readings` `focused` |
| keeps some views beside a More button | `the-page-sets-open-with-the-focus-elsewhere` | `readings` |
| keeps some views beside a More button | `open-says-what-the-button-did` | `shown` |
| keeps some views beside a More button | `the-event-bubbles-and-cannot-be-stopped` | `readings` |
| keeps some views beside a More button | `words-with-markup-in-them-stay-words` | `shown` |
| keeps some views beside a More button | `taken-out-of-the-page-while-open` | `readings` `form` |
| takes turns between the two forms | `a-row-that-just-fits` | `settled` |
| takes turns between the two forms | `a-row-that-just-does-not-fit` | `settled` |
| takes turns between the two forms | `the-same-width-twice` | `settled` |
| does not measure anew when the room changes | `the-room-shrinks-and-grows` | `readings` |
| does not measure anew when the room changes | `the-same-width-twice` | `readings` |
| does not measure anew when the room changes | `the-row-folds-while-a-link-has-the-focus` | `form` `focused` |
| does not measure anew when the room changes | `the-row-comes-back-at-the-current-view` | `form` `focused` |
| does not measure anew when the room changes | `the-row-comes-back-without-a-current-view` | `form` `focused` |
| does not measure anew when the room changes | `the-row-comes-back-while-a-link-in-the-list-has-the-focus` | `form` |
| does not measure anew when the room changes | `the-focus-elsewhere-stays` | `readings` |
| does not measure anew when the room changes | `the-part-names-for-styling` | `shown` `parts` |
| does not measure anew when the room changes | `the-row-that-comes-back-gives-its-reason` | `form` `shown` `open` `events` |
| does not measure anew when the text grows | `larger-text` | `form` |
| does not measure anew when the typeface changes | `a-wider-typeface` | `form` |
| does not measure anew when a name changes | `a-longer-name` | `form` |
| does not measure anew when the views change | `no-view-is-nothing` | `form` |
| does not measure anew when the views change | `a-view-added-to-a-row-that-fits` | `form` |
| does not measure anew when the views change | `a-view-removed-from-the-button-so-that-the-row-fits` | `readings` |
| does not measure anew when the views change | `the-views-that-all-go-give-the-reason-room` | `form` `shown` `open` `events` |
| does not tell the button as a button | `a-row-that-just-does-not-fit` | `buttonTold` |
| does not tell the button as a button | `the-button-says-name-place-and-number` | `buttonTold` |
| does not tell that the list is open | `the-button-says-name-place-and-number` | `expanded` |
| does not tell that the list is open | `a-modifier-leaves-the-list-open` | `expanded` |
| does not tell that the list is open | `the-page-opens-and-closes-the-list` | `readings` |
| does not tell that the list is open | `taken-out-of-the-page-while-open` | `readings` |
| keeps saying open after it has closed | `escape-closes-the-list-only` | `expanded` |
| keeps saying open after it has closed | `a-press-beside-closes` | `expanded` |
| keeps saying open after it has closed | `tab-out-at-the-end-closes` | `expanded` |
| keeps saying open after it has closed | `back-tab-out-at-the-start-closes` | `expanded` |
| keeps saying open after it has closed | `following-a-link-closes` | `expanded` |
| keeps saying open after it has closed | `the-page-opens-and-closes-the-list` | `expanded` |
| keeps saying open after it has closed | `taken-out-of-the-page-while-open` | `expanded` |
| leaves the place off the button | `an-element-that-is-no-link` | `buttonShows` |
| leaves the place off the button | `the-button-says-name-place-and-number` | `buttonShows` `buttonSays` |
| leaves the place off the button | `a-hidden-view-is-not-counted` | `buttonShows` `buttonSays` |
| leaves the place off the button | `a-view-added-while-closed` | `readings` `buttonShows` |
| leaves the place off the button | `a-view-removed-while-closed` | `readings` `buttonShows` |
| leaves the place off the button | `a-view-hidden-and-shown-again` | `readings` `buttonShows` |
| leaves the place off the button | `another-view-becomes-the-current-one` | `readings` `buttonShows` |
| leaves the place off the button | `views-that-change-while-the-list-is-open` | `buttonShows` |
| leaves the place off the button | `two-current-views` | `buttonShows` |
| leaves the place off the button | `words-with-markup-in-them-stay-words` | `readings` |
| leaves the number of views off the button | `an-element-that-is-no-link` | `buttonShows` |
| leaves the number of views off the button | `the-button-says-name-place-and-number` | `buttonShows` `buttonSays` |
| leaves the number of views off the button | `the-button-without-a-current-view` | `buttonShows` `buttonSays` |
| leaves the number of views off the button | `a-hidden-view-is-not-counted` | `buttonShows` `buttonSays` |
| leaves the number of views off the button | `a-view-added-while-closed` | `readings` `buttonShows` |
| leaves the number of views off the button | `a-view-removed-while-closed` | `readings` `buttonShows` |
| leaves the number of views off the button | `a-view-hidden-and-shown-again` | `readings` `buttonShows` |
| leaves the number of views off the button | `another-view-becomes-the-current-one` | `readings` `buttonShows` |
| leaves the number of views off the button | `views-that-change-while-the-list-is-open` | `buttonShows` |
| leaves the number of views off the button | `two-current-views` | `buttonShows` |
| leaves the number of views off the button | `words-with-markup-in-them-stay-words` | `readings` |
| does not say what it shows | `the-button-says-name-place-and-number` | `buttonSays` |
| does not say what it shows | `the-button-without-a-current-view` | `buttonSays` `labelOnButton` |
| does not say what it shows | `a-hidden-view-is-not-counted` | `buttonSays` |
| does not say what it shows | `the-current-view-renamed` | `readings` `nameNow` |
| does not say what it shows | `words-with-markup-in-them-stay-words` | `readings` `labelOnButton` |
| does not show what it says | `an-element-that-is-no-link` | `buttonShows` |
| does not show what it says | `the-button-says-name-place-and-number` | `buttonShows` |
| does not show what it says | `the-button-without-a-current-view` | `buttonShows` `labelOnButton` |
| does not show what it says | `a-hidden-view-is-not-counted` | `buttonShows` |
| does not show what it says | `a-view-added-while-closed` | `readings` `buttonShows` |
| does not show what it says | `a-view-removed-while-closed` | `readings` `buttonShows` |
| does not show what it says | `a-view-hidden-and-shown-again` | `readings` `buttonShows` |
| does not show what it says | `the-current-view-renamed` | `readings` `nameNow` |
| does not show what it says | `another-view-becomes-the-current-one` | `readings` `buttonShows` |
| does not show what it says | `views-that-change-while-the-list-is-open` | `buttonShows` |
| does not show what it says | `two-current-views` | `buttonShows` |
| does not show what it says | `words-with-markup-in-them-stay-words` | `readings` `labelOnButton` |
| names the first view and not the current one | `an-element-that-is-no-link` | `buttonShows` |
| names the first view and not the current one | `the-button-says-name-place-and-number` | `buttonShows` `buttonSays` |
| names the first view and not the current one | `a-hidden-view-is-not-counted` | `buttonShows` `buttonSays` |
| names the first view and not the current one | `a-view-added-while-closed` | `readings` `buttonShows` |
| names the first view and not the current one | `a-view-removed-while-closed` | `readings` `buttonShows` |
| names the first view and not the current one | `a-view-hidden-and-shown-again` | `readings` `buttonShows` |
| names the first view and not the current one | `another-view-becomes-the-current-one` | `readings` `buttonShows` |
| names the first view and not the current one | `views-that-change-while-the-list-is-open` | `buttonShows` |
| names the first view and not the current one | `two-current-views` | `buttonShows` |
| leaves the label off the button | `the-button-without-a-current-view` | `labelOnButton` |
| leaves the label off the button | `words-with-markup-in-them-stay-words` | `labelOnButton` |
| counts hidden views | `a-hidden-view-is-not-counted` | `buttonShows` `buttonSays` `links` |
| counts hidden views | `a-view-hidden-and-shown-again` | `readings` |
| counts hidden views | `views-that-change-while-the-list-is-open` | `links` `linkNames` `buttonShows` |
| counts hidden views | `the-link-with-the-focus-is-hidden-in-the-list` | `focused` |
| counts hidden views | `a-notice-on-a-view-that-the-page-hides` | `noticeShown` `noticeSaid` `noticeSum` |
| cuts off a long name | `a-name-longer-than-the-place` | `nameWhole` |
| lets a long name push the button out of its place | `a-name-longer-than-the-place` | `inPlace` |
| does not open on a press | `an-element-that-is-no-link` | `links` |
| does not open on a press | `the-button-says-name-place-and-number` | `expanded` |
| does not open on a press | `a-hidden-view-is-not-counted` | `links` |
| does not open on a press | `the-list-has-every-view` | `shown` `links` `currentTold` `currentMarked` |
| does not open on a press | `tab-goes-into-the-list-and-the-arrows-do-nothing` | `readings` `focused` `shown` |
| does not open on a press | `escape-closes-the-list-only` | `readings` `focused` |
| does not open on a press | `a-press-beside-closes` | `readings` |
| does not open on a press | `tab-out-at-the-end-closes` | `readings` |
| does not open on a press | `back-tab-out-at-the-start-closes` | `readings` |
| does not open on a press | `following-a-link-closes` | `readings` `clicks` `focusAtClick` `followed` `events` |
| does not open on a press | `the-focus-that-the-page-moved-after-a-link` | `readings` `clicks` `focusAtClick` `focused` |
| does not open on a press | `a-modifier-leaves-the-list-open` | `readings` `followed` `clicks` `shown` `expanded` |
| does not open on a press | `a-link-that-opens-in-a-new-tab-leaves-the-list-open` | `readings` `followed` `clicks` `shown` |
| does not open on a press | `a-click-that-the-page-cancels` | `readings` `clicks` `focusAtClick` `events` |
| does not open on a press | `opening-and-closing-sends-events-in-order` | `readings` `events` |
| does not open on a press | `views-that-change-while-the-list-is-open` | `readings` `shown` `links` `linkNames` `currentMarked` |
| does not open on a press | `the-row-comes-back-while-a-link-in-the-list-has-the-focus` | `readings` `focused` |
| does not open on a press | `the-link-with-the-focus-is-hidden-in-the-list` | `readings` `shown` `focused` |
| does not open on a press | `two-current-views` | `currentMarked` |
| does not open on a press | `near-the-edge-of-the-window` | `shown` `reachable` |
| does not open on a press | `inside-something-that-cuts-off` | `shown` `reachable` |
| does not open on a press | `a-narrow-window-with-many-views` | `shown` `reachable` |
| does not open on a press | `the-part-names-for-styling` | `shown` `parts` |
| does not open on a press | `the-size-of-a-control` | `shown` |
| does not open on a press | `the-button-sends-an-event-at-each-change` | `readings` `events` |
| does not open on a press | `escape-gives-its-reason` | `readings` `events` |
| does not open on a press | `a-press-beside-gives-its-reason` | `readings` `events` |
| does not open on a press | `the-focus-that-leaves-gives-its-reason` | `readings` `events` |
| does not open on a press | `the-event-of-a-link-comes-before-the-click` | `readings` `clicks` `eventsAtClick` `events` |
| does not open on a press | `the-row-that-comes-back-gives-its-reason` | `readings` `events` |
| does not open on a press | `the-views-that-all-go-give-the-reason-room` | `readings` `events` |
| does not open on a press | `the-page-closes-while-a-link-has-the-focus` | `readings` `focused` `events` |
| does not open on a press | `open-says-what-the-button-did` | `open` `shown` |
| does not open on a press | `the-event-bubbles-and-cannot-be-stopped` | `readings` `aroundEvents` |
| does not open on a press | `words-with-markup-in-them-stay-words` | `shown` `linkNames` |
| does not open on a press | `taken-out-of-the-page-while-open` | `readings` `events` |
| moves the focus into the list when it opens | `the-list-has-every-view` | `focused` |
| moves the focus into the list when it opens | `tab-goes-into-the-list-and-the-arrows-do-nothing` | `readings` `focused` |
| moves the focus into the list when it opens | `escape-closes-the-list-only` | `readings` |
| moves the focus into the list when it opens | `tab-out-at-the-end-closes` | `readings` |
| moves the focus into the list when it opens | `back-tab-out-at-the-start-closes` | `readings` `shown` `expanded` `focused` |
| moves the focus into the list when it opens | `the-focus-that-the-page-moved-after-a-link` | `readings` `clicks` `focusAtClick` `focused` |
| moves the focus into the list when it opens | `the-row-comes-back-while-a-link-in-the-list-has-the-focus` | `readings` `focused` |
| moves the focus into the list when it opens | `the-link-with-the-focus-is-hidden-in-the-list` | `readings` |
| moves the focus into the list when it opens | `the-focus-that-leaves-gives-its-reason` | `readings` |
| moves the focus into the list when it opens | `the-page-closes-while-a-link-has-the-focus` | `readings` |
| leaves the current view out of the list | `an-element-that-is-no-link` | `links` |
| leaves the current view out of the list | `a-hidden-view-is-not-counted` | `links` |
| leaves the current view out of the list | `the-list-has-every-view` | `links` `currentTold` `currentMarked` |
| leaves the current view out of the list | `tab-out-at-the-end-closes` | `readings` |
| leaves the current view out of the list | `the-focus-that-the-page-moved-after-a-link` | `readings` `clicks` `focusAtClick` `focused` |
| leaves the current view out of the list | `views-that-change-while-the-list-is-open` | `readings` `links` `linkNames` `currentMarked` |
| leaves the current view out of the list | `two-current-views` | `currentMarked` |
| leaves the current view out of the list | `the-focus-that-leaves-gives-its-reason` | `readings` |
| marks the current view by colour only | `the-list-has-every-view` | `currentMarked` |
| marks the current view by colour only | `views-that-change-while-the-list-is-open` | `currentMarked` |
| marks the current view by colour only | `two-current-views` | `currentMarked` |
| marks every current view in the list | `two-current-views` | `currentMarked` |
| does not let Tab into the list | `tab-goes-into-the-list-and-the-arrows-do-nothing` | `readings` `focused` `shown` |
| does not let Tab into the list | `escape-closes-the-list-only` | `readings` `focused` |
| does not let Tab into the list | `a-press-beside-closes` | `readings` |
| does not let Tab into the list | `tab-out-at-the-end-closes` | `readings` |
| does not let Tab into the list | `back-tab-out-at-the-start-closes` | `readings` |
| does not let Tab into the list | `the-focus-that-the-page-moved-after-a-link` | `readings` `clicks` `focusAtClick` `focused` |
| does not let Tab into the list | `the-row-comes-back-while-a-link-in-the-list-has-the-focus` | `readings` `focused` |
| does not let Tab into the list | `the-link-with-the-focus-is-hidden-in-the-list` | `readings` `shown` `focused` |
| does not let Tab into the list | `the-focus-that-leaves-gives-its-reason` | `readings` |
| does not let Tab into the list | `the-page-closes-while-a-link-has-the-focus` | `readings` `focused` `events` |
| closes when Tab goes into the list | `tab-goes-into-the-list-and-the-arrows-do-nothing` | `focused` `shown` |
| closes when Tab goes into the list | `escape-closes-the-list-only` | `readings` `focused` |
| closes when Tab goes into the list | `a-press-beside-closes` | `readings` |
| closes when Tab goes into the list | `tab-out-at-the-end-closes` | `readings` |
| closes when Tab goes into the list | `back-tab-out-at-the-start-closes` | `readings` |
| closes when Tab goes into the list | `the-focus-that-the-page-moved-after-a-link` | `readings` `clicks` `focusAtClick` `focused` |
| closes when Tab goes into the list | `the-link-with-the-focus-is-hidden-in-the-list` | `readings` `shown` `focused` |
| closes when Tab goes into the list | `the-focus-that-leaves-gives-its-reason` | `readings` |
| closes when Tab goes into the list | `the-page-closes-while-a-link-has-the-focus` | `readings` `focused` `events` |
| closes when the focus goes back to the button | `back-tab-out-at-the-start-closes` | `readings` |
| does not close on Escape | `escape-closes-the-list-only` | `shown` `expanded` `focused` |
| does not close on Escape | `opening-and-closing-sends-events-in-order` | `events` |
| does not close on Escape | `escape-gives-its-reason` | `shown` `open` `events` |
| does not close on Escape | `the-event-bubbles-and-cannot-be-stopped` | `shown` `open` `aroundEvents` |
| does not give the focus back on Escape | `escape-closes-the-list-only` | `focused` |
| lets Escape close what the part stands in | `escape-closes-the-list-only` | `outerOpen` |
| does not close on a press beside it | `a-press-beside-closes` | `shown` `expanded` |
| does not close on a press beside it | `opening-and-closing-sends-events-in-order` | `shown` `events` |
| does not close on a press beside it | `a-press-beside-gives-its-reason` | `shown` `open` `events` |
| takes the focus back on a press beside it | `a-press-beside-closes` | `focused` |
| stays open when the focus goes out forward | `tab-out-at-the-end-closes` | `shown` `expanded` |
| stays open when the focus goes out forward | `the-focus-that-leaves-gives-its-reason` | `shown` `open` `events` |
| stays open when the focus goes out backwards | `back-tab-out-at-the-start-closes` | `shown` `expanded` |
| stays open after a link is followed | `following-a-link-closes` | `focusAtClick` `shown` `expanded` `focused` `events` |
| stays open after a link is followed | `the-focus-that-the-page-moved-after-a-link` | `focusAtClick` `shown` |
| stays open after a link is followed | `a-click-that-the-page-cancels` | `focusAtClick` `focused` `shown` `events` |
| stays open after a link is followed | `the-event-of-a-link-comes-before-the-click` | `eventsAtClick` `shown` `events` |
| gives the focus back after the page has heard the click | `following-a-link-closes` | `focusAtClick` |
| gives the focus back after the page has heard the click | `the-focus-that-the-page-moved-after-a-link` | `focusAtClick` |
| gives the focus back after the page has heard the click | `a-click-that-the-page-cancels` | `focusAtClick` |
| takes the focus back although the page has moved it | `the-focus-that-the-page-moved-after-a-link` | `focused` |
| closes on a press with a modifier | `a-modifier-leaves-the-list-open` | `followed` `clicks` `shown` `expanded` |
| closes when a link opens in a new tab | `a-link-that-opens-in-a-new-tab-leaves-the-list-open` | `shown` |
| waits to see whether the page cancels the click | `a-click-that-the-page-cancels` | `focusAtClick` `focused` `shown` `events` |
| leaves a notice off the button | `a-notice-on-another-view` | `noticeShown` `noticeSaid` |
| leaves a notice off the button | `notices-on-two-views` | `noticeSum` `noticeShown` `noticeSaid` |
| leaves a notice off the button | `a-notice-that-goes-again` | `readings` |
| leaves a notice off the button | `words-with-markup-in-them-stay-words` | `readings` |
| leaves a notice off the button | `a-notice-on-a-view-that-the-page-hides` | `readings` `noticeShown` `noticeSaid` `noticeSum` |
| shows a notice and does not say it | `a-notice-on-another-view` | `noticeSaid` |
| shows a notice and does not say it | `notices-on-two-views` | `noticeSum` `noticeSaid` |
| shows a notice and does not say it | `a-notice-that-goes-again` | `readings` |
| shows a notice and does not say it | `words-with-markup-in-them-stay-words` | `readings` |
| shows a notice and does not say it | `a-notice-on-a-view-that-the-page-hides` | `readings` `noticeSaid` `noticeSum` |
| says a notice and does not show it | `a-notice-on-another-view` | `noticeShown` |
| says a notice and does not show it | `notices-on-two-views` | `noticeSum` `noticeShown` |
| says a notice and does not show it | `a-notice-that-goes-again` | `readings` |
| says a notice and does not show it | `words-with-markup-in-them-stay-words` | `readings` |
| says a notice and does not show it | `a-notice-on-a-view-that-the-page-hides` | `readings` `noticeShown` `noticeSum` |
| names the notice of the current view | `a-notice-on-the-current-view` | `noticeShown` `noticeSaid` |
| does not say how many more ask for attention | `notices-on-two-views` | `noticeSum` |
| does not say how many more ask for attention | `a-notice-on-a-view-that-the-page-hides` | `readings` |
| keeps a notice that is gone | `a-notice-that-goes-again` | `noticeShown` `noticeSaid` |
| adds words to the row for a notice | `a-notice-in-the-row-adds-nothing` | `adds` |
| does not take up an added view | `a-view-added-to-a-row-that-fits` | `form` |
| does not take up an added view | `a-view-removed-from-the-button-so-that-the-row-fits` | `readings` |
| does not take up an added view | `a-view-added-while-closed` | `buttonShows` |
| does not take up an added view | `views-that-change-while-the-list-is-open` | `links` `linkNames` `buttonShows` |
| does not take up a removed view | `no-view-is-nothing` | `form` `landmark` |
| does not take up a removed view | `a-view-removed-from-the-button-so-that-the-row-fits` | `form` `rowFault` |
| does not take up a removed view | `a-view-removed-while-closed` | `buttonShows` |
| does not take up a removed view | `views-that-change-while-the-list-is-open` | `links` `linkNames` `buttonShows` |
| does not take up a removed view | `the-link-with-the-focus-is-removed` | `links` `focused` |
| does not take up a removed view | `the-last-link-with-the-focus-is-removed` | `links` `focused` |
| does not take up a removed view | `the-views-that-all-go-give-the-reason-room` | `form` `shown` `open` `events` |
| does not take up a view that is hidden later | `a-view-hidden-and-shown-again` | `readings` |
| does not take up a view that is hidden later | `views-that-change-while-the-list-is-open` | `links` `linkNames` `buttonShows` |
| does not take up a view that is hidden later | `the-link-with-the-focus-is-hidden-in-the-list` | `focused` |
| does not take up a view that is hidden later | `a-notice-on-a-view-that-the-page-hides` | `noticeShown` `noticeSaid` `noticeSum` |
| does not take up a new name | `a-longer-name` | `form` |
| does not take up a new name | `the-current-view-renamed` | `nameNow` |
| does not take up a new name | `views-that-change-while-the-list-is-open` | `linkNames` |
| does not take up a new current view | `another-view-becomes-the-current-one` | `buttonShows` `markedByPage` |
| does not take up a new current view | `views-that-change-while-the-list-is-open` | `currentMarked` `buttonShows` |
| does not take up a new current view | `words-with-markup-in-them-stay-words` | `labelOnButton` |
| does not take up changes in the open list | `views-that-change-while-the-list-is-open` | `links` `linkNames` `currentMarked` `buttonShows` |
| does not take up changes in the open list | `the-link-with-the-focus-is-hidden-in-the-list` | `focused` |
| does not take up changes in the open list | `the-views-that-all-go-give-the-reason-room` | `form` `shown` `open` `events` |
| does not move the focus to the button when the row folds | `the-row-folds-while-a-link-has-the-focus` | `focused` |
| loses the focus when the row comes back | `the-row-comes-back-at-the-current-view` | `focused` |
| loses the focus when the row comes back | `the-row-comes-back-without-a-current-view` | `focused` |
| goes to the first link although a view is current | `the-row-comes-back-at-the-current-view` | `focused` |
| does not take the focus to the first link when none is current | `the-row-comes-back-without-a-current-view` | `focused` |
| takes the focus when the forms change | `the-focus-elsewhere-stays` | `readings` `focused` |
| takes the focus from a link of the list when the row comes back | `the-row-comes-back-while-a-link-in-the-list-has-the-focus` | `focused` |
| loses the focus when its link goes | `the-link-with-the-focus-is-removed` | `focused` |
| loses the focus when its link goes | `the-last-link-with-the-focus-is-removed` | `focused` |
| loses the focus when its link goes | `the-link-with-the-focus-is-hidden-in-the-list` | `focused` |
| goes to the first link when the focused one goes | `the-link-with-the-focus-is-removed` | `focused` |
| goes to the first link when the focused one goes | `the-last-link-with-the-focus-is-removed` | `focused` |
| goes to the first link when the focused one goes | `the-link-with-the-focus-is-hidden-in-the-list` | `focused` |
| does not go to the link before when the last one goes | `the-last-link-with-the-focus-is-removed` | `focused` |
| lets the second current view count | `two-current-views` | `buttonShows` `currentMarked` |
| does not warn about two current views | `two-current-views` | `warned` |
| draws the list inside the page | `near-the-edge-of-the-window` | `pageMoved` |
| draws the list inside the page | `inside-something-that-cuts-off` | `pageMoved` |
| lets the list leave the window | `near-the-edge-of-the-window` | `inWindow` `reachable` |
| lets the list leave the window | `a-narrow-window-with-many-views` | `inWindow` |
| lets the list be cut off | `inside-something-that-cuts-off` | `reachable` |
| does not let a long list be scrolled | `near-the-edge-of-the-window` | `reachable` |
| does not let a long list be scrolled | `inside-something-that-cuts-off` | `reachable` |
| does not let a long list be scrolled | `a-narrow-window-with-many-views` | `reachable` |
| gives the row no part name | `the-part-names-for-styling` | `readings` |
| gives the button no part name | `the-part-names-for-styling` | `parts` |
| gives the list no part name | `the-part-names-for-styling` | `parts` |
| draws what is pressed smaller than a control | `the-size-of-a-control` | `smallTargets` |
| does not say by the property that the list is open | `the-button-sends-an-event-at-each-change` | `readings` |
| does not say by the property that the list is open | `escape-gives-its-reason` | `readings` |
| does not say by the property that the list is open | `a-press-beside-gives-its-reason` | `readings` |
| does not say by the property that the list is open | `the-focus-that-leaves-gives-its-reason` | `readings` |
| does not say by the property that the list is open | `the-row-that-comes-back-gives-its-reason` | `readings` |
| does not say by the property that the list is open | `the-views-that-all-go-give-the-reason-room` | `readings` |
| does not say by the property that the list is open | `the-page-opens-and-closes-the-list` | `readings` |
| does not say by the property that the list is open | `the-page-closes-while-a-link-has-the-focus` | `readings` |
| does not say by the property that the list is open | `the-page-sets-open-with-the-focus-elsewhere` | `readings` |
| does not say by the property that the list is open | `open-says-what-the-button-did` | `open` |
| does not say by the property that the list is open | `the-event-bubbles-and-cannot-be-stopped` | `readings` |
| does not say by the property that the list is open | `taken-out-of-the-page-while-open` | `readings` |
| says open by the property after the list has closed | `the-button-sends-an-event-at-each-change` | `open` |
| says open by the property after the list has closed | `escape-gives-its-reason` | `open` |
| says open by the property after the list has closed | `a-press-beside-gives-its-reason` | `open` |
| says open by the property after the list has closed | `the-focus-that-leaves-gives-its-reason` | `open` |
| says open by the property after the list has closed | `the-row-that-comes-back-gives-its-reason` | `open` |
| says open by the property after the list has closed | `the-views-that-all-go-give-the-reason-room` | `open` |
| says open by the property after the list has closed | `the-page-opens-and-closes-the-list` | `open` |
| says open by the property after the list has closed | `the-page-closes-while-a-link-has-the-focus` | `open` |
| says open by the property after the list has closed | `the-page-sets-open-with-the-focus-elsewhere` | `open` |
| says open by the property after the list has closed | `the-event-bubbles-and-cannot-be-stopped` | `open` |
| says open by the property after the list has closed | `taken-out-of-the-page-while-open` | `open` |
| takes open from the page where there is no button | `open-set-in-a-row-stays-false` | `open` |
| takes open from the page where there is no button | `open-set-with-no-view-stays-false` | `open` |
| does not open when the page sets open | `the-page-opens-and-closes-the-list` | `readings` |
| does not open when the page sets open | `the-page-sets-open-with-the-focus-elsewhere` | `readings` |
| does not close when the page sets open | `the-page-opens-and-closes-the-list` | `shown` `open` `expanded` |
| does not close when the page sets open | `the-page-closes-while-a-link-has-the-focus` | `shown` `open` `focused` |
| does not close when the page sets open | `the-page-sets-open-with-the-focus-elsewhere` | `shown` `open` |
| sends an event when the page sets open | `the-page-opens-and-closes-the-list` | `events` |
| sends an event when the page sets open | `the-page-closes-while-a-link-has-the-focus` | `events` |
| sends an event when the page sets open | `the-page-sets-open-with-the-focus-elsewhere` | `events` |
| moves the focus when the page sets open | `the-page-opens-and-closes-the-list` | `readings` `focused` |
| moves the focus when the page sets open | `the-page-sets-open-with-the-focus-elsewhere` | `readings` `focused` |
| loses the focus when the page closes the list | `the-page-closes-while-a-link-has-the-focus` | `focused` |
| sends no event when the button opens the list | `following-a-link-closes` | `events` |
| sends no event when the button opens the list | `a-click-that-the-page-cancels` | `events` |
| sends no event when the button opens the list | `opening-and-closing-sends-events-in-order` | `events` |
| sends no event when the button opens the list | `the-button-sends-an-event-at-each-change` | `readings` `events` |
| sends no event when the button opens the list | `escape-gives-its-reason` | `events` |
| sends no event when the button opens the list | `a-press-beside-gives-its-reason` | `events` |
| sends no event when the button opens the list | `the-focus-that-leaves-gives-its-reason` | `events` |
| sends no event when the button opens the list | `the-event-of-a-link-comes-before-the-click` | `eventsAtClick` `events` |
| sends no event when the button opens the list | `the-row-that-comes-back-gives-its-reason` | `events` |
| sends no event when the button opens the list | `the-views-that-all-go-give-the-reason-room` | `events` |
| sends no event when the button opens the list | `the-page-closes-while-a-link-has-the-focus` | `events` |
| sends no event when the button opens the list | `the-event-bubbles-and-cannot-be-stopped` | `aroundEvents` |
| sends no event when the button opens the list | `taken-out-of-the-page-while-open` | `events` |
| sends no event when the button closes the list | `the-button-sends-an-event-at-each-change` | `events` |
| sends no event for Escape | `opening-and-closing-sends-events-in-order` | `events` |
| sends no event for Escape | `escape-gives-its-reason` | `events` |
| sends no event for Escape | `the-event-bubbles-and-cannot-be-stopped` | `aroundEvents` |
| sends no event for a press beside | `opening-and-closing-sends-events-in-order` | `events` |
| sends no event for a press beside | `a-press-beside-gives-its-reason` | `events` |
| sends no event when the focus leaves | `the-focus-that-leaves-gives-its-reason` | `events` |
| sends no event for a followed link | `following-a-link-closes` | `events` |
| sends no event for a followed link | `a-click-that-the-page-cancels` | `events` |
| sends no event for a followed link | `the-event-of-a-link-comes-before-the-click` | `eventsAtClick` `events` |
| sends no event when the row comes back | `the-row-that-comes-back-gives-its-reason` | `events` |
| sends no event when the last view goes | `the-views-that-all-go-give-the-reason-room` | `events` |
| gives button as every reason | `following-a-link-closes` | `events` |
| gives button as every reason | `a-click-that-the-page-cancels` | `events` |
| gives button as every reason | `opening-and-closing-sends-events-in-order` | `events` |
| gives button as every reason | `escape-gives-its-reason` | `events` |
| gives button as every reason | `a-press-beside-gives-its-reason` | `events` |
| gives button as every reason | `the-focus-that-leaves-gives-its-reason` | `events` |
| gives button as every reason | `the-event-of-a-link-comes-before-the-click` | `eventsAtClick` `events` |
| gives button as every reason | `the-row-that-comes-back-gives-its-reason` | `events` |
| gives button as every reason | `the-views-that-all-go-give-the-reason-room` | `events` |
| gives button as every reason | `the-event-bubbles-and-cannot-be-stopped` | `aroundEvents` |
| sends the old state in the event | `following-a-link-closes` | `events` |
| sends the old state in the event | `a-click-that-the-page-cancels` | `events` |
| sends the old state in the event | `opening-and-closing-sends-events-in-order` | `events` |
| sends the old state in the event | `the-button-sends-an-event-at-each-change` | `readings` `events` |
| sends the old state in the event | `escape-gives-its-reason` | `events` |
| sends the old state in the event | `a-press-beside-gives-its-reason` | `events` |
| sends the old state in the event | `the-focus-that-leaves-gives-its-reason` | `events` |
| sends the old state in the event | `the-event-of-a-link-comes-before-the-click` | `eventsAtClick` `events` |
| sends the old state in the event | `the-row-that-comes-back-gives-its-reason` | `events` |
| sends the old state in the event | `the-views-that-all-go-give-the-reason-room` | `events` |
| sends the old state in the event | `the-page-closes-while-a-link-has-the-focus` | `events` |
| sends the old state in the event | `the-event-bubbles-and-cannot-be-stopped` | `aroundEvents` |
| sends the old state in the event | `taken-out-of-the-page-while-open` | `events` |
| sends each event twice | `following-a-link-closes` | `events` |
| sends each event twice | `a-click-that-the-page-cancels` | `events` |
| sends each event twice | `opening-and-closing-sends-events-in-order` | `events` |
| sends each event twice | `the-button-sends-an-event-at-each-change` | `readings` `events` |
| sends each event twice | `escape-gives-its-reason` | `events` |
| sends each event twice | `a-press-beside-gives-its-reason` | `events` |
| sends each event twice | `the-focus-that-leaves-gives-its-reason` | `events` |
| sends each event twice | `the-event-of-a-link-comes-before-the-click` | `eventsAtClick` `events` |
| sends each event twice | `the-row-that-comes-back-gives-its-reason` | `events` |
| sends each event twice | `the-views-that-all-go-give-the-reason-room` | `events` |
| sends each event twice | `the-page-closes-while-a-link-has-the-focus` | `events` |
| sends each event twice | `the-event-bubbles-and-cannot-be-stopped` | `aroundEvents` |
| sends each event twice | `taken-out-of-the-page-while-open` | `events` |
| sends the event of a link after the click | `the-event-of-a-link-comes-before-the-click` | `eventsAtClick` |
| keeps the event from bubbling | `the-event-bubbles-and-cannot-be-stopped` | `aroundEvents` |
| lets a listener stop the change | `the-event-bubbles-and-cannot-be-stopped` | `readings` `aroundEvents` |
| does not take focus() to the button | `focus-goes-to-the-button` | `focused` |
| does not take focus() to the button | `focus-brings-the-part-into-sight` | `focused` `pageScrolled` |
| does not take focus() to the button | `focus-without-scrolling-to-the-button` | `focused` |
| takes focus() to the first link although a view is current | `focus-goes-to-the-current-views-link` | `focused` |
| takes focus() to the first link although a view is current | `focus-without-scrolling-to-a-link` | `focused` |
| does not take focus() to the first link when none is current | `focus-goes-to-the-first-link-without-a-current-view` | `focused` |
| leaves out the options of focus() | `focus-without-scrolling-to-the-button` | `pageScrolled` |
| leaves out the options of focus() | `focus-without-scrolling-to-a-link` | `pageScrolled` |
| never scrolls to what focus() goes to | `focus-brings-the-part-into-sight` | `pageScrolled` |
| names the last view that asks for attention | `notices-on-two-views` | `noticeShown` `noticeSaid` |
| names the last view that asks for attention | `a-notice-on-a-view-that-the-page-hides` | `readings` |
| lets a hidden view ask for attention | `a-notice-on-a-view-that-the-page-hides` | `noticeShown` `noticeSaid` `noticeSum` |
| stays open when it is taken out of the page | `taken-out-of-the-page-while-open` | `shown` `open` `expanded` |
| sends an event when it is taken out of the page | `taken-out-of-the-page-while-open` | `events` |
| throws when focus() is called with no view | `focus-with-no-view-does-nothing` | `threw` |
| takes the focus away on focus() with no view | `focus-with-no-view-does-nothing` | `focused` |
| reads the current name on the button as markup | `words-with-markup-in-them-stay-words` | `readings` |
| reads the notice words as markup | `words-with-markup-in-them-stay-words` | `readings` `noElement` |
| reads the label as markup | `words-with-markup-in-them-stay-words` | `readings` `labelOnButton` `noElement` |
| reads the names in the list as markup | `words-with-markup-in-them-stay-words` | `linkNames` `noElement` |
| gives the part no landmark | `views-that-are-all-hidden-are-nothing` | `readings` |
| does not name the landmark | `views-that-are-all-hidden-are-nothing` | `readings` |
| keeps a landmark when there is no view | `views-that-are-all-hidden-are-nothing` | `landmark` |
| keeps an empty row when there is no view | `views-that-are-all-hidden-are-nothing` | `form` |
| lets the arrows move the focus | `the-up-and-left-arrows-do-nothing-either` | `readings` `keysLeft` `focused` |
| keeps the arrows from the browser | `the-up-and-left-arrows-do-nothing-either` | `keysLeft` |
| leaves the links out of the Tab order | `the-up-and-left-arrows-do-nothing-either` | `readings` `focused` `shown` |
| measures the window and not its own place | `a-view-hidden-so-that-the-row-fits` | `readings` |
| measures the window and not its own place | `the-up-and-left-arrows-do-nothing-either` | `readings` `focused` `shown` |
| folds a row that just fits | `a-view-hidden-so-that-the-row-fits` | `form` `rowFault` |
| keeps a row that just does not fit | `the-up-and-left-arrows-do-nothing-either` | `readings` `focused` `shown` |
| lets the row be cut off | `a-view-hidden-so-that-the-row-fits` | `readings` |
| lets the row be cut off | `the-up-and-left-arrows-do-nothing-either` | `readings` `focused` `shown` |
| lets the row scroll | `a-view-hidden-so-that-the-row-fits` | `readings` |
| lets the row scroll | `the-up-and-left-arrows-do-nothing-either` | `readings` `focused` `shown` |
| lets the row wrap | `a-view-hidden-so-that-the-row-fits` | `readings` |
| lets the row wrap | `the-up-and-left-arrows-do-nothing-either` | `readings` `focused` `shown` |
| shows the button beside the row | `a-view-hidden-so-that-the-row-fits` | `readings` |
| shows the button beside the row | `the-up-and-left-arrows-do-nothing-either` | `readings` `shown` |
| keeps some views beside a More button | `a-view-hidden-so-that-the-row-fits` | `readings` |
| keeps some views beside a More button | `the-up-and-left-arrows-do-nothing-either` | `readings` `focused` `shown` |
| does not measure anew when the room changes | `the-up-and-left-arrows-do-nothing-either` | `readings` `focused` `shown` |
| does not measure anew when the views change | `a-view-hidden-so-that-the-row-fits` | `readings` |
| does not measure anew when the views change | `views-that-are-all-hidden-are-nothing` | `form` |
| counts hidden views | `a-view-hidden-so-that-the-row-fits` | `form` `rowFault` |
| counts hidden views | `views-that-are-all-hidden-are-nothing` | `form` `landmark` |
| does not open on a press | `the-up-and-left-arrows-do-nothing-either` | `focused` `shown` |
| moves the focus into the list when it opens | `the-up-and-left-arrows-do-nothing-either` | `focused` |
| does not let Tab into the list | `the-up-and-left-arrows-do-nothing-either` | `focused` `shown` |
| closes when Tab goes into the list | `the-up-and-left-arrows-do-nothing-either` | `focused` `shown` |
| does not take up an added view | `a-view-hidden-so-that-the-row-fits` | `readings` |
| does not take up a view that is hidden later | `a-view-hidden-so-that-the-row-fits` | `form` `rowFault` |
| does not take up a view that is hidden later | `views-that-are-all-hidden-are-nothing` | `form` `landmark` |
| does not move the focus to the button when the row folds | `the-up-and-left-arrows-do-nothing-either` | `readings` |
| moves the focus on the Up and Left arrows | `the-up-and-left-arrows-do-nothing-either` | `readings` `keysLeft` `focused` |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags or factory, the other steps to the page's own input,
and `observe` returns the values above. A runner drives each case and judges it. A JavaScript implementation imports
`viewSwitcherSuite` from `@webeverything/conformance-vectors`. Presses, keys, focus, widths and what is seen need a real
browser; elsewhere report those cases as not run.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| VS-1 | `a-named-row-of-the-pages-links` `tab-goes-through-the-row-and-the-arrows-do-nothing` `no-label-warns` `an-element-that-is-no-link` `a-link-inside-wrappers` `one-view-is-a-row` `one-view-is-a-row-even-where-it-is-tight` `no-view-is-nothing` `without-script-a-row-that-wraps` | what a warning says; a landmark without `label`; a link without an address; where an element that is no link stands; a row without script that fits |
| VS-2 | `a-link-is-followed-and-nothing-else-happens` `following-a-link-closes` `a-click-that-the-page-cancels` | Back; the middle button of a pointer; `Enter` with a modifier; an event when a link is followed in the row with `Enter` |
| VS-3 | `a-row-that-just-fits` `a-row-that-just-does-not-fit` `the-room-shrinks-and-grows` `larger-text` `a-wider-typeface` `a-longer-name` `a-view-added-to-a-row-that-fits` `a-view-removed-from-the-button-so-that-the-row-fits` `the-same-width-twice` `one-view-is-a-row` `one-view-is-a-row-even-where-it-is-tight` `no-view-is-nothing` `a-view-hidden-so-that-the-row-fits` `views-that-are-all-hidden-are-nothing` | a width within one unit of `needed`; whether a single view wider than its place is cut off or wraps; a typeface that arrives late; turns that start after the watched second |
| VS-4 | `the-button-says-name-place-and-number` `the-button-without-a-current-view` `a-hidden-view-is-not-counted` `a-name-longer-than-the-place` `words-with-markup-in-them-stay-words` | the exact words around the two numbers, and their language; that the button is the platform's own element; a press on the button while the list is open |
| VS-5 | `the-list-has-every-view` `tab-goes-into-the-list-and-the-arrows-do-nothing` `tab-goes-through-the-row-and-the-arrows-do-nothing` `the-up-and-left-arrows-do-nothing-either` | `Home`, `End` and letters; how the current view is marked beyond that it is more than colour |
| VS-6 | `escape-closes-the-list-only` `a-press-beside-closes` `tab-out-at-the-end-closes` `back-tab-out-at-the-start-closes` `following-a-link-closes` `the-focus-that-the-page-moved-after-a-link` `a-modifier-leaves-the-list-open` `a-link-that-opens-in-a-new-tab-leaves-the-list-open` `a-click-that-the-page-cancels` `opening-and-closing-sends-events-in-order` | a press on the button while the list is open; `Escape` with no list open; where the focus is after a press with a modifier; the focus moved out of the part by the page |
| VS-7 | `a-notice-on-another-view` `a-notice-on-the-current-view` `notices-on-two-views` `a-notice-that-goes-again` `a-notice-in-the-row-adds-nothing` `a-notice-on-a-view-that-the-page-hides` | the words between the name and the notice words; whether the current view's name on the button has the notice words of its link |
| VS-8 | `a-view-added-while-closed` `a-view-removed-while-closed` `a-view-hidden-and-shown-again` `the-current-view-renamed` `another-view-becomes-the-current-one` `views-that-change-while-the-list-is-open` `a-view-hidden-so-that-the-row-fits` `views-that-are-all-hidden-are-nothing` `the-row-folds-while-a-link-has-the-focus` `the-row-comes-back-at-the-current-view` `the-row-comes-back-without-a-current-view` `the-row-comes-back-while-a-link-in-the-list-has-the-focus` `the-focus-elsewhere-stays` `the-link-with-the-focus-is-removed` `the-last-link-with-the-focus-is-removed` `the-link-with-the-focus-is-hidden-in-the-list` `two-current-views` | several changes at once |
| VS-9 | `near-the-edge-of-the-window` `inside-something-that-cuts-off` `a-narrow-window-with-many-views` | which side the list turns to; the window resized or scrolled while open |
| VS-10 | `the-part-names-for-styling` `the-size-of-a-control` | that nothing is hidden by the page (PP-3), and colours and dark pages (PP-5): both are asked of the page that styles the part, and need the page's theme |
| VS-11 | `the-button-sends-an-event-at-each-change` `escape-gives-its-reason` `a-press-beside-gives-its-reason` `the-focus-that-leaves-gives-its-reason` `the-event-of-a-link-comes-before-the-click` `the-row-that-comes-back-gives-its-reason` `the-views-that-all-go-give-the-reason-room` `the-page-opens-and-closes-the-list` `the-page-closes-while-a-link-has-the-focus` `the-page-sets-open-with-the-focus-elsewhere` `open-set-in-a-row-stays-false` `open-set-with-no-view-stays-false` `open-says-what-the-button-did` `the-event-bubbles-and-cannot-be-stopped` `focus-goes-to-the-button` `focus-goes-to-the-current-views-link` `focus-goes-to-the-first-link-without-a-current-view` `focus-brings-the-part-into-sight` `focus-without-scrolling-to-the-button` `focus-without-scrolling-to-a-link` `focus-with-no-view-does-nothing` `taken-out-of-the-page-while-open` | that the property has no attribute; that `focus()` sends no event in a row; `focus()` while the focus is in the part; `open` set to what it is already; the value of `open` while the event is heard; the event's type on the web; an event after a change that the page made to its views or its room other than the list going |
