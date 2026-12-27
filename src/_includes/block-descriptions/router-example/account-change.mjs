// Set account, language and saveDraft before the first loader runs. account is what the server says, not a stored value;
// '' = nobody. language is the one the data comes in. saveDraft keeps unsaved work for that account, in the browser and
// not on the server. It is done when it returns, and nothing else of this page saves after a change: no timer, no
// pagehide. session is a new object after each change and each sign-in, also of the same person. askAgain runs when
// what the page asked before is old, though its account and language stay: the same person has signed in again, or another
// tab tells of a sign-in, a sign-out or a language that this page has already. Call clearPrefetched() on every router of
// the page in it. So a visit that is under way asks anew, and nothing that was fetched ahead before is drawn. It also runs
// when such word comes after a change, while the new document is loading: the page is empty then, and needs nothing more.
export const page = { account: '', language: '', session: {}, saveDraft() {}, askAgain() {} };

// Call it once the server has signed the person in, also the same one again, or out, or changed the account or the
// language. Give the language only if it has changed: each open tab may show its own. The site's other tabs make the
// change too. Only this function tells them, so no tab answers another.
export function accountChanged(account, language) {
  if (language === page.language) language = undefined;
  tabs.postMessage([account, language]);
  change(account, language);
}
const tabs = new BroadcastChannel('account-change');
tabs.onmessage = ({ data }) => change(...data);

let next = ''; // where a change of account leads
let leaving = false; // this document is being replaced: it saves nothing more, and starts no change of its own
function change(account, language) {
  language ??= page.language; // not given: it stays
  renew();
  // No change here. But the server may have seen somebody else, or nobody, when it was asked.
  if (account === page.account && language === page.language) { page.askAgain(); return; }
  empty();
  // With nobody signed in, a page that loads nothing for an account: the servers may still disagree about who is
  // signed in, and a page with a loader would come back here again and again.
  if (account !== page.account) next = account ? '/' : '/login';
  page.account = account;
  page.language = language;
  // A whole new document, in the place of this page. After a change of language alone, of the same page.
  if (next) location.replace(next); else location.reload();
}

const old = new WeakSet(); // the sessions before this one
function renew() { old.add(page.session); page.session = {}; } // what was asked before is old from here on

// The page's own work first, once: while its content is there and page.account is the account that wrote it.
// Then nothing stays on the screen, and no router takes the next step. A script in the head may find no body yet, and
// the parser goes on after this: so the page is hidden too, until the new one is there.
function empty() {
  if (!leaving && document.body?.hasChildNodes()) {
    try { page.saveDraft(); } catch (error) { reportError(error); }
  }
  leaving = true;
  hide();
  clear();
}
// The title last: a component may set it once more when it is taken out.
function clear() { document.body?.replaceChildren(); document.title = ''; } // a script in the head may find no body yet

// After Back the browser may show a page as it was left. So each page is hidden when it is left, and loads anew
// when it is brought back: the server names the account in the new document. It saves nothing then: what it holds may be
// older than what is stored.
const hide = () => { document.documentElement.style.display = 'none'; };
const loadAnew = () => { leaving = true; renew(); clear(); location.reload(); };
addEventListener('pagehide', () => { renew(); hide(); });
addEventListener('pageshow', (event) => { if (event.persisted) loadAnew(); });
// A page that the browser has prepared ahead was never left, and the account may have changed since. So it is hidden
// from its start on, and loads anew when it is shown. In a project a script in the head does this, before any content.
if (document.prerendering) { hide(); document.addEventListener('prerenderingchange', loadAnew, { once: true }); }
else {
  // It was shown before this ran, or only its document was fetched ahead, perhaps for the account before.
  const [{ activationStart, deliveryType, type } = {}] = performance.getEntriesByType('navigation');
  const ahead = deliveryType === 'navigational-prefetch';
  if (activationStart > 0 || (ahead && type !== 'reload')) { hide(); loadAnew(); }
  // Even the reload gave a page fetched ahead: no second one. It leads to the page that has nothing of an account, and
  // that one is shown as it comes.
  else if (ahead && location.pathname !== '/login') { leaving = true; hide(); renew(); clear(); location.replace('/login'); }
}

// For whatever asks for data and writes the answer to the page or a store. An old answer, or an old error, is dropped.
// The promise gives false if the session is no longer the one it was asked in. A question can be asked again then; after
// an action, look first whether the server has done it. Otherwise the promise gives true, or fails with the error.
// write writes at once. If it has to wait, it asks current() again before each write, and stops if that gives false.
export async function askAndWrite(ask, write) {
  const { session } = page;
  const current = () => session === page.session;
  try {
    const answer = await ask();
    if (current()) await write(answer, current);
    return current();
  } catch (error) {
    if (!current()) return false;
    check(error);
    throw error;
  }
}

// A loader throws this when the server says that nobody is signed in, or when an answer is for another account than
// page.account. The page acts on it, not the loader. It gives the page.session from when it asked, taken at each call:
//   async function loader() { const { session } = page; … throw new NobodySignedIn(session); }
// Only an error with an earlier session is old. Any other counts, whatever it was made with, if the page holds an account.
export class NobodySignedIn extends Error {
  constructor(session) { super('Nobody is signed in'); this.session = session; }
}
function check(error) { if (!leaving && error instanceof NobodySignedIn && !old.has(error.session) && page.account) change(''); }
document.addEventListener('route-error', ({ detail: { error } }) => check(error));
