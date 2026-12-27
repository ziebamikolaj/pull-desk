// The queue, Overview and Try it in a hidden browser. States the stand-in does not have are laid over its answers.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { fake, HEAD } from './fake.mjs'
import { start } from './start.mjs'
import { launch, settle } from './browser.mjs'
let browser, gh, s
before(async () => { [browser, gh] = await Promise.all([launch(), fake()]); s = await start(gh) }); after(() => { browser.close(); s.stop(); gh.close() })
const OLD = 'b'.repeat(40); const ago = (min) => new Date(Date.now() - min * 60000).toISOString()
/** A repo with everything the page knows about. `bare` is one that only GitHub knows. */
const ME = { branch: 'main', issueUrl: 'https://tracker.example.com/browse/{id}', live: { name: 'Staging', url: 'https://staging.example.com' }, deploys: true, afterMerge: 'Merging to main deploys to staging.', accounts: [], reviewer: { name: 'Claude', login: 'github-actions', check: 'Claude review', ask: true }, mergeMethod: 'squash', demo: false }
const bare = { branch: 'trunk', issueUrl: null, live: null, deploys: false, afterMerge: null, accounts: [], reviewer: null }
/** `lay.me`, `lay.pr`, `lay.list` and `lay.deploy` change what the server answered; a test may change them while the page is open. */
async function open (t, path, lay = {}, o = {}) {
  gh.state.head = HEAD; gh.state.merged = false; gh.writes.length = 0
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...o }); const p = await c.newPage(); p.setDefaultTimeout(6000); const errors = []; const sent = []
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/40[49]/.test(m.text())) errors.push(m.text()) }); t.after(async () => { await settle(c); await c.close() })
  const over = (change) => async (route) => { const r = await route.fetch(); return route.fulfill({ response: r, json: change(await r.json()) }) }
  await p.route('**/api/me', over((j) => ({ ...j, ...ME, ...lay.me })))
  await p.route(/\/api\/prs(\?.*)?$/, over((j) => lay.list ? lay.list(j) : j)); await p.route(/\/api\/pr\/1(\?.*)?$/, over((j) => ({ ...j, stale: false, ...(typeof lay.pr === 'function' ? lay.pr(j) : lay.pr) })))
  await p.route(/\/pr\/1\/deploy/, (r) => lay.deploy ? r.fulfill({ json: lay.deploy }) : r.fulfill({ status: 404, json: { error: 'none' } }))
  await p.route('**/api/pr/1/revert', (r) => { sent.push(r.request().postDataJSON()); r.fulfill({ json: { n: 2 } }) })
  await p.goto(s.base + path); await p.waitForSelector('#page:not(:has(> .wait))')
  return { p, sent, text: (q) => p.textContent(q).then((x) => x.replace(/\s+/g, ' ').trim()), ok: async () => { assert.deepEqual(errors, []); assert.equal(await p.evaluate(() => window.hacked), undefined); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'scrolls sideways') } }
}
const tick = (p) => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
const card = (base, n, o = {}) => ({ ...base, n, title: { ...base.title, text: 'Change ' + n }, state: { key: 'ready', say: 'Ready to merge', stop: [] }, group: 'you', why: null, note: null, open: 0, created: ago(600 - n), risk: { level: '', touches: [] }, screens: 0, shot: null, head: OLD, ...o })
const queue = (j) => ({ ...j, open: [card(j.open[0], 10, { note: 'Do not merge before Priya has talked to Tom.' }), card(j.open[0], 11, { risk: { level: 'high', touches: ['Payments and subscriptions (only one place)'] } }), card(j.open[0], 12),
  card(j.open[0], 13, { group: 'stuck', state: { key: 'blocked', say: 'Build and Test failed', stop: [] }, why: 'Build and Test failed, last commit 9 hours ago' }), card(j.open[0], 14, { group: 'waiting', state: { key: 'draft', say: 'Still a draft', stop: [] }, title: { text: 'A very long title '.repeat(20), issues: [], kind: 'fix' } }), card(j.open[0], 354743, { group: 'waiting', state: { key: 'draft', say: 'Still a draft', stop: [] } })],
done: [{ n: 5, title: { text: 'Merged one' }, by: { login: 'author' }, merged: ago(30) }] })

