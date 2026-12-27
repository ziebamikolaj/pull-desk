// The other world of the tests: an ordinary open source repo that nobody prepared. No checks, previews, trackers or review bot, the default branch is "trunk",
// descriptions the way people and agents write them, pull requests from forks. `fake` in fake.mjs is the repo that has everything.
import { standIn, at, commit } from '../demo/stand-in.mjs'
const user = (login, bot) => ({ __typename: bot ? 'Bot' : 'User', login, avatarUrl: null })
const line = (login, hours) => ({ id: 'L' + hours, databaseId: 100 + hours, author: user(login), body: 'Would a **Map** be simpler here?', createdAt: at(hours), updatedAt: at(hours), url: 'https://github.com/x', diffHunk: '@@ -1,2 +1,3 @@\n const a = 1\n+const b = 2', state: 'SUBMITTED' })
const pr = (number, title, login, body, o = {}) => ({
  id: 'PR_' + number, number, title, body, state: 'OPEN', isDraft: false, createdAt: at(60 - number), updatedAt: at(20 - number), mergedAt: null, additions: 1, deletions: 0, changedFiles: 1, headRefName: 'patch-' + number, headRefOid: commit(number), baseRefName: 'trunk', isCrossRepository: true,
  mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: null, url: `https://github.com/acme/kit/pull/${number}`, author: user(login), viewerDidAuthor: login === 'tester', mergedBy: null, mergeCommit: null, headRef: { compare: { aheadBy: 0 } },
  last: { nodes: [{ commit: { statusCheckRollup: null } }] }, commits: { totalCount: 1, nodes: [{ commit: { oid: commit(number), messageHeadline: title, committedDate: at(20 - number), statusCheckRollup: null } }] }, comments: { nodes: [] }, reviews: { nodes: [] }, reviewThreads: { nodes: [] }, ...o
})
const AGENT = '## Summary\n\n- Parse dates without a time zone as local time\n- Say which field was wrong when a date can’t be read\n\n## Test plan\n\n- [x] `npm test`\n- [ ] Try the example from #12 by hand\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)'
const TEMPLATE = '<!-- Thank you for the pull request! -->\n### Description\n\nThe menu closes when you press Escape. Fixes #12\n\n### Type of change\n\n- [x] Bug fix\n- [ ] New feature\n- [ ] Breaking change\n\n### Checklist\n\n- [x] I have read the contributing guide\n- [ ] I have added tests\n\n[![Preview](https://img.example.com/badge.svg)](https://example.com)'
export const plain = (more = {}, prs = []) => standIn({
  repo: 'acme/kit', viewer: 'tester', noDeployments: true, info: { default_branch: 'trunk', private: false, ...more.info }, state: () => ({}), compare: () => ({ status: 'ahead', behind_by: 0, commits: [], files: [] }),
  prs: () => [
    pr(3, 'Read dates without a time zone as local time', 'priya', AGENT), pr(4, 'Close the menu with Escape', 'sam', TEMPLATE), pr(5, 'Update README.md', 'lee', null), pr(6, 'Bump left-pad from 1.0.0 to 1.0.1', 'renovate', 'Bumps left-pad.\n\n<details>\n<summary>Release notes</summary>\n<p>Nothing new.</p>\n</details>', { author: user('renovate', true), isCrossRepository: false }),
    pr(7, 'Use one list for the keys', 'tester', 'Less code, same keys.', { reviewThreads: { nodes: [{ id: 'T7', isResolved: false, isOutdated: false, resolvedBy: null, path: 'src/kit.js', line: 2, startLine: null, originalLine: 2, diffSide: 'RIGHT', comments: { nodes: [line('priya', 5)] } }] } }), pr(8, 'Rework the parser', 'lee', 'Not ready.', { isDraft: true }), ...prs
  ],
  files: () => [{ filename: 'src/kit.js', status: 'modified', additions: 1, deletions: 0, patch: '@@ -1,2 +1,3 @@\n const a = 1\n+const b = 2\n export { a }' }], ...more, info: { default_branch: 'trunk', private: false, ...more.info }
})
export const many = (count) => Array.from({ length: count }, (_, i) => pr(100 + i, `Change number ${i + 1}`, 'lee', 'One line.'))
export const CONFIG = { repo: 'acme/kit' }
