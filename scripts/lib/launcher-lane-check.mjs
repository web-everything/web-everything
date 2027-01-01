/**
 * @file scripts/lib/launcher-lane-check.mjs
 * @description The one check a launcher makes on a lane before it uses git there, and before it pushes from it.
 * Every launcher asks here, so that a new condition is added once.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { isLaneRoot } from '../guard-git-identity.mjs';
import { CONSTELLATION_REPOS, PENDING_REPOS, canonicalizeSlug } from './constellation-repos.mjs';
import { laneSettingsRefusal, launcherGitEnv } from './lane-git-hardening.mjs';
import { withHooksDisabled } from './git-hook-surface.mjs';

const READ_MAX = 64 * 1024 * 1024;
const GITHUB_ADDRESS_RE = /^(?:https:\/\/(?:[^/@:]+@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([^/]+\/[^/]+?)(?:\.git)?\/?$/i;

/**
 * The one repository a lane may push to: the one its pool is named for, else the one the caller names. A caller's
 * name that disagrees with the pool's, or is unknown, gives none. PURE.
 */
function expectedRepo(pool, named) {
  const repos = [...Object.entries(CONSTELLATION_REPOS), ...Object.entries(PENDING_REPOS)];
  const own = repos.find(([, repo]) => repo.dirs.includes(pool));
  if (named === null) return own?.[1] ?? null;
  const asked = repos.find(([key, repo]) => key === named || repo.slug === canonicalizeSlug(named));
  return asked && (!own || own[0] === asked[0]) ? asked[1] : null;
}

/** Why the lane's push address is not the known one, else null. `listing` is the scoped settings listing. PURE. */
function addressRefusal(listing, remote, repo) {
  const parts = String(listing).split('\0');
  const urls = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const cut = parts[i + 1].indexOf('\n');
    // As git reads a setting: the first and the last word in any case, the remote's name between them letter by letter.
    const words = /^remote\.(.*)\.([^.]*)$/is.exec(cut < 0 ? parts[i + 1] : parts[i + 1].slice(0, cut));
    if (words?.[1] !== remote) continue;
    const key = words[2].toLowerCase();
    if (key === 'pushurl') return 'the lane has a separate push address; not pushing from it';
    if (key === 'url') urls.push(cut < 0 ? '' : parts[i + 1].slice(cut + 1));
  }
  if (urls.length !== 1) return 'the lane does not have exactly one address to push to; not pushing from it';
  const slug = GITHUB_ADDRESS_RE.exec(urls[0])?.[1];
  return slug && canonicalizeSlug(slug).toLowerCase() === repo.slug.toLowerCase()
    ? null : 'the lane\'s push address is not the known address of its repository; not pushing from it';
}

const linkEntries = (listing) => String(listing).split('\0').filter((record) => record.startsWith('160000 '))
  .map((record) => record.slice(record.indexOf('\t') + 1));

/** Does the folder hold any entry, or is it something other than a plain folder? */
function holdsEntries(path) {
  let stat;
  try { stat = lstatSync(path); } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  return !stat.isDirectory() || readdirSync(path).length > 0;
}

/** Files git writes in place, without a new file of its own. */
const WRITTEN_IN_PLACE = new Set(['COMMIT_EDITMSG', 'MERGE_MSG', 'SQUASH_MSG', 'FETCH_HEAD']);

/**
 * Would something git writes in this git folder land in another place? Git writes through a link at any depth, and
 * into a file that has a second name. Its programs folder is left out: a launcher runs nothing from it. Objects may
 * have a second name, as in a local clone: git never writes into one that is there. An `alternates` file is no link.
 */
function writesElsewhere(own) {
  const look = (folder, inPlace) => {
    let entries;
    // Git itself may clear an empty folder while this reads.
    try { entries = readdirSync(folder, { withFileTypes: true }); } catch (error) { if (folder !== own && error.code === 'ENOENT') return false; throw error; }
    return entries.some((entry) => {
      if (folder === own && entry.name === 'hooks') return false;
      if (entry.isSymbolicLink()) return true;
      const path = join(folder, entry.name);
      if (entry.isDirectory()) return look(path, inPlace || (folder === own && entry.name === 'logs'));
      return (inPlace || (folder === own && WRITTEN_IN_PLACE.has(entry.name))) && (lstatSync(path, { throwIfNoEntry: false })?.nlink ?? 1) > 1;
    });
  };
  return look(own, false);
}

