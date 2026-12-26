// A leave guard with the page's own dialog. ask() shows it and gives a promise of true or false.
// Needs the Navigation API. Without it, ask with confirm() instead.
export function askBeforeLeaving(ask) {
  let agreed = false; // so that the person is not asked twice
  let drawn = 0; // pages this view has drawn
  document.addEventListener('route-change', (event) => { // not a nested view's
    if (event.target === document.querySelector('route-view')) drawn += 1;
  });
  return (to) => {
    if (agreed) return true;
    const asked = drawn; // a yes counts only if no page has been drawn since
    ask().then((yes) => {
      if (!yes || drawn !== asked) return;
      agreed = true; // the guard is asked inside navigate(), so this is set only for that call
      navigation.navigate(to.url.href, { state: to.state, history: to.navigationType === 'replace' ? 'replace' : 'auto' });
      agreed = false;
    });
    return false;
  };
}
