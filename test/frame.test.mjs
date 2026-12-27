// The frame: merging, reviewing, staying current, moving around. Clicks through the real page against the stand-in for GitHub,
// with a gate in between that can refuse, stay silent or swallow an answer.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { fake, HEAD } from './fake.mjs'
import { start } from './start.mjs'
import { launch, settle } from './browser.mjs'
let browser
before(async () => { browser = await launch() }); after(() => browser.close())
const NEXT = 'c'.repeat(40)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const until = async (f, why = f) => { for (let i = 0; i < 160; i++) { if (await f()) return; await wait(50) } assert.fail('did not happen: ' + why) }

/** `rule(req, body)` answers { status, json } to refuse, 'swallow' to do it and lose the answer, 'dead' for silence, or nothing to let it through. */
async function gate (gh) {
  const g = { rule: null, seen: [] }
  const server = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c
    g.seen.push(req.method + ' ' + req.url.split('?')[0]); const r = await g.rule?.(req, body)
    if (r === 'dead') return req.socket.destroy()
    if (r?.status) { res.writeHead(r.status, { 'content-type': 'application/json' }); return res.end(JSON.stringify(r.json ?? { message: 'Nope' })) }
    const a = await fetch(gh.url + req.url, { method: req.method, headers: { authorization: req.headers.authorization ?? '', 'content-type': 'application/json' }, body: body || undefined }); const b = Buffer.from(await a.arrayBuffer())
    if (r === 'swallow') return req.socket.destroy()
    res.writeHead(a.status, Object.fromEntries([...a.headers].filter(([k]) => /^(content-type|retry-after|x-ratelimit)/.test(k)))); res.end(b)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return Object.assign(g, { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close() } })
}
const open = async (t, path, size = { width: 1440, height: 900 }) => {
  const gh = await fake(); const g = await gate(gh); const s = await start({ url: g.url }); const c = await browser.newContext({ viewport: size }); const errors = []
  const tab = async (to) => { const p = await c.newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(8000); await p.goto(s.base + to); return p }
  t.after(async () => { await settle(c); await c.close(); s.stop(); g.close(); gh.close(); assert.deepEqual(errors, []) })
  const p = await tab(path); await p.waitForSelector('.bar')
  return { p, gh, g, s, c, tab, merges: () => gh.writes.filter((w) => w.path?.endsWith('/merge')) }
}
const poll = async (p) => { await wait(300); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))) }
const mergeBar = '.bar [data-act=merge]'; const yes = 'dialog .btn.main'
const ready = (p) => p.waitForSelector(mergeBar + ':not([disabled])')
const isMerge = (req) => req.method === 'PUT' && req.url.endsWith('/merge')

test('the merge dialog shows title, notes and size, and a double click merges once', async (t) => {
  const { p, merges, gh } = await open(t, '/1'); await ready(p); await p.click(mergeBar)
  const text = await p.textContent('dialog'); assert.match(text, /Merge “The sum counts every item”\?/); assert.match(text, /Count canceled items too/); assert.match(text, /3 files/)
  assert.equal(await p.evaluate(() => document.activeElement.id), 'box-title')
  await p.focus('#mt'); await p.keyboard.press('Control+Enter'); await p.keyboard.press('Control+Shift+Enter'); await wait(300); assert.equal(gh.writes.length, 0) // no key merges
  await p.dblclick(yes); await p.waitForSelector('.pill.merged'); await wait(300); assert.equal(merges().length, 1); assert.equal(merges()[0].sha, HEAD); assert.equal(await p.locator('dialog[open]').count(), 0); assert.equal(new URL(p.url()).pathname, '/1')
})

test('two tabs: the second learns that it is merged and sends nothing twice', async (t) => {
  const { p, tab, merges, gh } = await open(t, '/1'); const q = await tab('/1'); await ready(p); await ready(q); await p.click(mergeBar); await q.click(mergeBar)
  await p.click(yes); await p.waitForSelector('.pill.merged'); await wait(300); await q.click(yes); await q.waitForSelector('dialog >> text=Already merged'); await until(() => q.locator('.pill.merged').count()); assert.ok(merges().length <= 2); assert.equal(gh.state.merged, true)
  await q.click('dialog >> text=Close'); assert.equal(await q.locator(mergeBar).count(), 0)
})

