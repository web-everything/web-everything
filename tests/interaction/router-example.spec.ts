import { expect, test, type Page } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// The rules of the Router page, tried on the example that the page shows
// (src/_includes/block-descriptions/router-example/). The fixture stands at every address of the test site.
const FIXTURE = 'tests/interaction/fixtures/router-example.html';
const EXAMPLE = 'src/_includes/block-descriptions/router-example';

const errors = new WeakMap<Page, string[]>();

async function open(page: Page, address = '/app/a', { two = false, alone = false, css = '' } = {}) {
  const found: string[] = [];
  errors.set(page, found);
  page.on('console', (message) => { if (['error', 'warning'].includes(message.type()) && /^\[router\]/i.test(message.text())) found.push(message.text()); });
  const body = readFileSync(FIXTURE, 'utf8').replace('</style>', `${css}</style>`);
  await page.route((url) => url.pathname.startsWith('/app/') || ['/', '/login'].includes(url.pathname), (route) => route.fulfill({ contentType: 'text/html', body }));
  if (two) await page.addInitScript(() => sessionStorage.setItem('two', 'yes'));
  if (alone) { // the browser does not bring the place back by itself, so that only the router's part is seen
    await page.addInitScript(() => {
      const called = new WeakSet();
      (window as any).NavigateEvent.prototype.scroll = function scroll() {
        if (called.has(this)) throw new DOMException('Called twice', 'InvalidStateError');
        called.add(this);
      };
    });
  }
  await page.goto(address);
  await page.waitForFunction(() => 't' in window && !!customElements.get('route-view'));
}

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
  await expect.poll(() => place(page)).toBe(top);
};
const place = (page: Page) => page.evaluate(() => Math.round(scrollY));
const read = (page: Page, name: string) => page.evaluate((key) => (window as any).t[key], name);
const views = (page: Page) => page.evaluate(() => (window as any).t.views());
const path = (page: Page) => page.evaluate(() => location.pathname + location.search + location.hash);
/** The state of the page that is shown, as route-change gives it. */
const state = (page: Page) => page.evaluate(() => (window as any).t.states.at(-1));
const waiting = (page: Page, count: number) => expect.poll(() => page.evaluate(() => (window as any).t.open.length)).toBe(count);
const shows = async (page: Page, ...names: string[]) => { await expect.poll(() => views(page)).toEqual(names); };
const ahead = (page: Page, address: string) => page.evaluate((to) => (document.querySelector('route-view') as any).prefetch(to), address);
const clear = (page: Page) => page.evaluate(() => (document.querySelector('route-view') as any).clearPrefetched());
const add = (page: Page, html: string) => page.evaluate((text) => { document.querySelector('route-view')!.insertAdjacentHTML('beforeend', text); }, html);
/** The label, id or tag of the element that has the focus. */
const focus = (page: Page) => page.evaluate(() => { const at = document.activeElement!; return at.getAttribute('aria-label') ?? (at.id || at.tagName); });
/** The guard "leave" is the page's own dialog; the spec answers it. */
const dialog = (page: Page) => page.evaluate(() => { const { t } = window as any; t.leave = t.askBeforeLeaving(t.wait); });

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
  await add(page, '<template route=""></template><template route="/app/(" route:guard="asked"></template><template route="/app/last"><h1>last</h1></template>');
  await go(page, '/app/last');
  await shows(page, 'last');
  expect(errors.get(page)!.length).toBe(2);
  expect(errors.get(page)![1]).toContain('its guard "asked" protects nothing');
});

