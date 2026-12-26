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
      app.drawn?.routers.delete(this);
      show(this); // it is empty now
    });
  }
};
function noteDrawn({ target, currentTarget }) {
  if (target !== currentTarget || isOld(target)) return; // not for a router inside this one
  show(target);
  app.drawn ??= { account: app.current.account, routers: new Set() };
  app.drawn.routers.add(target);
}
/** Is this still the page from before the change? It may have been under way then, and is told after it. */
const isOld = ({ route }) => app.before.has(route);
/** Only what the change itself has hidden is shown again. */
const show = (router) => { if (app.hidden.delete(router)) router.hidden = false; };

export const app = {
  current: { account: 'ann', language: '' }, // a new object at every change and every sign-in
  cache: new Map(), // the resource cache
  outside: [], // the content of the account outside the routers
  passing: false, // the page's leave guard lets the step of a change pass
  // Whose content is drawn, and the routers that show it. null: the account has changed, and nothing new is drawn yet.
  drawn: { account: 'ann', routers: new Set() },
  before: new WeakSet(), // at the last change of account: the pages that the routers held
  hidden: new Set(), // what a change has hidden and nothing has shown again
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

export function changeInPlace(account, language = app.current.language) {
  const other = account !== app.current.account; // at a change of language alone, the old content stays until the new is drawn
  // 1. The page's own work, for the account whose content is drawn, then the old content goes from the screen.
  const { drawn } = app;
  try { if (drawn) app.saveDraft(drawn.account, drawn.routers); } catch (error) { reportError(error); }
  if (other) {
    app.drawn = null;
    app.before = new WeakSet([...routers].flatMap(({ route }) => route ?? []));
    document.title = '';
    for (const part of [...app.outside, ...routers]) if (!part.hidden) { part.hidden = true; app.hidden.add(part); }
  }
  // 2. A new cache.
  app.current = { account, language };
  app.cache = new Map();
  // 3. Every router throws away what it has.
  for (const router of routers) router.clearPrefetched();
  // 4. Each router is shown once it has drawn (noteDrawn). 5. If that fails or is stopped, a whole new document.
  const waiting = new Set(other ? routers : []);
  const watch = new AbortController();
  const { signal } = watch;
  const anew = () => {
    watch.abort();
    document.body.replaceChildren();
    document.title = ''; // last: a component may set it as it is taken out
    location.replace(app.current.account ? '/' : '/login'); // the server names the account in it, whatever it overtakes
  };
  for (const router of waiting) {
    router.addEventListener('route-change', ({ target }) => { if (target === router && !isOld(router)) waiting.delete(router); }, { signal });
    router.addEventListener('route-error', anew, { signal });
  }
  const steps = []; // the reload, and every step after it
  navigation.addEventListener('navigate', (event) => { if (event.downloadRequest == null) steps.push(event); }, { signal });
  const allDrawn = () => ![...waiting].some((router) => router.isConnected);
  let timer;
  const failed = (error) => {
    if (!other || signal.aborted) return;
    if (error?.name !== 'AbortError') { anew(); return; }
    clearTimeout(timer); // each step that ends asks anew
    timer = setTimeout(() => {
      if (signal.aborted || navigation.transition) return; // a newer step goes on in this document; its events tell how it ends
      if (allDrawn()) { watch.abort(); return; }
      if (steps.every((step) => step.signal.aborted)) { anew(); return; } // stopped
      // Another document is on its way. If none comes, as at a download, nothing tells the page. One that is only slow is
      // overtaken here: the person then gets the start page, or the sign-in page.
      timer = setTimeout(() => { if (signal.aborted) return; if (allDrawn()) watch.abort(); else anew(); }, app.limit);
    });
  };
  navigation.addEventListener('navigateerror', ({ error }) => failed(error), { signal });
  navigation.addEventListener('navigatesuccess', () => { if (allDrawn()) watch.abort(); else anew(); }, { signal }); // refused: not drawn. One put back meanwhile that has not drawn yet: a new document too
  app.passing = true;
  const { committed, finished } = navigation.reload();
  app.passing = false;
  for (const end of [committed, finished]) end.catch(failed);
}
