// A leave guard with the page's own dialog. ask() shows it and gives a promise of true or false. view is the router whose
// pages it guards: a guard is not told which router asks. So each router gets one of its own, under its own name, and one
// that takes the place of another gets a new one:
//   guards.confirmUnsaved = askBeforeLeaving(showDialog, document.querySelector('route-view'));
// A yes is to the step, not to its state, and it isn't used up: until a page is drawn or the person says no, the page's own
// scripts can send the same step with the same info once more, also with another state, and nobody is asked.
// Needs the Navigation API. Without it, ask with confirm() instead.
class Agreed extends Map {} // a kind of its own: a Map that the page itself gives as info holds no yes
export function askBeforeLeaving(ask, view) {
  let drawn = 0; // pages this view has drawn
  let refused = 0; // times the person has said no here
  view.addEventListener('route-change', ({ target }) => { if (target === view) drawn += 1; }); // not a nested view's
  // What a yes was to: the address, and whether it is loaded, replaced, gone to, or gone back to.
  const step = (type, { url }) => `${type} ${url.href}`;
  const onEntry = (type) => /^(reload|replace)$/.test(type); // these two act on the current entry: a yes to one counts for that entry only
  return function guard(to) {
    // The step that follows a yes carries, as its info, the guards that have agreed to it, so that nobody is asked twice.
    const agreed = to.info instanceof Agreed ? to.info : new Agreed(); // each with its two counts, the step of its yes and its entry
    const given = agreed.get(guard); // it asks again once a count has grown, or for another step
    if (given?.count === drawn + refused && given.step === step(to.navigationType, to)
      && (!onEntry(to.navigationType) || given.entry === navigation.currentEntry)) return true;
    const asked = drawn; // a yes counts only if no page has been drawn since
    const entry = navigation.currentEntry;
    ask().then((yes) => {
      if (!yes) refused += 1;
      if (yes && !view.isConnected) console.error('[router] this leave guard belongs to a router that is no longer in the document');
      if (!yes || drawn !== asked || !view.isConnected) return;
      if (onEntry(to.navigationType) && navigation.currentEntry !== entry) return;
      const type = to.navigationType === 'traverse' ? 'push' : to.navigationType; // after a yes to a step back, the page is gone to
      const info = agreed.set(guard, { count: drawn + refused, step: step(type, to), entry });
      if (type === 'reload') navigation.reload({ state: to.state, info });
      else navigation.navigate(to.url.href, { state: to.state, info, history: type }); // 'auto' would replace at the same address
    });
    return false;
  };
}