test('merged by somebody else while the dialog is open: it says so by itself', async (t) => {
  const { p, gh, merges } = await open(t, '/1'); await ready(p); await p.click(mergeBar); gh.state.merged = true; await poll(p); await p.waitForSelector('dialog >> text=Already merged'); assert.equal(await p.locator('dialog [data-decides]').count(), 0); assert.equal(merges().length, 0)
})

test('the answer to a merge gets lost behind the server: the page finds out that it worked', async (t) => {
  const { p, g, merges } = await open(t, '/1'); await ready(p); g.rule = (req) => isMerge(req) && 'swallow'; await p.click(mergeBar); await p.click(yes); await p.waitForSelector('.pill.merged'); assert.match(await p.textContent('#toast'), /Merged/); assert.equal(merges().length, 1)
})
test('the answer to a merge gets lost on the way to the browser', async (t) => {
  const { p, merges } = await open(t, '/1'); await ready(p); await p.route('**/merge', async (r) => { await r.fetch(); await r.abort() }); await p.click(mergeBar); await p.click(yes); await p.waitForSelector('.pill.merged'); assert.equal(merges().length, 1)
})
test('no answer at all: Merge stays locked until the page knows, then it tells', async (t) => {
  const { p, g, merges } = await open(t, '/1'); await ready(p); let off = false; g.rule = (req) => { if (off) return 'dead'; if (isMerge(req)) { off = true; return 'swallow' } }
  await p.click(mergeBar); await p.click(yes); await p.waitForSelector('dialog .wrong >> text=may have been merged', { timeout: 20000 }); assert.equal(await p.isDisabled(yes), true); assert.equal(await p.isDisabled(mergeBar), true)
  off = false; g.rule = null; await poll(p); await p.waitForSelector('.pill.merged'); assert.equal(merges().length, 1)
})
test('GitHub never got it: the dialog says it is not merged and can be used again', async (t) => {
  const { p, g, merges } = await open(t, '/1'); await ready(p); g.rule = (req) => isMerge(req) && 'dead'; await p.click(mergeBar); await p.click(yes); await p.waitForSelector('dialog .wrong >> text=it is not merged', { timeout: 20000 }); assert.equal(merges().length, 0)
  g.rule = null; await p.click(yes); await p.waitForSelector('.pill.merged'); assert.equal(merges().length, 1)
})

for (const [status, message] of [[403, 'Resource not accessible'], [405, '2 of 3 required status checks have not succeeded'], [422, 'Validation Failed'], [500, 'Server Error']]) {
  test(`a refusal (${status}) is said inside the dialog, nothing is merged, and it can be tried again`, async (t) => {
    const { p, g, gh } = await open(t, '/1'); await ready(p); g.rule = (req) => isMerge(req) && { status, json: { message } }; await p.click(mergeBar); await p.fill('#mt', 'my own line (#1)'); await p.click(yes)
    await until(async () => /\w/.test(await p.textContent('dialog .wrong')) && !/Checking/.test(await p.textContent('dialog .wrong')) && !await p.isDisabled(yes)); assert.equal(gh.state.merged, false); assert.equal(await p.inputValue('#mt'), 'my own line (#1)'); assert.equal(await p.locator('#toast.on').count(), 0); await until(async () => /^Merge/.test(await p.textContent(yes)) && !/…/.test(await p.textContent(yes)))
    g.rule = null; await p.click(yes); await p.waitForSelector('.pill.merged'); assert.equal(gh.writes.at(-1).commit_title, 'my own line (#1)')
  })
}

