// The world of `npx github:ziebamikolaj/pull-desk --demo`: a made-up app, made-up people, and one pull request for each state the page knows. Times count from now.
import fs from 'node:fs'
import { at, commit } from './stand-in.mjs'
import { patchOf } from './diff.mjs'
import { screens, PICTURES } from './pages.mjs'
import * as code from './code.mjs'

export const REPO = 'larder-demo/larder'; const ME = 'you'; const BOTS = ['robin-review', 'renovate']
const START = Date.now(); const since = (ms) => Date.now() - ms
const user = (login) => ({ __typename: BOTS.includes(login) ? 'Bot' : 'User', login, avatarUrl: null })
let ids = 5000
const say = (who, body, hours) => ({ id: 'C' + ids, databaseId: ids++, author: user(who), body, createdAt: at(hours), updatedAt: at(hours), url: 'https://github.com/', state: 'SUBMITTED' })

// ---- pictures, attached the way people paste them into a description
const uuid = (i) => `1a4de000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`
const attachments = Object.fromEntries(PICTURES.map(([name], i) => [uuid(i), fs.readFileSync(new URL(`./pictures/${name}.png`, import.meta.url))]))
const pic = (name) => { const i = PICTURES.findIndex((p) => p[0] === name); return i < 0 ? '–' : `<img width="420" alt="${name}" src="https://github.com/user-attachments/assets/${uuid(i)}">` }
const shots = (...rows) => `## Screenshots\n\n| Screen | Before | After |\n| --- | --- | --- |\n${rows.map(([title, screen, w]) => `| ${title} ${w} | ${pic(`${screen}-before-${w}`)} | ${pic(`${screen}-after-${w}`)} |`).join('\n')}`

// ---- files
const files = Object.fromEntries(Object.entries(code.changes).map(([n, list]) => [n, list.map(({ path, old, before = '', after = '' }) => {
  const patch = patchOf(before, after); const count = (c) => patch.split('\n').filter((l) => l[0] === c).length
  return { filename: path, status: !before ? 'added' : !after ? 'removed' : old ? 'renamed' : 'modified', previous_filename: old, additions: count('+'), deletions: count('-'), patch }
})]))
const sources = Object.fromEntries(Object.values(code.changes).flat().filter((f) => f.after).map((f) => [f.path, f.after]))
const hunk = (n, path, line) => { const l = files[n].find((f) => f.filename === path).patch.split('\n'); let k = 0; const i = l.findIndex((x) => { const m = /^@@ -\S+ \+(\d+)/.exec(x); if (m) k = Number(m[1]) - 1; else if (x[0] !== '-') k++; return !m && x[0] !== '-' && k === line }); return l.slice(Math.max(0, i - 6), i + 1).join('\n') }
/** A comment on the line of a file that holds these words. */
const thread = (n, path, words, comments, more = {}) => {
  const line = sources[path].split('\n').findIndex((l) => l.includes(words)) + 1
  return { id: `TH_${n}_${line}`, isResolved: false, isOutdated: false, resolvedBy: null, path, line, startLine: null, originalLine: line, originalStartLine: null, diffSide: 'RIGHT', ...more, comments: { nodes: comments.map((c) => ({ ...c, diffHunk: hunk(n, path, line) })) } }
}

// ---- pull requests
const check = (n, [name, conclusion, more = {}], hours, k) => ({ __typename: 'CheckRun', databaseId: n * 10 + k, name, status: conclusion ? 'COMPLETED' : 'IN_PROGRESS', conclusion: conclusion ?? null, startedAt: at(hours), completedAt: conclusion ? at(hours - (more.took ?? 4) / 60) : null, detailsUrl: 'https://github.com/', isRequired: name !== 'Robin' && name !== 'End to end', checkSuite: { workflowRun: { databaseId: n, workflow: { name: name === 'Robin' ? 'Robin' : 'CI' } } } })
const CHECKS = [['Unit tests', 'SUCCESS', { took: 4 }], ['Types and lint', 'SUCCESS', { took: 2 }], ['End to end', 'SUCCESS', { took: 9 }], ['Robin', 'SUCCESS', { took: 6 }]]
const verdict = (text, blocking, hours, minor = '- None.') => say('robin-review', `## Verdict: ${text}\n\n### Blocking\n\n${blocking}\n\n### Minor\n\n${minor}\n`, hours)
const fine = (hours, minor) => verdict('no blocking issues', '- None.', hours, minor)

