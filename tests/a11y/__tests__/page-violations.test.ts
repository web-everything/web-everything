import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkViolations, isEnforced } from '../page-violations';
import { WARN_ROUTES } from '../sitemap-routes';

const PLANTED = [{ id: 'image-alt' }];
const OPTED_OUT = { warnRoutes: new Set(['/new/']) };

describe('what a violation does to the run (#2379)', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.stubEnv('A11Y_ENFORCE', '');
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    warn.mockRestore();
  });

  const check = (path: string, violations: unknown[], posture?: Parameters<typeof checkViolations>[4]) => {
    const annotations: { type: string; description?: string }[] = [];
    checkViolations(path, violations, `found on ${path}`, annotations, posture);
    return annotations;
  };

  it('fails it on a route that has not opted out', () => {
    expect(() => check('/intents/', PLANTED)).toThrow('found on /intents/');
    expect(() => check('/intents/', PLANTED, OPTED_OUT)).toThrow('found on /intents/');
    expect(warn).not.toHaveBeenCalled();
  });

  it('is only reported on a route that opted out', () => {
    expect(check('/new/', PLANTED, OPTED_OUT)).toEqual([{ type: 'a11y-warn', description: 'found on /new/' }]);
    expect(warn.mock.calls).toEqual([['⚠ [a11y warn-only] found on /new/']]);
  });

  it('fails it there too with A11Y_ENFORCE=1, and only with 1', () => {
    vi.stubEnv('A11Y_ENFORCE', '1');
    expect(() => check('/new/', PLANTED, OPTED_OUT)).toThrow('found on /new/');
    vi.stubEnv('A11Y_ENFORCE', '0');
    expect(check('/new/', PLANTED, OPTED_OUT)).toHaveLength(1);
  });

  it('nothing found: nothing fails and nothing is reported', () => {
    expect(check('/intents/', [])).toEqual([]);
    expect(check('/new/', [], { ...OPTED_OUT, enforceAll: true })).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('takes the list of the site when no other is given', () => {
    const list = WARN_ROUTES as Set<string>;
    expect(isEnforced('/intents/')).toBe(true);
    list.add('/intents/');
    try {
      expect(isEnforced('/intents/')).toBe(false);
    } finally {
      list.delete('/intents/');
    }
  });
});