test('409: a push nobody saw is not merged, and the dialog leads to the new commits', async (t) => {
  const { p, gh, merges } = await open(t, '/1'); await ready(p); await p.click(mergeBar); gh.state.head = NEXT; await p.click(yes)
  await p.waitForSelector('dialog .held >> text=pushed while you were deciding'); assert.equal(await p.isDisabled(yes), true); assert.equal(gh.state.merged, false)
  await p.click('dialog >> text=Show the new commits'); await p.waitForSelector('.p-code .diff'); assert.equal(new URL(p.url()).pathname, '/1/code'); assert.equal(await p.locator('dialog[open]').count(), 0)
  await ready(p); await p.click(mergeBar); await p.click(yes); await until(() => gh.state.merged); assert.equal(merges().at(-1).sha, NEXT)
})
test('a push under an open dialog locks Merge, Approve and Ask for changes, but not a comment', async (t) => {
  const { p, gh, merges } = await open(t, '/1'); await ready(p); await p.click(mergeBar); gh.state.head = NEXT; await poll(p); await p.waitForSelector('dialog >> text=Show the new commits'); assert.equal(await p.isDisabled(yes), true)
  for (let i = 0; i < 3; i++) { await p.evaluate(() => document.querySelector('dialog form').requestSubmit()); await poll(p); await wait(200) } assert.equal(gh.writes.length, 0) // even past the locked button
  await p.click('dialog [data-act=shut]'); assert.equal(await p.isDisabled(mergeBar), true); assert.ok(await p.isVisible('.fresh button'))
  await p.click('.bar [data-act=review]'); assert.equal(await p.isDisabled('dialog [value=APPROVE]'), true); assert.equal(await p.isDisabled('dialog [value=REQUEST_CHANGES]'), true); await p.focus('#rv'); await p.keyboard.press('Control+Shift+Enter'); await wait(200); assert.equal(gh.writes.length, 0)
  await p.fill('#rv', 'about the old one'); await p.click('dialog [value=COMMENT]'); await until(() => gh.writes.length === 1); assert.equal(gh.writes[0].commit_id, HEAD); assert.equal(gh.writes[0].event, 'COMMENT'); assert.equal(merges().length, 0)
})
test('switching tabs after a push keeps the old commit and the lock', async (t) => {
  const { p, gh } = await open(t, '/1'); await ready(p); gh.state.head = NEXT; await poll(p); await p.waitForSelector('.fresh:not([hidden])')
  for (const k of ['4', '5', '6', '1']) { await p.keyboard.press(k); await wait(100); assert.equal(await p.isDisabled(mergeBar), true); assert.ok(await p.isVisible('.fresh button')) }
})