test('the first load waits for the scripts of the page; a view added later starts, one taken away stops', async ({ page }) => {
  await page.addInitScript(() => { (window as any).prepare = (t: any) => { t.answer = () => false; document.addEventListener('DOMContentLoaded', () => { t.answer = () => true; }); }; });
  await open(page, '/app/asked');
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
      await expect.poll(() => place(page)).toBeGreaterThan(1000);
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
    await expect.poll(() => place(page)).toBe(300);
  });

  test('counts for the way back, for the state and for the place', async ({ page }) => {
    await open(page, '/app/a', { alone: true });
    await scroll(page, 300);
    await go(page, '/app/a#x');
    await page.evaluate(() => (window as any).navigation.updateCurrentEntry({ state: { n: 1 } }));
    await scroll(page, 900);
    await set(page, 'answer', '() => false');
    await go(page, '/app/asked');
    await expect.poll(() => path(page)).toBe('/app/a#x');
    await expect.poll(() => state(page)).toEqual({ n: 1 });
    await expect.poll(() => place(page)).toBe(900);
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
    await expect.poll(async () => (await read(page, 'events')).length).toBe(2);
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
  await expect.poll(() => errors.get(page)!.length).toBe(12);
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
  await router('navigate', `\n ht\ntp${(await page.evaluate(() => location.origin)).slice(4)}/app/a`); // read as the browser reads it
  await shows(page, 'a');
  const entries = () => page.evaluate(() => history.length);
  const before = await entries();
  await page.evaluate(() => { (document.querySelector('route-view') as any).navigate('/app/b', { replace: true }); });
  await shows(page, 'b');
  expect(await entries()).toBe(before);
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
  await expect.poll(() => errors.get(page)!.length).toBe(2);
  await expect.poll(() => path(page)).toBe('/app/leave');
  await shows(page, 'leave');
  expect(errors.get(page)!.join()).not.toContain('secret');
});

test('no message shows a query or a login', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const { t } = window as any;
    t.count = 0;
    t.answer = ({ query }: any) => {
      if (query.has('plain')) return 'mailto:secret@example.com';
      if (query.has('same')) return location.href.replace('//', '//secret@');
      t.count += 1;
      return `http://secret:secret@${location.host}/app/asked?secret=${t.count}`;
    };
  });
  for (const query of ['plain&secret', 'same&secret']) await go(page, `/app/asked?${query}`);
  await start(page, '/app/asked?secret');
  await page.waitForTimeout(100);
  expect(errors.get(page)!.length).toBeGreaterThan(1);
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
      await expect.poll(() => path(page), code).toBe('/app/a');
      await shows(page, 'a');
      expect(errors.get(page)!.length, code).toBe(before + 1);
    }
  });

  test('false goes back once, with query, hash and state, and is not reported', async ({ page }) => {
    await open(page);
    await go(page, '/app/b?q=1#x', { state: { n: 1 } });
    await scroll(page, 700);
    await set(page, 'answer', '() => false');
    await go(page, '/app/asked');
    await expect.poll(() => path(page)).toBe('/app/b?q=1#x');
    await expect.poll(() => state(page)).toEqual({ n: 1 });
    await shows(page, 'b');
    expect(await place(page)).toBe(700);
    expect(errors.get(page)).toEqual([]);
  });

  test('a refusal of the same path with another query goes back to the query shown', async ({ page }) => {
    await open(page, '/app/asked?q=one');
    await shows(page, 'asked');
    await set(page, 'answer', '(to) => to.query.get("q") === "one"');
    await go(page, '/app/asked?q=two');
    await expect.poll(() => path(page)).toBe('/app/asked?q=one');
    await shows(page, 'asked');
    expect((await read(page, 'asked')).at(-1)).toEqual(['/app/asked?q=one', '/app/asked']); // the guard still gets where the person was
  });

  test('on a first load a refusal shows nothing; a second refusal in a row clears the view', async ({ page }) => {
    await open(page, '/app/missing');
    await expect.poll(() => errors.get(page)!.length).toBe(1);
    await shows(page, '');
    await go(page, '/app/asked');
    await shows(page, 'asked');
    await set(page, 'answer', '() => false');
    await go(page, '/app/missing');
    await expect.poll(() => path(page)).toBe('/app/asked');
    await shows(page, '');
  });

  test('the page before is forgotten on the way back, so its own guard sends nobody round in circles', async ({ page }) => {
    await open(page, '/app/asked');
    await shows(page, 'asked');
    await set(page, 'answer', '(to) => (to.path === "/app/asked" ? "/app/missing" : false)');
    await start(page, '/app/missing');
    await shows(page, '');
    await page.waitForTimeout(50);
    expect((await read(page, 'asked')).length).toBe(2);
  });

  test('an inherited name is no guard', async ({ page }) => {
    await open(page);
    await add(page, '<template route="/app/odd" route:guard="toString"><h1>odd</h1></template>');
    await start(page, '/app/odd');
    await expect.poll(() => errors.get(page)!.length).toBe(1);
    await expect.poll(() => path(page)).toBe('/app/a');
  });

  /** Puts a value that is no function under a name. */
  const register = (page: Page, kind: 'guards' | 'loaders', name: string, value: unknown) => page.evaluate(async ([list, key, what, file]) => {
    (await import(file as string))[list as string][key as string] = what;
  }, [kind, name, value, `/${EXAMPLE}/route-view.mjs`] as const);

  for (const value of [undefined, null, false, 'text']) {
    test(`a name with ${value} under it counts as a missing guard`, async ({ page }) => {
      await open(page);
      await shows(page, 'a');
      await add(page, '<template route="/app/odd" route:guard="odd"><h1>odd</h1></template>');
      await register(page, 'guards', 'odd', value);
      await start(page, '/app/odd');
      await expect.poll(() => errors.get(page)!.length).toBe(1);
      expect(errors.get(page)![0]).toContain('route:guard="odd"');
      await expect.poll(() => path(page)).toBe('/app/a');
      await expect.poll(async () => (await read(page, 'events')).map(([, shown]: string[]) => shown)).toEqual(['a', 'a']); // never 'odd'
    });

    test(`a name with ${value} under it counts as a missing leave guard or loader`, async ({ page }) => {
      await open(page);
      await go(page, '/app/leave');
      await register(page, 'guards', 'leave', value);
      await register(page, 'loaders', 'load', value);
      await go(page, '/app/loaded');
      await shows(page, 'loaded');
      expect(errors.get(page)!.length).toBe(2);
      expect(errors.get(page)![0]).toContain('route:guard-leave="leave"');
      expect(errors.get(page)![1]).toContain('route:loader="load"');
    });
  }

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
    await expect.poll(() => path(page)).toBe('/app/b');
    await expect.poll(() => state(page)).toEqual({ of: 'b' });
    await page.evaluate(() => (window as any).navigation.updateCurrentEntry({ state: { of: 'b', more: 1 } }));
    await set(page, 'answer', '() => false');
    await go(page, '/app/asked');
    await expect.poll(() => path(page)).toBe('/app/b');
    await expect.poll(() => state(page)).toEqual({ of: 'b', more: 1 });
  });
});

