import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type AddressInfo } from 'node:net';
import {
  ALWAYS_GROUPED,
  ALWAYS_LISTED,
  deriveScopeCRoutes,
  fetchSitemapPaths,
  gatedRoutes,
  sitemapCurlArgs,
  routeAnswerProblem,
  navigateGatedRoute,
  failedRequestLine,
  ROUTE_SETTLE_MS,
  ROUTE_QUIET_LIMIT_MS,
  parseSitemap,
  WARN_ROUTES,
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

  it.each(['/plugs/parity/', '/plugs/parity', '/research/design-references/', '/research/design-references'])(
    'checks a page with a template of its own beside the detail page of its group, not in its place: %s',
    (own) => {
      const group = own.split('/')[1];
      expect(deriveScopeCRoutes([own, `/${group}/zz/`])).toEqual([`/${group}/${own.split('/')[2]}/`, `/${group}/zz/`]);
    },
  );

  it.each(['/capabilities/adapters//', '/capabilities//adapters/', '/blocks//', '//'])(
    'leaves out a path with an empty segment: %s',
    (malformed) => {
      expect(deriveScopeCRoutes([malformed, '/capabilities/adapters/ui/', '/blocks/zoom/']))
        .toEqual(['/blocks/zoom/', '/capabilities/adapters/ui/']);
      expect(deriveScopeCRoutes([malformed])).toEqual([]);
    },
  );

  it('checks one page of each template under /capabilities/', () => {
    expect(deriveScopeCRoutes(['/capabilities/anchor/', '/capabilities/zoom/', '/capabilities/adapters/face/', '/capabilities/adapters/ui']))
      .toEqual(['/capabilities/adapters/face/', '/capabilities/anchor/']);
  });

  it('ignores non-absolute / empty entries', () => {
    expect(deriveScopeCRoutes(['', 'https://x.dev/y', '/ok/'])).toEqual(['/ok/']);
  });
});

// That a violation fails the run on such a route is tested in page-violations.test.ts.
it('a violation fails the run on every route: none has opted out (#2379)', () => {
  expect([...WARN_ROUTES]).toEqual([]);
});

// Written out here a second time on purpose: taking a page off the list must be a decision, not a slip.
it('the sitemap must list these 28 index surfaces', () => {
  expect([...ALWAYS_LISTED].sort()).toEqual([
    '/', '/adapters/', '/author/', '/backlog/', '/backlog/resolved/', '/blocks/', '/capabilities/', '/compat/',
    '/conformance/', '/demos/', '/design-systems/', '/governance/', '/intents/', '/mission/', '/module-resolution/',
    '/plugs/', '/presets/', '/privacy/', '/project-lifecycle/', '/protocols/', '/research/', '/resources/', '/rules/',
    '/semantics/', '/specs/', '/states/', '/validation-rules/', '/web-contexts/',
  ]);
});

