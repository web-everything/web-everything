// @vitest-environment node
/** Front matter has a size limit, and what a failed `gh` call prints is not passed on as it stands. */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchCardScopeAtRef } from '../conveyor/reconcile-fix-dispatch.mjs';
import { gatherPrFacts } from '../merge-gate-check.mjs';

const readFrontMatter = createRequire(import.meta.url)('../lib/front-matter.cjs');

/** Nine names of the one before, `levels` times: a few hundred bytes that stand for 9^levels entries. */
const aliases = (levels) => ['---', 'a0: &a0 ["xxxxxxxx"]',
  ...Array.from({ length: levels }, (_, i) => `a${i + 1}: &a${i + 1} [${Array(9).fill(`*a${i}`).join(', ')}]`),
  `scope: [*a${levels}]`, '---', 'body'].join('\n');

describe('front matter', () => {
  it('is refused when its aliases stand for far more than is written', () => {
    expect(() => readFrontMatter(aliases(7))).toThrow(/too large/);
    expect(() => readFrontMatter('---\na: &a [*a]\n---\n')).toThrow();
  });

  it('is read as before for an ordinary card with an alias', () => {
    expect(readFrontMatter('---\na: &a [one]\nb: *a\n---\ntext').data).toEqual({ a: ['one'], b: ['one'] });
  });

  it('gives only the text entries of a scope', () => {
    const card = '---\nscope:\n  - we:a.mjs\n  - [nested]\n  - { k: v }\n  - 7\n---\n';
    const exec = () => Buffer.from(card).toString('base64');
    expect(fetchCardScopeAtRef('backlog/1-x.md', 'a'.repeat(40), { exec, repo: 'o/n' })).toEqual(['we:a.mjs']);
  });
});

// Made-up values in the forms a message can carry them.
const LEAKS = ['made up value with blanks', 'lowercase_made_up_123', 'first made-up line', 'second made-up line', 'cutshortmadeup'];
const STDERR = `HTTP 502 password="${LEAKS[0]}"\napi_token=${LEAKS[1]}\nsecret: "${LEAKS[2]}\n${LEAKS[3]}"\nAuthorization: Bearer ${LEAKS[4]}`;
const fails = () => { throw Object.assign(new Error(`Command failed\n${STDERR}`), { stderr: STDERR, status: 4 }); };

afterEach(() => vi.restoreAllMocks());

describe('merge gate: an author account that cannot be read', () => {
  it('is said with a fixed text and the exit code only', () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const exec = (bin, args) => {
      if (bin === 'gh' && args[0] === 'pr') return JSON.stringify({ number: 1, id: 'PR_made_up_unread', labels: [], author: { login: 'app/web-everything' } });
      return fails();
    };
    try { gatherPrFacts({ repo: 'o/n', num: 1, cwd: tmpdir(), defaultBranch: 'main', exec }); } catch { /* the later reads fail too */ }
    const said = write.mock.calls.map(([line]) => String(line)).join('');
    expect(said).toContain('merge-gate-check: PR author account unreadable (exit 4)');
    for (const leak of LEAKS) expect(said).not.toContain(leak);
  });
});

describe('review detail: a failed gh call', () => {
  const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'review-detail.mjs');
  const run = (gh) => {
    const dir = mkdtempSync(join(tmpdir(), 'review-detail-'));
    try {
      writeFileSync(join(dir, 'gh'), `#!${process.execPath}\n${gh}\n`);
      chmodSync(join(dir, 'gh'), 0o755);
      return spawnSync(process.execPath, [script, '1', '--repo=o/n', '--json'], { encoding: 'utf8', env: { ...process.env, PATH: dir } });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  const say = `process.stderr.write(${JSON.stringify(STDERR)}); process.exit(4);`;

  it('in the account lookup is said with a fixed text', () => {
    const view = JSON.stringify({ number: 1, comments: [{ id: 'IC_made_up_detail', author: { login: 'web-everything' }, body: 'x' }] });
    const out = run(`if (process.argv[2] === 'pr') process.stdout.write(${JSON.stringify(view)}); else { ${say} }`);
    expect(out.status).toBe(1);
    expect(JSON.parse(out.stdout)).toEqual({ error: 'review detail: comment accounts unreadable' });
  });

  it('in the request read is said with a fixed text and the exit code only', () => {
    const out = run(say);
    expect(out.status).toBe(1);
    expect(JSON.parse(out.stdout)).toEqual({ error: 'gh pr view failed (exit 4)' });
    for (const leak of LEAKS) expect(`${out.stdout}${out.stderr}`).not.toContain(leak);
  });
});
