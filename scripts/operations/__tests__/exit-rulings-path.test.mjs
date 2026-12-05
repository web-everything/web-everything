/** All reads and the home directory are injected; files exist only in this suite's temp fixture. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';

const fixture = { home: '' };
const nativeOs = createRequire(import.meta.url)('node:os');
let resolveExitRulingsPath, readExitRulingsText, readExitRulingPrs;

let root, configuredPath, settingsPath, text, originalHomedir;
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'exit-rulings-path-'));
  fixture.home = join(root, 'home');
  configuredPath = join(root, 'rulings.jsonl');
  settingsPath = join(root, 'settings.json');
  text = [JSON.stringify({ key: 'review.loop.exit.pr42' }), JSON.stringify({ key: 'review.loop.exit.pr43.final' }),
    JSON.stringify({ ruling: { key: 'review.loop.exit.pr44' } }), JSON.stringify({ key: 'review.loop.exit.PR45' })].join('\n');
  writeFileSync(configuredPath, text);
  writeFileSync(settingsPath, JSON.stringify({ judgeSweepStall: { exitRulingsPath: configuredPath } }));
  // Native builtin exports and Vite's imported namespace must both see the fixture before import.
  originalHomedir = nativeOs.homedir;
  nativeOs.homedir = () => fixture.home;
  syncBuiltinESMExports();
  ({ resolveExitRulingsPath, readExitRulingsText, readExitRulingPrs } = await import('../judge-sweep-exit-rulings.mjs'));
});
afterAll(() => {
  nativeOs.homedir = originalHomedir;
  syncBuiltinESMExports();
  rmSync(root, { recursive: true, force: true });
});

const fail = code => { throw Object.assign(new Error('injected read failure'), { code }); };
const settingsURL = path => path instanceof URL && path.pathname.endsWith('/settings/judge-sweep-stall.json');
const reader = (settingsRead, ledgerRead = () => text) => vi.fn((path, encoding) => {
  expect(encoding).toBe('utf8');
  return settingsURL(path) ? settingsRead() : ledgerRead(path);
});
const expectLegacy = (readFile, errors, prs = []) => {
  expect(readExitRulingPrs({ readFile })).toEqual({ prs: new Set(prs), errors });
};

describe('S3 exit rulings path and reads', () => {
  it('configured path preserves the exact configured string and existing PR results', () => {
    const readFile = reader(() => readFileSync(settingsPath, 'utf8'), path => {
      expect(path).toBe(configuredPath);
      return readFileSync(path, 'utf8');
    });
    expect(resolveExitRulingsPath({ readFile })).toEqual({ path: configuredPath, errors: [] });
    expectLegacy(readFile, [], [42, 43, 44]);
    const withSpaces = reader(() => JSON.stringify({ judgeSweepStall: { exitRulingsPath: ' ledger ' } }));
    expect(resolveExitRulingsPath({ readFile: withSpaces })).toEqual({ path: ' ledger ', errors: [] });
  });
  it('missing settings (ENOENT) uses exactly the legacy default path', () => {
    const defaultPath = join(fixture.home, 'workspace/.operations/handoff/rulings-history.jsonl');
    const readFile = reader(() => fail('ENOENT'), path => { expect(path).toBe(defaultPath); return text; });
    expect(resolveExitRulingsPath({ readFile })).toEqual({ path: defaultPath, errors: [] });
    expectLegacy(readFile, [], [42, 43, 44]);
  });
  it.each(['{', '{}', 'null', '{"judgeSweepStall":{"exitRulingsPath":"   "}}',
    '{"judgeSweepStall":{"exitRulingsPath":42}}'])('invalid settings %s refuses without reading a ledger', settings => {
    const readFile = reader(() => settings, () => { throw new Error('must not fall through'); });
    expect(resolveExitRulingsPath({ readFile })).toEqual({ path: null, errors: ['exit rulings settings invalid'] });
    expectLegacy(readFile, ['exit rulings settings invalid']);
    expect(readFile).toHaveBeenCalledTimes(2);
  });
  it.each(['EACCES', 'ETIMEDOUT', undefined])('unreadable settings %s refuses without a default fallback', code => {
    const readFile = reader(() => fail(code), () => { throw new Error('must not fall through'); });
    expect(resolveExitRulingsPath({ readFile })).toEqual({ path: null, errors: ['exit rulings settings unreadable'] });
    expectLegacy(readFile, ['exit rulings settings unreadable']);
    expect(readFile).toHaveBeenCalledTimes(2);
  });
  it('readExitRulingsText returns the exact ledger text', () => {
    expect(readExitRulingsText({ path: configuredPath, readFile: readFileSync })).toEqual({ text, errors: [] });
  });
  it.each(['ENOENT', 'EACCES', 'ETIMEDOUT'])('unreadable ledger %s preserves the exact legacy error', code => {
    const readFile = reader(() => readFileSync(settingsPath, 'utf8'), () => fail(code));
    expect(readExitRulingsText({ path: configuredPath, readFile })).toEqual({ text: null, errors: ['exit rulings unreadable'] });
    expectLegacy(readFile, ['exit rulings unreadable']);
    expect(readExitRulingPrs({ path: configuredPath, readFile })).toEqual({ prs: new Set(), errors: ['exit rulings unreadable'] });
  });
  it.each(['explicit', null, ''])('an explicit path %j skips settings, including null and empty string', value => {
    const path = value === 'explicit' ? configuredPath : value;
    const readFile = vi.fn((actual, encoding) => { expect(actual).toBe(path); expect(encoding).toBe('utf8'); return text; });
    expect(readExitRulingPrs({ path, readFile })).toEqual({ prs: new Set([42, 43, 44]), errors: [] });
    expect(readFile).toHaveBeenCalledTimes(1);
  });
  it('preserves the existing malformed-line count, nested keys and case-sensitive matching', () => {
    const malformed = `${text}\n{\nnull\n[]\n{}\n{"key":42}\n{"key":" "}\n{"key":"review.loop.exit.pr0"}\n{"key":"review.loop.exit.pr9007199254740992"}`;
    expect(readExitRulingPrs({ path: configuredPath, readFile: () => malformed }))
      .toEqual({ prs: new Set([42, 43, 44]), errors: ['exit rulings malformed lines: 8'] });
  });
});
