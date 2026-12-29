/**
 * @file worker-result-probe.test.mjs — the pure helpers of the S0 launcher probe (live runs are the PR evidence).
 */
import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PROBE_SCHEMA, matchesProbeShape, tryParse, main } from '../worker-result-probe.mjs';

describe('the probe starts codex without web search and connected apps', () => {
  /** Written out here on purpose, so that a change to the shared list shows up as a red test. */
  const OUTSIDE_ACCESS_OFF = [
    '--strict-config', '-c', 'web_search="disabled"',
    '--disable', 'apps', '--disable', 'plugins', '--disable', 'browser_use', '--disable', 'browser_use_external',
    '--disable', 'in_app_browser', '--disable', 'computer_use', '--disable', 'image_generation',
    '--ignore-user-config', '-c', 'mcp_servers={}',
  ];

  /**
   * Runs the probe in an invented environment whose PATH holds only a made-up codex, so the real one cannot be started.
   * Of each start's environment only the names in `checked` are written down.
   */
  function probeWith(refuses, invented = {}, checked = []) {
    const dir = mkdtempSync(join(tmpdir(), 'made-up-codex-'));
    const seen = join(dir, 'starts.jsonl');
    writeFileSync(join(dir, 'codex'), [
      `#!${process.execPath}`,
      "const fs = require('node:fs');",
      'const argv = process.argv.slice(2);',
      `fs.appendFileSync(${JSON.stringify(seen)}, JSON.stringify(argv) + '\\n');`,
      `const checked = ${JSON.stringify(checked)}.filter((name) => name in process.env);`,
      `fs.appendFileSync(${JSON.stringify(join(dir, 'envs.jsonl'))}, JSON.stringify(Object.fromEntries(checked.map((name) => [name, process.env[name]]))) + '\\n');`,
      `if (argv.includes(${JSON.stringify(refuses)})) process.exit(1);`,
      "fs.writeFileSync(argv[argv.indexOf('-o') + 1], JSON.stringify({ outcome: 'done', note: 'hi' }));",
      `console.log(JSON.stringify({ type: 'thread.started', thread_id: 'thread-9' }));`,
      '',
    ].join('\n'), { mode: 0o755 });
    const real = process.env;
    process.env = { ...invented, PATH: dir, HOME: dir, TMPDIR: tmpdir() };
    const written = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      const code = main(['--only=codex', '--json']);
      const out = JSON.parse(written.mock.calls.map((call) => call[0]).join(''));
      const lines = (file) => readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
      return { code, out, starts: lines(seen), environments: lines(join(dir, 'envs.jsonl')) };
    } finally {
      written.mockRestore();
      process.env = real;
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it('every start, resume included, has the list right after exec', () => {
    const { code, starts } = probeWith('nothing-is-refused');
    expect(code).toBe(0);
    expect(starts).toHaveLength(3);
    for (const argv of starts) expect(argv.slice(0, OUTSIDE_ACCESS_OFF.length + 1)).toEqual(['exec', ...OUTSIDE_ACCESS_OFF]);
    expect(starts[2].slice(OUTSIDE_ACCESS_OFF.length + 1, OUTSIDE_ACCESS_OFF.length + 3)).toEqual(['resume', 'thread-9']);
  });

  it('every start gets the listed variables and no other', () => {
    const invented = {
      MADE_UP_TOKEN: 'made-up-1', NOT_LISTED: 'made-up-2', CI: 'true', LANE_SESSION: 'made-up-3', WE_CODEX_PASS_ENV: 'ASKED_ONE',
      ASKED_ONE: 'yes', WE_OVERLAY_NO_PR: 'refuse', WE_GITHUB_AUTH: 'app', GH_CALLER: 'made-up-pass',
    };
    const { environments } = probeWith('nothing-is-refused', invented, Object.keys(invented));
    expect(environments).toHaveLength(3);
    for (const env of environments) {
      for (const name of ['MADE_UP_TOKEN', 'NOT_LISTED', 'WE_CODEX_PASS_ENV', 'CI', 'LANE_SESSION']) expect(env, name).not.toHaveProperty(name);
      expect(env).toMatchObject({ ASKED_ONE: 'yes', WE_OVERLAY_NO_PR: 'refuse', WE_GITHUB_AUTH: 'app', GH_CALLER: 'made-up-pass' });
    }
  });

  it('an unknown setting is reported as not honored, after one start', () => {
    const { out, starts } = probeWith('image_generation');
    expect(starts).toHaveLength(1);
    expect(out.results.map((r) => r.honored)).toEqual([null, null]);
  });
});

describe('worker-result-probe pure helpers', () => {
  it('matchesProbeShape accepts exactly the probe schema shape', () => {
    expect(matchesProbeShape({ outcome: 'done', note: 'hi' })).toBe(true);
    expect(matchesProbeShape({ outcome: 'maybe', note: 'hi' })).toBe(false);
    expect(matchesProbeShape({ outcome: 'done' })).toBe(false);
    expect(matchesProbeShape({ outcome: 'done', note: 'x', extra: 1 })).toBe(false);
    expect(matchesProbeShape(null)).toBe(false);
    expect(matchesProbeShape([])).toBe(false);
  });
  it('tryParse returns null for non-JSON', () => {
    expect(tryParse('{"a":1}')).toEqual({ a: 1 });
    expect(tryParse('nope')).toBeNull();
  });
  it('main refuses an unknown --only name instead of printing an empty clean run', () => {
    expect(main(['--only=codex-exec', '--json'])).toBe(2);
  });
  it('the probe schema is strict (all keys required, no extras) so all three CLIs accept it', () => {
    expect(PROBE_SCHEMA.additionalProperties).toBe(false);
    expect(PROBE_SCHEMA.required.sort()).toEqual(Object.keys(PROBE_SCHEMA.properties).sort());
  });
});