function pr (n, title, o) {
  const { by = 'priya', created, pushed, merged = null, checks = CHECKS, checked = pushed - 0.02, comments = [], reviews = [], threads = [], branch, commits = ['First version', 'Review notes'], behind = 0, body, ...rest } = o
  const list = files[n] ?? []; const sum = (k) => list.reduce((a, f) => a + f[k], 0)
  const rollup = { statusCheckRollup: { contexts: { nodes: checks.map((c, k) => check(n, c, checked, k)) } } }
  return {
    id: 'PR_' + n, number: n, title, state: merged === null ? 'OPEN' : 'MERGED', isDraft: false, createdAt: at(created), updatedAt: at(pushed), mergedAt: merged === null ? null : at(merged), body, isCrossRepository: false,
    additions: sum('additions'), deletions: sum('deletions'), changedFiles: list.length, headRefName: branch, headRefOid: commit(n), baseRefName: 'main', mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: null, url: `https://github.com/${REPO}/pull/${n}`,
    author: user(by), viewerDidAuthor: by === ME, mergedBy: merged === null ? null : user('june'), mergeCommit: merged === null ? null : { oid: commit(n, 9) }, headRef: { compare: { aheadBy: behind } },
    last: { nodes: [{ commit: rollup }] }, commits: { totalCount: commits.length, nodes: commits.map((messageHeadline, i) => ({ commit: { oid: commit(n, commits.length - 1 - i), messageHeadline, committedDate: at(pushed + (commits.length - 1 - i) * 1.5), ...(i === commits.length - 1 ? rollup : {}) } })) },
    comments: { nodes: comments }, reviews: { nodes: reviews }, reviewThreads: { nodes: threads }, ...rest
  }
}
const review = (who, state, body, n, k, hours) => ({ id: 'RV' + ids++, author: user(who), body, state, submittedAt: at(hours), url: 'https://github.com/', commit: { oid: commit(n, k) } })

