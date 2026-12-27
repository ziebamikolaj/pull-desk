// Comments, unsent notes and checks in a hidden browser. Most of it tries to lose or double a note.
import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { fake, HEAD } from './fake.mjs'
import { start } from './start.mjs'
import { launch, settle } from './browser.mjs'
let browser
before(async () => { browser = await launch() }); after(() => browser.close())
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const until = async (f, why = String(f)) => { for (let i = 0; i < 200; i++) { if (await f()) return; await sleep(50) } assert.fail('did not happen: ' + why) }
const NEXT = 'c'.repeat(40)
const open = async (t, path, { width = 1440, height = 900, init } = {}) => {
  const gh = await fake(); const s = await start(gh); const c = await browser.newContext({ viewport: { width, height } }); if (init) await c.addInitScript(init); const errors = []
  const tab = async (at) => { const p = await c.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e) => errors.push(e.message)); p.on('dialog', (d) => d.accept()); await p.goto(s.base + at); return p }
  t.after(async () => { await settle(c); await c.close(); s.stop(); gh.close() })
  return { gh, s, tab, p: await tab(path), ok: () => assert.deepEqual(errors, []) }
}
const sum = '[data-path="src/sum.ts"]'; const num = (l) => `${sum} .num[data-side=RIGHT][data-line="${l}"]`; const box = '[data-text=note]'
const begin = async (p, l, text) => { await p.locator(num(l)).last().click(); if (text) await p.fill(box, text) }
const keepNote = (p) => p.click('text=Keep note')
const drafts = (p, n = 1) => p.evaluate((k) => JSON.parse(localStorage.getItem('pd:drafts:' + k) ?? '[]'), n)
const poke = (p) => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
const push = async (p, gh) => { gh.state.head = NEXT; await sleep(400); await poke(p); await p.waitForSelector('.fresh:not([hidden])', { state: 'attached' }) }
const reviews = (gh) => gh.writes.filter((w) => w.path?.endsWith('/reviews'))
const send = async (p, value = 'COMMENT') => { await p.click('.bar [data-act=review]'); await p.click(`dialog button[value=${value}]`) }