const note = async (p) => { await p.locator('[data-path="src/sum.ts"] .num[data-side=RIGHT][data-line="30"]').first().click(); await p.fill('[data-text=note]', 'Why one more?'); await p.click('text=Keep note'); await p.waitForSelector('.bar >> text=Send 1 note') }
test('unsent notes at merge time: send them, then merge', async (t) => {
  const { p, gh } = await open(t, '/1/code'); await p.waitForSelector('.diff'); await note(p); await p.click(mergeBar); assert.match(await p.textContent('dialog'), /1 note you haven’t sent[\s\S]*Why one more\?/); await p.click('dialog >> text=Send notes and merge'); await until(() => gh.state.merged)
  assert.deepEqual(gh.writes.map((w) => w.path), ['/pulls/1/reviews', '/pulls/1/merge']); assert.equal(gh.writes[0].event, 'COMMENT'); assert.equal(gh.writes[0].comments[0].body.split('\n')[0], 'Why one more?'); await p.waitForSelector('.pill.merged'); assert.equal(await p.evaluate(() => localStorage.getItem('pd:drafts:1')), null)
})
test('notes that can’t be sent stop the merge and stay', async (t) => {
  const { p, g, gh, merges } = await open(t, '/1/code'); await p.waitForSelector('.diff'); await note(p); g.rule = (req) => req.url.endsWith('/reviews') && req.method === 'POST' && { status: 403, json: { message: 'no' } }; await p.click(mergeBar); await p.click('dialog >> text=Send notes and merge'); await until(async () => /\w/.test(await p.textContent('dialog .wrong')))
  assert.equal(merges().length, 0); assert.equal(gh.state.merged, false); assert.match(await p.evaluate(() => localStorage.getItem('pd:drafts:1')), /Why one more/)
})
test('merging without the notes leaves a way to send them', async (t) => {
  const { p, gh } = await open(t, '/1/code'); await p.waitForSelector('.diff'); await note(p); await p.click(mergeBar); await p.click('dialog >> text=Merge without them'); await until(() => gh.state.merged); await p.waitForSelector('.pill.merged'); await p.click('.bar >> text=Send 1 note'); assert.equal(await p.locator('dialog [value=APPROVE]').count(), 0); await p.click('dialog [value=COMMENT]'); await until(() => gh.writes.some((w) => w.path === '/pulls/1/reviews'))
})
test('the dialog is read again when something changed under it', async (t) => {
  const { p, gh } = await open(t, '/1'); await ready(p); await p.click(mergeBar); await p.fill('#mt', 'mine')
  await p.route('**/api/pr/1', async (r) => { const a = await r.fetch(); const j = await a.json(); j.state = { key: 'blocked', say: 'Conflicts with main', stop: [{ key: 'conflict', say: 'Conflicts with main', hard: true }] }; await r.fulfill({ response: a, json: j }) }); await poll(p)
  await p.waitForSelector('dialog .stops >> text=Conflicts with main'); assert.match(await p.textContent('dialog .held'), /changed while you were deciding/); assert.equal(await p.isDisabled(yes), true); assert.equal(await p.inputValue('#mt'), 'mine'); assert.equal(gh.writes.length, 0)
})

test('your own pull request: ask for changes instead of approve', async (t) => {
  const { p, gh } = await open(t, '/2'); await p.waitForSelector('.bar [data-act=review]'); await p.keyboard.press('r'); await p.waitForSelector('dialog[open]'); assert.equal(await p.locator('dialog [value=APPROVE]').count(), 0); await p.click('dialog >> text=Ask for changes'); await until(async () => /\w/.test(await p.textContent('dialog .wrong'))); assert.equal(gh.writes.length, 0)
  await p.fill('#rv', 'Split this'); await p.click('dialog >> text=Ask for changes'); await until(() => gh.writes.length); assert.equal(gh.writes[0].event, 'COMMENT'); assert.match(gh.writes[0].body, /Split this/); await until(async () => !await p.locator('dialog[open]').count())
})
test('Ctrl+Shift+Enter approves the commit on the screen', async (t) => {
  const { p, gh } = await open(t, '/1'); await ready(p); await p.keyboard.press('r'); await p.waitForSelector('#rv'); await p.keyboard.press('Control+Shift+Enter'); await until(() => gh.writes.length); assert.equal(gh.writes[0].event, 'APPROVE'); assert.equal(gh.writes[0].commit_id, HEAD)
})

