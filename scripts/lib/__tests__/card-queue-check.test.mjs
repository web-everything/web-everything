// @vitest-environment node
// A card that would stop the merge queue is named when it is made and on its pull request.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { cardQueueFinding, main } from '../card-queue-check.mjs';
import { planScaffold } from '../../operations/scaffold.mjs';
import { fileItemOperation } from '../../operations/file-item.mjs';
import {
  defaultExec, drainPendingPrevention, foldOpenSingles, landPreventionCard, queueStopReason, runLandPreventionCardCli,
} from '../../operations/land-prevention-card.mjs';
import { advanceWhileRunning, startRun } from '../../operations/engine.mjs';
import { createRegistry } from '../../operations/registry.mjs';
import { FILE_ITEM_OP } from '../../operations/file-item.mjs';
import { APPROVAL_PREVENTION_DIGEST_KEY_SEP, APPROVAL_PREVENTION_KEY_PREFIX } from '../approval-prevention-notice.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
// Put together from pieces, so that no scan takes it for real.
const token = ['ghp', '_', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4'].join('');
const keyBody = ['MIIEow', 'IBAAKCAQEA0fake'].join('');
const keyBlock = [`${'-'.repeat(5)}BEGIN RSA ${'PRIVATE'} KEY-----`, keyBody, `${'-'.repeat(5)}END RSA ${'PRIVATE'} KEY-----`].join('\n');
const flaggedPath = 'backlog/x1abcde-the-credential-check-lets-a-value-through.md';
const card = (body) => `---\nkind: story\nstatus: open\n---\n# A card\n\n${body}\n`;
const read = { existingIds: [], today: '2026-01-01', dir: '' };
const filing = { title: 'Guard the credential check', kind: 'story', size: '3', scope: 'we:scripts/a.mjs' };

describe('cardQueueFinding', () => {
  it('refuses a value of a credential form under a credential-like name, with the line and without the value', () => {
    const finding = cardQueueFinding({ path: flaggedPath, text: card(`For example ${token} gets through.`) });
    expect(finding).toMatchObject({ rule: 'github-token', line: 7 });
    expect(finding.reason).toContain('line 7');
    expect(finding.reason).not.toContain(token);
    expect(finding.reason).not.toContain(token.slice(4));
  });

  it('passes a card that only talks about credentials', () => {
    expect(cardQueueFinding({ path: flaggedPath, text: card('A token, a password: the check must refuse each secret.') })).toBeNull();
  });

  it('answers as the queue test does for a name that is not credential-like', () => {
    expect(cardQueueFinding({ path: 'backlog/x1abcde-a-card.md', text: card(token) })).toBeNull();
  });

  it('refuses a prepared decision card that reaches the decision page as raw markdown, numbered or not yet', () => {
    const text = '---\nkind: decision\nstatus: open\npreparedDate: 2026-01-01\ntitle: "A **half bold title"\n---\n# x\n';
    for (const id of ['9999', 'x1abcde']) {
      expect(cardQueueFinding({ path: `backlog/${id}-a-choice.md`, text })).toMatchObject({ rule: 'decision-page' });
    }
  });
});

describe('the line that is named', () => {
  it('is the line of the rule that is named, not of another finding before it', () => {
    const text = card(`One ${token}.\n\nTwo.\n\n${keyBlock}`);
    const line = text.split('\n').findIndex((l) => l.includes('BEGIN')) + 1;
    expect(cardQueueFinding({ path: flaggedPath, text })).toMatchObject({ rule: 'pem-header', line });
  });

  it('is found in the bytes as they are, for bytes that are no text', () => {
    const text = Buffer.concat([Buffer.from('one\ntwo\n'), Buffer.from([0xff, 0xfe]), Buffer.from('\nfour\nfive\n')]);
    expect(cardQueueFinding({ path: flaggedPath, text })).toMatchObject({ rule: 'unsupported-text-encoding', line: 3 });
  });
});

describe('the check of a merge commit', () => {
  const check = (add, { addAll = true } = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'card-queue-main-'));
    const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, stdio: 'pipe' });
    try {
      mkdirSync(join(dir, 'backlog'));
      git('init', '-q');
      git('commit', '-q', '--allow-empty', '-m', 'base');
      add(dir);
      if (addAll) git('add', '-A');
      git('commit', '-q', '-m', 'change');
      let said = '';
      const status = main({ root: dir, write: (line) => { said += `${line}\n`; } });
      return { status, said };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };

  it('escapes the file name in the annotation', () => {
    const { status, said } = check((dir) => writeFileSync(join(dir, 'backlog/x1abcde-credential-100%.md'), card(token)));
    expect(status).toBe(1);
    expect(said).toContain('::error::"backlog/x1abcde-credential-100%25.md" ');
  });

  it.each([
    ['as it is', token],
    ['with an escaped character', token.replace('g', '\\x67')],
    ['with a backslash inside', token.replace('_', '\\_')],
  ])('shows no part of a file name that holds a value %s', (_, value) => {
    const { status, said } = check((dir) => writeFileSync(join(dir, `backlog/x1abcde-credential-${value}.md`), card(token)));
    expect(status).toBe(1);
    expect(said).toContain('::error::"[name of file 1 not shown]" ');
    expect(said).not.toContain('x1abcde');
    expect(said).not.toContain(token.slice(4));
  });

  // Put into the index only: no file system has to accept the name.
  const indexOnly = (dir, name) => {
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: dir, input: card('Text.'), encoding: 'utf8' }).trim();
    execFileSync('git', ['update-index', '-z', '--index-info'],
      { cwd: dir, input: Buffer.concat([Buffer.from(`100644 ${blob}\t`), name, Buffer.from([0])]) });
  };

  it.each([
    ['whose bytes are no UTF-8', Buffer.concat([Buffer.from(`backlog/x1abcde-${token}-`), Buffer.from([0xff]), Buffer.from('.md')]),
      'not plain UTF-8', '[name of file 1 not shown]'],
    ['that holds a value and is not there to read', Buffer.from(`backlog/x1abcde-${token}.md`),
      'could not be read', '[name of file 1 not shown]'],
    ['that is not there to read', Buffer.from('backlog/x1abcde-a-card.md'), 'could not be read', 'backlog/x1abcde-a-card.md'],
  ])('is red, and says which file, for a card %s', (_, name, reason, shown) => {
    const { status, said } = check((dir) => indexOnly(dir, name), { addAll: false });
    expect(status).toBe(1);
    expect(said).toContain(`::error::"${shown}" `);
    expect(said).toContain(reason);
    expect(said).not.toContain(token.slice(4));
    expect(said).not.toContain('ENOENT');
  });

  it('does not follow a link', () => {
    const { status, said } = check((dir) => {
      writeFileSync(join(dir, 'elsewhere'), card(token));
      symlinkSync('../elsewhere', join(dir, flaggedPath));
    });
    expect(status).toBe(1);
    expect(said).toContain('not a plain file');
    expect(said).not.toContain('line 7');
  });

  it('does not read a file over the size limit', () => {
    const { status, said } = check((dir) => writeFileSync(join(dir, 'backlog/x1abcde-a-card.md'), card('x'.repeat(2 * 1024 * 1024))));
    expect(status).toBe(1);
    expect(said).toContain('not a plain file of at most');
  });
});

