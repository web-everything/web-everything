import { describe, it, expect } from 'vitest';
import template from '../../../skills-src/conveyor/launchd/com.we.conveyor-pass-daemon.ci-red-recovery-watch-we.plist.example?raw';
import { resolveDaemonKey } from '../prototype-load.mjs';

import config from '../../settings/prototype-load.json';

describe('prototype-load daemon registry', () => {
  it('declares pass-readers with the launchd label of ci-red-recovery-watch-we, the label the shipped template installs', () => {
    expect(config.daemons['pass-readers'].label).toBe('com.we.conveyor-pass-daemon.ci-red-recovery-watch-we');
    expect(template).toContain(`<key>Label</key>\n\t<string>${config.daemons['pass-readers'].label}</string>`);
  });

  it('pass-readers sets no explicit clone: the clone comes from the installed plist WorkingDirectory, so a watcher installed from the template (wev-review-daemon) or moved to wev-pass-readers is targeted where it actually runs', () => {
    expect(config.daemons['pass-readers']).not.toHaveProperty('clone');
  });

  it('gives every daemon a launchd label unless it declares both repo and clone', () => {
    for (const [key, d] of Object.entries(config.daemons)) {
      if (d.repo !== undefined || d.clone !== undefined && d.label === undefined) {
        // A label-free entry must name a real, safe workspace-relative repo and clone (non-empty, no absolute or parent segments).
        for (const field of ['repo', 'clone']) expect(d[field], `${key}.${field}`).toMatch(/^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/);
        continue;
      }
      expect(typeof d.label, key).toBe('string');
    }
  });

  it('declares drain-plateau with its primary repo and actual launchd clone, without a label', () => {
    expect(config.daemons['drain-plateau']).toMatchObject({
      repo: 'plateau-app', clone: 'plateau-drain-daemon',
      runs: 'plateau drain daemon (tools/drain-daemon, runs the clone the launchd plist com.plateau.drain-daemon actually uses)',
      note: expect.any(String),
    });
    expect(config.daemons['drain-plateau']).not.toHaveProperty('label');
  });

  it('preserves the WE drain entry unchanged', () => {
    expect(config.daemons.drain).toEqual({
      label: 'com.plateau.drain-daemon',
      clone: '.lanes/we-drain-daemon/code',
      note: "The plist's DRAIN_DAEMON_WE_CLONE is the DATA clone lane-1, which carries no overlays. Register overlays on the CODE clone code; see scripts/settings/operator-task.json edgeClones.drain and scripts/lib/daemon-clone-registry.mjs.",
      runs: 'merge-queue drain (drain-queue-safety, enqueue)',
    });
  });

  it('resolves plateau-drain-daemon to drain-plateau through the shipped alias', () => {
    expect(config.daemonAliases['plateau-drain-daemon']).toBe('drain-plateau');
    expect(resolveDaemonKey(config.daemons, config.daemonAliases, 'plateau-drain-daemon'))
      .toEqual({ key: 'drain-plateau' });
  });

  it('declares merge-watch on the wev-merge-daemon clone with the merge-orphan-sweep label', () => {
    expect(config.daemons['merge-watch']).toMatchObject({ label: 'com.we.conveyor-pass-daemon.merge-orphan-sweep', clone: 'wev-merge-daemon' });
    expect(config.daemons).not.toHaveProperty('merge');
  });

  it('marks merge-watch unsupported with a reason naming main-only self-sync, so the loader refuses it', () => {
    expect(typeof config.daemons['merge-watch'].unsupported).toBe('string');
    expect(config.daemons['merge-watch'].unsupported).toMatch(/main-only|mainOnly/);
    expect(Object.keys(config.daemons).filter(key => config.daemons[key].unsupported !== undefined).sort())
      .toEqual(['drain-plateau', 'merge-watch']);
  });

  it('marks drain-plateau unsupported until its main-only self-sync consumes overlays, with a normal PR fallback', () => {
    expect(config.daemons['drain-plateau'].unsupported).toEqual(expect.any(String));
    expect(config.daemons['drain-plateau'].unsupported).toMatch(/main-only/);
    expect(config.daemons['drain-plateau'].unsupported).toMatch(/overlay/);
    expect(config.daemons['drain-plateau'].unsupported).toMatch(/normal PR/);
  });

  it('gives every daemon a runs description', () => {
    for (const [key, d] of Object.entries(config.daemons)) expect(typeof d.runs, key).toBe('string');
  });

  it('describes drain as the merge-queue drain, not merge-watch', () => {
    expect(config.daemons.drain.runs).toMatch(/merge-queue drain/);
    expect(config.daemons['merge-watch'].runs).toMatch(/pr-merge-watch/);
  });
});

