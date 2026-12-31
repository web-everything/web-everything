// Auto-derived route set for the rendered-site a11y gate (#847, per #774 Fork-1=C + Fork-2=A).
//
// Replaces the hand-maintained route-allowlist.ts (#770): instead of a list someone edits when a
// surface ships, the gate reads /sitemap.xml (#846 — 11ty's complete page knowledge over
// collections.all) and filters it to **scope-C** — every index surface, every page with a template of its
// own, and one representative detail page per group (GROUPS_BELOW a prefix count by themselves). One template per collection (`*-pages.njk`) means a detail-page
// violation is almost always a shared-template bug, so a single sample per group catches it at ~1%
// of the all-pages cost. Mechanism is pa11y-ci's `--sitemap` posture: consume the published sitemaps.org
// artifact, never reach into build internals or re-derive permalinks (#774 rejected globbing `_site`
// and reconstructing from `_data`).
//
// POSTURE (#867 Fork 2 (b), carried out 2026-12-25 by #2379): a violation on any derived route fails
// `npm run test:a11y` BY DEFAULT (CI does not run it today). WARN_ROUTES below is the explicit, reviewable list of routes that opt out for a while. This
// supersedes #774 rider (ii), "a newly derived route enters warn-only", now that the whole derived set
// has been measured green; see docs/agent/platform-decisions.md#gate-rollout-ratchet. The rest of #774
// stands: who is exempt is written down by hand, never derived at run time.

import { execFileSync } from 'node:child_process';
import type { Page, Request } from '@playwright/test';

/** WCAG tag set the gate asserts against (WCAG 2.0 + 2.1, levels A + AA). */
export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] as const;

/**
 * Routes whose violations are only reported. A violation anywhere else fails the run. An entry needs the date it was added and
 * what ends it, for example: '/new-surface/', // 2026-12-25, until #1234 is resolved
 */
export const WARN_ROUTES: ReadonlySet<string> = new Set<string>([]);

/** Index surfaces that every sitemap of this site lists. Without one of them the sitemap is not whole. */
export const ALWAYS_LISTED = [
  '/', '/intents/', '/blocks/', '/protocols/', '/adapters/', '/capabilities/', '/demos/', '/governance/',
  '/research/', '/backlog/',
  '/author/', '/backlog/resolved/', '/conformance/', '/design-systems/', '/mission/', '/plugs/', '/presets/',
  '/privacy/', '/project-lifecycle/', '/resources/', '/rules/', '/specs/', '/states/', '/validation-rules/',
  '/web-contexts/', '/compat/', '/module-resolution/', '/semantics/',
] as const;

/** Groups that always have a detail page to check. Without one the run would be smaller without a word. */
export const ALWAYS_GROUPED = [
  '/adapters/', '/assets/', '/backlog/', '/blocks/', '/capabilities/', '/capabilities/adapters/', '/cases/', '/demos/', '/governance/',
  '/intents/', '/plugs/', '/projects/', '/research/', '/resources/', '/rules/', '/specs/', '/states/',
] as const;

/**
 * Pages with a template of their own: one of them says nothing about the other detail pages of its group, so
 * it does not stand for them. Each one is checked beside the page that does.
 */
const OWN_TEMPLATE_PAGES: ReadonlySet<string> = new Set(['/plugs/parity/', '/research/design-references/']);

/**
 * Groups that lie below another group and have a template of their own: `/capabilities/adapters/` is drawn by
 * capability-adapter-pages.njk, the other pages under `/capabilities/` by capability-pages.njk.
 */
const GROUPS_BELOW = ['/capabilities/adapters/'] as const;

const withSlash = (p: string): string => (p.endsWith('/') ? p : `${p}/`);
const segments = (p: string): string[] => p.replace(/^\/|\/$/g, '').split('/').filter(Boolean);

/** Two-segment pages that are index surfaces in their own right (not collection details), so scope-C
 *  must keep sampling them: the resolved-backlog archive holds the tiles split off `/backlog/`. */
const ARCHIVE_INDEX_SURFACES: ReadonlySet<string> = new Set(['/backlog/resolved/']);

/** A page that can stand for the detail pages of its group. It takes a path with the slash at the end. */
const isGroupDetail = (path: string): boolean =>
  segments(path).length > 1 && !ARCHIVE_INDEX_SURFACES.has(path) && !OWN_TEMPLATE_PAGES.has(path);

/** The group of a detail page: one of GROUPS_BELOW, otherwise its first segment. */
const groupOf = (path: string): string =>
  GROUPS_BELOW.find((group) => path !== group && path.startsWith(group)) ?? `/${segments(path)[0]}/`;