describe('a stored card that is taken up again', () => {
  const rel = 'backlog/x1abcde-the-credential-check.md';
  const stored = card(`It lets ${token} through.`);

  it('is not written or admitted from the spool, and the entry stays', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'card-queue-spool-'));
    try {
      writeFileSync(join(dir, 'x1abcde.json'), JSON.stringify({ cardId: 'x1abcde', rel, content: stored }));
      const batch = vi.fn(async () => ({ batched: true, batchRef: 'lane/b' }));
      let said = '';
      await drainPendingPrevention({ lane: join(dir, 'lane') }, { pendingDir: dir, batch, exec: () => '', write: (line) => { said += line; } });
      expect(batch).not.toHaveBeenCalled();
      expect(existsSync(join(dir, 'x1abcde.json'))).toBe(true);
      expect(existsSync(join(dir, 'lane', rel))).toBe(false);
      expect(said).toContain('line 7');
      expect(said).not.toContain(token);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('is not admitted from an open single, and says why without the value', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'card-queue-fold-'));
    try {
      const batch = vi.fn(async () => ({ batched: true, batchRef: 'lane/b' }));
      const head = 'a'.repeat(40);
      const exec = (cmd, args) => {
        if (cmd === 'gh') return JSON.stringify([{ number: 1, headRefName: 'lane/x-prevention-card', headRefOid: head, files: [{ path: rel }] }]);
        if (args.includes('diff')) return `A\t${rel}\n`;
        return args.includes('show') ? stored : '';
      };
      let said = '';
      const result = await foldOpenSingles({ lane: dir }, { exec, batch, write: (line) => { said += line; } });
      expect(batch).not.toHaveBeenCalled();
      expect(result.notFolded[0].reason).toContain('line 7');
      expect(said).toContain('a GitHub token');
      expect(said + JSON.stringify(result)).not.toContain(token);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('a stored card is read as the pull request check reads it', () => {
  const rel = 'backlog/x1abcde-the-credential-check.md';
  const head = 'a'.repeat(40);
  const noText = Buffer.concat([Buffer.from(card('The token check.')), Buffer.from([0xff, 0xfe, 0x41])]);
  const large = card('x'.repeat(2 * 1024 * 1024));
  const batched = () => vi.fn(async () => ({ batched: true, batchRef: 'lane/b' }));
  const inDir = async (run) => {
    const dir = mkdtempSync(join(tmpdir(), 'card-queue-stored-'));
    try { await run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  const drain = async (dir, entry, exec = () => '') => {
    writeFileSync(join(dir, 'x1abcde.json'), entry);
    const batch = batched();
    let said = '';
    await drainPendingPrevention({ lane: join(dir, 'lane') }, { pendingDir: dir, batch, exec, write: (line) => { said += line; } });
    return { batch, said };
  };

  it('refuses a card over the size limit', () => {
    expect(cardQueueFinding({ path: 'backlog/x1abcde-a-card.md', text: large })).toMatchObject({ rule: 'too-large' });
  });

  it('does not admit a spooled card over the size limit', () => inDir(async (dir) => {
    const { batch, said } = await drain(dir, JSON.stringify({ cardId: 'x1abcde', rel: 'backlog/x1abcde-a-card.md', content: large }));
    expect(batch).not.toHaveBeenCalled();
    expect(said).toContain('over 1048576 bytes');
  }));

  it('does not admit a spool entry whose bytes are no text', () => inDir(async (dir) => {
    const [before, after] = JSON.stringify({ cardId: 'x1abcde', rel, content: 'HERE' }).split('HERE');
    const { batch } = await drain(dir, Buffer.concat([Buffer.from(before), Buffer.from([0xff]), Buffer.from(after)]));
    expect(batch).not.toHaveBeenCalled();
    expect(existsSync(join(dir, 'x1abcde.json'))).toBe(true);
  }));

  it('asks about the bytes of an open single, as they are', () => inDir(async (dir) => {
    const git = (...args) => execFileSync('git', ['-C', dir, ...args], { input: noText, encoding: 'utf8' }).trim();
    git('init', '-q');
    const blob = git('hash-object', '-w', '--stdin');
    const exec = (cmd, args, opts) => {
      if (cmd === 'gh') return JSON.stringify([{ number: 1, headRefName: 'lane/x-prevention-card', headRefOid: head, files: [{ path: rel }] }]);
      if (args.includes('diff')) return `A\t${rel}\n`;
      // The real runner, so that its own reading of the output is what is asked about.
      return args.includes('show') ? defaultExec('git', ['-C', dir, 'cat-file', 'blob', blob], opts) : '';
    };
    const batch = batched();
    const result = await foldOpenSingles({ lane: join(dir, 'lane') }, { exec, batch, write: () => {} });
    expect(batch).not.toHaveBeenCalled();
    expect(result.notFolded[0].reason).toContain('bytes that are not plain UTF-8 text');
  }));

  it('shows no part of a stored name that holds a value', () => inDir(async (dir) => {
    const entry = JSON.stringify({ cardId: 'x1abcde', rel: `backlog/x1abcde-${token}.md`, content: card('Text.') });
    const { said } = await drain(dir, entry, () => 'on main');
    expect(said).toContain('already on main');
    expect(said).toContain('[name of file 1 not shown]');
    expect(said).not.toContain(token.slice(4));
  }));
});

describe('the job a review starts', () => {
  it('prints the rule and the line of a refused card, without the value', async () => {
    let said = '';
    const out = (line) => { said += line; };
    const { code } = await runLandPreventionCardCli([`--title=${filing.title}`, '--kind=story', '--size=3', `--digest=It lets ${token} through.`,
      '--scope=we:scripts/a.mjs', '--parent=', '--queue=true', '--session=s'],
    { write: out, writeErr: out, exec: () => { throw new Error('unexpected'); } });
    expect(code).toBe(1);
    expect(said).toMatch(/did not land — card-text: would stop the merge queue.*line \d+ holds what looks like a GitHub token/);
    expect(said).toMatch(/FAILED at card-text — would stop the merge queue/);
    expect(said).not.toContain(token);
    expect(said).not.toContain(token.slice(4));
  });
});

describe('making a card', () => {
  const bad = { ...filing, digest: `It lets ${token} through.` };

  it('the scaffold plan refuses it and the message holds no value', () => {
    let error;
    try { planScaffold(read, bad); } catch (e) { error = e; }
    expect(error?.reason).toBe('stops-merge-queue');
    expect(error.message).not.toContain(token);
    expect(planScaffold(read, { ...filing, digest: 'It lets a token through.' }).rel).toContain('credential');
  });

  it('file-item refuses a value that arrives in the duplicate reason, before any effect', () => {
    const registry = createRegistry();
    registry.register(fileItemOperation({ readScaffoldContext: () => read, searchDuplicates: () => ({ backlog: [] }) }));
    const input = { ...filing, digest: 'Clean.', notDuplicateReason: `Not the one with ${token}.` };
    let message = '';
    try {
      const run = advanceWhileRunning(startRun({ op: FILE_ITEM_OP, id: 'card-queue', input, registry }), { registry });
      message = JSON.stringify(run);
    } catch (error) { message = error.message; }
    expect(message).toContain('would stop the merge queue');
  });

  describe('through the CLI', () => {
    let dir;
    beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'card-queue-cli-')); mkdirSync(join(dir, 'backlog')); });
    afterAll(() => rmSync(dir, { recursive: true, force: true }));
    const cli = (...args) => spawnSync(process.execPath, [join(ROOT, 'scripts/backlog.mjs'), ...args,
      `--backlog-dir=${join(dir, 'backlog')}`, '--json'], { cwd: dir, encoding: 'utf8', timeout: 30_000 });

    it('settle refuses the authored card and leaves the file as it was', () => {
      const name = 'x1abcde-the-token-check.md';
      const text = `---\nkind: story\nsize: 3\nstatus: active\nscaffoldedBy: s1\ndateOpened: "2026-01-01"\n---\n# A card\n\n${token}\n`;
      writeFileSync(join(dir, 'backlog', name), text);
      const run = cli('settle', 'x1abcde');
      expect(run.status).toBe(1);
      expect(run.stdout).toContain('would stop the merge queue');
      expect(run.stdout + run.stderr).not.toContain(token);
      expect(readFileSync(join(dir, 'backlog', name), 'utf8')).toBe(text);
    }, 60_000);

    it('scaffold refuses it', () => {
      const run = cli('scaffold', '--kind=story', '--size=3', '--title=The token check', `--digest=It lets ${token} through.`);
      expect(run.status).toBe(1);
      expect(run.stdout).toContain('would stop the merge queue');
      expect(run.stdout + run.stderr).not.toContain(token);
    }, 60_000);
  });
});

