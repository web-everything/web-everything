/** Urgent evidence permits prototype loading only; merging still requires real CI. */
import yaml from 'js-yaml';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { UNIT_COVERED_GROUPS, UNIT_GROUPS } from '../ci/mq-result-reuse.mjs';
export const urgentKeyPath = home => `${home}/workspace/.operations/state/urgent-verify.key`;
export const normalizeUrgentRepo = url => {
  const value = String(url ?? '').trim().replace(/\/+$/, '').replace(/\.git$/, '');
  const match = value.match(/^(?:https:\/\/|ssh:\/\/(?:git@)?)([\w.-]+)\/([\w.-]+\/[\w.-]+)$/)
    ?? value.match(/^git@([\w.-]+):([\w.-]+\/[\w.-]+)$/);
  return match ? `https://${match[1].toLowerCase()}/${match[1].toLowerCase() === 'github.com' ? match[2].toLowerCase() : match[2]}` : value;
};
export const urgentFuiRepo = 'https://github.com/frontier-ui/frontierui';
// The repo moved from chalbert/frontierui (GitHub redirects). Accept only that one known old owner, mapped to canonical.
const urgentFuiAliases = new Set(['https://github.com/chalbert/frontierui']);
export const canonicalFuiRepo = repo => (urgentFuiAliases.has(repo) ? urgentFuiRepo : repo);
export function urgentSignature(record, key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error('unreadable urgent key');
  const fields = ['sha', 'suite', 'shards', 'result', 'startedAt', 'finishedAt', 'host', 'repo', 'steps', 'fuiSha', 'fuiRepo'];
  return createHmac('sha256', key).update(JSON.stringify(Object.fromEntries(fields.map(k => [k, record[k]])))).digest('hex');
}
export const urgentLedger = (home, name = 'urgent-full-green') => `${home}/workspace/.operations/coordination/${name}.jsonl`;
export const urgentReason = (reason) => typeof reason === 'string' && reason.trim().length >= 10;
const fullSha = (sha) => typeof sha === 'string' && /^[a-f0-9]{40}$/i.test(sha);

/** Fail closed on an unknown CI layout. No shell workflow text is executed. */
export function ciUnitPlan(workflow) {
  const job = yaml.safeLoad(workflow)?.jobs?.['test-shard'];
  const matrix = job?.strategy?.matrix;
  const shards = matrix?.shard;
  if (!Array.isArray(shards) || !shards.length || shards.length > 64
    || Object.keys(matrix).length !== 1 || shards.some((v, i) => v !== i + 1)) throw new Error('unreadable-ci-shards');
  const steps = job.steps.filter(s => typeof s.run === 'string');
  const groups = steps.filter(s => s.run.includes('scripts/ci/shard-assign.mjs --suite=unit'));
  if (groups.length === 2) {
    const covered = groups.find(s => s.run.includes('--group=covered'));
    const nocov = groups.find(s => s.run.includes('--group=nocov --shard=1/1'));
    const divisor = Number(covered?.run.match(/--shard=\$\{\{ matrix.shard \}\}\/(\d+)/)?.[1]);
    if (divisor !== shards.length - 1 || !covered?.run.includes('npm run test:coverage:shard --')
      || !nocov?.run.includes('npm run test:unit --')
      || !covered.if?.includes(`matrix.shard != ${shards.length}`)
      || !nocov.if?.includes(`matrix.shard == ${shards.length}`)) throw new Error('unreadable-ci-shards');
    return shards.map(i => ({ group: i === shards.length ? 'nocov' : 'covered', shard: i === shards.length ? '1/1' : `${i}/${divisor}` }));
  }
  if (groups.length || !steps.some(s => /vitest run --shard=\$\{\{ matrix.shard \}\}\/\$\{\{ strategy.job-total \}\}/.test(s.run))) throw new Error('unreadable-ci-shards');
  return shards.map(i => ({ shard: `${i}/${shards.length}` }));
}

