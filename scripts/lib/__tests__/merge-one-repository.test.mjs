import { describe, expect, it, vi } from 'vitest';
import { mergePr } from '../pr-merge-gate.mjs';

describe('a merge is asked about and sent for one repository', () => {
  const send = (over) => {
    const exec = vi.fn(() => '');
    const call = () => mergePr({ pr: 1, caller: 'drain', exec, env: {}, log: { write() {} }, ...over });
    return { exec, call };
  };

  it('two different names send nothing', () => {
    const { exec, call } = send({ repo: 'web-everything/web-everything', ownerRepo: 'frontier-ui/frontierui' });
    expect(call).toThrow('nothing was sent');
    expect(exec).not.toHaveBeenCalled();
  });

  it.each([
    ['the same name twice', { repo: 'o/r', ownerRepo: 'o/r' }, 'o/r'],
    ['the same name in other letters', { repo: 'O/R', ownerRepo: 'o/r' }, 'O/R'],
    ['only the name asked about', { ownerRepo: 'o/r' }, 'o/r'],
  ])('%s: the call names it', (_name, over, slug) => {
    const { exec, call } = send(over);
    call();
    expect(exec.mock.calls[0][1]).toEqual(expect.arrayContaining(['--repo', slug]));
  });
});
