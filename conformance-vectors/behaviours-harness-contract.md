# Behaviours: cases

The rules BH-1 to BH-11 are on the [CustomAttribute](/plugs/customattribute/) page; they are a proposal. The cases are
in `behaviours.vectors.ts`.

A *behaviour* is an object that a registry makes for one attribute of one element. *Connected* means that the attribute
is on the element and the element is in the page.

Nothing in a case names a class or a registry of one build. A build, also a native one, passes through a small driver
that does the steps and returns the keys.

## The page of a case

The page is plain data: a tree of elements. An element has a name (`element`), its attributes as pairs of name and
value, in order, and its children. The root is the element `page`. The elements in `away` exist from the start but are
not in the page. The names of elements and attributes are made up; an element's name is how the case and the keys call
it, not an attribute that a behaviour could see.

## Behaviours

`behaviours` gives, for each behaviour the case names, what it does when it is called. Each behaviour is its own class.
Every behaviour also writes down each call (the key `calls`). The places where it can do something:

| In the data | When |
| --- | --- |
| `construction` | While the object is made. |
| `changed-first` | The call that tells the first value: old value `null`. |
| `changed-later` | A call that tells a change from one value to another. |
| `connected` | The connected call. |
| `disconnected` | The disconnected call. |

What it does there, in order: `set` sets an attribute of its own element; `remove` removes one; `takeOut` removes its
element from the page; `throws` raises an error that carries the behaviour's name in the case, so that the driver can
count it.

## Steps

**One wait** is the driver's script yielding once to work that is already queued (web: one `await null`). The **next
frame** is the first moment at which the platform is about to draw, asked for after the step (web: a
`requestAnimationFrame` callback; the driver goes on inside it). The keys of a case are read right after its last step,
which is always a `wait`, and before the next frame. Where a behaviour itself changes its element while it is called,
that is one more change: BH-8 counts one wait from there, so such a case waits twice.

| Step | What the driver does |
| --- | --- |
| `page` | Builds the page and keeps the elements of `away` aside. Always first. |
| `define` | Defines the name `name` for the behaviour `as`. With `given: class`, the class itself. With `given: loader`, a loader that does not answer until the case says so. What `define` throws is kept (the key `threw`). |
| `answer` | The loader of `name` answers: with the class of its behaviour (`with: class`), or with a failure of its own (`failure`). The step ends after the next frame has passed; with `ends: next-task` it ends in the next task and waits for no frame. The driver starts such a step right after a frame and notes whether another one passed before the keys were read; if one did, it reports the case as incomplete, never as passed. |
| `wait` | One wait. |
| `insert` | Puts the element `element`, which was never in the page, at the end of `into`. |
| `take-out` | Removes the element from the page. |
| `put-back` | Puts an element that was taken out at the end of `into`. |
| `move` | Moves the element to the end of `into` in one operation of the ordinary kind. |
| `move-before` | Moves it to the end of `into` with the operation that keeps an element connected (web: `moveBefore`). |
| `set-attribute` | Sets the attribute `name` of `element` to `value`. |
| `remove-attribute` | Removes it. |
| `go` | Does the steps of `steps` in order with no wait between them. |

A driver that cannot do a step reports the case as incomplete and names the step.

## What a driver returns

An **object** is named by its behaviour, `@`, the element it read at its first call, `/` and a count: `A@e1/2` is the
second object of `A` that first read `e1`. Objects are told apart by their identity, not by what they read. Keys that
are maps are compared with their members in any order.

A **call** is listed as `["changed", old, new, reads]`, `["connected", reads]` or `["disconnected", reads]`. `reads` is
what the object read of itself during that call: the name of its element, the name of its attribute and the attribute's
value (web: `ownerElement`, `name`, `value`); `null` for one it did not get.

| Key | What is read |
| --- | --- |
| `calls` | For each object, all its calls in order, each listed. In a disconnected call that follows the removal of the attribute, `reads` is `null`: nothing is asked of it. The one call that a removal itself may make before that disconnected call, with `null` as the new value, is not listed; a `null` told at any other time, or after it, is. A removal while the element is away makes no disconnected call, and that call is not listed either. |
| `comings` | For each object that had a connected or disconnected call, those two kinds of call by name, in order. |
| `state` | For each object that had one of those: the kind of its last one, and whether they came in turn, starting with connected. |
| `net` | For each object that was told a value from the last `go` step on, to the end of the case, in a later step such as `put-back` too: the old value of the first of those calls, the new value of the last, and whether each old value was the new value of the call before. One call for a whole go and one call for each change give the same. |
| `kept` | For each object with two calls or more: at its first call it writes a value into a field of its own; whether every later call found that value there. |
| `toldAtReturn` | For each object that had a connected call after a disconnected one: the new value of the last value call made before the last such connected call. One call for several changes and one call for each give the same, and so does a call made while the element is away. |
| `made` | For each behaviour, how many times an object of it was made (its constructor ran). |
| `reported` | For each behaviour, how many errors that carry its name reached the page's error handling (web: the `error` event of the window). |
| `threw` | One entry for each `define` step, in order: `null`, or the name of the kind of error that was thrown (web: `SyntaxError`, `NotSupportedError`). |
| `asked` | For each name, how often its loader was asked. |
| `told` | For each name, how often the developer was told that it could not be loaded: the larger of the number of console warnings and errors that name it and the number of errors reported to the page that carry the loader's failure. A build that tells in another way says which, and the driver counts there. |

A map holds only the entries that have something: no object, behaviour or name is listed with nothing, or with zero.

A case with a key that a driver cannot read is reported as incomplete, with the name of each such key, and never as
passed. A driver never takes a build's word for what it did without comparing it with what is on the page.

## Left open

- With `move`, `move-before` and several changes in one go, whether a behaviour hears each step, or only what is left at
  the end. The keys `state` and `net` read the same either way.
- Whether a change made while the element is away is told at once or when it comes back; only its place before the
  next connected call is asked.
- The order of calls between two objects.
- How a loader is given, and how the developer is told.

A build with no registry that refuses a name with a colon, as the native proposal does, fails
`bh-10/a-name-with-a-colon`. A build that has no loaders reports the cases with a `loader` step as incomplete.

## Faulty samples

Each sample is a build that is wrong in one way. It fails the named keys of the named cases, and passes every case for
which it has no line.

