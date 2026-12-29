// A page that changes the account in place, in the steps of "Changing in Place" on the Router page. It is for the tests:
// they try the steps together with a router.

/** The page's own list of its routers. Each is on it as long as it is in the document, wherever that is. */
export const routers = new Set();
export const listed = (View) => class extends View {
  connectedCallback() { routers.add(this); this.addEventListener('route-change', noteDrawn); super.connectedCallback(); }
  disconnectedCallback() {
    super.disconnectedCallback();
    queueMicrotask(() => { // one that is put back in the same step stays on the list
      if (this.isConnected) return;
      routers.delete(this);
      show(this); // it is empty now
    });
  }
};
function noteDrawn({ target, currentTarget }) {
  if (target !== currentTarget || isOld(target)) return; // not for a router inside this one
  show(target);
  app.drawn ??= app.current.account;
}
/** Is this still the page from before the change? It may have been under way then, and is told after it. */
const isOld = ({ route }) => app.before.has(route);
/** Plain `hidden`, also in place of "until-found". */
const hide = (part) => { if (!app.hidden.has(part)) app.hidden.set(part, part.hidden); part.hidden = true; };
/** Gives a part that a change has hidden its earlier value back. For its parts outside the routers the page calls
 * this, once they hold nothing of the old account. */
export const show = (part) => { if (app.hidden.has(part)) { part.hidden = app.hidden.get(part); app.hidden.delete(part); } };

export const app = {
  current: { account: 'ann', language: '' }, // a new object at every change and every sign-in
  cache: new Map(), // the resource cache
  outside: [], // the content of the account outside the routers
  passing: false, // the page's leave guard lets the step of a change pass
  drawn: 'ann', // whose content is drawn. null: the account has changed, and nothing new is drawn yet
  before: new WeakSet(), // at the last change of account: the pages that the routers held
  hidden: new WeakMap(), // what a change has hidden and nothing has shown again, with the value of `hidden` that it had; it keeps no part alive that the page drops
  limit: 10_000, // milliseconds that another document may take to come, once it has overtaken a change
  saveDraft(account, routers) {}, // for that account, and only what is in these routers or in the page's own parts for it
};

/** Asks for something and keeps it in the cache. If the answer is old by then, it is dropped, and the promise gives false. */
export async function askAndKeep(key, ask) {
  const { current, cache } = app;
  const answer = await ask();
  if (current !== app.current) return false;
  cache.set(key, answer);
  return true;
}

/** Takes the focus out of the parts. A field's blur and change events then come now, while its account is still the current one. */
function dropFocus(parts) {
  for (const part of parts.filter((each) => each.matches(':focus-within'))) {
    let at = part.getRootNode().activeElement;
    while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
    at?.blur();
  }
}

export function changeInPlace(account, language = app.current.language) {
  if (!document.body?.hasChildNodes()) { app.current = { account, language }; app.cache = new Map(); anew(); return; } // a new document is on its way already
  const other = account !== app.current.account; // at a change of language alone, the old content stays until the new is drawn
  const parts = () => [...app.outside, ...routers]; // asked each time: a blur or the draft may have changed them
  // 1. The page's own work, for the account whose content is drawn, then the old content goes from the screen.
  if (other) dropFocus(parts());
  const drawn = [...routers].filter((router) => router.route && !isOld(router));
  try { if (app.drawn !== null) app.saveDraft(app.drawn, drawn); } catch (error) { reportError(error); }
  if (other) {
    app.drawn = null;
    app.before = new WeakSet([...routers].flatMap(({ route }) => route ?? []));
    parts().forEach(hide);
    dropFocus(parts()); // once more, if the page has set it back: a hidden part does not take it again
    parts().forEach(hide); // and what that has put there
    document.title = '';
  }
  // 2. A new cache.
  app.current = { account, language };
  app.cache = new Map();
  // 3. Every router throws away what it has.
  for (const router of routers) router.clearPrefetched();
  // 4. Each router is shown once it has drawn (noteDrawn). 5. If that fails or is stopped, a whole new document.
  if (other) waitForRouters();
  app.passing = true;
  const { committed, finished } = navigation.reload();
  app.passing = false;
  for (const end of [committed, finished]) end.catch(() => {}); // the events tell the same
}

let watch = new AbortController(); // the wait after the last change of account

/** Waits until the step under way has ended and every router has drawn. Each event leads to look(), one task later, when the
 * browser has settled its state. */
function waitForRouters() {
  watch.abort(); // the newer change waits for all of them
  const { signal } = watch = new AbortController();
  const waiting = new Set(routers);
  // step: one is under way, the reload or a newer one. stopped: it has ended with AbortError, and no newer one has started.
  let [step, stopped, task, deadline] = [true, false, 0, 0];
  const look = () => {
    if (navigation.transition) return; // the step goes on in this document; its end is told
    if (!step && (stopped || [...waiting].some((router) => router.isConnected))) anew(); // it has ended, and brought nothing
    else if (!step) watch.abort(); // it has ended, and all have drawn
    // Another document is on its way. If none comes, as at a download, nothing tells the page. One that is only slow is
    // overtaken here: the person then gets the start page, or the sign-in page. A router that draws gives no more time.
    else deadline ||= setTimeout(() => { deadline = 0; step = false; look(); }, app.limit);
  };
  const soon = () => { clearTimeout(task); task = setTimeout(look); };
  const forget = () => { clearTimeout(deadline); deadline = 0; }; // the time was for the step before
  signal.addEventListener('abort', () => { clearTimeout(task); forget(); });
  for (const router of waiting) {
    router.addEventListener('route-change', ({ target }) => { if (target === router && !isOld(router) && waiting.delete(router)) soon(); }, { signal });
    router.addEventListener('route-error', anew, { signal });
  }
  // A step that overtakes another one comes after the end of that one.
  navigation.addEventListener('navigate', (event) => { if (event.downloadRequest == null && !event.signal.aborted) { [step, stopped] = [true, false]; forget(); soon(); } }, { signal });
  for (const end of ['navigateerror', 'navigatesuccess']) navigation.addEventListener(end, ({ error }) => {
    if (error && error.name !== 'AbortError') anew(); // it has failed
    // Stopped or overtaken. Which of the two shows within this task: a newer step tells of itself after this.
    else { [step, stopped] = [false, !!error]; forget(); soon(); }
  }, { signal });
  soon();
}

function anew() {
  watch.abort();
  document.documentElement.style.display = 'none'; // hidden until the new document is there: the parser may still go on
  document.body?.replaceChildren(); // a change may come before there is a body
  document.title = ''; // last: a component may set it as it is taken out
  location.replace(app.current.account ? '/' : '/login'); // the server names the account in it, whatever it overtakes
}
