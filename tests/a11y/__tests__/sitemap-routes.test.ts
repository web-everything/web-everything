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
  it('accepts 200 and 304', () => {
    expect(routeAnswerProblem('/mission/', 200)).toBeNull();
    expect(routeAnswerProblem('/mission/', 304)).toBeNull();
  });

  it('names the route, the answer and the line to change', () => {
    expect(routeAnswerProblem('/mission/', 404)).toBe(
      '/mission/ answers 404. If the page was removed or renamed on purpose, change its line in ' +
        'ENFORCED_ROUTES in tests/a11y/sitemap-routes.ts.',
    );
    expect(routeAnswerProblem('/mission/', 500)).toContain('/mission/ answers 500.');
    expect(routeAnswerProblem('/mission/', undefined)).toContain('/mission/ gives no answer.');
  });

  it('does not point at ENFORCED_ROUTES for a route that is not in it', () => {
    expect(routeAnswerProblem('/p1/', 404)).toBe('/p1/ answers 404. The sitemap lists it, so the sitemap and the site disagree.');
  });
});

// The read is synchronous, so the site it reads has to run in its own process. The first path segment
// of the origin picks the answer.
const SITEMAP_SERVER = `
const entry = (i) => '<url><loc>https://example.test/p' + i + '/</loc></url>';
const wrap = (body) => '<?xml version="1.0"?><urlset>' + body + '</urlset>';
require('node:http').createServer((req, res) => {
  const kind = req.url.split('/')[1];
  if (kind === 'big') return res.end(wrap(Array.from({ length: 30000 }, (_, i) => entry(i)).join('')));
  if (kind === 'error') { res.statusCode = 500; return res.end('boom'); }
  if (kind === 'empty') return res.end('');
  if (kind === 'no-entries') return res.end(wrap(''));
  if (kind === 'html') return res.end('<!doctype html><title>not a sitemap</title>');
  if (kind === 'cut') return res.end(wrap(entry(1)).slice(0, -12));
  if (kind === 'one') return res.end(wrap(entry(1)));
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
    ['an HTTP error', 'error'],
    ['an empty answer', 'empty'],
    ['a sitemap without entries', 'no-entries'],
    ['a page that is not a sitemap', 'html'],
    ['a cut-off sitemap', 'cut'],
    ['a dropped transfer', 'dropped'],
  ])('fails loudly when a running site answers with %s', (_name, kind) => {
    expect(() => fetchSitemapPaths(`${site}/${kind}`)).toThrow('[a11y routes]');
    expect(() => gatedRoutes(`${site}/${kind}`)).toThrow('[a11y routes]');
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