| Faulty sample | Case | Keys |
|---|---|---|
| makes a new object at each change | `bh-1/one-object-over-several-changes` | `made` `calls` |
| makes a new object at each change | `bh-4/out-and-back-in-one-go` | `state` `made` `net` |
| makes a new object at each change | `bh-4/a-container-out-and-back` | `made` `kept` `calls` |
| makes a new object at each change | `bh-5/kept-after-out-and-in` | `made` `kept` `calls` |
| makes a new object at each change | `bh-5/kept-after-a-move` | `state` `made` `kept` `net` |
| makes a new object at each change | `bh-5/kept-after-move-before` | `state` `made` `kept` `net` |
| makes a new object at each change | `bh-6/a-change-tells-old-and-new` | `calls` |
| makes a new object at each change | `bh-6/several-changes-in-one-go` | `made` `net` |
| makes a new object at each change | `bh-6/changed-while-away` | `calls` |
| makes a new object at each change | `bh-6/two-changes-while-away-in-one-go` | `state` `net` `toldAtReturn` |
| makes a new object at each change | `bh-6/an-empty-value-is-a-value` | `calls` |
| makes a new object at each change | `bh-7/removed-then-silence` | `calls` |
| makes a new object at each change | `bh-9/the-first-value-call-throws` | `reported` `calls` |
| makes a new object at each change | `bh-9/a-later-value-call-throws` | `reported` `calls` |
| makes a new object at each change | `bh-9/connected-throws` | `reported` `calls` |
| makes a new object at each change | `bh-9/disconnected-throws` | `calls` |
| makes a new object at each change | `bh-9/disconnected-throws-at-a-removal` | `calls` |
| makes a new object at each change | `bh-11/a-failed-load-is-told-once` | `made` `calls` |
| makes one object for all elements of a name | `bh-1/the-same-name-on-two-elements` | `made` `calls` |
| makes one object for all elements of a name | `bh-2/an-element-with-children-comes-later` | `made` `calls` |
| makes one object for all elements of a name | `bh-9/a-constructor-throws-on-the-first-pass` | `made` `reported` `calls` |
| makes one object for all elements of a name | `bh-9/the-first-value-call-throws` | `calls` |
| makes one object for all elements of a name | `bh-9/a-later-value-call-throws` | `calls` |
| makes one object for all elements of a name | `bh-9/connected-throws` | `calls` |
| makes one object for all elements of a name | `bh-9/disconnected-throws` | `calls` |
| makes one object for all elements of a name | `bh-9/removes-its-own-attribute` | `made` `calls` |
| makes one object for all elements of a name | `bh-9/takes-its-element-out` | `made` `calls` |
| makes one object for all elements of a name | `bh-10/the-same-name-twice` | `made` |
| makes one object for all elements of a name | `bh-11/once-for-three-elements` | `made` `calls` |
| makes one object for all elements of a name | `bh-11/an-element-that-comes-after-the-load` | `made` `calls` |
| makes one object for all elements of a name | `bh-9/a-constructor-throws-in-an-element-that-comes` | `made` `calls` |
| makes one object for all elements of a name | `bh-11/a-late-answer-leaves-the-name-with-the-class` | `made` `calls` |
| makes one object for all elements of a name | `bh-11/an-element-that-comes-while-it-loads` | `made` `calls` |
| gives an element one behaviour only | `bh-1/two-names-on-one-element` | `made` `calls` |
| gives an element one behaviour only | `bh-7/removed-while-away` | `calls` |
| gives an element one behaviour only | `bh-9/a-constructor-throws-on-the-first-pass` | `made` `calls` |
| gives an element one behaviour only | `bh-9/a-constructor-that-threw-is-not-tried-again` | `made` `calls` |
| gives an element one behaviour only | `bh-9/the-first-value-call-throws` | `calls` |
| gives an element one behaviour only | `bh-9/a-later-value-call-throws` | `calls` |
| gives an element one behaviour only | `bh-9/connected-throws` | `calls` |
| gives an element one behaviour only | `bh-9/disconnected-throws` | `calls` |
| gives an element one behaviour only | `bh-9/adds-another-attribute` | `made` `calls` |
| gives an element one behaviour only | `bh-9/removes-a-neighbour-that-is-on` | `made` `calls` |
| gives an element one behaviour only | `bh-9/removes-an-attribute-that-stands-before-it` | `made` `calls` |
| gives an element one behaviour only | `bh-9/takes-its-element-out` | `made` `calls` |
| gives an element one behaviour only | `bh-10/the-same-class-twice` | `made` |
| gives an element one behaviour only | `bh-9/a-constructor-throws-in-an-element-that-comes` | `made` `calls` |
| misses what was there before the definition | `bh-1/one-object-over-several-changes` | `made` `calls` |
| misses what was there before the definition | `bh-1/two-names-on-one-element` | `made` `calls` |
| misses what was there before the definition | `bh-1/the-same-name-on-two-elements` | `made` `calls` |
| misses what was there before the definition | `bh-2/element-first` | `made` `calls` |
| misses what was there before the definition | `bh-2/deep-in-a-page-that-was-there` | `made` `calls` |
| misses what was there before the definition | `bh-3/while-disconnected` | `calls` |
| misses what was there before the definition | `bh-4/in-out-in-and-out-again` | `calls` |
| misses what was there before the definition | `bh-4/out-and-back-in-one-go` | `state` `made` `net` |
| misses what was there before the definition | `bh-4/an-element-that-never-comes-into-the-page` | `comings` |
| misses what was there before the definition | `bh-4/a-container-out-and-back` | `made` `kept` `calls` |
| misses what was there before the definition | `bh-5/kept-after-out-and-in` | `made` `kept` `calls` |
| misses what was there before the definition | `bh-5/kept-after-a-move` | `state` `made` `kept` `net` |
| misses what was there before the definition | `bh-5/kept-after-move-before` | `state` `made` `kept` `net` |
| misses what was there before the definition | `bh-5/removed-and-set-again` | `made` `calls` |
| misses what was there before the definition | `bh-5/removed-and-set-again-in-one-go` | `made` `calls` |
| misses what was there before the definition | `bh-6/a-change-tells-old-and-new` | `calls` |
| misses what was there before the definition | `bh-6/several-changes-in-one-go` | `made` `net` |
| misses what was there before the definition | `bh-6/changed-while-away` | `calls` |
| misses what was there before the definition | `bh-6/two-changes-while-away-in-one-go` | `state` `net` `toldAtReturn` |
| misses what was there before the definition | `bh-6/an-empty-value-is-a-value` | `calls` |
| misses what was there before the definition | `bh-7/removed-then-silence` | `calls` |
| misses what was there before the definition | `bh-7/removed-while-away` | `made` `calls` |
| misses what was there before the definition | `bh-8/a-removal-after-one-wait` | `calls` |
| misses what was there before the definition | `bh-9/a-constructor-throws-on-the-first-pass` | `made` `reported` `calls` |
| misses what was there before the definition | `bh-9/a-constructor-that-threw-is-not-tried-again` | `made` `reported` `calls` |
| misses what was there before the definition | `bh-9/disconnected-throws-at-a-removal` | `reported` `calls` |
| misses what was there before the definition | `bh-9/removes-a-neighbour-that-is-on` | `made` `calls` |
| misses what was there before the definition | `bh-9/takes-its-element-out` | `made` `calls` |
| misses what was there before the definition | `bh-10/a-name-with-neither-hyphen-nor-colon` | `made` |
| misses what was there before the definition | `bh-10/a-capital-letter` | `made` |
| misses what was there before the definition | `bh-10/an-empty-name` | `made` |
| misses what was there before the definition | `bh-10/the-same-name-twice` | `made` |
| misses what was there before the definition | `bh-10/the-same-class-twice` | `made` |
| misses what was there before the definition | `bh-10/a-name-with-a-colon` | `made` `calls` |
| misses what was there before the definition | `bh-11/asked-only-for-a-name-in-the-page` | `asked` |
| misses what was there before the definition | `bh-11/once-for-three-elements` | `asked` `made` `calls` |
| misses what was there before the definition | `bh-11/an-element-that-comes-after-the-load` | `asked` `made` `calls` |
| misses what was there before the definition | `bh-11/a-failed-load-is-told-once` | `asked` `made` `calls` |
| misses what was there before the definition | `bh-11/a-class-given-while-the-loader-waits` | `asked` `made` `calls` |
| misses what was there before the definition | `bh-11/starts-before-the-next-frame` | `made` `calls` |
| misses what was there before the definition | `bh-11/a-late-answer-leaves-the-name-with-the-class` | `asked` `made` `calls` |
| misses what was there before the definition | `bh-11/an-element-that-comes-while-it-loads` | `made` `calls` |
| misses what comes after the definition | `bh-2/definition-first` | `made` `calls` |
| misses what comes after the definition | `bh-2/an-element-with-children-comes-later` | `made` `calls` |
| misses what comes after the definition | `bh-9/the-first-value-call-throws` | `reported` `calls` |
| misses what comes after the definition | `bh-9/a-later-value-call-throws` | `reported` `calls` |
| misses what comes after the definition | `bh-9/connected-throws` | `reported` `calls` |
| misses what comes after the definition | `bh-9/disconnected-throws` | `reported` `calls` |
| misses what comes after the definition | `bh-9/removes-its-own-attribute` | `made` `calls` |
| misses what comes after the definition | `bh-9/adds-another-attribute` | `made` `calls` |
| misses what comes after the definition | `bh-9/removes-an-attribute-that-stands-before-it` | `made` `calls` |
| misses what comes after the definition | `bh-10/the-same-name-twice` | `made` |
| misses what comes after the definition | `bh-10/a-class-takes-the-place-of-a-loader` | `made` |
| misses what comes after the definition | `bh-11/an-element-that-comes-after-the-load` | `made` `calls` |
| misses what comes after the definition | `bh-9/a-constructor-throws-in-an-element-that-comes` | `made` `reported` `calls` |
| misses what comes after the definition | `bh-11/a-late-answer-leaves-the-name-with-the-class` | `made` `calls` |
| misses what comes after the definition | `bh-11/asked-when-the-first-element-comes` | `asked` `made` `calls` |
| misses what comes after the definition | `bh-11/an-element-that-comes-while-it-loads` | `made` `calls` |
| does not look inside an element that comes | `bh-2/an-element-with-children-comes-later` | `made` `calls` |
| does not look inside an element that comes | `bh-9/the-first-value-call-throws` | `reported` `calls` |
| does not look inside an element that comes | `bh-9/a-later-value-call-throws` | `reported` `calls` |
| does not look inside an element that comes | `bh-9/connected-throws` | `reported` `calls` |
| does not look inside an element that comes | `bh-9/disconnected-throws` | `reported` `calls` |
| does not look inside an element that comes | `bh-9/removes-its-own-attribute` | `made` `calls` |
| does not look inside an element that comes | `bh-9/a-constructor-throws-in-an-element-that-comes` | `made` `reported` `calls` |
| does not notice an attribute set later | `bh-2/an-attribute-set-later` | `made` `calls` |
| does not notice an attribute set later | `bh-5/removed-and-set-again` | `made` `calls` |
| does not notice an attribute set later | `bh-5/removed-and-set-again-in-one-go` | `made` `calls` |
| does not notice an attribute set later | `bh-9/removes-a-neighbour-that-is-on` | `made` `calls` |
| does not notice an attribute set later | `bh-9/takes-its-element-out` | `made` `calls` |
| looks only at the children of the page | `bh-2/deep-in-a-page-that-was-there` | `made` `calls` |
| looks only at the children of the page | `bh-4/a-container-out-and-back` | `made` `kept` `calls` |
| reads the value from the first time | `bh-1/one-object-over-several-changes` | `calls` |
| reads the value from the first time | `bh-4/a-container-out-and-back` | `calls` |
| reads the value from the first time | `bh-5/kept-after-out-and-in` | `calls` |
| reads the value from the first time | `bh-6/a-change-tells-old-and-new` | `calls` |
| reads the value from the first time | `bh-6/changed-while-away` | `calls` |
| reads the value from the first time | `bh-6/an-empty-value-is-a-value` | `calls` |
| reads the value from the first time | `bh-7/removed-then-silence` | `calls` |
| reads the value from the first time | `bh-9/the-first-value-call-throws` | `calls` |
| reads the value from the first time | `bh-9/a-later-value-call-throws` | `calls` |
| reads the value from the first time | `bh-9/connected-throws` | `calls` |
| reads the value from the first time | `bh-9/disconnected-throws` | `calls` |
| reads the value from the first time | `bh-9/disconnected-throws-at-a-removal` | `calls` |
| reads the value from the first time | `bh-11/a-failed-load-is-told-once` | `calls` |
| cannot read its element while it is away | `bh-3/while-disconnected` | `calls` |
| cannot read its element while it is away | `bh-4/in-out-in-and-out-again` | `calls` |
| cannot read its element while it is away | `bh-4/a-container-out-and-back` | `calls` |
| cannot read its element while it is away | `bh-5/kept-after-out-and-in` | `calls` |
| cannot read its element while it is away | `bh-6/changed-while-away` | `calls` |
| cannot read its element while it is away | `bh-7/removed-then-silence` | `calls` |
| cannot read its element while it is away | `bh-7/removed-while-away` | `calls` |
| cannot read its element while it is away | `bh-9/a-constructor-that-threw-is-not-tried-again` | `calls` |
| cannot read its element while it is away | `bh-9/the-first-value-call-throws` | `calls` |
| cannot read its element while it is away | `bh-9/a-later-value-call-throws` | `calls` |
| cannot read its element while it is away | `bh-9/connected-throws` | `calls` |
| cannot read its element while it is away | `bh-9/disconnected-throws` | `calls` |
| cannot read its element while it is away | `bh-9/takes-its-element-out` | `calls` |
| gives no element in the first call | `bh-1/one-object-over-several-changes` | `calls` |
| gives no element in the first call | `bh-1/two-names-on-one-element` | `calls` |
| gives no element in the first call | `bh-1/the-same-name-on-two-elements` | `calls` |
| gives no element in the first call | `bh-2/element-first` | `calls` |
| gives no element in the first call | `bh-2/definition-first` | `calls` |
| gives no element in the first call | `bh-2/an-element-with-children-comes-later` | `calls` |
| gives no element in the first call | `bh-2/an-attribute-set-later` | `calls` |
| gives no element in the first call | `bh-2/deep-in-a-page-that-was-there` | `calls` |
| gives no element in the first call | `bh-3/while-disconnected` | `calls` |
| gives no element in the first call | `bh-4/in-out-in-and-out-again` | `calls` |
| gives no element in the first call | `bh-4/out-and-back-in-one-go` | `state` `net` |
| gives no element in the first call | `bh-4/an-element-that-never-comes-into-the-page` | `comings` |
| gives no element in the first call | `bh-4/a-container-out-and-back` | `kept` `calls` |
| gives no element in the first call | `bh-5/kept-after-out-and-in` | `kept` `calls` |
| gives no element in the first call | `bh-5/kept-after-a-move` | `state` `kept` `net` |
| gives no element in the first call | `bh-5/kept-after-move-before` | `state` `kept` `net` |
| gives no element in the first call | `bh-5/removed-and-set-again` | `calls` |
| gives no element in the first call | `bh-5/removed-and-set-again-in-one-go` | `calls` |
| gives no element in the first call | `bh-6/a-change-tells-old-and-new` | `calls` |
| gives no element in the first call | `bh-6/several-changes-in-one-go` | `net` |
| gives no element in the first call | `bh-6/changed-while-away` | `calls` |
| gives no element in the first call | `bh-6/two-changes-while-away-in-one-go` | `state` `net` `toldAtReturn` |
| gives no element in the first call | `bh-6/an-empty-value-is-a-value` | `calls` |
| gives no element in the first call | `bh-7/removed-then-silence` | `calls` |
| gives no element in the first call | `bh-7/removed-while-away` | `calls` |
| gives no element in the first call | `bh-8/a-removal-after-one-wait` | `calls` |
| gives no element in the first call | `bh-9/a-constructor-throws-on-the-first-pass` | `calls` |
| gives no element in the first call | `bh-9/a-constructor-that-threw-is-not-tried-again` | `calls` |
| gives no element in the first call | `bh-9/the-first-value-call-throws` | `calls` |
| gives no element in the first call | `bh-9/a-later-value-call-throws` | `calls` |
| gives no element in the first call | `bh-9/connected-throws` | `calls` |
| gives no element in the first call | `bh-9/disconnected-throws` | `calls` |
| gives no element in the first call | `bh-9/disconnected-throws-at-a-removal` | `calls` |
| gives no element in the first call | `bh-9/removes-its-own-attribute` | `calls` |
| gives no element in the first call | `bh-9/adds-another-attribute` | `calls` |
| gives no element in the first call | `bh-9/removes-a-neighbour-that-is-on` | `calls` |
| gives no element in the first call | `bh-9/removes-an-attribute-that-stands-before-it` | `calls` |
| gives no element in the first call | `bh-9/takes-its-element-out` | `calls` |
| gives no element in the first call | `bh-10/a-name-with-a-colon` | `calls` |
| gives no element in the first call | `bh-11/once-for-three-elements` | `calls` |
| gives no element in the first call | `bh-11/an-element-that-comes-after-the-load` | `calls` |
| gives no element in the first call | `bh-11/a-failed-load-is-told-once` | `calls` |
| gives no element in the first call | `bh-11/a-class-given-while-the-loader-waits` | `calls` |
| gives no element in the first call | `bh-9/a-constructor-throws-in-an-element-that-comes` | `calls` |
| gives no element in the first call | `bh-11/starts-before-the-next-frame` | `calls` |
| gives no element in the first call | `bh-11/a-late-answer-leaves-the-name-with-the-class` | `calls` |
| gives no element in the first call | `bh-11/asked-when-the-first-element-comes` | `calls` |
| gives no element in the first call | `bh-11/an-element-that-comes-while-it-loads` | `calls` |
| gives no name | `bh-1/one-object-over-several-changes` | `calls` |
| gives no name | `bh-1/two-names-on-one-element` | `calls` |
| gives no name | `bh-1/the-same-name-on-two-elements` | `calls` |
| gives no name | `bh-2/element-first` | `calls` |
| gives no name | `bh-2/definition-first` | `calls` |
| gives no name | `bh-2/an-element-with-children-comes-later` | `calls` |
| gives no name | `bh-2/an-attribute-set-later` | `calls` |
| gives no name | `bh-2/deep-in-a-page-that-was-there` | `calls` |
| gives no name | `bh-3/while-disconnected` | `calls` |
| gives no name | `bh-4/in-out-in-and-out-again` | `calls` |
| gives no name | `bh-4/a-container-out-and-back` | `calls` |
| gives no name | `bh-5/kept-after-out-and-in` | `calls` |
| gives no name | `bh-5/removed-and-set-again` | `calls` |
| gives no name | `bh-5/removed-and-set-again-in-one-go` | `calls` |
| gives no name | `bh-6/a-change-tells-old-and-new` | `calls` |
| gives no name | `bh-6/changed-while-away` | `calls` |
| gives no name | `bh-6/an-empty-value-is-a-value` | `calls` |
| gives no name | `bh-7/removed-then-silence` | `calls` |
| gives no name | `bh-7/removed-while-away` | `calls` |
| gives no name | `bh-8/a-removal-after-one-wait` | `calls` |
| gives no name | `bh-9/a-constructor-throws-on-the-first-pass` | `calls` |
| gives no name | `bh-9/a-constructor-that-threw-is-not-tried-again` | `calls` |
| gives no name | `bh-9/the-first-value-call-throws` | `calls` |
| gives no name | `bh-9/a-later-value-call-throws` | `calls` |
| gives no name | `bh-9/connected-throws` | `calls` |
| gives no name | `bh-9/disconnected-throws` | `calls` |
| gives no name | `bh-9/disconnected-throws-at-a-removal` | `calls` |
| gives no name | `bh-9/removes-its-own-attribute` | `calls` |
| gives no name | `bh-9/adds-another-attribute` | `calls` |
| gives no name | `bh-9/removes-a-neighbour-that-is-on` | `calls` |
| gives no name | `bh-9/removes-an-attribute-that-stands-before-it` | `calls` |
| gives no name | `bh-9/takes-its-element-out` | `calls` |
| gives no name | `bh-10/a-name-with-a-colon` | `calls` |
| gives no name | `bh-11/once-for-three-elements` | `calls` |
| gives no name | `bh-11/an-element-that-comes-after-the-load` | `calls` |
| gives no name | `bh-11/a-failed-load-is-told-once` | `calls` |
| gives no name | `bh-11/a-class-given-while-the-loader-waits` | `calls` |
| gives no name | `bh-9/a-constructor-throws-in-an-element-that-comes` | `calls` |
| gives no name | `bh-11/starts-before-the-next-frame` | `calls` |
| gives no name | `bh-11/a-late-answer-leaves-the-name-with-the-class` | `calls` |
| gives no name | `bh-11/asked-when-the-first-element-comes` | `calls` |
| gives no name | `bh-11/an-element-that-comes-while-it-loads` | `calls` |
| never disconnects when an element leaves | `bh-3/while-disconnected` | `calls` |
| never disconnects when an element leaves | `bh-4/in-out-in-and-out-again` | `calls` |
| never disconnects when an element leaves | `bh-4/a-container-out-and-back` | `calls` |
| never disconnects when an element leaves | `bh-5/kept-after-out-and-in` | `calls` |
| never disconnects when an element leaves | `bh-6/changed-while-away` | `calls` |
| never disconnects when an element leaves | `bh-6/two-changes-while-away-in-one-go` | `toldAtReturn` |
| never disconnects when an element leaves | `bh-7/removed-then-silence` | `calls` |
| never disconnects when an element leaves | `bh-7/removed-while-away` | `calls` |
| never disconnects when an element leaves | `bh-9/a-constructor-that-threw-is-not-tried-again` | `calls` |
| never disconnects when an element leaves | `bh-9/the-first-value-call-throws` | `calls` |
| never disconnects when an element leaves | `bh-9/a-later-value-call-throws` | `calls` |
| never disconnects when an element leaves | `bh-9/connected-throws` | `reported` `calls` |
| never disconnects when an element leaves | `bh-9/disconnected-throws` | `reported` `calls` |
| never disconnects when an element leaves | `bh-9/takes-its-element-out` | `calls` |
| does not connect again | `bh-4/in-out-in-and-out-again` | `calls` |
| does not connect again | `bh-4/a-container-out-and-back` | `calls` |
| does not connect again | `bh-5/kept-after-out-and-in` | `calls` |
| does not connect again | `bh-6/changed-while-away` | `calls` |
| does not connect again | `bh-6/two-changes-while-away-in-one-go` | `state` `toldAtReturn` |
| does not connect again | `bh-7/removed-then-silence` | `calls` |
| does not connect again | `bh-7/removed-while-away` | `calls` |
| does not connect again | `bh-9/a-constructor-that-threw-is-not-tried-again` | `calls` |
| does not connect again | `bh-9/the-first-value-call-throws` | `calls` |
| does not connect again | `bh-9/a-later-value-call-throws` | `calls` |
| does not connect again | `bh-9/connected-throws` | `reported` `calls` |
| does not connect again | `bh-9/disconnected-throws` | `calls` |
| connects an element that is not in the page | `bh-3/while-disconnected` | `calls` |
| connects an element that is not in the page | `bh-4/in-out-in-and-out-again` | `calls` |
| connects an element that is not in the page | `bh-4/an-element-that-never-comes-into-the-page` | `comings` |
| connects an element that is not in the page | `bh-4/a-container-out-and-back` | `calls` |
| connects an element that is not in the page | `bh-5/kept-after-out-and-in` | `calls` |
| connects an element that is not in the page | `bh-6/changed-while-away` | `calls` |
| connects an element that is not in the page | `bh-6/two-changes-while-away-in-one-go` | `toldAtReturn` |
| connects an element that is not in the page | `bh-7/removed-then-silence` | `calls` |
| connects an element that is not in the page | `bh-7/removed-while-away` | `calls` |
| connects an element that is not in the page | `bh-9/a-constructor-that-threw-is-not-tried-again` | `calls` |
| connects an element that is not in the page | `bh-9/the-first-value-call-throws` | `calls` |
| connects an element that is not in the page | `bh-9/a-later-value-call-throws` | `calls` |
| connects an element that is not in the page | `bh-9/connected-throws` | `reported` `calls` |
| connects an element that is not in the page | `bh-9/disconnected-throws` | `reported` `calls` |
| connects an element that is not in the page | `bh-9/takes-its-element-out` | `calls` |
| connects an element that is not in the page | `bh-11/asked-only-for-a-name-in-the-page` | `asked` |
| connects again at each change | `bh-1/one-object-over-several-changes` | `calls` |
| connects again at each change | `bh-4/out-and-back-in-one-go` | `state` |
| connects again at each change | `bh-4/a-container-out-and-back` | `calls` |
| connects again at each change | `bh-5/kept-after-out-and-in` | `calls` |
| connects again at each change | `bh-5/kept-after-a-move` | `state` |
| connects again at each change | `bh-5/kept-after-move-before` | `state` |
| connects again at each change | `bh-6/a-change-tells-old-and-new` | `calls` |
| connects again at each change | `bh-6/an-empty-value-is-a-value` | `calls` |
| connects again at each change | `bh-7/removed-then-silence` | `calls` |
| connects again at each change | `bh-9/the-first-value-call-throws` | `calls` |
| connects again at each change | `bh-9/a-later-value-call-throws` | `calls` |
| connects again at each change | `bh-9/connected-throws` | `reported` `calls` |
| connects again at each change | `bh-9/disconnected-throws` | `calls` |
| connects again at each change | `bh-9/disconnected-throws-at-a-removal` | `calls` |
| connects again at each change | `bh-11/a-failed-load-is-told-once` | `calls` |
| connects before it tells the first value | `bh-1/one-object-over-several-changes` | `calls` |
| connects before it tells the first value | `bh-1/two-names-on-one-element` | `calls` |
| connects before it tells the first value | `bh-1/the-same-name-on-two-elements` | `calls` |
| connects before it tells the first value | `bh-2/element-first` | `calls` |
| connects before it tells the first value | `bh-2/definition-first` | `calls` |
| connects before it tells the first value | `bh-2/an-element-with-children-comes-later` | `calls` |
| connects before it tells the first value | `bh-2/an-attribute-set-later` | `calls` |
| connects before it tells the first value | `bh-2/deep-in-a-page-that-was-there` | `calls` |
| connects before it tells the first value | `bh-3/while-disconnected` | `calls` |
| connects before it tells the first value | `bh-4/in-out-in-and-out-again` | `calls` |
| connects before it tells the first value | `bh-4/a-container-out-and-back` | `calls` |
| connects before it tells the first value | `bh-5/kept-after-out-and-in` | `calls` |
| connects before it tells the first value | `bh-5/removed-and-set-again` | `calls` |
| connects before it tells the first value | `bh-5/removed-and-set-again-in-one-go` | `calls` |
| connects before it tells the first value | `bh-6/a-change-tells-old-and-new` | `calls` |
| connects before it tells the first value | `bh-6/changed-while-away` | `calls` |
| connects before it tells the first value | `bh-6/an-empty-value-is-a-value` | `calls` |
| connects before it tells the first value | `bh-7/removed-then-silence` | `calls` |
| connects before it tells the first value | `bh-7/removed-while-away` | `calls` |
| connects before it tells the first value | `bh-8/a-removal-after-one-wait` | `calls` |
| connects before it tells the first value | `bh-9/a-constructor-throws-on-the-first-pass` | `calls` |
| connects before it tells the first value | `bh-9/a-constructor-that-threw-is-not-tried-again` | `calls` |
| connects before it tells the first value | `bh-9/the-first-value-call-throws` | `calls` |
| connects before it tells the first value | `bh-9/a-later-value-call-throws` | `calls` |
| connects before it tells the first value | `bh-9/connected-throws` | `calls` |
| connects before it tells the first value | `bh-9/disconnected-throws` | `calls` |
| connects before it tells the first value | `bh-9/disconnected-throws-at-a-removal` | `calls` |
| connects before it tells the first value | `bh-9/removes-its-own-attribute` | `calls` |
| connects before it tells the first value | `bh-9/adds-another-attribute` | `calls` |
| connects before it tells the first value | `bh-9/removes-a-neighbour-that-is-on` | `calls` |
| connects before it tells the first value | `bh-9/removes-an-attribute-that-stands-before-it` | `calls` |
| connects before it tells the first value | `bh-9/takes-its-element-out` | `calls` |
| connects before it tells the first value | `bh-10/a-name-with-a-colon` | `calls` |
| connects before it tells the first value | `bh-11/once-for-three-elements` | `calls` |
| connects before it tells the first value | `bh-11/an-element-that-comes-after-the-load` | `calls` |
| connects before it tells the first value | `bh-11/a-failed-load-is-told-once` | `calls` |
| connects before it tells the first value | `bh-11/a-class-given-while-the-loader-waits` | `calls` |
| connects before it tells the first value | `bh-9/a-constructor-throws-in-an-element-that-comes` | `calls` |
| connects before it tells the first value | `bh-11/starts-before-the-next-frame` | `calls` |
| connects before it tells the first value | `bh-11/a-late-answer-leaves-the-name-with-the-class` | `calls` |
| connects before it tells the first value | `bh-11/asked-when-the-first-element-comes` | `calls` |
| connects before it tells the first value | `bh-11/an-element-that-comes-while-it-loads` | `calls` |
| hears only the leaving of one go | `bh-4/out-and-back-in-one-go` | `state` |
| makes a new object when an element returns | `bh-4/in-out-in-and-out-again` | `calls` |
| makes a new object when an element returns | `bh-4/out-and-back-in-one-go` | `state` `made` `net` |
| makes a new object when an element returns | `bh-4/a-container-out-and-back` | `made` `kept` `calls` |
| makes a new object when an element returns | `bh-5/kept-after-out-and-in` | `made` `kept` `calls` |
| makes a new object when an element returns | `bh-6/changed-while-away` | `calls` |
| makes a new object when an element returns | `bh-6/two-changes-while-away-in-one-go` | `state` `net` `toldAtReturn` |
| makes a new object when an element returns | `bh-7/removed-then-silence` | `calls` |
| makes a new object when an element returns | `bh-7/removed-while-away` | `made` `calls` |
| makes a new object when an element returns | `bh-9/a-constructor-that-threw-is-not-tried-again` | `made` `reported` `calls` |
| makes a new object when an element returns | `bh-9/the-first-value-call-throws` | `reported` `calls` |
| makes a new object when an element returns | `bh-9/a-later-value-call-throws` | `calls` |
| makes a new object when an element returns | `bh-9/connected-throws` | `calls` |
| makes a new object when an element returns | `bh-9/disconnected-throws` | `calls` |
| makes a new object at a move | `bh-5/kept-after-a-move` | `state` `made` `kept` `net` |
| makes a new object at a move | `bh-5/kept-after-move-before` | `state` `made` `kept` `net` |
| forgets what the object kept at a move | `bh-5/kept-after-a-move` | `kept` |
| forgets what the object kept at a move | `bh-5/kept-after-move-before` | `kept` |
| leaves a moved behaviour disconnected | `bh-5/kept-after-a-move` | `state` |
| leaves a moved behaviour disconnected | `bh-5/kept-after-move-before` | `state` |
| leaves a behaviour disconnected after move before | `bh-5/kept-after-move-before` | `state` |
| keeps the object when the attribute is set again | `bh-5/removed-and-set-again` | `made` `calls` |
| keeps the object when the attribute is set again | `bh-5/removed-and-set-again-in-one-go` | `made` `calls` |
| tells no first value | `bh-1/one-object-over-several-changes` | `calls` |
| tells no first value | `bh-1/two-names-on-one-element` | `calls` |
| tells no first value | `bh-1/the-same-name-on-two-elements` | `calls` |
| tells no first value | `bh-2/element-first` | `calls` |
| tells no first value | `bh-2/definition-first` | `calls` |
| tells no first value | `bh-2/an-element-with-children-comes-later` | `calls` |
| tells no first value | `bh-2/an-attribute-set-later` | `calls` |
| tells no first value | `bh-2/deep-in-a-page-that-was-there` | `calls` |
| tells no first value | `bh-3/while-disconnected` | `calls` |
| tells no first value | `bh-4/in-out-in-and-out-again` | `calls` |
| tells no first value | `bh-4/a-container-out-and-back` | `calls` |
| tells no first value | `bh-5/kept-after-out-and-in` | `calls` |
| tells no first value | `bh-5/removed-and-set-again` | `calls` |
| tells no first value | `bh-5/removed-and-set-again-in-one-go` | `calls` |
| tells no first value | `bh-6/a-change-tells-old-and-new` | `calls` |
| tells no first value | `bh-6/changed-while-away` | `calls` |
| tells no first value | `bh-6/an-empty-value-is-a-value` | `calls` |
| tells no first value | `bh-7/removed-then-silence` | `calls` |
| tells no first value | `bh-7/removed-while-away` | `calls` |
| tells no first value | `bh-8/a-removal-after-one-wait` | `calls` |
| tells no first value | `bh-9/a-constructor-throws-on-the-first-pass` | `calls` |
| tells no first value | `bh-9/a-constructor-that-threw-is-not-tried-again` | `calls` |
| tells no first value | `bh-9/the-first-value-call-throws` | `reported` `calls` |
| tells no first value | `bh-9/a-later-value-call-throws` | `calls` |
| tells no first value | `bh-9/connected-throws` | `calls` |
| tells no first value | `bh-9/disconnected-throws` | `calls` |
| tells no first value | `bh-9/disconnected-throws-at-a-removal` | `calls` |
| tells no first value | `bh-9/removes-its-own-attribute` | `calls` |
| tells no first value | `bh-9/adds-another-attribute` | `calls` |
| tells no first value | `bh-9/removes-a-neighbour-that-is-on` | `calls` |
| tells no first value | `bh-9/removes-an-attribute-that-stands-before-it` | `calls` |
| tells no first value | `bh-9/takes-its-element-out` | `calls` |
| tells no first value | `bh-10/a-name-with-a-colon` | `calls` |
| tells no first value | `bh-11/once-for-three-elements` | `calls` |
| tells no first value | `bh-11/an-element-that-comes-after-the-load` | `calls` |
| tells no first value | `bh-11/a-failed-load-is-told-once` | `calls` |
| tells no first value | `bh-11/a-class-given-while-the-loader-waits` | `calls` |
| tells no first value | `bh-9/a-constructor-throws-in-an-element-that-comes` | `calls` |
| tells no first value | `bh-11/starts-before-the-next-frame` | `calls` |
| tells no first value | `bh-11/a-late-answer-leaves-the-name-with-the-class` | `calls` |
| tells no first value | `bh-11/asked-when-the-first-element-comes` | `calls` |
| tells no first value | `bh-11/an-element-that-comes-while-it-loads` | `calls` |
| tells the value as the old one at the start | `bh-1/one-object-over-several-changes` | `calls` |
| tells the value as the old one at the start | `bh-1/two-names-on-one-element` | `calls` |
| tells the value as the old one at the start | `bh-1/the-same-name-on-two-elements` | `calls` |
| tells the value as the old one at the start | `bh-2/element-first` | `calls` |
| tells the value as the old one at the start | `bh-2/definition-first` | `calls` |
| tells the value as the old one at the start | `bh-2/an-element-with-children-comes-later` | `calls` |
| tells the value as the old one at the start | `bh-2/an-attribute-set-later` | `calls` |
| tells the value as the old one at the start | `bh-2/deep-in-a-page-that-was-there` | `calls` |
| tells the value as the old one at the start | `bh-3/while-disconnected` | `calls` |
| tells the value as the old one at the start | `bh-4/in-out-in-and-out-again` | `calls` |
| tells the value as the old one at the start | `bh-4/a-container-out-and-back` | `calls` |
| tells the value as the old one at the start | `bh-5/kept-after-out-and-in` | `calls` |
| tells the value as the old one at the start | `bh-5/removed-and-set-again` | `calls` |
| tells the value as the old one at the start | `bh-5/removed-and-set-again-in-one-go` | `calls` |
| tells the value as the old one at the start | `bh-6/a-change-tells-old-and-new` | `calls` |
| tells the value as the old one at the start | `bh-6/changed-while-away` | `calls` |
| tells the value as the old one at the start | `bh-6/an-empty-value-is-a-value` | `calls` |
| tells the value as the old one at the start | `bh-7/removed-then-silence` | `calls` |
| tells the value as the old one at the start | `bh-7/removed-while-away` | `calls` |
| tells the value as the old one at the start | `bh-8/a-removal-after-one-wait` | `calls` |
| tells the value as the old one at the start | `bh-9/a-constructor-throws-on-the-first-pass` | `calls` |
| tells the value as the old one at the start | `bh-9/a-constructor-that-threw-is-not-tried-again` | `calls` |
| tells the value as the old one at the start | `bh-9/the-first-value-call-throws` | `reported` `calls` |
| tells the value as the old one at the start | `bh-9/a-later-value-call-throws` | `reported` `calls` |
| tells the value as the old one at the start | `bh-9/connected-throws` | `calls` |
| tells the value as the old one at the start | `bh-9/disconnected-throws` | `calls` |
| tells the value as the old one at the start | `bh-9/disconnected-throws-at-a-removal` | `calls` |
| tells the value as the old one at the start | `bh-9/removes-its-own-attribute` | `calls` |
| tells the value as the old one at the start | `bh-9/adds-another-attribute` | `calls` |
| tells the value as the old one at the start | `bh-9/removes-a-neighbour-that-is-on` | `calls` |
| tells the value as the old one at the start | `bh-9/removes-an-attribute-that-stands-before-it` | `calls` |
| tells the value as the old one at the start | `bh-9/takes-its-element-out` | `calls` |
| tells the value as the old one at the start | `bh-10/a-name-with-a-colon` | `calls` |
| tells the value as the old one at the start | `bh-11/once-for-three-elements` | `calls` |
| tells the value as the old one at the start | `bh-11/an-element-that-comes-after-the-load` | `calls` |
| tells the value as the old one at the start | `bh-11/a-failed-load-is-told-once` | `calls` |
| tells the value as the old one at the start | `bh-11/a-class-given-while-the-loader-waits` | `calls` |
| tells the value as the old one at the start | `bh-9/a-constructor-throws-in-an-element-that-comes` | `calls` |
| tells the value as the old one at the start | `bh-11/starts-before-the-next-frame` | `calls` |
| tells the value as the old one at the start | `bh-11/a-late-answer-leaves-the-name-with-the-class` | `calls` |
| tells the value as the old one at the start | `bh-11/asked-when-the-first-element-comes` | `calls` |
| tells the value as the old one at the start | `bh-11/an-element-that-comes-while-it-loads` | `calls` |
| tells no change | `bh-1/one-object-over-several-changes` | `calls` |
| tells no change | `bh-4/out-and-back-in-one-go` | `net` |
| tells no change | `bh-4/a-container-out-and-back` | `calls` |
| tells no change | `bh-5/kept-after-out-and-in` | `calls` |
| tells no change | `bh-5/kept-after-a-move` | `net` |
| tells no change | `bh-5/kept-after-move-before` | `net` |
| tells no change | `bh-6/a-change-tells-old-and-new` | `calls` |
| tells no change | `bh-6/several-changes-in-one-go` | `net` |
| tells no change | `bh-6/changed-while-away` | `calls` |
| tells no change | `bh-6/two-changes-while-away-in-one-go` | `net` `toldAtReturn` |
| tells no change | `bh-6/an-empty-value-is-a-value` | `calls` |
| tells no change | `bh-7/removed-then-silence` | `calls` |
| tells no change | `bh-9/the-first-value-call-throws` | `calls` |
| tells no change | `bh-9/a-later-value-call-throws` | `reported` `calls` |
| tells no change | `bh-9/connected-throws` | `calls` |
| tells no change | `bh-9/disconnected-throws` | `calls` |
| tells no change | `bh-9/disconnected-throws-at-a-removal` | `calls` |
| tells no change | `bh-11/a-failed-load-is-told-once` | `calls` |
| tells only the first change | `bh-1/one-object-over-several-changes` | `calls` |
| tells only the first change | `bh-6/an-empty-value-is-a-value` | `calls` |
| swaps old and new | `bh-1/one-object-over-several-changes` | `calls` |
| swaps old and new | `bh-4/out-and-back-in-one-go` | `net` |
| swaps old and new | `bh-4/a-container-out-and-back` | `calls` |
| swaps old and new | `bh-5/kept-after-out-and-in` | `calls` |
| swaps old and new | `bh-5/kept-after-a-move` | `net` |
| swaps old and new | `bh-5/kept-after-move-before` | `net` |
| swaps old and new | `bh-6/a-change-tells-old-and-new` | `calls` |
| swaps old and new | `bh-6/several-changes-in-one-go` | `net` |
| swaps old and new | `bh-6/changed-while-away` | `calls` |
| swaps old and new | `bh-6/two-changes-while-away-in-one-go` | `net` `toldAtReturn` |
| swaps old and new | `bh-6/an-empty-value-is-a-value` | `calls` |
| swaps old and new | `bh-7/removed-then-silence` | `calls` |
| swaps old and new | `bh-9/the-first-value-call-throws` | `calls` |
| swaps old and new | `bh-9/a-later-value-call-throws` | `calls` |
| swaps old and new | `bh-9/connected-throws` | `calls` |
| swaps old and new | `bh-9/disconnected-throws` | `calls` |
| swaps old and new | `bh-9/disconnected-throws-at-a-removal` | `calls` |
| swaps old and new | `bh-11/a-failed-load-is-told-once` | `calls` |
| tells an empty value as null | `bh-6/an-empty-value-is-a-value` | `calls` |
| tells nothing that changed while away | `bh-6/changed-while-away` | `calls` |
| tells nothing that changed while away | `bh-6/two-changes-while-away-in-one-go` | `net` `toldAtReturn` |
| tells a change made while away after connected | `bh-6/changed-while-away` | `calls` |
| tells a change made while away after connected | `bh-6/two-changes-while-away-in-one-go` | `toldAtReturn` |
| tells a change made while away twice | `bh-6/changed-while-away` | `calls` |
| tells the value before the last as the old one | `bh-6/several-changes-in-one-go` | `net` |
| tells the value before the last as the old one | `bh-6/two-changes-while-away-in-one-go` | `net` |
| tells one go with its first value | `bh-6/several-changes-in-one-go` | `net` |
| tells one go with its first value | `bh-6/two-changes-while-away-in-one-go` | `net` `toldAtReturn` |
| tells nothing at a removal | `bh-5/removed-and-set-again` | `calls` |
| tells nothing at a removal | `bh-5/removed-and-set-again-in-one-go` | `calls` |
| tells nothing at a removal | `bh-7/removed-then-silence` | `calls` |
| tells nothing at a removal | `bh-8/a-removal-after-one-wait` | `calls` |
| tells nothing at a removal | `bh-9/disconnected-throws-at-a-removal` | `reported` `calls` |
| tells nothing at a removal | `bh-9/removes-its-own-attribute` | `calls` |
| tells nothing at a removal | `bh-9/removes-a-neighbour-that-is-on` | `calls` |
| disconnects twice at a removal | `bh-5/removed-and-set-again` | `calls` |
| disconnects twice at a removal | `bh-5/removed-and-set-again-in-one-go` | `calls` |
| disconnects twice at a removal | `bh-7/removed-then-silence` | `calls` |
| disconnects twice at a removal | `bh-7/removed-while-away` | `calls` |
| disconnects twice at a removal | `bh-8/a-removal-after-one-wait` | `calls` |
| disconnects twice at a removal | `bh-9/disconnected-throws-at-a-removal` | `reported` `calls` |
| disconnects twice at a removal | `bh-9/removes-its-own-attribute` | `calls` |
| disconnects twice at a removal | `bh-9/removes-a-neighbour-that-is-on` | `calls` |
| keeps calling a removed behaviour | `bh-5/removed-and-set-again` | `calls` |
| keeps calling a removed behaviour | `bh-5/removed-and-set-again-in-one-go` | `calls` |
| keeps calling a removed behaviour | `bh-7/removed-then-silence` | `calls` |
| keeps calling a removed behaviour | `bh-7/removed-while-away` | `calls` |
| keeps calling a removed behaviour | `bh-8/a-removal-after-one-wait` | `calls` |
| keeps calling a removed behaviour | `bh-9/disconnected-throws-at-a-removal` | `calls` |
| keeps calling a removed behaviour | `bh-9/removes-its-own-attribute` | `calls` |
| keeps calling a removed behaviour | `bh-9/removes-a-neighbour-that-is-on` | `calls` |
| tells of a removal after it disconnected | `bh-5/removed-and-set-again` | `calls` |
| tells of a removal after it disconnected | `bh-5/removed-and-set-again-in-one-go` | `calls` |
| tells of a removal after it disconnected | `bh-7/removed-then-silence` | `calls` |
| tells of a removal after it disconnected | `bh-8/a-removal-after-one-wait` | `calls` |
| tells of a removal after it disconnected | `bh-9/disconnected-throws-at-a-removal` | `calls` |
| tells of a removal after it disconnected | `bh-9/removes-its-own-attribute` | `calls` |
| tells of a removal after it disconnected | `bh-9/removes-a-neighbour-that-is-on` | `calls` |
| does its work at the next frame | `bh-1/one-object-over-several-changes` | `made` `calls` |
| does its work at the next frame | `bh-1/two-names-on-one-element` | `made` `calls` |
| does its work at the next frame | `bh-1/the-same-name-on-two-elements` | `made` `calls` |
| does its work at the next frame | `bh-2/element-first` | `made` `calls` |
| does its work at the next frame | `bh-2/definition-first` | `made` `calls` |
| does its work at the next frame | `bh-2/an-element-with-children-comes-later` | `made` `calls` |
| does its work at the next frame | `bh-2/an-attribute-set-later` | `made` `calls` |
| does its work at the next frame | `bh-2/deep-in-a-page-that-was-there` | `made` `calls` |
| does its work at the next frame | `bh-3/while-disconnected` | `calls` |
| does its work at the next frame | `bh-4/in-out-in-and-out-again` | `calls` |
| does its work at the next frame | `bh-4/out-and-back-in-one-go` | `state` `made` `net` |
| does its work at the next frame | `bh-4/an-element-that-never-comes-into-the-page` | `comings` |
| does its work at the next frame | `bh-4/a-container-out-and-back` | `made` `kept` `calls` |
| does its work at the next frame | `bh-5/kept-after-out-and-in` | `made` `kept` `calls` |
| does its work at the next frame | `bh-5/kept-after-a-move` | `state` `made` `kept` `net` |
| does its work at the next frame | `bh-5/kept-after-move-before` | `state` `made` `kept` `net` |
| does its work at the next frame | `bh-5/removed-and-set-again` | `made` `calls` |
| does its work at the next frame | `bh-5/removed-and-set-again-in-one-go` | `made` `calls` |
| does its work at the next frame | `bh-6/a-change-tells-old-and-new` | `calls` |
| does its work at the next frame | `bh-6/several-changes-in-one-go` | `made` `net` |
| does its work at the next frame | `bh-6/changed-while-away` | `calls` |
| does its work at the next frame | `bh-6/two-changes-while-away-in-one-go` | `state` `net` `toldAtReturn` |
| does its work at the next frame | `bh-6/an-empty-value-is-a-value` | `calls` |
| does its work at the next frame | `bh-7/removed-then-silence` | `calls` |
| does its work at the next frame | `bh-7/removed-while-away` | `made` `calls` |
| does its work at the next frame | `bh-8/a-removal-after-one-wait` | `calls` |
| does its work at the next frame | `bh-9/a-constructor-throws-on-the-first-pass` | `made` `reported` `calls` |
| does its work at the next frame | `bh-9/a-constructor-that-threw-is-not-tried-again` | `made` `reported` `calls` |
| does its work at the next frame | `bh-9/the-first-value-call-throws` | `reported` `calls` |
| does its work at the next frame | `bh-9/a-later-value-call-throws` | `reported` `calls` |
| does its work at the next frame | `bh-9/connected-throws` | `reported` `calls` |
| does its work at the next frame | `bh-9/disconnected-throws` | `reported` `calls` |
| does its work at the next frame | `bh-9/disconnected-throws-at-a-removal` | `reported` `calls` |
| does its work at the next frame | `bh-9/removes-its-own-attribute` | `made` `calls` |
| does its work at the next frame | `bh-9/adds-another-attribute` | `made` `calls` |
| does its work at the next frame | `bh-9/removes-a-neighbour-that-is-on` | `made` `calls` |
| does its work at the next frame | `bh-9/removes-an-attribute-that-stands-before-it` | `made` `calls` |
| does its work at the next frame | `bh-9/takes-its-element-out` | `made` `calls` |
| does its work at the next frame | `bh-10/a-name-with-neither-hyphen-nor-colon` | `made` |
| does its work at the next frame | `bh-10/a-capital-letter` | `made` |
| does its work at the next frame | `bh-10/an-empty-name` | `made` |
| does its work at the next frame | `bh-10/the-same-name-twice` | `made` |
| does its work at the next frame | `bh-10/the-same-class-twice` | `made` |
| does its work at the next frame | `bh-10/a-name-with-a-colon` | `made` `calls` |
| does its work at the next frame | `bh-10/a-class-takes-the-place-of-a-loader` | `made` |
| does its work at the next frame | `bh-11/asked-only-for-a-name-in-the-page` | `asked` |
| does its work at the next frame | `bh-11/once-for-three-elements` | `asked` |
| does its work at the next frame | `bh-11/an-element-that-comes-after-the-load` | `asked` `made` `calls` |
| does its work at the next frame | `bh-11/a-failed-load-is-told-once` | `asked` `calls` |
| does its work at the next frame | `bh-11/a-class-given-while-the-loader-waits` | `asked` |
| does its work at the next frame | `bh-9/a-constructor-throws-in-an-element-that-comes` | `made` `reported` `calls` |
| does its work at the next frame | `bh-11/starts-before-the-next-frame` | `made` `calls` |
| does its work at the next frame | `bh-11/a-late-answer-leaves-the-name-with-the-class` | `asked` `made` `calls` |
| does its work at the next frame | `bh-11/asked-when-the-first-element-comes` | `asked` |
| does its work at the next frame | `bh-11/an-element-that-comes-while-it-loads` | `asked` |
| makes objects only at the next frame | `bh-1/one-object-over-several-changes` | `made` `calls` |
| makes objects only at the next frame | `bh-1/two-names-on-one-element` | `made` `calls` |
| makes objects only at the next frame | `bh-1/the-same-name-on-two-elements` | `made` `calls` |
| makes objects only at the next frame | `bh-2/element-first` | `made` `calls` |
| makes objects only at the next frame | `bh-2/definition-first` | `made` `calls` |
| makes objects only at the next frame | `bh-2/an-element-with-children-comes-later` | `made` `calls` |
| makes objects only at the next frame | `bh-2/an-attribute-set-later` | `made` `calls` |
| makes objects only at the next frame | `bh-2/deep-in-a-page-that-was-there` | `made` `calls` |
| makes objects only at the next frame | `bh-3/while-disconnected` | `calls` |
| makes objects only at the next frame | `bh-4/in-out-in-and-out-again` | `calls` |
| makes objects only at the next frame | `bh-4/out-and-back-in-one-go` | `state` `made` `net` |
| makes objects only at the next frame | `bh-4/an-element-that-never-comes-into-the-page` | `comings` |
| makes objects only at the next frame | `bh-4/a-container-out-and-back` | `made` `kept` `calls` |
| makes objects only at the next frame | `bh-5/kept-after-out-and-in` | `made` `kept` `calls` |
| makes objects only at the next frame | `bh-5/kept-after-a-move` | `state` `made` `kept` `net` |
| makes objects only at the next frame | `bh-5/kept-after-move-before` | `state` `made` `kept` `net` |
| makes objects only at the next frame | `bh-5/removed-and-set-again` | `made` `calls` |
| makes objects only at the next frame | `bh-5/removed-and-set-again-in-one-go` | `made` `calls` |
| makes objects only at the next frame | `bh-6/a-change-tells-old-and-new` | `calls` |
| makes objects only at the next frame | `bh-6/several-changes-in-one-go` | `made` `net` |
| makes objects only at the next frame | `bh-6/changed-while-away` | `calls` |
| makes objects only at the next frame | `bh-6/two-changes-while-away-in-one-go` | `state` `net` `toldAtReturn` |
| makes objects only at the next frame | `bh-6/an-empty-value-is-a-value` | `calls` |
| makes objects only at the next frame | `bh-7/removed-then-silence` | `calls` |
| makes objects only at the next frame | `bh-7/removed-while-away` | `made` `calls` |
| makes objects only at the next frame | `bh-8/a-removal-after-one-wait` | `calls` |
| makes objects only at the next frame | `bh-9/a-constructor-throws-on-the-first-pass` | `made` `reported` `calls` |
| makes objects only at the next frame | `bh-9/a-constructor-that-threw-is-not-tried-again` | `made` `reported` `calls` |
| makes objects only at the next frame | `bh-9/the-first-value-call-throws` | `reported` `calls` |
| makes objects only at the next frame | `bh-9/a-later-value-call-throws` | `reported` `calls` |
| makes objects only at the next frame | `bh-9/connected-throws` | `reported` `calls` |
| makes objects only at the next frame | `bh-9/disconnected-throws` | `reported` `calls` |
| makes objects only at the next frame | `bh-9/disconnected-throws-at-a-removal` | `reported` `calls` |
| makes objects only at the next frame | `bh-9/removes-its-own-attribute` | `made` `calls` |
| makes objects only at the next frame | `bh-9/adds-another-attribute` | `made` `calls` |
| makes objects only at the next frame | `bh-9/removes-a-neighbour-that-is-on` | `made` `calls` |
| makes objects only at the next frame | `bh-9/removes-an-attribute-that-stands-before-it` | `made` `calls` |
| makes objects only at the next frame | `bh-9/takes-its-element-out` | `made` `calls` |
| makes objects only at the next frame | `bh-10/a-name-with-neither-hyphen-nor-colon` | `made` |
| makes objects only at the next frame | `bh-10/a-capital-letter` | `made` |
| makes objects only at the next frame | `bh-10/an-empty-name` | `made` |
| makes objects only at the next frame | `bh-10/the-same-name-twice` | `made` |
| makes objects only at the next frame | `bh-10/the-same-class-twice` | `made` |
| makes objects only at the next frame | `bh-10/a-name-with-a-colon` | `made` `calls` |
| makes objects only at the next frame | `bh-10/a-class-takes-the-place-of-a-loader` | `made` |
| makes objects only at the next frame | `bh-11/an-element-that-comes-after-the-load` | `made` `calls` |
| makes objects only at the next frame | `bh-9/a-constructor-throws-in-an-element-that-comes` | `made` `reported` `calls` |
| makes objects only at the next frame | `bh-11/starts-before-the-next-frame` | `made` `calls` |
| makes objects only at the next frame | `bh-11/a-late-answer-leaves-the-name-with-the-class` | `made` `calls` |
| disconnects only at the next frame | `bh-3/while-disconnected` | `calls` |
| disconnects only at the next frame | `bh-4/in-out-in-and-out-again` | `calls` |
| disconnects only at the next frame | `bh-4/a-container-out-and-back` | `calls` |
| disconnects only at the next frame | `bh-5/kept-after-out-and-in` | `calls` |
| disconnects only at the next frame | `bh-5/removed-and-set-again` | `made` `calls` |
| disconnects only at the next frame | `bh-5/removed-and-set-again-in-one-go` | `made` `calls` |
| disconnects only at the next frame | `bh-6/changed-while-away` | `calls` |
| disconnects only at the next frame | `bh-6/two-changes-while-away-in-one-go` | `toldAtReturn` |
| disconnects only at the next frame | `bh-7/removed-then-silence` | `calls` |
| disconnects only at the next frame | `bh-7/removed-while-away` | `calls` |
| disconnects only at the next frame | `bh-8/a-removal-after-one-wait` | `calls` |
| disconnects only at the next frame | `bh-9/a-constructor-that-threw-is-not-tried-again` | `calls` |
| disconnects only at the next frame | `bh-9/the-first-value-call-throws` | `calls` |
| disconnects only at the next frame | `bh-9/a-later-value-call-throws` | `calls` |
| disconnects only at the next frame | `bh-9/connected-throws` | `reported` `calls` |
| disconnects only at the next frame | `bh-9/disconnected-throws` | `reported` `calls` |
| disconnects only at the next frame | `bh-9/disconnected-throws-at-a-removal` | `reported` `calls` |
| disconnects only at the next frame | `bh-9/removes-its-own-attribute` | `calls` |
| disconnects only at the next frame | `bh-9/removes-a-neighbour-that-is-on` | `calls` |
| disconnects only at the next frame | `bh-9/takes-its-element-out` | `calls` |
| stops all work after a throw | `bh-9/a-constructor-throws-on-the-first-pass` | `made` `reported` `calls` |
| stops all work after a throw | `bh-9/a-constructor-that-threw-is-not-tried-again` | `made` `calls` |
| stops all work after a throw | `bh-9/the-first-value-call-throws` | `calls` |
| stops all work after a throw | `bh-9/a-later-value-call-throws` | `calls` |
| stops all work after a throw | `bh-9/connected-throws` | `reported` `calls` |
| stops all work after a throw | `bh-9/disconnected-throws` | `calls` |
| stops all work after a throw | `bh-9/disconnected-throws-at-a-removal` | `calls` |
| stops all work after a throw | `bh-9/a-constructor-throws-in-an-element-that-comes` | `made` `calls` |
| skips the others on an element after a throw | `bh-9/a-constructor-throws-on-the-first-pass` | `made` `calls` |
| skips the others on an element after a throw | `bh-9/a-constructor-that-threw-is-not-tried-again` | `made` `calls` |
| skips the others on an element after a throw | `bh-9/the-first-value-call-throws` | `calls` |
| skips the others on an element after a throw | `bh-9/a-later-value-call-throws` | `calls` |
| skips the others on an element after a throw | `bh-9/connected-throws` | `calls` |
| skips the others on an element after a throw | `bh-9/disconnected-throws` | `calls` |
| skips the others on an element after a throw | `bh-9/disconnected-throws-at-a-removal` | `calls` |
| skips the others on an element after a throw | `bh-9/a-constructor-throws-in-an-element-that-comes` | `made` `calls` |
| swallows what a behaviour throws | `bh-9/a-constructor-throws-on-the-first-pass` | `reported` |
| swallows what a behaviour throws | `bh-9/a-constructor-that-threw-is-not-tried-again` | `reported` |
| swallows what a behaviour throws | `bh-9/the-first-value-call-throws` | `reported` |
| swallows what a behaviour throws | `bh-9/a-later-value-call-throws` | `reported` |
| swallows what a behaviour throws | `bh-9/connected-throws` | `reported` |
| swallows what a behaviour throws | `bh-9/disconnected-throws` | `reported` |
| swallows what a behaviour throws | `bh-9/disconnected-throws-at-a-removal` | `reported` |
| swallows what a behaviour throws | `bh-9/a-constructor-throws-in-an-element-that-comes` | `reported` |
| reports a throw twice | `bh-9/a-constructor-throws-on-the-first-pass` | `reported` |
| reports a throw twice | `bh-9/a-constructor-that-threw-is-not-tried-again` | `reported` |
| reports a throw twice | `bh-9/the-first-value-call-throws` | `reported` |
| reports a throw twice | `bh-9/a-later-value-call-throws` | `reported` |
| reports a throw twice | `bh-9/connected-throws` | `reported` |
| reports a throw twice | `bh-9/disconnected-throws` | `reported` |
| reports a throw twice | `bh-9/disconnected-throws-at-a-removal` | `reported` |
| reports a throw twice | `bh-9/a-constructor-throws-in-an-element-that-comes` | `reported` |
| tries a failed constructor again | `bh-9/a-constructor-that-threw-is-not-tried-again` | `made` `reported` |
| calls a behaviour whose constructor threw | `bh-9/a-constructor-throws-on-the-first-pass` | `calls` |
| calls a behaviour whose constructor threw | `bh-9/a-constructor-that-threw-is-not-tried-again` | `calls` |
| calls a behaviour whose constructor threw | `bh-9/a-constructor-throws-in-an-element-that-comes` | `calls` |
| stops calling a behaviour that threw | `bh-9/the-first-value-call-throws` | `calls` |
| stops calling a behaviour that threw | `bh-9/a-later-value-call-throws` | `calls` |
| stops calling a behaviour that threw | `bh-9/connected-throws` | `reported` `calls` |
| stops calling a behaviour that threw | `bh-9/disconnected-throws` | `calls` |
| skips the next attribute when one is removed | `bh-9/removes-its-own-attribute` | `made` `calls` |
| skips the next attribute when one is removed | `bh-9/removes-an-attribute-that-stands-before-it` | `made` `calls` |
| does not see what a behaviour adds | `bh-9/adds-another-attribute` | `made` `calls` |
| does not notice that a behaviour took its element out | `bh-9/takes-its-element-out` | `calls` |
| takes a name with neither hyphen nor colon | `bh-10/a-name-with-neither-hyphen-nor-colon` | `threw` `made` |
| takes capital letters | `bh-10/a-capital-letter` | `threw` |
| takes an empty name | `bh-10/an-empty-name` | `threw` |
| refuses a colon | `bh-10/a-name-with-a-colon` | `threw` `made` `calls` |
| replaces a name given twice | `bh-10/the-same-name-twice` | `threw` `made` |
| takes a class under a second name | `bh-10/the-same-class-twice` | `threw` `made` |
| throws one kind of error for every refusal | `bh-10/a-name-with-neither-hyphen-nor-colon` | `threw` |
| throws one kind of error for every refusal | `bh-10/a-capital-letter` | `threw` |
| throws one kind of error for every refusal | `bh-10/an-empty-name` | `threw` |
| throws one kind of error for every refusal | `bh-10/the-same-name-twice` | `threw` |
| throws one kind of error for every refusal | `bh-10/the-same-class-twice` | `threw` |
| takes no definition after a refusal | `bh-10/a-name-with-neither-hyphen-nor-colon` | `threw` `made` |
| takes no definition after a refusal | `bh-10/a-capital-letter` | `threw` `made` |
| takes no definition after a refusal | `bh-10/an-empty-name` | `threw` `made` |
| takes no definition after a refusal | `bh-10/the-same-class-twice` | `threw` `made` |
| refuses a class where a loader stands | `bh-10/a-class-takes-the-place-of-a-loader` | `threw` `asked` `made` |
| refuses a class where a loader stands | `bh-11/a-class-given-while-the-loader-waits` | `threw` `made` `calls` |
| refuses a class where a loader stands | `bh-11/a-late-answer-leaves-the-name-with-the-class` | `threw` `made` `calls` |
| loads at the definition | `bh-10/a-class-takes-the-place-of-a-loader` | `asked` |
| loads at the definition | `bh-11/asked-only-for-a-name-in-the-page` | `asked` |
| loads for a name on an element that is away | `bh-10/a-class-takes-the-place-of-a-loader` | `asked` |
| loads for a name on an element that is away | `bh-11/asked-only-for-a-name-in-the-page` | `asked` |
| loads once for each element | `bh-11/once-for-three-elements` | `asked` |
| loads once for each element | `bh-11/a-failed-load-is-told-once` | `asked` |
| loads once for each element | `bh-11/an-element-that-comes-while-it-loads` | `asked` |
| gives what was loaded to the first element only | `bh-11/once-for-three-elements` | `made` `calls` |
| gives what was loaded to the first element only | `bh-11/an-element-that-comes-while-it-loads` | `made` `calls` |
| misses an element that comes after the load | `bh-11/an-element-that-comes-after-the-load` | `made` `calls` |
| tries a failed load again | `bh-11/a-failed-load-is-told-once` | `asked` |
| tells nothing of a failed load | `bh-11/a-failed-load-is-told-once` | `told` |
| tells of a failed load at each element | `bh-11/a-failed-load-is-told-once` | `told` |
| stops the neighbours at a failed load | `bh-11/a-failed-load-is-told-once` | `calls` |
| lets a late loader take the place of a class | `bh-11/a-class-given-while-the-loader-waits` | `made` `calls` |
| lets a late loader take the place of a class | `bh-11/a-late-answer-leaves-the-name-with-the-class` | `made` `calls` |
| skips the others on an element that comes when a constructor throws | `bh-9/a-constructor-throws-in-an-element-that-comes` | `made` `calls` |
| starts a loaded behaviour a frame late | `bh-11/starts-before-the-next-frame` | `made` `calls` |
| disconnects the element taken out but nothing inside it | `bh-4/a-container-out-and-back` | `calls` |
| sees only whether the attribute is there when it does its work | `bh-5/removed-and-set-again-in-one-go` | `made` `calls` |
| gives the name to a late answer and keeps the objects | `bh-11/a-late-answer-leaves-the-name-with-the-class` | `made` `calls` |
| asks only for what is in the page when the loader is given | `bh-11/asked-when-the-first-element-comes` | `asked` `made` `calls` |
| gives what was loaded only to the elements that were there when it asked | `bh-11/an-element-that-comes-while-it-loads` | `made` `calls` |
| makes one object for all elements of a name | `bh-11/a-late-failure-leaves-the-name-with-the-class` | `made` `calls` |
| misses what was there before the definition | `bh-11/a-late-failure-leaves-the-name-with-the-class` | `asked` `made` `calls` |
| misses what comes after the definition | `bh-11/a-late-failure-leaves-the-name-with-the-class` | `made` `calls` |
| gives no element in the first call | `bh-11/a-late-failure-leaves-the-name-with-the-class` | `calls` |
| gives no name | `bh-11/a-late-failure-leaves-the-name-with-the-class` | `calls` |
| connects before it tells the first value | `bh-11/a-late-failure-leaves-the-name-with-the-class` | `calls` |
| tells no first value | `bh-11/a-late-failure-leaves-the-name-with-the-class` | `calls` |
| tells the value as the old one at the start | `bh-11/a-late-failure-leaves-the-name-with-the-class` | `calls` |
| does its work at the next frame | `bh-11/a-late-failure-leaves-the-name-with-the-class` | `asked` `made` `calls` |
| makes objects only at the next frame | `bh-11/a-late-failure-leaves-the-name-with-the-class` | `made` `calls` |
| refuses a class where a loader stands | `bh-11/a-late-failure-leaves-the-name-with-the-class` | `threw` `made` `calls` |
| gives up a name when a late load fails though a class has taken its place | `bh-11/a-late-failure-leaves-the-name-with-the-class` | `made` `calls` |

