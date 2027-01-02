import { expect, test as base, type Page, type Route } from '@playwright/test';
import { mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type * as sample from './fixtures/router-adapter.mjs';
import { ADAPTER, CHOSEN, loadAdapter, errors, open, prepare, served } from './fixtures/router-tab';

// The rules of the Router page, tried on the example that the page shows
// (src/_includes/block-descriptions/router-example/). The fixture stands at every address of the test site.
// The tests reach the router's files, its registries, its messages and its numbers through an adapter:
// fixtures/router-adapter.mjs for the example, or the file that ROUTER_ADAPTER names, for another router.
// fixtures/router-tab.ts reads that choice and opens the pages with it.
let adapter: typeof sample;
let freshFor: number, kept: number, inARow: number;
/** Zero is the page's explicit no-reuse setting. */
const isFreshTime = (time: unknown) => typeof time === 'number' && Number.isFinite(time) && time >= 0;
/** A reason is a text that says something. `true` is none. */
const isReason = (why: unknown) => typeof why === 'string' && why.trim() !== '';
/** Skips a test only if the adapter says that it cannot be made on its router, with the adapter's reason. */
const checkable = (name: 'keysDropped' | 'expiresByItself') => {
  const why = (adapter.unchecked as Record<string, unknown>)[name];
  test.skip(isReason(why), `not checked, says the adapter: ${why}`);
};
const EXAMPLE = 'src/_includes/block-descriptions/router-example';

// The tests of a worker share one tab, since a new one costs as much as most tests. open() gives each test a new
// document, so only the tab's history is left of the test before. A red test ends the worker, and its tab with it.
let shared: Page | undefined;
const test = base.extend({
  page: async ({ browser, baseURL }, use) => {
    shared ??= await prepare(await (await browser.newContext({ baseURL })).newPage());
    await use(shared);
  },
});
test.beforeAll(async () => {
  adapter = await loadAdapter();
  ({ freshFor, kept, inARow } = adapter.limits);
});

/** Another tab beside it, for one test, which closes it. */
const beside = async (page: Page) => prepare(await page.context().newPage());

/** Asks again soon: most answers are there within a few milliseconds. */
const poll = <T>(ask: () => T | Promise<T>, message?: string) => expect.poll(ask, { message, intervals: [5, 10, 20, 40, 80] });
/** Lets the page do all that it can do now: some turns of its event loop, not a length of time. */
const settled = (page: Page) => page.evaluate(async () => { for (let turn = 0; turn < 8; turn += 1) await new Promise((next) => { setTimeout(next); }); });

/**
 * Runs a navigation and waits for its end. Gives 'done' or the error's text. It listens to the events, because
 * WebKit 26.0 does not settle the promises of a navigation that a router handles.
 */
const run = (page: Page, how: 'go' | 'step' | 'reload', wait: boolean, ...given: unknown[]) => page.evaluate(([kind, end, values]) => (
  new Promise<string>((resolve) => {
    const { navigation } = window as any;
    navigation.addEventListener('navigatesuccess', () => resolve('done'), { once: true });
    navigation.addEventListener('navigateerror', (event: ErrorEvent) => resolve(event.message), { once: true });
    if (kind === 'step') history.go(values[0] as number);
    else {
      const { committed, finished } = kind === 'go' ? navigation.navigate(...values) : navigation.reload();
      committed.catch(() => {});
      finished.catch((error: Error) => resolve(error.message));
    }
    if (!end) resolve('started');
  })
), [how, wait, given] as const);
const go = (page: Page, address: string, options = {}) => run(page, 'go', true, address, options);
const start = (page: Page, address: string, options = {}) => run(page, 'go', false, address, options);
const step = (page: Page, count: number) => run(page, 'step', true, count);
const startStep = (page: Page, count: number) => run(page, 'step', false, count);
const set = (page: Page, name: string, code: string) => page.evaluate(([key, text]) => { (window as any).t[key] = (0, eval)(`(${text})`); }, [name, code]);
const answer = (page: Page, index: number, value: unknown) => page.evaluate(([at, what]) => { (window as any).t.open[at as number].resolve(what); }, [index, value] as const);
const scroll = async (page: Page, top: number) => {
  await page.evaluate((to) => scrollTo({ top: to, behavior: 'instant' }), top);
  await poll(() => place(page)).toBe(top);
};
const place = (page: Page) => page.evaluate(() => Math.round(scrollY));
const read = (page: Page, name: string) => page.evaluate((key) => (window as any).t[key], name);
const views = (page: Page) => page.evaluate(() => (window as any).t.views());
/** What was shown at each route-change. */
const changes = (page: Page) => page.evaluate(() => (window as any).t.events.filter(([type]: string[]) => type === 'route-change').map(([, shown]: string[]) => shown));
const path = (page: Page) => page.evaluate(() => location.pathname + location.search + location.hash);
/** The state of the page that is shown, as route-change gives it. */
const state = (page: Page) => page.evaluate(() => (window as any).t.states.at(-1));
const waiting = (page: Page, count: number) => poll(() => page.evaluate(() => (window as any).t.open.length)).toBe(count);
/** How many loaders have started. */
const opened = (page: Page) => page.evaluate(() => (window as any).t.open.length as number);
/**
 * Waits until `count` loaders are running, all others being stopped by their signal or answered, and gives their places
 * in t.open. They are the ones that started last, all after the step: `before` is how many had started before it. A
 * router may leave out the loader of a visit that is overtaken before it starts: only `most` is a limit.
 */
const running = async (page: Page, count: number, most: number, before: number) => {
  await settled(page);
  const now = () => page.evaluate(() => (window as any).t.open.flatMap((one: any, index: number) => (one.ended || one.signal.aborted ? [] : [index])) as number[]);
  await poll(async () => (await now()).length).toBe(count);
  expect(await opened(page)).toBeLessThanOrEqual(most);
  const [at, all] = [await now(), await opened(page)];
  expect(at, 'the loaders that started last are the ones that run').toEqual(Array.from({ length: count }, (_, index) => all - count + index));
  expect(at[0], 'they started after the step').toBeGreaterThanOrEqual(before);
  return at;
};
/** Answers every loader that is still open, but for one: also those that were stopped. */
const answerOthers = (page: Page, but: number, value: unknown) => page.evaluate(([index, what]) => { (window as any).t.open.forEach((one: any, at: number) => { if (at !== index && !one.ended) one.resolve(what); }); }, [but, value] as const);
const shows = async (page: Page, ...names: string[]) => { await poll(() => views(page)).toEqual(names); };
const ahead = (page: Page, address: string) => page.evaluate((to) => (document.querySelector('route-view') as any).prefetch(to), address);
const clear = (page: Page) => page.evaluate(() => (document.querySelector('route-view') as any).clearPrefetched());
const add = (page: Page, html: string) => page.evaluate((text) => { document.querySelector('route-view')!.insertAdjacentHTML('beforeend', text); }, html);
/** The label, id or tag of the element that has the focus. */
const focus = (page: Page) => page.evaluate(() => { const at = document.activeElement!; return at.getAttribute('aria-label') ?? (at.id || at.tagName); });
/** The guard "leave" is the page's own dialog; the spec answers it. */
const dialog = (page: Page) => page.evaluate(() => { const { t } = window as any; t.leave = t.askBeforeLeaving(t.wait, document.querySelector('route-view')); });

test('the page can show the files as they are', () => {
  const files = readdirSync(EXAMPLE);
  expect(files.sort()).toEqual(['account-change.mjs', 'ask-before-leaving.mjs', 'route-view.mjs']);
  const text = readFileSync('src/_includes/block-descriptions/router.njk', 'utf8');
  for (const file of files) {
    // The template language would read these signs in an included file.
    expect(readFileSync(join(EXAMPLE, file), 'utf8')).not.toMatch(/\{\{|\{%|\{#/);
    expect(text).toContain(`{% include "block-descriptions/router-example/${file}" %}`);
  }
});

test('routes that cannot be read are reported and left out, with the guard they name', async ({ page }) => {
  await open(page);
  await shows(page, 'a');
  await add(page, '<template route=""><h1>x</h1></template><template route="/app/(" route:guard="asked"><h1>x</h1></template><template route="/app/last"><h1>last</h1></template>');
  await go(page, '/app/last');
  await shows(page, 'last');
  expect(errors.get(page)!.length).toBe(2);
  expect(adapter.reports.protectsNothing(errors.get(page)![1], 'asked'), errors.get(page)![1]).toBe(true);
});

test('the first load waits for the scripts of the page; a view added later starts, one taken away stops', async ({ page }) => {
  await open(page, '/app/asked', { first: () => { (window as any).prepare = (t: any) => { t.answer = () => false; document.addEventListener('DOMContentLoaded', () => { t.answer = () => true; }); }; } });
  await shows(page, 'asked');
  await page.evaluate(() => {
    const view = document.querySelector('route-view')!;
    const second = view.cloneNode(true) as Element;
    second.querySelector('h1')!.remove();
    view.after(second);
  });
  await shows(page, 'asked', 'asked');
  await page.evaluate(() => document.querySelectorAll('route-view')[1].remove());
  const before = (await read(page, 'asked')).length;
  await go(page, '/app/asked?again');
  expect((await read(page, 'asked')).length).toBe(before + 1);
});

test('with `entry`, a start address outside `base` leads to the entry', async ({ page }) => {
  test.skip(!adapter.features.entry, 'the router has no `entry` attribute; the example leaves out `entry` and `base`');
  await open(page, '/', { first: () => { (window as any).prepare = () => {
    const view = document.getElementById('main')!;
    view.setAttribute('base', '/app');
    view.setAttribute('entry', '/b');
    view.innerHTML = '<template route="/a"><h1>a</h1></template><template route="/b"><h1>b</h1></template>';
  }; } });
  await shows(page, 'b');
  expect(await path(page)).toBe('/app/b');
  // A start address that a route matches stays, also when that is the route for every other address.
  for (const [address, shown] of [['/app/a', 'a'], ['/app/nowhere', 'any']]) {
    await open(page, address, { first: () => { (window as any).prepare = () => {
      const view = document.getElementById('main')!;
      view.setAttribute('base', '/app');
      view.setAttribute('entry', '/b');
      view.innerHTML = '<template route="/a"><h1>a</h1></template><template route="/b"><h1>b</h1></template><template route="*"><h1>any</h1></template>';
    }; } });
    await shows(page, shown);
    await settled(page);
    expect([await views(page), await path(page)]).toEqual([[shown], address]);
  }
});

test('the numbers and the reasons of the adapter are ones that the page allows', () => {
  expect(Number.isInteger(inARow) && inARow > 0 && inARow <= 20, 'at most 20 redirects and restarts in a row').toBe(true);
  expect(isFreshTime(freshFor), 'a finite, nonnegative freshness time; zero disables reuse').toBe(true);
  expect(Number.isInteger(kept) && kept > 0, 'a limited number of results').toBe(true);
  expect(typeof adapter.order.ownLoaderFirst, 'which loader starts first is said').toBe('boolean');
  for (const [name, why] of Object.entries(adapter.unchecked)) {
    expect(['keysDropped', 'expiresByItself']).toContain(name);
    expect(isReason(why), `the reason for ${name} is a text`).toBe(true);
  }
  expect([true, 1, {}, '', ' ', undefined].filter(isReason)).toEqual([]);
});

test('freshness accepts zero and positive times, but rejects invalid limits', () => {
  expect([0, 0.5, 30_000].map(isFreshTime)).toEqual([true, true, true]);
  expect([-1, NaN, Infinity, -Infinity, '0', null, undefined, false].filter(isFreshTime)).toEqual([]);
});

for (const waitingIn of ['neither', 'adapter', 'dependency'] as const) {
  test(`ROUTER_ADAPTER chooses the adapter, for the spec and for the page (top-level await in ${waitingIn})`, async ({ page }, testInfo) => {
    expect(CHOSEN).toBe(process.env.ROUTER_ADAPTER ? resolve(process.env.ROUTER_ADAPTER) : undefined);
    // An adapter with a mark, which it imports from a file beside it. All else comes from the adapter in use, at its own place.
    // Both stand in the test's output folder. Their tab gets that folder, beside the project of the adapter in use.
    const used = CHOSEN ?? resolve(ADAPTER.slice(1));
    mkdirSync(testInfo.outputDir, { recursive: true });
    const file = testInfo.outputPath('marked adapter #%.mjs');
    writeFileSync(testInfo.outputPath('mark.mjs'), `${waitingIn === 'dependency' ? 'await Promise.resolve();' : ''}\nexport const mark = 'marked';\n`);
    writeFileSync(file, `import { mark } from './mark.mjs';
export * from ${JSON.stringify(`./${relative(dirname(file), used).split(sep).map(encodeURIComponent).join('/')}`)};
export { mark };
${waitingIn === 'adapter' ? 'await Promise.resolve();' : ''}
if (globalThis.document) document.documentElement.dataset.adapter = mark;
`);
    // fixtures/router-tab.ts, as a run reads it that has this in ROUTER_ADAPTER.
    const TAB = require.resolve('./fixtures/router-tab');
    const readWith = (value?: string): typeof import('./fixtures/router-tab') => {
      const [now, loaded] = [process.env.ROUTER_ADAPTER, require.cache[TAB]];
      const put = (to?: string) => { if (to === undefined) delete process.env.ROUTER_ADAPTER; else process.env.ROUTER_ADAPTER = to; };
      put(value);
      delete require.cache[TAB];
      try { return require(TAB); } finally { put(now); require.cache[TAB] = loaded; }
    };
    const [none, marked] = [readWith(), readWith(file)];
    const [defaultAdapter, markedAdapter] = await Promise.all([none.loadAdapter(), marked.loadAdapter()]);
    expect([none.CHOSEN, (defaultAdapter as any).mark]).toEqual([undefined, undefined]);
    expect(defaultAdapter).toBe(await import(pathToFileURL(resolve(ADAPTER.slice(1))).href));
    expect([marked.CHOSEN, (markedAdapter as any).mark]).toEqual([file, 'marked']);
    expect(markedAdapter.modules).toEqual(adapter.modules);
    for (const [tab, mark] of [[none, undefined], [marked, 'marked']] as const) {
      const other = await tab.prepare(await page.context().newPage(), mark ? [none.projectOf(used), testInfo.outputDir] : undefined);
      await tab.open(other);
      await shows(other, 'a');
      expect(await other.evaluate(() => document.documentElement.dataset.adapter)).toBe(mark);
      await other.close();
    }
  });
}

test("a chosen adapter's tab gets the files of its project, on the test page's own origin, and no others", async ({ page }, testInfo) => {
  const put = (name: string, text: string) => {
    const file = testInfo.outputPath(name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    return file;
  };
  put('project/package.json', '{}');
  put('project/shared/sample.mjs', readFileSync(resolve(ADAPTER.slice(1)), 'utf8'));
  const neighbour = put('project/neighbour/ran.js', 'globalThis.ran = true;\n'); // Node reads the adapter too
  const file = put('project/adapters/adapter.mjs', "import '../neighbour/ran.js';\nexport * from '../shared/sample.mjs';\n");
  const outside = put('outside/kept.mjs', 'export const kept = 1;\n');
  const text = put('project/neighbour/notes.txt', 'notes\n');
  const link = testInfo.outputPath('project/neighbour/link.mjs');
  symlinkSync(outside, link);
  const folder = testInfo.outputPath('project/neighbour/folder.mjs');
  mkdirSync(folder);
  const added = put('added/more.mjs', 'export const more = 1;\n');

  const TAB = require.resolve('./fixtures/router-tab');
  const [previous, cached] = [process.env.ROUTER_ADAPTER, require.cache[TAB]];
  let tab: typeof import('./fixtures/router-tab');
  try {
    process.env.ROUTER_ADAPTER = file;
    delete require.cache[TAB];
    tab = require(TAB);
  } finally {
    if (previous === undefined) delete process.env.ROUTER_ADAPTER;
    else process.env.ROUTER_ADAPTER = previous;
    require.cache[TAB] = cached;
  }
  // No folders are named here: the tab gets those of the adapter's project.
  const other = await tab.prepare(await page.context().newPage());
  try {
    await tab.open(other);
    await shows(other, 'a'); // the adapter imports from folders beside its own
    expect(await other.evaluate(() => (window as any).ran)).toBe(true);
    const address = (path: string) => `/router-adapter-files${path.split(sep).map(encodeURIComponent).join('/')}`;
    const status = (path: string, from = other) => from.evaluate(async (to) => (await fetch(to)).status, address(path));
    expect(await status(neighbour)).toBe(200);
    for (const refused of [outside, added, link, folder, text, resolve('package.json'), `${neighbour}.none.js`]) expect(await status(refused), refused).toBe(404);
    // Where a test names folders, its tab gets those and nothing beside them.
    const wider = await tab.prepare(await page.context().newPage(), [tab.projectOf(file), dirname(added)]);
    await tab.open(wider);
    expect([await status(neighbour, wider), await status(added, wider), await status(outside, wider)]).toEqual([200, 200, 404]);
    await wider.close();
    // A page of another origin gets nothing, whether it asks its own origin or the test site.
    const site = await other.evaluate(() => location.origin);
    const script = (origin: string) => `<script>const done = (word) => parent.postMessage(word, '*');</script><script src="${origin}${address(neighbour)}" onload="done('ran')" onerror="done('refused')"></script>`;
    await other.route((url) => url.pathname === '/frame', (route) => route.fulfill({ contentType: 'text/html', body: script(new URL(route.request().url()).searchParams.get('from')!) }));
    for (const from of [site, 'https://other.example']) {
      expect(await other.evaluate((src) => new Promise((said) => {
        addEventListener('message', ({ data }) => said(data), { once: true });
        document.body.append(Object.assign(document.createElement('iframe'), { src }));
      }), `https://other.example/frame?from=${encodeURIComponent(from)}`), from).toBe('refused');
    }
  } finally {
    await other.close();
  }
});

test('under the addresses of the test pages only a document is the fixture', async ({ page }) => {
  await open(page);
  await shows(page, 'a');
  const before = served.get(page)!.count;
  const got = await page.evaluate(async () => (await fetch('/app/router.mjs')).text());
  expect(got).not.toContain('<route-view');
  expect(served.get(page)!.count).toBe(before);
});

test('this run uses the adapter that ROUTER_ADAPTER names, in the spec and in the page', async ({ page }) => {
  const named = process.env.ROUTER_ADAPTER ? resolve(process.env.ROUTER_ADAPTER) : undefined;
  expect(adapter).toBe(await import(pathToFileURL(named ?? resolve(ADAPTER.slice(1))).href));
  await open(page);
  const used = await page.evaluate(() => JSON.parse(document.querySelector('script[type="importmap"]')!.textContent!).imports['router-adapter'] as string);
  expect(decodeURIComponent(used)).toBe(named ? `/router-adapter-files${named}` : ADAPTER);
});

test('a form sent with POST and a download go their normal way', async ({ page }) => {
  await open(page);
  await shows(page, 'a');
  await page.evaluate(() => { document.body.insertAdjacentHTML('afterbegin', '<a id="file" href="/app/b" download="b.txt">b</a><form method="post" action="/app/b"><input name="x" value="1"></form>'); });
  const download = page.waitForEvent('download');
  await page.locator('#file').click();
  await download;
  await shows(page, 'a');
  const sent = page.waitForRequest((request) => request.method() === 'POST');
  await page.evaluate(() => { setTimeout(() => document.querySelector('form')!.requestSubmit()); });
  expect((await sent).postData()).toBe('x=1');
  await page.waitForURL('**/app/b');
});

test.describe("a move that changes only the '#' part", () => {
  test('is no navigation of the router: no guard, no loader, no drawing', async ({ page }) => {
    await open(page, '/app/full');
    await shows(page, 'full');
    await scroll(page, 200);
    await set(page, 'leave', '() => { t.loads.push("leave"); return true; }');
    await page.evaluate(() => { (window as any).before = document.querySelector('h1'); });
    const nothing = async () => {
      expect([(await read(page, 'asked')).length, (await read(page, 'loads')).length, (await read(page, 'events')).length]).toEqual([1, 1, 1]);
      expect(await page.evaluate(() => (window as any).before === document.querySelector('h1'))).toBe(true);
    };
    for (let times = 1; times <= 2; times += 1) { // the same link twice
      await page.evaluate(() => document.querySelector<HTMLElement>('a[href="#part"]')!.click());
      await poll(() => place(page)).toBeGreaterThan(1000);
      await nothing();
      await scroll(page, 200);
    }
    await go(page, '#part');
    await page.keyboard.press('Tab');
    expect(await focus(page)).toBe('In the part');
    await step(page, -1);
    await nothing();
  });

  test('is none either after a reload that failed', async ({ page }) => {
    await open(page, '/app/full');
    await shows(page, 'full');
    await set(page, 'answer', '() => { throw new Error("no"); }');
    await run(page, 'reload', true);
    await set(page, 'answer', '() => true');
    const asked = (await read(page, 'asked')).length;
    await go(page, '#part');
    expect((await read(page, 'asked')).length).toBe(asked);
  });

  test('changes the hash of the route, and the place before it is kept', async ({ page }) => {
    await open(page, '/app/part', { alone: true });
    await shows(page, 'part');
    await scroll(page, 300);
    await go(page, '#part');
    expect(await page.evaluate(() => { const { route } = document.querySelector('route-view') as any; return [route.hash, route.path]; })).toEqual(['part', '/app/part']);
    await go(page, '/app/b');
    await step(page, -2);
    await shows(page, 'part');
    await poll(() => place(page)).toBe(300);
  });

  test('counts for the way back, for the state and for the place', async ({ page }) => {
    await open(page, '/app/a', { alone: true });
    await scroll(page, 300);
    await go(page, '/app/a#x');
    await page.evaluate(() => (window as any).navigation.updateCurrentEntry({ state: { n: 1 } }));
    await scroll(page, 900);
    await set(page, 'answer', '() => false');
    await go(page, '/app/asked');
    await poll(() => path(page)).toBe('/app/a#x');
    await poll(() => state(page)).toEqual({ n: 1 });
    await poll(() => place(page)).toBe(900);
  });

  test('is a visit while another one is under way, and so is another address that the page writes itself', async ({ page }) => {
    await open(page, '/app/asked');
    await shows(page, 'asked');
    await set(page, 'answer', '() => t.wait()');
    await start(page, '/app/asked');
    await waiting(page, 1);
    await start(page, '/app/asked#x');
    await waiting(page, 2);
    await answer(page, 1, true);
    await poll(async () => (await read(page, 'events')).length).toBe(2);
    await page.evaluate(() => history.pushState(null, '', '/app/b'));
    await shows(page, 'b');
  });
});

test('an address that the address rules refuse is not followed, and the warning does not show it', async ({ page }) => {
  const unhandled: Error[] = [];
  page.on('pageerror', (error) => unhandled.push(error));
  await open(page);
  await shows(page, 'a');
  await page.evaluate(() => { (window as any).before = document.querySelector('h1'); });
  const refused = ['javascript:document.title="secret"', ' java\nscript:"secret"', 'DATA:text/html,secret', 'blob:secret', 'http://', 'https://[secret'];
  const router = (how: string, address: string) => page.evaluate(async ([name, to]) => { (document.querySelector('route-view') as any)[name](to); }, [how, address]); // nobody looks at the promises
  for (const how of ['navigate', 'prefetch']) for (const address of [...refused, '', ' ']) await router(how, address); // an empty one in silence
  await poll(() => errors.get(page)!.length).toBe(12);
  expect(errors.get(page)!.join()).not.toContain('secret');
  expect(await page.evaluate(() => [location.pathname, document.title, (window as any).before === document.querySelector('h1')])).toEqual(['/app/a', 'Router example', true]);
  expect(await page.evaluate(async () => {
    const { committed, finished } = (document.querySelector('route-view') as any).navigate('javascript:0');
    return (await Promise.allSettled([committed, finished])).map((end: any) => end.reason?.name);
  })).toEqual(['NotSupportedError', 'NotSupportedError']);
  expect(unhandled).toEqual([]);
  expect(await page.evaluate(() => { // these two are allowed; here nothing opens them
    const { navigation } = window as any;
    const went: string[] = [];
    navigation.navigate = (to: string) => { went.push(to); };
    for (const to of ['mailto:a@example.com', 'tel:123']) (document.querySelector('route-view') as any).navigate(to);
    delete navigation.navigate;
    return went;
  })).toEqual(['mailto:a@example.com', 'tel:123']);
  await page.evaluate(() => { (document.querySelector('route-view') as any).navigate('/app/b?at=1:2', { state: { n: 1 } }); }); // no scheme
  await shows(page, 'b');
  expect(await state(page)).toEqual({ n: 1 });
  await router('navigate', `\n HT\ntP${(await page.evaluate(() => location.origin)).slice(4)}/app/a`); // read as the browser reads it
  await shows(page, 'a');
  const entry = () => page.evaluate(() => (window as any).navigation.currentEntry.key); // a replace keeps it
  const before = await entry();
  await page.evaluate(() => { (document.querySelector('route-view') as any).navigate('/app/b', { replace: true }); });
  await shows(page, 'b');
  expect(await entry()).toBe(before);
});

test('a guard that answers with a refused address counts as a no', async ({ page }) => {
  await open(page, '/app/leave');
  await shows(page, 'leave');
  await set(page, 'leave', '() => "javascript:secret"');
  await go(page, '/app/a');
  expect(await path(page)).toBe('/app/leave');
  await set(page, 'leave', '() => true');
  await set(page, 'answer', '() => "javascript:secret"');
  await start(page, '/app/asked');
  await poll(() => errors.get(page)!.length).toBe(2);
  await poll(() => path(page)).toBe('/app/leave');
  await shows(page, 'leave');
  expect(errors.get(page)!.join()).not.toContain('secret');
});

test('an address with a login is not followed, and an address with another @ is', async ({ page }) => {
  await open(page, '/app/leave');
  await shows(page, 'leave');
  await page.evaluate(() => { (window as any).before = document.querySelector('h1'); });
  const logins = [
    'https://secret@example.org/', 'HTTP://secret:word@example.org', '//secret@example.org/', 'https:secret@example.org',
    'https:/\\secret@example.org', '\\\\secret@example.org/', '/\t/secret@example.org/', 'https://@example.org/secret',
  ];
  for (const how of ['navigate', 'prefetch']) for (const address of logins) {
    const before = errors.get(page)!.length;
    await page.evaluate(([name, to]) => { (document.querySelector('route-view') as any)[name](to); }, [how, address]);
    await poll(() => errors.get(page)!.length, `${how} ${address}`).toBe(before + 1);
  }
  // Refused, so the person is where they were, and the view was not drawn again.
  expect(await page.evaluate(() => [location.pathname, (window as any).before === document.querySelector('h1')])).toEqual(['/app/leave', true]);
  await set(page, 'leave', '() => "//secret@example.org/"');
  await go(page, '/app/a');
  await set(page, 'leave', '() => true');
  await set(page, 'answer', '() => "//secret@example.org/"');
  await start(page, '/app/asked');
  await poll(() => errors.get(page)!.length).toBe(2 * logins.length + 2);
  await poll(() => path(page)).toBe('/app/leave');
  await shows(page, 'leave');
  expect(errors.get(page)!.join()).not.toContain('secret');
  const others = [
    '/u/sam@example.org', '/sam@example.org', 'sam@example.org', '?mail=sam@example.org', 'https://example.org/@sam', 'mailto:sam@example.org',
    'https://example.org?m=@sam', 'https://example.org#@sam', 'https://example.org\\@sam', '//example.org/@sam',
  ];
  const [went, meant] = await page.evaluate((addresses) => { // here nothing opens them
    const { navigation } = window as any;
    const given: string[] = [];
    navigation.navigate = (to: string) => { given.push(to); };
    for (const to of addresses) (document.querySelector('route-view') as any).navigate(to);
    delete navigation.navigate;
    // A router may hand on an address as it was written, or resolved: both lead to the same place.
    const resolved = (list: string[]) => list.map((to) => new URL(to, document.baseURI).href);
    return [resolved(given), resolved(addresses)];
  }, others);
  expect(went).toEqual(meant);
});

test('a prefetch of a local address with a login runs no loader', async ({ page }) => {
  await open(page);
  await shows(page, 'a');
  const host = await page.evaluate(() => location.host);
  for (const address of [`//secret@${host}/app/loaded`, `http://secret:word@${host}/app/loaded`]) await ahead(page, address);
  await settled(page);
  expect([await read(page, 'loads'), errors.get(page)!.length]).toEqual([[], 2]);
  await go(page, '/app/loaded'); // nothing was kept: the visit runs the loader
  await shows(page, 'loaded');
  expect((await read(page, 'loads')).length).toBe(1);
});

test('no message shows a query or a login', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const { t } = window as any;
    t.count = 0;
    t.answer = ({ query }: any) => {
      if (query.has('plain')) return 'mailto:secret@example.com';
      if (query.has('same')) return location.href.replace('//', '//secret@');
      if (query.has('login')) return `http://secret:secret@${location.host}/app/b`;
      t.count += 1;
      return `/app/asked?secret=${t.count}`;
    };
  });
  for (const query of ['plain&secret', 'same&secret', 'login&secret']) await go(page, `/app/asked?${query}`);
  expect(errors.get(page)!.length).toBeGreaterThan(2);
  const before = errors.get(page)!.length;
  await start(page, '/app/asked?secret');
  await poll(() => read(page, 'count')).toBeGreaterThan(inARow); // up to the limit in a row, and then its own report
  await poll(() => errors.get(page)!.slice(before).some((report) => (
    adapter.reports.tooManyRedirects(report, '/app/asked', '/app/asked')))).toBe(true);
  expect(errors.get(page)!.join()).not.toContain('secret');
});

test.describe('enter guards', () => {
  test('only true lets a person in; the guard gets both sides', async ({ page }) => {
    await open(page);
    await go(page, '/app/asked?x=1');
    await shows(page, 'asked');
    expect(await read(page, 'asked')).toEqual([['/app/asked?x=1', '/app/a']]);
    for (const code of ['() => undefined', '() => 1', '() => ""', '() => "http://"', '() => "javascript:void 0"', '() => "/app/asked?y=1#z"']) {
      await go(page, '/app/a');
      await shows(page, 'a');
      const before = errors.get(page)!.length;
      await set(page, 'answer', code);
      await go(page, '/app/asked?y=1');
      await poll(() => path(page), code).toBe('/app/a');
      await shows(page, 'a');
      expect(errors.get(page)!.length, code).toBe(before + 1);
    }
  });

  test('a refusal brings one route-change, for the page that is shown again', async ({ page }) => {
    await open(page);
    await go(page, '/app/b?q=1', { state: { n: 1 } });
    await shows(page, 'b');
    const before = await page.evaluate(() => (window as any).t.states.length as number);
    await set(page, 'answer', '() => false');
    await go(page, '/app/asked');
    await settled(page);
    await poll(() => path(page)).toBe('/app/b?q=1');
    expect(await page.evaluate((from) => (window as any).t.states.slice(from), before)).toEqual([{ n: 1 }]);
  });

  test('false goes back once, with query, hash and state, and is not reported', async ({ page }) => {
    await open(page);
    await go(page, '/app/b?q=1#x', { state: { n: 1 } });
    await scroll(page, 700);
    await set(page, 'answer', '() => false');
    await go(page, '/app/asked');
    await poll(() => path(page)).toBe('/app/b?q=1#x');
    await poll(() => state(page)).toEqual({ n: 1 });
    await shows(page, 'b');
    expect(await place(page)).toBe(700);
    expect(errors.get(page)).toEqual([]);
  });

  test('a refusal goes back to the same page, whatever its path looks like', async ({ page }) => {
    await open(page);
    await add(page, '<template route="*"><h1>any</h1></template>');
    const here = await page.evaluate(() => `${location.origin}//app.example/b?q=1#x`);
    await go(page, here);
    await shows(page, 'any');
    await set(page, 'answer', '() => false');
    await go(page, '/app/asked');
    await poll(async () => (await read(page, 'asked')).length).toBeGreaterThan(0);
    await settled(page);
    await poll(() => page.evaluate(() => location.href)).toBe(here);
    await shows(page, 'any');
    expect(errors.get(page)).toEqual([]);
  });

  test('a refusal of the same path with another query goes back to the query shown', async ({ page }) => {
    await open(page, '/app/asked?q=one');
    await shows(page, 'asked');
    await set(page, 'answer', '(to) => to.query.get("q") === "one"');
    await go(page, '/app/asked?q=two');
    await poll(() => path(page)).toBe('/app/asked?q=one');
    await shows(page, 'asked');
    await poll(async () => (await read(page, 'asked')).at(-1)).toEqual(['/app/asked?q=one', '/app/asked']); // the guard still gets where the person was
  });

  test('on a first load a refusal shows nothing; a second refusal in a row clears the view', async ({ page }) => {
    await open(page, '/app/missing');
    await poll(() => errors.get(page)!.length).toBe(1);
    await shows(page, '');
    await go(page, '/app/asked');
    await shows(page, 'asked');
    await set(page, 'answer', '() => false');
    await go(page, '/app/missing');
    await poll(() => path(page)).toBe('/app/asked');
    await shows(page, '');
  });

  test('the page before is forgotten on the way back, so its own guard sends nobody round in circles', async ({ page }) => {
    await open(page, '/app/asked');
    await shows(page, 'asked');
    await set(page, 'answer', '(to) => (to.path === "/app/asked" ? "/app/missing" : false)');
    await start(page, '/app/missing');
    await shows(page, '');
    await settled(page);
    expect((await read(page, 'asked')).length).toBe(2);
  });

  test('an inherited name is no guard', async ({ page }) => {
    await open(page);
    await add(page, '<template route="/app/odd" route:guard="toString"><h1>odd</h1></template>');
    await start(page, '/app/odd');
    await poll(() => errors.get(page)!.length).toBe(1);
    await poll(() => path(page)).toBe('/app/a');
  });

  /** Puts a value that is no function under a name. */
  const register = (page: Page, kind: 'guard' | 'loader', name: string, value: unknown) => page.evaluate((given) => { (window as any).t.register(...given); }, [kind, name, value] as const);

  const noFunctions = [undefined, null, false, 'text'];

  test('a name with something else than a function under it counts as a missing guard', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await add(page, '<template route="/app/odd" route:guard="odd"><h1>odd</h1></template>');
    for (const [index, value] of noFunctions.entries()) {
      await register(page, 'guard', 'odd', value);
      await start(page, '/app/odd');
      await poll(() => errors.get(page)!.length, String(value)).toBe(index + 1);
      expect(adapter.reports.notRegistered(errors.get(page)![index], 'route:guard', 'odd'), errors.get(page)![index]).toBe(true);
      await poll(() => path(page)).toBe('/app/a');
      await poll(async () => (await read(page, 'events')).map(([, shown]: string[]) => shown), String(value)).toEqual(Array(index + 2).fill('a')); // never 'odd'
    }
  });

  test('a name with something else than a function under it counts as a missing leave guard or loader', async ({ page }) => {
    await open(page);
    for (const [index, value] of noFunctions.entries()) {
      await go(page, '/app/leave');
      await register(page, 'guard', 'leave', value);
      await register(page, 'loader', 'load', value);
      await go(page, '/app/loaded');
      await shows(page, 'loaded');
      expect(errors.get(page)!.length, String(value)).toBe(2 * index + 2);
      expect(adapter.reports.notRegistered(errors.get(page)![2 * index], 'route:guard-leave', 'leave'), errors.get(page)![2 * index]).toBe(true);
      expect(adapter.reports.notRegistered(errors.get(page)![2 * index + 1], 'route:loader', 'load'), errors.get(page)![2 * index + 1]).toBe(true);
    }
  });

  test('an empty name counts as missing for a guard, a leave guard and a loader, whatever is registered under it', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await page.evaluate(() => {
      const { t } = window as any;
      t.register('guard', '', () => { t.loads.push('guard'); return true; });
      t.register('loader', '', () => { t.loads.push('loader'); });
    });
    await add(page, '<template route="/app/blank" route:guard="" route:loader="load"><h1>blank</h1></template><template route="/app/names" route:guard-leave="" route:loader=""><h1>names</h1></template>');
    await ahead(page, '/app/blank');
    await ahead(page, '/app/names');
    expect(errors.get(page)!.splice(0).length).toBe(1); // the loader
    await start(page, '/app/blank');
    await poll(() => errors.get(page)!.length).toBe(1);
    await poll(() => path(page)).toBe('/app/a');
    await poll(async () => (await read(page, 'events')).map(([, shown]: string[]) => shown)).toEqual(['a', 'a']); // never 'blank'
    await go(page, '/app/names');
    await shows(page, 'names');
    await go(page, '/app/a');
    await shows(page, 'a');
    expect([errors.get(page)!.length, await read(page, 'loads')]).toEqual([3, []]);
  });

  test('a route with nothing to show is reported: left out without a guard, else asked, and it clears the view', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await add(page, `<template route="/app/none" route:loader="load"></template><template route="/app/none"><h1>later</h1></template>
      <template route="/app/held" route:guard="asked" route:guard-leave="leave" route:loader="load"> <!-- nothing --> </template><template route="/app/held"><h1>later</h1></template>`);
    await go(page, '/app/none');
    await shows(page, 'later');
    expect(adapter.reports.nothingToShow(errors.get(page)![0], '/app/none'), errors.get(page)![0]).toBe(true);
    await go(page, '/app/a');
    await shows(page, 'a');
    const events = (await read(page, 'events')).length;

    await set(page, 'answer', '() => false');
    let before = errors.get(page)!.length;
    await go(page, '/app/held');
    await poll(() => path(page)).toBe('/app/a');
    await shows(page, 'a');
    await poll(async () => (await read(page, 'events')).length).toBe(events + 1); // the way back
    expect(errors.get(page)!.slice(before).filter((text) => text.includes('/app/held')).map((text) => adapter.reports.nothingToShow(text, '/app/held'))).toEqual([true]);

    await go(page, '/app/leave'); // a page with a leave guard
    await shows(page, 'leave');
    await set(page, 'answer', '() => true');
    before = errors.get(page)!.length;
    expect(await go(page, '/app/held')).toBe('done');
    expect([await views(page), await path(page)]).toEqual([[''], '/app/held']);
    expect(await page.evaluate(() => (document.querySelector('route-view') as any).route)).toBe(null);
    expect(errors.get(page)!.slice(before).filter((text) => text.includes('/app/held')).map((text) => adapter.reports.nothingToShow(text, '/app/held'))).toEqual([true]);
    expect([(await read(page, 'asked')).length, await read(page, 'loads'), (await read(page, 'events')).length]).toEqual([2, [], events + 2]);
    await set(page, 'leave', '() => { t.loads.push("leave"); return true; }');
    await go(page, '/app/a');
    await shows(page, 'a');
    expect(await read(page, 'loads')).toEqual([]); // nothing was current, so there is nothing to leave
  });

  test('no route is current on the way back after a refusal', async ({ page }) => {
    await open(page, '/app/asked');
    await shows(page, 'asked');
    await set(page, 'answer', 't.wait');
    await start(page, '/app/missing');
    await waiting(page, 1); // the page to go back to asks its guard
    const route = () => page.evaluate(() => (document.querySelector('route-view') as any).route?.path ?? null);
    expect(await route()).toBe(null);
    await answer(page, 0, true);
    await poll(route).toBe('/app/asked');
  });

  test('a template with only text, or with an element without text, has something to show', async ({ page }) => {
    await open(page);
    await add(page, '<template route="/app/text">only text</template><template route="/app/element"><hr></template>');
    const shown = () => page.evaluate(() => [document.querySelector('route-view')!.lastChild!.nodeName, (document.querySelector('route-view') as any).route.path]);
    await go(page, '/app/text');
    expect(await shown()).toEqual(['#text', '/app/text']);
    await go(page, '/app/element');
    expect(await shown()).toEqual(['HR', '/app/element']);
    expect(errors.get(page)).toEqual([]);
  });

  test('a guard that throws leaves the old page and fails the navigation', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await set(page, 'answer', '() => { throw new Error("broken"); }');
    expect(await go(page, '/app/asked')).toContain('broken');
    await shows(page, 'a');
    await clear(page); // that visit is over
    expect((await read(page, 'asked')).length).toBe(1);
  });

  test('the state that the page writes belongs to the page that is shown', async ({ page }) => {
    await open(page);
    await go(page, '/app/b', { state: { of: 'b' } });
    await set(page, 'answer', '() => t.wait()');
    await start(page, '/app/asked', { state: { of: 'asked' } });
    await waiting(page, 1);
    await page.evaluate(() => (window as any).navigation.updateCurrentEntry({ state: { of: 'pending' } }));
    await answer(page, 0, false);
    await poll(() => path(page)).toBe('/app/b');
    await poll(() => state(page)).toEqual({ of: 'b' });
    await page.evaluate(() => (window as any).navigation.updateCurrentEntry({ state: { of: 'b', more: 1 } }));
    await set(page, 'answer', '() => false');
    await go(page, '/app/asked');
    await poll(() => path(page)).toBe('/app/b');
    await poll(() => state(page)).toEqual({ of: 'b', more: 1 });
  });
});