test('queue: three groups, the author’s sentence, unopened rows stand out, the count in the tab', async (t) => {
  const { p, text, ok } = await open(t, '/', { list: queue }); assert.deepEqual(await p.$$eval('.groups h2', (h) => h.map((x) => x.textContent)), ['Ready for you3', 'Stuck1', 'Waiting2']); assert.match(await p.title(), /^\(3\) [\w-]+\/[\w-]+ · pull-desk$/)
  assert.equal(await text('[data-pr="10"] .says'), 'Do not merge before Priya has talked to Tom.'); assert.match(await text('[data-pr="11"] .why'), /^High risk ?Payments and subscriptions$/); assert.equal(await text('[data-pr="13"] .why'), 'Build and Test failed, last commit 9 hours ago')
  assert.ok((await p.locator('[data-pr="14"]').boundingBox()).height < 60); assert.ok(await p.$eval('[data-pr="354743"] .n', (e) => e.offsetHeight < 30 && e.scrollWidth <= e.offsetWidth), 'a long number stays on one line'); assert.equal(await p.locator('h1').count(), 1)
  await p.evaluate((h) => { localStorage.setItem('pd:seen:10', JSON.stringify({ sha: h, prev: null })); localStorage.setItem('pd:seen:11', JSON.stringify({ sha: 'x', prev: null })) }, OLD); await p.reload(); await p.waitForSelector('.queue')
  const weight = (n) => p.evaluate((n) => getComputedStyle(document.querySelector(`[data-pr="${n}"] .t`)).fontWeight, n); assert.deepEqual([await weight(10), await weight(11), await weight(12)], ['400', '600', '600']); assert.match(await text('[data-pr="11"] .why'), /New commits since your visit/); await ok()
})
test('queue: j, k and Enter; a refresh keeps the focus, the place and "Merged lately"', async (t) => {
  let more = false; const lay = { list: (j) => { const l = queue(j); return more ? { ...l, open: [card(j.open[0], 9), ...l.open] } : l } }; const { p, ok } = await open(t, '/', lay, { viewport: { width: 1000, height: 420 } }); const on = () => p.evaluate(() => document.activeElement.dataset.pr)
  await p.keyboard.press('j'); assert.equal(await on(), '10'); for (const k of 'jjjk') await p.keyboard.press(k); assert.equal(await on(), '12'); await p.click('.done summary'); await p.focus('[data-pr="12"]')
  const top = () => p.$eval('[data-pr="12"]', (e) => Math.round(e.getBoundingClientRect().top)); await p.evaluate(() => scrollTo(0, 200)); const y = await top(); more = true; await new Promise((resolve) => setTimeout(resolve, 300)); await tick(p); await p.waitForSelector('[data-pr="9"]')
  assert.equal(await on(), '12'); assert.ok(Math.abs(await top() - y) <= 1, 'the row moved'); assert.ok(await p.$eval('.done', (d) => d.open)); await p.keyboard.press('Enter'); await p.waitForURL('**/12'); await ok()
})
test('queue: nothing ready, and nothing at all', async (t) => {
  const { p, text } = await open(t, '/', { list: (j) => ({ ...j, open: queue(j).open.slice(3) }) }); assert.match(await text('.groups'), /^Ready for you ?Nothing needs you right now/); assert.match(await p.title(), /^[\w-]+\/[\w-]+ · pull-desk$/)
  const none = await open(t, '/', { list: (j) => ({ ...j, open: [], done: [] }) }); assert.match(await none.text('#page'), /Nothing to review/); await none.ok()
})
const stop = (...s) => ({ stop: s.map(([key, say, hard]) => ({ key, say, hard })) })
test('Overview: the heading and its rows never say more than the data', async (t) => {
  const passed = { name: 'Build and Test', state: 'ok', required: true }; const blocking = (o) => ({ id: 'B', path: 'src/sum.ts', line: 30, blocking: true, resolved: false, comments: [], hunk: '', ...o }); const bad = { text: 'Issues to fix before merge', ok: false, blocking: '- One point', asked: 1, settled: false, current: true, md: '' }
  const cases = [
    [{ state: { key: 'ready', say: 'Ready to merge', stop: [] }, checks: [passed], approved: [] }, 'Ready to merge', [/Build and Test passed/, /Claude found nothing blocking/, /No approval yet/]],
    [{ state: { key: 'notes', say: 'Read the notes first', stop: [] }, approved: [{ login: 'tom', current: false }] }, 'Read the notes first', [/tom approved it before the last push/], /No approval|Approved by/],
    [{ state: { key: 'blocked', say: 'The author says: not yet', ...stop(['author', 'The author says: not yet']) }, left: ['Priya has talked to Tom'] }, 'The author says: not yet', [/Left open by the author: Priya has talked to Tom/], /The author says/],
    [{ state: { key: 'blocked', say: '1 blocking comment is open', ...stop(['blocking', '1 blocking comment is open']) }, verdict: bad, threads: [blocking()] }, 'Fix before merging', [/Claude asked for 1 fix\. Still open/], /blocking comment|nothing blocking/],
    [{ verdict: { ...bad, settled: true, current: false }, threads: [blocking({ resolved: true, resolvedBy: 'priya' })] }, 'Ready to merge', [/Claude asked for 1 fix\. priya closed it\. It has not seen the last push/], /resolved|Still open/],
    [{ verdict: { text: 'No blocking issues', ok: true, blocking: '', asked: 0, settled: false, current: false, md: '' }, approved: [{ login: 'tom', current: true }] }, 'Ready to merge', [/nothing blocking, but has not seen the last push/, /Approved by tom/], /No approval/],
    [{ verdict: null, checks: [], behind: 4 }, 'Ready to merge', [/No checks have run/, /Claude has not reviewed it/, /4 commits behind main/]],
    [{ state: { key: 'blocked', say: 'Build and Test failed', ...stop(['failed', 'Build and Test failed', true], ['conflict', 'Conflicts with main', true]) } }, 'Fix before merging', [/Build and Test failed\. See what broke/, /Conflicts with main/]],
    [{ state: { key: 'waiting', say: 'E2E Tests is running', ...stop(['running', 'E2E Tests is running', true]) } }, 'Waiting for checks', [/E2E Tests is running/]],
    [{ state: { key: 'draft', say: 'Still a draft', ...stop(['draft', 'Still a draft', true]) } }, 'Draft', [], /Still a draft/],
    [{ state: { key: 'closed', say: 'Closed without merging', stop: [] } }, 'Closed without merging', [], /No approval|behind/]
  ]
  const lay = {}; const { p, text, ok } = await open(t, '/1', lay)
  for (const [pr, title, has, not] of cases) {
    lay.pr = { state: { key: 'ready', say: 'Ready to merge', stop: [] }, checks: [], threads: [], ...pr }; await p.goto(s.base + '/1'); await p.waitForSelector('.way h2')
    assert.equal(await text('.way h2'), title); const w = await text('.ways'); for (const re of has) assert.match(w, re); if (not) assert.doesNotMatch(w, not, title)
    assert.equal(await p.locator('.ask').count(), title === 'Fix before merging' && pr.verdict ? 1 : 0)
  }
  await ok()
})
const long = { first: [{ title: '', md: '**Read first: three choices**\n\n1. One\n2. Two\n\n' + 'A long note. '.repeat(400) + '\n\n[last](https://example.com)' }], sections: [{ key: 'summary', title: 'Summary', md: 'It was broken.\n\nNow it works.\n\n' + 'Details nobody needs at first. '.repeat(20) }, { key: 'release', title: 'Release', md: '- [x] Docs\n\nMerge order: this one first.\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)' }] }
test('Overview: first what it does, then screens, then the notes, cut but never lost', async (t) => {
  const { p, text, ok } = await open(t, '/1', { pr: long }); const y = (q) => p.$eval(q, (e) => e.getBoundingClientRect().top); const at = await Promise.all(['h1', '.sum', '.shots', '.first', '.rest'].map(y)); assert.deepEqual(at, [...at].sort((a, b) => a - b))
  assert.match(await text('.sum > .md'), /^It was broken\. Now it works\.$/); assert.equal(await p.$eval('.sum details', (d) => d.open), false); assert.ok(await p.$$eval('.rest details', (d) => d.find((x) => /Release/.test(x.textContent)).open)); assert.doesNotMatch(await text('.rest'), /Generated with/)
  assert.ok((await p.locator('.first .cut').boundingBox()).height <= 321); await p.click('.first >> text=Show all'); assert.ok((await p.locator('.first .cut').boundingBox()).height > 600); assert.equal(await p.locator('.first .all').isVisible(), false)
  await p.evaluate(() => scrollTo(0, 300)); await new Promise((resolve) => setTimeout(resolve, 300)); await tick(p); await new Promise((resolve) => setTimeout(resolve, 400)); assert.ok((await p.locator('.first .cut').boundingBox()).height > 600, 'a refresh folded the notes'); await ok()
})
test('Overview: no description, and a phone gets the state right under the title', async (t) => {
  const a = await open(t, '/1', { pr: { first: [], sections: [], plan: '', risk: { level: '', md: '', touches: [] } } }); assert.equal(await a.text('.sum'), 'The author wrote no description. Start with Code.'); assert.equal(await a.p.locator('text=Risk, by the author').count(), 0); await a.ok()
  const { p, ok } = await open(t, '/1', { pr: { ...long, title: { text: 'Averylongword'.repeat(12), kind: 'fix', issues: [] } } }, { viewport: { width: 390, height: 844 }, hasTouch: true }); const y = (q) => p.$eval(q, (e) => e.getBoundingClientRect().top); const at = await Promise.all(['h1', '.way', '.sum', '.shots', '.first', '.rest', 'aside'].map(y)); assert.deepEqual(at, [...at].sort((x, z) => x - z)); await ok()
})
test('after the merge: the deploy, the folded notes, and the way back', async (t) => {
  const lay = { pr: { state: { key: 'merged', say: 'Merged', stop: [] }, merged: ago(9), mergedBy: 'author', left: ['Run the script on production'], risk: { level: 'low', md: 'Merge danger: low. A revert undoes it completely.', touches: [] } } }; const see = async (deploy) => { lay.deploy = deploy; const o = await open(t, '/1', lay); if (deploy) await o.p.waitForSelector('.ship .ways'); return o }
  const run = await see({ state: 'running', from: ago(3), usual: 25, name: 'staging' }); assert.match(await run.text('.way'), /^Merged by author, 9 minutes ago ?Deploying to staging, about 25 minutes\. Started 3 minutes ago/); assert.match(await run.text('.ways:not(.ship *)'), /Left open by the author: Run the script on production/); assert.equal(await run.p.locator('.first').count(), 0); assert.equal(await run.p.$eval('.past details', (d) => d.open), false)
  const done = await see({ state: 'done', to: ago(2), name: 'staging', site: 'https://staging.example.com' }); assert.match(await done.text('.ship'), /^Deployed to staging 2 minutes ago ?Open staging/)
  const { p, sent, text, ok } = await see({ state: 'failed', job: 501, url: 'https://github.com/x', name: 'staging' }); assert.match(await text('.ship'), /The deploy to staging failed/); await p.click('text=See what broke'); await p.waitForSelector('dialog .log'); assert.match(await text('dialog .log'), /FAIL sum\.spec\.ts/); await p.click('dialog >> text=Close')
  await p.click('text=Undo this merge'); assert.match(await text('dialog'), /Undo “The sum counts every item”\?.*Nothing changes until you merge it\..*A revert undoes it completely/); assert.equal(sent.length, 0); await p.click('dialog >> text=Cancel'); assert.equal(sent.length, 0)
  await p.click('text=Undo this merge'); await p.click('dialog >> text=Open the pull request'); await p.waitForURL('**/2'); assert.equal(sent.length, 1); await ok()
})
test('Try it: the author’s own order, what was not checked, an old preview', async (t) => {
  const md = 'As a customer:\n\n- [x] Main flow\n\n**Not checked:** Safari\n\n- [ ] On a phone\n- [ ] Not in Firefox'; const pr = { sections: [{ key: 'qa', title: 'Manual QA', md }], qa: [{ done: true, text: 'Main flow' }, { done: false, text: 'On a phone' }, { done: false, text: 'Not in Firefox' }], preview: { state: 'ready', url: 'https://pr1.example.com', at: ago(60), old: true, others: [] } }
  const { p, text, ok } = await open(t, '/1/try', { pr }); assert.match(await text('.qa'), /^Checked by hand1 point, 2 not checked ?As a customer: Main flow Not checked: Safari Not checked: On a phone Not in Firefox$/); assert.match(await text('.head'), /Built 1 hour ago, before the last push/); assert.match(await p.getAttribute('.head .btn.main', 'href'), /pr1\.example/)
  const gone = await open(t, '/1/try', { pr: { ...pr, sections: [], qa: [], state: { key: 'merged', say: 'Merged', stop: [] }, merged: ago(9) } }); assert.match(await gone.text('.over'), /no preview of it any more/); assert.equal(await gone.p.locator('.head .btn.main, .qa').count(), 0); await ok(); await gone.ok()
})

