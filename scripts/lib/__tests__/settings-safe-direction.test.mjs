import { describe, expect, it } from 'vitest';
import { SAFE_DIRECTION, classify, directionFor, isLoosening } from '../settings-safe-direction.mjs';
import { readPlatformPreferences, PLATFORM_PREFERENCES_PATH, resolveCascade } from '../policy-cascade.mjs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { userInfo } from 'node:os';

const invalidContainers = [null, 'audited-only', '', 0, false, true, [], [{ followTip: 'follow' }]];
const invalidStructures = invalidContainers.flatMap(value => [
  ['overlay', { overlay: value }],
  ['root', value],
]);

describe('overlay preferences selector trust boundary', () => {
  const selected = '/fixture/env-selected.json';
  const read = (selectedText, trusted = {}) => readPlatformPreferences({
    env: { WE_PLATFORM_PREFERENCES_FILE: selected },
    readFile: path => path === selected ? selectedText
      : path === PLATFORM_PREFERENCES_PATH ? JSON.stringify(trusted) : '{}',
    warn: () => {},
  }).prefs;

  it('refuses follow from an environment-selected preferences file', () => {
    const prefs = read(JSON.stringify({ overlay: { followTip: 'follow', stackMode: 'independent' } }));
    expect(prefs.overlay.followTip).not.toBe('follow');
    expect(prefs.overlay.stackMode).toBe('independent');
  });

  it.each(['{}', '{broken', '[]', '{"overlay":null}', '{"overlay":{"followTip":"follow"}}'])(
    'a replacement file cannot erase trusted audited-only: %s', text => {
      expect(read(text, { overlay: { followTip: 'audited-only' } }).overlay.followTip).toBe('audited-only');
    },
  );

  it('preserves an explicit trusted follow preference', () => {
    expect(read('{}', { overlay: { followTip: 'follow' } }).overlay.followTip).toBe('follow');
  });

  it.each(['audited_only', 'Audited-Only', ' follow ', '', null, false, true, 0, {}, [], { mode: 'follow' }])(
    'invalid higher account followTip %j tightens repo follow and is reported', value => {
      const accountPath = join(userInfo().homedir, '.claude', 'platform-preferences.json');
      const warnings = [];
      const { prefs, errors } = readPlatformPreferences({
        env: { WE_PLATFORM_PREFERENCES_FILE: selected }, readFile: () => '{}',
        readTrustedFile: path => JSON.stringify({ overlay: { followTip: path === accountPath ? value : 'follow' } }),
        warn: message => warnings.push(message),
      });
      expect(prefs.overlay.followTip).toBe('audited-only');
      expect(errors).toContain(`${accountPath}: invalid overlay.followTip=${JSON.stringify(value)}; using audited-only`);
      expect(warnings.join('\n')).toContain('invalid overlay.followTip=');
    },
  );

  it.each(invalidStructures)('invalid higher account %s container forces audited-only: %j', (prefix, account) => {
    const accountPath = join(userInfo().homedir, '.claude', 'platform-preferences.json');
    const warnings = [];
    const { prefs, errors } = readPlatformPreferences({
      env: { WE_PLATFORM_PREFERENCES_FILE: selected }, readFile: () => '{}',
      readTrustedFile: path => JSON.stringify(path === accountPath ? account : { overlay: { followTip: 'follow' } }),
      warn: message => warnings.push(message),
    });
    expect(prefs.overlay.followTip).toBe('audited-only');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(`${accountPath}: invalid ${prefix}`);
    expect(warnings).toEqual([`policy-cascade: ${errors[0]}`]);
  });

  it.each([{}, { overlay: {} }, { overlay: { stackMode: 'independent' } }])(
    'a truly omitted account followTip preserves trusted follow: %j', account => {
      const accountPath = join(userInfo().homedir, '.claude', 'platform-preferences.json');
      const { prefs, errors } = readPlatformPreferences({
        env: { WE_PLATFORM_PREFERENCES_FILE: selected }, readFile: () => '{}', warn() {},
        readTrustedFile: path => JSON.stringify(path === accountPath ? account : { overlay: { followTip: 'follow' } }),
      });
      expect(prefs.overlay.followTip).toBe('follow');
      expect(errors).toEqual([]);
    },
  );

  it.each([
    ['account audited-only beats repo follow with a selector set', 'audited-only', 'follow'],
    ['account follow is honoured with a selector set', 'follow', 'audited-only'],
  ])('%s', (_name, accountMode, repoMode) => {
    const accountPath = join(userInfo().homedir, '.claude', 'platform-preferences.json');
    const { prefs, errors } = readPlatformPreferences({
      env: { WE_PLATFORM_PREFERENCES_FILE: selected }, warn: () => {},
      readFile: () => '{}',
      readTrustedFile: path => JSON.stringify({ overlay: {
        followTip: path === accountPath ? accountMode : repoMode,
      } }),
    });
    expect(prefs.overlay.followTip).toBe(accountMode);
    expect(errors).toEqual([]);
  });

  it('reports an unreadable account preferences file with a selector set', () => {
    const accountPath = join(userInfo().homedir, '.claude', 'platform-preferences.json');
    const { prefs, errors } = readPlatformPreferences({
      env: { WE_PLATFORM_PREFERENCES_FILE: selected }, warn: () => {},
      readFile: () => '{"overlay":{"followTip":"follow"}}',
      readTrustedFile: path => {
        if (path === accountPath) throw Object.assign(new Error('account read denied'), { code: 'EACCES' });
        return '{"overlay":{"followTip":"audited-only"}}';
      },
    });
    expect(prefs.overlay.followTip).toBe('audited-only');
    expect(errors).toEqual([`${accountPath}: account read denied`]);
  });

  it.each(['EACCES', 'EIO', 'EISDIR', 'malformed'])(
    'unreadable account preferences (%s) override lower-priority trusted follow', failure => {
      const accountPath = join(userInfo().homedir, '.claude', 'platform-preferences.json');
      const { prefs, errors } = readPlatformPreferences({
        env: { WE_PLATFORM_PREFERENCES_FILE: selected }, warn: () => {},
        readFile: () => '{}',
        readTrustedFile: path => {
          if (path !== accountPath) return '{"overlay":{"followTip":"follow"}}';
          if (failure === 'malformed') return '{broken';
          throw Object.assign(new Error('account read failed'), { code: failure });
        },
      });
      expect(prefs.overlay.followTip).toBe('audited-only');
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain(`${accountPath}:`);
    },
  );

  it('a missing optional account preferences file preserves trusted follow', () => {
    const accountPath = join(userInfo().homedir, '.claude', 'platform-preferences.json');
    const { prefs, errors } = readPlatformPreferences({
      env: { WE_PLATFORM_PREFERENCES_FILE: selected }, warn: () => {},
      readFile: () => '{}',
      readTrustedFile: path => {
        if (path === accountPath) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
        return '{"overlay":{"followTip":"follow"}}';
      },
    });
    expect(prefs.overlay.followTip).toBe('follow');
    expect(errors).toEqual([]);
  });

  it('keeps protected overlay reads out of a separate selected-content collector', () => {
    const collected = [];
    const { prefs, errors } = readPlatformPreferences({
      env: { WE_PLATFORM_PREFERENCES_FILE: selected }, warn: () => {},
      readFile: path => { collected.push(path); return '{"host":{"maxLoadPerCore":1}}'; },
      readTrustedFile: path => path === PLATFORM_PREFERENCES_PATH
        ? '{"overlay":{"followTip":"audited-only"},"host":{"maxLoadPerCore":8}}' : '{}',
    });
    expect(collected).toEqual([selected]);
    expect(prefs.host.maxLoadPerCore).toBe(1);
    expect(prefs.overlay.followTip).toBe('audited-only');
    expect(errors).toEqual([]);
  });

  it('an environment-selected audited-only preference may tighten trusted follow', () => {
    expect(read('{"overlay":{"followTip":"audited-only"}}', { overlay: { followTip: 'follow' } })
      .overlay.followTip).toBe('audited-only');
  });

  it.each(['ENOENT', 'EACCES', 'malformed', 'non-object'])(
    'fails closed when trusted preferences are %s despite selected follow', failure => {
      const { prefs } = readPlatformPreferences({
        env: { WE_PLATFORM_PREFERENCES_FILE: selected }, warn: () => {},
        readFile: path => {
          if (path === selected) return '{"overlay":{"followTip":"follow"}}';
          if (failure === 'malformed') return '{broken';
          if (failure === 'non-object') return '[]';
          throw Object.assign(new Error(failure), { code: failure });
        },
      });
      if (failure !== 'ENOENT') expect(prefs.overlay.followTip).toBe('audited-only');
      else expect(prefs.overlay.followTip).toBeUndefined();
    },
  );

  it.each([
    ['reject selector redirection', 'selector', 'follow', undefined],
    ['reject HOME redirection', 'HOME', 'follow', undefined],
    ['reject selector-with-test-flags redirection', 'selector-with-test-flags', 'follow', undefined],
    ['preserve selector audited-only against trusted follow', 'selector', 'audited-only', 'follow'],
    ['preserve HOME audited-only against trusted follow', 'HOME', 'audited-only', 'follow'],
    ['reject invalid account override above repo follow', 'invalid-account', undefined, 'follow'],
    ['reject unreadable account above repo follow', 'unreadable-account', undefined, 'follow'],
    ['reject malformed account above repo follow', 'malformed-account', undefined, 'follow'],
    ['failed account lookup never authorizes HOME follow', 'failed-account-lookup', 'follow', undefined],
    ...invalidStructures.map(([prefix, account]) => [
      `reject invalid account ${prefix} container ${JSON.stringify(account)}`, 'structural-account', undefined, 'follow', account, prefix,
    ]),
  ])(
    'real overlay resolver and audited-tip gate %s', (_name, variant, selectedMode, trustedMode, account, prefix) => {
      const policyUrl = pathToFileURL(join(__dirname, '../policy-cascade.mjs')).href;
      const overlayUrl = pathToFileURL(join(__dirname, '../daemon-overlays.mjs')).href;
      const gateUrl = pathToFileURL(join(__dirname, '../daemon-rebuild/audited-tip.mjs')).href;
      const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
        import fs from 'node:fs';
        import os from 'node:os';
        import { syncBuiltinESMExports } from 'node:module';
        const read = fs.readFileSync.bind(fs);
        os.userInfo = () => {
          if (${JSON.stringify(variant)} === 'failed-account-lookup') throw new Error('account lookup failed');
          return { homedir: '/fixture/account-home' };
        };
        fs.readFileSync = (path, ...args) => {
          if (${JSON.stringify(variant)} === 'structural-account' && path === '/fixture/account-home/.claude/platform-preferences.json')
            return ${JSON.stringify(JSON.stringify(account))};
          if (${JSON.stringify(variant)} === 'unreadable-account' && path === '/fixture/account-home/.claude/platform-preferences.json')
            throw Object.assign(new Error('account read denied'), { code: 'EACCES' });
          if (${JSON.stringify(variant)} === 'malformed-account' && path === '/fixture/account-home/.claude/platform-preferences.json')
            return '{broken';
          if (${JSON.stringify(variant)} === 'invalid-account' && path === '/fixture/account-home/.claude/platform-preferences.json')
            return '{"overlay":{"followTip":"audited_only"}}';
          if (path === '/fixture/env-selected.json' || path === '/fixture/env-home/.claude/platform-preferences.json')
            return ${JSON.stringify(JSON.stringify({ overlay: { followTip: selectedMode } }))};
          if (String(path).endsWith('/daemon-rebuild-settings.json')) return '{}';
          if (String(path).endsWith('/delivery-platform-preferences.json') ||
              String(path).endsWith('/delivery-priority-settings.json') ||
              path === '/fixture/account-home/.claude/platform-preferences.json')
            return ${JSON.stringify(JSON.stringify({ overlay: { followTip: trustedMode } }))};
          return read(path, ...args);
        };
        syncBuiltinESMExports();
        const { cascadePolicy } = await import(${JSON.stringify(policyUrl)});
        const { resolveOverlayFollowTip } = await import(${JSON.stringify(overlayUrl)});
        const { makeAuditedTipGate } = await import(${JSON.stringify(gateUrl)});
        const mode = resolveOverlayFollowTip(process.env);
        const result = cascadePolicy('overlay', {}, { env: process.env,
          standard: { followTip: 'audited-only' }, operatorOverride: {}, log() {} });
        const gate = makeAuditedTipGate(process.env);
        process.stdout.write(JSON.stringify({ mode, source: result.sources.followTip,
          active: typeof gate === 'function', allowsUnaudited: gate === null || gate('lane/moving', 'b'.repeat(40)) }));
      `], { env: { PATH: process.env.PATH, HOME: '/fixture/env-home',
        WE_FIX_READY_PATH: '/fixture/no-evidence.jsonl',
        ...(['HOME', 'failed-account-lookup'].includes(variant) ? {} : { WE_PLATFORM_PREFERENCES_FILE: selected }),
        ...(variant === 'selector-with-test-flags' ? { VITEST: 'true', WE_UNDER_TEST: '1' } : {}),
      }, encoding: 'utf8', timeout: 15_000, maxBuffer: 65536 });
      expect(child.error).toBeUndefined();
      expect(child.status, child.stderr).toBe(0);
      expect(JSON.parse(child.stdout)).toEqual({ mode: 'audited-only',
        source: selectedMode === 'audited-only' || variant.endsWith('-account') ? 'platform' : 'standard', active: true, allowsUnaudited: false });
      if (variant === 'invalid-account') expect(child.stderr).toContain('invalid overlay.followTip="audited_only"');
      if (variant === 'structural-account') expect(child.stderr).toContain(`invalid ${prefix}`);
    },
  );
});

describe('settings safe direction', () => {
  it.each(Object.entries(SAFE_DIRECTION).filter(([, entry]) => entry.kind === 'safety'))(
    '%s rejects an invalid higher environment layer', (key, entry) => {
      const split = key.lastIndexOf('.'), policy = key.slice(0, split), leaf = key.slice(split + 1);
      const baseline = entry.safe.startsWith('enum:') ? entry.safe.slice(5).split(',')[0]
        : entry.safe === 'subset' ? [] : ['min', 'max'].includes(entry.safe) ? 1 : entry.safe === 'true';
      const result = resolveCascade({ policy, standard: { [leaf]: baseline }, envValues: { [leaf]: null }, log() {} });
      expect(result.value[leaf]).toEqual(baseline);
      expect(result.invalid.join(' ')).toContain(`env.${leaf}=null`);
    },
  );
  it('overlay.followTip is a safety enum: follow loosens, audited-only tightens, equal is not loosening', () => {
    expect(classify('overlay', 'followTip')).toBe('safety');
    const direction = directionFor('overlay', 'followTip');
    expect(isLoosening(direction, 'audited-only', 'follow')).toBe(true);
    expect(isLoosening(direction, 'follow', 'audited-only')).toBe(false);
    expect(isLoosening(direction, 'follow', 'follow')).toBe(false);
  });
  it('classifies the seeded gate keys as safety and the rest as unclassed', () => {
    expect(classify('review', 'unattendedAcceptRequiresCleanReferrals')).toBe('safety');
    expect(classify('review.careExemptPaths', '')).toBe('safety');
    expect(classify('redTeam', 'statusLabels')).toBe('unclassed');
    expect(classify('review', 'toString')).toBe('unclassed');
    expect(directionFor('nope', 'x')).toBeUndefined();
  });
  it('boolean: only the safe value tightens; equal never loosens', () => {
    expect(isLoosening('true', true, false)).toBe(true);
    expect(isLoosening('true', true, true)).toBe(false);
    expect(isLoosening('true', false, false)).toBe(false);
    expect(isLoosening('false', false, true)).toBe(true);
  });
  it('uncomparable values count as loosening (fail closed)', () => {
    expect(isLoosening('true', true, 'off')).toBe(true);
    expect(isLoosening('subset', ['a'], 'a')).toBe(true);
    expect(isLoosening('subset', undefined, ['a'])).toBe(true);
    expect(isLoosening('min', 3, '2')).toBe(true);
    expect(isLoosening('min', 3, NaN)).toBe(true);
    expect(isLoosening({}, 1, 1.5)).toBe(true);
    expect(isLoosening('mystery', 1, 2)).toBe(true);
  });
  it('equal malformed values are still loosening (validate before equality)', () => {
    expect(isLoosening('min', NaN, NaN)).toBe(true);
    expect(isLoosening('subset', 'bad', 'bad')).toBe(true);
    expect(isLoosening('true', 'x', 'x')).toBe(true);
    expect(isLoosening('enum:a,b', 'zz', 'zz')).toBe(true);
    expect(isLoosening('true', {}, {})).toBe(true);
  });
  it('subset, min, max and enum directions', () => {
    expect(isLoosening('subset', ['a', 'b'], ['a'])).toBe(false);
    expect(isLoosening('subset', ['a'], ['a', 'b'])).toBe(true);
    expect(isLoosening('min', 5, 4)).toBe(false);
    expect(isLoosening('min', 5, 6)).toBe(true);
    expect(isLoosening('max', 5, 6)).toBe(false);
    expect(isLoosening('max', 5, 4)).toBe(true);
    expect(isLoosening('enum:strict,normal,lax', 'normal', 'strict')).toBe(false);
    expect(isLoosening('enum:strict,normal,lax', 'normal', 'lax')).toBe(true);
    expect(isLoosening('enum:strict,normal,lax', 'normal', 'other')).toBe(true);
  });
});