test.describe('redirects', () => {
  test('an address sends the person there; a relative one is read from the page', async ({ page }) => {
    await open(page);
    await set(page, 'answer', '() => "b?from=guard"');
    await go(page, '/app/asked');
    await expect.poll(() => path(page)).toBe('/app/b?from=guard');
    await shows(page, 'b');
  });

  test('a relative address is read from <base>, if there is one', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { const base = document.createElement('base'); base.href = '/app/deep/x/'; document.head.append(base); });
    await set(page, 'answer', '() => "../../b"');
    await start(page, '/app/asked');
    await expect.poll(() => path(page)).toBe('/app/b');
  });

  test('before and after a refusal count together', async ({ page }) => {
    await open(page, '/app/asked?n=100');
    await shows(page, 'asked');
    await set(page, 'answer', '(to) => { const n = Number(to.query.get("n")); return n === 12 ? false : "/app/asked?n=" + (n + 1); }');
    await start(page, '/app/asked?n=0');
    await shows(page, '');
    await page.waitForTimeout(50);
    expect((await read(page, 'asked')).length).toBe(1 + 13 + 9);
  });

  test('stop at 20 in a row and refuse; a new visit counts anew', async ({ page }) => {
    await open(page);
    await shows(page, 'a');
    await set(page, 'answer', '(to) => "/app/asked?n=" + (Number(to.query.get("n")) + 1)');
    for (const times of [1, 2]) {
      await go(page, '/app/asked?n=0');
      await expect.poll(() => errors.get(page)!.length).toBe(times);
      await expect.poll(() => path(page)).toBe('/app/a');
      await shows(page, 'a');
      expect(await page.evaluate(() => (window as any).t.asked.length)).toBe(21 * times);
    }
    expect(errors.get(page)![0]).toContain('/app/asked /app/asked');
  });
});

