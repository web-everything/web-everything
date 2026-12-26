// Set both before the first loader runs. account is what the server says, not a stored value; '' = nobody.
// saveDraft keeps unsaved work for that account. It is done when it returns.
export const page = { account: '', saveDraft() {} };

// Call it once the server has signed the person in or out or changed the account. The site's other open tabs
// make the change too. Only this function tells them, so no tab answers another.
export function accountChanged(account) {
  tabs.postMessage(account);
  change(account);
}
const tabs = new BroadcastChannel('account-change');
tabs.onmessage = ({ data }) => change(data);

function change(account) {
  if (account === page.account) return; // no change, also when the same person signs in again
  // The page's own work first, once: while its content is there and page.account is the account that wrote it.
  if (document.body.hasChildNodes()) try { page.saveDraft(); } catch (error) { reportError(error); }
  page.account = account;
  addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); }); // if the browser brings this page back
  document.body.replaceChildren(); // nothing stays on the screen, and no router takes the next step
  // A whole new document, in the place of this page. With nobody signed in, one that loads nothing for an account:
  // the servers may still disagree about who is signed in, and a page with a loader would come back here again and again.
  location.replace(account ? '/' : '/login');
}

// A loader throws this when the server says that nobody is signed in, or when an answer is for another account than
// page.account. The page acts on it, not the loader.
export class NobodySignedIn extends Error {}

document.addEventListener('route-error', ({ detail: { error } }) => {
  if (error instanceof NobodySignedIn) change('');
});