test.describe('redirects', () => {
  test('an address sends the person there; a relative one is read from the page', async ({ page }) => {
    await open(page);
    await set(page, 'answer', '() => "b?from=guard"');
    await go(page, '/app/asked');
    await poll(() => path(page)).toBe('/app/b?from=guard');
    await shows(page, 'b');
  });

  test('a relative address is read from <base>, if there is one', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { const base = document.createElement('base'); base.href = '/app/deep/x/'; document.head.append(base); });
    await set(page, 'answer', '() => "../../b"');
    await start(page, '/app/asked');
    await poll(() => path(page)).toBe('/app/b');
  });

  test('before and after a refusal count together', async ({ page }) => {
    await open(page, '/app/asked?n=100');
    await shows(page, 'asked');
    const some = Math.ceil(inARow * 0.6); // redirects before the no: fewer than the limit, but not twice
    await set(page, 'answer', `(to) => { const n = Number(to.query.get("n")); return n === ${some} ? false : "/app/asked?n=" + (n + 1); }`);
    await start(page, '/app/asked?n=0');
    await shows(page, '');
    const asks = 1 + (some + 1) + (inARow - some + 1); // the first load; the redirects and the no; the rest on the way back
    await poll(async () => (await read(page, 'asked')).length).toBe(asks);
    await settled(page);
    expect((await read(page, 'asked')).length).toBe(asks);
  });

  test('a guard gets `from` with its whole address', async ({ page }) => {
    await open(page);
    await go(page, '/app/b?q=1#x');
    await shows(page, 'b');
    await set(page, 'answer', '(to, from) => from.url.href');
    await start(page, '/app/asked');
    await poll(() => path(page)).toBe('/app/b?q=1#x');
    await shows(page, 'b');
    expect([(await read(page, 'asked')).length, errors.get(page)]).toEqual([1, []]);
  });

  test('an absolute address of this origin is followed, and nothing is reported', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await set(page, 'answer', '() => location.origin + "/app/b?x=1#y"');
    await start(page, '/app/asked');
    await poll(() => path(page)).toBe('/app/b?x=1#y');
    await shows(page, 'b');
    expect(errors.get(page)).toEqual([]);
  });

  test('an absolute address whose path starts with two slashes keeps its origin and stays complete', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await add(page, '<template route="*"><h1>any</h1></template>');
    const there = await page.evaluate(() => `${location.origin}//app.example/b?q=1#x`);
    await set(page, 'answer', `() => ${JSON.stringify(there)}`);
    await start(page, '/app/asked');
    await poll(() => page.evaluate(() => location.href)).toBe(there);
    await shows(page, 'any');
    expect(errors.get(page)).toEqual([]);
  });

  test('stop at the adapter limit in a row and refuse; a new visit counts anew', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await set(page, 'answer', '(to) => "/app/asked?n=" + (Number(to.query.get("n")) + 1)');
    for (const times of [1, 2]) {
      await go(page, '/app/asked?n=0');
      await poll(() => errors.get(page)!.length).toBe(times);
      await poll(() => path(page)).toBe('/app/a');
      await shows(page, 'a');
      expect(await page.evaluate(() => (window as any).t.asked.length)).toBe((inARow + 1) * times);
    }
    expect(adapter.reports.tooManyRedirects(errors.get(page)![0], '/app/asked', '/app/asked'), errors.get(page)![0]).toBe(true);
  });
});

test.describe('leave guards', () => {
  test('an address counts as a redirect too', async ({ page }) => {
    await open(page, '/app/leave');
    await shows(page, 'leave');
    await set(page, 'leave', '() => "/app/asked?n=0"');
    await page.evaluate(() => { const { t } = window as any; let n = 0; t.answer = () => { n += 1; return `/app/asked?n=${n}`; }; });
    await start(page, '/app/a');
    await poll(() => errors.get(page)!.length).toBe(1);
    expect((await read(page, 'asked')).length).toBe(inARow);
    expect(adapter.reports.tooManyRedirects(errors.get(page)![0], '/app/asked', '/app/asked'), errors.get(page)![0]).toBe(true);
  });

  test('false holds the person, true lets them go, a promise does not hold', async ({ page }) => {
    await open(page, '/app/leave');
    await set(page, 'leave', '() => false');
    await go(page, '/app/a');
    expect(await path(page)).toBe('/app/leave');
    await shows(page, 'leave');
    await set(page, 'leave', '() => Promise.resolve(false)');
    await go(page, '/app/a');
    await shows(page, 'a');
    expect(errors.get(page)!.length).toBe(1);
  });

  test('an address sends the person there, without asking again', async ({ page }) => {
    await open(page, '/app/leave');
    await set(page, 'leave', '() => { t.loads.push("asked"); return "b"; }');
    await go(page, '/app/a');
    await shows(page, 'b');
    expect(await path(page)).toBe('/app/b');
    expect(await read(page, 'loads')).toEqual(['asked']);
  });

  test('an empty, invalid or same address counts as no and is reported', async ({ page }) => {
    await open(page, '/app/leave?x=1');
    await shows(page, 'leave');
    await page.evaluate(() => { (window as any).before = document.querySelector('h1'); });
    const answers = ['', 'http://', 'javascript:void 0', 'data:text/html,x', '/app/leave?x=1#y'];
    for (const [index, text] of answers.entries()) {
      await set(page, 'leave', `() => ${JSON.stringify(text)}`);
      await go(page, '/app/a');
      await poll(() => errors.get(page)!.length, text).toBe(index + 1);
      expect(await path(page)).toBe('/app/leave?x=1');
      expect(await page.evaluate(() => (window as any).before === document.querySelector('h1'))).toBe(true);
    }
  });

  test('a late yes keeps the state and the history mode', async ({ page }) => {
    await open(page, '/app/a');
    await go(page, '/app/leave');
    await dialog(page);
    const entry = () => page.evaluate(() => (window as any).navigation.currentEntry.key); // a replace keeps it
    const before = await entry();
    await go(page, '/app/b', { history: 'replace', state: { cart: 1 } });
    await answer(page, 0, true);
    await shows(page, 'b');
    expect(await state(page)).toEqual({ cart: 1 });
    expect(await entry()).toBe(before);
  });

  test('a no in the dialog keeps the person, and it asks again the next time', async ({ page }) => {
    await open(page, '/app/leave');
    await dialog(page);
    await go(page, '/app/a');
    await answer(page, 0, false);
    await settled(page);
    expect(await path(page)).toBe('/app/leave');
    await go(page, '/app/a');
    await answer(page, 1, true);
    await shows(page, 'a');
    await go(page, '/app/leave');
    await go(page, '/app/b');
    await waiting(page, 3);
    expect(await path(page)).toBe('/app/leave');
  });

  test('is not asked about a step that cannot be cancelled', async ({ page }) => {
    await open(page, '/app/a');
    await go(page, '/app/leave');
    await set(page, 'leave', '() => { t.loads.push("asked"); return false; }');
    await page.evaluate(() => Object.defineProperty(Event.prototype, 'cancelable', { get: () => false }));
    await step(page, -1);
    await shows(page, 'a');
    expect(await read(page, 'loads')).toEqual([]);
  });

  test('a no while Back is under way: the old page stays, and its place counts later', async ({ page }) => {
    await open(page, '/app/asked');
    await shows(page, 'asked');
    await go(page, '/app/leave');
    await scroll(page, 400);
    await set(page, 'answer', '() => t.wait()');
    await startStep(page, -1);
    await waiting(page, 1);
    await set(page, 'leave', '() => false');
    await start(page, '/app/b');
    await poll(() => place(page)).toBe(400);
    await scroll(page, 1200);
    await set(page, 'leave', '() => true');
    await startStep(page, 1);
    await poll(() => path(page)).toBe('/app/leave');
    await settled(page);
    await shows(page, 'leave');
    await poll(() => place(page)).toBe(1200);
  });

  for (const [how, count, at] of [['back', -1, 'behind'], ['forward', 1, 'ahead']] as const) {
    test(`a late yes to a step ${how} keeps the state of the page it goes to`, async ({ page }) => {
      await open(page, '/app/a');
      await go(page, '/app/b?behind', { state: { at: 'behind' } });
      await go(page, '/app/leave');
      await go(page, '/app/b?ahead', { state: { at: 'ahead' } });
      await step(page, -1);
      await shows(page, 'leave');
      await dialog(page);
      await startStep(page, count);
      await waiting(page, 1);
      await answer(page, 0, true);
      await poll(() => path(page)).toBe(`/app/b?${at}`);
      await shows(page, 'b');
      await poll(() => state(page)).toEqual({ at });
    });
  }

  test('a yes to a step back to the same address makes a new entry', async ({ page }) => {
    await open(page, '/app/leave');
    await shows(page, 'leave');
    await go(page, '/app/leave', { history: 'push' });
    const keys = () => page.evaluate(() => { const { navigation } = window as any; return { at: navigation.currentEntry.key as string, all: navigation.entries().map((entry: any) => entry.key) as string[] }; });
    const before = await keys();
    await dialog(page);
    const shown = (await read(page, 'events')).length;
    await step(page, -1);
    await waiting(page, 1);
    await answer(page, 0, true);
    await poll(async () => (await read(page, 'events')).length).toBe(shown + 1);
    await settled(page);
    const after = await keys();
    expect(before.all).not.toContain(after.at);
    expect(after.all, 'the entry that was left can still be gone back to').toContain(before.at);
  });

  test('a yes to an address is none to the same path with another query', async ({ page }) => {
    await open(page, '/app/leave');
    await shows(page, 'leave');
    await dialog(page);
    await go(page, '/app/b?item=1');
    await page.evaluate(() => { const { t, navigation } = window as any; navigation.addEventListener('navigate', (event: any) => { event.preventDefault(); t.kept = event.info; }, { once: true }); });
    await answer(page, 0, true);
    await poll(() => page.evaluate(() => (window as any).t.kept !== undefined)).toBe(true);
    await settled(page);
    await page.evaluate(() => {
      const { t, navigation } = window as any;
      const { committed, finished } = navigation.navigate('/app/b?item=2', { info: t.kept });
      for (const end of [committed, finished]) end.catch(() => {});
    });
    await waiting(page, 2);
    await settled(page);
    expect(await path(page)).toBe('/app/leave');
  });

  test('a late yes counts only while no page has been drawn since', async ({ page }) => {
    await open(page, '/app/leave');
    await dialog(page);
    await go(page, '/app/a?1');
    await go(page, '/app/a?2');
    await waiting(page, 2);
    await answer(page, 0, true);
    await poll(() => path(page)).toBe('/app/a?1');
    await shows(page, 'a');
    await answer(page, 1, true);
    await settled(page);
    expect(await path(page)).toBe('/app/a?1');
  });
});

test.describe('the dialog of a leave guard belongs to its router', () => {
  test('a late yes to a reload reloads, with the state', async ({ page }) => {
    await open(page, '/app/a');
    await go(page, '/app/leave', { state: { cart: 1 } });
    await dialog(page);
    await page.evaluate(() => { const { t, navigation } = window as any; t.types = []; navigation.addEventListener('navigate', ({ navigationType }: any) => { t.types.push(navigationType); }); });
    await page.evaluate(() => { const { committed, finished } = (window as any).navigation.reload({ state: { cart: 2 } }); for (const end of [committed, finished]) end.catch(() => {}); });
    await waiting(page, 1);
    await answer(page, 0, true);
    await poll(() => read(page, 'types')).toEqual(['reload', 'reload']);
    await poll(() => state(page)).toEqual({ cart: 2 });
    expect(await path(page)).toBe('/app/leave');
  });

  for (const type of ['reload', 'replace'] as const) { // both act on the entry that is current
    test(`a late yes to a ${type} does nothing once another entry is current`, async ({ page }) => {
      await open(page, '/app/a');
      await go(page, '/app/leave', { state: { cart: 1 } });
      await dialog(page);
      await set(page, 'load', 't.wait');
      await page.evaluate((kind) => {
        const { navigation } = window as any;
        const { committed, finished } = kind === 'reload' ? navigation.reload() : navigation.navigate('/app/b', { history: 'replace' });
        for (const end of [committed, finished]) end.catch(() => {});
      }, type);
      await waiting(page, 1);
      await start(page, '/app/loaded', { state: { other: 1 } });
      await waiting(page, 2);
      await answer(page, 1, true);
      await waiting(page, 3); // its loader: the page asked about is still shown
      await answer(page, 0, true);
      await settled(page);
      expect(await path(page)).toBe('/app/loaded');
      expect(await page.evaluate(() => (window as any).navigation.currentEntry.getState())).toEqual({ other: 1 });
      expect((await read(page, 'open')).length).toBe(3);
    });
  }

  // A reload and a replace act on the entry that is current, so a yes to them holds for that entry only. The other kinds go to
  // a page, from whichever entry. The entry changes here with no page drawn: to the same address, while its loader still runs.
  for (const { kind, onEntry } of [
    { kind: 'push', onEntry: false }, { kind: 'replace', onEntry: true }, { kind: 'reload', onEntry: true },
    { kind: 'back', onEntry: false }, { kind: 'forward', onEntry: false },
  ] as const) {
    test.describe(`a yes to a step of the kind ${kind}`, () => {
      /** Starts a step of this kind from the page shown; `info` goes along. */
      const act = (page: Page, how: string, info = false) => page.evaluate(([type, kept]) => {
        const { t, navigation } = window as any;
        const options = kept ? { info: t.kept } : {};
        const { committed, finished } = type === 'push' || type === 'replace' ? navigation.navigate('/app/b', { ...options, history: type }) : navigation[type as string](options);
        for (const end of [committed, finished]) end.catch(() => {});
      }, [how, info] as const);
      const entry = (page: Page) => page.evaluate(() => (window as any).navigation.currentEntry.id as string);
      const entryKey = (page: Page) => page.evaluate(() => (window as any).navigation.currentEntry.key as string);
      const ask = async (page: Page) => {
        await open(page, '/app/b');
        await go(page, '/app/full', { history: 'push' });
        await go(page, '/app/b', { history: 'push' });
        await step(page, -1);
        await shows(page, 'full');
        await dialog(page);
        await set(page, 'load', 't.wait');
        await act(page, kind);
        await waiting(page, 1);
      };
      /** Another entry becomes current, and the page asked about is still shown. */
      const change = async (page: Page, how: 'push' | 'replace') => {
        const [before, key] = [await entry(page), await entryKey(page)];
        await start(page, '/app/full', { history: how });
        await waiting(page, 2);
        await answer(page, 1, true);
        await waiting(page, 3); // its loader
        expect(await entry(page)).not.toBe(before);
        expect(await entryKey(page) === key).toBe(how === 'replace'); // a replaced entry keeps its key, and is another entry
        await shows(page, 'full');
      };
      /** The step that was agreed to is cancelled, and its info is kept. */
      const cancel = async (page: Page) => {
        await page.evaluate(() => { const { t, navigation } = window as any; navigation.addEventListener('navigate', (event: any) => { event.preventDefault(); t.kept = event.info; }, { once: true }); });
        await answer(page, 0, true);
        await poll(() => page.evaluate(() => (window as any).t.kept !== undefined)).toBe(true);
        await settled(page);
      };
      const again = kind === 'back' || kind === 'forward' ? 'push' : kind; // after a yes, the page is gone to
      const loads = async (page: Page) => (await read(page, 'loads')).length as number;
      /** The step passes, and nobody is asked: only a reload opens something, the loader of its page. */
      const goesOn = async (page: Page, act: () => Promise<unknown>) => {
        const before = [await opened(page), await loads(page)];
        await act();
        const more = kind === 'reload' ? 1 : 0;
        if (more) await poll(() => loads(page)).toBe(before[1] + 1);
        else await poll(() => path(page)).toBe('/app/b');
        await settled(page);
        expect([await opened(page), await loads(page)]).toEqual([before[0] + more, before[1] + more]);
      };
      /** The step does not pass: the entry and the page stay, no loader starts, and there are this many new questions. */
      const stays = async (page: Page, act: () => Promise<unknown>, questions: number) => {
        const before = [await entry(page), await opened(page), await loads(page)] as const;
        await act();
        await waiting(page, before[1] + questions);
        await settled(page);
        expect([await entry(page), await opened(page), await loads(page), await path(page)]).toEqual([before[0], before[1] + questions, before[2], '/app/full']);
      };

      test('holds while the entry stays the same', async ({ page }) => {
        await ask(page);
        await cancel(page);
        await goesOn(page, () => act(page, again, true));
      });

      if (kind === 'push') {
        test('does not hold for a replace to the same address at the same entry: it is asked again', async ({ page }) => {
          await ask(page);
          await cancel(page);
          await stays(page, () => act(page, 'replace', true), 1);
        });
      }

      for (const how of ['push', 'replace'] as const) {
        test(`that comes after another entry is current by a ${how} ${onEntry ? 'does nothing' : 'still leads there'}`, async ({ page }) => {
          await ask(page);
          await change(page, how);
          const yes = () => answer(page, 0, true);
          await (onEntry ? stays(page, yes, 0) : goesOn(page, yes));
        });

        test(`that is used after another entry is current by a ${how} ${onEntry ? 'does not hold: it is asked again' : 'still holds'}`, async ({ page }) => {
          await ask(page);
          await cancel(page);
          await change(page, how);
          const use = () => act(page, again, true);
          await (onEntry ? stays(page, use, 1) : goesOn(page, use));
        });
      }
    });
  }

  test('a yes goes with its own step only: one that a listener starts meanwhile is asked about', async ({ page }) => {
    await open(page, '/app/leave');
    await dialog(page);
    await go(page, '/app/a');
    await page.evaluate(() => { const { navigation } = window as any; navigation.addEventListener('navigate', () => { navigation.navigate('/app/b').finished.catch(() => {}); }, { once: true }); });
    await answer(page, 0, true);
    await waiting(page, 2);
    await settled(page);
    expect(await path(page)).toBe('/app/leave');
  });

  test('a step back to an entry with the same address is asked about once', async ({ page }) => {
    await open(page, '/app/leave');
    await shows(page, 'leave');
    await go(page, '/app/leave', { history: 'push' });
    await dialog(page);
    const shown = (await read(page, 'events')).length;
    await step(page, -1);
    await waiting(page, 1);
    await answer(page, 0, true);
    await poll(async () => (await read(page, 'events')).length).toBe(shown + 1);
    await settled(page);
    expect([await opened(page), await path(page)]).toEqual([1, '/app/leave']);
  });

  test('a yes goes with its own destination: a step that a listener forwards elsewhere is asked about', async ({ page }) => {
    await open(page, '/app/leave');
    await dialog(page);
    await go(page, '/app/a');
    await page.evaluate(() => {
      const { navigation } = window as any;
      navigation.addEventListener('navigate', (event: any) => { // the agreed step is cancelled, and its info goes on
        event.preventDefault();
        navigation.navigate('/app/b', { info: event.info }).finished.catch(() => {});
      }, { once: true });
    });
    await answer(page, 0, true);
    await waiting(page, 2);
    await settled(page);
    expect(await path(page)).toBe('/app/leave');
  });

  test('a yes to going to a page is none to a step back to the same address', async ({ page }) => {
    await open(page, '/app/b');
    await go(page, '/app/leave');
    await dialog(page);
    await go(page, '/app/b');
    await page.evaluate(() => {
      const { navigation } = window as any;
      navigation.addEventListener('navigate', (event: any) => { // the agreed step is cancelled, and its info goes on with a step back
        event.preventDefault();
        const { committed, finished } = navigation.back({ info: event.info });
        for (const end of [committed, finished]) end.catch(() => {});
      }, { once: true });
    });
    await answer(page, 0, true);
    await waiting(page, 2);
    await settled(page);
    expect(await path(page)).toBe('/app/leave');
  });

  test("a page's own Map as info does not keep a yes", async ({ page }) => {
    await open(page, '/app/leave');
    await shows(page, 'leave');
    await dialog(page);
    const leave = () => page.evaluate(() => {
      const { committed, finished } = (window as any).navigation.navigate('/app/a', { info: (window as any).own ??= new Map() });
      for (const end of [committed, finished]) end.catch(() => {});
    });
    await leave();
    await waiting(page, 1);
    await page.evaluate(() => { (window as any).navigation.addEventListener('navigate', (event: Event) => event.preventDefault(), { once: true }); });
    await answer(page, 0, true); // the step that was agreed to draws nothing
    await settled(page);
    await leave();
    await waiting(page, 2);
    expect(await path(page)).toBe('/app/leave');
  });

  test('a yes holds for the same step sent once more, also with another state, until a page is drawn', async ({ page }) => {
    await open(page, '/app/leave');
    await shows(page, 'leave');
    await dialog(page);
    /** Sends the step with the info that is kept; `stop` cancels it and keeps its info. */
    const send = (cart: number, stop: boolean) => page.evaluate(([count, cancels]) => {
      const { t, navigation } = window as any;
      if (cancels) navigation.addEventListener('navigate', (event: any) => { event.preventDefault(); t.kept = event.info; }, { once: true });
      const { committed, finished } = navigation.navigate('/app/b', { info: t.kept, state: { cart: count } });
      for (const end of [committed, finished]) end.catch(() => {});
    }, [cart, stop] as const);
    await start(page, '/app/b', { state: { cart: 1 } });
    await waiting(page, 1);
    await page.evaluate(() => { const { t, navigation } = window as any; navigation.addEventListener('navigate', (event: any) => { event.preventDefault(); t.kept = event.info; }, { once: true }); });
    await answer(page, 0, true);
    await poll(() => page.evaluate(() => (window as any).t.kept !== undefined)).toBe(true);
    await send(2, true);
    await settled(page);
    expect([await opened(page), await path(page)]).toEqual([1, '/app/leave']);
    await send(3, false);
    await shows(page, 'b');
    expect([await opened(page), await state(page)]).toEqual([1, { cart: 3 }]);
    // A page is drawn now, so the yes is over.
    await go(page, '/app/leave');
    await shows(page, 'leave');
    await send(4, false);
    await waiting(page, 2);
    expect(await path(page)).toBe('/app/leave');
  });

  test('in a shadow root: a late yes counts only while that router has drawn no page since', async ({ page }) => {
    await open(page, '/app/leave');
    await shows(page, 'leave');
    await page.evaluate(() => {
      const { t } = window as any;
      const view = document.querySelector('route-view')!;
      const host = document.createElement('div');
      document.body.append(host);
      host.attachShadow({ mode: 'closed' }).append(view);
      t.leave = t.askBeforeLeaving(t.wait, view);
    });
    await go(page, '/app/a?1');
    await go(page, '/app/a?2');
    await waiting(page, 2);
    await answer(page, 0, true);
    await poll(() => path(page)).toBe('/app/a?1');
    await settled(page);
    await answer(page, 1, true);
    await settled(page);
    expect(await path(page)).toBe('/app/a?1');
  });

  /** A second router after the first one, with these templates and a leave guard "other" of its own. */
  const second = (page: Page, templates: string) => page.evaluate((html) => {
    const { t } = window as any;
    const view = document.createElement('route-view');
    view.innerHTML = html;
    t.register('guard', 'other', t.askBeforeLeaving(t.wait, view));
    document.body.append(view);
  }, templates);

  test('of two routers: a page that its own has drawn counts, also while the other one still loads', async ({ page }) => {
    await open(page, '/app/b');
    await second(page, '<template route="/app/b" route:guard-leave="other"><h1>second b</h1></template><template route="/app/loaded"><h1>second</h1></template>');
    await shows(page, 'b', 'second b');
    await set(page, 'load', 't.wait');
    await go(page, '/app/loaded?1');
    await go(page, '/app/loaded?2');
    await waiting(page, 2);
    await answer(page, 0, true);
    await shows(page, 'b', 'second'); // the first one waits for its loader
    await waiting(page, 3);
    await answer(page, 1, true);
    await settled(page);
    expect(await path(page)).toBe('/app/loaded?1');
  });

  test('of two routers that both guard their page: each asks once, and then the person leaves', async ({ page }) => {
    await open(page, '/app/leave');
    await dialog(page);
    await second(page, '<template route="/app/leave" route:guard-leave="other"><h1>second</h1></template><template route="/app/a"><h1>second a</h1></template>');
    await shows(page, 'leave', 'second');
    await go(page, '/app/a');
    await answer(page, 0, true);
    await waiting(page, 2);
    expect(await path(page)).toBe('/app/leave');
    await answer(page, 1, true);
    await shows(page, 'a', 'second a');
    expect((await read(page, 'open')).length).toBe(2);
  });

  for (const [what, yes, shown] of [['has drawn a page', true, 'more'], ['has got a no', false, 'leave']] as const) {
    test(`of two routers that both guard their page: a yes does not count any more once its router ${what} since`, async ({ page }) => {
      await open(page, '/app/leave');
      await dialog(page);
      await add(page, '<template route="/app/more" route:guard-leave="leave"><h1>more</h1></template>');
      await second(page, '<template route="/app/leave" route:guard-leave="other"><h1>second</h1></template><template route="/app/a"><h1>second a</h1></template>');
      await shows(page, 'leave', 'second');
      await go(page, '/app/a');
      await answer(page, 0, true); // the first one
      await waiting(page, 2); // the second one asks, and stays open
      await go(page, '/app/more'); // only the first one has it
      await waiting(page, 3);
      await answer(page, 2, yes);
      await shows(page, shown, 'second');
      await settled(page);
      await answer(page, 1, true);
      await waiting(page, 4); // the first one asks again
      expect(await path(page)).toBe(`/app/${shown}`);
    });
  }

  test('a yes does not count when another router has taken the place of its own', async ({ page }) => {
    await open(page, '/app/leave');
    await dialog(page);
    await go(page, '/app/a');
    await waiting(page, 1);
    await page.evaluate(() => { const view = document.querySelector('route-view')!; view.replaceWith(view.cloneNode(true)); });
    await settled(page);
    await answer(page, 0, true);
    await settled(page);
    expect(await path(page)).toBe('/app/leave');
  });
});

