import { describe, it, expect } from 'vitest';
import { scanUnknownPrefixes, runUnknownPrefixScan } from '../unknown-prefix-scan.mjs';

const item = (file, frontmatter) => ({ file, text: `---\n${frontmatter}\n---\n# Fixture\n` });

describe('LS-GUARD production-parser scope scan', () => {
  it('inline array scope is scanned', () => {
    const result = scanUnknownPrefixes([item('backlog/1-inline.md', 'status: open\nscope: [we:a, outside:b]')]);
    expect(result.flagged).toEqual([{ file: 'backlog/1-inline.md', id: '1', status: 'open', unknown: ['outside'] }]);
    expect(result.cleared).toBe(false);
  });
  it('multiline array with an unknown second entry is scanned', () => {
    const result = scanUnknownPrefixes([item('backlog/2-multiline.md', 'status: open\nscope:\n  - we:a\n  - outside:b')]);
    expect(result.flagged).toEqual([{ file: 'backlog/2-multiline.md', id: '2', status: 'open', unknown: ['outside'] }]);
    expect(result.cleared).toBe(false);
  });
  it('scalar scope is ignored, as the loader ignores it', () => {
    const result = scanUnknownPrefixes([item('backlog/3-scalar.md', 'scope: outside:b')]);
    expect(result.ignored).toEqual([{ file: 'backlog/3-scalar.md', id: '3', reason: 'non-array-scope' }]);
    expect(result.flagged).toEqual([]);
    expect(result.cleared).toBe(true);
  });
  it('malformed frontmatter blocks clearance', () => {
    const result = scanUnknownPrefixes([item('backlog/4-bad.md', 'graduatedTo: a: b')]);
    expect(result.failures).toEqual([{ file: 'backlog/4-bad.md', id: '4', reason: expect.any(String) }]);
    expect(result.failures[0].reason.length).toBeGreaterThan(0);
    expect(result.parsed).toBe(result.files - 1);
    expect(result.flagged).toEqual([]);
    expect(result.cleared).toBe(false);
  });
  it('registered-only corpus clears, terminal items do not block', () => {
    const result = scanUnknownPrefixes([
      item('backlog/5-we.md', 'status: open\nscope: [we:a]'),
      item('backlog/6-ls.md', 'status: open\nscope: [longshore:x]'),
      item('backlog/7-resolved.md', 'status: resolved\nscope: [outside:b]'),
      item('backlog/8-closed.md', 'status: closed\nscope: [outside:c]'),
    ]);
    expect(result).toMatchObject({ cleared: true, files: 4, parsed: 4, failures: [], flagged: [], ignored: [] });
    expect(result.terminal).toEqual([
      { file: 'backlog/7-resolved.md', id: '7', status: 'resolved', unknown: ['outside'] },
      { file: 'backlog/8-closed.md', id: '8', status: 'closed', unknown: ['outside'] },
    ]);
  });
  it('scan output is identifiable by file and item ID', () => {
    const result = scanUnknownPrefixes([
      item('backlog/xab12cd-other.md', 'scope: [we:a]'),
      item('backlog/1695-perm-sim.md', 'status: open\nscope:\n  - we:a\n  - outside:b'),
      item('backlog/77-bad.md', 'graduatedTo: a: b'),
    ]);
    expect(result.parsedFiles).toEqual(['backlog/1695-perm-sim.md', 'backlog/xab12cd-other.md']);
    expect(result.parsed).toBe(2);
    expect(result.flagged).toEqual([{ file: 'backlog/1695-perm-sim.md', id: '1695', status: 'open', unknown: ['outside'] }]);
    expect(result.failures).toEqual([{ file: 'backlog/77-bad.md', id: '77', reason: expect.any(String) }]);
    expect(result.cleared).toBe(false);
  });
  it('uses loader normalization and retains an ID without a hyphen', () => {
    const result = scanUnknownPrefixes([item('backlog/99.md', 'scope: ["WE:a MY_REPO:b"]')]);
    expect(result.flagged).toEqual([{ file: 'backlog/99.md', id: '99', status: undefined, unknown: ['my_repo'] }]);
  });
  it.each(['directory', 'read'])('CLI refuses unreadable %s input with a named reason', failure => {
    const lines = [];
    const errors = [];
    const code = runUnknownPrefixScan(['fixture/backlog'], {
      list: () => { if (failure === 'directory') throw new Error('fixture directory denied'); return ['1-a.md']; },
      read: () => { throw new Error('fixture file denied'); },
      write: line => lines.push(line), writeErr: line => errors.push(line),
    });
    expect(code).toBe(1);
    expect(errors.join('')).toContain('unknown-prefix-scan: input-unreadable');
    expect(lines).toEqual([]);
  });
  it.each([true, false])('CLI uses the loader file filter and exits from clearance (%s)', cleared => {
    const lines = [];
    const reads = [];
    const code = runUnknownPrefixScan(['fixture/backlog'], {
      list: () => ['1-a.md', 'nested/2.md', 'nested\\3.md', 'notes.txt'],
      read: file => { reads.push(file); return item('unused', `status: open\nscope: [${cleared ? 'we' : 'outside'}:a]`).text; },
      write: line => lines.push(line), writeErr: () => { throw new Error('unexpected stderr'); },
    });
    expect(reads).toEqual(['fixture/backlog/1-a.md']);
    expect(JSON.parse(lines[0])).toMatchObject({ cleared, files: 1, parsed: 1 });
    expect(code).toBe(cleared ? 0 : 1);
  });
});
