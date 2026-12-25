import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type AddressInfo } from 'node:net';
import {
  deriveScopeCRoutes,
  ENFORCED_ROUTES,
  fetchSitemapPaths,
  gatedRoutes,
  sitemapCurlArgs,
  routeAnswerProblem,
  navigateGatedRoute,
  ROUTE_SETTLE_MS,
  ROUTE_QUIET_LIMIT_MS,
  parseSitemap,
  isDrainComplete,
  pendingWarnOnlyRoutes,
} from '../sitemap-routes';

describe('deriveScopeCRoutes — scope-C filter over sitemap pathnames (#847/#774)', () => {
  const sitemap = [
    '/',
    '/intents/',
    '/blocks/',
    '/mission/',
    '/intents/motion/',
    '/intents/loading/',
    '/blocks/accordion/',
    '/blocks/wizard/',
    '/backlog/846-sitemap/',
    '/backlog/100-foo/',
    '/cases/for-each/01-basic/',
    '/cases/accordion/01-standard/',
  ];
  const routes = deriveScopeCRoutes(sitemap);

  it('keeps every index surface (root + single-segment pages)', () => {
    expect(routes).toEqual(expect.arrayContaining(['/', '/intents/', '/blocks/', '/mission/']));
  });

  it('keeps exactly one representative detail page per path-prefix group', () => {
    const details = routes.filter((r) => r.replace(/^\/|\/$/g, '').split('/').length >= 2);
    const groups = details.map((r) => r.split('/')[1]);
    expect(new Set(groups).size).toBe(groups.length); // no group appears twice
    expect(new Set(groups)).toEqual(new Set(['intents', 'blocks', 'backlog', 'cases']));
  });

  it('keeps the resolved-backlog archive sampled as an index surface (split off /backlog/)', () => {
    const r = deriveScopeCRoutes([...sitemap, '/backlog/resolved/']);
    expect(r).toContain('/backlog/resolved/');
    expect(r).toContain('/backlog/100-foo/');
  });

  it('picks the lexicographically-first detail per group (deterministic)', () => {
    expect(routes).toContain('/backlog/100-foo/'); // not /backlog/846-…/
    expect(routes).toContain('/blocks/accordion/'); // not /blocks/wizard/
    expect(routes).toContain('/cases/accordion/01-standard/'); // not /cases/for-each/…
  });

  it('normalizes missing trailing slashes and returns a sorted, de-duped list', () => {
    const out = deriveScopeCRoutes(['/blocks', '/blocks/', '/blocks/x']);
    expect(out).toEqual(['/blocks/', '/blocks/x/']);
  });

  it('ignores non-absolute / empty entries', () => {
    expect(deriveScopeCRoutes(['', 'https://x.dev/y', '/ok/'])).toEqual(['/ok/']);
  });

  it('keeps the 10 #793/#805-earned index surfaces enforced after the #2378 promotion', () => {
    for (const seed of [
      '/',
      '/intents/',
      '/blocks/',
      '/protocols/',
      '/adapters/',
      '/capabilities/',
      '/demos/',
      '/governance/',
      '/research/',
      '/backlog/',
    ]) {
      expect(ENFORCED_ROUTES.has(seed)).toBe(true); // nothing un-earned (#774 forced invariant)
    }
  });

  it('promotes the measured-green routes into ENFORCED_ROUTES (#2378, per #867 Fork 1)', () => {
    // A sample of the 2026-07-28 promotions — measured green, decoupled from FUI-conversion state.
    expect(ENFORCED_ROUTES.has('/mission/')).toBe(true);
    expect(ENFORCED_ROUTES.has('/web-contexts/')).toBe(true); // was red at 2026-07-02 prep, green now
    expect(ENFORCED_ROUTES.has('/rules/backlog-workflow/')).toBe(true); // ditto
    // Routes red at the fresh measurement stay warn-only — NOT promoted.
    expect(ENFORCED_ROUTES.has('/semantics/')).toBe(false);
    expect(ENFORCED_ROUTES.has('/compat/')).toBe(false);
  });
});