test('a navigation that is overtaken changes nothing, on the first load too', async ({ page }) => {
  await open(page, '/app/a');
  await set(page, 'answer', '() => t.wait()');
  await start(page, '/app/asked');
  await waiting(page, 1);
  await go(page, '/app/b');
  await answer(page, 0, '/login');
  await settled(page);
  await shows(page, 'b');

  await open(page, '/app/asked', { first: () => { (window as any).prepare = (t: any) => { t.answer = () => t.wait(); }; } });
  await waiting(page, 1);
  await go(page, '/app/b');
  await answer(page, 0, true);
  await settled(page);
  await shows(page, 'b');
});

for (const [how, moves] of [['cancels a navigation', false], ['moves the view and cancels a navigation', true]] as const) {
  test(`a later listener ${how}: the page that was loading is loaded again, and shown`, async ({ page }) => {
    const cancel = () => page.evaluate((move) => {
      (window as any).navigation.addEventListener('navigate', (event: Event) => {
        if (move) document.body.append(document.querySelector('route-view')!);
        event.preventDefault();
      }, { once: true });
    }, moves);
    // On the first load.
    await open(page, '/app/asked', { first: () => { (window as any).prepare = (t: any) => { t.answer = () => t.wait(); }; } });
    await waiting(page, 1);
    await cancel();
    expect(await go(page, '/app/b')).not.toBe('done');
    await waiting(page, 2);
    await answer(page, 1, true);
    await shows(page, 'asked');
    expect(await path(page)).toBe('/app/asked');

    // On a visit whose address the browser shows already.
    await go(page, '/app/a');
    await start(page, '/app/asked');
    await waiting(page, 3);
    await cancel();
    expect(await go(page, '/app/b')).not.toBe('done');
    await waiting(page, 4);
    await answer(page, 3, true);
    await shows(page, 'asked');
    expect(await path(page)).toBe('/app/asked');

    // With nothing under way the page stays, and nobody is asked again.
    await cancel();
    expect(await go(page, '/app/b')).not.toBe('done');
    await settled(page);
    await shows(page, 'asked');
    expect((await read(page, 'asked')).length).toBe(4);
  });
}

test('a later listener cancels a navigation after a guard has failed: nobody is asked again, and the page stays as it is', async ({ page }) => {
  const cancelled = async () => {
    await page.evaluate(() => { (window as any).navigation.addEventListener('navigate', (event: Event) => event.preventDefault(), { once: true }); });
    expect(await go(page, '/app/b')).not.toBe('done');
    await settled(page);
  };
  await open(page, '/app/a');
  await shows(page, 'a');
  await page.evaluate(() => { document.querySelector('route-view h1')!.id = 'edited'; });
  await set(page, 'answer', '() => { throw new Error("broken"); }');
  expect(await go(page, '/app/asked')).toContain('broken');
  await set(page, 'answer', '() => true');
  await cancelled();
  expect((await read(page, 'asked')).length).toBe(1);
  expect(await page.evaluate(() => !!document.getElementById('edited'))).toBe(true);
});

for (const kind of ['push', 'replace', 'reload', 'traverse'] as const) {
  test(`a later listener cancels a navigation: the visit that is started again is still a ${kind} for its guard`, async ({ page }) => {
    await open(page, '/app/asked');
    await shows(page, 'asked');
    if (kind !== 'reload') await go(page, '/app/a');
    await page.evaluate(() => { const { t } = window as any; t.kinds = []; t.answer = (to: any) => { t.kinds.push(to.navigationType); return t.wait(); }; });
    if (kind === 'traverse') await startStep(page, -1);
    else if (kind === 'reload') await page.evaluate(() => { const { committed, finished } = (window as any).navigation.reload(); for (const end of [committed, finished]) end.catch(() => {}); });
    else await start(page, '/app/asked', { history: kind });
    await waiting(page, 1);
    await page.evaluate(() => { (window as any).navigation.addEventListener('navigate', (event: Event) => event.preventDefault(), { once: true }); });
    expect(await go(page, '/app/b')).not.toBe('done');
    await waiting(page, 2);
    expect(await read(page, 'kinds')).toEqual([kind, kind]);
    await answer(page, 1, true);
    await shows(page, 'asked');
    expect(await path(page)).toBe('/app/asked');
  });
}

/** Makes the steps come to nothing: the page's own listener stands before the one of the view, a later one after it. */
const cancelling = () => {
  const cancel = (when: string) => (event: Event) => { if ((window as any).cancel === when) event.preventDefault(); };
  (window as any).navigation.addEventListener('navigate', cancel('earlier'));
  (window as any).cancelLater = () => { (window as any).navigation.addEventListener('navigate', cancel('later')); };
};
const cancels = (page: Page, when: 'earlier' | 'later' | null) => page.evaluate((value) => { (window as any).cancel = value; }, when);
/** Steps of each kind that the router finds, as a page makes them. */
const steps = {
  'an ordinary step': () => { (window as any).navigation.navigate('/app/b').committed.catch(() => {}); },
  'a reload': () => { (window as any).navigation.reload().committed.catch(() => {}); },
  'a form sent with POST': () => { const form = Object.assign(document.createElement('form'), { method: 'post', action: '/app/b' }); document.body.append(form); form.submit(); form.remove(); },
  'a step to another site': () => { location.href = 'https://other.example/'; },
  'a step to an address without a route': () => { location.href = '/app/none'; },
};
const pressLink = (page: Page, link: { href: string; download?: string }) => page.evaluate((given) => {
  const a = Object.assign(document.createElement('a'), given);
  document.body.append(a);
  a.click();
  a.remove();
}, link);

test.describe('a step ends the visit under way and comes to nothing: the visit starts again', () => {
  const visiting = async (page: Page) => {
    await open(page, '/app/a', { first: cancelling });
    await shows(page, 'a');
    await page.evaluate(() => { (window as any).cancelLater(); });
    await set(page, 'answer', 't.wait');
    await start(page, '/app/asked');
    await waiting(page, 1);
  };
  const goesOn = async (page: Page) => {
    await waiting(page, 2);
    await answer(page, 1, true);
    await shows(page, 'asked');
    expect(await path(page)).toBe('/app/asked');
  };

  for (const when of ['earlier', 'later'] as const) {
    for (const [what, does] of Object.entries(steps)) {
      test(`${what}, and the ${when} listener cancels it`, async ({ page }) => {
        await visiting(page);
        await cancels(page, when);
        await page.evaluate(does);
        await goesOn(page);
      });
    }
  }

  test.describe('a form that is still under way', () => {
    // While it is, a test cannot ask the page anything, so the page notes by itself what happens, and says when to go on.
    const slow = (url: URL) => url.pathname.endsWith('/slow');
    const held: Route[] = [];
    let released = false;
    const nothing = (route: Route) => route.fulfill({ status: 204 }).catch(() => {});
    test.beforeEach(async ({ page }) => {
      held.length = 0;
      released = false;
      await page.route(slow, (route) => { if (released) return nothing(route); held.push(route); });
    });
    test.afterEach(async ({ page }) => { await page.unroute(slow); });
    /** The server answers with nothing, and the page stays. A request may also reach the test only after this. */
    const release = () => { released = true; return Promise.all(held.splice(0).map(nothing)); };
    const says = (page: Page, word: string) => page.waitForEvent('console', (message) => message.text() === word);
    const newer = {
      'another form': '<form method="post" action="/app/slow?2"><button id="press">press</button></form>',
      'a step to another site': '<a id="press" href="https://other.example/slow">press</a>',
      'an ordinary step': '<a id="press" href="/app/both">press</a>',
    };

    for (const [what, html] of Object.entries(newer)) {
      for (const by of ['a script', 'a press'] as const) {
        for (const cancelled of [false, true]) {
          test(`${what} by ${by} ends it and ${cancelled ? 'is cancelled: one restart' : 'goes on: no restart'}`, async ({ page }) => {
            await visiting(page);
            const [posted, seen] = [says(page, 'posted'), says(page, 'seen')];
            await page.evaluate(([markup, own, stopped]) => {
              const { t, navigation } = window as any;
              const turns = async () => { for (let turn = 0; turn < 8; turn += 1) await new Promise((next) => { setTimeout(next); }); };
              document.body.insertAdjacentHTML('beforeend', `<form id="first" method="post" action="/app/slow?1"></form>${markup}`);
              const press = document.getElementById('press')!;
              Object.assign(press.style, { position: 'fixed', left: '0', top: '0', width: '80px', height: '80px', zIndex: '9' });
              setTimeout(async () => {
                (document.getElementById('first') as HTMLFormElement).submit();
                await turns();
                t.before = t.asked.map(([to]: string[]) => to);
                if (stopped) (window as any).cancel = 'later';
                navigation.addEventListener('navigate', async () => {
                  await turns();
                  t.after = t.asked.map(([to]: string[]) => to);
                  console.info('seen');
                }, { once: true });
                console.info('posted');
                if (own) press.click();
              });
            }, [html, by === 'a script', cancelled] as const);
            await posted;
            if (by === 'a press') await page.mouse.click(40, 40);
            await seen;
            await release();
            expect(await read(page, 'before')).toEqual(['/app/asked']);
            expect(await read(page, 'after')).toEqual(['/app/asked', ...(cancelled ? ['/app/asked'] : what === 'an ordinary step' ? ['/app/both'] : [])]);
            if (!cancelled) return;
            await goesOn(page);
            expect((await read(page, 'asked')).length).toBe(2);
          });
        }
      }
    }

    // A visit that the router started again, and a first load, are no navigations of the browser: the router ends them itself.
    for (const [begun, address] of [['started again after a download', '/app/asked'], ['started again after a download', '/app/loaded'], ['that is the first load', '/app/asked'], ['that is the first load', '/app/loaded']] as const) {
      for (const [what, does] of [['a form', '<form method="post" action="/app/slow"><button id="press">press</button></form>'], ['a step to another site', newer['a step to another site']], ['a step to an address without a route', '<a id="press" href="/none/slow">press</a>']] as const) {
        const late = address === '/app/asked' ? 'an address from its guard' : 'the result of its loader';
        test(`${what} ends a visit ${begun}: ${late} comes too late and changes nothing`, async ({ page }) => {
          const again = begun.startsWith('started');
          await open(page, again ? '/app/a' : address, { first: () => { (window as any).prepare = (t: any) => { if (location.pathname !== '/app/a') t.answer = t.load = t.wait; }; } });
          if (again) {
            await shows(page, 'a');
            await set(page, 'answer', 't.wait');
            await set(page, 'load', 't.wait');
            await start(page, address);
            await waiting(page, 1);
            await pressLink(page, { href: '/app/file', download: 'x.txt' });
          }
          await waiting(page, again ? 2 : 1);
          const seen = says(page, 'seen');
          await page.evaluate(([markup, value]) => {
            const { t, navigation } = window as any;
            const turns = async () => { for (let turn = 0; turn < 8; turn += 1) await new Promise((next) => { setTimeout(next); }); };
            document.body.insertAdjacentHTML('beforeend', markup);
            setTimeout(async () => {
              document.getElementById('press')!.click();
              await turns();
              t.steps = 0;
              navigation.addEventListener('navigate', () => { t.steps += 1; });
              t.open.at(-1).resolve(value);
              await turns();
              t.after = [t.steps, t.views()[0], location.pathname, t.open.length];
              console.info('seen');
            });
          }, [does, address === '/app/asked' ? '/app/b' : 'late'] as const);
          await seen;
          await release();
          expect(await read(page, 'after')).toEqual([0, again ? 'a' : '', address, again ? 2 : 1]);
        });
      }
    }

    test('a cancelled step, and a step to another site in the same script that goes on: no restart', async ({ page }) => {
      await visiting(page);
      const seen = says(page, 'seen');
      await page.evaluate(() => {
        const { t, navigation } = window as any;
        setTimeout(async () => {
          (window as any).cancel = 'earlier';
          navigation.navigate('/app/b').committed.catch(() => {});
          (window as any).cancel = null;
          location.href = 'https://other.example/slow';
          for (let turn = 0; turn < 8; turn += 1) await new Promise((next) => { setTimeout(next); });
          t.after = t.asked.length;
          console.info('seen');
        });
      });
      await seen;
      await release();
      expect(await read(page, 'after')).toBe(1);
    });

    test('window.stop() ends it: the visit stays ended until the next step', async ({ page }) => {
      await visiting(page);
      await page.evaluate(() => {
        document.body.insertAdjacentHTML('beforeend', '<form id="first" method="post" action="/app/slow?1"></form>');
        setTimeout(() => {
          (document.getElementById('first') as HTMLFormElement).submit();
          setTimeout(() => { stop(); (window as any).stopped = true; }, 50);
        });
      });
      await page.waitForFunction(() => (window as any).stopped);
      await settled(page);
      expect((await read(page, 'asked')).length).toBe(1);
      await go(page, '/app/b');
      await shows(page, 'b');
    });
  });

  test('the person chooses to stay when the browser asks: a first load stays ended until the next step', async ({ page }) => {
    await open(page, '/app/asked', { first: () => { (window as any).prepare = (t: any) => { t.answer = t.wait; }; } });
    await waiting(page, 1);
    await page.evaluate(() => {
      addEventListener('beforeunload', (event) => event.preventDefault(), { once: true });
      document.body.insertAdjacentHTML('afterbegin', '<a id="out" href="https://other.example/slow">out</a>');
    });
    const kinds: string[] = [];
    page.once('dialog', (dialog) => { kinds.push(dialog.type()); void dialog.dismiss(); });
    await page.locator('#out').click({ noWaitAfter: true }); // a real click: the browser asks only a person who has used the page
    await poll(() => kinds).toEqual(['beforeunload']);
    await settled(page);
    await answer(page, 0, true); // too late: this visit is over
    await settled(page);
    expect([await opened(page), await views(page), await path(page)]).toEqual([1, [''], '/app/asked']);
    await go(page, '/app/b');
    await shows(page, 'b');
  });

  test('a download', async ({ page }) => {
    await visiting(page);
    await pressLink(page, { href: '/app/file', download: 'x.txt' });
    await goesOn(page);
  });

  test('an address for another program', async ({ page }) => {
    await visiting(page);
    await pressLink(page, { href: 'mailto:someone@example.invalid' });
    await goesOn(page);
  });

  test('the leave guard throws, and a later listener cancels the step', async ({ page }) => {
    await open(page, '/app/leave', { first: cancelling });
    await shows(page, 'leave');
    await page.evaluate(() => { (window as any).cancelLater(); });
    await set(page, 'answer', 't.wait');
    await start(page, '/app/asked');
    await waiting(page, 1);
    await set(page, 'leave', '() => { throw new Error("no answer"); }');
    await cancels(page, 'later');
    await start(page, '/app/b');
    await goesOn(page);
  });

  for (const what of ['an ordinary step', 'a step to an address without a route', 'a step to another site'] as const) {
    test(`also the first load: ${what}`, async ({ page }) => {
      await open(page, '/app/asked', { first: () => { (window as any).prepare = (t: any) => { t.answer = t.wait; }; } });
      await waiting(page, 1);
      await page.evaluate(() => { (window as any).navigation.addEventListener('navigate', (event: Event) => event.preventDefault(), { once: true }); });
      await page.evaluate(steps[what]);
      await waiting(page, 2); // the guard is asked again
      await answer(page, 0, true); // too late: this visit is over
      await settled(page);
      expect(await views(page)).toEqual(['']);
      await answer(page, 1, true);
      await shows(page, 'asked');
      expect(await path(page)).toBe('/app/asked');
    });
  }

  for (const kind of ['push', 'replace', 'reload', 'traverse'] as const) {
    test(`the guard hears of the same kind of step again: ${kind}`, async ({ page }) => {
      await open(page, '/app/asked', { first: cancelling });
      await shows(page, 'asked');
      if (kind !== 'reload') await go(page, '/app/a');
      await page.evaluate(() => { const { t } = window as any; t.kinds = []; t.answer = (to: any) => { t.kinds.push(to.navigationType); return t.wait(); }; });
      if (kind === 'reload') await run(page, 'reload', false);
      else if (kind === 'traverse') await startStep(page, -1);
      else await start(page, '/app/asked', { history: kind });
      await waiting(page, 1);
      await cancels(page, 'earlier');
      await page.evaluate(steps['a form sent with POST']);
      await waiting(page, 2);
      expect(await read(page, 'kinds')).toEqual([kind, kind]);
      await answer(page, 1, true);
      await shows(page, 'asked');
    });
  }

  test('it counts as a restart: a page that cancels a step each time comes to the limit', async ({ page }) => {
    await visiting(page);
    await cancels(page, 'later');
    for (let count = 1; count <= inARow; count += 1) {
      await page.evaluate(steps['an ordinary step']);
      await waiting(page, count + 1);
    }
    for (let more = 0; more < 3; more += 1) { await page.evaluate(steps['an ordinary step']); await settled(page); }
    expect((await read(page, 'asked')).length).toBe(inARow + 1);
  });
});

test.describe('a step that comes to nothing starts no visit again', () => {
  for (const [what, does] of Object.entries(steps)) {
    test(`whose guard had failed: ${what}`, async ({ page }) => {
      await open(page, '/app/a', { first: cancelling });
      await shows(page, 'a');
      await set(page, 'answer', '() => { throw new Error("no answer"); }');
      await go(page, '/app/asked');
      await cancels(page, 'earlier');
      await page.evaluate(does);
      await settled(page);
      expect((await read(page, 'asked')).length).toBe(1);
    });

    test(`after the page was drawn, which stays as it is: ${what}`, async ({ page }) => {
      await open(page, '/app/asked', { first: cancelling });
      await shows(page, 'asked');
      // Taken out and put back, it has drawn its page anew.
      await page.evaluate(async () => { const view = document.querySelector('route-view')!; view.remove(); await new Promise((next) => { setTimeout(next); }); document.body.append(view); });
      await poll(async () => (await read(page, 'asked')).length).toBe(2);
      await shows(page, 'asked');
      await settled(page);
      await go(page, '/app/a');
      await go(page, '/app/asked');
      await page.evaluate(() => { document.querySelector('route-view h1')!.id = 'edited'; (window as any).cancelLater(); });
      const asked = (await read(page, 'asked')).length;
      for (const when of ['earlier', 'later'] as const) {
        await cancels(page, when);
        await page.evaluate(does);
        await settled(page);
      }
      expect((await read(page, 'asked')).length).toBe(asked);
      expect(await page.evaluate(() => !!document.getElementById('edited'))).toBe(true);
    });
  }

  test('when something newer begins in the same step', async ({ page }) => {
    await open(page, '/app/a', { first: cancelling });
    await shows(page, 'a');
    await set(page, 'answer', 't.wait');
    await start(page, '/app/asked');
    await waiting(page, 1);
    const told = (await read(page, 'events')).length;
    await page.evaluate(() => {
      const { navigation } = window as any;
      (window as any).cancel = 'earlier';
      navigation.navigate('/app/b').committed.catch(() => {});
      (window as any).cancel = null;
      navigation.navigate('/app/both').committed.catch(() => {});
    });
    await waiting(page, 2);
    await settled(page);
    expect((await read(page, 'asked')).map(([to]: string[]) => to)).toEqual(['/app/asked', '/app/both']);
    await answer(page, 1, true);
    await shows(page, 'both');
    expect((await read(page, 'events')).length).toBe(told + 1);
  });
});

test('one listener takes the view out, a later one puts it back, and the step is cancelled: the page is drawn again', async ({ page }) => {
  await open(page, '/app/a');
  await shows(page, 'a');
  await page.evaluate(() => {
    const { navigation } = window as any;
    const view = document.querySelector('route-view')!;
    navigation.addEventListener('navigate', () => { view.remove(); }, { once: true });
    navigation.addEventListener('navigate', (event: Event) => { (window as any).empty = !view.querySelector('h1'); document.body.append(view); event.preventDefault(); }, { once: true });
    document.body.append(Object.assign(document.createElement('a'), { href: '/app/b', id: 'press', textContent: 'press' }));
  });
  await page.click('#press'); // a press of the person: what waits runs between two listeners
  await poll(() => page.evaluate(() => (window as any).empty)).toBe(true);
  await shows(page, 'a');
  expect(await path(page)).toBe('/app/a');
});

test('a refusal is final, also when a later listener cancels the way back', async ({ page }) => {
  await open(page, '/app/a');
  await shows(page, 'a');
  await page.evaluate(() => {
    document.querySelector('route-view h1')!.id = 'edited';
    const { t, navigation } = window as any;
    t.back = 0;
    navigation.addEventListener('navigate', (event: any) => { if (new URL(event.destination.url).pathname === '/app/a') { t.back += 1; event.preventDefault(); } });
  });
  await set(page, 'answer', '() => false');
  await start(page, '/app/asked');
  await poll(() => read(page, 'back')).toBeGreaterThan(0);
  await settled(page);
  expect([(await read(page, 'asked')).length, await read(page, 'back')]).toEqual([1, 1]);
  expect(await page.evaluate(() => !!document.getElementById('edited'))).toBe(true);
});

test('a no while another visit is under way ends that visit: a later step that is cancelled does not start it again', async ({ page }) => {
  await open(page, '/app/leave');
  await shows(page, 'leave');
  await page.evaluate(() => { document.querySelector('route-view h1')!.id = 'edited'; });
  await set(page, 'answer', 't.wait');
  await start(page, '/app/asked');
  await waiting(page, 1);
  await set(page, 'leave', '() => false');
  await start(page, '/app/b');
  await settled(page);
  await set(page, 'leave', '() => true');
  await page.evaluate(() => { (window as any).navigation.addEventListener('navigate', (event: Event) => event.preventDefault(), { once: true }); });
  await start(page, '/app/b');
  await settled(page);
  expect((await read(page, 'asked')).length).toBe(1);
  expect(await page.evaluate(() => !!document.getElementById('edited'))).toBe(true);
});

test.describe('the place on the page', () => {
  test('a new page starts at the top or at the part named, before route-change', async ({ page }) => {
    await open(page);
    await scroll(page, 900);
    await go(page, '/app/b');
    expect((await read(page, 'events')).at(-1)).toEqual(['route-change', 'b', 0]);
    await go(page, '/app/part#part');
    const top = (await read(page, 'events')).at(-1)[2];
    expect(top).toBeGreaterThan(1000);
    expect(await place(page)).toBe(top);
    await page.keyboard.press('Tab');
    expect(await focus(page)).toBe('In the part');
    expect(await page.evaluate(() => !!document.querySelector('#part:target'))).toBe(true);
  });

  test('the focus goes to the new page, also where the part is missing or the page moves itself', async ({ page }) => {
    await open(page);
    const field = () => page.evaluate(() => document.getElementById('field')!.focus({ preventScroll: true }));
    await field();
    await go(page, '/app/b');
    expect(await focus(page)).toBe('BODY');
    await field();
    await go(page, '/app/a#nothere');
    expect(await focus(page)).toBe('H1');
    await page.evaluate(() => document.querySelector('route-view')!.setAttribute('scroll', 'manual'));
    await scroll(page, 500);
    await field();
    await go(page, '/app/part#part');
    expect(await focus(page)).toBe('H1');
    expect(await place(page)).toBe(500);
    await add(page, '<template route="/app/main"><main>main</main></template><template route="/app/own"><h1 tabindex="0">own</h1></template><template route="/app/coded"><h1>coded</h1><h2 id="über"><input aria-label="In the coded part"></h2></template>');
    await go(page, '/app/main#nothere');
    expect(await focus(page)).toBe('MAIN');
    await go(page, '/app/own#nothere');
    expect([await focus(page), await page.evaluate(() => document.querySelector('h1')!.tabIndex)]).toEqual(['H1', 0]);
    await page.evaluate(() => document.querySelector('route-view')!.removeAttribute('scroll'));
    await go(page, '/app/coded#%C3%BCber');
    expect([await focus(page), await page.evaluate(() => document.querySelector('h1')!.hasAttribute('tabindex'))]).toEqual(['BODY', false]);
    await page.keyboard.press('Tab');
    expect(await focus(page)).toBe('In the coded part');
  });

  test('at once, also where the CSS asks for smooth scrolling', async ({ page }) => {
    await open(page, '/app/a', { css: 'html { scroll-behavior: smooth }' });
    await scroll(page, 900);
    await go(page, '/app/b');
    expect((await read(page, 'events')).at(-1)).toEqual(['route-change', 'b', 0]);
  });

  test('back and forward find the old place, and two visits to one address have a place each', async ({ page }) => {
    await open(page, '/app/a', { alone: true });
    await scroll(page, 300);
    await go(page, '/app/b');
    await go(page, '/app/a');
    await scroll(page, 900);
    await go(page, '/app/b?2');
    await step(page, -1);
    await poll(() => place(page)).toBe(900);
    await step(page, -1);
    await step(page, -1);
    await shows(page, 'a');
    await poll(() => place(page)).toBe(300);
    await step(page, 1);
    await step(page, 1);
    await shows(page, 'a');
    await poll(() => place(page)).toBe(900);
  });

  /** A browser that gives its history entries no key. */
  const keyless = () => { for (const name of ['NavigationHistoryEntry', 'NavigationDestination']) Object.defineProperty((window as any)[name].prototype, 'key', { get: () => '' }); };

  test('it goes by the address where the browser gives an entry no key', async ({ page }) => {
    await open(page, '/app/a', { alone: true, first: keyless });
    await scroll(page, 300);
    await go(page, '/app/b');
    await scroll(page, 700);
    await step(page, -1);
    await shows(page, 'a');
    await poll(() => place(page)).toBe(300);
    await step(page, 1);
    await shows(page, 'b');
    await poll(() => place(page)).toBe(700);
  });

  test('it is dropped with the history entry', async ({ page }) => {
    await open(page, '/app/a', { alone: true, first: keyless });
    await go(page, '/app/asked');
    await shows(page, 'asked');
    await scroll(page, 600);
    await step(page, -1);
    await shows(page, 'a');
    await go(page, '/app/b'); // the entry of /app/asked is gone
    await set(page, 'answer', '() => t.wait()');
    await start(page, '/app/asked');
    await waiting(page, 1);
    await run(page, 'reload', false); // it looks for a place
    await waiting(page, 2);
    await answer(page, 1, true);
    await shows(page, 'asked');
    await settled(page);
    expect(await place(page)).toBe(0);
  });

  test('the example keeps nothing under the key of an entry that is gone', async ({ page }) => {
    checkable('keysDropped');
    await open(page, '/app/a', { first: () => {
      const maps: Map<unknown, unknown>[] = [];
      window.Map = class extends Map { constructor(...given: any[]) { super(...(given as [])); maps.push(this); } } as any;
      (window as any).kept = (key: string) => maps.some((map) => map.has(key));
    } });
    await go(page, '/app/b');
    const key = await page.evaluate(() => (window as any).navigation.currentEntry.key);
    await scroll(page, 500);
    await step(page, -1);
    await shows(page, 'a');
    const kept = () => page.evaluate((of) => (window as any).kept(of), key);
    expect(await kept()).toBe(true);
    await go(page, '/app/part');
    await poll(kept).toBe(false);
  });

  test('it is found while the page takes a moment to load', async ({ page }) => {
    await open(page, '/app/loaded');
    await shows(page, 'loaded');
    await scroll(page, 800);
    await go(page, '/app/b');
    await set(page, 'load', '() => t.wait()');
    await startStep(page, -1);
    await waiting(page, 1);
    await settled(page);
    await answer(page, 0, 'late');
    await shows(page, 'loaded');
    await poll(() => place(page)).toBe(800);
  });

  test('the old place comes after route-change, when what the page draws then is there, and before route-error', async ({ page }) => {
    await open(page, '/app/loaded', { first: () => { (window as any).prepare = (t: any) => { t.load = () => { throw new Error('no'); }; }; } });
    await page.evaluate(() => document.addEventListener('route-change', () => {
      const long = document.createElement('div');
      long.className = 'tall';
      document.querySelector('route-view h1')!.append(long);
    }));
    await shows(page, 'loaded');
    await go(page, '/app/loaded?1');
    await scroll(page, 1000);
    await go(page, '/login');
    await step(page, -1);
    await poll(() => place(page)).toBe(1000);
    expect((await read(page, 'events')).at(-1)).toEqual(['route-error', 'loaded', 1000]);
  });

  test('a listener that navigates on at route-change does not lose the old place', async ({ page }) => {
    await open(page);
    await scroll(page, 800);
    await go(page, '/login');
    await page.evaluate(() => document.addEventListener('route-change', () => (window as any).navigation.navigate('/app/b'), { once: true }));
    await step(page, -1);
    await shows(page, 'b');
    await step(page, -1);
    await shows(page, 'a');
    await poll(() => place(page)).toBe(800);
    await scroll(page, 600); // from here on this is the place
    await go(page, '/login');
    await step(page, -1);
    await poll(() => place(page)).toBe(600);
  });

  test('a filter, and a reload of the page shown, leave the person in place', async ({ page }) => {
    await open(page);
    await scroll(page, 500);
    await page.locator('#field').evaluate((field: HTMLElement) => field.focus({ preventScroll: true }));
    await go(page, '/app/a?q=1', { history: 'replace' });
    expect(await place(page)).toBe(500);
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('field');
    await run(page, 'reload', true);
    expect(await place(page)).toBe(500);
    await go(page, '/app/a?q=2');
    expect(await place(page)).toBe(0);
  });

  test('a filter stays in place too when the part after # is kept or dropped', async ({ page }) => {
    await open(page, '/app/part#part');
    await shows(page, 'part');
    await scroll(page, 700);
    await page.locator('#field').evaluate((field: HTMLElement) => field.focus({ preventScroll: true }));
    for (const address of ['/app/part?q=1#part', '/app/part?q=2']) {
      await go(page, address, { history: 'replace' });
      expect([await path(page), await place(page), await focus(page)]).toEqual([address, 700, 'A field outside the router']);
    }
  });

  test('a replace goes to the top, or to the part when that changes too', async ({ page }) => {
    await open(page, '/app/part');
    await scroll(page, 500);
    await go(page, '/app/part', { history: 'replace' });
    expect(await place(page)).toBe(0);
    await go(page, '/app/part?q=1#part', { history: 'replace' });
    expect(await place(page)).toBeGreaterThan(1000);
  });

  test('a replace that changes the path starts at the top, also when the query changes', async ({ page }) => {
    await open(page, '/app/part');
    await shows(page, 'part');
    await scroll(page, 500);
    await go(page, '/app/a?q=1', { history: 'replace' });
    await shows(page, 'a');
    expect(await place(page)).toBe(0);
  });

  test('a reload during a visit places the new page as a new one', async ({ page }) => {
    await open(page);
    await scroll(page, 900);
    await set(page, 'answer', '() => t.wait()');
    await start(page, '/app/asked');
    await waiting(page, 1);
    await run(page, 'reload', false);
    await waiting(page, 2);
    await answer(page, 1, true);
    await shows(page, 'asked');
    await poll(() => place(page)).toBe(0);
  });

  test('a reload during Back finds the place of the page it goes to', async ({ page }) => {
    await open(page, '/app/asked');
    await shows(page, 'asked');
    await scroll(page, 600);
    await go(page, '/app/a');
    await scroll(page, 200);
    await set(page, 'answer', '() => t.wait()');
    await startStep(page, -1);
    await waiting(page, 1);
    await run(page, 'reload', false);
    await waiting(page, 2);
    await answer(page, 1, true);
    await shows(page, 'asked');
    await poll(() => place(page)).toBe(600);
  });

  test('after a Back that fails, the old page keeps its place, then and later', async ({ page }) => {
    await open(page, '/app/asked');
    await shows(page, 'asked');
    await go(page, '/app/a');
    await scroll(page, 400);
    await go(page, '/app/a?here');
    await scroll(page, 500);
    await set(page, 'answer', '() => { throw new Error("broken"); }');
    await step(page, -2);
    await shows(page, 'a');
    expect(await place(page)).toBe(500);
    await scroll(page, 1200);
    await step(page, 2); // forward to the page that is still shown
    await poll(() => place(page)).toBe(1200);
  });

  test('scroll="manual" and "none" do not move the page; an unknown word is reported', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    for (const [word, address] of [['manual', '/app/b'], ['none', '/app/a?1']]) {
      await page.evaluate((text) => document.querySelector('route-view')!.setAttribute('scroll', text), word);
      await scroll(page, 500);
      await go(page, address);
      expect(await place(page)).toBe(500);
    }
    expect(errors.get(page)).toEqual([]);
    await page.evaluate(() => document.querySelector('route-view')!.setAttribute('scroll', 'sideways'));
    await go(page, '/app/b?1');
    expect(await place(page)).toBe(0);
    expect(errors.get(page)!.length).toBeGreaterThan(0);
  });
});

