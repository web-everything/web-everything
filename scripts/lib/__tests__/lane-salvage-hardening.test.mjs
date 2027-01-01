/**
 * @file lane-salvage-hardening.test.mjs — how the lane save and its neighbours treat settings, the save store and
 * error text. Real git in made-up repositories; every value is made up at run time.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync, symlinkSync, chmodSync,
  statSync, lstatSync, utimesSync, appendFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { salvageLane } from '../lane-salvage.mjs';
import { updateSalvageIndex } from '../salvage-index.mjs';
import { sweepPoolLeftovers } from '../pool-leftovers.mjs';
import { removeFiledCards } from '../lane-card-salvage.mjs';
import { cleanLaneLitter } from '../lane-litter.mjs';
import { defaultReadPorcelain } from '../../conveyor/lane-pool-health-watch.mjs';
import { laneGitHardeningEnv, laneEnvWithoutOwnFilters } from '../lane-git-hardening.mjs';
import { readLaneJournalTail, LANE_JOURNAL_MAX_BYTES } from '../lane-history.mjs';

const NOW = new Date('2026-09-27T02:00:00Z');
const DAY_MS = 24 * 60 * 60 * 1000;

let root; let origin; let lane; let salvageRoot;
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const save = () => salvageLane({ dir: lane, lane: 5, pool: 'p', branchRef: 'origin/main', salvageRoot, now: NOW });
const indexPath = () => join(salvageRoot, 'index.jsonl');
const mode = (path) => statSync(path).mode & 0o777;
/** A file outside every lane and store, readable by all. */
const outsideFile = (text = 'outside\n') => {
  const path = join(root, `outside-${randomUUID()}`);
  writeFileSync(path, text); chmodSync(path, 0o644);
  return path;
};
const identity = (dir) => {
  for (const [k, v] of [['user.name', 't'], ['user.email', 't@t'], ['commit.gpgsign', 'false']]) git(dir, 'config', k, v);
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'lane-salvage-hardening-'));
  origin = join(root, 'origin.git');
  lane = join(root, 'lane-5');
  salvageRoot = join(root, 'salvage');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin]);
  execFileSync('git', ['clone', '-q', origin, lane], { stdio: 'ignore' });
  identity(lane);
  writeFileSync(join(lane, 'a.txt'), 'base\n');
  git(lane, 'add', '.'); git(lane, 'commit', '-qm', 'base'); git(lane, 'push', '-q', 'origin', 'main');
});
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

/** A program the repository in `dir` names for its own text files, and a file that status must read again. */
const ownProgram = (dir, file) => {
  const marker = join(root, 'ran');
  const program = join(root, 'program.sh');
  writeFileSync(program, `#!/bin/sh\ntouch '${marker}'\ncat\n`); chmodSync(program, 0o755);
  git(dir, 'config', 'filter.made.clean', program);
  mkdirSync(join(dir, '.git', 'info'), { recursive: true });
  writeFileSync(join(dir, '.git', 'info', 'attributes'), '*.txt filter=made\n');
  utimesSync(join(dir, file), new Date(2000, 0, 1), new Date(2000, 0, 1));
  return marker;
};
const status = (env) => execFileSync('git', ['status', '--porcelain'], { cwd: lane, env, encoding: 'utf8' });

describe('tracked folders that are links to one folder', () => {
  const linked = (names, files) => {
    mkdirSync(join(lane, 'shared'));
    for (let i = 0; i < files; i++) writeFileSync(join(lane, 'shared', `s${i}`), 'x\n');
    for (let i = 0; i < names; i++) { mkdirSync(join(lane, `t${i}`)); writeFileSync(join(lane, `t${i}`, 'f'), 'x\n'); }
    git(lane, 'add', '.'); git(lane, 'commit', '-qm', 'folders'); git(lane, 'push', '-q', 'origin', 'main');
    for (let i = 0; i < names; i++) { rmSync(join(lane, `t${i}`), { recursive: true }); symlinkSync('shared', join(lane, `t${i}`)); }
  };

  it('keeps the clone when they show more files together than can be checked', () => {
    linked(100, 201);
    expect(save).toThrow(/more files behind linked folders than can be checked/);
  });

  it('saves as before when they show few', () => {
    linked(2, 3);
    expect(save).not.toThrow();
  });
});