describe('drain trigger — #867 Fork-2 self-announcing "flip when the ratchet drains" (#2378)', () => {
  it('pendingWarnOnlyRoutes returns the derived routes not yet enforced', () => {
    const enforced = new Set(['/', '/blocks/']);
    expect(pendingWarnOnlyRoutes(['/', '/blocks/', '/intents/', '/mission/'], enforced)).toEqual([
      '/intents/',
      '/mission/',
    ]);
  });

  it('is NOT drained while any derived route is still warn-only', () => {
    const enforced = new Set(['/', '/blocks/']);
    expect(isDrainComplete(['/', '/blocks/', '/intents/'], enforced)).toBe(false);
  });

  it('IS drained once every derived route is enforced (the #867 flip milestone)', () => {
    const enforced = new Set(['/', '/blocks/', '/intents/']);
    expect(isDrainComplete(['/', '/blocks/', '/intents/'], enforced)).toBe(true);
  });

  it('treats an empty derived set (sitemap-fetch failure) as NOT drained, never a false flip', () => {
    // gatedRoutes()'s fetch-fail fallback is ENFORCED_ROUTES itself; feeding the DERIVED set here (empty
    // on failure) keeps a server hiccup from false-firing the trigger.
    expect(isDrainComplete([], ENFORCED_ROUTES)).toBe(false);
    expect(pendingWarnOnlyRoutes([], ENFORCED_ROUTES)).toEqual([]);
  });

  it('defaults to the live ENFORCED_ROUTES set (a warn-only route reads as not-drained)', () => {
    // With no explicit `enforced`, the predicate reads the live set. /semantics/ is a warn-only route
    // (red at the 2026-07-28 measurement), so a derived set containing it is not drained.
    expect(isDrainComplete(['/', '/semantics/'])).toBe(false);
  });
});

