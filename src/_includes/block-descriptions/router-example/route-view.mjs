// An example that shows the router's contract. It is not a product: it leaves out what the page only
// describes, such as links (route:link), speculation rules, the element's other methods and properties, named outlets, error
// boundaries, nested views, routes that name a component, base, keep-alive, view transitions, Resource Actions, the loading state,
// a jump to a part where the CSS asks for smooth scrolling, and browsers without the Navigation API.

// In a project both come from the contexts @routeGuard and @routeLoader.
export const guards = {};
export const loaders = {};

const limit = 20; // redirects and restarts in one visit, also when the view is moved, or taken out and put back
const freshWindow = 30_000; // milliseconds
const aheadLimit = 20; // results and running fetches that are kept for visits to come
// Where the person was, by the key of the history entry. The address stands in where the browser gives no key.
const places = new Map();
const forget = ({ target }) => { places.delete(target.key); places.delete(target.url); }; // the browser has dropped the entry
/** Was it fetched ahead for this route as it is now, and by this loader? */
const isFor = (ahead, { template, pattern }, loader) => ahead.loader === loader
  && ahead.definition.template === template && ahead.definition.pattern.pathname === pattern.pathname;
const entryOf = (url) => (navigation.currentEntry.url === url.href ? navigation.currentEntry : null);

/** One visit: its redirects and restarts, and the page to go back to after a refusal. The router's own navigations carry it. */
class Visit { count = 0; back = null; }

const report = (...words) => console.error('[router]', ...words);
const isEmpty = ({ content }) => !content.firstElementChild && !content.textContent.trim(); // a template with nothing to show
const samePage = (a, b) => a.origin === b.origin && a.pathname === b.pathname && a.search === b.search;