test.describe('leave guards', () => {
  test('an address counts as a redirect too', async ({ page }) => {
    await open(page, '/app/leave');
    await shows(page, 'leave');
    await set(page, 'leave', '() => "/app/asked?n=0"');
    await page.evaluate(() => { const { t } = window as any; let n = 0; t.answer = () => { n += 1; return `/app/asked?n=${n}`; }; });
    await start(page, '/app/a');
    await expect.poll(() => errors.get(page)!.length).toBe(1);
    expect((await read(page, 'asked')).length).toBe(20);
    expect(errors.get(page)![0]).toContain('/app/asked /app/asked');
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
      await expect.poll(() => errors.get(page)!.length, text).toBe(index + 1);
      expect(await path(page)).toBe('/app/leave?x=1');
      expect(await page.evaluate(() => (window as any).before === document.querySelector('h1'))).toBe(true);
    }
  });

  test('a late yes keeps the state and the history mode', async ({ page }) => {
    await open(page, '/app/a');
    await go(page, '/app/leave');
    await dialog(page);
    const length = await page.evaluate(() => history.length);
    await go(page, '/app/b', { history: 'replace', state: { cart: 1 } });
    await answer(page, 0, true);
    await shows(page, 'b');
    expect(await state(page)).toEqual({ cart: 1 });
    expect(await page.evaluate(() => history.length)).toBe(length);
  });

  test('a no in the dialog keeps the person, and it asks again the next time', async ({ page }) => {
    await open(page, '/app/leave');
    await dialog(page);
    await go(page, '/app/a');
    await answer(page, 0, false);
    await page.waitForTimeout(50);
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
    await expect.poll(() => place(page)).toBe(400);
    await scroll(page, 1200);
    await set(page, 'leave', '() => true');
    await startStep(page, 1);
    await expect.poll(() => path(page)).toBe('/app/leave');
    await page.waitForTimeout(50);
    await shows(page, 'leave');
    await expect.poll(() => place(page)).toBe(1200);
  });

  test('a late yes counts only while no page has been drawn since', async ({ page }) => {
    await open(page, '/app/leave');
    await dialog(page);
    await go(page, '/app/a?1');
    await go(page, '/app/a?2');
    await waiting(page, 2);
    await answer(page, 0, true);
    await expect.poll(() => path(page)).toBe('/app/a?1');
    await shows(page, 'a');
    await answer(page, 1, true);
    await page.waitForTimeout(100);
    expect(await path(page)).toBe('/app/a?1');
  });
});

