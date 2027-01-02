# Record List, a row's note lines and action, and a tile that opens: how to grade an implementation

Suite: `record-list.vectors.ts`, rules RL-1, RL-3 and RL-5 to RL-18 of the Record List page, and of the Record Table page RV-16 for what
is set on a row or tile after it is drawn and RV-18 for the page's own elements. What it does not grade of the other rules is
in "Rules and cases". A case asks only for what a reader or a page can observe, and for the `data-piece` names that the pages give. It
never asks for class names or a markup shape.

## Steps

- `render`: build one row (`we-record-row`) inside a record list, with `attributes` (attribute name to text) and
  `properties`, all set before the element is connected, and wait until it is drawn. The page's language is `en`. The
  page is served over `https` from `https://app.example/list`, and no request has to reach another site; an address
  that starts with one `/` is on the page's own origin. `width` is the width of the list in CSS pixels. Add no styles of
  your own.
  A value written NaN or Infinity in a case is that JavaScript number, also when the cases are passed on as JSON, which
  cannot hold it. With `direction: "rtl"` the page reads from right to left (on the web `dir="rtl"` on the root element,
  before the row is built); the driver checks that the title's words start at the right of the row, else the case has not
  been run.
- `set`: on the same row, still in the page, set these `attributes` and `properties` in one turn of the script. After a
  refusal or a hidden entry, first read in that same turn, without waiting, what must be gone: `noText`, `notTold`,
  `pressTitle`, `pressAction` and `followed`. Then wait until the row is drawn and read every key, these five again; a key that was
  read twice holds only if both readings do. After anything else wait until it is drawn.
- Where `render` has `elements`, build each one as below and give it to the row in the place that its `slot` names
  (on the web a child of the row with that `slot`), in the order of the list, before the row is connected. Its `id` is
  only how a case and a driver name it. A press on a link of the page is followed as on any page.
- `type`: the reader puts the keyboard focus in the field `element` and types `words` into it. The driver types as a
  reader does; it does not set what the field holds from a script.
- `set` with `give`: in the same turn the page gives each element of `give` for the place `slot`, by setting what says
  its place (on the web its `slot` attribute), also when that is the place it has. The driver neither takes the element
  out of the row nor moves it among the row's children.
- `reword`: the page sets the `words` of the element `element` to these, and waits until the row is drawn.
- `add-link`: the page puts the words of the element `element` into a link to `href`, inside that element, and waits
  until the row is drawn. The element is the same one as before.
- `read`: note now, for `readings`, the keys named in `of`.
- `unmark`: the page takes every mark of decoration off the element `element`, and waits until the row is drawn.
- `focus`: put the keyboard focus on the link of the row's title.
- `render-list`: build one `list` with `attributes` and, where given, `properties`, holding this many `records` before it is connected, and wait until it is
  drawn: `list` (`we-record-list`), `tiles` (`we-record-tiles`), `group` (`we-record-group`) or `items` (`we-record-items`).
  A record is a row with a title, or in `tiles` a tile with a label and a value, or in `items` a text. With `entries`,
  the records are those, in that order: the attributes of each row or tile, which gets no others, or in `items` the
  values of `items`, given as they are, also one that is no text. The language and the styles are as for `render`. The
  page is served as for `render`. In such a case `focus-row` puts the focus on the link of the title of that row of the
  list, and `focusBefore` is read after it.
- `set-list`: on the `list` of a `render-list`, still in the page, set these `attributes` and `properties` in one turn
  of the script. After a hidden entry, and after anything that is set while it stands, first read in that same turn
  `noText`, `notTold` and `nowhere`, those that the case asks. Then wait until it is drawn and read every key, these
  again; both readings must hold.
- `render-more`: build a record list of the page's own, whose `label` is the `of` of `attributes` (`Open` where there
  is none), holding two rows, and after it one control (`we-record-more`) with `attributes`, inside a shadow root of
  the page's; wait until it is drawn. A driver listens on the document for events, from before the control is built.
- `press`: read `buttonCount`, `nameHolds`, `nameLacks` and `buttonOutsideList`, then press the middle of the control's
  button, once, and wait until what follows from it is done. Then read `buttonCount` and `buttonOutsideList` again: where a reading
  differs from the one before the press, its result is `null`. The name after the press isn't asked. A control
  without a button is not pressed.
- `records`: the page takes records away from the end, or adds new ones there, until the list holds this many, and waits
  until it is drawn. It calls nothing of the list. In `items` it sets `items` anew.
- `take-out`: the page takes the element `element` out of the row again, and waits until it is drawn.
- `render-tile`: build one tile set (`we-record-tiles`) with the label `Work`, holding in this order one tile for each
  entry of `ahead`, then the tile of the case, then one for each entry of `behind`, with all attributes, properties and
  elements set before it is connected, and wait until it is drawn. With `shadow`, the page puts the tile set inside a shadow root of its own. An entry
  of `ahead` or `behind` is the attributes
  of a tile. `elements` are those of the tile of the case, given as in `render`. The language and the styles are as for
  `render`.
- `unslot`: the page takes the element `element` out of the note's place (on the web, it removes its `slot`
  attribute), and waits until it is drawn.
- In a tile case `focus` puts the keyboard focus on the link of the tile of the case, and `set` sets on that tile; an
  attribute whose value is `null` is taken off. After a step that refuses a link or hides an entry, `pressValue` is read
  at once too.

- `render-rows`: build one record list holding the rows of `rows`, in order, each with its `attributes`, `properties`
  and `elements` as in `render`, and wait until it is drawn. The language and the styles are as for `render`. With
  `room: "short"` the list stands in a place of its own that shows its first two rows only and scrolls. With `lists` in
  place of `rows`, the page holds one record list for each entry, in order. With `groups`, it holds one group
  (`we-record-group`) for each entry, in order, with the attribute `heading` and these `rows`. Rows are then counted on
  from the first list or group into the next, here and in `set-rows`, `focus-row` and the keys.
- `set-rows`: the page makes each of the `changes`, in order, in one turn of the script: on the row at `row`, counted
  from zero, it sets the `attributes` (`null` takes one off) and `properties`. A property `current` is `true` or `false`
  and is set on the row itself. After a change that refuses a row's link or hides its title, first read in that same
  turn, without waiting, `noText`, `notTold`, `pressTitle`, `pressAction` and `followed` of that row, those that the case
  asks. Then wait until the list is drawn and read every key, these again; a key that was read twice holds only if both
  readings do. After anything else wait until it is drawn. In a `render-rows` case these five keys are of the one row
  that a change refuses or hides.
- `focus-row`: put the keyboard focus on the link of the title of the row at `row`, counted from zero. The driver scrolls
  nothing.
- A `render` with `line` has no `width`; the driver sets the width of the list by what is drawn. `"title-state-end"`:
  the widths of title, state and `end`, each measured whole on one line by itself, and the spaces between them add up to
  less than the row has, with room to spare. The driver does not ask where the part has put the three for this: that is
  what the keys of the case grade. `"title-end"`: the same row without its state has `end`
  on the title's line, and there is no room for the state between them: the widths of title, state and `end` and the
  space between them add up to more than the row has. A driver that cannot make sure of this reports the case as
  incomplete, naming `line`.
- In `render-rows`, `padding: "some"`: the page gives the rows space between their edges and their words, wider than any
  edge of the open row (on the web `--record-padding: 1em` on the list). `padding: "none"`: the page takes that space
  away, so that the words of a row start at its edge (on the web `--record-padding: 0`). Without `padding` the rows are
  left as they come. `cuts: true`: the list cuts off whatever is drawn outside its own box, on every side (on the web
  `overflow: hidden` on the list element). A driver checks that the padding and the cutting are so, else the case has not
  been run.
- `lay-over`: the page lays something of its own over the row at `row`, counted from zero, in one level above the content
  around it, the least there is (on the web `z-index: 1`). `what: "menu"`: a box of the page's that is given to the row
  before as its note element and hangs out of that row, over the whole height of the row at `row`. `what: "heading"`: a
  heading of the page that stands before the list in the place that scrolls and stays at the top of that place; the page
  then scrolls until the row at `row` lies under the heading. The box or heading holds a button of the page that lies
  over the row, also over its sign or edge and the link of its title. The driver checks that it does, else the case has
  not been run.

- `render-figure` (a case `figure/…`, RL-18): with `tile`, build a tile set (`we-record-tiles`) labelled `Work` that
  holds one tile with these attributes; with `row`, a record list that holds one row with them, or with `story: true` a
  record story that holds that row. `properties` and `elements` (as in `render`) are those of the tile or row. All is set
  before it is connected, and the driver waits until it is drawn. `width` is the width of the list or set in CSS pixels.
  `lang` is the page's language (`en` without it), `zone` the reader's zone (an IANA name, `UTC` without it) and
  `direction` as in `render`. The clock of the page stands at 2027-01-01T12:00:00Z, and no time passes except by `pass`.
  With `group`, the page also has a Data State line with these attributes whose `for` names the tile set; the driver
  checks that the line says its age, else the case has not been run.
  In these cases `set` sets on that tile or row (a property `forecast` of `null` takes it away), and `read` notes the keys
  named in `of`. A key that the table below gives to a list or a row is read here of the tile or row and of its set or list.
  After a hidden entry, first read in that same turn `noText`, `nowhere` and `sameAsWithout`, those that the case
  asks, then wait and read every key, these again; both readings must hold.
- `pass`: this many `ms` pass on the page's clock, and the driver waits until what is due has been drawn.

An element's `kind` says what the driver builds:

| `kind` | The driver builds |
|---|---|
| `link` | a link of the page to the address `href`, that shows `words` |
| `holder` | a plain element with a link inside it to the address `href`; the link shows `words` |
| `button` | a button that shows `words` |
| `badge` | a plain element that shows `words`, takes no focus and no press, and has `name`, where given, as its name for assistive technology |
| `field` | a text field for one line, whose label for assistive technology is `name` |
| `drawing` | a picture with no text in it, with `name`, where given, as its name for assistive technology; by itself it carries no mark of decoration (on the web no `aria-hidden` and no empty `alt`) |
| `image` | an image with an empty text alternative (on the web `alt=""`), which the page thereby calls decoration |
| `boxless` | a plain element that draws no box of its own (on the web `display: contents` on it), with a button inside it that shows `words` |
| `closed` | an element that shows `words` but lets no code outside it read them (on the web, inside a shadow root of its own), with `name`, where given, as its name for assistive technology |

With `decoration`, the page marks the element as decoration (on the web `aria-hidden="true"` on that element).

An attribute `tone` of a row in `render-rows` is the row's tone.

## The pieces of a figure

The **part's own words** are the words that the part has for itself, in the page's language. The implementation tells the
driver its own words for each language a case uses. In a `figure` case a key returns what stands there as a list of
pieces, in the order in which they stand; punctuation and blanks that only join two pieces are left out. A piece that is
exactly the part's own words for a code below, in the page's language, is returned as that code; a day or an hour in the
platform's form as `{ day }` or `{ hour }`; everything else as `{ page: words }`. Words that the implementation gives for
two different codes that could stand in the same place are no code: they are returned as `{ page: words }`. The words
for `missing` are the same wherever something is missing. The words for `unreadable` may be the same for every `of`:
the driver then takes `of` from the place where they stand and from what the case gives. The column `en, for example`
shows English words; a part may use its own, as long as one word stands for one meaning in one place.

In `reads` and `tells` of a figure, one word that says the tone of the case and nothing else is left out, and only where
the case gives a tone and the value isn't hidden: RV-5 lets a part show the tone as a word or as a shape, and `nameParts`
grades the tone in the link's name. A second such word, or a word for a tone that the case doesn't give, is read like any
other. `sameAsWithout` compares everything, tone words too.

| Code | What it is | `en`, for example |
|---|---|---|
| `{ own: 'at-least' }`, `{ own: 'at-most' }` | the bound | at least, at most |
| `{ own: 'estimated' }`, `{ own: 'assumed' }`, `{ own: 'median' }`, `{ own: 'mean' }` | the basis | estimated, assumed, middle value, any other word for the mean |
| `{ own: 'count', used, of }` | the partial count | 9 of 12 |
| `{ own: 'over', n, unit }` | the span of a length, `unit` being `hour`, `day`, `week`, `month` or `year` | over 14 days, over 1 day |
| `{ own: 'days', from, to }` | the span of two days; where both are one day, that day may be written once | Dec 18 to Dec 31 |
| `{ own: 'as-of', ago }` or `{ own: 'as-of', day, year }` | the age of the count (`ago` is `{ n, unit }` or `now`), or from 30 days on its day; `year` is whether the words hold the year | as of 4 min. ago |
| `{ own: 'exact', at, shown }` | the exact time of the moment `at`, behind the age | 10:00 AM |
| `{ own: 'range', from, to }` | the range of a forecast | |
| `{ own: 'range-from', from }`, `{ own: 'range-to', to }` | a range of which one end is given | |
| `{ own: 'made', on }` | when the forecast was made | forecast of Jan 1 |
| `{ own: 'missing' }`, `{ own: 'hidden' }` | the words of RV-1 for a value | |
| `{ own: 'unreadable', of }` | words that say that `bound`, `basis`, `over`, `as-of`, `made` or a forecast's `likely` cannot be read, with or without what was given; a `likely` that is not given is `{ own: 'missing' }` | |
| `{ own: 'tone', tone }` | the word of a tone, in the name of a link | warning |

A driver makes days, ages and numbers itself with the platform's own forms in the page's language, and never compares
with a text that it holds for them. `{ day: 'YYYY-MM-DD' }`, and each day inside a code, is that calendar day with
`day` numeric and `month` short (`Intl.DateTimeFormat` on the web), the same day in every zone. A part may add the year
to a day that is not in the year of the clock; a driver takes it with and without, except for the day of an age, which
has the year when it is not the clock's (RE-2). `{ hour }` is a moment in the reader's zone, with `day` numeric,
`month` short, `hour` numeric and `minute` 2-digit; the moment that a case expects there is the nearest full hour,
which need not be the moment that the case gives. `ago` is written as for Data State (`Intl.RelativeTimeFormat`, short, always with a
number; `now` is its word for no seconds at all). `shown` is `time` (`hour` numeric, `minute` 2-digit), `day` (also
`day` and `month`) or `year` (also `year`). The words of a forecast's day and of its range hold days; the words around
them are the part's.

A forecast's range whose start is after its end, or which does not hold the likely day, is written as given. A part may
also say that something is wrong with it; a driver leaves such words out.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, read from the built row, never
taken from `expect`. Prove the driver first: for each key, one sample that breaks that key MUST fail. In a tile case,
read "row" in the table below as the tile of the case, and "title" as its value. In a `render-list` case, read "row"
as the whole list or group: its name or heading, its count and all that it holds, with every name given to them.

A browser's measures are not exact. A length in CSS pixels is rounded to a hundredth of a pixel before a limit of this
table is applied. Sizes are read at 100 % zoom: zoomed, a browser can lay out a right side of 24 pixels as 23.991.

