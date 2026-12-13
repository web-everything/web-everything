/** Backlog dirs resolution (BD-1).
 * The backlog is the primary directory plus the extra directories named by WE_BACKLOG_EXTRA_DIRS, else by the backlogExtraDirs setting, in that order. A listing keeps the first copy of a file name and reports the rest as shadowed. Claim and resolve look at every directory and act only when exactly one file matches the id; two matches, in one directory or in two, are refused with no write. A claim or resolve writes the file in the directory that holds it, through the guarded writer, and refuses with no write when that directory is not writable. A missing, unreadable or invalid extra directory is reported by the resolver and never throws. Mutation consumers refuse incomplete directory evidence. Canonical aliases are counted once. With no extra directory the result is the primary directory alone. Until activation, extra directories are locked: a non-empty request from the environment or the setting yields the primary directory alone and the diagnostic extra-dirs-locked; only an in-process allowExtras argument unlocks them. Until BACKLOG-CLAIM-IO-HARDEN, claim and resolve refuse any card that is not a regular file directly in this checkout's backlog/ (backlog-cross-checkout-locked).
 */
const { readFileSync, readdirSync, realpathSync, accessSync, constants } = require('node:fs');
const { resolve, join, dirname, basename, delimiter } = require('node:path');

let lockNoticeIssued = false;
function resolveBacklogDirs({ root, env = process.env, primary = join(root, 'backlog'), config, allowExtras = false }) {
  primary = resolve(primary);
  const result = { dirs: [primary], missing: [], unreadable: [], invalid: [] };
  const invalid = (code, value) => result.invalid.push({ code, value });
  if (env.WE_BACKLOG_EXTRA_DIRS !== undefined) config = env.WE_BACKLOG_EXTRA_DIRS.split(delimiter).filter(Boolean);
  else if (config === undefined) {
    const path = join(root, 'scripts/settings/backlog-dirs.json');
    let text;
    try { text = readFileSync(path, 'utf8'); }
    catch (error) { if (error.code !== 'ENOENT') invalid('config-unreadable', path); }
    config = [];
    if (text !== undefined) {
      try { config = JSON.parse(text).backlogExtraDirs; }
      catch { invalid('config-unparseable', path); }
    }
  }
  if (!Array.isArray(config)) { invalid('config-not-array', config); return result; }
  if (config.length && allowExtras !== true) {
    invalid('extra-dirs-locked', env.WE_BACKLOG_EXTRA_DIRS !== undefined ? 'env' : 'config');
    Object.defineProperty(result, 'lockNoticeDue', { value: !lockNoticeIssued });
    lockNoticeIssued = true;
    return result;
  }
  const primaryPaths = new Set([primary]);
  try { primaryPaths.add(realpathSync(primary)); }
  catch (error) { if (error.code !== 'ENOENT') { result.unreadable.push(primary); return result; } }
  const seen = new Set();
  for (const value of config) {
    if (typeof value !== 'string') { invalid('entry-not-string', value); continue; }
    if (!value.trim()) { invalid('entry-empty', value); continue; }
    const dir = resolve(root, value);
    let real = dir;
    try { real = realpathSync(dir); }
    catch (error) {
      if (error.code !== 'ENOENT') { result.unreadable.push(dir); continue; }
    }
    if (primaryPaths.has(dir) || primaryPaths.has(real)) { invalid('duplicate-of-primary', value); continue; }
    if (seen.has(dir) || seen.has(real)) { invalid('duplicate', value); continue; }
    seen.add(dir); seen.add(real);
    try { readdirSync(dir); result.dirs.push(dir); }
    catch (error) { (error.code === 'ENOENT' ? result.missing : result.unreadable).push(dir); }
  }
  return result;
}

function crossCheckoutRefusal(verb) {
  const error = new Error(`backlog-cross-checkout-locked: refusing ${verb}; the card is not in this checkout's backlog/ and cross-checkout mutation is off until BACKLOG-CLAIM-IO-HARDEN. Run it from the checkout that owns the card.`, { cause: 'backlog-cross-checkout-locked' });
  // The JSON CLI reports thrown errors on stdout; keep the operator's refusal visible on stderr too.
  console.error(error.message);
  return error;
}

function assertMutationHome({ root, override, verb, realpath = realpathSync }) {
  const primary = join(root, 'backlog');
  if (override === undefined || override === '') return primary;
  try {
    if (realpath(resolve(override)) === realpath(primary)) return primary;
  } catch { throw crossCheckoutRefusal(verb); }
  throw crossCheckoutRefusal(verb);
}

/** Listing can report partial evidence; a mutation must never use a reduced candidate set. */
function resolveMutationBacklogDirs(options) {
  const result = resolveBacklogDirs(options);
  // A repeated spelling of an already inspected directory does not hide any candidates (BD-1 / T19).
  const invalid = result.invalid.filter(({ code }) => code !== 'duplicate');
  if (result.missing.length || result.unreadable.length || invalid.length) {
    const reasons = [
      ...(result.missing.length ? ['missing'] : []),
      ...(result.unreadable.length ? ['unreadable'] : []),
      ...invalid.map(({ code }) => code),
    ];
    throw new Error(`backlog-dirs-incomplete: ${reasons.join(', ')}; restore the configured directories or correct backlogExtraDirs before retrying.`, { cause: 'backlog-dirs-incomplete' });
  }
  return result.dirs;
}

function listBacklogEntries(dirs, { readdir = readdirSync } = {}) {
  // A backslash is a valid POSIX filename character; basename rejects host path separators.
  return dirs.flatMap(dir => readdir(dir).filter(name => /^[^/]+\.md$/.test(name) && basename(name) === name).map(name => ({ name, dir, abs: join(dir, name) })));
}
function listBacklogFiles(dirs, options) {
  const names = new Set(), files = [], shadowed = [];
  for (const entry of listBacklogEntries(dirs, options)) {
    if (names.has(entry.name)) shadowed.push({ name: entry.name, dir: entry.dir });
    else { names.add(entry.name); files.push(entry); }
  }
  return { files, shadowed };
}
function checkExtraWritable(abs, { access = accessSync } = {}) {
  try { access(dirname(abs), constants.W_OK); }
  catch { throw new Error(`extra-dir-unwritable: refusing to write extra/${basename(abs)}; make the owning directory writable and retry.`, { cause: 'extra-dir-unwritable' }); }
}
module.exports = { resolveBacklogDirs, resolveMutationBacklogDirs, assertMutationHome, crossCheckoutRefusal, listBacklogFiles, listBacklogEntries, checkExtraWritable };