describe('a status read of a lane', () => {
  it('uses the settings of the lane even when the caller points git elsewhere', () => {
    const marker = ownProgram(lane, 'a.txt');
    const env = { ...laneGitHardeningEnv(process.env), GIT_CONFIG: outsideFile('') };
    status(laneEnvWithoutOwnFilters(lane, env));
    expect(existsSync(marker)).toBe(false);
  });

  it.each([['one level', ['sub']], ['two levels', ['sub', 'deeper']]])(
    'holds for a repository held inside the lane, %s down', (_name, parts) => {
      const chain = parts.map((_, i) => join(lane, ...parts.slice(0, i + 1)));
      for (const dir of chain) {
        execFileSync('git', ['init', '-q', '-b', 'main', dir]); identity(dir);
        writeFileSync(join(dir, 'kept.txt'), 'one\n'); git(dir, 'add', 'kept.txt'); git(dir, 'commit', '-qm', 'one');
      }
      for (let i = chain.length - 1; i >= 0; i--) {
        const parent = i ? chain[i - 1] : lane;
        git(parent, 'add', parts[i]); git(parent, 'commit', '-qm', 'holds one');
      }
      const marker = ownProgram(chain.at(-1), 'kept.txt');
      // Such a lane is kept as it is: no environment is handed out, so no status is run in it.
      expect(() => laneEnvWithoutOwnFilters(lane, laneGitHardeningEnv(process.env))).toThrow(/the lane is kept/);
      expect(existsSync(marker)).toBe(false);
    });
});

describe('the other tools that read a lane status', () => {
  const heldWithProgram = () => {
    const dir = join(lane, 'sub');
    execFileSync('git', ['init', '-q', '-b', 'main', dir]); identity(dir);
    writeFileSync(join(dir, 'kept.txt'), 'one\n'); git(dir, 'add', 'kept.txt'); git(dir, 'commit', '-qm', 'one');
    git(lane, 'add', 'sub'); git(lane, 'commit', '-qm', 'holds one');
    return ownProgram(dir, 'kept.txt');
  };

  it.each([
    ['the pool health watch', () => defaultReadPorcelain(lane)],
    ['the litter cleanup', () => cleanLaneLitter(lane)],
    ['the card removal', () => removeFiledCards({ dir: lane, expected: new Map([['backlog/1-made.md', 'made\n']]), salvageRoot, isLeaseCurrent: () => true })],
  ])('runs no program of a held repository: %s', (_name, read) => {
    const marker = heldWithProgram();
    read();
    expect(existsSync(marker)).toBe(false);
  });
});

describe('which status reads list the index', () => {
  const heldRepository = () => {
    const dir = join(lane, 'sub');
    execFileSync('git', ['init', '-q', '-b', 'main', dir]); identity(dir);
    writeFileSync(join(dir, 'kept.txt'), 'one\n'); git(dir, 'add', 'kept.txt'); git(dir, 'commit', '-qm', 'one');
    git(lane, 'add', 'sub'); git(lane, 'commit', '-qm', 'holds one');
    return dir;
  };

  it.each([
    ['an index of version 4', () => git(lane, 'update-index', '--index-version', '4')],
    ['a split index', () => git(lane, 'update-index', '--split-index')],
  ])('still finds a held repository with %s', (_name, rewrite) => {
    const held = heldRepository();
    rewrite();
    const marker = ownProgram(held, 'kept.txt');
    expect(() => laneEnvWithoutOwnFilters(lane, laneGitHardeningEnv(process.env))).toThrow(/the lane is kept/);
    expect(existsSync(marker)).toBe(false);
  });

  it('asks git for the settings only when the index names no held repository', () => {
    const seen = join(root, 'seen');
    const bin = join(root, 'bin');
    mkdirSync(bin);
    const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    writeFileSync(join(bin, 'git'), `#!/bin/sh\necho "$@" >> '${seen}'\nexec '${real}' "$@"\n`); chmodSync(join(bin, 'git'), 0o755);
    laneEnvWithoutOwnFilters(lane, { ...process.env, PATH: `${bin}:${process.env.PATH}` });
    const asked = readFileSync(seen, 'utf8');
    expect(asked).toContain('config --show-scope');
    expect(asked).not.toContain('ls-files');
  });
});

