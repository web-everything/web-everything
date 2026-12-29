#!/usr/bin/env node
/**
 * @file scripts/conveyor/trusted-pr-text.mjs
 * @description Repair and inspection sessions read a request through this one script: it prints the title, body and
 *   comments as JSON, and hands on comments by our own accounts only.
 *
 *   node scripts/conveyor/trusted-pr-text.mjs <pr> --repo=<owner/name>
 *
 * Exit 0: the read is complete (`leftOut` counts the comments not shown). Exit 3: the request's own author is not
 * one of our accounts, it comes from a fork, or one of those facts is missing, so `title` and `body` are null.
 * Exit 1: a read failed or the arguments are wrong; nothing is printed on stdout.
 *
 * Reads use the REST shape, which carries the account type.
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isOperatorAuthored, isTrustedMarkerAuthor } from '../lib/marker-authorship.mjs';
import { repoKeyForSlug } from '../lib/constellation-repos.mjs';
import { resolveChildTimeoutMs } from '../lib/bounded-child.mjs';
import { writeAllSync, writeLineSync } from '../lib/write-all-sync.mjs';

export const WITHHELD_EXIT = 3;

/**
 * Is this REST account (`{login, type}`) one of ours? It must be on the shared login list and have the matching
 * shape: an App is `<name>[bot]` with type `Bot`, the operator is a `User`. A missing login or type is not ours.
 * @param {{login?:string, type?:string}|null|undefined} user
 */
export function isTrustedAccount(user) {
  const account = { user: { login: user?.login } };
  if (!isTrustedMarkerAuthor(account)) return false;
  if (isOperatorAuthored(account)) return user.type === 'User';
  return user.type === 'Bot' && user.login.toLowerCase().endsWith('[bot]');
}

/** True only when both repositories are named and are the same one. */
function isOwnBranch(pull) {
  const head = pull?.head?.repo?.full_name;
  const base = pull?.base?.repo?.full_name;
  return typeof head === 'string' && typeof base === 'string' && head !== '' && head.toLowerCase() === base.toLowerCase();
}

const text = (v) => (typeof v === 'string' ? v : '');

/**
 * Pure: what a session may see of a request, from the REST pull object and ALL of its REST issue comments.
 * @returns {{title:string|null, body:string|null, titleAndBodyWithheld:boolean,
 *   comments:{author:string, createdAt:string, body:string}[], leftOut:number}}
 */
export function selectTrustedPrText(pull, comments) {
  const show = isTrustedAccount(pull?.user) && isOwnBranch(pull);
  const kept = comments.filter((c) => isTrustedAccount(c?.user));
  return {
    title: show ? text(pull.title) : null,
    body: show ? text(pull.body) : null,
    titleAndBodyWithheld: !show,
    comments: kept.map((c) => ({ author: c.user.login, createdAt: text(c.created_at), body: text(c.body) })),
    leftOut: comments.length - kept.length,
  };
}

/** IO: read the request and every page of its comments, GET only. Throws on any failed or unreadable read. */
export function readTrustedPrText({ pr, repo, exec = execFileSync } = {}) {
  const num = Number(pr);
  if (!Number.isInteger(num) || num <= 0) throw new Error('--pr must be a positive integer');
  if (repoKeyForSlug(String(repo ?? '')) === null) throw new Error('--repo is not a constellation repo');
  const gh = (args) => String(exec('gh', ['api', '-X', 'GET', ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: resolveChildTimeoutMs(), maxBuffer: 64 * 1024 * 1024,
  }));
  // The underlying error is dropped on purpose: it can quote a response or a credential.
  try {
    const pull = JSON.parse(gh([`repos/${repo}/pulls/${num}`]));
    const lines = gh(['--paginate', '-F', 'per_page=100', `repos/${repo}/issues/${num}/comments`,
      '--jq', '.[] | {body, created_at, user: {login: .user.login, type: .user.type}} | @json']);
    const comments = lines.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
    return selectTrustedPrText(pull, comments);
  } catch {
    throw new Error('could not read the request');
  }
}

/** The CLI: returns the exit code. */
export function main(argv, { exec, out = (s) => writeAllSync(1, s), err = (s) => writeLineSync(2, s) } = {}) {
  const repo = argv.find((a) => a.startsWith('--repo='))?.slice('--repo='.length);
  const pr = argv.find((a) => !a.startsWith('--'));
  try {
    const result = readTrustedPrText({ pr, repo, exec });
    out(`${JSON.stringify(result, null, 2)}\n`);
    return result.titleAndBodyWithheld ? WITHHELD_EXIT : 0;
  } catch (e) {
    err(`trusted-pr-text: ${e.message}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = main(process.argv.slice(2));
}