test.describe('two route views', () => {
  test('both draw, and Back finds the old place when the second is slower', async ({ page }) => {
    await open(page, '/app/loaded', { two: true, alone: true, css: '.tall { height: 1200px !important }' });
    await shows(page, 'loaded', 'loaded');
    await scroll(page, 1500);
    await go(page, '/login'); // a short page: the place is out of reach until both views are drawn
    await shows(page, 'login', 'login');
    await page.evaluate(() => {
      const { t } = window as any;
      let first = true;
      t.load = () => { if (first) { first = false; return 'at once'; } return t.wait(); };
    });
    await startStep(page, -1);
    await waiting(page, 1);
    await settled(page);
    await answer(page, 0, 'late');
    await shows(page, 'loaded', 'loaded');
    await poll(() => place(page)).toBe(1500);
  });

  test('both draw a page with a named part', async ({ page }) => {
    const failed: string[] = [];
    page.on('pageerror', (error) => failed.push(error.message));
    await open(page, '/app/a', { two: true });
    await shows(page, 'a', 'a');
    await go(page, '/app/part#part');
    await shows(page, 'part', 'part');
    expect((await read(page, 'events')).length).toBe(4);
    expect(failed).toEqual([]);
  });

  test('a slower one with scroll="manual" leaves the focus to the one that has the part', async ({ page }) => {
    await open(page, '/app/a', { two: true });
    await shows(page, 'a', 'a');
    await page.evaluate(() => {
      const second = document.querySelectorAll('route-view')[1];
      second.setAttribute('scroll', 'manual');
      const template = second.querySelector('template[route="/app/part"]')!;
      template.setAttribute('route:guard', 'asked');
      template.innerHTML = '<h1>side</h1>';
    });
    await set(page, 'answer', '() => t.wait()');
    await start(page, '/app/part#part');
    await waiting(page, 1);
    await shows(page, 'part', 'a');
    await answer(page, 0, true);
    await shows(page, 'part', 'side');
    await settled(page);
    await page.keyboard.press('Tab');
    expect(await focus(page)).toBe('In the part');
  });

  test('one under another element name that has the part keeps the focus too', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await page.evaluate(() => {
      customElements.define('other-view', class extends customElements.get('route-view')! {});
      const second = document.createElement('other-view');
      second.setAttribute('scroll', 'manual');
      second.innerHTML = '<template route="/app/a"><h1>other a</h1></template><template route="/app/part" route:guard="asked"><h1>side</h1></template>';
      document.body.append(second);
    });
    const other = () => page.evaluate(() => document.querySelector('other-view h1')?.textContent);
    await poll(other).toBe('other a');
    await set(page, 'answer', '() => t.wait()');
    await start(page, '/app/part#part');
    await waiting(page, 1);
    await shows(page, 'part');
    await answer(page, 0, true);
    await poll(other).toBe('side');
    await settled(page);
    await page.keyboard.press('Tab');
    expect(await focus(page)).toBe('In the part');
  });

  test('one that stands inside an ordinary element and has the part keeps the focus too', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await page.evaluate(() => { // the first view has no part any more; the one with the part stands inside two elements
      const first = document.querySelector('route-view')!;
      const template = first.querySelector('template[route="/app/part"]')!;
      const wrapper = document.createElement('aside');
      wrapper.innerHTML = `<div><route-view><template route="/app/a"><h1>wrapped a</h1></template><template route="/app/part">${template.innerHTML}</template></route-view></div>`;
      first.setAttribute('scroll', 'manual');
      template.setAttribute('route:guard', 'asked');
      template.innerHTML = '<h1>side</h1>';
      document.body.append(wrapper);
    });
    await shows(page, 'a', 'wrapped a');
    await set(page, 'answer', '() => t.wait()');
    await start(page, '/app/part#part');
    await waiting(page, 1);
    await shows(page, 'a', 'part');
    await answer(page, 0, true);
    await shows(page, 'side', 'part');
    await settled(page);
    await page.keyboard.press('Tab');
    expect(await focus(page)).toBe('In the part');
  });

  test('one from a second copy of the router leaves the focus to the first, which has the part', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await page.evaluate(async ([chosen, file]) => {
      const adapter = await import(chosen);
      const copy = await import(file); // the same file once more, under another address: a class of its own
      adapter.register(copy, 'guard', 'asked', () => (window as any).t.wait());
      customElements.define('copy-view', adapter.elementClass(copy));
      const second = document.createElement('copy-view');
      second.setAttribute('scroll', 'manual');
      second.innerHTML = '<template route="/app/a"><h1>copy a</h1></template><template route="/app/part" route:guard="asked"><h1>side</h1></template>';
      document.body.append(second);
    }, ['router-adapter', `${adapter.modules.routeView}?copy`]);
    const other = () => page.evaluate(() => document.querySelector('copy-view h1')?.textContent);
    await poll(other).toBe('copy a');
    await start(page, '/app/part#part');
    await waiting(page, 1);
    await shows(page, 'part');
    await answer(page, 0, true);
    await poll(other).toBe('side');
    await settled(page);
    await page.keyboard.press('Tab');
    expect(await focus(page)).toBe('In the part');
  });

  test('a refusal leaves both on the page shown before', async ({ page }) => {
    await open(page, '/app/a', { two: true });
    await shows(page, 'a', 'a');
    await scroll(page, 700);
    await set(page, 'answer', '() => false');
    await go(page, '/app/asked');
    await poll(() => path(page)).toBe('/app/a');
    await shows(page, 'a', 'a');
    await poll(() => place(page)).toBe(700);
  });
});

test.describe('fetched ahead', () => {
  test('links and visits reuse completed results only within the freshness window; zero disables reuse', async ({ page }) => {
    await open(page);
    await page.evaluate((fresh) => { // the clock stands, so that none of the window passes, however short it is
      if (!fresh) return;
      const [date, since] = [Date.now(), performance.now()];
      Date.now = () => date;
      performance.now = () => since;
      const later = window.setTimeout.bind(window);
      (window as any).setTimeout = (act: () => void, time?: number) => (time === fresh ? 0 : later(act, time));
    }, freshFor);
    await set(page, 'load', '() => `load ${t.loads.length}`');
    await ahead(page, '/app/loaded?x=1');
    if (freshFor === 0) await settled(page);
    await ahead(page, '/app/loaded?x=1#part');
    if (freshFor === 0) await settled(page);
    expect(await read(page, 'loads')).toEqual(Array(freshFor === 0 ? 2 : 1).fill('x=1'));
    await go(page, '/app/loaded?x=1');
    await shows(page, 'loaded');
    expect(await read(page, 'loads')).toEqual(Array(freshFor === 0 ? 3 : 1).fill('x=1'));
    expect(await page.evaluate(() => (document.querySelector('route-view') as any).route.data)).toBe(freshFor === 0 ? 'load 3' : 'load 1');
    await go(page, '/app/a');
    await go(page, '/app/loaded?x=1');
    expect(await read(page, 'loads')).toEqual(Array(freshFor === 0 ? 4 : 2).fill('x=1'));
  });

  test('a second prefetch of an address whose fetch is still running starts none, whatever the freshness', async ({ page }) => {
    await open(page);
    await set(page, 'load', '() => t.wait()');
    await ahead(page, '/app/loaded');
    await waiting(page, 1);
    await ahead(page, '/app/loaded');
    await settled(page);
    expect((await read(page, 'loads')).length).toBe(1);
  });

  test('a visit waits for a pending fetch only with nonzero freshness; failed fetches count as nothing', async ({ page }) => {
    await open(page);
    await set(page, 'load', '() => t.wait()');
    await ahead(page, '/app/loaded');
    await start(page, '/app/loaded');
    if (freshFor === 0) {
      await waiting(page, 2); // the visit starts its loader before the prefetch answers
      await answer(page, 1, 'own');
      await shows(page, 'loaded');
      await answer(page, 0, 'too late'); // even a loader that ignores cancellation cannot replace it
      await settled(page);
      expect(await page.evaluate(() => (document.querySelector('route-view') as any).route.data)).toBe('own');
      expect((await read(page, 'loads')).length).toBe(2);
      await ahead(page, '/app/loaded?2'); // a fetch that fails is silent here too
      await waiting(page, 3);
      await page.evaluate(() => (window as any).t.open[2].reject(new Error('no')));
      await settled(page);
      expect((await read(page, 'events')).filter(([type]: string[]) => type === 'route-error')).toEqual([]);
      return;
    }
    await settled(page);
    expect((await read(page, 'loads')).length).toBe(1);
    await page.evaluate(() => (window as any).t.open[0].reject(new Error('no')));
    await waiting(page, 2);
    await answer(page, 1, 'loaded');
    await shows(page, 'loaded');
    expect((await read(page, 'events')).filter(([type]: string[]) => type === 'route-error')).toEqual([]);

    await ahead(page, '/app/loaded?2');
    await start(page, '/app/loaded?2');
    await waiting(page, 3);
    await go(page, '/app/b');
    await answer(page, 2, 'too late');
    await settled(page);
    await shows(page, 'b');
  });

  test('it is thrown away by clearPrefetched(), a reload, and when its time is over', async ({ page }) => {
    await open(page);
    const ways = [
      () => clear(page),
      () => run(page, 'reload', true),
      () => page.evaluate((later) => { const { now } = Date; Date.now = () => now() + later; }, freshFor + 1000),
    ];
    for (const [index, way] of ways.entries()) {
      await go(page, `/app/a?${index}`);
      await ahead(page, '/app/loaded');
      await way();
      await go(page, '/app/loaded');
      expect((await read(page, 'loads')).length, String(way)).toBe(2 * (index + 1));
    }
  });

  test('a fetch still running is stopped when it is thrown away', async ({ page }) => {
    await open(page);
    await set(page, 'load', '({ signal }) => { (t.signals ??= []).push(signal); return t.wait(); }');
    const ways = [
      () => clear(page),
      () => run(page, 'reload', true),
      () => page.evaluate(() => document.querySelector('route-view')!.remove()),
    ];
    for (const [index, way] of ways.entries()) {
      await ahead(page, '/app/loaded');
      const stopped = () => page.evaluate(() => (window as any).t.signals.map((signal: AbortSignal) => signal.aborted));
      expect(await stopped()).toEqual([...Array(index).fill(true), false]);
      await way();
      expect(await stopped(), String(way)).toEqual(Array(index + 1).fill(true));
    }
  });

  for (const [what, change] of [
    ['its loader', () => { (window as any).t.register('loader', 'load', async () => 'new'); }],
    ['its template', () => { document.querySelector('template[route="/app/loaded"]')!.outerHTML = '<template route="/app/loaded" route:loader="load"><h1>new</h1></template>'; (window as any).t.load = () => 'new'; }],
    ['the address of its template', () => { document.querySelector('template[route="/app/loaded"]')!.setAttribute('route', '/app/load:rest'); (window as any).t.load = () => 'new'; }],
    ['its template for one without a loader', () => { document.querySelector('template[route="/app/loaded"]')!.outerHTML = '<template route="/app/loaded"><h1>new</h1></template>'; }],
  ] as const) {
    test(`a result is not used when the page has changed ${what} since`, async ({ page }) => {
      await open(page);
      await ahead(page, '/app/loaded');
      await settled(page);
      await page.evaluate(change);
      await go(page, '/app/loaded');
      expect(await page.evaluate(() => (document.querySelector('route-view') as any).route.data ?? null)).toBe(what.endsWith('without a loader') ? null : 'new');
    });
  }

  test('dropping a pending fetch leaves the visit on its own loader, including with zero freshness', async ({ page }) => {
    await open(page);
    await set(page, 'load', '({ signal }) => { (t.signals ??= []).push(signal); return t.wait(); }'); // it does not heed its signal
    await ahead(page, '/app/loaded');
    await start(page, '/app/loaded');
    await settled(page);
    await page.evaluate(() => { const template = document.querySelector('template[route="/app/loaded"]')!; template.replaceWith(template.cloneNode(true)); });
    await ahead(page, '/app/loaded'); // for the new template: the fetch before is dropped
    await waiting(page, 3);
    // With zero freshness the visit did not wait: its loader started before the second fetch. Otherwise a router may wake
    // the waiting visit before it starts the new fetch, or after: the adapter says which.
    const own = freshFor === 0 || adapter.order.ownLoaderFirst ? 1 : 2;
    await answer(page, own, 'own');
    await shows(page, 'loaded');
    // The one that is drawn is the visit's own, and was never stopped. The new fetch was for this page: it is stopped.
    expect(await page.evaluate(() => (window as any).t.signals.map((signal: AbortSignal) => signal.aborted))).toEqual([true, own !== 1, own !== 2]);
    await answer(page, 0, 'old template');
    await answer(page, 3 - own, 'new prefetch');
    await settled(page);
    expect((await read(page, 'loads')).length).toBe(3);
    expect(await page.evaluate(() => (document.querySelector('route-view') as any).route.data)).toBe('own');
  });

  test('only so many are kept: the oldest goes, and its fetch is stopped', async ({ page }) => {
    await open(page);
    await set(page, 'load', '({ signal }) => { (t.signals ??= []).push(signal); return t.wait(); }');
    const stopped = () => page.evaluate(() => (window as any).t.signals.map((signal: AbortSignal) => signal.aborted));
    for (let count = 1; count <= kept; count += 1) await ahead(page, `/app/loaded?${count}`);
    expect(await stopped()).toEqual(Array(kept).fill(false));
    await ahead(page, `/app/loaded?${kept + 1}`);
    expect(await stopped()).toEqual([true, ...Array(kept).fill(false)]);
  });

  test('only a fetch that a visit waits for is protected from eviction; zero freshness gives no protection', async ({ page }) => {
    await open(page);
    await set(page, 'load', '({ signal }) => { (t.signals ??= []).push(signal); return t.wait(); }');
    await ahead(page, '/app/loaded?0');
    await start(page, '/app/loaded?0');
    if (freshFor === 0) await waiting(page, 2);
    for (let count = 1; count <= kept; count += 1) await ahead(page, `/app/loaded?${count}`);
    expect(await page.evaluate(() => (window as any).t.signals.map((signal: AbortSignal) => signal.aborted))).toEqual(freshFor === 0
      ? [true, false, ...Array(kept).fill(false)]
      : [false, true, ...Array(kept - 1).fill(false)]);
  });

  test('a fetch for the page that is loading is stopped when that page is drawn', async ({ page }) => {
    await open(page);
    await set(page, 'load', '({ signal }) => { (t.signals ??= []).push(signal); return t.wait(); }');
    await start(page, '/app/loaded');
    await waiting(page, 1);
    await ahead(page, '/app/loaded');
    await waiting(page, 2);
    await answer(page, 0, 'data');
    await shows(page, 'loaded');
    expect(await page.evaluate(() => (window as any).t.signals.map((signal: AbortSignal) => signal.aborted))).toEqual([false, true]);
  });

  test('a result is dropped when its time is over, without another step', async ({ page }) => {
    checkable('expiresByItself');
    await open(page);
    await page.evaluate((fresh) => { // the time that a result is fresh is over at once; the clock stays
      const later = window.setTimeout.bind(window);
      (window as any).setTimeout = (act: () => void, time?: number) => later(act, time === fresh ? 0 : time);
    }, freshFor);
    await set(page, 'load', '({ signal }) => { (t.signals ??= []).push(signal); return `load ${t.loads.length}`; }');
    await ahead(page, '/app/loaded');
    // Its time is over: it is dropped before anybody goes anywhere, and so the visit runs the loader again.
    await poll(() => page.evaluate(() => (window as any).t.signals.map((signal: AbortSignal) => signal.aborted))).toEqual([true]);
    await go(page, '/app/loaded');
    await shows(page, 'loaded');
    expect([(await read(page, 'loads')).length, await page.evaluate(() => (document.querySelector('route-view') as any).route.data)]).toEqual([2, 'load 2']);
    // The same time runs out after the visit too, and leaves the visit's own loader alone.
    await settled(page);
    expect(await page.evaluate(() => (window as any).t.signals.map((signal: AbortSignal) => signal.aborted))).toEqual([true, false]);
  });

  test('a router outside the document fetches nothing ahead', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const view = document.querySelector('route-view') as any;
      view.remove();
      view.prefetch('/app/loaded');
      document.body.append(view);
    });
    expect(await read(page, 'loads')).toEqual([]);
  });

  test('it is thrown away when the router is taken out of the document', async ({ page }) => {
    await open(page);
    await ahead(page, '/app/loaded');
    await page.evaluate(() => { const view = document.querySelector('route-view')!; view.remove(); document.body.append(view); });
    await go(page, '/app/loaded');
    expect((await read(page, 'loads')).length).toBe(2);
  });

  test('the loader of a guarded route does not run ahead, and none for an address of another site', async ({ page }) => {
    await open(page);
    await ahead(page, '/app/both');
    await ahead(page, 'https://other.example/app/loaded');
    expect(await read(page, 'loads')).toEqual([]);
  });

  test('clearPrefetched() starts a visit again that has not drawn, guard first, and stops at the limit', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await set(page, 'load', '({ signal }) => { (t.signals ??= []).push(signal); return t.wait(); }');
    await clear(page); // nothing under way: nothing happens
    await start(page, '/app/both');
    await waiting(page, 1);
    await clear(page);
    await waiting(page, 2);
    expect(await page.evaluate(() => (window as any).t.signals.map((signal: AbortSignal) => signal.aborted))).toEqual([true, false]);
    expect((await read(page, 'asked')).length).toBe(2);
    await answer(page, 0, 'old');
    await settled(page);
    await shows(page, 'a');
    await answer(page, 1, 'new');
    await shows(page, 'both');

    await go(page, '/app/a');
    await start(page, '/app/both');
    for (let count = 1; count <= inARow + 1; count += 1) { await waiting(page, 2 + count); await clear(page); }
    await poll(() => path(page)).toBe('/app/a');
    await shows(page, 'a');
    expect(errors.get(page)!.length).toBe(1);
  });
});

test('the events of a visit, with the route they name', async ({ page }) => {
  await open(page);
  await shows(page, 'a');
  await page.evaluate(() => {
    const { t } = window as any;
    t.sent = [];
    for (const type of ['route-load-start', 'route-change', 'route-load-end', 'route-error']) {
      document.addEventListener(type, (event: any) => {
        const { definition, params, url } = event.detail.matched ?? event.detail.route;
        t.sent.push([type, event.cancelable, event.detail.data ?? null, definition.loader, definition.template.localName, definition.pattern.pathname, { ...params }, url.pathname]);
      });
    }
  });
  await add(page, '<template route="/app/user/:id" route:loader="load"><h1>user</h1></template>');
  await go(page, '/app/user/7?q=1#x');
  const route = ['load', 'template', '/app/user/:id', { id: '7' }, '/app/user/7'];
  expect(await read(page, 'sent')).toEqual([
    ['route-load-start', false, null, ...route], ['route-change', false, null, ...route], ['route-load-end', false, 'data', ...route],
  ]);
  expect(await page.evaluate(() => { const { route: at } = document.querySelector('route-view') as any; return [at.data, at.error, at.path, String(at.query), at.hash]; }))
    .toEqual(['data', null, '/app/user/7', 'q=1', 'x']);
});

test('each route-load-start gets one route-load-end, however the loader ends', async ({ page }) => {
  await open(page);
  await shows(page, 'a');
  await page.evaluate(() => {
    const { t } = window as any;
    t.sent = [];
    for (const type of ['route-load-start', 'route-load-end', 'route-error']) document.addEventListener(type, (event: any) => { t.sent.push([type.slice(6), event.detail.route.url.search, event.detail.data ?? null]); });
    t.load = () => { throw new Error('no'); };
  });
  await go(page, '/app/loaded?1');
  expect(await read(page, 'sent')).toEqual([['load-start', '?1', null], ['load-end', '?1', null], ['error', '?1', null]]);

  await page.evaluate(() => { const { t } = window as any; t.sent = []; t.load = () => t.wait(); });
  await start(page, '/app/loaded?2');
  await waiting(page, 1);
  await clear(page);
  await waiting(page, 2);
  await start(page, '/app/loaded?3'); // the loader for ?2 never answers
  await waiting(page, 3);
  await answer(page, 2, 'data');
  await shows(page, 'loaded');
  await poll(() => read(page, 'sent')).toEqual([
    ['load-start', '?2', null], ['load-end', '?2', null], ['load-start', '?2', null], ['load-end', '?2', null], ['load-start', '?3', null], ['load-end', '?3', 'data'],
  ]);
  await answer(page, 1, 'too late');
  await set(page, 'answer', '() => false');
  await go(page, '/app/both?refused'); // it has neither
  await set(page, 'answer', '() => true');
  await go(page, '/app/a');
  const sent = await read(page, 'sent');
  expect(sent.filter(([, search]: string[]) => search === '?refused')).toEqual([]);
  expect(sent.filter(([type]: string[]) => type === 'load-start').length).toBe(sent.length / 2);

  // A result that was fetched ahead gives the pair too.
  await page.evaluate(() => { const { t } = window as any; t.sent = []; t.load = () => 'ahead'; });
  await ahead(page, '/app/loaded?5');
  expect(await read(page, 'sent')).toEqual([]);
  await go(page, '/app/loaded?5');
  expect(await read(page, 'sent')).toEqual([['load-start', '?5', null], ['load-end', '?5', 'ahead']]);

  // A listener that navigates on at route-change stops the visit before its own end.
  await page.evaluate(() => {
    const { t } = window as any;
    t.sent = [];
    t.load = () => 'data';
    document.addEventListener('route-change', () => (window as any).navigation.navigate('/app/b'), { once: true });
  });
  await start(page, '/app/loaded?4');
  await shows(page, 'b');
  expect((await read(page, 'sent')).map(([type]: string[]) => type)).toEqual(['load-start', 'load-end']);
});

test('a load that fails is drawn first, then route-change, then route-error', async ({ page }) => {
  await open(page);
  await shows(page, 'a');
  await scroll(page, 500);
  await set(page, 'load', '() => { throw new Error("no"); }');
  await go(page, '/app/loaded');
  expect((await read(page, 'events')).slice(-2)).toEqual([['route-change', 'loaded', 0], ['route-error', 'loaded', 0]]);
});

/** A page /app/failed with a loader, and with a component that acts as it is drawn. The errors that the document hears are noted. */
const failing = async (page: Page, act: string, load: string) => {
  await open(page);
  await shows(page, 'a');
  await page.evaluate((code) => {
    const { t } = window as any;
    t.failed = [];
    document.addEventListener('route-error', ({ detail }: any) => { t.failed.push(detail.error.message); });
    customElements.define('page-part', class extends HTMLElement { connectedCallback() { (0, eval)(code); } });
  }, act);
  await add(page, '<template route="/app/failed" route:loader="load"><h1>failed</h1><page-part></page-part></template>');
  await set(page, 'load', load);
};
const leaves = [['navigates', 'navigation.navigate("/app/b")'], ['takes the view out', 'document.querySelector("route-view").remove()']];

test.describe("a loader's error", () => {
  for (const [what, act] of leaves) {
    test(`is told once when a component ${what} while the page is drawn`, async ({ page }) => {
      await failing(page, act, '() => { throw new Error("no"); }');
      await start(page, '/app/failed');
      await poll(() => read(page, 'failed')).toEqual(['no']);
      await settled(page);
      expect(await read(page, 'failed')).toEqual(['no']);
    });
  }

  test('is told once for each load that failed when a component moves the view while the page is drawn', async ({ page }) => {
    await failing(page, 'if (!t.moved) { t.moved = true; document.body.append(document.querySelector("route-view")); }', '() => { throw new Error("no " + t.loads.length); }');
    await start(page, '/app/failed');
    await poll(() => read(page, 'failed')).toEqual(['no 1', 'no 2']);
    await settled(page);
    expect([await read(page, 'failed'), (await read(page, 'loads')).length, await views(page)]).toEqual([['no 1', 'no 2'], 2, ['failed']]);
    expect((await read(page, 'events')).filter(([type, title]: string[]) => type === 'route-change' && title === 'failed').length).toBe(1);
  });

  test('is told once at the view, the document and the window when a listener to route-change takes the view out', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await page.evaluate(() => {
      const { t } = window as any;
      const view = document.querySelector('route-view')!;
      t.failed = [];
      for (const [name, target] of [['view', view], ['document', document], ['window', window]] as const) {
        target.addEventListener('route-error', ({ detail }: any) => { t.failed.push([name, detail.error.message, detail.route.url.pathname]); });
      }
      view.addEventListener('route-change', () => view.remove());
    });
    await set(page, 'load', '() => { throw new Error("no"); }');
    await start(page, '/app/loaded');
    const once = ['view', 'document', 'window'].map((name) => [name, 'no', '/app/loaded']);
    await poll(() => read(page, 'failed')).toEqual(once);
    await settled(page);
    expect(await read(page, 'failed')).toEqual(once);
  });
});

