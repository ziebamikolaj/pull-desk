// The world the tests run on: one repo with a PR for each state. The stand-in for GitHub itself is demo/stand-in.mjs. PR 1 and 2 are here, the others in fake-prs.mjs.
//
// Every fake() starts clean, reset() cleans up between tests. On top of what the stand-in knows, `state` has:
//   head, resolved, merged      PR 1: its newest commit, its thread, whether it is merged
//   patch                       PR 1: any fields to lay over it, as GitHub would send them
//   deploy                      'none' | 'waiting' | 'running' | 'done' | 'failed'
// `writes` lists every write without our marker, `raw` exactly as it came. What was written stays and comes back.
import zlib from 'node:zlib'
import { standIn, sha, at } from '../demo/stand-in.mjs'
import { many, filesOf, sources, logs, user, R, BOTS } from './fake-prs.mjs'

const crc = (b) => zlib.crc32(b) >>> 0
function png (w, h, paint) {
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = paint(x, y); raw.set(c, y * (w * 3 + 1) + 1 + x * 3) }
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]); const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]) }
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const plain = (x, y) => [240, 240, 240]; const inBox = (x, y, a, b, w, h) => x >= a && x < a + w && y >= b && y < b + h
export const source = Array.from({ length: 60 }, (_, i) => `const line${i + 1} = ${i + 1}`); source[29] = 'const total = items.length + 1'
const blobs = {
  'SHOP-1/before-form-1440.png': png(1440, 800, plain), 'SHOP-1/after-form-1440.png': png(1440, 800, (x, y) => inBox(x, y, 300, 200, 120, 60) ? [200, 30, 30] : inBox(x, y, 1000, 600, 50, 50) ? [30, 30, 200] : plain()),
  'SHOP-1/before-form-375.png': png(375, 700, plain), 'SHOP-1/after-form-375.png': png(375, 700, plain), 'SHOP-1/after-new-screen-1440.png': png(1440, 800, plain)
}
const cards = (k) => (x, y) => y < 64 ? [30, 41, 59] : inBox(x % 340, (y - 90) % 130, 20, 0, 300, 100) && y > 90 ? (k && inBox(x % 340, (y - 90) % 130, 20, 0, 300, 24) ? [37, 99, 235] : [255, 255, 255]) : [241, 245, 249]
for (const [name, w, h] of [['product-list', 1440, 1000], ['product-list', 375, 1400], ['same-picture', 1440, 500], ['empty-list', 375, 700]]) for (const [k, side] of ['before', 'after'].entries()) blobs[`SHOP-11/${side}-${name}-${w}.png`] = png(w, h, cards(name === 'same-picture' ? 0 : k))
blobs['SHOP-11/after-new-dialog-1440.png'] = png(1440, 900, (x, y) => inBox(x, y, 420, 200, 600, 400) ? [255, 255, 255] : [100, 116, 139]); blobs['SHOP-11/before-old-table-1440.png'] = png(1440, 700, (x, y) => y % 48 < 2 ? [203, 213, 225] : [255, 255, 255])
const img = (f) => `<img src="https://github.com/${R}/blob/pr-assets/${f}?raw=true" width="480">`
const patch = `@@ -28,5 +28,5 @@ function sum() {\n ${source[27]}\n ${source[28]}\n-const total = items.length\n+${source[29]}\n ${source[30]}\n ${source[31]}`
export const HEAD = 'a'.repeat(40); const OLD = 'b'.repeat(40)
const T = '2026-12-24T10:00:00Z'
const run = (name, conclusion, id) => ({ __typename: 'CheckRun', databaseId: id, name, status: 'COMPLETED', conclusion, startedAt: T, completedAt: '2026-12-24T10:05:00Z', detailsUrl: 'https://github.com/x', isRequired: true, checkSuite: { workflowRun: { databaseId: 77, workflow: { name } } } })
function pr (n, state) {
  const good = n === 1
  return {
    id: 'PR_' + n, number: n, title: good ? 'fix(items): the sum counts every item (SHOP-1)' : 'feat: second (SHOP-2)', state: state.merged && good ? 'MERGED' : 'OPEN', isDraft: false, createdAt: T, updatedAt: T, mergedAt: state.merged && good ? T : null,
    body: good ? `## One choice to confirm\n\n1. Count canceled items too.\n\n<img src=x onerror="window.hacked=1"><script>window.hacked=1</script>\n\n## Summary\n\nThe sum was one short, see \`sum.ts:30\` and #2.\n\n## Changes\n\n- Where the decision is: \`sum.ts\`.\n- Mechanical: \`other.ts\`.\n\n## Risk\n\nMerge danger: low. A revert undoes it.\n\n- [x] Payments and subscriptions\n- [ ] Deleting data\n\n## Screenshots\n\n| Screen | Before | After |\n| --- | --- | --- |\n| form | ${img('SHOP-1/before-form-1440.png')} | ${img('SHOP-1/after-form-1440.png')} |\n| form | ${img('SHOP-1/before-form-375.png')} | ${img('SHOP-1/after-form-375.png')} |\n| new | – | ${img('SHOP-1/after-new-screen-1440.png')} |\n\n## Manual QA\n\n- [x] Main flow\n- [ ] On a phone\n\n<details><summary>Plan</summary>\n\n# SHOP-1 - The plan\n\n## Scope\n\nsecret plan text\n\n</details>` : 'No headings here',
    additions: 2, deletions: 1, changedFiles: 3, headRefName: 'fix/shop-1', headRefOid: good ? state.head : OLD, baseRefName: 'main', mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: null, url: `https://github.com/${R}/pull/${n}`,
    author: user(good ? 'author' : 'tester'), viewerDidAuthor: !good, mergedBy: state.merged && good ? user('tester') : null, mergeCommit: state.merged && good ? { oid: 'd'.repeat(40) } : null, headRef: { compare: { aheadBy: 0 } },
    last: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [run('Build and Test', good ? 'SUCCESS' : 'FAILURE', 501)] } } } }] },
    commits: { totalCount: 2, nodes: [{ commit: { oid: OLD, messageHeadline: 'first', committedDate: T, statusCheckRollup: { contexts: { nodes: [run('Build and Test', good ? 'SUCCESS' : 'FAILURE', 501)] } } } }, { commit: { oid: HEAD, messageHeadline: 'second', committedDate: T } }] },
    comments: { nodes: [{ id: 'c', databaseId: 9, author: user('github-actions'), body: '## Verdict: no blocking issues\n\n### Blocking\n\n- None.\n', createdAt: T, updatedAt: T, url: 'https://github.com/x' }] }, reviews: { nodes: [] },
    reviewThreads: { nodes: good ? [{ id: 'TH_1', isResolved: state.resolved, isOutdated: false, path: 'src/sum.ts', line: 30, startLine: null, originalLine: 30, diffSide: 'RIGHT', comments: { nodes: [{ databaseId: 11, author: user('github-actions'), body: '**[minor]** Name it better.', createdAt: T, url: 'https://github.com/x', diffHunk: patch, state: 'SUBMITTED' }] } }] : [] }
  }
}
const own = [
  { filename: 'src/other.ts', status: 'modified', additions: 1, deletions: 0, sha: sha('other'), patch: '@@ -1,1 +1,2 @@\n a\n+b' },
  { filename: 'src/sum.ts', status: 'modified', additions: 1, deletions: 1, sha: sha(source.join('\n') + '\n'), patch },
  { filename: 'src/sum.spec.ts', status: 'added', additions: 1, deletions: 0, sha: sha('t'), patch: "@@ -0,0 +1,1 @@\n+it('</script><img src=x onerror=window.hacked=1>')" }
]

