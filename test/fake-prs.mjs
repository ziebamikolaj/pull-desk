// The stand-in's other PRs, one for each state the page has to show. PR 1 and 2 live in fake.mjs. Times count from now, so "9 hours ago" stays true.
import { at, commit } from '../demo/stand-in.mjs'
export const R = 'acme/shop'; export const BOTS = ['github-actions', 'shop-tracker', 'shop-previews', 'renovate']
export const user = (login) => ({ __typename: BOTS.includes(login) ? 'Bot' : 'User', login, avatarUrl: null })
export const MARK = '<!-- written-in-pull-desk -->'
const img = (f) => `<img src="https://github.com/${R}/blob/pr-assets/${f}?raw=true" width="480">`

/** One check: `[name, conclusion, job, workflow, required]`; no conclusion means it is still running. */
const check = ([name, conclusion, job = 600, wf = name, required = false], hours) => ({ __typename: 'CheckRun', databaseId: job, name, status: conclusion ? 'COMPLETED' : 'IN_PROGRESS', conclusion: conclusion ?? null, startedAt: at(hours), completedAt: conclusion ? at(hours - 0.14) : null, detailsUrl: 'https://github.com/x', isRequired: required, checkSuite: { workflowRun: { databaseId: 7000 + job, workflow: { name: wf } } } })
const good = [['Build and Test', 'SUCCESS', 601, undefined, true], ['E2E Tests', 'SUCCESS', 602, undefined, true], ['review', 'SUCCESS', 603, 'Claude review']]
let ids = 5000
export const say = (who, body, hours = 1) => ({ id: 'C' + ids, databaseId: ids++, author: user(who), body, createdAt: at(hours), updatedAt: at(hours), url: 'https://github.com/x', state: 'SUBMITTED' })
const thread = (id, path, line, comments, more = {}) => ({ id, isResolved: false, isOutdated: false, resolvedBy: null, path, line, startLine: null, originalLine: line, originalStartLine: null, diffSide: 'RIGHT', ...more, comments: { nodes: comments.map((c) => ({ diffHunk: `@@ -1,4 +1,${line ?? 12} @@\n${Array.from({ length: 8 }, (_, i) => ` const before${i} = ${i}`).join('\n')}\n-const old = true\n+const fresh = true`, ...c })) } })
const verdict = (text, blocking, hours) => ({ ...say('github-actions', `## Verdict: ${text}\n\n### Blocking\n\n${blocking}\n\n### Minor\n\n- None reported.\n`, hours) })
const preview = (n, hours) => say('shop-previews', `The preview is ready.\n\n[Open it](http://pr${n}.preview.example)`, hours)
const text = (summary, more = '') => `## Summary\n\n${summary}\n\n## Changes\n\n- Where the decision is: \`item.service.ts\` (the rule), then \`item.controller.ts\`.\n- Mechanical: \`item.dto.ts\`.\n\n## Risk\n\nMerge danger: low. A revert undoes it.\n${more}`

function pr (n, title, o = {}) {
  const { created = n, pushed = 3, checks = good, by = 'tester', merged = null, comments = [verdict('no blocking issues', '- None.\n\nWhat I traced:\n\n- **Lock first.** `a.ts:1` takes it.', pushed - 0.3), preview(n, pushed - 0.2)], reviews = [], threads = [], body = text('One sentence about what it does.'), ...rest } = o
  const rollup = { statusCheckRollup: { contexts: { nodes: checks.map((c) => check(c, pushed - 0.05)) } } }
  return {
    id: 'PR_' + n, number: n, title, state: merged ? 'MERGED' : 'OPEN', isDraft: false, createdAt: at(created), updatedAt: at(pushed), mergedAt: merged ? at(merged) : null, body,
    additions: 40, deletions: 12, changedFiles: 4, headRefName: `fix/shop-${n}`, headRefOid: commit(n), baseRefName: 'main', mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: null, url: `https://github.com/${R}/pull/${n}`,
    author: user(by), viewerDidAuthor: by === 'tester', mergedBy: merged ? user('priya') : null, mergeCommit: merged ? { oid: commit(n, 9) } : null, headRef: { compare: { aheadBy: n % 5 } },
    last: { nodes: [{ commit: rollup }] }, commits: { totalCount: 2, nodes: [{ commit: { oid: commit(n, 1), messageHeadline: 'first', committedDate: at(created) } }, { commit: { oid: commit(n), messageHeadline: 'second', committedDate: at(pushed), ...rollup } }] },
    comments: { nodes: comments }, reviews: { nodes: reviews }, reviewThreads: { nodes: threads }, ...rest
  }
}
const review = (who, state, body, n, k, hours) => ({ id: 'RV' + ids++, author: user(who), body, state, submittedAt: at(hours), url: 'https://github.com/x', commit: { oid: commit(n, k) } })
const shot = (name, w, sides = ['before', 'after']) => sides.map((s) => img(`SHOP-11/${s}-${name}-${w}.png`)).join(' | ')