/** Makes a queue of these numbers out of PR 1, each its own copy. */
const queue = async (p, gone, nums = [1, 3, 5]) => {
  await p.route(/\/api\/prs/, async (r) => { const a = await r.fetch(); const j = await a.json(); const one = j.open.find((x) => x.n === 1) ?? queue.one; queue.one = one; j.open = nums.filter((k) => !gone.has(k)).map((k) => ({ ...one, n: k, group: 'you', created: `2026-12-24T0${k}:00:00Z`, title: { ...one.title, text: 'Change ' + k } })); await r.fulfill({ response: a, json: j }) })
  await p.route(/\/api\/pr\/[1-9]($|\?|\/)/, async (r) => { const k = Number(/\/pr\/(\d)/.exec(r.request().url())[1]); const what = /\/pr\/\d\/(\w+)/.exec(r.request().url())?.[1]
    if (what === 'merge') { gone.add(k); return r.fulfill({ json: { ok: true } }) } if (what === 'review') return r.fulfill({ json: { ok: true } })
    const a = await r.fetch({ url: r.request().url().replace(/\/pr\/\d/, '/pr/1') }); if (what) return r.fulfill({ response: a }); const j = await a.json(); const over = gone.has(k); await r.fulfill({ response: a, json: { ...j, n: k, created: `2026-12-24T0${k}:00:00Z`, title: { ...j.title, text: 'Change ' + k }, ...(over ? { state: { key: 'merged', say: 'Merged', stop: [] }, merged: new Date().toISOString(), mergedBy: 'tester' } : {}) } }) })
}
test('from the queue: after a merge the next one opens, after a review too, after the last the queue', async (t) => {
  const { p } = await open(t, '/9'); const gone = new Set(); await queue(p, gone); await p.goto(new URL('/', p.url()).href)
  await p.click('text=Change 3'); await p.waitForSelector('h1 >> text=Change 3'); await ready(p); await p.click(mergeBar); await p.click(yes); await p.waitForSelector('h1 >> text=Change 5'); assert.match(await p.textContent('#toast'), /Merged #3\. 2 left/); assert.equal(new URL(p.url()).pathname, '/5')
  await ready(p); await p.click('.bar [data-act=review]'); await p.click('dialog [value=APPROVE]'); await p.waitForSelector('h1 >> text=Change 1'); assert.match(await p.textContent('#toast'), /Approved #5\. 1 left/)
  await p.click('#toast button'); await p.waitForSelector('h1 >> text=Change 5'); await p.goBack(); await p.waitForSelector('h1 >> text=Change 1')
  await ready(p); await p.click(mergeBar); await p.click(yes); await p.waitForSelector('.p-list'); assert.match(await p.textContent('#toast'), /Merged #1\. That was the last one/); assert.equal(new URL(p.url()).pathname, '/')
})
test('from a direct link a merge stays on the page', async (t) => {
  const { p } = await open(t, '/9'); await queue(p, new Set()); await p.goto(new URL('/3', p.url()).href); await ready(p); await p.click(mergeBar); await p.click(yes); await p.waitForSelector('.pill.merged'); await wait(400); assert.equal(new URL(p.url()).pathname, '/3')
})

test('GitHub is silent: after two tries the bar says so and Merge is locked, then it recovers', async (t) => {
  const { p, g } = await open(t, '/1'); await ready(p); g.rule = () => 'dead'; await poll(p); await wait(400); await poll(p); await p.waitForSelector('.news'); assert.match(await p.textContent('.news'), /Not updated since \d\d:\d\d.*Trying again/); assert.equal(await p.isDisabled(mergeBar), true)
  g.rule = null; await poll(p); await ready(p); assert.equal(await p.locator('.news').count(), 0)
})
test('after a sleep nothing can be decided before GitHub answered, and times are right again', async (t) => {
  const { p, g, gh, c } = await open(t, '/1'); const q = await c.newPage(); const updated = Date.parse(await p.getAttribute('.meta time', 'datetime')); await q.clock.install({ time: updated + 36e5 }); await q.goto(p.url()); await ready(q); const said = await q.textContent('.meta time'); assert.equal(said, '1 hour ago'); g.rule = () => 'dead'; await wait(500) // longer than the server keeps an answer in tests
  await q.clock.fastForward('05:00:00'); await q.evaluate(() => document.querySelector('.bar [data-act=merge]').click()); assert.equal(await q.locator('dialog[open]').count(), 0); await until(() => q.isDisabled(mergeBar)); assert.equal(await q.textContent('.meta time'), '6 hours ago'); assert.equal(gh.writes.length, 0)
})
test('the hourly limit is used up: the bar says until when', async (t) => {
  const { p, gh } = await open(t, '/1'); await ready(p); gh.state.quota = true; await poll(p); await p.waitForSelector('.news >> text=limit'); assert.equal(await p.isDisabled(mergeBar), true)
})
test('the login ends: the bar says so, and what somebody writes stays', async (t) => {
  const { p, g } = await open(t, '/1/talk'); await p.fill('[data-text=comment]', 'half a thought'); g.rule = () => ({ status: 401, json: { message: 'Bad credentials' } }); await poll(p); await p.waitForSelector('.news >> text=sign-in has ended'); assert.equal(await p.inputValue('[data-text=comment]'), 'half a thought'); assert.equal(await p.isDisabled(mergeBar), true)
})
test('a page that failed to load comes back by itself; a wrong number says so', async (t) => {
  const { p, g, tab } = await open(t, '/1'); await ready(p); let off = true; g.rule = () => (off ? 'dead' : null); await p.goto(p.url().replace(/\/1$/, '/2')); await p.waitForSelector('text=That didn’t load'); off = false; await p.waitForSelector('h1 >> text=Second')
  const q = await tab('/99'); await q.waitForSelector('text=There is no pull request 99'); await q.click('text=All pull requests'); await q.waitForSelector('.p-list')
})
test('the files failed once: they come with the next try', async (t) => {
  const { p, g } = await open(t, '/'); await p.waitForSelector('.p-list'); g.rule = (req) => /\/pulls\/1\/files/.test(req.url) && 'dead'; await p.click('a[href="/1"]'); await ready(p); await p.keyboard.press('4'); await p.waitForSelector('.p-code >> text=Try again'); g.rule = null; await p.click('text=Try again'); await p.waitForSelector('.diff')
})

test('Back and Forward keep the place and the open sections', async (t) => {
  const { p } = await open(t, '/1', { width: 1000, height: 400 }); await ready(p); const d = p.locator('details:not([open]) > summary').first(); const name = await d.textContent(); await d.click(); await p.evaluate(() => scrollTo(0, 300)); await wait(400); const y = await p.evaluate(() => scrollY); assert.ok(y > 100)
  await p.keyboard.press('6'); await p.waitForSelector('.p-checks'); assert.equal(await p.evaluate(() => scrollY), 0); await p.goBack(); await p.waitForSelector('.p-overview'); await until(async () => Math.abs(await p.evaluate(() => scrollY) - y) < 3); assert.ok(await p.locator('details[open] > summary', { hasText: name }).count())
  await p.reload(); await ready(p); await until(async () => Math.abs(await p.evaluate(() => scrollY) - y) < 3)
})
test('focus: a new part takes it, a refresh leaves it, a closed dialog gives it back', async (t) => {
  const { p } = await open(t, '/1'); await ready(p); await p.click('.tabs >> text=Checks'); assert.equal(await p.evaluate(() => document.activeElement.id), 'page')
  await p.focus('.bar [data-act=review]'); await p.evaluate(() => { const s = localStorage; s.setItem('x', 1) }); await p.keyboard.press('Enter'); await p.waitForSelector('dialog[open]'); await p.keyboard.press('Escape'); assert.equal(await p.evaluate(() => document.activeElement.dataset.act), 'review')
})
test('focusKept finds the same control again, else the place it was in', async (t) => {
  const { p } = await open(t, '/1/checks'); await ready(p)
  assert.deepEqual(await p.evaluate(async () => {
    const { focusKept } = await import('/util.js'); const page = document.querySelector('#page'); const at = () => document.activeElement; const draw = (on, more = '') => { page.innerHTML = `<div data-thread="a"><button data-act="x">A</button></div><div data-thread="b">${more}<button data-act="x" data-on="${on}">B</button></div>` }
    const out = []; draw(1); page.querySelector('[data-thread=b] button').focus(); focusKept(() => draw('')); out.push(at().textContent); focusKept(() => { page.innerHTML = '<div data-thread="b">gone</div>' }); out.push(at().dataset.thread); focusKept(() => { page.innerHTML = 'nothing' }); out.push(at().id); return out
  }), ['B', 'b', 'page'])
})
test('one switch turns single keys off, and ? works on the queue', async (t) => {
  const { p } = await open(t, '/'); await p.waitForSelector('.p-list'); await p.keyboard.press('?'); await p.waitForSelector('dialog >> text=Keyboard shortcuts'); await p.click('dialog [data-act=nokeys]'); await p.keyboard.press('Escape'); await p.keyboard.press('?'); await wait(100); assert.equal(await p.locator('dialog[open]').count(), 0)
  await p.click('a[href="/1"]'); await ready(p); await p.keyboard.press('4'); await wait(150); assert.equal(new URL(p.url()).pathname, '/1'); await p.click('[popovertarget=menu]'); await p.click('#menu >> text=Keyboard shortcuts'); await p.click('dialog [data-act=nokeys]'); await p.click('dialog >> text=Close'); await p.keyboard.press('4'); await p.waitForSelector('.p-code'); await p.keyboard.press('u'); await p.waitForSelector('.p-list')
})
test('closing asks first', async (t) => {
  const { p, gh } = await open(t, '/1'); await ready(p); await p.click('[popovertarget=menu]'); await p.click('#menu >> text=Close without merging'); await p.waitForSelector('dialog >> text=Close #1 without merging?'); assert.equal(gh.writes.length, 0); await p.click('dialog >> text=Close it'); await until(() => gh.writes.length); assert.equal(gh.writes[0].state, 'closed')
})
for (const [w, h] of [[1440, 900], [1100, 800], [1000, 800], [390, 844], [320, 568]]) {
  test(`the bar fits at ${w}: nothing sideways, buttons whole, --bar and --tabs are its real height`, async (t) => {
    const { p } = await open(t, '/1/checks', { width: w, height: h }); await ready(p)
    const x = await p.evaluate(() => { const v = getComputedStyle(document.documentElement); const b = [...document.querySelectorAll('.bar .btn')]; return { side: document.documentElement.scrollWidth - innerWidth, cut: b.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth).length, top: document.querySelector('#top').offsetHeight, want: parseFloat(v.getPropertyValue('--bar')) + parseFloat(v.getPropertyValue('--tabs')) + 1 } })
    assert.ok(x.side <= 0, 'sideways ' + x.side); assert.equal(x.cut, 0); assert.equal(x.top, x.want)
  })
}
test('GitHub is a moment behind after a merge: the page keeps asking for the deploy', async (t) => {
  const { p } = await open(t, '/9'); await queue(p, new Set()); let asked = 0
  await p.route(/\/api\/me/, async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...await a.json(), deploys: true } }) })
  await p.route(/\/api\/pr\/3\/deploy/, (r) => ++asked === 1 ? r.fulfill({ json: { state: null } }) : asked === 2 ? r.fulfill({ status: 502, json: { error: 'GitHub did not answer.', code: 'down' } }) : r.fulfill({ json: { state: 'running', from: new Date().toISOString(), name: 'staging' } }))
  await p.goto(new URL('/3', p.url()).href); await ready(p); await p.click(mergeBar); await p.click(yes); await p.waitForSelector('.pill.merged')
  await p.waitForSelector('.ship >> text=Deploying to staging', { timeout: 15000 })
})
test('the address of a commit opens its pull request, and an unknown one says so', async (t) => {
  const { p, gh } = await open(t, '/1'); await wait(400); gh.state.merged = true; await p.goto(new URL('/commit/' + 'd'.repeat(10), p.url()).href); await p.waitForSelector('.pill.merged'); assert.equal(new URL(p.url()).pathname, '/1')
  await p.goto(new URL('/commit/1234567', p.url()).href); await p.waitForSelector('text=No pull request brought in the commit 1234567')
})
test('a description written to stop the page only stops being formatted', async (t) => {
  const { p, gh } = await open(t, '/1')
  for (const part of ['[a](', '*a ', '![a](<', '\\\\', '**a ']) {
    gh.state.patch = { body: part.repeat(64000 / part.length) }; const from = Date.now(); await p.goto(new URL('/1', p.url()).href); await p.waitForSelector('.over h1'); await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))); const ms = Date.now() - from
    assert.ok(ms < 6000, `${JSON.stringify(part)}: ${ms} ms`)
  }
})