/** Deploys, as the list of workflow runs. */
function runs (q, how) {
  const run = (o) => ({ id: 800, head_sha: 'e'.repeat(40), status: 'completed', conclusion: 'success', created_at: at(0.2), run_started_at: at(0.2), updated_at: at(0.01), html_url: 'https://github.com/x', ...o })
  if (q.get('status')) return { workflow_runs: [20, 24, 31].map((m, i) => run({ created_at: at(30 + i), updated_at: at(30 + i - m / 60) })) }
  const now = { waiting: { status: 'queued', conclusion: null }, running: { status: 'in_progress', conclusion: null }, done: {}, failed: { conclusion: 'failure' } }[how]
  return { workflow_runs: now ? [run(now)] : [] }
}

/** `more` changes the world itself: other rights, no deployments, another default branch. */
export async function fake (more = {}) {
  const others = many()
  return standIn({
    repo: R, viewer: 'tester', bots: BOTS, tree: blobs, sources: { ...sources, 'src/sum.ts': source.join('\n') + '\n' }, required: ['Build and Test', 'E2E Tests'],
    logs: { ...logs, other: 'ok\n\x1b[31mFAIL sum.spec.ts\x1b[0m\n##[error]Process completed with exit code 1.\nafter' },
    state: () => ({ head: HEAD, resolved: false, merged: false, patch: null, deploy: 'running' }),
    prs: (state) => [pr(2, state), { ...pr(1, state), ...state.patch }, ...others], files: (n) => n <= 2 ? own : filesOf(n),
    head: (n, state) => n === 1 ? state.head : null, merged: (n, state) => { if (n === 1) state.merged = true; return n === 1 }, settled: (id, on, state) => { if (id === 'TH_1') state.resolved = on; return id === 'TH_1' }, usual: () => [3, 8, 13, 15],
    compare: (p, files) => { const of = others.find((x) => p.endsWith(x.headRefOid)); return { status: 'ahead', behind_by: 7, commits: [{}], files: [of ? files(of.number).at(-1) : files(1)[1], { filename: 'not/ours.ts', status: 'modified', additions: 9, deletions: 9, patch: '' }] } },
    get: (p, q, state) => p === '/actions/workflows/deploy.yml/runs' ? runs(q, state.deploy) : p === '/actions/runs/800/jobs' ? { jobs: [{ id: 900, conclusion: 'success' }, { id: 901, conclusion: 'failure' }] } : null,
    ...more
  })
}
