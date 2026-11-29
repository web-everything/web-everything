// Function ports and executable shims share the same response code and call logs.
import * as fs from 'node:fs';
import { drainScoredGit } from './drain-scored-git.mjs';
import { openPrPageFixture } from './open-pr-page-fixture.mjs';

function prestageGh(process, fs, page) {
const a = process.argv.slice(2), primary = JSON.parse(fs.readFileSync(process.env.PRESTAGE_PR, 'utf8'));
const prs = [primary, ...(primary.peers || [])];
const query = a.find(x => x.startsWith('query=')) || '';
const number = Number((a[0] === 'pr' && a[1] === 'view' ? a[2] : null)
  || /\/(?:pulls|issues)\/(\d+)/.exec(a.join(' '))?.[1]
  || /^(?:pr|number)=(\d+)$/.exec(a.find(x => /^(?:pr|number)=/.test(x)) || '')?.[1]
  || /pullRequest\(number:\s*(\d+)/.exec(query)?.[1]);
const commitHead = /\/commits\/([a-f0-9]{40})\//i.exec(a.join(' '))?.[1];
const pr = prs.find(p => p.number === number || p.headRefOid === commitHead) || primary;
const publicationPath = process.env.PRESTAGE_PR + (pr.number === primary.number ? '' : '.' + pr.number) + '.mq-publications';
const publication = fs.existsSync(publicationPath) ? JSON.parse(fs.readFileSync(publicationPath, 'utf8')) : { comments: [], labels: [] };
pr.comments = [...pr.comments, ...publication.comments];
pr.labels = [...pr.labels, ...publication.labels.filter(name => !pr.labels.some(label => label.name === name)).map(name => ({ name }))];
const queuedPath = process.env.PRESTAGE_PR + (pr.number === primary.number ? '' : '.' + pr.number) + '.queued';
fs.appendFileSync(process.env.PRESTAGE_LOG, JSON.stringify(a) + '\n');
// Synchronous writes: an async pipe write past 8KB would be cut off by the exit.
const out = x => { if (a.includes('-i')) fs.writeSync(1, 'HTTP/2 200 OK\n\n'); fs.writeSync(1, typeof x === 'string' ? x : JSON.stringify(x)); process.exit(0); };
if (a[0] === 'repo') {
  if (process.env.PRESTAGE_FAIL_BRANCH === '1') { fs.writeSync(2, 'fixture live default branch unreadable'); process.exit(1); }
  out(process.env.PRESTAGE_DEFAULT_BRANCH ?? 'main');
}
if (a[0] === 'pr' && ['list', 'view'].includes(a[1]) && a.includes('--repo') && a[a.indexOf('--repo') + 1] !== process.env.PRESTAGE_REPO) out([]);
if (a[0] === 'pr' && a[1] === 'list' && a.includes('--base')) out(pr.stacked || []);
if (a[0] === 'pr' && a[1] === 'list') out(prs);
if (a[0] === 'pr' && a[1] === 'view') out(pr);
if (a[0] === 'pr' && a[1] === 'comment' && a.includes('--body-file')) {
  const body = process.input ?? fs.readFileSync(0, 'utf8');
  publication.comments.push({ body, author: { login: 'chalbert' }, createdAt: '2026-11-28T18:00:00Z' });
  fs.writeFileSync(publicationPath, JSON.stringify(publication));
  out('');
}
if (a[0] === 'api') {
  if (a[1] === 'user') out('chalbert');
  const path = a.find(x => x.startsWith('repos/')) || '';
  if (path.endsWith('/labels') && a.includes('POST')) {
    const body = JSON.parse(process.input ?? fs.readFileSync(0, 'utf8'));
    publication.labels.push(...body.labels);
    fs.writeFileSync(publicationPath, JSON.stringify(publication));
    out(body.labels.map(name => ({ name })));
  }
  if (path.includes('/actions/runs?event=merge_group')) {
    const runs = pr.mqActions?.runs ?? [], pageNumber = Number(new URL('https://fixture/' + path).searchParams.get('page'));
    out({ total_count: runs.length, workflow_runs: runs.slice((pageNumber - 1) * 100, pageNumber * 100) });
  }
  if (/\/actions\/runs\/\d+\/jobs\?/.test(path)) {
    const jobs = pr.mqActions?.jobs ?? [], pageNumber = Number(new URL('https://fixture/' + path).searchParams.get('page'));
    out({ total_count: jobs.length, jobs: jobs.slice((pageNumber - 1) * 100, pageNumber * 100) });
  }
  if (/\/actions\/jobs\/\d+\/logs$/.test(path)) {
    if (typeof pr.mqActions?.log !== 'string') { fs.writeSync(2, 'fixture missing job log'); process.exit(1); }
    out(pr.mqActions.log);
  }
  if (path.includes('/compare/')) out({ status: 'ahead', behind_by: 0 });
  if (path.includes('/rules/branches/')) out(a.includes('--slurp') ? [[{type:'required_status_checks',parameters:{required_status_checks:[{context:'test'}]}}]] : [{type:'required_status_checks',parameters:{required_status_checks:[{context:'test'}]}}]);
  if (path.endsWith('/branches/main')) out({ protected:false });
  if (path.endsWith('/events')) out([{ event:'labeled', label:{name:'ready-to-merge'}, created_at:pr.readyAt }]);
  if (path.includes('/comments')) {
    if (a.includes('--jq') && a[a.indexOf('--jq') + 1].includes('@tsv')) {
      const escape = value => String(value ?? '').replaceAll('\\', '\\\\').replaceAll('\t', '\\t').replaceAll('\r', '\\r').replaceAll('\n', '\\n');
      out(pr.comments.map((comment, index) => [comment.body, comment.createdAt, comment.author.login,
        comment.id ?? `IC_fixture_${index}`, comment.url ?? `https://fixture/comments/${index}`].map(escape).join('\t')).join('\n'));
    }
    out([pr.comments]);
  }
  if (path.includes('/reviews')) out([[]]);
  if (path.includes('/files')) out([pr.files.map(f => ({filename:f.path,status:'modified',additions:f.additions ?? 1,deletions:f.deletions ?? 0}))]);
  if (pr.unreadableCheckRows && path.includes('/' + pr.unreadableCheckRows + '?')) out([{}]);
  // Complete pages carry the server's total_count: the strict reader attests rows only when delivered === total.
  const runRows = pr.statusCheckRollup.filter(c => c.name).map((c, i) => ({ ...c, id: c.id ?? -(i + 1) }));
  const statusRows = pr.statusCheckRollup.filter(c => c.context).map((c, i) => ({ ...c, id: c.id ?? -(i + 1) }));
  if (path.includes('/check-runs')) out(pr.checkRuns || [{total_count:runRows.length,check_runs:runRows}]);
  if (path.includes('/status?')) out([{total_count:statusRows.length,statuses:statusRows}]);
  if (a[1] === 'graphql') {
    const q = a.find(x => x.startsWith('query=')) || '';
    if (q.includes('comments{totalCount}')) out({ data: { repository: { pullRequest: { comments: { totalCount: pr.comments.length } } } } });
    if (q.includes('pullRequest(number:') && q.includes('commits(first:100')) {
      const [owner, name] = process.env.PRESTAGE_REPO.split('/');
      const target = a.includes('owner=' + owner) && a.includes('name=' + name) && prs.find(p => p.number === number);
      if (!target) { fs.writeSync(2, 'unknown commit-history PR'); process.exit(1); }
      out([{data:{repository:{pullRequest:{headRefOid:target.headRefOid,baseRefOid:target.baseRefOid,
        commits:{totalCount:target.commits.length,pageInfo:{hasNextPage:false,endCursor:null},
          nodes:target.commits.map(commit => ({commit:{...commit,authors:{nodes:commit.authors}}}))}}}}}]);
    }
    if (q.includes('timelineItems(') && pr.mqTimelineErrors) out({ errors:[{message:'fixture timeline unreadable'}] });
    if (q.includes('timelineItems(')) out({ data: { repository: { pullRequest: { timelineItems: {
      nodes:pr.mqTimeline || [], pageInfo:{hasPreviousPage:false}
    } } } } });
    if (q.includes('enqueuePullRequest')) {
      const target = prs.find(p => q.includes('"' + p.id + '"') || a.includes('id=' + p.id)) || pr;
      fs.writeFileSync(process.env.PRESTAGE_PR + (target.number === primary.number ? '' : '.' + target.number) + '.queued','');
      out({ data: { enqueuePullRequest: { mergeQueueEntry: { id:'E',position:1,state:'QUEUED' } } } });
    }
    if (q.includes('isInMergeQueue')) {
      const reads = fs.readFileSync(process.env.PRESTAGE_LOG,'utf8').split('\n').filter(line => line.includes('isInMergeQueue')).length;
      out({ data: { repository: { pullRequest: { headRefOid:pr.headRefOid, isInMergeQueue:(!!pr.inQueue && (!pr.loseQueueAfterAdmission || reads === 1)) || fs.existsSync(queuedPath) } } } });
    }
    if (q.includes('mergeQueue(')) out({ data: { repository: { mergeQueue: { entries: { nodes:[],pageInfo:{hasNextPage:false} } } } } });
    const [owner, name] = process.env.PRESTAGE_REPO.split('/');
    if (q.includes('pullRequests(') && !q.includes('repository(owner:"'+owner+'",name:"'+name+'")')) out(page([], q));
    out(page(prs, q));
  }
}
out([]);
}

function prestageGit(process, fs, page, scoredGit) {
let a = process.argv.slice(2);
while (a[0] === '-c') a = a.slice(2);
fs.appendFileSync(process.env.PRESTAGE_LOG, JSON.stringify(['git', ...a]) + '\n');
if (a[0] === 'remote' && a[1] === 'get-url') process.stdout.write('git@github.com:' + process.env.PRESTAGE_REPO + '.git\n');
else if (['rev-parse', 'cat-file', 'merge-base', 'diff'].includes(a[0])) {
  const primary = JSON.parse(fs.readFileSync(process.env.PRESTAGE_PR, 'utf8'));
  const pr = [primary, ...(primary.peers || [])].find(p => a.some(arg => arg.includes(p.headRefOid))) || primary;
  const result = scoredGit(a, { gitDir: process.env.PRESTAGE_PR.replace(/pr\.json$/, '.git'), files: pr.files });
  if (result) { process.stdout.write(result.stdout); process.exit(result.status); }
} else if (a[0] === 'ls-tree' && a.includes('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')) process.stdout.write('backlog/xabc123-card.md\n');
else if (a[0] === 'show') {
  if (a[1] === 'origin/main:scripts/lib/queue-branch-numbering.mjs') process.stdout.write('drain-branch-numbering-ci-v1');
  else process.exit(1);
}
}

function listingGh(process, fs, page) {
const a = process.argv.slice(2);
function log(entry) { if (process.env.GH_CALL_LOG) fs.appendFileSync(process.env.GH_CALL_LOG, JSON.stringify(entry) + '\n'); }
if (a[0] === 'repo' && a[1] === 'view') { process.stdout.write('main'); process.exit(0); }
if (a[0] === 'pr' && a[1] === 'list') {
  log({ argv: a });
  const all = JSON.parse(process.env.GH_FIXTURE_PRS_FILE ? fs.readFileSync(process.env.GH_FIXTURE_PRS_FILE, 'utf8') : (process.env.GH_FIXTURE_PRS || '[]'));
  const limitIdx = a.indexOf('--limit');
  const limit = limitIdx >= 0 ? Number(a[limitIdx + 1]) : all.length;
  // fs.writeSync (never process.stdout.write + process.exit) — a large payload's async pipe write can be
  // truncated by an immediate process.exit() (a real Node footgun, caught live authoring this fixture: a
  // 501-PR fixture came back "Unterminated string in JSON" at exactly one pipe-buffer's worth of bytes).
  fs.writeSync(1, JSON.stringify(all.slice(0, limit)));
  process.exit(0);
}
if (a[0] === 'pr' && a[1] === 'view') { process.stdout.write('{}'); process.exit(0); }
process.stdout.write('[]');
process.exit(0);
}

function capture(port, args, env, options = {}) {
  let stdout = '', stderr = '';
  const stopped = {};
  let status = 0;
  const write = value => { stdout += String(value); return true; };
  const process = { argv: ['node', 'fixture', ...args], env, input: options.input, stdout: { write },
    exit(code = 0) { status = code; throw stopped; } };
  try { port(process, { ...fs, readFileSync(file, ...options) {
    if (file === 0) throw new Error('Fixture subprocess stdin was not injected');
    return fs.readFileSync(file, ...options);
  }, writeSync(fd, value) {
    if (fd === 2) { stderr += String(value); return Buffer.byteLength(value); }
    if (fd !== 1) throw new Error(`Unexpected fixture fd ${fd}`);
    write(value); return Buffer.byteLength(value);
  } }, openPrPageFixture, drainScoredGit); } catch (error) { if (error !== stopped) throw error; }
  return { status, stdout, stderr };
}
const port = fn => (args, env, options) => capture(fn, args, env, options);
export const prestagePorts = { gh: port(prestageGh), git: port(prestageGit) };
export const listingPorts = { gh: port(listingGh), git: args => {
  // The original throwaway repo has no origin and no commits.
  return { status: 128, stdout: '', stderr: 'fatal: no origin or revision' };
} };
const scriptFor = fn => `#!/usr/bin/env node
(${fn.toString()})(process, require('node:fs'), ${openPrPageFixture.toString()}, ${drainScoredGit.toString()});
`;
export const fakeGh = scriptFor(prestageGh);
export const fakeGit = scriptFor(prestageGit);
export const FAKE_GH = scriptFor(listingGh);