test.describe('a change of account', () => {
  /** A mark that a new document does not have. */
  const mark = (page: Page) => page.evaluate(() => { (window as any).old = true; });
  const old = (page: Page) => page.evaluate(() => 'old' in window);
  const change = (page: Page, account = 'ben', language = '') => page.evaluate((given) => { (window as any).t.account.accountChanged(...given); }, [account, language]);
  const renewed = (page: Page) => page.waitForFunction(() => !('old' in window) && 't' in window);

  /** Signs the tab in, and notes what the site's tabs tell each other. */
  const listen = (page: Page, account: string) => page.evaluate((name) => {
    const { t } = window as any;
    t.account.page.account = name;
    t.told = [];
    t.last = false;
    for (const channel of ['account-change', 'spec']) {
      t[channel] = new BroadcastChannel(channel);
      t[channel].onmessage = ({ data }: MessageEvent) => { if (channel === 'spec') t.last = true; else t.told.push(data); };
    }
  }, account);
  /** What a tab was told, once a last word from each of the others has come. */
  const told = async (page: Page, ...others: Page[]) => {
    for (const other of others) {
      await page.evaluate(() => { (window as any).t.last = false; });
      await other.evaluate(() => { new BroadcastChannel('spec').postMessage(''); });
      await poll(() => read(page, 'last')).toBe(true);
    }
    return read(page, 'told');
  };

  test('gives a new document in the place of the page, wherever its routers are', async ({ page }) => {
    await open(page);
    await go(page, '/app/leave');
    await page.evaluate(() => { // a router under another name, in a closed shadow root
      const View = customElements.get('route-view')!;
      customElements.define('other-view', class extends View {});
      const host = document.createElement('div');
      host.attachShadow({ mode: 'closed' }).innerHTML = '<other-view><template route="/"><h1>other</h1></template></other-view>';
      document.body.append(host);
    });
    await set(page, 'leave', '() => { t.asked.push("leave"); return false; }');
    await mark(page);
    const left = await page.evaluate(() => { // at once: the page is empty and no leave guard was asked
      const { t } = window as any;
      const drafts: string[] = [];
      t.account.page.account = 'ann';
      t.account.page.saveDraft = () => {
        drafts.push(`${t.account.page.account}: ${document.body.textContent!.includes('leave') ? 'leave' : 'empty'}`);
        throw new Error('full');
      };
      t.account.accountChanged('cat');
      t.account.accountChanged('ben'); // before the new document is there
      return [document.body.childNodes.length, t.asked.length, t.account.page.account, ...drafts];
    });
    expect(left).toEqual([0, 0, 'ben', 'ann: leave']); // one draft, for the account that wrote it
    await renewed(page);
    await shows(page, 'home');
    expect([await path(page), await focus(page)]).toEqual(['/', 'BODY']);
    await page.goBack();
    await shows(page, 'a'); // not the page that was replaced
    expect(await old(page)).toBe(false);
  });

  test('a page that the browser brings back after it loads anew', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await mark(page);
    served.get(page)!.held = true;
    await change(page);
    await page.evaluate(() => {
      const { navigation, t } = window as any;
      t.steps = 0;
      navigation.addEventListener('navigate', () => { t.steps += 1; }); // a reload sends it at once
      dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }));
    });
    expect([await old(page), await read(page, 'steps')]).toEqual([true, 0]);
    served.get(page)!.held = false;
    await page.evaluate(() => { dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
    await renewed(page);
    await shows(page, 'a');
  });

  test('a page is hidden when it is left, and loads anew when the browser brings it back, though it made no change itself', async ({ page }) => {
    await open(page, '/app/loaded', { first: () => { sessionStorage.drafts ??= ''; } });
    await shows(page, 'loaded');
    await mark(page);
    await page.evaluate(() => {
      const { t } = window as any;
      const { page: now, askAndWrite } = t.account;
      now.account = 'ann';
      now.saveDraft = () => { sessionStorage.drafts += `${now.account}: ${document.body.textContent!.includes('loaded') ? 'loaded' : 'empty'}`; };
      t.written = [];
      askAndWrite(t.wait, (data: string) => { t.written.push(data); });
      dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    });
    await answer(page, 0, 'late');
    await settled(page);
    expect([await page.locator('h1').isVisible(), await read(page, 'written')]).toEqual([false, []]);
    await page.evaluate(() => { dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
    await renewed(page);
    await shows(page, 'loaded');
    expect(await page.locator('h1').isVisible()).toBe(true);
    expect([await path(page), await page.evaluate(() => { const { drafts } = sessionStorage; delete sessionStorage.drafts; return drafts; })]).toEqual(['/app/loaded', '']); // nothing is saved
  });

  // The browser's own preparing is not started here: the page is told what the browser would tell it.
  const prepared = () => { Object.defineProperty(document, 'prerendering', { configurable: true, value: !sessionStorage.shown }); };

  /**
   * As `first`, and notes each time the content of such a page can be seen: when a step to another document begins, once
   * the page's modules have run, and at the paint after that. A component of the page puts the field back as soon as it
   * is taken out, so emptying the page is not enough to keep it from the person. The sign-in page, and the document after
   * the check, are shown as they come.
   */
  const watched = (first: string) => `() => {
    (${first})();
    const checked = (Object.hasOwn(document, 'prerendering') && !document.prerendering)
      || (window.anew && performance.getEntriesByType('navigation')[0].deliveryType !== 'navigational-prefetch');
    if (checked || location.pathname === '/login') return;
    customElements.define('stays-behind', class extends HTMLElement {
      connectedCallback() { this.field ??= document.getElementById('field'); }
      disconnectedCallback() { document.body?.append(this.field); }
    });
    // Before the page's modules run: the body is there, and nothing of it is emptied yet.
    document.addEventListener('readystatechange', () => {
      if (document.readyState === 'interactive') document.body.append(document.createElement('stays-behind'));
    });
    const note = (when) => { if (document.getElementById('field')?.checkVisibility()) sessionStorage.exposed = (sessionStorage.exposed ?? '') + when + ' '; };
    navigation.addEventListener('navigate', () => note('navigate'));
    document.addEventListener('DOMContentLoaded', () => { note('loaded'); requestAnimationFrame(() => note('painted')); });
  }`;
  const exposed = (page: Page) => page.evaluate(() => { const seen = sessionStorage.exposed ?? ''; delete sessionStorage.exposed; return seen; });

  test('a page that the browser prepares ahead is hidden, and loads anew when it is shown', async ({ page }) => {
    await open(page, '/app/loaded', { first: (0, eval)(watched(String(prepared))) });
    await mark(page);
    await settled(page);
    expect([await page.locator('html').isVisible(), served.get(page)!.count]).toEqual([false, 1]);
    await page.evaluate(() => { sessionStorage.shown = 'yes'; document.dispatchEvent(new Event('prerenderingchange')); });
    await renewed(page);
    await shows(page, 'loaded');
    expect([await page.locator('h1').isVisible(), await path(page), served.get(page)!.count]).toEqual([true, '/app/loaded', 2]);
    expect(await exposed(page)).toBe('');
    await page.evaluate(() => { delete sessionStorage.shown; });
  });

  const beginsWith = (first: object, then: object) => `() => {
    const [entry] = performance.getEntriesByType('navigation');
    const given = sessionStorage.shown ? ${JSON.stringify(then)} : ${JSON.stringify(first)};
    for (const name in given) Object.defineProperty(entry, name, { value: given[name] });
    performance.getEntriesByType = () => [entry];
    window.anew = !!sessionStorage.shown;
    sessionStorage.shown = 'yes';
  }`;
  for (const [name, first] of [
    ['a prepared page that was shown before its scripts ran', beginsWith({ activationStart: 5 }, { activationStart: 0 })],
    ['a page whose document was fetched ahead', beginsWith({ deliveryType: 'navigational-prefetch' }, { deliveryType: '' })],
  ]) {
    test(`${name} loads anew too, once`, async ({ page }) => {
      await open(page, '/app/a', { first: (0, eval)(watched(first)) });
      await page.waitForFunction(() => (window as any).anew && 't' in window); // the new document
      await shows(page, 'a');
      await settled(page);
      expect([await page.locator('h1').isVisible(), served.get(page)!.count]).toEqual([true, 2]);
      expect(await exposed(page)).toBe('');
      await page.evaluate(() => { delete sessionStorage.shown; });
    });
  }

  test('a page that is fetched ahead at the reload too leads to the sign-in page, and does not load for ever', async ({ page }) => {
    const always = { deliveryType: 'navigational-prefetch' };
    await open(page, '/app/a', { first: (0, eval)(watched(beginsWith(always, always))) });
    await page.waitForFunction(() => location.pathname === '/login' && (performance.getEntriesByType('navigation')[0] as any).type === 'reload' && 't' in window);
    await shows(page, 'login');
    await settled(page);
    expect([await page.locator('h1').isVisible(), served.get(page)!.count]).toEqual([true, 4]); // each address twice
    expect(await exposed(page)).toBe('');
    await page.evaluate(() => { delete sessionStorage.shown; });
  });

  test('a page fetched ahead loads anew also when the script runs in the head, before there is a body', async ({ page }) => {
    await open(page);
    served.get(page)!.body = `<!doctype html><script>if (!sessionStorage.shown) {
      sessionStorage.shown = 'yes';
      const [entry] = performance.getEntriesByType('navigation');
      Object.defineProperty(entry, 'deliveryType', { value: 'navigational-prefetch' });
      performance.getEntriesByType = () => [entry];
    } else { window.anew = true; }</script><script type="module">
      // The module and all it imports run as a script in the head finds the page: without a body.
      if (!window.anew) document.body.remove();
      await import(${JSON.stringify(adapter.modules.accountChange)});
    </script><h1>head</h1>`;
    served.get(page)!.count = 0;
    await page.goto('/app/b', { waitUntil: 'commit' });
    await page.waitForFunction(() => (window as any).anew && document.readyState === 'complete');
    expect([await page.locator('h1').isVisible(), served.get(page)!.count]).toEqual([true, 2]);
    await page.evaluate(() => { delete sessionStorage.shown; });
  });

  test('a change that comes before there is a body still hides the page and replaces it', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    served.get(page)!.held = true;
    const [asked, left] = await Promise.all([
      page.waitForRequest((request) => request.isNavigationRequest()),
      page.evaluate(() => { // as a script in the head finds the document
        const { account } = (window as any).t;
        account.page.account = 'ann';
        document.body.remove();
        account.accountChanged('ben');
        return [account.page.account, document.documentElement.style.display];
      }),
    ]);
    expect([new URL(asked.url()).pathname, ...left]).toEqual(['/', 'ben', 'none']);
  });

  test('a page that is loading anew saves nothing and makes no change of its own', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    served.get(page)!.held = true; // the new document is a long time coming
    expect(await page.evaluate(async () => {
      const { account } = (window as any).t;
      const drafts: string[] = [];
      account.page.account = 'ann';
      account.page.saveDraft = () => { drafts.push('saved'); };
      dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      document.body.append('what the parser still adds');
      const { session } = account.page;
      await account.askAndWrite(async () => { throw new account.NobodySignedIn(session); }, () => {}).catch(() => {});
      return [account.page.account, ...drafts];
    })).toEqual(['ann']);
  });

  test('a change while a page is loading anew saves nothing of what was added since, and leads on', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    served.get(page)!.held = true; // the new document is a long time coming
    const [asked, left] = await Promise.all([
      page.waitForRequest((request) => request.isNavigationRequest() && new URL(request.url()).pathname === '/'),
      page.evaluate(() => {
        const { account } = (window as any).t;
        const drafts: string[] = [];
        account.page.account = 'ann';
        account.page.saveDraft = () => { drafts.push('saved'); };
        dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
        document.body.append('what the page still adds');
        account.accountChanged('ben');
        return [account.page.account, document.body.childNodes.length, ...drafts];
      }),
    ]);
    expect([new URL(asked.url()).pathname, ...left]).toEqual(['/', 'ben', 0]);
  });

  test('a change while the page still comes in stops the rest of it', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    let release = () => {};
    const slow = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/app/slow.js', async (route) => { await slow; await route.fulfill({ contentType: 'text/javascript', body: '' }).catch(() => {}); });
    served.get(page)!.body = `<!doctype html><title>first</title><script>
      import(${JSON.stringify(adapter.modules.accountChange)}).then((account) => {
        window.found = document.readyState;
        account.page.account = 'ann';
        window.change = () => account.accountChanged('ben');
      });
    </script><h1>first</h1><script src="/app/slow.js"></script><h2>rest</h2><script>document.title = 'rest';</script>`;
    await page.goto('/app/b', { waitUntil: 'commit' });
    await page.waitForFunction(() => 'change' in window && !!document.querySelector('h1'));
    // The new document is a long time coming, so that the rest of this one could come in first. Then it brings nothing.
    const home = (url: URL) => url.pathname === '/';
    await page.route(home, async (route) => { await slow; await new Promise((next) => { setTimeout(next, 500); }); await route.fulfill({ status: 204 }); });
    await Promise.all([
      page.waitForRequest((request) => request.isNavigationRequest() && new URL(request.url()).pathname === '/'),
      page.evaluate(() => { (window as any).change(); }),
    ]);
    release();
    await page.waitForFunction(() => document.readyState === 'complete');
    expect(await page.evaluate(() => [(window as any).found, document.title, document.querySelectorAll('h1, h2').length, document.documentElement.style.display]))
      .toEqual(['loading', '', 0, 'none']);
    await page.unroute(home);
    await page.unroute('**/app/slow.js');
  });

  for (const [step, most] of [['its reload', 1], ['the step to /login', 2]] as const) {
    test(`a page fetched ahead stays hidden while ${step} is pending`, async ({ page }) => {
      const always = { deliveryType: 'navigational-prefetch' };
      // In a tab of its own, which tells how it stands by itself: a page can be asked nothing while its next document
      // is pending, and here that one never comes.
      const own = await beside(page);
      let told: unknown;
      let turns = 0;
      own.on('console', (message) => {
        if (!message.text().startsWith('stands ')) return;
        const [second, ...now] = JSON.parse(message.text().slice(7));
        if (second === (most === 2)) { told = now; turns += 1; }
      });
      const first = `() => { (${beginsWith(always, always)})(); const tell = () => {
        console.log('stands ' + JSON.stringify([window.anew, getComputedStyle(document.documentElement).display, location.pathname]));
        setTimeout(tell, 5);
      }; setTimeout(tell); }`;
      void open(own, '/app/a', { first: (0, eval)(first), most }).catch(() => {}); // the next document does not come
      await poll(() => served.get(own)?.count).toBe(most + 1);
      await poll(() => told).toEqual(['none', '/app/a']);
      const before = turns;
      await poll(() => turns).toBeGreaterThan(before + 8);
      expect([told, served.get(own)!.count]).toEqual([['none', '/app/a'], most + 1]);
      await own.close();
    });
  }

  test('a page that loads anew starts a new session: an answer asked for before is not written', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    served.get(page)!.held = true; // the new document is a long time coming
    await page.evaluate(() => {
      const { t } = window as any;
      t.written = [];
      t.account.askAndWrite(t.wait, (data: string) => { t.written.push(data); }).then((end: boolean) => { t.end = end; });
      dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); // no pagehide before it, so only the loading anew counts
    });
    await answer(page, 0, 'late');
    await poll(() => read(page, 'end')).toBe(false);
    expect(await read(page, 'written')).toEqual([]);
  });

  test('the title is emptied too, at a change and when the browser brings the page back', async ({ page }) => {
    await open(page);
    served.get(page)!.held = true; // the new document is a long time coming
    expect(await page.evaluate(() => {
      const { account } = (window as any).t;
      const titles = [document.title];
      account.accountChanged('ben');
      titles.push(document.title);
      document.title = 'left';
      dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      return [...titles, document.title];
    })).toEqual(['Router example', '', '']);
  });

  test('the title stays empty when a component sets it once more as it is taken out', async ({ page }) => {
    await open(page);
    served.get(page)!.held = true;
    expect(await page.evaluate(() => {
      const { account } = (window as any).t;
      let count = 0;
      customElements.define('page-title', class extends HTMLElement { disconnectedCallback() { count += 1; document.title = 'set by the component'; } });
      const add = () => document.body.append(document.createElement('page-title'));
      add();
      account.accountChanged('ben');
      const titles = [document.title];
      add();
      dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      return [...titles, document.title, count];
    })).toEqual(['', '', 2]);
  });

  test('is made when the server says that nobody is signed in, and only if the page held an account', async ({ page }) => {
    const nobody = '() => { throw new t.account.NobodySignedIn(); }';
    await open(page);
    await mark(page);
    await set(page, 'load', nobody);
    await go(page, '/app/loaded'); // nobody was signed in; a change would empty the page at once
    await shows(page, 'loaded');
    await page.evaluate(() => { const { account } = (window as any).t; account.page.account = 'ann'; account.accountChanged('ann'); }); // the same person: no change
    await set(page, 'load', '() => { throw new Error("no"); }');
    await go(page, '/app/loaded?1'); // another error
    await shows(page, 'loaded');
    expect([await old(page), await path(page)]).toEqual([true, '/app/loaded?1']);
    await set(page, 'load', nobody);
    await start(page, '/app/loaded?2');
    await renewed(page);
    await shows(page, 'login');
  });

  for (const [what, act] of leaves) {
    test(`is made when the server says that nobody is signed in and a component ${what} while the page is drawn`, async ({ page }) => {
      await failing(page, act, '() => { throw new t.account.NobodySignedIn(t.account.page.session); }');
      await mark(page);
      await page.evaluate(() => { (window as any).t.account.page.account = 'ann'; });
      await start(page, '/app/failed');
      await renewed(page);
      await shows(page, 'login');
    });
  }

  test('is made too when the router stands in a shadow root, and what the server said is not told to other tabs', async ({ page }) => {
    const other = await beside(page);
    await open(other);
    await mark(other);
    await listen(other, 'ann');
    await open(page);
    await mark(page);
    await page.evaluate(() => {
      const { t } = window as any;
      t.account.page.account = 'ann';
      t.load = () => { throw new t.account.NobodySignedIn(); };
      const host = document.createElement('div');
      host.attachShadow({ mode: 'closed' }).innerHTML = '<route-view><template route="/app/shadow" route:loader="load"><h1>shadow</h1></template></route-view>';
      document.body.append(host);
    });
    await start(page, '/app/shadow');
    await renewed(page);
    await shows(page, 'login');
    expect([await told(other, page), await old(other)]).toEqual([[], true]);
    await other.close();
  });

  for (const given of ['"401"', 'null', 't.account.page', '{}']) {
    test(`is made for an error that was made with ${given}, also after a new sign-in`, async ({ page }) => {
      await open(page);
      await mark(page);
      await page.evaluate(() => { const { account } = (window as any).t; account.page.account = 'ann'; account.accountChanged('ann'); });
      await set(page, 'load', `() => { throw new t.account.NobodySignedIn(${given}); }`);
      await start(page, '/app/loaded');
      await renewed(page);
      await shows(page, 'login');
    });
  }

  test('is made when askAndWrite() learns that nobody is signed in, and the caller gets the error', async ({ page }) => {
    await open(page);
    served.get(page)!.held = true;
    const ends = await page.evaluate(async () => {
      const { account } = (window as any).t;
      const { page: now, askAndWrite, NobodySignedIn, accountChanged } = account;
      now.account = 'ann';
      const { session } = now;
      const written: string[] = [];
      const ask = (error?: Error) => askAndWrite(async () => { if (error) throw error; return 'data'; }, (data: string) => { written.push(data); }).catch((caught: Error) => caught.message);
      const all = [await ask(), await ask(new Error('offline')), now.account];
      accountChanged('ann');
      all.push(await ask(new NobodySignedIn(session)), now.account); // from before the new sign-in
      all.push(await ask(new NobodySignedIn()), now.account, ...written);
      return all;
    });
    expect(ends).toEqual([true, 'offline', 'ann', 'Nobody is signed in', 'ann', 'Nobody is signed in', '', 'data']);
  });

  test('askAndWrite() says whether the answer was written or dropped', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const { t } = window as any;
      const { page: now, askAndWrite } = t.account;
      now.account = 'ann';
      t.ends = [];
      const slow = async (data: string, current: () => boolean) => { await t.wait(); return current(); };
      const fails = async () => { throw new Error('full'); };
      [() => {}, () => {}, slow, slow, fails, () => false].forEach((write, index) => { askAndWrite(t.wait, write).then((end: boolean) => { t.ends[index] = end; }, (error: Error) => { t.ends[index] = error.message; }); });
    });
    for (const index of [2, 3, 4, 5]) await answer(page, index, 'data');
    await waiting(page, 8); // the two slow ones write now
    await answer(page, 6, null);
    await poll(async () => (await read(page, 'ends')).slice(2)).toEqual([true, undefined, 'full', true]); // what a write gives back does not count
    await page.evaluate(() => { const { t } = window as any; t.account.accountChanged('ann'); t.late = new t.account.NobodySignedIn('401'); }); // signed in again
    await answer(page, 0, 'late');
    await page.evaluate(() => { const { t } = window as any; t.open[1].reject(t.late); });
    await answer(page, 7, null);
    await poll(() => read(page, 'ends')).toEqual([false, false, true, false, 'full', true]);
    expect(await page.evaluate(() => (window as any).t.account.page.account)).toBe('ann');
  });

  test('with nobody signed in, a refused request leaves the others alone', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const { t } = window as any;
      const { askAndWrite, NobodySignedIn } = t.account;
      t.ends = [];
      askAndWrite(t.wait, (data: string) => { t.written = data; }).then((end: boolean) => { t.ends.push(end); });
      t.load = () => { throw new NobodySignedIn(); };
      askAndWrite(t.load, () => {}).catch((error: Error) => { t.ends.push(error.message); });
    });
    await go(page, '/app/loaded'); // a loader learns it too
    await shows(page, 'loaded');
    await answer(page, 0, 'news');
    await poll(() => read(page, 'ends')).toEqual(['Nobody is signed in', true]);
    expect(await read(page, 'written')).toBe('news');
  });

  test('an answer for another account is neither drawn nor stored', async ({ page }) => {
    await open(page);
    await mark(page);
    await page.evaluate(() => {
      const { t } = window as any;
      const { page: now, NobodySignedIn } = t.account;
      now.account = 'ann';
      sessionStorage.stored = '';
      t.load = async () => {
        const { session } = now;
        const { of, data } = await t.wait();
        if (of !== now.account) throw new NobodySignedIn(session);
        sessionStorage.stored = data;
        return data;
      };
    });
    await start(page, '/app/loaded');
    await waiting(page, 1);
    await answer(page, 0, { of: 'ben', data: 'mail of ben' });
    await renewed(page);
    await shows(page, 'login');
    expect(await page.evaluate(() => sessionStorage.stored)).toBe('');
  });

  for (const where of ['this tab', 'another tab']) {
    test(`is not made for an answer from before the same person signed in again in ${where}`, async ({ page }) => {
      await open(page);
      await mark(page);
      await listen(page, 'ann');
      const other = where === 'this tab' ? page : await beside(page);
      if (other !== page) { await open(other); await listen(other, 'ann'); }
      await set(page, 'load', '() => { const { session } = t.account.page; return t.wait().then(() => { throw new t.account.NobodySignedIn(session); }); }');
      await start(page, '/app/loaded?1');
      await waiting(page, 1);
      await other.evaluate(() => { (window as any).t.account.accountChanged('ann'); });
      if (other !== page) await poll(() => read(page, 'told')).toEqual([['ann', undefined]]);
      await answer(page, 0, null);
      await shows(page, 'loaded');
      await settled(page);
      expect([await old(page), await path(page)]).toEqual([true, '/app/loaded?1']);
      // One that started after the sign-in counts.
      await start(page, '/app/loaded?2');
      await waiting(page, 2);
      await page.evaluate(() => { (window as any).t.open[1].resolve(); });
      await renewed(page);
      await shows(page, 'login');
      if (other !== page) await other.close();
    });
  }

  for (const [what, here, told, ...message] of [
    ['the same person signs in again in this tab', 'ann', false, 'ann'],
    ['the same person signs in again in another tab', 'ann', true, 'ann'],
    ['another tab tells of a sign-in and a language that this one has already', 'ann', true, 'ann', 'fr'],
    ['another tab tells of a sign-out and nobody is signed in here', '', true, ''],
  ] as const) {
    test(`when ${what}, a running visit and a question ask anew, and what was fetched ahead before is not used`, async ({ page }) => {
      const other = told ? await beside(page) : page;
      if (told) { await open(other); await listen(other, 'ann'); }
      await open(page);
      await mark(page);
      await listen(page, here);
      await page.evaluate((language) => {
        const { t } = window as any;
        t.account.page.language = language;
        t.account.page.askAgain = () => { for (const view of document.querySelectorAll('route-view')) (view as any).clearPrefetched(); };
        t.written = [];
        t.ask = async () => { if (!await t.account.askAndWrite(t.wait, (data: string) => { t.written.push(data); })) t.ask(); };
      }, message[1] ?? '');
      await set(page, 'load', 't.wait');
      const data = () => page.evaluate(() => (document.querySelector('route-view') as any).route.data);
      await ahead(page, '/app/loaded?ahead');
      await answer(page, 0, 'ahead, before');
      await start(page, '/app/loaded');
      await waiting(page, 2);
      await page.evaluate(() => { (window as any).t.ask(); });
      await other.evaluate((given) => { (window as any).t.account.accountChanged(...given); }, message);
      await waiting(page, 4); // the visit
      await answer(page, 1, 'before');
      await answer(page, 2, 'before');
      await waiting(page, 5); // the question
      await settled(page);
      expect([await views(page), await read(page, 'written')]).toEqual([['a'], []]);
      await answer(page, 3, 'after');
      await answer(page, 4, 'after');
      await shows(page, 'loaded');
      await poll(() => read(page, 'written')).toEqual(['after']);
      expect(await data()).toBe('after');
      await start(page, '/app/loaded?ahead');
      await waiting(page, 6);
      await answer(page, 5, 'ahead, after');
      await poll(data).toBe('ahead, after');
      expect(await old(page)).toBe(true);
      if (told) await other.close();
    });
  }

  test('is made when somebody signs in where nobody was, here and in the other tabs', async ({ page }) => {
    const other = await beside(page);
    for (const tab of [page, other]) {
      await open(tab, '/app/b');
      await mark(tab);
    }
    await change(page, 'ann');
    for (const tab of [page, other]) {
      await renewed(tab);
      await shows(tab, 'home');
    }
    await other.close();
  });

  for (const [what, account, language] of [['the account', 'ben', ''], ['the language', 'ann', 'fr']]) {
    test(`from a change of ${what} on, nothing that was asked for before is written, and no visit goes on`, async ({ page }) => {
      await open(page);
      await listen(page, 'ann');
      await page.evaluate(() => {
        const { t } = window as any;
        t.written = [];
        t.ask = () => t.account.askAndWrite(t.wait, (data: string, current: () => boolean) => { t.written.push(data); t.current ??= current; });
        t.ask();
      });
      await answer(page, 0, 'before');
      await poll(() => read(page, 'written')).toEqual(['before']);
      await page.evaluate(() => { (window as any).t.ask(); });
      await set(page, 'answer', 't.wait');
      await start(page, '/app/both');
      await waiting(page, 3);
      served.get(page)!.held = true; // the new document is a long time coming
      await change(page, account, language);
      await page.evaluate(() => { const { navigation, t } = window as any; t.steps = 0; navigation.addEventListener('navigate', ({ destination }: any) => { if (destination.url.endsWith('/app/b')) t.steps += 1; }); });
      expect(await page.evaluate(() => { const { page: now } = (window as any).t.account; return [now.account, now.language]; })).toEqual([account, language]);
      await answer(page, 1, 'late');
      await answer(page, 2, '/app/b');
      await settled(page);
      expect([await read(page, 'written'), await read(page, 'steps'), await page.evaluate(() => document.body.childNodes.length)]).toEqual([['before'], 0, 0]);
      await page.evaluate(() => { (window as any).t.ask(); });
      await answer(page, 3, 'after');
      await poll(() => read(page, 'written')).toEqual(['before', 'after']);
      expect(await page.evaluate(() => (window as any).t.current())).toBe(false); // for a write that takes longer
    });
  }

  test('a change of language alone loads the page shown anew, and one that follows a sign-out does not change where it leads', async ({ page }) => {
    await open(page, '/app/b?x=1');
    await mark(page);
    await change(page, '', 'fr');
    await renewed(page);
    await shows(page, 'b');
    expect(await path(page)).toBe('/app/b?x=1');
    await mark(page);
    await page.evaluate(() => {
      const { account } = (window as any).t;
      account.page.account = 'ann';
      account.accountChanged('');
      account.accountChanged('', 'fr');
    });
    await renewed(page);
    await shows(page, 'login');
  });

  test('tells the other tabs only what has changed, and a tab that has it already keeps its page', async ({ page }) => {
    const [french, german] = [await beside(page), await beside(page)];
    for (const [tab, language] of [[page, 'en'], [french, 'fr'], [german, 'de']] as const) {
      await open(tab, '/app/b');
      await mark(tab);
      await listen(tab, 'ann');
      await tab.evaluate((own) => { (window as any).t.account.page.language = own; }, language);
    }
    await page.evaluate(() => { const { accountChanged } = (window as any).t.account; accountChanged('ann'); accountChanged('ann', 'en'); accountChanged('ann', null); }); // signed in again, three times; null is no language
    expect([await told(french, page), await old(french), await old(page)]).toEqual([[['ann', undefined], ['ann', undefined], ['ann', null]], true, true]);
    expect([(await told(german, page)).length, await old(german)]).toEqual([3, true]);
    await change(page, 'ann', 'de');
    await renewed(page);
    await renewed(french);
    expect([(await told(german, page)).at(-1), await old(german)]).toEqual([['ann', 'de'], true]);
    await mark(page);
    await change(german, '', 'de');
    await renewed(german);
    await shows(german, 'login');
    await french.close();
    await german.close();
  });

  test('is made in the other tabs too, and they tell nobody', async ({ page }) => {
    const [other, third] = [await beside(page), await beside(page)];
    for (const [tab, account] of [[page, 'ann'], [other, 'ann'], [third, 'ben']] as const) {
      await open(tab);
      await mark(tab);
      await listen(tab, account);
    }
    await change(page);
    for (const tab of [page, other]) {
      await renewed(tab);
      await shows(tab, 'home');
    }
    expect([await told(third, page, other), await old(third)]).toEqual([[['ben', undefined]], true]); // it had the account already
    await other.close();
    await third.close();
  });

  test('comes to rest when the page still names an account and the data says that nobody is signed in', async ({ page }) => {
    await open(page, '/', { first: () => {
      (window as any).prepare = (t: any) => {
        t.account.page.account = 'ann'; // in every document
        t.load = () => { throw new t.account.NobodySignedIn(); };
        document.querySelector('template[route="/"]')!.setAttribute('route:loader', 'load');
      };
    } });
    await shows(page, 'login');
    await settled(page);
    expect([served.get(page)!.count, await path(page), await views(page)]).toEqual([2, '/login', ['login']]); // one more change would have emptied the page
  });
});

