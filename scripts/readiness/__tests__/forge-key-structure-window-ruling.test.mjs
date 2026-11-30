// @vitest-environment node
import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {keyStructureFinding} from '../forge-key-structure.mjs';
import {credentialBufferFinding,credentialContentFinding} from '../forge-exec-manifest.mjs';

const q='"';
const bt='`';
const pad=n=>' '.repeat(n);
const stray='an unclosed '+q+' ';
const kty=q+['k','ty'].join('')+q+':'+q+'oct'+q;
const key=q+'k'+q+':'+q+'YQ'+q;
const FINDING='private-key-structure';
const EXHAUSTED='private-key-scan-budget-exhausted-use-local';

function refuses(name,text,finding) {
  const bytes=Buffer.from(text);
  expect(keyStructureFinding(bytes),name).toBe(finding);
  expect(credentialBufferFinding(bytes),name).toBe(finding);
}

describe('ruling FORGE-KEYSCAN-WINDOW-RULING: the candidate window stays fail-closed',()=>{
  it('a key object closed early by a scheme-like line comment never passes',()=>{
    refuses('F1',stray+'{'+kty+', x: 1?b://}\n c, '+key+'} tail',FINDING);
    refuses('F1p',stray+'{'+kty+', x: 1?b://}\n c,'+pad(70000)+key+'} tail',EXHAUSTED);
  });
  it('an unclosed key object far from the end of the file never passes',()=>{
    refuses('F2',stray+'{'+kty+','+key+pad(70000)+' tail',EXHAUSTED);
  });
  it('a padded key object closed early by a template literal never passes',()=>{
    refuses('F3',stray+'{ '+pad(70000)+' x:'+bt+'}'+bt+', '+kty+','+key+' } tail',EXHAUSTED);
  });
  it('this file itself is admitted by both credential entry points',()=>{
    const self=readFileSync(new URL(import.meta.url));
    expect(keyStructureFinding(self)).toBeNull();
    expect(credentialBufferFinding(self)).toBeNull();
    expect(credentialContentFinding(Buffer.from('scripts/readiness/__tests__/forge-key-structure-window-ruling.test.mjs'),self)).toBeNull();
  });
});