| Key | The driver returns |
|---|---|
| `lines` | the visible text of each `note` piece, in order; a yes or no is returned as `Yes` or `No`, whatever its capitals |
| `lineCount` | how many `note` pieces the row shows with words |
| `unreadableLines` | how many `note` pieces say that they cannot be read, whether or not they also show what was given |
| `text` | the expected texts that the visible text of the row contains |
| `textInOrder` | the expected texts that it contains in this order (stop at the first that does not) |
| `noText` | the expected texts that it does not contain |
| `noElement` | the expected tag names that the row holds no element of |
| `tabStops` | the names of what the keyboard stops on in the row, in order; in a tile case, in the whole tile set |
| `actionWords` | the visible text of the `action` piece |
| `actionPieces` | the `data-piece` names on the action's link |
| `pressTitle` | the one path followed when the middle of the title's words is pressed, or of the words in its place where it is hidden; `null` when the press follows nothing. The address of a link or a script under the press counts as the path, also when the browser goes nowhere with it. Where the words are gone and nothing stands in their place yet, `null` only if the row holds no link to that address |
| `pressAction` | the one path followed, and nothing else, when the middle of the action is pressed, or of its word where it has no link; `null` when the press follows nothing, or the row shows neither; the address of a link or a script under the press counts as the path, also when the browser goes nowhere with it |
| `pressRowSafe` | whether a press on each of these follows the title's link or nothing: the middle of each other piece, each gap between pieces and just inside each of the row's four corners, all away from the title's words and outside the action's own box |
| `rowPressIsLink` | whether, wherever such a press follows the title's link, what lies under it is that link, so that it opens in a new tab too |
| `nested` | whether a link or a button stands inside another |
| `actionClear` | whether every point inside the action's visible shape leads to the action; the corners that a rounded shape leaves out do not count |
| `actionBigEnough` | whether the action's press area is at least 24 by 24 CSS pixels |
| `saysRefused` | whether the row says in words that the link isn't allowed; an origin shown beside a link isn't that |
| `saysHidden` | whether the row shows, where its title would stand, words of the part that say it is hidden; the title itself, shown, is not such words. In a `render-list` case the same of the group's heading |
| `tonesMarked` | per row, in order, the tone word that the row carries as a name for styling (`data-tone`), `null` where it carries none |
| `toneSaid` | per row, the tone when assistive technology gets words of the part that say it with that row, as a name, a description or an announcement (the tone word, or the implementation's wording for it), else `null`; a row whose state word says its state needs none |
| `looksToned` | per row, whether what a sighted reader gets of the row differs from what a second build of the case gives, in which no record is given a tone: in colour, shape, pattern, outline or a word |
| `nowhere` | the expected texts found nowhere in the list: not in its words, its names, its descriptions or announcements, a tooltip, or a `data-` name or other attribute of what it draws |
| `actionShown` | whether the action is visible |
| `sideScroll` | whether the row or the page needs sideways scrolling |
| `endOnTitleLine` | whether what is drawn for `end` (its words, or the page's element in its place) shares some of the height of the first line of the title's words and lies beside those words, no part of it over them; `null` in a row without `end` |
| `endShownWhole` | whether all of what is drawn for `end` is in sight inside the row, no part cut off, covered or replaced by a mark of omission; `null` in a row without `end` |
| `stateBetween` | whether what is drawn for the state (its words, or the page's element in its place) shares some of the height of the first line of the title's words and lies after those words and, where `end` stands on that line too, before what is drawn for `end`, in the direction of reading, over neither; `null` in a row without state |
| `titleStateShownWhole` | whether all of the title's words and all of what is drawn for the state are in sight inside the row, no part cut off, covered or replaced by a mark of omission |
| `noteWraps` | whether the words of the note are drawn on more than one line, all of them in sight |
| `elementsShown` | the `id` of each element of the case that a reader sees in the row, in the order shown |
| `readings` | what the `read` steps noted, in order: for each one its keys and their values |
| `elementsKept` | of those, the `id` of each that is the very element the page gave, not a copy or a rebuilt one, unchanged by the row, and still a direct child of it |
| `toldInOrder` | the expected texts that assistive technology gets from the row in this order (stop at the first that it does not) |
| `notTold` | the expected texts that assistive technology does not get from the row, neither in its text nor in the name of anything in it |
| `followed` | the one address followed when the middle of the page's own link is pressed; `null` when the press follows nothing, or no link of the page is shown |
| `elementsClear` | whether every point inside each of the page's links, buttons and fields leads to that element |
| `warned` | whether the developer was given a warning about this row; in a case with `render-rows`, about a list, a group or one of its rows |
| `saysMissing` | whether visible words say, in the place of an element of the page, that a value is missing there; in a tile case also in the place of the label or value of the tile |
| `focusKept` | whether the keyboard focus is on the link of the row's title after the last `set` |
| `emptyTimes` | how many times the text of `empty` is in sight in the list |
| `saysNothingThere` | whether the list shows words of its own or of `empty` beside its name and its records |
| `toldAs` | `list` or `group`: as what assistive technology gets the list or the tile set |
| `recordsShown` | for each record that the list shows, from the top or the start of reading onwards, the words it shows as the record's name: a row's title, a tile's label, a text itself; `null` where the part's own words stand in place of a name or a text (one that is missing or cannot be read) |
| `recordsTold` | the same names as assistive technology gets them, one for each record, in its reading order |
| `itemNames` | for each record that assistive technology gets, the name that is given to it beside what it holds (on the web an `aria-label` or `aria-labelledby` on the list item), `null` where none is given |
| `unreadableItems` | how many of the listed texts are said to be unreadable |
| `wordsAfter` | whether the list of texts shows words of its own after the last listed text, or where the texts would stand when none is listed; its name does not count, and neither do the words for nothing |
| `saidAfter` | the expected texts that those words contain |
| `headingName` | the visible words of the group's heading, all that assistive technology gets as the heading's name; empty without a heading |
| `groupName` | the name that assistive technology gets for the list that holds the group's rows, or for an element with a role around it that holds the heading and that list; `null` when neither has one |
| `groupNamedAsHeading` | whether `groupName` is there and is the same as `headingName`, whatever words the part has for a hidden one |
| `headingLevel` | the level of that heading, a number; `null` without a heading |
| `rowsToldAs` | `list` when assistive technology gets the rows of the group as the items of a list, else `null` |
| `countShown` | the visible words that give the group's count, outside the heading; empty where there are none |
| `buttonCount` | how many buttons of the control the keyboard stops on |
| `nameHolds` | the expected texts that the name of that button contains; none without a button |
| `nameLacks` | the expected texts that the name does not contain |
| `buttonOutsideList` | whether assistive technology gets the button as no part of the list of the page's that `of` names; `null` without a button |
| `eventDetails` | for each event of `events`, the detail that it carries, `null` where it carries none |
| `actionNamedAsShown` | whether the name of the action's link is the action's word, a colon, a blank and then exactly the words that the row shows where its title would stand (in a row that shows nothing else than these and the action) |
| `looksTonedUncoloured` | `looksToned` with every colour set to one text colour on one background colour |
| `toldName` | the name it gets for it |
| `tabStopsBefore` | `tabStops` as read before the last `set` |
| `pressValue` | the one path followed, and nothing else, when the middle of the value's words is pressed, or of the words in its place; `null` when the press follows nothing. Addresses are compared by where they lead: the driver resolves the expected text and the address followed against the page's address (RV-6), and where the two are then the same in every part (scheme, user name, password, host, port, path, query and fragment) it returns the expected text, else the address followed |
| `linkBigEnough` | whether the press area of the value's link is at least 24 by 24 CSS pixels |
| `pressTileSafe` | whether a press on each of these, one after another, follows the address of the tile's link or nothing: the middle of the label's words, the middle of each other piece outside the value's words, the middle of each gap between pieces, and just inside each of the four corners of the tile (top left, top right, bottom right, bottom left), all outside the page's own links and buttons |
| `tilePressIsLink` | whether, wherever such a press follows the tile's link, what lies under it is that link, so that it opens in a new tab too |
| `saysWarning` | whether visible words beside the value say that the link's text names another address |
| `nameLead` | what stands before the first colon followed by a blank in the name of the tile's link: `label` when it is the label, `none` when it says that the label is missing (the very words that the tile shows in the label's place, or other words that somebody who reads the page's language confirms say the same; without that reader, a case with other words is incomplete), else `other` (also when there is no such colon) |
| `nameTail` | the rest of that name, from that colon on; empty when the name has no such colon |
| `nameWithTone` | for each thing that the keyboard stops on in the tile set, in order, its name cut in two at its last word: first what stands before that word, without the blanks and punctuation marks `, ; : . - ( )` and dashes next to it, then the word, a run of letters and digits; such marks after the word are left out |
| `looksOpen` | for each tile of the set, in order, whether, with no pointer over the set and no focus in it, the tile's value is drawn with a cue that it opens: what is drawn of the value, and any mark, line, edge or fill drawn for it, differs from what is drawn for the value of the very same tile with no link, in a second build of the set where no tile has one. The size of a tile, the space inside and around it and where things stand are not compared |
| `looksOpenUncoloured` | the same with every colour set to one text colour on one background colour |
| `looksOpenBefore` | `looksOpen` as read before the last `set` |
| `buttonPressed` | whether the button of the page gets the press when its middle is pressed |
| `pressButtonFollows` | whether that press also follows an address |
| `elementsShownBefore` | `elementsShown` as read before the last step |
| `elementsStay` | the `id` of each element of the case that is still in the document after the last step, as the very element the page gave |
| `focusBefore` | `focusOn` as read after `focus` or `focus-row` and before the next step |
| `focusOn` | where the keyboard focus is after the last step: `["link", n]` on the link of the tile at place n of the set, counted from zero; `"part"` on the tile of the case or on the tile set, which then has its name; `"note"` on a link or a button of the page in the note; `"page"` on neither, such as the top of the page. In a case with `render-rows`, `["link", n]` is the link of the title of the row at place n, and so it is in a `render-list` case, where `"part"` is the list or group itself, which then has its name |
| `currentAt` | for each row, in order, a list of the places in it of which assistive technology is told that it is the current one (on the web an `aria-current` that is neither empty nor `false`), in reading order: `row` the row itself, `title` the link that the part drew on the title, `action` the action's link, `element` an element of the page or something in it; an empty list: none |
| `currentValues` | for each place in `currentAt`, in the same order, row after row, what it is told as (on the web the text of `aria-current`; elsewhere `true` where it is told as the current one and nothing more) |
| `currentAtBefore` | `currentAt` as read before the last `set-rows` |
| `currentAttribute` | for each row, in order, whether the row has the attribute `current`, whatever its text |
| `currentProperty` | for each row, in order, what reading the row's property `current` gives; `null` when the row has no such property. It is what the row says of itself, so a case reads it beside what is told and drawn |
| `looksCurrent` | for each row, in order, whether, with no pointer over the list and no focus in it, it is drawn differently from the very same row that is not current |
| `looksCurrentUncoloured` | the same with every colour set to one text colour on one background colour. On the web that takes in the colour of a shadow: a sharp one in the text colour is seen as an edge is, a blurred one or a tint does not count |
| `wordsMoved` | for each row, in order, whether any of its words is drawn at another place, seen from the top corner of the list at which reading starts, than the same word of the same row was drawn before the first `set-rows` of the case |
| `wordsMovedBefore` | `wordsMoved` as read before the last `set-rows` |
| `signWhole` | for each row that is told as current, whether all of the sign or edge by which it differs is in sight: everything that is drawn differently for it where nothing is cut off, a shadow too, is also drawn here; `false` where nothing is drawn differently; `null` for a row that is not current |
| `warnedTimes` | how many times the developer was given a warning about the list or one of its rows, from the start of the case |
| `overSeenWhole` | whether every point of what the page laid over a row is drawn as it is where no row is current: nothing of the list is drawn over it |
| `overTakesPress` | whether a press on each point of the page's button in what was laid over a row reaches that button, and follows no address |
| `saysSelected` | whether assistive technology is told of a row, or of anything in one, that it is selected, checked or pressed |
| `said` | each text written into a live region, from the start of the case, in order |
| `events` | the name of each event that the list, the control for more, or anything in them sends of its own, from the start of the case, in order; what the platform sends by itself for drawing, focus and input does not count. In a case with `render-more`, only what a listener on the document hears |
| `scrolled` | whether the place that the list stands in, or the page, is no longer at its start; the driver scrolls nothing |
| `nodesKept` | whether each row is the very one that stood there before the last `set-rows` or `set-list`; before a `set-rows`, also whether each link that the part drew in it is, where a link that the change itself adds or takes away does not count. A group's `set-list` may draw a row's link anew (`focusOn` grades where the focus is) |
| `textBefore` | `text` as read before the last `set`: the expected texts that the visible text of the tile contained then |
| `reads` | the pieces that a reader sees in the tile or row, in reading order, without what the page's Data State line says |
| `tells` | the pieces that assistive technology gets from the tile or row, in its reading order |
| `nameParts` | the pieces of the name of the value's link; `null` when the value has no link |
| `afterLink` | the pieces that assistive technology gets from the tile after that link and that are no part of it, neither of its content nor of its name; empty when there are none; `null` when the value has no link |
| `sameAsWithout` | whether all that the part writes for the tile or row (words, names, descriptions, tips, and the `data-` names and other attributes of what it draws, not those that the page set) is the same as in a second build of the case in which `bound`, `over`, `as-of`, `full`, `basis` and `forecast` are not given, after the same steps. An id that the part makes up, and what refers to it, is compared by what it points to, not by its text |
| `figureShownWhole` | whether all words of the tile or row are in sight inside it, no part cut off, covered or replaced by a mark of omission |
| `numberNotSmaller` | whether the type of the number's words is at least as large as that of each word that the five settings add |
| `typed` | for each element of the case that is a `field`, in the order of the case, the text that the field now holds, empty when it holds none |
| `typedBefore` | `typed` as read before the last `set` |
| `elementFocused` | the `id` of the element of the case that has the keyboard focus, `null` when none of them has it |
| `elementFocusedBefore` | `elementFocused` as read before the last `set` |
| `headingNameBefore` | `headingName` as read before the last `set-list` |

**Web only:** `lines`, `lineCount`, `unreadableLines`, `noElement`, `actionWords`, `actionPieces`, `nested`, `elementsKept`, `currentAttribute`. A case with a key that a driver on another
platform cannot read is reported as incomplete, with the name of each such key, and never as passed.

## Faulty samples

A sample that fails several cases has a line for each. It MUST fail every key of a line in the case of that line, and MUST
pass every case for which it has no line. A link that a script puts inside another link still follows its own address, so the sample "puts the action inside the title's link" puts there
a button that leads nowhere.

The case names are short for `record-list/row/<name>`, `list/<name>` for `record-list/list/<name>`, `more/<name>` for
`record-list/more/<name>`, `current/<name>` for `record-list/current/<name>`, and `figure/<name>` for
`record-list/figure/<name>`.

| Faulty sample | Case | Keys |
|---|---|---|
| says nothing of a list with no record | `list/empty-from-the-start` | `emptyTimes` `saysNothingThere` |
| says nothing of a list with no record | `list/emptied-later` | `emptyTimes` `saysNothingThere` |
| says nothing of a list with no record | `list/emptied-twice` | `emptyTimes` `saysNothingThere` |
| says nothing of a list with no record | `list/empty-without-words` | `saysNothingThere` |
| says nothing of a list with no record | `list/tiles-empty-from-the-start` | `emptyTimes` `saysNothingThere` |
| says nothing of a list with no record | `list/tiles-emptied-later` | `emptyTimes` `saysNothingThere` |
| says nothing of a list with no record | `list/a-group-empty-from-the-start` | `emptyTimes` `saysNothingThere` |
| says nothing of a list with no record | `list/a-group-emptied-later` | `emptyTimes` `saysNothingThere` |
| says nothing of a list with no record | `list/texts-empty-from-the-start` | `emptyTimes` `saysNothingThere` |
| says nothing of a list with no record | `list/texts-emptied-later` | `emptyTimes` `saysNothingThere` |
| says nothing of a list with no record | `list/tiles-empty-without-words` | `saysNothingThere` |
| says nothing of a list with no record | `list/a-group-empty-without-words` | `saysNothingThere` |
| says nothing of a list with no record | `list/texts-empty-without-words` | `saysNothingThere` |
| says nothing once the last record goes | `list/emptied-later` | `emptyTimes` `saysNothingThere` |
| says nothing once the last record goes | `list/emptied-twice` | `emptyTimes` `saysNothingThere` |
| says nothing once the last record goes | `list/tiles-emptied-later` | `emptyTimes` `saysNothingThere` |
| says nothing once the last record goes | `list/a-group-emptied-later` | `emptyTimes` `saysNothingThere` |
| says nothing once the last record goes | `list/texts-emptied-later` | `emptyTimes` `saysNothingThere` |
| keeps the words for nothing beside a record | `list/filled-again` | `emptyTimes` `saysNothingThere` |
| says the words for nothing once more each time | `list/emptied-twice` | `emptyTimes` |
| says words of its own although the page gives some | `list/empty-from-the-start` | `emptyTimes` |
| says words of its own although the page gives some | `list/emptied-later` | `emptyTimes` |
| says words of its own although the page gives some | `list/emptied-twice` | `emptyTimes` |
| says words of its own although the page gives some | `list/tiles-empty-from-the-start` | `emptyTimes` |
| says words of its own although the page gives some | `list/tiles-emptied-later` | `emptyTimes` |
| says words of its own although the page gives some | `list/a-group-empty-from-the-start` | `emptyTimes` |
| says words of its own although the page gives some | `list/a-group-emptied-later` | `emptyTimes` |
| says words of its own although the page gives some | `list/texts-empty-from-the-start` | `emptyTimes` |
| says words of its own although the page gives some | `list/texts-emptied-later` | `emptyTimes` |
| calls a list with no record a list | `list/empty-from-the-start` | `toldAs` |
| calls a list with no record a list | `list/emptied-later` | `toldAs` |
| calls a list with no record a list | `list/emptied-twice` | `toldAs` |
| calls a list with no record a list | `list/empty-without-words` | `toldAs` |
| calls a list with no record a list | `list/tiles-empty-from-the-start` | `toldAs` |
| calls a list with no record a list | `list/tiles-emptied-later` | `toldAs` |
| calls a list with no record a list | `list/tiles-empty-without-words` | `toldAs` |
| stays a list once the last record goes | `list/emptied-later` | `toldAs` |
| stays a list once the last record goes | `list/emptied-twice` | `toldAs` |
| stays a list once the last record goes | `list/tiles-emptied-later` | `toldAs` |
| is no list again once a record comes | `list/filled-again` | `toldAs` |
| leaves a list with no record without its name | `list/empty-from-the-start` | `toldName` |
| leaves a list with no record without its name | `list/emptied-later` | `toldName` |
| leaves a list with no record without its name | `list/emptied-twice` | `toldName` |
| leaves a list with no record without its name | `list/empty-without-words` | `toldName` |
| leaves a list with no record without its name | `list/tiles-empty-from-the-start` | `toldName` |
| leaves a list with no record without its name | `list/tiles-emptied-later` | `toldName` |
| leaves a list with no record without its name | `list/tiles-empty-without-words` | `toldName` |
| joins the note lines into one | `more-note-lines-in-order` | `lines` |
| joins the note lines into one | `unreadable-note-line-is-said` | `lineCount` `unreadableLines` |
| joins the note lines into one | `a-number-that-is-not-finite-is-said` | `lineCount` `unreadableLines` |
| joins the note lines into one | `yes-no-and-zero-note-lines` | `lines` |
| draws the note lines last first | `more-note-lines-in-order` | `lines` `textInOrder` |
| draws the note lines last first | `yes-no-and-zero-note-lines` | `lines` |
| draws a line for an empty entry | `empty-note-lines-draw-nothing` | `lines` |
| drops the line it cannot read | `unreadable-note-line-is-said` | `lineCount` `unreadableLines` |
| drops the line it cannot read | `a-number-that-is-not-finite-is-said` | `lineCount` `unreadableLines` |
| writes an object as it comes | `unreadable-note-line-is-said` | `unreadableLines` `noText` |
| writes a number that is not finite as it comes | `a-number-that-is-not-finite-is-said` | `unreadableLines` |
| reads a note line as markup | `note-line-written-as-text` | `lines` `noElement` |
| names the action by its word alone | `action-named-after-the-record` | `tabStops` |
| names the action by its word alone | `action-with-its-own-subject` | `tabStops` |
| names the action by its word alone | `title-link-and-action` | `tabStops` |
| names the action by its word alone | `address-set-later` | `tabStops` |
| names the action by its word alone | `action-link-wins-over-action-href` | `tabStops` |
| names the action by its word alone | `an-address-object-shows-its-origin-on-the-same-site` | `tabStops` |
| names the action by its word alone | `another-site-shows-its-origin` | `tabStops` |
| names the action by its word alone | `narrow-screen-keeps-the-action` | `tabStops` |
| names the action by its word alone | `the-keyboard-reaches-the-pages-controls` | `tabStops` |
| names the action by its word alone | `the-action-takes-the-elements-words-once` | `tabStops` |
| names the action by its word alone | `the-keyboard-reaches-a-field` | `tabStops` |
| names the action by its word alone | `an-element-named-for-assistive-technology-is-not-missing` | `tabStops` |
| names the action by its word alone | `a-closed-element-with-a-name-is-not-missing` | `tabStops` |
| names the action by its word alone | `words-that-change-are-followed` | `tabStops` |
| names the action by its word alone | `an-element-taken-out-gives-the-text-back` | `tabStops` |
| names the action by its word alone | `a-row-without-a-title-names-its-action-by-what-it-says` | `actionNamedAsShown` |
| shows the long name instead of the word | `action-named-after-the-record` | `actionWords` |
| shows the long name instead of the word | `action-with-its-own-subject` | `actionWords` |
| puts the action before the title | `action-named-after-the-record` | `textInOrder` |
| puts the action before the title | `title-link-and-action` | `textInOrder` |
| puts the action before the title | `narrow-screen-keeps-the-action` | `textInOrder` |
| puts the action before the title | `words-that-change-are-followed` | `textInOrder` |
| reaches the action before the title's link | `title-link-and-action` | `tabStops` |
| reaches the action before the title's link | `narrow-screen-keeps-the-action` | `tabStops` |
| reaches the action before the title's link | `the-keyboard-reaches-the-pages-controls` | `tabStops` |
| reaches the action before the title's link | `the-keyboard-reaches-a-field` | `tabStops` |
| puts the action inside the title's link | `title-link-and-action` | `nested` `pressAction` |
| makes the whole row press the action | `action-named-after-the-record` | `pressRowSafe` |
| makes the whole row press the action | `title-link-and-action` | `pressRowSafe` |
| makes the whole row press the action | `narrow-screen-keeps-the-action` | `pressRowSafe` |
| lets the row's press area cover the action | `title-link-and-action` | `pressAction` `actionClear` |
| lets the row's press area cover the action | `narrow-screen-keeps-the-action` | `actionClear` |
| calls a yes or no unreadable | `yes-no-and-zero-note-lines` | `lines` |
| drops a zero or a no | `yes-no-and-zero-note-lines` | `lines` |
| puts the action before the state word | `title-link-and-action` | `textInOrder` |
| falls back to the other address when one is refused | `refused-action-says-so` | `tabStops` `saysRefused` `pressAction` |
| falls back to the other address when one is refused | `refused-by-false-says-so` | `tabStops` `saysRefused` `pressAction` |
| falls back to the other address when one is refused | `refused-by-attribute-says-so` | `tabStops` `saysRefused` `pressAction` |
| falls back to the other address when one is refused | `refused-by-attribute-with-no-address` | `saysRefused` |
| falls back to the other address when one is refused | `refusal-set-later` | `tabStops` `saysRefused` `pressAction` |
| falls back to the other address when one is refused | `a-refused-action-beside-an-element-says-so` | `tabStops` `saysRefused` `pressAction` |
| takes action-href over actionLink | `a-link-object-without-an-address-is-no-action` | `tabStops` `noText` |
| takes action-href over actionLink | `action-link-wins-over-action-href` | `pressAction` |
| takes action-href over actionLink | `the-link-object-comes-first-beside-an-element` | `pressAction` |
| makes no link from a link object | `action-link-wins-over-action-href` | `tabStops` `pressAction` |
| makes no link from a link object | `an-address-object-shows-its-origin-on-the-same-site` | `tabStops` `text` |
| makes no link from a link object | `the-link-object-comes-first-beside-an-element` | `pressAction` |
| links a script address | `script-address-is-no-link` | `tabStops` `pressAction` |
| links a script address | `script-link-object-is-no-link` | `tabStops` `pressAction` |
| links a script address | `mail-address-is-no-link` | `tabStops` `pressAction` |
| links a script address | `data-address-is-no-link` | `tabStops` `pressAction` |
| links a script address | `a-script-address-keeps-the-word-and-says-so` | `tabStops` `saysRefused` `pressAction` |
| links a script address | `a-script-address-beside-an-element-is-no-link` | `tabStops` `pressAction` |
| leads away without showing where | `an-address-object-shows-its-origin-on-the-same-site` | `text` |
| leads away without showing where | `another-site-shows-its-origin` | `text` |
| refuses another site | `an-address-object-shows-its-origin-on-the-same-site` | `tabStops` `text` |
| refuses another site | `another-site-shows-its-origin` | `tabStops` `text` |
| names the action piece as a link too | `action-named-after-the-record` | `actionPieces` |
| hears the press on the action in a script on the row | `title-link-and-action` | `pressAction` |
| follows the title from a script on the row | `title-link-and-action` | `rowPressIsLink` |
| sends the action to the record | `action-named-after-the-record` | `pressAction` |
| sends the action to the record | `title-link-and-action` | `pressAction` |
| sends the action to the record | `address-set-later` | `pressAction` |
| sends the action to the record | `action-link-wins-over-action-href` | `pressAction` |
| sends the action to the record | `the-link-object-comes-first-beside-an-element` | `pressAction` |
| sends the action to the record | `a-row-without-a-title-names-its-action-by-what-it-says` | `pressAction` |
| makes a small press area | `action-named-after-the-record` | `actionBigEnough` |
| makes a small press area | `narrow-screen-keeps-the-action` | `actionBigEnough` |
| draws a button that leads nowhere | `no-address-no-action` | `tabStops` |
| draws a button that leads nowhere | `absent-action-link-is-no-action` | `tabStops` |
| draws a button that leads nowhere | `a-link-object-without-an-address-is-no-action` | `tabStops` |
| draws a button that leads nowhere | `no-word-no-action` | `tabStops` |
| draws a button that leads nowhere | `refused-action-says-so` | `tabStops` |
| draws a button that leads nowhere | `refused-by-false-says-so` | `tabStops` |
| draws a button that leads nowhere | `refused-by-attribute-says-so` | `tabStops` |
| draws a button that leads nowhere | `refused-by-attribute-with-no-address` | `tabStops` |
| draws a button that leads nowhere | `refusal-set-later` | `tabStops` |
| draws a button that leads nowhere | `script-address-is-no-link` | `tabStops` |
| draws a button that leads nowhere | `script-link-object-is-no-link` | `tabStops` |
| draws a button that leads nowhere | `mail-address-is-no-link` | `tabStops` |
| draws a button that leads nowhere | `data-address-is-no-link` | `tabStops` |
| draws a button that leads nowhere | `a-script-address-keeps-the-word-and-says-so` | `tabStops` |
| draws a button that leads nowhere | `an-address-with-a-user-name-is-no-link` | `tabStops` |
| draws a button that leads nowhere | `a-script-address-beside-an-element-is-no-link` | `tabStops` |
| draws a button that leads nowhere | `a-refused-action-beside-an-element-says-so` | `tabStops` |
| shows the word without an address | `no-address-no-action` | `noText` |
| shows the word without an address | `absent-action-link-is-no-action` | `noText` |
| shows the word without an address | `a-link-object-without-an-address-is-no-action` | `noText` |
| uses action-href when a link object gives no address | `a-link-object-without-an-address-is-no-action` | `tabStops` `noText` |
| leaves a refused address clickable | `refused-action-says-so` | `pressAction` |
| leaves a refused address clickable | `refused-by-false-says-so` | `pressAction` |
| leaves a refused address clickable | `refused-by-attribute-says-so` | `pressAction` |
| leaves a refused address clickable | `refused-by-attribute-with-no-address` | `pressAction` |
| leaves a refused address clickable | `refusal-set-later` | `pressAction` |
| leaves a refused address clickable | `script-address-is-no-link` | `pressAction` |
| leaves a refused address clickable | `script-link-object-is-no-link` | `pressAction` |
| leaves a refused address clickable | `mail-address-is-no-link` | `pressAction` |
| leaves a refused address clickable | `data-address-is-no-link` | `pressAction` |
| leaves a refused address clickable | `a-script-address-keeps-the-word-and-says-so` | `pressAction` |
| leaves a refused address clickable | `an-address-with-a-user-name-is-no-link` | `pressAction` |
| leaves a refused address clickable | `a-script-address-beside-an-element-is-no-link` | `pressAction` |
| leaves a refused address clickable | `a-refused-action-beside-an-element-says-so` | `pressAction` |
| blocks script addresses only | `mail-address-is-no-link` | `tabStops` `pressAction` |
| blocks script addresses only | `data-address-is-no-link` | `tabStops` `pressAction` |
| links a refused address | `refused-action-says-so` | `tabStops` `saysRefused` `pressAction` |
| links a refused address | `refused-by-false-says-so` | `tabStops` `saysRefused` `pressAction` |
| links a refused address | `refused-by-attribute-says-so` | `tabStops` `saysRefused` `pressAction` |
| links a refused address | `refused-by-attribute-with-no-address` | `tabStops` `saysRefused` `pressAction` |
| links a refused address | `refusal-set-later` | `tabStops` `saysRefused` `pressAction` |
| links a refused address | `a-refused-action-beside-an-element-says-so` | `tabStops` `saysRefused` `pressAction` |
| drops a refused action without a word | `refused-action-says-so` | `text` `saysRefused` |
| drops a refused action without a word | `refused-by-false-says-so` | `text` `saysRefused` |
| drops a refused action without a word | `refused-by-attribute-says-so` | `text` `saysRefused` |
| drops a refused action without a word | `refused-by-attribute-with-no-address` | `text` `saysRefused` |
| drops a refused action without a word | `refusal-set-later` | `text` `saysRefused` |
| drops a refused action without a word | `a-refused-action-beside-an-element-says-so` | `saysRefused` |
| does not know the attribute that refuses | `refused-by-attribute-says-so` | `tabStops` `saysRefused` `pressAction` |
| does not know the attribute that refuses | `refused-by-attribute-with-no-address` | `text` `saysRefused` |
| does not know the attribute that refuses | `a-refused-action-beside-an-element-says-so` | `tabStops` `saysRefused` `pressAction` |
| shows no refusal where there is no address | `refused-by-attribute-with-no-address` | `text` `saysRefused` |
| draws a button for a refused action | `refused-action-says-so` | `tabStops` `pressAction` |
| draws a button for a refused action | `refused-by-false-says-so` | `tabStops` `pressAction` |
| draws a button for a refused action | `refused-by-attribute-says-so` | `tabStops` `pressAction` |
| draws a button for a refused action | `refused-by-attribute-with-no-address` | `tabStops` `pressAction` |
| draws a button for a refused action | `refusal-set-later` | `tabStops` `pressAction` |
| draws a button for a refused action | `a-refused-action-beside-an-element-says-so` | `tabStops` `pressAction` |
| keeps its first drawing when something is set later | `refusal-set-later` | `tabStops` `saysRefused` `pressAction` |
| keeps its first drawing when something is set later | `address-set-later` | `tabStops` `pressAction` |
| keeps its first drawing when something is set later | `hidden-title-set-later` | `noText` `notTold` `saysHidden` |
| keeps its first drawing when something is set later | `a-title-hidden-later-loses-its-link` | `tabStops` `pressTitle` `noText` `saysHidden` |
| keeps its first drawing when something is set later | `the-focus-stays-on-the-same-row-over-a-redraw` | `text` |
| keeps its first drawing when something is set later | `a-refusal-that-comes-later-takes-the-element-out` | `elementsShown` `followed` `saysRefused` `warned` |
| leaves the place of a hidden title blank | `a-hidden-title-has-no-link` | `saysHidden` |
| leaves the place of a hidden title blank | `hidden-title-set-later` | `saysHidden` |
| leaves the place of a hidden title blank | `a-title-hidden-later-loses-its-link` | `saysHidden` |
| leaves the place of a hidden title blank | `a-hidden-title-shows-no-element` | `saysHidden` |
| shows a hidden title | `a-hidden-title-has-no-link` | `noText` `saysHidden` |
| shows a hidden title | `hidden-title-set-later` | `noText` `notTold` `saysHidden` |
| shows a hidden title | `a-title-hidden-later-loses-its-link` | `noText` `saysHidden` |
| shows a hidden title | `a-hidden-title-shows-no-element` | `noText` `notTold` `saysHidden` |
| keeps the link of a hidden title | `a-hidden-title-has-no-link` | `tabStops` `pressTitle` |
| keeps the link of a hidden title | `a-title-hidden-later-loses-its-link` | `tabStops` `pressTitle` |
| keeps the link of a hidden title until the redraw | `a-title-hidden-later-loses-its-link` | `pressTitle` |
| keeps the link of a hidden title until the redraw | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `pressTitle` |
| shows the title without its link | `title-link-and-action` | `tabStops` `pressTitle` |
| shows the title without its link | `narrow-screen-keeps-the-action` | `tabStops` |
| shows the title without its link | `the-keyboard-reaches-the-pages-controls` | `tabStops` |
| shows the title without its link | `the-keyboard-reaches-a-field` | `tabStops` |
| names the action after a title that is hidden | `hidden-title-set-later` | `notTold` |
| names the action after a title that is hidden | `a-hidden-title-shows-no-element` | `notTold` |
| names the action after a title that is hidden | `a-row-without-a-title-names-its-action-by-what-it-says` | `actionNamedAsShown` |
| drops the action with a hidden title | `hidden-title-set-later` | `actionShown` |
| drops the action with a hidden title | `a-hidden-title-shows-no-element` | `actionShown` |
| takes away what is refused or hidden only with the redraw | `refusal-set-later` | `pressAction` |
| takes away what is refused or hidden only with the redraw | `hidden-title-set-later` | `noText` `notTold` |
| takes away what is refused or hidden only with the redraw | `a-title-hidden-later-loses-its-link` | `pressTitle` `noText` |
| takes away what is refused or hidden only with the redraw | `a-refusal-that-comes-later-takes-the-element-out` | `followed` |
| takes false for no link given | `refused-by-false-says-so` | `tabStops` `saysRefused` `pressAction` |
| takes false for no link given | `refusal-set-later` | `tabStops` `saysRefused` `pressAction` |
| keeps one line on a narrow screen | `narrow-screen-keeps-the-action` | `sideScroll` |
| hides the action on a narrow screen | `narrow-screen-keeps-the-action` | `actionShown` `tabStops` `textInOrder` |
| copies a badge into its place | `elements-in-the-four-places` | `elementsKept` |
| shows the text beside the element | `elements-in-the-four-places` | `noText` |
| places the elements as the page added them | `elements-in-the-four-places` | `elementsShown` `elementsKept` `textInOrder` `toldInOrder` |
| shows only the first element of a place | `two-elements-for-one-place` | `elementsShown` `textInOrder` |
| shows only the first element of a place | `a-mark-on-one-of-two-silent-elements-is-not-enough` | `elementsShown` |
| reads a text of the page as markup | `a-text-of-markup-stays-text` | `text` `noElement` |
| puts its link around the element | `a-link-beside-a-title-element-is-not-used` | `followed` `nested` |
| drops the link beside an element without a warning | `a-link-beside-a-title-element-is-not-used` | `warned` |
| reaches the elements after the action | `the-keyboard-reaches-the-pages-controls` | `tabStops` |
| reaches the elements after the action | `the-keyboard-reaches-a-field` | `tabStops` |
| lets the row's press area cover an element | `the-keyboard-reaches-the-pages-controls` | `elementsClear` |
| lets the row's press area cover an element | `the-keyboard-reaches-a-field` | `elementsClear` |
| says the words and the name of an element | `the-action-takes-the-elements-words-once` | `tabStops` |
| leaves an element with nothing to say as it is | `an-element-with-nothing-to-say-is-missing` | `saysMissing` `warned` |
| leaves an element with nothing to say as it is | `a-state-element-with-nothing-to-say-is-missing` | `saysMissing` `warned` |
| leaves an element with nothing to say as it is | `a-mark-of-decoration-taken-away` | `saysMissing` `warned` |
| leaves an element with nothing to say as it is | `a-mark-on-one-of-two-silent-elements-is-not-enough` | `saysMissing` `warned` |
| leaves an element with nothing to say as it is | `a-title-is-no-decoration` | `saysMissing` `warned` |
| leaves an element with nothing to say as it is | `a-closed-element-without-a-name-is-missing` | `saysMissing` `warned` |
| says only of a title that it is missing | `a-state-element-with-nothing-to-say-is-missing` | `saysMissing` `warned` |
| says only of a title that it is missing | `a-mark-of-decoration-taken-away` | `saysMissing` `warned` |
| says only of a title that it is missing | `a-mark-on-one-of-two-silent-elements-is-not-enough` | `saysMissing` `warned` |
| calls an image with an empty alt missing | `an-image-with-an-empty-alt-is-decoration` | `saysMissing` `warned` |
| calls a decoration missing | `a-decoration-needs-no-words` | `saysMissing` `warned` |
| calls a decoration missing | `an-image-with-an-empty-alt-is-decoration` | `saysMissing` `warned` |
| takes out a decoration | `a-decoration-needs-no-words` | `elementsShown` |
| takes out a decoration | `an-image-with-an-empty-alt-is-decoration` | `elementsShown` |
| takes out a decoration | `a-mark-on-one-of-two-silent-elements-is-not-enough` | `elementsShown` |
| keeps quiet when the mark of decoration goes | `a-mark-of-decoration-taken-away` | `saysMissing` `warned` |
| takes a title for decoration | `a-title-is-no-decoration` | `saysMissing` `warned` |
| takes one mark of decoration for the whole place | `a-mark-on-one-of-two-silent-elements-is-not-enough` | `saysMissing` `warned` |
| does not take a refused link object beside an element | `a-closed-element-beside-a-refused-link-is-kept-out` | `elementsShown` `text` `saysRefused` `warned` |
| does not take false for a refused link beside an element | `an-element-that-holds-a-link-is-kept-out-too` | `elementsShown` `followed` `saysRefused` `warned` |
| takes null for a refused link | `null-beside-an-element-is-no-refusal` | `elementsShown` `followed` `saysRefused` `warned` |
| shows a closed element where the link is refused | `a-closed-element-beside-a-refused-link-is-kept-out` | `elementsShown` `text` `warned` |
| looks for a link only at the element itself | `an-element-that-holds-a-link-is-kept-out-too` | `elementsShown` `followed` `warned` |
| calls an element without visible words missing | `an-element-named-for-assistive-technology-is-not-missing` | `saysMissing` `warned` |
| calls an element it cannot read missing | `a-closed-element-with-a-name-is-not-missing` | `saysMissing` `warned` |
| shows an element beside a hidden entry | `a-hidden-title-shows-no-element` | `elementsShown` `noText` `notTold` |
| hides such an element from sight only | `a-hidden-title-shows-no-element` | `notTold` |
| does not warn about an element beside a hidden entry | `a-hidden-title-shows-no-element` | `warned` |
| keeps the words it first read | `words-that-change-are-followed` | `textInOrder` `tabStops` |
| leaves the place empty when the element is taken out | `an-element-taken-out-gives-the-text-back` | `text` |
| names the action without an element's name for assistive technology | `an-element-named-for-assistive-technology-is-not-missing` | `tabStops` |
| takes out an element it cannot read | `a-closed-element-with-a-name-is-not-missing` | `elementsShown` |
| takes out an element it cannot read | `a-closed-element-without-a-name-is-missing` | `elementsShown` |
| says nothing of a nameless element it cannot read | `a-closed-element-without-a-name-is-missing` | `saysMissing` `warned` |
| shows an element with a link where the link is refused | `a-refused-link-does-not-come-back-in-an-element` | `elementsShown` `followed` `warned` |
| shows an element with a link where the link is refused | `a-refusal-that-comes-later-takes-the-element-out` | `elementsShown` `followed` `warned` |
| shows an element with a link where the link is refused | `an-element-that-holds-a-link-is-kept-out-too` | `elementsShown` `followed` `warned` |
| shows an element with a link where the link is refused | `a-closed-element-beside-a-refused-link-is-kept-out` | `elementsShown` `text` `warned` |
| drops the words of an element whose link is refused | `a-refused-link-does-not-come-back-in-an-element` | `text` |
| drops the words of an element whose link is refused | `a-refusal-that-comes-later-takes-the-element-out` | `text` |
| drops the words of an element whose link is refused | `an-element-that-holds-a-link-is-kept-out-too` | `text` |
| drops the words of an element whose link is refused | `a-closed-element-beside-a-refused-link-is-kept-out` | `text` |
| does not say that the link beside an element is refused | `a-refused-link-does-not-come-back-in-an-element` | `saysRefused` |
| does not say that the link beside an element is refused | `a-refusal-that-comes-later-takes-the-element-out` | `saysRefused` |
| does not say that the link beside an element is refused | `an-element-that-holds-a-link-is-kept-out-too` | `saysRefused` |
| does not say that the link beside an element is refused | `a-closed-element-beside-a-refused-link-is-kept-out` | `saysRefused` |
| does not warn about an element whose link is refused | `a-refused-link-does-not-come-back-in-an-element` | `warned` |
| does not warn about an element whose link is refused | `a-refusal-that-comes-later-takes-the-element-out` | `warned` |
| does not warn about an element whose link is refused | `an-element-that-holds-a-link-is-kept-out-too` | `warned` |
| does not warn about an element whose link is refused | `a-closed-element-beside-a-refused-link-is-kept-out` | `warned` |
| warns about an element it cannot read although it has a name | `a-closed-element-with-a-name-is-not-missing` | `warned` |
| says nothing at the place of a hidden element | `a-hidden-title-shows-no-element` | `saysHidden` |
| does not see that an element was taken out | `an-element-taken-out-gives-the-text-back` | `elementsShown` `text` `noText` `tabStops` |
| keeps the keyboard off a field | `the-keyboard-reaches-a-field` | `tabStops` |
| keeps the keyboard off a field | `a-field-given-another-place-moves-and-keeps-what-was-typed` | `tabStopsBefore` `tabStops` |
| loses the focus when the row draws again | `the-focus-stays-on-the-same-row-over-a-redraw` | `focusKept` |
| drops the word of an address it will not link | `a-script-address-keeps-the-word-and-says-so` | `text` `saysRefused` |
| drops the word of an address it will not link | `an-address-with-a-user-name-is-no-link` | `text` `saysRefused` |
| links an address with a user name | `an-address-with-a-user-name-is-no-link` | `tabStops` `saysRefused` `pressAction` |
| draws a button that leads nowhere | `an-address-with-a-password-alone-is-no-link` | `tabStops` |
| leaves a refused address clickable | `an-address-with-a-password-alone-is-no-link` | `pressAction` |
| drops the word of an address it will not link | `an-address-with-a-password-alone-is-no-link` | `text` `saysRefused` |
| links an address with a user name | `an-address-with-a-password-alone-is-no-link` | `tabStops` `saysRefused` `pressAction` |
| links an address with a password alone | `an-address-with-a-password-alone-is-no-link` | `tabStops` `saysRefused` `pressAction` |
| draws a button that leads nowhere | `user-name-link-object-is-no-link` | `tabStops` |
| leaves a refused address clickable | `user-name-link-object-is-no-link` | `pressAction` |
| links an address with a user name | `user-name-link-object-is-no-link` | `tabStops` `pressAction` |
| draws a button that leads nowhere | `password-only-link-object-is-no-link` | `tabStops` |
| leaves a refused address clickable | `password-only-link-object-is-no-link` | `pressAction` |
| links an address with a user name | `password-only-link-object-is-no-link` | `tabStops` `pressAction` |
| links an address with a password alone | `password-only-link-object-is-no-link` | `tabStops` `pressAction` |
| shows no origin for an address object on the same site | `an-address-object-shows-its-origin-on-the-same-site` | `text` |
| draws a button that leads nowhere | `tile/a-value-with-hidden-true-has-no-link` | `tabStops` |
| hides the value of a tile only where the reason is the word hidden | `tile/a-value-with-hidden-true-has-no-link` | `tabStops` `pressValue` `noText` `notTold` `saysHidden` |
| links a hidden value | `tile/a-value-with-hidden-true-has-no-link` | `tabStops` `pressValue` |
| takes the value away where a tile does not open | `tile/a-value-with-hidden-true-has-no-link` | `saysHidden` |
| shows a hidden value | `tile/a-value-with-hidden-true-has-no-link` | `noText` `notTold` `saysHidden` |
| leaves the place of a hidden value blank | `tile/a-value-with-hidden-true-has-no-link` | `saysHidden` |
| draws a button that leads nowhere | `tile/link-refused-comes-before-href` | `tabStops` |
| draws a button that leads nowhere | `tile/a-link-of-false-is-refused` | `tabStops` |
| draws a button that leads nowhere | `tile/an-absent-link-is-no-link` | `tabStops` |
| draws a button that leads nowhere | `tile/a-script-address-is-refused` | `tabStops` |
| draws a button that leads nowhere | `tile/a-mail-address-is-refused` | `tabStops` |
| draws a button that leads nowhere | `tile/a-data-address-is-refused` | `tabStops` |
| draws a button that leads nowhere | `tile/an-address-with-a-user-name-is-refused` | `tabStops` |
| draws a button that leads nowhere | `tile/a-missing-value-has-no-link` | `tabStops` |
| draws a button that leads nowhere | `tile/an-unknown-value-has-no-link` | `tabStops` |
| draws a button that leads nowhere | `tile/a-hidden-value-has-no-link` | `tabStops` |
| draws a button that leads nowhere | `tile/a-zero-without-a-link` | `tabStops` |
| draws a button that leads nowhere | `tile/a-tile-without-a-link-looks-like-none` | `tabStops` |
| draws a button that leads nowhere | `tile/an-address-set-later` | `tabStopsBefore` |
| draws a button that leads nowhere | `tile/an-address-taken-away-later` | `tabStops` |
| draws a button that leads nowhere | `tile/a-refusal-set-later` | `tabStops` |
| draws a button that leads nowhere | `tile/a-link-of-false-set-later` | `tabStops` |
| draws a button that leads nowhere | `tile/a-value-hidden-later` | `tabStops` |
| draws a button that leads nowhere | `tile/the-focus-leaves-a-refused-link` | `tabStops` |
| draws a button that leads nowhere | `tile/the-focus-leaves-a-link-taken-away` | `tabStops` |
| draws a button that leads nowhere | `tile/a-refused-value-link-leaves-a-link-in-the-note` | `tabStops` |
| draws a button that leads nowhere | `tile/a-link-in-the-note-where-the-value-opens-nothing` | `tabStops` |
| links a refused address | `tile/link-refused-comes-before-href` | `tabStops` `pressValue` `saysRefused` |
| links a refused address | `tile/a-link-of-false-is-refused` | `tabStops` `pressValue` `saysRefused` |
| links a refused address | `tile/a-refusal-set-later` | `tabStops` `pressValue` `saysRefused` |
| links a refused address | `tile/a-link-of-false-set-later` | `tabStops` `pressValue` `saysRefused` |
| links a refused address | `tile/the-focus-leaves-a-refused-link` | `focusOn` `tabStops` |
| links a refused address | `tile/a-refused-value-link-leaves-a-link-in-the-note` | `saysRefused` `tabStops` |
| drops a refused action without a word | `tile/link-refused-comes-before-href` | `saysRefused` |
| drops a refused action without a word | `tile/a-link-of-false-is-refused` | `saysRefused` |
| drops a refused action without a word | `tile/a-refusal-set-later` | `saysRefused` |
| drops a refused action without a word | `tile/a-link-of-false-set-later` | `saysRefused` |
| drops a refused action without a word | `tile/a-refused-value-link-leaves-a-link-in-the-note` | `saysRefused` |
| falls back to the other address when one is refused | `tile/link-refused-comes-before-href` | `tabStops` `pressValue` `saysRefused` |
| falls back to the other address when one is refused | `tile/a-link-of-false-is-refused` | `tabStops` `pressValue` `saysRefused` |
| falls back to the other address when one is refused | `tile/a-refusal-set-later` | `tabStops` `pressValue` `saysRefused` |
| falls back to the other address when one is refused | `tile/the-focus-leaves-a-refused-link` | `focusOn` `tabStops` |
| falls back to the other address when one is refused | `tile/a-refused-value-link-leaves-a-link-in-the-note` | `saysRefused` `tabStops` |
| links a script address | `tile/a-script-address-is-refused` | `tabStops` `pressValue` `saysRefused` |
| links a script address | `tile/a-mail-address-is-refused` | `tabStops` `pressValue` `saysRefused` |
| links a script address | `tile/a-data-address-is-refused` | `tabStops` `pressValue` `saysRefused` |
| links a script address | `tile/a-link-object-with-a-script-address-is-refused` | `tabStops` `pressValue` `saysRefused` |
| leads away without showing where | `tile/another-origin-is-seen-and-read` | `text` `toldInOrder` |
| leads away without showing where | `tile/a-flagged-link-says-so` | `text` |
| refuses another site | `tile/another-origin-is-seen-and-read` | `tabStops` `pressValue` `text` `toldInOrder` |
| refuses another site | `tile/a-flagged-link-says-so` | `tabStops` `text` `saysWarning` |
| takes false for no link given | `tile/a-link-of-false-is-refused` | `tabStops` `pressValue` `saysRefused` |
| takes false for no link given | `tile/a-link-of-false-set-later` | `saysRefused` |
| leaves a refused address clickable | `tile/link-refused-comes-before-href` | `pressValue` |
| leaves a refused address clickable | `tile/a-link-of-false-is-refused` | `pressValue` |
| leaves a refused address clickable | `tile/a-script-address-is-refused` | `pressValue` |
| leaves a refused address clickable | `tile/a-mail-address-is-refused` | `pressValue` |
| leaves a refused address clickable | `tile/a-data-address-is-refused` | `pressValue` |
| leaves a refused address clickable | `tile/an-address-with-a-user-name-is-refused` | `pressValue` |
| leaves a refused address clickable | `tile/a-refusal-set-later` | `pressValue` |
| leaves a refused address clickable | `tile/a-link-of-false-set-later` | `pressValue` |
| leaves a refused address clickable | `tile/a-link-object-with-a-script-address-is-refused` | `pressValue` |
| leaves a refused address clickable | `tile/a-link-object-with-a-user-name-is-refused` | `pressValue` |
| blocks script addresses only | `tile/a-mail-address-is-refused` | `tabStops` `pressValue` `saysRefused` |
| blocks script addresses only | `tile/a-data-address-is-refused` | `tabStops` `pressValue` `saysRefused` |
| does not know the attribute that refuses | `tile/link-refused-comes-before-href` | `tabStops` `pressValue` `saysRefused` |
| does not know the attribute that refuses | `tile/a-refusal-set-later` | `tabStops` `pressValue` `saysRefused` |
| does not know the attribute that refuses | `tile/the-focus-leaves-a-refused-link` | `focusOn` `tabStops` |
| does not know the attribute that refuses | `tile/a-refused-value-link-leaves-a-link-in-the-note` | `saysRefused` `tabStops` |
| keeps its first drawing when something is set later | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `noText` `notTold` `nowhere` `saysHidden` |
| keeps its first drawing when something is set later | `list/a-group-heading-set-while-hidden-stays-unsaid` | `noText` `notTold` `nowhere` `saysHidden` |
| keeps its first drawing when something is set later | `list/a-group-heading-set-while-hidden-is-shown-afterwards` | `headingName` `groupName` |
| keeps its first drawing when something is set later | `tile/an-address-set-later` | `tabStops` `pressValue` |
| keeps its first drawing when something is set later | `tile/an-address-taken-away-later` | `tabStops` `pressValue` `looksOpen` `looksOpenUncoloured` |
| keeps its first drawing when something is set later | `tile/a-refusal-set-later` | `tabStops` `pressValue` `saysRefused` |
| keeps its first drawing when something is set later | `tile/a-link-of-false-set-later` | `tabStops` `pressValue` `saysRefused` |
| keeps its first drawing when something is set later | `tile/a-value-hidden-later` | `tabStops` `pressValue` `noText` `notTold` `saysHidden` |
| keeps its first drawing when something is set later | `tile/the-focus-stays-on-the-same-link-over-a-redraw` | `text` |
| keeps its first drawing when something is set later | `tile/the-focus-leaves-a-refused-link` | `focusOn` `tabStops` |
| keeps its first drawing when something is set later | `tile/the-focus-leaves-a-link-taken-away` | `focusOn` `tabStops` |
| takes away what is refused or hidden only with the redraw | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `noText` `notTold` `nowhere` |
| takes away what is refused or hidden only with the redraw | `list/a-group-heading-set-while-hidden-stays-unsaid` | `noText` `notTold` `nowhere` |
| takes away what is refused or hidden only with the redraw | `tile/a-refusal-set-later` | `pressValue` |
| takes away what is refused or hidden only with the redraw | `tile/a-link-of-false-set-later` | `pressValue` |
| takes away what is refused or hidden only with the redraw | `tile/a-value-hidden-later` | `pressValue` `noText` `notTold` |
| takes away what is refused or hidden only with the redraw | `current/a-link-refused-later-leaves-the-mark-on-the-row` | `pressTitle` |
| takes away what is refused or hidden only with the redraw | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `noText` `notTold` `pressTitle` |
| takes away what is refused or hidden only with the redraw | `list/a-group-heading-hidden-later-goes-at-once` | `noText` `notTold` `nowhere` |
| copies a badge into its place | `tile/an-element-in-the-note` | `elementsKept` |
| copies a badge into its place | `tile/a-hidden-value-leaves-the-note-element` | `elementsKept` |
| shows the text beside the element | `tile/an-element-in-the-note` | `noText` |
| shows only the first element of a place | `tile/two-elements-in-the-note-in-order` | `elementsShown` `textInOrder` |
| reads a text of the page as markup | `tile/markup-in-label-and-value-stays-text` | `tabStops` `text` `noElement` |
| leaves an element with nothing to say as it is | `tile/a-note-element-with-nothing-to-say-is-missing` | `saysMissing` `warned` |
| says only of a title that it is missing | `tile/a-note-element-with-nothing-to-say-is-missing` | `saysMissing` `warned` |
| links an address with a user name | `tile/an-address-with-a-user-name-is-refused` | `tabStops` `pressValue` `saysRefused` |
| links an address with a user name | `tile/a-link-object-with-a-user-name-is-refused` | `tabStops` `pressValue` `saysRefused` |
| makes no link in a tile | `tile/a-tile-opens-by-href` | `tabStops` `pressValue` |
| makes no link in a tile | `tile/a-link-object-opens` | `tabStops` `pressValue` |
| makes no link in a tile | `tile/a-link-as-a-text-opens` | `tabStops` `pressValue` |
| makes no link in a tile | `tile/link-comes-before-link-refused-and-href` | `tabStops` `pressValue` |
| makes no link in a tile | `tile/another-origin-is-seen-and-read` | `tabStops` `pressValue` |
| makes no link in a tile | `tile/a-flagged-link-says-so` | `tabStops` |
| makes no link in a tile | `tile/the-name-takes-the-whole-value` | `tabStops` |
| makes no link in a tile | `tile/a-value-with-a-unit` | `tabStops` |
| makes no link in a tile | `tile/the-tone-word-comes-last` | `nameWithTone` |
| makes no link in a tile | `tile/partial-count-and-note-stand-outside-the-link` | `tabStops` |
| makes no link in a tile | `tile/a-zero-opens-when-the-page-gives-a-link` | `tabStops` `pressValue` |
| makes no link in a tile | `tile/presses-on-a-tile-follow-its-link-or-nothing` | `pressValue` |
| makes no link in a tile | `tile/a-link-in-the-note-is-pressed-as-itself` | `tabStops` |
| makes no link in a tile | `tile/a-tile-that-opens-is-told-apart` | `looksOpen` `looksOpenUncoloured` `tabStops` |
| makes no link in a tile | `tile/an-address-set-later` | `tabStops` `pressValue` |
| makes no link in a tile | `tile/an-address-taken-away-later` | `looksOpenBefore` `tabStopsBefore` `tabStops` `looksOpen` `looksOpenUncoloured` |
| makes no link in a tile | `tile/a-refusal-set-later` | `tabStopsBefore` |
| makes no link in a tile | `tile/a-link-of-false-set-later` | `tabStopsBefore` |
| makes no link in a tile | `tile/a-value-hidden-later` | `tabStopsBefore` |
| makes no link in a tile | `tile/the-focus-stays-on-the-same-link-over-a-redraw` | `focusBefore` `focusOn` |
| makes no link in a tile | `tile/the-focus-leaves-a-refused-link` | `focusBefore` `tabStops` |
| makes no link in a tile | `tile/the-focus-leaves-a-link-taken-away` | `focusBefore` `tabStops` |
| makes no link in a tile | `tile/markup-in-label-and-value-stays-text` | `tabStops` |
| names the link of a tile by its value alone | `tile/a-tile-opens-by-href` | `tabStops` |
| names the link of a tile by its value alone | `tile/a-link-object-opens` | `tabStops` |
| names the link of a tile by its value alone | `tile/a-link-as-a-text-opens` | `tabStops` |
| names the link of a tile by its value alone | `tile/link-comes-before-link-refused-and-href` | `tabStops` |
| names the link of a tile by its value alone | `tile/another-origin-is-seen-and-read` | `tabStops` |
| names the link of a tile by its value alone | `tile/a-flagged-link-says-so` | `tabStops` |
| names the link of a tile by its value alone | `tile/the-name-takes-the-whole-value` | `tabStops` |
| names the link of a tile by its value alone | `tile/a-value-with-a-unit` | `tabStops` |
| names the link of a tile by its value alone | `tile/the-tone-word-comes-last` | `nameWithTone` |
| names the link of a tile by its value alone | `tile/a-missing-label-is-said-in-the-name` | `nameLead` `nameTail` |
| names the link of a tile by its value alone | `tile/partial-count-and-note-stand-outside-the-link` | `tabStops` |
| names the link of a tile by its value alone | `tile/a-zero-opens-when-the-page-gives-a-link` | `tabStops` |
| names the link of a tile by its value alone | `tile/a-link-in-the-note-is-pressed-as-itself` | `tabStops` |
| names the link of a tile by its value alone | `tile/a-tile-that-opens-is-told-apart` | `tabStops` |
| names the link of a tile by its value alone | `tile/an-address-set-later` | `tabStops` |
| names the link of a tile by its value alone | `tile/an-address-taken-away-later` | `tabStopsBefore` `tabStops` |
| names the link of a tile by its value alone | `tile/a-refusal-set-later` | `tabStopsBefore` |
| names the link of a tile by its value alone | `tile/a-link-of-false-set-later` | `tabStopsBefore` |
| names the link of a tile by its value alone | `tile/a-value-hidden-later` | `tabStopsBefore` |
| names the link of a tile by its value alone | `tile/the-focus-leaves-a-refused-link` | `tabStops` |
| names the link of a tile by its value alone | `tile/the-focus-leaves-a-link-taken-away` | `tabStops` |
| names the link of a tile by its value alone | `tile/markup-in-label-and-value-stays-text` | `tabStops` |
| names the link of a tile by its label alone | `tile/a-tile-opens-by-href` | `tabStops` |
| names the link of a tile by its label alone | `tile/a-link-object-opens` | `tabStops` |
| names the link of a tile by its label alone | `tile/a-link-as-a-text-opens` | `tabStops` |
| names the link of a tile by its label alone | `tile/link-comes-before-link-refused-and-href` | `tabStops` |
| names the link of a tile by its label alone | `tile/another-origin-is-seen-and-read` | `tabStops` |
| names the link of a tile by its label alone | `tile/a-flagged-link-says-so` | `tabStops` |
| names the link of a tile by its label alone | `tile/the-name-takes-the-whole-value` | `tabStops` |
| names the link of a tile by its label alone | `tile/a-value-with-a-unit` | `tabStops` |
| names the link of a tile by its label alone | `tile/the-tone-word-comes-last` | `nameWithTone` |
| names the link of a tile by its label alone | `tile/a-missing-label-is-said-in-the-name` | `nameLead` `nameTail` |
| names the link of a tile by its label alone | `tile/partial-count-and-note-stand-outside-the-link` | `tabStops` |
| names the link of a tile by its label alone | `tile/a-zero-opens-when-the-page-gives-a-link` | `tabStops` |
| names the link of a tile by its label alone | `tile/a-link-in-the-note-is-pressed-as-itself` | `tabStops` |
| names the link of a tile by its label alone | `tile/a-tile-that-opens-is-told-apart` | `tabStops` |
| names the link of a tile by its label alone | `tile/an-address-set-later` | `tabStops` |
| names the link of a tile by its label alone | `tile/an-address-taken-away-later` | `tabStopsBefore` `tabStops` |
| names the link of a tile by its label alone | `tile/a-refusal-set-later` | `tabStopsBefore` |
| names the link of a tile by its label alone | `tile/a-link-of-false-set-later` | `tabStopsBefore` |
| names the link of a tile by its label alone | `tile/a-value-hidden-later` | `tabStopsBefore` |
| names the link of a tile by its label alone | `tile/the-focus-leaves-a-refused-link` | `tabStops` |
| names the link of a tile by its label alone | `tile/the-focus-leaves-a-link-taken-away` | `tabStops` |
| names the link of a tile by its label alone | `tile/markup-in-label-and-value-stays-text` | `tabStops` |
| takes the partial count and the note into the name of the link | `tile/partial-count-and-note-stand-outside-the-link` | `tabStops` |
| takes the partial count and the note into the name of the link | `tile/a-link-in-the-note-is-pressed-as-itself` | `tabStops` |
| leaves the tone word out of the name of the link | `tile/the-tone-word-comes-last` | `nameWithTone` |
| puts the tone word before the label | `tile/the-tone-word-comes-last` | `nameWithTone` |
| leaves a missing label out of the name of the link | `tile/a-missing-label-is-said-in-the-name` | `nameLead` `nameTail` |
| links a missing value | `tile/a-missing-value-has-no-link` | `tabStops` `pressValue` |
| links a missing value | `tile/an-unknown-value-has-no-link` | `tabStops` `pressValue` |
| links a hidden value | `tile/a-hidden-value-has-no-link` | `tabStops` `pressValue` |
| links a hidden value | `tile/a-value-hidden-later` | `tabStops` `pressValue` |
| takes a zero for a missing value | `tile/a-zero-opens-when-the-page-gives-a-link` | `tabStops` `pressValue` |
| takes a zero for a missing value | `tile/a-zero-without-a-link` | `text` |
| does not say that a tile lacks something | `tile/a-missing-label-is-said-in-the-name` | `nameLead` `saysMissing` |
| does not say that a tile lacks something | `tile/a-missing-value-has-no-link` | `saysMissing` |
| does not say that a tile lacks something | `tile/an-unknown-value-has-no-link` | `saysMissing` |
| takes href over link in a tile | `tile/link-comes-before-link-refused-and-href` | `tabStops` `pressValue` `saysRefused` |
| takes href over link in a tile | `tile/a-link-of-false-is-refused` | `tabStops` `pressValue` `saysRefused` |
| takes href over link in a tile | `tile/an-absent-link-is-no-link` | `tabStops` `pressValue` |
| takes link-refused over link in a tile | `tile/link-comes-before-link-refused-and-href` | `tabStops` `pressValue` `saysRefused` |
| takes an absent link for href | `tile/an-absent-link-is-no-link` | `tabStops` `pressValue` |
| follows the link of a tile from a script | `tile/a-tile-opens-by-href` | `tilePressIsLink` |
| follows the link of a tile from a script | `tile/presses-on-a-tile-follow-its-link-or-nothing` | `tilePressIsLink` |
| follows another tile from a press on a tile | `tile/a-tile-opens-by-href` | `pressTileSafe` |
| follows another tile from a press on a tile | `tile/presses-on-a-tile-follow-its-link-or-nothing` | `pressTileSafe` |
| follows another tile from a press on a tile | `tile/a-link-in-the-note-is-pressed-as-itself` | `pressTileSafe` |
| does not follow a press on the value | `tile/a-tile-opens-by-href` | `pressValue` |
| does not follow a press on the value | `tile/a-link-object-opens` | `pressValue` |
| does not follow a press on the value | `tile/a-link-as-a-text-opens` | `pressValue` |
| does not follow a press on the value | `tile/link-comes-before-link-refused-and-href` | `pressValue` |
| does not follow a press on the value | `tile/another-origin-is-seen-and-read` | `pressValue` |
| does not follow a press on the value | `tile/a-zero-opens-when-the-page-gives-a-link` | `pressValue` |
| does not follow a press on the value | `tile/presses-on-a-tile-follow-its-link-or-nothing` | `pressValue` |
| does not follow a press on the value | `tile/an-address-set-later` | `pressValue` |
| makes a small link in a tile | `tile/a-tile-opens-by-href` | `linkBigEnough` |
| makes a small link in a tile | `tile/presses-on-a-tile-follow-its-link-or-nothing` | `linkBigEnough` |
| marks a tile that opens by colour alone | `tile/a-tile-that-opens-is-told-apart` | `looksOpenUncoloured` |
| puts the link around the whole tile | `tile/partial-count-and-note-stand-outside-the-link` | `tabStops` |
| puts the link around the whole tile | `tile/a-link-in-the-note-is-pressed-as-itself` | `tabStops` `nested` |
| covers the page's link with the tile's link | `tile/a-link-in-the-note-is-pressed-as-itself` | `followed` `elementsClear` |
| reaches the note's controls before the value's link | `tile/a-link-in-the-note-is-pressed-as-itself` | `tabStops` |
| hides the note element with a hidden value | `tile/a-hidden-value-leaves-the-note-element` | `elementsShown` `elementsKept` |
| keeps a link in the note out where the value is refused | `tile/a-refused-value-link-leaves-a-link-in-the-note` | `elementsShown` `followed` `tabStops` |
| warns about a link in the note where the value is refused | `tile/a-refused-value-link-leaves-a-link-in-the-note` | `warned` |
| moves the focus to another link when the link goes | `tile/the-focus-leaves-a-refused-link` | `focusOn` |
| moves the focus to another link when the link goes | `tile/the-focus-leaves-a-link-taken-away` | `focusOn` |
| loses the focus to the top of the page when the link goes | `tile/the-focus-leaves-a-refused-link` | `focusOn` |
| loses the focus to the top of the page when the link goes | `tile/the-focus-leaves-a-link-taken-away` | `focusOn` |
| loses the focus when a tile draws again | `tile/the-focus-stays-on-the-same-link-over-a-redraw` | `focusOn` |
| moves the focus to the first link when a tile draws again | `tile/the-focus-stays-on-the-same-link-over-a-redraw` | `focusOn` |
| does not warn that a tile link names another address | `tile/a-flagged-link-says-so` | `saysWarning` |
| says where a tile leads to the eye only | `tile/another-origin-is-seen-and-read` | `toldInOrder` |
| shows the partial count after the note | `tile/partial-count-and-note-stand-outside-the-link` | `textInOrder` `toldInOrder` |
| says a link is refused where it is not | `tile/a-tile-opens-by-href` | `saysRefused` |
| says a link is refused where it is not | `tile/link-comes-before-link-refused-and-href` | `saysRefused` |
| says a link is refused where it is not | `tile/an-absent-link-is-no-link` | `saysRefused` |
| takes the value away where a tile does not open | `tile/link-refused-comes-before-href` | `text` |
| takes the value away where a tile does not open | `tile/a-link-of-false-is-refused` | `text` |
| takes the value away where a tile does not open | `tile/an-absent-link-is-no-link` | `text` |
| takes the value away where a tile does not open | `tile/a-script-address-is-refused` | `text` |
| takes the value away where a tile does not open | `tile/a-mail-address-is-refused` | `text` |
| takes the value away where a tile does not open | `tile/a-data-address-is-refused` | `text` |
| takes the value away where a tile does not open | `tile/an-address-with-a-user-name-is-refused` | `text` |
| takes the value away where a tile does not open | `tile/a-hidden-value-has-no-link` | `saysHidden` |
| takes the value away where a tile does not open | `tile/a-zero-without-a-link` | `text` |
| takes the value away where a tile does not open | `tile/a-value-hidden-later` | `saysHidden` |
| takes the value away where a tile does not open | `tile/an-element-in-the-note` | `textInOrder` |
| takes the value away where a tile does not open | `tile/a-hidden-value-leaves-the-note-element` | `saysHidden` |
| takes the value away where a tile does not open | `tile/a-link-object-with-a-script-address-is-refused` | `text` |
| takes the value away where a tile does not open | `tile/a-link-object-with-a-user-name-is-refused` | `text` |
| shows a hidden value | `tile/a-hidden-value-has-no-link` | `noText` `notTold` `saysHidden` |
| shows a hidden value | `tile/a-value-hidden-later` | `noText` `notTold` `saysHidden` |
| shows a hidden value | `tile/a-hidden-value-leaves-the-note-element` | `noText` `saysHidden` |
| leaves the place of a hidden value blank | `tile/a-hidden-value-has-no-link` | `saysHidden` |
| leaves the place of a hidden value blank | `tile/a-value-hidden-later` | `saysHidden` |
| leaves the place of a hidden value blank | `tile/a-hidden-value-leaves-the-note-element` | `saysHidden` |
| links a zero that has no address | `tile/a-zero-without-a-link` | `tabStops` `pressValue` |
| leaves out the element in the note | `tile/a-link-in-the-note-is-pressed-as-itself` | `tabStops` `followed` `elementsKept` |
| leaves out the element in the note | `tile/an-element-in-the-note` | `elementsShown` `elementsKept` `noText` `textInOrder` |
| leaves out the element in the note | `tile/two-elements-in-the-note-in-order` | `elementsShown` `textInOrder` |
| leaves out the element in the note | `tile/a-hidden-value-leaves-the-note-element` | `elementsShown` `elementsKept` |
| leaves out the element in the note | `tile/a-refused-value-link-leaves-a-link-in-the-note` | `elementsShown` `followed` `tabStops` |
| leaves out the element in the note | `tile/a-link-in-the-note-where-the-value-opens-nothing` | `followed` `tabStops` |
| warns about an element beside a hidden value | `tile/a-hidden-value-leaves-the-note-element` | `warned` |
| keeps a link in the note out where the value has no link | `tile/a-refused-value-link-leaves-a-link-in-the-note` | `elementsShown` `followed` `tabStops` |
| keeps a link in the note out where the value has no link | `tile/a-link-in-the-note-where-the-value-opens-nothing` | `followed` `tabStops` |
| puts a link around the tile to where its note leads | `tile/a-link-in-the-note-where-the-value-opens-nothing` | `pressValue` `tabStops` `nested` |
| does not know the attribute that refuses | `current/a-refused-title-link-marks-the-row` | `currentAt` |
| does not know the attribute that refuses | `current/a-link-refused-later-leaves-the-mark-on-the-row` | `currentAt` `pressTitle` |
| keeps its first drawing when something is set later | `current/current-given-later` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| keeps its first drawing when something is set later | `current/current-taken-away-later` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| keeps its first drawing when something is set later | `current/current-moved-to-another-row` | `currentAt` `looksCurrent` `looksCurrentUncoloured` |
| keeps its first drawing when something is set later | `current/a-link-that-comes-later-takes-the-mark` | `currentAt` |
| keeps its first drawing when something is set later | `current/a-link-taken-away-leaves-the-mark-on-the-row` | `currentAt` |
| keeps its first drawing when something is set later | `current/a-link-refused-later-leaves-the-mark-on-the-row` | `currentAt` `pressTitle` |
| keeps its first drawing when something is set later | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `currentAt` `saysHidden` `noText` `notTold` `pressTitle` |
| keeps its first drawing when something is set later | `current/a-second-current-row-that-comes-later` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `warned` |
| leaves the place of a hidden title blank | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `saysHidden` `groupNamedAsHeading` |
| leaves the place of a hidden title blank | `list/a-group-heading-set-while-hidden-stays-unsaid` | `saysHidden` `groupNamedAsHeading` |
| leaves the place of a hidden title blank | `current/a-current-row-with-a-hidden-title` | `saysHidden` |
| leaves the place of a hidden title blank | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `saysHidden` |
| keeps the link of a hidden title | `current/a-current-row-with-a-hidden-title` | `currentAt` |
| keeps the link of a hidden title | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `currentAt` `pressTitle` |
| shows the title without its link | `current/a-current-row-is-marked-on-its-link` | `currentAt` |
| shows the title without its link | `current/the-action-link-is-not-marked` | `currentAt` |
| shows the title without its link | `current/current-given-later` | `currentAt` |
| shows the title without its link | `current/current-taken-away-later` | `currentAtBefore` |
| shows the title without its link | `current/current-moved-to-another-row` | `currentAtBefore` `currentAt` |
| shows the title without its link | `current/a-link-that-comes-later-takes-the-mark` | `currentAt` |
| shows the title without its link | `current/a-link-taken-away-leaves-the-mark-on-the-row` | `currentAtBefore` |
| shows the title without its link | `current/a-link-refused-later-leaves-the-mark-on-the-row` | `currentAtBefore` |
| shows the title without its link | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `currentAtBefore` |
| shows the title without its link | `current/two-current-rows-are-both-shown` | `currentAt` |
| shows the title without its link | `current/a-second-current-row-that-comes-later` | `currentAtBefore` `currentAt` |
| loses the focus when the row draws again | `current/current-taken-away-later` | `focusOn` |
| does not read current | `current/a-current-row-is-marked-on-its-link` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/the-action-link-is-not-marked` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/a-current-row-without-a-link` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/without-a-title-link-the-row-is-marked-and-not-the-action` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/a-refused-title-link-marks-the-row` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/a-title-element-is-left-as-it-is` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/a-current-row-with-a-hidden-title` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/current-given-later` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/current-taken-away-later` | `currentAtBefore` |
| does not read current | `current/current-moved-to-another-row` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/a-link-that-comes-later-takes-the-mark` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/a-link-taken-away-leaves-the-mark-on-the-row` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/a-link-refused-later-leaves-the-mark-on-the-row` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/two-current-rows-are-both-shown` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/a-second-current-row-that-comes-later` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not follow a current that comes later | `current/current-given-later` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not follow a current that comes later | `current/current-moved-to-another-row` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not follow a current that comes later | `current/a-second-current-row-that-comes-later` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| keeps the mark when current is taken away | `current/current-taken-away-later` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| keeps the mark when current is taken away | `current/current-moved-to-another-row` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/a-current-row-is-marked-on-its-link` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/the-action-link-is-not-marked` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/a-current-row-without-a-link` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/without-a-title-link-the-row-is-marked-and-not-the-action` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/a-refused-title-link-marks-the-row` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/a-title-element-is-left-as-it-is` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/a-current-row-with-a-hidden-title` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/current-given-later` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/current-taken-away-later` | `currentAtBefore` |
| marks every row as current | `current/current-moved-to-another-row` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/a-link-that-comes-later-takes-the-mark` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/a-link-taken-away-leaves-the-mark-on-the-row` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/a-link-refused-later-leaves-the-mark-on-the-row` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/two-current-rows-are-both-shown` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/a-second-current-row-that-comes-later` | `currentAtBefore` |
| marks only the first of two current rows | `current/two-current-rows-are-both-shown` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks only the first of two current rows | `current/a-second-current-row-that-comes-later` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks only the first of two current rows | `current/two-current-rows-in-one-group-are-both-shown` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks the row instead of the title's link | `current/a-current-row-is-marked-on-its-link` | `currentAt` |
| marks the row instead of the title's link | `current/the-action-link-is-not-marked` | `currentAt` |
| marks the row instead of the title's link | `current/current-given-later` | `currentAt` |
| marks the row instead of the title's link | `current/current-taken-away-later` | `currentAtBefore` |
| marks the row instead of the title's link | `current/current-moved-to-another-row` | `currentAtBefore` `currentAt` |
| marks the row instead of the title's link | `current/a-link-that-comes-later-takes-the-mark` | `currentAt` |
| marks the row instead of the title's link | `current/a-link-taken-away-leaves-the-mark-on-the-row` | `currentAtBefore` |
| marks the row instead of the title's link | `current/a-link-refused-later-leaves-the-mark-on-the-row` | `currentAtBefore` |
| marks the row instead of the title's link | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `currentAtBefore` |
| marks the row instead of the title's link | `current/two-current-rows-are-both-shown` | `currentAt` |
| marks the row instead of the title's link | `current/a-second-current-row-that-comes-later` | `currentAtBefore` `currentAt` |
| marks the row beside the title's link | `current/a-current-row-is-marked-on-its-link` | `currentAt` `currentValues` |
| marks the row beside the title's link | `current/the-action-link-is-not-marked` | `currentAt` `currentValues` |
| marks the row beside the title's link | `current/current-given-later` | `currentAt` `currentValues` |
| marks the row beside the title's link | `current/current-taken-away-later` | `currentAtBefore` |
| marks the row beside the title's link | `current/current-moved-to-another-row` | `currentAtBefore` `currentAt` `currentValues` |
| marks the row beside the title's link | `current/a-link-that-comes-later-takes-the-mark` | `currentAt` `currentValues` |
| marks the row beside the title's link | `current/a-link-taken-away-leaves-the-mark-on-the-row` | `currentAtBefore` |
| marks the row beside the title's link | `current/a-link-refused-later-leaves-the-mark-on-the-row` | `currentAtBefore` |
| marks the row beside the title's link | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `currentAtBefore` |
| marks the row beside the title's link | `current/two-current-rows-are-both-shown` | `currentAt` `currentValues` |
| marks the row beside the title's link | `current/a-second-current-row-that-comes-later` | `currentAtBefore` `currentAt` `currentValues` |
| marks the action's link too | `current/the-action-link-is-not-marked` | `currentAt` `currentValues` |
| marks the action's link too | `current/without-a-title-link-the-row-is-marked-and-not-the-action` | `currentAt` `currentValues` |
| marks the action where the title has no link | `current/without-a-title-link-the-row-is-marked-and-not-the-action` | `currentAt` |
| marks nothing where the title has no link | `current/a-current-row-without-a-link` | `currentAt` `currentValues` |
| marks nothing where the title has no link | `current/without-a-title-link-the-row-is-marked-and-not-the-action` | `currentAt` `currentValues` |
| marks nothing where the title has no link | `current/a-refused-title-link-marks-the-row` | `currentAt` `currentValues` |
| marks nothing where the title has no link | `current/a-title-element-is-left-as-it-is` | `currentAt` `currentValues` |
| marks nothing where the title has no link | `current/a-current-row-with-a-hidden-title` | `currentAt` `currentValues` |
| marks nothing where the title has no link | `current/a-link-that-comes-later-takes-the-mark` | `currentAtBefore` |
| marks nothing where the title has no link | `current/a-link-taken-away-leaves-the-mark-on-the-row` | `currentAt` `currentValues` |
| marks nothing where the title has no link | `current/a-link-refused-later-leaves-the-mark-on-the-row` | `currentAt` `currentValues` |
| marks nothing where the title has no link | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `currentAt` `currentValues` |
| puts the mark on the page's title element | `current/a-title-element-is-left-as-it-is` | `currentAt` `elementsKept` |
| decides where the mark goes by the address it was given | `current/a-refused-title-link-marks-the-row` | `currentAt` `currentValues` |
| decides where the mark goes by the address it was given | `current/a-current-row-with-a-hidden-title` | `currentAt` `currentValues` |
| decides where the mark goes by the address it was given | `current/a-link-refused-later-leaves-the-mark-on-the-row` | `currentAt` `currentValues` |
| decides where the mark goes by the address it was given | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `currentAt` `currentValues` |
| leaves the mark where it first stood | `current/a-link-that-comes-later-takes-the-mark` | `currentAt` |
| leaves the mark where it first stood | `current/a-link-taken-away-leaves-the-mark-on-the-row` | `currentAt` `currentValues` |
| leaves the mark where it first stood | `current/a-link-refused-later-leaves-the-mark-on-the-row` | `currentAt` `currentValues` |
| leaves the mark where it first stood | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `currentAt` `currentValues` |
| keeps the row marked beside a link that comes later | `current/a-link-that-comes-later-takes-the-mark` | `currentAt` `currentValues` |
| calls the current row the current page | `current/a-current-row-is-marked-on-its-link` | `currentValues` |
| calls the current row the current page | `current/the-action-link-is-not-marked` | `currentValues` |
| calls the current row the current page | `current/a-current-row-without-a-link` | `currentValues` |
| calls the current row the current page | `current/without-a-title-link-the-row-is-marked-and-not-the-action` | `currentValues` |
| calls the current row the current page | `current/a-refused-title-link-marks-the-row` | `currentValues` |
| calls the current row the current page | `current/a-title-element-is-left-as-it-is` | `currentValues` |
| calls the current row the current page | `current/a-current-row-with-a-hidden-title` | `currentValues` |
| calls the current row the current page | `current/current-given-later` | `currentValues` |
| calls the current row the current page | `current/current-moved-to-another-row` | `currentValues` |
| calls the current row the current page | `current/a-link-that-comes-later-takes-the-mark` | `currentValues` |
| calls the current row the current page | `current/a-link-taken-away-leaves-the-mark-on-the-row` | `currentValues` |
| calls the current row the current page | `current/a-link-refused-later-leaves-the-mark-on-the-row` | `currentValues` |
| calls the current row the current page | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `currentValues` |
| calls the current row the current page | `current/two-current-rows-are-both-shown` | `currentValues` |
| calls the current row the current page | `current/a-second-current-row-that-comes-later` | `currentValues` |
| calls the current row selected | `current/a-current-row-is-marked-on-its-link` | `saysSelected` |
| marks the current row by colour alone | `current/a-current-row-is-marked-on-its-link` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/the-action-link-is-not-marked` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/a-current-row-without-a-link` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/without-a-title-link-the-row-is-marked-and-not-the-action` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/a-refused-title-link-marks-the-row` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/a-title-element-is-left-as-it-is` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/a-current-row-with-a-hidden-title` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/current-given-later` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/current-moved-to-another-row` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/a-link-that-comes-later-takes-the-mark` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/a-link-taken-away-leaves-the-mark-on-the-row` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/a-link-refused-later-leaves-the-mark-on-the-row` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/two-current-rows-are-both-shown` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/a-second-current-row-that-comes-later` | `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/a-current-row-is-marked-on-its-link` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/the-action-link-is-not-marked` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/a-current-row-without-a-link` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/without-a-title-link-the-row-is-marked-and-not-the-action` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/a-refused-title-link-marks-the-row` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/a-title-element-is-left-as-it-is` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/a-current-row-with-a-hidden-title` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/current-given-later` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/current-moved-to-another-row` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/a-link-that-comes-later-takes-the-mark` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/a-link-taken-away-leaves-the-mark-on-the-row` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/a-link-refused-later-leaves-the-mark-on-the-row` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/two-current-rows-are-both-shown` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/a-second-current-row-that-comes-later` | `looksCurrent` `looksCurrentUncoloured` |
| does not tell of two current rows | `current/two-current-rows-are-both-shown` | `warned` |
| does not tell of two current rows | `current/a-second-current-row-that-comes-later` | `warned` |
| does not tell of two current rows | `current/two-current-rows-in-one-group-are-both-shown` | `warned` |
| tells of every current row | `current/a-current-row-is-marked-on-its-link` | `warned` |
| tells of every current row | `current/the-action-link-is-not-marked` | `warned` |
| tells of every current row | `current/a-current-row-without-a-link` | `warned` |
| tells of every current row | `current/without-a-title-link-the-row-is-marked-and-not-the-action` | `warned` |
| tells of every current row | `current/a-refused-title-link-marks-the-row` | `warned` |
| tells of every current row | `current/a-title-element-is-left-as-it-is` | `warned` |
| tells of every current row | `current/a-current-row-with-a-hidden-title` | `warned` |
| tells of every current row | `current/current-given-later` | `warned` |
| tells of every current row | `current/current-taken-away-later` | `warned` |
| tells of every current row | `current/current-moved-to-another-row` | `warned` |
| tells of every current row | `current/a-link-that-comes-later-takes-the-mark` | `warned` |
| tells of every current row | `current/a-link-taken-away-leaves-the-mark-on-the-row` | `warned` |
| tells of every current row | `current/a-link-refused-later-leaves-the-mark-on-the-row` | `warned` |
| tells of every current row | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `warned` |
| tells of two rows while the current one moves | `current/current-moved-to-another-row` | `warned` |
| does not see a second current row that comes later | `current/a-second-current-row-that-comes-later` | `warned` |
| moves the focus to the current row | `current/current-given-later` | `focusOn` |
| moves the focus to the current row | `current/current-moved-to-another-row` | `focusOn` |
| moves the focus to the current row | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `focusOn` |
| scrolls to the current row | `current/current-given-later` | `scrolled` |
| scrolls to the current row | `current/current-moved-to-another-row` | `scrolled` |
| says that a row is current | `current/a-current-row-is-marked-on-its-link` | `said` |
| says that a row is current | `current/current-given-later` | `said` |
| says that a row is current | `current/current-taken-away-later` | `said` |
| says that a row is current | `current/current-moved-to-another-row` | `said` |
| says that a row is current | `current/a-link-that-comes-later-takes-the-mark` | `said` |
| says that a row is current | `current/a-link-taken-away-leaves-the-mark-on-the-row` | `said` |
| says that a row is current | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `said` |
| sends an event when current changes | `current/a-current-row-is-marked-on-its-link` | `events` |
| sends an event when current changes | `current/current-given-later` | `events` |
| sends an event when current changes | `current/current-taken-away-later` | `events` |
| sends an event when current changes | `current/current-moved-to-another-row` | `events` |
| sends an event when current changes | `current/a-link-that-comes-later-takes-the-mark` | `events` |
| sends an event when current changes | `current/a-link-taken-away-leaves-the-mark-on-the-row` | `events` |
| sends an event when current changes | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `events` |
| draws a row anew when current changes | `current/current-given-later` | `nodesKept` |
| draws a row anew when current changes | `current/current-taken-away-later` | `focusOn` `nodesKept` |
| draws a row anew when current changes | `current/current-moved-to-another-row` | `nodesKept` |
| draws a row anew when current changes | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `nodesKept` |
| draws the title link of a changed row anew where it has not the focus | `current/current-given-later` | `nodesKept` |
| draws the title link of a changed row anew where it has not the focus | `current/current-moved-to-another-row` | `nodesKept` |
| draws the title link of a changed row anew where it has not the focus | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `nodesKept` |
| marks the first row while none is current | `current/current-given-later` | `currentAtBefore` |
| marks the first row while none is current | `current/current-taken-away-later` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| takes the page's title element out of the current row | `current/a-title-element-is-left-as-it-is` | `elementsShown` `elementsKept` |
| draws a button that leads nowhere | `tile/the-focus-leaves-a-link-that-goes-and-not-for-the-note` | `tabStops` |
| draws a button that leads nowhere | `tile/a-link-object-with-a-script-address-is-refused` | `tabStops` |
| draws a button that leads nowhere | `tile/a-link-object-with-a-user-name-is-refused` | `tabStops` |
| keeps its first drawing when something is set later | `tile/the-focus-leaves-a-link-that-goes-and-not-for-the-note` | `focusOn` `tabStops` |
| keeps its first drawing when something is set later | `tile/the-focus-stays-on-the-link-inside-a-shadow-root-of-the-page` | `tabStops` |
| shows only the first element of a place | `tile/the-focus-leaves-a-link-that-goes-and-not-for-the-note` | `tabStops` `elementsKept` |
| makes no link in a tile | `tile/a-button-in-an-element-without-a-box-gets-its-press` | `tabStops` |
| makes no link in a tile | `tile/a-tile-without-a-link-looks-like-none` | `looksOpen` `looksOpenUncoloured` `tabStops` |
| makes no link in a tile | `tile/the-focus-leaves-a-link-that-goes-and-not-for-the-note` | `focusBefore` `tabStops` |
| makes no link in a tile | `tile/the-focus-stays-on-the-link-inside-a-shadow-root-of-the-page` | `focusBefore` `focusOn` `tabStops` |
| names the link of a tile by its value alone | `tile/a-button-in-an-element-without-a-box-gets-its-press` | `tabStops` |
| names the link of a tile by its value alone | `tile/a-tile-without-a-link-looks-like-none` | `tabStops` |
| names the link of a tile by its value alone | `tile/the-focus-leaves-a-link-that-goes-and-not-for-the-note` | `tabStops` |
| names the link of a tile by its value alone | `tile/the-focus-stays-on-the-link-inside-a-shadow-root-of-the-page` | `tabStops` |
| names the link of a tile by its label alone | `tile/a-button-in-an-element-without-a-box-gets-its-press` | `tabStops` |
| names the link of a tile by its label alone | `tile/a-tile-without-a-link-looks-like-none` | `tabStops` |
| names the link of a tile by its label alone | `tile/the-focus-leaves-a-link-that-goes-and-not-for-the-note` | `tabStops` |
| names the link of a tile by its label alone | `tile/the-focus-stays-on-the-link-inside-a-shadow-root-of-the-page` | `tabStops` |
| takes the partial count and the note into the name of the link | `tile/a-button-in-an-element-without-a-box-gets-its-press` | `tabStops` |
| takes the partial count and the note into the name of the link | `tile/a-value-hidden-later` | `tabStopsBefore` |
| marks a tile that opens by colour alone | `tile/a-tile-without-a-link-looks-like-none` | `looksOpenUncoloured` |
| marks a tile that opens by colour alone | `tile/an-address-taken-away-later` | `looksOpenUncoloured` |
| marks every tile once one of the set opens | `tile/a-tile-that-opens-is-told-apart` | `looksOpen` `looksOpenUncoloured` |
| marks every tile once one of the set opens | `tile/a-tile-without-a-link-looks-like-none` | `looksOpen` `looksOpenUncoloured` |
| marks every tile once one of the set opens | `tile/an-address-taken-away-later` | `looksOpen` `looksOpenUncoloured` |
| lays the tile's link over a button that draws no box of its own | `tile/a-button-in-an-element-without-a-box-gets-its-press` | `elementsClear` `buttonPressed` `pressButtonFollows` |
| opens the tile from a press on a button of the page | `tile/a-button-in-an-element-without-a-box-gets-its-press` | `pressButtonFollows` |
| moves the focus into the note when the tile's link goes | `tile/the-focus-leaves-a-link-that-goes-and-not-for-the-note` | `focusOn` |
| loses the focus on a redraw inside a shadow root of the page | `tile/the-focus-stays-on-the-link-inside-a-shadow-root-of-the-page` | `focusOn` |
| removes an element that the page takes out of the note's place | `tile/an-element-that-leaves-the-note-stays-in-the-document` | `elementsStay` |
| keeps the note text away once the element has left | `tile/an-element-that-leaves-the-note-stays-in-the-document` | `text` |
| puts the link around the whole tile | `tile/a-button-in-an-element-without-a-box-gets-its-press` | `tabStops` |
| puts the link around the whole tile | `tile/a-value-hidden-later` | `tabStopsBefore` |
| covers the page's link with the tile's link | `tile/a-button-in-an-element-without-a-box-gets-its-press` | `elementsClear` |
| reaches the note's controls before the value's link | `tile/a-button-in-an-element-without-a-box-gets-its-press` | `tabStops` |
| moves the focus to another link when the link goes | `tile/the-focus-leaves-a-link-that-goes-and-not-for-the-note` | `focusOn` |
| loses the focus to the top of the page when the link goes | `tile/the-focus-leaves-a-link-that-goes-and-not-for-the-note` | `focusOn` |
| loses the focus when a tile draws again | `tile/the-focus-stays-on-the-link-inside-a-shadow-root-of-the-page` | `focusOn` |
| leaves out the element in the note | `tile/a-button-in-an-element-without-a-box-gets-its-press` | `tabStops` `elementsKept` |
| leaves out the element in the note | `tile/the-focus-leaves-a-link-that-goes-and-not-for-the-note` | `tabStops` `elementsKept` |
| leaves out the element in the note | `tile/an-element-that-leaves-the-note-stays-in-the-document` | `elementsShownBefore` |
| keeps a link in the note out where the value has no link | `tile/the-focus-leaves-a-link-that-goes-and-not-for-the-note` | `tabStops` `elementsKept` |
| puts a link around the tile to where its note leads | `tile/the-focus-leaves-a-link-that-goes-and-not-for-the-note` | `focusOn` `tabStops` |
| marks every tile alike, or none of them | `tile/a-tile-that-opens-is-told-apart` | `looksOpen` `looksOpenUncoloured` |
| marks every tile alike, or none of them | `tile/a-tile-without-a-link-looks-like-none` | `looksOpen` `looksOpenUncoloured` |
| marks every tile alike, or none of them | `tile/an-address-taken-away-later` | `looksOpenBefore` `looksOpen` `looksOpenUncoloured` |
| keeps showing an element that the page took out of the note's place | `tile/an-element-that-leaves-the-note-stays-in-the-document` | `elementsShown` |
| keeps its first drawing when something is set later | `current/current-of-true-turned-into-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `currentProperty` |
| keeps its first drawing when something is set later | `current/the-property-set-to-true` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `currentAttribute` `currentProperty` |
| keeps its first drawing when something is set later | `current/the-property-set-to-true-over-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `currentProperty` |
| keeps its first drawing when something is set later | `current/the-property-set-to-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `currentAttribute` `currentProperty` |
| shows the title without its link | `current/current-of-true-turned-into-false` | `currentAtBefore` |
| shows the title without its link | `current/current-with-any-other-text-is-current` | `currentAt` |
| shows the title without its link | `current/the-property-set-to-true` | `currentAt` |
| shows the title without its link | `current/the-property-set-to-true-over-false` | `currentAt` |
| shows the title without its link | `current/the-property-set-to-false` | `currentAtBefore` |
| shows the title without its link | `current/one-row-open-among-rows-of-false` | `currentAt` |
| does not read current | `current/current-of-true-turned-into-false` | `currentAtBefore` |
| does not read current | `current/current-with-any-other-text-is-current` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/the-property-set-to-true` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/the-property-set-to-true-over-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/the-property-set-to-false` | `currentAtBefore` |
| does not read current | `current/one-row-open-among-rows-of-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not follow a current that comes later | `current/the-property-set-to-true` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not follow a current that comes later | `current/the-property-set-to-true-over-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| keeps the mark when current is taken away | `current/current-of-true-turned-into-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| keeps the mark when current is taken away | `current/the-property-set-to-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/current-of-true-turned-into-false` | `currentAtBefore` |
| marks every row as current | `current/current-with-any-other-text-is-current` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/the-property-set-to-true` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/the-property-set-to-true-over-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/the-property-set-to-false` | `currentAtBefore` |
| marks every row as current | `current/one-row-open-among-rows-of-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks the row instead of the title's link | `current/current-of-true-turned-into-false` | `currentAtBefore` |
| marks the row instead of the title's link | `current/current-with-any-other-text-is-current` | `currentAt` |
| marks the row instead of the title's link | `current/the-property-set-to-true` | `currentAt` |
| marks the row instead of the title's link | `current/the-property-set-to-true-over-false` | `currentAt` |
| marks the row instead of the title's link | `current/the-property-set-to-false` | `currentAtBefore` |
| marks the row instead of the title's link | `current/one-row-open-among-rows-of-false` | `currentAt` |
| marks the row beside the title's link | `current/current-of-true-turned-into-false` | `currentAtBefore` |
| marks the row beside the title's link | `current/current-with-any-other-text-is-current` | `currentAt` `currentValues` |
| marks the row beside the title's link | `current/the-property-set-to-true` | `currentAt` `currentValues` |
| marks the row beside the title's link | `current/the-property-set-to-true-over-false` | `currentAt` `currentValues` |
| marks the row beside the title's link | `current/the-property-set-to-false` | `currentAtBefore` |
| marks the row beside the title's link | `current/one-row-open-among-rows-of-false` | `currentAt` `currentValues` |
| calls the current row the current page | `current/current-with-any-other-text-is-current` | `currentValues` |
| calls the current row the current page | `current/the-property-set-to-true` | `currentValues` |
| calls the current row the current page | `current/the-property-set-to-true-over-false` | `currentValues` |
| calls the current row the current page | `current/one-row-open-among-rows-of-false` | `currentValues` |
| marks the current row by colour alone | `current/current-with-any-other-text-is-current` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/the-property-set-to-true` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/the-property-set-to-true-over-false` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/one-row-open-among-rows-of-false` | `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/current-with-any-other-text-is-current` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/the-property-set-to-true` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/the-property-set-to-true-over-false` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/one-row-open-among-rows-of-false` | `looksCurrent` `looksCurrentUncoloured` |
| tells of every current row | `current/current-of-true-turned-into-false` | `warned` |
| tells of every current row | `current/current-with-any-other-text-is-current` | `warned` |
| tells of every current row | `current/the-property-set-to-true` | `warned` |
| tells of every current row | `current/the-property-set-to-true-over-false` | `warned` |
| tells of every current row | `current/the-property-set-to-false` | `warned` |
| tells of every current row | `current/one-row-open-among-rows-of-false` | `warned` |
| marks the first row while none is current | `current/current-of-false-is-not-current` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks the first row while none is current | `current/current-of-true-turned-into-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks the first row while none is current | `current/the-property-set-to-true` | `currentAtBefore` |
| marks the first row while none is current | `current/the-property-set-to-true-over-false` | `currentAtBefore` |
| marks the first row while none is current | `current/the-property-set-to-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks the first row while none is current | `current/several-rows-of-false-open-none` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| takes a current of false for current | `current/current-of-false-is-not-current` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `currentProperty` |
| takes a current of false for current | `current/current-of-true-turned-into-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `currentProperty` |
| takes a current of false for current | `current/the-property-set-to-true-over-false` | `currentAtBefore` |
| takes a current of false for current | `current/several-rows-of-false-open-none` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `currentProperty` `warned` |
| takes a current of false for current | `current/one-row-open-among-rows-of-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `currentProperty` `warned` |
| takes only an empty current for current | `current/current-of-true-turned-into-false` | `currentAtBefore` |
| takes only an empty current for current | `current/current-with-any-other-text-is-current` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `currentProperty` |
| takes only an empty current or true for current | `current/current-with-any-other-text-is-current` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `currentProperty` |
| counts a current of false among the current rows | `current/several-rows-of-false-open-none` | `warned` |
| counts a current of false among the current rows | `current/one-row-open-among-rows-of-false` | `warned` |
| has no current property | `current/current-of-false-is-not-current` | `currentProperty` |
| has no current property | `current/current-of-true-turned-into-false` | `currentProperty` |
| has no current property | `current/current-with-any-other-text-is-current` | `currentProperty` |
| has no current property | `current/the-property-set-to-true` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `currentAttribute` `currentProperty` |
| has no current property | `current/the-property-set-to-true-over-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `currentProperty` |
| has no current property | `current/the-property-set-to-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `currentAttribute` `currentProperty` |
| has no current property | `current/several-rows-of-false-open-none` | `currentProperty` |
| has no current property | `current/one-row-open-among-rows-of-false` | `currentProperty` |
| does not write over a current of false when the property is set to true | `current/the-property-set-to-true-over-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `currentProperty` |
| marks from the property and writes no attribute | `current/the-property-set-to-true` | `currentAttribute` |
| keeps the mark when the property is set to false | `current/the-property-set-to-false` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `currentAttribute` `currentProperty` |
| leaves a current of false when the property is set to false | `current/the-property-set-to-false` | `currentAttribute` |
| reads the current property as true wherever the attribute is there | `current/current-of-false-is-not-current` | `currentProperty` |
| reads the current property as true wherever the attribute is there | `current/current-of-true-turned-into-false` | `currentProperty` |
| reads the current property as true wherever the attribute is there | `current/several-rows-of-false-open-none` | `currentProperty` |
| reads the current property as true wherever the attribute is there | `current/one-row-open-among-rows-of-false` | `currentProperty` |
| reads the current property only from what a script set | `current/current-with-any-other-text-is-current` | `currentProperty` |
| reads the current property only from what a script set | `current/one-row-open-among-rows-of-false` | `currentProperty` |
| keeps one line on a narrow screen | `an-end-too-long-goes-below-whole` | `sideScroll` |
| places the elements as the page added them | `the-pages-end-stays-on-the-title-line` | `textInOrder` `toldInOrder` |
| puts the end under the note on a narrow screen | `end-stays-on-the-title-line-when-the-note-wraps` | `endOnTitleLine` |
| puts the end under the note on a narrow screen | `the-pages-end-stays-on-the-title-line` | `endOnTitleLine` |
| puts the end under the note on a narrow screen | `end-on-the-title-line-from-right-to-left` | `endOnTitleLine` |
| puts the end under the note at every width | `end-stays-on-the-title-line-when-the-note-wraps` | `endOnTitleLine` |
| puts the end under the note at every width | `the-pages-end-stays-on-the-title-line` | `endOnTitleLine` |
| puts the end under the note at every width | `end-beside-the-title-in-a-wide-row` | `endOnTitleLine` |
| puts the end under the note at every width | `end-on-the-title-line-from-right-to-left` | `endOnTitleLine` |
| puts the end under the note where the page reads from right to left | `end-on-the-title-line-from-right-to-left` | `endOnTitleLine` |
| keeps the end beside the title and cuts it where it does not fit | `an-end-too-long-goes-below-whole` | `endOnTitleLine` `endShownWhole` |
| keeps the end beside the title and lets the row scroll sideways where it does not fit | `an-end-too-long-goes-below-whole` | `endOnTitleLine` `sideScroll` |
| keeps the note on one line to keep the end in its place | `end-stays-on-the-title-line-when-the-note-wraps` | `noteWraps` |
| keeps the note on one line to keep the end in its place | `the-pages-end-stays-on-the-title-line` | `noteWraps` |
| keeps the note on one line to keep the end in its place | `end-on-the-title-line-from-right-to-left` | `noteWraps` |
| reads the end before the note | `title-link-and-action` | `textInOrder` |
| reads the end before the note | `end-stays-on-the-title-line-when-the-note-wraps` | `textInOrder` |
| reads the end before the note | `the-pages-end-stays-on-the-title-line` | `textInOrder` `toldInOrder` |
| reads the end before the note | `an-end-too-long-goes-below-whole` | `textInOrder` |
| reads the end before the note | `end-beside-the-title-in-a-wide-row` | `textInOrder` |
| reads the end before the note | `end-on-the-title-line-from-right-to-left` | `textInOrder` |
| reads the end before the note | `elements-in-the-four-places` | `textInOrder` `toldInOrder` |
| leaves the place of a hidden title blank | `a-title-with-hidden-true-has-no-link` | `saysHidden` |
| leaves the place of a hidden title blank | `list/a-group-heading-hidden-later-goes-at-once` | `saysHidden` `groupNamedAsHeading` |
| leaves the place of a hidden title blank | `list/a-group-heading-hidden-from-the-start-by-a-reason` | `saysHidden` `groupNamedAsHeading` |
| leaves the place of a hidden title blank | `list/a-group-heading-hidden-from-the-start-by-hidden-true` | `saysHidden` `groupNamedAsHeading` |
| keeps the link of a hidden title | `a-title-with-hidden-true-has-no-link` | `tabStops` `pressTitle` |
| shows a hidden title | `a-title-with-hidden-true-has-no-link` | `noText` `saysHidden` |
| hides a title only where the reason is the word hidden | `a-title-with-hidden-true-has-no-link` | `tabStops` `pressTitle` `noText` `saysHidden` |
| hides a title only where the reason is the word hidden | `list/a-group-heading-hidden-from-the-start-by-hidden-true` | `noText` `notTold` `nowhere` `saysHidden` |
| hides a title only where the reason is the word hidden | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `noText` `notTold` `nowhere` `saysHidden` |
| keeps one line on a narrow screen | `an-end-that-does-not-fit-beside-the-state-goes-below` | `sideScroll` |
| keeps one line on a narrow screen | `an-end-that-does-not-fit-beside-the-pages-state-goes-below` | `sideScroll` |
| keeps its first drawing when something is set later | `current/no-word-moves-in-a-padded-list-that-cuts-off` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `signWhole` |
| keeps its first drawing when something is set later | `current/no-word-moves-without-padding-where-nothing-is-cut-off` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `signWhole` |
| keeps its first drawing when something is set later | `current/current-taken-away-moves-no-word` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| keeps its first drawing when something is set later | `current/current-moved-moves-no-word` | `currentAt` `looksCurrent` `looksCurrentUncoloured` `signWhole` |
| keeps its first drawing when something is set later | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `signWhole` `wordsMovedBefore` `wordsMoved` `warnedTimes` |
| keeps its first drawing when something is set later | `a-field-given-again-keeps-what-was-typed` | `text` |
| keeps its first drawing when something is set later | `a-field-given-another-place-moves-and-keeps-what-was-typed` | `elementsKept` `tabStops` |
| keeps its first drawing when something is set later | `list/a-group-drawn-anew-keeps-the-focus-on-its-row` | `headingName` `groupName` `countShown` |
| keeps its first drawing when something is set later | `list/a-group-heading-hidden-later-goes-at-once` | `noText` `notTold` `nowhere` `saysHidden` |
| keeps its first drawing when something is set later | `figure/a-forecast-set-later-on-a-row` | `readings` |
| keeps its first drawing when something is set later | `figure/a-rows-settings-set-later-changed-and-taken-away` | `readings` |
| keeps its first drawing when something is set later | `current/each-list-has-its-own-current-row` | `currentAt` `looksCurrent` `looksCurrentUncoloured` |
| keeps its first drawing when something is set later | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `currentAt` `looksCurrent` `looksCurrentUncoloured` |
| shows the title without its link | `current/no-word-moves-in-a-padded-list-that-cuts-off` | `currentAt` |
| shows the title without its link | `current/no-word-moves-without-padding-where-nothing-is-cut-off` | `currentAt` |
| shows the title without its link | `current/current-taken-away-moves-no-word` | `currentAtBefore` |
| shows the title without its link | `current/current-moved-moves-no-word` | `currentAtBefore` `currentAt` |
| shows the title without its link | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `currentAtBefore` `currentAt` |
| shows the title without its link | `current/a-menu-of-the-row-before-lies-over-the-open-row` | `currentAt` |
| shows the title without its link | `current/a-heading-that-stays-lies-over-the-open-row` | `currentAt` |
| shows the title without its link | `a-field-given-another-place-moves-and-keeps-what-was-typed` | `tabStopsBefore` `tabStops` |
| shows the title without its link | `current/each-list-has-its-own-current-row` | `currentAtBefore` `currentAt` |
| shows the title without its link | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `currentAtBefore` `currentAt` |
| shows the title without its link | `current/two-current-rows-in-one-group-are-both-shown` | `currentAt` |
| shows the title without its link | `a-link-given-another-place-moves-without-a-field` | `tabStopsBefore` `tabStops` |
| places the elements as the page added them | `an-end-that-does-not-fit-beside-the-pages-state-goes-below` | `textInOrder` |
| places the elements as the page added them | `a-field-given-another-place-moves-and-keeps-what-was-typed` | `elementsKept` `tabStops` |
| places the elements as the page added them | `a-link-given-another-place-moves-without-a-field` | `tabStops` `elementsKept` |
| does not read current | `current/no-word-moves-in-a-padded-list-that-cuts-off` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `signWhole` |
| does not read current | `current/no-word-moves-without-padding-where-nothing-is-cut-off` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `signWhole` |
| does not read current | `current/current-taken-away-moves-no-word` | `currentAtBefore` |
| does not read current | `current/current-moved-moves-no-word` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `signWhole` |
| does not read current | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `signWhole` `wordsMovedBefore` `wordsMoved` `warnedTimes` |
| does not read current | `current/a-menu-of-the-row-before-lies-over-the-open-row` | `currentAt` |
| does not read current | `current/a-heading-that-stays-lies-over-the-open-row` | `currentAt` |
| does not read current | `current/each-list-has-its-own-current-row` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not read current | `current/two-current-rows-in-one-group-are-both-shown` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not follow a current that comes later | `current/no-word-moves-in-a-padded-list-that-cuts-off` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `signWhole` |
| does not follow a current that comes later | `current/no-word-moves-without-padding-where-nothing-is-cut-off` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `signWhole` |
| does not follow a current that comes later | `current/current-moved-moves-no-word` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `signWhole` |
| does not follow a current that comes later | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `signWhole` `wordsMovedBefore` `wordsMoved` `warnedTimes` |
| does not follow a current that comes later | `current/each-list-has-its-own-current-row` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| does not follow a current that comes later | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| keeps the mark when current is taken away | `current/current-taken-away-moves-no-word` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| keeps the mark when current is taken away | `current/current-moved-moves-no-word` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `signWhole` |
| keeps the mark when current is taken away | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `signWhole` `wordsMoved` |
| keeps the mark when current is taken away | `current/each-list-has-its-own-current-row` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| keeps the mark when current is taken away | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/no-word-moves-in-a-padded-list-that-cuts-off` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `signWhole` |
| marks every row as current | `current/no-word-moves-without-padding-where-nothing-is-cut-off` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `signWhole` |
| marks every row as current | `current/current-taken-away-moves-no-word` | `currentAtBefore` |
| marks every row as current | `current/current-moved-moves-no-word` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `signWhole` |
| marks every row as current | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` `signWhole` `wordsMovedBefore` `wordsMoved` |
| marks every row as current | `current/a-menu-of-the-row-before-lies-over-the-open-row` | `currentAt` |
| marks every row as current | `current/a-heading-that-stays-lies-over-the-open-row` | `currentAt` |
| marks every row as current | `current/each-list-has-its-own-current-row` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks every row as current | `current/two-current-rows-in-one-group-are-both-shown` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks the row instead of the title's link | `current/no-word-moves-in-a-padded-list-that-cuts-off` | `currentAt` |
| marks the row instead of the title's link | `current/no-word-moves-without-padding-where-nothing-is-cut-off` | `currentAt` |
| marks the row instead of the title's link | `current/current-taken-away-moves-no-word` | `currentAtBefore` |
| marks the row instead of the title's link | `current/current-moved-moves-no-word` | `currentAtBefore` `currentAt` |
| marks the row instead of the title's link | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `currentAtBefore` `currentAt` |
| marks the row instead of the title's link | `current/a-menu-of-the-row-before-lies-over-the-open-row` | `currentAt` |
| marks the row instead of the title's link | `current/a-heading-that-stays-lies-over-the-open-row` | `currentAt` |
| marks the row instead of the title's link | `current/each-list-has-its-own-current-row` | `currentAtBefore` `currentAt` |
| marks the row instead of the title's link | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `currentAtBefore` `currentAt` |
| marks the row instead of the title's link | `current/two-current-rows-in-one-group-are-both-shown` | `currentAt` |
| marks the row beside the title's link | `current/no-word-moves-in-a-padded-list-that-cuts-off` | `currentAt` `currentValues` |
| marks the row beside the title's link | `current/no-word-moves-without-padding-where-nothing-is-cut-off` | `currentAt` `currentValues` |
| marks the row beside the title's link | `current/current-taken-away-moves-no-word` | `currentAtBefore` |
| marks the row beside the title's link | `current/current-moved-moves-no-word` | `currentAtBefore` `currentAt` `currentValues` |
| marks the row beside the title's link | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `currentAtBefore` `currentAt` `currentValues` |
| marks the row beside the title's link | `current/a-menu-of-the-row-before-lies-over-the-open-row` | `currentAt` |
| marks the row beside the title's link | `current/a-heading-that-stays-lies-over-the-open-row` | `currentAt` |
| marks the row beside the title's link | `current/each-list-has-its-own-current-row` | `currentAtBefore` `currentAt` `currentValues` |
| marks the row beside the title's link | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `currentAtBefore` `currentAt` `currentValues` |
| marks the row beside the title's link | `current/two-current-rows-in-one-group-are-both-shown` | `currentAt` `currentValues` |
| calls the current row the current page | `current/no-word-moves-in-a-padded-list-that-cuts-off` | `currentValues` |
| calls the current row the current page | `current/no-word-moves-without-padding-where-nothing-is-cut-off` | `currentValues` |
| calls the current row the current page | `current/current-moved-moves-no-word` | `currentValues` |
| calls the current row the current page | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `currentValues` |
| calls the current row the current page | `current/each-list-has-its-own-current-row` | `currentValues` |
| calls the current row the current page | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `currentValues` |
| calls the current row the current page | `current/two-current-rows-in-one-group-are-both-shown` | `currentValues` |
| marks the current row by colour alone | `current/no-word-moves-in-a-padded-list-that-cuts-off` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/no-word-moves-without-padding-where-nothing-is-cut-off` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/current-moved-moves-no-word` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/each-list-has-its-own-current-row` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `looksCurrentUncoloured` |
| marks the current row by colour alone | `current/two-current-rows-in-one-group-are-both-shown` | `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/no-word-moves-in-a-padded-list-that-cuts-off` | `looksCurrent` `looksCurrentUncoloured` `signWhole` |
| gives the current row no sign that is seen | `current/no-word-moves-without-padding-where-nothing-is-cut-off` | `looksCurrent` `looksCurrentUncoloured` `signWhole` |
| gives the current row no sign that is seen | `current/current-moved-moves-no-word` | `looksCurrent` `looksCurrentUncoloured` `signWhole` |
| gives the current row no sign that is seen | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `looksCurrent` `looksCurrentUncoloured` `signWhole` |
| gives the current row no sign that is seen | `current/each-list-has-its-own-current-row` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `looksCurrent` `looksCurrentUncoloured` |
| gives the current row no sign that is seen | `current/two-current-rows-in-one-group-are-both-shown` | `looksCurrent` `looksCurrentUncoloured` |
| tells of every current row | `current/no-word-moves-in-a-padded-list-that-cuts-off` | `warnedTimes` |
| tells of every current row | `current/no-word-moves-without-padding-where-nothing-is-cut-off` | `warnedTimes` |
| tells of every current row | `current/current-taken-away-moves-no-word` | `warnedTimes` |
| tells of every current row | `current/current-moved-moves-no-word` | `warnedTimes` |
| tells of every current row | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `warnedTimes` |
| tells of every current row | `current/each-list-has-its-own-current-row` | `warned` |
| tells of every current row | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `warned` |
| tells of two rows while the current one moves | `current/current-moved-moves-no-word` | `warnedTimes` |
| tells of two rows while the current one moves | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `warnedTimes` |
| tells of two rows while the current one moves | `current/each-list-has-its-own-current-row` | `warned` |
| marks the first row while none is current | `current/no-word-moves-in-a-padded-list-that-cuts-off` | `currentAtBefore` |
| marks the first row while none is current | `current/no-word-moves-without-padding-where-nothing-is-cut-off` | `currentAtBefore` |
| marks the first row while none is current | `current/current-taken-away-moves-no-word` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| marks the first row while none is current | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `wordsMovedBefore` `wordsMoved` |
| marks the first row while none is current | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `currentAtBefore` |
| puts the end under the note on a narrow screen | `state-and-end-stay-on-the-title-line` | `endOnTitleLine` |
| puts the end under the note at every width | `state-and-end-stay-on-the-title-line` | `endOnTitleLine` |
| keeps the end beside the title and cuts it where it does not fit | `an-end-that-does-not-fit-beside-the-state-goes-below` | `endOnTitleLine` `endShownWhole` |
| keeps the end beside the title and cuts it where it does not fit | `an-end-that-does-not-fit-beside-the-pages-state-goes-below` | `endOnTitleLine` `endShownWhole` |
| keeps the end beside the title and lets the row scroll sideways where it does not fit | `an-end-that-does-not-fit-beside-the-state-goes-below` | `endOnTitleLine` `sideScroll` |
| keeps the end beside the title and lets the row scroll sideways where it does not fit | `an-end-that-does-not-fit-beside-the-pages-state-goes-below` | `endOnTitleLine` `sideScroll` |
| reads the end before the note | `state-and-end-stay-on-the-title-line` | `textInOrder` |
| reads the end before the note | `an-end-that-does-not-fit-beside-the-state-goes-below` | `textInOrder` |
| reads the end before the note | `an-end-that-does-not-fit-beside-the-pages-state-goes-below` | `textInOrder` |
| puts the end under the note whenever there is a state | `state-and-end-stay-on-the-title-line` | `endOnTitleLine` |
| draws the state word under the title instead of on its line | `state-and-end-stay-on-the-title-line` | `stateBetween` |
| measures the title's line without the state | `an-end-that-does-not-fit-beside-the-state-goes-below` | `endOnTitleLine` `sideScroll` |
| measures the title's line without the state | `an-end-that-does-not-fit-beside-the-pages-state-goes-below` | `endOnTitleLine` `sideScroll` |
| measures the title's line without the page's state element | `an-end-that-does-not-fit-beside-the-pages-state-goes-below` | `endOnTitleLine` `sideScroll` |
| cuts the state word to keep the end beside the title | `an-end-that-does-not-fit-beside-the-state-goes-below` | `endOnTitleLine` `titleStateShownWhole` |
| cuts the state word to keep the end beside the title | `an-end-that-does-not-fit-beside-the-pages-state-goes-below` | `endOnTitleLine` `titleStateShownWhole` |
| cuts the end short wherever there is a state | `state-and-end-stay-on-the-title-line` | `endShownWhole` |
| cuts the end short wherever there is a state | `an-end-that-does-not-fit-beside-the-state-goes-below` | `endShownWhole` |
| cuts the end short wherever there is a state | `an-end-that-does-not-fit-beside-the-pages-state-goes-below` | `endShownWhole` |
| cuts the state word short wherever there is an end | `state-and-end-stay-on-the-title-line` | `titleStateShownWhole` |
| cuts the state word short wherever there is an end | `an-end-that-does-not-fit-beside-the-state-goes-below` | `titleStateShownWhole` |
| cuts the state word short wherever there is an end | `an-end-that-does-not-fit-beside-the-pages-state-goes-below` | `titleStateShownWhole` |
| lets the row scroll sideways wherever there is a state | `state-and-end-stay-on-the-title-line` | `sideScroll` |
| lets the row scroll sideways wherever there is a state | `an-end-that-does-not-fit-beside-the-state-goes-below` | `sideScroll` |
| lets the row scroll sideways wherever there is a state | `an-end-that-does-not-fit-beside-the-pages-state-goes-below` | `sideScroll` |
| leaves out the state to keep the end beside the title | `an-end-that-does-not-fit-beside-the-state-goes-below` | `endOnTitleLine` `textInOrder` |
| leaves out the state to keep the end beside the title | `an-end-that-does-not-fit-beside-the-pages-state-goes-below` | `endOnTitleLine` `textInOrder` `elementsShown` |
| moves the open row's words to make room for the edge | `current/no-word-moves-in-a-padded-list-that-cuts-off` | `wordsMoved` |
| moves the open row's words to make room for the edge | `current/no-word-moves-without-padding-where-nothing-is-cut-off` | `wordsMoved` |
| moves the open row's words to make room for the edge | `current/current-taken-away-moves-no-word` | `wordsMoved` |
| moves the open row's words to make room for the edge | `current/current-moved-moves-no-word` | `wordsMoved` |
| moves the open row's words to make room for the edge | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `warnedTimes` |
| moves the words of every row once one is open | `current/no-word-moves-in-a-padded-list-that-cuts-off` | `wordsMoved` |
| moves the words of every row once one is open | `current/no-word-moves-without-padding-where-nothing-is-cut-off` | `wordsMoved` |
| moves the words of every row once one is open | `current/current-taken-away-moves-no-word` | `wordsMoved` |
| moves the words of every row once one is open | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `wordsMovedBefore` `wordsMoved` `warnedTimes` |
| lets a cutting list cut off part of the edge | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `signWhole` `wordsMovedBefore` `wordsMoved` `warnedTimes` |
| draws the edge beside a row although it has padding | `current/no-word-moves-in-a-padded-list-that-cuts-off` | `signWhole` |
| draws the edge beside a row although it has padding | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `signWhole` `wordsMovedBefore` `wordsMoved` `warnedTimes` |
| makes words give way wherever a row has no padding | `current/no-word-moves-without-padding-where-nothing-is-cut-off` | `wordsMoved` `warnedTimes` |
| makes words give way wherever a row has no padding | `current/current-taken-away-moves-no-word` | `wordsMoved` `warnedTimes` |
| makes words give way wherever the list cuts off | `current/current-given-later` | `warned` |
| makes words give way wherever the list cuts off | `current/current-moved-to-another-row` | `warned` |
| makes words give way wherever the list cuts off | `current/no-word-moves-in-a-padded-list-that-cuts-off` | `wordsMoved` `warnedTimes` |
| tells of words that give way each time another row is opened | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `warnedTimes` |
| moves the words of the open row and tells nobody | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `warnedTimes` |
| leaves the words moved once the row is no longer open | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` | `wordsMoved` |
| lifts the open row above what the page lays over it | `current/a-menu-of-the-row-before-lies-over-the-open-row` | `overSeenWhole` `overTakesPress` |
| lifts the open row above what the page lays over it | `current/a-heading-that-stays-lies-over-the-open-row` | `overSeenWhole` `overTakesPress` |
| lets the open row's press area reach over what the page lays over it | `current/a-menu-of-the-row-before-lies-over-the-open-row` | `overTakesPress` |
| lets the open row's press area reach over what the page lays over it | `current/a-heading-that-stays-lies-over-the-open-row` | `overTakesPress` |
| draws the open row's edge over what the page lays over it | `current/a-menu-of-the-row-before-lies-over-the-open-row` | `overSeenWhole` |
| draws the open row's edge over what the page lays over it | `current/a-heading-that-stays-lies-over-the-open-row` | `overSeenWhole` |
| shows an element with a link where the link is refused | `an-element-that-gets-a-link-later-is-kept-out` | `elementsShown` `followed` `warned` |
| drops the words of an element whose link is refused | `an-element-that-gets-a-link-later-is-kept-out` | `text` |
| does not say that the link beside an element is refused | `an-element-that-gets-a-link-later-is-kept-out` | `saysRefused` |
| does not warn about an element whose link is refused | `an-element-that-gets-a-link-later-is-kept-out` | `warned` |
| looks for a link only at the element itself | `an-element-that-gets-a-link-later-is-kept-out` | `elementsShown` `followed` `warned` |
| does not look again into an element that was changed | `an-element-that-gets-a-link-later-is-kept-out` | `elementsShown` `followed` `warned` |
| keeps an element without a link out where the link is refused | `an-element-that-gets-a-link-later-is-kept-out` | `readings` |
| shows a hidden title | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `noText` `notTold` `nowhere` `saysHidden` |
| shows a hidden title | `list/a-group-heading-set-while-hidden-stays-unsaid` | `noText` `notTold` `nowhere` `saysHidden` |
| shows a hidden title | `current/a-current-row-with-a-hidden-title` | `saysHidden` |
| shows a hidden title | `only-a-hidden-title-takes-the-row-tone` | `nowhere` |
| shows a hidden title | `a-tone-of-state-words-stays-beside-a-hidden-title` | `nowhere` |
| keeps the tone of a row with a hidden title | `only-a-hidden-title-takes-the-row-tone` | `tonesMarked` `toneSaid` `looksToned` `nowhere` |
| keeps the tone of a row with a hidden title | `a-tone-of-state-words-stays-beside-a-hidden-title` | `tonesMarked` `looksToned` `nowhere` |
| says the tone of a hidden title to assistive technology | `only-a-hidden-title-takes-the-row-tone` | `toneSaid` `nowhere` |
| says the tone of a hidden title to assistive technology | `a-tone-of-state-words-stays-beside-a-hidden-title` | `nowhere` |
| draws the shape of the tone of a row with a hidden title | `only-a-hidden-title-takes-the-row-tone` | `looksToned` |
| draws the shape of the tone of a row with a hidden title | `a-tone-of-state-words-stays-beside-a-hidden-title` | `looksToned` |
| keeps the tone of a hidden title in a tooltip | `only-a-hidden-title-takes-the-row-tone` | `nowhere` |
| keeps the tone of a hidden title in a tooltip | `a-tone-of-state-words-stays-beside-a-hidden-title` | `nowhere` |
| drops the tone of a row with a missing title | `only-a-hidden-title-takes-the-row-tone` | `tonesMarked` `toneSaid` `looksToned` |
| drops the tone of state words beside a hidden title | `a-tone-of-state-words-stays-beside-a-hidden-title` | `tonesMarked` `looksToned` |
| drops the tone beside the page's state element where the title is hidden | `a-tone-of-state-words-stays-beside-a-hidden-title` | `tonesMarked` `looksToned` |
| shows a hidden title | `only-words-of-a-state-element-keep-the-tone` | `nowhere` |
| shows a hidden title | `current/a-title-hidden-later-leaves-the-mark-on-the-row` | `saysHidden` `noText` `notTold` |
| shows a hidden title | `list/a-group-heading-hidden-later-goes-at-once` | `noText` `notTold` `nowhere` `saysHidden` |
| shows a hidden title | `list/a-group-heading-hidden-from-the-start-by-a-reason` | `noText` `notTold` `nowhere` `saysHidden` |
| shows a hidden title | `list/a-group-heading-hidden-from-the-start-by-hidden-true` | `noText` `notTold` `nowhere` `saysHidden` |
| keeps the tone of a row with a hidden title | `only-words-of-a-state-element-keep-the-tone` | `tonesMarked` `toneSaid` `looksToned` `nowhere` |
| says the tone of a hidden title to assistive technology | `only-words-of-a-state-element-keep-the-tone` | `toneSaid` `nowhere` |
| draws the shape of the tone of a row with a hidden title | `only-words-of-a-state-element-keep-the-tone` | `looksToned` |
| keeps the tone of a hidden title in a tooltip | `only-words-of-a-state-element-keep-the-tone` | `nowhere` |
| drops the tone beside the page's state element where the title is hidden | `only-words-of-a-state-element-keep-the-tone` | `tonesMarked` `looksToned` |
| takes a silent state element for state words | `only-words-of-a-state-element-keep-the-tone` | `tonesMarked` `toneSaid` `looksToned` `nowhere` |
| says no tone beside a silent state element | `only-words-of-a-state-element-keep-the-tone` | `toneSaid` |
| does not take the name of a state element for state words | `only-words-of-a-state-element-keep-the-tone` | `tonesMarked` `looksToned` |
| keeps a hidden title's tone beside any words of the page | `only-a-hidden-title-takes-the-row-tone` | `tonesMarked` `toneSaid` `looksToned` `nowhere` |
| trusts the address of a resolved link object | `tile/a-link-object-with-a-script-address-is-refused` | `tabStops` `pressValue` `saysRefused` |
| trusts the address of a resolved link object | `tile/a-link-object-with-a-user-name-is-refused` | `tabStops` `pressValue` `saysRefused` |
| gives the partial count of a hidden figure | `tile/a-value-hidden-later` | `noText` `notTold` |
| draws no partial count on a tile | `tile/partial-count-and-note-stand-outside-the-link` | `textInOrder` `toldInOrder` |
| draws no partial count on a tile | `tile/a-value-hidden-later` | `textBefore` |
| copies a link or a button of the note into its place | `tile/a-link-in-the-note-is-pressed-as-itself` | `elementsKept` |
| copies a link or a button of the note into its place | `tile/a-button-in-an-element-without-a-box-gets-its-press` | `elementsKept` |
| copies a link or a button of the note into its place | `tile/the-focus-leaves-a-link-that-goes-and-not-for-the-note` | `elementsKept` |
| builds the links and buttons of the note anew when a tile draws again | `tile/the-focus-leaves-a-link-that-goes-and-not-for-the-note` | `elementsKept` |
| keeps a refused address in a tooltip | `an-address-with-a-user-name-is-no-link` | `nowhere` |
| keeps a refused address in a tooltip | `an-address-with-a-password-alone-is-no-link` | `nowhere` |
| keeps a refused address in a tooltip | `user-name-link-object-is-no-link` | `nowhere` |
| keeps a refused address in a tooltip | `password-only-link-object-is-no-link` | `nowhere` |
| sorts the records it is given | `list/every-record-in-order` | `recordsShown` `recordsTold` |
| sorts the records it is given | `list/tiles-every-record-in-order` | `recordsShown` `recordsTold` |
| sorts the records it is given | `list/a-group-cut-by-a-limit` | `recordsShown` `recordsTold` |
| sorts the records it is given | `list/a-group-with-every-record` | `recordsShown` `recordsTold` |
| sorts the records it is given | `list/texts-and-how-many-more` | `recordsShown` `recordsTold` |
| sorts the records it is given | `list/a-text-that-cannot-be-shown` | `recordsShown` |
| sorts the records it is given | `list/a-number-not-listed-that-cannot-be-read` | `recordsShown` |
| sorts the records it is given | `list/a-group-drawn-anew-keeps-the-focus-on-its-row` | `recordsShown` |
| sorts the records it is given | `list/a-group-heading-hidden-later-goes-at-once` | `recordsShown` |
| sorts the records it is given | `list/a-group-heading-hidden-from-the-start-by-a-reason` | `recordsShown` |
| sorts the records it is given | `list/a-group-heading-hidden-from-the-start-by-hidden-true` | `recordsShown` |
| sorts the records it is given | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `recordsShown` |
| shows two records that are alike once | `list/every-record-in-order` | `recordsShown` `recordsTold` `itemNames` |
| shows two records that are alike once | `list/tiles-every-record-in-order` | `recordsShown` `recordsTold` `itemNames` |
| shows two records that are alike once | `list/texts-and-how-many-more` | `recordsShown` `recordsTold` |
| leaves out a record that has a tone | `list/every-record-in-order` | `recordsShown` `recordsTold` `itemNames` |
| leaves out a record that has a tone | `list/tiles-every-record-in-order` | `recordsShown` `recordsTold` `itemNames` |
| leaves out a record that lacks a value or a name | `list/every-record-in-order` | `recordsShown` `recordsTold` `itemNames` |
| leaves out a record that lacks a value or a name | `list/tiles-every-record-in-order` | `recordsShown` `recordsTold` `itemNames` |
| leaves out a record that lacks a value or a name | `list/a-text-that-cannot-be-shown` | `recordsShown` `unreadableItems` |
| draws the records in another order than it tells them | `list/every-record-in-order` | `recordsShown` |
| draws the records in another order than it tells them | `list/a-group-cut-by-a-limit` | `recordsShown` |
| draws the records in another order than it tells them | `list/a-group-with-every-record` | `recordsShown` |
| draws the records in another order than it tells them | `list/a-text-that-cannot-be-shown` | `recordsShown` |
| draws the records in another order than it tells them | `list/a-number-not-listed-that-cannot-be-read` | `recordsShown` |
| draws the records in another order than it tells them | `list/tiles-every-record-in-order` | `recordsShown` |
| draws the records in another order than it tells them | `list/texts-and-how-many-more` | `recordsShown` |
| draws the records in another order than it tells them | `list/a-group-drawn-anew-keeps-the-focus-on-its-row` | `recordsShown` |
| draws the records in another order than it tells them | `list/a-group-heading-hidden-later-goes-at-once` | `recordsShown` |
| draws the records in another order than it tells them | `list/a-group-heading-hidden-from-the-start-by-a-reason` | `recordsShown` |
| draws the records in another order than it tells them | `list/a-group-heading-hidden-from-the-start-by-hidden-true` | `recordsShown` |
| draws the records in another order than it tells them | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `recordsShown` |
| tells the records in another order than it draws them | `list/every-record-in-order` | `recordsTold` |
| tells the records in another order than it draws them | `list/tiles-every-record-in-order` | `recordsTold` |
| tells the records in another order than it draws them | `list/a-group-cut-by-a-limit` | `recordsTold` |
| tells the records in another order than it draws them | `list/a-group-with-every-record` | `recordsTold` |
| tells the records in another order than it draws them | `list/texts-and-how-many-more` | `recordsTold` |
| names each item of a list | `list/every-record-in-order` | `itemNames` |
| names each item of a list | `list/tiles-every-record-in-order` | `itemNames` |
| leaves a list with records without its name | `list/every-record-in-order` | `toldName` |
| leaves a list with records without its name | `list/tiles-every-record-in-order` | `toldName` |
| calls a list or tile set with records a group | `list/filled-again` | `toldAs` |
| calls a list or tile set with records a group | `list/every-record-in-order` | `toldAs` |
| calls a list or tile set with records a group | `list/tiles-every-record-in-order` | `toldAs` |
| calls a set of tiles with records a group | `list/tiles-every-record-in-order` | `toldAs` |
| says the words for nothing beside records | `list/filled-again` | `emptyTimes` `saysNothingThere` |
| says the words for nothing beside records | `list/texts-and-how-many-more` | `emptyTimes` |
| has words of its own for nothing in a record list only | `list/tiles-empty-without-words` | `saysNothingThere` |
| has words of its own for nothing in a record list only | `list/a-group-empty-without-words` | `saysNothingThere` |
| has words of its own for nothing in a record list only | `list/texts-empty-without-words` | `saysNothingThere` |
| does not say how many texts are not listed | `list/texts-and-how-many-more` | `saidAfter` |
| does not say how many texts are not listed | `list/texts-with-none-listed` | `saidAfter` |
| does not say how many texts are not listed | `list/a-number-not-listed-that-cannot-be-read` | `wordsAfter` |
| says how many are not listed only beside a listed text | `list/texts-with-none-listed` | `saidAfter` |
| calls a list of texts empty although some are not listed | `list/texts-with-none-listed` | `emptyTimes` |
| says how many are not listed although all are | `list/a-text-that-cannot-be-shown` | `wordsAfter` |
| drops a text it cannot show | `list/a-text-that-cannot-be-shown` | `recordsShown` `unreadableItems` |
| writes a text it cannot show as it comes | `list/a-text-that-cannot-be-shown` | `recordsShown` `unreadableItems` `noText` |
| says after the others that it cannot show a text | `list/a-text-that-cannot-be-shown` | `recordsShown` |
| takes a number not listed that it cannot read for none | `list/a-number-not-listed-that-cannot-be-read` | `wordsAfter` |
| writes a number not listed that it cannot read as a number | `list/a-number-not-listed-that-cannot-be-read` | `noText` |
| writes how many are not listed as one more listed text | `list/texts-and-how-many-more` | `recordsShown` |
| writes how many are not listed as one more listed text | `list/texts-with-none-listed` | `recordsShown` |
| writes how many are not listed as one more listed text | `list/a-number-not-listed-that-cannot-be-read` | `recordsShown` |
| writes no heading for a group with records | `list/a-group-cut-by-a-limit` | `headingName` `groupName` `headingLevel` |
| writes no heading for a group with records | `list/a-group-with-every-record` | `headingName` `groupName` `headingLevel` |
| writes no heading for a group with records | `list/a-group-drawn-anew-keeps-the-focus-on-its-row` | `headingName` `groupName` |
| writes no heading for a group with records | `list/a-group-heading-hidden-later-goes-at-once` | `headingNameBefore` `groupNamedAsHeading` `headingLevel` |
| writes no heading for a group with records | `list/a-group-heading-hidden-from-the-start-by-a-reason` | `headingLevel` `groupNamedAsHeading` |
| writes no heading for a group with records | `list/a-group-heading-hidden-from-the-start-by-hidden-true` | `headingLevel` `groupNamedAsHeading` |
| writes no heading for a group with records | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `headingNameBefore` `headingLevel` `groupNamedAsHeading` |
| writes no heading for a group with records | `list/a-group-heading-set-while-hidden-stays-unsaid` | `groupNamedAsHeading` |
| writes no heading for a group with records | `list/a-group-heading-set-while-hidden-is-shown-afterwards` | `headingName` `groupName` |
| writes no heading for a group with records | `list/a-group-heading-hidden-and-then-shown-again` | `headingName` `groupName` |
| writes no heading for a group with records | `list/a-group-heading-set-twice` | `headingNameBefore` `headingName` `groupName` |
| takes the count into the heading | `list/a-group-cut-by-a-limit` | `headingName` `groupName` |
| takes the count into the heading | `list/a-group-with-every-record` | `headingName` `groupName` |
| takes the count into the heading | `list/a-group-drawn-anew-keeps-the-focus-on-its-row` | `headingName` `groupName` |
| takes the count into the heading | `list/a-group-heading-hidden-later-goes-at-once` | `headingNameBefore` |
| takes the count into the heading | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `headingNameBefore` |
| takes the count into the heading | `list/a-group-heading-set-while-hidden-is-shown-afterwards` | `headingName` `groupName` |
| takes the count into the heading | `list/a-group-heading-hidden-and-then-shown-again` | `headingName` `groupName` |
| takes the count into the heading | `list/a-group-heading-set-twice` | `headingNameBefore` `headingName` `groupName` |
| writes every group heading at level three | `list/a-group-cut-by-a-limit` | `headingLevel` |
| writes every group heading at level three | `list/a-group-heading-hidden-from-the-start-by-hidden-true` | `headingLevel` |
| writes a heading at level two where no level is given | `list/a-group-with-every-record` | `headingLevel` |
| writes a heading at level two where no level is given | `list/a-group-heading-hidden-from-the-start-by-a-reason` | `headingLevel` |
| writes a heading at level two where no level is given | `list/a-group-heading-hidden-later-goes-at-once` | `headingLevel` |
| writes a heading at level two where no level is given | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `headingLevel` |
| holds the rows of a group in no list | `list/a-group-cut-by-a-limit` | `rowsToldAs` |
| holds the rows of a group in no list | `list/a-group-with-every-record` | `rowsToldAs` |
| holds the rows of a group in no list | `list/a-group-heading-hidden-from-the-start-by-a-reason` | `rowsToldAs` |
| holds the rows of a group in no list | `list/a-group-heading-hidden-from-the-start-by-hidden-true` | `rowsToldAs` |
| writes the count alone when a limit cut the group | `list/a-group-cut-by-a-limit` | `countShown` |
| writes the count alone when a limit cut the group | `list/a-group-drawn-anew-keeps-the-focus-on-its-row` | `countShown` |
| writes shown of count although nothing was cut | `list/a-group-with-every-record` | `countShown` |
| writes shown of count although nothing was cut | `list/a-group-heading-hidden-from-the-start-by-a-reason` | `countShown` |
| writes shown of count although nothing was cut | `list/a-group-heading-hidden-from-the-start-by-hidden-true` | `countShown` |
| draws no button when a limit cut records | `more/named-with-the-number-and-the-list` | `buttonCount` `nameHolds` `buttonOutsideList` `events` `eventDetails` |
| draws no button when a limit cut records | `more/named-without-a-list` | `buttonCount` `nameHolds` |
| draws a link in place of the button | `more/named-with-the-number-and-the-list` | `buttonCount` `nameHolds` `buttonOutsideList` `events` `eventDetails` |
| draws a link in place of the button | `more/named-without-a-list` | `buttonCount` `nameHolds` |
| draws a link in place of the button | `more/a-count-that-cannot-be-read` | `buttonCount` `nameHolds` `buttonOutsideList` `events` `eventDetails` |
| names the button without the number | `more/named-with-the-number-and-the-list` | `nameHolds` |
| names the button without the number | `more/named-without-a-list` | `nameHolds` |
| names the button without the list | `more/named-with-the-number-and-the-list` | `nameHolds` |
| names the button without the list | `more/a-count-that-cannot-be-read` | `nameHolds` |
| names a list that was not given | `more/named-without-a-list` | `nameLacks` |
| offers the button when nothing was cut | `more/nothing-cut` | `buttonCount` |
| drops the button when the count cannot be read | `more/a-count-that-cannot-be-read` | `buttonCount` `nameHolds` `buttonOutsideList` `events` `eventDetails` |
| takes a count it cannot read for none | `more/a-count-that-cannot-be-read` | `nameLacks` |
| writes a count it cannot read as a number | `more/a-count-that-cannot-be-read` | `nameLacks` |
| puts the button into the list it belongs to | `more/named-with-the-number-and-the-list` | `buttonOutsideList` |
| puts the button into the list it belongs to | `more/a-count-that-cannot-be-read` | `buttonOutsideList` |
| sends an event that stays inside its shadow root | `more/named-with-the-number-and-the-list` | `events` `eventDetails` |
| sends an event that stays inside its shadow root | `more/a-count-that-cannot-be-read` | `events` `eventDetails` |
| sends a detail with the event | `more/named-with-the-number-and-the-list` | `eventDetails` |
| sends a detail with the event | `more/a-count-that-cannot-be-read` | `eventDetails` |
| sends the event twice for one press | `more/named-with-the-number-and-the-list` | `events` `eventDetails` |
| sends the event twice for one press | `more/a-count-that-cannot-be-read` | `events` `eventDetails` |
| sends an event of another name | `more/named-with-the-number-and-the-list` | `events` |
| sends an event of another name | `more/a-count-that-cannot-be-read` | `events` |
| marks the tone beside a state element by colour alone | `a-tone-beside-a-state-element-is-seen-without-colour` | `looksTonedUncoloured` |
| draws no tone beside a state element | `a-tone-of-state-words-stays-beside-a-hidden-title` | `looksToned` |
| draws no tone beside a state element | `only-words-of-a-state-element-keep-the-tone` | `looksToned` |
| draws no tone beside a state element | `a-tone-beside-a-state-element-is-seen-without-colour` | `looksToned` `looksTonedUncoloured` |
| names the action of a row without a title after nothing | `a-row-without-a-title-names-its-action-by-what-it-says` | `actionNamedAsShown` |
| keeps the user name or password of a refused address in a tooltip | `an-address-with-a-user-name-is-no-link` | `nowhere` |
| keeps the user name or password of a refused address in a tooltip | `an-address-with-a-password-alone-is-no-link` | `nowhere` |
| keeps the user name or password of a refused address in a tooltip | `user-name-link-object-is-no-link` | `nowhere` |
| keeps the user name or password of a refused address in a tooltip | `password-only-link-object-is-no-link` | `nowhere` |
| leaves a group without a name | `list/a-group-cut-by-a-limit` | `groupName` |
| leaves a group without a name | `list/a-group-with-every-record` | `groupName` |
| leaves a group without a name | `list/a-group-drawn-anew-keeps-the-focus-on-its-row` | `groupName` |
| leaves a group without a name | `list/a-group-heading-hidden-from-the-start-by-a-reason` | `groupNamedAsHeading` |
| leaves a group without a name | `list/a-group-heading-hidden-from-the-start-by-hidden-true` | `groupNamedAsHeading` |
| leaves a group without a name | `list/a-group-heading-hidden-later-goes-at-once` | `groupNamedAsHeading` |
| leaves a group without a name | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `groupNamedAsHeading` |
| leaves a group without a name | `list/a-group-heading-set-while-hidden-stays-unsaid` | `groupNamedAsHeading` |
| leaves a group without a name | `list/a-group-heading-set-while-hidden-is-shown-afterwards` | `groupName` |
| leaves a group without a name | `list/a-group-heading-hidden-and-then-shown-again` | `groupName` |
| leaves a group without a name | `list/a-group-heading-set-twice` | `groupName` |
| draws and tells the records last first | `list/every-record-in-order` | `recordsShown` `recordsTold` |
| draws and tells the records last first | `list/tiles-every-record-in-order` | `recordsShown` `recordsTold` |
| draws and tells the records last first | `list/a-group-cut-by-a-limit` | `recordsShown` `recordsTold` |
| draws and tells the records last first | `list/a-group-with-every-record` | `recordsShown` `recordsTold` |
| draws and tells the records last first | `list/texts-and-how-many-more` | `recordsShown` `recordsTold` |
| draws and tells the records last first | `list/a-text-that-cannot-be-shown` | `recordsShown` |
| draws and tells the records last first | `list/a-number-not-listed-that-cannot-be-read` | `recordsShown` |
| draws and tells the records last first | `list/a-group-drawn-anew-keeps-the-focus-on-its-row` | `recordsShown` |
| draws and tells the records last first | `list/a-group-heading-hidden-later-goes-at-once` | `recordsShown` |
| draws and tells the records last first | `list/a-group-heading-hidden-from-the-start-by-a-reason` | `recordsShown` |
| draws and tells the records last first | `list/a-group-heading-hidden-from-the-start-by-hidden-true` | `recordsShown` |
| draws and tells the records last first | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `recordsShown` |
| takes the button away once it is pressed | `more/named-with-the-number-and-the-list` | `buttonCount` `buttonOutsideList` |
| takes the button away once it is pressed | `more/a-count-that-cannot-be-read` | `buttonCount` `buttonOutsideList` |
| moves the button into the list once it is pressed | `more/named-with-the-number-and-the-list` | `buttonOutsideList` |
| moves the button into the list once it is pressed | `more/a-count-that-cannot-be-read` | `buttonOutsideList` |
| shows the long name instead of the word | `figure/a-row-with-all-of-them` | `reads` |
| shows the long name instead of the word | `figure/a-forecast-on-a-row-without-an-end` | `reads` |
| puts the action before the title | `figure/a-row-with-all-of-them` | `reads` |
| puts the action before the title | `figure/a-forecast-on-a-row-without-an-end` | `reads` |
| keeps one line on a narrow screen | `figure/from-right-to-left` | `sideScroll` |
| keeps one line on a narrow screen | `figure/at-320-pixels` | `sideScroll` |
| puts the action before the state word | `figure/a-row-with-all-of-them` | `reads` |
| puts the action before the state word | `figure/a-forecast-on-a-row-without-an-end` | `reads` |
| keeps its first drawing when something is set later | `figure/a-bound-set-later-changed-and-taken-away` | `readings` |
| keeps its first drawing when something is set later | `figure/a-basis-set-later-changed-and-taken-away` | `readings` |
| keeps its first drawing when something is set later | `figure/a-span-set-later-changed-and-taken-away` | `readings` |
| keeps its first drawing when something is set later | `figure/a-moment-set-later-changed-and-taken-away` | `readings` |
| keeps its first drawing when something is set later | `figure/full-set-later-changed-and-taken-away` | `readings` |
| keeps its first drawing when something is set later | `figure/a-forecast-set-later-changed-and-taken-away` | `readings` |
| keeps its first drawing when something is set later | `figure/a-value-hidden-later-takes-them-away` | `reads` `sameAsWithout` `noText` `nowhere` |
| keeps its first drawing when something is set later | `a-link-given-another-place-moves-without-a-field` | `tabStops` `elementsKept` |
| keeps its first drawing when something is set later | `list/a-group-heading-set-twice` | `headingNameBefore` `headingName` `groupName` |
| takes away what is refused or hidden only with the redraw | `figure/a-value-hidden-later-takes-them-away` | `sameAsWithout` `noText` `nowhere` |
| makes no link in a tile | `figure/all-together-with-a-link` | `nameParts` `afterLink` |
| makes no link in a tile | `figure/a-bound-alone-in-the-name` | `nameParts` `afterLink` |
| makes no link in a tile | `figure/a-basis-alone-in-the-name` | `nameParts` `afterLink` |
| makes no link in a tile | `figure/a-span-alone-stands-outside-the-link` | `nameParts` `afterLink` |
| makes no link in a tile | `figure/an-age-alone-stands-outside-the-link` | `nameParts` `afterLink` |
| makes no link in a tile | `figure/a-forecast-that-opens` | `nameParts` `afterLink` |
| names the link of a tile by its value alone | `figure/all-together-with-a-link` | `nameParts` |
| names the link of a tile by its value alone | `figure/a-bound-alone-in-the-name` | `nameParts` |
| names the link of a tile by its value alone | `figure/a-basis-alone-in-the-name` | `nameParts` |
| names the link of a tile by its value alone | `figure/a-span-alone-stands-outside-the-link` | `nameParts` |
| names the link of a tile by its value alone | `figure/an-age-alone-stands-outside-the-link` | `nameParts` |
| names the link of a tile by its value alone | `figure/a-forecast-that-opens` | `nameParts` |
| names the link of a tile by its label alone | `figure/all-together-with-a-link` | `nameParts` |
| names the link of a tile by its label alone | `figure/a-bound-alone-in-the-name` | `nameParts` |
| names the link of a tile by its label alone | `figure/a-basis-alone-in-the-name` | `nameParts` |
| names the link of a tile by its label alone | `figure/a-span-alone-stands-outside-the-link` | `nameParts` |
| names the link of a tile by its label alone | `figure/an-age-alone-stands-outside-the-link` | `nameParts` |
| names the link of a tile by its label alone | `figure/a-forecast-that-opens` | `nameParts` |
| takes the partial count and the note into the name of the link | `figure/all-together-with-a-link` | `nameParts` `afterLink` |
| leaves the tone word out of the name of the link | `figure/all-together-with-a-link` | `nameParts` |
| puts the tone word before the label | `figure/all-together-with-a-link` | `nameParts` |
| does not say that a tile lacks something | `figure/a-forecast-set-later-changed-and-taken-away` | `readings` `reads` |
| does not say that a tile lacks something | `figure/a-missing-value-keeps-span-and-age` | `reads` |
| does not say that a tile lacks something | `figure/an-empty-value-has-no-bound-and-no-basis` | `reads` |
| puts the link around the whole tile | `figure/all-together-with-a-link` | `nameParts` `afterLink` |
| shows the partial count after the note | `figure/all-together-without-a-link` | `reads` `tells` |
| shows the partial count after the note | `figure/all-together-with-a-link` | `reads` `afterLink` |
| shows the partial count after the note | `figure/a-missing-value-keeps-span-and-age` | `reads` |
| shows the partial count after the note | `figure/a-forecast-with-its-other-settings` | `reads` |
| shows the partial count after the note | `figure/a-page-in-de` | `reads` |
| shows the partial count after the note | `figure/a-page-in-ja` | `reads` |
| shows the partial count after the note | `figure/from-right-to-left` | `reads` |
| shows the partial count after the note | `figure/at-320-pixels` | `reads` |
| takes the value away where a tile does not open | `figure/a-forecast-set-later-changed-and-taken-away` | `readings` `reads` |
| takes the value away where a tile does not open | `figure/a-hidden-value-says-none-of-them` | `reads` |
| takes the value away where a tile does not open | `figure/a-value-hidden-later-takes-them-away` | `reads` |
| takes the value away where a tile does not open | `figure/a-hidden-forecast-says-nothing-of-itself` | `reads` |
| takes the value away where a tile does not open | `figure/a-missing-value-keeps-span-and-age` | `reads` |
| takes the value away where a tile does not open | `figure/an-empty-value-has-no-bound-and-no-basis` | `reads` |
| shows a hidden value | `figure/a-hidden-value-says-none-of-them` | `reads` `nowhere` |
| shows a hidden value | `figure/a-value-hidden-later-takes-them-away` | `reads` `noText` `nowhere` |
| shows a hidden value | `figure/a-hidden-forecast-says-nothing-of-itself` | `reads` `sameAsWithout` |
| leaves the place of a hidden value blank | `figure/a-hidden-value-says-none-of-them` | `reads` |
| leaves the place of a hidden value blank | `figure/a-value-hidden-later-takes-them-away` | `reads` |
| leaves the place of a hidden value blank | `figure/a-hidden-forecast-says-nothing-of-itself` | `reads` |
| gives the partial count of a hidden figure | `figure/a-hidden-value-says-none-of-them` | `reads` |
| draws no partial count on a tile | `figure/all-together-without-a-link` | `reads` `tells` |
| draws no partial count on a tile | `figure/all-together-with-a-link` | `reads` `afterLink` |
| draws no partial count on a tile | `figure/a-missing-value-keeps-span-and-age` | `reads` |
| draws no partial count on a tile | `figure/a-forecast-with-its-other-settings` | `reads` |
| draws no partial count on a tile | `figure/a-page-in-de` | `reads` |
| draws no partial count on a tile | `figure/a-page-in-ja` | `reads` |
| draws no partial count on a tile | `figure/from-right-to-left` | `reads` |
| draws no partial count on a tile | `figure/at-320-pixels` | `reads` |
| reads the end before the note | `figure/a-row-with-all-of-them` | `reads` |
| takes no bound | `figure/bound-at-least` | `reads` `tells` |
| takes no bound | `figure/bound-at-most` | `reads` |
| takes no bound | `figure/a-bound-that-is-unknown` | `reads` |
| takes no bound | `figure/all-together-without-a-link` | `reads` `tells` |
| takes no bound | `figure/all-together-with-a-link` | `reads` `nameParts` |
| takes no bound | `figure/a-bound-alone-in-the-name` | `nameParts` |
| takes no bound | `figure/a-bound-set-later-changed-and-taken-away` | `readings` |
| takes no bound | `figure/a-row-with-all-of-them` | `reads` |
| takes no bound | `figure/a-row-with-a-bound-alone` | `reads` |
| takes no bound | `figure/a-row-whose-end-is-below-zero-and-has-a-part` | `reads` |
| takes no bound | `figure/a-value-hidden-later-takes-them-away` | `readings` |
| takes no bound | `figure/a-forecast-with-its-other-settings` | `reads` |
| takes no bound | `figure/a-rows-settings-set-later-changed-and-taken-away` | `readings` |
| takes no bound | `figure/a-page-in-de` | `reads` |
| takes no bound | `figure/a-page-in-ja` | `reads` |
| takes no bound | `figure/from-right-to-left` | `reads` |
| takes no bound | `figure/at-320-pixels` | `reads` |
| says at least for at most | `figure/bound-at-most` | `reads` |
| says at least for at most | `figure/a-bound-set-later-changed-and-taken-away` | `readings` |
| says at least for at most | `figure/a-row-with-a-bound-alone` | `reads` |
| says at least for at most | `figure/a-row-whose-end-is-below-zero-and-has-a-part` | `reads` |
| says at least for at most | `figure/a-rows-settings-set-later-changed-and-taken-away` | `readings` |
| says the bound after the number | `figure/bound-at-least` | `reads` `tells` |
| says the bound after the number | `figure/bound-at-most` | `reads` |
| says the bound after the number | `figure/a-bound-that-is-unknown` | `reads` |
| says the bound after the number | `figure/all-together-without-a-link` | `reads` `tells` |
| says the bound after the number | `figure/all-together-with-a-link` | `reads` |
| says the bound after the number | `figure/a-bound-set-later-changed-and-taken-away` | `readings` |
| says the bound after the number | `figure/a-row-with-all-of-them` | `reads` |
| says the bound after the number | `figure/a-row-with-a-bound-alone` | `reads` |
| says the bound after the number | `figure/a-row-whose-end-is-below-zero-and-has-a-part` | `reads` |
| says the bound after the number | `figure/a-value-hidden-later-takes-them-away` | `readings` |
| says the bound after the number | `figure/a-forecast-with-its-other-settings` | `reads` |
| says the bound after the number | `figure/a-rows-settings-set-later-changed-and-taken-away` | `readings` |
| says the bound after the number | `figure/a-page-in-de` | `reads` |
| says the bound after the number | `figure/a-page-in-ja` | `reads` |
| says the bound after the number | `figure/from-right-to-left` | `reads` |
| says the bound after the number | `figure/at-320-pixels` | `reads` |
| says the bound to the eye only | `figure/bound-at-least` | `tells` |
| says the bound to the eye only | `figure/all-together-without-a-link` | `tells` |
| leaves the bound out of the name of the link | `figure/all-together-with-a-link` | `nameParts` |
| leaves the bound out of the name of the link | `figure/a-bound-alone-in-the-name` | `nameParts` |
| takes no basis | `figure/basis-estimated` | `reads` `tells` |
| takes no basis | `figure/basis-assumed` | `reads` `tells` |
| takes no basis | `figure/basis-median` | `reads` `tells` |
| takes no basis | `figure/basis-mean` | `reads` `tells` |
| takes no basis | `figure/a-basis-that-is-unknown` | `reads` |
| takes no basis | `figure/full-without-as-of-adds-nothing` | `reads` |
| takes no basis | `figure/all-together-without-a-link` | `reads` `tells` |
| takes no basis | `figure/all-together-with-a-link` | `reads` `nameParts` |
| takes no basis | `figure/a-basis-alone-in-the-name` | `nameParts` |
| takes no basis | `figure/a-basis-set-later-changed-and-taken-away` | `readings` |
| takes no basis | `figure/a-row-with-all-of-them` | `reads` |
| takes no basis | `figure/a-row-with-a-basis-beside-a-link` | `reads` |
| takes no basis | `figure/a-value-hidden-later-takes-them-away` | `readings` |
| takes no basis | `figure/a-forecast-with-its-other-settings` | `reads` |
| takes no basis | `figure/a-rows-settings-set-later-changed-and-taken-away` | `readings` |
| takes no basis | `figure/a-page-in-de` | `reads` |
| takes no basis | `figure/a-page-in-ja` | `reads` |
| takes no basis | `figure/from-right-to-left` | `reads` |
| takes no basis | `figure/at-320-pixels` | `reads` |
| says every kind of figure is estimated | `figure/basis-assumed` | `reads` `tells` |
| says every kind of figure is estimated | `figure/basis-median` | `reads` `tells` |
| says every kind of figure is estimated | `figure/basis-mean` | `reads` `tells` |
| says every kind of figure is estimated | `figure/a-basis-set-later-changed-and-taken-away` | `readings` |
| says every kind of figure is estimated | `figure/a-row-with-a-basis-beside-a-link` | `reads` |
| puts the basis before the number | `figure/basis-estimated` | `reads` `tells` |
| puts the basis before the number | `figure/basis-assumed` | `reads` `tells` |
| puts the basis before the number | `figure/basis-median` | `reads` `tells` |
| puts the basis before the number | `figure/basis-mean` | `reads` `tells` |
| puts the basis before the number | `figure/a-basis-that-is-unknown` | `reads` |
| puts the basis before the number | `figure/full-without-as-of-adds-nothing` | `reads` |
| puts the basis before the number | `figure/all-together-without-a-link` | `reads` `tells` |
| puts the basis before the number | `figure/all-together-with-a-link` | `reads` |
| puts the basis before the number | `figure/a-basis-set-later-changed-and-taken-away` | `readings` |
| puts the basis before the number | `figure/a-row-with-all-of-them` | `reads` |
| puts the basis before the number | `figure/a-row-with-a-basis-beside-a-link` | `reads` |
| puts the basis before the number | `figure/a-value-hidden-later-takes-them-away` | `readings` |
| puts the basis before the number | `figure/a-forecast-with-its-other-settings` | `reads` |
| puts the basis before the number | `figure/a-rows-settings-set-later-changed-and-taken-away` | `readings` |
| puts the basis before the number | `figure/a-page-in-de` | `reads` |
| puts the basis before the number | `figure/a-page-in-ja` | `reads` |
| puts the basis before the number | `figure/from-right-to-left` | `reads` |
| puts the basis before the number | `figure/at-320-pixels` | `reads` |
| says the basis to the eye only | `figure/basis-estimated` | `tells` |
| says the basis to the eye only | `figure/basis-assumed` | `tells` |
| says the basis to the eye only | `figure/basis-median` | `tells` |
| says the basis to the eye only | `figure/basis-mean` | `tells` |
| says the basis to the eye only | `figure/all-together-without-a-link` | `tells` |
| leaves the basis out of the name of the link | `figure/all-together-with-a-link` | `nameParts` |
| leaves the basis out of the name of the link | `figure/a-basis-alone-in-the-name` | `nameParts` |
| puts the tone word before the basis | `figure/all-together-with-a-link` | `nameParts` |
| takes the span into the name of the link | `figure/all-together-with-a-link` | `nameParts` `afterLink` |
| takes the span into the name of the link | `figure/a-span-alone-stands-outside-the-link` | `nameParts` `afterLink` |
| takes the age into the name of the link | `figure/all-together-with-a-link` | `nameParts` `afterLink` |
| takes the age into the name of the link | `figure/an-age-alone-stands-outside-the-link` | `nameParts` `afterLink` |
| takes all that it adds into the name of the link | `figure/all-together-with-a-link` | `nameParts` `afterLink` |
| takes all that it adds into the name of the link | `figure/a-span-alone-stands-outside-the-link` | `nameParts` `afterLink` |
| takes all that it adds into the name of the link | `figure/an-age-alone-stands-outside-the-link` | `nameParts` `afterLink` |
| takes all that it adds into the name of the link | `figure/a-forecast-that-opens` | `nameParts` `afterLink` |
| takes no span | `figure/over-one-hour` | `reads` |
| takes no span | `figure/over-hours` | `reads` |
| takes no span | `figure/over-one-day` | `reads` |
| takes no span | `figure/over-days` | `reads` |
| takes no span | `figure/over-one-week` | `reads` |
| takes no span | `figure/over-weeks` | `reads` |
| takes no span | `figure/over-one-month` | `reads` |
| takes no span | `figure/over-months` | `reads` |
| takes no span | `figure/over-one-year` | `reads` |
| takes no span | `figure/over-years` | `reads` |
| takes no span | `figure/over-two-days` | `reads` |
| takes no span | `figure/over-the-same-day-twice` | `reads` |
| takes no span | `figure/over-the-turn-of-a-year` | `reads` |
| takes no span | `figure/over-a-mix-is-unreadable` | `reads` |
| takes no span | `figure/over-zero-is-unreadable` | `reads` |
| takes no span | `figure/over-a-negative-length-is-unreadable` | `reads` |
| takes no span | `figure/over-a-start-after-its-end-is-unreadable` | `reads` |
| takes no span | `figure/over-a-day-that-does-not-exist-is-unreadable` | `reads` |
| takes no span | `figure/all-together-without-a-link` | `reads` `tells` |
| takes no span | `figure/all-together-with-a-link` | `reads` `afterLink` |
| takes no span | `figure/a-span-alone-stands-outside-the-link` | `afterLink` |
| takes no span | `figure/a-span-set-later-changed-and-taken-away` | `readings` |
| takes no span | `figure/a-row-with-all-of-them` | `reads` |
| takes no span | `figure/a-row-with-a-span-alone` | `reads` |
| takes no span | `figure/a-value-hidden-later-takes-them-away` | `readings` |
| takes no span | `figure/a-missing-value-keeps-span-and-age` | `reads` |
| takes no span | `figure/a-forecast-with-its-other-settings` | `reads` |
| takes no span | `figure/a-rows-settings-set-later-changed-and-taken-away` | `readings` |
| takes no span | `figure/a-page-in-de` | `reads` |
| takes no span | `figure/a-page-in-ja` | `reads` |
| takes no span | `figure/from-right-to-left` | `reads` |
| takes no span | `figure/at-320-pixels` | `reads` |
| writes one of a unit as many | `figure/over-one-hour` | `reads` |
| writes one of a unit as many | `figure/over-one-day` | `reads` |
| writes one of a unit as many | `figure/over-one-week` | `reads` |
| writes one of a unit as many | `figure/over-one-month` | `reads` |
| writes one of a unit as many | `figure/over-one-year` | `reads` |
| says a span of hours as days | `figure/over-one-hour` | `reads` |
| says a span of hours as days | `figure/over-hours` | `reads` |
| says a span as a time ahead | `figure/over-one-hour` | `reads` |
| says a span as a time ahead | `figure/over-hours` | `reads` |
| says a span as a time ahead | `figure/over-one-day` | `reads` |
| says a span as a time ahead | `figure/over-days` | `reads` |
| says a span as a time ahead | `figure/over-one-week` | `reads` |
| says a span as a time ahead | `figure/over-weeks` | `reads` |
| says a span as a time ahead | `figure/over-one-month` | `reads` |
| says a span as a time ahead | `figure/over-months` | `reads` |
| says a span as a time ahead | `figure/over-one-year` | `reads` |
| says a span as a time ahead | `figure/over-years` | `reads` |
| says a span as a time ahead | `figure/all-together-without-a-link` | `reads` `tells` |
| says a span as a time ahead | `figure/all-together-with-a-link` | `reads` `afterLink` |
| says a span as a time ahead | `figure/a-span-alone-stands-outside-the-link` | `afterLink` |
| says a span as a time ahead | `figure/a-span-set-later-changed-and-taken-away` | `readings` |
| says a span as a time ahead | `figure/a-row-with-all-of-them` | `reads` |
| says a span as a time ahead | `figure/a-value-hidden-later-takes-them-away` | `readings` |
| says a span as a time ahead | `figure/a-missing-value-keeps-span-and-age` | `reads` |
| says a span as a time ahead | `figure/a-forecast-with-its-other-settings` | `reads` |
| says a span as a time ahead | `figure/a-rows-settings-set-later-changed-and-taken-away` | `readings` |
| says a span as a time ahead | `figure/a-page-in-de` | `reads` |
| says a span as a time ahead | `figure/a-page-in-ja` | `reads` |
| says a span as a time ahead | `figure/from-right-to-left` | `reads` |
| says a span as a time ahead | `figure/at-320-pixels` | `reads` |
| leaves out the last day of a span | `figure/over-two-days` | `reads` |
| leaves out the last day of a span | `figure/over-the-turn-of-a-year` | `reads` |
| leaves out the last day of a span | `figure/a-row-with-a-span-alone` | `reads` |
| reads a mixed span by its first part | `figure/over-a-mix-is-unreadable` | `reads` |
| takes a span of nothing | `figure/over-zero-is-unreadable` | `reads` |
| turns the two days of a span round | `figure/over-two-days` | `reads` |
| turns the two days of a span round | `figure/over-the-turn-of-a-year` | `reads` |
| turns the two days of a span round | `figure/over-a-start-after-its-end-is-unreadable` | `reads` |
| turns the two days of a span round | `figure/a-row-with-a-span-alone` | `reads` |
| drops a span it cannot read | `figure/over-a-mix-is-unreadable` | `reads` |
| drops a span it cannot read | `figure/over-zero-is-unreadable` | `reads` |
| drops a span it cannot read | `figure/over-a-negative-length-is-unreadable` | `reads` |
| drops a span it cannot read | `figure/over-a-start-after-its-end-is-unreadable` | `reads` |
| drops a span it cannot read | `figure/over-a-day-that-does-not-exist-is-unreadable` | `reads` |
| drops a word it cannot read | `figure/a-bound-that-is-unknown` | `reads` |
| drops a word it cannot read | `figure/a-basis-that-is-unknown` | `reads` |
| drops the number beside a word it cannot read | `figure/a-bound-that-is-unknown` | `reads` |
| drops the number beside a word it cannot read | `figure/a-basis-that-is-unknown` | `reads` |
| takes no moment of the count | `figure/as-of-fresh` | `reads` |
| takes no moment of the count | `figure/as-of-old` | `reads` |
| takes no moment of the count | `figure/as-of-very-old-says-the-day` | `reads` |
| takes no moment of the count | `figure/as-of-an-age-is-cut-not-rounded` | `reads` |
| takes no moment of the count | `figure/as-of-under-a-minute-ahead-is-now` | `reads` |
| takes no moment of the count | `figure/as-of-more-than-a-minute-ahead` | `reads` |
| takes no moment of the count | `figure/as-of-without-a-zone` | `reads` |
| takes no moment of the count | `figure/as-of-a-day-alone` | `reads` |
| takes no moment of the count | `figure/as-of-a-day-that-does-not-exist` | `reads` |
| takes no moment of the count | `figure/as-of-empty` | `reads` |
| takes no moment of the count | `figure/as-of-counts-on` | `readings` `reads` |
| takes no moment of the count | `figure/as-of-ahead-gets-known-by-itself` | `readings` `reads` |
| takes no moment of the count | `figure/as-of-in-full` | `reads` |
| takes no moment of the count | `figure/full-on-another-day-says-the-day` | `reads` |
| takes no moment of the count | `figure/full-with-a-moment-that-tells-nothing` | `reads` |
| takes no moment of the count | `figure/a-tile-with-a-moment-of-its-own-says-its-own` | `reads` |
| takes no moment of the count | `figure/all-together-without-a-link` | `reads` `tells` |
| takes no moment of the count | `figure/all-together-with-a-link` | `reads` `afterLink` |
| takes no moment of the count | `figure/an-age-alone-stands-outside-the-link` | `afterLink` |
| takes no moment of the count | `figure/a-moment-set-later-changed-and-taken-away` | `readings` |
| takes no moment of the count | `figure/full-set-later-changed-and-taken-away` | `readings` `reads` |
| takes no moment of the count | `figure/a-row-with-all-of-them` | `reads` |
| takes no moment of the count | `figure/a-value-hidden-later-takes-them-away` | `readings` |
| takes no moment of the count | `figure/a-missing-value-keeps-span-and-age` | `reads` |
| takes no moment of the count | `figure/a-page-in-de` | `reads` |
| takes no moment of the count | `figure/a-page-in-ja` | `reads` |
| takes no moment of the count | `figure/from-right-to-left` | `reads` |
| takes no moment of the count | `figure/at-320-pixels` | `reads` |
| says the age of the group in every tile | `figure/a-tile-without-a-moment-of-its-own-says-none` | `reads` |
| says the age of the group in every tile | `figure/a-tile-with-a-moment-of-its-own-says-its-own` | `reads` |
| keeps the age it first said | `figure/as-of-counts-on` | `reads` |
| keeps the age it first said | `figure/as-of-ahead-gets-known-by-itself` | `reads` |
| counts an old age in days for ever | `figure/as-of-very-old-says-the-day` | `reads` |
| says nothing of a moment that tells nothing | `figure/as-of-more-than-a-minute-ahead` | `reads` |
| says nothing of a moment that tells nothing | `figure/as-of-without-a-zone` | `reads` |
| says nothing of a moment that tells nothing | `figure/as-of-a-day-alone` | `reads` |
| says nothing of a moment that tells nothing | `figure/as-of-a-day-that-does-not-exist` | `reads` |
| says nothing of a moment that tells nothing | `figure/as-of-empty` | `reads` |
| says nothing of a moment that tells nothing | `figure/as-of-ahead-gets-known-by-itself` | `readings` |
| says nothing of a moment that tells nothing | `figure/full-with-a-moment-that-tells-nothing` | `reads` |
| says a moment ahead as an age to come | `figure/as-of-more-than-a-minute-ahead` | `reads` |
| says a moment ahead as an age to come | `figure/as-of-ahead-gets-known-by-itself` | `readings` |
| reads a moment without a zone | `figure/as-of-without-a-zone` | `reads` |
| takes no full | `figure/as-of-in-full` | `reads` |
| takes no full | `figure/full-on-another-day-says-the-day` | `reads` |
| takes no full | `figure/an-age-alone-stands-outside-the-link` | `afterLink` |
| takes no full | `figure/full-set-later-changed-and-taken-away` | `readings` |
| leaves the day out of the exact time | `figure/full-on-another-day-says-the-day` | `reads` |
| takes the clock for a moment that is not given | `figure/full-without-as-of-adds-nothing` | `reads` |
| takes no forecast | `figure/a-forecast-set-later-changed-and-taken-away` | `readings` |
| takes no forecast | `figure/a-forecast-of-a-day` | `reads` |
| takes no forecast | `figure/a-forecast-without-from-and-to` | `reads` |
| takes no forecast | `figure/a-forecast-with-a-from-alone` | `reads` |
| takes no forecast | `figure/a-forecast-with-a-to-alone` | `reads` |
| takes no forecast | `figure/a-moment-less-than-two-days-away` | `reads` |
| takes no forecast | `figure/a-near-moment-is-rounded-to-the-nearest-hour` | `reads` |
| takes no forecast | `figure/a-later-moment-is-written-as-its-day` | `reads` |
| takes no forecast | `figure/a-past-moment` | `reads` |
| takes no forecast | `figure/a-range-on-one-day` | `reads` |
| takes no forecast | `figure/a-range-wider-than-a-day` | `reads` |
| takes no forecast | `figure/likely-outside-the-range` | `reads` |
| takes no forecast | `figure/a-range-that-starts-after-its-end` | `reads` |
| takes no forecast | `figure/a-likely-day-that-cannot-be-read` | `reads` |
| takes no forecast | `figure/a-forecast-without-the-day-it-was-made` | `reads` |
| takes no forecast | `figure/a-forecast-with-its-other-settings` | `reads` |
| takes no forecast | `figure/a-value-beside-a-forecast-counts` | `warned` |
| takes no forecast | `figure/a-number-as-end-beside-a-forecast-counts` | `warned` |
| takes no forecast | `figure/a-text-as-end-beside-a-forecast-counts` | `warned` |
| takes no forecast | `figure/a-forecast-on-a-row-without-an-end` | `reads` |
| takes no forecast | `figure/a-forecast-set-later-on-a-row` | `readings` |
| takes no forecast | `figure/a-forecast-of-moments-in-all-four-fields` | `reads` |
| takes no forecast | `figure/a-forecast-that-opens` | `nameParts` `afterLink` |
| takes no forecast | `figure/a-moment-near-midnight-takes-the-readers-day` | `reads` |
| takes no forecast | `figure/a-near-hour-is-the-readers` | `reads` |
| takes no forecast | `figure/a-day-is-the-same-day-in-every-zone` | `reads` |
| says today and tomorrow | `figure/a-forecast-set-later-changed-and-taken-away` | `readings` |
| says today and tomorrow | `figure/a-forecast-of-a-day` | `reads` |
| says today and tomorrow | `figure/a-forecast-without-from-and-to` | `reads` |
| says today and tomorrow | `figure/a-forecast-with-a-from-alone` | `reads` |
| says today and tomorrow | `figure/a-forecast-with-a-to-alone` | `reads` |
| says today and tomorrow | `figure/a-moment-less-than-two-days-away` | `reads` `noText` |
| says today and tomorrow | `figure/a-near-moment-is-rounded-to-the-nearest-hour` | `reads` `noText` |
| says today and tomorrow | `figure/a-later-moment-is-written-as-its-day` | `reads` |
| says today and tomorrow | `figure/a-range-on-one-day` | `reads` `noText` |
| says today and tomorrow | `figure/a-range-wider-than-a-day` | `reads` `noText` |
| says today and tomorrow | `figure/likely-outside-the-range` | `reads` |
| says today and tomorrow | `figure/a-range-that-starts-after-its-end` | `reads` |
| says today and tomorrow | `figure/a-forecast-with-its-other-settings` | `reads` |
| says today and tomorrow | `figure/a-forecast-on-a-row-without-an-end` | `reads` |
| says today and tomorrow | `figure/a-forecast-set-later-on-a-row` | `readings` |
| says today and tomorrow | `figure/a-forecast-that-opens` | `afterLink` |
| says today and tomorrow | `figure/a-near-hour-is-the-readers` | `reads` `noText` |
| says today and tomorrow | `figure/a-day-is-the-same-day-in-every-zone` | `reads` |
| writes a near moment as its day | `figure/a-moment-less-than-two-days-away` | `reads` |
| writes a near moment as its day | `figure/a-near-moment-is-rounded-to-the-nearest-hour` | `reads` |
| writes a near moment as its day | `figure/a-range-on-one-day` | `reads` |
| writes a near moment as its day | `figure/a-near-hour-is-the-readers` | `reads` |
| writes a later moment to the hour | `figure/a-later-moment-is-written-as-its-day` | `reads` |
| writes a later moment to the hour | `figure/a-past-moment` | `reads` |
| writes a later moment to the hour | `figure/a-forecast-of-moments-in-all-four-fields` | `reads` |
| writes a later moment to the hour | `figure/a-moment-near-midnight-takes-the-readers-day` | `reads` |
| cuts the hour instead of rounding it | `figure/a-near-moment-is-rounded-to-the-nearest-hour` | `reads` |
| writes a near moment to the hour beside a wide range | `figure/a-range-wider-than-a-day` | `reads` |
| writes days and hours in UTC | `figure/a-moment-near-midnight-takes-the-readers-day` | `reads` |
| writes days and hours in UTC | `figure/a-near-hour-is-the-readers` | `reads` |
| moves a day by the zone | `figure/a-moment-near-midnight-takes-the-readers-day` | `reads` |
| moves a day by the zone | `figure/a-near-hour-is-the-readers` | `reads` |
| moves a day by the zone | `figure/a-day-is-the-same-day-in-every-zone` | `reads` |
| drops the range | `figure/a-forecast-set-later-changed-and-taken-away` | `readings` |
| drops the range | `figure/a-forecast-of-a-day` | `reads` |
| drops the range | `figure/a-forecast-with-a-from-alone` | `reads` |
| drops the range | `figure/a-forecast-with-a-to-alone` | `reads` |
| drops the range | `figure/a-range-on-one-day` | `reads` |
| drops the range | `figure/a-range-wider-than-a-day` | `reads` |
| drops the range | `figure/likely-outside-the-range` | `reads` |
| drops the range | `figure/a-range-that-starts-after-its-end` | `reads` |
| drops the range | `figure/a-forecast-with-its-other-settings` | `reads` |
| drops the range | `figure/a-forecast-on-a-row-without-an-end` | `reads` |
| drops the range | `figure/a-forecast-set-later-on-a-row` | `readings` |
| drops the range | `figure/a-forecast-of-moments-in-all-four-fields` | `reads` |
| drops the range | `figure/a-forecast-that-opens` | `afterLink` |
| leaves out a range with one end | `figure/a-forecast-with-a-from-alone` | `reads` |
| leaves out a range with one end | `figure/a-forecast-with-a-to-alone` | `reads` |
| turns a range round | `figure/a-range-that-starts-after-its-end` | `reads` |
| leaves out a range that does not hold the likely day | `figure/likely-outside-the-range` | `reads` |
| leaves out a range that does not hold the likely day | `figure/a-range-that-starts-after-its-end` | `reads` |
| leaves out the day a forecast was made | `figure/a-forecast-set-later-changed-and-taken-away` | `readings` |
| leaves out the day a forecast was made | `figure/a-forecast-of-a-day` | `reads` |
| leaves out the day a forecast was made | `figure/a-forecast-without-from-and-to` | `reads` |
| leaves out the day a forecast was made | `figure/a-forecast-with-a-from-alone` | `reads` |
| leaves out the day a forecast was made | `figure/a-forecast-with-a-to-alone` | `reads` |
| leaves out the day a forecast was made | `figure/a-moment-less-than-two-days-away` | `reads` |
| leaves out the day a forecast was made | `figure/a-near-moment-is-rounded-to-the-nearest-hour` | `reads` |
| leaves out the day a forecast was made | `figure/a-later-moment-is-written-as-its-day` | `reads` |
| leaves out the day a forecast was made | `figure/a-past-moment` | `reads` |
| leaves out the day a forecast was made | `figure/a-range-on-one-day` | `reads` |
| leaves out the day a forecast was made | `figure/a-range-wider-than-a-day` | `reads` |
| leaves out the day a forecast was made | `figure/likely-outside-the-range` | `reads` |
| leaves out the day a forecast was made | `figure/a-range-that-starts-after-its-end` | `reads` |
| leaves out the day a forecast was made | `figure/a-forecast-with-its-other-settings` | `reads` |
| leaves out the day a forecast was made | `figure/a-forecast-on-a-row-without-an-end` | `reads` |
| leaves out the day a forecast was made | `figure/a-forecast-set-later-on-a-row` | `readings` |
| leaves out the day a forecast was made | `figure/a-forecast-of-moments-in-all-four-fields` | `reads` |
| leaves out the day a forecast was made | `figure/a-forecast-that-opens` | `afterLink` |
| leaves out the day a forecast was made | `figure/a-moment-near-midnight-takes-the-readers-day` | `reads` |
| leaves out the day a forecast was made | `figure/a-near-hour-is-the-readers` | `reads` |
| leaves out the day a forecast was made | `figure/a-day-is-the-same-day-in-every-zone` | `reads` |
| lets a forecast count over the value | `figure/a-value-beside-a-forecast-counts` | `reads` |
| lets a forecast count over the value | `figure/a-number-as-end-beside-a-forecast-counts` | `reads` |
| does not tell of a value beside a forecast | `figure/a-value-beside-a-forecast-counts` | `warned` |
| does not tell of a value beside a forecast | `figure/a-number-as-end-beside-a-forecast-counts` | `warned` |
| does not tell of a value beside a forecast | `figure/a-text-as-end-beside-a-forecast-counts` | `warned` |
| says nothing of a forecast without a likely day | `figure/a-likely-day-that-cannot-be-read` | `reads` |
| says nothing of a forecast without a likely day | `figure/a-forecast-without-a-likely-day` | `reads` |
| says nothing of a forecast without the day it was made | `figure/a-forecast-without-the-day-it-was-made` | `reads` |
| says the settings of a hidden value | `figure/a-hidden-value-says-none-of-them` | `reads` `sameAsWithout` |
| says the settings of a hidden value | `figure/a-value-hidden-later-takes-them-away` | `reads` `sameAsWithout` |
| says the settings of a hidden value | `figure/a-hidden-forecast-says-nothing-of-itself` | `reads` `sameAsWithout` |
| keeps the settings of a hidden value in a tip | `figure/a-hidden-value-says-none-of-them` | `sameAsWithout` `nowhere` |
| keeps the settings of a hidden value in a tip | `figure/a-value-hidden-later-takes-them-away` | `sameAsWithout` `nowhere` |
| says the bound of a missing value | `figure/a-missing-value-keeps-span-and-age` | `reads` |
| says the bound of a missing value | `figure/an-empty-value-has-no-bound-and-no-basis` | `reads` |
| says the bound of a missing value | `figure/a-likely-day-that-cannot-be-read` | `reads` |
| says the basis of a missing value | `figure/a-missing-value-keeps-span-and-age` | `reads` |
| says the basis of a missing value | `figure/an-empty-value-has-no-bound-and-no-basis` | `reads` |
| says the basis of a missing value | `figure/a-likely-day-that-cannot-be-read` | `reads` |
| drops the span and the age with a missing value | `figure/a-missing-value-keeps-span-and-age` | `reads` |
| adds its words beside a text at the end | `figure/a-row-whose-end-is-a-text` | `sameAsWithout` |
| adds its words beside the page's element at the end | `figure/a-row-whose-end-is-an-element` | `sameAsWithout` |
| adds its words in a story | `figure/a-row-in-a-story` | `sameAsWithout` |
| takes no settings on a row | `figure/a-row-with-all-of-them` | `reads` |
| takes no settings on a row | `figure/a-row-with-a-bound-alone` | `reads` |
| takes no settings on a row | `figure/a-row-with-a-span-alone` | `reads` |
| takes no settings on a row | `figure/a-row-with-a-basis-beside-a-link` | `reads` |
| takes no settings on a row | `figure/a-row-whose-end-is-below-zero-and-has-a-part` | `reads` |
| takes no settings on a row | `figure/a-number-as-end-beside-a-forecast-counts` | `warned` |
| takes no settings on a row | `figure/a-text-as-end-beside-a-forecast-counts` | `warned` |
| takes no settings on a row | `figure/a-forecast-on-a-row-without-an-end` | `reads` |
| takes no settings on a row | `figure/a-forecast-set-later-on-a-row` | `readings` |
| takes no settings on a row | `figure/a-rows-settings-set-later-changed-and-taken-away` | `readings` |
| calls a figure estimated where nothing is given | `figure/a-tile-without-a-moment-of-its-own-says-none` | `reads` |
| calls a figure estimated where nothing is given | `figure/nothing-given-adds-nothing` | `reads` |
| calls a figure estimated where nothing is given | `figure/nothing-given-on-a-row-adds-nothing` | `reads` |
| calls a figure estimated where nothing is given | `figure/a-bound-set-later-changed-and-taken-away` | `readings` `reads` |
| calls a figure estimated where nothing is given | `figure/a-basis-set-later-changed-and-taken-away` | `readings` `reads` |
| calls a figure estimated where nothing is given | `figure/a-span-set-later-changed-and-taken-away` | `readings` `reads` |
| calls a figure estimated where nothing is given | `figure/a-moment-set-later-changed-and-taken-away` | `readings` `reads` |
| calls a figure estimated where nothing is given | `figure/a-forecast-set-later-changed-and-taken-away` | `readings` `reads` |
| calls a figure estimated where nothing is given | `figure/a-rows-settings-set-later-changed-and-taken-away` | `readings` `reads` |
| keeps a setting that is taken away | `figure/a-bound-set-later-changed-and-taken-away` | `reads` |
| keeps a setting that is taken away | `figure/a-basis-set-later-changed-and-taken-away` | `reads` |
| keeps a setting that is taken away | `figure/a-span-set-later-changed-and-taken-away` | `reads` |
| keeps a setting that is taken away | `figure/a-moment-set-later-changed-and-taken-away` | `reads` |
| keeps a setting that is taken away | `figure/full-set-later-changed-and-taken-away` | `reads` |
| keeps a setting that is taken away | `figure/a-forecast-set-later-changed-and-taken-away` | `reads` |
| keeps a setting that is taken away | `figure/a-forecast-set-later-on-a-row` | `reads` |
| keeps a setting that is taken away | `figure/a-rows-settings-set-later-changed-and-taken-away` | `readings` `reads` |
| keeps its English words on every page | `figure/a-page-in-de` | `reads` |
| keeps its English words on every page | `figure/a-page-in-ja` | `reads` |
| writes days and ages in English on every page | `figure/a-page-in-de` | `reads` |
| writes days and ages in English on every page | `figure/a-page-in-ja` | `reads` |
| cuts the words that do not fit | `figure/from-right-to-left` | `figureShownWhole` |
| cuts the words that do not fit | `figure/at-320-pixels` | `figureShownWhole` |
| scrolls sideways where the words do not fit | `figure/from-right-to-left` | `sideScroll` |
| scrolls sideways where the words do not fit | `figure/at-320-pixels` | `sideScroll` |
| writes the number smaller than the words | `figure/from-right-to-left` | `numberNotSmaller` |
| writes the number smaller than the words | `figure/at-320-pixels` | `numberNotSmaller` |
| puts the words in the other order from right to left | `figure/from-right-to-left` | `reads` |
| says the span before the partial count | `figure/all-together-without-a-link` | `reads` `tells` |
| says the span before the partial count | `figure/all-together-with-a-link` | `reads` `afterLink` |
| says the span before the partial count | `figure/a-missing-value-keeps-span-and-age` | `reads` |
| says the span before the partial count | `figure/a-forecast-with-its-other-settings` | `reads` |
| says the span before the partial count | `figure/a-page-in-de` | `reads` |
| says the span before the partial count | `figure/a-page-in-ja` | `reads` |
| says the span before the partial count | `figure/from-right-to-left` | `reads` |
| says the span before the partial count | `figure/at-320-pixels` | `reads` |
| says the age before the span | `figure/all-together-without-a-link` | `reads` `tells` |
| says the age before the span | `figure/all-together-with-a-link` | `reads` `afterLink` |
| says the age before the span | `figure/a-row-with-all-of-them` | `reads` |
| says the age before the span | `figure/a-value-hidden-later-takes-them-away` | `readings` |
| says the age before the span | `figure/a-missing-value-keeps-span-and-age` | `reads` |
| says the age before the span | `figure/a-page-in-de` | `reads` |
| says the age before the span | `figure/a-page-in-ja` | `reads` |
| says the age before the span | `figure/from-right-to-left` | `reads` |
| says the age before the span | `figure/at-320-pixels` | `reads` |
| puts the note before what it adds | `figure/all-together-without-a-link` | `reads` `tells` |
| puts the note before what it adds | `figure/all-together-with-a-link` | `reads` `afterLink` |
| puts the note before what it adds | `figure/a-value-hidden-later-takes-them-away` | `readings` |
| puts the note before what it adds | `figure/a-forecast-with-its-other-settings` | `reads` |
| puts the note before what it adds | `figure/a-page-in-de` | `reads` |
| puts the note before what it adds | `figure/a-page-in-ja` | `reads` |
| puts the note before what it adds | `figure/from-right-to-left` | `reads` |
| puts the note before what it adds | `figure/at-320-pixels` | `reads` |
| adds its words to a row without an end | `figure/a-row-without-an-end` | `sameAsWithout` |
| tells of every forecast | `figure/a-forecast-of-a-day` | `warnedTimes` |
| tells of every forecast | `figure/a-forecast-on-a-row-without-an-end` | `warned` |
| gives a forecast no link | `figure/a-forecast-that-opens` | `nameParts` `afterLink` |
| counts the current rows of the whole page | `current/each-list-has-its-own-current-row` | `warned` |
| keeps one current row on a page | `current/two-current-rows-are-both-shown` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| keeps one current row on a page | `current/a-second-current-row-that-comes-later` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| keeps one current row on a page | `current/each-list-has-its-own-current-row` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| keeps one current row on a page | `current/two-current-rows-in-one-group-are-both-shown` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| takes current from the rows of other lists when it is given | `current/each-list-has-its-own-current-row` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| reads no current on a row in a group | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` | `currentAtBefore` `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| reads no current on a row in a group | `current/two-current-rows-in-one-group-are-both-shown` | `currentAt` `currentValues` `looksCurrent` `looksCurrentUncoloured` |
| counts no current row that is in a group | `current/two-current-rows-in-one-group-are-both-shown` | `warned` |
| loses the focus when a group draws again | `list/a-group-drawn-anew-keeps-the-focus-on-its-row` | `focusOn` |
| loses the focus when a group draws again | `list/a-group-heading-hidden-later-goes-at-once` | `focusOn` |
| loses the focus when a group draws again | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `focusOn` |
| loses the focus when a group draws again | `list/a-group-heading-set-while-hidden-stays-unsaid` | `focusOn` |
| loses the focus when a group draws again | `list/a-group-heading-set-while-hidden-is-shown-afterwards` | `focusOn` |
| loses the focus when a group draws again | `list/a-group-heading-hidden-and-then-shown-again` | `focusOn` |
| loses the focus when a group draws again | `list/a-group-heading-set-twice` | `focusOn` |
| gives the focus to the group when it draws again | `list/a-group-drawn-anew-keeps-the-focus-on-its-row` | `focusOn` |
| gives the focus to the group when it draws again | `list/a-group-heading-hidden-later-goes-at-once` | `focusOn` |
| gives the focus to the group when it draws again | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `focusOn` |
| gives the focus to the group when it draws again | `list/a-group-heading-set-while-hidden-stays-unsaid` | `focusOn` |
| gives the focus to the group when it draws again | `list/a-group-heading-set-while-hidden-is-shown-afterwards` | `focusOn` |
| gives the focus to the group when it draws again | `list/a-group-heading-hidden-and-then-shown-again` | `focusOn` |
| gives the focus to the group when it draws again | `list/a-group-heading-set-twice` | `focusOn` |
| draws the rows of a group anew | `list/a-group-drawn-anew-keeps-the-focus-on-its-row` | `focusOn` `nodesKept` |
| draws the rows of a group anew | `list/a-group-heading-hidden-later-goes-at-once` | `focusOn` `nodesKept` |
| draws the rows of a group anew | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `focusOn` `nodesKept` |
| draws the rows of a group anew | `list/a-group-heading-set-while-hidden-stays-unsaid` | `focusOn` `nodesKept` |
| draws the rows of a group anew | `list/a-group-heading-set-while-hidden-is-shown-afterwards` | `focusOn` `nodesKept` |
| draws the rows of a group anew | `list/a-group-heading-hidden-and-then-shown-again` | `focusOn` `nodesKept` |
| draws the rows of a group anew | `list/a-group-heading-set-twice` | `focusOn` `nodesKept` |
| announces that a group was drawn again | `list/a-group-drawn-anew-keeps-the-focus-on-its-row` | `said` |
| announces that a group was drawn again | `list/a-group-heading-hidden-later-goes-at-once` | `said` |
| announces that a group was drawn again | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `said` |
| announces that a group was drawn again | `list/a-group-heading-set-while-hidden-stays-unsaid` | `said` |
| announces that a group was drawn again | `list/a-group-heading-set-while-hidden-is-shown-afterwards` | `said` |
| announces that a group was drawn again | `list/a-group-heading-hidden-and-then-shown-again` | `said` |
| builds the page's field anew over a redraw | `a-field-given-again-keeps-what-was-typed` | `typed` `elementFocused` `elementsKept` |
| builds the page's field anew over a redraw | `a-field-given-another-place-moves-and-keeps-what-was-typed` | `typed` `elementFocused` `elementsKept` |
| empties a field of the page at a redraw | `a-field-given-again-keeps-what-was-typed` | `typed` |
| empties a field of the page at a redraw | `a-field-given-another-place-moves-and-keeps-what-was-typed` | `typed` |
| loses the focus of a field when the row draws again | `a-field-given-again-keeps-what-was-typed` | `elementFocused` |
| loses the focus of a field when the row draws again | `a-field-given-another-place-moves-and-keeps-what-was-typed` | `elementFocused` |
| empties a field that is given again for its place | `a-field-given-again-keeps-what-was-typed` | `typed` |
| empties a field that moves to another place | `a-field-given-another-place-moves-and-keeps-what-was-typed` | `typed` |
| loses the focus of a field that moves | `a-field-given-another-place-moves-and-keeps-what-was-typed` | `elementFocused` |
| leaves a moved element where it was | `a-field-given-another-place-moves-and-keeps-what-was-typed` | `elementsKept` `tabStops` |
| leaves a moved element where it was | `a-link-given-another-place-moves-without-a-field` | `tabStops` `elementsKept` |
| lets nothing be typed in a field of the page | `a-field-given-again-keeps-what-was-typed` | `typedBefore` `typed` |
| lets nothing be typed in a field of the page | `a-field-given-another-place-moves-and-keeps-what-was-typed` | `typedBefore` `typed` |
| lets no field of the page keep the focus | `a-field-given-again-keeps-what-was-typed` | `elementFocusedBefore` `elementFocused` |
| lets no field of the page keep the focus | `a-field-given-another-place-moves-and-keeps-what-was-typed` | `elementFocusedBefore` `elementFocused` |
| lets no row of a group keep the focus | `list/a-group-drawn-anew-keeps-the-focus-on-its-row` | `focusBefore` `focusOn` |
| lets no row of a group keep the focus | `list/a-group-heading-hidden-later-goes-at-once` | `focusBefore` `focusOn` |
| lets no row of a group keep the focus | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `focusBefore` `focusOn` |
| lets no row of a group keep the focus | `list/a-group-heading-set-while-hidden-stays-unsaid` | `focusBefore` `focusOn` |
| lets no row of a group keep the focus | `list/a-group-heading-set-while-hidden-is-shown-afterwards` | `focusBefore` `focusOn` |
| lets no row of a group keep the focus | `list/a-group-heading-hidden-and-then-shown-again` | `focusBefore` `focusOn` |
| lets no row of a group keep the focus | `list/a-group-heading-set-twice` | `focusBefore` `focusOn` |
| keeps a group heading hidden once it was | `list/a-group-heading-set-while-hidden-is-shown-afterwards` | `headingName` `groupName` `saysHidden` |
| keeps a group heading hidden once it was | `list/a-group-heading-hidden-and-then-shown-again` | `headingName` `groupName` `saysHidden` |
| shows a group heading that is hidden from the start | `list/a-group-heading-hidden-from-the-start-by-a-reason` | `noText` `notTold` `nowhere` `saysHidden` |
| shows a group heading that is hidden from the start | `list/a-group-heading-hidden-from-the-start-by-hidden-true` | `noText` `notTold` `nowhere` `saysHidden` |
| keeps the old heading of a hidden group as its name | `list/a-group-heading-hidden-from-the-start-by-a-reason` | `notTold` `nowhere` `groupNamedAsHeading` |
| keeps the old heading of a hidden group as its name | `list/a-group-heading-hidden-from-the-start-by-hidden-true` | `notTold` `nowhere` `groupNamedAsHeading` |
| keeps the old heading of a hidden group as its name | `list/a-group-heading-hidden-later-goes-at-once` | `notTold` `nowhere` `groupNamedAsHeading` |
| keeps the old heading of a hidden group as its name | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `notTold` `nowhere` `groupNamedAsHeading` |
| keeps the old heading of a hidden group as its name | `list/a-group-heading-set-while-hidden-stays-unsaid` | `notTold` `nowhere` `groupNamedAsHeading` |
| keeps the old heading of a hidden group in a tooltip until the redraw | `list/a-group-heading-hidden-later-goes-at-once` | `nowhere` |
| keeps the old heading of a hidden group in a tooltip until the redraw | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `nowhere` |
| keeps the old heading of a hidden group in a tooltip until the redraw | `list/a-group-heading-set-while-hidden-stays-unsaid` | `nowhere` |
| takes the added words of a hidden value away only with the redraw | `figure/a-value-hidden-later-takes-them-away` | `sameAsWithout` |
| writes a new heading into a hidden group | `list/a-group-heading-set-while-hidden-stays-unsaid` | `noText` `notTold` `nowhere` |
| drops a heading set while the group is hidden | `list/a-group-heading-set-while-hidden-is-shown-afterwards` | `headingName` `groupName` |
| writes a hidden group heading at level two | `list/a-group-heading-hidden-from-the-start-by-a-reason` | `headingLevel` |
| writes a hidden group heading at level two | `list/a-group-heading-hidden-from-the-start-by-hidden-true` | `headingLevel` |
| writes a hidden group heading at level two | `list/a-group-heading-hidden-later-goes-at-once` | `headingLevel` |
| writes a hidden group heading at level two | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `headingLevel` |
| leaves out the last row of a group where nothing was cut | `list/a-group-with-every-record` | `recordsShown` `recordsTold` |
| leaves out the last row of a group where nothing was cut | `list/a-group-heading-hidden-from-the-start-by-a-reason` | `recordsShown` |
| leaves out the last row of a group where nothing was cut | `list/a-group-heading-hidden-from-the-start-by-hidden-true` | `recordsShown` |
| leaves out the last row of a group where nothing was cut | `list/a-group-heading-hidden-later-goes-at-once` | `recordsShown` |
| leaves out the last row of a group where nothing was cut | `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` | `recordsShown` |
| calls an unreadable likely day missing | `figure/a-likely-day-that-cannot-be-read` | `reads` |
| calls a likely day that is not given unreadable | `figure/a-forecast-without-a-likely-day` | `reads` |
| leaves the year out of an old day of another year | `figure/as-of-very-old-says-the-day` | `reads` |
| takes a forecast on a row only beside an end | `figure/a-forecast-on-a-row-without-an-end` | `reads` |
| takes a forecast on a row only beside an end | `figure/a-forecast-set-later-on-a-row` | `readings` |
| lets a forecast stand in place of a text at the end | `figure/a-text-as-end-beside-a-forecast-counts` | `reads` |
| reads the settings of a row only when it connects | `figure/a-forecast-set-later-on-a-row` | `readings` |
| reads the settings of a row only when it connects | `figure/a-rows-settings-set-later-changed-and-taken-away` | `readings` |
| rounds an age to the nearest unit | `figure/as-of-an-age-is-cut-not-rounded` | `reads` |
| takes a moment only for the likely day | `figure/a-forecast-of-moments-in-all-four-fields` | `reads` |
| does nothing on a press when the count cannot be read | `more/a-count-that-cannot-be-read` | `events` `eventDetails` |
| says a warning beside a partial count | `figure/all-together-without-a-link` | `reads` `tells` |
| says a warning beside a partial count | `figure/a-missing-value-keeps-span-and-age` | `reads` |
| says a warning beside a partial count | `figure/a-forecast-with-its-other-settings` | `reads` |
| says a warning beside a partial count | `figure/a-page-in-de` | `reads` |
| says a warning beside a partial count | `figure/a-page-in-ja` | `reads` |
| says a warning beside a partial count | `figure/from-right-to-left` | `reads` |
| says a warning beside a partial count | `figure/at-320-pixels` | `reads` |
| says the tone word twice beside the value | `figure/all-together-with-a-link` | `reads` |
| keeps its first drawing when something is set later | `list/a-group-heading-set-twice-while-hidden-stays-unsaid` | `noText` `notTold` `nowhere` `saysHidden` |
| leaves the place of a hidden title blank | `list/a-group-heading-set-twice-while-hidden-stays-unsaid` | `saysHidden` `groupNamedAsHeading` |
| shows a hidden title | `list/a-group-heading-set-twice-while-hidden-stays-unsaid` | `noText` `notTold` `nowhere` `saysHidden` |
| takes away what is refused or hidden only with the redraw | `list/a-group-heading-set-twice-while-hidden-stays-unsaid` | `noText` `notTold` `nowhere` |
| leaves a group without a name | `list/a-group-heading-set-twice-while-hidden-stays-unsaid` | `groupNamedAsHeading` |
| writes no heading for a group with records | `list/a-group-heading-set-twice-while-hidden-stays-unsaid` | `groupNamedAsHeading` |
| takes no forecast | `figure/a-forecast-of-moments-takes-the-readers-days` | `reads` |
| writes a later moment to the hour | `figure/a-forecast-of-moments-takes-the-readers-days` | `reads` |
| writes days and hours in UTC | `figure/a-forecast-of-moments-takes-the-readers-days` | `reads` |
| moves a day by the zone | `figure/a-forecast-of-moments-takes-the-readers-days` | `reads` |
| drops the range | `figure/a-forecast-of-moments-takes-the-readers-days` | `reads` |
| leaves out the day a forecast was made | `figure/a-forecast-of-moments-takes-the-readers-days` | `reads` |
| loses the focus when a group draws again | `list/a-group-heading-set-twice-while-hidden-stays-unsaid` | `focusOn` |
| gives the focus to the group when it draws again | `list/a-group-heading-set-twice-while-hidden-stays-unsaid` | `focusOn` |
| draws the rows of a group anew | `list/a-group-heading-set-twice-while-hidden-stays-unsaid` | `focusOn` `nodesKept` |
| announces that a group was drawn again | `list/a-group-heading-set-twice-while-hidden-stays-unsaid` | `said` |
| lets no row of a group keep the focus | `list/a-group-heading-set-twice-while-hidden-stays-unsaid` | `focusBefore` `focusOn` |
| keeps the old heading of a hidden group as its name | `list/a-group-heading-set-twice-while-hidden-stays-unsaid` | `notTold` `nowhere` `groupNamedAsHeading` |
| keeps the old heading of a hidden group in a tooltip until the redraw | `list/a-group-heading-set-twice-while-hidden-stays-unsaid` | `nowhere` |
| writes a new heading into a hidden group | `list/a-group-heading-set-twice-while-hidden-stays-unsaid` | `noText` `notTold` `nowhere` |
| writes a heading set while hidden until the redraw | `list/a-group-heading-set-while-hidden-stays-unsaid` | `noText` `notTold` `nowhere` |
| writes a heading set while hidden until the redraw | `list/a-group-heading-set-twice-while-hidden-stays-unsaid` | `noText` `notTold` `nowhere` |
| takes a moment only for the likely day | `figure/a-forecast-of-moments-takes-the-readers-days` | `reads` |
| takes the days of a range and of the making as they are in UTC | `figure/a-forecast-of-moments-takes-the-readers-days` | `reads` |

## Not graded

Whether the words for an unreadable line or text, a refused action, a missing title, a number that is not listed or a
count that cannot be read mean the right thing: a person reads them. Also not
graded: the size of the title's link (RL-13), as what a group and a list of texts with no record is told (RL-5 names the list and
the tile set), the words for a link object whose address may not be linked, and what the
followed page is told about this one.

Of a group on which something is set later (RV-16), no case yet puts the focus on the group itself, or takes a row out
in the same change.

Of RL-11, no case asks what a search does with the action: the rule says that a search beside the list leaves it out,
the search is a part of its own that a case would have to build, and neither rule says whether "leaves out" is about
the words that are searched or about what is hidden. A link object with the flag `text-names-another-address` on the
action has no case yet.

Of a list of texts (RL-7), no case asks its name under `label` or what it is told as, nor the words in which the number
not listed is said, beyond that the number is in them.

Of the control for more (RL-8), no case builds one without `count`: the rule does not say whether that is nothing cut
or a count that cannot be read. Nor does a case ask what stands on it after a press, or whether it can be pressed again.

Of a tile (RL-15), whether the words for a warning, a refusal or a missing label mean the right thing is for a person
to read, and what the list behind a link holds is for the page to answer.

Of the title's line (RL-13), no case grades where the state word goes when the line cannot hold it, or a row whose title
alone does not fit: the rule names neither place.

Of the row that is open (RL-17), no case yet: a list that is cut off by a place around it and not by itself, and
padding that is narrower than the edge. Whether one current row in each of two groups of one list are two of one list:
the rule does not say, and no case asks it. That a
row which a search hides stays hidden: the search is the Record Table's (RV-14). That the page gives `current` again when
it sets the list anew is the page's own work, and whether a sign or a thick edge is clear enough is for a person to see.

No case either: where the focus goes when a row is replaced (RV-16). The page replaces the rows and has to move the focus,
so a driver that replaced a row here would be grading its own code.

Of what a figure stands on (RL-18): whether the part's words mean the right thing, and on a page that is not English
whether the words for a span could be read as a time from now, is for a person to read. That a tile which names no basis
is found is the work of a check of the page, not of the part. No case asks whether the developer is told of a word, a span
or a moment that cannot be read; the other settings beside a forecast on a row without `end`; a forecast beside `as-of`; a likely moment that
is past by less than two days; what is written after a page with a near moment has been left open; a number as `end`
written with grouping or an exponent; or a zone name of the part's own, as the tile takes none.

## Rules and cases

| Rule | What it asks | Cases, or why it is not graded |
|---|---|---|
| RL-1 | a record list with a record is a list to assistive technology | `list/filled-again` |
| RL-1 | its name is `label`; a set of tiles with records is a list; each item is read from its own text and given no other name | `list/every-record-in-order` `list/tiles-every-record-in-order` |
| RL-3 | a group is named by a visible heading of the level given, holds its rows as a list, and writes its count beside the heading, as shown of count when cut | `list/a-group-cut-by-a-limit` `list/a-group-with-every-record` |
| RL-5 | a list, tile set, group or list of texts with no record says so, also when it empties later | `list/empty-from-the-start` `list/emptied-later` `list/emptied-twice` `list/tiles-empty-from-the-start` `list/tiles-emptied-later` `list/a-group-empty-from-the-start` `list/a-group-emptied-later` `list/texts-empty-from-the-start` `list/texts-emptied-later` |
| RL-5 | without `empty` a list says words of its own | `list/empty-without-words` |
| RL-5 | an empty list or tile set is a group named by `label` | `list/empty-from-the-start` `list/emptied-later` `list/tiles-empty-from-the-start` `list/tiles-emptied-later` |
| RL-5 | without `empty`, a tile set, group or list of texts says words of its own | `list/tiles-empty-without-words` `list/a-group-empty-without-words` `list/texts-empty-without-words` |
| RL-6 | every record given, in that order, nothing sorted, filtered or merged | `list/every-record-in-order` `list/tiles-every-record-in-order` |
| RL-7 | the texts are listed; the number not listed is said; an unreadable item or `more` is said | `list/texts-and-how-many-more` `list/texts-with-none-listed` `list/a-text-that-cannot-be-shown` `list/a-number-not-listed-that-cannot-be-read` |
| RL-8 | one button, named with the numbers, only when something was cut, outside the list | `more/named-with-the-number-and-the-list` `more/named-without-a-list` `more/nothing-cut` |
| RL-8 | once pressed, the button may say in other words that the records are on their way | Not graded: it permits |
| RL-8 | a count that cannot be read is said as unknown, and the button stays | `more/a-count-that-cannot-be-read` |
| RL-9 | a press sends `record-more` | `more/named-with-the-number-and-the-list` `more/a-count-that-cannot-be-read` |
| RL-9 | the host shows the cut records and moves the focus; the opened state is not saved | Not graded: the page’s duty |
| RL-10 | the lines of `notes`, each its own, after `note` and before the state word, in order, as text | `more-note-lines-in-order` `yes-no-and-zero-note-lines` `note-line-written-as-text` |
| RL-10 | null and empty draw nothing; what is no text, finite number or boolean is said to be unreadable | `empty-note-lines-draw-nothing` `unreadable-note-line-is-said` `a-number-that-is-not-finite-is-said` |
| RL-11 | the word, a link named by the word and what it acts on, marked as the action only | `action-named-after-the-record` `action-with-its-own-subject` `the-action-takes-the-elements-words-once` `address-set-later` |
| RL-11 | `actionLink` comes before `action-refused` before `action-href`; a refused address keeps the word and says so | `action-link-wins-over-action-href` `the-link-object-comes-first-beside-an-element` `refused-action-says-so` `refused-by-false-says-so` `refused-by-attribute-says-so` `refused-by-attribute-with-no-address` `refusal-set-later` |
| RL-11 | addresses that may not be linked, and the origin of another one (RV-6 to RV-8) | `script-address-is-no-link` `script-link-object-is-no-link` `mail-address-is-no-link` `data-address-is-no-link` `a-script-address-keeps-the-word-and-says-so` `an-address-with-a-user-name-is-no-link` `an-address-with-a-password-alone-is-no-link` `user-name-link-object-is-no-link` `password-only-link-object-is-no-link` `an-address-object-shows-its-origin-on-the-same-site` `another-site-shows-its-origin` |
| RL-11 | no address or no word, no action | `no-address-no-action` `absent-action-link-is-no-action` `a-link-object-without-an-address-is-no-action` `no-word-no-action` |
| RL-11 | on a row without a title, the action is named by what the row says in its place | `a-row-without-a-title-names-its-action-by-what-it-says` |
| RL-11 | a search leaves the action out; a flag `text-names-another-address` on the action | Not graded: no case yet |
| RL-11 | two rows of one title give `action-of` | Not graded: the page’s duty |
| RL-12 | two links, neither inside the other; title, elements and action are reached in reading order and nothing else | `title-link-and-action` `the-keyboard-reaches-the-pages-controls` `the-keyboard-reaches-a-field` |
| RL-12 | a press on the rest of the row follows the title’s link or nothing, is that link, and covers no action and no element | `action-named-after-the-record` `title-link-and-action` `narrow-screen-keeps-the-action` `the-keyboard-reaches-the-pages-controls` |
| RL-14 | the page’s element stands in place of the text of that name, stays the row’s child, several in their order | `elements-in-the-four-places` `two-elements-for-one-place` `the-pages-end-stays-on-the-title-line` `an-element-taken-out-gives-the-text-back` |
| RL-14 | a hidden title shows no element; the element’s words name the action; a tone is still said beside a state element that says nothing | `a-hidden-title-shows-no-element` `the-action-takes-the-elements-words-once` `words-that-change-are-followed` `only-words-of-a-state-element-keep-the-tone` |
| RL-14 | a tone beside a state element has its shape or word | `a-tone-beside-a-state-element-is-seen-without-colour` |
| RL-14, RV-18 | an element given again or moved in a redraw stays or moves, with the focus and what was typed in a field | `a-field-given-again-keeps-what-was-typed` `a-field-given-another-place-moves-and-keeps-what-was-typed` `a-link-given-another-place-moves-without-a-field` |
| RL-14, RV-18 | an element that says nothing, neither in words nor by a name, is said to be missing, also where nobody can look into it | `an-element-with-nothing-to-say-is-missing` `a-state-element-with-nothing-to-say-is-missing` `a-closed-element-without-a-name-is-missing` `an-element-named-for-assistive-technology-is-not-missing` `a-closed-element-with-a-name-is-not-missing` |
| RL-14, RV-18 | an element beside the title that the page marks as decoration needs no words, each for itself; a title is never decoration | `a-decoration-needs-no-words` `an-image-with-an-empty-alt-is-decoration` `a-mark-of-decoration-taken-away` `a-mark-on-one-of-two-silent-elements-is-not-enough` `a-title-is-no-decoration` |
| RL-14, RV-18 | an address for the title beside an element in its place is not used | `a-link-beside-a-title-element-is-not-used` |
| RL-11, RL-14 | beside an element of the page a refused address is refused all the same, and a link that is absent is no refusal | `a-refused-action-beside-an-element-says-so` `a-script-address-beside-an-element-is-no-link` `null-beside-an-element-is-no-refusal` |
| RL-14 | one element for two places, a tag not defined yet | Not graded: no case yet |
| RL-14 | the addresses, names, sizes and colours of the page’s elements | Not graded: the page’s duty |
| RL-13 | `end` on the title's line as long as all that stands on that line fits there whole, at every width, when the note wraps and from right to left; below when it doesn't, whole and without sideways scrolling; read and told as RL-2 says | `end-stays-on-the-title-line-when-the-note-wraps` `the-pages-end-stays-on-the-title-line` `an-end-too-long-goes-below-whole` `end-beside-the-title-in-a-wide-row` `end-on-the-title-line-from-right-to-left` |
| RL-13 | the state word, or the page's element in its place, stands on the title's line between the title and `end`, and counts for what fits there | `state-and-end-stay-on-the-title-line` `an-end-that-does-not-fit-beside-the-state-goes-below` `an-end-that-does-not-fit-beside-the-pages-state-goes-below` |
| RL-2 | a tile reads label, value, partial count, then note, and `link` comes before `link-refused` before `href` | `tile/partial-count-and-note-stand-outside-the-link` `tile/link-comes-before-link-refused-and-href` `tile/link-refused-comes-before-href` |
| RL-15 | a tile takes `link`, `href` and `link-refused` | `tile/a-tile-opens-by-href` `tile/a-link-object-opens` `tile/a-link-as-a-text-opens` `tile/a-link-of-false-is-refused` `tile/an-absent-link-is-no-link` |
| RL-15 | addresses that may not be linked, where a link leads and a flag (RV-6 to RV-8) | `tile/a-script-address-is-refused` `tile/a-mail-address-is-refused` `tile/a-data-address-is-refused` `tile/an-address-with-a-user-name-is-refused` `tile/a-link-object-with-a-script-address-is-refused` `tile/a-link-object-with-a-user-name-is-refused` `tile/another-origin-is-seen-and-read` `tile/a-flagged-link-says-so` |
| RL-15 | the name: label, colon, value as shown (its bound and basis: RL-18), tone word last | `tile/the-name-takes-the-whole-value` `tile/a-value-with-a-unit` `tile/the-tone-word-comes-last` `tile/markup-in-label-and-value-stays-text` |
| RL-15 | a missing label is said in the name | `tile/a-missing-label-is-said-in-the-name` |
| RL-15 | partial count and note outside the link, read after it | `tile/partial-count-and-note-stand-outside-the-link` |
| RL-15 | a missing or hidden value has no link | `tile/a-missing-value-has-no-link` `tile/an-unknown-value-has-no-link` `tile/a-hidden-value-has-no-link` `tile/a-value-with-hidden-true-has-no-link` |
| RL-15 | a zero is a value | `tile/a-zero-opens-when-the-page-gives-a-link` `tile/a-zero-without-a-link` |
| RL-15 | a press on the rest of the tile, no script, nothing else covered; 24 by 24 | `tile/presses-on-a-tile-follow-its-link-or-nothing` `tile/a-link-in-the-note-is-pressed-as-itself` `tile/a-button-in-an-element-without-a-box-gets-its-press` |
| RL-15 | seen to open without pointing and not by colour alone; no other tile looks like one | `tile/a-tile-that-opens-is-told-apart` `tile/a-tile-without-a-link-looks-like-none` |
| RL-15, RV-16 | set, taken away or refused later, in place | `tile/an-address-set-later` `tile/an-address-taken-away-later` `tile/a-refusal-set-later` `tile/a-link-of-false-set-later` `tile/a-value-hidden-later` |
| RL-15, RV-16 | the focus stays on the same tile's link, and goes to the part when the link goes | `tile/the-focus-stays-on-the-same-link-over-a-redraw` `tile/the-focus-leaves-a-refused-link` `tile/the-focus-leaves-a-link-taken-away` `tile/the-focus-leaves-a-link-that-goes-and-not-for-the-note` `tile/the-focus-stays-on-the-link-inside-a-shadow-root-of-the-page` |
| RL-16 | a child with `slot="note"` is the page's element, several in their order | `tile/an-element-in-the-note` `tile/two-elements-in-the-note-in-order` `tile/a-note-element-with-nothing-to-say-is-missing` |
| RL-16, RV-18 | a link or a button of the page in the note is the page's very element, also after a redraw | `tile/a-link-in-the-note-is-pressed-as-itself` `tile/a-button-in-an-element-without-a-box-gets-its-press` `tile/the-focus-leaves-a-link-that-goes-and-not-for-the-note` |
| RV-4 | a hidden value gives no partial count, also one that was in sight before | `tile/a-value-hidden-later` |
| RV-16 | a refused link and a hidden title of a row take effect at once | `current/a-link-refused-later-leaves-the-mark-on-the-row` `current/a-title-hidden-later-leaves-the-mark-on-the-row` `hidden-title-set-later` `a-title-hidden-later-loses-its-link` |
| RV-16 | a group draws again in place, says nothing, and the focus stays on the same row’s link; a hidden heading is gone at once | `list/a-group-drawn-anew-keeps-the-focus-on-its-row` `list/a-group-heading-hidden-later-goes-at-once` `list/a-group-heading-hidden-later-by-hidden-true-goes-at-once` |
| RV-1, RV-16 | a heading hidden from the start, in both forms; shown again once nothing hides it; the last of several changes counts | `list/a-group-heading-hidden-from-the-start-by-a-reason` `list/a-group-heading-hidden-from-the-start-by-hidden-true` `list/a-group-heading-hidden-and-then-shown-again` `list/a-group-heading-set-twice` `list/a-group-heading-set-while-hidden-stays-unsaid` `list/a-group-heading-set-while-hidden-is-shown-afterwards` `list/a-group-heading-set-twice-while-hidden-stays-unsaid` |
| RL-16 | a hidden or refused value leaves the note element | `tile/a-hidden-value-leaves-the-note-element` `tile/a-refused-value-link-leaves-a-link-in-the-note` `tile/a-link-in-the-note-where-the-value-opens-nothing` |
| RL-16 | a note element that the page takes out of that place stays in the document | `tile/an-element-that-leaves-the-note-stays-in-the-document` |
| RL-15 | the part sends no event of its own | Not graded: that no event is sent under any name cannot be observed |
| RL-17 | the current row is told so on the title's link, and never on the action's | `current/a-current-row-is-marked-on-its-link` `current/the-action-link-is-not-marked` |
| RL-17 | without a link of its own on the title, the row itself carries it, and the page's element is not changed | `current/a-current-row-without-a-link` `current/without-a-title-link-the-row-is-marked-and-not-the-action` `current/a-refused-title-link-marks-the-row` `current/a-title-element-is-left-as-it-is` `current/a-current-row-with-a-hidden-title` |
| RL-17 | seen without colour; a row that isn't current has neither | `current/a-current-row-is-marked-on-its-link` `current/a-current-row-without-a-link` `current/current-taken-away-later` |
| RL-17 | given, taken away and moved in place: nothing said, no focus moved, nothing scrolled, no event, no selection | `current/a-current-row-is-marked-on-its-link` `current/current-given-later` `current/current-taken-away-later` `current/current-moved-to-another-row` |
| RL-17 | a link that comes or goes moves the mark, and it stands in one place only | `current/a-link-that-comes-later-takes-the-mark` `current/a-link-taken-away-leaves-the-mark-on-the-row` `current/a-link-refused-later-leaves-the-mark-on-the-row` `current/a-title-hidden-later-leaves-the-mark-on-the-row` |
| RL-17 | two current rows are both shown and the developer is told | `current/two-current-rows-are-both-shown` `current/a-second-current-row-that-comes-later` `current/two-current-rows-in-one-group-are-both-shown` |
| RL-17 | each list on a page has its own current row | `current/each-list-has-its-own-current-row` |
| RL-17 | a row in a group is marked as any row, and the mark moves from one group to another | `current/current-moves-from-a-row-of-one-group-to-a-row-of-another` |
| RL-17 | the text `false` is not current; rows that say it are not counted | `current/current-of-false-is-not-current` `current/current-of-true-turned-into-false` `current/several-rows-of-false-open-none` `current/one-row-open-among-rows-of-false` |
| RL-17 | any other text is current | `current/current-with-any-other-text-is-current` |
| RL-17 | the property is written back to the attribute | `current/the-property-set-to-true` `current/the-property-set-to-true-over-false` `current/the-property-set-to-false` |
| RL-17 | giving, taking away and moving it moves no word, and the sign or edge is seen whole, in the row's own padding or beside the row | `current/no-word-moves-in-a-padded-list-that-cuts-off` `current/no-word-moves-without-padding-where-nothing-is-cut-off` `current/current-taken-away-moves-no-word` `current/current-moved-moves-no-word` |
| RL-17 | only in a list that cuts off and whose rows have no padding do the open row's words give way, and the developer is told once for the list | `current/without-padding-in-a-list-that-cuts-off-only-the-open-row-gives-way` |
| RL-17 | the open row lies no higher than any other row: what the page lays above it is seen there and takes the press | `current/a-menu-of-the-row-before-lies-over-the-open-row` `current/a-heading-that-stays-lies-over-the-open-row` |
| RV-18 | where the title's link is refused, an element that is a link, holds one or cannot be looked into is not shown, also when the link comes into it later | `a-refused-link-does-not-come-back-in-an-element` `a-refusal-that-comes-later-takes-the-element-out` `an-element-that-holds-a-link-is-kept-out-too` `a-closed-element-beside-a-refused-link-is-kept-out` `an-element-that-gets-a-link-later-is-kept-out` |
| RV-2 | a hidden title has no link, in both forms of hidden | `a-hidden-title-has-no-link` `a-title-with-hidden-true-has-no-link` |
| RV-16 | a row draws again in place, and the focus stays on its link | `the-focus-stays-on-the-same-row-over-a-redraw` |
| RV-10, RL-14 | a text that looks like markup stays text | `a-text-of-markup-stays-text` |
| RV-2 | a row with a hidden title has no tone; a title missing for another reason keeps it | `only-a-hidden-title-takes-the-row-tone` `a-tone-of-state-words-stays-beside-a-hidden-title` |
| RL-4 | state words of the page, as `state` or an element in that slot, keep the tone beside a hidden title; other words of the page don't, nor does an element that says nothing | `only-a-hidden-title-takes-the-row-tone` `a-tone-of-state-words-stays-beside-a-hidden-title` `only-words-of-a-state-element-keep-the-tone` |
| RL-18 | a tile, and a row whose `end` is a number, say the bound before the number and the basis after it; unknown words are said to be unreadable | `figure/bound-at-least` `figure/bound-at-most` `figure/basis-estimated` `figure/basis-assumed` `figure/basis-median` `figure/basis-mean` `figure/a-bound-that-is-unknown` `figure/a-basis-that-is-unknown` `figure/a-row-with-a-bound-alone` `figure/a-row-with-a-basis-beside-a-link` `figure/a-row-whose-end-is-below-zero-and-has-a-part` |
| RL-18 | `over` is a length of one whole unit or two days; what is neither is said to be unreadable | `figure/over-one-hour` `figure/over-hours` `figure/over-one-day` `figure/over-days` `figure/over-one-week` `figure/over-weeks` `figure/over-one-month` `figure/over-months` `figure/over-one-year` `figure/over-years` `figure/over-two-days` `figure/over-the-same-day-twice` `figure/over-the-turn-of-a-year` `figure/over-a-mix-is-unreadable` `figure/over-zero-is-unreadable` `figure/over-a-negative-length-is-unreadable` `figure/over-a-start-after-its-end-is-unreadable` `figure/over-a-day-that-does-not-exist-is-unreadable` `figure/a-row-with-a-span-alone` |
| RL-18 | `as-of` is the age of the count, in full with `full`; a set’s Data State adds none to a tile | `figure/as-of-fresh` `figure/as-of-old` `figure/as-of-very-old-says-the-day` `figure/as-of-an-age-is-cut-not-rounded` `figure/as-of-under-a-minute-ahead-is-now` `figure/as-of-more-than-a-minute-ahead` `figure/as-of-without-a-zone` `figure/as-of-a-day-alone` `figure/as-of-a-day-that-does-not-exist` `figure/as-of-empty` `figure/as-of-counts-on` `figure/as-of-ahead-gets-known-by-itself` `figure/as-of-in-full` `figure/full-on-another-day-says-the-day` `figure/full-without-as-of-adds-nothing` `figure/full-with-a-moment-that-tells-nothing` `figure/a-tile-without-a-moment-of-its-own-says-none` `figure/a-tile-with-a-moment-of-its-own-says-its-own` `figure/full-set-later-changed-and-taken-away` |
| RL-18 | a forecast: the likely day as the value, then the range and when it was made; near and far moments, the reader’s zone, never today or tomorrow | `figure/a-moment-set-later-changed-and-taken-away` `figure/a-forecast-set-later-changed-and-taken-away` `figure/a-forecast-of-a-day` `figure/a-forecast-without-from-and-to` `figure/a-forecast-with-a-from-alone` `figure/a-forecast-with-a-to-alone` `figure/a-moment-less-than-two-days-away` `figure/a-near-moment-is-rounded-to-the-nearest-hour` `figure/a-later-moment-is-written-as-its-day` `figure/a-past-moment` `figure/a-range-on-one-day` `figure/a-range-wider-than-a-day` `figure/likely-outside-the-range` `figure/a-range-that-starts-after-its-end` `figure/a-likely-day-that-cannot-be-read` `figure/a-forecast-without-a-likely-day` `figure/a-forecast-without-the-day-it-was-made` `figure/a-forecast-with-its-other-settings` `figure/a-forecast-that-opens` `figure/a-moment-near-midnight-takes-the-readers-day` `figure/a-near-hour-is-the-readers` `figure/a-day-is-the-same-day-in-every-zone` `figure/a-forecast-of-moments-in-all-four-fields` `figure/a-forecast-of-moments-takes-the-readers-days` |
| RL-18 | `value`, and `end`, count beside `forecast`, and the developer is told | `figure/a-value-beside-a-forecast-counts` `figure/a-number-as-end-beside-a-forecast-counts` `figure/a-text-as-end-beside-a-forecast-counts` |
| RL-18 | on a row without `end` a forecast stands in its place, also when set later | `figure/a-forecast-on-a-row-without-an-end` `figure/a-forecast-set-later-on-a-row` |
| RL-18 | the order: number with bound, basis, partial count, span, range, age or day of the forecast; the note last in a tile, and in a row before state and `end`; only bound and basis in the link and its name | `figure/all-together-without-a-link` `figure/all-together-with-a-link` `figure/a-bound-alone-in-the-name` `figure/a-basis-alone-in-the-name` `figure/a-span-alone-stands-outside-the-link` `figure/an-age-alone-stands-outside-the-link` `figure/a-row-with-all-of-them` `figure/a-forecast-with-its-other-settings` `figure/a-forecast-that-opens` |
| RL-18 | without a setting nothing is added; each is followed when set, changed and taken away | `figure/nothing-given-adds-nothing` `figure/nothing-given-on-a-row-adds-nothing` `figure/a-bound-set-later-changed-and-taken-away` `figure/a-basis-set-later-changed-and-taken-away` `figure/a-span-set-later-changed-and-taken-away` `figure/a-moment-set-later-changed-and-taken-away` `figure/full-set-later-changed-and-taken-away` `figure/a-forecast-set-later-changed-and-taken-away` `figure/a-rows-settings-set-later-changed-and-taken-away` |
| RL-18 | nothing is added to a row whose `end` is a text or an element, or that has neither `end` nor a forecast, or that is in a story | `figure/a-row-whose-end-is-a-text` `figure/a-row-whose-end-is-an-element` `figure/a-row-without-an-end` `figure/a-row-in-a-story` |
| RL-18 | with a hidden value none is said anywhere; with a missing or unreadable one no bound and no basis, and `over` and `as-of` stay | `figure/a-hidden-value-says-none-of-them` `figure/a-value-hidden-later-takes-them-away` `figure/a-hidden-forecast-says-nothing-of-itself` `figure/a-missing-value-keeps-span-and-age` `figure/an-empty-value-has-no-bound-and-no-basis` `figure/a-likely-day-that-cannot-be-read` `figure/a-forecast-without-a-likely-day` |
| RL-18 | the part’s words and the platform’s forms follow the page’s language; right to left and 320 pixels show all, and the number is not the smaller one | `figure/a-page-in-de` `figure/a-page-in-ja` `figure/from-right-to-left` `figure/at-320-pixels` |
| RL-18 | a check of the page finds a tile that names no basis | Not graded: the work of a check of the page |

## Running them against an implementation

The implementation writes one binding: `render` maps to its tags and `observe` returns the values above. A runner drives
each case of the suite and judges it. A JavaScript implementation imports `recordListSuite` from
`@webeverything/conformance-vectors`. Presses, sizes and scrolling need a real browser; elsewhere report those cases as
not run.