// Pin complete run texts, including shard-selection helpers and dependency receipts.
// Do not derive this allowlist from the workflow at runtime: new validation must update the mirror.
const runText = run => run.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#')).join('\n');
const setupRuns = ['sh scripts/ci/fetch-main-history.sh', 'npm ci', 'npm ci\nnpm run build:tools'];
const jobSetupRuns = {
  standards: setupRuns, 'test-shard': setupRuns, 'integration-part': setupRuns,
  'coverage-merge': ['npm ci'],
};
const fullTestReceipt = 'echo "All assigned tests ran without quarantine exclusions"';
// Independently pin the invocation and receipt producer; never accept arbitrary new workflow shell text.
// The one repetition after a crash (scripts/ci/crash-rerun.mjs) is CI-only: the local run does not repeat.
const fullTestInvocation = (command, { part, report, log, clean = '', limit, after }) => `test_args=(${command})
rc=0
timeout --kill-after=30s ${limit} "\${test_args[@]}" 2>&1 | tee "${log}" || rc=$?
again=0
if [ "$rc" -ne 0 ]; then
node scripts/ci/crash-rerun.mjs --part="${part}" --exit="$rc" --log="${log}" --report=${report}${clean} || again=$?
fi
if [ "$again" -eq 75 ]; then
rc=0; timeout --kill-after=30s ${limit} "\${test_args[@]}" 2>&1 | tee "${log}" || rc=$?
fi
${after}
case " \${test_args[*]} " in
*" --exclude"*|*" --quarantined"*) ;;
*) echo "full=true" >> "\${GITHUB_OUTPUT:-/dev/null}" ;;
esac`;
const unitRerun = (clean) => ({
  part: 'test-shard (${{ matrix.shard }})',
  report: 'coverage/timing-unit-${{ matrix.shard }}.json',
  log: '$RUNNER_TEMP/shard-${{ matrix.shard }}.log',
  clean,
  limit: '40m',
  after: 'if [ "$rc" -ne 0 ]; then\nnode scripts/ci/shard-failure-summary.mjs --shard=${{ matrix.shard }} "$RUNNER_TEMP/shard-${{ matrix.shard }}.log" || true\nexit "$rc"\nfi',
});
const integrationRerun = {
  part: 'integration-part (${{ matrix.group }})',
  report: 'coverage/timing-integration-${{ matrix.group }}.json',
  log: '$RUNNER_TEMP/part.log',
  limit: '20m',
  after: '[ "$rc" -eq 0 ] || exit "$rc"',
};
const mirroredRuns = {
  changes: ["SPEC_TIER_ARG=0\nif [ \"$SPEC_TIER\" = \"pr\" ] && [ \"$EVENT_NAME\" = \"pull_request\" ]; then\n  if timeout 20 git diff --quiet --no-ext-diff --no-textconv \"HEAD^1\" HEAD -- scripts .github package.json package-lock.json vitest.config.ts; then\n    SPEC_TIER_ARG=1\n  fi\nfi\nSTANDARDS_TIER_ARG=0\nDECIDERS_SAME=0\nif [ \"$EVENT_NAME\" = \"pull_request\" ] || [ \"$EVENT_NAME\" = \"merge_group\" ]; then\n  if timeout 20 git diff --quiet --no-ext-diff --no-textconv \"HEAD^1\" HEAD -- scripts .github package.json package-lock.json vitest.config.ts; then\n    DECIDERS_SAME=1\n  fi\nfi\nFRESH_MAIN_SHA=\"\"\nif [ \"$EVENT_NAME\" = \"merge_group\" ]; then\n  BASE_SHA=\"$MG_BASE_SHA\"\n  if [ \"$MG_BASE_REF\" = \"refs/heads/main\" ]; then BASE_REF=main; fi\nfi\n# No script of the checkout runs where what decides differs: nothing but full could be accepted there.\nif [ \"$BASE_REF\" = \"main\" ] && [ \"$DECIDERS_SAME\" = \"1\" ]; then\n  fetched=0\n  if [ \"$EVENT_NAME\" = \"merge_group\" ]; then\n    if timeout 240 git -c http.version=HTTP/1.1 fetch --no-tags --filter=blob:none --depth=1000000 origin +refs/heads/main:refs/remotes/origin/main; then fetched=1; fi\n  elif sh scripts/ci/fetch-main-history.sh; then\n    fetched=1\n  fi\n  if [ \"$fetched\" = \"1\" ]; then\n    FRESH_MAIN_SHA=$(git rev-parse --verify --end-of-options 'refs/remotes/origin/main^{commit}') || FRESH_MAIN_SHA=\"\"\n  else\n    echo \"ci-card-only: main fetch failed; full suite\" >&2\n  fi\nfi\nif [ \"$DECIDERS_SAME\" = \"1\" ] && [ -n \"$FRESH_MAIN_SHA\" ]; then\n  MAIN_BASE=$(git merge-base --all \"$FRESH_MAIN_SHA\" HEAD) || MAIN_BASE=\"\"\n  if [[ \"$MAIN_BASE\" =~ ^[0-9a-f]{40}$ ]]; then\n    if timeout 20 git diff --quiet --no-ext-diff --no-textconv \"$MAIN_BASE\" HEAD -- scripts .github package.json package-lock.json vitest.config.ts; then\n      STANDARDS_TIER_ARG=1\n    fi\n  fi\nfi\n# In the queue the first parent covers only the last entry: the plain light way needs the whole group clean too.\nif [ \"$EVENT_NAME\" = \"merge_group\" ] && [ \"$STANDARDS_TIER_ARG\" != \"1\" ]; then\n  DECIDERS_SAME=0\nfi\n# The answer counts only in one of its known forms, and a tier only where this step allowed it.\n# The \"x\" keeps every line end of the answer: $() would drop them, and the whole answer is compared.\n# $() also drops some bytes: any byte that is not printable ASCII or a line end becomes \"?\" before it.\nDECIDED=$'light=false\\nx'\nif [ \"$DECIDERS_SAME\" = \"1\" ]; then\n  DECIDED=$(set -o pipefail; unset GITHUB_OUTPUT; node scripts/ci-card-only.mjs --event=\"$EVENT_NAME\" --base=\"$BASE_SHA\" --base-ref=\"$BASE_REF\" --fresh-main-sha=\"$FRESH_MAIN_SHA\" --head=HEAD --spec-tier=\"$SPEC_TIER_ARG\" --standards-tier=\"$STANDARDS_TIER_ARG\" | LC_ALL=C tr -c '\\n -~' '?' && printf x)\nelse\n  echo \"ci-card-only: the deciding files differ, or this event decides nothing; full suite\" >&2\nfi\nANSWER_ALLOWED=0\ncase \"$DECIDED\" in\n  $'light=false\\nx') ANSWER_ALLOWED=1 ;;\n  $'light=true\\nx') ANSWER_ALLOWED=\"$DECIDERS_SAME\" ;;\n  $'light=true\\ntier=spec\\nx') ANSWER_ALLOWED=\"$SPEC_TIER_ARG\" ;;\n  $'light=true\\ntier=standards\\nx') ANSWER_ALLOWED=\"$STANDARDS_TIER_ARG\" ;;\nesac\nDECIDED=${DECIDED%$'\\nx'}\nif [ \"$ANSWER_ALLOWED\" != \"1\" ]; then\n  echo \"ci-card-only: answer not allowed here; full suite\" >&2\n  DECIDED=light=false\nfi\nprintf '%s\\n' \"$DECIDED\" >> \"$GITHUB_OUTPUT\"",
    // PR ownership admission is checked by GitHub; local urgent runs have no PR event.
    "node scripts/ci/check-timings-bot-only.mjs",
    // Main-only optimization: urgent verification always runs the full local suites.
    "node scripts/ci/mq-result-reuse.mjs",
  ],
  'test-shard': [
    "echo \"Card-only change; no unit tests required by the changes classifier.\"",
    `
set -o pipefail
list=$(node scripts/ci/shard-assign.mjs --suite=unit --group=covered --shard=\${{ matrix.shard }}/${UNIT_COVERED_GROUPS}) || { echo "::error::shard-assign failed; refusing to run an unfiltered suite"; exit 1; }
[ -n "$list" ] || { echo "::error::shard-assign returned an empty file list"; exit 1; }
files=()
while IFS= read -r f; do [ -z "$f" ] || files+=("$f"); done <<< "$list"
echo "unit shard \${{ matrix.shard }}/${UNIT_COVERED_GROUPS}: \${#files[@]} files"
${fullTestInvocation('npm run test:coverage:shard -- --reporter=default --reporter=json --outputFile.json=coverage/timing-unit-${{ matrix.shard }}.json "${files[@]}" $(node scripts/ci/quarantine-skip.mjs)', unitRerun(' --clean=coverage/coverage-final.json'))}
`,
    `
set -o pipefail
list=$(node scripts/ci/shard-assign.mjs --suite=unit --group=nocov --shard=1/1) || { echo "::error::shard-assign failed; refusing to run an unfiltered suite"; exit 1; }
[ -n "$list" ] || { echo "::error::shard-assign returned an empty file list"; exit 1; }
files=()
while IFS= read -r f; do [ -z "$f" ] || files+=("$f"); done <<< "$list"
echo "unit no-coverage group: \${#files[@]} files"
${fullTestInvocation('npm run test:unit -- --reporter=default --reporter=json --outputFile.json=coverage/timing-unit-${{ matrix.shard }}.json "${files[@]}" $(node scripts/ci/quarantine-skip.mjs)', unitRerun(''))}
`,
    // Non-failing measurement step (index 3): nproc, memory.peak, wall time. Never gates a shard.
    `
cpu_count=$(nproc) || cpu_count=null
[[ "$cpu_count" =~ ^[1-9][0-9]{0,5}$ ]] || cpu_count=null
cgroup_path=$(cat /proc/self/cgroup 2>/dev/null | awk -F: '!found && $1 == "0" && $2 == "" { print $3; found=1 }') || cgroup_path=
mount_fields=$(cat /proc/self/mountinfo 2>/dev/null | awk '!found && $0 ~ / - cgroup2 / { print $4 "\\t" $5; found=1 }') || mount_fields=
IFS=$'\\t' read -r cgroup_root cgroup_mount <<< "$mount_fields" || true
printf -v cgroup_root '%b' "$cgroup_root"
printf -v cgroup_mount '%b' "$cgroup_mount"
memory_peak=unavailable
memory_file=
if [[ "$cgroup_path" == /* && "$cgroup_root" == /* && "$cgroup_mount" == /* ]]; then
if [[ "$cgroup_root" == / ]]; then
memory_file="\${cgroup_mount%/}\${cgroup_path%/}/memory.peak"
elif [[ "$cgroup_path" == "$cgroup_root" ]]; then
memory_file="\${cgroup_mount%/}/memory.peak"
elif [[ "$cgroup_path" == "$cgroup_root/"* ]]; then
memory_file="\${cgroup_mount%/}\${cgroup_path#"$cgroup_root"}/memory.peak"
fi
if [[ -n "$memory_file" ]]; then
memory_peak=$(cat "$memory_file" 2>/dev/null) || memory_peak=unavailable
fi
fi
[[ "$memory_peak" =~ ^[0-9]+$ ]] || memory_peak=unavailable
now=$(date +%s) || now=
wall_seconds=null
if [[ "$SHARD_START_SECONDS" =~ ^[1-9][0-9]{0,9}$ && "$now" =~ ^[1-9][0-9]{0,9}$ ]] && (( now >= SHARD_START_SECONDS )); then
wall_seconds=$((now - SHARD_START_SECONDS))
fi
printf 'nproc: %s\\nmemory.peak: %s\\nwall time (seconds): %s\\n' "$cpu_count" "$memory_peak" "$wall_seconds" >> "$GITHUB_STEP_SUMMARY"
printf '{"nproc":%s,"memory.peak":"%s","wall_seconds":%s}\\n' "$cpu_count" "$memory_peak" "$wall_seconds" > shard-resources.json
`,
    'echo "SHARD_START_SECONDS=$(date +%s)" >> "$GITHUB_ENV"',
    fullTestReceipt,
  ],
  'coverage-merge': [
    `
if [ "\${{ needs.test-shard.result }}" != "success" ]; then
echo "::error::Unit shards did not succeed; refusing incomplete coverage. See the shard annotations for diagnostics."
exit 1
fi
`,
    `npm run coverage:merge -- coverage-shards --threshold=80 --expect=${UNIT_COVERED_GROUPS}`,
  ],
  'host-paths': [
    "node scripts/lint-host-paths.mjs",
  ],
  'integration-part': [
    `
if [ "\${{ needs.changes.result }}" != "success" ]; then
echo "changes (card-only detection) did not succeed (result: \${{ needs.changes.result }}) - failing closed."
exit 1
fi
if [ "\${{ needs.changes.outputs.light }}" = "true" ]; then
echo "Card-only PR: integration suite intentionally not run."
echo "run=false" >> "$GITHUB_OUTPUT"
else
echo "run=true" >> "$GITHUB_OUTPUT"
fi
`,
    `set -o pipefail\n${fullTestInvocation('npm run test:integration:vitest -- --reporter=default --reporter=json --outputFile.json=coverage/timing-integration-${{ matrix.group }}.json $(node scripts/ci/quarantine-skip.mjs --job="integration")', integrationRerun)}`,
    fullTestReceipt,
  ],
  integration: [
    `
if [ "\${{ needs.changes.result }}" != "success" ]; then
echo "changes did not succeed - failing closed."
exit 1
fi
if [ "\${{ needs.integration-part.result }}" != "success" ]; then
echo "integration-part did not succeed - failing closed."
exit 1
fi
`,
  ],
  'test': [
    `
if [ "\${{ needs.changes.result }}" != "success" ]; then
echo "::error::Changes detection did not succeed."
exit 1
fi
if [ "\${{ needs.integration.result }}" != "success" ]; then
echo "::error::Integration did not succeed."
exit 1
fi
if [ "\${{ needs.standards.result }}" != "success" ]; then
echo "::error::Standards did not succeed."
exit 1
fi
if [ "\${{ needs.host-paths.result }}" != "success" ]; then
echo "::error::Host paths did not succeed."
exit 1
fi
case "\${{ needs.changes.outputs.tier }}" in
spec)
if [ "\${{ github.event_name }}" != "pull_request" ]; then
echo "::error::Spec tier requires a pull request; run full CI."
exit 1
fi
if [ "\${{ needs.changes.outputs.light }}" != "true" ]; then
echo "::error::Spec tier requires light=true; run full CI."
exit 1
fi
if [ "\${{ needs.spec-tests.result }}" != "success" ]; then
echo "::error::Spec tests did not succeed."
exit 1
fi
exit 0
;;
standards)
if [ "\${{ github.event_name }}" != "pull_request" ] && [ "\${{ github.event_name }}" != "merge_group" ]; then
echo "::error::Standards tier requires a pull request or a merge group; run full CI."
exit 1
fi
if [ "\${{ needs.changes.outputs.light }}" != "true" ]; then
echo "::error::Standards tier requires light=true; run full CI."
exit 1
fi
if [ "\${{ needs.spec-tests.result }}" != "success" ]; then
echo "::error::Standards-side tests did not succeed."
exit 1
fi
exit 0
;;
"")
if [ "\${{ needs.spec-tests.result }}" != "skipped" ]; then
echo "::error::Spec tests must be skipped outside the spec tier; run full CI."
exit 1
fi
;;
*)
echo "::error::Unknown CI tier; run full CI."
exit 1
;;
esac
if [ "\${{ needs.changes.outputs.light }}" = "true" ]; then
echo "Card-only PR or merge-queue reuse (CI-MAIN-REUSE-MQ): unit shards and coverage merge intentionally omitted."
exit 0
fi
if [ "\${{ needs.test-shard.result }}" != "success" ]; then
echo "::error::Unit shards did not succeed. See the shard annotations for diagnostics."
exit 1
fi
if [ "\${{ needs.coverage-merge.result }}" != "success" ]; then
echo "::error::Coverage merge did not succeed."
exit 1
fi
`,
  ],
  'standards': [
    "npm run check:standards",
    // Asks about the cards of a pull request only. The full suite that runs here holds the two tests it asks.
    "node scripts/lib/card-queue-check.mjs",
  ],
};