test.describe('a change of account in place', () => {
  /** A page with two routers on its list, the second one under another name and in a closed shadow root. */
  const inPlace = async (page: Page, address = '/app/loaded') => {
    await open(page, address);
    await page.evaluate(async (file) => {
      const { t } = window as any;
      const place = (window as any).place = await import(file);
      const View = place.listed(customElements.get('route-view'));
      customElements.define('listed-view', View);
      customElements.define('other-view', class extends View {});
      const main = document.getElementById('main')!;
      const templates = [...main.querySelectorAll('template')].map((template) => template.outerHTML).join('');
      const make = (name: string) => { const view = document.createElement(name); view.innerHTML = templates; return view; };
      const host = document.createElement('div');
      t.routers = [make('listed-view'), make('other-view')];
      main.replaceWith(t.routers[0], host);
      host.attachShadow({ mode: 'closed' }).append(t.routers[1]);
      place.app.outside = [document.getElementById('field')];
      (window as any).old = true;
    }, '/tests/interaction/fixtures/change-in-place.mjs');
    await poll(() => screen(page)).toEqual(Array(2).fill(`${address.split('/').at(-1)}: data`));
  };
  /** What each router shows. */
  const screen = (page: Page) => page.evaluate(() => (window as any).t.routers.map((view: any) => (view.checkVisibility() ? `${view.querySelector('h1')?.textContent}: ${view.route?.data}` : 'hidden')));
  const change = (page: Page, account: string, language?: string) => page.evaluate((given) => { (window as any).place.changeInPlace(...given); }, language === undefined ? [account] : [account, language]);

  test('1. the page does its own work, then hides the old content, in the title too, and the routers stay in the document', async ({ page }) => {
    await inPlace(page);
    await set(page, 'load', 't.wait');
    await page.evaluate(() => {
      const { t, place } = window as any;
      place.app.saveDraft = () => { t.draft = [place.app.current.account, document.title, t.routers[0].checkVisibility()]; };
    });
    await change(page, 'ben');
    expect(await read(page, 'draft')).toEqual(['ann', 'Router example', true]);
    expect(await screen(page)).toEqual(['hidden', 'hidden']);
    expect(await page.evaluate(() => [document.title, document.getElementById('field')!.checkVisibility(), ...(window as any).t.routers.map((view: Element) => view.isConnected)])).toEqual(['', false, true, true]);
  });

  test('a draft that cannot be saved does not hold the change up', async ({ page }) => {
    await inPlace(page);
    await set(page, 'load', 't.wait');
    await page.evaluate(() => {
      const { t, place, navigation } = window as any;
      place.app.saveDraft = () => { throw new Error('full'); };
      place.app.cache.set('mail', 'mail of ann');
      t.steps = 0;
      navigation.addEventListener('navigate', () => { t.steps += 1; });
    });
    await change(page, 'ben');
    expect(await screen(page)).toEqual(['hidden', 'hidden']);
    expect(await page.evaluate(() => { const { t, place } = window as any; return [document.title, place.app.current.account, place.app.cache.size, t.steps]; })).toEqual(['', 'ben', 0, 1]);
  });

  test('2. the resource cache is a new one, and a late answer is written into neither', async ({ page }) => {
    await inPlace(page);
    await page.evaluate(() => {
      const { t, place } = window as any;
      t.caches = [place.app.cache];
      place.askAndKeep('mail', t.wait).then((kept: boolean) => { t.kept = [kept]; });
    });
    await change(page, 'ben');
    await page.evaluate(() => {
      const { t, place } = window as any;
      t.caches.push(place.app.cache);
      place.askAndKeep('news', t.wait).then((kept: boolean) => { t.kept.push(kept); });
    });
    await answer(page, 0, 'mail of ann');
    await answer(page, 1, 'news of ben');
    await poll(() => page.evaluate(() => (window as any).t.caches.map((cache: Map<string, string>) => [...cache.values()]))).toEqual([[], ['news of ben']]);
    expect(await read(page, 'kept')).toEqual([false, true]);
  });

  test('3. every router on the page is told before the step, wherever it is, and one that was taken out is not', async ({ page }) => {
    await inPlace(page);
    await page.evaluate(() => {
      const { t, place, navigation } = window as any;
      t.steps = [];
      place.app.cache.set('mail', 'mail of ann');
      t.routers.forEach((view: any, index: number) => {
        view.clearPrefetched = () => {
          t.steps.push([index, view.hidden, place.app.cache.size]);
          Object.getPrototypeOf(view).clearPrefetched.call(view);
        };
      });
      navigation.addEventListener('navigate', () => { t.steps.push('step'); });
    });
    await change(page, 'ben');
    expect(await read(page, 'steps')).toEqual([[0, true, 0], [1, true, 0], 'step']);
    await poll(() => screen(page)).toEqual(['loaded: data', 'loaded: data']);
    await page.evaluate(() => { const { t } = window as any; t.steps = []; t.routers[1].remove(); });
    await change(page, 'cat');
    expect(await read(page, 'steps')).toEqual([[0, true, 0], 'step']);
  });

  test('4. the leave guard lets the step pass, and each router is shown once it has drawn a page for the new account', async ({ page }) => {
    await inPlace(page, '/app/full');
    await page.evaluate(() => { const { t, place } = window as any; t.leave = () => place.app.passing; });
    await go(page, '/app/a');
    expect(await path(page)).toBe('/app/full'); // it holds the person at any other step
    await set(page, 'load', 't.wait');
    await change(page, 'ben');
    await waiting(page, 2);
    expect(await screen(page)).toEqual(['hidden', 'hidden']);
    await answer(page, 1, 'of ben');
    await poll(() => screen(page)).toEqual(['hidden', 'full: of ben']);
    await answer(page, 0, 'of ben');
    await poll(() => screen(page)).toEqual(['full: of ben', 'full: of ben']);
    await settled(page);
    expect(await page.evaluate(() => 'old' in window)).toBe(true); // the same document
    await go(page, '/app/a');
    expect(await path(page)).toBe('/app/full'); // and holds the person again
  });

  for (const [what, name, code] of [
    ['the navigation fails', 'answer', '() => { throw new Error("no"); }'], ['the navigation is refused', 'answer', '() => false'], ['a loader fails', 'load', '() => { throw new Error("no"); }'],
  ]) {
    test(`5. a whole new document is loaded when ${what}`, async ({ page }) => {
      await inPlace(page, '/app/both');
      await set(page, name, code);
      await change(page, 'ben');
      await page.waitForFunction(() => !('old' in window) && 't' in window);
      await shows(page, 'home');
    });
  }

  for (const [what, stop] of [
    ['by a listener', () => { (window as any).navigation.addEventListener('navigate', (event: Event) => event.preventDefault(), { once: true }); (window as any).place.changeInPlace('ben'); }],
    ['by the browser', () => { (window as any).place.changeInPlace('ben'); window.stop(); }],
  ] as const) {
    test(`5. a whole new document is loaded when the reload is stopped ${what}`, async ({ page }) => {
      await inPlace(page);
      await set(page, 'load', 't.wait');
      await page.evaluate(stop);
      await page.waitForFunction(() => !('old' in window) && 't' in window);
      await shows(page, 'home');
    });
  }

  test('5. a newer step that overtakes the reload goes on in the same document, and its page is shown', async ({ page }) => {
    await inPlace(page);
    await set(page, 'load', 't.wait');
    await change(page, 'ben');
    await waiting(page, 2);
    await start(page, '/app/b');
    await poll(() => screen(page)).toEqual(['b: undefined', 'b: undefined']);
    await settled(page);
    expect([await page.evaluate(() => 'old' in window), await path(page)]).toEqual([true, '/app/b']);
  });

  /** Notes each draft: for which account, and what the routers hold that it is saved from. */
  const drafts = (page: Page) => page.evaluate(() => {
    const { t, place } = window as any;
    t.drafts = [];
    place.app.saveDraft = (account = place.app.current.account, routers: Set<any> = place.routers) => { t.drafts.push([account, ...[...routers].map((view) => view.route.data)]); };
  });

  test('1. a draft is saved once, for the account whose content is drawn, and again only when new content is drawn', async ({ page }) => {
    await inPlace(page);
    await drafts(page);
    await set(page, 'load', 't.wait');
    await change(page, 'cat');
    await waiting(page, 2);
    let before = await opened(page);
    await change(page, 'ben'); // nothing of cat was drawn; each router starts its visit again, and then the reload comes
    const [first] = await running(page, 2, 6, before);
    expect(await read(page, 'drafts')).toEqual([['ann', 'data', 'data']]);
    await answer(page, first, 'of ben');
    await poll(async () => (await screen(page)).filter((shown: string) => shown === 'loaded: of ben').length).toBe(1);
    before = await opened(page);
    await change(page, 'dan'); // one router has drawn, the other one still holds what is ann's
    await running(page, 2, 9, before);
    expect(await read(page, 'drafts')).toEqual([['ann', 'data', 'data'], ['ben', 'of ben']]);
    expect(await screen(page)).toEqual(['hidden', 'hidden']);
  });

  test('1. after a change of language alone, a change of account saves the draft for the account whose content is still drawn', async ({ page }) => {
    await inPlace(page);
    await drafts(page);
    await set(page, 'load', 't.wait');
    await change(page, 'ann', 'fr');
    await change(page, 'ben');
    await change(page, 'ben', 'en');
    expect(await read(page, 'drafts')).toEqual([['ann', 'data', 'data'], ['ann', 'data', 'data']]);
  });

  test('1. no draft is asked of a router that shows no page by then', async ({ page }) => {
    await inPlace(page, '/app/both');
    await drafts(page);
    await page.evaluate(() => { let asked = 0; (window as any).t.answer = () => { asked += 1; return asked === 1; }; }); // the second router is refused
    await run(page, 'reload', true);
    await poll(() => screen(page)).toEqual(['both: data', 'undefined: undefined']);
    await set(page, 'answer', '() => true');
    await set(page, 'load', 't.wait');
    await change(page, 'ben');
    expect(await read(page, 'drafts')).toEqual([['ann', 'data']]);
  });

  /** The attribute "hidden" of the part outside the routers, and of each router. */
  const hidden = (page: Page) => page.evaluate(() => { const { t, place } = window as any; return [...place.app.outside, ...t.routers].map((part) => part.getAttribute('hidden')); });

  test('1. a part outside the routers with hidden="until-found" gets plain hidden, and its value back when the page shows it with new content', async ({ page }) => {
    await inPlace(page);
    await page.evaluate(() => { (window as any).place.app.outside[0].hidden = 'until-found'; });
    await set(page, 'load', 't.wait');
    await change(page, 'ben');
    expect(await hidden(page)).toEqual(['', '', '']);
    await page.evaluate(() => { const { place } = window as any; const [part] = place.app.outside; part.value = 'of ben'; place.show(part); });
    expect(await hidden(page)).toEqual(['until-found', '', '']);
  });

  /** A field in the part outside the routers, or in the router in a closed shadow root. The person types in it; its events note the account. */
  const typeIn = async (page: Page, where: 'outside' | 'router') => {
    await inPlace(page, '/app/full');
    await page.evaluate((which) => {
      const { t, place } = window as any;
      const field = t.field = which === 'outside' ? place.app.outside[0] : t.routers[1].querySelector('input');
      t.told = [];
      place.app.saveDraft = () => { t.told.push('draft'); };
      field.addEventListener('change', () => { t.told.push('change: ' + place.app.current.account); });
      field.focus();
    }, where);
    await page.keyboard.type('x');
    await set(page, 'load', 't.wait');
  };
  const noFocus = (page: Page) => page.evaluate(() => document.activeElement === document.body);

  for (const where of ['outside', 'router'] as const) {
    test(`1. a field that has the focus is told of its change before the draft is saved, for the old account: ${where}`, async ({ page }) => {
      await typeIn(page, where);
      await change(page, 'ben');
      expect([await read(page, 'told'), await noFocus(page)]).toEqual([['change: ann', 'draft'], true]);
      await waiting(page, 2);
      await settled(page);
      expect(await read(page, 'told')).toEqual(['change: ann', 'draft']);
    });
  }

  test('1. a field that takes the focus back loses it again, still for the old account', async ({ page }) => {
    await typeIn(page, 'outside');
    await page.evaluate(() => {
      const { t, place } = window as any;
      t.left = [];
      t.field.addEventListener('blur', () => { t.left.push(place.app.current.account); if (t.left.length === 1) t.field.focus(); });
    });
    await change(page, 'ben');
    expect([await read(page, 'left'), await noFocus(page)]).toEqual([['ann', 'ann'], true]);
  });

  test('1. what the page puts in the place of a field at its blur is hidden with the rest', async ({ page }) => {
    await typeIn(page, 'outside');
    await page.evaluate(() => {
      const { t, place } = window as any;
      t.field.addEventListener('blur', () => {
        t.text = document.createElement('p');
        t.text.textContent = t.field.value;
        t.field.replaceWith(t.text);
        place.app.outside = [t.text];
      }, { once: true });
    });
    await change(page, 'ben');
    expect(await page.evaluate(() => { const { text } = (window as any).t; return text && [text.textContent, text.checkVisibility()]; })).toEqual(['x', false]);
  });

  test('5. a change of language does not end the wait of a change of account before it', async ({ page }) => {
    await inPlace(page);
    await set(page, 'load', 't.wait');
    await change(page, 'ben');
    await waiting(page, 2);
    await page.evaluate(() => { // the step of the change of language is stopped
      const { place, navigation } = window as any;
      navigation.addEventListener('navigate', (event: Event) => event.preventDefault(), { once: true });
      place.changeInPlace('ben', 'en');
    });
    await page.waitForFunction(() => !('old' in window) && 't' in window);
    await shows(page, 'home');
  });

  test('5. a second change while the new document is on its way leads where that change leads', async ({ page }) => {
    await inPlace(page, '/app/both');
    await drafts(page);
    await set(page, 'load', '() => { throw new Error("no"); }');
    served.get(page)!.held = true; // the browser stays on the emptied page
    await change(page, 'ben');
    await poll(() => served.get(page)!.count).toBe(2);
    expect(await page.evaluate(() => document.body.childNodes.length)).toBe(0);
    const [asked] = await Promise.all([page.waitForRequest((request) => request.isNavigationRequest()), change(page, '')]);
    expect(new URL(asked.url()).pathname).toBe('/login');
    expect(await read(page, 'drafts')).toEqual([['ann', 'data', 'data']]);
  });

  test('2. a second change while the new document is on its way has an empty cache', async ({ page }) => {
    await inPlace(page, '/app/both');
    await set(page, 'load', '() => { throw new Error("no"); }');
    served.get(page)!.held = true; // the browser stays on the emptied page
    await change(page, 'ben');
    await poll(() => served.get(page)!.count).toBe(2);
    expect(await page.evaluate(() => {
      const { place } = window as any;
      place.app.cache.set('mail', 'mail of ben');
      place.changeInPlace('cat');
      return place.app.cache.size;
    })).toBe(0);
  });

  test('1. the list of what a change has hidden keeps no part alive', async ({ page }) => {
    await inPlace(page);
    expect(await page.evaluate(() => (window as any).place.app.hidden instanceof WeakMap)).toBe(true);
  });

  test('5. a whole new document is loaded when another handler fails after the routers have drawn', async ({ page }) => {
    await inPlace(page);
    await page.evaluate(() => {
      const { t, navigation } = window as any;
      t.states.length = 0;
      navigation.addEventListener('navigate', (event: any) => event.intercept({ handler: () => t.wait() }), { once: true });
    });
    await change(page, 'ben');
    await poll(async () => (await read(page, 'states')).length).toBe(2); // both have drawn
    await settled(page);
    await page.evaluate(() => { (window as any).t.open[0].reject(new Error('no')); });
    await page.waitForFunction(() => !('old' in window) && 't' in window);
    await shows(page, 'home');
  });

  test('4. a router with hidden="until-found" gets plain hidden, and its value back once it has drawn, also after a second change', async ({ page }) => {
    await inPlace(page);
    await page.evaluate(() => { (window as any).t.routers[0].hidden = 'until-found'; });
    await set(page, 'load', 't.wait');
    await change(page, 'ben');
    await waiting(page, 2);
    // The loaders of the account that is left, which run at the next change.
    const old = await page.evaluate(() => (window as any).t.open.flatMap((one: any, index: number) => (one.ended || one.signal.aborted ? [] : [index])) as number[]);
    expect(old.length).toBe(2);
    const before = await opened(page);
    await change(page, 'cat');
    const last = await running(page, 2, 6, before);
    expect(await page.evaluate((at) => at.map((index) => (window as any).t.open[index].signal.aborted), old), 'the loaders of before are stopped').toEqual([true, true]);
    // They answer late, with data of their own.
    for (const index of old) await answer(page, index, 'of ben');
    await settled(page);
    const held = () => page.evaluate(() => (window as any).t.routers.map((view: any) => view.route?.data ?? null));
    expect(await held()).not.toContain('of ben');
    expect(await screen(page)).toEqual(['hidden', 'hidden']);
    expect(await hidden(page)).toEqual(['', '', '']);
    for (const index of last) await answer(page, index, 'of cat');
    await poll(() => hidden(page)).toEqual(['', 'until-found', null]);
    await poll(held).toEqual(['of cat', 'of cat']);
  });

  test('4. a page that was being drawn at the change does not count: its router stays hidden, and no draft is saved from it', async ({ page }) => {
    await inPlace(page);
    await drafts(page);
    await set(page, 'load', 't.wait');
    await start(page, '/app/loaded?1');
    await waiting(page, 2);
    await page.evaluate(() => { document.addEventListener('route-change', () => { (window as any).place.changeInPlace('ben'); }, { capture: true, once: true }); });
    let before = await opened(page);
    await answer(page, 0, 'of ann');
    await running(page, 2, 5, before); // the visit of the other router starts again, and then the reload comes
    await settled(page);
    expect(await screen(page)).toEqual(['hidden', 'hidden']);
    before = await opened(page);
    await change(page, 'cat');
    const last = await running(page, 2, 9, before);
    expect((await read(page, 'drafts')).map(([account]: string[]) => account)).toEqual(['ann']);
    for (const index of last) await answer(page, index, 'of cat');
    await poll(() => screen(page)).toEqual(['loaded: of cat', 'loaded: of cat']);
  });

  test('4. a router that the page itself had hidden stays hidden', async ({ page }) => {
    await inPlace(page);
    await page.evaluate(() => { const { t } = window as any; t.routers[1].hidden = true; t.states.length = 0; });
    await change(page, 'ben');
    await poll(async () => (await read(page, 'states')).length).toBe(2); // both have drawn
    await settled(page);
    expect(await screen(page)).toEqual(['loaded: data', 'hidden']);
  });

  // With a real timer and a short limit, for both ways to leave: as a link does it, and by the Navigation API.
  for (const [by, leave] of [
    ['', (page: Page) => page.evaluate(() => { location.href = '/app/export'; })],
    [', and the step is navigation.navigate()', (page: Page) => start(page, '/app/export')],
  ] as const) {
    test(`5. a whole new document is loaded when a step to another document overtakes the reload and brings none${by}`, async ({ page, browser, browserName }) => {
      // Not repaired: after navigation.navigate() to an answer without a document, WebKit 26.0 runs no timer of the page.
      test.skip(by !== '' && browserName === 'webkit' && /^26\.0(\.|$)/.test(browser.version()), 'the time limit never comes in WebKit 26.0');
      const none = '**/app/export';
      await page.route(none, (route) => route.fulfill({ status: 204 }));
      try {
        await inPlace(page);
        await set(page, 'load', 't.wait');
        await page.evaluate(() => { (window as any).place.app.limit = 100; });
        await change(page, 'ben');
        await waiting(page, 2);
        await Promise.all([page.waitForResponse(none), leave(page)]); // the step was really asked for
        await page.waitForFunction(() => !('old' in window) && 't' in window);
        await shows(page, 'home');
      } finally {
        await page.unroute(none);
      }
    });
  }

  test('5. a page that every router has drawn by then stays, though the step that overtook the reload brought no document', async ({ page }) => {
    const none = '**/app/export';
    await page.route(none, (route) => route.fulfill({ status: 204 }));
    try {
      await inPlace(page);
      await set(page, 'load', 't.wait');
      await page.evaluate(() => { // the test itself says when the time limit is over
        const { t, place } = window as any;
        const later = window.setTimeout.bind(window);
        (window as any).setTimeout = (act: () => void, time?: number) => { if (time === place.app.limit) t.over = act; else later(act, time); };
      });
      await change(page, 'ben');
      await waiting(page, 2);
      await Promise.all([page.waitForResponse(none), start(page, '/app/export')]);
      await poll(() => page.evaluate(() => typeof (window as any).t.over)).toBe('function');
      await page.evaluate(() => { for (const view of (window as any).t.routers) view.parentNode.append(view); }); // moved, they load by themselves
      await waiting(page, 4);
      await page.evaluate(() => { for (const { resolve } of (window as any).t.open) resolve('of ben'); });
      await poll(() => screen(page)).toEqual(['loaded: of ben', 'loaded: of ben']);
      await page.evaluate(() => { (window as any).t.over(); });
      await settled(page);
      expect(await page.evaluate(() => 'old' in window)).toBe(true);
      expect(await screen(page)).toEqual(['loaded: of ben', 'loaded: of ben']);
    } finally {
      await page.unroute(none);
    }
  });

  /** Notes the time limits that run now. None is over by itself: the test says when. */
  const limits = (page: Page) => page.evaluate(() => {
    const { t, place } = window as any;
    const [later, clear] = [window.setTimeout.bind(window), window.clearTimeout.bind(window)];
    t.limits = new Map();
    (window as any).setTimeout = (act: () => void, time?: number) => {
      if (time !== place.app.limit) return later(act, time);
      const id = later(() => {}, time);
      t.limits.set(id, act);
      return id;
    };
    (window as any).clearTimeout = (id: number) => { t.limits.delete(id); clear(id); };
  });
  const timing = (page: Page) => page.evaluate(() => [...(window as any).t.limits.keys()] as number[]);
  /** A step to another document that brings none. */
  const none = '**/app/export*';
  const withoutDocument = async (page: Page, count: number) => { await Promise.all([page.waitForResponse(none), start(page, `/app/export?${count}`)]); };

  test('5. a slow step that goes on in the same document, after one that brought none, is not cut off', async ({ page }) => {
    await page.route(none, (route) => route.fulfill({ status: 204 }));
    try {
      await inPlace(page);
      await set(page, 'load', 't.wait');
      await limits(page);
      await change(page, 'ben');
      await waiting(page, 2);
      await withoutDocument(page, 1);
      await poll(async () => (await timing(page)).length).toBe(1);
      await start(page, '/app/loaded?2');
      await waiting(page, 4);
      await settled(page);
      expect(await timing(page)).toEqual([]);
      await answer(page, 2, 'of ben');
      await answer(page, 3, 'of ben');
      await poll(() => screen(page)).toEqual(['loaded: of ben', 'loaded: of ben']);
      expect(await page.evaluate(() => 'old' in window)).toBe(true);
    } finally {
      await page.unroute(none);
    }
  });

  test('5. a second step that brings no document has a time of its own, and then a whole new document is loaded', async ({ page }) => {
    await page.route(none, (route) => route.fulfill({ status: 204 }));
    try {
      await inPlace(page);
      await set(page, 'load', 't.wait');
      await limits(page);
      await change(page, 'ben');
      await waiting(page, 2);
      await withoutDocument(page, 1);
      await poll(async () => (await timing(page)).length).toBe(1);
      const [first] = await timing(page);
      await withoutDocument(page, 2);
      await poll(async () => (await timing(page)).filter((id) => id !== first).length).toBe(1);
      expect(await timing(page)).not.toContain(first);
      await page.evaluate(() => { for (const act of (window as any).t.limits.values()) act(); });
      await page.waitForFunction(() => !('old' in window) && 't' in window);
      await shows(page, 'home');
    } finally {
      await page.unroute(none);
    }
  });

  test('5. a router that draws by itself does not give a step that brought no document more time', async ({ page }) => {
    await page.route(none, (route) => route.fulfill({ status: 204 }));
    try {
      await inPlace(page);
      await set(page, 'load', 't.wait');
      await limits(page);
      await change(page, 'ben');
      await waiting(page, 2);
      await withoutDocument(page, 1);
      await poll(async () => (await timing(page)).length).toBe(1);
      const first = await timing(page);
      await page.evaluate(() => { const [view] = (window as any).t.routers; view.parentNode.append(view); }); // moved, it loads by itself
      await waiting(page, 3);
      await answer(page, 2, 'of ben');
      await poll(() => screen(page)).toEqual(['loaded: of ben', 'hidden']);
      await settled(page);
      expect(await timing(page)).toEqual(first);
    } finally {
      await page.unroute(none);
    }
  });

  test('5. a whole new document is loaded when another handler is aborted after the routers have drawn', async ({ page }) => {
    await inPlace(page);
    await page.evaluate(() => {
      const { t, navigation } = window as any;
      t.states.length = 0;
      navigation.addEventListener('navigate', (event: any) => event.intercept({ handler: () => t.wait() }), { once: true });
    });
    await change(page, 'ben');
    await poll(async () => (await read(page, 'states')).length).toBe(2); // both have drawn
    await settled(page);
    await page.evaluate(() => { (window as any).t.open[0].reject(new DOMException('given up', 'AbortError')); });
    await page.waitForFunction(() => !('old' in window) && 't' in window);
    await shows(page, 'home');
  });

  test('after a change of language alone the page waits for nothing, also when the step is stopped', async ({ page }) => {
    await inPlace(page);
    await page.evaluate(() => {
      const { t, place, navigation } = window as any;
      const add = navigation.addEventListener;
      t.signals = [];
      navigation.addEventListener('navigate', (event: Event) => event.preventDefault(), { once: true });
      navigation.addEventListener = (type: string, act: unknown, options?: { signal?: AbortSignal }) => { t.signals.push(options?.signal); add.call(navigation, type, act, options); };
      place.changeInPlace('ann', 'fr');
    });
    await settled(page);
    expect(await page.evaluate(() => (window as any).t.signals.filter((signal?: AbortSignal) => !signal?.aborted).length)).toBe(0);
    expect(await screen(page)).toEqual(['loaded: data', 'loaded: data']);
  });

  test('3. a router that is taken out, and put back in the same step after the change, is hidden until it has drawn anew', async ({ page }) => {
    await inPlace(page);
    await set(page, 'load', 't.wait');
    await page.evaluate(() => {
      const { t, place } = window as any;
      const parent = t.routers[1].parentNode;
      t.routers[1].remove();
      place.changeInPlace('ben');
      parent.append(t.routers[1]);
    });
    await waiting(page, 2);
    await settled(page);
    expect(await screen(page)).toEqual(['hidden', 'hidden']);
    await page.evaluate(() => { for (const { resolve } of (window as any).t.open) resolve('of ben'); });
    await poll(() => screen(page)).toEqual(['loaded: of ben', 'loaded: of ben']);
  });

  test('3. a router that is taken out during the change does not hold it up; put back later, it shows only what is new', async ({ page }) => {
    await inPlace(page);
    await page.evaluate(() => {
      const { t, place } = window as any;
      t.parent = t.routers[1].parentNode;
      t.routers[1].remove();
      place.changeInPlace('ben');
    });
    await poll(async () => (await screen(page))[0]).toBe('loaded: data');
    await settled(page);
    expect(await page.evaluate(() => 'old' in window)).toBe(true);
    await set(page, 'load', 't.wait');
    await page.evaluate(() => { const { t } = window as any; t.parent.append(t.routers[1]); });
    await waiting(page, 1);
    expect(await screen(page)).toEqual(['loaded: data', 'undefined: undefined']);
    await answer(page, 0, 'of ben');
    await poll(() => screen(page)).toEqual(['loaded: data', 'loaded: of ben']);
  });

  test('at a change of language alone the old content stays until the new is drawn, and a loader that fails loads no new document', async ({ page }) => {
    await inPlace(page);
    await set(page, 'load', 't.wait');
    await change(page, 'ann', 'fr');
    await waiting(page, 2);
    expect(await screen(page)).toEqual(['loaded: data', 'loaded: data']);
    await answer(page, 0, 'en français');
    await page.evaluate(() => { (window as any).t.open[1].reject(new Error('no')); });
    await poll(() => screen(page)).toEqual(['loaded: en français', 'loaded: undefined']);
    await settled(page);
    expect(await page.evaluate(() => 'old' in window)).toBe(true);
  });
});

