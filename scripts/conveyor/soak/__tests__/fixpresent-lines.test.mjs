/**
 * @repo-scanning-test scope=full — asks every break its fix-presence question against this checkout; imports none of
 * the sources it judges.
 *
 * The soak shards do not run on a pull request, so a change that drops a line or a marker a break recognises its
 * repair by was first seen in the merge queue. This asks every break what the soak run asks
 * (`resolveFixPresent`), without running a scenario. It catches lost lines and markers only: a break that recognises
 * its repair by behaviour is not judged here and needs no marker. A break whose question throws is reported.
 */
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const BREAKS_DIR = join(HERE, '..', 'breaks');
const ROOT = resolve(HERE, '..', '..', '..', '..');

// Breaks whose text is already gone on main, each with why. Take an entry off once its break finds its fix again.
const KNOWN_ABSENT = Object.freeze({
  'critical-fix-inherited-route': '8782e59419 removed the "critical-work fallback" text when critical repairs went to Codex first',
  'overlay-main-sync-corrupt-alerts': '75313c5655 replaced rateLimitedAlert with the two-hour streak alert',
});

// Runs in a plain node process, because some break modules need a forks pool to load. It loads the registry and calls
// resolveFixPresent. A node child that a check would start to replay behaviour is first answered with an empty "ok"
// without starting it: such children are slow and can time out on a busy runner. A check that needs the child's answer
// throws on the empty one, and is then asked again with its children really started. The other wrappers only take
// notes, so that a failure can name the file and the text. A second argument names a module whose default export is a
// list of breaks to ask instead of the registry (for the planted case below).
const PROBE = `
import fs from 'node:fs';
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { discoverModuleFiles } from '../../registry-discovery.mjs';
import { resolveFixPresent } from '../breaks-shape.mjs';
import { BREAKS } from './index.mjs';

const root = process.argv[1], fileById = new Map();
for (const file of discoverModuleFiles('.')) fileById.set((await import(pathToFileURL(join(process.cwd(), file)).href)).default.id, file);

const { readFileSync, existsSync } = fs, { spawnSync, execFileSync } = cp;
const { includes, indexOf } = String.prototype, { test } = RegExp.prototype;
const isNode = (command) => command === process.execPath || command === 'node';
function ask(b, fakeNode) {
  const sources = new Map(), reads = new Set(), notes = new Set();
  let asked = false, faked = false;
  const miss = (text, wanted) => {
    const path = sources.get(String(text));
    if (path) notes.add(path + ' does not have ' + wanted);
  };
  const absent = (path) => { const name = relative(root, String(path)); reads.add(name); notes.add(name + ' is not there'); };
  fs.readFileSync = function (path, ...rest) {
    let out;
    try { out = readFileSync.call(this, path, ...rest); }
    catch (e) { absent(path); throw e; }
    const name = relative(root, String(path));
    reads.add(name);
    if (typeof out === 'string') sources.set(out, name);
    return out;
  };
  fs.existsSync = (path) => { const found = existsSync(path); if (!found) absent(path); return found; };
  cp.spawnSync = (command, ...rest) => {
    if (!isNode(command)) { asked = true; return spawnSync(command, ...rest); }
    if (!fakeNode) return spawnSync(command, ...rest);
    faked = true;
    return { status: 0, signal: null, stdout: '', stderr: '' };
  };
  cp.execFileSync = (command, ...rest) => {
    if (!isNode(command)) { asked = true; return execFileSync(command, ...rest); }
    if (!fakeNode) return execFileSync(command, ...rest);
    faked = true;
    return '';
  };
  syncBuiltinESMExports();
  String.prototype.includes = function (wanted, ...rest) {
    const found = includes.call(this, wanted, ...rest);
    if (!found) miss(this, JSON.stringify(wanted));
    return found;
  };
  String.prototype.indexOf = function (wanted, ...rest) {
    const at = indexOf.call(this, wanted, ...rest);
    if (at < 0) miss(this, JSON.stringify(wanted));
    return at;
  };
  RegExp.prototype.test = function (text) {
    const found = test.call(this, text);
    if (!found) miss(text, 'a match for ' + String(this));
    return found;
  };
  let present = false, error = '';
  try { present = resolveFixPresent(b, root); }
  catch (e) { error = String(e.message ?? e); }
  finally {
    Object.assign(fs, { readFileSync, existsSync });
    Object.assign(cp, { spawnSync, execFileSync });
    syncBuiltinESMExports();
    Object.assign(String.prototype, { includes, indexOf });
    RegExp.prototype.test = test;
  }
  return { present, error, reads, notes, asked, faked };
}

const planted = process.argv[2];
const rows = [];
for (const b of planted ? (await import(planted)).default : BREAKS) {
  // A fixCommit break recognises its repair by history, not by text or marker.
  if (b.fixPresent.fixCommit) continue;
  let answer = ask(b, true);
  if (answer.error && answer.faked) answer = ask(b, false);
  const { present, error, reads, notes, asked } = answer;
  // False without a throw, with nothing read and nothing asked of git or another tool, is a behaviour answer, which is
  // not judged here.
  if (present || !(b.fixPresent.marker || reads.size || asked || error)) continue;
  const looksFor = b.fixPresent.marker
    ? 'exactly one export named ' + b.fixPresent.marker + ' in a tracked .mjs or .js file'
    : notes.size ? [...notes].join('; ') : 'see its fixPresent: ' + String(b.fixPresent);
  rows.push({ id: b.id, file: 'scripts/conveyor/soak/breaks/' + fileById.get(b.id),
    looksFor: looksFor + (error ? ' (it threw: ' + error + ')' : ''), reads: [...reads] });
}
process.stdout.write(JSON.stringify(rows), () => process.exit(0));
`;

const probe = (...more) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', PROBE, ROOT, ...more],
  { cwd: BREAKS_DIR, encoding: 'utf8', timeout: 110_000, maxBuffer: 8 * 1024 * 1024 }));

describe('soak breaks — the lines they recognise their repair by are still there', () => {
  it('reports a break whose question throws before it has read anything', () => {
    // A function fixPresent is allowed only under a grandfathered id, so the made-up break borrows one.
    const [owner] = JSON.parse(readFileSync(join(HERE, '..', 'fixpresent-grandfather.json'), 'utf8'));
    const planted = `export default [{ id: ${JSON.stringify(`${owner}/planted`)}, title: 't', card: 'c',
      fixedBy: { sha: 's', where: 'w' }, run() {}, judge() {},
      fixPresent() { throw new Error('planted throw'); } }];`;
    const rows = probe(`data:text/javascript,${encodeURIComponent(planted)}`);
    expect(rows.map((r) => r.id)).toEqual([`${owner}/planted`]);
    expect(rows[0].looksFor).toContain('it threw: planted throw');
    expect(rows[0].reads).toEqual([]);
  }, 120_000);

  it('every break that looks for text or a marker finds it, apart from the known list', () => {
    const rows = probe();
    const lost = rows.filter((r) => !Object.hasOwn(KNOWN_ABSENT, r.id)).map((r) =>
      `${r.id} (${r.file}) no longer finds its fix. It looks for: ${r.looksFor}. Files it read: ${r.reads.join(', ') || 'none'}`);
    expect(lost, 'Keep the text or export the break looks for, or change its fixPresent in the same pull request').toEqual([]);
    const back = Object.keys(KNOWN_ABSENT).filter((id) => !rows.some((r) => r.id === id));
    expect(back, 'These find their fix again (or are gone): take them off KNOWN_ABSENT').toEqual([]);
  }, 120_000);
});
