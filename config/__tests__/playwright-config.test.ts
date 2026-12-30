// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { literalTitlePattern } from '../../playwright.config';

// Loading the config needs no browser or server, and the Playwright runner must not register in Vitest.
vi.mock('@playwright/test', () => ({
  defineConfig: (config: unknown) => config,
  devices: { 'Desktop Chrome': {}, 'Desktop Safari': {} },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('Playwright literal title filter', () => {
  it.each(['\\', '.', '*', '+', '?', '^', '$', '{', '}', '(', ')', '|', '[', ']'])(
    'matches %j literally',
    (character) => {
      const title = `before${character}after`;
      const pattern = literalTitlePattern([title]);
      expect(pattern.test(`router-example.spec.ts interaction ${title}`)).toBe(true);
      expect(pattern.test('beforeXafter')).toBe(false);
      expect(pattern.test('beforeafter')).toBe(false);
    },
  );

  it('keeps backslashes literal next to regex syntax and at the end of a title', () => {
    const titles = ['a\\d', 'b\\.c', 'c\\', '(a+)+$', '[left|right]'];
    const pattern = literalTitlePattern(titles);
    titles.forEach((title) => expect(pattern.test(title)).toBe(true));
    ['a5', 'b\\Xc', 'aaaa', 'left', 'right', 'unrelated'].forEach((title) => {
      expect(pattern.test(title)).toBe(false);
    });
  });

  it('keeps the WebKit project opt-in', async () => {
    vi.stubEnv('WE_WEBKIT', '');
    const { default: config } = await import('../../playwright.config');
    expect(config.projects?.some((project) => project.name === 'interaction-webkit')).toBe(false);
  });

  it('selects the existing WebKit cases with literal punctuation when opted in', async () => {
    vi.stubEnv('WE_WEBKIT', '1');
    const { default: config } = await import('../../playwright.config');
    const project = config.projects?.find((project) => project.name === 'interaction-webkit');
    expect(project?.testMatch).toEqual(['tests/interaction/router-example.spec.ts']);
    const pattern = project?.grep;
    expect(pattern).toBeInstanceOf(RegExp);
    if (!(pattern instanceof RegExp)) throw new Error('Missing WebKit title filter');
    expect(pattern.test('5. a whole new document is loaded when the reload is stopped')).toBe(true);
    expect(pattern.test('3. a router that is taken out during the change does not hold it up')).toBe(true);
    expect(pattern.test('5X a whole new document is loaded when the reload is stopped')).toBe(false);
    expect(pattern.test('unrelated router case')).toBe(false);
  });
});
