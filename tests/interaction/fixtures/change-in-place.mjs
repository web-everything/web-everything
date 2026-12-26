// A page that changes the account in place, in the steps of "Changing in Place" on the Router page. It is for the tests:
// they try the steps together with a router.

/** The page's own list of its routers. Each is on it as long as it is in the document, wherever that is. */
export const routers = new Set();
export const listed = (View) => class extends View {
  connectedCallback() { routers.add(this); super.connectedCallback(); }
  disconnectedCallback() { routers.delete(this); super.disconnectedCallback(); }
};

export const app = {
  current: { account: 'ann', language: '' }, // a new object at every change and every sign-in
  cache: new Map(), // the resource cache
  outside: [], // the content of the account outside the routers
  passing: false, // the page's leave guard lets the step of a change pass
  saveDraft() {},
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
  // 1. The page's own work, then the old content goes from the screen.
  try { app.saveDraft(); } catch (error) { reportError(error); }
  if (other) {
    document.title = '';
    for (const part of [...app.outside, ...routers]) part.hidden = true;
  }
  // 2. A new cache.
  app.current = { account, language };
  app.cache = new Map();
  // 3. Every router throws away what it has.
  for (const router of routers) router.clearPrefetched();
  // 4. Each router is shown once it has drawn. 5. If that fails, a whole new document.
  const waiting = new Set(other ? routers : []);
  const watch = new AbortController();
  const { signal } = watch;
  const anew = () => {
    watch.abort();
    document.body.replaceChildren();
    document.title = ''; // last: a component may set it as it is taken out
    location.replace(account ? '/' : '/login');
  };
  for (const router of waiting) {
    router.addEventListener('route-change', ({ target }) => { if (target === router) { router.hidden = false; waiting.delete(router); } }, { signal });
    router.addEventListener('route-error', anew, { signal });
  }
  navigation.addEventListener('navigateerror', ({ error }) => { if (other && error.name !== 'AbortError') anew(); }, { signal }); // aborted: a newer step goes on
  navigation.addEventListener('navigatesuccess', () => { if (waiting.size) anew(); else watch.abort(); }, { signal }); // refused: not drawn
  app.passing = true;
  const { committed, finished } = navigation.reload();
  app.passing = false;
  for (const end of [committed, finished]) end.catch(() => {}); // the events above say it
}
