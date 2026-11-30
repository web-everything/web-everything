import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readCompletePrComments } from '../conveyor/pr-comments-complete.mjs';
import { fakeGh, prestagePorts } from './fixtures/merge-ai-prs-fake-ports.mjs';

const roots = [];
afterEach(() => roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })));

function reader(transport, comments) {
  const dir = mkdtempSync(join(tmpdir(), 'complete-comment-fixture-'));
  roots.push(dir);
  const fixture = join(dir, 'pr.json'), log = join(dir, 'calls.jsonl'), shim = join(dir, 'gh.cjs');
  writeFileSync(fixture, JSON.stringify({ number: 42, comments: [], peers: [{ number: 43, comments }] }));
  writeFileSync(shim, fakeGh);
  const env = { ...process.env, PRESTAGE_PR: fixture, PRESTAGE_LOG: log };
  const exec = (_file, args) => {
    if (transport === 'executable') return execFileSync(process.execPath, [shim, ...args], { env, encoding: 'utf8' });
    const result = prestagePorts.gh(args, env);
    if (result.status) throw new Error(result.stderr);
    return result.stdout;
  };
  return () => readCompletePrComments(43, { repo: 'web-everything/web-everything', exec });
}

describe.each(['port', 'executable'])('complete comment fixture via %s', transport => {
  it('reads a peer thread past 100 comments with exact bodies, authors and node ids', () => {
    const comments = Array.from({ length: 101 }, (_, index) => ({ id: `IC_peer_${index}`,
      body: `comment ${index}: \\literal\\n\tcolumn\r\nnext line`, createdAt: '2026-11-29T00:00:00Z', author: { login: 'chalbert' } }));
    comments[100].body += '\n<!-- reviewed-sha: ' + 'a'.repeat(40) + ' -->';
    expect(reader(transport, comments)()).toEqual(comments);
  });

  it('proves a positively empty thread', () => {
    expect(reader(transport, [])()).toEqual([]);
  });

  it('preserves duplicate identities so the real reader refuses the thread', () => {
    const comment = { id: 'IC_duplicate', body: 'accept', author: { login: 'chalbert' } };
    expect(reader(transport, [comment, comment])).toThrow('unique comment node ids');
  });

  it('preserves missing authors so the real reader refuses the thread', () => {
    expect(reader(transport, [{ body: 'accept' }])).toThrow('non-empty author login');
  });
});