/** The address rules: no scheme or one of these four, no login, and the browser can read it. The warning does not show the address. */
function allowed(address) {
  const copy = address.replace(/[\p{Cc} ]/gu, '');
  const scheme = /^([^/?#:]*):/.exec(copy)?.[1];
  const site = scheme === undefined ? /^[/\\]{2}/.test(copy) && copy : /^https?$/i.test(scheme) && copy.slice(scheme.length + 1);
  const login = site && /^[/\\]*[^/\\?#]*@/.test(site);
  const fine = (scheme === undefined || /^(https?|mailto|tel)$/i.test(scheme)) && !login && URL.canParse(address, document.baseURI);
  if (!fine) console.warn('[router] an address was refused, and is not followed');
  return fine;
}

/** The address that a guard answers with, or null. A relative one is read as the browser reads it on the page `here`. */
function addressFrom(answer, here) {
  if (typeof answer === 'string' && !allowed(answer)) return null;
  const base = document.querySelector('base[href]') ? document.baseURI : here.href;
  const url = typeof answer === 'string' && answer ? new URL(answer, base) : null;
  if (url && /^https?:$/.test(url.protocol) && !samePage(url, here)) return url.href;
  if (answer !== false) report('refused, the guard did not answer true, false or another web address, but a value of the type', typeof answer);
  return null;
}

/** The answer of a leave guard: does the person stay? An address counts as a no to this step. */
const isNo = (answer) => answer === false || typeof answer === 'string';

/** The view that holds this element, under whatever element name it is registered, also one of another copy of this module. */
function viewAround(element) {
  let at = element;
  while (at && !at.constructor.isRouteView) at = at.parentElement;
  return at;
}

export class RouteViewElement extends HTMLElement {
  static isRouteView = true; // a copy of this module has a class of its own, with the same mark

  #shown = null; // the page on the screen: its definition, target, history entry, state and place
  #nodes = []; // its content
  #latest = null; // the last navigation, or the last move to another part of the page shown
  #moved = false; // back or forward may have moved the page, and nothing is drawn since
  #restart = null; // starts the visit again that has not drawn yet
  #ahead = new Map(); // what was fetched ahead, by path and query
  #off = new AbortController();
  #drawn = false; // it has drawn a page before
  #run = null; // the signal of the current run: the last one that was started
  #stop = null; // ends the visit of that run, as long as it runs
  #where = null; // the last visit and where it leads to, until its page is drawn and told, or cleared
  #coming = null; // a navigation that is intercepted, and whose handler has not run yet
  #newest = null; // the last step of any kind, also one that is left to the browser
  #asking = null; // the open question of the leave guard, one also when the guard navigates and is asked again within it: see #ask
  #gone = true; // new, or taken out with its content given up, and no visit has begun since

  connectedCallback() {
    const { signal } = this.#off = new AbortController();
    navigation.addEventListener('navigate', (event) => this.#onNavigate(event), { signal });
    // The page writes its state with updateCurrentEntry(). It belongs to the page that is shown, or to none.
    navigation.addEventListener('currententrychange', () => {
      if (this.#latest.part) this.#hold(this.#latest.part);
      if (navigation.currentEntry === this.#shown?.entry) this.#shown.state = navigation.currentEntry.getState();
    }, { signal });
    // Moved between a navigation and its handler, as at currententrychange: the handler draws the page, once.
    if (this.#coming && !this.#coming.signal.aborted) { this.#latest = this.#coming; return; }
    // Moved by the leave guard: nothing is loaded before its answer is known. After a no, the page stays as it is.
    if (this.#asking) { this.#asking.moved = this.#asking.away = true; this.#latest = this.#asking.event; return; }
    this.#load();
  }

  /** Draws the page of the present address. */
  #load() {
    const { signal } = this.#off;
    // A page that a no has kept is drawn to the end, whatever the address says by now.
    const keeps = this.#owed ? this.#where.keeps : undefined;
    const href = keeps ?? location.href;
    // A first load gives no navigate event. It runs the same steps, once the page's own scripts have run.
    const first = new AbortController();
    const destination = entryOf({ href }) ?? { url: href, getState: () => (keeps ? this.#shown?.state : undefined) };
    const event = { destination, navigationType: 'push', signal: AbortSignal.any([signal, first.signal]), first };
    this.#latest = event;
    const start = () => {
      if (this.#latest !== event) return;
      const to = this.#match(event);
      // Put back, the person stays in place. If it was moved while a visit was under way, that visit goes on to its place.
      // Either way it is a restart of that visit, as long as nothing was drawn.
      // One that has failed is over, and one that belongs to another history entry is another visit.
      const same = this.#where?.href === href;
      const again = same && !this.#where.failed && this.#where.entry === navigation.currentEntry;
      const visit = again ? this.#where.visit : new Visit();
      const where = again && (this.#restart || this.#where.drawing) ? this.#where : { stays: this.#drawn, keeps };
      if (same) visit.count = this.#where.visit.count + 1; // a new visit to the same address counts on: a page that puts the view back each time comes to an end
      if (again && to) to.target.navigationType = this.#where.type; // a guard hears of the same kind of step as before
      if (!to) this.#clear();
      else if (visit.count <= limit) this.#visit(event, to, visit, where).finally(() => { if (this.#latest === event) this.#stay(); }).catch(reportError);
      else {
        report('refused, started again too often:', to.target.path);
        if (again && this.#where.drawn && this.#nodes.length) this.#where = null; // the page drawn last stays, and is not drawn again
        else this.#refuse(to, visit);
      }
    };
    // Moved while it draws a page, that page goes at once, and is drawn anew.
    if (this.#where?.drawing) this.#nodes.splice(0).forEach((node) => node.remove());
    if (!performance.getEntriesByType('navigation')[0]?.domContentLoadedEventStart) document.addEventListener('DOMContentLoaded', start, { once: true, signal });
    // A restart from within a run gets a step of its own: the browser allows only so many calls inside each other.
    else if (this.#where?.drawing || this.#where?.starting) queueMicrotask(start);
    else start(); // added later
  }

  /**
   * The visit under way ends too. It goes on only if the view is put back in the same step. Otherwise the view gives up its
   * content, and draws anew once it is put back. It still knows which page it showed: a guard hears of it as `from`, and a
   * refusal leads back to it.
   */
  disconnectedCallback() {
    this.#latest = {};
    this.#off.abort();
    this.#throwAway();
    queueMicrotask(() => {
      if (this.isConnected) return;
      this.#restart = this.route = null;
      this.#nodes.splice(0).forEach((node) => node.remove());
      this.#gone = true;
      if (this.#where) Object.assign(this.#where, { drawing: false, keeps: undefined }); // put back later, it draws the present address
    });
  }

  #match(event) {
    const url = new URL(event.destination.url);
    for (const definition of this.#definitions()) {
      const found = definition.pattern.exec({ pathname: url.pathname });
      if (!found) continue;
      return { definition, target: {
        url, path: url.pathname, params: found.pathname.groups, query: url.searchParams, hash: url.hash.slice(1),
        navigationType: event.navigationType, state: event.destination.getState?.(),
      } };
    }
    return null;
  }

  /** The routes as the page writes them. One that cannot be read, or has neither content nor a guard, is reported and left out. */
  #definitions() {
    return [...this.querySelectorAll(':scope > template[route]')].flatMap((template) => {
      const value = (name) => template.getAttribute(name) ?? undefined;
      const [path, guard] = [value('route'), value('route:guard')];
      let pattern;
      try { pattern = path && new URLPattern({ pathname: path }); } catch { /* reported below */ }
      if (pattern && (guard !== undefined || !isEmpty(template))) return { pattern, template, guard, guardLeave: value('route:guard-leave'), loader: value('route:loader'), isErrorBoundary: false };
      report(`the route "${path}" ${pattern ? 'has nothing to show' : 'cannot be read'}`, guard === undefined ? '' : `and its guard "${guard}" protects nothing`);
      return [];
    });
  }

  /** The function that a route names, or undefined when it names none. A name without a function gives the fallback. */
  #named(functions, name, attribute, fallback) {
    if (name === undefined) return undefined;
    if (name && Object.hasOwn(functions, name) && typeof functions[name] === 'function') return functions[name];
    report(`no function is registered for ${attribute}="${name}"`);
    return fallback;
  }

  #onNavigate(event) {
    // Whatever kind of step it is, it has ended the visit under way. A later listener may still cancel it, before its
    // handler runs, and also when the router leaves it to the browser.
    this.#newest = event;
    let runs = false;
    event.signal.addEventListener('abort', () => {
      if (runs) return;
      if (this.#coming === event) this.#coming = null;
      if (event.defaultPrevented) this.#recover(event); // else a newer step has ended it, or somebody has stopped the page
    });
    // The browser ends only visits of its own. A first load, and a visit that was started again, end here, at every kind of step.
    this.#latest.first?.abort();
    if (this.#newest !== event) return; // a listener to route-load-end has navigated on
    // An earlier listener has cancelled it, or it leads to no page: a download, or an address for another program, as mailto:
    const none = event.defaultPrevented || event.downloadRequest != null || /^(?!https?:|file:|blob:|about:)/.test(event.destination.url);
    if (this.#asking) this.#asking.none = none;
    if (none) { this.#recover(event); return; }
    if (this.#asking) this.#asking.moved = false; // this step brings the page, or #recover does once it comes to nothing
    // A form sent with POST and a step to another site go their normal way.
    if (!event.canIntercept || event.formData) return;
    this.#latest = event;
    if (event.signal.aborted || !this.isConnected) return; // a listener to route-load-end has navigated on, or taken the view out
    const to = this.#match(event);
    if (!to) return;
    const { url, navigationType: type } = to.target;
    const own = event.info instanceof Visit;
    const visit = own ? event.info : new Visit();
    const [shown, left] = [this.#shown, this.#shown?.target.url];

    // The place is kept with the page, and with its history entry as long as that holds this page.
    if (shown && this.#nodes.length && !this.#moved) { // an empty view may have made the page shorter
      shown.place = [scrollX, scrollY];
      if (!shown.entry || navigation.entries().includes(shown.entry)) places.set(shown.entry?.key, shown.place).set(left.href, shown.place);
    }

    // A move that changes only the '#' part of the page shown is no navigation of the router: no guard, no loader, no
    // drawing. The browser scrolls and sets the focus. (It is a visit while another one is still under way, or while the page is not on the screen.)
    const inside = type === 'traverse' ? event.hashChange : event.destination.sameDocument;
    if (inside && shown && this.#nodes.length && !this.#restart && samePage(url, left)) { this.#latest = { part: to.target }; return; }

    // The leave guard is asked before the address changes, about the first destination only, and only if it can hold the
    // person and its page is on the screen.
    const leave = own || !event.cancelable || !this.#nodes.length ? undefined : this.#named(guards, shown?.definition.guardLeave, 'route:guard-leave');
    if (leave) {
      const answer = this.#ask(event, () => leave({ ...to.target, info: event.info }, shown.target));
      if (event.signal.aborted) return; // the guard has begun a step by itself: that one counts, also when it leads to no page
      if (typeof answer?.then === 'function') report('a leave guard answers at once; a promise cannot hold the person');
      if (isNo(answer)) {
        event.preventDefault();
        if (!this.isConnected) return; // the guard has taken the view out: nobody is sent on, and the page does not move
        this.#stay();
        const address = addressFrom(answer, left);
        if (address) { visit.count += 1; navigation.navigate(address, { info: visit }); }
        return;
      }
    }

    // On a reload, on a filter (the query changes; a '#' part may stay or go) and on the way back the person stays in place.
    const stays = !!visit.back || (type === 'reload' && url.href === left?.href)
      || (type === 'replace' && url.pathname === left?.pathname && url.search !== left.search && (!url.hash || url.hash === left.hash));
    const key = (type === 'reload' ? entryOf(url)?.key : event.destination.key) || url.href;
    const place = visit.back ? visit.back.place : !stays && (type === 'reload' || type === 'traverse') ? places.get(key) : null;

    this.#coming = event;
    event.intercept({
      scroll: 'manual', // the router moves the page itself, once it is drawn
      focusReset: stays || (url.hash && type !== 'traverse') ? 'manual' : 'after-transition', // at a '#' see #toStart
      handler: async () => {
        runs = true;
        if (this.#coming === event) this.#coming = null;
        if (type === 'traverse') this.#moved = true;
        if (type === 'reload') this.#throwAway();
        await this.#visit(event, to, visit, { stays, place, goes: true }).finally(() => { if (this.#latest === event) this.#stay(); });
      },
    });
  }

  /**
   * Asks the leave guard. A guard that navigates by itself may be asked again before it has answered: all that is one
   * question. A no hangs on the visit that the step has ended: it never starts again, whoever asks. Only when the first
   * call has answered is it decided, here, whether a view that was moved meanwhile loads the page of the present address.
   */
  #ask(event, call) {
    const first = !this.#asking;
    // `moved`: a move waits for a step that may bring the page itself. `away`: the view was moved at all, which stays so.
    // `none`: the last step leads to no page.
    const asking = this.#asking ??= { event, moved: false, away: false, none: false, no: false, here: new URL(location.href) };
    const [outer, ended] = [asking.event, this.#where];
    asking.event = event;
    try {
      const answer = call();
      if (isNo(answer)) {
        asking.no = true;
        if (ended) ended.failed = true;
        if (ended?.drawing) ended.keeps = ended.href;
      }
      return answer;
    } finally { // also when the guard throws
      asking.event = outer;
      if (first) this.#asking = null;
      // As long as a step goes on, that one counts. A no to this very step ends it only after this.
      if (first && this.isConnected && (event.signal.aborted ? this.#latest.signal?.aborted : asking.no)) {
        const [now, shown] = [new URL(location.href), !asking.no && this.#shown?.target.url];
        // Owed is also the page of an address that has changed while the view was out, unless it is the one shown.
        const owed = this.#owed || (shown && !samePage(now, asking.here) && !samePage(now, shown));
        // The guard's last step brings no page if it was cancelled or leads to none, and #recover loads only what a visit owes.
        const nothing = asking.away && (asking.none || this.#newest.defaultPrevented) && !this.#owed;
        if (!owed) this.#stay();
        else if (asking.moved || nothing) this.#load();
      }
    }
  }

  /** The last visit still owes its page: it has neither failed nor met a no, or its page went before all of it was drawn. */
  get #owed() { return !!this.#where && (!this.#where.failed || this.#where.drawing); }

  /**
   * After a step that came to nothing. The visit that it has ended still owes the page of the present address, and so does a
   * view that gave up its content: that page is loaded, unless something newer has begun: only the newest `step` counts.
   */
  #recover(step) {
    const latest = this.#latest;
    if (!latest.signal?.aborted) return; // nothing was ended
    queueMicrotask(() => {
      if (this.#newest === step && this.#latest === latest && this.isConnected && (this.#gone || this.#owed)) this.#load();
    });
  }

  /** Nothing was drawn and nothing newer runs: the old page stays, at its place. */
  #stay() {
    if (!this.#moved || !this.#shown) return;
    this.#moved = false;
    if (this.#moves) scrollTo({ left: this.#shown.place[0], top: this.#shown.place[1], behavior: 'instant' });
  }

  /** Runs the steps. clearPrefetched() starts them again; what an earlier start still brings no longer counts. */
  #visit(event, to, visit, where) {
    return new Promise((resolve, reject) => {
      const ends = AbortSignal.any([event.signal, this.#off.signal]); // a newer visit, or the view is taken out
      if (ends.aborted) { resolve(); return; }
      this.#gone = false;
      this.#where = { ...where, visit, href: to.target.url.href, entry: navigation.currentEntry, type: to.target.navigationType, drawing: false, drawn: false, failed: false };
      ends.addEventListener('abort', resolve);
      const former = this.#stop;
      this.#stop = () => { run.abort(); resolve(); };
      let run;
      const start = () => {
        run = new AbortController();
        const signal = this.#run = AbortSignal.any([ends, run.signal]);
        former?.(); // only now, so that whoever hears of it finds the new run
        if (signal.aborted) return; // and has ended it, or started it again
        const end = (settle) => (value) => { if (signal.aborted) return; if (this.#run === signal) this.#restart = this.#stop = null; if (settle === reject && this.#where) this.#where.failed = true; settle(value); };
        this.#steps(event, to, visit, where, signal).then(end(resolve), end(reject));
      };
      this.#restart = () => {
        const { count } = visit;
        if (!ends.aborted) run.abort();
        if (ends.aborted || visit.count !== count) return; // a listener to route-load-end has taken the view out, or started it again
        visit.count += 1;
        if (visit.count <= limit) { start(); return; }
        report('refused, started again too often:', to.target.path);
        this.#refuse(to, visit);
        resolve();
      };
      start();
    });
  }

  async #steps(event, to, visit, where, signal) {
    // Only the current run of the view goes on: it alone draws, moves the page, sends route-change, refuses or redirects.
    const over = () => signal.aborted || this.#run !== signal;
    const { definition, target } = to;
    const empty = isEmpty(definition.template);
    if (empty) report(`the route "${definition.pattern.pathname}" has nothing to show`);
    const enter = this.#named(guards, definition.guard, 'route:guard', () => false);
    const answer = enter ? await enter(target, (this.#shown ?? visit.back)?.target ?? null) : true; // if it throws, the navigation fails
    if (over()) return;
    if (answer !== true) { // only true lets a person in
      const address = addressFrom(answer, target.url);
      if (address && visit.count < limit) { visit.count += 1; navigation.navigate(address, { info: visit }); return; }
      if (address) report('refused, too many redirects in a row:', target.path, new URL(address).pathname);
      this.#refuse(to, visit);
      return;
    }
    if (empty) { this.#clear(); return; }

    // A fresh result that was fetched ahead takes the loader's place. A fetch that failed counts as nothing.
    const loader = this.#named(loaders, definition.loader, 'route:loader');
    const matched = { definition, params: target.params, url: target.url };
    // Each route-load-start gets one route-load-end, at once when a newer visit or a restart stops the loader.
    let loading = !!loader;
    const loaded = (data) => { if (loading) { loading = false; this.#send('route-load-end', { route: matched, data }); } };
    signal.addEventListener('abort', () => loaded());
    if (loader) {
      const now = this.#where;
      now.starting = true;
      this.#send('route-load-start', { route: matched });
      now.starting = false;
    }
    const key = target.path + target.url.search;
    if (this.#ahead.has(key) && !isFor(this.#ahead.get(key), definition, loader)) this.#drop(key);
    const ahead = this.#ahead.get(key);
    if (ahead) ahead.waits = signal;
    let result = ahead && Date.now() < ahead.until ? await ahead.result : null;
    if (over()) { loaded(); return; }
    if (loader && !result) {
      try { result = { data: await loader({ params: target.params, query: target.query, signal }) }; } catch (error) { result = { error }; }
    }
    if (over()) { loaded(); return; }
    if (ahead) ahead.used = true; // it counts for one visit
    this.#drop(key); // also one that was fetched while this page was loading
    if (over()) { loaded(); return; }

    // Once the page is drawn, its error is told. If the view was taken out by then, the document is told as well.
    const failed = () => {
      if (!result || !('error' in result)) return;
      const [out, detail] = [!this.isConnected, { route: matched, error: result.error }];
      this.#send('route-error', detail);
      if (out) document.dispatchEvent(new CustomEvent('route-error', { bubbles: true, detail }));
    };
    const [from, moves] = [this.#shown?.target ?? null, this.#moves];
    const place = moves ? where.place : null;
    const [off, now] = [this.#off.signal, this.#where];
    const stands = this.#draw(to, result, place);
    if (stands() && !place && !where.stays && (where.goes || target.hash)) this.#toStart(event, target.url, moves);
    if (!stands()) { failed(); return; } // the page is gone again, but its error still counts
    now.starting = now.drawn = true; // if a listener moves the view, that is a restart of this visit
    now.keeps = undefined; // it is drawn: from here on a move draws the page of the present address
    this.#send('route-change', { from, to: target, matched });
    // An old place comes after route-change: what the page draws then is there. Not if a listener has navigated on.
    if (place && this.isConnected && !event.signal.aborted) { scrollTo({ left: place[0], top: place[1], behavior: 'instant' }); this.#moved = false; }
    loaded(result?.data);
    failed(); // last: a listener may navigate
    now.starting = false;
    // The visit has ended, unless a listener has moved the view or gone on.
    if (this.#where === now && (!off.aborted || !this.isConnected)) this.#where = null;
  }

  #send(type, detail) { this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail })); }

  /**
   * The old content goes and the new comes in one step. In a project it finds the result in @route. A component may
   * navigate, or take the view out, as it goes or comes. So the view first notes what it shows, and nothing after that
   * undoes what the component has started. Gives a function: does this page still stand in the view?
   */
  #draw({ definition, target }, result, place) {
    const content = definition.template.content.cloneNode(true);
    const [old, nodes, off, where] = [this.#nodes, [...content.childNodes], this.#off.signal, this.#where];
    const stands = () => this.#nodes === nodes && !off.aborted;
    this.#nodes = nodes;
    const { params, path, query, state } = target;
    this.route = { params, data: result?.data, error: result?.error ?? null, path, query, state }; // hash: see #hold
    this.#shown = { definition, state, place: place ?? [scrollX, scrollY] };
    this.#hold(target);
    this.#drawn = true;
    this.#moved = !!place; // until the page is in that place
    this.#restart = null;
    where.drawing = true;
    old.forEach((node) => node.remove());
    if (stands()) this.append(content);
    if (!off.aborted) where.drawing = false; // otherwise it is still to be drawn, if the view was moved
    return stands;
  }

  /** The address of the page shown, and its history entry. A move to another part changes the route's hash too. */
  #hold(target) {
    const entry = entryOf(target.url);
    entry?.addEventListener('dispose', forget);
    Object.assign(this.#shown, { target, entry });
    this.route = { ...this.route, hash: target.hash };
  }

  /** Back to the page shown before, once: no page is current until one is shown, so a second refusal finds none. */
  #refuse(to, visit) {
    const shown = this.#shown;
    if (!shown || samePage(shown.target.url, to.target.url)) { this.#clear(); return; }
    this.#shown = this.#restart = this.route = null;
    if (this.#where) this.#where.failed = true; // final, also when the way back comes to nothing
    visit.back = shown;
    navigation.navigate(shown.target.url.href, { info: visit, state: shown.state });
  }

  /** Nothing is shown, and no page is current. */
  #clear() {
    this.#shown = this.#restart = this.#where = this.route = null;
    this.#gone = false;
    this.#nodes.splice(0).forEach((node) => node.remove());
  }

  /** The router moves the page, unless the page says that it does so itself. */
  get #moves() {
    const word = this.getAttribute('scroll') ?? 'auto';
    if (!['auto', 'manual', 'none'].includes(word)) report('unknown scroll word, taken as auto:', word);
    return word !== 'manual' && word !== 'none';
  }

  /** The top of a new page, or the part that the address names. */
  #toStart(event, url, moves) {
    if (event.navigationType !== 'traverse') {
      let name = url.hash.slice(1);
      try { name = decodeURIComponent(name); } catch { /* taken as it is written */ }
      const named = name && document.getElementById(name);
      const part = moves && named;
      if (part) part.scrollIntoView({ behavior: 'instant' });
      else if (moves) scrollTo({ top: 0, left: 0, behavior: 'instant' });
      const elsewhere = named && !this.contains(named) && viewAround(named); // another view has the part, and the focus
      if (url.hash && !part && !elsewhere) { // no part to go on from: the focus goes to the page's heading or main part
        const start = this.querySelector('h1, h2, h3') ?? this.querySelector('main') ?? this;
        if (!start.hasAttribute('tabindex')) start.tabIndex = -1;
        start.focus({ preventScroll: true });
      }
    }
    // The browser's part: the focus at '#', :target, a closed details, and a place that only the browser knows.
    if (moves && event.scroll && (event.navigationType === 'traverse' || url.hash)) {
      try { event.scroll(); } catch (error) { if (error.name !== 'InvalidStateError') throw error; } // another view did it
    }
  }

  /** For the page's own code. A refused or empty address rejects both promises, as the browser does for javascript:. */
  navigate(address, { replace, state } = {}) {
    if (address.trim() && allowed(address)) return navigation.navigate(address, { state, history: replace ? 'replace' : 'auto' });
    const refused = Promise.reject(new DOMException('The address was refused', 'NotSupportedError'));
    refused.catch(() => {}); // no unhandled error for a caller that does not look
    return { committed: refused, finished: refused };
  }

  /** What a link with route:prefetch does. The loader of a guarded route is not run ahead. */
  prefetch(address) {
    if (!this.isConnected || !address.trim() || !allowed(address)) return;
    const url = new URL(address, document.baseURI);
    const to = url.origin === location.origin && this.#match({ destination: { url: url.href } }); // not for another site
    const loader = to && to.definition.guard === undefined && this.#named(loaders, to.definition.loader, 'route:loader');
    if (!loader) return;
    const { params, query, path } = to.target;
    const { definition } = to;
    const key = path + url.search;
    const known = this.#ahead.get(key);
    if (known && Date.now() < known.until && isFor(known, definition, loader)) return;
    this.#drop(key);
    const ahead = { definition, loader, run: new AbortController(), until: Infinity };
    this.#ahead.set(key, ahead); // before the loader runs: it may throw everything away
    if (this.#ahead.size > aheadLimit) { // the oldest that no visit waits for goes
      const [oldest] = [...this.#ahead].find(([, { waits }]) => !waits || waits.aborted);
      this.#drop(oldest);
    }
    // A visit that waits goes on as soon as this is dropped, also with a loader that does not heed its signal.
    const dropped = new Promise((resolve) => { ahead.run.signal.addEventListener('abort', () => resolve(null)); });
    ahead.result = Promise.race([dropped, (async () => loader({ params, query, signal: ahead.run.signal }))().then(
      (data) => {
        ahead.until = Date.now() + freshWindow;
        if (this.#ahead.get(key) === ahead) ahead.timer = setTimeout(() => this.#drop(key), freshWindow);
        return { data };
      },
      () => { if (this.#ahead.get(key) === ahead) this.#drop(key); return null; },
    )]);
  }

  /** Takes one off the list. Its fetch is stopped, unless a visit has used it. */
  #drop(key) {
    const ahead = this.#ahead.get(key);
    if (!ahead) return;
    this.#ahead.delete(key);
    clearTimeout(ahead.timer);
    if (!ahead.used) ahead.run.abort();
  }

  #throwAway() { [...this.#ahead.keys()].forEach((key) => this.#drop(key)); }

  clearPrefetched() {
    this.#throwAway();
    if (this.#where) this.#where.drawn = false; // a page drawn before this does not stay after too many moves
    this.#restart?.();
  }
}