const OPEN = [
  pr(214, 'feat(recipes): tick off ingredients while you cook', {
    created: 20, pushed: 5, branch: 'recipes/tick-off', behind: 2, comments: [fine(4.8, '- `src/recipes/use-ticks.ts:9` An old recipe id stays in the storage for good. Not urgent.')], reviews: [review('june', 'APPROVED', 'Tried it on my phone while cooking. Lovely.', 214, 0, 3)],
    body: `## Summary\n\nEvery ingredient has a box to tick, and a bar shows how many are ready. The ticks stay on this device, so a reload in the middle of cooking loses nothing.\n\nThere is also a cooking view that shows one step at a time in large type.\n\n## Changes\n\n- Where the decision is: \`use-ticks.ts\` (ticks belong to the device, not to the account), then \`ingredient-list.tsx\`.\n- Mechanical: \`recipe-page.tsx\`.\n\n${shots(['Recipe', 'recipe', 1440], ['Recipe', 'recipe', 390], ['Cooking view', 'cooking', 1440])}\n\n## Risk\n\nMerge danger: low. Nothing is sent to the server, a revert undoes it.\n\n- [ ] Payments\n- [ ] Deleting data\n\n## Test plan\n\n- [x] Tick three ingredients, reload, they are still ticked\n- [x] Works with the keyboard\n- [ ] On an old Android phone\n`
  }),
  pr(211, 'fix(lists): turning a shared link off really turns it off', {
    by: 'tomas', created: 30, pushed: 7, branch: 'lists/revoke-links', comments: [fine(6.8)],
    body: `## Before merging\n\n**Links that people already sent around stop working once.** The old links have no secret that can be taken back, so there is no way to keep them and still be able to turn them off.\n\n- **What we lose:** about 40 lists have to be shared again.\n- **What stays:** everybody who has an account keeps their access.\n\n## Summary\n\nWhoever once had the link could open the list even after sharing was turned off. Now every link has its own secret, and turning sharing off throws it away.\n\n## Changes\n\n- Where the decision is: \`share-link.ts\`, then \`permissions.ts\`.\n- Mechanical: \`share-dialog.tsx\`.\n\n${shots(['Share dialog', 'share', 1440])}\n\n## Risk\n\nMerge danger: medium. The migration drops a column, so a revert needs the backup.\n\n- [x] Who may see what\n- [x] Database migration\n- [ ] Payments\n\n## Test plan\n\n- [x] Turn sharing off, open the old link in a private window\n- [x] Turn it on again, the new link works and the old one does not\n\n## Release\n\n- [ ] Tell people in the app that they have to share again\n`
  }),
  pr(208, 'refactor(search): one index for recipes and pantry', {
    by: ME, created: 52, pushed: 9, branch: 'search/one-index', behind: 6, mergeStateStatus: 'BLOCKED', comments: [fine(8.8)], commits: ['One index', 'Rank by title first', 'Remove the old pantry search'],
    checks: [['Unit tests', 'FAILURE', { took: 4 }], ['Types and lint', 'FAILURE', { took: 2 }], ['End to end', 'SUCCESS', { took: 9 }], ['Robin', 'SUCCESS', { took: 6 }]],
    body: '## Summary\n\nSearch looked in two places and mixed the results badly: a pantry item could push the recipe with the same name off the page. Now there is one index and one order.\n\n## Changes\n\n- Where the decision is: `rank.ts`, a match in the title beats everything else.\n- `search-index.ts` replaces the two old lists.\n\n## Risk\n\nMerge danger: low. The index is built when the app starts.\n\n## Test plan\n\n- [x] Search for "lentil" with lentils in the pantry\n'
  }),
  pr(215, 'feat(plan): plan meals for two weeks', {
    by: 'june', created: 16, pushed: 3, branch: 'plan/two-weeks', comments: [verdict('issues to fix before merge', '- `src/plan/planner.tsx:7` **[blocking]** Next week starts on the wrong day when the clocks change.\n- `src/plan/shopping.ts:6` **[blocking]** The shopping list still counts only seven days.', 2.6)],
    threads: [
      thread(215, 'src/plan/planner.tsx', 'const next', [say('robin-review', '**[blocking]** Next week starts on the wrong day when the clocks change: a day is not always 24 hours long. `addDays` in `src/dates.ts` already handles that.', 2.6), say('june', 'Right, fixed in the last commit.', 1.4)], { isResolved: true, resolvedBy: { login: 'june' } }),
      thread(215, 'src/plan/shopping.ts', 'slice(0, 7)', [say('robin-review', '**[blocking]** The shopping list still counts only seven days, so nothing from the second week gets bought.', 2.6), say('june', 'On purpose: vegetables for two weeks would spoil. But I am not sure people expect that. What do you think?', 1.3)]),
      thread(215, 'src/plan/planner.tsx', 'Next week', [say('priya', 'Could this say the dates as well? On Sunday evening “next week” is ambiguous.', 2)])
    ],
    body: `## Summary\n\nThe plan shows this week and the next one below it, so that the weekend shopping can cover both.\n\n## Changes\n\n- Where the decision is: \`planner.tsx\`.\n- \`shopping.ts\` stays with seven days for now.\n\n${shots(['Meal plan', 'plan', 1440])}\n\n## Risk\n\nMerge danger: low. Only shows more of what is already saved.\n\n## Test plan\n\n- [x] Move a meal from this week to the next one\n- [ ] Print the plan\n`
  }),
  pr(212, 'refactor(units): all quantities go through one module', {
    created: 26, pushed: 4, branch: 'units/one-module', behind: 1, comments: [fine(3.8)],
    body: 'Merge after #214, it touches the ingredient list as well.\n\n## Summary\n\nThree files knew how to turn "1.2 l" into a number, each a little differently. Now `quantity.ts` does it for all of them. Nothing changes for people.\n\n## Changes\n\n- `quantity.ts` holds what stood in `format.ts` and `shopping-total.ts`, moved and not rewritten.\n- Mechanical: `format.ts`, `shopping-total.ts`.\n\n## Risk\n\nMerge danger: low. Same functions, new place.\n\n## Test plan\n\n- [x] The shopping list of the example week is the same as before\n'
  }),
  pr(206, 'feat(import): read a recipe from a web page', {
    by: 'tomas', created: 70, pushed: 27, branch: 'import/web-page', behind: 11, mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY', comments: [fine(26.7), say('june', 'This would save me so much typing. What is missing?', 25)],
    body: '## Summary\n\nPaste the address of a recipe and Larder fills in the title, the ingredients and the steps. It reads the recipe data most cooking sites already publish.\n\n## Changes\n\n- Where the decision is: `read-page.ts`, only structured data, no guessing from the text.\n\n## Risk\n\nMerge danger: medium. The server fetches addresses that people type in.\n\n- [x] Fetches foreign addresses\n\n## Known gaps\n\nPages without recipe data only give the title.\n'
  }),
  pr(218, 'feat(offline): the shopping list works without a network', {
    by: ME, created: 6, pushed: 0.8, branch: 'offline/list', isDraft: true, mergeStateStatus: 'DRAFT', checks: CHECKS.slice(0, 3),
    body: '## Summary\n\nIn the supermarket there is often no signal. The list is kept on the device and sent when the network is back.\n\n## Not checked\n\nTwo people changing the same list while one of them is offline.\n'
  }),
  pr(216, 'chore(deps): update vite to 8.1.3', { by: 'renovate', created: 11, pushed: 11, branch: 'renovate/vite', commits: ['Update vite to 8.1.3'], comments: [fine(10.8)], body: '## Summary\n\nUpdates `vite` from 8.1.1 to 8.1.3.\n\n## Release notes\n\nTwo fixes for the development server, nothing for builds.\n' })
]
/** Still building when the demo starts, done a minute and a half later. */
const building = (ago) => pr(217, 'fix(units): a cup of flour is not a cup of honey', {
  created: 3, pushed: 0.1 + (Date.now() - START) / 36e5, checked: 0.02 + (Date.now() - START) / 36e5, branch: 'units/cups', ...(ago > 9e4 ? { comments: [fine(0.01)], checks: CHECKS.map(([name, ok]) => [name, ok, { took: 1.5 }]) } : { mergeStateStatus: 'BLOCKED', checks: CHECKS.map(([name], i) => [name, i === 1 ? 'SUCCESS' : null, { took: 0.5 }]) }),
  body: '## Summary\n\nCups became grams with one number for everything, so honey cakes came out dry. The weight now depends on the ingredient.\n\n## Changes\n\n- Where the decision is: `density.ts`.\n\n## Risk\n\nMerge danger: low. Ingredients that are not in the table behave as before.\n\n## Test plan\n\n- [x] 1 cup of flour is 120 g, 1 cup of honey is 340 g\n'
})
const done = (n, title, by, merged) => pr(n, title, { by, created: merged + 20, pushed: merged + 1, merged, branch: 'done/' + n, body: '## Summary\n\nMerged before the demo started.\n', comments: [fine(merged + 0.8)] })
const MERGED = [done(213, 'fix(login): the reset mail arrives only once', 'tomas', 1.2), done(210, 'feat(recipes): sort by how long it takes', 'june', 21), done(209, 'fix(plan): dragging works on a tablet', 'priya', 28), done(207, 'docs: how to run Larder at home', 'june', 49)]