it('the sitemap must have a detail page in these 17 groups', () => {
  expect([...ALWAYS_GROUPED].sort()).toEqual([
    '/adapters/', '/assets/', '/backlog/', '/blocks/', '/capabilities/', '/capabilities/adapters/', '/cases/', '/demos/',
    '/governance/', '/intents/', '/plugs/', '/projects/', '/research/', '/resources/', '/rules/', '/specs/', '/states/',
  ]);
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

  it.each([404, 410])('says that the sitemap and the site disagree when a page is gone (%i)', (status) => {
    expect(answer('/p1/', status)).toBe(`/p1/ answers ${status}. The sitemap lists it, so the sitemap and the site disagree.`);
  });

  it('does not advise the route list when the site fails or gives no answer', () => {
    expect(answer('/mission/', 500)).toBe(
      '/mission/ answers 500. The site failed to serve it; the route list is not what to change.',
    );
    expect(answer('/mission/', undefined)).toBe('/mission/ gives no answer. Look at the server.');
  });

  it('refuses another page reached by a redirect', () => {
    expect(answer('/mission/', 200, `${site}/`)).toBe('/mission/ redirects to /, so its own page was not checked.');
    expect(answer('/mission/', 200, 'http://elsewhere.test/mission/')).toContain(
      'redirects to http://elsewhere.test/mission/',
    );
  });

  it.each(['?fallback=1', '?t=zz&view=other', '?'])(
    'refuses a redirect that changes only the query, without printing it: %s',
    (suffix) => {
      expect(answer('/mission/', 200, `${site}/mission/${suffix}`)).toBe(
        '/mission/ redirects to /mission/ with a query, so its own page was not checked.',
      );
    },
  );

  it('leaves out the query of an address on another origin too', () => {
    expect(answer('/mission/', 200, 'http://elsewhere.test/in/?t=zz#top')).toBe(
      '/mission/ redirects to http://elsewhere.test/in/ with a query, so its own page was not checked.',
    );
  });

  it.each(['#other', '#'])('accepts the page with a fragment of its own: %s', (suffix) => {
    expect(answer('/mission/', 200, `${site}/mission/${suffix}`)).toBeNull();
  });

  it.each([
    ['/other/#section', '/other/'],
    ['/mission/?view=other#section', '/mission/ with a query'],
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
      on: vi.fn(),
    };
    const target = responseUrl !== 'http://site.test/mission/' ? responseUrl : browserUrl;
    const problem = await navigateGatedRoute(page, '/mission/', 'http://site.test');
    expect(problem).toBe(
      `/mission/ redirects to ${target.slice('http://site.test'.length).replace('?fallback=1', ' with a query')}, ` +
        'so its own page was not checked.',
    );
    expect(page.goto).toHaveBeenCalledWith('http://site.test/mission/', { waitUntil: 'load' });
  });

  it('reads the browser address after the waits', async () => {
    let address = 'http://site.test/mission/';
    const page = {
      goto: vi.fn().mockResolvedValue({ status: () => 200, url: () => 'http://site.test/mission/' }),
      url: () => address,
      waitForTimeout: vi.fn(async () => {
        address = 'http://site.test/other/';
      }),
      on: vi.fn(),
    };
    expect(await navigateGatedRoute(page, '/mission/', 'http://site.test')).toBe(
      '/mission/ redirects to /other/, so its own page was not checked.',
    );
    expect(page.waitForTimeout).toHaveBeenCalledWith(ROUTE_SETTLE_MS);
  });

  it.each(['//other.test/', '/\\other.test/', 'http://other.test/', '//who:zz@other.test/?t=zz#zz', '/\t/who:zz@other.test/'])(
    'does not open an address on another host: %s',
    async (path) => {
      const page = { goto: vi.fn(), url: vi.fn(), waitForTimeout: vi.fn(), on: vi.fn() };
      const problem = await navigateGatedRoute(page, path, 'http://site.test');
      expect(problem).toContain('is no page of http://site.test, so it was not opened.');
      expect(problem).not.toContain('zz');
      expect(page.goto).not.toHaveBeenCalled();
    },
  );
});