test.describe('a view that is taken out of the document', () => {
  /** Opens a page that stays tall without the view, and starts a visit that waits in the guard or in the loader. */
  const under = async (page: Page, waits: 'answer' | 'load', address: string) => {
    await open(page, '/app/b');
    await shows(page, 'b');
    await page.evaluate(() => {
      const tall = document.createElement('div');
      tall.style.height = '9000px';
      document.body.append(tall);
      (window as any).view = document.querySelector('route-view');
    });
    await set(page, waits, 't.wait');
    await start(page, address);
    await waiting(page, 1);
  };
  const takeOut = async (page: Page, clear = false) => {
    await page.evaluate((also) => { const { view } = window as any; view.remove(); if (also) view.clearPrefetched(); }, clear); // in the same step
    await scroll(page, 700);
  };
  const left = (page: Page) => page.evaluate(() => [(window as any).view.querySelector('h1')?.textContent ?? null, location.pathname, Math.round(scrollY)]);

  for (const value of [true, false, '/app/a']) {
    test(`ends its visit: the guard's late answer ${value} changes nothing`, async ({ page }) => {
      await under(page, 'answer', '/app/both');
      await takeOut(page, true); // it starts nothing again
      await page.evaluate(() => (window as any).view.clearPrefetched()); // starts nothing again either
      await answer(page, 0, value);
      await settled(page);
      expect((await read(page, 'asked')).length).toBe(1);
      expect(await left(page)).toEqual([null, '/app/both', 700]);
      expect(await read(page, 'loads')).toEqual([]);
      expect(await page.evaluate(() => (window as any).navigation.transition)).toBe(null); // the navigation has ended
    });
  }

  test('ends its visit: the loader is stopped, and its late data is not drawn', async ({ page }) => {
    await under(page, 'load', '/app/loaded');
    await page.evaluate(() => {
      const { t, view } = window as any;
      t.ends = 0;
      view.addEventListener('route-load-end', () => { t.ends += 1; });
    });
    await takeOut(page);
    expect(await read(page, 'ends')).toBe(1); // at once
    await answer(page, 0, 'data');
    await settled(page);
    expect([await left(page), await read(page, 'ends')]).toEqual([[null, '/app/loaded', 700], 1]);
  });

  test('gives up its content, and draws anew when it is put back: until then it is empty', async ({ page }) => {
    await open(page, '/app/loaded');
    await shows(page, 'loaded');
    await set(page, 'load', 't.wait');
    const holds = () => page.evaluate(() => { const { view } = window as any; return [view.querySelector('h1')?.textContent ?? null, view.route?.data ?? null]; });
    await page.evaluate(() => { const view = (window as any).view = document.querySelector('route-view')!; view.remove(); });
    await settled(page);
    expect(await holds()).toEqual([null, null]);
    await page.evaluate(() => { document.body.append((window as any).view); });
    await waiting(page, 1);
    await settled(page);
    expect(await holds()).toEqual([null, null]);
    await answer(page, 0, 'new');
    await shows(page, 'loaded');
    expect(await holds()).toEqual(['loaded', 'new']);
  });

  test('put back and still empty, it does not ask the leave guard of the page that is gone', async ({ page }) => {
    await open(page);
    await add(page, '<template route="/app/slow" route:guard="asked" route:guard-leave="leave"><h1>slow</h1></template>');
    await go(page, '/app/slow');
    await shows(page, 'slow');
    await set(page, 'answer', 't.wait');
    await set(page, 'leave', '() => { t.loads.push("leave"); return true; }');
    await page.evaluate(() => { const view = (window as any).view = document.querySelector('route-view')!; view.remove(); });
    await page.evaluate(() => { document.body.append((window as any).view); });
    await waiting(page, 1);
    await go(page, '/app/b');
    await shows(page, 'b');
    expect(await read(page, 'loads')).toEqual([]);
  });

  test('put back and still empty, it keeps the place of its page: a step back leads there', async ({ page }) => {
    await open(page, '/app/asked');
    await shows(page, 'asked');
    await scroll(page, 600);
    await go(page, '/app/b');
    await step(page, -1);
    await poll(() => place(page)).toBe(600);
    await set(page, 'answer', 't.wait');
    await page.evaluate(() => { const view = (window as any).view = document.querySelector('route-view')!; view.remove(); });
    await page.evaluate(() => { document.body.append((window as any).view); });
    await waiting(page, 1);
    await poll(() => place(page)).toBe(0); // the page is short now
    await set(page, 'answer', '() => true');
    await go(page, '/app/b');
    await step(page, -1);
    await shows(page, 'asked');
    await poll(() => place(page)).toBe(600);
  });

  test('does not move the page when a step back was under way', async ({ page }) => {
    await open(page, '/app/asked');
    await scroll(page, 300);
    await go(page, '/app/b');
    await scroll(page, 400);
    await page.evaluate(() => {
      const tall = document.createElement('div');
      tall.style.height = '9000px';
      document.body.append(tall);
      (window as any).view = document.querySelector('route-view');
    });
    await set(page, 'answer', 't.wait');
    await startStep(page, -1);
    await waiting(page, 1);
    await page.evaluate(() => { // the end of the visit comes after this
      (window as any).view.remove();
      scrollTo({ top: 700, behavior: 'instant' });
    });
    await settled(page);
    expect(await place(page)).toBe(700);
  });

  test('draws only the page that the person goes to when the leave guard moves it', async ({ page }) => {
    await open(page);
    await add(page, '<template route="/app/slow" route:guard="asked" route:guard-leave="leave"><h1>slow</h1></template>');
    await go(page, '/app/slow');
    await shows(page, 'slow');
    await set(page, 'answer', 't.wait');
    await set(page, 'leave', '() => { document.body.prepend(document.querySelector("route-view")); return true; }');
    await go(page, '/app/b');
    await shows(page, 'b');
    await settled(page);
    expect(await page.evaluate(() => (window as any).t.open.length)).toBe(0); // the page being left is not asked for again
    expect([await views(page), await path(page)]).toEqual([['b'], '/app/b']);
  });

  for (const under of ['nothing', '/app/asked', '/app/loaded'] as const) {
    test(`keeps the page as it is when the leave guard moves it and says no: ${under} under way`, async ({ page }) => {
      await open(page, '/app/leave');
      await shows(page, 'leave');
      await page.evaluate(() => { document.querySelector('route-view h1')!.insertAdjacentHTML('beforeend', '<b id="typed"></b>'); }); // in the page's own content
      if (under !== 'nothing') {
        await set(page, 'answer', 't.wait');
        await set(page, 'load', 't.wait');
        await start(page, under);
        await waiting(page, 1);
      }
      const before = await path(page);
      await set(page, 'leave', '() => { document.body.append(document.querySelector("route-view")); return false; }');
      await start(page, '/app/a');
      await settled(page);
      await page.evaluate((value) => { for (const one of (window as any).t.open) one.resolve(value); }, under === '/app/asked' ? true : 'late');
      await settled(page);
      expect([await views(page), await path(page), await page.locator('#typed').count()]).toEqual([['leave'], before, 1]);
      await pressLink(page, { href: '/app/file', download: 'x.txt' }); // the ended visit is over for good
      await settled(page);
      expect([await views(page), await page.locator('#typed').count()]).toEqual([['leave'], 1]);
    });
  }

  for (const moves of [false, true]) {
    for (const says of ['false', '"/app/b"', 'true']) {
      for (const under of ['/app/asked', '/app/loaded']) {
        test(`a leave guard starts a download${moves ? ', moves the view' : ''} and answers ${says}: ${under} under way`, async ({ page }) => {
          await open(page, '/app/leave');
          await shows(page, 'leave');
          await page.evaluate(() => { document.querySelector('route-view h1')!.insertAdjacentHTML('beforeend', '<b id="typed"></b>'); });
          await set(page, 'answer', 't.wait');
          await set(page, 'load', 't.wait');
          await start(page, under);
          await waiting(page, 1);
          const before = await path(page);
          await set(page, 'leave', `() => {
            t.asked2 = (t.asked2 ?? 0) + 1;
            const link = Object.assign(document.createElement('a'), { href: '/app/file', download: 'x.txt' });
            document.body.append(link); link.click(); link.remove();
            ${moves ? 'document.body.append(document.querySelector("route-view"));' : ''}
            return ${says};
          }`);
          await start(page, '/app/a');
          await settled(page);
          expect(await read(page, 'asked2')).toBe(1);
          expect([await views(page), await path(page), await page.locator('#typed').count()]).toEqual([['leave'], before, 1]);
          const again = says === 'true'; // after a yes the ended visit starts again, as after any download
          expect(await opened(page)).toBe(again ? 2 : 1);
          await page.evaluate((value) => { for (const one of (window as any).t.open) one.resolve(value); }, under === '/app/asked' ? true : 'late');
          await settled(page);
          if (again) await shows(page, under.slice(5));
          else expect([await views(page), await page.locator('#typed').count()]).toEqual([['leave'], 1]);
        });
      }
    }
  }

  /** /app/asked is under way over the page /app/leave. The guard runs `code`, and then answers `says`. */
  const leaving = async (page: Page, code: string, says: string) => {
    await open(page, '/app/leave');
    await shows(page, 'leave');
    await set(page, 'answer', 't.wait');
    await start(page, '/app/asked');
    await waiting(page, 1);
    await page.evaluate(() => {
      const { navigation } = window as any;
      (window as any).move = () => document.body.append(document.querySelector('route-view')!);
      (window as any).file = () => { const a = Object.assign(document.createElement('a'), { href: '/app/file', download: 'x.txt' }); document.body.append(a); a.click(); a.remove(); };
      (window as any).none = () => {
        // Added now, it comes after the view's own listener, also when the view was put back before.
        navigation.addEventListener('navigate', (event: any) => event.preventDefault(), { once: true });
        navigation.navigate('/app/none').committed.catch(() => {});
      };
    });
    await set(page, 'leave', `() => { ${code}; ${says} }`);
    await start(page, '/app/a');
    await settled(page);
  };

  for (const [how, code] of [
    ['begins a step that a listener cancels, and moves the view', 'none(); move()'],
    ['moves the view, and begins a step that a listener cancels', 'move(); none()'],
    ['starts a download while the view is out', 'const view = document.querySelector("route-view"); view.remove(); file(); document.body.append(view)'],
  ]) {
    for (const says of ['return true', 'return false', 'throw new Error("no answer")']) {
      test(`a leave guard ${how}: ${says}`, async ({ page }) => {
        await leaving(page, code, says);
        const again = says !== 'return false';
        expect([await opened(page), await views(page), await path(page)]).toEqual([again ? 2 : 1, ['leave'], '/app/asked']);
        await page.evaluate(() => { for (const one of (window as any).t.open) one.resolve(true); });
        await settled(page);
        await shows(page, again ? 'asked' : 'leave');
      });
    }
  }

  for (const [how, code] of [['', 'navigation.navigate("/app/b"); move()'], [' after that', 'move(); navigation.navigate("/app/b")']]) {
    for (const says of ['true', 'false']) {
      test(`a leave guard that moves the view and navigates by itself${how}, and answers ${says}: that page is shown`, async ({ page }) => {
        await leaving(page, `if (t.sent) return true; t.sent = true; ${code}`, `return ${says}`);
        await shows(page, 'b');
        await answer(page, 0, true); // too late: this visit is over
        await settled(page);
        expect([await opened(page), await views(page), await path(page)]).toEqual([1, ['b'], '/app/b']);
      });
    }
  }

  for (const says of ['true', 'false']) {
    test(`a leave guard navigates by itself to a page that is still loading, moves the view, and answers ${says}: that page comes`, async ({ page }) => {
      await leaving(page, `if (t.sent) return true; t.sent = true; t.load = t.wait; navigation.navigate('/app/loaded').finished.catch(() => {}); move()`, `return ${says}`);
      // A router may start it at once, and again after the move, or only later. The first one open is the guard's, without a signal.
      const running = () => page.evaluate(() => { const { open } = (window as any).t; return open.at(-1).signal?.aborted === false ? open.length - 1 : 0; });
      await poll(running).toBeGreaterThan(0);
      const last = await running();
      await answer(page, last, 'data');
      await shows(page, 'loaded');
      await answerOthers(page, last, true); // too late: these visits are over
      await settled(page);
      expect([await views(page), await path(page)]).toEqual([['loaded'], '/app/loaded']);
    });
  }

  for (const under of [true, false]) {
    test(`a leave guard says no to a step of its own, moves the view, and then says yes: the page stays${under ? '' : ', with no visit under way'}`, async ({ page }) => {
      await open(page, '/app/leave');
      await shows(page, 'leave');
      if (under) {
        await set(page, 'answer', 't.wait');
        await start(page, '/app/asked');
        await waiting(page, 1);
      }
      await page.evaluate(() => { document.querySelector('route-view h1')!.insertAdjacentHTML('beforeend', '<b id="typed"></b>'); });
      await set(page, 'leave', `() => {
        if (t.sent) return false;
        t.sent = true;
        navigation.navigate('/app/b').committed.catch(() => {});
        document.body.append(document.querySelector('route-view'));
        return true;
      }`);
      await start(page, '/app/a');
      await settled(page);
      expect([await opened(page), await views(page), await page.locator('#typed').count()]).toEqual([under ? 1 : 0, ['leave'], 1]);
    });
  }

  for (const says of ['true', 'false']) {
    test(`a leave guard is asked within its own question, starts a download there and moves the view; the outer answer ${says} counts`, async ({ page }) => {
      await leaving(page, `if (t.sent) { file(); move(); return true; }
        t.sent = true;
        navigation.navigate('/app/b').committed.catch(() => {});
        t.before = t.open.length`, `return ${says}`);
      expect(await read(page, 'before')).toBe(1); // nothing is loaded before the outer answer
      const again = says === 'true';
      expect([await opened(page), await views(page), await path(page)]).toEqual([again ? 2 : 1, ['leave'], '/app/asked']);
      await page.evaluate(() => { for (const one of (window as any).t.open) one.resolve(true); });
      await settled(page);
      await shows(page, again ? 'asked' : 'leave');
    });
  }

  test('a no at the third step within one question counts for the first: the page with unsaved text stays', async ({ page }) => {
    await leaving(page, `t.level = (t.level ?? 0) + 1;
      if (t.level === 1) { navigation.navigate('/app/b').committed.catch(() => {}); move(); return true; }
      if (t.level === 2) { navigation.navigate('/app/part').committed.catch(() => {}); return true; }
      file()`, 'return false');
    expect(await read(page, 'level')).toBe(3);
    await answer(page, 0, true); // too late: this visit is over
    await settled(page);
    expect([await opened(page), await views(page), await path(page)]).toEqual([1, ['leave'], '/app/asked']);
  });

  test('a leave guard navigates by itself to a page that is still loading, and says no: that page starts again after a later download', async ({ page }) => {
    await leaving(page, `if (t.sent) return true; t.sent = true; t.load = t.wait; navigation.navigate('/app/loaded').finished.catch(() => {})`, 'return false');
    expect(await opened(page)).toBe(2);
    await pressLink(page, { href: '/app/file', download: 'x.txt' });
    await waiting(page, 3);
    await answer(page, 2, 'data');
    await shows(page, 'loaded');
  });

  for (const says of ['true', 'false']) {
    test(`a leave guard moves the view, navigates by itself to a page with a loader, and answers ${says}: the loader runs once`, async ({ page }) => {
      await leaving(page, `if (t.sent) return true; t.sent = true; t.load = t.wait; file(); move(); navigation.navigate('/app/loaded').finished.catch(() => {})`, `return ${says}`);
      expect([await opened(page), await page.evaluate(() => (window as any).t.loads.length)]).toEqual([2, 1]);
      await answer(page, 1, 'data');
      await shows(page, 'loaded');
    });
  }

  test('a leave guard moves the view when it is asked again within its question, and says yes to both: the loader of the new page runs once', async ({ page }) => {
    await leaving(page, `if (t.sent) { move(); return true; } t.sent = true; t.load = t.wait; navigation.navigate('/app/loaded').finished.catch(() => {})`, 'return true');
    expect([await opened(page), await page.evaluate(() => (window as any).t.loads.length)]).toEqual([2, 1]);
    await answer(page, 1, 'data');
    await shows(page, 'loaded');
  });

  test('a leave guard moves the view, goes to another site and says yes: nothing is loaded while that step goes on', async ({ page }) => {
    const held: Route[] = [];
    await page.route('https://other.example/slow', (route) => { held.push(route); });
    await open(page, '/app/leave');
    await shows(page, 'leave');
    await set(page, 'answer', 't.wait');
    await start(page, '/app/asked');
    await waiting(page, 1);
    await set(page, 'leave', `() => {
      document.body.append(document.querySelector('route-view'));
      location.href = 'https://other.example/slow';
      return true;
    }`);
    // The spec cannot ask the page while it is being left: the page tells it.
    const seen = page.waitForEvent('console', (message) => message.text().startsWith('seen'));
    await page.evaluate(() => {
      setTimeout(async () => {
        const { t, navigation } = window as any;
        const { committed, finished } = navigation.navigate('/app/a');
        committed.catch(() => {}); finished.catch(() => {});
        for (let turn = 0; turn < 8; turn += 1) await new Promise((next) => { setTimeout(next); });
        console.info('seen', t.open.length, t.views()[0]);
      });
    });
    expect((await seen).text()).toBe('seen 1 leave');
    await poll(() => held.length).toBe(1);
    await held[0].fulfill({ status: 204 }).catch(() => {});
  });

  test('a page that is moved by its leave guard while it is drawn, and stays after a no, is drawn anew', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      let once = true;
      customElements.define('goes-on', class extends HTMLElement { // it navigates as its page goes, before the new one stands
        disconnectedCallback() { if (once) { once = false; (window as any).navigation.navigate('/app/a').committed.catch(() => {}); } }
      });
    });
    await add(page, '<template route="/app/x"><h1>x</h1><goes-on></goes-on></template><template route="/app/y" route:guard-leave="leave"><h1>y</h1></template>');
    await go(page, '/app/x');
    await page.evaluate(() => { (window as any).t.events.length = 0; });
    await set(page, 'leave', '() => { document.body.append(document.querySelector("route-view")); return false; }');
    await start(page, '/app/y');
    await shows(page, 'y');
    await settled(page);
    expect([await views(page), await path(page)]).toEqual([['y'], '/app/y']);
    expect(await changes(page)).toEqual(['y']);
  });

  test('the same page is drawn anew when the leave guard also starts a step that is cancelled before its no', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      let once = true;
      customElements.define('goes-on', class extends HTMLElement {
        disconnectedCallback() { if (once) { once = false; (window as any).navigation.navigate('/app/a').committed.catch(() => {}); } }
      });
    });
    await add(page, '<template route="/app/x"><h1>x</h1><goes-on></goes-on></template><template route="/app/y" route:guard-leave="leave"><h1>y</h1></template>');
    await go(page, '/app/x');
    await page.evaluate(() => { (window as any).t.events.length = 0; });
    await set(page, 'leave', `() => {
      if (t.done) return true;
      t.done = true;
      document.body.append(document.querySelector('route-view'));
      navigation.addEventListener('navigate', (event) => event.preventDefault(), { once: true });
      const step = navigation.navigate('/app/b');
      step.committed.catch(() => {});
      step.finished.catch(() => {});
      return false;
    }`);
    await start(page, '/app/y');
    await shows(page, 'y');
    await settled(page);
    expect([await views(page), await path(page)]).toEqual([['y'], '/app/y']);
    expect(await changes(page)).toEqual(['y']);
  });

  for (const [says, failed] of [['true', false], ['false', false], ['true', true], ['false', true]] as const) {
    test(`a leave guard takes the view out, writes another address and puts it back, and answers ${says}: ${says === 'true' ? 'the page of that address comes' : 'the page stays'}${failed ? ', also after a visit that has failed' : ''}`, async ({ page }) => {
      await open(page, '/app/leave');
      await shows(page, 'leave');
      if (failed) {
        await set(page, 'answer', '() => { throw new Error("broken"); }');
        expect(await go(page, '/app/asked')).toContain('broken');
      }
      await set(page, 'leave', `() => { const view = document.querySelector('route-view'); view.remove(); history.pushState(null, '', '/app/b'); document.body.append(view); return ${says}; }`);
      await start(page, '/app/a');
      await settled(page);
      expect([await views(page), await path(page)]).toEqual([[says === 'true' ? 'b' : 'leave'], '/app/b']);
    });
  }

  /**
   * /app/y, with a leave guard, is being drawn over /app/x: a component of the old page navigates as it goes, and runs
   * `after` once that call has returned. The guard of /app/y moves the view, runs `within`, and says no.
   */
  const refusedWhileDrawn = async (page: Page, within: string, after: string, { guarded = '', options = {} } = {}) => {
    await open(page);
    await page.evaluate((code) => {
      let once = true;
      (window as any).after = (0, eval)(`(() => { ${code} })`);
      customElements.define('goes-on', class extends HTMLElement {
        disconnectedCallback() {
          if (!once) return;
          once = false;
          (window as any).navigation.navigate('/app/a').committed.catch(() => {});
          (window as any).after();
        }
      });
    }, after);
    await add(page, `<template route="/app/x"><h1>x</h1><goes-on></goes-on></template><template route="/app/y" route:guard-leave="leave"${guarded}><h1>y</h1></template>`);
    await go(page, '/app/x');
    await page.evaluate(() => { (window as any).t.events.length = 0; });
    await set(page, 'leave', `() => {
      if (t.done) return true;
      t.done = true;
      const view = document.querySelector('route-view');
      ${within};
      return false;
    }`);
    await start(page, '/app/y', options);
  };
  const moved = 'document.body.append(view)';
  const cancelled = "navigation.addEventListener('navigate', (event) => event.preventDefault(), { once: true }); navigation.navigate('/app/b').committed.catch(() => {})";
  const downloaded = "document.body.appendChild(Object.assign(document.createElement('a'), { href: '/app/file', download: 'x.txt' })).click()";

  for (const [what, step] of [['a step that a listener cancels', cancelled], ['a download', downloaded]]) {
    test(`a page whose drawing a no has interrupted is drawn to the end, also after another address was written: ${what}`, async ({ page }) => {
      const told = 't.told = []; document.addEventListener(\'route-change\', ({ detail }) => t.told.push([detail.to.url.pathname, detail.to.path, detail.matched.url.pathname, view.route.path, view.route.state]))';
      await refusedWhileDrawn(page, `${told}; view.remove(); history.pushState(null, '', '/app/b'); ${moved}; ${step}`, '', { options: { state: { cart: 1 } } });
      await shows(page, 'y');
      await settled(page);
      expect([await views(page), await path(page)]).toEqual([['y'], '/app/b']);
      expect(await changes(page)).toEqual(['y']);
      // The event and the route speak of the page that is drawn, not of the address shown, and its state comes with it.
      expect(await read(page, 'told')).toEqual([['/app/y', '/app/y', '/app/y', '/app/y', { cart: 1 }]]);
      expect(await state(page)).toEqual({ cart: 1 });
    });

    test(`a page that a no has kept is still drawn when ${what} follows before it is`, async ({ page }) => {
      await refusedWhileDrawn(page, moved, step);
      await shows(page, 'y');
      await settled(page);
      expect([await views(page), await path(page)]).toEqual([['y'], '/app/y']);
      expect(await changes(page)).toEqual(['y']);
    });
  }

  test('a page that a no has kept, moved once it is drawn and told, gives way to the page of the present address', async ({ page }) => {
    const moves = "view.addEventListener('route-change', () => document.body.append(view), { once: true })";
    await refusedWhileDrawn(page, `${moves}; view.remove(); history.pushState(null, '', '/app/b'); ${moved}; ${downloaded}`, '');
    await shows(page, 'b');
    await settled(page);
    expect([await views(page), await path(page)]).toEqual([['b'], '/app/b']);
    expect(await changes(page)).toEqual(['y', 'b']);
  });

  for (const [says, comes] of [['yes', true], ['no', false]] as const) {
    test(`a page whose drawing a no has interrupted waits for its own guard again, which answers ${says}`, async ({ page }) => {
      await refusedWhileDrawn(page, `t.answer = t.wait; ${moved}`, '', { guarded: ' route:guard="asked"' });
      await poll(() => opened(page)).toBeGreaterThan(0);
      await settled(page);
      expect([(await views(page)).includes('y'), (await changes(page)).includes('y')]).toEqual([false, false]);
      await answerOthers(page, -1, comes);
      await settled(page);
      await poll(async () => (await views(page)).includes('y')).toBe(comes);
      expect((await changes(page)).includes('y')).toBe(comes);
    });
  }

  for (const [when, waits] of [['taken out by the guard that says no', false], ['taken out while that page waits for its own guard', true]] as const) {
    test(`a view that stays out forgets the page that a no has kept, and draws the present address once it is back: ${when}`, async ({ page }) => {
      await refusedWhileDrawn(page, `t.view = view; ${waits ? `t.answer = t.wait; ${moved}` : 'view.remove()'}`, '', waits ? { guarded: ' route:guard="asked"' } : {});
      if (waits) {
        await poll(() => opened(page)).toBeGreaterThan(0);
        await page.evaluate(() => { (window as any).t.view.remove(); });
      }
      await shows(page);
      await settled(page);
      await page.evaluate(() => { history.pushState(null, '', '/app/b'); document.body.append((window as any).t.view); });
      await shows(page, 'b');
      await answerOthers(page, -1, true); // an answer that comes late changes nothing
      await settled(page);
      expect([await views(page), await path(page)]).toEqual([['b'], '/app/b']);
      expect(await changes(page)).toEqual(['b']);
    });
  }

  /**
   * /app/leave is shown, and a visit to /app/asked has failed. The leave guard then takes the view out, writes `address`,
   * puts it back, starts a step that a listener cancels, runs `more`, and answers `says`.
   */
  const afterFailure = async (page: Page, address: string, more: string, says: boolean) => {
    await open(page, '/app/leave');
    await shows(page, 'leave');
    await page.evaluate(() => { document.querySelector('route-view h1')!.insertAdjacentHTML('beforeend', '<b id="typed"></b>'); });
    await set(page, 'answer', '() => { throw new Error("broken"); }');
    expect(await go(page, '/app/asked')).toContain('broken');
    await set(page, 'answer', 't.wait');
    await page.evaluate(() => { (window as any).t.events.length = 0; });
    await set(page, 'leave', `() => {
      if (t.done) return true;
      t.done = true;
      const view = document.querySelector('route-view');
      view.remove();
      history.pushState(null, '', '${address}');
      document.body.append(view);
      navigation.addEventListener('navigate', (event) => event.preventDefault(), { once: true });
      navigation.navigate('/app/part').committed.catch(() => {});
      ${more};
      t.inside = [t.views(), t.events.length, t.open.length];
      return ${says};
    }`);
    await start(page, '/app/a');
  };
  const download = "document.body.appendChild(Object.assign(document.createElement('a'), { href: '/app/file', download: 'x.txt' })).click()";
  const otherProgram = "document.body.appendChild(Object.assign(document.createElement('a'), { href: 'mailto:someone@example.invalid' })).click()";

  for (const [then, more] of [['', ''], [', and then a download', download], [', and then an address for another program', otherProgram]] as const) {
    test(`a leave guard takes the view out after a visit that has failed, writes another address, puts it back and starts a step that is cancelled${then}: the page of that address is drawn once`, async ({ page }) => {
      await afterFailure(page, '/app/b', more, true);
      await shows(page, 'b');
      await settled(page);
      expect([await views(page), await path(page)]).toEqual([['b'], '/app/b']);
      expect(await changes(page)).toEqual(['b']);
    });
  }

  test('the same, when the address that is written differs only in its query: the page is drawn once, with that query', async ({ page }) => {
    await afterFailure(page, '/app/leave?x=2', download, true);
    const query = () => page.evaluate(() => (document.querySelector('route-view') as any).route?.query.get('x') ?? null);
    await poll(query).toBe('2');
    await settled(page);
    expect([await views(page), await path(page), await query()]).toEqual([['leave'], '/app/leave?x=2', '2']);
    expect(await changes(page)).toEqual(['leave']);
  });

  test('the same, when the address that is written has a guard: nothing of its page is shown before the guard answers, and a no leads back', async ({ page }) => {
    await afterFailure(page, '/app/asked?again', download, true);
    await poll(() => opened(page)).toBeGreaterThan(0);
    await settled(page);
    expect(await views(page)).not.toContain('asked');
    await answerOthers(page, -1, false);
    await poll(() => path(page)).toBe('/app/leave');
    await shows(page, 'leave');
    await settled(page);
    expect([await views(page), await path(page)]).toEqual([['leave'], '/app/leave']);
  });

  test('the same, when the leave guard says no: nothing is drawn before its answer, and the page stays', async ({ page }) => {
    await afterFailure(page, '/app/b', download, false);
    await settled(page);
    expect(await read(page, 'inside')).toEqual([['leave'], 0, 0]);
    expect([await views(page), await path(page), await page.locator('#typed').count()]).toEqual([['leave'], '/app/b', 1]);
    expect(await changes(page)).toEqual([]);
  });

  test('a leave guard moves the view after a visit that has failed, and a later listener cancels its step: the visit does not start again', async ({ page }) => {
    await open(page, '/app/leave');
    await shows(page, 'leave');
    await page.evaluate(() => { document.querySelector('route-view h1')!.insertAdjacentHTML('beforeend', '<b id="typed"></b>'); });
    await set(page, 'answer', '() => { t.tries = (t.tries ?? 0) + 1; throw new Error("broken"); }');
    expect(await go(page, '/app/asked')).toContain('broken');
    await set(page, 'leave', `() => {
      document.body.append(document.querySelector('route-view'));
      navigation.addEventListener('navigate', (event) => event.preventDefault(), { once: true });
      navigation.navigate('/app/b').committed.catch(() => {});
      return true;
    }`);
    await start(page, '/app/a');
    await settled(page);
    expect([await views(page), await path(page), await page.locator('#typed').count(), await read(page, 'tries')]).toEqual([['leave'], '/app/asked', 1, 1]);
  });

  test('a leave guard takes the view out after a visit that has failed, writes the address of the page shown and puts it back: the page stays', async ({ page }) => {
    await open(page, '/app/leave');
    await shows(page, 'leave');
    await page.evaluate(() => { document.querySelector('route-view h1')!.insertAdjacentHTML('beforeend', '<b id="typed"></b>'); });
    await set(page, 'answer', '() => { throw new Error("broken"); }');
    expect(await go(page, '/app/asked')).toContain('broken');
    await set(page, 'leave', `() => { const view = document.querySelector('route-view'); view.remove(); history.pushState(null, '', '/app/leave'); document.body.append(view); return true; }`);
    await start(page, '/app/a');
    await settled(page);
    expect([await views(page), await path(page), await page.locator('#typed').count()]).toEqual([['leave'], '/app/leave', 1]);
  });

  /**
   * Every order of at most two of: navigate, move the view, a step that comes to nothing; then yes or no. A step to
   * another page asks the guard again, up to three deep. What must come out is worked out here from the rules alone.
   */
  type Plan = { does: ('go' | 'move' | 'nothing')[]; yes: boolean; next?: Plan };
  const plans = (depth: number): Plan[] => {
    const one = ['go', 'move', 'nothing'] as const;
    const orders: Plan['does'][] = [[], ...one.map((a) => [a]), ...one.flatMap((a) => one.filter((b) => b !== a).map((b) => [a, b]))];
    return orders.flatMap((does) => [true, false].flatMap((yes): Plan[] => {
      if (!does.includes('go')) return [{ does, yes }];
      return depth === 1 ? [] : plans(depth - 1).map((next) => ({ does, yes, next }));
    }));
  };
  for (const under of [true, false]) {
    for (const first of [...new Set(plans(3).map((plan) => `${plan.does.join(', ') || 'only answer'}: ${plan.yes ? 'yes' : 'no'}`))]) {
      test(`after a no the page stays, in every order up to three steps deep${under ? ', with a visit under way' : ''}: ${first}`, async ({ page }) => {
        await open(page, '/app/leave', { first: cancelling });
        await shows(page, 'leave');
        await set(page, 'answer', 't.wait');
        const chosen = plans(3).filter((plan) => `${plan.does.join(', ') || 'only answer'}: ${plan.yes ? 'yes' : 'no'}` === first);
        expect(chosen.length).toBeGreaterThan(0);
        const wrong = await page.evaluate(async ([all, busy]) => {
          const { t, navigation } = window as any;
          const pages = ['a', 'b', 'part'];
          const { port1, port2 } = new MessageChannel(); // many turns: a timer would wait longer each time
          const rest = async () => { for (let turn = 0; turn < 6; turn += 1) await new Promise((next) => { port1.onmessage = next; port2.postMessage(0); }); };
          const to = (name: string) => { const { committed, finished } = navigation.navigate(`/app/${name}`); committed.catch(() => {}); finished.catch(() => {}); };
          const faults: string[] = [];
          for (const plan of all) {
            t.leave = () => true;
            to('b');
            await rest();
            to('leave');
            await rest();
            document.querySelector('route-view h1')!.insertAdjacentHTML('beforeend', '<b id="typed"></b>');
            if (busy) { to('asked'); await rest(); }
            const [opened, asks] = [t.open.length, { was: 0, due: 0 }];

            // What the rules say: the visit that counts, and whether a no has ended it.
            let visit = busy ? { page: 'asked', over: false } : null;
            const steps: { ended: boolean }[] = [];
            const expected = (now: any, depth: number) => {
              steps.forEach((step) => { step.ended = true; });
              const step = { ended: false };
              steps.push(step);
              const under = visit;
              asks.due += 1;
              for (const what of now.does) {
                if (what === 'nothing') steps.forEach((one) => { one.ended = true; });
                if (what === 'go') { if (visit?.page === 'leave' || !visit || visit.page === 'asked') expected(now.next, depth + 1); }
              }
              if (!now.yes) { if (under) under.over = true; } else if (!step.ended) visit = { page: pages[depth], over: false };
            };
            expected(plan, 0);
            const end = visit as null | { page: string; over: boolean };

            const levels: any[] = [];
            for (let at = plan as any; at; at = at.next) levels.push(at);
            let level = 0;
            t.leave = () => {
              asks.was += 1;
              const depth = level;
              level += 1;
              for (const what of levels[depth].does) {
                if (what === 'move') document.body.append(document.querySelector('route-view')!);
                if (what === 'go') to(pages[depth + 1]);
                if (what === 'nothing') { (window as any).cancel = 'earlier'; to('none'); (window as any).cancel = null; }
              }
              return levels[depth].yes;
            };
            to('a');
            await rest();
            const again = end?.page === 'asked' && !end.over ? 1 : 0; // the ended visit starts again, once
            const restarted = t.open.length - opened;
            t.open.forEach((one: any) => { if (!one.ended) one.resolve(true); }); // also the ones that are over
            await rest();
            const shown = !end || end.over ? 'leave' : end.page;
            const typed = document.querySelectorAll('#typed').length;
            const got = [t.views()[0], location.pathname, typed, restarted, asks.was];
            const right = [shown, `/app/${end?.page ?? 'leave'}`, shown === 'leave' ? 1 : 0, again, asks.due];
            if (JSON.stringify(got) !== JSON.stringify(right)) faults.push(`${JSON.stringify(plan)}: ${JSON.stringify(got)}, not ${JSON.stringify(right)}`);
          }
          return faults;
        }, [chosen, under] as const);
        expect(wrong.slice(0, 5)).toEqual([]);
      });
    }
  }

  test('a leave guard starts a download and says no during a step back: the page stays at its place', async ({ page }) => {
    await open(page, '/app/asked');
    await go(page, '/app/leave');
    await shows(page, 'leave');
    await page.evaluate(() => {
      const tall = document.createElement('div');
      tall.style.height = '9000px';
      document.body.append(tall);
    });
    await scroll(page, 400);
    await set(page, 'answer', 't.wait');
    await startStep(page, -1);
    await waiting(page, 1);
    await page.evaluate(() => scrollTo({ top: 100, behavior: 'instant' })); // as a browser may do for the step back
    await set(page, 'leave', `() => {
      const a = Object.assign(document.createElement('a'), { href: '/app/file', download: 'x.txt' });
      document.body.append(a); a.click(); a.remove();
      return false;
    }`);
    await start(page, '/app/a');
    await settled(page);
    expect([await views(page), await place(page)]).toEqual([['leave'], 400]);
  });

  test('starts the visit under way again when the leave guard moves it and says yes, and the step is then cancelled', async ({ page }) => {
    await open(page, '/app/leave');
    await shows(page, 'leave');
    await set(page, 'answer', 't.wait');
    await start(page, '/app/asked');
    await waiting(page, 1);
    await set(page, 'leave', '() => { document.body.append(document.querySelector("route-view")); return true; }');
    await page.evaluate(() => { (window as any).navigation.addEventListener('navigate', (event: Event) => event.preventDefault(), { once: true }); });
    await start(page, '/app/a');
    await waiting(page, 2);
    await answer(page, 1, true);
    await shows(page, 'asked');
  });

  for (const what of ['a download', 'a cancelled step'] as const) {
    test(`a first load that its guard has refused does not start again: ${what}`, async ({ page }) => {
      await open(page, '/app/asked', { first: () => { (window as any).prepare = (t: any) => { t.answer = t.wait; }; } });
      await waiting(page, 1);
      await answer(page, 0, false);
      await settled(page);
      if (what === 'a download') await pressLink(page, { href: '/app/file', download: 'x.txt' });
      else {
        await page.evaluate(() => { (window as any).navigation.addEventListener('navigate', (event: Event) => event.preventDefault(), { once: true }); });
        await start(page, '/app/b');
      }
      await settled(page);
      expect([await page.evaluate(() => (window as any).t.open.length), await views(page)]).toEqual([1, ['']]);
    });
  }

  test('is no navigation when it is put back: the person stays in place, and an address without a route gives an empty view', async ({ page }) => {
    await open(page, '/app/part#part');
    await shows(page, 'part');
    await scroll(page, 200);
    const move = () => page.evaluate(() => { const { t } = window as any; t.events.length = 0; document.body.append(document.querySelector('route-view')!); });
    await move();
    await poll(async () => (await read(page, 'events')).length).toBe(1);
    await settled(page);
    expect(await place(page)).toBe(200);
    await page.evaluate(() => history.replaceState(null, '', '/elsewhere'));
    await move();
    await settled(page);
    expect([await views(page), await page.evaluate(() => (document.querySelector('route-view') as any).route)]).toEqual([[''], null]);
    await page.evaluate(() => { // drawn before, cleared, and put back at another address
      const view = document.querySelector('route-view')!;
      view.remove();
      history.replaceState(null, '', '/app/part#part');
      document.body.append(view);
    });
    await shows(page, 'part');
    await settled(page);
    expect(await place(page)).toBeLessThan(300); // the part is further down
  });

  test('goes on to the top of the new page when it is moved during a visit', async ({ page }) => {
    await open(page, '/app/b');
    await scroll(page, 900);
    await set(page, 'answer', 't.wait');
    await start(page, '/app/asked');
    await waiting(page, 1);
    const moves = Math.min(2, inARow); // moved twice, where a visit may be started again twice
    for (let move = 1; move <= moves; move += 1) {
      await page.evaluate(() => { document.body.append(document.querySelector('route-view')!); });
      await waiting(page, 1 + move);
    }
    expect([await views(page), await place(page)]).toEqual([['b'], 900]);
    await answer(page, moves, true);
    await shows(page, 'asked');
    await settled(page);
    expect(await place(page)).toBe(0);
    await scroll(page, 600);
    await page.evaluate(() => { document.body.append(document.querySelector('route-view')!); }); // this time none is under way
    await waiting(page, moves + 2);
    await answer(page, moves + 1, true);
    await poll(async () => (await read(page, 'events')).length).toBe(3);
    await settled(page);
    expect(await place(page)).toBe(600);
  });

  test('goes on to the old place when it is moved during a step back', async ({ page }) => {
    await open(page); // so that the entry before in this tab has another address
    await open(page, '/app/asked');
    await scroll(page, 600);
    await go(page, '/app/b');
    await set(page, 'answer', 't.wait');
    await startStep(page, -1);
    await waiting(page, 1);
    await page.evaluate(() => { document.body.append(document.querySelector('route-view')!); });
    await waiting(page, 2);
    await answer(page, 1, true);
    await shows(page, 'asked');
    await poll(() => place(page)).toBe(600);
  });

  test('stays in place when it is taken out during a visit and put back at another address', async ({ page }) => {
    await open(page, '/app/b');
    await scroll(page, 900);
    await set(page, 'answer', 't.wait');
    await start(page, '/app/asked');
    await waiting(page, 1);
    await page.evaluate(() => {
      const view = document.querySelector('route-view')!;
      document.body.style.minHeight = '6000px'; // so the place is there without the view too
      view.remove();
      history.replaceState(null, '', '/app/a');
      document.body.append(view);
    });
    await shows(page, 'a');
    await settled(page);
    expect(await place(page)).toBe(900);
  });

  test('stays in place when it is taken out during a visit and put back later', async ({ page }) => {
    await open(page, '/app/b');
    await set(page, 'answer', 't.wait');
    await start(page, '/app/asked');
    await waiting(page, 1);
    await page.evaluate(() => {
      const view = (window as any).view = document.querySelector('route-view')!;
      document.body.style.minHeight = '6000px';
      view.remove();
    });
    await scroll(page, 900);
    await page.evaluate(() => { document.body.append((window as any).view); });
    await waiting(page, 2);
    await answer(page, 1, true);
    await shows(page, 'asked');
    await settled(page);
    expect(await place(page)).toBe(900);
  });

  // The guard hears of the kind of step that led to the page. A visit that goes on after a move keeps its kind.
  for (const { what, failed, entry, kind } of [
    { what: 'a visit under way, at its own entry, goes on as what it was', failed: false, entry: false, kind: 'replace' },
    { what: 'a visit under way, at another entry with the same address, is a new one', failed: false, entry: true, kind: 'push' },
    { what: 'a visit that failed is a new one', failed: true, entry: false, kind: 'push' },
    { what: 'a visit that failed, at another entry with the same address, is a new one', failed: true, entry: true, kind: 'push' },
  ]) {
    test(`put back later: ${what}`, async ({ page }) => {
      await open(page, '/app/b');
      await shows(page, 'b');
      await page.evaluate((fails) => {
        const { t } = window as any;
        t.kinds = [];
        t.answer = (to: any) => { t.kinds.push(to.navigationType); if (fails && t.kinds.length === 1) throw new Error('no answer'); return t.wait(); };
      }, failed);
      await run(page, 'go', failed, '/app/asked', { history: 'replace' });
      await poll(() => read(page, 'kinds')).toEqual(['replace']);
      await page.evaluate(() => { const view = (window as any).view = document.querySelector('route-view')!; view.remove(); });
      await settled(page);
      if (entry) await page.evaluate(() => { history.pushState(null, '', location.href); });
      await page.evaluate(() => { document.body.append((window as any).view); });
      await poll(() => read(page, 'kinds')).toEqual(['replace', kind]);
      await answer(page, failed ? 0 : 1, true);
      await shows(page, 'asked');
    });
  }

  test('a failed Back after the view was moved leaves the old page in its place', async ({ page }) => {
    await open(page, '/app/asked');
    await shows(page, 'asked');
    await go(page, '/app/b');
    await page.evaluate(() => {
      const tall = document.createElement('div');
      tall.style.height = '9000px';
      document.body.append(tall);
    });
    await scroll(page, 400);
    await set(page, 'answer', 't.wait');
    await startStep(page, -1);
    await waiting(page, 1);
    await page.evaluate(() => { document.body.append(document.querySelector('route-view')!); });
    await waiting(page, 2);
    await scroll(page, 1200);
    await page.evaluate(() => { (window as any).t.open[1].reject(new Error('no')); });
    await poll(() => place(page)).toBe(400);
    await shows(page, 'b');
  });

  test('leaves the place to the browser on a first load without a part', async ({ page }) => {
    await open(page, '/app/full', { first: () => { (window as any).prepare = (t: any) => { t.load = t.wait; document.body.style.minHeight = '6000px'; }; } });
    await waiting(page, 1);
    await scroll(page, 300);
    await answer(page, 0, 'data');
    await shows(page, 'full');
    await settled(page);
    expect(await place(page)).toBe(300);
  });

  test('goes on with its first load when it is moved before it has drawn: to the part that the address names', async ({ page }) => {
    await open(page, '/app/full#part', { first: () => { (window as any).prepare = (t: any) => { t.load = t.wait; }; } });
    await waiting(page, 1);
    await page.waitForFunction(() => document.readyState === 'complete'); // until then the browser may go there by itself
    await page.evaluate(() => { document.body.append(document.querySelector('route-view')!); });
    await waiting(page, 2);
    await answer(page, 1, 'data');
    await shows(page, 'full');
    await settled(page);
    expect(await place(page)).toBeGreaterThan(300);
    expect((await read(page, 'events')).length).toBe(1);
  });

  test('ends the navigation when the leave guard takes it out', async ({ page }) => {
    await open(page, '/app/leave');
    await shows(page, 'leave');
    await set(page, 'leave', '() => { document.querySelector("route-view").remove(); return true; }');
    expect(await go(page, '/app/asked')).toBe('done');
    expect(await read(page, 'asked')).toEqual([]);
  });

  test('sends nobody on when the leave guard takes it out and answers with an address', async ({ page }) => {
    await open(page, '/app/leave');
    await shows(page, 'leave');
    await page.evaluate(() => { const { t, navigation } = window as any; t.steps = 0; navigation.addEventListener('navigate', () => { t.steps += 1; }); });
    await set(page, 'leave', '() => { document.querySelector("route-view").remove(); return "/app/b"; }');
    await go(page, '/app/a');
    await settled(page);
    expect([await path(page), await read(page, 'steps')]).toEqual(['/app/leave', 1]);
  });

  for (const [how, answers] of [['', 'true'], [', with redirects in between', '(t.asked.length % 2 ? true : "/app/asked?n=" + t.asked.length)']]) {
    test(`keeps the count of its visit when the guard moves it each time${how}: it stops at the limit, and the page before is shown`, async ({ page }) => {
      const far = 3 * inARow; // far above the limit a test ends by itself
      await open(page);
      await shows(page, 'a');
      // It moves at every ask, or at every other one. Far above the limit it ends by itself.
      await set(page, 'answer', `() => { const answer = ${answers}; if (answer === true && t.asked.length < ${far}) document.body.append(document.querySelector("route-view")); return answer; }`);
      await start(page, '/app/asked');
      await poll(() => errors.get(page)!.length).toBe(1);
      await poll(() => path(page)).toBe('/app/a');
      await shows(page, 'a');
      await settled(page);
      expect((await read(page, 'asked')).length).toBe(inARow + 1);
      expect(errors.get(page)!.join()).toContain('/app/asked');
    });
  }

  /** The guard takes the view out and puts it back in the same turn of the browser, up to so many times. Then it lets the person in. */
  const putBack = (times: number) => `async () => {
    if (t.asked.length > ${times}) return true;
    const view = document.querySelector("route-view");
    view.remove();
    await null;
    document.body.append(view);
    return true;
  }`;

  test('keeps the count of its visit when the guard takes it out and puts it back each time: it stops at the limit, and the page before is shown', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await set(page, 'answer', putBack(5 * inARow));
    await start(page, '/app/asked');
    await poll(() => errors.get(page)!.length).toBe(1);
    await poll(() => path(page)).toBe('/app/a');
    await shows(page, 'a');
    await settled(page);
    expect((await read(page, 'asked')).length).toBe(inARow + 1);
    expect(errors.get(page)!.join()).toContain('/app/asked');
  });

  // Each of these is a new visit to the same address, and the count goes on. Far above the limit it ends by itself.
  for (const [what, answer] of [
    ['when its guard throws each time', `() => {
      if (t.asked.length < 5 * LIMIT) setTimeout(() => { document.body.append(document.querySelector("route-view")); });
      throw new Error("no answer");
    }`],
    ['at a new entry with the same address each time', `async () => {
      if (t.asked.length >= 5 * LIMIT) return true;
      const view = document.querySelector("route-view");
      view.remove();
      await null;
      history.pushState(null, "", location.href);
      document.body.append(view);
      return true;
    }`],
  ]) {
    test(`put back ${what}: it stops at the limit`, async ({ page }) => {
      await open(page);
      await shows(page, 'a');
      await set(page, 'answer', answer.replace('LIMIT', String(inARow)));
      await start(page, '/app/asked');
      const refusals = () => errors.get(page)!.filter((text) => text.includes('/app/asked'));
      await poll(() => refusals().length).toBe(1);
      await settled(page);
      expect((await read(page, 'asked')).length).toBe(inARow + 1);
      expect(refusals().length).toBe(1);
    });
  }

  test('draws its page when it is put back as often as the limit allows, and counts anew after that', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await set(page, 'answer', putBack(inARow));
    await start(page, '/app/asked');
    await shows(page, 'asked');
    await page.evaluate(() => { const { t } = window as any; t.asked.length = 0; t.events.length = 0; document.body.append(document.querySelector('route-view')!); });
    await poll(async () => (await read(page, 'events')).length).toBe(1);
    expect([await views(page), (await read(page, 'asked')).length, errors.get(page)]).toEqual([['asked'], inARow + 1, []]);
  });

  for (const order of [[0, 1], [1, 0]]) test(`starts anew when it is put back, and draws once: the old loader answers ${order[0] ? 'last' : 'first'}`, async ({ page }) => {
    await under(page, 'load', '/app/loaded');
    await page.evaluate(() => {
      const { t, view } = window as any;
      t.events.length = 0;
      view.remove();
      document.body.prepend(view);
    });
    await waiting(page, 2);
    for (const index of order) {
      await answer(page, index, ['old', 'new'][index]);
      await settled(page);
    }
    await shows(page, 'loaded');
    expect((await read(page, 'events')).map(([type]: string[]) => type)).toEqual(['route-change']);
    expect(await page.evaluate(() => (window as any).view.route.data)).toBe('new');
  });
});