// ---- what happens after a click
const again = new Map(); const asked = new Map(); const BUSY = 15e3
/** Runs a failed check again, or the review bot, for a few seconds. */
function lively (p) {
  const run = again.get(p.number); const bot = asked.get(p.number); if (!run && !bot) return p
  const x = structuredClone(p); const nodes = x.last.nodes[0].commit.statusCheckRollup.contexts.nodes
  const start = (c, from) => { const going = since(from) < BUSY; Object.assign(c, { startedAt: new Date(from).toISOString(), status: going ? 'IN_PROGRESS' : 'COMPLETED', conclusion: going ? null : c.conclusion, completedAt: going ? null : new Date(from + BUSY).toISOString() }) }
  for (const c of nodes) if ((run && c.conclusion === 'FAILURE') || (bot && c.name === 'Robin')) start(c, run && c.conclusion === 'FAILURE' ? run : bot)
  if (bot && since(bot) >= BUSY) { const c = x.comments.nodes.findLast((m) => m.author.login === 'robin-review'); if (c) c.updatedAt = new Date(bot + BUSY).toISOString() }
  return x
}
const PREVIEWS = { 214: 'recipe-after', 211: 'share-after', 215: 'plan-after', 212: 'recipe-before', 216: 'recipe-before' }
const deployed = (state, environment, commitOid, from, to, url) => ({ environment, commitOid, createdAt: from, latestStatus: { state, environmentUrl: url, logUrl: null, createdAt: to } })
const SHIP = 4e4