describe('navigateGatedRoute — the wait for a quiet network', () => {
  // The limit is read from the clock, so the clock is the tests' own.
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  type Asked = { url: string; type?: string };
  type Step = [at: number, event: 'request' | 'requestfinished' | 'requestfailed', asked: Asked];

  // A page on which these happen, each so many milliseconds after it is opened.
  const askingPage = (steps: Step[], address = 'http://site.test/mission/') => {
    const listeners: Record<string, (request: unknown) => void> = {};
    const requests = new Map<Asked, unknown>();
    let passed = 0;
    let done = 0;
    const play = () => {
      for (; done < steps.length && steps[done][0] <= passed; done++) {
        const [, event, asked] = steps[done];
        if (!requests.has(asked)) requests.set(asked, { url: () => asked.url, resourceType: () => asked.type ?? 'script' });
        listeners[event]?.(requests.get(asked));
      }
    };
    return {
      on: vi.fn((event: string, listener: (request: unknown) => void) => {
        listeners[event] = listener;
      }),
      goto: vi.fn(async () => {
        play();
        return { status: () => 200, url: () => address };
      }),
      url: () => address,
      waitForTimeout: vi.fn(async (ms: number) => {
        vi.advanceTimersByTime(ms);
        passed += ms;
        play();
      }),
    };
  };
  const problemOf = (page: ReturnType<typeof askingPage>) =>
    navigateGatedRoute(page as never, '/mission/', 'http://site.test');
  const named = (name: string) => `/mission/ was still loading at the limit: http://site.test/${name}`;

  it('names what is still open at the limit, bare, and not what ended or an EventSource', async () => {
    const done = { url: 'http://site.test/done.js' };
    const broken = { url: 'http://site.test/broken.js' };
    const page = askingPage([
      [0, 'request', done],
      [0, 'requestfinished', done],
      [0, 'request', broken],
      [0, 'requestfailed', broken],
      [0, 'request', { url: 'http://site.test/events', type: 'eventsource' }],
      [0, 'request', { url: 'http://who:zz@site.test/a.ts?t=zz#zz' }],
      [0, 'request', { url: 'http://site.test/b.ts' }],
    ]);
    expect(await problemOf(page)).toBe(`${named('a.ts')}, http://site.test/b.ts`);
  });

  it('names the page itself bare too', async () => {
    const page = askingPage([[0, 'request', { url: 'http://site.test/b.ts' }]], 'http://site.test/mission/?t=zz');
    expect(await navigateGatedRoute(page as never, '/mission/?t=zz', 'http://site.test')).toBe(named('b.ts'));
  });

  it.each([
    ['nothing was asked', []],
    ['only an EventSource is open', [[0, 'request', { url: 'http://site.test/events', type: 'eventsource' }]] as Step[]],
  ])('waits no longer than the settle time when %s', async (_name, steps: Step[]) => {
    const page = askingPage(steps);
    expect(await problemOf(page)).toBeNull();
    expect(page.waitForTimeout).toHaveBeenCalledTimes(1);
  });

  const first = { url: 'http://site.test/first.js' };
  const next = { url: 'http://site.test/next.js' };
  it.each([
    ['passes a request that ends', [[100, 'request', first], [900, 'requestfinished', first]] as Step[], null],
    ['names one that never ends', [[100, 'request', first]] as Step[], named('first.js')],
    [
      'names one that starts just after another ended',
      // Past the first 500 ms of waiting, so that only the end of the first request can start the quiet time.
      [[100, 'request', first], [1300, 'requestfinished', first], [1500, 'request', next]] as Step[],
      named('next.js'),
    ],
  ])('wants a fresh quiet time, and %s', async (_name, steps, expected) => {
    expect(await problemOf(askingPage(steps))).toBe(expected);
  });

  it('fails a page that never has the quiet time, also with nothing open at the limit', async () => {
    // A short request every 300 ms, for longer than the limit.
    const steps = Array.from({ length: 60 }, (_, i): Step[] => {
      const asked = { url: `http://site.test/poll/${i}` };
      return [[i * 300, 'request', asked], [i * 300, 'requestfinished', asked]];
    }).flat();
    expect(await problemOf(askingPage(steps))).toBe(
      '/mission/ was still asking at the limit, with no 500 ms without a request.',
    );
  });

  it('passes on an error of the navigation with a bare address, as the same kind of error', async () => {
    const page = askingPage([]);
    page.goto.mockRejectedValue(
      Object.assign(new Error('page.goto: Timeout\nnavigating to "http://who:zz@site.test/in/?t=zz#zz"'), {
        name: 'TimeoutError',
      }),
    );
    const error = (await problemOf(page).catch((thrown: Error) => thrown)) as Error;
    expect(error.name).toBe('TimeoutError');
    expect(error.message).toContain('navigating to "http://site.test/in/');
    expect(error.message).not.toContain('zz');
  });
});

describe('every message of the module prints an address bare', () => {
  // A login, a query and a fragment: none of them may be printed.
  const dirty = 'http://who:zz@site.test/in/?t=zz#zz';
  const bare = (message: string | null) => {
    expect(message).not.toContain('zz');
    expect(message).not.toContain('who');
    return message;
  };

  it('in what it says about an answer', () => {
    const path = '/mission/?t=zz#zz';
    expect(bare(routeAnswerProblem(path, undefined, undefined, dirty))).toBe('/mission/ gives no answer. Look at the server.');
    for (const status of [302, 404, 500]) {
      expect(bare(routeAnswerProblem(path, status, dirty, dirty))).toContain(`/mission/ answers ${status}`);
    }
    expect(bare(routeAnswerProblem(dirty, 200, dirty, 'http://site.test'))).toBe(
      'http://site.test/in/ redirects to http://site.test/in/ with a query, so its own page was not checked.',
    );
  });

  it.each([
    ['is empty, not a sitemap or cut off', '<html></html>'],
    ['lists no page', '<urlset></urlset>'],
    ['has a broken entry (entry 1, line 1)', '<urlset><url><loc>http://who:zz@site.test/?t=zz</loc></urlset>'],
    ['has an address with an XML escape', '<urlset><url><loc>http://who:zz@site.test/?a=zz&amp;b=zz</loc></url></urlset>'],
    ['without a usable address', '<urlset><url><loc>who?t=zz</loc></url></urlset>'],
    ['lists more than', `<urlset>${'<url><loc>http://site.test/</loc></url>'.repeat(50001)}</urlset>`],
  ])('in what it says about a file: %s', (message, xml) => {
    let thrown = '';
    try {
      parseSitemap(xml, dirty);
    } catch (error) {
      thrown = (error as Error).message;
    }
    expect(bare(thrown)).toContain(message);
  });

  it('in the line the smoke gate keeps of a failed request', () => {
    expect(bare(failedRequestLine('script', dirty, 'net::ERR_FAILED'))).toBe(
      '[script] http://site.test/in/ — net::ERR_FAILED',
    );
    expect(failedRequestLine('script', 'http://site.test/a.js')).toBe('[script] http://site.test/a.js — failed');
  });

  it('gives the line of a fault far down a file', () => {
    expect(() => parseSitemap(`<urlset>${'\n'.repeat(1_000_000)}<url></urlset>`, 'fixture')).toThrow('(entry 1, line 1000001)');
  });
});