// Ordered uses-step signatures observed in ci.yml, independent of the input workflow.
// Pin the complete with mapping: additions, removals and option changes require a mirror review.
const siblingActions = [
  { name: 'Checkout WE', uses: 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262', with: { path: 'web-everything', 'fetch-depth': 50 } },
  { name: 'Checkout FUI (sibling)', uses: 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262', with: {
    repository: 'frontier-ui/frontierui', token: '${{ secrets.FUI_READ_TOKEN }}', 'persist-credentials': false, path: 'frontierui',
  } },
  { name: undefined, uses: 'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020', with: {
    'node-version': 22, cache: 'npm', 'cache-dependency-path': 'web-everything/package-lock.json\nfrontierui/package-lock.json\n',
  } },
];
const mirroredActions = {
  changes: [{ name: undefined, uses: 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262', with: { 'fetch-depth': 50 } }],
  standards: siblingActions,
  'integration-part': [...siblingActions.map(step => ({ ...step, if: "${{ steps.gate.outputs.run == 'true' }}" })),
    { name: 'Upload integration timings', if: "${{ needs.changes.outputs.light != 'true' && (always()) }}", uses: 'actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02', with: {
      name: 'timing-integration-${{ matrix.group }}', path: 'web-everything/coverage/timing-integration-${{ matrix.group }}.json', 'if-no-files-found': 'ignore',
    } },
  ],
  integration: [],
  'test-shard': [...siblingActions.map(step => ({ ...step, if: "${{ needs.changes.outputs.light != 'true' }}" })),
    { name: 'Upload shard coverage', if: `\${{ needs.changes.outputs.light != 'true' && (matrix.shard != ${UNIT_GROUPS}) }}`, uses: 'actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02', with: {
      name: 'coverage-shard-${{ matrix.shard }}', path: 'web-everything/coverage/coverage-final.json', 'if-no-files-found': 'error',
    } },
    { name: 'Upload shard timings', if: "${{ needs.changes.outputs.light != 'true' && (always()) }}", uses: 'actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02', with: {
      name: 'timing-unit-${{ matrix.shard }}', path: 'web-everything/coverage/timing-unit-${{ matrix.shard }}.json', 'if-no-files-found': 'ignore',
    } },
    { name: 'Upload shard resources', if: "${{ always() && needs.changes.outputs.light != 'true' }}", 'continue-on-error': true, uses: 'actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02', with: {
      name: 'shard-resources-test-${{ matrix.shard }}', path: 'web-everything/shard-resources.json', 'if-no-files-found': 'ignore',
    } },
  ],
  'coverage-merge': [
    { name: undefined, uses: 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262', with: { path: 'web-everything' } },
    { name: undefined, uses: 'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020', with: {
      'node-version': 22, cache: 'npm', 'cache-dependency-path': 'web-everything/package-lock.json',
    } },
    { name: 'Download shard coverage', uses: 'actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093', with: {
      path: 'web-everything/coverage-shards', pattern: 'coverage-shard-*',
    } },
  ],
  'host-paths': [
    { name: undefined, uses: 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262', with: undefined },
    { name: undefined, uses: 'actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020', with: { 'node-version': 22 } },
  ],
  test: [{
    name: 'PR shards finish below 1050 seconds with no new failures',
    if: "${{ always() && github.event_name == 'pull_request' && needs.changes.outputs.light != 'true' }}",
    uses: 'actions/github-script@f28e40c7f34bde8b3046d885e986cb6290c5673b',
    'continue-on-error': true,
    with: { script: `const { data } = await github.rest.actions.listJobsForWorkflowRun({
  ...context.repo, run_id: context.runId, filter: 'latest', per_page: 100,
});
const unavailable = 'Incomplete shard timing evidence; inspect completed jobs and wait for a fresh CI run.';
if (!Number.isInteger(data.total_count) || data.total_count > 100 || !Array.isArray(data.jobs)
  || data.jobs.length !== data.total_count || data.jobs.some(job => typeof job?.name !== 'string')) throw new Error(unavailable);
const expected = Array.from({ length: ${UNIT_GROUPS} }, (_, i) => \`test-shard (\${i + 1})\`);
const shards = data.jobs.filter(job => job.name.startsWith('test-shard'));
if (shards.length !== expected.length || expected.some(name => shards.filter(job => job.name === name).length !== 1)) throw new Error(unavailable);
const durations = shards.map(job => {
  if (job.run_id !== context.runId || job.status !== 'completed' || job.conclusion !== 'success') throw new Error(\`Shard did not succeed in this run: \${job.name}\`);
  const start = Date.parse(job.started_at), end = Date.parse(job.completed_at);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) throw new Error(unavailable);
  return (end - start) / 1000;
});
const longest = Math.max(...durations);
core.info(\`PR shard long pole: \${longest} seconds (must be below 1050)\`);
if (longest >= 1050) throw new Error('PR shard exceeded the 17.5-minute acceptance limit.');
` },
  }],
};

// Execution contexts observed in ci.yml, pinned independently of the input workflow.
const fullUnit = "${{ needs.changes.outputs.light != 'true' }}";
const fullIntegration = "${{ steps.gate.outputs.run == 'true' }}";
function mirroredRunContext(job, text) {
  const index = mirroredRuns[job].map(runText).indexOf(text);
  const setup = setupRuns.includes(text);
  const directory = text === 'npm ci\nnpm run build:tools' ? 'frontierui'
    : setup || job === 'standards' || (job === 'coverage-merge' && index === 1)
      || (job === 'test-shard' && [1, 2, 3].includes(index)) || (job === 'integration-part' && index === 1) ? 'web-everything' : undefined;
  const condition = job === 'test-shard' ? (setup ? fullUnit : [
    "${{ needs.changes.outputs.light == 'true' }}",
    `\${{ needs.changes.outputs.light != 'true' && (matrix.shard != ${UNIT_GROUPS}) }}`,
    `\${{ needs.changes.outputs.light != 'true' && (matrix.shard == ${UNIT_GROUPS}) }}`,
    "${{ always() && needs.changes.outputs.light != 'true' }}",
    fullUnit,
    "${{ needs.changes.outputs.light != 'true' && (steps.covered.outputs.full == 'true' || steps.nocov.outputs.full == 'true') }}",
  ][index]) : job === 'changes' && index === 1 ? "github.event_name == 'pull_request'"
    : job === 'changes' && index === 2 ? "github.event_name == 'push' && github.ref == 'refs/heads/main'"
      : job === 'integration-part' && (setup || index === 1) ? fullIntegration
        : job === 'integration-part' && index === 2 ? "${{ steps.suite.outputs.full == 'true' }}"
          : job === 'standards' && index === 1 ? "${{ !cancelled() && github.event_name == 'pull_request' }}" : undefined;
  return {
    'working-directory': directory, if: condition, shell: undefined,
    'continue-on-error': (job === 'test-shard' && [3, 4].includes(index)) || (job === 'changes' && index === 2) ? true : undefined,
    ...(job === 'changes' && index === 2 ? { 'timeout-minutes': 1 } : {}),
    env: job === 'changes' && index === 1 ? {
      GITHUB_EVENT_NAME: '${{ github.event_name }}', GH_TOKEN: '${{ github.token }}',
      REPO: '${{ github.repository }}', PR_NUMBER: '${{ github.event.pull_request.number }}',
      HEAD_REF: '${{ github.event.pull_request.head.ref }}', HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
      AUTHOR: '${{ github.event.pull_request.user.login }}', HEAD_REPO: '${{ github.event.pull_request.head.repo.full_name }}',
    } : job === 'changes' && index === 2 ? {
      GITHUB_TOKEN: '${{ github.token }}', PUSH_BEFORE: '${{ github.event.before }}',
    } : job === 'changes' ? {
      EVENT_NAME: '${{ github.event_name }}', BASE_SHA: '${{ github.event.pull_request.base.sha }}',
      MG_BASE_SHA: '${{ github.event.merge_group.base_sha }}', BASE_REF: '${{ github.event.pull_request.base.ref }}',
      SPEC_TIER: '${{ vars.WE_SPEC_LIGHT_TIER }}', MG_BASE_REF: '${{ github.event.merge_group.base_ref }}',
    } : job === 'integration-part' && index === 1 ? { WE_INTEGRATION_GROUP: '${{ matrix.group }}' } : undefined,
  };
}

/** Required closure is workflow-owned; an unfamiliar dependency refuses urgent loading. */
export function ciRequiredJobs(workflow) {
  const jobs = yaml.safeLoad(workflow)?.jobs, seen = new Set(), visiting = new Set();
  const visit = name => {
    // Urgent verification executes the complete local suites, which include the spec tests.
    // Exempt only the reviewed conditional job; changed or missing evidence refuses.
    if (name === 'spec-tests') {
      if (jobs?.[name]?.if !== "${{ needs.changes.result == 'success' && (needs.changes.outputs.tier == 'spec' || needs.changes.outputs.tier == 'standards') }}")
        throw new Error('unreadable-ci-gates: spec-tests condition; update the urgent verification mirror');
      return;
    }
    if (visiting.has(name) || !jobs?.[name] || (name !== 'test' && !Object.hasOwn(mirroredRuns, name)))
      throw new Error('unreadable-ci-gates: unknown or cyclic required job');
    if (seen.has(name)) return;
    visiting.add(name);
    const needs = jobs[name].needs ?? [];
    const list = typeof needs === 'string' ? [needs] : needs;
    if (!Array.isArray(list) || list.some(n => typeof n !== 'string')) throw new Error('unreadable-ci-gates');
    for (const n of list) visit(n);
    visiting.delete(name); seen.add(name);
  };
  visit('test');
  return [...seen];
}

/** Mirror only the known CI command and artifact layout; changes require an operator update. */
export function ciGatePlan(workflow) {
  const document = yaml.safeLoad(workflow), jobs = document?.jobs;
  const requiredJobs = ciRequiredJobs(workflow);
  if (document.env !== undefined || document.defaults?.run !== undefined)
    throw new Error('unreadable-ci-gates: workflow execution context; update the urgent verification mirror');
  // Local verification runs the full, ungrouped integration inventory once. Only this
  // reviewed matrix and aggregator layout are equivalent to that local execution.
  const integrationGroups = ['scan-chain', 'sim-scenarios', 'lane-pool-a', 'lane-pool-b', 'parallel'];
  if (!isDeepStrictEqual(jobs.integration?.needs, ['changes', 'integration-part'])
    || jobs.integration?.if !== '${{ always() }}' || jobs.integration?.strategy !== undefined
    || jobs['integration-part']?.needs !== 'changes' || jobs['integration-part']?.if !== '${{ !cancelled() }}'
    || !isDeepStrictEqual(jobs['integration-part']?.strategy, {
      'fail-fast': false, matrix: { group: integrationGroups, include: integrationGroups.map(group => ({ group, timeout: 30 })) },
    })) throw new Error('unreadable-ci-gates: integration layout; update the urgent verification mirror');
  for (const job of requiredJobs) {
    const mirrored = mirroredRuns[job];
    const steps = jobs?.[job]?.steps;
    const expectedRuns = [...(jobSetupRuns[job] ?? []), ...mirrored].map(runText);
    const allowed = new Set(expectedRuns);
    if (!Array.isArray(steps) || steps.some(s => !s || typeof s !== 'object' || ('run' in s &&
      (typeof s.run !== 'string' || !allowed.has(runText(s.run))))))
      throw new Error(`unreadable-ci-gates: update the urgent verification mirror for ${job} run or uses steps`);
    const actualActions = steps.filter(s => 'uses' in s).map(s => ({ name: s.name, uses: s.uses, with: s.with, if: s.if, env: s.env, 'continue-on-error': s['continue-on-error'] }));
    if (!isDeepStrictEqual(actualActions, mirroredActions[job].map(s => ({ if: undefined, env: undefined, 'continue-on-error': undefined, ...s }))))
      throw new Error(`unreadable-ci-gates: update the urgent verification mirror for ${job} uses steps`);
    // Every accepted command must belong to the local mirror, exactly once.
    const actualRuns = steps.filter(s => 'run' in s).map(s => runText(s.run));
    if (actualRuns.length !== expectedRuns.length || expectedRuns.some(text => actualRuns.filter(run => run === text).length !== 1))
      throw new Error(`unreadable-ci-gates: ${job} command layout; update the urgent verification mirror`);
    const sibling = ['standards', 'test-shard', 'integration-part'].includes(job);
    const checkouts = steps.filter(s => s.uses === 'actions/checkout@11d5960a326750d5838078e36cf38b85af677262');
    const expectedCheckouts = sibling ? 2 : ['test', 'integration'].includes(job) ? 0 : 1;
    if (checkouts.length !== expectedCheckouts || checkouts.some((checkout, index) => {
      const options = checkout.with ?? {};
      const fui = sibling && index === 1;
      const path = fui ? 'frontierui' : sibling || job === 'coverage-merge' ? 'web-everything' : undefined;
      return Object.hasOwn(options, 'ref') || options.path !== path
        || (fui ? options.repository !== 'frontier-ui/frontierui' : Object.hasOwn(options, 'repository'));
    })) throw new Error(`unreadable-ci-gates: ${job} checkout layout; update the urgent verification mirror`);
    const jobEnvOk = job === 'test-shard'
      ? isDeepStrictEqual(jobs[job].env, { WE_VITEST_MAX_WORKERS: "${{ vars.WE_VITEST_MAX_WORKERS || '2' }}" })
      : jobs[job].env === undefined;
    if (jobs[job].defaults?.run !== undefined || !jobEnvOk || jobs[job].container !== undefined
      || (job === 'test' && !isDeepStrictEqual(jobs[job].permissions, { actions: 'read' }))
      || jobs[job]['continue-on-error'] !== undefined)
      throw new Error(`unreadable-ci-gates: ${job} execution context; update the urgent verification mirror`);
    for (const step of steps.filter(s => 'run' in s)) {
      const expected = mirroredRunContext(job, runText(step.run));
      if (Object.entries(expected).some(([key, value]) => !isDeepStrictEqual(step[key], value)))
        throw new Error(`unreadable-ci-gates: ${job} step execution context; update the urgent verification mirror`);
    }
  }
  const plan = ciUnitPlan(workflow);
  const covered = plan.filter(s => s.group === 'covered').length;
  const step = (job, name) => {
    const matches = jobs?.[job]?.steps?.filter(s => s.name === name);
    if (matches?.length !== 1) throw new Error('unreadable-ci-gates');
    return matches[0];
  };
  const merge = step('coverage-merge', 'Merge coverage + enforce 80% bar (#2082)').run;
  const host = step('host-paths', 'Host-local path ratchet').run;
  const integration = step('integration-part', 'Real-git integration suite (lane-pool, operations transport)').run;
  const upload = step('test-shard', 'Upload shard coverage');
  const download = step('coverage-merge', 'Download shard coverage');
  if (!covered || merge !== `npm run coverage:merge -- coverage-shards --threshold=80 --expect=${covered}`
    || host !== 'node scripts/lint-host-paths.mjs'
    || runText(integration) !== runText(mirroredRuns['integration-part'][1])
    || upload.uses !== 'actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02' || upload.with?.name !== 'coverage-shard-${{ matrix.shard }}'
    || upload.with?.path !== 'web-everything/coverage/coverage-final.json' || upload.with?.['if-no-files-found'] !== 'error'
    || !upload.if?.includes(`matrix.shard != ${plan.length}`)
    || download.uses !== 'actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093' || download.with?.path !== 'web-everything/coverage-shards'
    || download.with?.pattern !== 'coverage-shard-*' || download.with?.['merge-multiple'] === true) throw new Error('unreadable-ci-gates');
  for (const job of ['standards', 'test-shard', 'integration-part']) {
    const fui = step(job, 'Install + build FUI tools'), install = step(job, 'Install');
    if (runText(fui.run ?? '') !== 'npm ci\nnpm run build:tools' || fui['working-directory'] !== 'frontierui'
      || runText(install.run ?? '') !== 'npm ci' || install['working-directory'] !== 'web-everything'
      || jobs[job].steps.indexOf(fui) >= jobs[job].steps.indexOf(install)) throw new Error('unreadable-ci-gates: install layout');
  }
  const fetchMain = runText(step('test-shard', 'Fetch main history (blobless)').run);
  if (fetchMain !== 'sh scripts/ci/fetch-main-history.sh') throw new Error('unreadable-ci-gates: main history command');
  return { requiredJobs, fetchMain: fetchMain.split(' '), installFui: [['npm', 'ci'], ['npm', 'run', 'build:tools']], install: ['npm', 'ci'], coverage: merge.split(' '), hostPaths: host.split(' '), integration: ['npm', 'run', 'test:integration:vitest'] }; // CI-only reporters and receipts stay out of the one ungrouped local run
}

export function urgentMarker({ urgent, reason, sha, ledger, shards, expectedSteps, now, repo, readKey }) {
  const no = (detail) => ({ ok: false, detail, fallback: `Run node scripts/operations/run.mjs urgent-verify --sha=${sha} in a clean checkout, then retry with --urgent --reason=<at least 10 characters>; or wait for passing CI.` });
  if (urgent !== true || !urgentReason(reason) || !fullSha(sha)) return no('no-urgent-marker');
  try {
    const records = ledger.split(/\r?\n/).filter(l => l.trim()).map(l => JSON.parse(l));
    const marker = records.filter(r => r?.sha === sha).at(-1);
    const finished = typeof marker?.finishedAt === 'string' ? Date.parse(marker.finishedAt) : NaN;
    const started = typeof marker?.startedAt === 'string' ? Date.parse(marker.startedAt) : NaN;
    if (!Number.isInteger(shards) || shards < 1 || !marker || marker.suite !== 'full' || marker.result !== 'green'
      || marker.shards !== shards || !Number.isFinite(now) || !Number.isFinite(finished) || !(started < finished)
      || now - finished > 2 * 60 * 60_000 || finished - now > 5 * 60_000
      || typeof marker.host !== 'string' || !marker.host.trim()) return no('no-urgent-marker');
    if (!fullSha(marker.fuiSha) || marker.fuiRepo !== urgentFuiRepo || !repo || marker.repo !== repo || !Array.isArray(marker.steps)
      || !Array.isArray(expectedSteps) || expectedSteps.length !== shards + 7
      || marker.steps.length !== expectedSteps.length || !expectedSteps.every((step, i) => marker.steps[i] === step)
      || !/^[a-f0-9]{64}$/.test(marker.sig ?? '')
      || !timingSafeEqual(Buffer.from(marker.sig, 'hex'), Buffer.from(urgentSignature(marker, readKey()), 'hex'))) return no('no-urgent-marker');
    return { ok: true, evidence: { source: 'urgent-local-full', marker, reason } };
  } catch { return no('no-urgent-marker'); }
}