/**
 * Scope-C filter over a flat list of sitemap pathnames: keep **every index surface** (root + any
 * single-segment page, and the archives above) and **every page with a template of its own**, plus **the
 * lexicographically-first other detail page per group** (one representative sample per
 * collection-template, keyed by `groupOf`). Pure + deterministic (sorted output, stable "first"
 * pick) so the gate's route set can't drift run-to-run. A path with an empty segment, such as `/blocks//`, names
 * no page and is left out, so that it can't stand for its group.
 */
export function deriveScopeCRoutes(paths: string[]): string[] {
  const wholePages = new Set<string>(); // each of these is checked itself
  const firstDetailByGroup = new Map<string, string>();

  for (const raw of paths) {
    if (!raw || !raw.startsWith('/') || raw.includes('//')) continue;
    const path = withSlash(raw);
    if (!isGroupDetail(path)) {
      wholePages.add(path); // '/', '/intents/', '/mission/', '/plugs/parity/', …
    } else {
      const group = groupOf(path);
      const current = firstDetailByGroup.get(group);
      if (current === undefined || path < current) firstDetailByGroup.set(group, path);
    }
  }

  return [...new Set([...wholePages, ...firstDetailByGroup.values()])].sort();
}

/**
 * The 11ty origin the derived set is read from — the SAME env-driven port the spec's baseURL pins
 * (#2167: `WE_ELEVENTY_PORT`, default 8080), so a lane clone derives from its OWN sitemap, not main's
 * :8080. Default 8080 unchanged — main/CI behavior is identical.
 */
export const ELEVENTY_ORIGIN = `http://localhost:${process.env.WE_ELEVENTY_PORT ?? '8080'}`;

const CURL_UNKNOWN_HOST = 6;

/**
 * Most bytes read from /sitemap.xml. A bound is kept so a runaway answer cannot fill memory. The sitemap
 * was 1,596,609 bytes on 2026-12-24, over Node's 1 MiB default, so this leaves about 40 times that.
 */
const SITEMAP_MAX_BYTES = 64 * 1024 * 1024;

/** curl's arguments for the sitemap. The site is local, so no proxy. */
export const sitemapCurlArgs = (url: string): string[] => ['-fsS', '--noproxy', '*', '--max-time', '10', url];

/** The sitemap standard's limit on the entries of one file. */
const SITEMAP_MAX_ENTRIES = 50_000;

/** One `<url>` at the current position, as this site's template writes it: `<loc>`, then `<lastmod>` or nothing. */
const SITEMAP_ENTRY = /\s*<url>\s*<loc>([^<]*)<\/loc>(?:\s*<lastmod>[^<]*<\/lastmod>)?\s*<\/url>/y;

/** True when only white space is left from the current position. */
const ONLY_SPACE_LEFT = /\s*$/y;

/**
 * The pathname of every entry of a sitemap, read one entry at a time. It is strict on purpose: the file
 * is this site's own build, so anything it does not expect is a fault, and a skipped entry would be a page
 * that is not checked without anyone knowing. Every `<url>` gives exactly one address, or this throws.
 */
export function parseSitemap(xml: string, url: string): string[] {
  const fail = (why: string) => new Error(`[a11y routes] ${printable(url)} ${why}`);
  const whole = xml.trimEnd();
  const head = /^\s*(?:<\?xml[^>]*\?>\s*)?<urlset(?:\s[^>]*)?>/.exec(whole);
  if (!head || !whole.endsWith('</urlset>')) {
    throw fail(`is empty, not a sitemap or cut off (${xml.length} characters)`);
  }
  const body = whole.slice(0, -'</urlset>'.length);
  const paths: string[] = [];
  let position = head[0].length;
  // The number and the line only: nothing of the file is printed. The lines are counted without building a list.
  const place = (): string => {
    const start = position + Math.max(body.slice(position).search(/\S/), 0);
    let line = 1;
    for (let at = body.indexOf('\n'); at !== -1 && at < start; at = body.indexOf('\n', at + 1)) line++;
    return `entry ${paths.length + 1}, line ${line}`;
  };
  for (;;) {
    ONLY_SPACE_LEFT.lastIndex = position;
    if (ONLY_SPACE_LEFT.test(body)) break;
    SITEMAP_ENTRY.lastIndex = position;
    const entry = SITEMAP_ENTRY.exec(body);
    if (!entry) throw fail(`has a broken entry (${place()})`);
    if (paths.length === SITEMAP_MAX_ENTRIES) {
      throw fail(`lists more than ${SITEMAP_MAX_ENTRIES} pages, the most one sitemap may hold`);
    }
    const address = entry[1];
    // XML writes an `&` of its own as `&amp;`. Nothing is decoded here, so such an address is not taken as it stands.
    if (address.includes('&')) throw fail(`has an address with an XML escape, which is not read (${place()})`);
    let path = '';
    try {
      path = new URL(address).pathname;
    } catch {
      // The template writes whole addresses, so anything else stays empty and is refused below.
    }
    // Two slashes at the start name a host, not a page of this site, and further on they are a page without its name.
    // Left out in silence, such an entry would be a page that nobody checks.
    if (!/^\/(?![/\\])/.test(path) || path.includes('//')) throw fail(`has an entry without a usable address (${place()})`);
    paths.push(path);
    position = SITEMAP_ENTRY.lastIndex;
  }
  if (!paths.length) throw fail('lists no page');
  return paths;
}