export const world = {
  repo: REPO, viewer: ME, bots: BOTS, attachments, sources, logs: code.logs, required: ['Unit tests', 'Types and lint'], info: { private: false }, origin: '',
  prs: () => [...OPEN, building(since(START)), ...MERGED].map(lively),
  files: (n) => files[n] ?? [],
  previews: (n) => PREVIEWS[n] ? [deployed('SUCCESS', 'Preview', commit(n), at(4.1), at(4), `${world.origin}/preview/${PREVIEWS[n]}`)] : [],
  deployments: (all) => all.filter((p) => p.state === 'MERGED').sort((a, b) => b.mergedAt.localeCompare(a.mergedAt)).map((p) => { const from = Date.parse(p.mergedAt); const ready = since(from) > SHIP; const iso = (t) => new Date(t).toISOString().slice(0, 19) + 'Z'; return deployed(ready ? 'SUCCESS' : 'IN_PROGRESS', 'Production', p.mergeCommit.oid, iso(from), iso(ready ? from + SHIP : Date.now()), `${world.origin}/preview/recipe-before`) }),
  compare: (p, filesOf, all) => { const of = all().find((x) => p.includes(x.headRefOid)); return { status: 'ahead', behind_by: 0, commits: [{}], files: of ? filesOf(of.number).slice(0, 1) : [] } },
  rerun: (run) => again.set(run, Date.now()), labelled: (n) => asked.set(n, Date.now()),
  updated: (n, lay, p) => { const oid = commit(n, 5); const c = { commit: { ...p.commits.nodes.at(-1).commit, oid, messageHeadline: `Merge branch 'main' into ${p.headRefName}`, committedDate: at(0) } }; lay(n, { headRefOid: oid, headRef: { compare: { aheadBy: 0 } }, commits: { totalCount: p.commits.totalCount + 1, nodes: [...p.commits.nodes, c] } }) },
  revert: (p, body, added, list) => {
    const number = 219 + added.prs.length; const back = list.map((f) => ({ ...f, previous_filename: undefined, status: { added: 'removed', removed: 'added' }[f.status] ?? 'modified', additions: f.deletions, deletions: f.additions, patch: f.patch.split('\n').map((l) => l.replace(/^@@ -(\S+) \+(\S+) @@/, '@@ -$2 +$1 @@').replace(/^[+-]/, (c) => c === '+' ? '-' : '+')).join('\n') }))
    added.prs.push({ ...pr(number, `Revert "${p.title}"`, { by: ME, created: 0, pushed: 0, branch: `revert-${p.number}-${p.headRefName}`, commits: [`Revert "${p.title}"`], body }), changedFiles: back.length, additions: p.deletions, deletions: p.additions, changed: back }); return number
  },
  web: (url, req, res) => { const page = /^\/preview\/([\w-]+)$/.exec(url)?.[1]; if (!Object.hasOwn(screens, page ?? '')) return false; res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(screens[page]); return true }
}
