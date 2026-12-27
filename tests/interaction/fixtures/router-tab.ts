import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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
/** Another router's file may stand anywhere: the tab gets it under this address, by its full path, and what it imports too. */
const FILES = '/router-adapter-files';

/** The router's errors and warnings in a tab, since its last document was opened. */
export const errors = new WeakMap<Page, string[]>();
/**
 * What a tab's addresses give now, and how often a document was asked for. With `held`, or after `most` documents, the
 * browser stays on the page it has.
 */
export const served = new WeakMap<Page, { body: string; count: number; held: boolean; most: number }>();

/** Prepares a tab, once. */
export async function prepare(page: Page) {
  const adapter = await loadAdapter();
  page.on('console', (message) => { if (['error', 'warning'].includes(message.type()) && adapter.isReport(message.text())) errors.get(page)!.push(message.text()); });
  await page.route((url) => url.pathname.startsWith('/app/') || ['/', '/login'].includes(url.pathname), (route) => {
    const now = served.get(page)!;
    now.count += 1;
    return route.fulfill(now.held || now.count > now.most ? { status: 204 } : { contentType: 'text/html', body: now.body });
  });
  if (CHOSEN) {
    await page.route((url) => url.pathname.startsWith(`${FILES}/`) && /\.m?js$/.test(url.pathname), (route) => {
      const file = decodeURIComponent(new URL(route.request().url()).pathname.slice(FILES.length));
      return route.fulfill({ contentType: 'text/javascript', body: readFileSync(file, 'utf8') });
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