test('a pull request that goes into another branch says so, on Overview and in the merge dialog', async (t) => {
  const lay = { pr: { base: 'fix/shop-500' } }; const { p, text, ok } = await open(t, '/1', lay); assert.match(await text('.way'), /Goes into fix\/shop-500, not main/)
  await p.click('.bar [data-act=merge]'); assert.match(await text('dialog'), /Goes into fix\/shop-500, not main/); assert.doesNotMatch(await text('dialog'), /Merging to main/)
  await p.click('dialog >> text=Cancel'); lay.pr = { base: 'main' }; await p.reload(); await p.waitForSelector('.way'); await p.click('.bar [data-act=merge]'); assert.match(await text('dialog'), /Merging to main/); assert.doesNotMatch(await text('dialog'), /not main/)
  // moved to another branch under an open dialog: it is read again
  lay.pr = { base: 'release' }; await tick(p); await p.waitForSelector('dialog >> text=This changed while you were deciding'); assert.match(await text('dialog'), /Goes into release, not main/); await ok()
})
test('form fields in the PR text stay out: the changelog line is the one in the dialog', async (t) => {
  const evil = '<textarea>other title</textarea><select required><option></option></select><dialog open>x</dialog><input required><input type="text" value="y" autofocus>\n\n- [x] still a box'
  const { p, ok } = await open(t, '/1', { pr: { first: [{ title: 'Before merging', md: evil }], sections: [{ key: 'summary', title: 'Summary', md: 'Sum.\n\n' + evil }] } })
  assert.equal(await p.locator('#page textarea, #page select, #page dialog, #page input:not([type=checkbox])').count(), 0); assert.ok(await p.locator('#page input[type=checkbox]').count())
  await p.click('.bar [data-act=merge]'); await p.fill('#mt', 'my own line'); await p.click('dialog .btn.main'); await p.waitForSelector('.pill.merged')
  assert.match(JSON.stringify(gh.writes.find((w) => w.path?.endsWith('/merge'))), /my own line/); await ok()
})
test('a screen with one picture is “only before” or “only after”, and the author’s words about it stay', async (t) => {
  const z = (o) => [{ width: 1440, ...o }]; const shots = [{ id: 'a/old', name: 'Old', sizes: z({ before: '/icon.svg' }) }, { id: 'a/fresh', name: 'Fresh', sizes: z({ after: '/icon.svg' }) }]
  const md = '| Screen | Before | After |\n| --- | --- | --- |\n| Trial card | ![x](https://github.com/a/b/blob/pr-assets/x.png) | Stripe’s own page opens, no screenshot |\n| Login | ![x](https://github.com/a/b/blob/pr-assets/y.png) | ![y](https://github.com/a/b/blob/pr-assets/z.png) |'
  const { p, text, ok } = await open(t, '/1', { pr: { shots, sections: [{ key: 'screenshots', title: 'Screenshots', md }] } })
  assert.match(await text('.shots'), /Old only before/); assert.match(await text('.shots'), /Fresh only after/); assert.doesNotMatch(await text('.shots'), /removed|new/)
  const about = await text('.rest'); assert.match(about, /About the screenshots.*Trial card.*Stripe’s own page opens, no screenshot/); assert.doesNotMatch(about, /Login/); await ok()
  const b = await open(t, '/1', { pr: { shots, state: { key: 'ready', say: 'Ready to merge', stop: [] }, preview: { state: 'ready', url: 'https://x.example.com', at: null, old: false, others: [] }, sections: [{ key: 'screenshots', title: 'Screenshots', md }] } }); assert.doesNotMatch(await b.text('.rest'), /Trial card/); await b.p.click('.tabs >> text=Try it'); await b.p.waitForSelector('.try'); assert.match(await b.text('.rest'), /Trial card/); await b.ok()
})
test('what somebody asked for is said once', async (t) => {
  const state = { key: 'waiting', say: 'You asked for changes', stop: [{ key: 'changes', say: 'You asked for changes', hard: false }] }
  const { text, ok } = await open(t, '/1', { pr: { state, asked: { me: true, at: ago(120), by: 'tester' } } }); assert.equal((await text('.way')).match(/asked for changes/g).length, 1); await ok()
  const other = await open(t, '/1', { pr: { state: { ...state, say: 'sam asked for changes', stop: [{ key: 'changes', say: 'sam asked for changes', hard: false }] }, asked: { me: false, at: ago(120), by: 'sam' } } }); assert.match(await other.text('.ways .no'), /^sam asked for changes 2 hours ago$/); assert.equal((await other.text('.way')).match(/asked for changes/g).length, 1); await other.ok()
})
test('a description without a summary shows what is there, and says nothing untrue', async (t) => {
  const none = { first: [], sections: [], plan: '', risk: { level: '', md: '', touches: [] } }; const breaks = await open(t, '/1', { pr: { ...none, first: [{ title: '⚠️ Breaking changes', md: 'Node 16 is gone.' }] } }); assert.match(await breaks.text('.first'), /Breaking changes ?Node 16 is gone\./); assert.doesNotMatch(await breaks.text('.over'), /wrote no/); await breaks.ok()
  const other = await open(t, '/1', { pr: { ...none, sections: [{ key: 'other', title: 'The new cache', md: 'It is faster.', unknown: true }, { key: 'other', title: 'Checklist', md: '- [x] y' }] } }); assert.deepEqual(await other.p.$$eval('.rest details', (l) => l.map((d) => d.open)), [true, false]); assert.doesNotMatch(await other.text('.over'), /wrote no/); await other.ok()
  const known = await open(t, '/1', { pr: { ...none, sections: [{ key: 'other', title: 'Checklist', md: '- [x] y' }] } }); assert.match(await known.text('.sum'), /wrote no summary/)
})
test('a text the parser gives up on is shown as it was written, and the page opens', async (t) => {
  const { p, text } = await open(t, '/1', { pr: { first: [], sections: [{ key: 'summary', title: 'Summary', md: '> '.repeat(20000) + '<img src=x onerror="window.hacked=1">' }] } }); assert.match(await text('.sum'), /onerror/); assert.equal(await p.evaluate(() => window.hacked), undefined); assert.ok(await p.locator('.way h2').count())
})
test('your own question waits for a reply, only an answer was "answered"', async (t) => {
  const pr = (j) => { const [one] = j.threads; const c = one.comments[0]; const mine = { ...c, id: 1, mine: true, by: { login: 'tester', bot: false } }; const line = (id, comments) => ({ ...one, id, resolved: false, turn: 'agent', comments }); return { threads: [line('A', [mine]), line('B', [c, mine])] } }
  const { p, ok } = await open(t, '/1/talk', { pr }); assert.deepEqual(await p.$$eval('.thread .turn em:not(.hot)', (l) => l.map((e) => e.textContent)), ['Waiting for a reply', 'Answered, waiting for a reply']); await ok()
})
test('settings that hide files are named above them', async (t) => {
  const { p, text, ok } = await open(t, '/1', { me: { settings: 'pull-desk.config.json' } }); await p.route(/\/pr\/1\/files/, async (route) => { const r = await route.fetch(); const [a, b, ...more] = await r.json(); route.fulfill({ response: r, json: [{ ...a, pile: 'generated', set: 'folded' }, { ...b, set: 'unmarked' }, ...more] }) })
  await p.goto(s.base + '/1/code'); await p.waitForSelector('.pages .set'); assert.match(await text('.pages .set'), /^pull-desk\.config\.json folds [\w.]+ and takes the “sensitive” mark off [\w.]+\.$/); assert.equal(await p.locator('.file em[title^="Set in"]').count(), 2); await ok()
})
test('Try it: a build that failed offers what runs now by name, several previews are told apart', async (t) => {
  const failed = { state: 'failed', url: null, at: null, old: false, log: null, name: null, others: [] }; const a = await open(t, '/1/try', { pr: { preview: failed } }); assert.match(await a.text('.head .open'), /^Open Staging$/); assert.match(await a.text('.head'), /did not build/); await a.ok()
  const two = { ...failed, state: 'ready', url: 'https://web.example.com', name: 'web', others: [{ name: 'docs', url: 'https://docs.example.com', state: 'ready' }, { name: 'api', url: null, state: 'building' }] }
  const b = await open(t, '/1/try', { me: { accounts: [{ role: 'Buyer', login: 'buyer@example.com', password: 'demo' }] }, pr: { preview: two } }); assert.match(await b.text('.head'), /Open web ?Open docs ?Open Staging, without this change/); assert.doesNotMatch(await b.text('.head'), /Built|api/); assert.match(await b.text('.right'), /Test accounts.*Buyer/); await b.ok()
})
const EMPTY = { base: 'trunk', shots: [], preview: null, verdict: null, checks: [], threads: [], first: [], sections: [{ key: 'summary', title: '', md: 'Fixes the total.' }], plan: '', qa: [], left: [], risk: { level: '', md: '', touches: [] }, approved: [], title: { text: 'Fix the total', kind: '', scope: '', issues: [] }, state: { key: 'ready', say: 'Ready to merge', stop: [] } }
test('a repo without any of the extras: no empty tab, no word about what it does not have', async (t) => {
  const { p, text, ok } = await open(t, '/1', { me: bare, pr: EMPTY }); assert.deepEqual(await p.$$eval('.tabs a', (l) => l.map((a) => a.firstChild.data)), ['Overview', 'Code', 'Comments'])
  const all = await text('#page'); assert.doesNotMatch(all, /Claude|staging|preview|Risk|Screens|not trunk|review(ed)? it/i); assert.match(all, /Fixes the total\./)
  for (const k of ['2', '3', '6']) { await p.keyboard.press(k); assert.equal(new URL(p.url()).pathname, '/1') } await p.keyboard.press('4'); await p.waitForSelector('.diff')
  await p.click('.bar [data-act=merge]'); assert.match(await text('dialog .quiet'), /^3 files, \+2 −1\. All 2 commits become one\.$/); await ok()
  for (const x of ['look', 'try', 'checks']) { await p.goto(`${s.base}/1/${x}`); await p.waitForSelector('.tabs [aria-current]'); assert.match(await text('#page'), /no screenshots|There is no preview of this change|No checks have started/); assert.doesNotMatch(await text('#page'), /Claude|Checked by hand/) } await ok()
})
test('who can only read gets no button that GitHub would refuse; the author keeps the author’s', async (t) => {
  const reader = await open(t, '/1', { me: { ...bare, push: false }, pr: { behind: 3, checks: [{ name: 'Build', state: 'failed', job: 1, run: 2 }] } }); const menu = async (o) => { await o.p.click('[popovertarget=menu]'); const x = await o.text('#menu'); await o.p.keyboard.press('Escape'); return x }
  assert.equal(await reader.p.locator('[data-act=merge], [data-act=update]').count(), 0); assert.doesNotMatch(await menu(reader), /draft|Close|Bring in/); await reader.p.keyboard.press('r'); await reader.p.waitForSelector('dialog [value=APPROVE]'); await reader.p.keyboard.press('Escape')
  await reader.p.goto(s.base + '/1/talk'); await reader.p.waitForSelector('.thread [data-text^=reply]'); assert.equal(await reader.p.locator('[data-act=resolve]').count(), 0); await reader.p.goto(s.base + '/1/checks'); await reader.p.waitForSelector('.check'); assert.equal(await reader.p.locator('[data-act=rerun], [data-act=again-review]').count(), 0); await reader.ok()
  const author = await open(t, '/1', { me: { ...bare, push: false }, pr: { mine: true, behind: 3 } }); assert.equal(await author.p.locator('[data-act=merge]').count(), 0); assert.equal(await author.p.locator('[data-act=update]').count(), 1); assert.match(await menu(author), /draft.*Close without merging/); await author.ok()
})
test('the merge dialog follows the way the repo merges', async (t) => {
  const see = async (mergeMethod) => { const o = await open(t, '/1', { me: { mergeMethod } }); await o.p.click('.bar [data-act=merge]'); return o }
  const m = await see('merge'); assert.match(await m.text('dialog'), /Title of the merge commit/); assert.doesNotMatch(await m.text('dialog'), /become one/)
  const r = await see('rebase'); assert.equal(await r.p.locator('dialog textarea').count(), 0); const sent = r.p.waitForRequest('**/api/pr/1/merge'); await r.p.click('dialog .btn.main'); assert.match((await sent).postDataJSON().title, /the sum counts every item/); await r.ok()
})
test('200 open pull requests: the queue says which ones it shows, and the first visit what the groups mean', async (t) => {
  const { p, text, ok } = await open(t, '/', { list: (j) => ({ ...j, open: Array.from({ length: 200 }, (_, i) => card(j.open[0], i + 1, { group: ['you', 'stuck', 'waiting'][i % 3] })), total: 340 }) })
  assert.match(await text('#page'), /These are the newest 200 of 340 open pull requests/); assert.match(await text('.hint'), /^You can decide these now/); await p.click('[data-pr="1"]'); await p.waitForSelector('.way'); await p.goBack(); await p.waitForSelector('.p-list'); assert.equal(await p.locator('.hint').count(), 0); await ok()
})
test('the demo says so once, and offers no way to a GitHub that does not know it', async (t) => {
  const { p, text, ok } = await open(t, '/', { me: { demo: true, dry: true } }); assert.equal((await text('body')).match(/Demo|Dry run/g).length, 1)
  await p.goto(s.base + '/1/checks'); await p.waitForSelector('.check'); assert.equal((await text('body')).match(/Demo|Dry run/g).length, 1); await p.click('[popovertarget=menu]'); assert.equal(await p.locator('a[href*="github.com"]').count(), 0); await ok()
})
test('text: tracker ids become links, words that look like them stay, pictures from elsewhere are links', async (t) => {
  const { p, text, ok } = await open(t, '/1', { pr: { title: { text: 'Totals', kind: 'fix', issues: ['SHOP-7'] }, sections: [{ key: 'summary', title: '', md: 'See SHOP-12 and #2, saved as UTF-8 with SHA-256. ![Chart](https://img.example.com/a.png) [![Build](https://img.example.com/b.svg)](https://ci.example.com)' }] } })
  assert.deepEqual(await p.$$eval('.sum a', (l) => l.map((a) => [a.textContent, a.getAttribute('href')])), [['SHOP-12', 'https://tracker.example.com/browse/SHOP-12'], ['#2', '/2'], ['Chart', 'https://img.example.com/a.png'], ['Build', 'https://ci.example.com']]); assert.equal(await p.locator('.sum img').count(), 0); assert.match(await text('.meta'), /SHOP-7/); await ok()
})
test('a missing approval is named, once', async (t) => {
  const { text, ok } = await open(t, '/1', { pr: { approved: [], state: { key: 'waiting', say: 'Needs an approval', stop: [{ key: 'approval', say: 'Needs an approval', hard: true }] } } }); const said = await text('.over')
  assert.equal(said.match(/approval/g).length, 1, said); assert.doesNotMatch(said, /No approval yet|rules of/); await ok()
})
test('a dry run says so in the queue, on a phone as well', async (t) => {
  const { p, ok } = await open(t, '/', { me: { dry: true } }, { viewport: { width: 390, height: 844 } }); assert.equal(await p.innerText('.bar .dry'), 'Dry run'); assert.equal(await p.locator('.bar .who').isVisible(), false); await ok()
})
test('every change says who the page was opened as', async (t) => {
  const { p } = await open(t, '/1', { pr: { first: [] } }); const seen = []; p.on('request', (r) => { if (r.method() === 'POST') seen.push(r.headers()['x-review-login']) })
  await p.click('.bar [data-act=merge]'); const sent = p.waitForRequest('**/api/pr/1/merge'); await p.click('dialog .btn.main'); assert.equal((await sent).postDataJSON().base, 'main'); await p.waitForSelector('.pill.merged'); assert.deepEqual(seen, ['tester'])
})
test('a newer commit that replaces a kept answer is said', async (t) => {
  let asked = 0; const c = await browser.newContext(); const p = await c.newPage(); p.setDefaultTimeout(6000); t.after(async () => { await settle(c); await c.close() })
  gh.state.head = HEAD; gh.state.merged = false
  await p.route(/\/api\/pr\/1(\?.*)?$/, async (route) => { const r = await route.fetch(); const j = await r.json(); return route.fulfill({ response: r, json: asked++ ? { ...j, stale: false } : { ...j, stale: true, head: OLD } }) })
  await p.goto(s.base + '/1'); await p.waitForSelector('#toast >> text=Updated to a newer commit'); assert.ok(await p.locator('.fresh[hidden]').count())
})
