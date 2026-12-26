// What router-example.spec.ts and its page (router-example.html) need from a router. This one is for the example on the
// Router page. The spec reads it in Node and the page reads it in the browser, so it imports nothing.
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