describe('routeAnswerProblem — a gated route has to be a real page', () => {
  const site = 'http://site.test';
  const answer = (path: string, status: number | undefined, final = `${site}${path}`) =>
    routeAnswerProblem(path, status, final, site);

  it('accepts 200 and 304 from the page itself', () => {
    expect(answer('/mission/', 200)).toBeNull();
    expect(answer('/mission/', 304)).toBeNull();
  });

  it.each(['http://localhost:80', 'https://localhost:443', 'HTTP://LOCALHOST:80/'])(
    'compares normalized origins for %s',
    (origin) => {
      expect(routeAnswerProblem('/mission/', 200, new URL('/mission/', origin).href, origin)).toBeNull();
      expect(routeAnswerProblem('/mission/', 200, new URL('/', origin).href, origin)).toBe(
        '/mission/ redirects to /, so its own page was not checked.',
      );
    },
  );

  it('accepts the page itself when the configured Eleventy port is 80', async () => {
    vi.resetModules();
    vi.stubEnv('WE_ELEVENTY_PORT', '80');
    try {
      const configured = await import('../sitemap-routes');
      expect(configured.ELEVENTY_ORIGIN).toBe('http://localhost:80');
      expect(
        configured.routeAnswerProblem('/mission/', 200, new URL('/mission/', configured.ELEVENTY_ORIGIN).href),
      ).toBeNull();
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it.each([
    'http://localhost:8080/mission/',
    'https://localhost/mission/',
    'http://elsewhere.test/mission/',
  ])('still rejects a different origin after normalization: %s', (final) => {
    expect(routeAnswerProblem('/mission/', 200, final, 'http://localhost:80')).toBe(
      `/mission/ redirects to ${final}, so its own page was not checked.`,
    );
  });

  it.each([404, 410])('names the line to change for a page that is gone (%i)', (status) => {
    expect(answer('/mission/', status)).toBe(
      `/mission/ answers ${status}. If the page was removed or renamed on purpose, change its line in ` +
        'ENFORCED_ROUTES in tests/a11y/sitemap-routes.ts.',
    );
  });

  it('does not advise the route list when the site fails or gives no answer', () => {
    expect(answer('/mission/', 500)).toBe(
      '/mission/ answers 500. The site failed to serve it; the route list is not what to change.',
    );
    expect(answer('/mission/', undefined)).toBe('/mission/ gives no answer. Look at the server.');
  });

  it('does not point at ENFORCED_ROUTES for a route that is not in it', () => {
    expect(answer('/p1/', 404)).toBe('/p1/ answers 404. The sitemap lists it, so the sitemap and the site disagree.');
  });

  it('refuses another page reached by a redirect', () => {
    expect(answer('/mission/', 200, `${site}/`)).toBe('/mission/ redirects to /, so its own page was not checked.');
    expect(answer('/mission/', 200, 'http://elsewhere.test/mission/')).toContain(
      'redirects to http://elsewhere.test/mission/',
    );
  });

  it.each(['?fallback=1', '?preview=1&view=other', '?'])(
    'refuses a redirect that changes only the query: %s',
    (suffix) => {
      expect(answer('/mission/', 200, `${site}/mission/${suffix}`)).toBe(
        `/mission/ redirects to /mission/${suffix}, so its own page was not checked.`,
      );
    },
  );

  it.each(['#other', '#'])('accepts the page with a fragment of its own: %s', (suffix) => {
    expect(answer('/mission/', 200, `${site}/mission/${suffix}`)).toBeNull();
  });

  it.each([
    ['/other/#section', '/other/'],
    ['/mission/?view=other#section', '/mission/?view=other'],
  ])('refuses another path or query, with or without a fragment: %s', (final, target) => {
    expect(answer('/mission/', 200, `${site}${final}`)).toBe(
      `/mission/ redirects to ${target}, so its own page was not checked.`,
    );
  });

  it.each([
    ['reports no answer when status is missing', undefined, `${site}/mission/`],
    ['rejects a missing final URL even when the status is 200', 200, undefined],
    ['reports no answer when both status and final URL are missing', undefined, undefined],
  ] as const)('%s', (_name, status, finalUrl) => {
    expect(routeAnswerProblem('/mission/', status, finalUrl, site)).toBe(
      '/mission/ gives no answer. Look at the server.',
    );
  });
});

describe('navigateGatedRoute — both live gates use the loaded browser address', () => {
  it.each([
    ['http://site.test/mission/', 'http://site.test/other/'],
    ['http://site.test/mission/', 'http://site.test/mission/?fallback=1'],
    ['http://site.test/other/', 'http://site.test/mission/'],
    ['http://site.test/mission/?fallback=1', 'http://site.test/mission/'],
  ])('rejects a changed response or browser address (%s, %s)', async (responseUrl, browserUrl) => {
    const page = {
      goto: vi.fn().mockResolvedValue({ status: () => 200, url: () => responseUrl }),
      url: () => browserUrl,
      waitForTimeout: vi.fn().mockResolvedValue(undefined),
      waitForLoadState: vi.fn().mockResolvedValue(undefined),
      on: vi.fn(),
    };
    const target = responseUrl !== 'http://site.test/mission/' ? responseUrl : browserUrl;
    const problem = await navigateGatedRoute(page, '/mission/', 'http://site.test');
    expect(problem).toBe(
      `/mission/ redirects to ${target.slice('http://site.test'.length)}, so its own page was not checked.`,
    );
    expect(page.goto).toHaveBeenCalledWith('http://site.test/mission/', { waitUntil: 'load' });
  });

  // A page whose network wait ends as given; the address changes during that wait.
  const movingPage = (ending: Error | null) => {
    let address = 'http://site.test/mission/';
    return {
      goto: vi.fn().mockResolvedValue({ status: () => 200, url: () => 'http://site.test/mission/' }),
      url: () => address,
      waitForTimeout: vi.fn().mockResolvedValue(undefined),
      waitForLoadState: vi.fn(async () => {
        address = 'http://site.test/other/';
        if (ending) throw ending;
      }),
      on: vi.fn(),
    };
  };
  const timeout = () => Object.assign(new Error('Timeout'), { name: 'TimeoutError' });

  // A page that asks for these while it loads; the ones marked ended or failed are over before the limit.
  const askingPage = (quiet: boolean, asked: { url: string; type?: string; end?: 'requestfinished' | 'requestfailed' }[]) => {
    const listeners: Record<string, (request: unknown) => void> = {};
    return {
      on: vi.fn((event: string, listener: (request: unknown) => void) => {
        listeners[event] = listener;
      }),
      goto: vi.fn(async () => {
        for (const one of asked) {
          const request = { url: () => one.url, resourceType: () => one.type ?? 'script' };
          listeners.request?.(request);
          if (one.end) listeners[one.end]?.(request);
        }
        return { status: () => 200, url: () => 'http://site.test/mission/' };
      }),
      url: () => 'http://site.test/mission/',
      waitForTimeout: vi.fn().mockResolvedValue(undefined),
      waitForLoadState: vi.fn(async () => {
        if (!quiet) throw timeout();
      }),
    };
  };
  const problemOf = (page: ReturnType<typeof askingPage>) =>
    navigateGatedRoute(page as never, '/mission/', 'http://site.test');

  it('names what is still open at the limit, without its query, and not what ended or an EventSource', async () => {
    const page = askingPage(false, [
      { url: 'http://site.test/done.js', end: 'requestfinished' },
      { url: 'http://site.test/broken.js', end: 'requestfailed' },
      { url: 'http://site.test/events', type: 'eventsource' },
      { url: 'http://site.test/a.ts?token=secret' },
      { url: 'http://site.test/b.ts' },
    ]);
    expect(await problemOf(page)).toBe(
      '/mission/ was still loading at the limit: http://site.test/a.ts, http://site.test/b.ts',
    );
  });

  it.each([
    ['only an EventSource is open at the limit', false, 'eventsource'],
    ['the network got quiet', true, 'script'],
  ])('passes when %s', async (_name, quiet, type) => {
    expect(await problemOf(askingPage(quiet, [{ url: 'http://site.test/events', type }]))).toBeNull();
  });

  it.each([
    ['the network gets quiet', null],
    ['the network is still busy at the limit', timeout()],
  ])('reads the browser address after both waits, when %s', async (_name, ending) => {
    const page = movingPage(ending);
    expect(await navigateGatedRoute(page, '/mission/', 'http://site.test')).toBe(
      '/mission/ redirects to /other/, so its own page was not checked.',
    );
    expect(page.waitForTimeout).toHaveBeenCalledWith(ROUTE_SETTLE_MS);
    expect(page.waitForLoadState).toHaveBeenCalledWith('networkidle', { timeout: ROUTE_QUIET_LIMIT_MS });
  });

  it('does not swallow another error of the network wait', async () => {
    await expect(
      navigateGatedRoute(movingPage(new Error('page closed')), '/mission/', 'http://site.test'),
    ).rejects.toThrow('page closed');
  });
});

describe('parseSitemap — entry fields and document closure', () => {
  const entry = '<url><loc>https://example.test/mission/</loc></url>';

  it('rejects unexpected fields inside a sitemap entry', () => {
    const unknown = '<url><loc>https://example.test/other/</loc><unexpected>value</unexpected></url>';
    expect(() => parseSitemap(`<urlset>${entry}${unknown}</urlset>`, 'fixture')).toThrow('has a broken entry (entry 2, line 1');
  });

  it.each(['', '<html></html>', `<urlset>${entry}`, `<urlset>${entry}123456789`])(
    'rejects an empty, non-sitemap or cut-off document with the specific diagnostic: %s',
    (xml) => {
      expect(() => parseSitemap(xml, 'fixture')).toThrow('is empty, not a sitemap or cut off');
    },
  );
});

// The read is synchronous, so the site it reads has to run in its own process. The first path segment
// of the origin picks the answer.
const SITEMAP_SERVER = `
const entry = (i) => '<url><loc>https://example.test/p' + i + '/</loc></url>';
const wrap = (body) => '<?xml version="1.0"?><urlset>' + body + '</urlset>';
const many = (n) => wrap(Array.from({ length: n }, (_, i) => entry(i)).join(''));
const second = (bad) => wrap(entry(1) + bad + entry(3));
const P2 = 'https://example.test/p2/';
require('node:http').createServer((req, res) => {
  const kind = req.url.split('/')[1];
  if (kind === 'big') return res.end(wrap(Array.from({ length: 30000 }, (_, i) => entry(i)).join('')));
  if (kind === 'error') { res.statusCode = 500; return res.end('boom'); }
  if (kind === 'empty') return res.end('');
  if (kind === 'no-entries') return res.end(wrap(''));
  if (kind === 'html') return res.end('<!doctype html><title>not a sitemap</title>');
  if (kind === 'cut') return res.end(wrap(entry(1)).slice(0, -12));
  if (kind === 'one') return res.end(wrap(entry(1)));
  if (kind === 'most') return res.end(many(50000));
  if (kind === 'too-many') return res.end(many(50001));
  if (kind === 'dated') return res.end(wrap('\\n  <url>\\n    <loc>' + P2 + '</loc>\\n    <lastmod>2026-12-25</lastmod>\\n  </url>\\n'));
  if (kind === 'open-loc') return res.end(second('<url><loc>' + P2 + '<lastmod>2026-12-25</lastmod></url>'));
  if (kind === 'open-url') return res.end(wrap(entry(1) + '<url><loc>' + P2 + '</loc>'));
  if (kind === 'loose') return res.end(second('<loc>' + P2 + '</loc>'));
  if (kind === 'two') return res.end(second('<url><loc>' + P2 + '</loc><loc>' + P2 + '</loc></url>'));
  if (kind === 'none') return res.end(second('<url><lastmod>2026-12-25</lastmod></url>'));
  if (kind === 'relative') return res.end(second('<url><loc>p2</loc></url>'));
  if (kind === 'line') return res.end(wrap('\\n<url>\\n<loc>' + P2 + '</loc>\\n</url>\\n<url>\\n<loc>' + P2 + '\\n</url>'));
  res.writeHead(200, { 'content-length': 5000 });
  res.write(wrap(entry(1)), () => res.destroy());
}).listen(0, '127.0.0.1', function () { console.log(this.address().port); });
`;

describe('reading the live sitemap', () => {
  let server: ChildProcess;
  let site = '';

  beforeAll(async () => {
    server = spawn(process.execPath, ['-e', SITEMAP_SERVER], { stdio: ['ignore', 'pipe', 'inherit'] });
    const port = await new Promise<string>((resolve) => server.stdout!.once('data', (d) => resolve(String(d).trim())));
    site = `http://127.0.0.1:${port}`;
  });

  afterAll(() => {
    server.kill();
  });

  it('reads a sitemap over 1 MiB', () => {
    expect(fetchSitemapPaths(`${site}/big`)).toHaveLength(30000);
  });

  it('reads an entry with a date, laid out over several lines', () => {
    expect(fetchSitemapPaths(`${site}/dated`)).toEqual(['/p2/']);
  });

  it.each([
    ['an entry without </loc>', 'open-loc', 'has a broken entry (entry 2, line 1'],
    ['an entry without </url>', 'open-url', 'has a broken entry (entry 2,'],
    ['an address outside an entry', 'loose', 'has a broken entry (entry 2,'],
    ['an entry with two addresses', 'two', 'has an entry with 2 addresses instead of one (entry 2,'],
    ['an entry with no address', 'none', 'has an entry with 0 addresses instead of one (entry 2,'],
    ['an address that is no path', 'relative', 'has an entry without a usable address (entry 2,'],
    ['a broken entry further down', 'line', 'has a broken entry (entry 2, line 5'],
  ])('fails, with the place, on %s', (_name, kind, message) => {
    expect(() => fetchSitemapPaths(`${site}/${kind}`)).toThrow(message);
  });

  it('takes 50,000 entries and stops at one more', () => {
    expect(fetchSitemapPaths(`${site}/most`)).toHaveLength(50000);
    expect(() => fetchSitemapPaths(`${site}/too-many`)).toThrow('lists more than 50000 pages');
  });

  it('fails loudly over the read limit, without a shortened list', () => {
    expect(() => fetchSitemapPaths(`${site}/big`, 1024)).toThrow('over the read limit of 1024 bytes');
  });

  it('measures every enforced route even when the sitemap lists one page', () => {
    const routes = gatedRoutes(`${site}/one`);
    expect(routes).toEqual(expect.arrayContaining(['/p1/', ...ENFORCED_ROUTES]));
    expect(routes).toHaveLength(ENFORCED_ROUTES.size + 1);
  });

  it('reads the local site without a proxy', () => {
    const args = sitemapCurlArgs('http://localhost:8080/sitemap.xml');
    expect(args[args.indexOf('--noproxy') + 1]).toBe('*');
    vi.stubEnv('http_proxy', 'http://127.0.0.1:1');
    vi.stubEnv('no_proxy', '');
    try {
      expect(fetchSitemapPaths(`${site}/one`)).toEqual(['/p1/']);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('says that curl is missing', () => {
    vi.stubEnv('PATH', '/nonexistent');
    try {
      expect(() => fetchSitemapPaths(`${site}/one`)).toThrow(/could not read .*: curl was not found on PATH/);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('says that the host is unknown', () => {
    expect(() => fetchSitemapPaths('http://no-such-host.invalid')).toThrow(/could not read .*: unknown host/);
  });

  it.each([
    ['an HTTP error', 'error', 'could not read'],
    ['an empty answer', 'empty', 'is empty, not a sitemap or cut off'],
    ['a sitemap without entries', 'no-entries', 'lists no page'],
    ['a page that is not a sitemap', 'html', 'is empty, not a sitemap or cut off'],
    ['a cut-off sitemap', 'cut', 'is empty, not a sitemap or cut off'],
    ['a dropped transfer', 'dropped', 'could not read'],
  ])('fails loudly when a running site answers with %s', (_name, kind, message) => {
    expect(() => fetchSitemapPaths(`${site}/${kind}`)).toThrow(message);
    expect(() => gatedRoutes(`${site}/${kind}`)).toThrow(message);
  });

  it('falls back to the enforced routes where no site is running, and says so', async () => {
    const port = await new Promise<number>((resolve) => {
      const probe = createServer();
      probe.listen(0, '127.0.0.1', () => {
        const free = (probe.address() as AddressInfo).port;
        probe.close(() => resolve(free));
      });
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(gatedRoutes(`http://127.0.0.1:${port}`)).toEqual([...ENFORCED_ROUTES]);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('no site at'));
    } finally {
      warn.mockRestore();
    }
  });
});