function aliasProblems(daemons, aliases) {
  const problems = [];
  for (const [alias, target] of Object.entries(aliases)) {
    const targets = Array.isArray(target) ? target : [target];
    if (Object.hasOwn(daemons, alias)) problems.push(`${alias}: shadows key`);
    if (targets.some(key => typeof key !== 'string' || !Object.hasOwn(daemons, key))) problems.push(`${alias}: unknown target`);
    if (Array.isArray(target) && (new Set(target).size < 2 || new Set(target).size !== target.length)) problems.push(`${alias}: array needs distinct keys`);
    const clones = Object.keys(daemons).filter(key => daemons[key].clone?.split('/').at(-1) === alias).sort();
    if (clones.length && JSON.stringify(clones) !== JSON.stringify([...new Set(targets)].sort())) problems.push(`${alias}: clone basename collision`);
  }
  return problems;
}

describe('watchdog daemon name aliases', () => {
  it('resolves the watchdog label code to drain through the shipped alias', () => {
    expect(resolveDaemonKey(config.daemons, config.daemonAliases, 'code')).toEqual({ key: 'drain' });
  });
  it('resolves the watchdog label wev-pass-readers', () => {
    expect(resolveDaemonKey(config.daemons, config.daemonAliases, 'wev-pass-readers')).toEqual({ key: 'pass-readers' });
  });
  it('resolves wev-merge-daemon to the unsupported merge-watch', () => {
    expect(resolveDaemonKey(config.daemons, config.daemonAliases, 'wev-merge-daemon')).toEqual({ key: 'merge-watch' });
    expect(config.daemons['merge-watch'].unsupported).toEqual(expect.stringMatching(/.+/));
  });
  it('refuses retired merge with both real choices', () => {
    expect(resolveDaemonKey(config.daemons, config.daemonAliases, 'merge')).toEqual({ reason: 'ambiguous', valid: Object.keys(config.daemons), candidates: ['drain', 'merge-watch'] });
  });
  it.each([
    ['wev-review-daemon', 'review'], ['wev-fix-daemon', 'fix'], ['wev-control', 'control'],
    ['wev-health-watch', 'health-watch'], ['wev-pass-readers', 'pass-readers'], ['wev-merge-daemon', 'merge-watch'], ['code', 'drain'],
  ])('maps watchdog label %s to %s', (name, key) => {
    expect(resolveDaemonKey(config.daemons, config.daemonAliases, name)).toEqual({ key });
  });
  it('keeps shipped alias targets valid, distinct and clone-basename safe', () => {
    expect(aliasProblems(config.daemons, config.daemonAliases)).toEqual([]);
  });
  it.each([
    ['unknown target', { m: 'gone' }], ['singleton array', { m: ['drain'] }],
    ['repeated key', { m: ['drain', 'drain'] }], ['invalid-only array', { m: ['gone', 'missing'] }],
    ['key shadow', { drain: 'control' }],
  ])('rejects synthetic config: %s', (_name, aliases) => {
    expect(aliasProblems(config.daemons, aliases).length).toBeGreaterThan(0);
  });
  it('rejects a second code clone while code is a string alias', () => {
    expect(aliasProblems({ ...config.daemons, x: { clone: 'wev-x/code' } }, { code: 'drain' })).toContain('code: clone basename collision');
    expect(aliasProblems({ ...config.daemons, x: { clone: 'wev-x/code' } }, { code: ['drain', 'x'] })).toEqual([]);
  });
});