describe('parseSitemap — entry fields and document closure', () => {
  const entry = '<url><loc>https://example.test/mission/</loc></url>';

  // The template writes whole addresses. A tab between two slashes is no different from any other such text.
  it.each(['/in/?t=zz', '/\t/other.test/', '//other.test/'])('refuses an address without a scheme: %j', (address) => {
    expect(() => parseSitemap(`<urlset>${entry}<url><loc>${address}</loc></url></urlset>`, 'fixture')).toThrow(
      'has an entry without a usable address (entry 2, line 1',
    );
  });

  it('refuses an address with an XML escape, which would name another page if taken as it stands', () => {
    const escaped = '<url><loc>https://example.test/research&amp;development/</loc></url>';
    expect(() => parseSitemap(`<urlset>${entry}${escaped}</urlset>`, 'fixture')).toThrow(
      'has an address with an XML escape, which is not read (entry 2, line 1',
    );
  });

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
  if (kind === 'whole' || kind === 'hollow') {
    const gone = kind === 'whole' ? [] : ['/backlog/', '/plugs/', '/research/', '/rules/'];
    const groups = ${JSON.stringify(ALWAYS_GROUPED)}.filter((g) => !gone.includes(g));
    const own = ['/plugs/parity/', '/research/design-references/'];
    const listed = ${JSON.stringify(ALWAYS_LISTED)}.concat(own, groups.map((g) => g + 'z/'));
    return res.end(wrap(listed.map((p) => '<url><loc>https://example.test' + p + '</loc></url>').join('') + entry(1)));
  }
  if (kind === 'bare') {
    const groups = ${JSON.stringify(ALWAYS_GROUPED)}.filter((g) => !['/adapters/', '/backlog/', '/capabilities/', '/plugs/'].includes(g));
    const listed = ${JSON.stringify(ALWAYS_LISTED)}.map((p) => (p === '/backlog/resolved/' ? '/backlog/resolved' : p))
      .concat('/plugs/parity', groups.map((g) => g + 'z/'));
    return res.end(wrap(listed.map((p) => '<url><loc>https://example.test' + p + '</loc></url>').join('')));
  }
  if (kind === 'nameless') {
    const pages = ${JSON.stringify(ALWAYS_GROUPED)}.map((g) => (g === '/capabilities/adapters/' ? g + '/' : g + 'z/'));
    return res.end(wrap(${JSON.stringify(ALWAYS_LISTED)}.concat(pages).map((p) => '<url><loc>https://example.test' + p + '</loc></url>').join('')));
  }
  if (kind === 'one') return res.end(wrap(entry(1)));
  if (kind === 'most') return res.end(many(50000));
  if (kind === 'too-many') return res.end(many(50001));
  if (kind === 'dated') return res.end(wrap('\\n  <url>\\n    <loc>' + P2 + '</loc>\\n    <lastmod>2026-12-25</lastmod>\\n  </url>\\n'));
  if (kind === 'open-loc') return res.end(second('<url><loc>' + P2 + '<lastmod>2026-12-25</lastmod></url>'));
  if (kind === 'open-url') return res.end(wrap(entry(1) + '<url><loc>' + P2 + '</loc>'));
  if (kind === 'loose') return res.end(second('<loc>' + P2 + '</loc>'));
  if (kind === 'two') return res.end(second('<url><loc>' + P2 + '</loc><loc>' + P2 + '</loc></url>'));
  if (kind === 'none') return res.end(second('<url><lastmod>2026-12-25</lastmod></url>'));
  if (kind === 'two-dates') return res.end(second('<url><loc>' + P2 + '</loc><lastmod>x</lastmod><lastmod>x</lastmod></url>'));
  if (kind === 'date-first') return res.end(second('<url><lastmod>x</lastmod><loc>' + P2 + '</loc></url>'));
  if (kind === 'priority') return res.end(second('<url><loc>' + P2 + '</loc><priority>1</priority></url>'));
  if (kind === 'host') return res.end(second('<url><loc>https://example.test//other.test/</loc></url>'));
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
    ['an entry with two addresses', 'two', 'has a broken entry (entry 2,'],
    ['an entry with no address', 'none', 'has a broken entry (entry 2,'],
    ['a date written twice', 'two-dates', 'has a broken entry (entry 2,'],
    ['a date before the address', 'date-first', 'has a broken entry (entry 2,'],
    ['a field the template does not write', 'priority', 'has a broken entry (entry 2,'],
    ['an address that starts with a host', 'host', 'has an entry without a usable address (entry 2,'],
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

  it('measures what the sitemap lists', () => {
    // In two groups the page with its own template sorts first: it is checked, and so is the group's own page.
    const own = ['/plugs/parity/', '/research/design-references/'];
    const detail = ALWAYS_GROUPED.map((group) => `${group}z/`);
    expect(gatedRoutes(`${site}/whole`)).toEqual([...ALWAYS_LISTED, ...own, ...detail, '/p1/'].sort());
  });

  // The archive /backlog/resolved/ and the two pages with their own template are in this sitemap too.
  it('names each group that has no detail page left', () => {
    expect(() => gatedRoutes(`${site}/hollow`)).toThrow('has no detail page under /backlog/, /plugs/, /research/, /rules/.');
  });

  // Here /backlog/resolved and /plugs/parity stand without the slash at the end, and /adapters/ has no page below it.
  // /capabilities/adapters/z/ is there, and does not stand for a page right under /capabilities/.
  it('does not take an archive, a page with its own template or a bare slash for a detail page', () => {
    expect(() => gatedRoutes(`${site}/bare`)).toThrow('has no detail page under /adapters/, /backlog/, /capabilities/, /plugs/.');
  });

  // Otherwise /capabilities/adapters// would stand for its group, and no page of that group would be checked.
  it('fails on an address with an empty part, and does not leave it out', () => {
    const entry = ALWAYS_LISTED.length + ALWAYS_GROUPED.indexOf('/capabilities/adapters/') + 1;
    expect(() => gatedRoutes(`${site}/nameless`)).toThrow(`has an entry without a usable address (entry ${entry},`);
  });

  it('fails when a well-formed sitemap lacks an index surface that is always there', () => {
    expect(() => gatedRoutes(`${site}/one`)).toThrow('does not list /, /intents/');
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

  it.each([
    ['could not read', 'error'],
    ['is over the read limit', 'big'],
    ['is empty, not a sitemap or cut off', 'cut'],
  ])('prints a bare address when the read fails: %s', (message, kind) => {
    const origin = `${site.replace('//', '//who:zz@')}/${kind}/x?t=zz#zz`;
    let thrown = '';
    try {
      fetchSitemapPaths(origin, 1024);
    } catch (error) {
      thrown = (error as Error).message;
    }
    expect(thrown).toContain(message);
    expect(thrown).not.toContain('zz');
  });

  it('prints a bare address when there is no site, the host is unknown or curl is missing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const messages: string[] = [];
    const read = (origin: string) => {
      try {
        fetchSitemapPaths(origin);
      } catch (error) {
        messages.push((error as Error).message);
      }
    };
    try {
      read('http://who:zz@127.0.0.1:1/?t=zz#zz');
      read('http://who:zz@no-such-host.invalid/?t=zz#zz');
      vi.stubEnv('PATH', '/nonexistent');
      read('http://who:zz@site.test/?t=zz#zz');
      messages.push(...warn.mock.calls.map(([message]) => String(message)));
    } finally {
      vi.unstubAllEnvs();
      warn.mockRestore();
    }
    expect(messages).toHaveLength(3);
    for (const message of messages) expect(message).not.toContain('zz');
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

  it('fails where no site is running', async () => {
    const port = await new Promise<number>((resolve) => {
      const probe = createServer();
      probe.listen(0, '127.0.0.1', () => {
        const free = (probe.address() as AddressInfo).port;
        probe.close(() => resolve(free));
      });
    });
    expect(() => gatedRoutes(`http://127.0.0.1:${port}`)).toThrow('[a11y routes] could not read');
  });
});