test.describe('a component may navigate, or take the view out, while its page is drawn', () => {
  /**
   * A page /app/x with a component that acts as it comes or as it goes, so many times. Then the step that makes it act:
   * to /app/x, or from there to /app/part.
   */
  const acts = async (page: Page, when: 'comes' | 'goes', act: string, times = 1) => {
    await open(page);
    await shows(page, 'a');
    await page.evaluate(([at, code, most]) => {
      const { t } = window as any;
      const run = (0, eval)(`(${code})`);
      let left = most as number;
      const now = (what: string) => { if (what === at && left > 0) { left -= 1; run(); } };
      customElements.define('page-part', class extends HTMLElement {
        connectedCallback() { if (this.isConnected) now('comes'); } // it may be gone again by the time this runs
        disconnectedCallback() { now('goes'); }
      });
      t.view = document.querySelector('route-view');
      t.view.insertAdjacentHTML('beforeend', '<template route="/app/x"><h1>x</h1><page-part></page-part></template>');
      t.view.addEventListener('route-change', ({ detail }: CustomEvent) => { t.changes.push([detail.from?.path, detail.to.path]); });
      t.changes = [];
      document.body.style.minHeight = '6000px'; // so the place is there without the view too
    }, [when, act, times] as const);
    if (when === 'goes') {
      await go(page, '/app/x');
      await shows(page, 'x');
    }
    await scroll(page, 900);
    await set(page, 'changes', '[]');
    await start(page, when === 'comes' ? '/app/x' : '/app/part');
  };
  /** What is on the screen, what the router holds, and the address. */
  const all = (page: Page) => page.evaluate(() => {
    const { view } = (window as any).t;
    return [[...view.querySelectorAll('h1')].map((title) => title.textContent), view.route?.path ?? null, location.pathname];
  });

  for (const when of ['comes', 'goes'] as const) {
    const own = when === 'comes' ? '/app/x' : '/app/part';

    test(`one that navigates as it ${when}: one page is on the screen, and the router holds the same`, async ({ page }) => {
      await acts(page, when, '() => { navigation.navigate("/app/b"); }');
      await shows(page, 'b');
      await settled(page);
      expect(await all(page)).toEqual([['b'], '/app/b', '/app/b']);
      expect(await read(page, 'changes')).toEqual([[own, '/app/b']]);
    });

    test(`one that navigates as it ${when}, to a page whose guard waits: clearPrefetched() starts that visit again`, async ({ page }) => {
      await acts(page, when, '() => { t.answer = t.wait; navigation.navigate("/app/asked"); }');
      await waiting(page, 1);
      await settled(page);
      await clear(page);
      await waiting(page, 2);
      await answer(page, 1, true);
      await shows(page, 'asked');
      await settled(page);
      expect(await all(page)).toEqual([['asked'], '/app/asked', '/app/asked']);
      expect((await read(page, 'asked')).length).toBe(2);
    });

    test(`one that takes the view out as it ${when}: no route-change, and the page does not move; put back later, the view draws`, async ({ page }) => {
      await acts(page, when, '() => { t.view.remove(); }');
      await poll(() => page.evaluate(() => (window as any).t.view.isConnected)).toBe(false);
      await settled(page);
      expect([await path(page), await place(page), await read(page, 'changes')]).toEqual([own, 900, []]);
      await page.evaluate(() => { document.body.append((window as any).t.view); });
      await poll(async () => (await read(page, 'changes')).length).toBe(1);
      await settled(page);
      expect([await all(page), await place(page)]).toEqual([[[own.slice(5)], own, own], 900]);
    });
  }


  for (const [how, end] of [
    ['is refused', '() => { t.open[0].resolve(false); }'],
    ['fails', '() => { t.open[0].reject(new Error("no")); }'],
    ['is stopped', '() => { window.stop(); }'],
  ]) test(`a page overtaken as it is drawn, by a step that ${how}: route-change has come for it`, async ({ page }) => {
    await acts(page, 'comes', '() => { t.answer = t.wait; navigation.navigate("/app/asked").finished.catch(() => {}); }');
    await waiting(page, 1);
    await page.evaluate((code) => { (0, eval)(`(${code})`)(); }, end);
    await settled(page);
    await shows(page, 'x');
    await poll(async () => (await read(page, 'changes')).some(([, to]: string[]) => to === '/app/x')).toBe(true);
  });

  test('one that moves the view each time: it stops at the limit, and no page is current', async ({ page }) => {
    await acts(page, 'comes', '() => { document.body.append(t.view); }', 5 * inARow); // far above the limit it ends by itself
    await poll(() => errors.get(page)!.length).toBe(1);
    await settled(page);
    expect(await all(page)).toEqual([[], null, '/app/x']);
    expect(errors.get(page)!.join()).toContain('/app/x');
  });

  for (const [how, act] of [
    ['once', '() => { document.body.append(t.view); }'],
    ['twice, the second time right after the drawing', '() => { queueMicrotask(() => { document.body.append(t.view); }); document.body.append(t.view); }'],
    ['once, and then calls history.replaceState()', '() => { document.body.append(t.view); history.replaceState(null, "", "/app/x"); }'],
  ]) test(`one that moves the view ${how}: its page is drawn, with one route-change, and starts at the top`, async ({ page }) => {
    await acts(page, 'comes', act);
    await poll(async () => (await read(page, 'changes')).length + errors.get(page)!.length).toBeGreaterThan(0);
    await settled(page);
    if (how.startsWith('twice') && inARow < 2 && errors.get(page)!.length > 0) { // a router may count both moves: then this is the limit
      expect([await all(page), errors.get(page)!.length]).toEqual([[[], null, '/app/x'], 1]);
      expect(errors.get(page)!.join()).toContain('/app/x');
      return;
    }
    expect([await all(page), await place(page), errors.get(page)]).toEqual([[['x'], '/app/x', '/app/x'], 0, []]);
    expect((await read(page, 'changes')).length).toBe(1);
  });

  test('a listener to route-load-start that moves the view each time: it stops at the limit, and the page before is shown', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await page.evaluate((most) => {
      const { t } = window as any;
      const view = document.querySelector('route-view')!;
      t.starts = 0;
      view.addEventListener('route-load-start', () => { t.starts += 1; if (t.starts < most) document.body.append(view); }); // far above the limit it ends by itself
    }, 3 * inARow);
    await start(page, '/app/loaded');
    await poll(() => errors.get(page)!.length).toBe(1);
    await poll(() => path(page)).toBe('/app/a');
    await shows(page, 'a');
    await settled(page);
    expect([await read(page, 'starts'), (await read(page, 'loads')).length]).toEqual([inARow + 1, 0]);
    expect(errors.get(page)!.join()).toContain('/app/loaded');
  });

  for (const [what, more, left] of [
    ['', '', [['b'], '/app/b', '/app/b']],
    [' and calls clearPrefetched()', 't.view.clearPrefetched();', [[], null, '/app/b']],
  ] as const) {
    test(`a listener to route-change that moves the view each time${what}: it stops at the limit, and ${more ? 'no page is current' : 'the page drawn last stays'}`, async ({ page }) => {
      await open(page);
      await shows(page, 'a');
      await page.evaluate(([code, most]) => {
        const { t } = window as any;
        const act = (0, eval)(`(() => { ${code} document.body.append(t.view); })`);
        t.view = document.querySelector('route-view');
        t.told = 0;
        t.view.addEventListener('route-change', () => { t.told += 1; if (t.told < (most as number)) act(); }); // far above the limit it ends by itself
      }, [more, 3 * inARow] as const);
      await start(page, '/app/b');
      await poll(() => errors.get(page)!.length).toBe(1);
      await settled(page);
      expect([await read(page, 'told'), await all(page)]).toEqual([inARow + 1, left]);
      expect(errors.get(page)!.join()).toContain('/app/b');
    });
  }

  test('a listener to route-change that puts the view back at a new entry of the same address each time: at the limit no page of an older entry stays', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await page.evaluate((most) => {
      const { t, navigation } = window as any;
      t.view = document.querySelector('route-view');
      t.told = 0;
      t.view.addEventListener('route-change', () => {
        t.told += 1;
        if (t.told >= most) return; // far above the limit it ends by itself
        t.view.remove();
        history.pushState({ at: t.told }, '', location.href);
        document.body.append(t.view);
      });
    }, 3 * inARow);
    await start(page, '/app/b');
    await poll(() => errors.get(page)!.length).toBe(1);
    await settled(page);
    expect([await read(page, 'told'), await all(page)]).toEqual([inARow + 1, [[], null, '/app/b']]);
  });

  test('a listener to route-change that takes the view out: put back later, each time is a visit of its own', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await page.evaluate(() => {
      const { t } = window as any;
      t.view = document.querySelector('route-view');
      t.told = 0;
      t.view.addEventListener('route-change', () => { t.told += 1; t.view.remove(); });
    });
    await start(page, '/app/b');
    for (let count = 1; count <= inARow + 3; count += 1) { // more than the limit
      await poll(() => read(page, 'told')).toBe(count);
      await settled(page);
      await page.evaluate(() => { document.body.append((window as any).t.view); });
    }
    await poll(() => read(page, 'told')).toBe(inARow + 4);
    expect(errors.get(page)).toEqual([]);
  });

  test('a listener to route-change that moves the view once: a step back still leads to the old place', async ({ page }) => {
    await open(page, '/app/b');
    await shows(page, 'b');
    await scroll(page, 900);
    await go(page, '/app/a');
    await page.evaluate(() => {
      const { t } = window as any;
      const view = document.querySelector('route-view')!;
      t.told = 0;
      view.addEventListener('route-change', () => { t.told += 1; if (t.told === 1) document.body.append(view); });
    });
    await startStep(page, -1);
    await poll(() => read(page, 'told')).toBe(2);
    await shows(page, 'b');
    await settled(page);
    expect(await place(page)).toBe(900);
  });

  test('a listener to route-change that moves the view once at each page: each page is shown, and counts anew', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await page.evaluate(() => {
      const { t } = window as any;
      const view = document.querySelector('route-view')!;
      let last = '';
      t.told = 0;
      view.addEventListener('route-change', ({ detail }: any) => { t.told += 1; if (detail.to.url.href !== last) { last = detail.to.url.href; document.body.append(view); } });
    });
    for (let count = 1; count <= inARow + 5; count += 1) { // more pages than the limit
      await start(page, `/app/b?${count}`);
      await poll(() => read(page, 'told')).toBe(2 * count);
    }
    expect([await views(page), errors.get(page)]).toEqual([['b'], []]);
  });

  test('a listener to route-load-end takes the view out at clearPrefetched(): the guard is not asked again', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await set(page, 'load', 't.wait');
    await start(page, '/app/both');
    await waiting(page, 1);
    await page.evaluate(() => {
      const view = document.querySelector('route-view') as any;
      view.addEventListener('route-load-end', () => view.remove());
      view.clearPrefetched();
    });
    await settled(page);
    expect([(await read(page, 'asked')).length, await path(page), errors.get(page)]).toEqual([1, '/app/both', []]);
  });

  test('a listener to route-load-end calls clearPrefetched() once more: the visit runs once from there, and draws once', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await set(page, 'load', 't.wait');
    await set(page, 'events', '[]');
    await start(page, '/app/loaded');
    await waiting(page, 1);
    await page.evaluate(() => {
      const view = document.querySelector('route-view') as any;
      view.addEventListener('route-load-end', () => view.clearPrefetched(), { once: true });
      view.clearPrefetched();
    });
    await settled(page);
    expect((await read(page, 'loads')).length).toBe(2);
    await answer(page, 1, 'data');
    await shows(page, 'loaded');
    await settled(page);
    expect((await read(page, 'events')).map(([type]: string[]) => type)).toEqual(['route-change']);
    await go(page, '/app/b');
    await shows(page, 'b');
    expect(await page.evaluate(() => document.querySelectorAll('route-view h1').length)).toBe(1);
  });

  /** A first load that waits in its loader. When a navigation overtakes it, a listener to route-load-end acts, once. */
  const overtaken = async (page: Page, act: string, address: string) => {
    await open(page, '/app/loaded', { first: () => { (window as any).prepare = (t: any) => { t.load = t.wait; }; } });
    await waiting(page, 1);
    await page.evaluate((code) => {
      const run = (0, eval)(`(${code})`);
      (window as any).old = true;
      document.querySelector('route-view')!.addEventListener('route-load-end', () => run(), { once: true });
    }, act);
    await start(page, address);
  };

  test('a listener to route-load-end moves the view when the first load is overtaken: only the page that the person goes to is drawn', async ({ page }) => {
    await overtaken(page, '() => { document.body.append(document.querySelector("route-view")); }', '/app/b');
    await shows(page, 'b');
    await settled(page);
    expect(await page.evaluate(() => (window as any).t.open.length)).toBeLessThanOrEqual(2);
    await answerOthers(page, -1, 'data');
    await settled(page);
    expect([await views(page), await path(page)]).toEqual([['b'], '/app/b']);
  });

  test('a listener to route-load-end navigates on when the first load is overtaken: only the page of the newest step is drawn', async ({ page }) => {
    await overtaken(page, '() => { navigation.navigate("/app/a").finished.catch(() => {}); }', '/app/b');
    await shows(page, 'a');
    await settled(page);
    expect([await views(page), await path(page)]).toEqual([['a'], '/app/a']);
  });

  test('a listener to route-load-end takes the view out when the first load is overtaken: the browser takes that step itself', async ({ page }) => {
    await overtaken(page, '() => { document.querySelector("route-view").remove(); }', '/app/b');
    await page.waitForFunction(() => !('old' in window) && 't' in window); // a new document
    await shows(page, 'b');
  });

  for (const drawn of [false, true]) for (const cancelFirst of [false, true]) test(`a cancelled navigation resumes a pending load when a later listener moves the view: drawn=${drawn}, cancelFirst=${cancelFirst}`, async ({ page }) => {
    if (drawn) {
      await open(page);
      await shows(page, 'a');
      await set(page, 'load', 't.wait');
      await start(page, '/app/loaded');
    } else {
      await open(page, '/app/loaded', { first: () => { (window as any).prepare = (t: any) => { t.load = t.wait; }; } });
    }
    await waiting(page, 1);
    await page.evaluate((first) => {
      (window as any).navigation.addEventListener('navigate', (event: Event) => {
        if (first) event.preventDefault();
        document.body.append(document.querySelector('route-view')!);
        event.preventDefault();
      }, { once: true });
    }, cancelFirst);
    await go(page, '/app/b');
    const [now] = await running(page, 1, 2, 1);
    expect(await path(page)).toBe('/app/loaded');
    await answerOthers(page, now, 'obsolete');
    await answer(page, now, 'resumed');
    await shows(page, 'loaded');
    await settled(page);
    expect(await page.evaluate(() => (document.querySelector('route-view') as any).route.data)).toBe('resumed');
    expect(await path(page)).toBe('/app/loaded');
    await go(page, '/app/b');
    await shows(page, 'b');
  });

  for (const next of ['remove', 'navigate'] as const) test(`a cancelled navigation's reconnect recovery yields to a later ${next}`, async ({ page }) => {
    await open(page, '/app/loaded', { first: () => { (window as any).prepare = (t: any) => { t.load = t.wait; }; } });
    await waiting(page, 1);
    await page.evaluate((how) => {
      (window as any).navigation.addEventListener('navigate', (event: Event) => {
        const view = document.querySelector('route-view')!;
        document.body.append(view);
        event.preventDefault();
        queueMicrotask(() => {
          if (how === 'remove') view.remove();
          else {
            const { committed, finished } = (window as any).navigation.navigate('/app/b');
            committed.catch(() => {});
            finished.catch(() => {});
          }
        });
      }, { once: true });
    }, next);
    await go(page, '/app/a');
    if (next === 'navigate') await shows(page, 'b');
    await settled(page);
    expect(await page.evaluate(() => (window as any).t.open.map(({ signal }: any) => signal.aborted))).toEqual([true]);
    await answerOthers(page, -1, 'obsolete');
    await settled(page);
    if (next === 'navigate') expect([await views(page), await path(page)]).toEqual([['b'], '/app/b']);
    else expect(await page.evaluate(() => document.querySelector('route-view'))).toBe(null);
  });

  test('a listener to currententrychange moves the view: the loader of the first visit is stopped, and only the last one draws', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await set(page, 'load', 't.wait');
    await set(page, 'events', '[]');
    await page.evaluate(() => { (window as any).navigation.addEventListener('currententrychange', () => { document.body.append(document.querySelector('route-view')!); }, { once: true }); });
    let before = await opened(page);
    await start(page, '/app/loaded');
    const [now] = await running(page, 1, 2, before);
    await answerOthers(page, now, 'first');
    await settled(page);
    expect([await views(page), await read(page, 'events')]).toEqual([['a'], []]);
    before = await opened(page);
    await clear(page); // the last one can still be started again
    await settled(page);
    if (inARow < 2 && errors.get(page)!.length > 0) { // a router may count the move as a restart: then this is the limit
      await poll(() => path(page)).toBe('/app/a');
      await answerOthers(page, -1, 'late');
      await settled(page);
      expect([await views(page), errors.get(page)!.length]).toEqual([['a'], 1]);
      expect(errors.get(page)!.join()).toContain('/app/loaded');
      await go(page, '/app/b');
      await shows(page, 'b');
      return;
    }
    const [last] = await running(page, 1, 3, before);
    expect(last).toBeGreaterThan(now);
    await answerOthers(page, last, 'before');
    await answer(page, last, 'last');
    await shows(page, 'loaded');
    await settled(page);
    expect((await read(page, 'events')).map(([type]: string[]) => type)).toEqual(['route-change']);
    expect(await page.evaluate(() => (document.querySelector('route-view') as any).route.data)).toBe('last');
    await go(page, '/app/b');
    await shows(page, 'b');
    expect(await page.evaluate(() => document.querySelectorAll('route-view h1').length)).toBe(1);
  });

  test('moving at currententrychange draws a page without guard and loader once', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await set(page, 'events', '[]');
    await page.evaluate(() => { (window as any).navigation.addEventListener('currententrychange', () => { document.body.append(document.querySelector('route-view')!); }, { once: true }); });
    await start(page, '/app/b');
    await shows(page, 'b');
    await settled(page);
    expect((await read(page, 'events')).map(([type]: string[]) => type)).toEqual(['route-change']);
  });

  test('a leave guard that navigates by itself: that step counts, not its answer', async ({ page }) => {
    await open(page, '/app/leave');
    await shows(page, 'leave');
    await set(page, 'leave', '() => { if (t.sent) return true; t.sent = true; navigation.navigate("/app/b"); return "/app/a"; }');
    await start(page, '/app/part');
    await shows(page, 'b');
    await settled(page);
    expect([await views(page), await path(page)]).toEqual([['b'], '/app/b']);
  });

  test('a loader that calls clearPrefetched() while it fetches ahead: its result is not kept', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await set(page, 'load', '() => { if (t.loads.length === 1) document.querySelector("route-view").clearPrefetched(); return "data"; }');
    await ahead(page, '/app/loaded');
    await settled(page);
    await go(page, '/app/loaded');
    await shows(page, 'loaded');
    expect((await read(page, 'loads')).length).toBe(2);
  });
});
