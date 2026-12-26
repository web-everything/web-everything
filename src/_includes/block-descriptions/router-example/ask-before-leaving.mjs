// A leave guard with the page's own dialog. ask() shows it and gives a promise of true or false. view is the router whose
// pages it guards: a guard is not told which router asks. So each router gets one of its own, under its own name, and one
// that takes the place of another gets a new one:
//   guards.confirmUnsaved = askBeforeLeaving(showDialog, document.querySelector('route-view'));
// Needs the Navigation API. Without it, ask with confirm() instead.
let again = null; // while a yes is followed: the guards that have agreed to this step, so that nobody is asked twice
export function askBeforeLeaving(ask, view) {
  let drawn = 0; // pages this view has drawn
  let refused = 0; // times the person has said no here
  view.addEventListener('route-change', ({ target }) => { if (target === view) drawn += 1; }); // not a nested view's
  return function guard(to) {
    const agreed = again ?? new Map(); // each guard with its two counts at the yes: if one has grown, it asks again
    if (agreed.get(guard) === drawn + refused) return true;
    const asked = drawn; // a yes counts only if no page has been drawn since
    ask().then((yes) => {
      if (!yes) refused += 1;
      if (yes && !view.isConnected) console.error('[router] this leave guard belongs to a router that is no longer in the document');
      if (!yes || drawn !== asked || !view.isConnected) return;
      again = agreed.set(guard, drawn + refused); // the guards are asked inside the call below, so this is set only for that call
      if (to.navigationType === 'reload') navigation.reload({ state: to.state });
      else navigation.navigate(to.url.href, { state: to.state, history: to.navigationType === 'replace' ? 'replace' : 'auto' });
      again = null;
    });
    return false;
  };
}
