// What router-example.spec.ts and its page (router-example.html) need from a router. This one is for the example on the
// Router page. For another router, give a file with the same exports and put its path in ROUTER_ADAPTER. The spec reads
// it in Node and the page reads it in the browser, so it may import other .mjs or .js files only by a relative path.
// The page gets those of its project (the nearest folder above it with a package.json), or of its own folder where there
// is none. Both readers await module evaluation, including top-level await in this file or its dependencies.
const EXAMPLE = '/src/_includes/block-descriptions/router-example';

/** The module files the page loads, by their address on the test server. */
export const modules = {
  routeView: `${EXAMPLE}/route-view.mjs`,
  askBeforeLeaving: `${EXAMPLE}/ask-before-leaving.mjs`,
  accountChange: `${EXAMPLE}/account-change.mjs`,
};

/** The element class. `routeView` is the route view module, as the page has loaded it. */
export const elementClass = (routeView) => routeView.RouteViewElement;

/** Puts a value under a name, as a 'guard' or a 'loader'. Some tests give a value that is no function. */
export function register(routeView, kind, name, value) {
  ({ guard: routeView.guards, loader: routeView.loaders })[kind][name] = value;
}

/** Numbers that a router may choose, within what the Router page allows. A test that counts takes them from here. */
export const limits = {
  freshFor: 30_000, // milliseconds that a result fetched ahead stays fresh; 0 means visits never reuse or wait for it
  kept: 20, // results and running fetches that are kept for visits to come
  inARow: 20, // redirects and restarts in one visit; the page allows at most 20
};

/**
 * An order that the page leaves open. A visit waits for a fetch, and a new prefetch of the same address drops that fetch:
 * does the visit's own loader start before the one of the new prefetch? With `freshFor: 0` no visit waits, and this is
 * not read.
 */
export const order = {
  ownLoaderFirst: false,
};

/** What a router has that the example leaves out. A test of it is skipped where the word is false. */
export const features = {
  entry: false, // the attribute `entry`, with `base`
};

/**
 * Checks that cannot be made on this router from outside, each with the reason, as the test's report shows it. What is not
 * named here is checked. The names: `keysDropped` (nothing is kept under the key of an entry that is gone; the test
 * watches the Maps of the document) and `expiresByItself` (a result is dropped when its time is over; the test looks for
 * a timer of exactly `freshFor`).
 */
export const unchecked = {};

/** Whether an error or a warning in the console comes from the router. The tests count only these. */
export const isReport = (message) => /^\[router\]/i.test(message);

/** The kinds of report that the tests tell apart. Each one says whether a message is of that kind. */
export const reports = {
  /** A route that cannot be read, or has nothing to show, names a guard: that guard protects nothing. */
  protectsNothing: (message, guard) => message.includes(`its guard "${guard}" protects nothing`),
  /** No function is under the name that a template gives in this attribute. */
  notRegistered: (message, attribute, name) => message.includes(`${attribute}="${name}"`),
  nothingToShow: (message, path) => message.includes(`"${path}" has nothing to show`),
  /** The limit of redirects in one visit; the message names where the last one started and where it led. */
  tooManyRedirects: (message, from, to) => message.includes(`${from} ${to}`),
};
