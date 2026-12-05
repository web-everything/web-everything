import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveExitRulingsPath, readExitRulingsText, readExitRulingPrs } from '../judge-sweep-exit-rulings.mjs';

const io = vi.hoisted(() => ({ home: '', read: vi.fn() }));
vi.mock('node:os', async importOriginal => {
  const actual = await importOriginal();
  const homedir = () => io.home;
  return { ...actual, default: { ...actual.default, homedir }, homedir };
});
vi.mock('node:fs', async importOriginal => {
  const actual = await importOriginal();
  return { ...actual, default: { ...actual.default, readFileSync: io.read }, readFileSync: io.read };
});
const fs = await vi.importActual('node:fs');
let root;
let configured;
let settings;
let defaultPath;
const text = [JSON.stringify({ key: 'review.loop.exit.pr42' }), JSON.stringify({ ruling: { key: 'review.loop.exit.pr43.final' } })].join('\n');
const result = { prs: new Set([42, 43]), errors: [] };

beforeEach(() => {
  root = mkdtempSync(join(process.env.TMPDIR, 'exit-rulings-path-'));
  io.home = join(root, 'home');
  configured = join(root, 'configured.jsonl');
  settings = join(root, 'settings.json');
  defaultPath = join(io.home, 'workspace/.operations/handoff/rulings-history.jsonl');
  mkdirSync(join(io.home, 'workspace/.operations/handoff'), { recursive: true });
  writeFileSync(configured, text);
  writeFileSync(defaultPath, text);
  writeFileSync(settings, JSON.stringify({ judgeSweepStall: { exitRulingsPath: configured } }));
  io.read.mockReset();
  io.read.mockImplementation((path, encoding) => {
    if (path instanceof URL) {
      expect(path.pathname).toMatch(/\/scripts\/settings\/judge-sweep-stall\.json$/);
      return fs.readFileSync(settings, encoding);
    }
    if (typeof path !== 'string' || !path.startsWith(`${root}/`)) throw Error('refused read outside fixture');
    return fs.readFileSync(path, encoding);
  });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('exit rulings path and text extraction', () => {
  it('returns the configured path and preserves existing reader results using default IO', () => {
    expect(resolveExitRulingsPath()).toEqual({ path: configured, errors: [] });
    expect(readExitRulingsText({ path: configured })).toEqual({ text, errors: [] });
    expect(readExitRulingPrs()).toEqual(result);
  });

  it('uses the default path only when settings are missing (ENOENT)', () => {
    rmSync(settings);
    expect(resolveExitRulingsPath()).toEqual({ path: defaultPath, errors: [] });
    expect(readExitRulingPrs()).toEqual(result);
    expect(io.read).toHaveBeenLastCalledWith(defaultPath, 'utf8');
  });

  it.each(['{broken', 'null', '{}', '[]', JSON.stringify({ judgeSweepStall: { exitRulingsPath: '   ' } }),
    JSON.stringify({ judgeSweepStall: { exitRulingsPath: 42 } })])('invalid settings refuse without a fallback read (%s)', source => {
    writeFileSync(settings, source);
    expect(resolveExitRulingsPath()).toEqual({ path: null, errors: ['exit rulings settings invalid'] });
    expect(readExitRulingPrs()).toEqual({ prs: new Set(), errors: ['exit rulings settings invalid'] });
    expect(io.read).toHaveBeenCalledTimes(2);
    expect(io.read.mock.calls.every(([path]) => path instanceof URL)).toBe(true);
  });

  it.each(['EACCES', 'EIO', 'ETIMEDOUT', undefined])('unreadable settings refuse without a fallback read (%s)', code => {
    const readFile = vi.fn(() => { throw Object.assign(Error('fixture unreadable'), { code }); });
    expect(resolveExitRulingsPath({ readFile })).toEqual({ path: null, errors: ['exit rulings settings unreadable'] });
    expect(readExitRulingPrs({ readFile })).toEqual({ prs: new Set(), errors: ['exit rulings settings unreadable'] });
    expect(readFile).toHaveBeenCalledTimes(2);
    expect(readFile.mock.calls.every(([path]) => path instanceof URL)).toBe(true);
    expect(io.read).not.toHaveBeenCalled();
  });

  it.each(['ENOENT', 'EACCES', 'ETIMEDOUT'])('unreadable ledger keeps the exact errors (%s)', code => {
    const readFile = vi.fn(path => {
      if (path instanceof URL) return JSON.stringify({ judgeSweepStall: { exitRulingsPath: configured } });
      throw Object.assign(Error('fixture ledger unreadable'), { code });
    });
    expect(readExitRulingsText({ path: configured, readFile })).toEqual({ text: null, errors: ['exit rulings unreadable'] });
    expect(readExitRulingPrs({ readFile })).toEqual({ prs: new Set(), errors: ['exit rulings unreadable'] });
    expect(readFile).toHaveBeenCalledTimes(3);
  });

  it.each([null, '', 'explicit.jsonl', false])('an explicit path skips settings, including %j', path => {
    const readFile = vi.fn(() => text);
    expect(readExitRulingPrs({ path, readFile })).toEqual(result);
    expect(readFile).toHaveBeenCalledTimes(1);
    expect(readFile).toHaveBeenCalledWith(path, 'utf8');
    expect(io.read).not.toHaveBeenCalled();
  });

  it('injects file reads into both exports and preserves text exactly', () => {
    const path = join(root, ' spaced.jsonl ');
    expect(resolveExitRulingsPath({ readFile: () => JSON.stringify({ judgeSweepStall: { exitRulingsPath: path } }) }))
      .toEqual({ path, errors: [] });
    expect(readExitRulingsText({ path, readFile: () => 'é\n  ' })).toEqual({ text: 'é\n  ', errors: [] });
    expect(io.read).not.toHaveBeenCalled();
  });

  it('preserves existing malformed-line counting, nested keys and case-sensitive selection', () => {
    const source = ['{broken', 'null', '{}', JSON.stringify({ key: 'review.loop.exit.PR44' }), text].join('\n');
    expect(readExitRulingPrs({ path: configured, readFile: () => source }))
      .toEqual({ prs: new Set([42, 43]), errors: ['exit rulings malformed lines: 3'] });
  });
});