test('a note keeps its text on another line, through Escape, a reload, another tab of the page and another PR', async (t) => {
  const { p, s, ok } = await open(t, '/1/code'); await p.waitForSelector('.diff'); await begin(p, 29, 'first thought'); await begin(p, 30); assert.equal(await p.inputValue(box), 'first thought'); assert.match(await p.textContent('form.note'), /line 30/)
  await p.keyboard.press('Escape'); assert.equal(await p.inputValue(box), 'first thought'); await p.fill(box, 'first thought, longer')
  await p.reload(); await p.waitForSelector(box); assert.equal(await p.inputValue(box), 'first thought, longer')
  await p.click('.tabs >> text=Overview'); await p.waitForSelector('.p-overview'); await p.goBack(); await p.waitForSelector(box); assert.equal(await p.inputValue(box), 'first thought, longer')
  await p.goto(s.base + '/2/code'); await p.waitForSelector('.diff'); assert.equal(await p.locator(box).count(), 0); await p.goto(s.base + '/1/talk'); await p.waitForSelector(box); assert.equal(await p.inputValue(box), 'first thought, longer')
  await p.fill(box, ''); await p.keyboard.press('Escape'); assert.equal(await p.locator(box).count(), 0); assert.deepEqual(await drafts(p), []); ok()
})
test('Cancel and Delete can be undone', async (t) => {
  const { p, ok } = await open(t, '/1/code'); await p.waitForSelector('.diff'); await begin(p, 30, 'do not lose me'); await p.click('[data-act=nonote]'); assert.equal(await p.locator(box).count(), 0); await p.click('#toast >> text=Undo'); assert.equal(await p.inputValue(box), 'do not lose me')
  await keepNote(p); await p.waitForSelector('[data-act=dropnote]'); await p.click('[data-act=dropnote]'); assert.deepEqual(await drafts(p), []); await p.click('#toast >> text=Undo'); await p.waitForSelector('[data-draft]'); assert.equal((await drafts(p))[0].body, 'do not lose me')
  // editing one note, then pressing another line: the edit is kept, the new box is empty
  await p.click('[data-act=editnote]'); await p.fill(box, 'better words'); await begin(p, 29); assert.equal(await p.inputValue(box), ''); assert.equal((await drafts(p))[0].body, 'better words'); assert.equal((await drafts(p)).length, 1); ok()
})
test('two tabs: notes come together, one is sent once, and an edit in both keeps both', async (t) => {
  const { p, tab, gh, ok } = await open(t, '/1/code'); await p.waitForSelector('.diff'); const q = await tab('/1/code'); await q.waitForSelector('.diff')
  await begin(p, 29, 'from one'); await keepNote(p); await begin(q, 30, 'from two'); await keepNote(q); assert.deepEqual((await drafts(p)).map((d) => d.body).sort(), ['from one', 'from two']); await p.waitForSelector('.bar >> text=Send 2 notes')
  await p.click('[data-act=editnote] >> nth=0'); await p.fill(box, 'edited in one'); await q.click('[data-act=editnote] >> nth=0'); await q.fill(box, 'edited in two'); await keepNote(q); await keepNote(p)
  assert.deepEqual((await drafts(p)).map((d) => d.body).sort(), ['edited in one', 'edited in two', 'from two']); await q.waitForSelector('.bar >> text=Send 3 notes')
  for (const x of [p, q]) await x.click('.bar [data-act=review]'); await Promise.all([p, q].map((x) => x.click('dialog button[value=COMMENT]')))
  await until(async () => !(await drafts(p)).length); await sleep(500); assert.equal(reviews(gh).length, 1); assert.equal(reviews(gh)[0].comments.length, 3); ok()
})
test('text left in a closed tab comes back in the next one, and is not taken from a tab that is still open', async (t) => {
  const { p, tab, ok } = await open(t, '/1/code'); await p.waitForSelector('.diff'); await begin(p, 30, 'left open'); await p.fill(`${sum} [data-text^="reply:"]`, 'half a reply')
  const q = await tab('/1/code'); await q.waitForSelector('.diff'); await sleep(700); assert.equal(await q.locator(box).count(), 0); assert.equal(await q.inputValue(`${sum} [data-text^="reply:"]`), '')
  await p.close(); await q.reload(); await q.waitForSelector(box); assert.equal(await q.inputValue(box), 'left open'); await until(async () => await q.inputValue(`${sum} [data-text^="reply:"]`) === 'half a reply'); ok()
})
test('a push while writing: the note stays, is shown as older code, and goes to the commit it was written on', async (t) => {
  const { p, gh, ok } = await open(t, '/1/code'); await p.waitForSelector('.diff'); await begin(p, 30, 'about the old code'); await push(p, gh); assert.equal(await p.inputValue(box), 'about the old code'); await p.click('.fresh button')
  await p.waitForSelector('.older ' + box); assert.equal(await p.inputValue(box), 'about the old code'); if (await p.locator('[data-act=all]').count()) await p.click('[data-act=all]'); await p.waitForSelector('.older ' + box); assert.equal(await p.inputValue(box), 'about the old code'); assert.match(await p.textContent('.older'), /older code[\s\S]*items\.length/); await keepNote(p); await p.waitForSelector('.older [data-draft]')
  await send(p); await until(() => reviews(gh).length); assert.equal(reviews(gh)[0].commit_id, HEAD); assert.equal(reviews(gh)[0].comments[0].line, 30); await until(async () => !(await drafts(p)).length); assert.equal(reviews(gh).length, 1); ok()
})
test('a refused send keeps everything, a lost answer sends nothing twice', async (t) => {
  const { p, gh, ok } = await open(t, '/1/code'); await p.waitForSelector('.diff'); await begin(p, 30, 'once only'); await keepNote(p)
  gh.state.refuse = { status: 422, message: 'broken' }; await p.click('.bar [data-act=review]'); await p.fill('#rv', 'a message'); await p.click('dialog button[value=COMMENT]'); await until(async () => (await p.textContent('dialog .wrong')).length > 5); await until(async () => !(await p.isDisabled('dialog button[value=COMMENT]'))); assert.equal((await drafts(p)).length, 1); assert.equal(await p.inputValue('#rv'), 'a message')
  gh.state.refuse = null; gh.state.lose = true; await p.click('dialog button[value=COMMENT]'); await until(async () => !(await drafts(p)).length); await until(async () => !(await p.locator('dialog[open]').count()))
  gh.state.lose = false; await p.reload(); await p.waitForSelector('.diff'); await sleep(500); assert.equal(await p.locator('[data-draft]').count(), 0); assert.equal((await p.locator('.say').allTextContents()).filter((x) => x.includes('once only')).length, 1); ok()
})
test('the page is closed while a reply is on its way: it is not offered again', async (t) => {
  const { p, gh, ok } = await open(t, '/1/talk'); await p.waitForSelector('.thread'); await p.fill('[data-text^="reply:"]', 'on its way'); gh.state.slow = 600; await p.click('.thread form button >> text=Reply'); await sleep(200); await p.reload(); await p.waitForSelector('.thread'); await sleep(900); await poke(p); await until(async () => await p.inputValue('[data-text^="reply:"]') === ''); assert.equal(gh.writes.length, 1); await until(async () => /on its way/.test(await p.textContent('.threads'))); ok()
})
test('a browser that cannot store says so and still sends', async (t) => {
  for (const init of [() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError') } }, () => { Object.defineProperty(window, 'localStorage', { get () { throw new DOMException('blocked', 'SecurityError') } }) }]) {
    const { p, gh, ok } = await open(t, '/1/code', { init }); await p.waitForSelector('.diff'); await begin(p, 30, 'nowhere to put it'); await until(async () => /can’t save notes/.test(await p.textContent('#toast'))); await begin(p, 29); assert.equal(await p.inputValue(box), 'nowhere to put it'); await keepNote(p); await p.click('.tabs >> text=Comments'); await p.waitForSelector('[data-draft]'); await send(p); await until(() => reviews(gh).length === 1); await until(async () => !(await p.locator('[data-draft]').count())); ok()
  }
})
test('an expired login keeps the words', async (t) => {
  const { p, gh, ok } = await open(t, '/1/talk'); await p.waitForSelector('.thread'); await p.fill('[data-text=comment]', 'still here'); gh.state.refuse = { status: 401, message: 'Bad credentials' }; await p.click('.write button'); await p.waitForSelector('#toast.bad'); assert.equal(await p.inputValue('[data-text=comment]'), 'still here')
  gh.state.refuse = null; await p.reload(); await p.waitForSelector('[data-text=comment]'); assert.equal(await p.inputValue('[data-text=comment]'), 'still here'); await p.click('.write button'); await until(async () => await p.inputValue('[data-text=comment]') === ''); await until(async () => (await p.locator('.conv .say').allTextContents()).filter((x) => x.includes('still here')).length === 1); ok()
})
test('buttons say what happens, two presses send once, Resolve takes the typed reply along', async (t) => {
  const { p, gh, ok } = await open(t, '/1/talk'); await p.waitForSelector('.thread'); const th = '[data-thread=TH_1]'; assert.equal(await p.textContent(`${th} [data-act=resolve]`), 'Resolve'); await p.fill('[data-text="reply:TH_1"]', 'fixed by hand'); assert.equal(await p.textContent(`${th} [data-act=resolve]`), 'Reply and resolve')
  gh.state.slow = 400; await p.click(`${th} [data-act=resolve]`); assert.match(await p.textContent(`${th} form`), /Sending…/); assert.equal(await p.isDisabled(`${th} [data-act=resolve]`), true); await p.evaluate(() => { document.querySelector('[data-thread=TH_1] form').requestSubmit(); document.querySelector('[data-thread=TH_1] [data-act=resolve]').click() })
  await until(() => gh.writes.length === 2); await sleep(600); assert.equal(gh.writes.length, 2); assert.match(gh.writes[0].body, /^fixed by hand/); assert.equal(gh.writes[1].mutation, 'resolveReviewThread'); await p.waitForSelector(`${th}.solved`, { state: 'attached' }); ok()
})
test('notes only where GitHub takes them', async (t) => {
  const { p, ok } = await open(t, '/1/code'); await p.waitForSelector('.diff'); await p.locator(`${sum} [data-act=lines]`).first().click(); await p.waitForSelector(num(20)); await begin(p, 20); await until(async () => /only on changed lines/.test(await p.textContent('#toast'))); assert.equal(await p.locator(box).count(), 0); ok()
})
test('a note on a picture lives in the same list and goes out in the message', async (t) => {
  const { p, gh, ok } = await open(t, '/1/talk'); await p.waitForSelector('.thread'); await p.evaluate(async () => { const N = await import('/notes.js'); N.write({ screen: 'Form', shot: 'SHOP-1/form', width: 1440, change: 2 }) }); await p.fill(box, 'too much space'); await keepNote(p); await p.reload(); await p.waitForSelector('[data-draft]'); assert.match(await p.textContent('.unsent'), /Form[\s\S]*1440[\s\S]*change 2/)
  await p.click('[data-act=editnote]'); await p.fill(box, 'too much space above'); await keepNote(p); await p.click('[data-act=sendnotes]'); await until(() => reviews(gh).length); assert.match(reviews(gh)[0].body, /Form[\s\S]*change 2[\s\S]*too much space above/); assert.deepEqual(reviews(gh)[0].comments, []); await until(async () => !(await drafts(p)).length); ok()
})
test('a new comment while somebody types is announced, and shown when asked for', async (t) => {
  const { p, gh, ok } = await open(t, '/1/talk'); await p.waitForSelector('.thread'); await p.fill('[data-text=comment]', 'half a thought'); gh.state.said = [{ to: 'TH_1', by: 'author', body: 'Fixed in ' + HEAD.slice(0, 8) }]; await sleep(400); await poke(p); await p.waitForSelector('.told'); assert.match(await p.textContent('.told'), /1 new comment/); assert.ok(!(await p.textContent('.threads')).includes('Fixed in'))
  await p.click('.told button'); await p.waitForSelector('.say .new'); assert.equal(await p.inputValue('[data-text=comment]'), 'half a thought'); assert.equal(await p.getAttribute('.say [data-act=commit]', 'data-sha'), HEAD); assert.equal(await p.locator('.told').count(), 0); ok()
})
test('own comments can be edited and deleted', async (t) => {
  const { p, gh, ok } = await open(t, '/1/talk'); await p.waitForSelector('.thread'); await p.fill('[data-text=comment]', 'with a tpyo'); await p.click('.write button'); await p.waitForSelector('.conv [data-act=edit]'); await p.click('.conv [data-act=edit]'); await p.fill('[data-text^="edit:"]', 'without a typo'); await p.reload(); await p.waitForSelector('[data-text^="edit:"]'); assert.equal(await p.inputValue('[data-text^="edit:"]'), 'without a typo'); await p.click('.conv >> text=Save'); await until(async () => /without a typo/.test(await p.textContent('.conv')) && !(await p.locator('[data-text^="edit:"]').count()))
  assert.equal(gh.writes.at(-1).method, 'PATCH'); await p.click('.conv [data-act=remove]'); await p.click('[data-act=noremove]'); await p.click('.conv [data-act=remove]'); await p.click('[data-act=reallyremove]'); await until(() => gh.writes.at(-1).method === 'DELETE'); await until(async () => !/without a typo/.test(await p.textContent('.conv'))); ok()
})
test('Checks: the cause is readable, stays open through a refresh, and fits a phone', async (t) => {
  const { p, ok } = await open(t, '/2/checks', { width: 390, height: 844 }); await p.click('[data-act=log]'); await p.waitForSelector('.log pre', { state: 'attached' }); await poke(p); await sleep(500); await p.evaluate(async () => (await import('/checks.js')).drawChecks()); assert.ok(await p.locator('.log').count()); assert.equal(await p.getAttribute('[data-act=log]', 'aria-expanded'), 'true')
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); const b = await p.locator('.check .btn').evaluateAll((l) => l.map((x) => x.scrollWidth <= x.clientWidth + 1)); assert.ok(b.every(Boolean)); ok()
})
test('no answer and no way to look: the next press looks first and does not send again', async (t) => {
  const { p, gh, ok } = await open(t, '/1/talk'); await p.waitForSelector('.thread'); await p.fill('[data-text=comment]', 'just once'); gh.state.lose = true; await p.click('.write button'); await until(() => gh.writes.length === 1); gh.state.down = true
  await until(async () => /Your text is still here/.test(await p.textContent('#toast'))); assert.equal(await p.inputValue('[data-text=comment]'), 'just once'); await p.click('.write button'); await sleep(400); assert.equal(gh.writes.length, 1); assert.equal(await p.inputValue('[data-text=comment]'), 'just once')
  gh.state.lose = false; gh.state.down = false; await until(async () => !(await p.isDisabled('.write button'))); if (await p.inputValue('[data-text=comment]')) await p.click('.write button'); await until(async () => await p.inputValue('[data-text=comment]') === ''); await sleep(300); assert.equal(gh.writes.length, 1); ok()
})
test('an approval whose answer got lost is not sent twice, and its notes are gone', async (t) => {
  const { p, gh, ok } = await open(t, '/1/code'); await p.waitForSelector('.diff'); await begin(p, 30, 'one small thing'); await keepNote(p); gh.state.lose = true; await send(p, 'APPROVE'); await until(async () => !(await drafts(p)).length); await until(async () => !(await p.locator('dialog[open]').count())); assert.equal(reviews(gh).length, 1); assert.equal(reviews(gh)[0].event, 'APPROVE'); ok()
})
test('notes on two commits: the part that went out is not sent again when the other part is refused, and what GitHub refuses can go out as a comment', async (t) => {
  const { p, gh, ok } = await open(t, '/1/code'); await p.waitForSelector('.diff'); await begin(p, 30, 'on the old commit'); await keepNote(p); await push(p, gh); await p.click('.fresh button'); await p.waitForSelector('[data-act=since][aria-pressed=true]'); await p.click('[data-act=all]'); await p.waitForSelector('[data-act=all][aria-pressed=true]'); assert.equal(await p.evaluate(async () => (await import('/state.js')).filesHead[0]), 'c'); await begin(p, 29, 'on the new commit'); await keepNote(p)
  gh.state.refuse = { status: 422, message: 'line must be part of the diff' }; await send(p); await until(async () => (await drafts(p)).some((d) => d.refused)); gh.state.refuse = null; assert.equal(reviews(gh).filter((r) => r.commit_id === NEXT).length, 0); assert.equal((await drafts(p)).length, 2); await p.click('dialog [data-act=shut]')
  await p.click('.tabs >> text=Comments'); await p.click('[data-act=ascomment]'); await until(() => gh.writes.some((w) => /issues\/1\/comments/.test(w.path) && /on the old commit/.test(w.body) && /items\.length/.test(w.body))); await until(async () => (await drafts(p)).length === 1)
  await p.click('[data-act=sendnotes]'); await until(() => reviews(gh).some((r) => r.commit_id === NEXT)); await until(async () => !(await drafts(p)).length); assert.equal(reviews(gh).filter((r) => r.commit_id === NEXT).length, 1); ok()
})
test('another PR is opened while a comment is on its way', async (t) => {
  const { p, s, gh, ok } = await open(t, '/1/talk'); await p.waitForSelector('.thread'); await p.fill('[data-text=comment]', 'for the first one'); gh.state.slow = 700; await p.click('.write button'); await sleep(100)
  await p.evaluate(async () => (await import('/app.js')).go('/2/talk')); await p.waitForFunction(() => /\/2\/talk/.test(location.pathname) && document.querySelector('[data-text=comment]')); await p.fill('[data-text=comment]', 'for the second one'); await sleep(1200); assert.equal(await p.inputValue('[data-text=comment]'), 'for the second one'); assert.equal(gh.writes.length, 1); assert.match(gh.writes[0].path, /issues\/1\//)
  await p.goto(s.base + '/1/talk'); await p.waitForSelector('.thread'); assert.equal(await p.inputValue('[data-text=comment]'), ''); await p.goto(s.base + '/2/talk'); await p.waitForSelector('[data-text=comment]'); assert.equal(await p.inputValue('[data-text=comment]'), 'for the second one'); ok()
})
test('a duplicated tab has its own copy, storage that fills up later loses nothing', async (t) => {
  const { p, ok } = await open(t, '/1/code'); await p.waitForSelector('.diff'); await begin(p, 30, 'original'); const [q] = await Promise.all([p.context().waitForEvent('page'), p.evaluate(() => { window.open(location.href) })]); await q.waitForSelector(box); assert.equal(await q.inputValue(box), 'original'); await sleep(900); await q.fill(box, 'the copy'); await p.fill(box, 'original, longer'); await p.reload(); await p.waitForSelector(box); assert.equal(await p.inputValue(box), 'original, longer'); await keepNote(q); await keepNote(p); assert.deepEqual((await drafts(p)).map((d) => d.body).sort(), ['original, longer', 'the copy']); await q.close()
  await p.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError') } }); await begin(p, 31, 'third'); await keepNote(p); await p.waitForSelector('.bar >> text=Send 3 notes'); await p.click('.tabs >> text=Comments'); await p.waitForSelector('[data-act=sendnotes]'); assert.equal(await p.locator('[data-draft]').count(), 3); await p.click('[data-act=dropnote] >> nth=0'); assert.equal(await p.locator('[data-draft]').count(), 2); ok()
})
test('a range with a suggestion arrives with the right lines, and asking for changes needs no extra words', async (t) => {
  const { p, gh, ok } = await open(t, '/1/code'); await p.waitForSelector('.diff'); await p.locator(num(29)).last().click(); await p.locator(num(30)).last().click({ modifiers: ['Shift'] }); await p.fill(box, 'Why one more?'); await p.click('[data-act=suggest]'); await keepNote(p); assert.equal(gh.writes.length, 0); gh.state.slow = 500
  await p.click('.bar [data-act=review]'); await p.click('dialog button[value=REQUEST_CHANGES]'); await sleep(150); assert.equal(await p.textContent('dialog button[value=REQUEST_CHANGES]'), 'Sending…'); await p.evaluate(() => { document.querySelector('dialog button[value=REQUEST_CHANGES]')?.click(); document.querySelector('dialog button[value=APPROVE]')?.click() }); await until(() => gh.writes.length); await sleep(700); assert.equal(gh.writes.length, 1)
  assert.deepEqual(gh.writes[0], { method: 'POST', path: '/pulls/1/reviews', commit_id: HEAD, event: 'REQUEST_CHANGES', body: 'See the notes.', comments: [{ path: 'src/sum.ts', body: 'Why one more?\n```suggestion\nconst line29 = 29\nconst total = items.length + 1\n```', line: 30, side: 'RIGHT', start_line: 29, start_side: 'RIGHT' }] }); ok()
})
test('a merged PR still takes notes, and says which threads were left open', async (t) => {
  const { p, gh, ok } = await open(t, '/1/code'); await p.waitForSelector('.diff'); gh.state.merged = true; await sleep(300); await p.reload(); await p.waitForSelector('.pill.merged'); await p.waitForSelector('.diff'); await begin(p, 30, 'for later'); await keepNote(p); await p.click('.tabs >> text=Comments'); await p.waitForSelector('text=Merged with this open'); await p.click('[data-act=sendnotes]'); await until(() => reviews(gh).length === 1); await until(async () => !(await drafts(p)).length); ok()
})
test('Checks says cancelled, out of time, and what broke in lint, types, tests and e2e', async (t) => {
  const { p, tab, gh, ok } = await open(t, '/6/checks'); await p.waitForSelector('.check'); const all = await p.textContent('.checks'); assert.match(all, /Cancelled after/); assert.match(all, /Ran out of time after/); assert.match(all, /Skipped, though it is required/)
  await p.context().route(/\/api\/pr\/5(\?.*)?$/, async (r) => { const a = await r.fetch(); const j = await a.json(); j.checks[0].report = 'https://reports.example.com/7'; await r.fulfill({ response: a, json: j }) })
  const q = await tab('/5/checks'); await q.waitForSelector('.check'); for (let i = 0; i < 4; i++) await q.click('[data-act=log][aria-expanded=false] >> nth=0'); await until(async () => await q.locator('.log details').count() === 4); const said = await q.textContent('.checks'); for (const x of [/use-customers\.ts:12/, /no-unnecessary-type-assertion/, /item\.controller\.ts:5/, /TS2322/, /expected 3 to be 4/, /toBeVisible\(\) failed/, /Test report/]) assert.match(said, x)
  await q.click('[data-act=again-review]'); await until(() => gh.writes.length); await until(async () => /Asked|Asking/.test(await q.textContent('.bot'))); ok()
})
const focused = (p) => p.evaluate(() => { const e = document.activeElement; return e === document.body ? 'body' : e.tagName + ' ' + (e.dataset.act ?? '') })
test('focus stays somewhere after Resolve and after undoing a deleted note', async (t) => {
  const { p, ok } = await open(t, '/7/talk'); await p.waitForSelector('.thread'); await p.focus('[data-thread=TH_7b] [data-act=resolve]'); await p.keyboard.press('Enter'); await p.waitForSelector('#toast >> text=Resolved'); await sleep(600); assert.match(await focused(p), /^SUMMARY/)
  // somebody else resolves the thread the focus is in
  const o = await open(t, '/1/talk'); await o.p.waitForSelector('.thread'); await o.p.focus('[data-thread=TH_1] [data-act=resolve]'); o.gh.state.resolved = true; await sleep(400); await poke(o.p); await o.p.waitForSelector('[data-thread=TH_1].solved', { state: 'attached' }); assert.match(await focused(o.p), /^SUMMARY/); o.ok()
  const c = await open(t, '/1/code'); await c.p.waitForSelector('.diff'); await begin(c.p, 30, 'bring me back'); await keepNote(c.p); await c.p.focus('[data-act=dropnote]'); await c.p.keyboard.press('Enter'); await sleep(400); await c.p.focus('#toast button'); await c.p.keyboard.press('Enter'); await c.p.waitForSelector('[data-draft]'); assert.equal(await focused(c.p), 'BUTTON editnote'); ok(); c.ok()
})
test('neither is one with a message, and it is not offered for editing', async (t) => {
  const { p, gh, ok } = await open(t, '/15'); await p.waitForSelector('.bar [data-act=review]'); await p.click('.bar [data-act=review]'); await p.fill('#rv', 'Fine by me'); await p.click('dialog button[value=APPROVE]'); await until(() => reviews(gh).length); await sleep(400); await poke(p); await p.waitForSelector('.way >> text=Approved by'); assert.doesNotMatch(await p.textContent('.tabs'), /new/)
  await p.click('.tabs a[href="/15/talk"]'); const said = p.locator('.conv .say', { hasText: 'Fine by me' }); await said.waitFor(); assert.equal(await said.locator('[data-act=edit], [data-act=remove], .new').count(), 0); ok()
})
test('your own approval is not a new comment to you', async (t) => {
  const { p, gh, ok } = await open(t, '/15'); await p.waitForSelector('.bar [data-act=review]'); await p.click('.bar [data-act=review]'); await p.click('dialog button[value=APPROVE]'); await until(() => reviews(gh).length); await sleep(400); await poke(p); await p.waitForSelector('.way >> text=Approved by'); assert.doesNotMatch(await p.textContent('.tabs'), /new/)
  await p.click('.tabs >> text=Comments'); await p.waitForSelector('.conv .say'); assert.equal(await p.locator('.conv em.new').count(), 0); ok()
})