describe('a card the review service files', () => {
  const key = `${APPROVAL_PREVENTION_DIGEST_KEY_SEP}${APPROVAL_PREVENTION_KEY_PREFIX}abc123`;

  const owed = (guard) => `Owed:\n\n1. \`we:scripts/a.mjs:3\` — first guard\n2. \`we:scripts/b.mjs\` — ${guard}${key}`;
  // The job up to the step that asks for a lane.
  const file = async (change) => {
    const lines = [];
    const calls = [];
    const result = await landPreventionCard({ ...filing, ...change, session: 's', queue: 'true', parent: '' }, {
      exec: (cmd, args) => { calls.push(args.join(' ')); throw new Error('stop here'); },
      write: (line) => lines.push(line),
    });
    return { result, calls, said: lines.join('') };
  };

  it('goes on when it would not stop the queue', async () => {
    expect(queueStopReason({ ...filing, digest: owed('refuse a token') })).toBe(null);
    const { result, calls } = await file({ digest: owed('refuse a token') });
    expect(result.step).toBe('acquire');
    expect(calls.join()).toContain('acquire');
  });

  // Nothing is taken out of the text to get it through: that could take a finding, or what a guard asks for, with it.
  it.each([
    ['a value', { digest: owed(`refuse ${token}`) }],
    ['an escaped value', { digest: owed(`refuse ${token.replace('g', '\\x67')}`) }],
    ['the words that mark a key', { digest: owed(`refuse a text with ${['PRIVATE', 'KEY'].join(' ')}`) }],
    ['a key block', { digest: owed(keyBlock) }],
    ['a value in the scope', { digest: owed('guard'), scope: `we:scripts/${token}/b.mjs` }],
  ])('is not filed, and says why without the value, when it has %s', async (_, change) => {
    expect(() => planScaffold(read, { ...filing, ...change })).toThrow('would stop the merge queue');
    const { result, calls, said } = await file(change);
    expect(result).toMatchObject({ ok: false, step: 'card-text' });
    expect(result.reason).toContain('would stop the merge queue');
    expect(calls.join()).not.toContain('acquire');
    for (const value of [token, keyBody]) expect(said + result.reason).not.toContain(value);
  });
});

