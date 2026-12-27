import test from 'node:test'
import assert from 'node:assert/strict'
import * as R from '../src/read.mjs'
import { wordsOf } from '../src/words.mjs'
import { readConfig, problems, repoOf, told, ConfigError } from '../src/config.mjs'
import { readdress } from '../src/scan.mjs'
import { readPairs, sourceOf, localUrl, typeOf } from '../src/pictures.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const example = JSON.parse(fs.readFileSync(new URL('../pull-desk.config.example.json', import.meta.url)))
/** Another language than English, so that nothing depends on it. */
const PL = wordsOf({ summary: ['podsumowanie'], risk: ['ryzyk[oa]'], notYet: ['nie (merguj|mergowa|scala)', 'wstrzyma[^.]{0,30}(merge|scalen)'], mergeAfter: ['scali[ćc] (dopiero )?po'], before: ['przed'], after: ['po'] })

test('title parts', () => {
  assert.deepEqual(R.readTitle('fix(orders)!: a coupon ends "x" (ABC-491)', '[A-Z]{2,6}-\\d+'), { kind: 'fix', scope: 'orders', breaking: true, text: 'A coupon ends "x"', issues: ['ABC-491'] })
  assert.equal(R.readTitle('Just words').text, 'Just words'); assert.deepEqual(R.readTitle('Read files as text (UTF-8)').issues, [])
})
test('what comes before the summary is what to read first, the folded plan stays apart', () => {
  const b = R.readBody('## Decisions\n\nA\n\n## Summary\n\nB\n```\n## not a heading\n```\n\n## Known minor\n\nC\n\n<details><summary>Plan</summary>\n\n# ABC-1 - x\n\n## Summary\n\nplan\n</details>')
  assert.deepEqual(b.first.map((s) => s.title), ['Decisions']); assert.deepEqual(b.sections.map((s) => s.key), ['summary', 'known']); assert.match(b.sections[0].md, /## not a heading/); assert.match(b.plan, /plan/); assert.equal(b.sections[1].md, 'C')
  assert.equal(R.readBody('only text').first.length, 0); assert.equal(R.readBody(null).sections.length, 0)
})
test('the link to this page on top of the description is not a note', () => {
  const link = '<!-- pull-desk -->**[Open in pull-desk](https://review.example/7)**\r\n\r\n'
  assert.deepEqual(R.readBody(link + '## Summary\n\nB').first, []); assert.deepEqual(R.readBody(link + 'Merge after #1\n\n## Summary\n\nB').first, [{ title: '', md: 'Merge after #1' }])
})
test('risk with the level, the ticks and a wrapped line', () => {
  const r = R.readRisk(R.readBody('## Risk\n\nMerge danger: medium. Old code\nstays.\n\n- [x] Deleting data\n- [ ] Database migration\n- [x] None of the above'))
  assert.equal(r.level, 'medium'); assert.deepEqual(r.touches, ['Deleting data'])
})
test('screens are paired by name and width', () => {
  const u = (f) => `https://github.com/o/r/blob/pr-assets/ABC-1/${f}.png?raw=true`
  const s = R.readShots([u('before-a-b-375'), u('after-a-b-1440'), u('after-a-b-375'), u('after-solo'), u('after-solo'), 'https://github.com/o/r/blob/main/before-x.png'].join(' '), 'pr-assets')
  assert.deepEqual(s.map((x) => [x.name, x.sizes.map((z) => [z.width, Boolean(z.before), Boolean(z.after)])]), [['A b', [[1440, false, true], [375, true, true]]], ['Solo', [[0, false, true]]]])
})
test('the verdict of the review', () => {
  const v = R.readVerdict('## Verdict: issues to fix before merge\n\n### Blocking\n\n- x **[blocking]**\n\n### Minor\n\n- None reported.\n')
  assert.equal(v.ok, false); assert.match(v.blocking, /x/); assert.equal(v.points.length, 1); assert.equal(v.minor, ''); assert.equal(R.readVerdict('## Verdict: no blocking issues').ok, true); assert.equal(R.readVerdict('hi'), null)
  const none = (x) => R.readVerdict(`## Verdict: no blocking issues\n\n### Blocking\n\n${x}`).blocking
  assert.equal(none('- None.\n\nWhat I traced:\n\n- **Lock first.** `a.ts:1`'), ''); assert.equal(none('None reported: a follow-up run'), ''); assert.match(none('- None of the callers checks it **[blocking]**'), /callers/)
  assert.equal(R.readVerdict('## Verdict: no blocking issues\n\n_Automatic reviews used up (3 of 3); the latest push was not reviewed._').skipped, true)
})
test('settled only when every blocking point has its own resolved thread', () => {
  const v = R.readVerdict('## Verdict: issues to fix\n\n### Blocking\n\n- `a/x.ts:10` **[blocking]** old\n- `a/x.ts:50` **[blocking]** new'); const t = (was, resolved) => ({ blocking: true, path: 'a/x.ts', was, line: null, resolved })
  assert.equal(R.isSettled(v, [t(10, true)]), false); assert.equal(R.isSettled(v, [t(10, true), t(50, false)]), false); assert.equal(R.isSettled(v, [t(10, true), t(50, true)]), true); assert.equal(R.isSettled(v, []), false)
})
const c = (conclusion, startedAt, name = 'review', wf) => ({ __typename: 'CheckRun', name, status: conclusion ? 'COMPLETED' : 'IN_PROGRESS', conclusion, startedAt, checkSuite: { workflowRun: { databaseId: 7, workflow: wf ? { name: wf } : null } } })
test('a skipped or older run never hides a newer real one', () => {
  assert.equal(R.readChecks([c('SKIPPED', '3'), c('FAILURE', '1'), c('SUCCESS', '2')])[0].state, 'ok'); assert.equal(R.readChecks([c('CANCELLED', '3'), c('SUCCESS', '2')])[0].state, 'failed')
})
test('checks: two jobs of one workflow stay two rows, and each says why it stopped', () => {
  const list = R.readChecks([c('FAILURE', '1', 'lint', 'CI'), c('SUCCESS', '2', 'types', 'CI'), c('TIMED_OUT', '1', 'E2E Tests', 'E2E Tests'), c('CANCELLED', '1', 'Build and Test', 'x'), c('SKIPPED', '1', 'Migration', 'M')], { required: ['Migration'], usual: { 'CI / lint': 4 }, reports: { CI: 'https://r/{run}' } })
  assert.deepEqual(list.map((x) => [x.name, x.state, x.why]), [['Build and Test', 'failed', 'cancelled'], ['CI / lint', 'failed', null], ['E2E Tests', 'failed', 'timed out'], ['CI / types', 'ok', null], ['Migration', 'skipped', null]])
  assert.equal(list[1].usual, 4); assert.equal(list[1].report, 'https://r/7'); assert.equal(list[4].required, true)
})

const OPEN = { state: 'OPEN', mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' }; const stand = (o = {}, x = {}) => R.readState({ pr: { ...OPEN, ...o }, checks: [], threads: [], verdict: null, reviewer: { name: 'Claude' }, notYet: R.saysNotYet(x.first ?? []), ...x })
const passed = { ok: true, settled: true, current: true }
test('ready only when nothing is in the way', () => {
  const say = (o, x) => stand(o, x).key
  assert.equal(say(), 'ready'); assert.equal(say({ isDraft: true }), 'draft'); assert.equal(say({ mergeable: 'CONFLICTING' }), 'blocked'); assert.equal(say({ mergeStateStatus: 'BLOCKED' }), 'waiting')
  assert.equal(say({}, { threads: [{ resolved: false, blocking: true }] }), 'blocked'); assert.equal(say({}, { verdict: { ok: false, settled: true, current: true } }), 'ready'); assert.equal(say({}, { verdict: { ok: false, settled: false, current: true } }), 'blocked')
  assert.equal(say({}, { checks: [{ name: 'a', state: 'running' }] }), 'waiting'); assert.equal(say({}, { verdict: passed }), 'ready'); assert.equal(stand({}, { verdict: { ...passed, current: false } }).say, 'Claude has not reviewed the last push')
  const hard = (o, x) => stand(o, x).stop.filter((s) => s.hard).map((s) => s.say)
  assert.deepEqual(hard({ mergeable: 'UNKNOWN' }), ['GitHub is checking for conflicts'])
  // an optional check failed and a required one never ran: the failure alone would leave Merge open
  assert.deepEqual(hard({ mergeStateStatus: 'BLOCKED' }, { checks: [{ name: 'Lint', state: 'failed', required: false }], required: ['Lint', 'E2E Tests'] }), ['E2E Tests has not run yet'])
})
test('what the author wrote counts', () => {
  const first = (md, title = '') => [{ title, md }]
  assert.equal(stand({}, { first: first('One choice.') }).key, 'notes'); assert.deepEqual(stand({}, { first: first('One choice.') }).stop, [])
  for (const md of ['> **Do not merge before X has talked to Y.**', 'Merge only when the page opens.', 'Sam hasn’t confirmed the first']) { const s = stand({}, { first: first(md) }); assert.equal(s.say, 'The author says: not yet', md); assert.equal(s.stop[0].hard, false) }
  assert.equal(stand({}, { first: first('x', 'Four choices, Sam has not confirmed the first') }).key, 'blocked')
  assert.equal(R.readNote(first('> **Do not merge before Priya has talked to Tom.** This changes a rule.')), 'Do not merge before Priya has talked to Tom.')
  assert.equal(R.readNote(first('1. Count `canceled` items too. And more.\n2. x')), 'Count canceled items too.'); assert.equal(R.readNote([]), null); assert.ok(R.readNote(first('word '.repeat(60))).length <= 110)
})
test('a deploy nobody has allowed yet is not broken, unless it is required', () => {
  const c = { __typename: 'StatusContext', context: 'Deploy', state: 'FAILURE', description: 'Authorization required to deploy.' }; const of = (x, o) => R.readChecks([{ ...c, ...x }], o)[0].state
  assert.equal(of(), 'skipped'); assert.equal(of({}, { required: ['Deploy'] }), 'failed'); assert.equal(of({ description: 'Build failed' }), 'failed'); assert.equal(of({ description: null }), 'failed')
})
test('whose turn a thread is, and a marker somebody else typed changes nothing', () => {
  assert.equal(R.turnOf({ resolved: false, last: { bot: true } }), 'agent'); assert.equal(R.turnOf({ resolved: false, mine: true, last: { bot: false, here: false } }), 'you'); assert.equal(R.turnOf({ resolved: false, last: { bot: false, here: true } }), 'agent'); assert.equal(R.turnOf({ resolved: true, last: {} }), null)
  const mine = R.mark('Hello'); assert.equal(R.isMarked(mine), true); assert.equal(R.unmark(mine), 'Hello'); assert.equal(R.isMarked(`> ${mine}\n\nI quote you`), false)
  assert.equal(R.mark(mine), mine); assert.equal(R.isMarked(R.mark('x <!-- pull-desk:asked -->')), true); assert.ok(!R.mark('x <!-- pull-desk:asked -->').includes('asked'))
})
test('whose turn a thread is depends on who looks', () => {
  const t = (first, last, mine = false) => R.turnOf({ resolved: false, first, last, mine }); const other = {}; const author = { author: true }; const me = { me: true }; const here = { me: true, here: true }
  assert.equal(t(other, other), 'agent') // two other people, somebody else's pull request
  assert.equal(t(other, other, true), 'you'); assert.equal(t(me, other), 'you'); assert.equal(t(other, author), 'you')
  assert.equal(t(other, me, true), 'agent'); assert.equal(t(here, me), 'you'); assert.equal(t({ bot: true }, me, true), 'you') // an agent answers with your account
  assert.equal(t(other, here, true), 'agent'); assert.equal(t(me, { bot: true, author: true }), 'agent')
})
test('a missing approval is asked of the person who can give it', () => {
  const pr = { state: 'OPEN', mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED', reviewDecision: 'REVIEW_REQUIRED', baseRefName: 'main' }
  const go = (x = {}, p = pr) => { const state = R.readState({ pr: p, checks: [], threads: [], first: [], asked: { others: [] }, required: [], ...x }); const g = R.readGroup({ state, threads: [], pushed: '2020-01-01T00:00:00Z', ...x }); return [state.say, g.group, g.why] }
  assert.deepEqual(go(), ['Needs an approval', 'you', 'Needs an approval']); assert.equal(go({ mine: true })[1], 'waiting'); assert.equal(go({ push: false })[1], 'waiting'); assert.deepEqual(go({ approvedByMe: true }), ['Needs another approval', 'waiting', 'Needs another approval'])
  assert.equal(go({}, { ...pr, reviewDecision: null })[1], 'stuck'); assert.equal(go({}, { ...pr, mergeStateStatus: 'CLEAN', reviewDecision: null })[1], 'you'); assert.equal(go({ push: false }, { ...pr, mergeStateStatus: 'CLEAN', reviewDecision: null })[1], 'waiting')
})
test('asking for changes holds until the next push, an approval or a dismissal', () => {
  const r = (login, state, k, at, body = '', t = 'User') => ({ author: { login, __typename: t }, state, body, submittedAt: at, commit: { oid: k } }); const asks = R.mark('Fix it', true)
  assert.deepEqual(R.readAsked([r('me', 'COMMENTED', 'new', '1', asks)], 'new', 'me').asked, { at: '1', by: 'me', me: true }); assert.equal(R.readAsked([r('me', 'COMMENTED', 'old', '1', asks)], 'new', 'me').changedSince, true)
  assert.equal(R.readAsked([r('me', 'COMMENTED', 'new', '1', asks), r('me', 'APPROVED', 'new', '2')], 'new', 'me').asked, null); assert.equal(R.readAsked([r('bot', 'COMMENTED', 'new', '1', asks, 'Bot')], 'new', 'me').asked, null)
  assert.equal(R.readAsked([r('me', 'COMMENTED', 'new', '1', `${asks}\n\nquoted`)], 'new', 'me').asked, null); assert.deepEqual(R.readAsked([r('priya', 'CHANGES_REQUESTED', 'old', '1')], 'new', 'me').others, ['priya'])
})
test('the queue: yours, stuck, waiting', () => {
  const now = Date.parse('2026-12-24T20:00:00Z'); const g = (o, x = {}, hours = 9) => R.readGroup({ state: stand(o, x), threads: x.threads ?? [], asked: x.asked, pushed: new Date(now - hours * 36e5).toISOString(), now })
  const fail = { checks: [{ name: 'Build and Test', state: 'failed', required: true }] }
  assert.deepEqual(g(), { group: 'you', why: null }); assert.deepEqual(g({}, fail), { group: 'stuck', why: 'Build and Test failed, last commit 9 hours ago' }); assert.equal(g({}, fail, 1).group, 'waiting'); assert.equal(g({ mergeable: 'CONFLICTING' }, {}, 0.1).group, 'stuck')
  assert.equal(g({ isDraft: true }).group, 'waiting'); assert.equal(g({ mergeable: 'UNKNOWN' }).group, 'you'); assert.equal(g({ state: 'MERGED' }).group, null)
  const t = (turn) => ({ threads: [{ resolved: false, blocking: true, turn }] }); assert.equal(g({}, t('you')).group, 'you'); assert.equal(g({}, t('agent')).group, 'stuck'); assert.equal(g({}, t('agent'), 1).group, 'waiting'); assert.equal(g({}, { threads: [{ ...t('agent').threads[0], said: '2026-12-24T19:55:00Z' }] }).group, 'waiting')
  assert.deepEqual(g({}, { asked: { asked: { at: '2026-12-24T18:00:00Z', by: 'me', me: true } } }), { group: 'waiting', why: 'You asked for changes 2 hours ago' }); assert.equal(g({}, { asked: { changedSince: true } }).why, 'Changed since you asked')
})
test('a log keeps what broke, not what passed', () => {
  const noise = Array.from({ length: 500 }, (_, i) => ` ✓ test ${i} Failed state`); const l = R.readLog([...noise, ' × early mention', 'x'.repeat(3), ...noise, ' Failed Tests 1 ', ' FAIL  a.test.ts > b', 'AssertionError: 1 to be 2', ...noise, '##[error]exit 1'])
  assert.match(l.join('\n'), /FAIL  a\.test\.ts[\s\S]*AssertionError[\s\S]*exit 1/); assert.ok(l.length < 12); assert.ok(!l.join().includes('✓')); assert.equal(R.readLog(['a', 'b']).length, 2)
})
test('a linter\'s finding keeps the file it is in, warnings too', () => {
  const l = R.readLog(['x', 'y', '/app/a.ts', '  1:2  warning  unused  no-x', '  9:2  error  bad  no-y', '', 'z', '/app/clean.ts', 'q', '[warn] src/b.ts', ...Array(80).fill('noise')])
  assert.deepEqual(l.filter((x) => x !== '⋯'), ['/app/a.ts', '  1:2  warning  unused  no-x', '  9:2  error  bad  no-y', '[warn] src/b.ts'])
  const [a, b] = R.readCauses(['/home/r/_work/o/r/apps/web/a.ts', '  12:38  warning  Not needed  rule/x', 'src/b.ts(5,7): error TS2322: Wrong']); assert.deepEqual([a.path, a.line, a.text, a.title], ['apps/web/a.ts', 12, 'Not needed', 'rule/x']); assert.deepEqual([b.kind, b.path, b.line], ['types', 'src/b.ts', 5])
})
test('approvals follow the last word of each person and know which commit they saw', () => {
  const r = (login, state, oid = 'new') => ({ author: { login }, state, commit: { oid } })
  assert.deepEqual(R.approvals([r('a', 'APPROVED', 'old'), r('b', 'APPROVED'), r('a', 'COMMENTED'), r('b', 'CHANGES_REQUESTED'), r('c', 'CHANGES_REQUESTED'), r('c', 'APPROVED')], 'new'), [{ login: 'a', current: false }, { login: 'c', current: true }])
})
const C = { generated: ['schema\\.d\\.ts$'], sensitive: ['^infra/'] }
test('files land in the right pile', () => {
  const g = R.readGuide('- API things\n\n**Where the decisions are:** `a.ts` (x).\n\n**Mechanical:** `b.ts`, the DTOs, `weekly-` and `monthly-view.tsx`')
  assert.deepEqual(['x/a.ts', 'x/b.ts', 'x/c.ts', 'x/a.spec.ts', 'docs/a.md', 'x/schema.d.ts', 'x/data.ts', 'x/q.dto.ts', 'x/weekly-view.tsx', 'x/monthly-view.tsx'].map((f) => R.pile(f, C, g)), ['start', 'mechanical', 'code', 'tests', 'docs', 'generated', 'code', 'mechanical', 'mechanical', 'mechanical']); assert.equal(R.isSensitive('infra/x', C), true)
})
test('files come in the author\'s order, and "Smaller" is not where the decision is', () => {
  const g = R.readGuide('**Where to look:**\n\n- `z.ts` first\n- `api/m.ts`\n\n**Smaller:** `small.ts`\n\n**Why not:** `z.ts`'); const f = (path, add = 1) => ({ path, add, del: 0, pile: R.pile(path, C, g) })
  assert.deepEqual(R.inOrder([f('api/a.ts', 5), f('api/m.ts'), f('b.ts', 90), f('other/m.ts'), f('s/small.ts'), f('z.ts')], g).map((x) => `${x.pile} ${x.path}`), ['start z.ts', 'start api/m.ts', 'code s/small.ts', 'code b.ts', 'code api/a.ts', 'code other/m.ts'])
})
test('not yet, however it is written, and in any language that was added', () => {
  const said = (md, words) => R.saysNotYet([{ title: 'Before merging', md }], words)
  for (const md of ['Do **not** merge', "**Don't** merge yet", 'Hold the merge', 'Hold this merge until Monday', 'Not ready to merge', '_Do not_ merge']) assert.equal(said(md), true, md)
  for (const md of ['Nothing to hold back, merge it', 'The merge of main is done']) assert.equal(said(md), false, md)
  for (const md of ['Nie mergować przed rozmową', 'Nie scalać', '**Nie** merguj', 'Wstrzymaj merge', 'Wstrzymać się ze scaleniem']) { assert.equal(said(md), false, md); assert.equal(said(md, PL), true, md) }
  assert.equal(said('Do not merge', PL), true); assert.equal(said('Gotowe do scalenia', PL), false)
})
test('not yet counts in the title and at the start of a line, not in the middle of a sentence', () => {
  for (const [title, lead] of [['WIP: a thing', ''], ['[Do not merge] a thing', ''], ['A thing', 'It works.\n\n**Do not merge** before Friday']]) assert.equal(R.opensNotYet(title, lead), true, title)
  assert.equal(R.opensNotYet('A thing', 'With this we do not merge the two lists.'), false); assert.equal(R.opensNotYet('Wipe the cache', ''), false)
})
test('which pull requests have to go first', () => {
  const of = (md, words) => R.readAfter([{ title: 'Before merging', md }], words)
  assert.deepEqual(of('**Merge after #1008**'), [1008]); assert.deepEqual(of('Merge this only after #12, #13 and #14. See #99.'), [12, 13, 14]); assert.deepEqual(of('Merge after PR #7'), [7]); assert.deepEqual(of('Depends on #7'), [7])
  assert.deepEqual(of('Rebased after #5, merge it'), []); assert.deepEqual(of('Merge after the demo'), []); assert.deepEqual(of('Scalić dopiero po #12 i #13'), []); assert.deepEqual(of('Scalić dopiero po #12 i #13', PL), [12, 13])
})
test('descriptions as people and agents write them', () => {
  const keys = (md, words) => { const b = R.readBody(md, words); return [b.first.map((s) => s.title || s.md), b.sections.map((s) => s.key)] }
  assert.deepEqual(keys('## Summary\n\nx\n\n## Test plan\n\n- [ ] y'), [[], ['summary', 'qa']]); assert.deepEqual(keys('Fixes #12\n\n## Summary\n\nx'), [[], ['other', 'summary']])
  assert.deepEqual(keys('This does x.\n\n## Testing\n\ny'), [[], ['summary', 'qa']]); assert.deepEqual(keys('### What?\n\nx\n\n### Why?\n\ny\n\n### How?\n\nz'), [[], ['summary', 'summary', 'changes']])
  assert.deepEqual(keys('## 🚀 Description:\n\nx\n\n## Type of change\n\n- [x] fix'), [[], ['summary', 'other']]); assert.deepEqual(keys('## One choice\n\nx\n\n## Summary\n\ny'), [['One choice'], ['summary']])
  assert.deepEqual(keys('## Podsumowanie\n\nx\n\n## Ryzyko\n\ny', PL), [[], ['summary', 'risk']])
})
test('what breaks for others is read before merging, wherever it stands, unless it says there is nothing', () => {
  const keys = (md) => { const b = R.readBody(md); return [b.first.map((s) => s.title), b.sections.map((s) => s.key)] }
  assert.deepEqual(keys('## ⚠️ Breaking changes\n\nNode 16 is no longer supported.'), [['⚠️ Breaking changes'], []]); assert.equal(R.readNote(R.readBody('## Breaking changes\n\nNode 16 is gone. Update first.').first), 'Node 16 is gone.')
  assert.deepEqual(keys('## Summary\n\nx\n\n## Risk\n\ny\n\n### a\n\n## BREAKING CHANGE\n\nThe port is new.'), [['BREAKING CHANGE'], ['summary', 'risk']]); assert.deepEqual(keys('## Summary\n\nx\n\n## Does this PR introduce a breaking change?\n\n- [x] Yes\n- [ ] No')[0].length, 1)
  for (const none of ['None', 'No.', 'N/A', '_None_', 'No breaking changes in this one.', 'No, only new options.', '- [ ] Yes\n- [x] No', '- [ ] Yes\n- [ ] No']) assert.deepEqual(keys(`## Summary\n\nx\n\n## Breaking changes\n\n${none}`), [[], ['summary', 'other']], none)
  for (const some of ['No longer takes a string.', 'None of the old names work.', 'Nobody can use v1 now.']) assert.equal(keys(`## Breaking changes\n\n${some}`)[0].length, 1, some)
})
test('a heading nobody knows is told apart from one that can wait', () => {
  const b = R.readBody('## The new cache\n\nIt is faster.\n\n## Checklist\n\n- [x] tests'); assert.deepEqual(b.sections.map((s) => [s.title, s.key, s.unknown]), [['The new cache', 'other', true], ['Checklist', 'other', undefined]])
})
test('an alt text, a title or an address with brackets is still a picture', () => {
  const see = (md) => { const got = []; readdress(md, (u) => { got.push(u); return '/x' }); return got }
  assert.deepEqual(see('![a](https://a.example/1.png "Before (old)") <img alt="<10 rows" width="4" src="https://a.example/2.png?a=1&amp;b=2">'), ['https://a.example/1.png', 'https://a.example/2.png?a=1&b=2']); assert.equal(R.plain('a ![x](u (b)) [c](d) <b>e</b>'), 'a c e')
})

const at = (i) => `https://github.com/user-attachments/assets/00000000-0000-0000-0000-00000000000${i}`; const pic = (i, alt = 'image') => `![${alt}](${at(i)})`
const pairs = (md, words) => readPairs(md, words).map((s) => [s.name, ...s.sizes.map((z) => [z.width, z.before?.at(-1) ?? null, z.after?.at(-1) ?? null])])
test('before and after are found however the author puts them', () => {
  const one = [['Screen 1', [0, '1', '2']]]
  for (const [how, md] of Object.entries({
    table: `## Screenshots\n\n| Before | After |\n|---|---|\n| ${pic(1)} | ${pic(2)} |`, 'old and new': `| Old | New |\n|---|---|\n| ${pic(1)} | ${pic(2)} |`, 'no outer bars': `Before | After\n--- | ---\n${pic(1)} | ${pic(2)}`,
    html: `<table><tr><th>Before</th><th>After</th></tr><tr><td><img src="${at(1)}"></td><td>\n<img width="300" src="${at(2)}">\n</td></tr></table>`, headings: `### Before\n${pic(1)}\n### After\n${pic(2)}`,
    labels: `Before:\n${pic(1)}\n\nAfter:\n${pic(2)}`, 'in the line': `Before: ${pic(1)}\nAfter: ${pic(2)}`, 'side by side': `**Before / After**\n${pic(1)} ${pic(2)}`, 'alt text': `${pic(1, 'before')} ${pic(2, 'after')}`
  })) assert.deepEqual(pairs(md), one, how)
  assert.deepEqual(pairs(`| Screen | Before | After |\n|---|---|---|\n| Login | ${pic(1)} | ${pic(2)} |\n| Cart | – | ${pic(3)} |`), [['Login', [0, '1', '2']], ['Cart', [0, null, '3']]])
  assert.deepEqual(pairs(`| | Desktop | Phone |\n|---|---|---|\n| Before | ${pic(1)} | ${pic(2)} |\n| After | ${pic(3)} | ${pic(4)} |`), [['Desktop', [0, '1', '3']], ['Phone', [0, '2', '4']]])
  assert.deepEqual(pairs(`${pic(1, 'Before: login 1440')} ${pic(2, 'After: login 1440')} ${pic(3, 'login-before-375')} ${pic(4, 'login-after-375')}`), [['Login', [1440, '1', '2'], [375, '3', '4']]])
  assert.deepEqual(pairs(`### Login\n**Before**\n${pic(1)}\n**After**\n${pic(2)}\n### Cart\n**Before**\n${pic(3)}\n**After**\n${pic(4)}`), [['Login', [0, '1', '2']], ['Cart', [0, '3', '4']]])
  assert.deepEqual(pairs(`Przed:\n${pic(1)}\nPo:\n${pic(2)}`, PL), one)
})
test('what is no pair is not called one', () => {
  for (const md of [`${pic(1)} ${pic(2)}`, pic(1, 'The page after login'), `The list after this change:\n${pic(1)}`, '```\n| Before | After |\n```', null]) assert.deepEqual(pairs(md), [], md)
  assert.deepEqual(pairs('| Before | After |\n|---|---|\n| ![x](https://evil.example/a.png) | ![x](http://169.254.169.254/b.png) |'), [])
})
test('only GitHub\'s own hosts are ever asked for a picture', () => {
  for (const u of ['https://evil.example/a.png', 'http://github.com/user-attachments/assets/00000000-0000-0000-0000-000000000001', 'https://github.com.evil.example/a/b/raw/main/x.png', 'https://github.com@evil.example/a/b/raw/main/x.png', 'https://github.com:444/a/b/raw/main/x.png', 'https://github.com/settings/tokens', 'https://github.com/a/b/raw/main/x.svg', 'https://github.com/a/b/raw/main/.env', 'file:///etc/passwd', '//x', '']) { assert.equal(sourceOf(u), null, u); assert.equal(localUrl(u), null, u) }
  assert.equal(localUrl(at(1)), '/attach/00000000-0000-0000-0000-000000000001'); assert.match(localUrl('https://user-images.githubusercontent.com/1/a.png'), /^\/pic\?u=https%3A/)
  const { kind, repo, rest } = sourceOf('https://github.com/a/b/blob/feature/x/after%20it.png?raw=true'); assert.deepEqual([kind, repo, rest], ['file', 'a/b', 'feature/x/after it.png'])
  assert.equal(typeOf(Buffer.from('<svg onload=x>')), null); assert.equal(typeOf(Buffer.from('<!doctype html>')), null); assert.equal(typeOf(Buffer.from('\x89PNG\r\n\x1a\n....', 'latin1')), 'image/png')
})

test('the config: every key optional, and a mistake is explained', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pull-desk-')); const file = path.join(dir, 'c.json')
  const read = (o, env = {}) => { fs.writeFileSync(file, typeof o === 'string' ? o : JSON.stringify(o)); return readConfig({ PULL_DESK_CONFIG: file, ...env }) }; const says = (o, re, env) => assert.throws(() => read(o, env), (e) => e instanceof ConfigError && re.test(e.message), String(re))
  try {
    const c = read({ repo: 'a/b' }); assert.deepEqual([c.repo, c.branch, c.issueUrl, c.issuePattern, c.reviewer, c.assetsBranch, c.accounts, c.timeZone, c.mergeMethod], ['a/b', null, null, null, null, null, [], undefined, null])
    assert.equal(read({ repo: 'a/b' }, { PULL_DESK_REPO: 'https://github.com/c/d/pull/7' }).repo, 'c/d'); assert.equal(read(example).reviewer.label, 'claude-review'); assert.deepEqual(problems(example), [])
    says({ reviwer: { name: 'x' } }, /"reviwer" is not a setting\. Did you mean "reviewer"\?/); says({ live: { uri: 'x' } }, /"live\.uri" is not a setting\. Did you mean "live\.url"/); says({ zzzzzzzzzz: 1 }, /There are: repo, branch/)
    says({ accounts: {} }, /"accounts" has to be a list/); says({ issueUrl: 'https://x/ABC' }, /with \{id\}/); says({ mergeMethod: 'fast' }, /one of: squash, merge, rebase/); says({ sensitive: ['('] }, /"sensitive\[0\]" is not a regular expression/); says({ reviewer: {} }, /"reviewer\.name" is missing/)
    for (const x of ['a/..', 'a/.']) says({ repo: x }, /"repo" does not look right/); for (const x of ['..', '../x', 'a/../b', 'a/./b', './a']) says({ repo: 'a/b', screenshots: { branch: x } }, /"screenshots\.branch" does not look right/); assert.deepEqual(problems({ repo: 'a/.github', screenshots: { branch: 'pr..assets/v1.0' } }), [])
    says('{', /not valid JSON/); says([], /has to be an object/); says({ repo: 'a/b', timeZone: 'Mars' }, /not a time zone/); says({}, /not a repository/, { PULL_DESK_REPO: 'shop' }); assert.throws(() => readConfig({ PULL_DESK_CONFIG: file + 'x' }), /there is no such file/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
test('a repository is recognised in every way it is written', () => {
  for (const x of ['acme/shop', 'github.com/acme/shop', 'https://github.com/acme/shop', 'https://github.com/acme/shop.git', 'https://github.com/acme/shop/pull/12', 'git@github.com:acme/shop.git', 'ssh://git@github.com/acme/shop.git', 'git@github.com-work:acme/shop.git', 'https://me:secret@github.com/acme/shop']) assert.equal(repoOf(x), 'acme/shop', x)
  for (const x of ['shop', '', null, 'https://gitlab.com/acme/shop', 'git@gitlab.com:acme/shop.git', '../shop']) assert.equal(repoOf(x), null, String(x))
})
test('files: the defaults know the usual ones, and "!" takes files out', () => {
  const c = readConfig({ PULL_DESK_REPO: 'a/b', PULL_DESK_CONFIG: '' }); const none = R.readGuide('')
  for (const [f, pile] of [['pnpm-lock.yaml', 'generated'], ['a/__snapshots__/x.snap', 'generated'], ['api/user.pb.go', 'generated'], ['pkg/cart_test.go', 'tests'], ['tests/test_cart.py', 'tests'], ['src/CartTest.java', 'tests'], ['src/cart.ts', 'code'], ['README.md', 'docs'], ['src/latest.ts', 'code']]) assert.equal(R.pile(f, c, none), pile, f)
  for (const f of ['.github/workflows/ci.yml', 'db/migrations/1.sql', 'src/auth/login.ts', 'src/auth.ts', '.env.example']) assert.equal(R.isSensitive(f, c), true, f); for (const f of ['src/author.ts', 'src/cart.ts', 'docs/environment.md']) assert.equal(R.isSensitive(f, c), false, f)
  assert.equal(R.isSensitive('src/auth/x.test.ts', { sensitive: [...c.sensitive, '!\\.test\\.ts$'] }), false)
})
test('settings that hide something say so', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pull-desk-')); const file = path.join(dir, 'c.json'); const read = (o) => { fs.writeFileSync(file, JSON.stringify(o)); return readConfig({ PULL_DESK_CONFIG: file }) }
  try {
    const c = read({ repo: 'a/b', generated: ['^src/api/'], sensitive: ['^cart/', '!^\\.github/'], quietBots: ['x\u001b[2J'] }); assert.deepEqual(['src/api/a.ts', '.github/workflows/x.yml', 'cart/a.ts', 'pnpm-lock.yaml', 'src/auth/x.ts'].map((f) => R.setAside(f, c)), ['folded', 'unmarked', null, null, null])
    const lines = told({ ...c, instead: 'a/c' }).join('\n'); assert.match(lines, /^Settings from .*c\.json\n.*name a\/b, but this folder comes from a\/c\.\n.*Folded as generated: "\^src\/api\/"\n.*Never marked as sensitive: .*github.*\n.*Comments folded from: "x\\u001b/); assert.ok(!lines.includes('\u001b'), 'nothing that moves the cursor')
    assert.equal(told({ ...read({ repo: 'a/b' }), instead: null }).length, 1); assert.deepEqual(told({ file: null }), [])
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
