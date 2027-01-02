/**
 * An accept or clear-human started in a checkout of another of our repositories than `--repo` is refused before any
 * write. Real git in made-up folders; a stand-in `gh` only writes down that it was asked.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { CONSTELLATION_REPOS } from '../lib/constellation-repos.mjs';

const WE = CONSTELLATION_REPOS.we.slug;
const TARGET = CONSTELLATION_REPOS['plateau-app'].slug;

let root;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'label-checkout-')); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

/** The real command in a folder whose origin is `origin` (no repository at all when it is null). */
function run(origin, to) {
  const cwd = join(root, 'here');
  mkdirSync(cwd);
  if (origin) {
    execFileSync('git', ['init', '-q', '-b', 'main', cwd]);
    execFileSync('git', ['-C', cwd, 'remote', 'add', 'origin', origin]);
  }
  const bin = join(root, 'bin');
  mkdirSync(bin);
  const asked = join(root, 'gh-asked');
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\n: > '${asked}'\nexit 1\n`, { mode: 0o755 });
  const child = spawnSync(process.execPath, [resolve('scripts/review-set-label.mjs'), '7', `--repo=${TARGET}`, `--to=${to}`,
    '--actor=t', '--reason=made up', ...(to === 'clear-human' ? [`--expect-head=${'a'.repeat(40)}`] : [])], {
    cwd, encoding: 'utf8', timeout: 60_000,
    env: { ...process.env, HOME: root, WE_COORDINATION_ROOT: root, GIT_CEILING_DIRECTORIES: root, PATH: `${bin}:${process.env.PATH}` },
  });
  return { status: child.status, out: child.stdout + child.stderr, ghAsked: existsSync(asked) };
}

describe('review-set-label outside a checkout of --repo', () => {
  it.each([
    ['accepted', `https://github.com/${WE}.git`],
    ['clear-human', `git@github.com:${WE}.git`],
  ])('refuses --to=%s with origin %s, before it asks GitHub anything', (to, origin) => {
    const ran = run(origin, to);
    expect(ran.status, ran.out).not.toBe(0);
    expect(ran.out).toContain(`--to=${to} must be run from a checkout of ${TARGET}`);
    expect(ran.out).toContain('nothing was changed');
    expect(ran.ghAsked, ran.out).toBe(false);
  }, 90_000);

  it.each([
    ['accepted', `https://github.com/${TARGET}.git`],
    ['changes', `https://github.com/${WE}.git`],
    ['accepted', null],
  ])('does not refuse --to=%s with origin %s for its folder', (to, origin) => {
    const ran = run(origin, to);
    expect(ran.out).not.toContain('must be run from a checkout');
  }, 90_000);
});