it.each(['run', '{"repo":"a"}', 'x'.repeat(5000)])('can be imported by a program whose first argument is no path', (argument) => {
  const url = new URL('../card-queue-check.mjs', import.meta.url).href;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(url)}); process.stdout.write('in')`, argument], { encoding: 'utf8' });
  expect([r.status, r.stdout, r.stderr]).toEqual([0, 'in', '']);
});

describe('the pull request step', () => {
  const step = yaml.load(readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8'))
    .jobs.standards.steps.find((s) => s.name === 'Card wording (merge queue)');

  // The step's own command, with a git that lists one added card.
  const run = (text) => {
    const dir = mkdtempSync(join(tmpdir(), 'card-queue-step-'));
    try {
      mkdirSync(join(dir, 'backlog'));
      mkdirSync(join(dir, 'bin'));
      symlinkSync(join(ROOT, 'scripts'), join(dir, 'scripts'));
      writeFileSync(join(dir, flaggedPath), text);
      writeFileSync(join(dir, 'bin/git'), `#!/bin/sh\nprintf '%s\\n' "$@" >&2\nprintf '%s\\0' ${flaggedPath}\n`);
      chmodSync(join(dir, 'bin/git'), 0o755);
      writeFileSync(join(dir, 'bin/node'), `#!/bin/sh\nexec "${process.execPath}" "$@"\n`);
      chmodSync(join(dir, 'bin/node'), 0o755);
      return spawnSync('/bin/bash', ['-e', '-c', step.run], { cwd: dir, env: { PATH: join(dir, 'bin'), HOME: dir },
        encoding: 'utf8', timeout: 20_000 });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };

  it('is red with the reason, without the value, for a card that would stop the queue', () => {
    expect(step.if).toContain("github.event_name == 'pull_request'");
    const result = run(card(`For example ${token}.`));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('would stop the merge queue');
    expect(result.stderr).not.toContain(token);
  }, 30_000);

  it('is red for bytes that are no text, as the queue is', () => {
    const result = run(Buffer.concat([Buffer.from(card('The token check.')), Buffer.from([0xff, 0xfe, 0x41])]));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('bytes that are not plain UTF-8 text');
  }, 30_000);

  it('is green for a card that only talks about credentials', () => {
    expect(run(card('The token check.')).status).toBe(0);
  }, 30_000);

  it('asks about added and changed cards only, against the base of the merge commit', () => {
    const asked = run(card('The token check.')).stderr;
    expect(asked).toContain(['diff', '--name-only', '--no-renames', '--diff-filter=d', '-z', 'HEAD^1', 'HEAD', '--', 'backlog/'].join('\n'));
  }, 30_000);
});