/**
 * Fetch /sitemap.xml from the running dev origin and return its `<loc>` pathnames. Uses the same
 * HTTP origin the Playwright lane already hits (the dev server is up via playwright.config `webServer`).
 * Throws when no site answers there, and when the answer is an error or an empty, unreadable or cut-off
 * sitemap: a shorter list would measure fewer pages without a word.
 */
export function fetchSitemapPaths(origin = ELEVENTY_ORIGIN, maxBytes = SITEMAP_MAX_BYTES): string[] {
  const url = `${origin}/sitemap.xml`;
  let xml: string;
  try {
    xml = execFileSync('curl', sitemapCurlArgs(url), {
      encoding: 'utf8',
      maxBuffer: maxBytes,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const { code, status, stderr, message } = error as NodeJS.ErrnoException & { status?: number | null; stderr?: string };
    if (code === 'ENOBUFS') {
      throw new Error(
        `[a11y routes] ${printable(url)} is over the read limit of ${maxBytes} bytes, so no page list was taken from it. ` +
          `If the site really grew that large, raise SITEMAP_MAX_BYTES in tests/a11y/sitemap-routes.ts; ` +
          `otherwise find what bloats the sitemap.`,
      );
    }
    const why =
      code === 'ENOENT' ? 'curl was not found on PATH'
      : status === CURL_UNKNOWN_HOST ? `unknown host (${stderr?.trim()})`
      : stderr?.trim() || message;
    // curl's own words and Node's can hold the address too.
    throw new Error(`[a11y routes] could not read ${printable(url)}: ${printable(why)}`);
  }
  return parseSitemap(xml, url);
}

/**
 * The gate route set: scope-C over the live sitemap. Throws when the sitemap cannot be read, lacks an index
 * surface that is always there, or has no detail page left in a group that always has one. That is all it
 * notices: which detail page stands for a group is not fixed.
 */
export function gatedRoutes(origin = ELEVENTY_ORIGIN): string[] {
  const paths = fetchSitemapPaths(origin);
  const routes = deriveScopeCRoutes(paths);
  const missing = ALWAYS_LISTED.filter((path) => !routes.includes(path));
  if (missing.length) {
    throw new Error(
      `[a11y routes] ${printable(origin)}/sitemap.xml does not list ${missing.join(', ')}. If a page was removed or renamed on ` +
        `purpose, change its entry in ALWAYS_LISTED in tests/a11y/sitemap-routes.ts.`,
    );
  }
  // The whole sitemap is asked, in the same form of a path as the routes have. An archive such as
  // /backlog/resolved/ and a page with its own template do not count.
  const grouped = new Set(paths.map(withSlash).filter(isGroupDetail).map(groupOf));
  const empty = ALWAYS_GROUPED.filter((group) => !grouped.has(group));
  if (empty.length) {
    throw new Error(
      `[a11y routes] ${printable(origin)}/sitemap.xml has no detail page under ${empty.join(', ')}. If a group was ` +
        `removed or renamed on purpose, change its entry in ALWAYS_GROUPED in tests/a11y/sitemap-routes.ts.`,
    );
  }
  return routes;
}

/**
 * What may be printed of an address, or of a text that holds one: no login, no query, no fragment. Every
 * message here that shows an address goes through this.
 */
export const printable = (text: string): string => text.replace(/\/\/[^/\s?#]*@/g, '//').replace(/[?#]\S*/g, '');

/** One line of the smoke gate's list of failed requests. */
export const failedRequestLine = (type: string, url: string, why = 'failed'): string =>
  `[${type}] ${printable(url)} — ${printable(why)}`;

/**
 * Why a gated route's answer is not its own page to check, or null when it is. Both live gates call this:
 * an error page, or another page reached by a redirect, can pass the accessibility rules. `finalUrl` is
 * the address that answered, after any redirect. The fragment is not compared: it is a place on the same page,
 * and a page may set its own.
 */
export function routeAnswerProblem(
  path: string,
  status: number | undefined,
  finalUrl: string | undefined,
  origin = ELEVENTY_ORIGIN,
): string | null {
  const page = printable(path);
  if (status === undefined || finalUrl === undefined) return `${page} gives no answer. Look at the server.`;
  if (status === 404 || status === 410) {
    return `${page} answers ${status}. The sitemap lists it, so the sitemap and the site disagree.`;
  }
  if (status >= 400) {
    return `${page} answers ${status}. The site failed to serve it; the route list is not what to change.`;
  }
  // Redirects are followed before this answer is read, so one that is left names no place to go.
  if (status >= 300 && status !== 304) return `${page} answers ${status} with no place to go. Look at the server.`;
  const final = new URL(finalUrl);
  final.hash = '';
  const expectedOrigin = new URL(origin).origin;
  if (final.href === `${expectedOrigin}${path}`) return null;
  const target = final.href.startsWith(`${expectedOrigin}/`) ? final.href.slice(expectedOrigin.length) : final.href;
  // The whole address was compared; of it, the query is only said to be there.
  const query = target.includes('?') ? ' with a query' : '';
  return `${page} redirects to ${printable(target)}${query}, so its own page was not checked.`;
}

/** How long after `load` the address is read: time for a meta refresh of 0 or a redirect script to act. */
export const ROUTE_SETTLE_MS = 500;

/** How long no request may be open for the network to count as quiet, as long as the browser's `networkidle`. */
export const ROUTE_QUIET_MS = 500;

/** The longest wait for that quiet. What is still open then is a fault, EventSource excepted. */
export const ROUTE_QUIET_LIMIT_MS = 15_000;

/**
 * Check both the navigation response and the loaded page: browser redirects can change only the latter.
 * It waits for `load`, then ROUTE_SETTLE_MS, then until no request has been open for ROUTE_QUIET_MS, at most
 * ROUTE_QUIET_LIMIT_MS, so that components loaded after `load` are in before the gates look. The requests are
 * counted here, as the browser's `networkidle` is remembered once reached. A page that has had no such quiet
 * by the limit fails, with the open requests by name: a component module that never arrives gives no other
 * sign. An EventSource stays open by design. A redirect that has not changed the address by the end of these
 * waits is not seen.
 */
export async function navigateGatedRoute(
  page: Pick<Page, 'goto' | 'url' | 'waitForTimeout' | 'on'>,
  path: string,
  origin = ELEVENTY_ORIGIN,
): Promise<string | null> {
  const address = new URL(path, origin);
  if (address.origin !== new URL(origin).origin) {
    // The browser's own reading of the address is printed: in it the slashes stand as `printable` looks for them.
    return `${printable(address.href)} is no page of ${printable(origin)}, so it was not opened.`;
  }
  // Listening starts before the navigation, so that no request of this page is missed.
  const open = new Set<Request>();
  let changed = 0;
  page.on('request', (request) => {
    if (request.resourceType() !== 'eventsource') open.add(request);
  });
  const ended = (request: Request) => {
    if (open.delete(request)) changed = Date.now();
  };
  page.on('requestfinished', ended);
  page.on('requestfailed', ended);
  const response = await page.goto(address.href, { waitUntil: 'load' }).catch((error: Error) => {
    // Playwright's words can hold the address it was led to. The error's kind is kept.
    throw Object.assign(new Error(printable(error.message)), { name: error.name });
  });
  await page.waitForTimeout(ROUTE_SETTLE_MS);
  const limit = Date.now() + ROUTE_QUIET_LIMIT_MS;
  const quiet = () => open.size === 0 && Date.now() - changed >= ROUTE_QUIET_MS;
  while (!quiet() && Date.now() < limit) await page.waitForTimeout(100);
  // A redirect is reported as one, whatever is still loading.
  const problem =
    routeAnswerProblem(path, response?.status(), response?.url(), origin) ??
    routeAnswerProblem(path, response?.status(), page.url(), origin);
  if (problem || quiet()) return problem;
  const names = [...open].map((request) => printable(request.url()));
  return names.length
    ? `${printable(path)} was still loading at the limit: ${names.join(', ')}`
    : `${printable(path)} was still asking at the limit, with no ${ROUTE_QUIET_MS} ms without a request.`;
}