## Running them

`__tests__/behaviours.vectors.test.ts` runs the cases on a small model and on each faulty sample. The model has three
right builds: one that does its work when the script waits, one that does it at every change, and one that tells a
change made while an element is away only when the element is back. All three pass.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| BH-1 | `bh-1/one-object-over-several-changes` `bh-1/two-names-on-one-element` `bh-1/the-same-name-on-two-elements` | whether SVG elements have behaviours: the rules leave it open |
| BH-2 | `bh-2/element-first` `bh-2/definition-first` `bh-2/an-element-with-children-comes-later` `bh-2/an-attribute-set-later` `bh-2/deep-in-a-page-that-was-there` | |
| BH-3 | `bh-3/while-disconnected` `bh-2/element-first` `bh-6/a-change-tells-old-and-new` `bh-6/changed-while-away` | what an object reads inside its constructor |
| BH-4 | `bh-4/in-out-in-and-out-again` `bh-4/out-and-back-in-one-go` `bh-4/an-element-that-never-comes-into-the-page` `bh-4/a-container-out-and-back` | |
| BH-5 | `bh-5/kept-after-out-and-in` `bh-5/kept-after-a-move` `bh-5/kept-after-move-before` `bh-5/removed-and-set-again` `bh-5/removed-and-set-again-in-one-go` | |
| BH-6 | `bh-6/a-change-tells-old-and-new` `bh-6/several-changes-in-one-go` `bh-6/changed-while-away` `bh-6/two-changes-while-away-in-one-go` `bh-6/an-empty-value-is-a-value` | the same value written again: no behaviour may rely on it; whether changes made while away, with waits between them, may be told as one call |
| BH-7 | `bh-7/removed-then-silence` `bh-7/removed-while-away` `bh-5/removed-and-set-again-in-one-go` | |
| BH-8 | `bh-8/a-removal-after-one-wait` `bh-11/starts-before-the-next-frame` `bh-2/element-first` `bh-2/definition-first` `bh-6/a-change-tells-old-and-new` `bh-3/while-disconnected` | how long a load takes |
| BH-9 | `bh-9/a-constructor-throws-on-the-first-pass` `bh-9/a-constructor-throws-in-an-element-that-comes` `bh-9/a-constructor-that-threw-is-not-tried-again` `bh-9/the-first-value-call-throws` `bh-9/a-later-value-call-throws` `bh-9/connected-throws` `bh-9/disconnected-throws` `bh-9/disconnected-throws-at-a-removal` `bh-9/removes-its-own-attribute` `bh-9/adds-another-attribute` `bh-9/removes-a-neighbour-that-is-on` `bh-9/removes-an-attribute-that-stands-before-it` `bh-9/takes-its-element-out` | |
| BH-10 | `bh-10/a-name-with-neither-hyphen-nor-colon` `bh-10/a-capital-letter` `bh-10/an-empty-name` `bh-10/the-same-name-twice` `bh-10/the-same-class-twice` `bh-10/a-name-with-a-colon` `bh-10/a-class-takes-the-place-of-a-loader` `bh-11/a-late-answer-leaves-the-name-with-the-class` | the SHOULD on hyphens: it is advice to whoever picks a name |
| BH-11 | `bh-11/asked-only-for-a-name-in-the-page` `bh-11/once-for-three-elements` `bh-11/starts-before-the-next-frame` `bh-11/an-element-that-comes-after-the-load` `bh-11/a-failed-load-is-told-once` `bh-11/a-class-given-while-the-loader-waits` `bh-11/a-late-answer-leaves-the-name-with-the-class` `bh-11/asked-when-the-first-element-comes` `bh-11/an-element-that-comes-while-it-loads` `bh-11/a-late-failure-leaves-the-name-with-the-class` | whether the developer is told of a failed load once a class has taken the loader's place |