test('a navigation that is overtaken changes nothing, on the first load too', async ({ page }) => {
  await open(page, '/app/a');
  await set(page, 'answer', '() => t.wait()');
  await start(page, '/app/asked');
  await waiting(page, 1);
  await go(page, '/app/b');
  await answer(page, 0, '/login');
  await page.waitForTimeout(50);
  await shows(page, 'b');

  await page.addInitScript(() => { (window as any).prepare = (t: any) => { t.answer = () => t.wait(); }; });
  await page.goto('/app/asked');
  await waiting(page, 1);
  await go(page, '/app/b');
  await answer(page, 0, true);
  await page.waitForTimeout(50);
  await shows(page, 'b');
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
    await expect.poll(() => place(page)).toBe(900);
    await step(page, -1);
    await step(page, -1);
    await shows(page, 'a');
    await expect.poll(() => place(page)).toBe(300);
    await step(page, 1);
    await step(page, 1);
    await shows(page, 'a');
    await expect.poll(() => place(page)).toBe(900);
  });

  test('it is found while the page takes a moment to load', async ({ page }) => {
    await open(page, '/app/loaded');
    await shows(page, 'loaded');
    await scroll(page, 800);
    await go(page, '/app/b');
    await set(page, 'load', '() => t.wait()');
    await startStep(page, -1);
    await waiting(page, 1);
    await page.waitForTimeout(100);
    await answer(page, 0, 'late');
    await shows(page, 'loaded');
    await expect.poll(() => place(page)).toBe(800);
  });

  test('the old place comes after route-change, when what the page draws then is there, and before route-error', async ({ page }) => {
    await page.addInitScript(() => { (window as any).prepare = (t: any) => { t.load = () => { throw new Error('no'); }; }; });
    await open(page, '/app/loaded');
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
    await expect.poll(() => place(page)).toBe(1000);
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
    await expect.poll(() => place(page)).toBe(800);
    await scroll(page, 600); // from here on this is the place
    await go(page, '/login');
    await step(page, -1);
    await expect.poll(() => place(page)).toBe(600);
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

  test('a replace goes to the top, or to the part when that changes too', async ({ page }) => {
    await open(page, '/app/part');
    await scroll(page, 500);
    await go(page, '/app/part', { history: 'replace' });
    expect(await place(page)).toBe(0);
    await go(page, '/app/part?q=1#part', { history: 'replace' });
    expect(await place(page)).toBeGreaterThan(1000);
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
    await expect.poll(() => place(page)).toBe(0);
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
    await expect.poll(() => place(page)).toBe(600);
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
    await expect.poll(() => place(page)).toBe(1200);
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
    await page.waitForTimeout(50);
    await answer(page, 0, 'late');
    await shows(page, 'loaded', 'loaded');
    await expect.poll(() => place(page)).toBe(1500);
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

  test('a refusal leaves both on the page shown before', async ({ page }) => {
    await open(page, '/app/a', { two: true });
    await shows(page, 'a', 'a');
    await scroll(page, 700);
    await set(page, 'answer', '() => false');
    await go(page, '/app/asked');
    await expect.poll(() => path(page)).toBe('/app/a');
    await shows(page, 'a', 'a');
    await expect.poll(() => place(page)).toBe(700);
  });
});

test.describe('fetched ahead', () => {
  test('a visit uses a fresh result once, and a second link starts no second fetch', async ({ page }) => {
    await open(page);
    await ahead(page, '/app/loaded?x=1');
    await ahead(page, '/app/loaded?x=1#part');
    expect(await read(page, 'loads')).toEqual(['x=1']);
    await go(page, '/app/loaded?x=1');
    await shows(page, 'loaded');
    expect(await read(page, 'loads')).toEqual(['x=1']);
    await go(page, '/app/a');
    await go(page, '/app/loaded?x=1');
    expect(await read(page, 'loads')).toEqual(['x=1', 'x=1']);
  });

  test('a visit waits for a fetch still running; one that failed counts as nothing', async ({ page }) => {
    await open(page);
    await set(page, 'load', '() => t.wait()');
    await ahead(page, '/app/loaded');
    await start(page, '/app/loaded');
    await page.waitForTimeout(50);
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
    await page.waitForTimeout(50);
    await shows(page, 'b');
  });

  test('it is thrown away by clearPrefetched(), a reload, and when its time is over', async ({ page }) => {
    await open(page);
    const ways = [
      () => clear(page),
      () => run(page, 'reload', true),
      () => page.evaluate(() => { const { now } = Date; Date.now = () => now() + 31_000; }),
    ];
    for (const [index, way] of ways.entries()) {
      await go(page, `/app/a?${index}`);
      await ahead(page, '/app/loaded');
      await way();
      await go(page, '/app/loaded');
      expect((await read(page, 'loads')).length, String(way)).toBe(2 * (index + 1));
    }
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
    await page.waitForTimeout(50);
    await shows(page, 'a');
    await answer(page, 1, 'new');
    await shows(page, 'both');

    await go(page, '/app/a');
    await start(page, '/app/both');
    for (let count = 1; count <= 21; count += 1) { await waiting(page, 2 + count); await clear(page); }
    await expect.poll(() => path(page)).toBe('/app/a');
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
  await expect.poll(() => read(page, 'sent')).toEqual([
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

test.describe('a change of account', () => {
  /** A mark that a new document does not have. */
  const mark = (page: Page) => page.evaluate(() => { (window as any).old = true; });
  const old = (page: Page) => page.evaluate(() => 'old' in window);
  const change = (page: Page) => page.evaluate(() => { (window as any).t.account.accountChanged('ben'); });

  /** Signs the tab in, and notes what the site's tabs tell each other. */
  const listen = (page: Page, account: string) => page.evaluate((name) => {
    const { t } = window as any;
    t.account.page.account = name;
    t.told = [];
    t.channel = new BroadcastChannel('account-change');
    t.channel.onmessage = ({ data }: MessageEvent) => t.told.push(data);
  }, account);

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
    await page.waitForFunction(() => !('old' in window) && 't' in window);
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
    await page.route((url) => url.pathname === '/', (route) => route.fulfill({ status: 204 })); // the browser stays on the page
    await change(page);
    await page.evaluate(() => { dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false })); });
    await page.waitForTimeout(50);
    expect(await old(page)).toBe(true);
    await page.evaluate(() => { dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
    await page.waitForFunction(() => !('old' in window) && 't' in window);
    await shows(page, 'a');
  });

  test('is made when the server says that nobody is signed in, and only if the page held an account', async ({ page }) => {
    const nobody = '() => { throw new t.account.NobodySignedIn(); }';
    await open(page);
    await mark(page);
    await set(page, 'load', nobody);
    await go(page, '/app/loaded'); // nobody was signed in
    await page.waitForTimeout(50);
    await shows(page, 'loaded');
    await page.evaluate(() => { const { account } = (window as any).t; account.page.account = 'ann'; account.accountChanged('ann'); }); // the same person: no change
    await set(page, 'load', '() => { throw new Error("no"); }');
    await go(page, '/app/loaded?1'); // another error
    await page.waitForTimeout(50);
    expect([await old(page), await path(page)]).toEqual([true, '/app/loaded?1']);
    await set(page, 'load', nobody);
    await start(page, '/app/loaded?2');
    await page.waitForFunction(() => !('old' in window) && 't' in window);
    await shows(page, 'login');
  });

  test('is made too when the router stands in a shadow root, and what the server said is not told to other tabs', async ({ page, context }) => {
    const other = await context.newPage();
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
    await page.waitForFunction(() => !('old' in window) && 't' in window);
    await shows(page, 'login');
    await other.waitForTimeout(200);
    expect([await old(other), await read(other, 'told')]).toEqual([true, []]);
  });

  test('is made in the other tabs too, and they tell nobody', async ({ page, context }) => {
    const [other, third] = [await context.newPage(), await context.newPage()];
    for (const [tab, account] of [[page, 'ann'], [other, 'ann'], [third, 'ben']] as const) {
      await open(tab);
      await mark(tab);
      await listen(tab, account);
    }
    await change(page);
    for (const tab of [page, other]) {
      await tab.waitForFunction(() => !('old' in window) && 't' in window);
      await shows(tab, 'home');
    }
    await third.waitForTimeout(200);
    expect([await old(third), await read(third, 'told')]).toEqual([true, ['ben']]); // it had the account already
  });

  test('comes to rest when the page still names an account and the data says that nobody is signed in', async ({ page }) => {
    let documents = 0;
    page.on('request', (request) => { if (request.isNavigationRequest()) documents += 1; });
    await page.addInitScript(() => {
      (window as any).prepare = (t: any) => {
        t.account.page.account = 'ann'; // in every document
        t.load = () => { throw new t.account.NobodySignedIn(); };
        document.querySelector('template[route="/"]')!.setAttribute('route:loader', 'load');
      };
    });
    await open(page, '/');
    await shows(page, 'login');
    await page.waitForTimeout(300);
    expect([documents, await path(page)]).toEqual([2, '/login']);
  });
});
