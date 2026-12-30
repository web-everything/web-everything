/** Serve the complete-comment reader's TSV projection and independent GraphQL count.
 * Self-contained so executable gh shims and in-process ports use the same wire format.
 */
export function completeCommentReadFixture(prs, argv) {
  if (argv[0] !== 'api') return undefined;
  const query = argv.find(arg => arg.startsWith('query=')) || '';
  const path = argv.find(arg => arg.startsWith('repos/')) || '';
  const rest = /\/issues\/(\d+)\/comments$/.exec(path);
  const count = argv[1] === 'graphql' && query.includes('comments{totalCount}');
  if (!count && !(rest && argv.includes('--paginate') && argv.includes('--jq')
    && argv[argv.indexOf('--jq') + 1].includes('@tsv'))) return undefined;
  const number = count ? Number(argv.find(arg => /^n=\d+$/.test(arg))?.slice(2)) : Number(rest[1]);
  const pr = prs.find(pr => pr.number === number);
  if (!pr || !Array.isArray(pr.comments)) throw new Error('missing complete comment fixture for ' + number);
  if (count) return { data: { repository: { pullRequest: { comments: { totalCount: pr.comments.length } } } } };
  const escape = value => String(value ?? '').replaceAll('\\', '\\\\').replaceAll('\t', '\\t')
    .replaceAll('\n', '\\n').replaceAll('\r', '\\r');
  return pr.comments.map((comment, index) => [comment.body, comment.createdAt ?? comment.created_at,
    comment.author?.login ?? comment.user?.login, comment.node_id ?? comment.id ?? `IC_fixture_${number}_${index}`,
    comment.url ?? comment.html_url,
    comment.author?.type ?? comment.author?.__typename ?? comment.user?.type,
    comment.author?.id ?? comment.author?.databaseId ?? comment.user?.id].map(escape).join('\t')).join('\n');
}