/** Is there anything at the path other than an empty folder or a plain file? */
function holdsContent(path) {
  try { return readdirSync(path).length > 0; }
  catch (error) { if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false; throw error; }
}

/**
 * Why a launcher must not use git in this lane, else null. A folder that is not a lane, or is not there, is not
 * asked. With `remote`, the lane is also asked whether a push to that remote goes where it should; `repo` names the
 * repository (key or slug) for a clone whose folder names none.
 * @param {string} laneDir
 * @param {{env?:Record<string,string|undefined>, remote?:string|null, repo?:string|null}} [options]
 * @returns {string|null}
 */
export function launcherLaneRefusal(laneDir, { env = withHooksDisabled(launcherGitEnv(process.env)), remote = null, repo = null } = {}) {
  if (!laneDir || !existsSync(laneDir)) return null;
  const real = realpathSync(laneDir);
  if (!isLaneRoot(real) && !isLaneRoot(laneDir)) return null;
  const read = { cwd: real, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 };
  try {
    const own = join(real, '.git');
    let stat = null;
    try { stat = lstatSync(own); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (!stat?.isDirectory()) return 'the lane has no .git folder of its own; refusing to run git in it';
    // Git also takes a remote's address from a file in either folder, which no settings listing shows.
    if (holdsEntries(join(own, 'remotes')) || holdsEntries(join(own, 'branches'))) {
      return 'the lane holds a remote address file; refusing to run git in it';
    }
    // Git keeps inner repositories here. A lane of ours has none, so anything in it is refused.
    if (holdsEntries(join(own, 'modules'))) return 'the lane holds an inner repository store; refusing to run git in it';
    if (writesElsewhere(own)) return 'the lane\'s git folder holds a link; refusing to run git in it';
    // The words of LANE_CONFIG_LIST_ARGS, written out so that a source scan can read each command here.
    const listing = execFileSync('git', ['config', '--show-scope', '--list', '--includes', '-z'], { ...read, maxBuffer: READ_MAX });
    const settings = laneSettingsRefusal(listing);
    if (settings) return settings;
    // The address is judged before anything that reads the lane's objects.
    if (remote !== null) {
      const pool = basename(dirname(real));
      if (pool !== basename(dirname(resolve(laneDir)))) return 'the lane\'s folder is in two differently named places; not pushing from it';
      const expected = expectedRepo(pool, repo);
      if (!expected) return 'no repository is known for the lane\'s folder; not pushing from it';
      const address = addressRefusal(listing, remote, expected);
      if (address) return address;
    }
    const folders = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'], { ...read, maxBuffer: READ_MAX })
      .split('\n').filter(Boolean);
    if (folders.length !== 2 || folders.some((folder) => realpathSync(folder) !== own)) {
      return 'the lane\'s git folder is not its own .git; refusing to run git in it';
    }
    // Every inner repository entry whose folder has content is refused.
    const staged = linkEntries(execFileSync('git', ['ls-files', '--stage', '-z'], { ...read, maxBuffer: READ_MAX }));
    if (staged.some((path) => holdsContent(join(real, path)))) return 'the lane holds a repository inside it; refusing to run git in it';
    // Git does not go into a folder with its own `.git`: it lists it as a folder, with the slash.
    if (execFileSync('git', ['ls-files', '-z', '--others', '--exclude-standard'], { ...read, maxBuffer: READ_MAX }).split('\0').some((path) => path.endsWith('/'))) {
      return 'the lane holds a repository inside it; refusing to run git in it';
    }
    // The settings must be the same at the end of the check.
    return execFileSync('git', ['config', '--show-scope', '--list', '--includes', '-z'], { ...read, maxBuffer: READ_MAX }) === listing
      ? null : 'the lane\'s git settings changed while it was checked; refusing to run git in it';
  } catch {
    return 'the lane could not be checked; refusing to run git in it';
  }
}