describe('a card file that is a link', () => {
  it('is left in place, and what it points at keeps its permissions', () => {
    const text = `made card ${randomUUID()}\n`;
    const target = outsideFile(text);
    mkdirSync(join(lane, 'backlog'));
    const card = join(lane, 'backlog', 'x1-made.md');
    symlinkSync(target, card);
    const removed = removeFiledCards({ dir: lane, expected: new Map([['backlog/x1-made.md', text]]), pool: 'p', salvageRoot, isLeaseCurrent: () => true });
    expect(removed).toEqual([]);
    expect(lstatSync(card).isSymbolicLink()).toBe(true);
    expect(mode(target)).toBe(0o644);
  });
});

describe('the save store', () => {
  it('leaves alone a file the index names where no bundle is expected', () => {
    save();
    const target = outsideFile();
    const row = JSON.parse(readFileSync(indexPath(), 'utf8').trim());
    expect(row.bundle).toBe(null);
    writeFileSync(indexPath(), `${JSON.stringify({ ...row, bundle: target })}\n`);
    const again = save();
    expect(mode(target)).toBe(0o644);
    expect(again.bundle).toBe(null);
  });

  it('rewrites its index without writing through a file already there', () => {
    mkdirSync(salvageRoot, { recursive: true });
    const target = outsideFile();
    symlinkSync(target, `${indexPath()}.${process.pid}.tmp`);
    updateSalvageIndex(salvageRoot, () => [{ made: 1 }]);
    expect(readFileSync(target, 'utf8')).toBe('outside\n');
    expect(JSON.parse(readFileSync(indexPath(), 'utf8'))).toEqual({ made: 1 });
    expect(lstatSync(indexPath()).isFile()).toBe(true);
    expect(mode(indexPath())).toBe(0o600);
  });

  it('narrows folders that already exist before it keeps a loose patch', () => {
    const pool = join(root, 'pool');
    mkdirSync(pool);
    writeFileSync(join(pool, 'loose.patch'), 'made patch\n'); chmodSync(join(pool, 'loose.patch'), 0o644);
    mkdirSync(join(salvageRoot, 'p'), { recursive: true });
    chmodSync(salvageRoot, 0o755); chmodSync(join(salvageRoot, 'p'), 0o755);
    sweepPoolLeftovers({ poolDir: pool, pool: 'p', salvageRoot, nowMs: Date.now() + 8 * DAY_MS });
    const [stamp] = readdirSync(join(salvageRoot, 'p'));
    const folders = [salvageRoot, join(salvageRoot, 'p'), join(salvageRoot, 'p', stamp), join(salvageRoot, 'p', stamp, 'pool-leftovers')];
    expect(folders.map(mode)).toEqual([0o700, 0o700, 0o700, 0o700]);
    expect(mode(join(folders.at(-1), 'loose.patch'))).toBe(0o600);
    expect(existsSync(join(pool, 'loose.patch'))).toBe(false);
  });
});

describe('settings git cannot read', () => {
  // `core.bigfilethreshold` is a number to git; its own message repeats whatever stands there.
  const word = () => `made${randomUUID().replaceAll('-', '')}`;
  const samples = [
    ['a quoted value with blanks', (a, b) => `[core]\n\tbigfilethreshold = "${a} ${b}"\n`],
    ['a lowercase variable name', (a, b) => `[core]\n\tbigfilethreshold = ${a}_${b}\n`],
    ['a value over several lines', (a, b) => `[core]\n\tbigfilethreshold = "${a}\\n${b}"\n`],
    ['a value cut short', (a, b) => `[core]\n\tbigfilethreshold = "${a} ${b}\n`],
  ];

  it.each(samples)('refuses the save and repeats nothing from them: %s', (_name, settings) => {
    const [a, b] = [word(), word()];
    writeFileSync(join(lane, 'a.txt'), 'edited\n');
    appendFileSync(join(lane, '.git', 'config'), settings(a, b));
    let error = null;
    try { save(); } catch (e) { error = e; }
    expect(error).not.toBe(null);
    const told = JSON.stringify(readLaneJournalTail(root, { maxBytes: LANE_JOURNAL_MAX_BYTES }));
    expect(told).toContain('salvage-failed');
    for (const text of [told, String(error.message), String(error.stderr ?? ''), String(error.cause?.message ?? '')]) {
      expect(text).not.toContain(a);
      expect(text).not.toContain(b);
    }
  });
});