export const many = () => [
  pr(3, 'fix(stock): a count of zero is not "unknown" (SHOP-3)', {
    created: 30, body: `## Before merging\n\n> **Do not merge before Sam has talked to Priya.** This changes a documented rule, and the same import runs on production.\n>\n> - **What we lose:** an import no longer clears a count that was typed in by hand.\n> - **What stays:** the nightly count, which sets every number again.\n\n${text('A shelf with nothing on it says 0 instead of a dash.', '\n## Release\n\n- [x] No migration\n- [ ] Sam has talked to `Priya`\n- [ ] The line in **GUIDE.md** is replaced\n')}`
  }),
  pr(4, 'feat(orders): the form says how many parcels it makes (SHOP-4)', { created: 26, merged: 0.2, pushed: 2, body: text('Before saving, the form says how many parcels it will make.', '\n## Release\n\n- [ ] After the deploy: look at the first new parcel\n') }),
  pr(5, 'refactor(web): one loading bar for every page (SHOP-5)', {
    created: 50, pushed: 9, mergeStateStatus: 'BLOCKED',
    checks: [['Build and Test', 'FAILURE', 510, undefined, true], ['Type check', 'FAILURE', 511], ['Unit tests', 'FAILURE', 512], ['E2E Tests', 'FAILURE', 513, undefined, true], ['review', 'SUCCESS', 603, 'Claude review']]
  }),
  pr(6, 'ci: a faster install (SHOP-6)', { created: 8, pushed: 0.6, mergeStateStatus: 'BLOCKED', checks: [['Build and Test', 'CANCELLED', 520, undefined, true], ['E2E Tests', 'TIMED_OUT', 521, undefined, true], ['lint', 'SUCCESS', 522, 'CI'], ['types', 'SKIPPED', 523, 'CI', true], ['review', 'SKIPPED', 524, 'Claude review']], comments: [preview(6, 5)] }),
  pr(7, 'fix(cart): two clicks add one item (SHOP-7)', {
    created: 20, pushed: 6, comments: [verdict('issues to fix before merge', '- `src/item.service.ts:20` **[blocking]** The dialog moved.\n- `src/item.controller.ts:5` **[blocking]** The old rule is still written down.', 1), preview(7, 1)],
    threads: [
      thread('TH_7a', 'src/item.service.ts', 20, [say('github-actions', '**[blocking]** The dialog moved.', 5), say('tester', 'Sam accepted it, so no code change.', 4)], { isResolved: true, resolvedBy: { login: 'tester' } }),
      thread('TH_7b', 'src/item.controller.ts', 5, [say('github-actions', '**[blocking]** The old rule is still written down.', 5), say('tester', 'Agreed, but I can’t change that file. Question for Sam: may I?', 4)]),
      thread('TH_7c', 'src/item.dto.ts', 3, [say('github-actions', '**[minor]** A shorter name would do.', 5)]),
      thread('TH_7d', 'src/item.service.ts', 31, [say('github-actions', '**[minor]** Is this order on purpose?', 5), say('tester', `Yes, please keep it and say so in a comment.\n\n${MARK}`, 2)], { startLine: 28, originalStartLine: 28 }),
      thread('TH_7e', 'src/item.service.ts', null, [say('priya', 'What happens on a slow line?', 5)], { isOutdated: true, originalLine: 12, originalStartLine: 4 })
    ]
  }),
  pr(8, 'fix(report): the chart starts at zero (SHOP-8)', { created: 12, pushed: 3, reviews: [review('tester', 'COMMENTED', `The small chart still starts at ten.\n\n<!-- pull-desk:asked -->\n${MARK}`, 8, 0, 2)] }),
  pr(9, 'fix(coupons): a coupon stops after its last day (SHOP-9)', { created: 18, pushed: 1, by: 'priya', reviews: [review('sam', 'APPROVED', '', 9, 1, 6), review('tester', 'CHANGES_REQUESTED', `See the notes.\n\n<!-- pull-desk:asked -->\n${MARK}`, 9, 1, 5)] }),
  pr(10, 'refactor(api): the price rules live in one file (SHOP-10)', { created: 40, additions: 1260, deletions: 90, changedFiles: 8, body: `${text('The rules for prices were in three files. Now they are in one.')}`.replace('- Mechanical', '- `rules.ts` holds what the three files held.\n- Mechanical') }),
  pr(11, 'feat(ui): new cards in the product list (SHOP-11)', { created: 15, body: text('The product list shows cards.', `\n## Screenshots\n\n| Screen | Before | After |\n| --- | --- | --- |\n${[['product-list', 1440], ['product-list', 375], ['same-picture', 1440], ['empty-list', 375]].map(([s, w]) => `| ${s} | ${shot(s, w)} |`).join('\n')}\n| new-dialog | – | ${shot('new-dialog', 1440, ['after'])} |\n| gone | ${shot('old-table', 1440, ['before'])} | – |\n`) }),
  pr(12, 'feat: an export of all orders (SHOP-12)', { created: 5, pushed: 0.1, isDraft: true, mergeStateStatus: 'DRAFT', comments: [] }),
  pr(13, 'fix(orders): a closed order keeps its number (SHOP-13)', { created: 22, pushed: 4, mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' }),
  pr(14, 'fix(images): a small picture is not blown up (SHOP-14)', { created: 4, pushed: 0.2, mergeStateStatus: 'BLOCKED', checks: [['Build and Test', null, 530, undefined, true], ['review', null, 531, 'Claude review']], comments: [verdict('no blocking issues', '- None.', 3), preview(14, 3)] }),
  pr(15, 'fix(mail): the footer has the right year (SHOP-15)', { created: 6, pushed: 2, by: 'priya' })
]

// ---- files
const rule = (i) => `export const rule${i} = (item) => item.start > ${i} && item.end < ${i + 60} // rule ${i}`
export const sources = {
  'src/item.service.ts': Array.from({ length: 60 }, (_, i) => `const step${i + 1} = ${i + 1}`).join('\n') + '\n',
  'src/rules.ts': Array.from({ length: 1200 }, (_, i) => rule(i)).join('\n') + '\n'
}
const f = (filename, patch, status = 'modified', more = {}) => ({ filename, status, additions: (patch.match(/^\+/gm) ?? []).length, deletions: (patch.match(/^-/gm) ?? []).length, patch, ...more })
const service = `@@ -18,14 +18,14 @@\n const step18 = 18\n const step19 = 19\n-const step20 = 19\n+const step20 = 20\n${Array.from({ length: 11 }, (_, i) => ` const step${21 + i} = ${21 + i}`).join('\n')}`
const usual = [f('src/item.controller.ts', '@@ -1,6 +1,6 @@\n a\n b\n c\n d\n-old\n+new\n f'), f('src/item.dto.ts', '@@ -1,3 +1,4 @@\n export class ItemDto {\n   id: string\n+  count: number\n }'), f('src/item.service.spec.ts', "@@ -0,0 +1,2 @@\n+it('counts', () => {\n+})", 'added'), f('src/item.service.ts', service)]
const big = [...usual,
  f('docs/items.md', '@@ -1,1 +1,2 @@\n # Items\n+The rules live in `rules.ts`.'),
  f('src/old-rules.ts', `@@ -1,40 +0,0 @@\n${Array.from({ length: 40 }, (_, i) => '-' + rule(i)).join('\n')}`, 'removed'),
  f('src/rules.ts', `@@ -0,0 +1,1200 @@\n${Array.from({ length: 1200 }, (_, i) => '+' + rule(i)).join('\n')}`, 'added'),
  f('src/item-time.ts', '@@ -1,2 +1,2 @@\n-export const HOUR = 3600\n+export const HOUR = 36e5\n export const DAY = 24', 'renamed', { previous_filename: 'src/time.ts' })]
export const filesOf = (n) => n === 10 ? big : usual

// ---- logs of failed jobs, as GitHub sends them
const HOME = '/home/runner/work/shop/shop/apps/web'
export const logs = {
  510: `@shop/web#lint:  ERROR  command (${HOME}) pnpm run lint exited (1)\n\n${HOME}/app/items/use-customers.ts\n  12:38  warning  This assertion is unnecessary  @typescript-eslint/no-unnecessary-type-assertion\n  40:5  error  'count' is never used  no-unused-vars\n\n✖ 2 problems (1 error, 1 warning)\n\n[warn] src/item.service.ts\n[warn] Code style issues found in the above file. Run Prettier with --write to fix.\n##[error]Process completed with exit code 1.`,
  511: 'src/item.controller.ts(5,7): error TS2322: Type \'string\' is not assignable to type \'number\'.\n##[error]Process completed with exit code 2.',
  512: ' ✓ src/other.spec.ts (4 tests)\n\n⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯\n\n FAIL  src/item.service.spec.ts > items > counts every item\nAssertionError: expected 3 to be 4 // Object.is equality\n\n- Expected\n+ Received\n\n- 4\n+ 3\n\n ❯ src/item.service.spec.ts:2:18\n    1| it(\'counts\', () => {\n    2|   expect(count).toBe(4)\n     |                 ^\n⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯\n##[error]Process completed with exit code 1.',
  513: 'Running 80 tests using 2 workers\n  1) [chromium] › tests/items.spec.ts:31:7 › Items › a customer saves a cart ──────\n\n    Error: expect(locator).toBeVisible() failed\n\n    Locator: getByText(\'Saved\')\n    Expected: visible\n\n      33 |   await page.click(\'text=Save\')\n    > 34 |   await expect(page.getByText(\'Saved\')).toBeVisible()\n         |                                            ^\n\n        at /home/runner/work/shop/shop/apps/e2e/tests/items.spec.ts:34:44\n\n  1 failed\n    [chromium] › tests/items.spec.ts:31:7 › Items › a customer saves a cart\n  79 passed (4.1m)\n##[error]Process completed with exit code 1.',
  901: 'Building the web image\nError: connect ETIMEDOUT 10.0.0.5:22\n##[error]Process completed with exit code 1.'
}
