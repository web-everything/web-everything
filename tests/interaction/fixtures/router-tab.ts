import type { Page, Request } from '@playwright/test';
import { closeSync, constants, existsSync, fstatSync, openSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type * as sample from './router-adapter.mjs';

// Opens the page of router-example.spec.ts with the chosen adapter: router-adapter.mjs, or the file that ROUTER_ADAPTER
// names. The choice is made once, when this file is read.
export const CHOSEN = process.env.ROUTER_ADAPTER ? resolve(process.env.ROUTER_ADAPTER) : undefined;
let loading: Promise<typeof sample> | undefined;
/** Await the whole ES module graph, including top-level await in relative dependencies. */
export function loadAdapter(): Promise<typeof sample> {
  // Keep the sample in the same native ESM graph as selected adapters that re-export it. A static import here is
  // transformed to CommonJS by Playwright and can seed its transform cache with CommonJS code for an ESM dependency.
  return loading ??= import(pathToFileURL(CHOSEN ?? resolve(ADAPTER.slice(1))).href);
}

const FIXTURE = 'tests/interaction/fixtures/router-example.html';
/** Where the page finds the example's adapter: on the test server. */
export const ADAPTER = '/tests/interaction/fixtures/router-adapter.mjs';
/**
 * Another router's file may stand anywhere: the tab gets it under this address, by its full path, and what it imports too.
 * Served are the .js and .mjs files of the project that holds the adapter, that is of the nearest folder above it with a
 * package.json, or of the adapter's own folder where there is none, and only to the test page's own origin.
 */
const FILES = '/router-adapter-files';

/** The real path of the folder whose files a chosen adapter may import. */
export function projectOf(file: string) {
  const own = dirname(realpathSync(file));
  for (let folder = own; ; folder = dirname(folder)) {
    if (existsSync(join(folder, 'package.json'))) return folder;
    if (folder === dirname(folder)) return own;
  }
}

/** A .js or .mjs file, by its real path, in one of these folders? */
function within(folders: string[], file: string) {
  return /\.m?js$/.test(file) && folders.some((folder) => {
    const inside = relative(folder, file);
    return !(inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside));
  });
}

/** The text of a file that the tab may have, or undefined. */
function fileFor(request: Request, origin: string | undefined, folders: string[]) {
  let open: number | undefined;
  try {
    const url = new URL(request.url());
    const asker = new URL(request.frame().url()).origin;
    const sent = request.headers().origin;
    if (url.origin !== origin || asker !== origin || (sent !== undefined && sent !== origin)) return undefined;
    const asked = decodeURIComponent(url.pathname.slice(FILES.length));
    const first = realpathSync(asked);
    if (!within(folders, first)) return undefined;
    // Opened once, and read through that descriptor. A link put there meanwhile is not followed, and a pipe does not block.
    open = openSync(first, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    // What is open must be a plain file, and the one that the path names now, still in these folders.
    const file = realpathSync(asked);
    const [held, named] = [fstatSync(open, { bigint: true }), statSync(file, { bigint: true })];
    const same = held.dev === named.dev && held.ino === named.ino;
    return same && held.isFile() && within(folders, file) ? readFileSync(open, 'utf8') : undefined;
  } catch {
    return undefined; // no such file, an address that cannot be read, or a request without a page
  } finally {
    if (open !== undefined) closeSync(open);
  }
}

/** The router's errors and warnings in a tab, since its last document was opened. */
export const errors = new WeakMap<Page, string[]>();
/**
 * What a tab's addresses give now, and how often a document was asked for. With `held`, or after `most` documents, the
 * browser stays on the page it has. `origin` is that of the first document: the test site.
 */
export const served = new WeakMap<Page, { body: string; count: number; held: boolean; most: number; origin?: string }>();

/**
 * Prepares a tab, once. With a chosen adapter the tab gets the files of `folders`: those of its project, or the ones that
 * a test names instead.
 */
export async function prepare(page: Page, folders?: string[]) {
  const adapter = await loadAdapter();
  page.on('console', (message) => { if (['error', 'warning'].includes(message.type()) && adapter.isReport(message.text())) errors.get(page)!.push(message.text()); });
  await page.route((url) => url.pathname.startsWith('/app/') || ['/', '/login'].includes(url.pathname), (route) => {
    // Only a document is the fixture: a script or other file under these addresses is the server's.
    if (!route.request().isNavigationRequest()) return route.fallback();
    const now = served.get(page)!;
    now.origin ??= new URL(route.request().url()).origin;
    now.count += 1;
    return route.fulfill(now.held || now.count > now.most ? { status: 204 } : { contentType: 'text/html', body: now.body });
  });
  if (CHOSEN) {
    const roots = (folders ?? [projectOf(CHOSEN)]).map((folder) => realpathSync(folder));
    await page.route((url) => url.pathname.startsWith(`${FILES}/`), (route) => {
      const body = fileFor(route.request(), served.get(page)?.origin, roots);
      return route.fulfill(body === undefined ? { status: 404 } : { contentType: 'text/javascript', body });
    });
  }
  return page;
}

/**
 * `first` runs in each document of this test, before the page's own scripts. With `most` it gives back the tab as soon as
 * the first document is there: while the next one is awaited, the browser does not say that the page has loaded.
 */
export async function open(page: Page, address = '/app/a', { two = false, alone = false, css = '', first = () => {}, most = Infinity } = {}) {
  const adapter = await loadAdapter();
  const scripts = [first];
  if (two) scripts.push(() => { (window as any).two = true; });
  if (alone) { // the browser does not bring the place back by itself, so that only the router's part is seen
    scripts.push(() => {
      const called = new WeakSet();
      (window as any).NavigateEvent.prototype.scroll = function scroll() {
        if (called.has(this)) throw new DOMException('Called twice', 'InvalidStateError');
        called.add(this);
      };
    });
  }
  const { routeView, askBeforeLeaving, accountChange } = adapter.modules;
  const imports = { 'router-adapter': CHOSEN ? FILES + CHOSEN.split('/').map(encodeURIComponent).join('/') : ADAPTER, 'route-view': routeView, 'ask-before-leaving': askBeforeLeaving, 'account-change': accountChange };
  const head = `${css}</style><script type="importmap">${JSON.stringify({ imports })}</script><script>${scripts.map((script) => `(${script})();`).join('\n')}</script>`;
  served.set(page, { body: readFileSync(FIXTURE, 'utf8').replace('</style>', () => head), count: 0, held: false, most });
  errors.set(page, []);
  if (address.includes('#')) await page.goto('about:blank'); // at the same address, a '#' alone gives no new document
  await page.goto(address, { waitUntil: most === Infinity ? 'load' : 'commit' });
  if (most === Infinity) await page.waitForFunction(() => 't' in window && !!customElements.get('route-view'));
}
